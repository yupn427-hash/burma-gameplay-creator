# Resumable AI Agent Team Execution

## What is checkpointed

The AI Agent Team uses GitHub Actions job boundaries as task checkpoints. Completed jobs remain completed when the owner reruns only failed jobs in the same workflow run.

The workflow retains its stage artifacts for 30 days and allows same-name artifacts to be overwritten safely when a failed job is retried. The task branch and every committed change remain in GitHub independently of the Actions artifact retention window.

The Debugger also commits and pushes each accepted repair attempt before asking the model for another repair. If a later model call is rate-limited or the runner stops, the next failed-job rerun checks out the latest branch commit and runs the tests before requesting another patch.

## Resume after a provider quota or transient failure

1. Wait until the affected free-tier provider can accept requests again. Do not create a second Issue or apply the run label again for the same task.
2. Open the repository on GitHub.
3. Open **Actions**, then select the failed **AI Agent Team** run for the task.
4. Select **Re-run jobs**, then **Re-run failed jobs**.
5. Do not select **Re-run all jobs**. Successful upstream stages and their artifacts are already checkpoints; rerunning all jobs would spend provider quota again.
6. Review the new run result and the Release PR. Merge and production deployment remain owner-controlled.

On Android, these are the same steps in Chrome or the GitHub mobile web view; the repository's Actions page is the source of truth.

## Important boundaries

- This is a same-workflow-run resume mechanism, not an always-on scheduler. The original run must still be eligible for GitHub's rerun operation.
- Stage artifacts are retained for 30 days. Repository-level Actions retention settings may impose a shorter maximum.
- A failed job starts again from that job's entry point. Successful earlier jobs are not repeated. Work inside a failed job is resumable only when it has been committed to the task branch or uploaded as a stage artifact.
- Debugger repair attempts are committed individually. Other stages remain job-level checkpoints; their in-progress, uncommitted local state is not guaranteed to survive a runner failure.
- Peer Consultation is advisory and may be skipped or unavailable without blocking the bounded Recovery path.
- Provider limits remain authoritative. This design does not increase quotas, bypass rate limits, switch to paid plans, or guarantee immediate completion.
- A task is not complete until the required QA and Security gates pass and a Release PR is available. The workflow does not auto-merge or deploy.
