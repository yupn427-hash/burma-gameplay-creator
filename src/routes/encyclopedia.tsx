import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Search, BookOpen, ExternalLink, ShieldCheck, Swords, Sparkles, Image as ImageIcon } from "lucide-react";
import { searchHeroEncyclopedia } from "@/lib/services";
import { getCreatorPreferences } from "@/lib/creator-preferences";
import { useTask } from "@/lib/use-task";
import { LanguageSwitch, PageHeader, RunButton, seo, type ResultLanguage } from "@/components/app/ui";

export const Route = createFileRoute("/encyclopedia")({
  head: () => seo("Hero Encyclopedia", "ဂိမ်းအမျိုးအစားအားလုံးမှ Hero နှင့် Character များ၏ အသေးစိတ်အချက်အလက် ရှာဖွေပါ"),
  component: Page,
});

function Page() {
  useEffect(() => { const p = getCreatorPreferences(); setLanguage(p.language); setGame(p.game); }, []);

  const [game, setGame] = useState("");
  const [hero, setHero] = useState("");
  const [language, setLanguage] = useState<ResultLanguage>("my");
  const task = useTask(searchHeroEncyclopedia);

  const run = () => {
    if (!game.trim() || !hero.trim()) return;
    void task.run(game.trim(), hero.trim(), language);
  };

  const entry = task.data;
  const section = (title: string, items: string[]) => (
    <section className="panel">
      <h3 className="mb-3 font-display text-base font-bold">{title}</h3>
      {items.length ? <ul className="space-y-2 text-sm leading-7">{items.map((item, i) => <li key={i} className="flex gap-2"><span className="text-primary">•</span><span>{item}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">အတည်ပြုနိုင်သော အချက်အလက် မရှိသေးပါ။</p>}
    </section>
  );

  return (
    <div className="space-y-5">
      <PageHeader title="Hero Encyclopedia" desc="ဂိမ်းနာမည်နဲ့ Hero / Character နာမည်ကို ရှာပြီး အချက်အလက်အသေးစိတ် လေ့လာပါ။" />
      <div className="panel space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">
            <span>ဂိမ်းအမည်</span>
            <input className="field w-full" value={game} onChange={(e) => setGame(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") run(); }} placeholder="ဥပမာ - Mobile Legends, PUBG, Valorant, Genshin Impact" />
          </label>
          <label className="space-y-1 text-sm font-medium">
            <span>Hero / Character အမည်</span>
            <input className="field w-full" value={hero} onChange={(e) => setHero(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") run(); }} placeholder="ဥပမာ - Layla, Jett, Raiden Shogun" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <LanguageSwitch value={language} onChange={(next) => { setLanguage(next); task.reset(); }} />
          <RunButton status={task.status} label="ရှာဖွေမယ်" onClick={run} />
        </div>
        <p className="text-xs leading-6 text-muted-foreground">အမျိုးအစားစုံ ဂိမ်းများကို ရှာနိုင်သည်။ အချက်အလက်များကို ရရှိနိုင်သော ဗဟုသုတအပေါ် အခြေခံဖော်ပြပြီး Patch အလိုက် ပြောင်းလဲနိုင်သည့်အချက်များကို သီးခြားသတိပေးပါသည်။ ပုံများမရရှိပါက မသေချာသောပုံများကို အစားထိုးမဖော်ပြပါ။</p>
      </div>

      {task.status === "error" && <div role="alert" className="panel border border-destructive/40 text-sm text-destructive">{task.error}</div>}
      {task.status === "loading" && <div className="panel flex items-center gap-3 text-sm text-muted-foreground"><Search className="h-4 w-4 animate-pulse" /> ရှာဖွေပြီး အချက်အလက်များကို စစ်ဆေးနေသည်...</div>}

      {entry && task.status === "success" && (
        <div className="space-y-4">
          <div className="panel space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary"><BookOpen className="h-4 w-4" /> {entry.game}</div>
            <div className="grid gap-4 sm:grid-cols-[180px_1fr] sm:items-start">
              {entry.heroImageUrl ? <img src={entry.heroImageUrl} alt={entry.hero} loading="lazy" referrerPolicy="no-referrer" className="aspect-square w-full max-w-[220px] rounded-xl object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : <div className="flex aspect-square max-w-[220px] items-center justify-center rounded-xl bg-muted text-muted-foreground"><ImageIcon className="h-10 w-10"/></div>}
              <div><h2 className="font-display text-2xl font-bold">{entry.hero}</h2><p className="mt-2 text-sm leading-7 text-muted-foreground">{entry.overview}</p></div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg bg-muted/50 p-3"><div className="text-xs text-muted-foreground">Role / Class</div><div className="mt-1 text-sm font-semibold">{entry.role}</div></div>
              <div className="rounded-lg bg-muted/50 p-3"><div className="text-xs text-muted-foreground">Difficulty</div><div className="mt-1 text-sm font-semibold">{entry.difficulty}</div></div>
            </div>
          </div>

          <section className="panel">
            <h3 className="mb-2 flex items-center gap-2 font-display font-bold"><Sparkles className="h-4 w-4 text-primary" /> Lore / Background</h3>
            <p className="text-sm leading-7">{entry.lore}</p>
          </section>

          <section className="panel">
            <h3 className="mb-3 flex items-center gap-2 font-display font-bold"><Swords className="h-4 w-4 text-primary" /> Skills / Abilities</h3>
            <div className="space-y-3">
              {entry.skills.map((skill, i) => <div key={i} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-3">{skill.imageUrl ? <img src={skill.imageUrl} alt="" loading="lazy" className="h-12 w-12 rounded-lg object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }}/> : <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-muted"><Swords className="h-5 w-5 text-muted-foreground"/></div>}<h4 className="font-semibold">{skill.name}</h4></div><span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">{skill.type}</span></div>
                <p className="mt-2 text-sm leading-7">{skill.effect}</p>
                <p className="mt-1 text-sm leading-7 text-muted-foreground"><strong>အသုံးပြုပုံ - </strong>{skill.usage}</p>
              </div>)}
            </div>
          </section>

          <div className="grid gap-3 md:grid-cols-2">
            {section("Combo / Play Patterns", entry.combos)}
            {entry.buildItems?.length ? <section className="panel"><h3 className="mb-3 font-display text-base font-bold">Build / Equipment</h3><div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{entry.buildItems.map((item,i)=><div key={i} className="rounded-lg border border-border p-3">{item.imageUrl ? <img src={item.imageUrl} alt={item.name} loading="lazy" className="mx-auto mb-2 h-16 w-16 rounded-lg object-contain" onError={(e)=>{e.currentTarget.style.display="none";}}/> : <div className="mx-auto mb-2 flex h-16 w-16 items-center justify-center rounded-lg bg-muted text-xs font-bold text-muted-foreground">{i+1}</div>}<p className="text-sm font-semibold">{i+1}. {item.name}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{item.reason}</p></div>)}</div></section> : section("Build / Loadout / Equipment", entry.build)}
            {section("အားသာချက်ရှိသော Matchups", entry.counters)}
            {section("သတိထားရမည့် Counter / Threats", entry.threats)}
            {section("အားသာချက်များ", entry.strengths)}
            {section("အားနည်းချက်များ", entry.weaknesses)}
          </div>

          <section className="panel">
            <h3 className="mb-2 flex items-center gap-2 font-display font-bold"><ShieldCheck className="h-4 w-4 text-primary" /> Patch နှင့် အချက်အလက်စစ်ဆေးမှု</h3>
            <p className="text-sm leading-7">{entry.patchNote}</p>
          </section>

          <section className="panel">
            <h3 className="mb-3 font-display font-bold">ကိုးကားရင်းမြစ်များ</h3>
            {entry.sources.length ? <ul className="space-y-2 text-sm">{entry.sources.map((source, i) => <li key={i}><a href={source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-primary hover:underline">{source.title}<ExternalLink className="h-3 w-3" /></a></li>)}</ul> : <p className="text-sm text-muted-foreground">အတည်ပြုနိုင်သော ရင်းမြစ် မတွေ့ပါ။</p>}
          </section>
        </div>
      )}
    </div>
  );
}
