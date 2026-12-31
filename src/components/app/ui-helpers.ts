import { useEffect, useState } from "react";
import { getCreatorPreferences } from "@/lib/creator-preferences";

export type ResultLanguage = "my" | "en";

export function useUiLanguage(): ResultLanguage {
  const [language, setLanguage] = useState<ResultLanguage>("my");
  useEffect(() => {
    const sync = () => setLanguage(getCreatorPreferences().language);
    sync();
    window.addEventListener("bgc-language-change", sync);
    window.addEventListener("bgc:preferences-updated", sync);
    return () => {
      window.removeEventListener("bgc-language-change", sync);
      window.removeEventListener("bgc:preferences-updated", sync);
    };
  }, []);
  return language;
}

export function localizeBilingual(value: string, language: ResultLanguage) {
  const match = value.match(/English:\s*([\s\S]*?)\s*မြန်မာဘာသာ:\s*([\s\S]*)/i);
  if (!match) return value;
  return (language === "my" ? match[2] : match[1]).trim();
}

export function seo(title: string, description: string) {
  const t = `${title} | MY GAMING AI AGENT`;
  return { meta: [
    { title: t }, { name: "description", content: description },
    { property: "og:title", content: t }, { property: "og:description", content: description },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] };
}
