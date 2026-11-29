/**
 * Round-robin task selection for the daily prompt optimizer.
 * The input order is the recency-ranked task inventory; the cursor prevents
 * the same high-volume tasks from monopolizing every daily run.
 */
export function selectFairTasks(
  tasks: string[],
  lastTask: string | null,
  limit: number,
): string[] {
  const unique = [...new Set(tasks.filter((task) => typeof task === "string" && task.length > 0))];
  if (!Number.isInteger(limit) || limit <= 0 || unique.length === 0) return [];
  const cursorIndex = lastTask ? unique.indexOf(lastTask) : -1;
  const start = cursorIndex >= 0 ? (cursorIndex + 1) % unique.length : 0;
  const count = Math.min(limit, unique.length);
  return Array.from({ length: count }, (_, index) => unique[(start + index) % unique.length]!);
}
