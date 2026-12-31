// Single-line JSON logs so Cloudflare Workers Logs can filter by level/event
// instead of free-text console messages. Never log secrets or tokens here.
export type LogFields = Record<string, string | number | boolean | null | undefined>;

function emit(level: "error" | "warn" | "info", event: string, fields: LogFields = {}): void {
  const entry: Record<string, unknown> = { level, event, ts: new Date().toISOString() };
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) entry[key] = value;
  }
  const line = JSON.stringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

export function logError(event: string, error?: unknown, fields: LogFields = {}): void {
  emit("error", event, {
    ...fields,
    errorName: error instanceof Error ? error.name : error === undefined ? undefined : "UnknownError",
    errorMessage: error instanceof Error ? error.message.slice(0, 300) : undefined,
  });
}

export function logWarn(event: string, fields: LogFields = {}): void {
  emit("warn", event, fields);
}

export function logInfo(event: string, fields: LogFields = {}): void {
  emit("info", event, fields);
}
