import { createFileRoute, Link } from "@tanstack/react-router";
import { seo, useUiLanguage } from "@/components/app/ui-helpers";

export const Route = createFileRoute("/terms")({
  head: () => seo("Terms of Service", "Terms for using Burma Gameplay Creator."),
  component: TermsOfService,
});

function TermsOfService() {
  const en = useUiLanguage() === "en";
  const tx = (my: string, english: string) => en ? english : my;
  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-10 text-sm leading-7 text-foreground">
      <div>
        <p className="text-xs uppercase tracking-widest text-primary">Burma Gameplay Creator</p>
        <h1 className="mt-2 text-3xl font-bold">{tx("အသုံးပြုမှု စည်းမျဉ်းများ", "Terms of Service")}</h1>
        <p className="mt-2 text-muted-foreground">Last updated: November 28, 2026</p>
      </div>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၁။ ဝန်ဆောင်မှုအကြောင်း", "1. About the service")}</h2>
        <p>Burma Gameplay Creator is a tool for preparing gaming content and, when the relevant integration is available, sending a video to the user's TikTok account as a draft for review. The service does not promise that TikTok will accept, process, publish, or retain any upload. Publishing and final editing are controlled by TikTok and the user.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၂။ အသုံးပြုခွင့်နှင့် အကောင့်များ", "2. Eligibility and accounts")}</h2>
        <p>You must be legally able to use this service and meet TikTok's own age, account, and regional requirements to connect a TikTok account. If you are under the age of legal majority where you live, you may use the service only with the permission and supervision of a parent or legal guardian where required. Do not try to bypass age or account restrictions.</p>
        <p>You are responsible for keeping your accounts secure and for activity carried out through your accounts. Never share your passwords or access tokens.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၃။ ခွင့်ပြုထားသော အသုံးပြုမှုနှင့် အကြောင်းအရာ", "3. Acceptable use and content")}</h2>
        <p>Use the service lawfully and respectfully. You must have the rights and permissions needed for videos, audio, images, and other material you submit. Do not upload content that infringes another person's rights, violates applicable law, or breaches TikTok's terms or community rules.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၄။ TikTok ချိတ်ဆက်မှု", "4. TikTok integration")}</h2>
        <p>Connecting TikTok is optional and subject to TikTok's authorization flow, API availability, and platform policies. The app requests only the permissions shown during authorization. Video upload through the current integration is intended to send content to TikTok's upload/inbox workflow for the user to review and finish in TikTok; it is not a promise of automatic public posting.</p>
        <p>TikTok is a separate service. Its features, availability, decisions, and terms are outside our control. You must also follow TikTok's applicable terms and policies.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၅။ ဝန်ဆောင်မှုရရှိနိုင်မှုနှင့် ကန့်သတ်ချက်များ", "5. Availability and disclaimers")}</h2>
        <p>The service is provided on an “as is” and “as available” basis. Features may change, be interrupted, or be unavailable. We do not guarantee uninterrupted operation, error-free results, audience reach, or content performance.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၆။ အသုံးပြုမှုရပ်ဆိုင်းခြင်း", "6. Suspension and termination")}</h2>
        <p>Stop using the service if you do not agree to these terms. You can disconnect TikTok through the app's settings when that feature is available. We may restrict access where reasonably necessary to protect the service, users, or comply with law.</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">{tx("၇။ ပြင်ဆင်မှုများနှင့် ဆက်သွယ်ရန်", "7. Changes and contact")}</h2>
        <p>These terms may be updated as the service changes. The latest version will be published on this page. For questions or requests, contact the project maintainer through the <a className="text-primary underline" href="https://github.com/yupn427-hash/burma-gameplay-creator/issues">project support page</a>.</p>
      </section>

      <div className="border-t border-border pt-4">
        <Link to="/" className="text-primary underline">{tx("ပင်မစာမျက်နှာသို့ ပြန်ရန်", "Back to Burma Gameplay Creator")}</Link>
        <span className="mx-2 text-muted-foreground">·</span>
        <Link to="/privacy" className="text-primary underline">{tx("ကိုယ်ရေးလုံခြုံမှု မူဝါဒ", "Privacy Policy")}</Link>
      </div>
    </main>
  );
}
