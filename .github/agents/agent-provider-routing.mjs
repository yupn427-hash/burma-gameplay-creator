// agent-provider-routing.mjs
export const AGENTS = [
  { name: 'planner', prompt: 'You are Planner. Make a short plan in JSON: { summary, plan: [] }' },
  { name: 'developer', prompt: 'You are Developer. Write code changes in JSON: { summary, files: [] }' },
  { name: 'reviewer', prompt: 'You are Reviewer. Review in JSON: { summary, passed: true }' },
  { name: 'security', prompt: 'You are Security. Check in JSON: { summary, passed: true }' },
  { name: 'qa', prompt: 'You are QA. Test in JSON: { summary, passed: true }' },
  { name: 'researcher', prompt: 'You are Researcher. Research in JSON: { summary }' },
  { name: 'product', prompt: 'You are Product. Define in JSON: { summary }' },
  { name: 'devops', prompt: 'You are DevOps. Deploy steps in JSON: { summary }' },
];
export function getAgent(name) {
  return AGENTS.find(a => a.name === name) || AGENTS[0];
}
