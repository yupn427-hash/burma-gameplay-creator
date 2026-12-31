export type VoiceoverLanguage = "my" | "en" | "mixed";

export function estimateVoiceoverSeconds(script: string, language: VoiceoverLanguage): number {
  const trimmed = script.trim();
  if (!trimmed) return 0;
  const burmeseCharacters = (trimmed.match(/[\u1000-\u109F\uAA60-\uAA7F]/g) ?? []).length;
  const englishWords = trimmed.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0;
  const otherWords = trimmed.split(/\s+/).filter(Boolean).length;
  const seconds = language === "my"
    ? burmeseCharacters / 7.5
    : language === "en"
      ? englishWords / 2.6
      : burmeseCharacters / 7.5 + englishWords / 2.6;
  return Math.max(1, Math.ceil(seconds || otherWords / 2.6));
}
