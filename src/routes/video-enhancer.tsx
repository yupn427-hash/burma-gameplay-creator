import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Film, Info, Upload, WandSparkles } from "lucide-react";
import { PageHeader, seo, useUiLanguage } from "@/components/app/ui";
import {
  canvasFilter,
  cssFilter,
  DEFAULT_SETTINGS,
  extensionForMime,
  pickRecorderMimeType,
  PRESETS,
  sharpenImageData,
  targetDimensions,
  type EnhanceSettings,
  type ExportScale,
} from "@/lib/video-enhancer";

export const Route = createFileRoute("/video-enhancer")({
  head: () =>
    seo(
      "Video Quality Enhancer — ဗီဒီယို Quality တင်ရန်",
      "Enhance video sharpness, color and export upscaled video in your browser.",
    ),
  component: VideoEnhancerPage,
});

const copy = {
  my: {
    title: "Video Quality Enhancer",
    desc: "ဗီဒီယိုကို ကြည်လင်တောက်ပအောင် ပြင်ပြီး resolution မြှင့်၍ export ထုတ်နိုင်ပါသည်။ အားလုံး browser ထဲမှာပဲ လုပ်ဆောင်ပြီး server သို့ upload မလုပ်ပါ။",
    honest:
      "ရှင်းလင်းချက်: ဒီ tool က filter၊ sharpening နဲ့ upscale export ဖြင့် quality ကို မြှင့်ပေးတာပါ။ AI magic မဟုတ်ပါ — မူရင်း video မှာ ပျောက်နေတဲ့ detail အသေးစိတ်တွေကို ပြန်ဖန်တီးပေးနိုင်မှာ မဟုတ်ပါ။",
    drop: "Video file ကို ဒီနေရာသို့ ဆွဲချပါ သို့မဟုတ် ရွေးပါ",
    choose: "Video ရွေးရန်",
    before: "မူရင်း",
    after: "ပြင်ပြီး",
    presets: "Preset များ",
    sharpen: "ကြည်လင်မှု (Sharpen)",
    contrast: "Contrast",
    saturation: "အရောင်တောက် (Saturation)",
    brightness: "အလင်း (Brightness)",
    smoothing: "Noise လျှော့ချမှု (Smoothing)",
    exportScale: "Export resolution",
    original: "မူရင်းအတိုင်း",
    exportBtn: "Enhanced Video Export ထုတ်ရန်",
    exporting: "Export ထုတ်နေသည်… video အရှည်အတိုင်း အချိန်ယူပါမည်။ ဒီ page ကို မပိတ်ပါနှင့်။",
    download: "Download ရယူရန်",
    unsupported:
      "ဒီ browser မှာ video export (MediaRecorder) မရပါ။ Chrome သို့မဟုတ် Edge အသစ်ဖြင့် စမ်းကြည့်ပါ။ Preview ကိုတော့ ဆက်ကြည့်နိုင်ပါသည်။",
    invalidFile: "Video file မဟုတ်ပါ။ MP4/WebM/MOV video ရွေးပေးပါ။",
    exportFailed: "Export မအောင်မြင်ပါ။ Video တိုတိုဖြင့် ပြန်စမ်းကြည့်ပါ။",
    audioNote:
      "မှတ်ချက်: Export တွင် မူရင်း audio ကို ထည့်သွင်းရန် ကြိုးစားပါမည်။ Browser အချို့တွင် audio မပါနိုင်ပါ။",
    reset: "Reset",
  },
  en: {
    title: "Video Quality Enhancer",
    desc: "Sharpen and brighten your video, then export it upscaled. Everything runs in your browser — nothing is uploaded to a server.",
    honest:
      "Honest note: this tool enhances quality with filters, sharpening and upscale export. It is not magic AI — detail that is missing from the original video cannot be recreated.",
    drop: "Drag & drop a video file here, or choose one",
    choose: "Choose video",
    before: "Original",
    after: "Enhanced",
    presets: "Presets",
    sharpen: "Sharpen",
    contrast: "Contrast",
    saturation: "Saturation",
    brightness: "Brightness",
    smoothing: "Smoothing (denoise)",
    exportScale: "Export resolution",
    original: "Original size",
    exportBtn: "Export enhanced video",
    exporting: "Exporting… this takes as long as the video. Please keep this page open.",
    download: "Download",
    unsupported:
      "Video export (MediaRecorder) is not available in this browser. Try a recent Chrome or Edge. You can still use the preview.",
    invalidFile: "That is not a video file. Please choose an MP4/WebM/MOV video.",
    exportFailed: "Export failed. Please try again with a shorter video.",
    audioNote:
      "Note: export tries to include the original audio; some browsers may export without audio.",
    reset: "Reset",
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
  const [scale, setScale] = useState<ExportScale>("1080p");
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [downloadName, setDownloadName] = useState("enhanced-video.webm");
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const supported = typeof window !== "undefined" && pickRecorderMimeType() !== null;

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadFile = useCallback(
    (file: File | null | undefined) => {
      if (!file) return;
      if (!file.type.startsWith("video/")) {
        setError(t.invalidFile);
        return;
      }
      setError(null);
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

  const exportVideo = useCallback(async () => {
    const video = videoRef.current;
    if (!video || exporting) return;
    const mime = pickRecorderMimeType();
    if (!mime) {
      setError(t.unsupported);
      return;
    }
    setError(null);
    setDownloadUrl(null);
    setExporting(true);
    setProgress(0);
    try {
      const { width, height } = targetDimensions(video.videoWidth, video.videoHeight, scale);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { willReadFrequently: settings.sharpen > 0 });
      if (!ctx) throw new Error("no 2d context");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      const stream = canvas.captureStream(30);
      // Try to carry original audio through.
      try {
        const capture = (
          video as HTMLVideoElement & { captureStream?: () => MediaStream }
        ).captureStream?.();
        capture?.getAudioTracks().forEach((track) => stream.addTrack(track));
      } catch {
        // audio optional
      }

      const recorder = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: 12_000_000,
      });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      const stopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });

      const wasMuted = video.muted;
      const prevTime = video.currentTime;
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
        ctx.filter = canvasFilter(settings);
        ctx.drawImage(video, 0, 0, width, height);
        if (settings.smoothing > 0) {
          ctx.save();
          ctx.globalAlpha = Math.min(0.5, settings.smoothing / 200);
          ctx.filter = `blur(${Math.max(1, width / 480)}px)`;
          ctx.drawImage(canvas, 0, 0);
          ctx.restore();
        }
        if (settings.sharpen > 0) {
          const frame = ctx.getImageData(0, 0, width, height);
          ctx.putImageData(sharpenImageData(frame, settings.sharpen), 0, 0);
        }
        if (video.duration > 0)
          setProgress(Math.min(100, (video.currentTime / video.duration) * 100));
        if (!video.ended && !video.paused) raf = requestAnimationFrame(draw);
      };

      recorder.start(250);
      await video.play();
      draw();
      await new Promise<void>((resolve) => {
        const onEnded = () => {
          video.removeEventListener("ended", onEnded);
          resolve();
        };
        video.addEventListener("ended", onEnded);
      });
      cancelAnimationFrame(raf);
      recorder.stop();
      await stopped;

      const blob = new Blob(chunks, { type: mime });
      const url = URL.createObjectURL(blob);
      const base = (fileName ?? "video").replace(/\.[^.]+$/, "");
      setDownloadName(`${base}-enhanced.${extensionForMime(mime)}`);
      setDownloadUrl(url);
      setProgress(100);
      video.muted = wasMuted;
      video.currentTime = prevTime;
    } catch {
      setError(t.exportFailed);
    } finally {
      setExporting(false);
    }
  }, [exporting, fileName, scale, settings, t.exportFailed, t.unsupported]);

  const filter = cssFilter(settings);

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
        <p className="mt-2 text-sm text-muted-foreground">{fileName ?? t.drop}</p>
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
      </section>

      {videoUrl && (
        <>
          <section className="panel space-y-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Compare">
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
            </div>
            <div className="relative mx-auto w-full max-w-2xl overflow-hidden rounded-xl bg-black">
              <video
                ref={videoRef}
                src={videoUrl}
                controls
                playsInline
                className="block max-h-[70vh] w-full"
                style={
                  compare === "after"
                    ? { filter }
                    : compare === "split"
                      ? { clipPath: "inset(0 0 0 50%)", filter }
                      : undefined
                }
              />
              {compare === "split" && (
                <>
                  <video
                    src={videoUrl}
                    muted
                    playsInline
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                    style={{ clipPath: "inset(0 50% 0 0)" }}
                    ref={(el) => {
                      // Keep the original half in sync with the main player.
                      const main = videoRef.current;
                      if (!el || !main) return;
                      const sync = () => {
                        if (Math.abs(el.currentTime - main.currentTime) > 0.15) {
                          el.currentTime = main.currentTime;
                        }
                        if (main.paused && !el.paused) el.pause();
                        if (!main.paused && el.paused) void el.play().catch(() => undefined);
                      };
                      main.addEventListener("timeupdate", sync);
                      main.addEventListener("play", sync);
                      main.addEventListener("pause", sync);
                    }}
                  />
                  <div
                    className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 bg-white/80"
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
          </section>

          <section className="panel space-y-4">
            <h2 className="flex items-center gap-2 font-semibold">
              <WandSparkles className="h-5 w-5 text-primary" aria-hidden="true" /> {t.presets}
            </h2>
            <div className="flex flex-wrap gap-2">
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
                label={t.brightness}
                value={settings.brightness}
                min={50}
                max={150}
                onChange={set("brightness")}
              />
              <Slider
                label={t.smoothing}
                value={settings.smoothing}
                min={0}
                max={100}
                onChange={set("smoothing")}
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
              </select>
            </label>
            {!supported && (
              <p role="alert" className="text-sm text-destructive">
                {t.unsupported}
              </p>
            )}
            <button
              type="button"
              disabled={exporting || !supported}
              onClick={() => void exportVideo()}
              className="btn btn-primary min-h-11 px-5 disabled:opacity-50"
            >
              <Download className="h-4 w-4" aria-hidden="true" /> {t.exportBtn}
            </button>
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
