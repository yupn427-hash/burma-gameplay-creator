import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";

type Env = { SUPABASE_URL?: string | undefined; SUPABASE_SERVICE_ROLE_KEY?: string | undefined; SUPABASE_PUBLISHABLE_KEY?: string | undefined; AI_USAGE_ADMIN_EMAILS?: string | undefined };
function config(): Env {
  const request = getRequest() as (Request & { runtime?: { cloudflare?: { env?: Env } } }) | undefined;
  const bindings = request?.runtime?.cloudflare?.env ?? {};
  const p = typeof process !== "undefined" ? process.env : {};
  return {
    SUPABASE_URL: bindings.SUPABASE_URL ?? p.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: bindings.SUPABASE_SERVICE_ROLE_KEY ?? p.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_PUBLISHABLE_KEY: bindings.SUPABASE_PUBLISHABLE_KEY ?? p.SUPABASE_PUBLISHABLE_KEY,
    AI_USAGE_ADMIN_EMAILS: bindings.AI_USAGE_ADMIN_EMAILS ?? p.AI_USAGE_ADMIN_EMAILS,
  };
}
async function context(accessToken: string) {
  const c = config();
  if (!c.SUPABASE_URL || !c.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Admin service is not configured.");
  const base = c.SUPABASE_URL.replace(/\/$/, "");
  const auth = await fetch(base + "/auth/v1/user", { headers: { apikey: c.SUPABASE_PUBLISHABLE_KEY ?? c.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${accessToken}` } });
  if (!auth.ok) throw new Error("Session expired. Sign in again.");
  const user = await auth.json() as { id?: string | undefined; email?: string | undefined };
  if (!user.id || !user.email) throw new Error("Unable to verify account.");
  const root = (c.AI_USAGE_ADMIN_EMAILS ?? "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  const headers = { apikey: c.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${c.SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" };
  const rowsResponse = await fetch(base + "/rest/v1/ai_usage_admins?select=email,created_at,created_by&order=created_at.asc", { headers });
  if (!rowsResponse.ok) throw new Error("Unable to load admin registry.");
  const rows = await rowsResponse.json() as { email: string; created_at: string; created_by: string | null }[];
  const isAdmin = root.includes(user.email.toLowerCase()) || rows.some(x => x.email.toLowerCase() === user.email!.toLowerCase());
  return { base, headers, user, rows, isAdmin, root };
}
const schema = z.object({ accessToken: z.string().min(20).max(4096) });
export const getAiAdmins = createServerFn({ method: "POST" }).validator(x => schema.parse(x)).handler(async ({data}) => {
  const c = await context(data.accessToken);
  if (!c.isAdmin) throw new Error("Admin permission required.");
  return { admins: [...new Set([...c.root, ...c.rows.map(x => x.email.toLowerCase())])].sort(), canRemoveBootstrap: false };
});
export const addAiAdmin = createServerFn({ method: "POST" }).validator(x => schema.extend({ email: z.string().email().max(254) }).parse(x)).handler(async ({data}) => {
  const c = await context(data.accessToken);
  if (!c.isAdmin) throw new Error("Admin permission required.");
  const email = data.email.trim().toLowerCase();
  if (c.root.includes(email) || c.rows.some(x => x.email.toLowerCase() === email)) throw new Error("ဒီ Email သည် Admin စာရင်းထဲတွင် ရှိပြီးသားဖြစ်သည်။");
  const response = await fetch(c.base + "/rest/v1/ai_usage_admins", { method: "POST", headers: {...c.headers, Prefer:"return=minimal"}, body: JSON.stringify({ email, created_by: c.user.email }) });
  if (!response.ok) throw new Error("Admin Email ထည့်၍ မရပါ။");
  return { success: true };
});
export const removeAiAdmin = createServerFn({ method: "POST" }).validator(x => schema.extend({ email: z.string().email().max(254) }).parse(x)).handler(async ({data}) => {
  const c = await context(data.accessToken);
  if (!c.isAdmin) throw new Error("Admin permission required.");
  const email = data.email.trim().toLowerCase();
  const target = c.rows.find(x => x.email.toLowerCase() === email);
  if (c.root.includes(email) || target?.created_by === "cloudflare-bootstrap") throw new Error("Bootstrap Admin ကို App မှ ဖယ်ရှား၍ မရပါ။");
  if (email === (c.user.email ?? "").toLowerCase()) throw new Error("မိမိကိုယ်ကို Admin စာရင်းမှ ဖယ်ရှား၍ မရပါ။");
  const response = await fetch(c.base + "/rest/v1/ai_usage_admins?email=eq." + encodeURIComponent(email), { method:"DELETE", headers:{...c.headers, Prefer:"return=minimal"} });
  if (!response.ok) throw new Error("Admin Email ဖယ်ရှား၍ မရပါ။");
  return { success: true };
});
export const getAiAdminStatus = createServerFn({ method: "POST" }).validator(x => schema.parse(x)).handler(async ({data}) => {
  const c = await context(data.accessToken);
  return { isAdmin: c.isAdmin };
});
