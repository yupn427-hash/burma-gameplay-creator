import "./lib/error-capture";

import { consumeLastCapturedError, isAbortLikeError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { runPromptImprovement } from "./lib/ai-prompt-improver";
import { runDailyAiReview } from "./lib/ai-review-queue";
import { getAiMaintenanceDiagnostics } from "./lib/ai-maintenance-diagnostics";
import { finishAiMaintenanceRun, startAiMaintenanceRun } from "./lib/ai-maintenance-runs";
import { createHealthResponse } from "./lib/health-endpoint";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;
let manualAuditRunning = false;

type ManualAuditEnv = {
  APP_VERSION?: string;
  AI_CRON_TEST_TOKEN?: string;
  TIKTOK_SESSIONS?: {
    get(key: string): Promise<string | null>;
    put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  };
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  GEMINI_API_KEY?: string;
  GEMINI_API_KEY_BACKUP?: string;
  GEMINI_MODEL_FAST?: string;
  GEMINI_MODEL?: string;
  AI?: { run(model: string, inputs: Record<string, unknown>): Promise<unknown> };
  TAVILY_API_KEY?: string;
  BRAVE_SEARCH_API_KEY?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
};

/**
 * Nitro's custom Worker wrapper can receive an undefined second fetch argument.
 * On Cloudflare Workers, resolve bindings from the official runtime module as
 * a fallback instead of dereferencing an absent argument.
 */
async function resolveWorkerEnv(rawEnv: unknown): Promise<ManualAuditEnv> {
  if (rawEnv !== null && typeof rawEnv === "object") {
    return rawEnv as ManualAuditEnv;
  }

  if (typeof process !== "undefined" && Boolean(process.versions?.node)) {
    return process.env as unknown as ManualAuditEnv;
  }

  try {
    const runtime = await import("cloudflare:workers");
    return runtime.env as ManualAuditEnv;
  } catch (error) {
    console.error("Cloudflare Worker bindings are unavailable", {
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage: error instanceof Error ? error.message : "Non-Error rejection",
    });
    return {};
  }
}

// Compare UTF-8 bytes without Web Crypto so authentication does not depend on
// crypto.subtle being available in a particular Worker execution environment.
async function matchesSecret(candidate: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const a = encoder.encode(candidate);
  const b = encoder.encode(expected);
  let mismatch = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) mismatch |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return mismatch === 0;
}

async function handleManualAiAudit(request: Request, rawEnv: unknown): Promise<Response> {
  if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });

  const env = rawEnv as ManualAuditEnv;
  const expected = env.AI_CRON_TEST_TOKEN;
  if (!expected) {
    console.error("Manual AI audit unavailable: AI_CRON_TEST_TOKEN is not configured.");
    return Response.json({ ok: false, error: "Manual audit authentication is not configured." }, { status: 503 });
  }

  const authorization = request.headers.get("Authorization") || "";
  const candidate = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!candidate) return new Response("Unauthorized", { status: 401 });

  let authorized = false;
  try {
    authorized = await matchesSecret(candidate, expected);
  } catch (error) {
    // Never log the Authorization header or either token value.
    console.error("Manual AI audit authentication check failed", {
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage: error instanceof Error ? error.message : "Non-Error rejection",
    });
    return Response.json({ ok: false, error: "Authentication check failed. Check Worker logs." }, { status: 500 });
  }

  if (!authorized) return new Response("Unauthorized", { status: 401 });
  if (manualAuditRunning) return Response.json({ ok: false, error: "An audit is already running." }, { status: 409 });

  manualAuditRunning = true;
  try {
    // Deliberately audit one five-record batch only. Prompt activation is not part of this test.
    const result = await runDailyAiReview(rawEnv, 1);
    return Response.json({ ok: !result.skipped, mode: "single-batch-critic-test", ...result }, { status: result.skipped ? 503 : 200 });
  } catch (error) {
    console.error("Manual AI critic test failed", {
      errorName: error instanceof Error ? error.name : "UnknownError",
      errorMessage: error instanceof Error ? error.message : "Non-Error rejection",
    });
    return Response.json({ ok: false, error: "AI critic test failed. Check Worker logs." }, { status: 500 });
  } finally {
    manualAuditRunning = false;
  }
}

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}


const CONTENT_SECURITY_POLICY_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://huggingface.co",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "connect-src 'self' https: wss:",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "report-uri /api/csp-report",
].join("; ");

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Content-Security-Policy-Report-Only", CONTENT_SECURITY_POLICY_REPORT_ONLY);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
const workerHandler = {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    return withSecurityHeaders(await workerHandler.handleFetch(request, env, ctx));
  },
  async handleFetch(request: Request, env: unknown, ctx: unknown) {
    const workerEnv = await resolveWorkerEnv(env);
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      if (request.method !== "GET") {
        return createHealthResponse(request, workerEnv.APP_VERSION, false);
      }

      try {
        const handler = await getServerEntry();
        return createHealthResponse(
          request,
          workerEnv.APP_VERSION,
          typeof handler.fetch === "function",
        );
      } catch (error) {
        console.error("SSR server entry failed to load during health check", {
          errorName: error instanceof Error ? error.name : "UnknownError",
          errorMessage: error instanceof Error ? error.message : "Non-Error rejection",
        });
        return createHealthResponse(request, workerEnv.APP_VERSION, false);
      }
    }
    if (url.pathname === "/internal/ai-maintenance/diagnostics") {
      if (request.method !== "GET") {
        return new Response("Method Not Allowed", { status: 405, headers: { Allow: "GET" } });
      }
      return Response.json(getAiMaintenanceDiagnostics(workerEnv), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (url.pathname === "/internal/ai-maintenance/run") {
      try {
        return await handleManualAiAudit(request, workerEnv);
      } catch (error) {
        // Catch failures that happen before the audit handler's own guarded section.
        console.error("Manual AI audit route crashed", {
          errorName: error instanceof Error ? error.name : "UnknownError",
          errorMessage: error instanceof Error ? error.message : "Non-Error rejection",
        });
        return Response.json({ ok: false, error: "Manual AI audit route failed. Check Worker logs." }, { status: 500 });
      }
    }
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, workerEnv, ctx);
      if (request.signal.aborted && response.status >= 500) {
        return new Response(null, { status: 499 });
      }
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      if (isAbortLikeError(error, request.signal)) {
        return new Response(null, { status: 499 });
      }
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
  async scheduled(controller: unknown, env: unknown) {
    const startedAt = Date.now();
    const scheduledTime = typeof controller === "object" && controller !== null && "scheduledTime" in controller
      ? (controller as { scheduledTime?: number }).scheduledTime
      : undefined;
    const workerEnv = await resolveWorkerEnv(env);
    const runId = await startAiMaintenanceRun(workerEnv, scheduledTime);
    let criticStatus = "not_started";
    let criticAudited = 0;
    let criticBatches = 0;
    let optimizerStatus = "not_started";
    let optimizerTasks: string[] = [];
    console.info("AI scheduled maintenance started", { scheduledTime, runId });
    try {
      const result = await runDailyAiReview(workerEnv);
      criticStatus = result.skipped ? "skipped" : "completed";
      criticAudited = result.audited;
      criticBatches = result.batches;
    } catch (error) {
      criticStatus = "failed";
      console.error("AI daily critic crashed; prompt improvement will still be attempted", {
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
    }
    try {
      const result = await runPromptImprovement(workerEnv);
      optimizerStatus = result.skipped ? "skipped" : "completed";
      optimizerTasks = result.selectedTasks;
    } catch (error) {
      optimizerStatus = "failed";
      console.error("AI prompt improvement crashed", {
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
    }
    const failed = criticStatus === "failed" || optimizerStatus === "failed";
    const skipped = criticStatus === "skipped" || optimizerStatus === "skipped";
    await finishAiMaintenanceRun(workerEnv, runId, {
      status: failed ? "partial" : skipped ? "partial" : "completed",
      finished_at: new Date().toISOString(),
      duration_ms: Date.now() - startedAt,
      critic_status: criticStatus,
      critic_audited: criticAudited,
      critic_batches: criticBatches,
      optimizer_status: optimizerStatus,
      optimizer_tasks: optimizerTasks,
      optimizer_task_count: optimizerTasks.length,
    });
    console.info("AI scheduled maintenance finished", {
      elapsedMs: Date.now() - startedAt,
      criticStatus,
      criticAudited,
      criticBatches,
      optimizerStatus,
      optimizerTasks,
      runId,
    });
  },
};

export default workerHandler;
