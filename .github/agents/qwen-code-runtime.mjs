import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const QWEN_CODE_PACKAGE = "@qwen-code/qwen-code@0.30.6";
export const DEFAULT_QWEN_MODEL = "gemini-3.8-flash";

export function buildQwenCodeArgs({ prompt, systemPrompt, model = DEFAULT_QWEN_MODEL } = {}) {
  if (typeof prompt !== "string" || !prompt.trim()) {
    throw new Error("Qwen Code prompt must be a non-empty string.");
  }
  if (typeof systemPrompt !== "string" || !systemPrompt.trim()) {
    throw new Error("Qwen Code system prompt must be a non-empty string.");
  }
  if (typeof model !== "string" || !/^[a-zA-Z0-9._-]{1,100}$/.test(model)) {
    throw new Error("Qwen Code model identifier is invalid.");
  }
  return [
    "--yes",
    QWEN_CODE_PACKAGE,
    "--append-system-prompt",
    systemPrompt,
    "--prompt",
    prompt,
    "--auth-type",
    "gemini",
    "--model",
    model,
    "--approval-mode",
    "plan",
    "--max-tool-calls",
    "0",
    "--max-wall-time",
    "7m",
    "--output-format",
    "json",
    "--safe-mode",
  ];
}

export function extractQwenCodeResult(stdout) {
  if (typeof stdout !== "string" || !stdout.trim()) {
    throw new Error("Qwen Code returned empty output.");
  }

  let payload;
  try {
    payload = JSON.parse(stdout);
  } catch {
    throw new Error("Qwen Code returned malformed headless JSON output.");
  }

  const messages = Array.isArray(payload) ? payload : [payload];
  const resultMessage = [...messages].reverse().find((message) =>
    message !== null &&
    typeof message === "object" &&
    !Array.isArray(message) &&
    typeof message.result === "string" &&
    message.result.trim()
  );

  if (!resultMessage) {
    throw new Error("Qwen Code headless output did not contain a final result string.");
  }

  return resultMessage.result.trim();
}

export function runQwenCode({
  prompt,
  systemPrompt,
  model = DEFAULT_QWEN_MODEL,
  env = process.env,
  execFileSyncImpl = execFileSync,
} = {}) {
  if (typeof env.GEMINI_API_KEY !== "string" || !env.GEMINI_API_KEY.trim()) {
    throw new Error("Qwen Code requires the existing GEMINI_API_KEY free-tier credential.");
  }

  const home = fs.mkdtempSync(path.join(os.tmpdir(), "qwen-code-home-"));
  const isolatedEnv = {
    PATH: typeof env.PATH === "string" && env.PATH ? env.PATH : process.env.PATH || "",
    HOME: home,
    CI: "true",
    NO_COLOR: "1",
    GEMINI_API_KEY: env.GEMINI_API_KEY,
    GEMINI_MODEL: model,
    npm_config_cache: path.join(home, ".npm"),
  };

  try {
    const stdout = execFileSyncImpl("npx", buildQwenCodeArgs({ prompt, systemPrompt, model }), {
      cwd: process.cwd(),
      env: isolatedEnv,
      encoding: "utf8",
      timeout: 8 * 60 * 1000,
      maxBuffer: 8 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
    return extractQwenCodeResult(stdout);
  } catch (error) {
    if (error instanceof Error && /Qwen Code/.test(error.message)) throw error;
    const status = Number.isInteger(error?.status) ? "exit code " + error.status : "process failure";
    throw new Error("Qwen Code CLI failed (" + status + "); the native provider fallback may continue.");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}
