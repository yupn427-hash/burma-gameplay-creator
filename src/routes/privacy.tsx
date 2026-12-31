import { createFileRoute, Link } from "@tanstack/react-router";
import { seo, useUiLanguage } from "@/components/app/ui-helpers";

export const Route = createFileRoute("/privacy")({
  head: () => seo("Privacy Policy", "How Burma Gameplay Creator handles account and video data."),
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
        <p>{tx("ဤမူဝါဒသည် ဝက်ဘ်ဆိုက်နှင့် ရွေးချယ်အသုံးပြုနိုင်သော TikTok ချိတ်ဆက်မှုကို အသုံးပြုသည့်အခါ Burma Gameplay Creator က အချက်အလက်များကို မည်သို့ကိုင်တွယ်သည်ကို ရှင်းပြထားသည်။ ဝန်ဆောင်မှုအတွက် မလိုအပ်သော အချက်အလက်များကို မပေးပို့ပါနှင့်။", "This policy explains how Burma Gameplay Creator handles information when you use the website and its optional TikTok connection. Please do not submit information that is not needed to use the service.")}</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၂။ ကိုင်တွယ်သည့် အချက်အလက်များ", "2. Information processed")}</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>TikTok account information:</strong> if you authorize the connection, the app receives basic profile information made available by TikTok, such as your display name and account identifier.</li>
          <li><strong>Authorization credentials:</strong> OAuth access and refresh tokens needed to maintain the connection. These are stored in the app's Cloudflare Workers KV session store and are not displayed as profile information.</li>
          <li><strong>Videos you choose to upload:</strong> when you submit a video through the TikTok upload feature, the video is transmitted to TikTok for its upload/inbox workflow. The app's upload endpoint processes the file to send it to TikTok; it is not intended as a video hosting service.</li>
          <li><strong>Technical information:</strong> the website or hosting provider may process standard request and security information needed to operate and protect the service.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၃။ အချက်အလက်အသုံးပြုပုံ", "3. How information is used")}</h2>
        <p>Information is used to provide the website, connect your TikTok account, show basic connection status, send a video upload request you initiate, maintain service security, and troubleshoot technical problems. We do not use TikTok account information to build advertising profiles.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၄။ အချက်အလက်မျှဝေမှု", "4. Sharing")}</h2>
        <p>When you connect TikTok or request a video upload, the relevant information is shared with TikTok as needed to perform that action. The website is hosted using Cloudflare infrastructure. We do not sell personal information. TikTok and infrastructure providers process information under their own terms and privacy policies.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၅။ သိမ်းဆည်းထားမှုနှင့် ဖျက်သိမ်းမှု", "5. Retention and deletion")}</h2>
        <p>OAuth credentials are kept while needed to maintain your connection. Use the app's disconnect feature to revoke the TikTok connection and remove the app's stored session when available. Video files submitted for upload are processed for the upload request and are not intended to be retained as a hosted library by this app. Some technical records may remain with service providers for a limited period under their operational and security practices.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၆။ လုံခြုံရေး", "6. Security")}</h2>
        <p>Reasonable technical measures are used to protect the service and its stored credentials. No internet service or method of storage can be guaranteed completely secure. Keep your device and accounts secure, and never send passwords, Client Secrets, or access tokens to support.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၇။ ကလေးသူငယ်များ၏ ကိုယ်ရေးလုံခြုံမှု", "7. Children's privacy")}</h2>
        <p>The service is not intended to bypass age restrictions. Users must meet applicable legal requirements and TikTok's minimum-age rules. Where parental or guardian consent is required by law, it must be obtained before using the service.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၈။ သင့်ရွေးချယ်ခွင့်များနှင့် ဆက်သွယ်ရန်", "8. Your choices and contact")}</h2>
        <p>You can choose not to connect TikTok and can disconnect it through app settings when available. For privacy questions or requests about your information, contact the project maintainer through the <a className="text-primary underline" href="https://github.com/yupn427-hash/burma-gameplay-creator/issues">project support page</a>.</p>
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
