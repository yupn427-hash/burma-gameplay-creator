import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isAllowedAgentPath } from "./agent-file-policy.mjs";

const RULES = [
  {
    id: "research",
    terms: ["research", "latest", "current", "benchmark", "compare providers", "external documentation"],
    paths: [],
  },
  {
    id: "product_design",
    terms: ["ux", "user flow", "design", "interaction", "onboarding", "product experience"],
    paths: [],
  },
  {
    id: "frontend_mobile",
    terms: ["frontend", "mobile", "android", "pwa", "responsive", "layout", "component", "video editor", "audio", "subtitle", "voice over", "voiceover"],
    paths: [/^src\/routes\//, /^src\/components\//, /^public\//],
  },
  {
    id: "backend_api",
    terms: ["backend", "api", "endpoint", "worker", "server", "queue", "request", "response", "background job"],
    paths: [/^src\/routes\/api\./, /^src\/server\//, /^scripts\//],
  },
  {
    id: "integrations",
    terms: ["integration", "github", "cloudflare", "gemini", "groq", "tiktok", "provider", "third party"],
    paths: [/^src\/integrations\//],
  },
  {
    id: "database",
    terms: ["database", "sql", "schema", "rls", "migration", "query", "transaction", "data integrity"],
    paths: [],
  },
  {
    id: "application_security",
    terms: ["security", "auth", "secret", "token", "permission", "injection", "trust boundary", "privacy", "threat"],
    paths: [/^\.github\/agents\/.*security/i, /(^|\/)(?:auth|security)(?:\/|\.|-)/i],
  },
  {
    id: "test_engineering",
    terms: ["test", "tests", "regression", "coverage", "e2e", "browser test", "flaky", "ci failure", "quality gate"],
    paths: [/(?:\.test\.|\.spec\.)/, /^e2e\//, /^tests?\//],
  },
  {
    id: "accessibility",
    terms: ["accessibility", "a11y", "screen reader", "keyboard navigation", "contrast", "captions", "reduced motion"],
    paths: [],
  },
  {
    id: "performance",
    terms: ["performance", "fps", "latency", "memory", "bundle size", "throughput", "render time", "optimization"],
    paths: [],
  },
  {
    id: "devops",
    terms: ["workflow", "ci", "cd", "deployment", "deploy", "infrastructure", "environment", "runner"],
    paths: [/^\.github\/agents\//, /^scripts\//],
  },
  {
    id: "observability",
    terms: ["logging", "metrics", "tracing", "monitoring", "alert", "diagnostic", "incident", "slo"],
    paths: [],
  },
  {
    id: "documentation",
    terms: ["documentation", "docs", "guide", "runbook", "architecture record", "release notes"],
    paths: [/^docs\//, /\.md$/i],
  },
  {
    id: "data_engineering",
    terms: ["analytics", "pipeline", "metadata", "event schema", "data transformation", "reporting", "retention"],
    paths: [],
  },
  {
    id: "app_audit",
    terms: ["audit", "repository-wide", "whole application", "full application review", "comprehensive review"],
    paths: [],
  },
];



function normalizePlan(plan) {
  if (!plan || plan.continue !== true || typeof plan.goal !== "string" ||
      !Array.isArray(plan.files_to_change) || !Array.isArray(plan.acceptance_criteria)) {
    throw new Error("Specialist routing requires a validated, actionable PM plan.");
  }
  for (const path of plan.files_to_change) {
    if (!isAllowedAgentPath(path)) {
      throw new Error("Specialist routing rejected a protected or unsupported path: " + String(path));
    }
  }
  return {
    goal: plan.goal,
    acceptanceCriteria: plan.acceptance_criteria,
    files: plan.files_to_change,
  };
}

function matchTerms(text, terms) {
  const normalized = text.toLowerCase();
  return terms.filter((term) => normalized.includes(term));
}

export function routeSpecialists(plan, registry) {
  const normalized = normalizePlan(plan);
  const coreAgents = (registry?.core_agents || []).map((item) => item.id);
  if (!coreAgents.length) throw new Error("Specialist registry is missing its core agent roster.");
  const available = new Set((registry?.on_demand_specialists || []).map((item) => item.id));
  const taskText = [normalized.goal, ...normalized.acceptanceCriteria].join(" ").toLowerCase();
  const routed = [];

  for (const rule of RULES) {
    if (!available.has(rule.id)) {
      throw new Error("Specialist registry is missing routed role: " + rule.id);
    }
    const matchedTerms = matchTerms(taskText, rule.terms);
    const matchedPaths = normalized.files.filter((file) => rule.paths.some((pattern) => pattern.test(file)));
    const score = matchedTerms.length + matchedPaths.length * 3;
    if (score < 2) continue;
    const evidence = [
      ...matchedPaths.map((path) => "path:" + path),
      ...matchedTerms.map((term) => "term:" + term),
    ].slice(0, 8);
    const specialist = registry.on_demand_specialists.find((item) => item.id === rule.id);
    routed.push({
      id: rule.id,
      trigger: specialist.trigger,
      authority: specialist.authority,
      score,
      confidence: score >= 6 ? "high" : score >= 3 ? "medium" : "low",
      evidence,
    });
  }

  routed.sort((left, right) => right.score - left.score || left.id.localeCompare(right.id));
  return {
    schema_version: 1,
    planner: "deterministic-specialist-router",
    goal: normalized.goal,
    files_to_change: normalized.files,
    core_agents: coreAgents,
    routed_specialists: routed,
    advisory_only: true,
    provider_required: false,
  };
}

export function routeSpecialistsFromFiles(planPath, outputPath = "specialist-routing.json") {
  const plan = JSON.parse(fs.readFileSync(planPath, "utf8"));
  const registry = JSON.parse(fs.readFileSync(new URL("./specialist-registry.json", import.meta.url), "utf8"));
  const result = routeSpecialists(plan, registry);
  fs.writeFileSync(outputPath, JSON.stringify(result, null, 2) + "\n");
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [planPath = "plan.json", outputPath = "specialist-routing.json"] = process.argv.slice(2);
  const result = routeSpecialistsFromFiles(planPath, outputPath);
  console.log(JSON.stringify({
    core_agents: result.core_agents.length,
    routed_specialists: result.routed_specialists.map((item) => item.id),
    provider_required: false,
  }));
}
