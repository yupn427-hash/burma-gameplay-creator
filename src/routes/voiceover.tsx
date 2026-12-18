import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Check, Download, FileAudio, History, Mic2, Save, Sparkles, Trash2, Volume2, WandSparkles, Play, Pause, Clock3, XCircle, ScanSearch, AlertTriangle, MinusCircle } from "lucide-react";
import { parseVoiceoverHistory, removeVoiceoverProject, upsertVoiceoverProject, VOICEOVER_HISTORY_KEY, type VoiceoverProject } from "@/lib/voiceover-history";
import { PageHeader, seo, useUiLanguage, NeonLoading } from "@/components/app/ui";
import { toast } from "sonner";
import { buildVoiceoverHeroPrompt, getVoiceoverHeroOptions, getVoiceoverHeroTemplates, type VoiceoverHeroTemplate } from "@/lib/voiceover-hero-templates";
import { extractGeminiAudioBytes } from "@/lib/voiceover-audio";
import { addVoiceoverPauseMarkers, getVoiceoverPauseAfterMs, locateVoiceoverChunkParagraph, mergeVoiceoverWavSegments, splitVoiceoverText } from "@/lib/voiceover-chunking";
import { getVoiceoverWaveform, normalizeVoiceoverWav, processVoiceoverWav, splitVoiceoverWav } from "@/lib/voiceover-audio-editor";
import { analyzeVoiceoverScript, analyzeVoiceoverWavQuality, type VoiceoverAudioQuality, type VoiceoverScriptPreflight } from "@/lib/voiceover-quality";
import { deleteVoiceoverAudio, deleteVoiceoverRecovery, loadVoiceoverAudio, loadVoiceoverProjects, loadVoiceoverRecovery, saveVoiceoverAudio, saveVoiceoverProjects, saveVoiceoverRecovery } from "@/lib/voiceover-storage";
import { appendVoiceoverMonitorEvent, classifyVoiceoverError, parseVoiceoverMonitoring, summarizeVoiceoverMonitoring, VOICEOVER_MONITORING_KEY, type VoiceoverGenerationOutcome } from "@/lib/voiceover-monitoring";
import { applyVoiceoverPronunciationDictionary, parseVoiceoverPronunciationDictionary, VOICEOVER_PRONUNCIATION_DICTIONARY_KEY } from "@/lib/voiceover-pronunciation";

export const Route = createFileRoute("/voiceover")({
  head: () => seo("AI Voice-over Studio", "မြန်မာနှင့် English Gaming Script များကို AI အသံအဖြစ် ပြောင်းပါ"),
  component: Page,
});

type Language = "my" | "en" | "mixed";
type ApiResult = { script?: string; templates?: VoiceoverHeroTemplate[]; audioBase64?: string; mimeType?: string; fileName?: string; error?: string; requestId?: string; checks?: Array<{ id: string; status: "pass" | "fail"; message: string }>; findings?: ScriptQaFinding[]; overall?: "ready" | "needs_review" | "not_ready"; summary?: string; transcript?: string };
type DiagnosticCheck = { id: string; status: "pass" | "fail" | "skipped"; message: string };
type ScriptQaFinding = { category: string; severity: "error" | "warning" | "suggestion"; evidence: string; explanation: string; recommendation: string };
type ScriptQaReport = { findings: ScriptQaFinding[]; overall: "ready" | "needs_review" | "not_ready"; summary: string };
type PronunciationQaFinding = { category: string; severity: "error" | "warning" | "suggestion"; evidence: string; heard: string; explanation: string; recommendation: string };
type PronunciationQaReport = { transcript: string; findings: PronunciationQaFinding[]; overall: "ready" | "needs_review" | "not_ready"; summary: string };
type PronunciationQaAudioSegment = { text: string; blob: Blob };
type GeneratedPronunciationQaSegments = { audioBlob: Blob; segments: PronunciationQaAudioSegment[] };
type PronunciationQaCache = { audioBlob: Blob; signature: string; results: Array<PronunciationQaReport | null> };

const GAMING_TEMPLATES = [
  { id: "clutch", title: "1v4 Clutch Moment", description: "အရေးကြီးအချိန်မှာ တစ်ယောက်တည်း အနိုင်ယူခြင်း", script: "ဒီအချိန်မှာ အသင်းဖော်တွေ အားလုံးကျသွားပါပြီ။ ကျန်တာက ကျွန်တော်တစ်ယောက်တည်းပါ။ ရန်သူလေးယောက်လုံးက ဝိုင်းလာပေမဲ့ အလျင်မလိုပါဘူး။ နေရာယူမှုမှန်မှန်၊ Aim တည်တည်နဲ့ တစ်ယောက်ပြီးတစ်ယောက် ရှင်းထုတ်သွားပါမယ်။ ဒီလိုအချိန်မျိုးမှာ စိတ်တည်ငြိမ်မှုက အရေးအကြီးဆုံးပါပဲ။" },
  { id: "match-intro", title: "Gameplay Intro", description: "ဗီဒီယိုအစ မိတ်ဆက်", script: "မင်္ဂလာပါ Gaming ချစ်သူတို့ရေ။ ဒီနေ့မှာတော့ စိတ်လှုပ်ရှားစရာ Gameplay တစ်ပွဲကို အတူကြည့်ရှုသွားကြမှာပါ။ အစကနေ အဆုံးအထိ အရေးကြီးတဲ့ Moment တွေ၊ စိတ်ဝင်စားစရာ Play တွေကို တစ်ဆင့်ချင်း ပြောပြပေးသွားပါမယ်။ Video ကို အဆုံးထိ ကြည့်ရှုပေးကြပါဦး။" },
  { id: "victory", title: "Victory Celebration", description: "အနိုင်ရပြီးနောက် အောင်ပွဲခံ", script: "နောက်ဆုံးမှာတော့ အနိုင်ရသွားပါပြီ။ အစပိုင်းက ခက်ခဲခဲ့ပေမဲ့ အသင်းရဲ့ ပူးပေါင်းမှုနဲ့ အချိန်ကိုက် ဆုံးဖြတ်ချက်တွေကြောင့် ဒီပွဲကို အောင်မြင်စွာ အဆုံးသတ်နိုင်ခဲ့တာပါ။ ဒီ Victory က တကယ်ကို ကြိုးစားရကျိုးနပ်ပါတယ်။ GG ပါ Gaming ချစ်သူတို့ရေ။" },
  { id: "hero-showcase", title: "Hero / Character Showcase", description: "Hero Skill နဲ့ ကစားပုံ မိတ်ဆက်", script: "ဒီတစ်ခါ မိတ်ဆက်ပေးမယ့် Hero ကတော့ Skill တစ်ခုချင်းစီကို မှန်ကန်တဲ့အချိန်မှာ အသုံးပြုနိုင်ရင် တိုက်ပွဲရဲ့ အခြေအနေကို ပြောင်းလဲပေးနိုင်တဲ့ Character တစ်ယောက်ပါ။ ဒီ Gameplay မှာတော့ Skill အသုံးပြုပုံ၊ Positioning နဲ့ Team Fight ထဲက အရေးကြီးတဲ့ ဆုံးဖြတ်ချက်တွေကို ကြည့်ရှုသွားကြရအောင်။" },
] as const;

export function estimateVoiceoverSeconds(script: string, language: Language): number {
  const trimmed = script.trim();
  if (!trimmed) return 0;
  const burmeseCharacters = (trimmed.match(/[\u1000-\u109F\uAA60-\uAA7F]/g) ?? []).length;
  const englishWords = trimmed.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0;
  const otherWords = trimmed.split(/\s+/).filter(Boolean).length;
  const seconds = language === "my"
    ? burmeseCharacters / 7.5
    : language === "en"
      ? englishWords / 2.6
      : burmeseCharacters / 7.5 + englishWords / 2.6;
  return Math.max(1, Math.ceil(seconds || otherWords / 2.6));
}

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const wholeSeconds = Math.floor(seconds);
  return `${Math.floor(wholeSeconds / 60)}:${String(wholeSeconds % 60).padStart(2, "0")}`;
}

export function Page() {
  const en = useUiLanguage() === "en";
  const [language, setLanguage] = useState<Language>(en ? "en" : "my");
  const [prompt, setPrompt] = useState("");
  const [scriptLength, setScriptLength] = useState<"short" | "standard" | "long" | "five-minute">("standard");
  const [script, setScript] = useState("");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [selectedHeroName, setSelectedHeroName] = useState("");
  const heroOptions = getVoiceoverHeroOptions();
  const heroTemplates = getVoiceoverHeroTemplates(selectedHeroName);
  const [voice, setVoice] = useState("Kore");
  const [style, setStyle] = useState("energetic gaming narrator");
  const [customStyle, setCustomStyle] = useState("");
  const [pronunciationGuide, setPronunciationGuide] = useState("");
  const [pronunciationDictionaryText, setPronunciationDictionaryText] = useState(() => {
    if (typeof window === "undefined") return "";
    try {
      return window.localStorage.getItem(VOICEOVER_PRONUNCIATION_DICTIONARY_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const pronunciationDictionary = parseVoiceoverPronunciationDictionary(pronunciationDictionaryText);
  const pronunciationPreview = pronunciationDictionary.errors.length === 0
    ? applyVoiceoverPronunciationDictionary(script, pronunciationDictionary.entries)
    : null;
  const [paragraphDirections, setParagraphDirections] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<"script" | "speak" | null>(null);
  const [diagnosticsBusy, setDiagnosticsBusy] = useState(false);
  const [scriptQaBusy, setScriptQaBusy] = useState(false);
  const [scriptQaReport, setScriptQaReport] = useState<ScriptQaReport | null>(null);
  const [scriptQaScannedScript, setScriptQaScannedScript] = useState("");
  const [diagnosticChecks, setDiagnosticChecks] = useState<DiagnosticCheck[]>([]);
  const [diagnosticScannedAt, setDiagnosticScannedAt] = useState<number | null>(null);
  const [scriptPreflight, setScriptPreflight] = useState<{ signature: string; report: VoiceoverScriptPreflight } | null>(null);
  const [audioQualityReport, setAudioQualityReport] = useState<{ blob: Blob; report: VoiceoverAudioQuality } | null>(null);
  const [audioQualityBusy, setAudioQualityBusy] = useState(false);
  const [pronunciationQaBusy, setPronunciationQaBusy] = useState(false);
  const [pronunciationQaReport, setPronunciationQaReport] = useState<{ blob: Blob; signature: string; report: PronunciationQaReport } | null>(null);
  const [generatedSpeechSegments, setGeneratedSpeechSegments] = useState<GeneratedPronunciationQaSegments | null>(null);
  const [pronunciationQaProgress, setPronunciationQaProgress] = useState<{ completed: number; total: number } | null>(null);
  const [selectedSentenceIndex, setSelectedSentenceIndex] = useState(0);
  const [sentencePreviewUrl, setSentencePreviewUrl] = useState("");
  const [sentencePreviewBlob, setSentencePreviewBlob] = useState<Blob | null>(null);
  const [voiceProgress, setVoiceProgress] = useState<{ completed: number; total: number } | null>(null);
  const [voicePartialMessage, setVoicePartialMessage] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [fileName, setFileName] = useState("burma-gameplay-voiceover.wav");
  const [history, setHistory] = useState<VoiceoverProject[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioIsPreview, setAudioIsPreview] = useState(false);
  const [waveform, setWaveform] = useState<number[]>([]);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [fadeIn, setFadeIn] = useState(0);
  const [fadeOut, setFadeOut] = useState(0);
  const [gainDb, setGainDb] = useState(0);
  const [splitAt, setSplitAt] = useState(0);
  const [audioEditing, setAudioEditing] = useState(false);
  const [splitDownloads, setSplitDownloads] = useState<Array<{ name: string; url: string }>>([]);
  const [paragraphIndex, setParagraphIndex] = useState(0);
  const [rewriteInstruction, setRewriteInstruction] = useState("Make this paragraph more natural, engaging, and easy to speak aloud.");
  const audioRestoreRef = useRef<string | null>(null);
  const audioRestoreVersionRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement>(null);
  const scriptInputRef = useRef<HTMLTextAreaElement>(null);
  const activeRequestRef = useRef<AbortController | null>(null);
  const partialChunksRef = useRef<{ signature: string; chunks: Array<Blob | null> } | null>(null);
  const pronunciationQaCacheRef = useRef<PronunciationQaCache | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackError, setPlaybackError] = useState("");
  const generatedSpeechSegmentsForAudio = generatedSpeechSegments?.audioBlob === audioBlob
    ? generatedSpeechSegments.segments
    : null;
  const pronunciationQaSegmentCount = generatedSpeechSegmentsForAudio?.length ?? 1;
  const pronunciationQaAvailable = Boolean(audioBlob && (
    generatedSpeechSegmentsForAudio
      ? generatedSpeechSegmentsForAudio.length > 0 && generatedSpeechSegmentsForAudio.every((segment) => segment.blob.size <= 4_000_000)
      : audioBlob.size <= 4_000_000
  ));
  const estimatedSeconds = estimateVoiceoverSeconds(script, language);
  const scriptParagraphs = script.split(/\n\s*\n/).map((paragraph) => paragraph.trim()).filter(Boolean);
  const scriptSentences = (script.match(/[^။.!?\\n]+[။.!?]?/gu) ?? []).map((sentence) => sentence.trim()).filter(Boolean);
  const [monitoringEvents, setMonitoringEvents] = useState(() => {
    if (typeof window === "undefined") return [];
    try {
      return parseVoiceoverMonitoring(window.localStorage.getItem(VOICEOVER_MONITORING_KEY));
    } catch {
      return [];
    }
  });
  const monitoringSummary = summarizeVoiceoverMonitoring(monitoringEvents);
  const recordGenerationEvent = (
    outcome: VoiceoverGenerationOutcome,
    chunkCount: number,
    durationMs: number,
    errorMessage?: string,
  ) => {
    const event = {
      id: `vo-monitor-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: Date.now(),
      outcome,
      language,
      voice,
      chunkCount,
      durationMs: Math.max(0, Math.min(3_600_000, Math.floor(durationMs))),
      ...(errorMessage ? { errorCategory: classifyVoiceoverError(errorMessage) } : {}),
    };
    const updated = appendVoiceoverMonitorEvent(monitoringEvents, event);
    setMonitoringEvents(updated);
    try {
      window.localStorage.setItem(VOICEOVER_MONITORING_KEY, JSON.stringify(updated));
    } catch {
      toast.info(en ? "Local generation metrics could not be saved in this browser." : "Generation Metrics ကို Browser ထဲတွင် သိမ်း၍မရပါ။");
    }
  };

  useEffect(() => { setLanguage(en ? "en" : "my"); }, [en]);
  useEffect(() => {
    try {
      if (pronunciationDictionaryText.trim()) {
        window.localStorage.setItem(VOICEOVER_PRONUNCIATION_DICTIONARY_KEY, pronunciationDictionaryText);
      } else {
        window.localStorage.removeItem(VOICEOVER_PRONUNCIATION_DICTIONARY_KEY);
      }
    } catch {
      // Keep the dictionary available in this session when browser storage is unavailable.
    }
  }, [pronunciationDictionaryText]);
  useEffect(() => {
    let active = true;
    void loadVoiceoverProjects(window.localStorage.getItem(VOICEOVER_HISTORY_KEY))
      .then((projects) => { if (active) setHistory(projects); })
      .catch(() => {
        if (!active) return;
        try {
          setHistory(parseVoiceoverHistory(window.localStorage.getItem(VOICEOVER_HISTORY_KEY)));
        } catch {
          setHistory([]);
        }
      })
      .finally(() => { if (active) setHistoryLoaded(true); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!historyLoaded) return;
    void saveVoiceoverProjects(history).catch(() => {
      try {
        window.localStorage.setItem(VOICEOVER_HISTORY_KEY, JSON.stringify(history));
      } catch {
        toast.error(en ? "Could not save local project history. Check browser storage." : "ဖုန်း Browser Storage မလုံလောက်သဖြင့် History မသိမ်းနိုင်ပါ။");
      }
    });
  }, [history, historyLoaded, en]);
  useEffect(() => () => { if (audioUrl) URL.revokeObjectURL(audioUrl); }, [audioUrl]);
  useEffect(() => () => { if (sentencePreviewUrl) URL.revokeObjectURL(sentencePreviewUrl); }, [sentencePreviewUrl]);
  useEffect(() => () => { splitDownloads.forEach((item) => URL.revokeObjectURL(item.url)); }, [splitDownloads]);
  useEffect(() => () => { activeRequestRef.current?.abort(); }, []);

  const clearAudio = () => {
    audioRestoreVersionRef.current += 1;
    if (audioRef.current) audioRef.current.pause();
    setAudioUrl("");
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setPlaybackError("");
    setAudioQualityReport(null);
    setPronunciationQaReport(null);
    setGeneratedSpeechSegments(null);
    setPronunciationQaProgress(null);
    pronunciationQaCacheRef.current = null;
    setAudioBlob(null);
    setAudioIsPreview(false);
    setWaveform([]);
    setSplitDownloads([]);
    partialChunksRef.current = null;
    setVoiceProgress(null);
    setVoicePartialMessage("");
    setTrimStart(0);
    setTrimEnd(0);
    setFadeIn(0);
    setFadeOut(0);
    setGainDb(0);
    setSplitAt(0);
  };

  const togglePlayback = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    setPlaybackError("");
    try {
      if (audio.paused) await audio.play();
      else audio.pause();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Audio playback failed.";
      setPlaybackError(message);
      toast.error(en ? "Could not play the generated audio." : "အသံဖိုင်ကို ဖွင့်၍မရပါ။");
    }
  };

  const seekAudio = (value: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(value)) return;
    audio.currentTime = value;
    setCurrentTime(value);
  };

  const clearSentencePreview = () => {
    setSentencePreviewUrl("");
    setSentencePreviewBlob(null);
  };

  const updateScript = (value: string) => {
    setScript(value);
    clearSentencePreview();
    setSelectedSentenceIndex(0);
    setPronunciationQaReport(null);
    setSelectedTemplateId(null);
    setParagraphDirections({});
    clearAudio();
  };

  const selectTemplate = (template: (typeof GAMING_TEMPLATES)[number]) => {
    setActiveProjectId(null);
    audioRestoreRef.current = null;
    setSelectedTemplateId(template.id);
    setParagraphDirections({});
    setScript(template.script);
    clearAudio();
  };

  const selectHeroTemplate = (template: VoiceoverHeroTemplate) => {
    if (selectedHeroName.trim().length < 2) return;
    setActiveProjectId(null);
    audioRestoreRef.current = null;
    setSelectedTemplateId(`hero:${template.id}`);
    setParagraphDirections({});
    setPrompt(buildVoiceoverHeroPrompt(selectedHeroName, template.id, template.focus, template.title));
    setScriptLength("five-minute");
    clearAudio();
  };

  const saveProject = () => {
    const cleanScript = script.trim();
    if (cleanScript.length < 2) {
      toast.error(en ? "Add a script before saving." : "သိမ်းရန် Script အရင်ထည့်ပါ။");
      return;
    }
    const now = Date.now();
    const project: VoiceoverProject = {
      id: activeProjectId ?? `vo-${now}-${Math.random().toString(36).slice(2, 8)}`,
      title: cleanScript.replace(/\s+/g, " ").slice(0, 48),
      prompt: prompt.trim(),
      script: cleanScript,
      language,
      voice,
      style,
      customStyle: customStyle.trim(),
      pronunciationGuide: pronunciationGuide.trim(),
      paragraphDirections,
      scriptLength,
      updatedAt: now,
    };
    setActiveProjectId(project.id);
    audioRestoreRef.current = project.id;
    setHistory((items) => upsertVoiceoverProject(items, project));
    if (audioBlob && !audioIsPreview) void saveVoiceoverAudio(project.id, audioBlob).catch(() => toast.info(en ? "Project saved, but its audio could not be attached." : "Project သိမ်းပြီးပါပြီ။ Audio ကို တွဲသိမ်း၍မရပါ။"));
    toast.success(en ? "Project saved on this device." : "ဒီဖုန်း Browser ထဲမှာ Project သိမ်းပြီးပါပြီ။");
  };

  const openProject = (project: VoiceoverProject) => {
    setPrompt(project.prompt);
    setScript(project.script);
    setLanguage(project.language);
    setVoice(project.voice);
    setStyle(project.style);
    setCustomStyle(project.customStyle ?? "");
    setPronunciationGuide(project.pronunciationGuide ?? "");
    setParagraphDirections(project.paragraphDirections ?? {});
    setScriptLength(project.scriptLength);
    setActiveProjectId(project.id);
    clearAudio();
    const restoreVersion = ++audioRestoreVersionRef.current;
    audioRestoreRef.current = project.id;
    const isCurrentRestore = () =>
      audioRestoreVersionRef.current === restoreVersion
      && audioRestoreRef.current === project.id;

    void loadVoiceoverAudio(project.id).then(async (blob) => {
      if (!isCurrentRestore() || !blob) return;

      let restoredWaveform: number[];
      try {
        restoredWaveform = await getVoiceoverWaveform(blob);
      } catch {
        if (!isCurrentRestore()) return;
        let invalidAudioRemoved = false;
        try {
          await deleteVoiceoverAudio(project.id);
          invalidAudioRemoved = true;
        } catch {
          if (isCurrentRestore()) {
            toast.error(en ? "The invalid saved audio could not be removed." : "မမှန်ကန်သော Audio ဖိုင်ကို ဖျက်၍မရပါ။");
          }
        }
        if (isCurrentRestore()) {
          toast.info(invalidAudioRemoved
            ? (en ? "Project restored, but its invalid saved audio was removed." : "Project ပြန်ရပါပြီ။ မမှန်ကန်တဲ့ Audio ဖိုင်ကို ဖယ်ရှားလိုက်ပါပြီ။")
            : (en ? "Project restored, but its invalid saved audio could not be removed." : "Project ပြန်ရပါပြီ။ မမှန်ကန်တဲ့ Audio ဖိုင်ကို ဖယ်ရှား၍မရပါ။"));
        }
        return;
      }

      if (!isCurrentRestore()) return;
      const url = URL.createObjectURL(blob);
      setAudioBlob(blob);
      setAudioUrl(url);
      setFileName("burma-gameplay-voiceover.wav");
      setWaveform(restoredWaveform);
      toast.success(en ? "Project and saved audio recovered." : "Project နဲ့ သိမ်းထားတဲ့ Audio ကို ပြန်ရယူပြီးပါပြီ။");
    }).catch(() => {
      if (isCurrentRestore()) {
        toast.info(en ? "Project restored. Its saved audio could not be recovered." : "Project ပြန်ရပါပြီ။ Audio ဖိုင်ကို ပြန်ရယူ၍ မရပါ။");
      }
    });
    toast.success(en ? "Project loaded." : "Project ပြန်ဖွင့်ပြီးပါပြီ။");
  };

  const deleteProject = (id: string) => {
    setHistory((items) => removeVoiceoverProject(items, id));
    void deleteVoiceoverAudio(id).catch(() => {
      toast.error(en ? "Could not remove the saved audio file." : "သိမ်းထားသော Audio ဖိုင်ကို ဖျက်၍မရပါ။");
    });
    if (activeProjectId === id) {
      audioRestoreRef.current = null;
      setActiveProjectId(null);
      clearAudio();
    }
  };

  const callApi = async (body: Record<string, string>, signal?: AbortSignal) => {
    const response = await fetch("/api/voiceover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    const responseText = await response.text();
    let result: ApiResult = {};
    try {
      result = responseText ? JSON.parse(responseText) as ApiResult : {};
    } catch {
      result = {};
    }
    if (!response.ok) throw new Error(result.error || (en ? `Request failed (HTTP ${response.status}).` : `လုပ်ဆောင်၍ မရပါ (HTTP ${response.status})။`));
    return result;
  };

  const callAudio = async (body: Record<string, string>, signal: AbortSignal): Promise<Blob> => {
    const response = await fetch("/api/voiceover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (!response.ok) {
      const responseText = await response.text();
      let result: ApiResult = {};
      try {
        result = responseText ? JSON.parse(responseText) as ApiResult : {};
      } catch {
        result = {};
      }
      const message = result.error || (en ? `Request failed (HTTP ${response.status}).` : `လုပ်ဆောင်၍ မရပါ (HTTP ${response.status})။`);
      const requestId = result.requestId || response.headers.get("x-request-id");
      const failure = new Error(requestId ? `${message} (Request ID: ${requestId})` : message);
      Object.assign(failure, { status: response.status });
      throw failure;
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      throw new Error(en ? "The server returned an unsupported Gemini response format." : "Server မှ မထောက်ပံ့သော Gemini Response Format ပြန်လာပါသည်။");
    }
    let payload: unknown;
    try {
      payload = await response.json() as unknown;
    } catch {
      const requestId = response.headers.get("x-request-id");
      throw new Error(requestId
        ? `Gemini TTS response was incomplete or too large (Request ID: ${requestId}).`
        : "Gemini TTS response was incomplete or too large.");
    }
    const audioBytes = extractGeminiAudioBytes(payload, (measurement) => {
      console.info("Voice-over browser diagnostic stage", measurement);
    });
    if (!audioBytes) {
      const requestId = response.headers.get("x-request-id");
      throw new Error(requestId
        ? `Gemini did not return a valid PCM WAV file (Request ID: ${requestId}).`
        : "Gemini did not return a valid PCM WAV file.");
    }
    const audioBuffer = audioBytes.buffer.slice(audioBytes.byteOffset, audioBytes.byteOffset + audioBytes.byteLength) as ArrayBuffer;
    return new Blob([audioBuffer], { type: "audio/wav" });
  };

  const waitBeforeRetry = (milliseconds: number, signal: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("The request was aborted.", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    const onAbort = () => {
      window.clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      reject(new DOMException("The request was aborted.", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

  const callAudioWithRetry = async (body: Record<string, string>, signal: AbortSignal): Promise<Blob> => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await callAudio(body, signal);
      } catch (error) {
        if (signal.aborted) throw error;
        const status = error instanceof Error ? (error as Error & { status?: number }).status : undefined;
        const message = error instanceof Error ? error.message : String(error);
        const retryable = status === 502 || status === 504
          || (status === 503 && !/GEMINI_API_KEY|Secret|API Key/i.test(message))
          || error instanceof TypeError;
        if (!retryable || attempt === 2) throw error;
        setVoicePartialMessage(en
          ? `Temporary TTS error. Retrying this segment (${attempt + 1}/2)...`
          : `TTS ခဏတာ အမှားဖြစ်နေပါသည်။ ဒီအပိုင်းကို ပြန်ကြိုးစားနေသည် (${attempt + 1}/2)...`);
        await waitBeforeRetry(attempt === 0 ? 1_000 : 3_000, signal);
      }
    }
    throw new Error("Voice generation retry loop ended unexpectedly.");
  };

  const runScriptPreflight = () => {
    const signature = JSON.stringify([script.trim(), language]);
    setScriptPreflight({ signature, report: analyzeVoiceoverScript(script, language) });
  };

  const regenerateSelectedSentence = async () => {
    const sentence = scriptSentences[selectedSentenceIndex];
    if (!sentence || busy !== null) return;
    const dictionary = parseVoiceoverPronunciationDictionary(pronunciationDictionaryText);
    if (dictionary.errors.length > 0) {
      toast.error(dictionary.errors[0]);
      return;
    }
    const spokenSentence = applyVoiceoverPronunciationDictionary(sentence, dictionary.entries).text;
    const controller = new AbortController();
    activeRequestRef.current = controller;
    setBusy("speak");
    try {
      const delivery = [style, customStyle.trim().slice(0, 70), pronunciationGuide.trim() ? `Pronunciation guide: ${pronunciationGuide.trim().slice(0, 70)}` : ""].filter(Boolean).join("; ").slice(0, 240);
      const blob = await callAudioWithRetry({ action: "speak", text: spokenSentence, language, voice, style: delivery }, controller.signal);
      const url = URL.createObjectURL(blob);
      clearSentencePreview();
      setSentencePreviewBlob(blob);
      setSentencePreviewUrl(url);
      toast.success(en ? "Sentence preview regenerated. Your master WAV was not changed." : "ရွေးထားတဲ့ စာကြောင်းအသံ Preview အသစ် ရပါပြီ။ မူရင်း WAV ကို မပြောင်းထားပါ။");
    } catch (error) {
      if (controller.signal.aborted) toast.info(en ? "Sentence regeneration cancelled." : "စာကြောင်းအသံ ပြန်ထုတ်မှု ရပ်လိုက်ပါပြီ။");
      else toast.error(error instanceof Error ? error.message : "Sentence regeneration failed.");
    } finally {
      if (activeRequestRef.current === controller) activeRequestRef.current = null;
      setBusy(null);
    }
  };

  const runPronunciationQa = async () => {
    if (!audioBlob || pronunciationQaBusy) return;
    const dictionary = parseVoiceoverPronunciationDictionary(pronunciationDictionaryText);
    if (dictionary.errors.length > 0) {
      toast.error(dictionary.errors[0]);
      return;
    }
    const spokenComparisonScript = applyVoiceoverPronunciationDictionary(script.trim(), dictionary.entries).text;
    const qaSignature = JSON.stringify([script.trim(), pronunciationDictionaryText, language]);
    const retainedSegments = generatedSpeechSegmentsForAudio;
    const segments: PronunciationQaAudioSegment[] = retainedSegments
      ?? [{ text: spokenComparisonScript, blob: audioBlob }];

    if (!retainedSegments && audioBlob.size > 4_000_000) {
      toast.error(en
        ? "This imported or edited WAV is over 4 MB and has no retained TTS segment map. Run pronunciation QA before editing, or regenerate the voice-over."
        : "ဒီ Imported သို့မဟုတ် Edited WAV က ၄ MB ကျော်ပြီး မူရင်း TTS Segment Map မရှိပါ။ Audio မတည်းဖြတ်ခင် QA စစ်ပါ၊ သို့မဟုတ် Voice-over ကို ပြန်ထုတ်ပါ။");
      return;
    }
    const oversizedSegment = segments.find((segment) => segment.blob.size > 4_000_000);
    if (oversizedSegment) {
      toast.error(en
        ? "A speech segment exceeds the 4 MB QA request limit. Shorten the TTS segment before running QA."
        : "Speech Segment တစ်ခုသည် QA Request ၄ MB ကန့်သတ်ချက်ထက် ကျော်နေပါသည်။ QA မလုပ်ခင် TTS အပိုင်းကို တိုအောင် ပြင်ပါ။");
      return;
    }

    let cache = pronunciationQaCacheRef.current;
    if (!cache
      || cache.audioBlob !== audioBlob
      || cache.signature !== qaSignature
      || cache.results.length !== segments.length) {
      cache = {
        audioBlob,
        signature: qaSignature,
        results: Array.from({ length: segments.length }, () => null),
      };
      pronunciationQaCacheRef.current = cache;
    }

    setPronunciationQaReport(null);
    setPronunciationQaBusy(true);
    setPronunciationQaProgress({
      completed: cache.results.filter((item) => item !== null).length,
      total: segments.length,
    });
    try {
      for (let index = 0; index < segments.length; index += 1) {
        if (cache.results[index]) continue;
        const segment = segments[index];
        const audioBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = typeof reader.result === "string" ? reader.result : "";
            const separator = dataUrl.indexOf(",");
            if (separator < 0) reject(new Error("Could not encode the WAV segment."));
            else resolve(dataUrl.slice(separator + 1));
          };
          reader.onerror = () => reject(reader.error ?? new Error("Could not read the WAV segment."));
          reader.onabort = () => reject(new Error("WAV segment reading was aborted."));
          reader.readAsDataURL(segment.blob);
        });
        const result = await callApi({
          action: "pronunciation-qa",
          text: segment.text,
          language,
          audioBase64,
        });
        if (typeof result.transcript !== "string"
          || !Array.isArray(result.findings)
          || !["ready", "needs_review", "not_ready"].includes(String(result.overall))
          || typeof result.summary !== "string") {
          throw new Error(en ? "Gemini returned an incomplete pronunciation report for segment " + (index + 1) + "." : "Gemini မှ Segment " + (index + 1) + " အတွက် မပြည့်စုံသော Pronunciation QA ရလဒ် ပြန်လာပါသည်။");
        }
        cache.results[index] = {
          transcript: result.transcript,
          findings: result.findings as PronunciationQaFinding[],
          overall: result.overall as PronunciationQaReport["overall"],
          summary: result.summary,
        };
        setPronunciationQaProgress({
          completed: cache.results.filter((item) => item !== null).length,
          total: segments.length,
        });
      }

      const completedReports = cache.results.filter((item): item is PronunciationQaReport => item !== null);
      if (completedReports.length !== segments.length) {
        throw new Error("Pronunciation QA is incomplete. Retry to continue the missing segments.");
      }
      const findings = completedReports.flatMap((report) => report.findings);
      const overall: PronunciationQaReport["overall"] = findings.some((finding) => finding.severity === "error")
        ? "not_ready"
        : findings.some((finding) => finding.severity === "warning")
          ? "needs_review"
          : "ready";
      const report: PronunciationQaReport = {
        transcript: completedReports.map((item) => item.transcript).join(" "),
        findings,
        overall,
        summary: ("Checked " + segments.length + " audio segment(s). " + completedReports.map((item) => item.summary).join(" ")).slice(0, 500),
      };
      setPronunciationQaReport({ blob: audioBlob, signature: qaSignature, report });
      pronunciationQaCacheRef.current = null;
      setPronunciationQaProgress(null);
      toast.success(en
        ? "Speech transcription and pronunciation QA completed across " + segments.length + " segment(s)."
        : "အသံထွက် QA ကို Audio အပိုင်း " + segments.length + " ခုလုံးအတွက် စစ်ဆေးပြီးပါပြီ။");
    } catch (error) {
      const completed = cache.results.filter((item) => item !== null).length;
      setPronunciationQaProgress({ completed, total: segments.length });
      const message = error instanceof Error ? error.message : (en ? "Pronunciation QA failed." : "Pronunciation QA မအောင်မြင်ပါ။");
      toast.error(completed > 0 && completed < segments.length
        ? message + (en
          ? " " + completed + "/" + segments.length + " segments completed. Retry resumes only the missing segments."
          : " QA အပိုင်း " + completed + "/" + segments.length + " ခု ပြီးစီးပါပြီ။ ပြန်နှိပ်ပါက မပြီးသေးသောအပိုင်းများကိုသာ ဆက်စစ်ပါမည်။")
        : message);
    } finally {
      setPronunciationQaBusy(false);
    }
  };

  const runAudioQualityCheck = async () => {
    if (!audioBlob || audioQualityBusy) return;
    setAudioQualityBusy(true);
    try {
      const report = await analyzeVoiceoverWavQuality(audioBlob);
      setAudioQualityReport({ blob: audioBlob, report });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (en ? "Audio quality analysis failed." : "Audio Quality စစ်ဆေး၍ မရပါ။"));
    } finally {
      setAudioQualityBusy(false);
    }
  };

  const runDiagnostics = async () => {
    if (diagnosticsBusy) return;
    setDiagnosticsBusy(true);
    setDiagnosticChecks([]);
    const checks: DiagnosticCheck[] = [];

    try {
      const probeKey = `voiceover-diagnostic-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      window.localStorage.setItem(probeKey, "ok");
      const storedValue = window.localStorage.getItem(probeKey);
      window.localStorage.removeItem(probeKey);
      if (storedValue !== "ok") throw new Error("Browser storage read-back did not match the written value.");
      checks.push({ id: "browser-storage", status: "pass", message: en ? "Browser storage write/read/delete works." : "Browser Storage ထဲသို့ သိမ်းခြင်း၊ ပြန်ဖတ်ခြင်း၊ ဖျက်ခြင်း အောင်မြင်သည်။" });
    } catch (error) {
      checks.push({ id: "browser-storage", status: "fail", message: error instanceof Error ? error.message : String(error) });
    }

    const AudioContextConstructor = window.AudioContext
      ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    checks.push(AudioContextConstructor
      ? { id: "audio-engine", status: "pass", message: en ? "Browser AudioContext is available." : "Browser AudioContext ကို အသုံးပြုနိုင်သည်။" }
      : { id: "audio-engine", status: "fail", message: en ? "This browser does not provide AudioContext; WAV preview and waveform processing cannot run." : "ဒီ Browser တွင် AudioContext မရှိပါ။ WAV Preview နှင့် Waveform Processing မလုပ်နိုင်ပါ။" });

    if (script.trim().length > 0) {
      try {
        const chunks = splitVoiceoverText(script.trim(), language, 45, 60);
        const oversizedChunk = chunks.find((chunk) => chunk.text.length > 4_000);
        if (chunks.length === 0) throw new Error("The script produced no TTS chunks.");
        if (oversizedChunk) throw new Error(`TTS chunk ${oversizedChunk.index + 1} exceeds the server limit of 4,000 characters.`);
        checks.push({ id: "script-chunking", status: "pass", message: en ? `Script splits into ${chunks.length} valid TTS segment(s).` : `Script ကို TTS အပိုင်း ${chunks.length} ပိုင်းအဖြစ် မှန်ကန်စွာ ခွဲနိုင်သည်။` });
      } catch (error) {
        checks.push({ id: "script-chunking", status: "fail", message: error instanceof Error ? error.message : String(error) });
      }
    } else {
      checks.push({ id: "script-chunking", status: "skipped", message: en ? "No script is loaded; script chunking was not tested." : "Script မရှိသေးသောကြောင့် Script ခွဲခြင်းကို မစစ်ဆေးခဲ့ပါ။" });
    }

    if (audioBlob) {
      try {
        if (audioBlob.size === 0) throw new Error("The current audio file is empty.");
        await getVoiceoverWaveform(audioBlob);
        checks.push({ id: "generated-wav", status: "pass", message: en ? "Current WAV audio decoded and waveform analysis succeeded." : "လက်ရှိ WAV အသံဖိုင်ကို Decode လုပ်ပြီး Waveform စစ်ဆေးမှု အောင်မြင်သည်။" });
      } catch (error) {
        checks.push({ id: "generated-wav", status: "fail", message: error instanceof Error ? error.message : String(error) });
      }
    } else {
      checks.push({ id: "generated-wav", status: "skipped", message: en ? "No generated audio is loaded; WAV validation was not tested." : "အသံဖိုင် မရှိသေးသောကြောင့် WAV ကို မစစ်ဆေးခဲ့ပါ။" });
    }

    try {
      const response = await fetch("/api/voiceover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "diagnostics" }),
      });
      const payload = await response.json() as ApiResult;
      if (!response.ok) {
        throw new Error(payload.error || `Diagnostic endpoint returned HTTP ${response.status}.`);
      }
      if (!Array.isArray(payload.checks) || payload.checks.length === 0) {
        throw new Error("Diagnostic endpoint returned an invalid check report.");
      }
      for (const check of payload.checks) {
        checks.push({
          id: check.id,
          status: check.status,
          message: check.message,
        });
      }
      checks.push({ id: "api-route", status: "pass", message: en ? "Voice Over diagnostic API responded successfully." : "Voice Over Diagnostic API မှ မှန်ကန်သော Response ပြန်ရရှိသည်။" });
    } catch (error) {
      checks.push({ id: "api-route", status: "fail", message: error instanceof Error ? error.message : String(error) });
    }

    checks.push({
      id: "gemini-live",
      status: "skipped",
      message: en
        ? "Live Gemini authentication and TTS generation were not tested to avoid consuming quota or generating audio."
        : "Quota မကုန်စေရန် Gemini Authentication နှင့် TTS အသံထုတ်ခြင်းကို Live မစမ်းသပ်ထားပါ။",
    });
    setDiagnosticChecks(checks);
    setDiagnosticScannedAt(Date.now());
    setDiagnosticsBusy(false);
  };

  const cancelGeneration = () => {
    activeRequestRef.current?.abort();
  };

  const insertSpeechTag = (tag: "<short pause>" | "<long pause>" | "<breath>" | "<laugh>") => {
    const textarea = scriptInputRef.current;
    const start = textarea?.selectionStart ?? script.length;
    const end = textarea?.selectionEnd ?? script.length;
    const prefix = start > 0 && !/\s$/.test(script.slice(0, start)) ? " " : "";
    const suffix = end < script.length && !/^\s/.test(script.slice(end)) ? " " : "";
    const insertion = `${prefix}${tag}${suffix}`;
    updateScript(script.slice(0, start) + insertion + script.slice(end));
    const cursor = start + insertion.length;
    window.requestAnimationFrame(() => {
      const current = scriptInputRef.current;
      current?.focus();
      current?.setSelectionRange(cursor, cursor);
    });
  };

  const generateScript = async () => {
    if (prompt.trim().length < 5) return;
    const controller = new AbortController();
    activeRequestRef.current = controller;
    setBusy("script");
    try {
      const result = await callApi({ action: "script", prompt, language, length: scriptLength }, controller.signal);
      if (typeof result.script !== "string" || result.script.trim().length < 2) {
        throw new Error(en ? "The AI returned an empty script. Please try again." : "AI မှ Script မရရှိပါ။ ပြန်စမ်းကြည့်ပါ။");
      }
      updateScript(result.script);
      toast.success(en ? "Script generated." : "Voice-over Script ရေးပြီးပါပြီ။");
    } catch (error) {
      if (controller.signal.aborted) toast.info(en ? "Script generation cancelled." : "Script ဖန်တီးမှုကို ရပ်လိုက်ပါပြီ။");
      else toast.error(error instanceof Error ? error.message : "Script ဖန်တီး၍ မရပါ။");
    } finally {
      if (activeRequestRef.current === controller) activeRequestRef.current = null;
      setBusy(null);
    }
  };

  const reviewScript = async () => {
    const sourceScript = script.trim();
    if (sourceScript.length < 80 || scriptQaBusy || busy !== null) return;
    const controller = new AbortController();
    activeRequestRef.current = controller;
    setScriptQaBusy(true);
    setScriptQaReport(null);
    setScriptQaScannedScript("");
    try {
      const result = await callApi({ action: "review-script", text: sourceScript, language }, controller.signal);
      if (!Array.isArray(result.findings) || !["ready", "needs_review", "not_ready"].includes(String(result.overall))) {
        throw new Error(en ? "The Script QA service returned an invalid report." : "Script QA မှ မမှန်ကန်သော Report ပြန်ရရှိသည်။");
      }
      const report = result as unknown as ScriptQaReport;
      const verified = report.findings.filter((finding) =>
        typeof finding.evidence === "string" && finding.evidence.length > 0 && sourceScript.includes(finding.evidence),
      );
      setScriptQaReport({ ...report, findings: verified });
      setScriptQaScannedScript(JSON.stringify([sourceScript, language]));
      toast.success(en ? "Script review completed." : "Script QA စစ်ဆေးမှုပြီးပါပြီ။");
    } catch (error) {
      if (controller.signal.aborted) toast.info(en ? "Script review cancelled." : "Script QA ကို ရပ်လိုက်ပါပြီ။");
      else toast.error(error instanceof Error ? error.message : "Script review failed.");
    } finally {
      if (activeRequestRef.current === controller) activeRequestRef.current = null;
      setScriptQaBusy(false);
    }
  };

  const generateVoice = async () => {
    if (script.trim().length < 2) return;
    const requestedScript = script.trim();
    const dictionary = parseVoiceoverPronunciationDictionary(pronunciationDictionaryText);
    if (dictionary.errors.length > 0) {
      toast.error(dictionary.errors[0]);
      return;
    }
    const spokenScript = applyVoiceoverPronunciationDictionary(requestedScript, dictionary.entries).text;
    const controller = new AbortController();
    activeRequestRef.current = controller;
    setBusy("speak");
    setVoicePartialMessage("");
    const generationStartedAt = Date.now();
    let generatedChunkCount = 0;
    try {
      const projectId = activeProjectId ?? `vo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const project: VoiceoverProject = {
        id: projectId,
        title: requestedScript.replace(/\\s+/g, " ").slice(0, 48),
        prompt: prompt.trim(),
        script: requestedScript,
        language,
        voice,
        style,
        customStyle: customStyle.trim(),
        pronunciationGuide: pronunciationGuide.trim(),
        paragraphDirections,
        scriptLength,
        updatedAt: Date.now(),
      };
      const pendingHistory = upsertVoiceoverProject(history, project);
      setActiveProjectId(projectId);
      setHistory(pendingHistory);
      await saveVoiceoverProjects(pendingHistory).catch(() => {
        try {
          window.localStorage.setItem(VOICEOVER_HISTORY_KEY, JSON.stringify(pendingHistory));
        } catch {
          toast.info(en ? "The script could not be saved for reload recovery. Keep this tab open until generation finishes." : "Reload Recovery အတွက် Script ကို သိမ်း၍မရပါ။ အသံထုတ်ပြီးဆုံးသည်အထိ ဒီ Tab ကို မပိတ်ပါနှင့်။");
        }
      });
      const deliveryStyle = [style, customStyle.trim().slice(0, 90), pronunciationGuide.trim() ? `Pronunciation guide: ${pronunciationGuide.trim().slice(0, 70)}` : ""].filter(Boolean).join("; ").slice(0, 240);
      const signature = JSON.stringify(["inline-pause-markers-v1", requestedScript, spokenScript, language, voice, deliveryStyle, paragraphDirections]);
      const chunks = splitVoiceoverText(spokenScript, language, 45, 60);
      if (chunks.length === 0) throw new Error("The script does not contain any text to speak.");
      generatedChunkCount = chunks.length;

      let cached = partialChunksRef.current;
      if (!cached || cached.signature !== signature || cached.chunks.length !== chunks.length) {
        let recoveredChunks = await loadVoiceoverRecovery(signature).catch(() => null);
        if (recoveredChunks && recoveredChunks.length === chunks.length) {
          try {
            for (const segment of recoveredChunks) {
              if (segment) await getVoiceoverWaveform(segment);
            }
          } catch {
            recoveredChunks = null;
            await deleteVoiceoverRecovery(signature).catch(() => undefined);
          }
        }
        cached = recoveredChunks && recoveredChunks.length === chunks.length
          ? { signature, chunks: recoveredChunks }
          : { signature, chunks: Array.from({ length: chunks.length }, () => null) };
        partialChunksRef.current = cached;
        if (recoveredChunks && recoveredChunks.length === chunks.length) {
          setVoicePartialMessage(en
            ? "Recovered completed WAV segments from this browser. Only missing segments will be generated."
            : "ဒီ Browser ထဲမှာ သိမ်းထားတဲ့ WAV အပိုင်းတွေကို ပြန်ရယူပြီးပါပြီ။ မပြီးသေးတဲ့အပိုင်းတွေကိုသာ ဆက်ထုတ်ပါမယ်။");
        }
      }
      const completedBeforeStart = cached.chunks.filter((item) => item !== null).length;
      setVoiceProgress({ completed: completedBeforeStart, total: chunks.length });

      let chunkSearchOffset = 0;
      let lastParagraphIndex = 0;
      for (const chunk of chunks) {
        if (controller.signal.aborted) throw new DOMException("The request was aborted.", "AbortError");
        const chunkLocation = locateVoiceoverChunkParagraph(
          spokenScript,
          chunk.text,
          chunkSearchOffset,
          lastParagraphIndex,
        );
        const paragraphIndex = chunkLocation.paragraphIndex;
        chunkSearchOffset = chunkLocation.nextSearchOffset;
        lastParagraphIndex = paragraphIndex;
        if (cached.chunks[chunk.index]) continue;
        setVoiceProgress({
          completed: cached.chunks.filter((item) => item !== null).length,
          total: chunks.length,
        });
        const paragraphDirection = paragraphDirections[String(paragraphIndex)]?.trim();
        const chunkDeliveryStyle = paragraphDirection
          ? `${deliveryStyle.slice(0, 145)}; Paragraph direction: ${paragraphDirection.slice(0, 80)}`.slice(0, 240)
          : deliveryStyle;
        const segment = await callAudioWithRetry({
          action: "speak",
          text: addVoiceoverPauseMarkers(chunk.text),
          language,
          voice,
          style: chunkDeliveryStyle,
        }, controller.signal);
        cached.chunks[chunk.index] = segment;
        partialChunksRef.current = cached;
        await saveVoiceoverRecovery(signature, cached.chunks).catch(() => {
          setVoicePartialMessage(en
            ? "This browser could not persist recovery data. Keep this tab open until generation finishes."
            : "Browser ထဲမှာ Recovery Data သိမ်း၍မရပါ။ အသံထုတ်ပြီးဆုံးသည်အထိ ဒီ Tab ကို မပိတ်ပါနှင့်။");
        });
        setVoiceProgress({
          completed: cached.chunks.filter((item) => item !== null).length,
          total: chunks.length,
        });
      }

      if (script.trim() !== requestedScript) {
        throw new Error(en ? "The script changed during generation. Please generate audio again." : "အသံထုတ်နေစဉ် Script ပြောင်းသွားပါသည်။ ပြန်ထုတ်ပါ။");
      }
      const qaSegments: PronunciationQaAudioSegment[] = chunks.map((chunk) => {
        const segment = cached.chunks[chunk.index];
        if (!segment) throw new Error("A completed TTS segment is missing from the QA map.");
        return { text: chunk.text, blob: segment };
      });
      const completedSegments = qaSegments.map((segment) => segment.blob);
      const blob = await mergeVoiceoverWavSegments(completedSegments, 24_000_000, chunks.map((chunk) => getVoiceoverPauseAfterMs(chunk.text)));
      await deleteVoiceoverRecovery(signature).catch(() => {
        toast.info(en ? "Audio is ready, but temporary recovery data could not be cleared." : "အသံဖိုင်ရပါပြီ။ ယာယီ Recovery Data ကို ဖျက်၍မရပါ။");
      });
      const url = URL.createObjectURL(blob);
      clearAudio();
      setAudioBlob(blob);
      setGeneratedSpeechSegments({ audioBlob: blob, segments: qaSegments });
      setAudioUrl(url);
      setFileName("burma-gameplay-voiceover.wav");
      setHistory((items) => upsertVoiceoverProject(items, { ...project, updatedAt: Date.now() }));
      try {
        await saveVoiceoverAudio(projectId, blob);
      } catch {
        toast.info(en ? "Audio is ready, but local recovery storage was unavailable." : "အသံဖိုင်ရပါပြီ။ သို့သော် ဖုန်းထဲတွင် Recovery အတွက် သိမ်း၍မရပါ။");
      }
      try {
        setWaveform(await getVoiceoverWaveform(blob));
      } catch {
        setWaveform([]);
      }
      recordGenerationEvent("success", chunks.length, Date.now() - generationStartedAt);
      toast.success(en
        ? `Voice-over is ready. Merged ${chunks.length} WAV segments in your browser.`
        : `Voice-over အသံဖိုင် အဆင်သင့်ဖြစ်ပါပြီ။ WAV အပိုင်း ${chunks.length} ခုကို Browser ထဲတွင် ပေါင်းစည်းပြီးပါပြီ။`);
    } catch (error) {
      recordGenerationEvent(
        controller.signal.aborted ? "cancelled" : "failure",
        generatedChunkCount,
        Date.now() - generationStartedAt,
        error instanceof Error ? error.message : String(error),
      );
      const deliveryStyle = [style, customStyle.trim().slice(0, 90), pronunciationGuide.trim() ? `Pronunciation guide: ${pronunciationGuide.trim().slice(0, 70)}` : ""].filter(Boolean).join("; ").slice(0, 240);
      const signature = JSON.stringify(["inline-pause-markers-v1", requestedScript, spokenScript, language, voice, deliveryStyle, paragraphDirections]);
      const cached = partialChunksRef.current;
      const completedSegments = cached?.signature === signature
        ? cached.chunks.filter((item): item is Blob => item !== null)
        : [];
      if (completedSegments.length > 0) {
        try {
          const partialBlob = await mergeVoiceoverWavSegments(completedSegments);
          const preservedCache = cached;
          const url = URL.createObjectURL(partialBlob);
          clearAudio();
          partialChunksRef.current = preservedCache;
          setAudioBlob(partialBlob);
          setAudioIsPreview(true);
          setAudioUrl(url);
          setFileName("burma-gameplay-voiceover-partial.wav");
          setVoicePartialMessage(en
            ? `Partial audio preserved: ${completedSegments.length}/${cached?.chunks.length ?? 0} segments. Generate again to resume missing segments.`
            : `ပြီးစီးထားသော အသံအပိုင်း ${completedSegments.length}/${cached?.chunks.length ?? 0} ခုကို ထိန်းသိမ်းထားပါသည်။ Generate ကို ထပ်နှိပ်ပါက မပြီးသေးသောအပိုင်းမှ ဆက်လုပ်ပါမည်။`);
          setWaveform(await getVoiceoverWaveform(partialBlob).catch(() => []));
        } catch (mergeError) {
          toast.error(mergeError instanceof Error ? mergeError.message : "Completed audio segments could not be merged.");
        }
      }
      if (controller.signal.aborted) {
        toast.info(en
          ? (completedSegments.length > 0 ? "Generation cancelled. Completed segments were preserved." : "Voice generation cancelled.")
          : (completedSegments.length > 0 ? "အသံထုတ်မှု ရပ်လိုက်ပါပြီ။ ပြီးစီးထားသောအပိုင်းများကို ထိန်းသိမ်းထားပါသည်။" : "အသံထုတ်မှုကို ရပ်လိုက်ပါပြီ။"));
      } else {
        toast.error(error instanceof Error ? error.message : "အသံထုတ်၍ မရပါ။");
      }
    } finally {
      if (activeRequestRef.current === controller) activeRequestRef.current = null;
      setBusy(null);
      setVoiceProgress(null);
    }
  };

  const previewVoice = async () => {
    if (busy !== null) return;
    const controller = new AbortController();
    activeRequestRef.current = controller;
    setBusy("speak");
    try {
      setActiveProjectId(null);
      audioRestoreRef.current = null;
      const dictionary = parseVoiceoverPronunciationDictionary(pronunciationDictionaryText);
      if (dictionary.errors.length > 0) throw new Error(dictionary.errors[0]);
      const sample = dictionary.entries.length > 0
        ? dictionary.entries.slice(0, 5).map((entry) => entry.source).join(". ")
        : language === "en"
          ? "Welcome back, gamers. Stay focused, watch the map, and make every move count."
          : language === "mixed"
            ? "မင်္ဂလာပါ gamers။ Stay focused, map ကိုကြည့်ပြီး အချိန်ကိုက်ဆုံးဖြတ်ချက်ချပါ။"
            : "မင်္ဂလာပါ Gaming ချစ်သူတို့ရေ။ အရေးကြီးတဲ့အချိန်မှာ စိတ်တည်ငြိမ်ပြီး ဆုံးဖြတ်ချက်မှန်မှန် ချကြရအောင်။";
      const spokenSample = applyVoiceoverPronunciationDictionary(sample, dictionary.entries).text;
      const delivery = [style, customStyle.trim().slice(0, 70), pronunciationGuide.trim() ? `Pronunciation: ${pronunciationGuide.trim().slice(0, 70)}` : ""].filter(Boolean).join("; ").slice(0, 240);
      const blob = await callAudioWithRetry({ action: "speak", text: spokenSample, language, voice, style: delivery }, controller.signal);
      const url = URL.createObjectURL(blob);
      clearAudio();
      setAudioBlob(blob);
      setAudioIsPreview(true);
      setAudioUrl(url);
      setFileName("voice-preview.wav");
      setWaveform(await getVoiceoverWaveform(blob).catch(() => []));
      toast.success(en ? "Voice preview is ready. This used one TTS request." : "Voice Preview ရပါပြီ။ TTS Request တစ်ကြိမ် အသုံးပြုထားပါတယ်။");
    } catch (error) {
      if (controller.signal.aborted) toast.info(en ? "Voice preview cancelled." : "Voice Preview ကို ရပ်လိုက်ပါပြီ။");
      else toast.error(error instanceof Error ? error.message : "Voice preview failed.");
    } finally {
      if (activeRequestRef.current === controller) activeRequestRef.current = null;
      setBusy(null);
    }
  };

  const applyAudioEdits = async () => {
    if (!audioBlob || audioEditing) return;
    setAudioEditing(true);
    try {
      const edited = await processVoiceoverWav(audioBlob, {
        trimStartSeconds: trimStart,
        trimEndSeconds: trimEnd || duration,
        fadeInSeconds: fadeIn,
        fadeOutSeconds: fadeOut,
        gainDb,
      });
      const url = URL.createObjectURL(edited);
      setGeneratedSpeechSegments(null);
      setPronunciationQaProgress(null);
      setPronunciationQaReport(null);
      pronunciationQaCacheRef.current = null;
      setAudioBlob(edited);
      setAudioUrl(url);
      setFileName("burma-gameplay-voiceover-edited.wav");
      setTrimStart(0);
      setTrimEnd(0);
      setFadeIn(0);
      setFadeOut(0);
      setGainDb(0);
      setSplitDownloads([]);
      setWaveform(await getVoiceoverWaveform(edited));
      if (activeProjectId && !audioIsPreview) {
        await saveVoiceoverAudio(activeProjectId, edited).catch(() => {
          toast.info(en ? "Edited audio is ready but could not be saved for recovery." : "ပြင်ဆင်ထားတဲ့ အသံရပါပြီ။ Recovery အတွက် သိမ်း၍မရပါ။");
        });
      }
      toast.success(en ? "Audio edits applied." : "Audio ပြင်ဆင်မှု အောင်မြင်ပါပြီ။");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Audio editing failed.");
    } finally {
      setAudioEditing(false);
    }
  };

  const normalizeAudio = async () => {
    if (!audioBlob || audioEditing) return;
    setAudioEditing(true);
    try {
      const normalized = await normalizeVoiceoverWav(audioBlob, -18, -1);
      const url = URL.createObjectURL(normalized);
      setGeneratedSpeechSegments(null);
      setPronunciationQaProgress(null);
      setPronunciationQaReport(null);
      pronunciationQaCacheRef.current = null;
      setAudioBlob(normalized);
      setAudioUrl(url);
      setAudioQualityReport(null);
      setFileName("burma-gameplay-voiceover-normalized.wav");
      setWaveform(await getVoiceoverWaveform(normalized));
      if (activeProjectId && !audioIsPreview) {
        await saveVoiceoverAudio(activeProjectId, normalized).catch(() => {
          toast.info(en ? "Normalized audio is ready but could not be saved for recovery." : "Normalize လုပ်ပြီးပါပြီ။ Recovery အတွက် သိမ်း၍မရပါ။");
        });
      }
      toast.success(en ? "RMS normalization applied with a -1 dBFS peak ceiling." : "RMS Normalization ကို Peak -1 dBFS ကန့်သတ်ချက်ဖြင့် ပြုလုပ်ပြီးပါပြီ။");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (en ? "Audio normalization failed." : "အသံအတိုးအကျယ် ညှိ၍မရပါ။"));
    } finally {
      setAudioEditing(false);
    }
  };

  const splitAudio = async () => {
    if (!audioBlob || audioEditing) return;
    setAudioEditing(true);
    try {
      const [first, second] = await splitVoiceoverWav(audioBlob, splitAt);
      setSplitDownloads([
        { name: "voiceover-part-1.wav", url: URL.createObjectURL(first) },
        { name: "voiceover-part-2.wav", url: URL.createObjectURL(second) },
      ]);
      toast.success(en ? "Two audio segments are ready to download." : "Audio အပိုင်း ၂ ပိုင်း ခွဲပြီးပါပြီ။");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Audio split failed.");
    } finally {
      setAudioEditing(false);
    }
  };

  const organizeScript = async () => {
    if (script.trim().length < 80 || busy !== null) return;
    const controller = new AbortController();
    activeRequestRef.current = controller;
    setBusy("script");
    try {
      const result = await callApi({ action: "structure-script", text: script.trim(), language }, controller.signal);
      if (typeof result.script !== "string") throw new Error(en ? "The AI did not return a structured script." : "AI မှ ဖွဲ့စည်းထားတဲ့ Script မရရှိပါ။");
      const sections = result.script.split(/\r?\n\s*\r?\n/).map((section) => section.trim()).filter(Boolean);
      if (sections.length !== 4) throw new Error(en ? "The script was not returned in four sections." : "Script ကို အပိုင်း ၄ ပိုင်းအဖြစ် မရရှိပါ။");
      updateScript(sections.join("\n\n"));
      setParagraphIndex(0);
      toast.success(en ? "Script organized into Hook, Main Story, Climax and Ending." : "Script ကို Hook၊ Main Story၊ Climax နဲ့ Ending အဖြစ် ခွဲစီပြီးပါပြီ။");
    } catch (error) {
      if (controller.signal.aborted) toast.info(en ? "Script organization cancelled." : "Script အပိုင်းခွဲခြင်းကို ရပ်လိုက်ပါပြီ။");
      else toast.error(error instanceof Error ? error.message : "Script organization failed.");
    } finally {
      if (activeRequestRef.current === controller) activeRequestRef.current = null;
      setBusy(null);
    }
  };

  const rewriteParagraph = async () => {
    const paragraph = scriptParagraphs[paragraphIndex];
    if (!paragraph || rewriteInstruction.trim().length < 3 || busy !== null) return;
    const controller = new AbortController();
    activeRequestRef.current = controller;
    setBusy("script");
    try {
      const result = await callApi({ action: "rewrite-paragraph", text: paragraph, instruction: rewriteInstruction.trim(), language }, controller.signal);
      if (typeof result.script !== "string" || result.script.trim().length < 5) {
        throw new Error(en ? "The AI returned an empty paragraph." : "AI မှ Paragraph အသစ် မရရှိပါ။");
      }
      const blocks = script.split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean);
      blocks[paragraphIndex] = result.script.trim();
      updateScript(blocks.join("\n\n"));
      setParagraphIndex(Math.min(paragraphIndex, Math.max(0, blocks.length - 1)));
      toast.success(en ? "Selected paragraph rewritten." : "ရွေးထားတဲ့ Paragraph ကို ပြန်လည်ပြင်ဆင်ပြီးပါပြီ။");
    } catch (error) {
      if (controller.signal.aborted) toast.info(en ? "Paragraph rewrite cancelled." : "Paragraph ပြင်ဆင်မှုကို ရပ်လိုက်ပါပြီ။");
      else toast.error(error instanceof Error ? error.message : "Paragraph rewrite failed.");
    } finally {
      if (activeRequestRef.current === controller) activeRequestRef.current = null;
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-8">
      <PageHeader title="AI Voice-over Studio" desc={en ? "Turn a gaming brief into a bilingual script and natural AI narration." : "Gaming Prompt ကနေ မြန်မာ၊ English Script နဲ့ AI Voice-over အသံဖိုင် ဖန်တီးပါ။"} />
      <section className="panel space-y-3 border border-primary/30 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold"><ScanSearch className="h-5 w-5 text-primary" />{en ? "Voice Over Health Scan" : "Voice Over Error Scanner"}</div>
          <button type="button" onClick={runDiagnostics} disabled={diagnosticsBusy} className="btn btn-primary inline-flex items-center gap-2">
            <ScanSearch className="h-4 w-4" />{diagnosticsBusy ? (en ? "Scanning..." : "စစ်ဆေးနေသည်...") : (en ? "Scan for Errors" : "Error ရှာဖွေစစ်ဆေးရန်")}
          </button>
        </div>
        <p className="text-xs leading-5 text-muted-foreground">{en ? "Checks browser storage, audio engine, current script chunking, generated WAV integrity and server configuration. It does not call Gemini TTS or consume quota." : "Browser Storage၊ Audio Engine၊ Script ခွဲခြင်း၊ ထုတ်ပြီးသား WAV ဖိုင်နှင့် Server Configuration ကို စစ်ဆေးသည်။ Gemini TTS ကို မခေါ်သဖြင့် Quota မကုန်ပါ။"}</p>
        {diagnosticScannedAt !== null && <div className="space-y-2" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span>{en ? "Scan result" : "စစ်ဆေးမှုရလဒ်"}</span>
            <span className={diagnosticChecks.some((check) => check.status === "fail") ? "rounded-full bg-destructive/10 px-2 py-1 text-destructive" : "rounded-full bg-emerald-500/10 px-2 py-1 text-emerald-600"}>
              {diagnosticChecks.filter((check) => check.status === "fail").length} {en ? "confirmed error(s)" : "အတည်ပြု Error"}
            </span>
            <span className="text-muted-foreground">{new Date(diagnosticScannedAt).toLocaleString()}</span>
          </div>
          <ul className="space-y-2">
            {diagnosticChecks.map((check) => <li key={check.id} className="flex items-start gap-2 rounded-lg border border-border p-3 text-xs">
              {check.status === "pass" ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> : check.status === "fail" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" /> : <MinusCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{check.id.replace(/-/g, " ").replace(/^./, (value) => value.toUpperCase())} · {check.status.toUpperCase()}</div>
                <p className="mt-1 break-words text-muted-foreground">{check.message}</p>
              </div>
            </li>)}
          </ul>
          <p className="text-[11px] text-muted-foreground">{en ? "Only failed checks are reported as errors. Skipped checks are not failures. Gemini live TTS is intentionally not called." : "FAIL ဖြစ်သော စစ်ဆေးချက်များကိုသာ Error အဖြစ် ပြသည်။ SKIPPED သည် Error မဟုတ်ပါ။ Gemini Live TTS ကို ရည်ရွယ်ချက်ရှိရှိ မခေါ်ထားပါ။"}</p>
        <div className="rounded-lg border border-border p-3 space-y-1" aria-live="polite">
          <div className="text-xs font-semibold">{en ? "Local generation monitor · last 50 runs" : "Local Generation Monitor · နောက်ဆုံး Run ၅၀"}</div>
          <p className="text-xs text-muted-foreground">{monitoringSummary.total} runs · {monitoringSummary.success} success · {monitoringSummary.failure} failed · {monitoringSummary.cancelled} cancelled</p>
          <p className="text-xs text-muted-foreground">{en ? "Success rate" : "အောင်မြင်မှုနှုန်း"}: {monitoringSummary.successRate}% · {en ? "Average successful duration" : "အောင်မြင်သော Run ၏ ပျမ်းမျှကြာချိန်"}: {formatAudioTime(monitoringSummary.averageSuccessDurationMs / 1000)}</p>
          <p className="text-xs text-muted-foreground">{en ? "Error categories" : "Error အမျိုးအစား"}: quota {monitoringEvents.filter((event) => event.errorCategory === "quota").length} · network {monitoringEvents.filter((event) => event.errorCategory === "network").length} · timeout {monitoringEvents.filter((event) => event.errorCategory === "timeout").length} · server {monitoringEvents.filter((event) => event.errorCategory === "server").length}</p>
          <p className="text-[11px] text-muted-foreground">{en ? "Stored only in this browser. Script text, audio, API keys and request IDs are not recorded. This monitor does not expose Gemini quota." : "ဒီ Browser ထဲမှာသာ သိမ်းထားသည်။ Script စာသား၊ Audio၊ API Key နဲ့ Request ID များကို မသိမ်းပါ။ Gemini Quota ကိုလည်း မဖော်ပြနိုင်ပါ။"}</p>
        </div>
        </div>}
      </section>

      <section className="panel space-y-3 p-4 sm:p-6">
        <div className="flex items-center gap-2 font-bold"><Sparkles className="h-5 w-5 text-primary"/>{en ? "Honor of Kings Hero templates" : "Honor of Kings Hero Template များ"}</div>
        <label className="block space-y-2 text-sm font-medium">{en ? "Search or enter a Hero" : "Hero အမည် ရှာဖွေ/ထည့်သွင်းရန်"}
          <input list="hok-voiceover-heroes" value={selectedHeroName} maxLength={60} disabled={busy !== null} onChange={(event) => { if (selectedTemplateId?.startsWith("hero:")) setPrompt(""); setSelectedHeroName(event.target.value); setActiveProjectId(null); audioRestoreRef.current = null; setSelectedTemplateId(null); clearAudio(); }} className="field w-full" placeholder={en ? "Search a HoK Global Hero, e.g. Shangguan" : "HoK Global Hero အမည် ရှာပါ၊ ဥပမာ Shangguan"} />
          <datalist id="hok-voiceover-heroes">{heroOptions.map((hero) => <option key={hero} value={hero} />)}</datalist>
        </label>
        {heroTemplates.length > 0 ? <div className="grid gap-2 sm:grid-cols-2">
          {heroTemplates.map((template) => {
            const selected = selectedTemplateId === `hero:${template.id}`;
            return <button key={template.id} type="button" onClick={() => selectHeroTemplate(template)} disabled={busy !== null} aria-pressed={selected} className={`relative rounded-xl border p-3 pr-20 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50 ${selected ? "border-primary bg-primary/10 ring-2 ring-primary/40 shadow-sm" : "border-border hover:border-primary/70 hover:bg-primary/5"}`}>
              <span className="block text-sm font-semibold">{en ? template.title : template.titleMy}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{en ? template.description : template.descriptionMy}</span>
              {selected && <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-1 text-[10px] font-bold text-primary-foreground"><Check className="h-3 w-3" aria-hidden="true" />{en ? "Selected" : "ရွေးထားသည်"}</span>}
            </button>;
          })}
        </div> : <p className="text-xs text-muted-foreground">{en ? "Choose a valid Honor of Kings Global Hero to view the five ready-made templates." : "Honor of Kings Global Hero အမည် မှန်ကန်စွာ ရွေးချယ်ပါက အသင့်သုံး Template ၅ မျိုး ပေါ်လာပါမည်။"}</p>}
      </section>
      <section className="panel space-y-3 p-4 sm:p-6">
        <div className="flex items-center gap-2 font-bold"><Sparkles className="h-5 w-5 text-primary"/>{en ? "Gaming script templates" : "Gaming Script Template များ"}</div>
        <div className="grid gap-2 sm:grid-cols-2">
          {GAMING_TEMPLATES.map((template) => {
            const selected = selectedTemplateId === template.id;
            return (
              <button key={template.id} type="button" onClick={() => selectTemplate(template)} disabled={busy !== null}
                aria-pressed={selected}
                className={`relative rounded-xl border p-3 pr-20 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:opacity-50 ${
                  selected
                    ? "border-primary bg-primary/10 ring-2 ring-primary/40 shadow-sm"
                    : "border-border hover:border-primary/70 hover:bg-primary/5"
                }`}>
                <span className="block text-sm font-semibold">{template.title}</span>
                <span className="mt-1 block text-xs text-muted-foreground">{template.description}</span>
                {selected && (
                  <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-1 text-[10px] font-bold text-primary-foreground">
                    <Check className="h-3 w-3" aria-hidden="true" />
                    {en ? "Selected" : "ရွေးထားသည်"}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>
      <section className="panel space-y-4 p-4 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><WandSparkles className="h-5 w-5"/></span><div><h2 className="font-bold">{en ? "01 · Create your script" : "၀၁ · Script ဖန်တီးရန်"}</h2><p className="text-xs text-muted-foreground">{en ? "Describe the video or paste your own script." : "Video အကြောင်းအရာ Prompt ရေးပါ၊ သို့မဟုတ် ကိုယ်ပိုင် Script ကို တိုက်ရိုက်ထည့်ပါ။"}</p></div></div>
        <label className="block space-y-2 text-sm font-medium">{en ? "Video prompt" : "Video Prompt"}<textarea disabled={busy === "script"} className="field min-h-24 w-full" maxLength={1200} value={prompt} onChange={(event) => { setPrompt(event.target.value); setSelectedTemplateId(null); }} placeholder={en ? "Example: Create an exciting Honor of Kings Global hero introduction..." : "ဥပမာ - Honor of Kings Global Hero တစ်ယောက်အကြောင်း စိတ်လှုပ်ရှားစရာ Video Script ရေးပေးပါ..."}/></label>
        <div className="flex flex-wrap gap-2">
          {([{value:"my",label:"မြန်မာ"},{value:"en",label:"English"},{value:"mixed",label:"မြန်မာ + English"}] as const).map((item) => <button key={item.value} type="button" disabled={busy !== null} onClick={() => { setLanguage(item.value); clearAudio(); }} aria-pressed={language===item.value} className={"rounded-lg border px-3 py-2 text-xs font-semibold " + (language===item.value ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground")}>{item.label}</button>)}
        </div>
        <label className="block space-y-2 text-sm font-medium">{en ? "Script length" : "Script အရှည်"}
          <select disabled={busy !== null} className="field w-full sm:max-w-xs" value={scriptLength} onChange={(event) => setScriptLength(event.target.value as "short" | "standard" | "long" | "five-minute")}>
            <option value="short">{en ? "Short · 30–45 seconds" : "အတို · ၃၀–၄၅ စက္ကန့်"}</option>
            <option value="standard">{en ? "Standard · 60–90 seconds" : "ပုံမှန် · ၁–၁.၅ မိနစ်"}</option>
            <option value="long">{en ? "Long · 2–3 minutes" : "အရှည် · ၂–၃ မိနစ်"}</option>
            <option value="five-minute">{en ? "Creator · 4–5 minutes" : "Creator အရှည် · ၄–၅ မိနစ်"}</option>
          </select>
        </label>
        <button type="button" disabled={busy!==null || prompt.trim().length<5} onClick={generateScript} className="btn btn-secondary inline-flex items-center gap-2"><Sparkles className="h-4 w-4"/>{busy==="script" ? (en?"Writing...":"ရေးသားနေသည်...") : (en?"Generate script from prompt":"Prompt မှ Script ရေးပေးရန်")}</button>
        {busy === "script" && <NeonLoading variant="ai" label={en ? "Writing your script..." : "Script ရေးသားနေပါသည်..."} caption={en ? "AI is shaping your gaming story" : "AI က Gaming ဇာတ်လမ်းကို ဖန်တီးနေပါသည်"} /> }
        {busy === "script" && <button type="button" onClick={cancelGeneration} className="btn btn-secondary inline-flex items-center gap-2"><XCircle className="h-4 w-4"/>{en ? "Cancel generation" : "ဖန်တီးမှု ရပ်ရန်"}</button>}
      </section>

      <section className="panel space-y-4 p-4 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-cyan-400/10 text-cyan-300"><Mic2 className="h-5 w-5"/></span><div><h2 className="font-bold">{en ? "02 · Voice-over" : "၀၂ · အသံထုတ်ရန်"}</h2><p className="text-xs text-muted-foreground">{en ? "Edit the script, choose a voice and generate audio." : "Script ကို ပြင်ဆင်ပြီး အသံပုံစံ ရွေးကာ အသံဖိုင်ထုတ်ပါ။"}</p></div></div>
        <label className="block space-y-2 text-sm font-medium">{en ? "Voice-over script" : "အသံဖတ်မည့် Script"}<textarea ref={scriptInputRef} disabled={busy !== null} className="field min-h-44 w-full" maxLength={20000} value={script} onChange={(event) => updateScript(event.target.value)} placeholder={en ? "Your script will appear here. You can also type or paste text directly..." : "AI ရေးပေးထားတဲ့ Script ဒီမှာပေါ်လာပါမယ်။ ကိုယ်တိုင်လည်း ရေးထည့်နိုင်ပါတယ်..."}/><span className="flex flex-wrap justify-between gap-2 text-[11px] text-muted-foreground">
          <span>{script.length.toLocaleString()}/20,000 {en ? "characters" : "စာလုံး"}</span>
          <span className="inline-flex items-center gap-1"><Clock3 className="h-3 w-3"/>{en ? "Estimated" : "ခန့်မှန်း"} {formatAudioTime(estimatedSeconds)} · {en ? "approximate" : "ခန့်မှန်းချက်သာ"}</span>
        </span></label>
        <div className="space-y-3 rounded-lg border border-primary/25 bg-primary/5 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold inline-flex items-center gap-2"><ScanSearch className="h-4 w-4 text-primary" />{en ? "Master Script QA Bot" : "Master Script QA Bot"}</div>
            <button type="button" onClick={reviewScript} disabled={busy !== null || scriptQaBusy || script.trim().length < 80} className="btn btn-secondary inline-flex items-center gap-2">
              <ScanSearch className="h-4 w-4" />{scriptQaBusy ? (en ? "Reviewing..." : "စစ်ဆေးနေသည်...") : (en ? "Review Script" : "Script ကို စစ်ဆေးရန်")}
            </button>
          </div>
          <p className="text-xs text-muted-foreground">{en ? "AI reviews spelling, grammar, spoken naturalness, Burmese pronunciation risks, repetition, story flow and questionable game claims. This is a separate Gemini script-review request; it does not generate audio or use TTS." : "AI က စာလုံးပေါင်း၊ သဒ္ဒါ၊ စကားပြောသဘာဝကျမှု၊ မြန်မာအသံထွက်အခက်အခဲ၊ ထပ်နေမှု၊ ဇာတ်ကြောင်းစီးဆင်းမှုနဲ့ သံသယရှိတဲ့ Game အချက်အလက်တွေကို စစ်ဆေးပေးမယ်။ Gemini Script Request သီးခြားတစ်ကြိမ်ဖြစ်ပြီး TTS အသံမထုတ်ပါ။"}</p>
          <div className="rounded-md border border-border p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold">{en ? "Local script preflight · no AI request" : "Local Script Preflight · AI Request မလိုပါ"}</span>
              <button type="button" onClick={runScriptPreflight} disabled={busy !== null || script.trim().length === 0} className="btn btn-secondary text-xs">{en ? "Run preflight" : "Preflight စစ်ရန်"}</button>
            </div>
            {scriptPreflight && scriptPreflight.signature === JSON.stringify([script.trim(), language]) && <div aria-live="polite" className="space-y-1 text-xs">
              <p className="font-semibold">{scriptPreflight.report.status === "ready" ? (en ? "No blocking text checks" : "တားဆီးရမည့် Text ပြဿနာ မတွေ့ပါ") : (en ? "Review suggested" : "ပြန်လည်စစ်ဆေးရန် အကြံပြုသည်")}</p>
              <p className="text-muted-foreground">{scriptPreflight.report.burmeseCharacters} Burmese characters · {scriptPreflight.report.englishWords} English words · {scriptPreflight.report.estimatedCharacters.toLocaleString()} characters</p>
              {scriptPreflight.report.checks.map((check) => <p key={check.id} className="text-amber-600">{check.severity.toUpperCase()} · {check.message}{check.evidence ? ` Evidence: “${check.evidence}”` : ""}</p>)}
              <p className="text-muted-foreground">{en ? "This deterministic preflight checks text structure and language balance only; it does not verify spelling, game facts or actual pronunciation." : "ဒီ Preflight က စာသားဖွဲ့စည်းပုံနဲ့ ဘာသာစကားအချိုးကိုသာ စစ်ဆေးပါတယ်။ စာလုံးပေါင်း၊ Game အချက်အလက်နဲ့ တကယ့်အသံထွက်ကို အတည်မပြုပါ။"}</p>
            </div>}
          </div>
          {scriptQaReport && scriptQaScannedScript === JSON.stringify([script.trim(), language]) && <div className="space-y-2" aria-live="polite">
            <div className="rounded-md border border-border p-3 text-xs">
              <div className="font-semibold">{en ? "Result" : "ရလဒ်"} · {scriptQaReport.overall.replace(/_/g, " ").toUpperCase()}</div>
              <p className="mt-1 text-muted-foreground">{scriptQaReport.summary}</p>
              <p className="mt-1 text-muted-foreground">{scriptQaReport.findings.length} {en ? "evidence-verified finding(s)" : "သက်သေစစ်ဆေးပြီး တွေ့ရှိချက်"}</p>
            </div>
            {scriptQaReport.findings.map((finding, index) => <div key={index} className="rounded-md border border-border p-3 text-xs space-y-1">
              <div className="font-semibold">{finding.severity.toUpperCase()} · {finding.category}</div>
              <blockquote className="border-l-2 border-primary pl-2 text-muted-foreground">“{finding.evidence}”</blockquote>
              <p>{finding.explanation}</p>
              <p className="text-muted-foreground">{en ? "Recommendation" : "အကြံပြုချက်"}: {finding.recommendation}</p>
            </div>)}
            {scriptQaReport.findings.length === 0 && <p className="text-xs text-emerald-600">{en ? "No evidence-backed issues were found. This does not guarantee factual accuracy or audio quality." : "သက်သေပြနိုင်တဲ့ ပြဿနာ မတွေ့ပါ။ အချက်အလက်မှန်ကန်မှုနဲ့ အသံအရည်အသွေးကို အပြည့်အဝ အာမမခံပါ။"}</p>}
          </div>}
          {scriptQaReport && scriptQaScannedScript !== JSON.stringify([script.trim(), language]) && <p className="text-xs text-amber-600">{en ? "The script changed. Run the review again before generating audio." : "Script ပြောင်းလဲသွားပါပြီ။ အသံမထုတ်ခင် ပြန်စစ်ဆေးပါ။"}</p>}
        </div>
        {scriptParagraphs.length > 0 && <div className="space-y-3 rounded-lg border border-border p-3">
          <div className="flex items-center gap-2 font-semibold"><WandSparkles className="h-4 w-4 text-primary" />{en ? "Script structure & paragraph editor" : "Script အပိုင်းခွဲခြင်းနှင့် Paragraph ပြင်ဆင်ရန်"}</div>
          <p className="text-xs text-muted-foreground">{en ? "Work on one paragraph at a time. Rewriting uses one Gemini script request and does not use TTS quota." : "Paragraph တစ်ခုချင်းစီကို သီးခြားပြင်ဆင်နိုင်ပါတယ်။ ပြန်ရေးခြင်းက Gemini Script Request တစ်ကြိမ်သာ အသုံးပြုပြီး TTS Quota မသုံးပါ။"}</p>
          <button type="button" onClick={organizeScript} disabled={busy !== null || script.trim().length < 80} className="btn btn-secondary inline-flex items-center gap-2">
            <WandSparkles className="h-4 w-4" />{en ? "Organize into Hook / Main Story / Climax / Ending" : "Hook / Main Story / Climax / Ending အဖြစ် ခွဲစီရန်"}
          </button>
          <label className="block space-y-1 text-xs font-medium">{en ? "Select paragraph" : "ပြင်ဆင်မည့် Paragraph ရွေးရန်"}
            <select className="field w-full" value={Math.min(paragraphIndex, scriptParagraphs.length - 1)} onChange={(event) => setParagraphIndex(Number(event.target.value))}>
              {scriptParagraphs.map((paragraph, index) => {
                const sectionNames = en ? ["Hook", "Main Story", "Climax", "Ending"] : ["Hook", "အဓိကဇာတ်ကြောင်း", "အထွတ်အထိပ်", "နိဂုံး"];
                const label = scriptParagraphs.length === 4 ? sectionNames[index] : (en ? `Paragraph ${index + 1}` : `အပိုင်း ${index + 1}`);
                return <option key={index} value={index}>{label} · {paragraph.slice(0, 54)}{paragraph.length > 54 ? "…" : ""}</option>;
              })}
            </select>
          </label>
          <p className="rounded-md bg-muted/50 p-2 text-xs leading-5">{scriptParagraphs[Math.min(paragraphIndex, scriptParagraphs.length - 1)]}</p>
           <label className="block space-y-1 text-xs font-medium">{en ? "Voice direction for this paragraph (optional)" : "ဒီ Paragraph အတွက် အသံပြောဟန် (မဖြစ်မနေ မဟုတ်ပါ)"}
             <textarea className="field min-h-16 w-full" maxLength={120} value={paragraphDirections[String(Math.min(paragraphIndex, scriptParagraphs.length - 1))] ?? ""} onChange={(event) => { setParagraphDirections((current) => ({ ...current, [String(Math.min(paragraphIndex, scriptParagraphs.length - 1))]: event.target.value })); clearAudio(); }} placeholder={en ? "Example: Slow down, sound calm, emphasize the final sentence." : "ဥပမာ - ဖြည်းဖြည်းပြောပါ၊ အေးဆေးတဲ့ဟန်ထားပြီး နောက်ဆုံးစာကြောင်းကို အလေးပေးပါ။"} />
           </label>
          <label className="block space-y-1 text-xs font-medium">{en ? "Rewrite direction" : "ပြန်လည်ပြင်ဆင်ရန် ညွှန်ကြားချက်"}
            <textarea className="field min-h-16 w-full" maxLength={240} value={rewriteInstruction} onChange={(event) => setRewriteInstruction(event.target.value)} />
          </label>
          <button type="button" onClick={rewriteParagraph} disabled={busy !== null || !scriptParagraphs.length || rewriteInstruction.trim().length < 3} className="btn btn-secondary inline-flex items-center gap-2">
            <WandSparkles className="h-4 w-4" />{en ? "Rewrite selected paragraph" : "ရွေးထားတဲ့ Paragraph ကို ပြန်ရေးရန်"}
          </button>
          {scriptSentences.length > 0 && <div className="space-y-2 rounded-md border border-primary/30 p-3">
            <label className="block space-y-1 text-xs font-medium">{en ? "Select sentence to regenerate" : "အသံပြန်ထုတ်မည့် စာကြောင်းရွေးရန်"}
              <select className="field w-full" value={Math.min(selectedSentenceIndex, scriptSentences.length - 1)} onChange={(event) => { setSelectedSentenceIndex(Number(event.target.value)); clearSentencePreview(); }}>
                {scriptSentences.map((sentence, index) => <option key={index} value={index}>{(en ? "Sentence " : "စာကြောင်း ") + (index + 1) + " · " + sentence.slice(0, 72)}</option>)}
              </select>
            </label>
            <p className="rounded-md bg-muted/50 p-2 text-xs leading-5">{scriptSentences[Math.min(selectedSentenceIndex, scriptSentences.length - 1)]}</p>
            <button type="button" onClick={regenerateSelectedSentence} disabled={busy !== null || !scriptSentences.length} className="btn btn-secondary text-xs">
              {busy === "speak" ? (en ? "Generating sentence..." : "စာကြောင်းအသံထုတ်နေသည်...") : (en ? "Regenerate selected sentence · 1 TTS request" : "ရွေးထားတဲ့ စာကြောင်းအသံ ပြန်ထုတ်ရန် · TTS ၁ ကြိမ်")}
            </button>
            {sentencePreviewUrl && sentencePreviewBlob && <div className="space-y-2 rounded-md bg-muted/40 p-2">
              <p className="text-xs font-semibold">{en ? "New sentence preview · master audio unchanged" : "စာကြောင်းအသံ Preview အသစ် · မူရင်းအသံ မပြောင်းပါ"}</p>
              <audio controls src={sentencePreviewUrl} className="w-full" />
              <a href={sentencePreviewUrl} download="voiceover-sentence-preview.wav" className="btn btn-secondary inline-flex text-xs">{en ? "Download sentence WAV" : "စာကြောင်း WAV ဒေါင်းလုဒ်"}</a>
            </div>}
          </div>}
        </div>}
        <div className="space-y-2 rounded-lg border border-border p-3">
          <p className="text-xs font-semibold">{en ? "Insert speech cues at cursor" : "Cursor နေရာတွင် အသံညွှန်ကြားချက် ထည့်ရန်"}</p>
          <div className="flex flex-wrap gap-2">
            {([{tag:"<short pause>",label:en?"Short pause":"ခဏနား"},{tag:"<long pause>",label:en?"Long pause":"ကြာကြာနား"},{tag:"<breath>",label:en?"Breath":"အသက်ရှူသံ"},{tag:"<laugh>",label:en?"Laugh":"ရယ်သံ"}] as const).map((item) => <button key={item.tag} type="button" disabled={busy !== null} onClick={() => insertSpeechTag(item.tag)} className="rounded-md border border-border px-2 py-1.5 text-xs hover:border-primary disabled:opacity-50">{item.label}</button>)}
          </div>
          <p className="text-[11px] text-muted-foreground">{en ? "Gemini recognizes these English inline tags for pauses and human vocalizations. They are not spoken as ordinary words." : "Gemini က Pause နဲ့ လူ့အသံဆိုင်ရာ English Tag တွေကို အသံညွှန်ကြားချက်အဖြစ် ဖတ်ရှုနိုင်ပါတယ်။ ပုံမှန်စကားလုံးလို ဖတ်မှာမဟုတ်ပါ။"}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm font-medium">{en ? "Voice" : "အသံရွေးချယ်ရန်"}<select disabled={busy !== null} className="field w-full" value={voice} onChange={(event) => { setVoice(event.target.value); clearAudio(); }}><option value="Kore">Kore · Firm</option><option value="Puck">Puck · Upbeat</option><option value="Zephyr">Zephyr · Bright</option><option value="Aoede">Aoede · Breezy</option><option value="Fenrir">Fenrir · Excitable</option><option value="Charon">Charon · Informative</option></select></label>
          <button type="button" onClick={previewVoice} disabled={busy !== null} className="mt-2 rounded-md border border-border px-3 py-2 text-xs font-semibold hover:border-primary disabled:opacity-50">{pronunciationDictionary.entries.length > 0
            ? (en ? "Preview pronunciation rules (1 TTS request · first 5)" : "အသံထွက်စည်းမျဉ်း စမ်းနားထောင်ရန် (TTS ၁ ကြိမ် · ပထမ ၅ ခု)")
            : (en ? "Preview selected voice (1 TTS request)" : "ရွေးထားတဲ့အသံ စမ်းနားထောင်ရန် (TTS ၁ ကြိမ်)")}</button>
          <label className="space-y-1 text-sm font-medium">{en ? "Speaking style" : "ပြောဟန်ရွေးချယ်ရန်"}<select disabled={busy !== null} className="field w-full" value={style} onChange={(event) => { setStyle(event.target.value); clearAudio(); }}><option value="energetic gaming narrator">{en ? "Energetic gaming narrator" : "တက်ကြွတဲ့ Gaming အသံ"}</option><option value="calm and clear storyteller">{en ? "Calm storyteller" : "အေးဆေးရှင်းလင်းသော အသံ"}</option><option value="excited esports commentator">{en ? "Esports commentator" : "Esports Commentator"}</option><option value="friendly conversational creator">{en ? "Friendly creator" : "ဖော်ရွေတဲ့ Creator အသံ"}</option><option value="dramatic suspense gaming narrator">{en ? "Dramatic suspense" : "စိတ်လှုပ်ရှားဖွယ် ဇာတ်လမ်းဟန်"}</option><option value="confident tactical esports coach">{en ? "Confident tactical coach" : "ယုံကြည်မှုရှိတဲ့ နည်းဗျူဟာ Coach"}</option><option value="cinematic storytelling narrator">{en ? "Cinematic storytelling" : "ရုပ်ရှင်ဆန်တဲ့ ဇာတ်ကြောင်းပြောဟန်"}</option><option value="warm and expressive Burmese storyteller">{en ? "Expressive Burmese storyteller" : "မြန်မာဇာတ်ကြောင်းပြောဟန်"}</option></select></label>
        </div>
        <label className="block space-y-1 text-sm font-medium">{en ? "Custom delivery direction (optional)" : "ကိုယ်ပိုင် အသံပြောဟန်ညွှန်ကြားချက် (မဖြစ်မနေ မဟုတ်ပါ)"}
          <textarea disabled={busy !== null} className="field min-h-20 w-full" maxLength={180} value={customStyle} onChange={(event) => { setCustomStyle(event.target.value); clearAudio(); }} placeholder={en ? "Example: Speak clearly at a slightly fast pace, with confident and excited esports energy." : "ဥပမာ - စကားလုံးတိုင်းကို ရှင်းလင်းစွာ၊ အနည်းငယ်မြန်ဆန်ပြီး ယုံကြည်မှုရှိတဲ့ Esports Commentator ဟန်နဲ့ ပြောပါ။"} />
          <span className="block text-[11px] text-muted-foreground">{customStyle.length}/180 · {en ? "Controls delivery, pace and expression; keep the script as the exact words to speak." : "အသံပြောဟန်၊ အမြန်နှုန်းနဲ့ ခံစားချက်ကို ထိန်းညှိရန်ဖြစ်ပြီး Script ထဲမှာ ဖတ်စေချင်တဲ့ စကားလုံးတွေသာ ထားပါ။"}</span>
        </label>
        <label className="block space-y-1 text-sm font-medium">{en ? "Pronunciation guide (optional)" : "အသံထွက်လမ်းညွှန် (မဖြစ်မနေ မဟုတ်ပါ)"}
          <textarea disabled={busy !== null} className="field min-h-16 w-full" maxLength={80} value={pronunciationGuide} onChange={(event) => { setPronunciationGuide(event.target.value); clearAudio(); }} placeholder={en ? "Example: Shangguan = Shang-gwan; Xiao Qiao = Shyao Chyao" : "ဥပမာ - Shangguan နဲ့ Xiao Qiao တို့ရဲ့ အသံထွက်ကို ဘယ်လိုဖတ်ရမယ်ဆိုတာ ရေးပါ။"} />
          <span className="block text-[11px] text-muted-foreground">{pronunciationGuide.length}/80 · {en ? "Short names and pronunciation hints only." : "Hero အမည်နဲ့ အသံထွက်ညွှန်ကြားချက်တိုတို ထည့်ပါ။"}</span>
        </label>
        <label className="block space-y-1 text-sm font-medium">{en ? "Reusable pronunciation dictionary" : "ထပ်ခါသုံးနိုင်တဲ့ အသံထွက်အဘိဓာန်"}
          <textarea
            disabled={busy !== null}
            className="field min-h-28 w-full font-mono text-xs"
            maxLength={4000}
            value={pronunciationDictionaryText}
            onChange={(event) => { setPronunciationDictionaryText(event.target.value); clearAudio(); }}
            placeholder={en ? "Shangguan => ရှန်ကွမ်\nXiao Qiao => ရှောင်ချောင်\nSkill 1 => Skill One" : "Shangguan => ရှန်ကွမ်\nXiao Qiao => ရှောင်ချောင်\nSkill 1 => Skill One"}
            aria-label={en ? "Reusable pronunciation dictionary" : "ထပ်ခါသုံးနိုင်တဲ့ အသံထွက်အဘိဓာန်"}
          />
          <span className="block text-[11px] text-muted-foreground">{en ? "One rule per line: original text => spoken form. Applied to TTS only; your visible script stays unchanged. Saved in this browser and reused across projects." : "တစ်ကြောင်းလျှင် စည်းမျဉ်းတစ်ခု — မူရင်းစာသား => ဖတ်စေလိုသောပုံစံ။ TTS အသံထုတ်ရာမှာသာ ပြောင်းပြီး မူရင်း Script ကို မပြောင်းပါ။ ဒီ Browser ထဲမှာ သိမ်းပြီး Project အားလုံးမှာ ပြန်သုံးနိုင်ပါတယ်။ Preview ခလုတ်နှိပ်လျှင် ပထမ ၅ ခုကို အသံထုတ်စမ်းနိုင်ပါတယ်။"}</span>
          {pronunciationDictionary.errors.length > 0
            ? <ul role="alert" className="list-disc pl-5 text-xs text-destructive">{pronunciationDictionary.errors.map((error) => <li key={error}>{error}</li>)}</ul>
            : <p role="status" className="text-xs text-muted-foreground">{en ? `${pronunciationDictionary.entries.length} rule(s) configured · ${pronunciationPreview?.replacements.reduce((sum, item) => sum + item.count, 0) ?? 0} substitution(s) match this script.` : `စည်းမျဉ်း ${pronunciationDictionary.entries.length} ခု သိမ်းထားသည် · ဒီ Script ထဲတွင် အစားထိုးမည့်နေရာ ${pronunciationPreview?.replacements.reduce((sum, item) => sum + item.count, 0) ?? 0} ခု တွေ့သည်။`}</p>}
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy!==null || !historyLoaded || script.trim().length<2} onClick={generateVoice} className="btn btn-primary inline-flex items-center gap-2"><AudioLines className="h-4 w-4"/>{busy==="speak" ? (en?"Generating audio...":"အသံဖန်တီးနေသည်...") : (en?"Generate voice-over":"Voice-over ထုတ်ရန်")}</button>
          <button type="button" disabled={busy!==null || !historyLoaded || script.trim().length<2} onClick={saveProject} className="btn btn-secondary inline-flex items-center gap-2"><Save className="h-4 w-4"/>{en?"Save project":"Project သိမ်းရန်"}</button>
        </div>
        {busy === "speak" && <NeonLoading variant="audio" label={en ? "Generating voice-over..." : "Voice-over အသံဖန်တီးနေပါသည်..."} caption={en ? "Building your narration waveform" : "Narration အသံလှိုင်းကို ပြင်ဆင်နေပါသည်"} />}
        {busy === "speak" && voiceProgress && <p role="status" className="text-xs text-muted-foreground">{en ? `Completed ${voiceProgress.completed} of ${voiceProgress.total} WAV segments. Each segment is generated separately.` : `WAV အပိုင်း ${voiceProgress.completed}/${voiceProgress.total} ခု ပြီးစီးပါပြီ။ အပိုင်းတစ်ခုချင်းစီ သီးခြားအသံထုတ်နေပါသည်။`}</p>}
        {voicePartialMessage && <p role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs leading-5">{voicePartialMessage}</p>}
        {busy === "speak" && <button type="button" onClick={cancelGeneration} className="btn btn-secondary inline-flex items-center gap-2"><XCircle className="h-4 w-4"/>{en ? "Cancel generation" : "ဖန်တီးမှု ရပ်ရန်"}</button>}
        <p className="text-xs leading-5 text-muted-foreground">{en ? "Script and voice generation use Gemini Free Tier. Burmese is generated with Gemini 3.8 Flash TTS; language is detected from the transcript. Both stop when provider free quotas are reached; there is no paid fallback. Google may use Gemini Free Tier requests to improve its products. Do not submit private or sensitive content." : "Script ရေးခြင်းနဲ့ အသံထုတ်ခြင်းကို Gemini Free Tier ဖြင့် လုပ်ဆောင်ပါတယ်။ မြန်မာအသံအတွက် Gemini 3.8 Flash TTS ကို အသုံးပြုပြီး စာသားထဲက ဘာသာစကားကို အလိုအလျောက် ခွဲခြားသိရှိပါတယ်။ Free Tier quota ပြည့်ရင် Paid API သို့ အလိုအလျောက် မပြောင်းပါ။ Google က Free Tier Request များကို Product တိုးတက်ရေးအတွက် အသုံးပြုနိုင်ပါတယ်။ ကိုယ်ရေးကိုယ်တာ သို့မဟုတ် အရေးကြီးစာသားများ မထည့်ပါနှင့်။"}</p>
      </section>

      <section className="panel space-y-3 p-4 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold"><History className="h-5 w-5 text-primary"/>{en?"Recent projects":"လတ်တလော Project များ"}</div>
          <span className="text-xs text-muted-foreground">{history.length}/100</span>
        </div>
        <p className="text-xs text-muted-foreground">{en ? "Projects and up to eight recent WAV recovery files are stored in this browser using IndexedDB (not encrypted). Clearing browser site data removes them." : "Project နဲ့ နောက်ဆုံးထုတ်ထားတဲ့ WAV Audio ၈ ဖိုင်အထိကို ဒီဖုန်း Browser IndexedDB ထဲမှာ သိမ်းထားပါတယ် (Encryption မလုပ်ထားပါ)။ Browser Site Data ဖျက်ရင် ပျောက်သွားနိုင်ပါတယ်။"}</p>
        {history.length === 0 ? <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted-foreground">{en?"No saved projects yet.":"သိမ်းထားတဲ့ Project မရှိသေးပါ။"}</p> : <div className="space-y-2">
          {history.map((project) => <div key={project.id} className="flex items-center gap-2 rounded-lg border border-border p-3">
            <button type="button" onClick={() => openProject(project)} disabled={busy!==null} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-semibold">{project.title}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{project.language.toUpperCase()} · {project.voice} · {new Date(project.updatedAt).toLocaleDateString()}</span>
            </button>
            <button type="button" onClick={() => deleteProject(project.id)} aria-label={en?"Delete project":"Project ဖျက်ရန်"} className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-destructive"><Trash2 className="h-4 w-4"/></button>
          </div>)}
        </div>}
      </section>

      {audioUrl && <section className="panel space-y-3 p-4 sm:p-6">
        <div className="flex items-center gap-2 font-bold"><FileAudio className="h-5 w-5 text-primary"/>{en ? "Your audio is ready" : "အသံဖိုင် အဆင်သင့်ဖြစ်ပါပြီ"}</div>
        <audio ref={audioRef} controls src={audioUrl} className="w-full"
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
          onLoadedMetadata={(event) => { const seconds = Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0; setDuration(seconds); setTrimEnd(seconds); setSplitAt(seconds / 2); }}
          onEnded={() => { setIsPlaying(false); setCurrentTime(0); }}
          onError={() => { setIsPlaying(false); setPlaybackError(en ? "The audio file could not be loaded." : "အသံဖိုင်ကို ဖတ်၍မရပါ။"); }} />
        <div className="flex items-center gap-3">
          <button type="button" onClick={togglePlayback} className="btn btn-secondary inline-flex items-center gap-2" aria-label={isPlaying ? (en ? "Pause audio" : "ခဏရပ်ရန်") : (en ? "Play audio" : "ဖွင့်ရန်")}>
            {isPlaying ? <Pause className="h-4 w-4"/> : <Play className="h-4 w-4"/>}
            {isPlaying ? (en ? "Pause" : "ခဏရပ်") : (en ? "Play" : "ဖွင့်ရန်")}
          </button>
          <span className="text-xs tabular-nums text-muted-foreground">{formatAudioTime(currentTime)} / {formatAudioTime(duration)}</span>
        </div>
        <input aria-label={en ? "Seek audio" : "အသံအချိန်ရွှေ့ရန်"} type="range" min={0} max={duration || 0} step={0.1}
          value={Math.min(currentTime, duration || 0)} onChange={(event) => seekAudio(Number(event.target.value))}
          disabled={!duration} className="w-full accent-primary"/>
        {waveform.length > 0 && <div role="img" aria-label={en ? "Audio waveform preview" : "Audio Waveform Preview"} className="flex h-20 items-center gap-[2px] overflow-hidden rounded-lg border border-border bg-muted/30 px-2">
          {waveform.map((peak, index) => <span key={index} className="min-w-0 flex-1 rounded-full bg-primary/80" style={{ height: String(Math.max(4, peak * 100)) + "%" }} />)}
        </div>}
        {playbackError && <p role="alert" className="text-sm text-destructive">{playbackError}</p>}
        <div className="rounded-lg border border-border p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold">{en ? "Technical audio quality scan" : "Audio Quality နည်းပညာပိုင်း စစ်ဆေးရန်"}</span>
            <button type="button" onClick={runAudioQualityCheck} disabled={audioQualityBusy || !audioBlob} className="btn btn-secondary text-xs">{audioQualityBusy ? (en ? "Analyzing..." : "စစ်ဆေးနေသည်...") : (en ? "Analyze WAV" : "WAV စစ်ဆေးရန်")}</button>
          </div>
          {audioQualityReport?.blob === audioBlob && <div aria-live="polite" className="space-y-1 text-xs">
            <p>{formatAudioTime(audioQualityReport.report.durationSeconds)} · {audioQualityReport.report.sampleRate.toLocaleString()} Hz · {audioQualityReport.report.channels === 1 ? "Mono" : "Stereo"}</p>
            <p>Peak {audioQualityReport.report.peakDbfs} dBFS · RMS {audioQualityReport.report.rmsDbfs} dBFS · Clipped samples {audioQualityReport.report.clippedSamples}</p>
            <p>{audioQualityReport.report.silentWindows}/{audioQualityReport.report.analyzedWindows} one-second windows below -55 dBFS</p>
            {audioQualityReport.report.findings.map((finding) => <p key={finding.id} className={finding.severity === "warning" ? "text-amber-600" : "text-muted-foreground"}>{finding.severity.toUpperCase()} · {finding.message}</p>)}
            {audioQualityReport.report.findings.length === 0 && <p className="text-emerald-600">{en ? "No signal-level warnings detected. This does not confirm speech clarity or pronunciation." : "Signal Level ပိုင်း သတိပေးချက် မတွေ့ပါ။ စကားပြောရှင်းလင်းမှုနဲ့ အသံထွက်မှန်ကန်မှုကို အတည်ပြုခြင်း မဟုတ်ပါ။"}</p>}
            <p className="text-muted-foreground">{en ? "Analysis runs locally in your browser and does not consume Gemini quota." : "စစ်ဆေးမှုကို Browser ထဲမှာပဲ လုပ်ဆောင်ပြီး Gemini Quota မသုံးပါ။"}</p>
          </div>}
        </div>
        <div className="rounded-lg border border-primary/30 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold">{en ? "Speech & Burmese pronunciation QA · Gemini 3.8 Flash" : "စကားပြောစာသားနှင့် မြန်မာအသံထွက် QA · Gemini 3.8 Flash"}</span>
            <button type="button" onClick={runPronunciationQa} disabled={pronunciationQaBusy || !pronunciationQaAvailable || script.trim().length < 2} className="btn btn-secondary text-xs">{pronunciationQaBusy ? (en ? "Listening and checking..." : "နားထောင်စစ်ဆေးနေသည်...") : pronunciationQaProgress && pronunciationQaProgress.completed > 0 ? (en ? "Resume QA · " + pronunciationQaProgress.completed + "/" + pronunciationQaProgress.total : "QA ဆက်စစ်ရန် · " + pronunciationQaProgress.completed + "/" + pronunciationQaProgress.total) : (en ? "Transcribe & compare · " + pronunciationQaSegmentCount + " Gemini request(s)" : "အသံမှစာသားဖော်ပြီး နှိုင်းယှဉ်ရန် · Gemini Request " + pronunciationQaSegmentCount + " ကြိမ်")}</button>
          </div>
          <p className="text-[11px] text-muted-foreground">{generatedSpeechSegmentsForAudio
            ? (en ? "Checks each retained TTS segment against its exact spoken script. Uses one Gemini request per segment. If quota or network fails, completed checks stay in this tab and retry continues with missing segments." : "သိမ်းထားတဲ့ TTS Segment တစ်ခုချင်းစီကို သက်ဆိုင်ရာ Spoken Script နဲ့ တိတိကျကျ နှိုင်းယှဉ်စစ်ပါတယ်။ Segment တစ်ခုလျှင် Gemini Request တစ်ကြိမ် သုံးပါတယ်။ Quota သို့မဟုတ် Network ပြတ်ရင် ပြီးထားတဲ့ QA ကို ဒီ Tab ထဲမှာ ထိန်းထားပြီး မပြီးသေးတာကိုသာ ဆက်စစ်နိုင်ပါတယ်။")
            : (en ? "Checks this WAV against the pronunciation-adjusted spoken script. Uses Gemini quota. A single imported or edited WAV must be 4 MB or smaller; long generated WAVs retain their original TTS segments for full-length QA." : "ဒီ WAV ကို အသံထွက်ပြင်ဆင်ထားတဲ့ Spoken Script နဲ့ နှိုင်းယှဉ်စစ်ပါတယ်။ Gemini Quota အသုံးပြုပါတယ်။ Imported/Edited WAV တစ်ခုသည် ၄ MB အောက်ဖြစ်ရပါမည်။ ရှည်လျားတဲ့ Generated WAV တွေအတွက် မူရင်း TTS Segment တွေကို သိမ်းထားပြီး Full-length QA လုပ်နိုင်ပါတယ်။")}</p>
          {!pronunciationQaAvailable && audioBlob && <p role="alert" className="text-xs text-amber-600">{generatedSpeechSegmentsForAudio
            ? (en ? "A retained TTS segment exceeds the 4 MB per-request QA limit. Shorten or regenerate the TTS segment." : "သိမ်းထားတဲ့ TTS Segment တစ်ခုက QA Request ၄ MB ကန့်သတ်ချက်ထက် ကျော်နေပါသည်။ TTS Segment ကို တိုအောင် ပြန်ထုတ်ပါ။")
            : (en ? "This WAV is over 4 MB and has no retained TTS segment map. Run QA before editing or regenerate the voice-over." : "ဒီ WAV က ၄ MB ကျော်ပြီး မူရင်း TTS Segment Map မရှိပါ။ Audio မတည်းဖြတ်ခင် QA စစ်ပါ၊ သို့မဟုတ် Voice-over ကို ပြန်ထုတ်ပါ။")}</p>}
          {pronunciationQaProgress && <p role="status" className="text-xs text-muted-foreground">{en ? "Completed " + pronunciationQaProgress.completed + " of " + pronunciationQaProgress.total + " pronunciation QA segments. Retry resumes only missing segments." : "Pronunciation QA အပိုင်း " + pronunciationQaProgress.completed + "/" + pronunciationQaProgress.total + " ခု ပြီးစီးပါပြီ။ ပြန်နှိပ်ပါက မပြီးသေးတာကိုသာ ဆက်စစ်ပါမည်။"}</p>}
          {pronunciationQaReport?.blob === audioBlob && pronunciationQaReport.signature === JSON.stringify([script.trim(), pronunciationDictionaryText, language]) && <div aria-live="polite" className="space-y-2 text-xs">
            <p className="font-semibold">{pronunciationQaReport.report.overall.toUpperCase()} · {pronunciationQaReport.report.summary}</p>
            <div className="rounded-md bg-muted/50 p-2 whitespace-pre-wrap">{pronunciationQaReport.report.transcript}</div>
            {pronunciationQaReport.report.findings.map((finding, index) => <div key={index} className="rounded-md border border-border p-2 space-y-1">
              <p className="font-semibold">{finding.severity.toUpperCase()} · {finding.category}</p>
              <p>{en ? "Script" : "မူရင်း Script"}: {finding.evidence}</p>
              <p>{en ? "Heard" : "ကြားရသည့်အသံ"}: {finding.heard}</p>
              <p className="text-muted-foreground">{finding.explanation}</p>
              <p>{finding.recommendation}</p>
            </div>)}
            {pronunciationQaReport.report.findings.length === 0 && <p className="text-emerald-600">{en ? "No clear text mismatch detected. Listen once yourself; automated transcription cannot fully judge naturalness or accent." : "စာသားကွာခြားမှု ထင်ရှားတာ မတွေ့ပါ။ သဘာဝကျမှုနဲ့ Accent ကို AI က အပြည့်အဝ မဆုံးဖြတ်နိုင်တာကြောင့် ကိုယ်တိုင်လည်း နားထောင်စစ်ဆေးပါ။"}</p>}
          </div>}
        </div>
        <div className="space-y-3 rounded-lg border border-border p-3">
          <div className="flex items-center gap-2 font-semibold"><AudioLines className="h-4 w-4 text-primary" />{en ? "Audio editor" : "Audio တည်းဖြတ်ရန်"}</div>
          <p className="text-xs text-muted-foreground">{en ? "Edits run locally in this browser. The original Gemini audio is not requested again." : "အသံတည်းဖြတ်မှုကို ဖုန်း Browser ထဲမှာပဲ လုပ်ဆောင်ပါတယ်။ Gemini TTS ကို ထပ်မခေါ်ပါ။"}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium">{en ? "Trim start (seconds)" : "အစပိုင်း ဖြတ်ရန် (စက္ကန့်)"}
              <input className="field w-full" type="number" min={0} max={Math.max(0, duration - 0.1)} step={0.1} value={trimStart} onChange={(event) => setTrimStart(Number(event.target.value))} />
            </label>
            <label className="space-y-1 text-xs font-medium">{en ? "Trim end (seconds)" : "အဆုံးပိုင်း ဖြတ်ရန် (စက္ကန့်)"}
              <input className="field w-full" type="number" min={0.1} max={duration} step={0.1} value={trimEnd || duration} onChange={(event) => setTrimEnd(Number(event.target.value))} />
            </label>
            <label className="space-y-1 text-xs font-medium">{en ? "Fade in (seconds)" : "အသံတဖြည်းဖြည်း ဝင်ရန် (စက္ကန့်)"}
              <input className="field w-full" type="number" min={0} max={10} step={0.1} value={fadeIn} onChange={(event) => setFadeIn(Number(event.target.value))} />
            </label>
            <label className="space-y-1 text-xs font-medium">{en ? "Fade out (seconds)" : "အသံတဖြည်းဖြည်း ပျောက်ရန် (စက္ကန့်)"}
              <input className="field w-full" type="number" min={0} max={10} step={0.1} value={fadeOut} onChange={(event) => setFadeOut(Number(event.target.value))} />
            </label>
            <label className="space-y-1 text-xs font-medium">{en ? "Volume gain (dB)" : "အသံအတိုးအကျယ် (dB)"}
              <input className="field w-full" type="number" min={-24} max={12} step={1} value={gainDb} onChange={(event) => setGainDb(Number(event.target.value))} />
            </label>
            <label className="space-y-1 text-xs font-medium">{en ? "Split at (seconds)" : "အသံခွဲမည့်နေရာ (စက္ကန့်)"}
              <input className="field w-full" type="number" min={0.1} max={Math.max(0.1, duration - 0.1)} step={0.1} value={splitAt} onChange={(event) => setSplitAt(Number(event.target.value))} />
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={applyAudioEdits} disabled={audioEditing || !audioBlob} className="btn btn-secondary">{audioEditing ? (en ? "Processing..." : "လုပ်ဆောင်နေသည်...") : (en ? "Apply trim / fade / volume" : "Trim / Fade / Volume အသုံးချရန်")}</button>
            <button type="button" onClick={normalizeAudio} disabled={audioEditing || !audioBlob} className="btn btn-secondary">{audioEditing ? (en ? "Processing..." : "လုပ်ဆောင်နေသည်...") : (en ? "Normalize RMS to -18 dBFS" : "RMS -18 dBFS သို့ ညှိရန်")}</button>
            <button type="button" onClick={splitAudio} disabled={audioEditing || !audioBlob || duration < 1} className="btn btn-secondary">{en ? "Split into two files" : "Audio နှစ်ပိုင်း ခွဲရန်"}</button>
          </div>
          {splitDownloads.length > 0 && <div className="flex flex-wrap gap-2">{splitDownloads.map((item) => <a key={item.name} href={item.url} download={item.name} className="btn btn-secondary text-xs">{item.name}</a>)}</div>}
        </div>
        <div className="flex flex-wrap gap-2"><a href={audioUrl} download={fileName} className="btn btn-primary inline-flex items-center gap-2"><Download className="h-4 w-4"/>{en ? "Download WAV" : "WAV သိမ်းရန်"}</a><button type="button" onClick={clearAudio} className="btn btn-secondary inline-flex items-center gap-2"><Volume2 className="h-4 w-4"/>{en ? "Clear audio" : "အသံဖိုင်ဖယ်ရှားရန်"}</button></div></section>}
    </div>
  );
}
