-- Agent orchestrator QA self-heal sets agent_tasks.state = 'fix_needed'
-- (workers/agent-orchestrator/src/index.ts qaPoll), but the original
-- constraint from 20261231143000 did not allow it, so every cron cycle
-- failed with check violation 23514 and blocked new issues.
alter table public.agent_tasks
  drop constraint if exists agent_tasks_state_check;

alter table public.agent_tasks
  add constraint agent_tasks_state_check
  check (state in (
    'queued',
    'planning',
    'planned_dry_run',
    'implementing',
    'pr_open',
    'fix_needed',
    'done',
    'failed',
    'skipped'
  ));
