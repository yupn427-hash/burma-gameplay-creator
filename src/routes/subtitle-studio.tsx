import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ArrowUpDown, AudioLines, Captions, Clock, Download, Eye, EyeOff, FileText, FileVideo, Pause, Play, Plus, Scissors, Sparkles, Square, Trash2, Upload, Video, Volume2 } from "lucide-react";
import { PageHeader, seo, useUiLanguage, NeonLoading } from "@/components/app/ui";
import { toast } from "sonner";
import { loadVoiceoverAudio, loadVoiceoverProjects } from "@/lib/voiceover-storage";
import type { VoiceoverProject } from "@/lib/voiceover-history";
import { buildScriptCaptionSegments, getWavDurationSeconds, type ScriptCaptionLanguage } from "@/lib/script-captions";
import { createManualSubtitleSegment, parseSubtitleFileContent } from "@/lib/subtitle-local";
import { LocalVideoEditor } from "@/components/app/local-video-editor";
import {
  advanceTapSyncCue,
  RECAP_HANDOFF_PROJECT_KEY,
  RECAP_SUBTITLE_PRESETS,
  splitRecapCaptionSegments,
  type RecapSubtitlePreset,
} from "@/lib/recap-studio";

export const Route = createFileRoute("/subtitle-studio")({
  head: () => seo("AI Subtitle Studio", "Burned-in subtitle ဖုံးကွယ်ပြီး AI သို့မဟုတ် AI မလိုဘဲ subtitle အသစ်ထုတ်ပါ"),
  component: Page,
});

type Segment = { start: number; end: number; text: string };
type TargetLanguage = "none" | "my" | "en";
type SubtitleFont = "Arial" | "Georgia" | "system-ui" | "sans-serif" | "serif";
type ExportResolution = "480" | "720" | "1080" | "original";
type ExportFps = "24" | "25" | "30" | "50" | "60" | "original";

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
  const [segments, setSegments] = useState<Segment[]>([]);
  const [coverHeight, setCoverHeight] = useState(20);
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
  const [exportResolution, setExportResolution] = useState<ExportResolution>("original");
  const [exportFps, setExportFps] = useState<ExportFps>("original");
  const [exportBitrate, setExportBitrate] = useState(8);
  const [busy, setBusy] = useState<"record" | "transcribe" | "render" | null>(null);
  const [recording, setRecording] = useState(false);
  const [renderUrl, setRenderUrl] = useState("");
  const [renderName, setRenderName] = useState("subtitle-video.webm");
  const [progress, setProgress] = useState("");
  const [videoDuration, setVideoDuration] = useState(0);
  const [uploadJobId, setUploadJobId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadPaused, setUploadPaused] = useState(false);
  const [serverJobStatus, setServerJobStatus] = useState("");
  const [processingProgress, setProcessingProgress] = useState(0);
  const [serverJobError, setServerJobError] = useState("");
  const [manualScript, setManualScript] = useState("");
  const [manualLanguage, setManualLanguage] = useState<ScriptCaptionLanguage>(en ? "en" : "my");
  const [manualDuration, setManualDuration] = useState(30);
  const [videoCurrentTime, setVideoCurrentTime] = useState(0);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [showLiveOverlay, setShowLiveOverlay] = useState(true);
  const [originalVideoVolume, setOriginalVideoVolume] = useState(100);
  const [voiceoverVolume, setVoiceoverVolume] = useState(100);
  const [voiceoverPreviewUrl, setVoiceoverPreviewUrl] = useState("");
  const [selectedPresetId, setSelectedPresetId] = useState("classic");
  const [tapSyncIndex, setTapSyncIndex] = useState(0);
  const uploadPauseRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const voiceoverPreviewAudioRef = useRef<HTMLAudioElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioDestinationRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const videoGainRef = useRef<GainNode | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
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
            // Ignore storage removal errors.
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
      .catch(() => { if (active) toast.error(en ? "Could not read local Voice Over projects." : "Voice Over Project များကို ဖတ်မရပါ။"); });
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
  useEffect(() => { const saved = localStorage.getItem("subtitle-upload-session"); if (!saved) return; try { const session = JSON.parse(saved) as { jobId?: string }; if (session.jobId) setUploadJobId(session.jobId); } catch { localStorage.removeItem("subtitle-upload-session"); } }, []);
  useEffect(() => () => { if (renderUrl) URL.revokeObjectURL(renderUrl); }, [renderUrl]);
  useEffect(() => () => {
    if (animationRef.current) cancelAnimationFrame(animationRef.current);
    void audioContextRef.current?.close();
  }, []);

  const chooseFile = (next: File | null) => {
    if (!next) return;
    if (next.size > 1024 * 1024 * 1024) {
      toast.error(en ? "Please choose a video up to 1 GB." : "Video ဖိုင် 1GB အောက်ကို ရွေးပါ။");
      return;
    }
    if (!next.type.startsWith("video/")) {
      toast.error(en ? "Choose a video file." : "Video ဖိုင်ကို ရွေးပါ။");
      return;
    }
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    if (renderUrl) URL.revokeObjectURL(renderUrl);
    setFile(next);
    setVideoDuration(0);
    setVideoCurrentTime(0);
    setVideoPlaying(false);
    const saved = localStorage.getItem("subtitle-upload-session");
    if (saved) { try { const session = JSON.parse(saved) as { jobId?: string; filename?: string; fileSize?: number; lastModified?: number }; if (session.filename === next.name && session.fileSize === next.size && session.lastModified === next.lastModified && session.jobId) setUploadJobId(session.jobId); else { setUploadJobId(null); setUploadProgress(0); } } catch { setUploadJobId(null); } }
    else { setUploadJobId(null); setUploadProgress(0); }
    setVideoUrl(URL.createObjectURL(next));
    setRenderUrl("");
    setProgress("");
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
      setTarget("none");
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
    setTarget("none");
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

  const getAccessToken = async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session?.access_token) throw new Error(en ? "Please sign in again." : "အကောင့်ကို ပြန်ဝင်ပါ။");
    return data.session.access_token;
  };

  const refreshSubtitleJob = async (jobId: string, token: string) => {
    const response = await fetch("/api/subtitle-jobs?jobId=" + encodeURIComponent(jobId), {
      headers: { Authorization: "Bearer " + token }, cache: "no-store",
    });
    const result = await response.json() as { status?: string; progress?: number; result?: { segments?: Segment[] }; error?: string; uploadedParts?: Array<{ partNumber: number }> };
    if (!response.ok) throw new Error(result.error || "Could not read subtitle job.");
    setServerJobStatus(result.status || "");
    setServerJobError(result.error || "");
    if (typeof result.progress === "number") setProcessingProgress(result.progress);
    if (["queued", "processing", "ready", "completed"].includes(result.status || "")) setUploadProgress(100);
    else if (result.status === "uploading" && typeof result.progress === "number") setUploadProgress(result.progress);
    if (result.status === "ready" && Array.isArray(result.result?.segments)) {
      setSegments(result.result.segments);
      setProgress("");
      toast.success(en ? "Background transcription is ready." : "နောက်ကွယ်မှာ Subtitle ထုတ်ပြီးပါပြီ။");
    }
    return result;
  };

  const startUpload = async () => {
    if (!file) return;
    if (!videoDuration || videoDuration > 600) {
      toast.error(en ? "Wait for video details to load. Videos must be 10 minutes or shorter." : "Video အချက်အလက် ဖတ်ပြီးသည်အထိ စောင့်ပါ။ ၁၀ မိနစ်အောက် ဖြစ်ရပါမယ်။");
      return;
    }
    uploadPauseRef.current = false;
    setUploadPaused(false);
    setUploading(true);
    try {
      const token = await getAccessToken();
      let jobId = uploadJobId;
      if (!jobId) {
        const init = await fetch("/api/subtitle-jobs?action=init", {
          method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ filename: file.name, fileSize: file.size, mimeType: file.type || "video/mp4", duration: videoDuration }),
        });
        const created = await init.json() as { jobId?: string; error?: string };
        if (!init.ok || !created.jobId) throw new Error(created.error || "Upload session မစတင်နိုင်ပါ။");
        jobId = created.jobId;
        setUploadJobId(jobId);
        localStorage.setItem("subtitle-upload-session", JSON.stringify({ jobId, filename: file.name, fileSize: file.size, lastModified: file.lastModified }));
      }
      const status = await refreshSubtitleJob(jobId, token);
      if (status.status === "queued" || status.status === "processing" || status.status === "ready") {
        setUploadProgress(100);
        return;
      }
      if (status.status !== "uploading") throw new Error(status.error || "Upload session သက်တမ်းကုန်သွားပါပြီ။");
      const partSize = 8 * 1024 * 1024;
      const totalParts = Math.ceil(file.size / partSize);
      const uploaded = new Set((status.uploadedParts || []).map((part) => part.partNumber));
      setUploadProgress(Math.round(uploaded.size / totalParts * 100));
      for (let partNumber = 1; partNumber <= totalParts; partNumber++) {
        if (uploadPauseRef.current) break;
        if (uploaded.has(partNumber)) continue;
        const start = (partNumber - 1) * partSize;
        const chunk = file.slice(start, Math.min(file.size, start + partSize));
        const response = await fetch("/api/subtitle-jobs?action=part&jobId=" + encodeURIComponent(jobId) + "&partNumber=" + partNumber, {
          method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": "application/octet-stream" }, body: chunk,
        });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error || "Upload part " + partNumber + " မအောင်မြင်ပါ။");
        uploaded.add(partNumber);
        setUploadProgress(Math.round(uploaded.size / totalParts * 100));
      }
      if (uploadPauseRef.current) {
        setUploadPaused(true);
        setProgress(en ? "Upload paused. Resume when you are ready." : "Upload ကို ခဏရပ်ထားပါတယ်။ Resume ကို နှိပ်ပြီး ဆက်တင်နိုင်ပါတယ်။");
        return;
      }
      const complete = await fetch("/api/subtitle-jobs?action=complete", {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      });
      const completed = await complete.json() as { error?: string };
      if (!complete.ok) throw new Error(completed.error || "Upload ကို အပြီးသတ်မရပါ။");
      setUploadProgress(100);
      setServerJobStatus("queued");
      setProgress(en ? "Video uploaded. Capture its audio to start background transcription." : "Video တင်ပြီးပါပြီ။ Background Subtitle စတင်ရန် အသံဖမ်းပါ။");
      toast.success(en ? "Video upload complete." : "Video Upload ပြီးပါပြီ။");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload မအောင်မြင်ပါ။");
      setProgress(en ? "Upload interrupted. Resume to continue from saved parts." : "Upload ပြတ်တောက်သွားပါတယ်။ တင်ပြီးသားအပိုင်းတွေကို ထိန်းထားပြီး Resume လုပ်နိုင်ပါတယ်။");
    } finally { setUploading(false); }
  };

  const retryBackgroundJob = async () => {
    if (!uploadJobId) return;
    try {
      const token = await getAccessToken();
      const response = await fetch("/api/subtitle-jobs?action=retry", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: uploadJobId }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Retry မအောင်မြင်ပါ။");
      setServerJobStatus("processing");
      setServerJobError("");
      setProgress(en ? "Retry queued. The server will continue processing." : "Retry စတင်ပါပြီ။ Server က ဆက်လက်လုပ်ဆောင်ပါမယ်။");
      toast.success(en ? "Retry queued." : "ပြန်လည်လုပ်ဆောင်ရန် တန်းစီပြီးပါပြီ။");
      for (let attempt = 0; attempt < 180; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const status = await refreshSubtitleJob(uploadJobId, token);
        if (status.status === "ready") return;
        if (status.status === "failed") throw new Error(status.error || "Background retry မအောင်မြင်ပါ။");
      }
    } catch (error) { toast.error(error instanceof Error ? error.message : "Retry မအောင်မြင်ပါ။"); }
  };

  const pauseUpload = () => { uploadPauseRef.current = true; setUploadPaused(true); };

  const cancelUpload = async () => {
    if (!uploadJobId) return;
    try {
      const token = await getAccessToken();
      const response = await fetch("/api/subtitle-jobs?jobId=" + encodeURIComponent(uploadJobId), {
        method: "DELETE", headers: { Authorization: "Bearer " + token },
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "Cancel မအောင်မြင်ပါ။");
      localStorage.removeItem("subtitle-upload-session");
      uploadPauseRef.current = true;
      setUploadJobId(null);
      setUploadProgress(0);
      setServerJobStatus("cancelled");
      setProgress("");
      toast.success(en ? "Upload cancelled." : "Upload ကို ပယ်ဖျက်ပြီးပါပြီ။");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Upload ကို ပယ်ဖျက်မရပါ။"); }
  };

  const transcribe = async (audio: Blob, language: TargetLanguage) => {
    if (!uploadJobId || uploadProgress < 100) {
      toast.error(en ? "Upload the video first." : "အရင်ဆုံး Video ကို R2 သို့ Upload လုပ်ပါ။");
      return;
    }
    setBusy("transcribe");
    setProgress(en ? "Uploading extracted audio. Background transcription will continue on the server…" : "အသံဖိုင်ကို Server သို့ ပို့နေပါတယ်။ ပြီးလျှင် AI က နောက်ကွယ်မှာ ဆက်လုပ်ပါမယ်…");
    try {
      const token = await getAccessToken();
      const audioResponse = await fetch("/api/subtitle-jobs?action=audio&jobId=" + encodeURIComponent(uploadJobId) + "&target=" + language, {
        method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": audio.type || "audio/webm" }, body: audio,
      });
      const audioResult = await audioResponse.json() as { error?: string };
      if (!audioResponse.ok) throw new Error(audioResult.error || "Audio upload မအောင်မြင်ပါ။");
      setServerJobStatus("processing");
      setProgress(en ? "Audio saved. You can leave this page; the server is processing it." : "အသံဖိုင် Server မှာ သိမ်းပြီးပါပြီ။ ဒီစာမျက်နှာက ထွက်သွားလည်း Server က ဆက်လုပ်ပါမယ်။");
      for (let attempt = 0; attempt < 180; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const result = await refreshSubtitleJob(uploadJobId, token);
        if (result.status === "ready") return;
        if (result.status === "failed") throw new Error(result.error || (en ? "Background transcription failed." : "နောက်ကွယ်မှာ Subtitle ထုတ်ရာ မအောင်မြင်ပါ။"));
        if (result.status === "cancelled") throw new Error(en ? "Job was cancelled." : "Job ကို ပယ်ဖျက်ထားပါတယ်။");
      }
      setProgress(en ? "Still processing. You can return later to view the saved result." : "လုပ်ဆောင်နေဆဲပါ။ နောက်မှ ပြန်ဝင်ကြည့်လည်း ရလဒ်ကို သိမ်းထားပါမယ်။");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Subtitle ထုတ်၍ မရပါ။");
      setProgress("");
    } finally { setBusy(null); }
  };

  useEffect(() => {
    if (!uploadJobId) return;
    let active = true;
    void (async () => {
      try {
        const token = await getAccessToken();
        let result = await refreshSubtitleJob(uploadJobId, token);
        if (active && result.status === "uploading" && Array.isArray(result.uploadedParts) && file?.size) {
          setUploadProgress(Math.round(result.uploadedParts.length / Math.ceil(file.size / (8 * 1024 * 1024)) * 100));
        }
        for (let attempt = 0; active && ["processing", "transcribing", "translating"].includes(result.status || ""); attempt++) {
          if (attempt >= 180) break;
          await new Promise((resolve) => setTimeout(resolve, 3000));
          if (!active) break;
          result = await refreshSubtitleJob(uploadJobId, token);
        }
      } catch { /* A signed-out user can sign in and refresh this job later. */ }
    })();
    return () => { active = false; };
    // refreshSubtitleJob is local to this component; job ID changes are the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploadJobId]);


  const startTranscription = async () => {
    const video = videoRef.current;
    if (!video || !file) return;
    if (!("MediaRecorder" in window) || !("AudioContext" in window)) {
      toast.error(en ? "This browser does not support audio capture. Try Chrome." : "ဒီ Browser မှာ အသံဖမ်းခြင်း မထောက်ပံ့ပါ။ Chrome နဲ့ စမ်းပါ။");
      return;
    }
    try {
      const stream = await getAudioCapture(video);
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error("Audio recording format is not supported in this browser.");
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64000 });
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size) audioChunksRef.current.push(event.data); };
      recorder.onstop = () => {
        setRecording(false);
        const audio = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (audio.size > 24 * 1024 * 1024) {
          toast.error(en ? "Extracted audio exceeds 24 MB. Try a lower-resolution or shorter video." : "အသံဖိုင် 24 MB ကျော်နေပါတယ်။ Video ကို အရည်အသွေးလျှော့ပြီး ပြန်စမ်းပါ။");
          return;
        }
        void transcribe(audio, target);
      };
      video.currentTime = 0;
      recorder.start();
      setRecording(true);
      setBusy("record");
      setProgress(en ? "Playing the video once to capture its audio…" : "Video ကို တစ်ကြိမ်ဖွင့်ပြီး အသံဖမ်းနေပါတယ်…");
      await video.play();
      video.onended = () => { if (recorder.state !== "inactive") recorder.stop(); };
    } catch (error) {
      setBusy(null);
      setRecording(false);
      toast.error(error instanceof Error ? error.message : "အသံဖမ်း၍ မရပါ။");
    }
  };

  const stopCapture = () => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    if (videoRef.current) videoRef.current.pause();
    setBusy(null);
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

  const renderVideo = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !videoUrl) {
      toast.error(en ? "Choose a video in Step 01 first, or use the Multi-Track Local Video Editor above." : "Step 01 မှာ Video အရင်ရွေးပါ၊ သို့မဟုတ် အပေါ်က Multi-Track Local Video Editor ကို သုံးပါ။");
      return;
    }
    let audioStream = audioDestinationRef.current?.stream;
    let voiceoverSource: AudioBufferSourceNode | null = null;
    if (!audioStream && video) audioStream = await getAudioCapture(video);
    if (!video || !canvas || !audioStream || !segments.length) {
      toast.error(en ? "Generate subtitles first." : "အရင်ဆုံး Subtitle ထုတ်ပါ။");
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
        if (voiceBuffer.duration > video.duration + 0.25) throw new Error(en ? "Voice Over is longer than the selected video. Trim the Voice Over or choose a longer video before export." : "Voice Over အသံကြာချိန်က Video ထက် ပိုရှည်နေပါတယ်။ Audio ကိုဖြတ်ပါ သို့မဟုတ် Video ပိုရှည်တာကို ရွေးပါ။");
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
      if (!mimeType) throw new Error(en ? "This browser cannot record MP4 directly. Try a browser with MediaRecorder MP4/H.264 support; WebM fallback is intentionally disabled." : "ဒီ Browser မှာ MP4/H.264 တိုက်ရိုက် Export မထောက်ပံ့ပါ။ MP4 MediaRecorder ထောက်ပံ့တဲ့ Browser နဲ့ စမ်းပါ။ WebM ကို အစားထိုးမထုတ်ပါ။");
      const recorder = new MediaRecorder(combined, { mimeType, videoBitsPerSecond: Math.min(50, Math.max(1, exportBitrate)) * 1000000, audioBitsPerSecond: 192000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        const output = new Blob(chunks, { type: recorder.mimeType || "video/webm" });
        setRenderUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(output); });
        setRenderName((file?.name.replace(/\.[^.]+$/, "") || "video") + "-subtitled.mp4");
        setBusy(null);
        setProgress("");
        toast.success(en ? "Subtitled video is ready." : "Subtitle ပါတဲ့ Video အဆင်သင့်ဖြစ်ပါပြီ။");
      };
      const draw = () => {
        if (!video || !ctx) return;
        const w = canvas.width, h = canvas.height;
        ctx.drawImage(video, 0, 0, w, h);
        const coverY = h * (1 - coverHeight / 100);
        ctx.fillStyle = "#080808";
        ctx.fillRect(0, coverY, w, h - coverY);
        const current = segments.find((s) => video.currentTime >= s.start && video.currentTime <= s.end);
        if (current) {
          const fontSize = Math.max(16, Math.round(Math.min(subtitleFontSize, 72) * w / 1280));
          ctx.font = `700 ${fontSize}px ${subtitleFont}`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = subtitleColor;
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
          const centerY = subtitlePosition === "upper" ? coverY + bandHeight / 2 : subtitlePosition === "middle" ? coverY + (h - coverY) / 2 : h - bandHeight / 2;
          ctx.fillStyle = hexToRgba(subtitleBackgroundColor, subtitleBackground / 100);
          ctx.fillRect(w * 0.04, centerY - bandHeight / 2, w * 0.92, bandHeight);
          lines.slice(0, 3).forEach((text, index) => { const y = centerY + (index - (Math.min(lines.length, 3) - 1) / 2) * lineHeight; ctx.strokeText(text, w / 2, y, w * 0.9); ctx.fillStyle = subtitleColor; ctx.fillText(text, w / 2, y, w * 0.9); });
          ctx.shadowBlur = 0;
        }
        if (!video.paused && !video.ended) animationRef.current = requestAnimationFrame(draw);
      };
      recorder.start(1000);
      setBusy("render");
      setProgress(en ? "Rendering in real time. Keep this page open until it finishes…" : "Video ကို အချိန်နဲ့အမျှ Render လုပ်နေပါတယ်။ ပြီးတဲ့အထိ ဒီစာမျက်နှာကို ဖွင့်ထားပါ…");
      video.currentTime = 0;
      video.onended = () => { cancelAnimationFrame(animationRef.current); if (voiceoverSourceRef.current) { try { voiceoverSourceRef.current.stop(); } catch { /* already ended */ } voiceoverSourceRef.current = null; } if (recorder.state !== "inactive") recorder.stop(); };
      await video.play();
      voiceoverSource?.start(0);
      draw();
    } catch (error) {
      if (voiceoverSourceRef.current) { try { voiceoverSourceRef.current.stop(); } catch { /* already ended */ } voiceoverSourceRef.current = null; }
      setBusy(null); setProgress("");
      toast.error(error instanceof Error ? error.message : "Video render မအောင်မြင်ပါ။");
    }
  };

  const activeLiveCue = segments.find((s) => videoCurrentTime >= s.start && videoCurrentTime <= s.end) ?? null;

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-10">
      <PageHeader title="AI Subtitle Studio" desc={en ? "Preview recap subtitles live over your 16:9 video, mix Voice Over audio with automatic ducking, tap-to-sync timing, and export MP4." : "16:9 Video ပေါ်မှာ စာတန်းအသစ်နဲ့ စာတန်းအဟောင်းဖုံးအကွက်ကို တိုက်ရိုက်ကြည့်ရှုပြီး Voice Over အသံပေါင်းကာ Tap နှိပ် Timing ညှိ၍ MP4 ထုတ်နိုင်ပါပြီ။"} />

      <nav aria-label={en ? "Video editing workflow" : "Video တည်းဖြတ်မှု အဆင့်များ"} className="flex gap-2 overflow-x-auto pb-1">
        {[
          { id: "recap-multitrack", label: en ? "1. Edit video" : "၁. Video တည်းဖြတ်ရန်" },
          { id: "recap-caption-tools", label: en ? "2. Captions and imports" : "၂. Subtitle နှင့် Import" },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => document.getElementById(item.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
            className="min-h-11 shrink-0 whitespace-nowrap rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold hover:border-primary"
          >
            {item.label}
          </button>
        ))}
      </nav>

      <div id="recap-multitrack" className="scroll-mt-4">
        <LocalVideoEditor en={en} captionSegments={segments} voiceoverAudio={voiceoverAudio}/>
      </div>

      <details id="recap-caption-tools" className="rounded-xl border border-border bg-card/60 p-3">
        <summary className="cursor-pointer text-sm font-semibold">{en ? "Caption tools · AI transcription, SRT/VTT and script timing" : "စာတန်း Tools · AI Transcription၊ SRT/VTT နှင့် Script Timing"}</summary>
        <div className="mt-3 space-y-5">
      <section id="recap-video-stage" className="panel space-y-4 p-4 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><FileVideo className="h-5 w-5"/></span><div><h2 className="font-bold">{en ? "01 · Upload video" : "၀၁ · Video တင်ပါ"}</h2><p className="text-xs text-muted-foreground">{en ? "MP4, WebM or MOV · up to 1 GB · 10 minutes max" : "MP4 / WebM / MOV · 1GB အထိ · ၁၀ မိနစ်အများဆုံး"}</p></div></div>
        <label className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-secondary/30 p-5 text-center hover:border-primary/50">
          <Upload className="h-6 w-6 text-primary"/><span className="text-sm font-semibold">{file?.name || (en ? "Choose a video from your phone" : "ဖုန်းထဲက Video ကို ရွေးပါ")}</span><span className="text-xs text-muted-foreground">{en ? "For No-AI offline editing, picking a video here is enough—no server upload needed." : "AI မသုံးဘဲ Offline လုပ်မယ်ဆိုရင် ဒီမှာ Video ရွေးရုံနဲ့ လုံလောက်ပြီး Server Upload တင်စရာ မလိုပါ။"}</span>
          <input className="sr-only" type="file" accept="video/mp4,video/webm,video/quicktime" onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}/>
        </label>
        {videoUrl && (
          <div className="space-y-2.5">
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
                  const time = videoRef.current?.currentTime ?? 0;
                  setVideoCurrentTime(time);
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
                  {coverHeight > 0 && (
                    <div
                      className="absolute inset-x-0 bottom-0"
                      style={{ height: `${coverHeight}%`, backgroundColor: "#080808" }}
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
              <button
                type="button"
                onClick={() => setShowLiveOverlay((show) => !show)}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 font-semibold hover:border-primary"
              >
                {showLiveOverlay ? <Eye className="h-3.5 w-3.5 text-primary" /> : <EyeOff className="h-3.5 w-3.5" />}
                {showLiveOverlay ? (en ? "Live overlay ON" : "Live စာတန်း ON") : (en ? "Live overlay OFF" : "Live စာတန်း OFF")}
              </button>
            </div>
          </div>
        )}
        <div className="space-y-3 rounded-xl border border-border p-3">
          <div className="flex items-center justify-between text-xs"><span className="font-semibold">{en ? "Resumable upload" : "ပြန်ဆက်တင်နိုင်သော Upload"}</span><span className="tabular-nums">{uploadProgress}%</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary transition-all" style={{ width: uploadProgress + "%" }}/></div>
          <p className="text-xs text-muted-foreground">{serverJobStatus === "processing" || serverJobStatus === "transcribing" || serverJobStatus === "translating" ? (en ? "Background AI progress: " + processingProgress + "% · the server continues after you leave." : "နောက်ကွယ် AI လုပ်ဆောင်မှု: " + processingProgress + "% · စာမျက်နှာထွက်သွားလည်း Server က ဆက်လုပ်ပါမယ်။") : serverJobStatus === "ready" ? (en ? "Subtitles are ready." : "Subtitle အဆင်သင့်ဖြစ်ပါပြီ။") : en ? "8 MiB chunks are saved individually. If the browser pauses, resume after reopening the page and selecting the same file." : "8MiB အပိုင်းတစ်ခုချင်းစီကို သီးခြားသိမ်းပါတယ်။ Browser ရပ်သွားလျှင် စာမျက်နှာပြန်ဖွင့်ပြီး ဖိုင်တူကိုရွေးကာ Resume လုပ်ပါ။"}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void startUpload()} disabled={!file || uploading || uploadProgress >= 100} className="esports-action rounded-lg px-3 py-2 text-xs font-bold disabled:opacity-50">{uploading ? (en ? "Uploading…" : "တင်နေသည်…") : uploadPaused || uploadJobId ? (en ? "Resume upload" : "ဆက်တင်မည်") : (en ? "Upload video" : "Video တင်မည်")}</button>
            <button type="button" onClick={pauseUpload} disabled={!uploading} className="rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-40">{en ? "Pause" : "ခဏရပ်"}</button>
            <button type="button" onClick={() => void cancelUpload()} disabled={!uploadJobId || uploading || serverJobStatus === "ready"} className="rounded-lg border border-destructive/40 px-3 py-2 text-xs font-semibold text-destructive disabled:opacity-40">{en ? "Cancel upload" : "Upload ပယ်ဖျက်"}</button>
          </div>
        </div>
        {serverJobError && <p className="text-xs text-destructive">{serverJobError}</p>}
        {serverJobStatus === "failed" && <button type="button" onClick={() => void retryBackgroundJob()} disabled={busy !== null} className="rounded-lg border border-destructive/40 px-3 py-2 text-xs font-semibold text-destructive">{en ? "Retry background processing" : "Background Processing ပြန်စမ်းမည်"}</button>}
        <div className="space-y-2"><label className="text-sm font-semibold">{en ? "Subtitle language" : "Subtitle ဘာသာစကား"}</label><select className="field w-full" value={target} onChange={(event) => setTarget(event.target.value as TargetLanguage)}><option value="my">မြန်မာဘာသာသို့ ဘာသာပြန်မည်</option><option value="en">Translate to English</option><option value="none">မူရင်းပြောတဲ့ဘာသာစကားအတိုင်း</option></select></div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void startTranscription()} disabled={!file || !uploadJobId || uploadProgress < 100 || serverJobStatus !== "queued" || busy !== null || recording} className="esports-action inline-flex items-center gap-2 px-4 py-3 text-sm font-bold disabled:opacity-50"><AudioLines className="h-4 w-4"/>{en ? "Capture audio & start background subtitles" : "အသံဖမ်းပြီး Background Subtitle စမယ်"}</button>
          {recording && <button type="button" onClick={stopCapture} className="inline-flex items-center gap-2 rounded-xl border border-destructive/40 px-4 py-3 text-sm font-bold text-destructive"><Square className="h-4 w-4"/>Stop</button>}
        </div>
        {busy !== null ? <NeonLoading variant={busy === "render" ? "video" : busy === "record" ? "audio" : "agent"} label={progress || (en ? "Processing..." : "လုပ်ဆောင်နေပါသည်…")} caption={busy === "render" ? (en ? "Rendering the subtitled video in your browser" : "Subtitle ပါသော Video ကို Browser ထဲတွင် Render လုပ်နေပါသည်") : busy === "record" ? (en ? "Capturing audio from the video" : "Video မှ အသံကို ဖမ်းယူနေပါသည်") : (en ? "Uploading extracted audio for background transcription" : "အသံဖိုင်ကို Background Transcription အတွက် တင်နေပါသည်")} /> : progress && <p className="text-xs text-muted-foreground">{progress}</p>}
      </section>

      <section className="panel space-y-3 p-4 sm:p-5">
        <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><AudioLines className="h-5 w-5"/></span><div><h2 className="font-bold">{en ? "Import Voice Over · Code-only captions" : "Voice Over တိုက်ရိုက်ယူမည် · AI မပါ Auto Caption"}</h2><p className="text-xs text-muted-foreground">{en ? "Read saved WAV audio and the original script from this browser." : "ဒီ Browser ထဲမှာ သိမ်းထားတဲ့ Voice Over WAV နဲ့ မူရင်း Script ကို တိုက်ရိုက်ယူပါ။"}</p></div></div>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <select className="field w-full" value={selectedVoiceoverId} onChange={(event) => setSelectedVoiceoverId(event.target.value)} disabled={!voiceoverProjects.length}>
            {voiceoverProjects.length === 0 ? <option value="">{en ? "No saved Voice Over projects" : "သိမ်းထားတဲ့ Voice Over Project မရှိသေးပါ"}</option> : voiceoverProjects.map((project) => <option key={project.id} value={project.id}>{project.title} · {new Date(project.updatedAt).toLocaleString()}</option>)}
          </select>
          <button type="button" onClick={() => void importVoiceoverProject()} disabled={!selectedVoiceoverId || busy !== null} className="esports-action rounded-lg px-4 py-2 text-xs font-bold disabled:opacity-50">{en ? "Import WAV + Auto Caption" : "WAV + Auto Caption ယူမည်"}</button>
        </div>
        <p className="text-xs text-muted-foreground">{en ? "Caption timing is estimated from the script and actual WAV duration. No Gemini, Groq or speech recognition is called." : "Script နဲ့ WAV ကြာချိန်ကို အခြေခံပြီး Caption Timing ခန့်မှန်းပါတယ်။ Gemini၊ Groq နဲ့ Speech Recognition API မသုံးပါ။"}</p>
        <div className="grid gap-3 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-medium">
            <span className="inline-flex items-center gap-1.5"><Volume2 className="h-3.5 w-3.5 text-muted-foreground" />{en ? "Original video sound" : "မူရင်း Video အသံ"} · {originalVideoVolume}%</span>
            <input type="range" min={0} max={100} step={5} value={originalVideoVolume} onChange={(event) => setOriginalVideoVolume(Number(event.target.value))} className="w-full accent-primary" />
          </label>
          <label className="space-y-1 text-xs font-medium">
            <span className="inline-flex items-center gap-1.5"><AudioLines className="h-3.5 w-3.5 text-primary" />{en ? "Voice Over sound" : "Voice Over အသံ"} · {voiceoverVolume}%</span>
            <input type="range" min={0} max={150} step={5} value={voiceoverVolume} onChange={(event) => setVoiceoverVolume(Number(event.target.value))} disabled={!voiceoverAudio} className="w-full accent-primary disabled:opacity-40" />
          </label>
        </div>
        {voiceoverAudio && <p className="text-xs text-emerald-600">{en ? "Voice Over audio is synced with preview playback and mixed into MP4 export." : "Voice Over အသံကို Preview မှာ တိုက်ရိုက်နားထောင်နိုင်ပြီး Video Export ထဲလည်း ပေါင်းထည့်ပေးပါမယ်။"}</p>}
      </section>

      <section id="recap-captions-deck" className="panel space-y-4 border border-emerald-500/30 bg-emerald-500/5 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-500/15 text-emerald-500"><FileText className="h-5 w-5" /></span>
            <div>
              <h2 className="font-bold">{en ? "No-AI Subtitles · Offline Tools" : "AI မလို Subtitle Tool များ · Offline"}</h2>
              <p className="text-xs text-muted-foreground">{en ? "Import .srt / .vtt files, turn a pasted script into timed captions, or write subtitles line by line with zero API keys." : "SRT/VTT ဖိုင်တင်ခြင်း၊ Script စာသားမှ Subtitle Timing ထုတ်ခြင်း၊ သို့မဟုတ် ကိုယ်တိုင်တစ်ကြောင်းချင်း ရေးထည့်ခြင်းကို API Key မလိုဘဲ အသုံးပြုပါ။"}</p>
            </div>
          </div>
          <span className="text-[11px] font-medium text-emerald-600">{en ? "100% Browser Local" : "AI / Server မလိုပါ"}</span>
        </div>

        <div className="flex flex-wrap gap-2">
          <label className="esports-action inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold">
            <Upload className="h-4 w-4" />{en ? "Import .SRT / .VTT file" : ".SRT / .VTT ဖိုင်တင်ရန်"}
            <input type="file" accept=".srt,.vtt,text/vtt,text/plain" className="sr-only" onChange={(event) => { void importSubtitleFile(event.target.files?.[0] ?? null); event.target.value = ""; }} />
          </label>
          <button type="button" onClick={addManualSubtitleLine} className="inline-flex items-center gap-2 rounded-lg border border-border bg-background/60 px-3 py-2 text-xs font-semibold hover:border-primary">
            <Plus className="h-4 w-4" />{en ? "Add subtitle line manually" : "စာတန်းတစ်ကြောင်း ကိုယ်တိုင်ထည့်ရန်"}
          </button>
        </div>

        <div className="space-y-3 rounded-xl border border-border bg-background/40 p-3">
          <div className="text-xs font-semibold">{en ? "Build timed captions from script (No AI)" : "Script စာသားမှ Subtitle Timing ထုတ်ရန် (AI မလို)"}</div>
          <textarea
            value={manualScript}
            onChange={(event) => setManualScript(event.target.value)}
            rows={4}
            className="field w-full resize-y text-sm"
            placeholder={en ? "Paste Burmese or English dialogue/narration here. Each sentence will be distributed across the video duration..." : "မြန်မာ သို့မဟုတ် English စာသား ထည့်ပါ။ စာကြောင်းတစ်ခုချင်းစီကို Video ကြာချိန်အတွင်း အလိုအလျောက် Timing ခွဲပေးပါမယ်..."}
          />
          <div className="grid gap-2 sm:grid-cols-[1fr_150px_auto] sm:items-end">
            <label className="space-y-1 text-xs">{en ? "Caption language" : "စာတန်း ဘာသာစကား"}
              <select className="field w-full text-xs" value={manualLanguage} onChange={(event) => setManualLanguage(event.target.value as ScriptCaptionLanguage)}>
                <option value="my">မြန်မာ</option>
                <option value="en">English</option>
                <option value="mixed">မြန်မာ + English</option>
              </select>
            </label>
            <label className="space-y-1 text-xs">{videoDuration > 0 ? (en ? `Video (${videoDuration.toFixed(1)}s)` : `Video (${videoDuration.toFixed(1)}s)`) : (en ? "Duration (sec)" : "ကြာချိန် (စက္ကန့်)")}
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
            <button type="button" onClick={buildCaptionsFromScriptLocally} disabled={!manualScript.trim()} className="esports-action rounded-lg px-4 py-2 text-xs font-bold disabled:opacity-50">
              {en ? "Generate captions (No AI)" : "Subtitle Timing ထုတ်မည်"}
            </button>
          </div>
        </div>
      </section>

      {segments.length > 0 && <section className="panel space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><Captions className="h-5 w-5"/></span><div><h2 className="font-bold">{en ? "02 · Review subtitles" : "၀၂ · Subtitle စစ်ဆေးပါ"}</h2><p className="text-xs text-muted-foreground">{segments.length} {en ? "timed captions" : "ကြောင်း ရှိပါတယ်"}</p></div></div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={formatForRecapLines} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/10"><Sparkles className="h-3.5 w-3.5"/>{en ? "Format Recap Lines" : "Recap စာကြောင်းခွဲ"}</button>
            <button type="button" onClick={addManualSubtitleLine} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:border-primary"><Plus className="h-3.5 w-3.5"/>{en ? "Add line" : "အသစ်ထည့်"}</button>
            <button type="button" onClick={sortSubtitleLines} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:border-primary"><ArrowUpDown className="h-3.5 w-3.5"/>{en ? "Sort" : "အချိန်စီ"}</button>
            <button type="button" onClick={downloadSrt} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold hover:border-primary"><Download className="h-4 w-4"/>SRT</button>
          </div>
        </div>
        {videoUrl && segments.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-[11px] font-semibold text-primary">
                {en ? `1-Tap Timing · Cue ${Math.min(tapSyncIndex, segments.length - 1) + 1} of ${segments.length}` : `၁ ချက်နှိပ် Timing ညှိရန် · စာတန်း ${Math.min(tapSyncIndex, segments.length - 1) + 1}/${segments.length}`}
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
        <div className="max-h-80 space-y-2 overflow-y-auto rounded-xl border border-border p-3">{segments.map((s, i) => <div key={i} className={`grid grid-cols-[88px_1fr] gap-3 border-b border-border/60 pb-2 text-sm last:border-0 ${tapSyncIndex === i && videoUrl ? "rounded-lg bg-primary/5 p-2" : ""}`}><div className="space-y-1"><span className="block font-mono text-[11px] tabular-nums text-muted-foreground">{formatSrtTime(s.start).slice(3, 8)}</span><button type="button" onClick={() => deleteSubtitleLine(i)} aria-label={en ? `Delete caption ${i + 1}` : `စာတန်း ${i + 1} ဖျက်ရန်`} className="inline-flex items-center gap-1 text-[11px] text-destructive hover:underline"><Trash2 className="h-3 w-3" />{en ? "Delete" : "ဖျက်"}</button></div><div className="min-w-0 space-y-2"><div className="grid grid-cols-2 gap-2"><label className="text-[10px] text-muted-foreground">Start (sec)<input aria-label={`Caption ${i + 1} start time`} type="number" min="0" step="0.1" value={s.start} onChange={(event) => { const value = Number(event.target.value); setSegments((old) => old.map((item, index) => index === i ? { ...item, start: Number.isFinite(value) ? Math.max(0, value) : 0 } : item)); }} className="field mt-1 w-full text-xs"/></label><label className="text-[10px] text-muted-foreground">End (sec)<input aria-label={`Caption ${i + 1} end time`} type="number" min="0" step="0.1" value={s.end} onChange={(event) => { const value = Number(event.target.value); setSegments((old) => old.map((item, index) => index === i ? { ...item, end: Number.isFinite(value) ? Math.max(item.start, value) : item.start } : item)); }} className="field mt-1 w-full text-xs"/></label></div>{videoUrl && <div className="flex flex-wrap gap-2"><button type="button" onClick={() => stampVideoTime(i, "start")} className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[10px] text-muted-foreground hover:border-primary hover:text-foreground"><Clock className="h-3 w-3" />{en ? "Set start = video time" : "Start = လက်ရှိ Video အချိန်"}</button><button type="button" onClick={() => stampVideoTime(i, "end")} className="inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[10px] text-muted-foreground hover:border-primary hover:text-foreground"><Clock className="h-3 w-3" />{en ? "Set end = video time" : "End = လက်ရှိ Video အချိန်"}</button></div>}<textarea aria-label={`Caption ${i + 1} text`} value={s.text} onChange={(event) => setSegments((old) => old.map((item, index) => index === i ? { ...item, text: event.target.value } : item))} rows={2} className="field w-full resize-y text-sm"/></div></div>)}</div>
      </section>}

      {segments.length > 0 && <section id="recap-style-export" className="panel space-y-4 p-4 sm:p-6">
        <div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><Scissors className="h-5 w-5"/></span><div><h2 className="font-bold">{en ? "03 · Cover old subtitles & export" : "၀၃ · Subtitle အဟောင်းဖုံးပြီး Video ထုတ်ပါ"}</h2><p className="text-xs text-muted-foreground">{en ? "A solid band covers the old burned-in text. New translated captions appear over it." : "အောက်ခြေက အနက်ရောင်အကွက်နဲ့ စာတန်းအဟောင်းကို ဖုံးပြီး စာတန်းအသစ် ပြပေးပါမယ်။"}</p></div></div>
        <label className="block space-y-2 text-sm">{en ? "Old subtitle cover height" : "စာတန်းအဟောင်းဖုံးမယ့် အမြင့်"} · {coverHeight}%
          <input className="w-full accent-primary" type="range" min="0" max="35" step="1" value={coverHeight} onChange={(event) => setCoverHeight(Number(event.target.value))}/>
        </label>
        <p className="text-xs text-muted-foreground">{en ? "This covers the bottom strip; increase the height if the original subtitles sit higher (set 0% to hide). It does not reconstruct hidden background pixels." : "အောက်ခြေက စာတန်းအဟောင်းနေရာကို ဖုံးပေးတာပါ။ မူရင်းစာတန်းက ပိုမြင့်နေရင် အမြင့်တိုးပါ (မဖုံးချင်ရင် 0% ထားပါ)။"}</p>
        <div className="space-y-3 rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">{en ? "Popular Recap Subtitle Presets" : "လူကြိုက်များတဲ့ Recap စာတန်းပုံစံများ"}</p>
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
          <div className="flex min-h-24 items-center justify-center rounded-lg border border-border p-4" style={{ backgroundColor: "#242424" }}><span className="max-w-full rounded px-3 py-2 text-center font-bold" style={{ color: subtitleColor, fontFamily: subtitleFont, fontSize: Math.min(28, subtitleFontSize), WebkitTextStroke: `${Math.max(0, subtitleOutlineWidth / 2)}px ${subtitleOutline}`, textShadow: `0 0 ${subtitleShadowBlur}px ${subtitleShadowColor}`, backgroundColor: hexToRgba(subtitleBackgroundColor, subtitleBackground / 100) }}>{en ? "Subtitle preview · Sample text" : "စာတန်းပုံစံ နမူနာ · မြန်မာစာတန်း"}</span></div>
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2 space-y-1 text-xs">{en ? "Font family" : "စာလုံးပုံစံ"}<select className="field w-full" value={subtitleFont} onChange={(event) => setSubtitleFont(event.target.value as SubtitleFont)}><option value="Arial">Arial</option><option value="system-ui">System</option><option value="sans-serif">Sans Serif</option><option value="Georgia">Georgia</option><option value="serif">Serif</option></select></label>
            <label className="space-y-1 text-xs">{en ? "Font size" : "စာလုံးအရွယ်"} · {subtitleFontSize}px<input className="w-full accent-primary" type="range" min="18" max="72" value={subtitleFontSize} onChange={(event) => setSubtitleFontSize(Number(event.target.value))}/></label>
            <label className="space-y-1 text-xs">{en ? "Background opacity" : "နောက်ခံအလင်းပိတ်မှု"} · {subtitleBackground}%<input className="w-full accent-primary" type="range" min="0" max="100" value={subtitleBackground} onChange={(event) => setSubtitleBackground(Number(event.target.value))}/></label>
            <label className="space-y-1 text-xs">{en ? "Text color" : "စာလုံးအရောင်"}<input className="mt-1 h-9 w-full" type="color" value={subtitleColor} onChange={(event) => setSubtitleColor(event.target.value)}/></label>
            <label className="space-y-1 text-xs">{en ? "Outline color" : "စာလုံးဘောင်အရောင်"}<input className="mt-1 h-9 w-full" type="color" value={subtitleOutline} onChange={(event) => setSubtitleOutline(event.target.value)}/></label>
            <label className="space-y-1 text-xs">{en ? "Outline width" : "စာလုံးဘောင်အထူ"} · {subtitleOutlineWidth}px<input className="w-full accent-primary" type="range" min="0" max="12" value={subtitleOutlineWidth} onChange={(event) => setSubtitleOutlineWidth(Number(event.target.value))}/></label>
            <label className="space-y-1 text-xs">{en ? "Shadow color" : "အရိပ်အရောင်"}<input className="mt-1 h-9 w-full" type="color" value={subtitleShadowColor} onChange={(event) => setSubtitleShadowColor(event.target.value)}/></label>
            <label className="space-y-1 text-xs">{en ? "Shadow blur" : "အရိပ်မှုန်ဝါးမှု"} · {subtitleShadowBlur}px<input className="w-full accent-primary" type="range" min="0" max="20" value={subtitleShadowBlur} onChange={(event) => setSubtitleShadowBlur(Number(event.target.value))}/></label>
            <label className="space-y-1 text-xs">{en ? "Background color" : "စာတန်းနောက်ခံအရောင်"}<input className="mt-1 h-9 w-full" type="color" value={subtitleBackgroundColor} onChange={(event) => setSubtitleBackgroundColor(event.target.value)}/></label>
          </div>
          <label className="block space-y-1 text-xs">{en ? "Subtitle position" : "စာတန်းနေရာ"}<select className="field w-full" value={subtitlePosition} onChange={(event) => setSubtitlePosition(event.target.value as "upper" | "middle" | "lower")}><option value="upper">{en ? "Upper" : "အပေါ်ပိုင်း"}</option><option value="middle">{en ? "Middle" : "အလယ်"}</option><option value="lower">{en ? "Lower" : "အောက်ပိုင်း"}</option></select></label>
        </div>
        <div className="space-y-3 rounded-xl border border-border p-3">
          <p className="text-sm font-semibold">{en ? "MP4 export settings" : "MP4 Export အပြင်အဆင်"}</p>
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 text-xs">{en ? "Resolution" : "Resolution"}<select className="field w-full" value={exportResolution} onChange={(event) => setExportResolution(event.target.value as ExportResolution)}><option value="480">480p</option><option value="720">720p</option><option value="1080">1080p</option><option value="original">{en ? "Original (max 1080p)" : "မူရင်း (1080p အများဆုံး)"}</option></select></label>
            <label className="space-y-1 text-xs">{en ? "Frame rate" : "FPS"}<select className="field w-full" value={exportFps} onChange={(event) => setExportFps(event.target.value as ExportFps)}><option value="24">24 FPS</option><option value="25">25 FPS</option><option value="30">30 FPS</option><option value="50">50 FPS</option><option value="60">60 FPS</option><option value="original">{en ? "Original (capped at 60)" : "မူရင်း (60 FPS အများဆုံး)"}</option></select></label>
          </div>
          <label className="block space-y-1 text-xs">{en ? "Video bitrate" : "Video Bitrate"} · {exportBitrate} Mbps<input className="w-full accent-primary" type="range" min="1" max="50" step="1" value={exportBitrate} onChange={(event) => setExportBitrate(Number(event.target.value))}/></label>
          <p className="text-xs text-muted-foreground">{en ? "Output is MP4/H.264 only when this browser supports MediaRecorder MP4. Audio is included in the MP4 recording; browser encoding may re-encode it." : "ဒီ Browser က MediaRecorder MP4 ကို ထောက်ပံ့မှသာ MP4/H.264 ထုတ်ပေးနိုင်ပါတယ်။ အသံကို MP4 ထဲထည့်ပေးမယ်၊ Browser က အသံကို ပြန်လည် Encode လုပ်နိုင်ပါတယ်။"}</p>
          <p className="text-xs text-muted-foreground">{en ? "Estimated output size: " + (videoDuration ? (((exportBitrate + 0.192) * videoDuration) / 8).toFixed(1) + " MB (approx.)" : "available after video loads") : "ခန့်မှန်းဖိုင်အရွယ်အစား: " + (videoDuration ? (((exportBitrate + 0.192) * videoDuration) / 8).toFixed(1) + " MB ခန့်" : "Video ဖတ်ပြီးမှ ပြပါမယ်")}</p>
        </div>
        {!videoUrl && <p className="text-xs text-amber-600">{en ? "Select a video in Step 01 before rendering here, or use the Multi-Track Local Video Editor above." : "ဒီနေရာမှာ Render လုပ်ရန် Step 01 မှာ Video အရင်ရွေးပါ၊ သို့မဟုတ် အပေါ်က Multi-Track Local Video Editor ကို သုံးပါ။"}</p>}
        <button type="button" onClick={() => void renderVideo()} disabled={busy !== null || !videoUrl} className="esports-action inline-flex items-center gap-2 px-4 py-3 text-sm font-bold disabled:opacity-50"><Video className="h-4 w-4"/>{en ? "Render subtitled video" : "Subtitle ပါတဲ့ Video ထုတ်မယ်"}</button>
        <canvas ref={canvasRef} className="hidden"/>
        {renderUrl && <div className="space-y-3"><video src={renderUrl} controls playsInline className="aspect-video w-full rounded-xl bg-black object-contain"/><a href={renderUrl} download={renderName} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-3 text-sm font-bold text-primary-foreground"><Download className="h-4 w-4"/>{en ? "Download subtitled video" : "Subtitle ပါတဲ့ Video Download"}</a><p className="text-xs text-muted-foreground">MP4 / H.264 · {exportResolution === "original" ? "Original (max 1080p)" : exportResolution + "p"} · {exportFps === "original" ? "max 60 FPS" : exportFps + " FPS"} · {exportBitrate} Mbps</p></div>}
      </section>}
        </div>
      </details>
      <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-xs leading-6 text-muted-foreground">
        <p className="font-semibold text-foreground">{en ? "Important for free processing" : "Free Plan အသုံးပြုရာတွင် သတိပြုရန်"}</p>
        <p>{en ? "Audio is captured while the video plays once, so a 10-minute video takes about 10 minutes to transcribe. Groq Free Tier currently limits direct audio uploads to 25 MB. Export also runs in real time in your browser. MP4 is available only when the browser exposes MediaRecorder MP4/H.264 support; the screen must stay awake and this page open. The old subtitle is covered by a solid strip; true AI background inpainting is not included because a reliable free 10-minute video inpainting API is not available." : "Video ကို တစ်ကြိမ်ဖွင့်ပြီး အသံဖမ်းတာကြောင့် ၁၀ မိနစ် Video ဆို ၁၀ မိနစ်ခန့် ကြာနိုင်ပါတယ်။ Groq Free Tier အသံ Upload က 25 MB အထိပါ။ Video Export ကို Browser ထဲမှာ အချိန်နဲ့အမျှ လုပ်ဆောင်ပါတယ်။ MP4/H.264 ကို Browser က ထောက်ပံ့မှသာ ထုတ်နိုင်ပြီး Screen မပိတ်ဘဲ ဒီစာမျက်နှာကို ဖွင့်ထားပါ။ စာတန်းအဟောင်းကို အကွက်နဲ့ ဖုံးပေးတာဖြစ်ပြီး AI နဲ့ နောက်ခံပုံရိပ်ကို ပြန်ဖော်ထုတ်ခြင်း မပါဝင်သေးပါ။"}</p>
      </section>
    </div>
  );
}