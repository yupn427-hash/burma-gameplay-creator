import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Download,
  Film,
  Info,
  Pause,
  Play,
  Sparkles,
  Upload,
  WandSparkles,
  X,
} from "lucide-react";
import { PageHeader, seo, useUiLanguage } from "@/components/app/ui";
import {
  autoEnhanceSettings,
  canvasFilter,
  cssFilter,
  DEFAULT_SETTINGS,
  estimateFileSizeMB,
  extensionForMime,
  frameStatsFromPixels,
  normalizeSettings,
  pickRecorderMimeType,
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
  },
} as const;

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
  return (
    <label className="block">
      <span className="flex items-center justify-between text-sm font-medium">
        <span>{label}</span>
        <span className="text-xs text-muted-foreground">{value}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 h-11 w-full accent-primary"
        aria-label={label}
      />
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
  const supported = typeof window !== "undefined" && pickRecorderMimeType() !== null;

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

  useEffect(
    () => () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
      glRef.current?.dispose();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    [],
  );

  // Preview render loop: draw enhanced frame to canvas overlay.
  useEffect(() => {
    if (!videoUrl) return;
    let raf = 0;
    const loop = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.videoWidth > 0) {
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
          gl.render(video, settingsRef.current);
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
      if (!file.type.startsWith("video/")) {
        setError(t.invalidFile);
        return;
      }
      setError(null);
      setNotice(null);
      setDownloadUrl(null);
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
    ctx.drawImage(video, 0, 0, w, h);
    const stats = frameStatsFromPixels(ctx.getImageData(0, 0, w, h).data);
    setSettings(autoEnhanceSettings(stats));
  }, []);

  const snapshot = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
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
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(fileName ?? "video").replace(/\.[^.]+$/, "")}-enhanced-frame.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, "image/png");
    gl?.dispose();
  }, [fileName]);

  const exportVideo = useCallback(async () => {
    const video = videoRef.current;
    if (!video || exporting) return;
    const mime = pickRecorderMimeType();
    if (!mime) {
      setError(t.unsupported);
      return;
    }
    setError(null);
    setNotice(null);
    setDownloadUrl(null);
    setExporting(true);
    setProgress(0);
    cancelRef.current = false;
    const wasMuted = video.muted;
    const prevTime = video.currentTime;
    try {
      const { width, height } = targetDimensions(video.videoWidth, video.videoHeight, scale);
      const fps = 30;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const gl = VideoEnhancerGL.create(canvas);
      const ctx2d = gl ? null : canvas.getContext("2d", { willReadFrequently: true });
      if (!gl && !ctx2d) throw new Error("no context");
      if (ctx2d) {
        ctx2d.imageSmoothingEnabled = true;
        ctx2d.imageSmoothingQuality = "high";
      }

      const stream = canvas.captureStream(fps);
      try {
        const capture = (
          video as HTMLVideoElement & { captureStream?: () => MediaStream }
        ).captureStream?.();
        capture?.getAudioTracks().forEach((track) => stream.addTrack(track));
      } catch {
        /* audio optional */
      }

      const recorder = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: recommendedBitrate(width, height, fps),
        audioBitsPerSecond: 192_000,
      });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });

      video.muted = true;
      video.currentTime = 0;
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener("seeked", onSeeked);
          resolve();
        };
        video.addEventListener("seeked", onSeeked);
      });

      let raf = 0;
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
        if (video.duration > 0)
          setProgress(Math.min(100, (video.currentTime / video.duration) * 100));
        if (!video.ended && !video.paused && !cancelRef.current) raf = requestAnimationFrame(draw);
      };

      recorder.start(250);
      await video.play();
      draw();
      await new Promise<void>((resolve) => {
        const check = () => {
          if (video.ended || cancelRef.current) {
            resolve();
            return;
          }
          setTimeout(check, 200);
        };
        check();
      });
      cancelAnimationFrame(raf);
      video.pause();
      recorder.stop();
      await stopped;
      gl?.dispose();

      if (cancelRef.current) {
        setNotice(t.exportCancelled);
      } else {
        const blob = new Blob(chunks, { type: mime });
        const base = (fileName ?? "video").replace(/\.[^.]+$/, "");
        setDownloadName(`${base}-enhanced.${extensionForMime(mime)}`);
        setDownloadUrl(URL.createObjectURL(blob));
        setProgress(100);
      }
    } catch {
      setError(t.exportFailed);
    } finally {
      video.muted = wasMuted;
      video.currentTime = prevTime;
      setExporting(false);
    }
  }, [exporting, fileName, scale, t.exportCancelled, t.exportFailed, t.unsupported]);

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

  return (
    <div className="space-y-5">
      <PageHeader title={t.title} desc={t.desc} />
      <section className="panel flex items-start gap-2" role="note">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <p className="text-sm leading-7 text-muted-foreground">{t.honest}</p>
      </section>

      <section
        className={`panel border-dashed text-center ${dragOver ? "border-primary" : ""}`}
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
        <Film className="mx-auto h-8 w-8 text-primary" aria-hidden="true" />
        <p className="mt-2 text-sm text-muted-foreground">
          {fileName ?? t.drop}
          {videoSize ? ` · ${videoSize.w}×${videoSize.h}` : ""}
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="video/*"
          className="sr-only"
          aria-label={t.choose}
          onChange={(e) => loadFile(e.target.files?.[0])}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="btn btn-primary mt-3 min-h-11 px-5"
        >
          <Upload className="h-4 w-4" aria-hidden="true" /> {t.choose}
        </button>
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="mt-3 text-sm text-muted-foreground">
            {notice}
          </p>
        )}
      </section>

      {videoUrl && (
        <>
          <section className="panel space-y-3">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Compare">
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
                  className={`btn min-h-11 px-4 ${compare === mode ? "btn-primary" : "btn-ghost"}`}
                >
                  {label}
                </button>
              ))}
              <span className="ml-auto flex items-center gap-1 text-sm">
                {t.zoom}
                {[1, 1.5, 2].map((z) => (
                  <button
                    key={z}
                    type="button"
                    aria-pressed={zoom === z}
                    onClick={() => setZoom(z)}
                    className={`btn min-h-11 px-3 ${zoom === z ? "btn-primary" : "btn-ghost"}`}
                  >
                    {z}×
                  </button>
                ))}
              </span>
            </div>
            {compare === "split" && (
              <p className="text-xs text-muted-foreground">{t.compareHint}</p>
            )}
            <div className="mx-auto w-full max-w-2xl overflow-auto rounded-xl bg-black">
              <div
                className="relative touch-none select-none"
                style={{ transform: `scale(${zoom})`, transformOrigin: "center top" }}
                onPointerDown={(e) => {
                  if (compare === "split") {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    onSplitPointer(e);
                  }
                }}
                onPointerMove={(e) => {
                  if (compare === "split" && e.buttons > 0) onSplitPointer(e);
                }}
              >
                <video
                  ref={videoRef}
                  src={videoUrl}
                  playsInline
                  loop
                  className="block max-h-[70vh] w-full"
                  style={glOk === false && compare !== "before" ? { filter } : undefined}
                  onLoadedMetadata={(e) => {
                    setDuration(e.currentTarget.duration || 0);
                    setVideoSize({ w: e.currentTarget.videoWidth, h: e.currentTarget.videoHeight });
                  }}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                />
                {compare !== "before" && glOk !== false && (
                  <canvas
                    ref={canvasRef}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                    style={
                      compare === "split" ? { clipPath: `inset(0 0 0 ${splitPos}%)` } : undefined
                    }
                  />
                )}
                {compare === "split" && (
                  <>
                    <div
                      className="pointer-events-none absolute inset-y-0 w-0.5 bg-white/90"
                      style={{ left: `${splitPos}%` }}
                      aria-hidden="true"
                    />
                    <span className="absolute left-2 top-2 rounded bg-black/60 px-2 py-1 text-xs font-semibold text-white">
                      {t.before}
                    </span>
                    <span className="absolute right-2 top-2 rounded bg-black/60 px-2 py-1 text-xs font-semibold text-white">
                      {t.after}
                    </span>
                  </>
                )}
              </div>
            </div>
            <div className="mx-auto flex w-full max-w-2xl items-center gap-2">
              <button
                type="button"
                className="btn btn-ghost min-h-11 min-w-11 px-3"
                aria-label={playing ? t.pause : t.play}
                onClick={() => {
                  const v = videoRef.current;
                  if (!v) return;
                  if (v.paused) void v.play();
                  else v.pause();
                }}
              >
                {playing ? (
                  <Pause className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Play className="h-5 w-5" aria-hidden="true" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={duration || 0}
                step={0.1}
                value={currentTime}
                aria-label="Seek"
                className="h-11 flex-1 accent-primary"
                onChange={(e) => {
                  const v = videoRef.current;
                  if (v) v.currentTime = Number(e.target.value);
                }}
              />
              <span className="text-xs text-muted-foreground">
                {currentTime.toFixed(1)} / {duration.toFixed(1)}s
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {glOk === false ? t.glFallback : t.glNote}
            </p>
          </section>

          <section className="panel space-y-4">
            <h2 className="flex items-center gap-2 font-semibold">
              <WandSparkles className="h-5 w-5 text-primary" aria-hidden="true" /> {t.presets}
            </h2>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={autoEnhance} className="btn btn-primary min-h-11 px-4">
                <Sparkles className="h-4 w-4" aria-hidden="true" /> {t.auto}
              </button>
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSettings(preset.settings)}
                  className="btn btn-ghost min-h-11 px-4"
                >
                  {language === "en" ? preset.labelEn : preset.labelMy}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSettings(DEFAULT_SETTINGS)}
                className="btn btn-ghost min-h-11 px-4"
              >
                {t.reset}
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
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
          </section>

          <section className="panel space-y-3">
            <label className="block text-sm font-medium">
              {t.exportScale}
              <select
                value={scale}
                onChange={(e) => setScale(e.target.value as ExportScale)}
                className="mt-1 block min-h-11 w-full rounded-lg border border-border bg-background px-3 sm:w-64"
              >
                <option value="original">{t.original}</option>
                <option value="720p">720p</option>
                <option value="1080p">1080p (TikTok အတွက် အကြံပြုသည်)</option>
                <option value="1440p">1440p</option>
                <option value="2160p">2160p (4K)</option>
              </select>
            </label>
            {target && estMB > 0 && (
              <p className="text-xs text-muted-foreground">
                {target.width}×{target.height} · {t.sizeEstimate}: ~{estMB} MB
              </p>
            )}
            {!supported && (
              <p role="alert" className="text-sm text-destructive">
                {t.unsupported}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={exporting || !supported}
                onClick={() => void exportVideo()}
                className="btn btn-primary min-h-11 px-5 disabled:opacity-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" /> {t.exportBtn}
              </button>
              <button type="button" onClick={snapshot} className="btn btn-ghost min-h-11 px-4">
                <Camera className="h-4 w-4" aria-hidden="true" /> {t.snapshot}
              </button>
              {exporting && (
                <button
                  type="button"
                  onClick={() => {
                    cancelRef.current = true;
                  }}
                  className="btn btn-ghost min-h-11 px-4"
                >
                  <X className="h-4 w-4" aria-hidden="true" /> {t.cancel}
                </button>
              )}
            </div>
            {exporting && (
              <div>
                <p className="text-sm text-muted-foreground">{t.exporting}</p>
                <div
                  className="mt-2 h-3 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuenow={Math.round(progress)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{Math.round(progress)}%</p>
              </div>
            )}
            {downloadUrl && !exporting && (
              <a
                href={downloadUrl}
                download={downloadName}
                className="btn btn-primary inline-flex min-h-11 items-center px-5"
              >
                <Download className="h-4 w-4" aria-hidden="true" /> {t.download}: {downloadName}
              </a>
            )}
            <p className="text-xs leading-6 text-muted-foreground">{t.audioNote}</p>
          </section>
        </>
      )}
    </div>
  );
}
