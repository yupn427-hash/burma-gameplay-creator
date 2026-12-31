import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Search, BookOpen, ExternalLink, ShieldCheck, Swords, Sparkles } from "lucide-react";
import { normalizeHeroEntry, searchHeroEncyclopedia } from "@/lib/services";
import { buildHeroComparison } from "@/lib/hero-comparison";
import { findHokGlobalLoreEntry } from "@/lib/hok-global-lore-registry";
import { SUPPORTED_HERO_GAMES, resolveSupportedHeroGame } from "@/lib/hero-game-support";
import { summarizeHeroEvidence } from "@/lib/hero-evidence";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { useTask } from "@/lib/use-task";
import { LanguageSwitch, PageHeader, RunButton, NeonLoading } from "@/components/app/ui";
import { seo, type ResultLanguage } from "@/components/app/ui-helpers";

export const Route = createFileRoute("/encyclopedia")({
  validateSearch: (search: Record<string, unknown>) => ({ game: typeof search.game === "string" ? search.game : "", hero: typeof search.hero === "string" ? search.hero : "" }),
  head: () => seo("Hero Encyclopedia", "Dota 2, MLBB နှင့် Honor of Kings Global Hero များ၏ Lore၊ Skill နှင့် Gameplay အချက်အလက်များကို လေ့လာပါ"),
  component: Page,
});

const OFFICIAL_LORE_PORTALS: { match: string[]; links: { title: string; url: string; note: string }[] }[] = [
  {
    match: ["dota 2", "dota2"],
    links: [
      { title: "Valve — Dota 2 Hero Directory", url: "https://www.dota2.com/heroes", note: "Official hero directory. Use this verified directory to open the selected hero profile; a direct lore URL is not generated unless its exact page is confirmed." },
    ],
  },
  {
    match: ["mobile legends", "mobile legends bang bang", "mlbb"],
    links: [
      { title: "Moonton — Official MLBB Lore", url: "https://play.mobilelegends.com/lore/home", note: "Official hero stories and lore collections." },
    ],
  },
];

function getOfficialLoreLinks(gameName: string, heroName: string) {
  const normalized = gameName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const hero = heroName.trim();
  const heroKey = hero.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

  if (normalized.includes("honor of king") || normalized === "hok") {
    const matchedHero = findHokGlobalLoreEntry(hero);
    return [{
      title: matchedHero
        ? `Honor of Kings Global — ${matchedHero.name} Official Lore`
        : "Honor of Kings Global — Official Hero Directory",
      url: matchedHero?.url ?? "https://world.honorofkings.com/ipworld/en/m/champion.html",
      note: matchedHero
        ? `Official Global hero page (ID ${matchedHero.id}); page title verified on ${matchedHero.verifiedOn ?? "an earlier check"}.`
        : "This hero is not in the verified Global ID registry yet. Open the official Global hero directory; no ID is guessed.",
    }];
  }
  const game = OFFICIAL_LORE_PORTALS.find(({ match }) =>
    match.some((name) => normalized.includes(name) || name.includes(normalized))
  );
  if (!game) return [];

  if (normalized.includes("mobile legends") || normalized === "mlbb") {
    const verifiedHeroSlugs: Record<string, string> = {
      alpha: "Alpha",
      aurora: "Aurora",
      claude: "Claude",
      floryn: "Floryn",
      joy: "Joy",
      layla: "Layla",
      leomord: "Leomord",
      miya: "Miya",
      nana: "Nana",
    };
    const slug = verifiedHeroSlugs[heroKey];
    return slug
      ? [
          { title: `Moonton — ${hero} Official Hero Story`, url: `https://play.mobilelegends.com/lore/hero/${slug}`, note: "Official Moonton hero story page. If it does not load in your browser, use the official lore directory." },
          ...game.links,
        ]
      : game.links;
  }

  if (normalized.includes("dota")) {
    return [game.links[0]];
  }

  return game.links;
}

const FEATURED_HEROES: Record<string, string[]> = {
  "Dota 2": ["Pudge", "Anti-Mage", "Invoker", "Axe", "Crystal Maiden", "Juggernaut"],
  "Mobile Legends: Bang Bang": ["Layla", "Miya", "Alucard", "Gusion", "Fanny", "Tigreal"],
  "Honor of Kings": ["Xiao Qiao", "Arthur", "Diaochan", "Li Bai", "Hou Yi", "Angela"],
};

function Page() {
  const { game: presetGame, hero: presetHero } = Route.useSearch();
  const [game, setGame] = useState(resolveSupportedHeroGame(presetGame)?.canonicalName ?? "Honor of Kings");
  const [hero, setHero] = useState(presetHero);
  useEffect(() => { const p = getCreatorPreferences(); setLanguage(p.language); setGame(resolveSupportedHeroGame(presetGame)?.canonicalName ?? resolveSupportedHeroGame(p.game)?.canonicalName ?? "Honor of Kings"); setHero(presetHero); }, [presetGame, presetHero]);
  const [language, setLanguage] = useState<ResultLanguage>("my");
  const task = useTask(searchHeroEncyclopedia, "task:hero-encyclopedia-v18");
  const compareTask = useTask(searchHeroEncyclopedia, "task:hero-encyclopedia-compare-v18");
  const [compareHero, setCompareHero] = useState("");

  const run = () => {
    if (!game.trim() || !hero.trim()) return;
    compareTask.reset();
    void task.run(game.trim(), hero.trim(), language);
  };

  const runComparison = () => {
    if (!game.trim() || !compareHero.trim() || !task.data) return;
    void compareTask.run(game.trim(), compareHero.trim(), language);
  };

  const entry = task.data ? normalizeHeroEntry(task.data) : task.data;
  const officialLoreLinks = entry ? getOfficialLoreLinks(entry.game || game, entry.hero || hero) : [];
  const selectedGame = entry ? resolveSupportedHeroGame(entry.game) : undefined;
  const evidence = entry && selectedGame ? summarizeHeroEvidence(selectedGame, entry.sources) : undefined;
  const isPlaceholder = (value?: string) => !value?.trim() || value.includes("မပါဝင်ပါ") || value.includes("Not provided by this data source") || value.includes("not included in this data source");
  const hasItems = (items?: string[]) => Boolean(items?.some((item) => !isPlaceholder(item)));
  const hasLore = Boolean(entry && (!isPlaceholder(entry.lore) || entry.loreDetails.keyEvents.length || entry.loreDetails.relationships.length));
  const hasBuild = Boolean(entry && (entry.buildItems?.length || hasItems(entry.build)));
  const section = (title: string, englishTitle: string, items: string[], id?: string) => {
    const visible = items.filter((item) => !isPlaceholder(item));
    if (!visible.length) return null;
    return (
    <section id={id} className="studio-result-card panel scroll-mt-36">
      <h3 className="mb-3 font-display text-base font-bold">{language === "en" ? englishTitle : title}</h3>
      <ul className="space-y-2 text-sm leading-7">{visible.map((item, i) => <li key={i} className="flex gap-2"><span className="text-primary">•</span><span>{item}</span></li>)}</ul>
    </section>
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader title={language === "en" ? "Hero Encyclopedia" : "Hero စွယ်စုံကျမ်း"} desc={language === "en" ? "Find a hero or character by game and explore its details." : "ဂိမ်းနာမည်နဲ့ Hero / Character နာမည်ကို ရှာပြီး အချက်အလက်အသေးစိတ် လေ့လာပါ။"} />
      <div className="studio-module panel space-y-4">
        <div className="mb-1 flex items-center gap-3"><span className="studio-module-icon"><BookOpen className="h-5 w-5"/></span><div><h2 className="text-sm font-extrabold">{language === "en" ? "HERO INTELLIGENCE" : "HERO အချက်အလက်"}</h2><p className="text-xs leading-[1.8] text-muted-foreground">{language === "en" ? "Explore verified lore, abilities and strategic details." : "Hero ရဲ့ Lore၊ Skill နဲ့ အသုံးချနည်းတွေကို တစ်နေရာတည်း လေ့လာပါ။"}</p></div></div><div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">
            <span>{language === "en" ? "Supported game (Global edition)" : "ထောက်ပံ့ထားသော Game (Global Edition)"}</span>
            <select className="field w-full" value={game} onChange={(e) => { setGame(e.target.value); task.reset(); compareTask.reset(); setCompareHero(""); }}>
              {SUPPORTED_HERO_GAMES.map((item) => <option key={item.id} value={item.canonicalName}>{item.canonicalName} — {item.edition}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm font-medium">
            <span>{language === "en" ? "Hero / Character name" : "Hero / Character အမည်"}</span>
            <input className="field w-full" value={hero} onChange={(e) => setHero(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") run(); }} placeholder={(language === "en" ? "e.g. " : "ဥပမာ - ") + (FEATURED_HEROES[game]?.[0] ?? "Pudge")} />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <LanguageSwitch value={language} onChange={setLanguage} />
          <RunButton status={task.status} label={language === "en" ? "Search" : "ရှာဖွေမယ်"} onClick={run} onCancel={task.cancel} />
        </div>
        {!entry && task.status !== "loading" && (
          <div>
            <p className="mb-2 text-xs font-semibold text-muted-foreground">{language === "en" ? "Popular heroes — tap to explore" : "လူကြိုက်များသော Hero များ — နှိပ်ပြီး လေ့လာပါ"}</p>
            <div className="chip-scroll">
              {(FEATURED_HEROES[game] ?? []).map((name) => (
                <button key={name} type="button" className="btn btn-ghost min-h-11 rounded-full px-4 py-2 text-sm" onClick={() => { setHero(name); compareTask.reset(); void task.run(game.trim(), name, language); }}>{name}</button>
              ))}
            </div>
          </div>
        )}
        <p className="text-xs leading-6 text-muted-foreground">{language === "en" ? "Supports Dota 2, MLBB and Honor of Kings Global only. Patch-dependent details are shown as unverified unless a dated official source confirms them. Uncertain images are omitted." : "Dota 2၊ MLBB နဲ့ Honor of Kings Global သုံးမျိုးကိုသာ ထောက်ပံ့ပါတယ်။ Patch ဆိုင်ရာအချက်အလက်ကို ရက်စွဲပါ Official Source မရှိပါက အတည်မပြုရသေးကြောင်း ဖော်ပြပါမယ်။ မသေချာတဲ့ပုံတွေကို မပြပါဘူး။"}</p>
      </div>

      {entry && task.status === "success" && (
        <section id="hero-comparison" className="studio-module panel scroll-mt-36 space-y-3">
          <div>
            <h2 className="font-display text-base font-bold">{language === "en" ? "Compare Heroes" : "Hero နှစ်ယောက် နှိုင်းယှဉ်ရန်"}</h2>
            <p className="mt-1 text-xs leading-6 text-muted-foreground">{language === "en" ? "Compare two heroes from the same game using their returned profile data. Loading the second profile retrieves its game data from the configured public data source. This is not a power score or a guaranteed matchup result." : "ဂိမ်းတစ်ခုတည်းက Hero နှစ်ယောက်ရဲ့ Profile အချက်အလက်ကို ဘေးချင်းယှဉ်ကြည့်နိုင်ပါတယ်။ ဒုတိယ Hero အချက်အလက်ကို သက်ဆိုင်ရာ Game Data Source မှ ထပ်မံရယူပါမယ်။ ဒါဟာ Power Score သို့မဟုတ် ပွဲနိုင်မယ်ဆိုတဲ့ အာမခံချက် မဟုတ်ပါ။"}</p>
          </div>
          <label className="block space-y-1 text-sm font-medium">
            <span>{language === "en" ? "Second hero" : "နှိုင်းယှဉ်မည့် ဒုတိယ Hero"}</span>
            <input className="field w-full" value={compareHero} onChange={(e) => { setCompareHero(e.target.value); compareTask.reset(); }} onKeyDown={(e) => { if (e.key === "Enter") runComparison(); }} placeholder={language === "en" ? "Enter another hero from the selected game" : "ရွေးထားသော Game ထဲက အခြား Hero အမည်ထည့်ပါ"} />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary" disabled={!compareHero.trim() || compareTask.status === "loading"} onClick={runComparison}>{language === "en" ? "Compare" : "နှိုင်းယှဉ်မယ်"}</button>
            {compareTask.status === "loading" && <button type="button" className="btn btn-ghost" onClick={compareTask.cancel}>{language === "en" ? "Cancel" : "ရပ်တန့်ရန်"}</button>}
          </div>
          {compareTask.status === "error" && <div role="alert" className="state-error space-y-3 border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"><p>{compareTask.error}</p><button type="button" className="btn btn-primary" onClick={runComparison}>{language === "en" ? "Try again" : "ပြန်ကြိုးစားရန်"}</button></div>}
          {compareTask.status === "loading" && <NeonLoading variant="ai" label={language === "en" ? "Loading the second hero profile from its game data source..." : "ဒုတိယ Hero ရဲ့ Game Data ကို ရယူနေသည်"} caption={language === "en" ? "Both profiles are compared locally after retrieval; no AI request is used." : "အချက်အလက်ရပြီးနောက် ဖုန်း Browser ထဲမှာပဲ Code နဲ့ နှိုင်းယှဉ်ပါမယ်"} />}
          {compareTask.data && (() => {
            let comparison;
            try {
              comparison = buildHeroComparison(entry, normalizeHeroEntry(compareTask.data));
            } catch (error) {
              return <p role="alert" className="text-sm text-destructive">{error instanceof Error ? error.message : (language === "en" ? "These heroes cannot be compared." : "ဒီ Hero နှစ်ယောက်ကို နှိုင်းယှဉ်၍ မရပါ။")}</p>;
            }
            return (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4">
                    <p className="text-xs font-semibold text-muted-foreground">{language === "en" ? "Hero A" : "Hero A"}</p>
                    <h3 className="mt-1 font-display text-lg font-bold">{comparison.leftHero}</h3>
                  </div>
                  <div className="rounded-2xl border border-border p-4">
                    <p className="text-xs font-semibold text-muted-foreground">{language === "en" ? "Hero B" : "Hero B"}</p>
                    <h3 className="mt-1 font-display text-lg font-bold">{comparison.rightHero}</h3>
                  </div>
                </div>
                {comparison.rows.map((row) => (
                  <section key={row.id} className="rounded-xl border border-border p-3">
                    <h4 className="mb-2 text-sm font-bold">{language === "en" ? row.titleEn : row.titleMy}</h4>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="min-w-0">
                        <p className="mb-1 text-xs font-semibold text-primary">{comparison.leftHero}</p>
                        {row.left.length ? <ul className="space-y-1 text-sm leading-6">{row.left.map((value, index) => <li key={index} className="break-words">• {value}</li>)}</ul> : <p className="text-xs text-muted-foreground">{language === "en" ? "No profile detail returned." : "အချက်အလက် မရရှိပါ။"}</p>}
                      </div>
                      <div className="min-w-0">
                        <p className="mb-1 text-xs font-semibold text-primary">{comparison.rightHero}</p>
                        {row.right.length ? <ul className="space-y-1 text-sm leading-6">{row.right.map((value, index) => <li key={index} className="break-words">• {value}</li>)}</ul> : <p className="text-xs text-muted-foreground">{language === "en" ? "No profile detail returned." : "အချက်အလက် မရရှိပါ။"}</p>}
                      </div>
                    </div>
                  </section>
                ))}
                <p className="text-xs leading-6 text-muted-foreground">{language === "en" ? "This is a profile comparison, not a power score or a guaranteed matchup. Patch-dependent builds and matchup claims still require current official verification." : "ဒီနှိုင်းယှဉ်မှုက Profile အချက်အလက်ကိုသာ ယှဉ်ပြတာဖြစ်ပြီး Hero အားသာချက် သို့မဟုတ် ပွဲနိုင်မည့်ရလဒ်ကို မခန့်မှန်းပါ။ Patch အလိုက် ပြောင်းလဲနိုင်တဲ့ Build နဲ့ Matchup အချက်တွေကို Official Source နဲ့ ထပ်စစ်ဖို့ လိုပါတယ်။"}</p>
              </div>
            );
          })()}
        </section>
      )}

      {task.status === "error" && <div role="alert" className="panel space-y-3 border border-destructive/40 text-sm text-destructive"><p>{language === "en" ? "Could not load hero data. Please check the hero name and try again." : "Hero အချက်အလက် ရယူ၍ မရပါ။ Hero အမည်ကို စစ်ပြီး ပြန်ကြိုးစားပါ။"}</p><button type="button" className="btn btn-primary" onClick={run}>{language === "en" ? "Try again" : "ပြန်ကြိုးစားရန်"}</button></div>}
      {task.status === "loading" && <div className="panel space-y-4" aria-busy="true"><NeonLoading variant="ai" label={language === "en" ? "Retrieving and checking game data..." : "Game Data ကို ရယူပြီး စစ်ဆေးနေသည်"} caption={language === "en" ? "Using the configured public game data source" : "သက်ဆိုင်ရာ Game Data Source မှ အချက်အလက်ရယူနေပါသည်"} /><div className="space-y-3" aria-hidden="true"><div className="skeleton h-40 w-full" /><div className="skeleton h-4 w-2/3" /><div className="skeleton h-4 w-1/2" /><div className="grid gap-3 sm:grid-cols-2"><div className="skeleton h-20" /><div className="skeleton h-20" /></div></div></div>}

      {entry && task.status === "success" && (
        <div className="space-y-4 scroll-smooth">
          <nav aria-label={language === "en" ? "Hero sections" : "Hero အပိုင်းများ"} className="no-scrollbar sticky top-[4.75rem] z-20 -mx-1 flex gap-1 overflow-x-auto rounded-full border border-border bg-background/90 p-1.5 shadow-lg backdrop-blur-xl">
            {[
              { id: "hero-overview", en: "Overview", my: "အကျဉ်း" },
              { id: "hero-lore", en: "Lore", my: "ဇာတ်လမ်း" },
              { id: "hero-skills", en: "Skills", my: "Skill များ" },
              { id: "hero-build", en: "Build", my: "တည်ဆောက်ပုံ" },
              { id: "hero-matchups", en: "Matchups", my: "ယှဉ်ပြိုင်မှု" },
              { id: "hero-patch", en: "Patch", my: "Patch မှတ်ချက်" },
              { id: "hero-sources", en: "Sources", my: "ရင်းမြစ်" },
              { id: "hero-comparison", en: "Compare", my: "နှိုင်းယှဉ်" },
            ].filter((item) => (item.id !== "hero-lore" || hasLore) && (item.id !== "hero-build" || hasBuild) && (item.id !== "hero-matchups" || entry.matchupDetails.length > 0) && (item.id !== "hero-skills" || entry.skills.length > 0) && (item.id !== "hero-sources" || Boolean(evidence))).map((item) => (
              <a key={item.id} href={"#" + item.id} className="flex min-h-11 shrink-0 items-center rounded-full px-3.5 py-2 text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                {language === "en" ? item.en : item.my}
              </a>
            ))}
          </nav>
          <div id="hero-overview" className="studio-result-card panel scroll-mt-36 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary"><BookOpen className="h-4 w-4" /> {entry.game}</div>
            <div className="grid gap-4 sm:grid-cols-[180px_1fr] sm:items-start">
              <div className="relative mx-auto aspect-square w-full max-w-[220px] overflow-hidden rounded-3xl border border-border bg-muted/50 shadow-xl sm:mx-0">
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground">
                  <BookOpen className="h-10 w-10 text-primary/80" />
                  <span className="max-w-full break-words text-sm font-semibold">{entry.hero}</span>
                  <span className="text-xs">{language === "en" ? "Verified portrait unavailable from this source" : "ဒီရင်းမြစ်မှ အတည်ပြုထားသော Hero ပုံ မရရှိသေးပါ"}</span>
                </div>
                {entry.heroImageUrl && <img src={entry.heroImageUrl} alt={entry.hero} loading="lazy" referrerPolicy="no-referrer" className="hero-face-portrait absolute inset-0 z-10 h-full w-full" onError={(e) => { e.currentTarget.style.display = "none"; }} /> }
              </div>
              <div><h2 className="break-words font-display text-2xl font-bold">{entry.hero}</h2>{!isPlaceholder(entry.overview) && <p className="mt-2 text-sm leading-7 text-muted-foreground">{entry.overview}</p>}</div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg bg-muted/50 p-3"><div className="text-xs text-muted-foreground">{language === "en" ? "Role / Class" : "အခန်းကဏ္ဍ"}</div><div className="mt-1 text-sm font-semibold">{entry.role}</div></div>
{!isPlaceholder(entry.difficulty) &&               <div className="rounded-lg bg-muted/50 p-3"><div className="text-xs text-muted-foreground">{language === "en" ? "Difficulty" : "အခက်အခဲအဆင့်"}</div><div className="mt-1 text-sm font-semibold">{entry.difficulty}</div></div>}
            </div>
          </div>

          {hasLore && <section id="hero-lore" className="studio-result-card panel scroll-mt-36 space-y-4">
            <div>
              <h3 className="mb-2 flex items-center gap-2 font-display font-bold"><Sparkles className="h-4 w-4 text-primary" /> {language === "en" ? "Lore / Background" : "ဇာတ်လမ်း နောက်ခံ"}</h3>
              {!isPlaceholder(entry.lore) && <p className="text-sm leading-7">{entry.lore}</p>}
              {!isPlaceholder(entry.loreDetails.spoilerNote) && <p className="mt-2 rounded-lg border border-primary/20 bg-primary/5 p-3 text-xs leading-6 text-muted-foreground">{entry.loreDetails.spoilerNote}</p>}
            </div>
            <details className="rounded-lg border border-border p-3">
              <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">{language === "en" ? "Detailed lore and relationships" : "ဇာတ်လမ်းနောက်ခံ အသေးစိတ်"}</summary>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
              {!isPlaceholder(entry.loreDetails.origin) && <article className="rounded-lg border border-border p-3"><h4 className="mb-2 text-sm font-bold text-primary">{language === "en" ? "Origin & Homeland" : "မူလဇာစ်မြစ်နှင့် မွေးရပ်ဒေသ"}</h4><p className="text-sm leading-7">{entry.loreDetails.origin}</p></article>}
              {!isPlaceholder(entry.loreDetails.earlyLife) && <article className="rounded-lg border border-border p-3"><h4 className="mb-2 text-sm font-bold text-primary">{language === "en" ? "Early Life & Background" : "ငယ်ဘဝနှင့် နောက်ခံအကြောင်း"}</h4><p className="text-sm leading-7">{entry.loreDetails.earlyLife}</p></article>}
              {!isPlaceholder(entry.loreDetails.motivations) && <article className="rounded-lg border border-border p-3"><h4 className="mb-2 text-sm font-bold text-primary">{language === "en" ? "Motivations & Goals" : "ရည်ရွယ်ချက်နှင့် ပန်းတိုင်များ"}</h4><p className="text-sm leading-7">{entry.loreDetails.motivations}</p></article>}
              {!isPlaceholder(entry.loreDetails.personality) && <article className="rounded-lg border border-border p-3"><h4 className="mb-2 text-sm font-bold text-primary">{language === "en" ? "Personality & Character" : "စိတ်နေစိတ်ထားနှင့် ကိုယ်ရည်ကိုယ်သွေး"}</h4><p className="text-sm leading-7">{entry.loreDetails.personality}</p></article>}
              {!isPlaceholder(entry.loreDetails.storyArc) && <article className="rounded-lg border border-border p-3 md:col-span-2"><h4 className="mb-2 text-sm font-bold text-primary">{language === "en" ? "Story Development & Character Arc" : "ဇာတ်လမ်းတိုးတက်မှုနှင့် ပြောင်းလဲလာပုံ"}</h4><p className="text-sm leading-7">{entry.loreDetails.storyArc}</p></article>}
              {!isPlaceholder(entry.loreDetails.currentStatus) && <article className="rounded-lg border border-border p-3 md:col-span-2"><h4 className="mb-2 text-sm font-bold text-primary">{language === "en" ? "Current Story Status" : "ဇာတ်လမ်းအရ လက်ရှိအခြေအနေ"}</h4><p className="text-sm leading-7">{entry.loreDetails.currentStatus}</p></article>}
              </div>
              {entry.loreDetails.keyEvents.length > 0 && <div className="mt-3 rounded-lg border border-border p-3">
              <h4 className="mb-3 text-sm font-bold text-primary">{language === "en" ? "Important Story Events (in order)" : "အရေးကြီးသော ဇာတ်လမ်းဖြစ်ရပ်များ (အစဉ်လိုက်)"}</h4>
              <ol className="space-y-3">{entry.loreDetails.keyEvents.map((event, i) => <li key={i} className="flex gap-3 text-sm leading-7"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">{i + 1}</span><span>{event}</span></li>)}</ol>
            </div>}
            {entry.loreDetails.relationships.length > 0 && <div className="rounded-lg border border-border p-3">
              <h4 className="mb-3 text-sm font-bold text-primary">{language === "en" ? "Important Relationships" : "အရေးကြီးသော ဆက်ဆံရေးများ"}</h4>
              <ul className="space-y-2 text-sm leading-7">{entry.loreDetails.relationships.map((person, i) => <li key={i} className="flex gap-2"><span className="text-primary">•</span><span>{person}</span></li>)}</ul>
              </div>}
            </details>
          </section>}

          <section className="panel">
            <h3 className="mb-2 font-display font-bold">{language === "en" ? "Read the Full Hero Lore" : "Hero Lore အပြည့်အစုံ ဖတ်ရန်"}</h3>
            <p className="mb-3 rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm leading-6 text-foreground">{language === "en" ? "You have reached the end of this hero’s lore summary. To continue reading the complete story, use one of the official links below." : "ဒီနေရာက Hero ရဲ့ Lore အကျဉ်းချုပ် အဆုံးပါ။ ဇာတ်လမ်းအပြည့်အစုံကို ဆက်ဖတ်ချင်ရင် အောက်က Official Link ကို နှိပ်ပါ။"}</p>
            {officialLoreLinks.length ? (
              <ul className="space-y-3 text-sm">
                {officialLoreLinks.map((link) => (
                  <li key={link.url} className="rounded-lg border border-border p-3">
                    <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary hover:underline">{link.title}<ExternalLink className="h-3 w-3" /></a>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{link.note}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{language === "en" ? "No official lore portal is configured for this game yet." : "ဒီဂိမ်းအတွက် Official Lore Link ကို မထည့်ရသေးပါ။"}</p>
            )}
            <p className="mt-3 text-xs leading-5 text-muted-foreground">{language === "en" ? "These official links are checked and curated. Some games provide a direct lore page; where an exact lore URL cannot be confirmed, the link opens the official hero directory instead." : "ဒီ Official Link တွေကို စစ်ဆေးပြီး ရွေးချယ်ထားပါတယ်။ ဂိမ်းအချို့မှာ Lore တိုက်ရိုက်စာမျက်နှာ ရှိပေမယ့် URL အတိအကျ မအတည်ပြုနိုင်တဲ့အခါ Official Hero Directory ကိုသာ ဖွင့်ပေးပါတယ်။"}</p>
          </section>

          {entry.skills.length > 0 && <section id="hero-skills" className="panel scroll-mt-36">
            <h3 className="mb-3 flex items-center gap-2 font-display font-bold"><Swords className="h-4 w-4 text-primary" /> {language === "en" ? "Skills / Abilities" : "Skill များ"}</h3>
            {entry.skills.length ? <div className="space-y-3">
              {entry.skills.map((skill, i) => <div key={i} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-3">{skill.imageUrl && <img src={skill.imageUrl} alt="" loading="lazy" className="h-12 w-12 rounded-lg object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} /> }<h4 className="min-w-0 break-words font-semibold">{skill.name}</h4></div><span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">{skill.type}</span></div>
                <p className="mt-2 text-sm leading-7">{skill.effect}</p>
                {skill.usage && <p className="mt-1 text-sm leading-7 text-muted-foreground"><strong>{language === "en" ? "How to use: " : "အသုံးပြုပုံ - "}</strong>{skill.usage}</p>}
              </div>)}
            </div> : null}
          </section>}

          <div className="grid gap-3 md:grid-cols-2">
            {section("Combo / Play Patterns", "Combo / Play Patterns", entry.combos, "hero-combos")}
            {entry.buildItems?.length ? <section id="hero-build" className="panel scroll-mt-36">
              <div className="mb-3">
                <h3 className="font-display text-base font-bold">{language === "en" ? "Item Build / Equipment" : "Item Build / ပစ္စည်းတည်ဆောက်ပုံ"}</h3>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">{entry.game === "Dota 2" ? (language === "en" ? "Observed purchase counts grouped by game phase, not a fixed recommended build." : "ဝယ်ယူမှုမှတ်တမ်းကို Game Phase အလိုက် ပြထားခြင်းဖြစ်ပြီး အတည်ပြုထားသော Build အစီအစဉ် မဟုတ်ပါ။") : (language === "en" ? "Measured build data from the public source. Adapt it to lane, rank and current match conditions." : "Public Data Source မှ ရရှိသော Build အချက်အလက်ဖြစ်သည်။ Lane၊ Rank နဲ့ ပွဲအခြေအနေအလိုက် ချိန်ညှိပါ။")}</p>
              </div>
              <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {entry.buildItems.map((item)=><li key={item.name} className="flex min-w-0 items-start gap-3 rounded-lg border border-border p-3">
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-border bg-muted/50">
                    <div className="absolute inset-0 grid place-items-center text-xs font-bold text-primary">{item.priority}</div>
                    {item.imageUrl && <img src={item.imageUrl} alt={item.name} loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 h-full w-full object-contain" onError={(e)=>{e.currentTarget.style.display="none";}}/>}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">{item.priority}</span><p className="min-w-0 break-words text-sm font-semibold">{item.name}</p><span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{item.phase}</span></div>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{item.reason}</p>
                    {item.alternatives.length > 0 && <p className="mt-1 text-xs leading-5 text-muted-foreground">{language === "en" ? "Alternatives: " : "အစားထိုးနိုင်သည်: "}{item.alternatives.join(", ")}</p>}
                  </div>
                </li>)}
              </ol>
            </section> : section("Build / Loadout / Equipment", "Build / Loadout / Equipment", entry.build, "hero-build")}
            {section("အားသာချက်ရှိသော Matchups", "Favorable Matchups", entry.counters, "hero-favorable-matchups")}
          {entry.matchupDetails.length > 0 && <section id="hero-matchups" className="panel scroll-mt-36 space-y-3 md:col-span-2">
            <div>
              <h3 className="font-display font-bold">{language === "en" ? "Structured Matchup Matrix" : "အသေးစိတ် Matchup Matrix"}</h3>
              <p className="mt-1 text-xs leading-6 text-muted-foreground">{language === "en" ? "Named matchups are shown with the evidence level of their exact retrieved source. Unverified entries are hypotheses, not confirmed counters." : "Hero အမည်ပါ Matchup တစ်ခုချင်းစီမှာ ရရှိထားသော ရင်းမြစ်အဆင့်ကို ဖော်ပြထားပါတယ်။ Unverified ဆိုပါက အတည်ပြု Counter မဟုတ်ဘဲ စစ်ဆေးရန်လိုသော ခန့်မှန်းချက်သာ ဖြစ်ပါတယ်။"}</p>
            </div>
            {entry.matchupDetails.length ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {entry.matchupDetails.map((item, index) => (
                  <article key={item.opponentHero + item.matchup + index} className="rounded-xl border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-semibold">{item.opponentHero}</h4>
                      <span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">{item.matchup}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{language === "en" ? "Relevant phase" : "သက်ဆိုင်သည့် အချိန်"}: {item.phase}</p>
                    <p className="mt-2 text-sm leading-6">{item.reason}</p>
                    <p className="mt-2 text-xs font-semibold">{language === "en" ? "Evidence" : "ရင်းမြစ်အဆင့်"}: {item.evidenceLevel}</p>
                    {item.evidenceUrls.length > 0 && <ul className="mt-2 space-y-1 text-xs">{item.evidenceUrls.map((url) => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer" className="break-all text-primary hover:underline">{url}</a></li>)}</ul>}
                  </article>
                ))}
              </div>
            ) : null}
          </section>}

            {section("သတိထားရမည့် Counter / Threats", "Counters / Threats", entry.threats, "hero-threats")}
            {section("အားသာချက်များ", "Strengths", entry.strengths, "hero-strengths")}
            {section("အားနည်းချက်များ", "Weaknesses", entry.weaknesses, "hero-weaknesses")}
          </div>

          <section id="hero-patch" className="panel scroll-mt-36 space-y-3">
            <h3 className="mb-2 flex items-center gap-2 font-display font-bold"><ShieldCheck className="h-4 w-4 text-primary" /> {language === "en" ? "Patch & Information Check" : "Patch နှင့် အချက်အလက်စစ်ဆေးမှု"}</h3>
            <p className="text-sm leading-7">{entry.patchNote}</p>
            {entry.patchHistory.length > 0 ? (
              <div className="space-y-2">
                <strong className="text-sm text-emerald-600">{language === "en" ? "Dated official patch evidence found" : "ရက်စွဲပါ Official Patch Evidence ရရှိထားသည်"}</strong>
                {entry.patchHistory.map((patch) => (
                  <article key={patch.sourceUrl + patch.patchVersion} className="rounded-lg border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-sm">{patch.patchVersion}</strong>
                      <time className="text-xs text-muted-foreground" dateTime={patch.publishedAt}>{patch.publishedAt}</time>
                    </div>
                    <p className="mt-2 text-xs leading-6 text-muted-foreground">{patch.summary}</p>
                    <a href={patch.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-2 text-xs text-primary hover:underline">{patch.sourceTitle}<ExternalLink className="h-3 w-3" /></a>
                  </article>
                ))}
                <p className="text-xs leading-6 text-muted-foreground">{language === "en" ? "Only the listed version/date pairs are verified against retrieved official source metadata. This does not validate every current balance or meta claim." : "အထက်ပါ Version နဲ့ Date တွေကိုသာ ရရှိထားသော Official Source Metadata နဲ့ တိုက်စစ်ထားပါတယ်။ လက်ရှိ Balance သို့မဟုတ် Meta အဆိုအားလုံးကို အတည်ပြုထားခြင်း မဟုတ်ပါ။"}</p>
              </div>
            ) : (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs leading-6">
                <strong>{language === "en" ? "Current patch status: Not independently verified" : "လက်ရှိ Patch အခြေအနေ - သီးခြားအတည်မပြုရသေးပါ"}</strong>
                <p>{language === "en" ? "No dated official patch source with a matching version was retrieved. Treat exact patch numbers, balance values and meta claims as unverified." : "Version နဲ့ ကိုက်ညီသော ရက်စွဲပါ Official Patch Source မရရှိသေးပါ။ Patch နံပါတ်၊ Balance တန်ဖိုးနဲ့ Meta အဆိုတွေကို အတည်မပြုရသေးသော အချက်အလက်အဖြစ်သာ ယူဆပါ။"}</p>
              </div>
            )}
          </section>

          {evidence && (
            <section id="hero-sources" className="panel scroll-mt-36 space-y-3">
              <h3 className="mb-2 font-display font-bold">{language === "en" ? "Source Verification" : "ကိုးကားရင်းမြစ် စစ်ဆေးမှု"}</h3>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                  <p className="text-xs font-semibold">{language === "en" ? "Official publisher sources" : "Official Publisher ရင်းမြစ်"}</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">{evidence.official.length}</p>
                </div>
                <div className="rounded-lg border border-border p-3">
                  <p className="text-xs font-semibold">{language === "en" ? "Secondary sources" : "အခြားရင်းမြစ်"}</p>
                  <p className="mt-1 text-xl font-bold tabular-nums">{evidence.secondary.length}</p>
                </div>
              </div>
              {evidence.official.length > 0 && <div>
                <h4 className="mb-2 text-sm font-semibold text-emerald-600">{language === "en" ? "Official" : "Official"}</h4>
                <ul className="space-y-2 text-sm">{evidence.official.map((source) => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-primary hover:underline">{source.title}<ExternalLink className="h-3 w-3" /></a></li>)}</ul>
              </div>}
              {evidence.secondary.length > 0 && <div>
                <h4 className="mb-2 text-sm font-semibold">{language === "en" ? "Secondary references (not publisher-verified)" : "Secondary ရင်းမြစ်များ (Publisher အတည်ပြုချက်မဟုတ်)"}</h4>
                <ul className="space-y-2 text-sm">{evidence.secondary.map((source) => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 text-primary hover:underline">{source.title}<ExternalLink className="h-3 w-3" /></a></li>)}</ul>
              </div>}
              {!evidence.official.length && <p className="text-xs leading-6 text-muted-foreground">{language === "en" ? "No publisher-hosted source was returned for this entry. Treat its factual details as unverified." : "ဒီ Entry အတွက် Publisher ရဲ့ Official Domain မှ ရင်းမြစ် မရရှိပါ။ အချက်အလက်များကို အတည်မပြုရသေးဟု သတ်မှတ်ပါ။"}</p>}
              {evidence.invalidCount > 0 && <p className="text-xs text-destructive">{language === "en" ? "Unsafe or malformed source links were omitted." : "မလုံခြုံသော သို့မဟုတ် URL ပုံစံမမှန်သော ရင်းမြစ်လင့်ခ်များကို ဖယ်ရှားထားသည်။"}</p>}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
