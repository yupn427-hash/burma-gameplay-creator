import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Bookmark, Check, ExternalLink, Gamepad2, Play, Sparkles, WandSparkles } from "lucide-react";
import { PageHeader } from "@/components/app/ui";
import { getCreatorPreferences } from "@/lib/creator-preferences";

export const Route = createFileRoute("/tiktok-discovery")({
  head: () => ({
    meta: [
      { title: "MOBA Demo Video Lab" },
      { name: "description", content: "MOBA gameplay demo videos with AI content analysis." },
    ],
  }),
  component: Page,
});

type Demo = {
  id: string;
  game: "mlbb" | "hok";
  gameLabel: string;
  title: string;
  creator: string;
  youtubeId: string;
  sourceUrl: string;
  format: string;
  hook: string;
  edit: string;
  takeaway: string;
};

const demos: Demo[] = [
  {
    id: "mlbb-fanny-montage",
    game: "mlbb",
    gameLabel: "Mobile Legends: Bang Bang",
    title: "Fast gameplay montage — Fanny highlights",
    creator: "mrfanny",
    youtubeId: "6es1OS5x36Q",
    sourceUrl: "https://www.youtube.com/watch?v=6es1OS5x36Q",
    format: "Hero highlight / Montage",
    hook: "ပထမ ၁–၂ စက္ကန့်မှာ အကောင်းဆုံး movement ကို အရင်ပြပါ။",
    edit: "Beat နဲ့ကိုက်ညီတဲ့ ဖြတ်တောက်မှု၊ အရေးကြီးတဲ့ moment မှာ zoom နဲ့ caption ထည့်ပါ။",
    takeaway: "ရှည်လျားတဲ့ gameplay အစား အကောင်းဆုံး play ၂–၃ ခုကို အတိုချုံးတင်ဆက်ပါ။",
  },
  {
    id: "hok-chicha-highlight",
    game: "hok",
    gameLabel: "Honor of Kings",
    title: "Player Highlight Showcase — Chicha",
    creator: "Honor of Kings",
    youtubeId: "yfDetQFAfn4",
    sourceUrl: "https://www.youtube.com/watch?v=yfDetQFAfn4",
    format: "Hero showcase / Team fight",
    hook: "Hero ရဲ့ ထူးခြားတဲ့ skill သို့မဟုတ် team-fight moment နဲ့ စတင်ပါ။",
    edit: "Action မစခင် အတိုချုံး setup ပြပြီး highlight ကို အဓိကထားပါ။",
    takeaway: "Hero တစ်ကောင်ချင်းစီအတွက် signature move တစ်ခုကို video theme လုပ်နိုင်ပါတယ်။",
  },
];

function Page() {
  const [language, setLanguage] = useState<"my" | "en">("my");
  const [game, setGame] = useState("all");
  const [saved, setSaved] = useState<string[]>([]);
  const [customDemos, setCustomDemos] = useState<Demo[]>([]);
  const [videoUrl, setVideoUrl] = useState("");
  const [addError, setAddError] = useState("");
  const en = language === "en";
  useEffect(() => {
    const sync = () => setLanguage(getCreatorPreferences().language);
    sync();
    try {
      const stored: unknown = JSON.parse(localStorage.getItem("bgc:demo-video-saved:v1") ?? "[]");
      setSaved(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : []);
    } catch {
      setSaved([]);
    }
    window.addEventListener("bgc-language-change", sync);
    window.addEventListener("bgc:preferences-updated", sync);
    return () => {
      window.removeEventListener("bgc-language-change", sync);
      window.removeEventListener("bgc:preferences-updated", sync);
    };
  }, []);


  const visibleDemos = useMemo(
    () => [...customDemos, ...demos].filter((demo) => game === "all" || demo.game === game),
    [customDemos, game],
  );

  const addVideo = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAddError("");
    try {
      const parsed = new URL(videoUrl.trim());
      const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
      let videoId = "";
      if (host === "youtu.be") videoId = parsed.pathname.split("/").filter(Boolean)[0] ?? "";
      if (["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)) {
        if (parsed.pathname === "/watch") videoId = parsed.searchParams.get("v") ?? "";
        else if (["/shorts/", "/embed/", "/live/"].some((prefix) => parsed.pathname.startsWith(prefix))) {
          videoId = parsed.pathname.split("/").filter(Boolean)[1] ?? "";
        }
      }
      if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) throw new Error("invalid");
      if ([...demos, ...customDemos].some((demo) => demo.youtubeId === videoId)) {
        setAddError(en ? "This video is already in the demo list." : "ဒီ Video ကို စာရင်းထဲမှာ ထည့်ထားပြီးပါပြီ။");
        return;
      }
      const selectedGame = game === "hok" ? "hok" : "mlbb";
      const added: Demo = {
        id: "custom-" + videoId, game: selectedGame,
        gameLabel: selectedGame === "hok" ? "Honor of Kings" : "Mobile Legends: Bang Bang",
        title: en ? "Added gameplay video" : "ကိုယ်တိုင်ထည့်ထားသော Gameplay Video",
        creator: "YouTube", youtubeId: videoId,
        sourceUrl: "https://www.youtube.com/watch?v=" + videoId,
        format: en ? "Community video" : "ထည့်သွင်းထားသော Video",
        hook: "ပထမ ၁–၂ စက္ကန့်မှာ စိတ်ဝင်စားစရာအကောင်းဆုံးအခန်းနဲ့ စတင်ပါ။",
        edit: "အဓိက Action တွေကို တိုတိုနဲ့ ရှင်းရှင်းလင်းလင်း ဖြတ်တောက်ပါ။",
        takeaway: "ဒီ Video ထဲက ထူးခြားတဲ့တင်ဆက်ပုံကို ကိုယ့် Content အတွက် အကြံယူပါ။",
      };
      setCustomDemos((current) => [added, ...current]);
      setVideoUrl("");
    } catch {
      setAddError(en ? "Enter a valid YouTube video, Shorts, or youtu.be link." : "မှန်ကန်တဲ့ YouTube Video၊ Shorts သို့မဟုတ် youtu.be Link ထည့်ပါ။");
    }
  };


  const toggleSave = (demo: Demo) => {
    const next = saved.includes(demo.id)
      ? saved.filter((id) => id !== demo.id)
      : [...saved, demo.id];
    setSaved(next);
    try {
      localStorage.setItem("bgc:demo-video-saved:v1", JSON.stringify(next));
    } catch {
      // The demo library remains usable when browser storage is unavailable.
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={en ? "MOBA Demo Video Lab" : "MOBA Demo Video Lab"}
        desc={en
          ? "Watch selected gameplay examples and get AI-assisted ideas for your own videos."
          : "MOBA Gameplay နမူနာ Video တွေကို ကြည့်ရှုပြီး ကိုယ်ပိုင် Content ဖန်တီးဖို့ AI သုံးသပ်ချက် ရယူပါ။"}
      />

      <section className="panel space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-primary">
            <Gamepad2 className="h-4 w-4" />
            {en ? "DEMO LIBRARY" : "DEMO VIDEO စာကြည့်တိုက်"}
          </div>
          <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[10px] font-bold text-primary">
            {en ? "CURATED EXAMPLES" : "ရွေးချယ်ထားသော နမူနာများ"}
          </span>
        </div>
        <label className="block max-w-sm space-y-1 text-sm font-medium">
          {en ? "Filter by game" : "ဂိမ်းအလိုက် ရွေးချယ်ရန်"}
          <select className="field" value={game} onChange={(event) => setGame(event.target.value)}>
            <option value="all">{en ? "All available demos" : "ရရှိနိုင်သော Demo အားလုံး"}</option>
            <option value="mlbb">Mobile Legends: Bang Bang</option>
            <option value="hok">Honor of Kings</option>
          </select>
        </label>
      </section>

      <section className="panel space-y-3">
        <div>
          <h2 className="text-sm font-bold">{en ? "Add a demo video" : "Demo Video အသစ်ထည့်ရန်"}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{en ? "Paste any public YouTube video or Shorts link to add it to this session." : "အများပြည်သူကြည့်ရှုနိုင်တဲ့ YouTube Video သို့မဟုတ် Shorts Link ကို ထည့်နိုင်ပါတယ်။"}</p>
        </div>
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={addVideo}>
          <input className="field min-w-0 flex-1" type="url" value={videoUrl} onChange={(event) => setVideoUrl(event.target.value)} placeholder="https://www.youtube.com/watch?v=..." aria-label={en ? "YouTube video URL" : "YouTube Video Link"} />
          <button className="btn btn-primary shrink-0" type="submit">{en ? "Add video" : "Video ထည့်ရန်"}</button>
        </form>
        {addError && <p role="alert" className="text-xs text-destructive">{addError}</p>}
        {customDemos.length > 0 && <p className="text-xs text-muted-foreground">{en ? customDemos.length + " custom video(s) added in this session." : "ဒီ Session မှာ Video " + customDemos.length + " ခု ထည့်ထားပါတယ်။"}</p>}
      </section>

      <div className="rounded-xl border border-sky-400/20 bg-sky-400/[.06] p-3 text-xs leading-5 text-muted-foreground">
        <div className="mb-1 flex items-center gap-2 font-bold text-sky-300">
          <Sparkles className="h-4 w-4" />
          {en ? "AI demo mode" : "AI Demo Mode"}
        </div>
        {en
          ? "These are selected public video examples, not a live TikTok trend feed. No live TikTok metrics or viral ranking is claimed. AI notes are creative suggestions based on the visible video format."
          : "ဒီ Video တွေဟာ အများပြည်သူကြည့်ရှုနိုင်တဲ့ နမူနာတွေကို ရွေးချယ်ဖော်ပြထားတာပါ။ TikTok Live Trend သို့မဟုတ် Viral Ranking မဟုတ်ပါ။ AI သုံးသပ်ချက်တွေက Video ပုံစံအပေါ် အခြေခံထားတဲ့ Content ဖန်တီးမှု အကြံပြုချက်များသာ ဖြစ်ပါတယ်။"}
      </div>

      <section className="grid gap-5 xl:grid-cols-2">
        {visibleDemos.map((demo) => {
          const isSaved = saved.includes(demo.id);
          return (
            <article key={demo.id} className="panel min-w-0 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-primary">{demo.gameLabel}</p>
                  <h2 className="mt-1 text-base font-bold">{demo.title}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">{en ? "Creator / Channel" : "ဖန်တီးသူ / Channel"}: {demo.creator}</p>
                </div>
                <button type="button" className={`btn ${isSaved ? "btn-primary" : "btn-secondary"} shrink-0`} onClick={() => toggleSave(demo)}>
                  {isSaved ? <Check className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
                  {isSaved ? (en ? "Saved" : "သိမ်းပြီး") : (en ? "Save" : "သိမ်းရန်")}
                </button>
              </div>

              <div className="aspect-video overflow-hidden rounded-xl bg-black">
                <iframe
                  className="h-full w-full"
                  src={`https://www.youtube-nocookie.com/embed/${demo.youtubeId}`}
                  title={demo.title}
                  loading="lazy"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="rounded-full bg-secondary px-2.5 py-1 font-semibold text-secondary-foreground">{en ? (demo.game === "mlbb" ? "Hero highlight / Montage" : "Hero showcase / Team fight") : demo.format}</span>
                <a className="inline-flex items-center gap-1 text-primary hover:underline" href={demo.sourceUrl} target="_blank" rel="noreferrer">
                  <Play className="h-3.5 w-3.5" /> {en ? "Open original video" : "မူရင်း Video ကြည့်ရန်"} <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="space-y-3 rounded-xl border border-primary/15 bg-primary/[.04] p-3">
                <h3 className="flex items-center gap-2 text-sm font-bold text-primary">
                  <WandSparkles className="h-4 w-4" />
                  {en ? "AI content breakdown" : "AI Content သုံးသပ်ချက်"}
                </h3>
                <div className="space-y-2 text-xs leading-5">
                  <p><strong>{en ? "Opening hook" : "အစပိုင်း Hook"}:</strong> {en ? (demo.game === "mlbb" ? "Open with the strongest movement in the first 1–2 seconds." : "Start with a distinctive hero skill or team-fight moment.") : demo.hook}</p>
                  <p><strong>{en ? "Editing style" : "Editing ပုံစံ"}:</strong> {en ? (demo.game === "mlbb" ? "Cut to the beat and add a brief zoom or caption at key moments." : "Set up the action briefly, then keep the highlight as the focus.") : demo.edit}</p>
                  <p><strong>{en ? "Creator takeaway" : "အသုံးချနိုင်မည့် အချက်"}:</strong> {en ? (demo.game === "mlbb" ? "Build a short video around two or three standout plays." : "Build each video around one signature move for the featured hero.") : demo.takeaway}</p>
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {visibleDemos.length === 0 && (
        <div className="panel py-10 text-center text-sm text-muted-foreground">
          {en ? "No demo videos are available for this game yet." : "ဒီဂိမ်းအတွက် Demo Video မရှိသေးပါ။"}
        </div>
      )}
    </div>
  );
}
