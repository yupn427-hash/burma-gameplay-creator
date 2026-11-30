import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CalendarPlus, Check, Copy, Facebook, Save, Sparkles, Video } from "lucide-react";
import { generateContentPackage, saveGeneratedResult, type ContentPackageItem, type ContentPlatform } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { useTask, useCancelableAction } from "@/lib/use-task";
import { LanguageSwitch, PageHeader, Result, RunButton, seo, type ResultLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/ideas")({
  validateSearch: (search: Record<string, unknown>) => ({ game: typeof search.game === "string" ? search.game : "" }),
  head: () => seo("Smart Content Studio", "Gaming creators အတွက် Idea, Script, Caption နှင့် Hashtag များကို တစ်နေရာတည်း ဖန်တီးပါ"),
  component: Page,
});

const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function Page() {
  const { game: presetGame } = Route.useSearch();
  const [game, setGame] = useState(presetGame);
  const [topic, setTopic] = useState("");
  const [audience, setAudience] = useState("");
  const [platform, setPlatform] = useState<ContentPlatform>("both");
  const [duration, setDuration] = useState<"15" | "30" | "60" | "90">("30");
  const [tone, setTone] = useState<"funny" | "competitive" | "professional" | "friendly">("competitive");
  const [language, setLanguage] = useState<ResultLanguage>("my");
  const [plannerDay, setPlannerDay] = useState(localDate());
  const [plannerTime, setPlannerTime] = useState("19:00");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const task = useTask(generateContentPackage, "task:content-package");
  const saveAction = useCancelableAction(saveGeneratedResult);

  useEffect(() => {
    const p = getCreatorPreferences();
    setLanguage(p.language);
    setGame(presetGame || p.game);
    setTone(p.tone === "friendly" ? "friendly" : p.tone);
  }, [presetGame]);

  const generate = () => task.run({ game, topic, audience, platform, duration, tone, language });

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(language === "en" ? `${label} copied.` : `${label} ကူးယူပြီးပါပြီ။`);
    } catch {
      toast.error(language === "en" ? "Could not copy. Check clipboard permission." : "ကူးယူ၍ မရပါ။ Clipboard ခွင့်ပြုချက်ကို စစ်ဆေးပါ။");
    }
  };

  const packageText = (item: ContentPackageItem) => [
    item.title, "", "TITLE OPTIONS", ...item.titleOptions, "", "THUMBNAIL TEXT", ...item.thumbnailTexts, "", "HOOK", item.hook, "", "SCRIPT", item.script, "",
    "CAPTION", item.caption, "", "HASHTAGS", item.hashtags.join(" "), "",
    "CTA", item.cta, "", "TIKTOK", item.tiktokVersion, "", "FACEBOOK REELS", item.facebookVersion,
  ].filter((line) => line !== undefined).join("\n");

  const saveItem = async (item: ContentPackageItem, index: number) => {
    const id = `${index}-${item.title}`;
    setSavingId(id);
    try {
      await saveAction.run("content-package", `${game} · ${item.title}`, JSON.stringify(item, null, 2));
      setSavedIds((current) => [...current, id]);
      toast.success(language === "en" ? "Content package saved to your account." : "Content Package ကို အကောင့်ထဲ သိမ်းပြီးပါပြီ။");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      toast.error(error instanceof Error ? error.message : (language === "en" ? "Could not save." : "သိမ်း၍ မရပါ။"));
    } finally {
      setSavingId(null);
    }
  };

  const addToPlanner = (item: ContentPackageItem) => {
    try {
      const current = JSON.parse(localStorage.getItem("planner") ?? "[]") as Array<Record<string, unknown>>;
      const next = {
        id: Date.now(),
        day: plannerDay,
        time: plannerTime,
        title: item.title,
        done: false,
        platform,
        details: `${item.caption}\n${item.hashtags.join(" ")}`,
      };
      localStorage.setItem("planner", JSON.stringify([...current, next]));
      toast.success(language === "en" ? "Added to Content Planner." : "Content Planner ထဲ ထည့်ပြီးပါပြီ။");
    } catch {
      toast.error(language === "en" ? "Could not update the planner." : "Planner ထဲ ထည့်၍ မရပါ။");
    }
  };

  const en = language === "en";

  return (
    <div className="space-y-5">
      <PageHeader
        title="Smart Content Studio"
        desc="ဂိမ်းအကြောင်းအရာတစ်ခုကနေ Idea၊ Script၊ Caption၊ Hashtag နဲ့ Platform ပုံစံများကို တစ်နေရာတည်း ဖန်တီးပါ။"
      />

      <section className="panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-primary"><Sparkles className="h-4 w-4" /> {en ? "SMART CONTENT BRIEF" : "SMART CONTENT BRIEF"}</div>
            <p className="mt-1 text-xs text-muted-foreground">{en ? "Give the AI enough context to create accurate, record-ready packages." : "အသုံးဝင်ပြီး လက်တွေ့ရိုက်ကူးနိုင်တဲ့ Content ရရှိဖို့ အချက်အလက် ဖြည့်ပါ။"}</p>
          </div>
          <LanguageSwitch value={language} onChange={(next) => { setLanguage(next); task.reset(); }} />
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">
            {en ? "Game name" : "ဂိမ်းအမည်"}
            <input className="field" maxLength={100} placeholder="e.g. Mobile Legends, PUBG Mobile" value={game} onChange={(e) => setGame(e.target.value)} />
          </label>
          <label className="space-y-1 text-sm font-medium">
            {en ? "Target audience (optional)" : "ရည်ရွယ်ထားတဲ့ ပရိသတ် (မဖြည့်လည်းရ)"}
            <input className="field" maxLength={160} placeholder={en ? "e.g. beginner players, casual viewers" : "ဥပမာ - စတင်ကစားသူများ၊ ပေါ့ပေါ့ပါးပါး ကြည့်ရှုသူများ"} value={audience} onChange={(e) => setAudience(e.target.value)} />
          </label>
          <label className="space-y-1 text-sm font-medium md:col-span-2">
            {en ? "Topic / content direction" : "ဗီဒီယို အကြောင်းအရာ / လုပ်ဆောင်လိုသည့်ပုံစံ"}
            <textarea className="field min-h-24" maxLength={240} placeholder={en ? "Describe the gameplay, lesson, challenge, or video series you want to create..." : "ဖန်တီးလိုတဲ့ Gameplay၊ သင်ခန်းစာ၊ Challenge ဒါမှမဟုတ် Video Series အကြောင်း ရေးပါ..."} value={topic} onChange={(e) => setTopic(e.target.value)} />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-sm font-medium">
            {en ? "Platform" : "Platform"}
            <select className="field" value={platform} onChange={(e) => setPlatform(e.target.value as ContentPlatform)}>
              <option value="both">{en ? "TikTok + Facebook Reels" : "TikTok + Facebook Reels"}</option>
              <option value="tiktok">TikTok</option>
              <option value="facebook">Facebook Reels</option>
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">
            {en ? "Video duration" : "ဗီဒီယိုကြာချိန်"}
            <select className="field" value={duration} onChange={(e) => setDuration(e.target.value as typeof duration)}>
              <option value="15">15 {en ? "seconds" : "စက္ကန့်"}</option>
              <option value="30">30 {en ? "seconds" : "စက္ကန့်"}</option>
              <option value="60">60 {en ? "seconds" : "စက္ကန့်"}</option>
              <option value="90">90 {en ? "seconds" : "စက္ကန့်"}</option>
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">
            {en ? "Content tone" : "Content လေသံ"}
            <select className="field" value={tone} onChange={(e) => setTone(e.target.value as typeof tone)}>
              <option value="competitive">{en ? "Competitive / Hype" : "ပြိုင်ဆိုင်မှု / တက်ကြွ"}</option>
              <option value="funny">{en ? "Funny" : "ဟာသ"}</option>
              <option value="professional">{en ? "Professional" : "ကျွမ်းကျင်မှု"}</option>
              <option value="friendly">{en ? "Friendly" : "ဖော်ရွေမှု"}</option>
            </select>
          </label>
          <div className="flex items-end">
            <RunButton onCancel={task.cancel} status={task.status} label={en ? "Generate Content" : "Content ဖန်တီးရန်"} disabled={!game.trim() || !topic.trim()} onClick={generate} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">{en ? "The AI creates 5 different packages. Each includes an idea, hook, recording sequence, script, caption, 8 hashtags, CTA, and platform-specific adaptation." : "AI က မတူညီတဲ့ Content Package ၅ ခု ဖန်တီးပေးမယ်။ တစ်ခုချင်းစီမှာ Idea၊ Hook၊ ရိုက်ကူးရန်အဆင့်များ၊ Script၊ Caption၊ Hashtag ၈ ခု၊ CTA နဲ့ Platform အလိုက် ပြင်ဆင်ချက် ပါဝင်မယ်။"}</p>
      </section>

      <Result status={task.status} error={task.error} onCancel={task.cancel} empty={en ? "Your content packages will appear here after generation." : "Content ဖန်တီးပြီးနောက် ရလဒ်များ ဒီနေရာမှာ ပေါ်လာပါမယ်။"}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-lg font-bold">{en ? "Your Content Packages" : "ဖန်တီးထားသော Content Package များ"}</h2><p className="text-xs text-muted-foreground">{task.data?.length ?? 0} {en ? "packages generated" : "ခု ဖန်တီးပြီးပါပြီ"}</p></div>
          <div className="flex flex-wrap items-center gap-2">
            <input className="field w-auto" type="date" min={localDate()} value={plannerDay} onChange={(e) => setPlannerDay(e.target.value)} aria-label={en ? "Planner date" : "တင်မည့်နေ့စွဲ"} />
            <input className="field w-auto" type="time" value={plannerTime} onChange={(e) => setPlannerTime(e.target.value)} aria-label={en ? "Planner time" : "တင်မည့်အချိန်"} />
          </div>
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          {task.data?.map((item, index) => {
            const id = `${index}-${item.title}`;
            return (
              <article key={id} className="panel space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-primary">CONTENT {String(index + 1).padStart(2, "0")} · {item.format}</span>
                    <h3 className="mt-1 text-lg font-bold">{item.title}</h3>
                  </div>
                  <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-semibold text-primary">{platform === "both" ? "TikTok + Reels" : platform === "tiktok" ? "TikTok" : "Facebook Reels"}</span>
                </div>

                <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg border border-border p-3"><p className="text-[10px] font-bold text-primary">{en ? "Title options" : "ခေါင်းစဉ် အကြံပြုချက် ၅ ခု"}</p><ol className="mt-2 list-decimal space-y-1 pl-4 text-sm">{item.titleOptions.map((title, i) => <li key={i}>{title}</li>)}</ol></div><div className="rounded-lg border border-border p-3"><p className="text-[10px] font-bold text-primary">{en ? "Thumbnail text" : "Thumbnail စာသား ၃ ခု"}</p><ul className="mt-2 space-y-1 text-sm">{item.thumbnailTexts.map((text, i) => <li key={i}>“{text}”</li>)}</ul></div></div>\n                <div className="rounded-lg border border-primary/20 bg-primary/[.06] p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-primary">{en ? "Opening hook" : "စိတ်ဝင်စားစေမည့် အဖွင့်"}</p>
                  <p className="mt-1 text-sm font-semibold leading-6">{item.hook}</p>
                </div>

                <div className="space-y-2 text-sm">
                  <p className="leading-6">{item.concept}</p>
                  <p className="text-xs text-muted-foreground">{item.audienceFit}</p>
                  <div><p className="mb-1 text-xs font-bold text-primary">{en ? "Recording sequence" : "ရိုက်ကူးရန် အစီအစဉ်"}</p><ol className="list-decimal space-y-1 pl-5 text-sm leading-6">{item.sequence.map((step, i) => <li key={i}>{step}</li>)}</ol></div>
                  <p><strong>{en ? "Payoff:" : "အဆုံးသတ်:"}</strong> {item.payoff}</p>
                  <p><strong>{en ? "Editing:" : "တည်းဖြတ်ရန်:"}</strong> {item.editing}</p>
                </div>

                <details className="rounded-lg border border-border p-3">
                  <summary className="cursor-pointer text-sm font-bold">{en ? "Complete script" : "ဗီဒီယို Script"}</summary>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-7">{item.script}</p>
                  <button type="button" className="btn btn-ghost mt-2 px-2 py-1 text-xs" onClick={() => void copyText(item.script, en ? "Script" : "Script")}><Copy className="h-3.5 w-3.5" />{en ? "Copy script" : "Script ကူးရန်"}</button>
                </details>

                <div className="space-y-2 rounded-lg bg-secondary/60 p-3">
                  <p className="text-xs font-bold text-primary">{en ? "Caption" : "Caption"}</p>
                  <p className="whitespace-pre-wrap text-sm leading-6">{item.caption}</p>
                  <button type="button" className="btn btn-ghost px-2 py-1 text-xs" onClick={() => void copyText(item.caption, "Caption")}><Copy className="h-3.5 w-3.5" />{en ? "Copy caption" : "Caption ကူးရန်"}</button>
                  <div className="flex flex-wrap gap-1.5">{item.hashtags.map((tag) => <span key={tag} className="rounded-full border border-primary/20 bg-background px-2 py-1 text-xs text-primary">{tag}</span>)}</div>
                  <button type="button" className="btn btn-ghost px-2 py-1 text-xs" onClick={() => void copyText(item.hashtags.join(" "), "Hashtags")}><Copy className="h-3.5 w-3.5" />{en ? "Copy hashtags" : "Hashtag ကူးရန်"}</button>
                  <p className="text-sm"><strong>CTA:</strong> {item.cta}</p>
                </div>

                {((platform === "both" || platform === "tiktok") && item.tiktokVersion) || ((platform === "both" || platform === "facebook") && item.facebookVersion) ? (
                  <details className="rounded-lg border border-border p-3">
                    <summary className="cursor-pointer text-sm font-semibold">{en ? "Platform versions" : "Platform အလိုက် စာသားများ"}</summary>
                    <div className="mt-3 space-y-3">
                      {(platform === "both" || platform === "tiktok") && item.tiktokVersion && <div><p className="mb-1 flex items-center gap-2 text-xs font-bold"><Video className="h-4 w-4" /> TikTok</p><p className="whitespace-pre-wrap text-sm leading-6">{item.tiktokVersion}</p></div>}
                      {(platform === "both" || platform === "facebook") && item.facebookVersion && <div><p className="mb-1 flex items-center gap-2 text-xs font-bold"><Facebook className="h-4 w-4" /> Facebook Reels</p><p className="whitespace-pre-wrap text-sm leading-6">{item.facebookVersion}</p></div>}
                    </div>
                  </details>
                ) : null}
                <p className="text-xs text-muted-foreground">{en ? "Accuracy check:" : "အချက်အလက် စစ်ဆေးရန်:"} {item.accuracyNote}</p>

                <div className="flex flex-wrap gap-2 border-t border-border pt-3">
                  <button type="button" className="btn btn-ghost text-xs" onClick={() => void copyText(packageText(item), en ? "Content package" : "Content Package")}><Copy className="h-4 w-4" />{en ? "Copy all" : "အားလုံးကူးရန်"}</button>
                  <button type="button" className="btn btn-ghost text-xs" disabled={savingId === id || savedIds.includes(id)} onClick={() => void saveItem(item, index)}>{savedIds.includes(id) ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}{savedIds.includes(id) ? (en ? "Saved" : "သိမ်းပြီး") : (en ? "Save" : "သိမ်းရန်")}</button>
                  {savingId === id && <button type="button" className="btn btn-ghost text-xs" onClick={() => { saveAction.cancel(); setSavingId(null); }}>{en ? "Cancel save" : "သိမ်းမှုရပ်ရန်"}</button>}
                  <button type="button" className="btn btn-primary text-xs" onClick={() => addToPlanner(item)}><CalendarPlus className="h-4 w-4" />{en ? "Add to Planner" : "Planner ထဲထည့်ရန်"}</button>
                </div>
              </article>
            );
          })}
        </div>
      </Result>
    </div>
  );
}
