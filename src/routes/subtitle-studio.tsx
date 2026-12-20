import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  ArrowUpDown,
  AudioLines,
  Captions,
  ChevronDown,
  Clock,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileText,
  FileVideo,
  Pause,
  Play,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Video,
  Volume2,
  Wand2,
} from "lucide-react";
import { PageHeader, seo, useUiLanguage, NeonLoading } from "@/components/app/ui";
import { toast } from "sonner";
import { loadVoiceoverAudio, loadVoiceoverProjects } from "@/lib/voiceover-storage";
import type { VoiceoverProject } from "@/lib/voiceover-history";
import { buildScriptCaptionSegments, getWavDurationSeconds, type ScriptCaptionLanguage } from "@/lib/script-captions";
import { createManualSubtitleSegment, parseSubtitleFileContent } from "@/lib/subtitle-local";
import { extractChunkedVideoAudio, mergeChunkSegments } from "@/lib/subtitle-audio-extractor";
import { LocalVideoEditor } from "@/components/app/local-video-editor";
import {
  advanceTapSyncCue,
  RECAP_HANDOFF_PROJECT_KEY,
  RECAP_SUBTITLE_PRESETS,
  splitRecapCaptionSegments,
  type RecapSubtitlePreset,
} from "@/lib/recap-studio";

export const Route = createFileRoute("/subtitle-studio")({
  head: () => seo("AI Subtitle Studio", "Video တင်လိုက်တာနဲ့ အသံနားထောင်ပြီး စာတန်းအဟောင်းဖုံးကာ ရွေးချယ်ထားတဲ့ ဘာသာစကားနဲ့ Subtitle ထိုးပါ"),
  component: Page,
});

type Segment = { start: number; end: number; text: string };
type TargetLanguage = "none" | "my" | "en";
type SubtitleFont = "Arial" | "Georgia" | "system-ui" | "sans-serif" | "serif";
type ExportResolution = "480" | "720" | "1080" | "original";
type ExportFps = "24" | "25" | "30" | "50" | "60" | "original";
type CoverMode = "solid" | "blur";

function hexToRgba(hex: string, alpha: number) {
  const value = hex.replace("#", "");
  const normalized = value.length === 3 ? value.split("").map((part) => part + part).join("") : value;
  const number = Number.parseInt(normalized, 16);
  if (!Number.isFinite(number)) return `rgba(0, 0, 0, ${alpha})`;
  return `rgba(${(number >> 16) & 255}, ${(number >> 8) & 255}, ${number & 255}, ${alpha})`;
}

function formatSrtTime(seconds: number) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const milli = ms % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(milli).padStart(3, "0")}`;
}

function Page() {
  const en = useUiLanguage() === "en";
  const [file, setFile] = useState<File | null>(null);
  const [voiceoverProjects, setVoiceoverProjects] = useState<VoiceoverProject[]>([]);
  const [selectedVoiceoverId, setSelectedVoiceoverId] = useState("");
  const [voiceoverAudio, setVoiceoverAudio] = useState<Blob | null>(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [target, setTarget] = useState<TargetLanguage>("my");
  const [autoListenOnUpload, setAutoListenOnUpload] = useState(true);
  const [segments, setSegments] = useState<Segment[]>([]);

  // Old burned-in subtitle remover / cover strip controls
  const [coverEnabled, setCoverEnabled] = useState(true);
  const [coverHeight, setCoverHeight] = useState(18);
  const [coverBottomOffset, setCoverBottomOffset] = useState(0);
  const [coverMode, setCoverMode] = useState<CoverMode>("solid");
  const [coverColor, setCoverColor] = useState("#080808");
  const [coverOpacity, setCoverOpacity] = useState(96);

  // Subtitle styling
  const [subtitleFontSize, setSubtitleFontSize] = useState(36);
  const [subtitleFont, setSubtitleFont] = useState<SubtitleFont>("Arial");
  const [subtitleColor, setSubtitleColor] = useState("#ffffff");
  const [subtitleOutline, setSubtitleOutline] = useState("#000000");
  const [subtitleOutlineWidth, setSubtitleOutlineWidth] = useState(4);
  const [subtitleShadowColor, setSubtitleShadowColor] = useState("#000000");
  const [subtitleShadowBlur, setSubtitleShadowBlur] = useState(4);
  const [subtitlePosition, setSubtitlePosition] = useState<"upper" | "middle" | "lower">("lower");
  const [subtitleBackground, setSubtitleBackground] = useState(55);
  const [subtitleBackgroundColor, setSubtitleBackgroundColor] = useState("#000000");
  const [selectedPresetId, setSelectedPresetId] = useState("classic");

  // MP4 Export settings
  const [exportResolution, setExportResolution] = useState<ExportResolution>("original");
  const [exportFps, setExportFps] = useState<ExportFps>("original");
  const [exportBitrate, setExportBitrate] = useState(8);

  // Runtime state
  const [busy, setBusy] = useState<"auto" | "render" | null>(null);
  const [autoPercent, setAutoPercent] = useState(0);
  const [autoChunkLabel, setAutoChunkLabel] = useState("");
  const [autoError, setAutoError] = useState("");
  const [renderUrl, setRenderUrl] = useState("");
  const [renderName, setRenderName] = useState("subtitle-video.mp4");
  const [progress, setProgress] = useState("");
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoCurrentTime, setVideoCurrentTime] = useState(0);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [showLiveOverlay, setShowLiveOverlay] = useState(true);

  // Voice-over mixer & manual fallback
  const [manualScript, setManualScript] = useState("");
  const [manualLanguage, setManualLanguage] = useState<ScriptCaptionLanguage>(en ? "en" : "my");
  const [manualDuration, setManualDuration] = useState(30);
  const [originalVideoVolume, setOriginalVideoVolume] = useState(100);
  const [voiceoverVolume, setVoiceoverVolume] = useState(100);
  const [voiceoverPreviewUrl, setVoiceoverPreviewUrl] = useState("");
  const [tapSyncIndex, setTapSyncIndex] = useState(0);

  const autoAbortRef = useRef<AbortController | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const voiceoverPreviewAudioRef = useRef<HTMLAudioElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioDestinationRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const videoGainRef = useRef<GainNode | null>(null);
  const voiceoverSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const animationRef = useRef<number>(0);

  useEffect(() => {
    let active = true;
    void loadVoiceoverProjects(localStorage.getItem("bgc-voiceover-projects-v1"))
      .then(async (projects) => {
        if (!active) return;
        setVoiceoverProjects(projects);
        let handoffId = "";
        try {
          handoffId = localStorage.getItem(RECAP_HANDOFF_PROJECT_KEY) ?? "";
        } catch {
          handoffId = "";
        }
        const matched = handoffId ? projects.find((item) => item.id === handoffId) : undefined;
        const initialId = matched?.id ?? projects[0]?.id ?? "";
        setSelectedVoiceoverId(initialId);

        if (matched) {
          try {
            localStorage.removeItem(RECAP_HANDOFF_PROJECT_KEY);
          } catch {
            // Ignore storage errors.
          }
          const audio = await loadVoiceoverAudio(matched.id).catch(() => null);
          if (!active) return;
          if (audio) {
            try {
              const duration = getWavDurationSeconds(await audio.slice(0, 44).arrayBuffer());
              const captions = buildScriptCaptionSegments(matched.script, duration, matched.language);
              setVoiceoverAudio(audio);
              setOriginalVideoVolume(15);
              if (captions.length > 0) {
                setSegments(captions);
                setTarget("none");
              }
              toast.success(en ? "Recap Voice Over loaded from studio." : "Voice Over Studio မှ အသံနဲ့ စာတန်းကို တိုက်ရိုက်ယူပြီးပါပြီ။");
            } catch {
              setVoiceoverAudio(audio);
              setOriginalVideoVolume(15);
            }
          } else if (matched.script.trim()) {
            setManualScript(matched.script);
          }
        }
      })
      .catch(() => {
        if (active) toast.error(en ? "Could not read local Voice Over projects." : "Voice Over Project များကို ဖတ်မရပါ။");
      });
    return () => { active = false; };
  }, [en]);

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);
  useEffect(() => {
    if (!voiceoverAudio) {
      setVoiceoverPreviewUrl("");
      return;
    }
    const nextUrl = URL.createObjectURL(voiceoverAudio);
    setVoiceoverPreviewUrl(nextUrl);
    return () => { URL.revokeObjectURL(nextUrl); };
  }, [voiceoverAudio]);
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = Math.min(1, Math.max(0, originalVideoVolume / 100));
    }
    if (videoGainRef.current) {
      videoGainRef.current.gain.value = Math.min(1, Math.max(0, originalVideoVolume / 100));
    }
  }, [originalVideoVolume, videoUrl]);
  useEffect(() => {
    if (voiceoverPreviewAudioRef.current) {
      voiceoverPreviewAudioRef.current.volume = Math.min(1, Math.max(0, voiceoverVolume / 100));
    }
  }, [voiceoverVolume, voiceoverPreviewUrl]);
  useEffect(() => () => { if (renderUrl) URL.revokeObjectURL(renderUrl); }, [renderUrl]);
  useEffect(() => () => {
    autoAbortRef.current?.abort();
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    void audioContextRef.current?.close();
  }, []);

  const cancelAutoListen = () => {
    autoAbortRef.current?.abort();
    autoAbortRef.current = null;
    setBusy((current) => (current === "auto" ? null : current));
    setAutoChunkLabel("");
    setProgress("");
  };

  const runAutoListenSubtitles = async (targetFile: File, language: TargetLanguage) => {
    autoAbortRef.current?.abort();
    const controller = new AbortController();
    autoAbortRef.current = controller;

    setBusy("auto");
    setAutoError("");
    setAutoPercent(5);
    setAutoChunkLabel(en ? "Scanning video audio…" : "Video အသံကို စစ်ဆေးနေပါတယ်…");
    setProgress(en ? "Extracting audio quickly in your browser…" : "Browser ထဲမှာ Video အသံကို အမြန်ထုတ်ယူနေပါတယ်…");

    try {
      const { durationSeconds, chunks } = await extractChunkedVideoAudio(
        targetFile,
        (info) => {
          const decodeProgress = info.totalChunks > 0
            ? Math.round((info.currentChunk / info.totalChunks) * 35)
            : 10;
          setAutoPercent(decodeProgress);
          setAutoChunkLabel(en ? info.messageEn : info.messageMy);
        },
        controller.signal,
      );

      if (durationSeconds > 0) {
        setVideoDuration((prev) => (prev > 0 ? prev : durationSeconds));
        setManualDuration(Math.max(1, Math.round(durationSeconds)));
      }

      const authHeaders = new Headers();
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session?.access_token) {
          authHeaders.set("Authorization", `Bearer ${data.session.access_token}`);
        }
      } catch {
        // Anonymous rate-limited request works without login.
      }

      let collected: Segment[] = [];
      for (let i = 0; i < chunks.length; i += 1) {
        const chunk = chunks[i]!;
        if (controller.signal.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }

        const stepPercent = 35 + Math.round(((i + 0.3) / chunks.length) * 65);
        setAutoPercent(Math.min(96, stepPercent));
        setAutoChunkLabel(
          en
            ? `Listening & translating part ${i + 1}/${chunks.length} (${formatSrtTime(chunk.startSec).slice(3, 8)}–${formatSrtTime(chunk.endSec).slice(3, 8)})`
            : `အသံနားထောင်ပြီး စာတန်းထိုးနေပါတယ် · အပိုင်း ${i + 1}/${chunks.length} (${formatSrtTime(chunk.startSec).slice(3, 8)}–${formatSrtTime(chunk.endSec).slice(3, 8)})`,
        );
        setProgress(
          en
            ? `Listening to part ${i + 1} of ${chunks.length}…`
            : `အပိုင်း ${i + 1}/${chunks.length} ကို အသံနားထောင်ပြီး Subtitle ထုတ်နေပါတယ်…`,
        );

        const form = new FormData();
        form.append("audio", new File([chunk.blob], `chunk-${i + 1}.wav`, { type: "audio/wav" }));
        form.append("target", language);
        form.append("offsetSeconds", String(chunk.startSec));
        form.append("allowEmpty", "1");

        const response = await fetch("/api/subtitles", {
          method: "POST",
          headers: authHeaders,
          body: form,
          signal: controller.signal,
        });
        const payload = await response.json().catch(() => ({})) as { segments?: Segment[]; error?: string };
        if (!response.ok) {
          throw new Error(payload.error || (en ? "Auto subtitle generation failed." : "အသံမှ Subtitle ထုတ်ယူမှု မအောင်မြင်ပါ။"));
        }

        if (Array.isArray(payload.segments) && payload.segments.length > 0) {
          collected = mergeChunkSegments(collected, payload.segments);
          setSegments(collected);
          setTapSyncIndex(0);
        }
      }

      if (collected.length === 0) {
        throw new Error(en ? "No spoken dialogue was detected in this video's audio." : "ဒီ Video အသံထဲမှာ စကားပြောစာသား မတွေ့ရှိပါ။");
      }

      setAutoPercent(100);
      setAutoChunkLabel("");
      setProgress(
        en
          ? `Ready · ${collected.length} subtitles generated across ${chunks.length} audio ${chunks.length === 1 ? "part" : "parts"}.`
          : `ပြီးပါပြီ · အသံအပိုင်း ${chunks.length} ပိုင်းမှ Subtitle ${collected.length} ကြောင်း ထုတ်ပေးပြီးပါပြီ။`,
      );
      toast.success(
        en
          ? `Generated ${collected.length} subtitles from video audio.`
          : `Video အသံကို နားထောင်ပြီး Subtitle ${collected.length} ကြောင်း ထုတ်ပြီးပါပြီ။`,
      );
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      const message = error instanceof Error
        ? error.message
        : en ? "Could not auto-generate subtitles." : "Subtitle အလိုအလျောက်ထုတ်ရာတွင် အမှားဖြစ်နေပါတယ်။";
      setAutoError(message);
      setProgress("");
      toast.error(message);
    } finally {
      if (autoAbortRef.current === controller) {
        autoAbortRef.current = null;
        setBusy(null);
      }
    }
  };

  const chooseFile = (next: File | null) => {
    if (!next) return;
    if (next.size > 1024 * 1024 * 1024) {
      toast.error(en ? "Please choose a video up to 1 GB." : "Video ဖိုင် 1GB အောက်ကို ရွေးပါ။");
      return;
    }
    if (!next.type.startsWith("video/") && !/\.(mp4|webm|mov|m4v|mkv)$/i.test(next.name)) {
      toast.error(en ? "Choose a video file." : "Video ဖိုင်ကို ရွေးပါ။");
      return;
    }
    autoAbortRef.current?.abort();
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    if (renderUrl) URL.revokeObjectURL(renderUrl);
    setFile(next);
    setVideoDuration(0);
    setVideoCurrentTime(0);
    setVideoPlaying(false);
    setVideoUrl(URL.createObjectURL(next));
    setRenderUrl("");
    setAutoError("");
    setAutoPercent(0);
    setProgress("");

    if (autoListenOnUpload) {
      void runAutoListenSubtitles(next, target);
    }
  };

  const getAudioCapture = async (video: HTMLVideoElement) => {
    let context = audioContextRef.current;
    if (!context) {
      context = new AudioContext();
      audioContextRef.current = context;
      const source = context.createMediaElementSource(video);
      const gain = context.createGain();
      gain.gain.value = Math.min(1, Math.max(0, originalVideoVolume / 100));
      videoGainRef.current = gain;
      const destination = context.createMediaStreamDestination();
      source.connect(gain);
      gain.connect(destination);
      gain.connect(context.destination);
      audioDestinationRef.current = destination;
    }
    if (videoGainRef.current) {
      videoGainRef.current.gain.value = Math.min(1, Math.max(0, originalVideoVolume / 100));
    }
    if (context.state === "suspended") await context.resume();
    return audioDestinationRef.current!.stream;
  };

  const importVoiceoverProject = async () => {
    if (!selectedVoiceoverId) { toast.error(en ? "Choose a Voice Over project first." : "Voice Over Project ကို ရွေးပါ။"); return; }
    try {
      const project = voiceoverProjects.find((item) => item.id === selectedVoiceoverId);
      if (!project) throw new Error(en ? "The selected Voice Over project is no longer available." : "ရွေးထားသော Voice Over Project ကို မတွေ့ပါ။");
      const audio = await loadVoiceoverAudio(project.id);
      if (!audio) throw new Error(en ? "This project has no saved WAV audio. Open Voice Over Studio and save or regenerate its audio first." : "ဒီ Project မှာ WAV အသံမသိမ်းထားပါ။ Voice Over Studio မှာ Audio ကို ပြန်သိမ်းပါ သို့မဟုတ် ပြန်ထုတ်ပါ။");
      const duration = getWavDurationSeconds(await audio.slice(0, 44).arrayBuffer());
      const captions = buildScriptCaptionSegments(project.script, duration, project.language);
      if (!captions.length) throw new Error(en ? "No usable captions could be built from this script." : "ဒီ Script မှာ အသုံးပြုနိုင်တဲ့ Caption မထုတ်နိုင်ပါ။");
      setVoiceoverAudio(audio); setOriginalVideoVolume(15); setSegments(captions); setTapSyncIndex(0); setTarget("none");
      setProgress(en ? "Voice Over imported. Original video audio lowered to 15% for clean recap narration." : "Voice Over ကို ယူပြီးပါပြီ။ Recap အသံရှင်းစေရန် မူရင်း Video အသံကို 15% သို့ လျှော့ထားပါတယ်။");
      toast.success(en ? "Voice Over imported without AI." : "Voice Over ကို AI မသုံးဘဲ တိုက်ရိုက်ယူပြီးပါပြီ။");
    } catch (error) { toast.error(error instanceof Error ? error.message : (en ? "Voice Over import failed." : "Voice Over ယူ၍မရပါ။")); }
  };

  const importSubtitleFile = async (nextFile: File | null) => {
    if (!nextFile) return;
    if (nextFile.size > 2 * 1024 * 1024) {
      toast.error(en ? "Choose an SRT or VTT file up to 2 MB." : "2 MB အောက် SRT/VTT ဖိုင်ကို ရွေးပါ။");
      return;
    }
    try {
      const content = await nextFile.text();
      const parsed = parseSubtitleFileContent(content);
      if (parsed.length === 0) {
        throw new Error(en ? "No valid SRT or VTT subtitle cues were found in this file." : "ဒီဖိုင်ထဲမှာ မှန်ကန်တဲ့ SRT/VTT စာတန်းအချက်အလက် မတွေ့ပါ။");
      }
      setSegments(parsed);
      setTapSyncIndex(0);
      setProgress(en
        ? `Imported ${parsed.length} subtitle lines from ${nextFile.name} (no AI).`
        : `${nextFile.name} မှ စာတန်း ${parsed.length} ကြောင်း ထည့်သွင်းပြီးပါပြီ (AI မသုံးပါ)။`);
      toast.success(en ? `Imported ${parsed.length} subtitle lines.` : `စာတန်း ${parsed.length} ကြောင်း ထည့်ပြီးပါပြီ။`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : (en ? "Could not read subtitle file." : "Subtitle ဖိုင်ကို ဖတ်၍မရပါ။"));
    }
  };

  const buildCaptionsFromScriptLocally = () => {
    const trimmed = manualScript.trim();
    if (!trimmed) {
      toast.error(en ? "Paste or write a script first." : "အရင်ဆုံး Script စာသား ထည့်ပါ။");
      return;
    }
    const targetSeconds = videoDuration > 0
      ? videoDuration
      : Number.isFinite(manualDuration) && manualDuration > 0
        ? manualDuration
        : 30;
    const built = buildScriptCaptionSegments(trimmed, targetSeconds, manualLanguage);
    if (built.length === 0) {
      toast.error(en ? "Could not split this script into timed captions." : "ဒီ Script ကို Subtitle အပိုင်းများအဖြစ် မခွဲနိုင်ပါ။");
      return;
    }
    setSegments(built);
    setTapSyncIndex(0);
    setProgress(en
      ? `Built ${built.length} timed captions over ${targetSeconds.toFixed(1)}s without AI. Adjust timing below if needed.`
      : `AI မသုံးဘဲ ${targetSeconds.toFixed(1)} စက္ကန့်အတွက် စာတန်း ${built.length} ကြောင်း ထုတ်ပြီးပါပြီ။ လိုအပ်ရင် အောက်မှာ Timing ညှိနိုင်ပါတယ်။`);
    toast.success(en ? `Created ${built.length} captions without AI.` : `AI မသုံးဘဲ စာတန်း ${built.length} ကြောင်း ဖန်တီးပြီးပါပြီ။`);
  };

  const addManualSubtitleLine = () => {
    const currentVideoTime = videoRef.current?.currentTime ?? 0;
    const nextSegment = createManualSubtitleSegment(segments, currentVideoTime, videoDuration);
    setSegments((old) => [...old, nextSegment]);
  };

  const stampVideoTime = (index: number, field: "start" | "end") => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.currentTime)) return;
    const time = Number(video.currentTime.toFixed(1));
    setSegments((old) => old.map((item, itemIndex) => {
      if (itemIndex !== index) return item;
      if (field === "start") {
        return { ...item, start: time, end: Math.max(time + 0.5, item.end) };
      }
      return { ...item, end: Math.max(item.start, time) };
    }));
  };

  const deleteSubtitleLine = (index: number) => {
    setSegments((old) => old.filter((_, itemIndex) => itemIndex !== index));
  };

  const sortSubtitleLines = () => {
    setSegments((old) => [...old].sort((a, b) => a.start - b.start || a.end - b.end));
    toast.success(en ? "Subtitles sorted by start time." : "စာတန်းများကို အချိန်အစဉ်လိုက် စီပြီးပါပြီ။");
  };

  const applyRecapPreset = (preset: RecapSubtitlePreset) => {
    setSelectedPresetId(preset.id);
    setSubtitleFont(preset.font);
    setSubtitleFontSize(preset.fontSize);
    setSubtitleColor(preset.color);
    setSubtitleOutline(preset.outline);
    setSubtitleOutlineWidth(preset.outlineWidth);
    setSubtitleShadowColor(preset.shadowColor);
    setSubtitleShadowBlur(preset.shadowBlur);
    setSubtitleBackgroundColor(preset.backgroundColor);
    setSubtitleBackground(preset.background);
    setSubtitlePosition(preset.position);
    setCoverHeight(preset.coverHeight);
    if (preset.coverHeight > 0) setCoverEnabled(true);
  };

  const formatForRecapLines = () => {
    if (segments.length === 0) return;
    const formatted = splitRecapCaptionSegments(segments, 38);
    setSegments(formatted);
    setTapSyncIndex(0);
    toast.success(en ? `Formatted into ${formatted.length} snappy recap lines.` : `Recap ကြည့်လို့ကောင်းအောင် စာတန်း ${formatted.length} ကြောင်းအဖြစ် ခွဲစီပြီးပါပြီ။`);
  };

  const handleTapSyncNext = () => {
    if (!videoRef.current || segments.length === 0) return;
    const safeIndex = Math.min(tapSyncIndex, segments.length - 1);
    const current = videoRef.current.currentTime || 0;
    const result = advanceTapSyncCue(segments, safeIndex, current);
    setSegments(result.segments);
    setTapSyncIndex(result.nextIndex);
  };

  const toggleStagePlayback = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  };

  const downloadSrt = () => {
    const content = segments.map((s, i) => `${i + 1}\n${formatSrtTime(s.start)} --> ${formatSrtTime(s.end)}\n${s.text}`).join("\n\n");
    const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "subtitles.srt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const effectiveCoverHeight = coverEnabled ? coverHeight : 0;

  const renderVideo = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !videoUrl) {
      toast.error(en ? "Choose a video first." : "Video ဖိုင်ကို အရင်ရွေးပါ။");
      return;
    }
    let audioStream = audioDestinationRef.current?.stream;
    let voiceoverSource: AudioBufferSourceNode | null = null;
    if (!audioStream && video) audioStream = await getAudioCapture(video);
    if (!video || !canvas || !audioStream || !segments.length) {
      toast.error(en ? "Generate or add subtitles first." : "အရင်ဆုံး Subtitle ထည့်ပါ။");
      return;
    }
    if (!("MediaRecorder" in window) || !canvas.captureStream) {
      toast.error(en ? "Video export is not supported in this browser." : "ဒီ Browser မှာ Video Export မရပါ။ Chrome ကို သုံးကြည့်ပါ။");
      return;
    }
    try {
      if (voiceoverPreviewAudioRef.current) voiceoverPreviewAudioRef.current.pause();
      if (audioContextRef.current?.state === "suspended") await audioContextRef.current.resume();
      if (voiceoverAudio) {
        const context = audioContextRef.current, destination = audioDestinationRef.current;
        if (!context || !destination) throw new Error("Audio mixer is unavailable.");
        const voiceBuffer = await context.decodeAudioData(await voiceoverAudio.arrayBuffer());
        if (voiceBuffer.duration > video.duration + 0.25) {
          throw new Error(en ? "Voice Over is longer than the selected video." : "Voice Over အသံကြာချိန်က Video ထက် ပိုရှည်နေပါတယ်။");
        }
        voiceoverSource = context.createBufferSource(); voiceoverSource.buffer = voiceBuffer;
        const voiceGain = context.createGain();
        voiceGain.gain.value = Math.min(1.5, Math.max(0, voiceoverVolume / 100));
        voiceoverSource.connect(voiceGain);
        voiceGain.connect(destination);
        voiceoverSourceRef.current = voiceoverSource;
      }
      const sourceWidth = video.videoWidth || 1280;
      const sourceHeight = video.videoHeight || 720;
      const requestedHeight = exportResolution === "original" ? 1080 : Number(exportResolution);
      const scale = Math.min(1, requestedHeight / sourceHeight);
      canvas.width = Math.max(2, Math.round(sourceWidth * scale / 2) * 2);
      canvas.height = Math.max(2, Math.round(sourceHeight * scale / 2) * 2);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is unavailable.");
      const requestedFps = exportFps === "original" ? 60 : Number(exportFps);
      const canvasStream = canvas.captureStream(Math.min(60, requestedFps));
      const combined = new MediaStream([...canvasStream.getVideoTracks(), ...audioStream.getAudioTracks()]);
      const mimeType = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1", "video/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) {
        throw new Error(en ? "This browser cannot record MP4 directly. Use Chrome with H.264 MP4 MediaRecorder support." : "ဒီ Browser မှာ MP4/H.264 တိုက်ရိုက် Export မထောက်ပံ့ပါ။ Chrome Browser နဲ့ စမ်းကြည့်ပါ။");
      }
      const recorder = new MediaRecorder(combined, { mimeType, videoBitsPerSecond: Math.min(50, Math.max(1, exportBitrate)) * 1000000, audioBitsPerSecond: 192000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        const output = new Blob(chunks, { type: recorder.mimeType || "video/mp4" });
        setRenderUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(output); });
        setRenderName((file?.name.replace(/\.[^.]+$/, "") || "video") + "-subtitled.mp4");
        setBusy(null);
        setProgress("");
        toast.success(en ? "Subtitled MP4 is ready." : "Subtitle ပါတဲ့ MP4 Video အဆင်သင့်ဖြစ်ပါပြီ။");
      };

      const draw = () => {
        if (!video || !ctx) return;
        const w = canvas.width, h = canvas.height;
        ctx.drawImage(video, 0, 0, w, h);

        const coverBandH = h * (effectiveCoverHeight / 100);
        const coverBottomPx = h * (coverBottomOffset / 100);
        const coverY = Math.max(0, h - coverBottomPx - coverBandH);

        if (effectiveCoverHeight > 0) {
          if (coverMode === "blur") {
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, coverY, w, coverBandH);
            ctx.clip();
            ctx.filter = `blur(${Math.max(10, Math.round(w / 90))}px)`;
            ctx.drawImage(video, 0, 0, w, h);
            ctx.filter = "none";
            ctx.fillStyle = hexToRgba(coverColor, Math.max(0.45, Math.min(0.88, coverOpacity / 120)));
            ctx.fillRect(0, coverY, w, coverBandH);
            ctx.restore();
          } else {
            ctx.fillStyle = hexToRgba(coverColor, coverOpacity / 100);
            ctx.fillRect(0, coverY, w, coverBandH);
          }
        }

        const current = segments.find((s) => video.currentTime >= s.start && video.currentTime <= s.end);
        if (current) {
          const fontSize = Math.max(16, Math.round(Math.min(subtitleFontSize, 72) * w / 1280));
          ctx.font = `700 ${fontSize}px ${subtitleFont}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.strokeStyle = subtitleOutline;
          ctx.lineWidth = Math.max(1, subtitleOutlineWidth * w / 1280);
          ctx.lineJoin = "round";
          ctx.shadowColor = subtitleShadowColor;
          ctx.shadowBlur = subtitleShadowBlur * w / 1280;

          const words = current.text.split(/\s+/);
          const lines: string[] = [];
          let line = "";
          for (const word of words) {
            const test = line ? line + " " + word : word;
            if (ctx.measureText(test).width > w * 0.88 && line) { lines.push(line); line = word; }
            else line = test;
          }
          if (line) lines.push(line);

          const lineHeight = fontSize * 1.25;
          const bandHeight = Math.min(h * 0.28, lineHeight * Math.min(lines.length, 3) + fontSize * 0.8);
          const lowerCenter = effectiveCoverHeight > 0
            ? Math.min(h - bandHeight / 2, coverY + coverBandH / 2)
            : h - bandHeight / 2 - h * 0.03;
          const centerY = subtitlePosition === "upper"
            ? bandHeight / 2 + h * 0.04
            : subtitlePosition === "middle"
              ? h / 2
              : lowerCenter;

          if (subtitleBackground > 0) {
            ctx.fillStyle = hexToRgba(subtitleBackgroundColor, subtitleBackground / 100);
            ctx.fillRect(w * 0.04, centerY - bandHeight / 2, w * 0.92, bandHeight);
          }
          lines.slice(0, 3).forEach((text, index) => {
            const y = centerY + (index - (Math.min(lines.length, 3) - 1) / 2) * lineHeight;
            ctx.strokeText(text, w / 2, y, w * 0.9);
            ctx.fillStyle = subtitleColor;
            ctx.fillText(text, w / 2, y, w * 0.9);
          });
          ctx.shadowBlur = 0;
        }
        if (!video.paused && !video.ended) animationRef.current = requestAnimationFrame(draw);
      };

      recorder.start(1000);
      setBusy("render");
      setProgress(en ? "Exporting subtitled MP4 in your browser…" : "Subtitle ပါတဲ့ MP4 ကို Browser ထဲမှာ ထုတ်နေပါတယ်…");
      video.currentTime = 0;
      video.onended = () => {
        cancelAnimationFrame(animationRef.current);
        if (voiceoverSourceRef.current) {
          try { voiceoverSourceRef.current.stop(); } catch { /* already ended */ }
          voiceoverSourceRef.current = null;
        }
        if (recorder.state !== "inactive") recorder.stop();
      };
      await video.play();
      voiceoverSource?.start(0);
      draw();
    } catch (error) {
      if (voiceoverSourceRef.current) {
        try { voiceoverSourceRef.current.stop(); } catch { /* already ended */ }
        voiceoverSourceRef.current = null;
      }
      setBusy(null);
      setProgress("");
      toast.error(error instanceof Error ? error.message : "Video render မအောင်မြင်ပါ။");
    }
  };

  const activeLiveCue = segments.find((s) => videoCurrentTime >= s.start && videoCurrentTime <= s.end) ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-12">
      <PageHeader
        title="AI Subtitle Studio"
        desc={en
          ? "Upload a video (~10 mins) to automatically listen to its audio, cover old subtitles, and generate captions in your chosen language."
          : "Video (~၁၀ မိနစ်အထိ) တင်လိုက်တာနဲ့ အသံကို အလိုအလျောက်နားထောင်ပြီး စာတန်းအဟောင်းဖုံးကာ ရွေးထားတဲ့ ဘာသာစကားနဲ့ Subtitle ထိုးပေးပါမယ်။"}
      />

      {/* STEP 01: VIDEO UPLOAD + INSTANT AUTO-LISTEN + LIVE 16:9 STAGE */}
      <section id="recap-video-stage" className="panel space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <FileVideo className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-bold">{en ? "01 · Upload video & Auto-Subtitle" : "၀၁ · Video တင်ပြီး အလိုအလျောက် Subtitle ထိုးမယ်"}</h2>
              <p className="text-xs text-muted-foreground">
                {en
                  ? "MP4 / WebM / MOV · ~10 mins supported · Fast browser audio chunks"
                  : "MP4 / WebM / MOV · ၁၀ မိနစ်ဝန်းကျင်အထိ · Video တင်တာနဲ့ အသံအမြန်ဖတ်ပြီး စာတန်းထိုးပေးပါမယ်"}
              </p>
            </div>
          </div>

          <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
            <input
              type="checkbox"
              checked={autoListenOnUpload}
              onChange={(event) => setAutoListenOnUpload(event.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            {en ? "Auto-listen right on upload" : "Video တင်တာနဲ့ အလိုအလျောက် နားထောင်ထိုးမယ်"}
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-[1fr_276px]">
          <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-border bg-secondary/30 p-4 text-center transition hover:border-primary/60">
            <Upload className="h-5 w-5 text-primary" />
            <span className="text-sm font-semibold">
              {file?.name || (en ? "Choose video (MP4 / WebM / MOV)" : "ဖုန်း/စက်ထဲက Video ကို ရွေးပါ")}
            </span>
            <span className="text-xs text-muted-foreground">
              {file
                ? `${(file.size / (1024 * 1024)).toFixed(1)} MB${videoDuration > 0 ? ` · ${formatSrtTime(videoDuration).slice(3, 8)}` : ""}`
                : (en ? "No login or slow server video upload required" : "Login / R2 Upload စောင့်စရာမလိုဘဲ အသံကို တိုက်ရိုက်နားထောင်ပါမယ်")}
            </span>
            <input
              aria-label={en ? "Upload video file" : "Video ဖိုင်ရွေးရန်"}
              className="sr-only"
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/*"
              onChange={(event) => {
                chooseFile(event.target.files?.[0] ?? null);
                event.target.value = "";
              }}
            />
          </label>

          <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-border bg-card/60 p-3">
            <label className="space-y-1 text-xs font-semibold">
              <span>{en ? "Output subtitle language" : "ထိုးမည့် Subtitle ဘာသာစကား"}</span>
              <select
                aria-label={en ? "Subtitle language" : "Subtitle ဘာသာစကား"}
                className="field min-h-11 w-full text-xs"
                value={target}
                onChange={(event) => setTarget(event.target.value as TargetLanguage)}
              >
                <option value="my">မြန်မာဘာသာ (Burmese)</option>
                <option value="en">English (Translate)</option>
                <option value="none">မူရင်းပြောတဲ့ဘာသာစကား (Original)</option>
              </select>
            </label>

            {busy === "auto" ? (
              <button
                type="button"
                onClick={cancelAutoListen}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-bold text-destructive"
              >
                <Square className="h-3.5 w-3.5" />
                {en ? "Stop listening" : "ခဏရပ်မည်"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => file && void runAutoListenSubtitles(file, target)}
                disabled={!file || busy !== null}
                className="esports-action inline-flex min-h-11 w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50"
              >
                <Wand2 className="h-4 w-4 shrink-0" />
                {segments.length > 0
                  ? (en ? "Re-listen & translate" : "အသံပြန်နားထောင် ထိုးမယ်")
                  : (en ? "Listen & Auto-Subtitle" : "အသံနားထောင် Subtitle ထိုးမယ်")}
              </button>
            )}
          </div>
        </div>

        {(busy === "auto" || autoPercent > 0) && busy === "auto" && (
          <div className="space-y-2 rounded-xl border border-primary/30 bg-primary/5 p-3">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold">
              <span className="truncate text-foreground">{autoChunkLabel || progress}</span>
              <span className="shrink-0 tabular-nums text-primary">{autoPercent}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-secondary">
              <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${autoPercent}%` }} />
            </div>
          </div>
        )}

        {autoError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive">
            <span>{autoError}</span>
            {file && (
              <button
                type="button"
                onClick={() => void runAutoListenSubtitles(file, target)}
                className="shrink-0 rounded-lg border border-destructive/40 bg-background px-3 py-1.5 font-semibold text-foreground hover:border-primary"
              >
                {en ? "Retry" : "ပြန်စမ်းမည်"}
              </button>
            )}
          </div>
        )}

        {busy !== null && busy !== "auto" ? (
          <NeonLoading
            variant="video"
            label={progress || (en ? "Exporting..." : "ထုတ်နေပါသည်…")}
            caption={en ? "Rendering 16:9 subtitled MP4 in your browser" : "16:9 Subtitle ပါ MP4 ကို Browser ထဲတွင် ထုတ်နေပါသည်"}
          />
        ) : progress && busy !== "auto" ? (
          <p className="text-xs text-emerald-600">{progress}</p>
        ) : null}

        {/* 16:9 Live Preview Stage + Integrated Old Subtitle Remover Controls */}
        {videoUrl && (
          <div className="space-y-3 pt-1">
            <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
              <video
                ref={videoRef}
                src={videoUrl}
                controls
                playsInline
                onLoadedMetadata={() => {
                  const dur = videoRef.current?.duration ?? 0;
                  setVideoDuration(dur);
                  if (dur > 0) setManualDuration(Math.max(1, Math.round(dur)));
                  if (videoRef.current) videoRef.current.volume = Math.min(1, Math.max(0, originalVideoVolume / 100));
                }}
                onTimeUpdate={() => {
                  setVideoCurrentTime(videoRef.current?.currentTime ?? 0);
                }}
                onPlay={() => {
                  setVideoPlaying(true);
                  if (busy !== "render" && voiceoverPreviewAudioRef.current) {
                    voiceoverPreviewAudioRef.current.currentTime = videoRef.current?.currentTime ?? 0;
                    void voiceoverPreviewAudioRef.current.play().catch(() => undefined);
                  }
                }}
                onPause={() => {
                  setVideoPlaying(false);
                  voiceoverPreviewAudioRef.current?.pause();
                }}
                onSeeked={() => {
                  const time = videoRef.current?.currentTime ?? 0;
                  setVideoCurrentTime(time);
                  if (voiceoverPreviewAudioRef.current && busy !== "render") {
                    voiceoverPreviewAudioRef.current.currentTime = time;
                  }
                }}
                className="aspect-video w-full bg-black object-contain"
              />

              {showLiveOverlay && (
                <div className="pointer-events-none absolute inset-0">
                  {effectiveCoverHeight > 0 && (
                    <div
                      data-testid="old-subtitle-cover"
                      className="absolute inset-x-0"
                      style={{
                        bottom: `${coverBottomOffset}%`,
                        height: `${effectiveCoverHeight}%`,
                        backgroundColor: coverMode === "blur"
                          ? hexToRgba(coverColor, Math.max(0.45, Math.min(0.85, coverOpacity / 120)))
                          : hexToRgba(coverColor, coverOpacity / 100),
                        backdropFilter: coverMode === "blur" ? "blur(12px)" : undefined,
                        WebkitBackdropFilter: coverMode === "blur" ? "blur(12px)" : undefined,
                      }}
                    />
                  )}

                  {activeLiveCue && (
                    <div
                      className={`absolute inset-x-4 flex justify-center text-center ${
                        subtitlePosition === "upper"
                          ? "top-4"
                          : subtitlePosition === "middle"
                            ? "top-1/2 -translate-y-1/2"
                            : "bottom-3"
                      }`}
                    >
                      <span
                        className="max-w-full rounded px-3 py-1 font-bold leading-snug"
                        style={{
                          color: subtitleColor,
                          fontFamily: subtitleFont,
                          fontSize: `${Math.max(14, Math.min(28, Math.round(subtitleFontSize * 0.52)))}px`,
                          WebkitTextStroke: `${Math.max(0, subtitleOutlineWidth / 3)}px ${subtitleOutline}`,
                          textShadow: `0 0 ${subtitleShadowBlur}px ${subtitleShadowColor}`,
                          backgroundColor: hexToRgba(subtitleBackgroundColor, subtitleBackground / 100),
                        }}
                      >
                        {activeLiveCue.text}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {voiceoverPreviewUrl && (
              <audio ref={voiceoverPreviewAudioRef} src={voiceoverPreviewUrl} preload="auto" className="hidden" />
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 px-3 py-2 text-xs">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleStagePlayback}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 font-semibold hover:border-primary"
                >
                  {videoPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {videoPlaying ? (en ? "Pause" : "ခဏရပ်") : (en ? "Play preview" : "စမ်းကြည့်ရန်")}
                </button>
                <span className="tabular-nums text-muted-foreground">
                  {formatSrtTime(videoCurrentTime).slice(3, 8)} / {formatSrtTime(videoDuration).slice(3, 8)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCoverEnabled((value) => !value)}
                  className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold transition ${coverEnabled ? "border-primary bg-primary/10 text-primary" : "border-border bg-background hover:border-primary"}`}
                >
                  <Eraser className="h-3.5 w-3.5" />
                  {coverEnabled
                    ? (en ? "Old subtitle cover ON" : "စာတန်းအဟောင်းဖုံး ON")
                    : (en ? "Old subtitle cover OFF" : "စာတန်းအဟောင်းဖုံး OFF")}
                </button>
                <button
                  type="button"
                  onClick={() => setShowLiveOverlay((show) => !show)}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 font-semibold hover:border-primary"
                >
                  {showLiveOverlay ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5" />}
                  {showLiveOverlay ? (en ? "Preview ON" : "Preview ON") : (en ? "Preview OFF" : "Preview OFF")}
                </button>
              </div>
            </div>

            {/* Instant Old Subtitle Cover Strip Adjuster right under the Video */}
            <div className="space-y-3 rounded-xl border border-border bg-card/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Eraser className="h-4 w-4 text-primary" />
                  <span className="text-xs font-bold">
                    {en ? "Hide / Erase Old Burned-in Subtitles" : "မူရင်း Video စာတန်းအဟောင်း ဖျက်/ဖုံးရန်"}
                  </span>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={coverEnabled}
                    onChange={(event) => setCoverEnabled(event.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  {en ? "Enable cover band" : "ဖုံးကွယ်မှု ဖွင့်မယ်"}
                </label>
              </div>

              {coverEnabled && (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="space-y-1 text-xs">
                    <span className="font-medium">{en ? "Cover height" : "ဖုံးမည့်အမြင့်"} · {coverHeight}%</span>
                    <input
                      aria-label={en ? "Old subtitle cover height" : "စာတန်းအဟောင်းဖုံးမယ့် အမြင့်"}
                      className="w-full accent-primary"
                      type="range"
                      min="4"
                      max="40"
                      step="1"
                      value={coverHeight}
                      onChange={(event) => setCoverHeight(Number(event.target.value))}
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="font-medium">{en ? "Bottom offset" : "အောက်ခြေမှအမြင့်"} · {coverBottomOffset}%</span>
                    <input
                      aria-label={en ? "Cover bottom offset" : "စာတန်းအဟောင်းဖုံး အောက်ခြေအကွာအဝေး"}
                      className="w-full accent-primary"
                      type="range"
                      min="0"
                      max="25"
                      step="1"
                      value={coverBottomOffset}
                      onChange={(event) => setCoverBottomOffset(Number(event.target.value))}
                    />
                  </label>
                  <label className="space-y-1 text-xs">
                    <span className="font-medium">{en ? "Cover style" : "ဖုံးပုံစံ"}</span>
                    <select
                      className="field min-h-10 w-full text-xs"
                      value={coverMode}
                      onChange={(event) => setCoverMode(event.target.value as CoverMode)}
                    >
                      <option value="solid">{en ? "Solid bar (cleanest)" : "အရောင်အပြည့်ဖုံး (အသန့်ဆုံး)"}</option>
                      <option value="blur">{en ? "Soft blur + tint" : "ဝါးပြီးဖုံး (Soft Blur)"}</option>
                    </select>
                  </label>
                  <div className="grid grid-cols-[1fr_72px] gap-2">
                    <label className="space-y-1 text-xs">
                      <span className="font-medium">{en ? "Opacity" : "အလင်းပိတ်"} · {coverOpacity}%</span>
                      <input
                        className="w-full accent-primary"
                        type="range"
                        min="50"
                        max="100"
                        step="2"
                        value={coverOpacity}
                        onChange={(event) => setCoverOpacity(Number(event.target.value))}
                      />
                    </label>
                    <label className="space-y-1 text-xs">
                      <span className="font-medium">{en ? "Color" : "အရောင်"}</span>
                      <input
                        type="color"
                        value={coverColor}
                        onChange={(event) => setCoverColor(event.target.value)}
                        className="h-9 w-full cursor-pointer rounded border border-border bg-transparent"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* STEP 02: REVIEW & EDIT SUBTITLES */}
      {segments.length > 0 && (
        <section className="panel space-y-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <Captions className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-bold">{en ? "02 · Review subtitles" : "၀၂ · Subtitle စစ်ဆေးပြီး ပြင်မယ်"}</h2>
                <p className="text-xs text-muted-foreground">
                  {segments.length} {en ? "timed captions" : "ကြောင်း ရှိပါတယ်"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={formatForRecapLines}
                className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/10"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {en ? "Format Recap Lines" : "Recap စာကြောင်းခွဲ"}
              </button>
              <button
                type="button"
                onClick={addManualSubtitleLine}
                className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:border-primary"
              >
                <Plus className="h-3.5 w-3.5" />
                {en ? "Add line" : "အသစ်ထည့်"}
              </button>
              <button
                type="button"
                onClick={sortSubtitleLines}
                className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:border-primary"
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
                {en ? "Sort" : "အချိန်စီ"}
              </button>
              <button
                type="button"
                onClick={downloadSrt}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:border-primary"
              >
                <Download className="h-4 w-4" />
                SRT
              </button>
            </div>
          </div>

          {videoUrl && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-[11px] font-semibold text-primary">
                  {en
                    ? `1-Tap Timing · Cue ${Math.min(tapSyncIndex, segments.length - 1) + 1} of ${segments.length}`
                    : `၁ ချက်နှိပ် Timing ညှိရန် · စာတန်း ${Math.min(tapSyncIndex, segments.length - 1) + 1}/${segments.length}`}
                </div>
                <p className="truncate text-xs text-foreground">
                  {segments[Math.min(tapSyncIndex, segments.length - 1)]?.text || (en ? "(empty cue)" : "(စာသားမရှိသေး)")}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleStagePlayback}
                  className="min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold"
                >
                  {videoPlaying ? (en ? "Pause" : "ခဏရပ်") : (en ? "Play" : "ဖွင့်")}
                </button>
                <button
                  type="button"
                  onClick={handleTapSyncNext}
                  className="btn btn-primary min-h-11 shrink-0 whitespace-nowrap px-4 py-2 text-xs font-bold"
                >
                  {en ? "Mark Next Line Here (Tap)" : "ဒီနေရာမှာ နောက်စာကြောင်းပြမည် (Tap)"}
                </button>
              </div>
            </div>
          )}

          <div className="max-h-96 space-y-2 overflow-y-auto rounded-xl border border-border p-3">
            {segments.map((s, i) => (
              <div
                key={i}
                className={`grid grid-cols-[84px_1fr] gap-3 border-b border-border/60 pb-2 text-sm last:border-0 ${tapSyncIndex === i && videoUrl ? "rounded-lg bg-primary/5 p-2" : ""}`}
              >
                <div className="space-y-1">
                  <span className="block font-mono text-[11px] tabular-nums text-muted-foreground">
                    {formatSrtTime(s.start).slice(3, 8)}
                  </span>
                  <button
                    type="button"
                    onClick={() => deleteSubtitleLine(i)}
                    aria-label={en ? `Delete caption ${i + 1}` : `စာတန်း ${i + 1} ဖျက်ရန်`}
                    className="inline-flex min-h-8 items-center gap-1 text-[11px] text-destructive hover:underline"
                  >
                    <Trash2 className="h-3 w-3" />
                    {en ? "Delete" : "ဖျက်"}
                  </button>
                </div>
                <div className="min-w-0 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[10px] text-muted-foreground">
                      Start (sec)
                      <input
                        aria-label={`Caption ${i + 1} start time`}
                        type="number"
                        min="0"
                        step="0.1"
                        value={s.start}
                        onChange={(event) => {
                          const value = Number(event.target.value);
                          setSegments((old) => old.map((item, index) => (index === i ? { ...item, start: Number.isFinite(value) ? Math.max(0, value) : 0 } : item)));
                        }}
                        className="field mt-1 w-full text-xs"
                      />
                    </label>
                    <label className="text-[10px] text-muted-foreground">
                      End (sec)
                      <input
                        aria-label={`Caption ${i + 1} end time`}
                        type="number"
                        min="0"
                        step="0.1"
                        value={s.end}
                        onChange={(event) => {
                          const value = Number(event.target.value);
                          setSegments((old) => old.map((item, index) => (index === i ? { ...item, end: Number.isFinite(value) ? Math.max(item.start, value) : item.start } : item)));
                        }}
                        className="field mt-1 w-full text-xs"
                      />
                    </label>
                  </div>
                  {videoUrl && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => stampVideoTime(i, "start")}
                        className="inline-flex min-h-8 items-center gap-1 rounded border border-border px-2 py-0.5 text-[10px] text-muted-foreground hover:border-primary hover:text-foreground"
                      >
                        <Clock className="h-3 w-3" />
                        {en ? "Set start = video time" : "Start = လက်ရှိ Video အချိန်"}
                      </button>
                      <button
                        type="button"
                        onClick={() => stampVideoTime(i, "end")}
                        className="inline-flex min-h-8 items-center gap-1 rounded border border-border px-2 py-0.5 text-[10px] text-muted-foreground hover:border-primary hover:text-foreground"
                      >
                        <Clock className="h-3 w-3" />
                        {en ? "Set end = video time" : "End = လက်ရှိ Video အချိန်"}
                      </button>
                    </div>
                  )}
                  <textarea
                    aria-label={`Caption ${i + 1} text`}
                    value={s.text}
                    onChange={(event) => setSegments((old) => old.map((item, index) => (index === i ? { ...item, text: event.target.value } : item)))}
                    rows={2}
                    className="field w-full resize-y text-sm"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* STEP 03: STYLE PRESETS & MP4 EXPORT */}
      {segments.length > 0 && (
        <section id="recap-style-export" className="panel space-y-4 p-4 sm:p-6">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Video className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-bold">{en ? "03 · Style & Export MP4" : "၀၃ · စာတန်းဒီဇိုင်းရွေးပြီး MP4 ထုတ်မယ်"}</h2>
              <p className="text-xs text-muted-foreground">
                {en ? "Pick a clean preset and export 16:9 MP4 with old subtitles covered." : "စာတန်းပုံစံရွေးပြီး စာတန်းအဟောင်းဖုံးကာ 16:9 MP4 ထုတ်ပါ။"}
              </p>
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-border p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">{en ? "Recap Subtitle Presets" : "လူကြိုက်များတဲ့ စာတန်းပုံစံများ"}</p>
              <span className="text-[11px] text-muted-foreground">{en ? "1-tap apply" : "၁ ချက်တည်း ရွေးရန်"}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {RECAP_SUBTITLE_PRESETS.map((preset) => {
                const active = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyRecapPreset(preset)}
                    className={`min-h-10 rounded-lg border px-3 py-2 text-xs font-semibold transition ${active ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-primary/60"}`}
                  >
                    {en ? preset.labelEn : preset.labelMy}
                  </button>
                );
              })}
            </div>

            <div className="flex min-h-20 items-center justify-center rounded-lg border border-border p-3" style={{ backgroundColor: "#242424" }}>
              <span
                className="max-w-full rounded px-3 py-1.5 text-center font-bold"
                style={{
                  color: subtitleColor,
                  fontFamily: subtitleFont,
                  fontSize: Math.min(28, subtitleFontSize),
                  WebkitTextStroke: `${Math.max(0, subtitleOutlineWidth / 2)}px ${subtitleOutline}`,
                  textShadow: `0 0 ${subtitleShadowBlur}px ${subtitleShadowColor}`,
                  backgroundColor: hexToRgba(subtitleBackgroundColor, subtitleBackground / 100),
                }}
              >
                {en ? "Subtitle preview · Sample text" : "စာတန်းပုံစံ နမူနာ · မြန်မာစာတန်း"}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs">
                {en ? "Position" : "စာတန်းနေရာ"}
                <select className="field mt-1 w-full text-xs" value={subtitlePosition} onChange={(event) => setSubtitlePosition(event.target.value as "upper" | "middle" | "lower")}>
                  <option value="lower">{en ? "Lower" : "အောက်ပိုင်း"}</option>
                  <option value="middle">{en ? "Middle" : "အလယ်"}</option>
                  <option value="upper">{en ? "Upper" : "အပေါ်ပိုင်း"}</option>
                </select>
              </label>
              <label className="space-y-1 text-xs">
                {en ? "Font size" : "စာလုံးအရွယ်"} · {subtitleFontSize}px
                <input className="mt-2 w-full accent-primary" type="range" min="18" max="72" value={subtitleFontSize} onChange={(event) => setSubtitleFontSize(Number(event.target.value))} />
              </label>
              <label className="space-y-1 text-xs">
                {en ? "Background box" : "နောက်ခံအလင်းပိတ်"} · {subtitleBackground}%
                <input className="mt-2 w-full accent-primary" type="range" min="0" max="100" value={subtitleBackground} onChange={(event) => setSubtitleBackground(Number(event.target.value))} />
              </label>
            </div>

            <details className="rounded-lg border border-border/70 bg-muted/20 p-3">
              <summary className="flex cursor-pointer items-center justify-between text-xs font-semibold">
                <span>{en ? "Fine-tune font, outline & colors" : "စာလုံးပုံစံ၊ ဘောင်နဲ့ အရောင် အသေးစိတ်ညှိရန်"}</span>
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              </summary>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="col-span-2 space-y-1 text-xs">
                  {en ? "Font family" : "စာလုံးပုံစံ"}
                  <select className="field w-full" value={subtitleFont} onChange={(event) => setSubtitleFont(event.target.value as SubtitleFont)}>
                    <option value="Arial">Arial</option>
                    <option value="system-ui">System</option>
                    <option value="sans-serif">Sans Serif</option>
                    <option value="Georgia">Georgia</option>
                    <option value="serif">Serif</option>
                  </select>
                </label>
                <label className="space-y-1 text-xs">{en ? "Text color" : "စာလုံးအရောင်"}<input className="mt-1 h-9 w-full" type="color" value={subtitleColor} onChange={(event) => setSubtitleColor(event.target.value)} /></label>
                <label className="space-y-1 text-xs">{en ? "Outline color" : "ဘောင်အရောင်"}<input className="mt-1 h-9 w-full" type="color" value={subtitleOutline} onChange={(event) => setSubtitleOutline(event.target.value)} /></label>
                <label className="space-y-1 text-xs">{en ? "Outline width" : "ဘောင်အထူ"} · {subtitleOutlineWidth}px<input className="w-full accent-primary" type="range" min="0" max="12" value={subtitleOutlineWidth} onChange={(event) => setSubtitleOutlineWidth(Number(event.target.value))} /></label>
                <label className="space-y-1 text-xs">{en ? "Shadow color" : "အရိပ်အရောင်"}<input className="mt-1 h-9 w-full" type="color" value={subtitleShadowColor} onChange={(event) => setSubtitleShadowColor(event.target.value)} /></label>
                <label className="space-y-1 text-xs">{en ? "Shadow blur" : "အရိပ်မှုန်ဝါးမှု"} · {subtitleShadowBlur}px<input className="w-full accent-primary" type="range" min="0" max="20" value={subtitleShadowBlur} onChange={(event) => setSubtitleShadowBlur(Number(event.target.value))} /></label>
                <label className="space-y-1 text-xs">{en ? "Box color" : "နောက်ခံအရောင်"}<input className="mt-1 h-9 w-full" type="color" value={subtitleBackgroundColor} onChange={(event) => setSubtitleBackgroundColor(event.target.value)} /></label>
              </div>
            </details>
          </div>

          <div className="space-y-3 rounded-xl border border-border p-3.5">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-xs">
                {en ? "Resolution" : "Resolution"}
                <select className="field w-full" value={exportResolution} onChange={(event) => setExportResolution(event.target.value as ExportResolution)}>
                  <option value="480">480p</option>
                  <option value="720">720p</option>
                  <option value="1080">1080p</option>
                  <option value="original">{en ? "Original (max 1080p)" : "မူရင်း (1080p အများဆုံး)"}</option>
                </select>
              </label>
              <label className="space-y-1 text-xs">
                {en ? "Frame rate" : "FPS"}
                <select className="field w-full" value={exportFps} onChange={(event) => setExportFps(event.target.value as ExportFps)}>
                  <option value="24">24 FPS</option>
                  <option value="30">30 FPS</option>
                  <option value="60">60 FPS</option>
                  <option value="original">{en ? "Original (max 60)" : "မူရင်း (60 FPS အများဆုံး)"}</option>
                </select>
              </label>
              <label className="space-y-1 text-xs">
                {en ? "Bitrate" : "Bitrate"} · {exportBitrate} Mbps
                <input className="mt-2 w-full accent-primary" type="range" min="1" max="50" step="1" value={exportBitrate} onChange={(event) => setExportBitrate(Number(event.target.value))} />
              </label>
            </div>
            {videoDuration > 0 && (
              <p className="text-xs text-muted-foreground">
                {en
                  ? `Estimated MP4 size: ~${(((exportBitrate + 0.192) * videoDuration) / 8).toFixed(1)} MB`
                  : `ခန့်မှန်း MP4 အရွယ်အစား: ~${(((exportBitrate + 0.192) * videoDuration) / 8).toFixed(1)} MB`}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void renderVideo()}
              disabled={busy !== null || !videoUrl}
              className="esports-action inline-flex min-h-11 items-center gap-2 rounded-xl px-5 py-3 text-sm font-bold disabled:opacity-50"
            >
              <Video className="h-4 w-4" />
              {en ? "Export 16:9 Subtitled MP4" : "16:9 Subtitle ပါ MP4 ထုတ်မယ်"}
            </button>
            <button
              type="button"
              onClick={downloadSrt}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 py-3 text-xs font-semibold hover:border-primary"
            >
              <Download className="h-4 w-4" />
              {en ? "Download .SRT only" : ".SRT စာတန်းဖိုင်သီးသန့်ယူမည်"}
            </button>
          </div>
          <canvas ref={canvasRef} className="hidden" />
          {renderUrl && (
            <div className="space-y-3 pt-2">
              <video src={renderUrl} controls playsInline className="aspect-video w-full rounded-xl bg-black object-contain" />
              <a href={renderUrl} download={renderName} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 py-3 text-sm font-bold text-primary-foreground">
                <Download className="h-4 w-4" />
                {en ? "Download subtitled MP4" : "Subtitle ပါတဲ့ MP4 Download"}
              </a>
            </div>
          )}
        </section>
      )}

      {/* MANUAL / OFFLINE NO-AI TOOLS & VOICE-OVER MIXER (COMPACT SECONDARY WORKSPACE) */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section id="recap-captions-deck" className="panel space-y-3 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-500/15 text-emerald-500">
                <FileText className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold">{en ? "Manual & .SRT/.VTT Tools (No AI)" : "ကိုယ်တိုင်ရေး / .SRT ဖိုင်တင်ရန် (AI မလို)"}</h2>
                <p className="text-xs text-muted-foreground">{en ? "Import SRT/VTT, paste a script, or add cues manually." : "SRT ဖိုင်တင်ခြင်း၊ Script ထည့်ခြင်း သို့မဟုတ် ကိုယ်တိုင်ရေးထည့်ခြင်း။"}</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs font-semibold hover:border-primary">
              <Upload className="h-3.5 w-3.5 text-primary" />
              {en ? "Import .SRT / .VTT file" : ".SRT / .VTT ဖိုင်တင်ရန်"}
              <input
                type="file"
                accept=".srt,.vtt,text/vtt,text/plain"
                className="sr-only"
                onChange={(event) => {
                  void importSubtitleFile(event.target.files?.[0] ?? null);
                  event.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              onClick={addManualSubtitleLine}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-background/60 px-3 py-2 text-xs font-semibold hover:border-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              {en ? "Add subtitle line manually" : "စာတန်းတစ်ကြောင်း ကိုယ်တိုင်ထည့်ရန်"}
            </button>
          </div>

          <div className="space-y-2.5 rounded-xl border border-border bg-background/40 p-3">
            <textarea
              value={manualScript}
              onChange={(event) => setManualScript(event.target.value)}
              rows={3}
              className="field w-full resize-y text-sm"
              placeholder={en ? "Paste Burmese or English dialogue/narration here. Each sentence will be distributed across the video duration..." : "မြန်မာ သို့မဟုတ် English Script စာသား ထည့်ပြီး Video ကြာချိန်အတိုင်း Subtitle Timing ခွဲထုတ်နိုင်ပါတယ်..."}
            />
            <div className="grid gap-2 sm:grid-cols-[1fr_110px_auto] sm:items-end">
              <label className="space-y-1 text-xs">
                {en ? "Caption language" : "ဘာသာစကား"}
                <select className="field w-full text-xs" value={manualLanguage} onChange={(event) => setManualLanguage(event.target.value as ScriptCaptionLanguage)}>
                  <option value="my">မြန်မာ</option>
                  <option value="en">English</option>
                  <option value="mixed">မြန်မာ + English</option>
                </select>
              </label>
              <label className="space-y-1 text-xs">
                {videoDuration > 0 ? `${Math.round(videoDuration)}s` : (en ? "Sec" : "စက္ကန့်")}
                <input
                  type="number"
                  min={1}
                  max={3600}
                  step={1}
                  disabled={videoDuration > 0}
                  value={videoDuration > 0 ? Math.round(videoDuration) : manualDuration}
                  onChange={(event) => setManualDuration(Math.max(1, Number(event.target.value) || 30))}
                  className="field w-full text-xs"
                />
              </label>
              <button
                type="button"
                onClick={buildCaptionsFromScriptLocally}
                disabled={!manualScript.trim()}
                className="esports-action min-h-10 rounded-lg px-3.5 py-2 text-xs font-bold disabled:opacity-50"
              >
                {en ? "Generate captions (No AI)" : "Script မှ Subtitle ထုတ်မည်"}
              </button>
            </div>
          </div>
        </section>

        <section className="panel space-y-3 p-4 sm:p-5">
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <AudioLines className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold">{en ? "Voice Over Audio Mixer" : "Voice Over အသံပေါင်းထည့်ရန်"}</h2>
              <p className="text-xs text-muted-foreground">{en ? "Optional: mix saved Voice Over WAV & balance volume." : "Voice Over Studio ထဲက အသံဖိုင်ယူပြီး Video အသံနဲ့ ညှိနိုင်ပါတယ်။"}</p>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <select className="field w-full text-xs" value={selectedVoiceoverId} onChange={(event) => setSelectedVoiceoverId(event.target.value)} disabled={!voiceoverProjects.length}>
              {voiceoverProjects.length === 0
                ? <option value="">{en ? "No saved Voice Over projects" : "သိမ်းထားတဲ့ Voice Over Project မရှိသေးပါ"}</option>
                : voiceoverProjects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
            </select>
            <button
              type="button"
              onClick={() => void importVoiceoverProject()}
              disabled={!selectedVoiceoverId || busy !== null}
              className="esports-action min-h-10 rounded-lg px-3.5 py-2 text-xs font-bold disabled:opacity-50"
            >
              {en ? "Import WAV" : "WAV ယူမည်"}
            </button>
          </div>
          <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium">
              <span className="inline-flex items-center gap-1.5"><Volume2 className="h-3.5 w-3.5 text-muted-foreground" />{en ? "Original audio" : "မူရင်းအသံ"} · {originalVideoVolume}%</span>
              <input type="range" min={0} max={100} step={5} value={originalVideoVolume} onChange={(event) => setOriginalVideoVolume(Number(event.target.value))} className="w-full accent-primary" />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span className="inline-flex items-center gap-1.5"><AudioLines className="h-3.5 w-3.5 text-primary" />{en ? "Voice Over" : "Voice Over"} · {voiceoverVolume}%</span>
              <input type="range" min={0} max={150} step={5} value={voiceoverVolume} onChange={(event) => setVoiceoverVolume(Number(event.target.value))} disabled={!voiceoverAudio} className="w-full accent-primary disabled:opacity-40" />
            </label>
          </div>
        </section>
      </div>

      {/* COLLAPSED OPTIONAL MULTI-TRACK EDITOR (DOES NOT CLUTTER MAIN FLOW) */}
      <details id="recap-multitrack" className="panel p-4 sm:p-5">
        <summary className="flex cursor-pointer items-center justify-between gap-2 text-sm font-bold">
          <span>{en ? "Advanced Multi-Track Timeline Editor (Optional)" : "Multi-Track Timeline Editor အသေးစိတ်သုံးရန် (Optional)"}</span>
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        </summary>
        <div className="mt-4">
          <LocalVideoEditor en={en} captionSegments={segments} voiceoverAudio={voiceoverAudio} />
        </div>
      </details>
    </div>
  );
}