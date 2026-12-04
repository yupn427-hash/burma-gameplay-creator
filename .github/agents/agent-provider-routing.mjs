import { resolveAgentProvider } from "./model-provider.mjs";
export const AGENT_PROVIDER_ROLES = Object.freeze(["research","goal_planner","chief","product_ux","qa","developer","debugger","security_review"]);
export function resolveAgentProviderForRole(role, env = process.env) {
  if (!AGENT_PROVIDER_ROLES.includes(role)) throw new Error("Unknown Agent provider route: " + String(role));
  const configured = env["AGENT_PROVIDER_" + role.toUpperCase()];
  const provider = configured && configured !== "inherit" ? configured : (env.AGENT_PROVIDER || "gemini");
  return resolveAgentProvider({ ...env, AGENT_PROVIDER: provider });
}
export function createProviderUsageTracker() {
  const providers = new Map();
  function record(agent, provider, response, usage = {}) {
    let p=providers.get(provider);
    if(!p){p={provider,requests:0,succeeded:0,failed:0,prompt_tokens:0,output_tokens:0,total_tokens:0,estimated_records:0,agents:{}};providers.set(provider,p);}
    p.requests++; if(response?.ok)p.succeeded++;else p.failed++;
    p.prompt_tokens+=Number(usage.prompt_tokens)||0;p.output_tokens+=Number(usage.output_tokens)||0;p.total_tokens+=Number(usage.total_tokens)||0;if(usage.estimated===true)p.estimated_records++;
    const a=p.agents[agent]||{requests:0,succeeded:0,failed:0,prompt_tokens:0,output_tokens:0,total_tokens:0,estimated_records:0};
    a.requests++;if(response?.ok)a.succeeded++;else a.failed++;
    a.prompt_tokens+=Number(usage.prompt_tokens)||0;a.output_tokens+=Number(usage.output_tokens)||0;a.total_tokens+=Number(usage.total_tokens)||0;if(usage.estimated===true)a.estimated_records++;
    p.agents[agent]=a;
  }
  return Object.freeze({record,summary:()=>[...providers.values()].sort((a,b)=>a.provider.localeCompare(b.provider))});
}
