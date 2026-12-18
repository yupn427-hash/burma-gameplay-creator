import test from "node:test";
import assert from "node:assert/strict";
import {
  buildQwenCodeArgs,
  extractQwenCodeResult,
  QWEN_CODE_PACKAGE,
  runQwenCode,
} from "./qwen-code-runtime.mjs";

test("Qwen Code invocation is pinned, Gemini-authenticated and cannot execute tools", () => {
  const args = buildQwenCodeArgs({
    prompt: "Return a JSON patch.",
    systemPrompt: "You are a strict patch generator.",
    model: "gemini-3.8-flash",
  });
  assert.equal(args[0], "--yes");
  assert.equal(args[1], QWEN_CODE_PACKAGE);
  assert.ok(args.includes("--append-system-prompt"));
  assert.equal(args[args.indexOf("--append-system-prompt") + 1], "You are a strict patch generator.");
  assert.ok(args.includes("--auth-type"));
  assert.equal(args[args.indexOf("--auth-type") + 1], "gemini");
  assert.equal(args[args.indexOf("--model") + 1], "gemini-3.8-flash");
  assert.equal(args[args.indexOf("--max-tool-calls") + 1], "0");
  assert.ok(args.includes("--safe-mode"));
  assert.ok(args.includes("--approval-mode"));
  assert.throws(() => buildQwenCodeArgs({ prompt: " ", systemPrompt: "system" }), /non-empty/);
  assert.throws(() => buildQwenCodeArgs({ prompt: "prompt", systemPrompt: " " }), /system prompt/);
  assert.throws(() => buildQwenCodeArgs({ prompt: "prompt", systemPrompt: "system", model: "../invalid" }), /identifier is invalid/);
});

test("Qwen Code output parser extracts only a final result string", () => {
  const output = JSON.stringify([
    { type: "message", message: "Working" },
    { type: "result", result: "{\"patch\":\"\",\"summary\":\"No change\",\"no_change\":true,\"evidence\":[]}" },
  ]);
  assert.match(extractQwenCodeResult(output), /"no_change":true/);
  assert.equal(extractQwenCodeResult(JSON.stringify({
    type: "result",
    result: "final response",
  })), "final response");
  assert.throws(() => extractQwenCodeResult("not-json"), /malformed/);
  assert.throws(() => extractQwenCodeResult(JSON.stringify([{ type: "message" }])), /final result/);
  assert.throws(() => extractQwenCodeResult(""), /empty output/);
});

test("Qwen Code runtime passes only the Gemini credential and isolated process settings", () => {
  let invocation;
  const result = runQwenCode({
    prompt: "Produce a complete patch.",
    systemPrompt: "You are a strict patch generator.",
    env: {
      PATH: "/usr/bin",
      GEMINI_API_KEY: "gemini-test-secret",
      GH_TOKEN: "must-not-be-forwarded",
      GROQ_API_KEY: "must-not-be-forwarded",
    },
    execFileSyncImpl(command, args, options) {
      invocation = { command, args, options };
      return JSON.stringify([{ type: "result", result: "valid result" }]);
    },
  });

  assert.equal(result, "valid result");
  assert.equal(invocation.command, "npx");
  assert.equal(invocation.options.env.GEMINI_API_KEY, "gemini-test-secret");
  assert.equal(invocation.options.env.GEMINI_MODEL, "gemini-3.8-flash");
  assert.equal(invocation.options.env.GH_TOKEN, undefined);
  assert.equal(invocation.options.env.GROQ_API_KEY, undefined);
  assert.equal(invocation.options.env.HOME.startsWith("/tmp/qwen-code-home-"), true);
  assert.equal(invocation.options.timeout, 8 * 60 * 1000);
});

test("Qwen Code runtime fails closed when no Gemini free-tier credential is configured", () => {
  let invoked = false;
  assert.throws(() => runQwenCode({
    prompt: "Do not run",
    systemPrompt: "Do not run tools.",
    env: { PATH: "/usr/bin" },
    execFileSyncImpl() {
      invoked = true;
      throw new Error("must not execute");
    },
  }), /GEMINI_API_KEY/);
  assert.equal(invoked, false);
});
