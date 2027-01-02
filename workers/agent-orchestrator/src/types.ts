// Environment bindings for the agent orchestrator Worker.
//
// Secrets are set with `wrangler secret put` and never committed:
//   SUPABASE_URL, GITHUB_TOKEN, GEMINI_API_KEY, SUPABASE_SERVICE_ROLE_KEY,
//   ADMIN_TRIGGER_TOKEN (optional)
// Plain vars live in wrangler.jsonc. See README.md for the full checklist.

export interface Env {
  // Vars (wrangler.jsonc)
  AGENTS_ENABLED?: string; // dashboard var, "true" enables; absent = disabled
  AGENT_MODE: string; // "implement" or "dry_run"; must agree with Supabase agent_mode to implement
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  AGENT_LABEL: string;
  AGENT_APPROVED_LABEL?: string; // approval label, e.g. "agent:approved"
  TRUSTED_AUTHORS: string; // comma-separated GitHub logins
  GEMINI_MODEL_FAST: string;
  GEMINI_MODEL_REVIEWER?: string; // bigger reviewer model, default gemini-helium
  GEMINI_DAILY_CAP: string; // max Gemini requests per UTC day

  // Secrets (wrangler secret put)
  SUPABASE_URL: string; // set as a secret-type binding so deploys keep it
  GITHUB_TOKEN: string;
  GEMINI_API_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  ADMIN_TRIGGER_TOKEN?: string;
}

// Minimal Cloudflare Workers types, declared locally so this Worker does not
// need an extra dependency to type-check.
export interface ScheduledController {
  scheduledTime: number;
  cron: string;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}
