import { Atom, AudioWaveform, Bot, Film } from "lucide-react";

export type NeonLoadingVariant = "ai" | "audio" | "video" | "agent";

const icons = {
  ai: Atom,
  audio: AudioWaveform,
  video: Film,
  agent: Bot,
} as const;

export function NeonLoading({
  variant = "ai",
  label,
  caption,
  compact = false,
}: {
  variant?: NeonLoadingVariant;
  label: string;
  caption?: string;
  compact?: boolean;
}) {
  const Icon = icons[variant];
  const Wrapper = compact ? "span" : "div";
  return (
    <Wrapper className={`neon-loading neon-loading-${variant}${compact ? " neon-loading-compact" : ""}`} role="status" aria-live="polite" aria-label={label}>
      <span className="neon-loading-orbit" aria-hidden="true">
        <Icon className="neon-loading-icon" />
      </span>
      <span className="neon-loading-label">{label}</span>
      {caption && <span className="neon-loading-caption">{caption}</span>}
      <span className="neon-loading-track" aria-hidden="true" />
    </Wrapper>
  );
}
