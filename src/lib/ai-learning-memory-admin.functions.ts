import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { generateAiLearningEmbedding } from "./ai-learning-memory";

type Env = {
  SUPABASE_URL?: string | undefined;
  SUPABASE_SERVICE_ROLE_KEY?: string | undefined;
  SUPABASE_PUBLISHABLE_KEY?: string | undefined;
  AI_USAGE_ADMIN_EMAILS?: string | undefined;
  AI?: { run(model: string, inputs: Record<string, unknown>): Promise<unknown> } | undefined;
};
type MemoryRow = {
  id: string; task: string; lesson: string; confidence: number; evidence_count: number;
  tags: string[]; is_active: boolean; usage_count: number; created_at: string;
  updated_at: string; last_evidence_at: string; last_used_at: string | null;
  embedding_model: string | null; embedding_updated_at: string | null;
};
function env(): Env {
  const request = getRequest() as (Request & { runtime?: { cloudflare?: { env?: Env } } }) | undefined;
  const bindings = request?.runtime?.cloudflare?.env ?? {};
  const local = typeof process !== "undefined" ? process.env : {};
  return {
    SUPABASE_URL: bindings.SUPABASE_URL ?? local.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: bindings.SUPABASE_SERVICE_ROLE_KEY ?? local.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_PUBLISHABLE_KEY: bindings.SUPABASE_PUBLISHABLE_KEY ?? local.SUPABASE_PUBLISHABLE_KEY,
    AI_USAGE_ADMIN_EMAILS: bindings.AI_USAGE_ADMIN_EMAILS ?? local.AI_USAGE_ADMIN_EMAILS,
    AI: bindings.AI,
  };
}
function headers(key: string, extra: Record<string,string> = {}) {
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...extra };
}
async function adminContext(accessToken: string) {
  const c = env();
  if (!c.SUPABASE_URL || !c.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Memory admin service is not configured.");
  const base = c.SUPABASE_URL.replace(/\/$/, "");
  const auth = await fetch(base + "/auth/v1/user", {
    headers: { apikey: c.SUPABASE_PUBLISHABLE_KEY ?? c.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${accessToken}` },
  });
  if (!auth.ok) throw new Error("Session expired. Sign in again.");
  const user = await auth.json() as { id?: string | undefined; email?: string | undefined };
  if (!user.id || !user.email) throw new Error("Unable to verify account.");
  const bootstrap = (c.AI_USAGE_ADMIN_EMAILS ?? "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  const registry = await fetch(base + "/rest/v1/ai_usage_admins?select=email", { headers: headers(c.SUPABASE_SERVICE_ROLE_KEY) });
  if (!registry.ok) throw new Error("Unable to verify admin permissions.");
  const admins = await registry.json() as { email: string }[];
  if (!bootstrap.includes(user.email.toLowerCase()) && !admins.some(x => x.email.toLowerCase() === user.email!.toLowerCase())) {
    throw new Error("Admin permission required.");
  }
  return { ...c, base, key: c.SUPABASE_SERVICE_ROLE_KEY, user };
}
const authSchema = z.object({ accessToken: z.string().min(20).max(4096) });
const idSchema = z.string().uuid();
export const listAiLearningMemories = createServerFn({ method: "POST" })
  .validator(x => authSchema.extend({ includeInactive: z.boolean().optional() }).parse(x))
  .handler(async ({ data }) => {
    const c = await adminContext(data.accessToken);
    const params = new URLSearchParams({
      select: "id,task,lesson,confidence,evidence_count,tags,is_active,usage_count,created_at,updated_at,last_evidence_at,last_used_at,embedding_model,embedding_updated_at",
      order: "updated_at.desc",
      limit: "200",
    });
    if (!data.includeInactive) params.set("is_active", "eq.true");
    const response = await fetch(`${c.base}/rest/v1/ai_learning_memories?${params}`, { headers: headers(c.key) });
    if (!response.ok) throw new Error("Unable to load learning memories.");
    return await response.json() as MemoryRow[];
  });
export const updateAiLearningMemory = createServerFn({ method: "POST" })
  .validator(x => authSchema.extend({
    id: idSchema, task: z.string().min(1).max(80), lesson: z.string().min(30).max(1200),
    confidence: z.number().min(0).max(1), tags: z.array(z.string().max(40)).max(12), isActive: z.boolean(),
  }).parse(x))
  .handler(async ({ data }) => {
    const c = await adminContext(data.accessToken);
    const embedding = await generateAiLearningEmbedding(c, data.lesson);
    const body: Record<string, unknown> = {
      task: data.task.trim(), lesson: data.lesson.trim(), confidence: data.confidence,
      tags: [...new Set(data.tags.map(x => x.trim()).filter(Boolean))], is_active: data.isActive,
      updated_at: new Date().toISOString(),
      embedding: embedding ? `[${embedding.join(",")}]` : null,
      embedding_model: embedding ? "@cf/baai/bge-m3" : null,
      embedding_updated_at: embedding ? new Date().toISOString() : null,
    };
    const response = await fetch(`${c.base}/rest/v1/ai_learning_memories?id=eq.${encodeURIComponent(data.id)}`, {
      method: "PATCH", headers: headers(c.key, { Prefer: "return=minimal" }), body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("Unable to update learning memory.");
    return { success: true, embeddingUpdated: Boolean(embedding) };
  });
export const deleteAiLearningMemory = createServerFn({ method: "POST" })
  .validator(x => authSchema.extend({ id: idSchema }).parse(x))
  .handler(async ({ data }) => {
    const c = await adminContext(data.accessToken);
    const response = await fetch(`${c.base}/rest/v1/ai_learning_memories?id=eq.${encodeURIComponent(data.id)}`, {
      method: "DELETE", headers: headers(c.key, { Prefer: "return=minimal" }),
    });
    if (!response.ok) throw new Error("Unable to delete learning memory.");
    return { success: true };
  });
export const reindexAiLearningMemories = createServerFn({ method: "POST" })
  .validator(x => authSchema.parse(x))
  .handler(async ({ data }) => {
    const c = await adminContext(data.accessToken);
    if (!c.AI) throw new Error("Cloudflare Workers AI binding is unavailable.");
    const params = new URLSearchParams({
      select: "id,lesson",
      embedding: "is.null",
      order: "created_at.asc",
      limit: "25",
    });
    const list = await fetch(`${c.base}/rest/v1/ai_learning_memories?${params}`, { headers: headers(c.key) });
    if (!list.ok) throw new Error("Unable to load memories awaiting embeddings.");
    const rows = await list.json() as { id: string; lesson: string }[];
    let indexed = 0;
    for (const row of rows) {
      const embedding = await generateAiLearningEmbedding(c, row.lesson);
      if (!embedding) continue;
      const update = await fetch(`${c.base}/rest/v1/ai_learning_memories?id=eq.${encodeURIComponent(row.id)}`, {
        method: "PATCH", headers: headers(c.key, { Prefer: "return=minimal" }),
        body: JSON.stringify({ embedding: `[${embedding.join(",")}]`, embedding_model: "@cf/baai/bge-m3", embedding_updated_at: new Date().toISOString() }),
      });
      if (update.ok) indexed += 1;
    }
    return { indexed, remainingInBatch: rows.length - indexed, scanned: rows.length };
  });
export const searchAiLearningMemories = createServerFn({ method: "POST" })
  .validator(x => authSchema.extend({ task: z.string().min(1).max(80), query: z.string().min(2).max(1000) }).parse(x))
  .handler(async ({ data }) => {
    const c = await adminContext(data.accessToken);
    const embedding = await generateAiLearningEmbedding(c, data.query);
    if (!embedding) throw new Error("Semantic search model is temporarily unavailable.");
    const response = await fetch(`${c.base}/rest/v1/rpc/search_ai_learning_memories`, {
      method: "POST", headers: headers(c.key),
      body: JSON.stringify({ p_task: data.task, p_embedding: `[${embedding.join(",")}]`, p_match_count: 12 }),
    });
    if (!response.ok) throw new Error("Semantic memory search failed.");
    return await response.json() as (MemoryRow & { similarity: number })[];
  });
