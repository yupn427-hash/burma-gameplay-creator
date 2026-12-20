import type { ScriptCaptionSegment } from "./script-captions";

export function parseSubtitleTimestamp(raw: string): number | null {
  const trimmed = raw.trim().replace(",", ".");
  const match = trimmed.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/);
  if (!match) return null;

  const hours = match[1] ? Number.parseInt(match[1], 10) : 0;
  const minutes = Number.parseInt(match[2] ?? "0", 10);
  const seconds = Number.parseInt(match[3] ?? "0", 10);
  const millisRaw = (match[4] ?? "0").padEnd(3, "0");
  const millis = Number.parseInt(millisRaw, 10);

  if (
    !Number.isFinite(hours)
    || !Number.isFinite(minutes)
    || !Number.isFinite(seconds)
    || !Number.isFinite(millis)
    || minutes >= 60
    || seconds >= 60
  ) {
    return null;
  }

  return Number((hours * 3600 + minutes * 60 + seconds + millis / 1000).toFixed(3));
}

function stripCueMarkup(line: string): string {
  return line
    .replace(/<\/?[^>]+>/g, "")
    .replace(/\{\\[^}]+\}/g, "")
    .trim();
}

export function parseSubtitleFileContent(content: string): ScriptCaptionSegment[] {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const segments: ScriptCaptionSegment[] = [];

  let index = 0;
  while (index < lines.length) {
    const rawLine = lines[index] ?? "";
    const trimmed = rawLine.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    if (
      trimmed === "WEBVTT"
      || trimmed.startsWith("WEBVTT ")
      || trimmed.startsWith("WEBVTT\t")
      || trimmed.startsWith("NOTE")
      || trimmed.startsWith("STYLE")
      || trimmed.startsWith("REGION")
    ) {
      index += 1;
      while (index < lines.length && (lines[index] ?? "").trim() !== "") {
        index += 1;
      }
      continue;
    }

    const timeLine = trimmed.includes("-->")
      ? trimmed
      : (lines[index + 1] ?? "").trim().includes("-->")
        ? (lines[++index] ?? "").trim()
        : null;

    if (!timeLine) {
      index += 1;
      continue;
    }

    const arrowParts = timeLine.split("-->");
    if (arrowParts.length !== 2) {
      index += 1;
      continue;
    }

    const startRaw = (arrowParts[0] ?? "").trim();
    const endRaw = (arrowParts[1] ?? "").trim().split(/\s+/)[0] ?? "";
    const start = parseSubtitleTimestamp(startRaw);
    const end = parseSubtitleTimestamp(endRaw);

    index += 1;
    const textLines: string[] = [];
    while (index < lines.length) {
      const candidate = lines[index] ?? "";
      if (candidate.trim() === "") break;
      const cleaned = stripCueMarkup(candidate);
      if (cleaned) textLines.push(cleaned);
      index += 1;
    }

    const text = textLines.join("\n").trim();
    if (start !== null && end !== null && end > start && text) {
      segments.push({ start, end, text });
    }
  }

  return segments
    .slice(0, 600)
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

export function createManualSubtitleSegment(
  existing: ScriptCaptionSegment[],
  currentVideoTime = 0,
  maxDuration = 0,
): ScriptCaptionSegment {
  const lastEnd = existing.length > 0
    ? Math.max(...existing.map((item) => item.end))
    : 0;
  const baseStart = existing.length > 0
    ? lastEnd + 0.1
    : Math.max(0, Number.isFinite(currentVideoTime) ? currentVideoTime : 0);
  const start = Number(baseStart.toFixed(1));
  const rawEnd = start + 3;
  const end = maxDuration > start + 0.2
    ? Number(Math.min(maxDuration, rawEnd).toFixed(1))
    : Number(rawEnd.toFixed(1));

  return { start, end, text: "" };
}
