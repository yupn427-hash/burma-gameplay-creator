# Agent Team Guide / ကိုယ်စားလှယ်အဖွဲ့ လမ်းညွှန်

This guide outlines the standard workflow for the AI agent team, covering issue preparation, plan approval, draft pull requests, quality assurance (QA) checks, and merging responsibilities.
ဤလမ်းညွှန်ချက်သည် AI ကိုယ်စားလှယ်အဖွဲ့ (Agent Team) အတွက် ပုံမှန်လုပ်ငန်းစဉ်များကို ဖော်ပြထားပြီး ပြဿနာပြင်ဆင်ခြင်း၊ အစီအစဉ်အတည်ပြုခြင်း၊ မူကြမ်း ပူလ်အင်တောင်း (Draft PR) ဖန်တီးခြင်း၊ အရည်အသွေးစစ်ဆေးခြင်း (QA) နှင့် ပေါင်းစည်းခြင်း (Merge) တာဝန်များကို လွှမ်းခြုံထားပါသည်။

---

## 1. Issue Preparation & `agent:ready` Label / ပြဿနာပြင်ဆင်ခြင်းနှင့် `agent:ready` တံဆိပ်

- **English:** Once an issue is fully specified and ready for implementation, apply the `agent:ready` label to signal to the agent team that it can be picked up.
- **Burmese:** ပြဿနာကို အသေးစိတ်သတ်မှတ်ပြီး လုပ်ဆောင်ရန် အသင့်ဖြစ်ပြီဆိုလျှင် `agent:ready` တံဆိပ်ကို ထည့်သွင်းပါ။ ၎င်းသည် ကိုယ်စားလှယ်အဖွဲ့က စတင်လုပ်ဆောင်နိုင်ပြီဖြစ်ကြောင်း ညွှန်ပြပါသည်။

---

## 2. Plan Approval via `/agent approve` / `/agent approve` ဖြင့် အစီအစဉ်အတည်ပြုခြင်း

- **English:** The agent will propose an implementation plan. A maintainer or authorized user must review and comment `/agent approve` to authorize the agent to proceed with implementation.
- **Burmese:** ကိုယ်စားလှယ်က အကောင်အထည်ဖော်မည့် အစီအစဉ်ကို တင်ပြပါမည်။ တာဝန်ခံ သို့မဟုတ် အခွင့်အာဏာရှိသူက ပြန်လည်စစ်ဆေးပြီး အကောင်အထည်ဖော်ရန် ခွင့်ပြုချက်ပေးရန် `/agent approve` ဟု မှတ်ချက်ရေးသားရပါမည်။

---

## 3. Draft Pull Request & QA Checks / မူကြမ်း Pull Request နှင့် အရည်အသွေးစစ်ဆေးမှုများ

- **English:** After implementation, the agent will open a Draft Pull Request. Automated CI checks will run, including:
  - Vitest (Unit Tests)
  - Playwright (E2E Tests)
  - Typechecks & Linting
- **Burmese:** အကောင်အထည်ဖော်ပြီးနောက် ကိုယ်စားလှယ်က Draft Pull Request တစ်ခုကို ဖွင့်လှစ်ပါမည်။ အောက်ပါ အလိုအလျောက် စစ်ဆေးမှုများ (CI) လုပ်ဆောင်မည်ဖြစ်သည်-
  - Vitest (ယူနစ်စမ်းသပ်မှုများ)
  - Playwright (E2E စမ်းသပ်မှုများ)
  - Typechecks နှင့် Linting

---

## 4. Final Review & Merge by Abigail / Abigail ၏ နောက်ဆုံးသုံးသပ်ချက်နှင့် ပေါင်းစည်းခြင်း

- **English:** Once all QA checks pass and the review is satisfactory, Abigail will perform the final review and merge the pull request into the main branch.
- **Burmese:** QA စစ်ဆေးမှုများ အားလုံးအောင်မြင်ပြီး သုံးသပ်ချက်များ ကျေနပ်လောက်ပါက Abigail က နောက်ဆုံးသုံးသပ်ချက်ကို လုပ်ဆောင်ပြီး ပူလ်အင်တောင်းကို main ဘဏ်သို့ ပေါင်းစည်း (Merge) ပါမည်။
