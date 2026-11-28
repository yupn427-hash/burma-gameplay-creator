import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { askJson, schemas } from "./ai.server";

const s = (max = 2000) => z.string().trim().min(1).max(max);

export const aiIdeas = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ game: s(100) }).parse(d))
  .handler(async ({ data }) => (await askJson<{ items: string[] }>(`Give 6 short, creative TikTok gaming video ideas for the game "${data.game}".`, "ideas", schemas.list)).items);

export const aiCaption = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ topic: s(500), tone: s(30) }).parse(d))
  .handler(async ({ data }) => askJson<{ captions: string[]; hashtags: string[] }>(`Write 3 catchy Burmese TikTok captions (with emoji) for a gaming video about: "${data.topic}". Tone: ${data.tone}. Also give 8 relevant hashtags (mix Burmese and English, each starting with #).`, "caption", schemas.caption));

export const aiEditing = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ q: s() }).parse(d))
  .handler(async ({ data }) => (await askJson<{ answer: string }>(`A beginner gaming video editor asks: "${data.q}". Give clear, practical step-by-step advice.`, "answer", schemas.answer)).answer);

export const aiGrowth = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ goal: s(200) }).parse(d))
  .handler(async ({ data }) => (await askJson<{ items: string[] }>(`Give 6 concrete, actionable TikTok growth tips for a Myanmar gaming creator whose goal is: "${data.goal}".`, "growth", schemas.list)).items);
