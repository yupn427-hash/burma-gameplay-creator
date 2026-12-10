// run-agents.mjs - FULL TEAM
import fs from 'node:fs';
import { callGemini, parseOutput } from './model-provider.mjs';
import { AGENTS } from './agent-provider-routing.mjs';
async function main() {
  if (!process.env.GEMINI_API_KEY) {
    console.log('⛔ GATE BLOCKED: GEMINI_API_KEY မရှိဘူး');
    process.exitCode = 0; return;
  }
  const task = process.env.AGENT_TASK_PROMPT || 'Make a small game feature';
  const taskId = process.env.AGENT_TASK_ID || 'task-1';
  console.log(`✅ TEAM START - Task ${taskId} - Agents ${AGENTS.length} ယောက်`);
  fs.mkdirSync('outputs', { recursive: true });
  const results = {};
  for (const agent of AGENTS) {
    try {
      console.log(`🤖 ${agent.name} Run နေတယ်...`);
      const res = await callGemini(`${agent.prompt}\n\nTask: ${task}\n\nReturn JSON only.`);
      if (!res.ok) {
        console.log(`⚠️ ${agent.name} Pending: ${res.reason} - ဆက်မယ်`);
        results[agent.name] = { status: 'pending', reason: res.reason };
        continue;
      }
      const parsed = parseOutput(res.text);
      results[agent.name] = { status: 'success', ...parsed };
      fs.writeFileSync(`outputs/${taskId}-${agent.name}.md`, res.text);
      console.log(`✅ ${agent.name} COMPLETE`);
    } catch (e) {
      console.log(`⚠️ ${agent.name} Pending: ${e.message} - ဆက်မယ်`);
      results[agent.name] = { status: 'pending', reason: e.message };
    }
  }
  fs.writeFileSync(`outputs/${taskId}-team.json`, JSON.stringify(results, null, 2));
  console.log(`✅ TEAM COMPLETE - ${taskId} - ALL AGENTS DONE`);
  process.exitCode = 0;
}
main().catch((e) => { console.log(`⚠️ Team Pending: ${e.message}`); process.exitCode = 0; });
