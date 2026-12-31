import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  Clapperboard,
  Download,
  Eye,
  Film,
  Info,
  Pause,
  Play,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Upload,
  WandSparkles,
  X,
} from "lucide-react";
import { PageHeader, seo, useUiLanguage } from "@/components/app/ui";
import {
  autoEnhanceSettings,
  canvasFilter,
  capExportDimensions,
  cssFilter,
  DEFAULT_SETTINGS,
  estimateFileSizeMB,
  extensionForMime,
  frameStatsFromPixels,
  normalizeSettings,
  recorderMimeCandidates,
  PRESETS,
  recommendedBitrate,
  sharpenImageData,
  targetDimensions,
  type EnhanceSettings,
  type ExportScale,
} from "@/lib/video-enhancer";
import { VideoEnhancerGL } from "@/lib/video-enhancer-gl";

export const Route = createFileRoute("/video-enhancer")({
  head: () =>
    seo(
      "Video Quality Enhancer — ဗီဒီယို Quality တင်ရန်",
      "Enhance video sharpness, color and export upscaled video in your browser.",
    ),
  component: VideoEnhancerPage,
});

const STORAGE_KEY = "video-enhancer-settings-v2";

const copy = {
  my: {
    title: "Video Quality Enhancer",
    desc: "ဗီဒီယိုကို ကြည်လင်တောက်ပအောင် ပြင်ပြီး resolution မြှင့်၍ export ထုတ်နိုင်ပါသည်။ အားလုံး browser ထဲမှာပဲ လုပ်ဆောင်ပြီး server သို့ upload မလုပ်ပါ။",
    honest:
      "ရှင်းလင်းချက်: ဒီ tool က GPU shader ဖြင့် unsharp sharpening၊ edge-aware denoise၊ clarity နဲ့ upscale export သုံးပြီး quality ကို မြှင့်ပေးတာပါ။ AI magic မဟုတ်ပါ — မူရင်း video မှာ ပျောက်နေတဲ့ detail အသေးစိတ်တွေကို ပြန်ဖန်တီးပေးနိုင်မှာ မဟုတ်ပါ။",
    drop: "Video file ကို ဒီနေရာသို့ ဆွဲချပါ သို့မဟုတ် ရွေးပါ",
    choose: "Video ရွေးရန်",
    before: "မူရင်း",
    after: "ပြင်ပြီး",
    presets: "Preset များ",
    auto: "Auto Enhance (အလိုအလျောက်)",
    sharpen: "ကြည်လင်မှု (Sharpen)",
    clarity: "Clarity (အသေးစိတ် ကြည်လင်မှု)",
    contrast: "Contrast",
    saturation: "အရောင်တောက် (Saturation)",
    vibrance: "Vibrance (အရောင်ညှိ)",
    brightness: "အလင်း (Brightness)",
    smoothing: "Noise လျှော့ချမှု (Denoise)",
    warmth: "အရောင်နွေး/အေး (Warmth)",
    exportScale: "Export resolution",
    original: "မူရင်းအတိုင်း",
    exportBtn: "Enhanced Video Export ထုတ်ရန်",
    exporting: "Export ထုတ်နေသည်… video အရှည်အတိုင်း အချိန်ယူပါမည်။ ဒီ page ကို မပိတ်ပါနှင့်။",
    cancel: "ရပ်ရန် (Cancel)",
    download: "Download ရယူရန်",
    snapshot: "ပုံရိုက် Download (Snapshot PNG)",
    unsupported:
      "ဒီ browser မှာ video export (MediaRecorder) မရပါ။ Chrome သို့မဟုတ် Edge အသစ်ဖြင့် စမ်းကြည့်ပါ။ Preview ကိုတော့ ဆက်ကြည့်နိုင်ပါသည်။",
    invalidFile: "Video file မဟုတ်ပါ။ MP4/WebM/MOV video ရွေးပေးပါ။",
    exportFailed: "Export မအောင်မြင်ပါ။ Video တိုတိုဖြင့် ပြန်စမ်းကြည့်ပါ။",
    exportCancelled: "Export ကို ရပ်လိုက်ပါပြီ။",
    audioNote:
      "မှတ်ချက်: Export တွင် မူရင်း audio ကို ထည့်သွင်းရန် ကြိုးစားပါမည်။ Browser အချို့တွင် audio မပါနိုင်ပါ။",
    reset: "Reset",
    play: "Play",
    pause: "Pause",
    zoom: "Zoom",
    compareHint: "အလယ်က မျဉ်းကို ဆွဲပြီး မူရင်း/ပြင်ပြီး ယှဉ်ကြည့်ပါ",
    sizeEstimate: "ခန့်မှန်း file size",
    glNote: "GPU enhancement သုံးနေပါသည်",
    glFallback: "ဒီ browser မှာ GPU (WebGL) မရလို့ ပုံမှန် filter ဖြင့် ပြနေပါသည်",
    codecUnsupported:
      "ဒီ video format/codec ကို ဒီ browser မှာ ဖွင့်လို့မရပါ။ MP4 (H.264) video ဖြင့် ပြန်စမ်းကြည့်ပါ။",
    cappedMobile: "ဖုန်းမှာ export အဆင်ပြေစေရန် resolution ကို 1080p အထိ လျှော့ထားပါသည်။",
    exportStalled:
      "Export ရပ်တန့်သွားပါသည်။ Resolution လျှော့ပြီး (720p) ပြန်စမ်းကြည့်ပါ၊ export လုပ်နေစဉ် screen ကို ဖွင့်ထားပါ။",
    tabPreset: "Preset",
    tabAdjust: "ညှိရန်",
    tabExport: "Export",
    holdCompare: "ဖိထားပြီး မူရင်းကြည့်ရန်",
    enhance: "Enhance လုပ်ရန်",
    ready: "အဆင်သင့်ဖြစ်ပါပြီ",
    share: "Share လုပ်ရန်",
    changeVideo: "Video ပြောင်းရန်",
    qualityUp: "Quality မြှင့်ပြီး",
  },
  en: {
    title: "Video Quality Enhancer",
    desc: "Sharpen and brighten your video, then export it upscaled. Everything runs in your browser — nothing is uploaded to a server.",
    honest:
      "Honest note: this tool uses GPU-shader unsharp sharpening, edge-aware denoise, clarity and upscale export. It is not magic AI — detail missing from the original cannot be recreated.",
    drop: "Drag & drop a video file here, or choose one",
    choose: "Choose video",
    before: "Original",
    after: "Enhanced",
    presets: "Presets",
    auto: "Auto Enhance",
    sharpen: "Sharpen",
    clarity: "Clarity (local detail)",
    contrast: "Contrast",
    saturation: "Saturation",
    vibrance: "Vibrance",
    brightness: "Brightness",
    smoothing: "Denoise",
    warmth: "Warmth",
    exportScale: "Export resolution",
    original: "Original size",
    exportBtn: "Export enhanced video",
    exporting: "Exporting… this takes as long as the video. Please keep this page open.",
    cancel: "Cancel",
    download: "Download",
    snapshot: "Snapshot PNG",
    unsupported:
      "Video export (MediaRecorder) is not available in this browser. Try a recent Chrome or Edge. You can still use the preview.",
    invalidFile: "That is not a video file. Please choose an MP4/WebM/MOV video.",
    exportFailed: "Export failed. Please try again with a shorter video.",
    exportCancelled: "Export cancelled.",
    audioNote:
      "Note: export tries to include the original audio; some browsers may export without audio.",
    reset: "Reset",
    play: "Play",
    pause: "Pause",
    zoom: "Zoom",
    compareHint: "Drag the center line to compare original / enhanced",
    sizeEstimate: "Estimated file size",
    glNote: "Using GPU enhancement",
    glFallback: "GPU (WebGL) unavailable in this browser — showing basic filter preview",
    codecUnsupported:
      "This video format/codec cannot be opened in this browser. Please try an MP4 (H.264) video.",
    cappedMobile: "Resolution was capped at 1080p so export works reliably on phones.",
    exportStalled:
      "Export stalled. Try a lower resolution (720p) and keep the screen on while exporting.",
    tabPreset: "Preset",
    tabAdjust: "Adjust",
    tabExport: "Export",
    holdCompare: "Hold to see original",
    enhance: "Enhance",
    ready: "Ready",
    share: "Share",
    changeVideo: "Change video",
    qualityUp: "Quality enhanced",
  },
} as const;

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const r = Math.floor(sec % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}

function Slider({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <label className="block py-1">
      <span className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-white/90">{label}</span>
        <span className="min-w-10 rounded-full bg-white/10 px-2 py-0.5 text-center text-xs font-semibold tabular-nums text-white">
          {value}
        </span>
      </span>
      <span className="relative mt-1 block h-11">
        <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden rounded-full bg-white/15">
          <span
            className="block h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-[width] duration-75"
            style={{ width: `${pct}%` }}
          />
        </span>
        <input
          type="range"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="ve-range absolute inset-0 h-11 w-full cursor-pointer appearance-none bg-transparent"
          aria-label={label}
        />
      </span>
    </label>
  );
}

function VideoEnhancerPage() {
  const language = useUiLanguage();
  const t = copy[language];
  const [fileName, setFileName] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [settings, setSettings] = useState<EnhanceSettings>(DEFAULT_SETTINGS);
  const [compare, setCompare] = useState<"after" | "before" | "split">("split");
  const [splitPos, setSplitPos] = useState(50);
  const [zoom, setZoom] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [videoSize, setVideoSize] = useState<{ w: number; h: number } | null>(null);
  const [scale, setScale] = useState<ExportScale>("1080p");
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadName, setDownloadName] = useState("enhanced-video.webm");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [glOk, setGlOk] = useState<boolean | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const glRef = useRef<VideoEnhancerGL | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const cancelRef = useRef(false);
  const [supported, setSupported] = useState(true);
  const [tab, setTab] = useState<"preset" | "adjust" | "export">("preset");
  const [holding, setHolding] = useState(false);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  useEffect(() => {
    setSupported(recorderMimeCandidates().length > 0);
  }, []);

  // Restore last settings.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setSettings(normalizeSettings(JSON.parse(raw)));
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, [settings]);

  const urlsRef = useRef<{ video: string | null; download: string | null }>({
    video: null,
    download: null,
  });
  urlsRef.current = { video: videoUrl, download: downloadUrl };
  useEffect(
    () => () => {
      if (urlsRef.current.video) URL.revokeObjectURL(urlsRef.current.video);
      if (urlsRef.current.download) URL.revokeObjectURL(urlsRef.current.download);
      glRef.current?.dispose();
    },
    [],
  );

  // Preview render loop: draw enhanced frame to canvas overlay.
  useEffect(() => {
    if (!videoUrl) return;
    let raf = 0;
    let lastKey = "";
    const loop = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.videoWidth > 0) {
        // Canvas is unmounted in "before" mode; a GL context bound to the
        // old element would draw into a detached canvas (black preview).
        if (glRef.current && glRef.current.canvas !== canvas) {
          glRef.current.dispose();
          glRef.current = null;
          lastKey = "";
        }
        if (!glRef.current) {
          glRef.current = VideoEnhancerGL.create(canvas);
          setGlOk(glRef.current !== null);
        }
        const gl = glRef.current;
        if (gl) {
          const maxW = 1280;
          const ratio = Math.min(1, maxW / video.videoWidth);
          const w = Math.round(video.videoWidth * ratio);
          const h = Math.round(video.videoHeight * ratio);
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }
          // Skip re-uploading the same frame while paused (phone battery/GPU).
          const key = `${video.currentTime.toFixed(3)}|${JSON.stringify(settingsRef.current)}|${w}x${h}`;
          if (!video.paused || key !== lastKey) {
            if (gl.render(video, settingsRef.current)) lastKey = key;
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [videoUrl]);

  const loadFile = useCallback(
    (file: File | null | undefined) => {
      if (!file) return;
      const looksVideo =
        file.type.startsWith("video/") || /\.(mp4|webm|mov|m4v|mkv|3gp)$/i.test(file.name);
      if (!looksVideo) {
        setError(t.invalidFile);
        return;
      }
      setError(null);
      setNotice(null);
      setDownloadUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setDuration(0);
      setCurrentTime(0);
      setVideoSize(null);
      setPlaying(false);
      setProgress(0);
      setThumbUrl(null);
      setActivePreset(null);
      setTab("preset");
      setFileName(file.name);
      setVideoUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return URL.createObjectURL(file);
      });
    },
    [t.invalidFile],
  );

  const set = (key: keyof EnhanceSettings) => (v: number) =>
    setSettings((s) => ({ ...s, [key]: v }));

  const autoEnhance = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const c = document.createElement("canvas");
    const w = 160;
    const h = Math.max(2, Math.round((video.videoHeight / video.videoWidth) * w));
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    try {
      ctx.drawImage(video, 0, 0, w, h);
      const stats = frameStatsFromPixels(ctx.getImageData(0, 0, w, h).data);
      setSettings(autoEnhanceSettings(stats));
    } catch {
      /* frame not readable yet */
    }
  }, []);

  const snapshot = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    const snapRatio = Math.min(1, 2560 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * snapRatio);
    canvas.height = Math.round(video.videoHeight * snapRatio);
    const gl = VideoEnhancerGL.create(canvas);
    let ok = false;
    if (gl) {
      ok = gl.render(video, settingsRef.current);
    }
    if (!ok) {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.filter = canvasFilter(settingsRef.current);
      ctx.drawImage(video, 0, 0);
    }
    canvas.toBlob((blob) => {
      gl?.dispose();
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(fileName ?? "video").replace(/\.[^.]+$/, "")}-enhanced-frame.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, "image/png");
  }, [fileName]);

  const exportVideo = useCallback(async () => {
    const video = videoRef.current;
    if (!video || exporting || video.videoWidth === 0) return;
    const mimeCandidates = recorderMimeCandidates();
    if (mimeCandidates.length === 0) {
      setError(t.unsupported);
      return;
    }
    setError(null);
    setNotice(null);
    setDownloadUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setExporting(true);
    setProgress(0);
    cancelRef.current = false;
    const wasMuted = video.muted;
    const wasLoop = video.loop;
    const prevTime = video.currentTime;
    let wakeLock: { release: () => Promise<void> } | null = null;
    let gl: VideoEnhancerGL | null = null;
    let stream: MediaStream | null = null;
    try {
      // Keep the screen on: Android throttles/pauses encoding when it sleeps.
      try {
        wakeLock = await (
          navigator as Navigator & {
            wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> };
          }
        ).wakeLock?.request("screen");
      } catch {
        /* optional */
      }
      const isMobile =
        /Android|iPhone|iPad/i.test(navigator.userAgent) ||
        window.matchMedia("(pointer: coarse)").matches;
      const wanted = targetDimensions(video.videoWidth, video.videoHeight, scale);
      const { width, height, capped } = capExportDimensions(wanted.width, wanted.height, isMobile);
      if (capped) setNotice(t.cappedMobile);
      const fps = 30;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      gl = VideoEnhancerGL.create(canvas);
      const ctx2d = gl ? null : canvas.getContext("2d", { willReadFrequently: true });
      if (!gl && !ctx2d) throw new Error("no context");
      if (ctx2d) {
        ctx2d.imageSmoothingEnabled = true;
        ctx2d.imageSmoothingQuality = "high";
      }
      // Draw one frame before capture so the stream starts with real pixels.
      if (gl) gl.render(video, settingsRef.current);
      else if (ctx2d) ctx2d.drawImage(video, 0, 0, width, height);

      stream = canvas.captureStream(fps);
      try {
        const capture = (
          video as HTMLVideoElement & { captureStream?: () => MediaStream }
        ).captureStream?.();
        capture?.getAudioTracks().forEach((track) => stream?.addTrack(track));
      } catch {
        /* audio optional */
      }

      // Try mime types / bitrates until a recorder actually starts.
      // Android Chrome can report a type as supported yet throw on start()
      // (codec string vs. missing audio track, encoder bitrate limits).
      let recorder: MediaRecorder | null = null;
      let mime = mimeCandidates[0]!;
      const bitrates = [
        recommendedBitrate(width, height, fps),
        Math.round(recommendedBitrate(width, height, fps) / 2),
        4_000_000,
      ];
      outer: for (const candidate of mimeCandidates) {
        for (const bps of bitrates) {
          try {
            const rec = new MediaRecorder(stream, {
              mimeType: candidate,
              videoBitsPerSecond: bps,
              audioBitsPerSecond: 128_000,
            });
            rec.start(250);
            recorder = rec;
            mime = candidate;
            break outer;
          } catch {
            /* try next combination */
          }
        }
      }
      if (!recorder) throw new Error("recorder failed to start");
      const chunks: Blob[] = [];
      let recorderError = false;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      const stopped = new Promise<void>((resolve) => {
        recorder!.onstop = () => resolve();
        recorder!.onerror = () => {
          recorderError = true;
          resolve();
        };
      });

      // CRITICAL: preview uses loop; with loop on, `ended` never fires and
      // export would record forever.
      video.loop = false;
      video.muted = true;
      video.pause();
      video.currentTime = 0;
      await new Promise<void>((resolve) => {
        if (video.readyState >= 2 && video.currentTime === 0) {
          resolve();
          return;
        }
        const timer = setTimeout(resolve, 3000); // seeked may not fire at 0
        const onSeeked = () => {
          clearTimeout(timer);
          video.removeEventListener("seeked", onSeeked);
          resolve();
        };
        video.addEventListener("seeked", onSeeked);
      });

      let raf = 0;
      let lastProgressAt = Date.now();
      let lastTime = -1;
      const draw = () => {
        if (gl) {
          gl.render(video, settingsRef.current);
        } else if (ctx2d) {
          ctx2d.filter = canvasFilter(settingsRef.current);
          ctx2d.drawImage(video, 0, 0, width, height);
          if (settingsRef.current.sharpen > 0) {
            const frame = ctx2d.getImageData(0, 0, width, height);
            ctx2d.putImageData(sharpenImageData(frame, settingsRef.current.sharpen), 0, 0);
          }
        }
        if (Number.isFinite(video.duration) && video.duration > 0)
          setProgress(Math.min(100, (video.currentTime / video.duration) * 100));
        if (video.currentTime !== lastTime) {
          lastTime = video.currentTime;
          lastProgressAt = Date.now();
        }
        if (!cancelRef.current) raf = requestAnimationFrame(draw);
      };
      draw();
      await video.play();

      const stalled = await new Promise<boolean>((resolve) => {
        const check = () => {
          if (video.ended || cancelRef.current || recorderError) {
            resolve(false);
            return;
          }
          if (Date.now() - lastProgressAt > 20_000) {
            resolve(true);
            return;
          }
          setTimeout(check, 250);
        };
        check();
      });
      cancelAnimationFrame(raf);
      video.pause();
      if (recorder.state !== "inactive") recorder.stop();
      await stopped;

      if (stalled) {
        setError(t.exportStalled);
      } else if (recorderError || chunks.length === 0) {
        if (!cancelRef.current) setError(t.exportFailed);
        else setNotice(t.exportCancelled);
      } else if (cancelRef.current) {
        setNotice(t.exportCancelled);
      } else {
        const blob = new Blob(chunks, { type: mime.split(";")[0] });
        const base = (fileName ?? "video").replace(/\.[^.]+$/, "");
        setDownloadName(`${base}-enhanced.${extensionForMime(mime)}`);
        setDownloadUrl(URL.createObjectURL(blob));
        setProgress(100);
      }
    } catch {
      setError(t.exportFailed);
    } finally {
      gl?.dispose();
      stream?.getTracks().forEach((track) => track.stop());
      void wakeLock?.release().catch(() => undefined);
      video.loop = wasLoop;
      video.muted = wasMuted;
      try {
        video.currentTime = prevTime;
      } catch {
        /* ignore */
      }
      setExporting(false);
    }
  }, [
    exporting,
    fileName,
    scale,
    t.cappedMobile,
    t.exportCancelled,
    t.exportFailed,
    t.exportStalled,
    t.unsupported,
  ]);

  const filter = cssFilter(settings);
  const target = videoSize ? targetDimensions(videoSize.w, videoSize.h, scale) : null;
  const estMB =
    target && duration > 0
      ? estimateFileSizeMB(recommendedBitrate(target.width, target.height, 30), duration)
      : 0;

  const onSplitPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = ((e.clientX - rect.left) / rect.width) * 100;
    setSplitPos(Math.min(95, Math.max(5, pct)));
  };

  const effectiveCompare = holding ? "before" : compare;
  const sourceLabel = videoSize ? `${videoSize.w}×${videoSize.h}` : "";
  const targetLabel = target ? `${target.width}×${target.height}` : "";
  const shareResult = async () => {
    if (!downloadUrl) return;
    try {
      const blob = await (await fetch(downloadUrl)).blob();
      const file = new File([blob], downloadName, { type: blob.type });
      const nav = navigator as Navigator & {
        canShare?: (d: { files: File[] }) => boolean;
        share?: (d: { files: File[]; title: string }) => Promise<void>;
      };
      if (nav.canShare?.({ files: [file] }) && nav.share) {
        await nav.share({ files: [file], title: downloadName });
        return;
      }
    } catch {
      /* fall through to download */
    }
    const a = document.createElement("a");
    a.href = downloadUrl;
    a.download = downloadName;
    a.click();
  };
  const captureThumb = (video: HTMLVideoElement) => {
    if (thumbUrl || video.videoWidth === 0) return;
    try {
      const c = document.createElement("canvas");
      c.width = 192;
      c.height = Math.max(2, Math.round((video.videoHeight / video.videoWidth) * 192));
      c.getContext("2d")?.drawImage(video, 0, 0, c.width, c.height);
      setThumbUrl(c.toDataURL("image/jpeg", 0.72));
    } catch {
      /* optional */
    }
  };
  const ringR = 34;
  const ringC = 2 * Math.PI * ringR;

  return (
    <div className="ve-editor -mx-4 -mb-24 sm:-mx-6 lg:mx-0 lg:mb-0">
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        className="sr-only"
        aria-label={t.choose}
        onChange={(e) => {
          loadFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {!videoUrl ? (
        <div className="mx-auto max-w-2xl space-y-5 px-4 pb-28 pt-2 sm:px-0 lg:pb-6">
          <PageHeader title={t.title} desc={t.desc} />
          <section
            className={`ve-dropzone ${dragOver ? "ve-dropzone-active" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              loadFile(e.dataTransfer.files?.[0]);
            }}
          >
            <span className="ve-drop-icon">
              <Clapperboard className="h-9 w-9" aria-hidden="true" />
            </span>
            <p className="mt-4 text-base font-bold text-white">{t.drop}</p>
            <p className="mt-1 text-sm text-white/60">MP4 · WebM · MOV</p>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="ve-cta mt-6 min-h-12 px-8 text-base"
            >
              <Upload className="h-5 w-5" aria-hidden="true" /> {t.choose}
            </button>
          </section>
          <section
            className="flex items-start gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-4"
            role="note"
          >
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" aria-hidden="true" />
            <p className="text-sm leading-7 text-white/70">{t.honest}</p>
          </section>
          {error && (
            <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="ve-shell">
          {/* Preview */}
          <div className="ve-preview-wrap">
            <div className="ve-preview-topbar">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="ve-icon-btn"
                aria-label={t.changeVideo}
              >
                <ChevronDown className="h-5 w-5 rotate-90" aria-hidden="true" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-white">{fileName}</p>
                <p className="text-xs text-white/55">
                  {sourceLabel}
                  {targetLabel && targetLabel !== sourceLabel ? ` → ${targetLabel}` : ""}
                </p>
              </div>
              {videoSize && (
                <span className="ve-quality-badge">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  {scale === "original" ? sourceLabel : scale.toUpperCase()}
                </span>
              )}
            </div>

            <div className="ve-stage">
              <div
                className="relative touch-none select-none overflow-hidden"
                style={{ transform: `scale(${zoom})`, transformOrigin: "center center" }}
                onPointerDown={(e) => {
                  if (compare === "split" && !holding) {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    onSplitPointer(e);
                  }
                }}
                onPointerMove={(e) => {
                  if (compare === "split" && !holding && e.buttons > 0) onSplitPointer(e);
                }}
              >
                <video
                  ref={videoRef}
                  src={videoUrl}
                  playsInline
                  loop
                  className="block max-h-[52dvh] w-full lg:max-h-[62vh]"
                  style={glOk === false && effectiveCompare !== "before" ? { filter } : undefined}
                  onError={() => setError(t.codecUnsupported)}
                  onLoadedMetadata={(e) => {
                    setError(null);
                    setDuration(
                      Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0,
                    );
                    setVideoSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight });
                    captureThumb(e.currentTarget);
                  }}
                  onSeeked={(e) => captureThumb(e.currentTarget)}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                />
                {effectiveCompare !== "before" && glOk !== false && (
                  <canvas
                    ref={canvasRef}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                    style={
                      effectiveCompare === "split"
                        ? { clipPath: `inset(0 0 0 ${splitPos}%)` }
                        : undefined
                    }
                  />
                )}
                {effectiveCompare === "split" && (
                  <>
                    <div
                      className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_12px_rgba(0,0,0,.6)]"
                      style={{ left: `${splitPos}%` }}
                      aria-hidden="true"
                    />
                    <span
                      className="pointer-events-none absolute top-1/2 grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/40 bg-black/55 text-white backdrop-blur"
                      style={{ left: `${splitPos}%` }}
                      aria-hidden="true"
                    >
                      <Eye className="h-5 w-5" />
                    </span>
                    <span className="absolute left-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-xs font-bold text-white backdrop-blur">
                      {t.before}
                    </span>
                    <span className="absolute right-3 top-3 rounded-full bg-emerald-400/90 px-2.5 py-1 text-xs font-bold text-emerald-950">
                      {t.after}
                    </span>
                  </>
                )}
                {holding && (
                  <span className="absolute left-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-xs font-bold text-white backdrop-blur">
                    {t.before}
                  </span>
                )}
              </div>
            </div>

            {/* Transport */}
            <div className="ve-transport">
              <button
                type="button"
                className="ve-play-btn"
                aria-label={playing ? t.pause : t.play}
                onClick={() => {
                  const v = videoRef.current;
                  if (!v) return;
                  if (v.paused) void v.play();
                  else v.pause();
                }}
              >
                {playing ? (
                  <Pause className="h-6 w-6" aria-hidden="true" />
                ) : (
                  <Play className="ml-0.5 h-6 w-6" aria-hidden="true" />
                )}
              </button>
              <span className="text-xs font-semibold tabular-nums text-white/80">
                {formatTime(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={Number.isFinite(duration) && duration > 0 ? duration : 0}
                step={0.1}
                value={currentTime}
                aria-label="Seek"
                className="ve-range ve-seek h-11 flex-1 cursor-pointer appearance-none bg-transparent"
                style={{
                  background: `linear-gradient(90deg,#34d399 ${duration > 0 ? (currentTime / duration) * 100 : 0}%,rgba(255,255,255,.18) 0) center/100% 4px no-repeat`,
                }}
                onChange={(e) => {
                  const v = videoRef.current;
                  if (v) v.currentTime = Number(e.target.value);
                }}
              />
              <span className="text-xs tabular-nums text-white/50">{formatTime(duration)}</span>
            </div>

            <div className="ve-compare-row">
              <div className="ve-segmented" role="group" aria-label="Compare">
                {(
                  [
                    ["split", `${t.before} / ${t.after}`],
                    ["before", t.before],
                    ["after", t.after],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={compare === mode}
                    onClick={() => setCompare(mode)}
                    className={compare === mode ? "ve-seg-active" : ""}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="ve-hold-btn"
                aria-pressed={holding}
                onPointerDown={() => setHolding(true)}
                onPointerUp={() => setHolding(false)}
                onPointerLeave={() => setHolding(false)}
                onPointerCancel={() => setHolding(false)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <Eye className="h-4 w-4" aria-hidden="true" /> {t.holdCompare}
              </button>
              <span className="ml-auto hidden items-center gap-1 sm:flex">
                {[1, 1.5, 2].map((z) => (
                  <button
                    key={z}
                    type="button"
                    aria-pressed={zoom === z}
                    onClick={() => setZoom(z)}
                    className={`ve-zoom-btn ${zoom === z ? "ve-zoom-active" : ""}`}
                  >
                    {z}×
                  </button>
                ))}
              </span>
            </div>
            {error && (
              <p
                role="alert"
                className="mx-4 mb-2 rounded-xl bg-red-500/10 p-3 text-sm text-red-300"
              >
                {error}
              </p>
            )}
            {notice && (
              <p
                role="status"
                className="mx-4 mb-2 rounded-xl bg-white/[0.06] p-3 text-sm text-white/75"
              >
                {notice}
              </p>
            )}
          </div>

          {/* Bottom sheet / tool panel */}
          <div className="ve-sheet">
            <div className="ve-sheet-handle" aria-hidden="true" />
            {tab === "preset" && (
              <div className="ve-tab-panel" key="preset">
                <button
                  type="button"
                  onClick={() => {
                    autoEnhance();
                    setActivePreset("auto");
                  }}
                  className="ve-auto-btn"
                >
                  <WandSparkles className="h-5 w-5" aria-hidden="true" /> {t.auto}
                </button>
                <div className="ve-preset-scroll" role="group" aria-label={t.presets}>
                  {PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={activePreset === preset.id}
                      onClick={() => {
                        setSettings(preset.settings);
                        setActivePreset(preset.id);
                      }}
                      className={`ve-preset-chip ${activePreset === preset.id ? "ve-preset-active" : ""}`}
                    >
                      <span className="ve-preset-thumb">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt=""
                            className="h-full w-full object-cover"
                            style={{ filter: cssFilter(preset.settings) }}
                          />
                        ) : (
                          <Film className="h-6 w-6 text-white/50" aria-hidden="true" />
                        )}
                        {activePreset === preset.id && (
                          <span className="ve-preset-check">
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          </span>
                        )}
                      </span>
                      <span className="ve-preset-label">
                        {language === "en" ? preset.labelEn : preset.labelMy}
                      </span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setSettings(DEFAULT_SETTINGS);
                      setActivePreset(null);
                    }}
                    className="ve-preset-chip"
                  >
                    <span className="ve-preset-thumb ve-preset-reset">
                      <RotateCcw className="h-6 w-6" aria-hidden="true" />
                    </span>
                    <span className="ve-preset-label">{t.reset}</span>
                  </button>
                </div>
                <p className="px-1 text-xs text-white/50">
                  {glOk === false ? t.glFallback : t.glNote} · {t.compareHint}
                </p>
              </div>
            )}

            {tab === "adjust" && (
              <div className="ve-tab-panel ve-adjust-grid" key="adjust">
                <Slider
                  label={t.sharpen}
                  value={settings.sharpen}
                  min={0}
                  max={100}
                  onChange={set("sharpen")}
                />
                <Slider
                  label={t.clarity}
                  value={settings.clarity}
                  min={0}
                  max={100}
                  onChange={set("clarity")}
                />
                <Slider
                  label={t.smoothing}
                  value={settings.smoothing}
                  min={0}
                  max={100}
                  onChange={set("smoothing")}
                />
                <Slider
                  label={t.contrast}
                  value={settings.contrast}
                  min={50}
                  max={150}
                  onChange={set("contrast")}
                />
                <Slider
                  label={t.saturation}
                  value={settings.saturation}
                  min={0}
                  max={200}
                  onChange={set("saturation")}
                />
                <Slider
                  label={t.vibrance}
                  value={settings.vibrance}
                  min={0}
                  max={100}
                  onChange={set("vibrance")}
                />
                <Slider
                  label={t.brightness}
                  value={settings.brightness}
                  min={50}
                  max={150}
                  onChange={set("brightness")}
                />
                <Slider
                  label={t.warmth}
                  value={settings.warmth}
                  min={-50}
                  max={50}
                  onChange={set("warmth")}
                />
              </div>
            )}

            {tab === "export" && (
              <div className="ve-tab-panel space-y-4" key="export">
                <div>
                  <p className="mb-2 text-sm font-bold text-white">{t.exportScale}</p>
                  <div className="ve-scale-row" role="group" aria-label={t.exportScale}>
                    {(
                      [
                        ["original", t.original],
                        ["720p", "720p"],
                        ["1080p", "1080p"],
                        ["1440p", "1440p"],
                        ["2160p", "4K"],
                      ] as [ExportScale, string][]
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={scale === value}
                        onClick={() => setScale(value)}
                        className={`ve-scale-chip ${scale === value ? "ve-scale-active" : ""}`}
                      >
                        {label}
                        {value === "1080p" && <span className="ve-scale-tag">TikTok</span>}
                      </button>
                    ))}
                  </div>
                  {target && estMB > 0 && (
                    <p className="mt-2 text-xs text-white/55">
                      {sourceLabel} → {target.width}×{target.height} · {t.sizeEstimate}: ~{estMB} MB
                    </p>
                  )}
                </div>
                {!supported && (
                  <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">
                    {t.unsupported}
                  </p>
                )}
                {exporting ? (
                  <div className="ve-exporting">
                    <div className="relative h-20 w-20 shrink-0">
                      <svg viewBox="0 0 80 80" className="h-20 w-20 -rotate-90">
                        <circle
                          cx="40"
                          cy="40"
                          r={ringR}
                          fill="none"
                          stroke="rgba(255,255,255,.12)"
                          strokeWidth="7"
                        />
                        <circle
                          cx="40"
                          cy="40"
                          r={ringR}
                          fill="none"
                          stroke="#34d399"
                          strokeWidth="7"
                          strokeLinecap="round"
                          strokeDasharray={ringC}
                          strokeDashoffset={ringC - (ringC * Math.min(100, progress)) / 100}
                          className="transition-[stroke-dashoffset] duration-200"
                        />
                      </svg>
                      <span className="absolute inset-0 grid place-items-center text-sm font-extrabold text-white">
                        {Math.round(progress)}%
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-white">{t.exporting}</p>
                      <button
                        type="button"
                        onClick={() => {
                          cancelRef.current = true;
                        }}
                        className="ve-cancel-btn mt-3"
                      >
                        <X className="h-4 w-4" aria-hidden="true" /> {t.cancel}
                      </button>
                    </div>
                  </div>
                ) : downloadUrl ? (
                  <div className="ve-success">
                    <CheckCircle2
                      className="h-9 w-9 shrink-0 text-emerald-300"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-white">
                        {t.ready} · {t.qualityUp}
                      </p>
                      <p className="truncate text-xs text-white/60">{downloadName}</p>
                    </div>
                    <a href={downloadUrl} download={downloadName} className="ve-cta min-h-11 px-4">
                      <Download className="h-4 w-4" aria-hidden="true" /> {t.download}
                    </a>
                    <button
                      type="button"
                      onClick={() => void shareResult()}
                      className="ve-ghost-btn min-h-11 px-4"
                    >
                      <Share2 className="h-4 w-4" aria-hidden="true" /> {t.share}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!supported}
                    onClick={() => void exportVideo()}
                    className="ve-cta ve-cta-big w-full disabled:opacity-50"
                  >
                    <Sparkles className="h-5 w-5" aria-hidden="true" /> {t.enhance} · {t.exportBtn}
                  </button>
                )}
                <button
                  type="button"
                  onClick={snapshot}
                  className="ve-ghost-btn min-h-11 w-full px-4"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" /> {t.snapshot}
                </button>
                <p className="text-xs leading-6 text-white/50">{t.audioNote}</p>
                <p className="text-xs leading-6 text-white/50">{t.honest}</p>
              </div>
            )}

            <nav className="ve-tabbar" aria-label={t.presets}>
              {(
                [
                  ["preset", WandSparkles, t.tabPreset],
                  ["adjust", SlidersHorizontal, t.tabAdjust],
                  ["export", Download, t.tabExport],
                ] as const
              ).map(([id, Icon, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={tab === id}
                  onClick={() => setTab(id)}
                  className={`ve-tab ${tab === id ? "ve-tab-active" : ""}`}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
          </div>
        </div>
      )}
    </div>
  );
}
