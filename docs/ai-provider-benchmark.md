# AI Provider Benchmark (opt-in)

သီးခြား local testing tool ဖြစ်ပြီး App UI, server route, cron, Supabase write, CI auto-run သို့မဟုတ် deploy မထည့်ပါ။

## စမ်းသပ်မှု
- Provider တစ်ခုစီအတွက် တူညီသော test case ၂၀ ခု
- Burmese/English, game identity, uncertainty, prompt-injection resistance, teen-appropriate advice, editing, analytics, JSON, source honesty
- Deterministic checks: JSON validity, keys, required values, array length, basic script detection, forbidden phrases
- Operational metrics: success/failure, latency, provider-reported tokens
- Factuality, Burmese naturalness, safety/privacy, usefulness တို့ကို လူက 1-5 အမှတ်ပေးရန် report ထဲ rubric ပါဝင်သည်။

**သတိပြုရန်:** Deterministic score သည် factual accuracy သို့မဟုတ် ဘာသာစကားအရည်အသွေးကို အတည်မပြုပါ။ Provider winner ရွေးရန် လူက output များကို တူညီသော rubric ဖြင့် စစ်ဆေးရမည်။ ဤ test များသည် production feature prompt အားလုံးကို အပြည့်အဝ replay မလုပ်ပါ။

## လုပ်ဆောင်ရန်
Bun အသုံးပြု၍ local shell မှသာ run ပါ။ API keys များကို chat သို့မဟုတ် Git ထဲ မထည့်ပါနှင့်။

- Gemini: GEMINI_API_KEY (default model gemini-3.5-flash-lite; GEMINI_MODEL_FAST ဖြင့် override)
- OpenAI: OPENAI_API_KEY နှင့် OPENAI_MODEL_FAST
- Anthropic: ANTHROPIC_API_KEY နှင့် ANTHROPIC_MODEL_FAST
- OpenRouter: OPENROUTER_API_KEY (default openrouter/free; OPENROUTER_MODEL_FAST ဖြင့် override)
- Cloudflare REST: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID (default @cf/zai-org/glm-4.7-flash; CLOUDFLARE_AI_MODEL ဖြင့် override)

Run all configured providers:
```bash
bun run scripts/ai-provider-benchmark.ts
```

Try a small sample first:
```bash
bun run scripts/ai-provider-benchmark.ts --providers=gemini,openai --limit=5
```

Report ကို local artifacts/ ထဲမှာသိမ်းပြီး raw model outputs ပါဝင်သည်။ Private အဖြစ်ထားပါ။ Supabase သို့မဟုတ် App သို့ result မပို့ပါ။ Full run သည် provider ၅ ခု × case ၂၀ = request ၁၀၀ အထိ ဖြစ်နိုင်သည်။ Manual run သာဖြစ်ပြီး cron/CI/production traffic နဲ့ မချိတ်ထားပါ။ Cloudflare ကို REST API ဖြင့်ခေါ်ပြီး production Worker env.AI binding ကို မသုံးပါ။
