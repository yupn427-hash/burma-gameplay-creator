import { useEffect, useMemo, useRef, useState } from "react";
import { loadLocalVideoProject, saveLocalVideoProject, type LocalVideoProjectRecord } from "@/lib/local-video-project-storage";
import { AudioLines, ArrowLeft, ArrowRight, Clapperboard, FilePlus2, Music2, Pause, Play, Scissors, Trash2, Type, Video } from "lucide-react";
import {
  getTimelineDuration,
  getTimelineClipStart,
  getTimelineClipAtTime,
  moveTimelineClip,
  removeTimelineClip,
  splitTimelineClip,
  trimTimelineClip,
  type TimelineClip,
} from "@/lib/local-video-timeline";

type LocalClip = TimelineClip;
type LocalSource = { url: string };
type LocalAudio = { id: string; file: File; url: string };

function makeId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "clip-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
}

function formatTime(value: number) {
  const safe = Math.max(0, Number.isFinite(value) ? value : 0);
  const minutes = Math.floor(safe / 60);
  const seconds = Math.floor(safe % 60);
  return minutes + ":" + String(seconds).padStart(2, "0");
}

export function LocalVideoEditor({ en }: { en: boolean }) {
  const [clips, setClips] = useState<LocalClip[]>([]);
  const [sources, setSources] = useState<Record<string, LocalSource>>({});
  const [sourceFiles, setSourceFiles] = useState<Record<string, File>>({});
  const [projectReady, setProjectReady] = useState(false);
  const [restoreError, setRestoreError] = useState("");
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [saveMessage, setSaveMessage] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [audioTracks, setAudioTracks] = useState<LocalAudio[]>([]);
  const [activeAudioId, setActiveAudioId] = useState("");
  const [overlayText, setOverlayText] = useState("");
  const [playhead, setPlayhead] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [message, setMessage] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const sourceUrlsRef = useRef<string[]>([]);
  const audioUrlsRef = useRef<string[]>([]);
  const isPlayingRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const selectedClip = clips.find((clip) => clip.id === selectedId) ?? clips[0];
  const selectedSource = selectedClip ? sources[selectedClip.sourceKey] : undefined;
  const totalDuration = useMemo(() => getTimelineDuration(clips), [clips]);
  const selectedAudio = audioTracks.find((track) => track.id === activeAudioId);

  useEffect(() => {
    let cancelled = false;
    setRestoreError("");
    void loadLocalVideoProject().then((saved) => {
      if (cancelled) return;
      if (saved) {
        const restoredSources: Record<string, LocalSource> = {};
        const restoredFiles: Record<string, File> = {};
        Object.entries(saved.videoFiles).forEach(([key, file]) => {
          restoredSources[key] = { url: URL.createObjectURL(file) };
          restoredFiles[key] = file;
          sourceUrlsRef.current.push(restoredSources[key].url);
        });
        const restoredAudio = saved.audioTracks.map((track) => {
          const url = URL.createObjectURL(track.file);
          audioUrlsRef.current.push(url);
          return { ...track, url };
        });
        setSources(restoredSources);
        setSourceFiles(restoredFiles);
        setClips(saved.clips);
        setAudioTracks(restoredAudio);
        setActiveAudioId(saved.activeAudioId);
        setOverlayText(saved.overlayText);
        setSelectedId(saved.clips[0]?.id ?? "");
        setSaveMessage("Project restored from this browser.");
      }
      setProjectReady(true);
    }).catch(() => {
      if (!cancelled) setRestoreError("Local project restore failed. Editing and auto-save are paused to protect the saved project.");
    });
    return () => { cancelled = true; };
  }, [restoreAttempt]);

  useEffect(() => {
    if (!projectReady) return;
    const timer = window.setTimeout(() => {
      const record: LocalVideoProjectRecord = {
        id: "active",
        clips,
        videoFiles: Object.fromEntries([...new Set(clips.map((clip) => clip.sourceKey))].filter((key) => sourceFiles[key]).map((key) => [key, sourceFiles[key]])),
        audioTracks: audioTracks.map(({ id, file }) => ({ id, file })),
        activeAudioId,
        overlayText,
        updatedAt: Date.now(),
      };
      void saveLocalVideoProject(record).then(() => setSaveMessage("Project saved on this device.")).catch(() => {
        setSaveMessage("Auto-save failed. Browser storage may be full; remove large files or export your work.");
      });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [projectReady, clips, sourceFiles, audioTracks, activeAudioId, overlayText]);

  useEffect(() => () => {
    sourceUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    audioUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !selectedClip || !selectedSource) return;
    video.pause();
    setPreviewPlaying(false);
    if (video.src !== selectedSource.url) video.src = selectedSource.url;
    const seek = () => {
      const requestedTime = pendingSeekRef.current ?? selectedClip.start;
      pendingSeekRef.current = null;
      video.currentTime = Math.min(requestedTime, Math.max(0, video.duration - 0.05));
      setPlayhead(getTimelineClipStart(clips, selectedClip.id) + Math.max(0, requestedTime - selectedClip.start));
      if (isPlayingRef.current) {
        void video.play().then(() => setPreviewPlaying(true)).catch(() => {
          isPlayingRef.current = false;
          setPreviewPlaying(false);
        });
      }
    };
    if (video.readyState >= 1) seek();
    else video.addEventListener("loadedmetadata", seek, { once: true });
  }, [selectedId, selectedSource?.url, selectedClip?.start]);

  const addVideos = (list: FileList | null) => {
    if (!list?.length) return;
    const additions: LocalClip[] = [];
    const nextSources: Record<string, LocalSource> = {};
    const nextFiles: Record<string, File> = {};
    Array.from(list).forEach((file) => {
      if (!file.type.startsWith("video/")) return;
      if (file.size > 1024 * 1024 * 1024) {
        setMessage((en ? "Skipped file over 1 GB: " : "1GB ကျော်သောဖိုင်ကို ကျော်သွားသည်: ") + file.name);
        return;
      }
      const sourceKey = makeId();
      const url = URL.createObjectURL(file);
      sourceUrlsRef.current.push(url);
      nextSources[sourceKey] = { url };
      nextFiles[sourceKey] = file;
      additions.push({ id: makeId(), name: file.name, sourceKey, start: 0, end: 0, sourceDuration: 0 });
    });
    if (!additions.length) return;
    setSources((current) => ({ ...current, ...nextSources }));
    setSourceFiles((current) => ({ ...current, ...nextFiles }));
    if (!clips.length) setSelectedId(additions[0].id);
    setClips((current) => [...current, ...additions]);
    setMessage(en ? "Videos added locally. Nothing was uploaded." : "Video များကို ဖုန်း Browser ထဲတွင်သာ ထည့်ပြီးပါပြီ။ Server သို့ Upload မလုပ်ထားပါ။");
  };

  const addAudio = (file: File | undefined) => {
    if (!file || !file.type.startsWith("audio/")) return;
    const track = { id: makeId(), file, url: URL.createObjectURL(file) };
    audioUrlsRef.current.push(track.url);
    setAudioTracks((current) => [...current, track]);
    setActiveAudioId(track.id);
  };

  const updateDuration = (clipId: string, duration: number) => {
    if (!Number.isFinite(duration) || duration <= 0) return;
    setClips((current) => current.map((clip) => clip.id === clipId && clip.sourceDuration === 0
      ? { ...clip, sourceDuration: duration, end: duration }
      : clip));
  };

  const updateTrim = (field: "start" | "end", value: number) => {
    if (!selectedClip) return;
    try {
      const start = field === "start" ? value : selectedClip.start;
      const end = field === "end" ? value : selectedClip.end;
      setClips((current) => current.map((clip) => clip.id === selectedClip.id ? trimTimelineClip(clip, start, end) : clip));
      if (field === "start" && videoRef.current) videoRef.current.currentTime = value;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Invalid clip range.");
    }
  };

  const splitAtPlayhead = () => {
    if (!selectedClip) return;
    try {
      const localPlayhead = selectedClip.start + Math.max(0, playhead - getTimelineClipStart(clips, selectedClip.id));
      const [first, second] = splitTimelineClip(selectedClip, localPlayhead, makeId());
      setClips((current) => current.flatMap((clip) => clip.id === selectedClip.id ? [first, second] : [clip]));
      setSelectedId(second.id);
      setMessage(en ? "Clip split at the playhead." : "Playhead နေရာမှာ Clip ကို ခွဲပြီးပါပြီ။");
    } catch {
      setMessage(en ? "Move the playhead inside the selected clip before splitting." : "Split မလုပ်ခင် Playhead ကို ရွေးထားတဲ့ Clip အတွင်း ရွှေ့ပါ။");
    }
  };

  const removeSelected = () => {
    if (!selectedClip) return;
    const next = removeTimelineClip(clips, selectedClip.id);
    const retainedSourceKeys = new Set(next.map((clip) => clip.sourceKey));
    Object.entries(sources).forEach(([key, source]) => {
      if (!retainedSourceKeys.has(key)) URL.revokeObjectURL(source.url);
    });
    setSources((current) => Object.fromEntries(Object.entries(current).filter(([key]) => retainedSourceKeys.has(key))));
    setSourceFiles((current) => Object.fromEntries(Object.entries(current).filter(([key]) => retainedSourceKeys.has(key))));
    setClips(next);
    setSelectedId(next[0]?.id ?? "");
    isPlayingRef.current = false;
    setPreviewPlaying(false);
    videoRef.current?.pause();
    audioRef.current?.pause();
  };

  const advanceToNextClip = () => {
    const currentIndex = clips.findIndex((clip) => clip.id === selectedClip?.id);
    const nextClip = clips[currentIndex + 1];
    if (nextClip) {
      setPlayhead(getTimelineClipStart(clips, nextClip.id));
      setSelectedId(nextClip.id);
    } else {
      isPlayingRef.current = false;
      setPreviewPlaying(false);
      audioRef.current?.pause();
    }
  };

  const togglePreview = async () => {
    const video = videoRef.current;
    if (!video || !selectedClip) return;
    if (video.paused) {
      if (video.currentTime < selectedClip.start || video.currentTime >= selectedClip.end) video.currentTime = selectedClip.start;
      isPlayingRef.current = true;
      try {
        await video.play();
        if (audioRef.current) await audioRef.current.play().catch(() => undefined);
        setPreviewPlaying(true);
      } catch {
        isPlayingRef.current = false;
        setPreviewPlaying(false);
        setMessage(en ? "Browser could not start playback. Tap Play again." : "Browser မှာ Playback မစနိုင်ပါ။ Play ကို ထပ်နှိပ်ပါ။");
      }
    } else {
      isPlayingRef.current = false;
      video.pause();
      audioRef.current?.pause();
      setPreviewPlaying(false);
    }
  };

  return (
    <section className="panel space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary"><Clapperboard className="h-5 w-5"/></span>
          <div><h2 className="font-bold">{en ? "Local Video Editor" : "Local Video Editor · CapCut ပုံစံ"}</h2><p className="text-xs text-muted-foreground">{en ? "Multi-clip timeline · edit on your phone · no video upload" : "Video Clip အများကြီးကို Timeline မှာ Edit လုပ်ပါ · Server Upload မလိုပါ"}</p></div>
        </div>
        <span className="rounded-full border border-emerald-500/30 px-3 py-1 text-xs text-emerald-600">LOCAL ONLY</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-[1fr_1fr]">
        <label className="flex min-h-20 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-secondary/30 p-4 text-sm font-semibold">
          <FilePlus2 className="h-5 w-5 text-primary"/>{en ? "Add video clips" : "Video Clip များ ထည့်မည်"}
          <input className="sr-only" type="file" accept="video/*" multiple disabled={!projectReady} onChange={(event) => { addVideos(event.target.files); event.currentTarget.value = ""; }}/>
        </label>
        <label className="flex min-h-20 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-secondary/30 p-4 text-sm font-semibold">
          <Music2 className="h-5 w-5 text-primary"/>{en ? "Add music / audio" : "Music / Audio ထည့်မည်"}
          <input className="sr-only" type="file" accept="audio/*" multiple disabled={!projectReady} onChange={(event) => { Array.from(event.target.files ?? []).forEach(addAudio); event.currentTarget.value = ""; }}/>
        </label>
      </div>

      {(!projectReady || restoreError || message || saveMessage) && <div role="status" className="rounded-lg border border-border bg-secondary/30 p-3 text-xs">{restoreError ? <div className="flex flex-wrap items-center justify-between gap-2"><span>{restoreError}</span><button type="button" onClick={() => setRestoreAttempt((attempt) => attempt + 1)} className="rounded-md border border-border px-3 py-2 font-semibold">{en ? "Retry restore" : "ပြန်ဖွင့်ရန် ထပ်ကြိုးစားမည်"}</button></div> : !projectReady ? (en ? "Restoring local project…" : "သိမ်းထားသော Project ကို ပြန်ဖွင့်နေပါသည်…") : (message || saveMessage)}</div>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(220px,1fr)]">
        <div className="space-y-2">
          <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-black">
            {selectedSource ? <video ref={videoRef} src={selectedSource.url} playsInline preload="metadata" className="h-full w-full object-contain" onLoadedMetadata={(event) => { if (selectedClip) updateDuration(selectedClip.id, event.currentTarget.duration); }} onTimeUpdate={(event) => {
              const time = event.currentTarget.currentTime;
              setPlayhead(getTimelineClipStart(clips, selectedClip.id) + Math.max(0, time - selectedClip.start));
              if (isPlayingRef.current && selectedClip && time >= selectedClip.end - 0.04) {
                event.currentTarget.pause();
                advanceToNextClip();
              }
            }} onEnded={() => { if (isPlayingRef.current) advanceToNextClip(); }}/> : <div className="px-6 text-center text-sm text-white/60"><Video className="mx-auto mb-2 h-8 w-8"/>{en ? "Add a video to start editing" : "စတင် Edit လုပ်ရန် Video ထည့်ပါ"}</div>}
            {overlayText && <div className="pointer-events-none absolute inset-x-4 bottom-5 text-center text-xl font-bold text-white" style={{ textShadow: "0 2px 5px #000, 0 0 3px #000" }}>{overlayText}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void togglePreview()} disabled={!selectedClip} className="esports-action inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-40">{previewPlaying ? <Pause className="h-4 w-4"/> : <Play className="h-4 w-4"/>}{previewPlaying ? (en ? "Pause" : "ခဏရပ်") : (en ? "Play" : "ဖွင့်မည်")}</button>
            <span className="text-xs tabular-nums text-muted-foreground">{formatTime(playhead)} / {formatTime(selectedClip?.end ?? 0)}</span>
            <button type="button" onClick={splitAtPlayhead} disabled={!selectedClip} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-40"><Scissors className="h-4 w-4"/>{en ? "Split" : "ခွဲမည်"}</button>
            <button type="button" onClick={removeSelected} disabled={!selectedClip} className="inline-flex items-center gap-2 rounded-lg border border-destructive/30 px-3 py-2 text-xs font-semibold text-destructive disabled:opacity-40"><Trash2 className="h-4 w-4"/>{en ? "Delete clip" : "ဖျက်မည်"}</button>
          </div>
          <label className="block space-y-1 text-xs text-muted-foreground">{en ? "Playhead" : "Timeline နေရာရွေးရန်"}<input aria-label="Timeline playhead" className="w-full accent-primary" type="range" min={0} max={Math.max(0.1, totalDuration)} step="0.05" value={Math.min(playhead, totalDuration)} disabled={!selectedClip} onChange={(event) => { const value = Number(event.target.value); const position = getTimelineClipAtTime(clips, value); setPlayhead(value); if (position) { const targetTime = position.clip.start + position.offset; if (position.clip.id !== selectedId) { pendingSeekRef.current = targetTime; setSelectedId(position.clip.id); } else if (videoRef.current) { videoRef.current.currentTime = targetTime; } } }}/></label>
        </div>

        <div className="space-y-3 rounded-xl border border-border p-3">
          <h3 className="text-sm font-bold">{en ? "Clip properties" : "Clip အပြင်အဆင်"}</h3>
          {selectedClip ? <>
            <p className="break-all text-xs font-semibold">{selectedClip.name}</p>
            <label className="block space-y-1 text-xs">{en ? "Trim start" : "အစဖြတ်မည့်နေရာ"} · {selectedClip.start.toFixed(1)}s<input className="w-full accent-primary" type="range" min="0" max={Math.max(0.1, selectedClip.sourceDuration)} step="0.1" value={selectedClip.start} onChange={(event) => updateTrim("start", Number(event.target.value))}/></label>
            <label className="block space-y-1 text-xs">{en ? "Trim end" : "အဆုံးဖြတ်မည့်နေရာ"} · {selectedClip.end.toFixed(1)}s<input className="w-full accent-primary" type="range" min={Math.max(0, selectedClip.start + 0.1)} max={Math.max(selectedClip.start + 0.1, selectedClip.sourceDuration)} step="0.1" value={selectedClip.end} onChange={(event) => updateTrim("end", Number(event.target.value))}/></label>
            <div className="flex gap-2"><button type="button" onClick={() => setClips((current) => moveTimelineClip(current, selectedClip.id, -1))} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-border px-2 py-2 text-xs"><ArrowLeft className="h-4 w-4"/>{en ? "Move left" : "ဘယ်ရွှေ့"}</button><button type="button" onClick={() => setClips((current) => moveTimelineClip(current, selectedClip.id, 1))} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-border px-2 py-2 text-xs"><ArrowRight className="h-4 w-4"/>{en ? "Move right" : "ညာရွှေ့"}</button></div>
          </> : <p className="text-xs text-muted-foreground">{en ? "Select a clip in the timeline." : "Timeline မှ Clip ကို ရွေးပါ။"}</p>}
          <div className="border-t border-border pt-3">
            <label className="mb-2 flex items-center gap-2 text-xs font-semibold"><Type className="h-4 w-4"/>{en ? "Text overlay" : "Video ပေါ် စာတန်းထည့်ရန်"}</label>
            <input className="field w-full" value={overlayText} onChange={(event) => setOverlayText(event.target.value)} placeholder={en ? "Type title or overlay text" : "ခေါင်းစဉ် / စာသား ရိုက်ထည့်ပါ"}/>
          </div>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold">{en ? "Timeline" : "Editing Timeline"}</h3><span className="text-xs text-muted-foreground">{clips.length} {en ? "clips" : "Clip"} · {formatTime(totalDuration)}</span></div>
        <div className="space-y-2">
          <div className="grid grid-cols-[64px_minmax(0,1fr)] items-start gap-2"><span className="pt-2 text-[11px] font-semibold text-muted-foreground">VIDEO</span><div className="flex min-h-14 gap-1 overflow-x-auto rounded-lg bg-secondary/40 p-1">{clips.length ? clips.map((clip, index) => <button type="button" key={clip.id} onClick={() => { setSelectedId(clip.id); setPlayhead(getTimelineClipStart(clips, clip.id)); }} className={"min-w-28 flex-1 rounded-md border p-2 text-left text-xs " + (selectedClip?.id === clip.id ? "border-primary bg-primary/15" : "border-border bg-card")}><span className="block truncate font-semibold">{index + 1}. {clip.name}</span><span className="text-muted-foreground">{formatTime(clip.end - clip.start)}</span></button>) : <span className="p-3 text-xs text-muted-foreground">{en ? "No video clips" : "Video Clip မရှိသေးပါ"}</span>}</div></div>
          <div className="grid grid-cols-[64px_minmax(0,1fr)] items-start gap-2"><span className="pt-2 text-[11px] font-semibold text-muted-foreground">AUDIO</span><div className="min-h-14 space-y-1 rounded-lg bg-secondary/40 p-2">{audioTracks.length ? audioTracks.map((track) => <div key={track.id} className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-2 text-xs"><AudioLines className="h-4 w-4 shrink-0 text-emerald-600"/><button type="button" onClick={() => setActiveAudioId(track.id)} className="min-w-0 flex-1 truncate text-left">{track.file.name}</button><button type="button" onClick={() => { setAudioTracks((current) => current.filter((item) => item.id !== track.id)); if (activeAudioId === track.id) setActiveAudioId(""); URL.revokeObjectURL(track.url); }} className="text-destructive"><Trash2 className="h-4 w-4"/></button></div>) : <span className="text-xs text-muted-foreground">{en ? "Add a music or audio file" : "Music / Audio မထည့်ရသေးပါ"}</span>}</div></div>
          <div className="grid grid-cols-[64px_minmax(0,1fr)] items-start gap-2"><span className="pt-2 text-[11px] font-semibold text-muted-foreground">TEXT</span><div className="min-h-12 rounded-lg border border-violet-500/30 bg-violet-500/10 p-3 text-xs">{overlayText || (en ? "No text overlay" : "စာသားမထည့်ရသေးပါ")}</div></div>
        </div>
        {selectedAudio && <div className="space-y-1"><p className="text-xs font-semibold">{en ? "Selected audio preview" : "ရွေးထားသော Audio Preview"}</p><audio ref={audioRef} key={selectedAudio.id} src={selectedAudio.url} controls className="w-full"/></div>}
      </div>
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs leading-5 text-muted-foreground">
        <p className="font-semibold text-foreground">{en ? "Local editing foundation" : "Local Editing အခြေခံလုပ်ဆောင်ချက်"}</p>
        <p>{en ? "Video clips, trim, split, reorder, text overlays and imported audio are local-only in this first milestone. MP4 multi-track rendering, transitions, filters and frame-accurate audio mixing are not enabled yet; the existing subtitle export remains separate. The editor never uploads these selected video files." : "ဒီပထမအဆင့်မှာ Video Clip ထည့်ခြင်း၊ Trim၊ Split၊ အစီအစဉ်ပြောင်းခြင်း၊ Text Overlay နဲ့ Audio Import ကို ဖုန်း Browser ထဲမှာပဲ လုပ်ဆောင်ပါတယ်။ Multi-track MP4 Rendering၊ Transition၊ Filter နဲ့ Frame-accurate Audio Mixing ကို နောက်အဆင့်မှာ တည်ဆောက်ရပါမယ်။ ဒီ Editor က ရွေးထားတဲ့ Video ဖိုင်တွေကို Server သို့ Upload မလုပ်ပါ။"}
        </p>
      </div>
    </section>
  );
}
