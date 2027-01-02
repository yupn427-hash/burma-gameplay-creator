import { createFileRoute, Link } from "@tanstack/react-router";
import { seo, useUiLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/privacy")({
  head: () => seo("Privacy Policy", "How Burma Gameplay Creator handles your data."),
  component: PrivacyPolicy,
});

function PrivacyPolicy() {
  const en = useUiLanguage() === "en";
  const tx = (my: string, english: string) => en ? english : my;
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-10 text-sm leading-7 text-foreground">
      <div>
        <p className="text-xs uppercase tracking-widest text-primary">Burma Gameplay Creator</p>
        <h1 className="mt-2 text-3xl font-bold">{tx("ကိုယ်ရေးလုံခြုံမှု မူဝါဒ", "Privacy Policy")}</h1>
        <p className="mt-2 text-muted-foreground">Last updated: November 28, 2026</p>
      </div>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၁။ မူဝါဒအကျုံးဝင်မှု", "1. Scope")}</h2>
        <p>{tx("ဤမူဝါဒသည် ဝက်ဘ်ဆိုက်ကို အသုံးပြုသည့်အခါ Burma Gameplay Creator က အချက်အလက်များကို မည်သို့ကိုင်တွယ်သည်ကို ရှင်းပြထားသည်။ ဝန်ဆောင်မှုအတွက် မလိုအပ်သော အချက်အလက်များကို မပေးပို့ပါနှင့်။", "This policy explains how Burma Gameplay Creator handles information when you use the website. No account sign-in is required. Please do not submit information that is not needed to use the service.")}</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၂။ ကိုင်တွယ်သည့် အချက်အလက်များ", "2. Information processed")}</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Content you submit to AI tools:</strong> text you enter (for example hero names or voice-over scripts) is processed to generate the result you requested.</li>
          <li><strong>Preferences:</strong> language, game and tone settings are stored locally in your browser.</li>
          <li><strong>Videos you enhance:</strong> video enhancement runs in your browser; the app is not a video hosting service.</li>
          <li><strong>Technical information:</strong> the website or hosting provider may process standard request and security information needed to operate and protect the service.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၃။ အချက်အလက်အသုံးပြုပုံ", "3. How information is used")}</h2>
        <p>Information is used to provide the website and its AI tools, maintain service security and usage limits, and troubleshoot technical problems. We do not build advertising profiles.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၄။ အချက်အလက်မျှဝေမှု", "4. Sharing")}</h2>
        <p>Content submitted to AI tools is processed by the AI and infrastructure providers needed to perform that action. The website is hosted using Cloudflare infrastructure. We do not sell personal information. Providers process information under their own terms and privacy policies.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၅။ သိမ်းဆည်းထားမှုနှင့် ဖျက်သိမ်းမှု", "5. Retention and deletion")}</h2>
        <p>Preferences stay in your browser until you clear site data. Some technical and usage records may remain with service providers for a limited period under their operational and security practices.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၆။ လုံခြုံရေး", "6. Security")}</h2>
        <p>Reasonable technical measures are used to protect the service and its stored credentials. No internet service or method of storage can be guaranteed completely secure. Keep your device secure, and never send passwords or access tokens to support.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၇။ ကလေးသူငယ်များ၏ ကိုယ်ရေးလုံခြုံမှု", "7. Children's privacy")}</h2>
        <p>The service is not intended to bypass age restrictions. Users must meet applicable legal requirements. Where parental or guardian consent is required by law, it must be obtained before using the service.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၈။ သင့်ရွေးချယ်ခွင့်များနှင့် ဆက်သွယ်ရန်", "8. Your choices and contact")}</h2>
        <p>For privacy questions or requests about your information, contact the project maintainer through the <a className="text-primary underline" href="https://github.com/yupn427-hash/burma-gameplay-creator/issues">project support page</a>.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၉။ မူဝါဒပြင်ဆင်မှုများ", "9. Updates")}</h2>
        <p>This policy may be updated when the service or its data practices change. The latest version will be published on this page.</p>
      </section>

      <div className="border-t border-border pt-4">
        <Link to="/" className="text-primary underline">{tx("ပင်မစာမျက်နှာသို့ ပြန်ရန်", "Back to Burma Gameplay Creator")}</Link>
        <span className="mx-2 text-muted-foreground">·</span>
        <Link to="/terms" className="text-primary underline">{tx("အသုံးပြုမှု စည်းမျဉ်းများ", "Terms of Service")}</Link>
      </div>
    </main>
  );
}
