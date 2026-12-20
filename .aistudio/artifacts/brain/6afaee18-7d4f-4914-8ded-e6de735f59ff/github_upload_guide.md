# GitHub ထဲ တင်ရမည့် ဖိုင်စာရင်း (Cloudflare Update အတွက်)

AI Studio ရဲ့ အပေါ်ညာဘက် မီနူး (**⋮**) → **Download app** ကို နှိပ်ပြီး ZIP ဖိုင် ဒေါင်းလုဒ်ဆွဲပြီးနောက် အောက်ပါ ဖိုင်တွေကို `yupn427-hash/burma-gameplay-creator` GitHub repo ထဲ တင်ပေးပါ။

## ၁။ Voice-over Studio, Subtitle Studio နဲ့ App အတွက် ဖိုင်များ

### `src/` ဖိုင်တွဲ
- `src/server.ts`
- `src/routeTree.gen.ts`

### `src/routes/` ဖိုင်တွဲ
- `src/routes/__root.tsx`
- `src/routes/index.tsx`
- `src/routes/voiceover.tsx`
- `src/routes/voiceover.test.tsx`
- `src/routes/subtitle-studio.tsx`
- `src/routes/subtitle-studio.test.tsx`
- `src/routes/api.agent-tasks.ts`
- `src/routes/api.agent-tasks.test.tsx`

### `src/lib/` ဖိုင်တွဲ
- `src/lib/recap-studio.ts`
- `src/lib/recap-studio.test.ts`
- `src/lib/agent-team-local.ts`
- `src/lib/agent-team-local.test.ts`
- `src/lib/subtitle-local.ts`
- `src/lib/subtitle-local.test.ts`
- `src/lib/voiceover-local-audio.ts`
- `src/lib/voiceover-local-audio.test.ts`

### `public/` ဖိုင်တွဲ
- `public/sw.js`

---

## ၂။ ဖုန်းကနေ GitHub ထဲ အလွယ်ဆုံး တင်နည်း (GitHub Web)
1. ဖုန်း Chrome မှာ `github.com/yupn427-hash/burma-gameplay-creator` ကို ဖွင့်ပါ။
2. ဥပမာ `src/routes` ဖိုင်တွဲထဲ ဝင်ပါ → ညာဘက်အပေါ် **Add file** → **Upload files** ကို နှိပ်ပါ။
3. AI Studio က ဒေါင်းထားတဲ့ ZIP ကို ဖြည်ပြီး `src/routes/` ထဲက ဖိုင်တွေကို ရွေးတင်ပါ → **Commit changes** နှိပ်ပါ။
4. အလားတူ `src/lib/`, `src/`, `public/` ဖိုင်တွဲတွေထဲ တစ်ခုချင်းစီ တင်ပေးလိုက်ရင် Cloudflare က အလိုအလျောက် Build ပြီး Live တင်ပေးပါမယ်။
5. *(ရွေးချယ်နိုင်)* Agent Team workflow အသစ်တွေပါ ထည့်ချင်ရင် `docs/agent-task-center-setup.md` နဲ့ `.github/` ဖိုင်တွဲထဲက ဖိုင်တွေကိုပါ GitHub ဝက်ဘ်ဆိုက်ကနေ တိုက်ရိုက် Upload လုပ်နိုင်ပါတယ်။
