import { useEffect, useMemo, useRef, useState } from "react";
import { getReferencedVideoFiles, loadLocalVideoProject, saveLocalVideoProject, type LocalVideoProjectRecord } from "@/lib/local-video-project-storage";
import { AudioLines, ArrowLeft, ArrowRight, Clapperboard, FilePlus2, Music2, Pause, Play, Scissors, Trash2, Type, Video } from "lucide-react";
import { createTextLayersFromCaptions, getActiveTextLayers, getAudioPlaybackState, normalizeAudioSettings, validateTextTimelineLayer, type CaptionImportSegment } from "@/lib/local-video-multitrack";
import { estimateLocalExportBytes, getExportDimensions, getMp4RecorderMimeType, validateLocalExportDuration, type LocalExportFps, type LocalExportResolution } from "@/lib/local-video-export";
import { createLocalMp4Output, LOCAL_MP4_BUFFER_TARGET_LIMIT, LocalMp4StorageError, type LocalMp4OutputHandle } from "@/lib/local-video-webcodecs";
import { canEncodeAudio, canEncodeVideo, CanvasSource, MediaStreamAudioTrackSource, type Output } from "mediabunny";
import {
  getTimelineDuration,
  getTimelineClipDuration,
  getClipSpeed,
  getClipVideoVolume,
  getClipFilterCss,
  getClipTransform,
  getClipPreviewTransformCss,
  getClipTransitionOpacity,
  getClipTransitionMotion,
  validateClipSpeed,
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
type LocalAudio = { id: string; file: File; url: string; startAt: number; trimStart: number; trimEnd: number; sourceDuration: number; volume: number; fadeIn: number; fadeOut: number };
type TextLayer = import("@/lib/local-video-multitrack").TextTimelineLayer;

function makeId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "clip-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
}

function formatBytes(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "0 MB";
  return value >= 1024 * 1024 * 1024 ? (value / (1024 * 1024 * 1024)).toFixed(2) + " GB" : (value / (1024 * 1024)).toFixed(1) + " MB";
}

function formatTime(value: number) {
  const safe = Math.max(0, Number.isFinite(value) ? value : 0);
  const minutes = Math.floor(safe / 60);
  const seconds = Math.floor(safe % 60);
  return minutes + ":" + String(seconds).padStart(2, "0");
}

type LocalVideoEditorProps = {
  en: boolean;
  captionSegments?: CaptionImportSegment[];
  voiceoverAudio?: Blob | null;
};

export function LocalVideoEditor({ en, captionSegments = [], voiceoverAudio = null }: LocalVideoEditorProps) {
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
  const [textLayers, setTextLayers] = useState<TextLayer[]>([]);
  const [selectedTextId, setSelectedTextId] = useState("");
  const [playhead, setPlayhead] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [message, setMessage] = useState("");
  const [exportResolution, setExportResolution] = useState<LocalExportResolution>("1080");
  const [exportFps, setExportFps] = useState<LocalExportFps>(30);
  const [exportBitrate, setExportBitrate] = useState(8);
  const [exportAudioBitrate, setExportAudioBitrate] = useState(192);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportUrl, setExportUrl] = useState("");
  const [exportName, setExportName] = useState("edited-video.mp4");
  const [exportError, setExportError] = useState("");
  const [voiceoverImported, setVoiceoverImported] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const exportCanvasRef = useRef<HTMLCanvasElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const exportStreamRef = useRef<MediaStream | null>(null);
  const exportChunksRef = useRef<Blob[]>([]);
  const exportCancelledRef = useRef(false);
  const exportFailureRef = useRef("");
  const exportingRef = useRef(false);
  const exportAnimationRef = useRef(0);
  const exportProgressRef = useRef(-1);
  const playheadRef = useRef(0);
  const clipsRef = useRef<LocalClip[]>([]);
  const selectedClipRef = useRef<LocalClip | undefined>(undefined);
  const selectedSourceRef = useRef<LocalSource | undefined>(undefined);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioDestinationRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const audioGraphRef = useRef<Record<string, { source: MediaElementAudioSourceNode; gain: GainNode }>>({});
  const videoAudioGraphRef = useRef<{ source: MediaElementAudioSourceNode; gain: GainNode } | null>(null);
  const webCodecsOutputRef = useRef<Output | null>(null);
  const webCodecsOutputHandleRef = useRef<LocalMp4OutputHandle | null>(null);
  const webCodecsVideoSourceRef = useRef<CanvasSource | null>(null);
  const webCodecsAudioSourceRef = useRef<MediaStreamAudioTrackSource | null>(null);
  const webCodecsFinalizingRef = useRef(false);
  const completedOpfsCleanupRef = useRef<(() => Promise<void>) | null>(null);
  const webCodecsStartTimeRef = useRef(0);
  const webCodecsPauseStartedAtRef = useRef<number | null>(null);
  const webCodecsPausedDurationRef = useRef(0);
  const finishWebCodecsRef = useRef<() => void>(() => undefined);
  const audioElementsRef = useRef<Record<string, HTMLAudioElement | null>>({});
  const audioTracksRef = useRef<LocalAudio[]>([]);
  const sourceUrlsRef = useRef<string[]>([]);
  const audioUrlsRef = useRef<string[]>([]);
  const isPlayingRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const selectedClip = clips.find((clip) => clip.id === selectedId) ?? clips[0];
  const selectedSource = selectedClip ? sources[selectedClip.sourceKey] : undefined;
  const totalDuration = useMemo(() => getTimelineDuration(clips), [clips]);
  const selectedAudio = audioTracks.find((track) => track.id === activeAudioId);
  const selectedText = textLayers.find((layer) => layer.id === selectedTextId);
  const activeTexts = getActiveTextLayers(textLayers, playhead);
  audioTracksRef.current = audioTracks;
  clipsRef.current = clips;
  selectedClipRef.current = selectedClip;
  selectedSourceRef.current = selectedSource;
  const previewFadeOpacity = selectedClip && videoRef.current ? getClipTransitionOpacity(selectedClip, videoRef.current.currentTime) : 0;
  const previewMotion = selectedClip && videoRef.current ? getClipTransitionMotion(selectedClip, videoRef.current.currentTime) : { scale: 1, translateX: 0, translateY: 0 };
  const previewTransform = getClipPreviewTransformCss(selectedClip, videoRef.current?.videoWidth ?? 0, videoRef.current?.videoHeight ?? 0, previewContainerRef.current?.clientWidth ?? 1280, previewContainerRef.current?.clientHeight ?? 720, previewMotion);
  const estimatedExportBytes = useMemo(() => {
    try { return estimateLocalExportBytes(totalDuration, exportBitrate, exportAudioBitrate); }
    catch { return 0; }
  }, [totalDuration, exportBitrate, exportAudioBitrate]);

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
          return { ...normalizeAudioSettings(track, track.sourceDuration ?? 0), id: track.id, file: track.file, url };
        });
        setSources(restoredSources);
        setSourceFiles(restoredFiles);
        setClips(saved.clips);
        setAudioTracks(restoredAudio);
        setActiveAudioId(saved.activeAudioId);
        const restoredText = saved.textLayers ?? (saved.overlayText.trim() ? [{ id: makeId(), text: saved.overlayText, startAt: 0, endAt: Math.max(0.5, getTimelineDuration(saved.clips)), fontSize: 28, color: "#ffffff", position: "bottom" as const }] : []);
        setTextLayers(restoredText);
        setSelectedTextId(restoredText[0]?.id ?? "");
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
        videoFiles: getReferencedVideoFiles(clips, sourceFiles),
        audioTracks: audioTracks.map((track) => ({ id: track.id, file: track.file, startAt: track.startAt, trimStart: track.trimStart, trimEnd: track.trimEnd, sourceDuration: track.sourceDuration, volume: track.volume, fadeIn: track.fadeIn, fadeOut: track.fadeOut })),
        activeAudioId,
        overlayText: textLayers[0]?.text ?? "",
        textLayers,
        updatedAt: Date.now(),
      };
      void saveLocalVideoProject(record).then(() => setSaveMessage("Project saved on this device.")).catch(() => {
        setSaveMessage("Auto-save failed. Browser storage may be full; remove large files or export your work.");
      });
    }, 700);
    return () => window.clearTimeout(timer);
  }, [projectReady, clips, sourceFiles, audioTracks, activeAudioId, textLayers]);

  useEffect(() => () => {
    sourceUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    audioUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    if (webCodecsOutputRef.current) void webCodecsOutputRef.current.cancel().then(() => webCodecsOutputHandleRef.current?.removePartialFile()).catch(() => undefined);
    void completedOpfsCleanupRef.current?.();
    if (exportAnimationRef.current) cancelAnimationFrame(exportAnimationRef.current);
    exportStreamRef.current?.getVideoTracks().forEach((track) => track.stop());
    void audioContextRef.current?.close();
  }, []);

  useEffect(() => () => { if (exportUrl) URL.revokeObjectURL(exportUrl); }, [exportUrl]);

  useEffect(() => { setVoiceoverImported(false); }, [voiceoverAudio]);

  useEffect(() => {
    const video = videoRef.current;
    const currentClip = selectedClipRef.current;
    const currentSource = selectedSourceRef.current;
    if (!video || !currentClip || !currentSource) return;
    video.pause();
    setPreviewPlaying(false);
    if (video.src !== currentSource.url) video.src = currentSource.url;
    const seek = () => {
      Object.values(audioElementsRef.current).forEach((audio) => audio?.pause());
      const requestedTime = pendingSeekRef.current ?? currentClip.start;
      pendingSeekRef.current = null;
      video.currentTime = Math.min(requestedTime, Math.max(0, video.duration - 0.05));
      video.playbackRate = getClipSpeed(currentClip);
      const restoredTimelineTime = getTimelineClipStart(clipsRef.current, currentClip.id) + Math.max(0, requestedTime - currentClip.start) / getClipSpeed(currentClip);
      playheadRef.current = restoredTimelineTime;
      setPlayhead(restoredTimelineTime);
      if (isPlayingRef.current) {
        void video.play().then(() => {
          if (webCodecsPauseStartedAtRef.current !== null) {
            webCodecsPausedDurationRef.current += performance.now() - webCodecsPauseStartedAtRef.current;
            webCodecsPauseStartedAtRef.current = null;
          }
          webCodecsAudioSourceRef.current?.resume();
          setPreviewPlaying(true);
        }).catch(() => {
          isPlayingRef.current = false;
          setPreviewPlaying(false);
        });
      }
    };
    if (video.readyState >= 1) {
      seek();
      return;
    }
    video.addEventListener("loadedmetadata", seek, { once: true });
    return () => video.removeEventListener("loadedmetadata", seek);
  }, [selectedId, selectedSource?.url, selectedClip?.start]);

  useEffect(() => {
    const currentClip = selectedClipRef.current;
    if (videoRef.current && currentClip) videoRef.current.playbackRate = getClipSpeed(currentClip);
  }, [selectedClip?.id, selectedClip?.speed]);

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
    const track: LocalAudio = { id: makeId(), file, url: URL.createObjectURL(file), startAt: 0, trimStart: 0, trimEnd: 0, sourceDuration: 0, volume: 1, fadeIn: 0, fadeOut: 0 };
    audioUrlsRef.current.push(track.url);
    setAudioTracks((current) => [...current, track]);
    setActiveAudioId(track.id);
  };

  const updateAudioDuration = (trackId: string, duration: number) => {
    if (!Number.isFinite(duration) || duration <= 0) return;
    setAudioTracks((current) => current.map((track) => track.id === trackId ? { ...track, ...normalizeAudioSettings({ ...track, trimEnd: track.trimEnd > 0 ? track.trimEnd : duration }, duration) } : track));
  };

  const updateAudioSettings = (trackId: string, patch: Partial<LocalAudio>) => {
    setAudioTracks((current) => current.map((track) => track.id === trackId ? { ...track, ...normalizeAudioSettings({ ...track, ...patch }, track.sourceDuration) } : track));
  };

  const syncAudioTracks = (timelineTime: number, shouldPlay: boolean) => {
    audioTracksRef.current.forEach((track) => {
      const audio = audioElementsRef.current[track.id];
      if (!audio) return;
      const state = getAudioPlaybackState(track, timelineTime);
      if (!state.active) { audio.pause(); return; }
      if (Math.abs(audio.currentTime - state.sourceTime) > 0.3) audio.currentTime = state.sourceTime;
      const audioGraph = audioGraphRef.current[track.id];
      if (audioGraph && audioContextRef.current) {
        audio.volume = 1;
        audioGraph.gain.gain.setTargetAtTime(state.volume, audioContextRef.current.currentTime, 0.025);
      } else audio.volume = state.volume;
      if (shouldPlay && audio.paused) void audio.play().catch(() => setMessage(en ? "Browser blocked audio playback. Tap Play again." : "Browser က Audio Playback ကို ပိတ်ထားပါတယ်။ Play ကို ထပ်နှိပ်ပါ။"));
      if (!shouldPlay) audio.pause();
    });
  };

  const importVoiceoverTrack = () => {
    if (!voiceoverAudio || voiceoverImported) return;
    try {
      const file = new File([voiceoverAudio], "voice-over.wav", { type: "audio/wav" });
      addAudio(file);
      setVoiceoverImported(true);
      setMessage(en ? "Voice Over WAV added to the local audio timeline." : "Voice Over WAV ကို Local Audio Timeline ထဲ ထည့်ပြီးပါပြီ။");
    } catch {
      setMessage(en ? "This browser could not create a local Voice Over audio file." : "ဒီ Browser မှာ Voice Over Audio ဖိုင်ကို ပြင်ဆင်မရပါ။");
    }
  };

  const importReviewedCaptions = () => {
    const imported = createTextLayersFromCaptions(
      captionSegments,
      totalDuration,
      (index) => "caption-import-" + makeId() + "-" + index,
    );
    if (!imported.length) {
      setMessage(en ? "No valid reviewed captions fit inside the current video timeline." : "လက်ရှိ Video Timeline နဲ့ ကိုက်ညီတဲ့ Caption မရှိပါ။");
      return;
    }
    setTextLayers((current) => [
      ...current.filter((layer) => !layer.id.startsWith("caption-import-")),
      ...imported,
    ]);
    setSelectedTextId(imported[0].id);
    setMessage(en
      ? imported.length + " reviewed captions imported. Existing manually created text layers were preserved."
      : imported.length + " ကြောင်း Caption များကို Timeline ထဲ ထည့်ပြီးပါပြီ။ ကိုယ်တိုင်ဖန်တီးထားသော Text Layer များကို မဖျက်ထားပါ။");
  };

  const addTextLayer = () => {
    const layer: TextLayer = { id: makeId(), text: en ? "New text" : "စာသားအသစ်", startAt: playhead, endAt: Math.max(playhead + 0.5, Math.min(totalDuration || playhead + 5, playhead + 5)), fontSize: 28, color: "#ffffff", position: "bottom" };
    setTextLayers((current) => [...current, layer]);
    setSelectedTextId(layer.id);
  };

  const updateTextLayer = (patch: Partial<TextLayer>) => {
    if (!selectedText) return;
    const next = { ...selectedText, ...patch };
    try { validateTextTimelineLayer(next); setTextLayers((current) => current.map((layer) => layer.id === next.id ? next : layer)); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Invalid text layer."); }
  };

  const updateDuration = (clipId: string, duration: number) => {
    if (!Number.isFinite(duration) || duration <= 0) return;
    setClips((current) => current.map((clip) => clip.id === clipId && clip.sourceDuration === 0
      ? { ...clip, sourceDuration: duration, end: duration }
      : clip));
  };

  const updateClipSettings = (patch: Partial<LocalClip>) => {
    if (!selectedClip) return;
    try {
      if (patch.speed !== undefined) validateClipSpeed(patch.speed);
      const nextClips = clips.map((clip) => clip.id === selectedClip.id ? { ...clip, ...patch } : clip);
      if (patch.speed !== undefined) {
        const oldTimelineStart = getTimelineClipStart(clips, selectedClip.id);
        const oldOffset = playhead - oldTimelineStart;
        if (oldOffset >= 0 && oldOffset <= getTimelineClipDuration(selectedClip)) {
          const sourceOffset = oldOffset * getClipSpeed(selectedClip);
          const nextTimelineStart = getTimelineClipStart(nextClips, selectedClip.id);
          const nextSelectedClip = nextClips.find((clip) => clip.id === selectedClip.id) ?? selectedClip;
          const nextPlayhead = nextTimelineStart + sourceOffset / getClipSpeed(nextSelectedClip);
          playheadRef.current = nextPlayhead;
          setPlayhead(nextPlayhead);
        }
      }
      setClips(nextClips);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Invalid clip setting.");
    }
  };

  const updateTrim = (field: "start" | "end", value: number) => {
    if (!selectedClip) return;
    try {
      const start = field === "start" ? value : selectedClip.start;
      const end = field === "end" ? value : selectedClip.end;
      setClips((current) => current.map((clip) => clip.id === selectedClip.id ? trimTimelineClip(clip, start, end) : clip));
      if (field === "start" && videoRef.current) {
        videoRef.current.currentTime = value;
        const timelineTime = getTimelineClipStart(clips, selectedClip.id);
        playheadRef.current = timelineTime;
        setPlayhead(timelineTime);
        syncAudioTracks(timelineTime, false);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Invalid clip range.");
    }
  };

  const splitAtPlayhead = () => {
    if (!selectedClip) return;
    try {
      const localPlayhead = selectedClip.start + Math.max(0, playhead - getTimelineClipStart(clips, selectedClip.id)) * getClipSpeed(selectedClip);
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
    syncAudioTracks(playheadRef.current, false);
  };

  const syncVideoAudio = (clip: LocalClip | undefined = selectedClip) => {
    const video = videoRef.current;
    if (!video) return;
    const volume = clip ? getClipVideoVolume(clip) : 1;
    const graph = videoAudioGraphRef.current;
    if (graph && audioContextRef.current) {
      video.volume = 1;
      graph.gain.gain.setTargetAtTime(volume, audioContextRef.current.currentTime, 0.025);
    } else video.volume = volume;
  };

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const currentClip = selectedClipRef.current;
    const volume = currentClip ? getClipVideoVolume(currentClip) : 1;
    const graph = videoAudioGraphRef.current;
    if (graph && audioContextRef.current) {
      video.volume = 1;
      graph.gain.gain.setTargetAtTime(volume, audioContextRef.current.currentTime, 0.025);
    } else video.volume = volume;
  }, [selectedClip?.id, selectedClip?.videoVolume, selectedClip?.videoMuted]);

  const pauseWebCodecsClock = () => {
    if (webCodecsPauseStartedAtRef.current === null) webCodecsPauseStartedAtRef.current = performance.now();
    webCodecsAudioSourceRef.current?.pause();
  };

  const resumeWebCodecsClock = () => {
    if (webCodecsPauseStartedAtRef.current !== null) {
      webCodecsPausedDurationRef.current += performance.now() - webCodecsPauseStartedAtRef.current;
      webCodecsPauseStartedAtRef.current = null;
    }
    webCodecsAudioSourceRef.current?.resume();
  };

  const advanceToNextClip = () => {
    const currentIndex = clips.findIndex((clip) => clip.id === selectedClip?.id);
    const nextClip = clips[currentIndex + 1];
    if (nextClip) {
      const nextTimelineTime = getTimelineClipStart(clips, nextClip.id);
      playheadRef.current = nextTimelineTime;
      setPlayhead(nextTimelineTime);
      setSelectedId(nextClip.id);
    } else {
      isPlayingRef.current = false;
      setPreviewPlaying(false);
      syncAudioTracks(playheadRef.current, false);
      if (webCodecsOutputRef.current) finishWebCodecsRef.current();
      else if (exportingRef.current && recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    }
  };

  const togglePreview = async () => {
    const video = videoRef.current;
    if (!video || !selectedClip) return;
    if (video.paused) {
      if (video.currentTime < selectedClip.start || video.currentTime >= selectedClip.end) {
        video.currentTime = selectedClip.start;
        const timelineStart = getTimelineClipStart(clips, selectedClip.id);
        playheadRef.current = timelineStart;
        setPlayhead(timelineStart);
      }
      isPlayingRef.current = true;
      try {
        if (audioContextRef.current?.state === "suspended") await audioContextRef.current.resume();
        syncVideoAudio(selectedClip);
        syncAudioTracks(playheadRef.current, true);
        await video.play();
        setPreviewPlaying(true);
      } catch {
        isPlayingRef.current = false;
        syncAudioTracks(playheadRef.current, false);
        setPreviewPlaying(false);
        setMessage(en ? "Browser could not start playback. Tap Play again." : "Browser မှာ Playback မစနိုင်ပါ။ Play ကို ထပ်နှိပ်ပါ။");
      }
    } else {
      isPlayingRef.current = false;
      video.pause();
      syncAudioTracks(playhead, false);
      setPreviewPlaying(false);
    }
  };

  const drawExportFrame = (activeVideo: HTMLVideoElement, canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, duration: number) => {
    context.fillStyle = "#000000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    const timelinePosition = getTimelineClipAtTime(clipsRef.current, playheadRef.current);
    const currentClip = timelinePosition?.clip;
    context.filter = getClipFilterCss(currentClip?.filter);
    if (activeVideo.readyState >= 2 && activeVideo.videoWidth > 0) {
      const transform = getClipTransform(currentClip);
      const motion = currentClip ? getClipTransitionMotion(currentClip, activeVideo.currentTime) : { scale: 1, translateX: 0, translateY: 0 };
      const rotatedWidth = transform.rotation === 90 || transform.rotation === 270 ? activeVideo.videoHeight : activeVideo.videoWidth;
      const rotatedHeight = transform.rotation === 90 || transform.rotation === 270 ? activeVideo.videoWidth : activeVideo.videoHeight;
      const scale = Math.min(canvas.width / rotatedWidth, canvas.height / rotatedHeight) * transform.zoom * motion.scale;
      const drawWidth = activeVideo.videoWidth * scale;
      const drawHeight = activeVideo.videoHeight * scale;
      const panOffsetX = transform.panX * (transform.zoom - 1) * canvas.width * 0.5 + motion.translateX * canvas.width / 100;
      const panOffsetY = transform.panY * (transform.zoom - 1) * canvas.height * 0.5 + motion.translateY * canvas.height / 100;
      context.save();
      context.translate(canvas.width / 2 + panOffsetX, canvas.height / 2 + panOffsetY);
      context.rotate(transform.rotation * Math.PI / 180);
      context.scale(transform.mirrorHorizontal ? -1 : 1, transform.mirrorVertical ? -1 : 1);
      context.drawImage(activeVideo, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
      context.restore();
    }
    context.filter = "none";
    const activeLayers = getActiveTextLayers(textLayers, playheadRef.current);
    activeLayers.forEach((layer, index) => {
      const fontSize = Math.max(12, Math.round(layer.fontSize * canvas.width / 1280));
      context.font = "700 " + fontSize + "px sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillStyle = layer.color;
      context.strokeStyle = "#000000";
      context.lineWidth = Math.max(2, fontSize * 0.12);
      context.lineJoin = "round";
      context.shadowColor = "#000000";
      context.shadowBlur = Math.max(2, fontSize * 0.12);
      const words = layer.text.split(/\s+/);
      const lines: string[] = [];
      let line = "";
      for (const word of words) {
        const candidate = line ? line + " " + word : word;
        if (line && context.measureText(candidate).width > canvas.width * 0.9) {
          lines.push(line);
          line = word;
        } else line = candidate;
      }
      if (line) lines.push(line);
      const lineHeight = fontSize * 1.25;
      const blockHeight = lines.length * lineHeight;
      const baseY = layer.position === "top" ? canvas.height * 0.1 + blockHeight / 2 : layer.position === "center" ? canvas.height / 2 : canvas.height * 0.9 - blockHeight / 2;
      lines.forEach((lineText, lineIndex) => {
        const y = baseY + (lineIndex - (lines.length - 1) / 2) * lineHeight + index * (layer.position === "top" ? blockHeight + 8 : 0);
        context.strokeText(lineText, canvas.width / 2, y, canvas.width * 0.9);
        context.fillText(lineText, canvas.width / 2, y, canvas.width * 0.9);
      });
      context.shadowBlur = 0;
    });
    const fadeOpacity = currentClip ? getClipTransitionOpacity(currentClip, activeVideo.currentTime) : 0;
    if (fadeOpacity > 0) {
      context.fillStyle = "rgba(0, 0, 0, " + fadeOpacity + ")";
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    const progress = Math.min(99, Math.floor(playheadRef.current / duration * 100));
    if (progress !== exportProgressRef.current) {
      exportProgressRef.current = progress;
      setExportProgress(progress);
    }
  };

  const renderMp4 = async () => {
    const video = videoRef.current;
    const canvas = exportCanvasRef.current;
    if (!video || !canvas || !clips.length) {
      setExportError(en ? "Add at least one video clip before exporting." : "MP4 Export မလုပ်ခင် Video Clip အနည်းဆုံးတစ်ခု ထည့်ပါ။");
      return;
    }
    setExportError("");
    setExportProgress(0);
    setExportUrl("");
    void completedOpfsCleanupRef.current?.();
    completedOpfsCleanupRef.current = null;
    exportCancelledRef.current = false;
    exportFailureRef.current = "";
    exportChunksRef.current = [];
    isPlayingRef.current = false;
    video.pause();
    syncAudioTracks(playheadRef.current, false);
    exportingRef.current = true;
    setExporting(true);
    setMessage(en ? "Preparing local MP4 export…" : "Local MP4 Export အတွက် ပြင်ဆင်နေပါတယ်…");
    const ensureNotCancelled = () => { if (exportCancelledRef.current) throw new Error(en ? "MP4 export was cancelled." : "MP4 Export ကို ပယ်ဖျက်လိုက်ပါပြီ။"); };
    try {
      const measuredClips: LocalClip[] = [];
      for (const clip of clips) {
        if (clip.sourceDuration > 0 && clip.end > clip.start) {
          measuredClips.push(clip);
          continue;
        }
        const source = sources[clip.sourceKey];
        if (!source) throw new Error("A video source is missing from the local project.");
        const metadataVideo = document.createElement("video");
        metadataVideo.preload = "metadata";
        metadataVideo.muted = true;
        await new Promise<void>((resolve, reject) => {
          const timeout = window.setTimeout(() => {
            cleanup();
            reject(new Error("Timed out while reading video metadata: " + clip.name));
          }, 15000);
          const cleanup = () => {
            window.clearTimeout(timeout);
            metadataVideo.removeEventListener("loadedmetadata", onLoaded);
            metadataVideo.removeEventListener("error", onError);
          };
          const onLoaded = () => {
            cleanup();
            resolve();
          };
          const onError = () => {
            cleanup();
            reject(new Error("Could not read video metadata: " + clip.name));
          };
          metadataVideo.addEventListener("loadedmetadata", onLoaded, { once: true });
          metadataVideo.addEventListener("error", onError, { once: true });
          metadataVideo.src = source.url;
          metadataVideo.load();
        });
        ensureNotCancelled();
        const duration = metadataVideo.duration;
        metadataVideo.removeAttribute("src");
        metadataVideo.load();
        if (!Number.isFinite(duration) || duration <= 0) throw new Error("Invalid video duration: " + clip.name);
        measuredClips.push({ ...clip, sourceDuration: duration, end: clip.end > clip.start ? Math.min(clip.end, duration) : duration });
      }
      ensureNotCancelled();
      const duration = getTimelineDuration(measuredClips);
      const estimatedBytes = estimateLocalExportBytes(duration, exportBitrate, exportAudioBitrate);
      validateLocalExportDuration(duration, estimatedBytes);
      const firstClip = measuredClips[0];
      const firstSource = sources[firstClip.sourceKey];
      if (!firstSource) throw new Error("The first video source is unavailable.");
      setClips(measuredClips);
      setSelectedId(firstClip.id);
      pendingSeekRef.current = firstClip.start;
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      ensureNotCancelled();
      const activeVideo = videoRef.current;
      if (!activeVideo) throw new Error("Video preview element is unavailable.");
      if (activeVideo.src !== firstSource.url || activeVideo.readyState < 1) {
        await new Promise<void>((resolve, reject) => {
          const timeout = window.setTimeout(() => {
            cleanup();
            reject(new Error("Timed out while preparing the first video clip."));
          }, 15000);
          const cleanup = () => {
            window.clearTimeout(timeout);
            activeVideo.removeEventListener("loadedmetadata", onLoaded);
            activeVideo.removeEventListener("error", onError);
          };
          const onLoaded = () => { cleanup(); resolve(); };
          const onError = () => { cleanup(); reject(new Error("Could not load the first video clip.")); };
          activeVideo.addEventListener("loadedmetadata", onLoaded, { once: true });
          activeVideo.addEventListener("error", onError, { once: true });
          if (activeVideo.src !== firstSource.url) {
            activeVideo.src = firstSource.url;
            activeVideo.load();
          }
        });
      }
      ensureNotCancelled();
      activeVideo.currentTime = firstClip.start;
      activeVideo.playbackRate = getClipSpeed(firstClip);
      const firstTransform = getClipTransform(firstClip);
      const rotateExport = firstTransform.rotation === 90 || firstTransform.rotation === 270;
      const dimensions = getExportDimensions(rotateExport ? activeVideo.videoHeight || 720 : activeVideo.videoWidth || 1280, rotateExport ? activeVideo.videoWidth || 1280 : activeVideo.videoHeight || 720, exportResolution);
      canvas.width = dimensions.width;
      canvas.height = dimensions.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not initialize the export canvas.");

      if (audioTracks.length) {
        for (const track of audioTracks) {
          const element = audioElementsRef.current[track.id];
          if (!element) throw new Error("An audio track is not ready: " + track.file.name);
          if (element.readyState < 1) await new Promise<void>((resolve, reject) => {
            const timeout = window.setTimeout(() => { cleanup(); reject(new Error("Timed out while reading audio metadata: " + track.file.name)); }, 15000);
            const cleanup = () => { window.clearTimeout(timeout); element.removeEventListener("loadedmetadata", onLoaded); element.removeEventListener("error", onError); };
            const onLoaded = () => { cleanup(); resolve(); };
            const onError = () => { cleanup(); reject(new Error("Could not read audio metadata: " + track.file.name)); };
            element.addEventListener("loadedmetadata", onLoaded, { once: true });
            element.addEventListener("error", onError, { once: true });
            element.load();
          });
        }
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        ensureNotCancelled();
      }
      const exportAudioTracks = audioTracksRef.current.map((track) => {
        const element = audioElementsRef.current[track.id];
        const duration = element?.duration ?? track.sourceDuration;
        return Number.isFinite(duration) && duration > 0
          ? { ...track, ...normalizeAudioSettings({ ...track, trimEnd: track.trimEnd > 0 ? track.trimEnd : duration }, duration) }
          : track;
      });
      audioTracksRef.current = exportAudioTracks;
      setAudioTracks(exportAudioTracks);
      const audioContext = audioContextRef.current ?? new AudioContext();
      audioContextRef.current = audioContext;
      if (audioContext.state === "suspended") await audioContext.resume();
      ensureNotCancelled();
      const audioDestination = audioDestinationRef.current ?? audioContext.createMediaStreamDestination();
      audioDestinationRef.current = audioDestination;
      if (!videoAudioGraphRef.current) {
        const source = audioContext.createMediaElementSource(activeVideo);
        const gain = audioContext.createGain();
        source.connect(gain);
        gain.connect(audioContext.destination);
        gain.connect(audioDestination);
        videoAudioGraphRef.current = { source, gain };
      }
      syncVideoAudio(firstClip);
      for (const track of exportAudioTracks) {
        const element = audioElementsRef.current[track.id];
        if (!element) throw new Error("An audio track is not ready: " + track.file.name);
        if (!audioGraphRef.current[track.id]) {
          const source = audioContext.createMediaElementSource(element);
          const gain = audioContext.createGain();
          source.connect(gain);
          gain.connect(audioContext.destination);
          gain.connect(audioDestination);
          audioGraphRef.current[track.id] = { source, gain };
        }
      }

      ensureNotCancelled();
      let webCodecsSupported = false;
      try {
        const videoSupported = await canEncodeVideo("avc", {
          width: canvas.width,
          height: canvas.height,
          bitrate: exportBitrate * 1_000_000,
          hardwareAcceleration: "prefer-hardware",
        });
        const audioSupported = await canEncodeAudio("aac", {
          numberOfChannels: 2,
          sampleRate: audioContextRef.current?.sampleRate ?? 48000,
          bitrate: exportAudioBitrate * 1_000,
        });
        ensureNotCancelled();
        webCodecsSupported = videoSupported && audioSupported;
      } catch {
        webCodecsSupported = false;
      }
      ensureNotCancelled();
      if (webCodecsSupported) {
        try {
          await startWebCodecsExport({ canvas, activeVideo, context, duration, estimatedBytes, firstClip, audioDestination });
          return;
        } catch (error) {
          if (webCodecsOutputRef.current || exportCancelledRef.current || error instanceof LocalMp4StorageError) throw error;
          setMessage(en ? "WebCodecs local storage is unavailable; trying the browser MP4 recorder." : "WebCodecs Local Storage မရနိုင်သဖြင့် Browser MP4 Recorder ကို စမ်းသုံးနေပါတယ်။");
        }
      }
      if (estimatedBytes > LOCAL_MP4_BUFFER_TARGET_LIMIT) {
        throw new LocalMp4StorageError(en ? "Large MP4 exports require WebCodecs and local OPFS streaming on this browser. Reduce bitrate or duration if these features are unavailable." : "ဒီ Browser မှာ 100MB ကျော် MP4 ထုတ်ရန် WebCodecs နဲ့ Local OPFS လိုအပ်ပါတယ်။ မထောက်ပံ့ပါက Bitrate သို့မဟုတ် ကြာချိန် လျှော့ပါ။");
      }
      if (typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
        throw new Error(en ? "This browser supports neither WebCodecs MP4 encoding nor MediaRecorder canvas recording." : "ဒီ Browser မှာ WebCodecs MP4 Encoding နဲ့ MediaRecorder Canvas Recording နှစ်မျိုးလုံး မထောက်ပံ့ပါ။");
      }
      const mimeType = getMp4RecorderMimeType((type) => MediaRecorder.isTypeSupported(type), true);
      if (!mimeType) {
        throw new Error(en ? "This browser cannot encode MP4/H.264 with MediaRecorder. WebM fallback is disabled." : "ဒီ Browser မှာ MediaRecorder MP4/H.264 မထောက်ပံ့ပါ။ WebM အစားထိုးမထုတ်ပါ။");
      }

      ensureNotCancelled();
      const canvasStream = canvas.captureStream(exportFps);
      const outputTracks = [...canvasStream.getVideoTracks(), ...audioDestination.stream.getAudioTracks()];
      const outputStream = new MediaStream(outputTracks);
      exportStreamRef.current = outputStream;
      const recorder = new MediaRecorder(outputStream, {
        mimeType,
        videoBitsPerSecond: exportBitrate * 1_000_000,
        audioBitsPerSecond: exportAudioBitrate * 1_000,
      });
      recorderRef.current = recorder;
      exportingRef.current = true;
      exportProgressRef.current = -1;
      setExporting(true);
      setMessage(en ? "Exporting locally. Keep this page open until the MP4 is ready." : "ဖုန်း Browser ထဲမှာ MP4 ထုတ်နေပါတယ်။ ပြီးတဲ့အထိ ဒီစာမျက်နှာကို ဖွင့်ထားပါ။");
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) exportChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        exportingRef.current = false;
        if (exportAnimationRef.current) cancelAnimationFrame(exportAnimationRef.current);
        exportStreamRef.current?.getVideoTracks().forEach((track) => track.stop());
        exportStreamRef.current = null;
        recorderRef.current = null;
        setExporting(false);
        isPlayingRef.current = false;
        setPreviewPlaying(false);
        activeVideo.pause();
        syncAudioTracks(playheadRef.current, false);
        if (exportCancelledRef.current) {
          exportChunksRef.current = [];
          setExportError(exportFailureRef.current || (en ? "MP4 export was cancelled." : "MP4 Export ကို ပယ်ဖျက်လိုက်ပါပြီ။"));
          return;
        }
        const outputType = recorder.mimeType || mimeType;
        const output = new Blob(exportChunksRef.current, { type: outputType });
        exportChunksRef.current = [];
        if (!outputType.toLowerCase().startsWith("video/mp4") || output.size === 0) {
          setExportError(en ? "The browser did not produce a valid MP4 file." : "Browser က မှန်ကန်တဲ့ MP4 ဖိုင် မထုတ်ပေးနိုင်ပါ။");
          return;
        }
        if (output.size > 1_073_741_824) {
          setExportError(en ? "The actual MP4 exceeded the 1 GB safety limit." : "ထွက်လာတဲ့ MP4 ဖိုင်က 1GB Safety Limit ကျော်သွားပါတယ်။");
          return;
        }
        setExportUrl(URL.createObjectURL(output));
        setExportName((firstClip.name.replace(/\.[^.]+$/, "") || "edited-video") + "-edited.mp4");
        setExportProgress(100);
        setMessage(en ? "Local MP4 export completed." : "Local MP4 Export ပြီးပါပြီ။");
      };
      recorder.onerror = () => {
        exportCancelledRef.current = true;
        exportFailureRef.current = en ? "The browser encoder failed during MP4 export." : "MP4 ထုတ်နေစဉ် Browser Encoder အမှားဖြစ်သွားပါတယ်။";
        setExportError(exportFailureRef.current);
        if (recorder.state !== "inactive") recorder.stop();
      };

      const drawFrame = () => {
        if (!exportingRef.current) return;
        drawExportFrame(activeVideo, canvas, context, duration);
        exportAnimationRef.current = requestAnimationFrame(drawFrame);
      };

      recorder.start(1000);
      exportAnimationRef.current = requestAnimationFrame(drawFrame);
      playheadRef.current = 0;
      setPlayhead(0);
      isPlayingRef.current = true;
      syncAudioTracks(0, true);
      await activeVideo.play();
      setPreviewPlaying(true);
    } catch (error) {
      exportCancelledRef.current = true;
      exportFailureRef.current = error instanceof Error ? error.message : "MP4 export failed.";
      exportingRef.current = false;
      if (exportAnimationRef.current) cancelAnimationFrame(exportAnimationRef.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
      else {
        exportStreamRef.current?.getVideoTracks().forEach((track) => track.stop());
        exportStreamRef.current = null;
        setExporting(false);
      }
      isPlayingRef.current = false;
      videoRef.current?.pause();
      syncAudioTracks(playheadRef.current, false);
      setExportError(exportFailureRef.current);
    }
  };

  const finishWebCodecsExport = async () => {
    if (webCodecsFinalizingRef.current) return;
    const output = webCodecsOutputRef.current;
    const outputHandle = webCodecsOutputHandleRef.current;
    if (!output || !outputHandle) return;
    webCodecsFinalizingRef.current = true;
    exportingRef.current = false;
    if (exportAnimationRef.current) cancelAnimationFrame(exportAnimationRef.current);
    try {
      await webCodecsVideoSourceRef.current?.close();
      await webCodecsAudioSourceRef.current?.close();
      await output.finalize();
      const file = await outputHandle.getFile();
      if (file.size === 0) throw new Error("WebCodecs produced an empty MP4 file.");
      if (file.size > 1_073_741_824) throw new Error("The actual MP4 exceeded the 1 GB safety limit.");
      const outputBlob = new Blob([file], { type: "video/mp4" });
      setExportUrl(URL.createObjectURL(outputBlob));
      if (outputHandle.storage === "opfs") completedOpfsCleanupRef.current = outputHandle.removePartialFile;
      const firstClip = clipsRef.current[0];
      setExportName((firstClip?.name.replace(/\.[^.]+$/, "") || "edited-video") + "-edited.mp4");
      setExportProgress(100);
      setExportError("");
      setMessage(en ? "WebCodecs MP4 export completed locally." : "WebCodecs MP4 Export ကို ဖုန်းထဲမှာ ပြီးစီးပါပြီ။");
    } catch (error) {
      exportFailureRef.current = error instanceof Error ? error.message : "WebCodecs MP4 finalization failed.";
      try { await output.cancel(); } catch { /* Output may already be finalized. */ }
      await outputHandle.removePartialFile();
      setExportError(exportFailureRef.current);
    } finally {
      webCodecsOutputRef.current = null;
      webCodecsOutputHandleRef.current = null;
      webCodecsVideoSourceRef.current = null;
      webCodecsAudioSourceRef.current = null;
      webCodecsFinalizingRef.current = false;
      finishWebCodecsRef.current = () => undefined;
      webCodecsPauseStartedAtRef.current = null;
      webCodecsPausedDurationRef.current = 0;
      setExporting(false);
      isPlayingRef.current = false;
      setPreviewPlaying(false);
      videoRef.current?.pause();
      syncAudioTracks(playheadRef.current, false);
    }
  };

  const cancelWebCodecsExport = async (failureMessage?: string) => {
    if (webCodecsFinalizingRef.current) return;
    const output = webCodecsOutputRef.current;
    const outputHandle = webCodecsOutputHandleRef.current;
    if (!output) return;
    exportCancelledRef.current = true;
    exportingRef.current = false;
    if (exportAnimationRef.current) cancelAnimationFrame(exportAnimationRef.current);
    videoRef.current?.pause();
    isPlayingRef.current = false;
    syncAudioTracks(playheadRef.current, false);
    try { await webCodecsVideoSourceRef.current?.close(); } catch { /* Source may already be closed. */ }
    try { await webCodecsAudioSourceRef.current?.close(); } catch { /* Source may already be closed. */ }
    try { await output.cancel(); } catch { /* Output may already be finalized. */ }
    await outputHandle?.removePartialFile();
    webCodecsOutputRef.current = null;
    webCodecsOutputHandleRef.current = null;
    webCodecsVideoSourceRef.current = null;
    webCodecsAudioSourceRef.current = null;
    webCodecsFinalizingRef.current = false;
    finishWebCodecsRef.current = () => undefined;
    webCodecsPauseStartedAtRef.current = null;
    webCodecsPausedDurationRef.current = 0;
    setExporting(false);
    setPreviewPlaying(false);
    setExportError(failureMessage || (en ? "MP4 export was cancelled." : "MP4 Export ကို ပယ်ဖျက်လိုက်ပါပြီ။"));
  };

  const startWebCodecsExport = async (args: {
    canvas: HTMLCanvasElement;
    activeVideo: HTMLVideoElement;
    context: CanvasRenderingContext2D;
    duration: number;
    estimatedBytes: number;
    firstClip: LocalClip;
    audioDestination: MediaStreamAudioDestinationNode;
  }) => {
    const safeBaseName = args.firstClip.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 60) || "video";
    const opfsName = "bgc-" + Date.now() + "-" + safeBaseName + ".mp4";
    const outputHandle = await createLocalMp4Output(opfsName, args.estimatedBytes);
    if (exportCancelledRef.current) { await outputHandle.removePartialFile(); throw new Error(en ? "MP4 export was cancelled." : "MP4 Export ကို ပယ်ဖျက်လိုက်ပါပြီ။"); }
    webCodecsOutputHandleRef.current = outputHandle;
    try {
      const videoSource = new CanvasSource(args.canvas, {
        codec: "avc",
        bitrate: exportBitrate * 1_000_000,
        hardwareAcceleration: "prefer-hardware",
      });
      const audioTrack = args.audioDestination.stream.getAudioTracks()[0];
      if (!audioTrack) throw new Error("The browser did not provide an audio mix track for MP4 export.");
      const audioSource = new MediaStreamAudioTrackSource(audioTrack, {
        codec: "aac",
        bitrate: exportAudioBitrate * 1_000,
      });
      const output = outputHandle.output;
      output.addVideoTrack(videoSource, { frameRate: exportFps });
      output.addAudioTrack(audioSource);
      webCodecsOutputRef.current = output;
      webCodecsVideoSourceRef.current = videoSource;
      webCodecsAudioSourceRef.current = audioSource;
      await output.start();
      if (exportCancelledRef.current) {
        try { await output.cancel(); } catch { /* Output may already be cancelled. */ }
        await outputHandle.removePartialFile();
        webCodecsOutputRef.current = null;
        webCodecsOutputHandleRef.current = null;
        webCodecsVideoSourceRef.current = null;
        webCodecsAudioSourceRef.current = null;
        throw new Error(en ? "MP4 export was cancelled." : "MP4 Export ကို ပယ်ဖျက်လိုက်ပါပြီ။");
      }
      exportingRef.current = true;
      exportProgressRef.current = -1;
      webCodecsStartTimeRef.current = performance.now();
      webCodecsPausedDurationRef.current = 0;
      webCodecsPauseStartedAtRef.current = null;
      webCodecsFinalizingRef.current = false;
      setExporting(true);
      setMessage(args.estimatedBytes > LOCAL_MP4_BUFFER_TARGET_LIMIT
        ? (en ? "WebCodecs is streaming the MP4 into local browser storage. Keep this page open." : "WebCodecs က MP4 ကို Browser Local Storage ထဲ တိုက်ရိုက်ရေးနေပါတယ်။ စာမျက်နှာကို ဖွင့်ထားပါ။")
        : (en ? "WebCodecs is rendering the MP4 locally." : "WebCodecs က MP4 ကို ဖုန်းထဲမှာ Render လုပ်နေပါတယ်။"));
      finishWebCodecsRef.current = () => { void finishWebCodecsExport(); };
      void audioSource.errorPromise.catch((error: unknown) => {
          exportFailureRef.current = error instanceof Error ? error.message : "WebCodecs audio encoder failed.";
          void cancelWebCodecsExport(exportFailureRef.current);
      });
      playheadRef.current = 0;
      setPlayhead(0);
      isPlayingRef.current = true;
      syncAudioTracks(0, true);
      await args.activeVideo.play();
      if (exportCancelledRef.current) return;
      setPreviewPlaying(true);
      const frameDuration = 1 / exportFps;
      let lastTimestamp = -frameDuration;
      const captureFrame = async () => {
        if (!exportingRef.current) return;
        const currentVideo = videoRef.current;
        if (!currentVideo || currentVideo.paused || currentVideo.readyState < 2) {
          exportAnimationRef.current = requestAnimationFrame(() => { void captureFrame(); });
          return;
        }
        const elapsed = Math.max(0, (performance.now() - webCodecsStartTimeRef.current - webCodecsPausedDurationRef.current) / 1000);
        const timestamp = Math.floor(elapsed * exportFps) / exportFps;
        if (timestamp >= args.duration || (!isPlayingRef.current && playheadRef.current >= args.duration - 0.1)) {
          finishWebCodecsRef.current();
          return;
        }
        if (timestamp > lastTimestamp) {
          lastTimestamp = timestamp;
          drawExportFrame(currentVideo, args.canvas, args.context, args.duration);
          try {
            await videoSource.add(timestamp, frameDuration);
          } catch (error) {
            exportFailureRef.current = error instanceof Error ? error.message : "WebCodecs video encoder failed.";
            await cancelWebCodecsExport(exportFailureRef.current);
            return;
          }
        }
        exportAnimationRef.current = requestAnimationFrame(() => { void captureFrame(); });
      };
      exportAnimationRef.current = requestAnimationFrame(() => { void captureFrame(); });
    } catch (error) {
      if (webCodecsOutputRef.current) await cancelWebCodecsExport(error instanceof Error ? error.message : "WebCodecs export failed.");
      else {
        await outputHandle.removePartialFile();
        webCodecsOutputHandleRef.current = null;
      }
      throw error;
    }
  };

  const cancelExport = () => {
    if (!exportingRef.current) return;
    if (webCodecsOutputRef.current) {
      void cancelWebCodecsExport();
      return;
    }
    if (webCodecsOutputHandleRef.current) {
      exportCancelledRef.current = true;
      exportingRef.current = false;
      void webCodecsOutputHandleRef.current.removePartialFile();
      webCodecsOutputHandleRef.current = null;
      setExporting(false);
      return;
    }
    exportCancelledRef.current = true;
    exportingRef.current = false;
    if (exportAnimationRef.current) cancelAnimationFrame(exportAnimationRef.current);
    isPlayingRef.current = false;
    videoRef.current?.pause();
    syncAudioTracks(playheadRef.current, false);
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    else setExporting(false);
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

      <fieldset disabled={exporting} className="contents">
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
      {voiceoverAudio && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3"><span className="text-xs text-muted-foreground">{en ? "A reviewed Voice Over WAV is available from Voice Over Studio." : "Voice Over Studio မှ WAV အသံဖိုင် ရရှိထားပါတယ်။"}</span><button type="button" onClick={importVoiceoverTrack} disabled={voiceoverImported || !projectReady} className="rounded-md border border-emerald-500/40 px-3 py-2 text-xs font-semibold text-emerald-700 disabled:opacity-40">{voiceoverImported ? (en ? "Voice Over added" : "Voice Over ထည့်ပြီး") : (en ? "Add Voice Over to timeline" : "Voice Over ကို Timeline ထဲထည့်မည်")}</button></div>}

      {(!projectReady || restoreError || message || saveMessage) && <div role="status" className="rounded-lg border border-border bg-secondary/30 p-3 text-xs">{restoreError ? <div className="flex flex-wrap items-center justify-between gap-2"><span>{restoreError}</span><button type="button" onClick={() => setRestoreAttempt((attempt) => attempt + 1)} className="rounded-md border border-border px-3 py-2 font-semibold">{en ? "Retry restore" : "ပြန်ဖွင့်ရန် ထပ်ကြိုးစားမည်"}</button></div> : !projectReady ? (en ? "Restoring local project…" : "သိမ်းထားသော Project ကို ပြန်ဖွင့်နေပါသည်…") : (message || saveMessage)}</div>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(220px,1fr)]">
        <div className="space-y-2">
          <div ref={previewContainerRef} className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-black">
            {selectedSource ? <video ref={videoRef} src={selectedSource.url} playsInline preload="metadata" className="h-full w-full object-contain" style={{ filter: getClipFilterCss(selectedClip?.filter), transform: previewTransform, transformOrigin: "center center", transition: "transform 180ms linear" }} onLoadedMetadata={(event) => { if (selectedClip) updateDuration(selectedClip.id, event.currentTarget.duration); }} onTimeUpdate={(event) => {
              const time = event.currentTarget.currentTime;
              const timelineTime = getTimelineClipStart(clips, selectedClip.id) + Math.max(0, time - selectedClip.start) / getClipSpeed(selectedClip);
              syncVideoAudio(selectedClip);
              playheadRef.current = timelineTime;
              setPlayhead(timelineTime);
              syncAudioTracks(timelineTime, isPlayingRef.current);
              if (isPlayingRef.current && selectedClip && time >= selectedClip.end - 0.04) {
                event.currentTarget.pause();
                advanceToNextClip();
              }
            }} onEnded={() => { if (isPlayingRef.current) advanceToNextClip(); }}/> : <div className="px-6 text-center text-sm text-white/60"><Video className="mx-auto mb-2 h-8 w-8"/>{en ? "Add a video to start editing" : "စတင် Edit လုပ်ရန် Video ထည့်ပါ"}</div>}
{activeTexts.map((layer) => <div key={layer.id} className="pointer-events-none absolute inset-x-4 text-center font-bold" style={{ top: layer.position === "top" ? "8%" : layer.position === "center" ? "50%" : undefined, bottom: layer.position === "bottom" ? "8%" : undefined, transform: layer.position === "center" ? "translateY(-50%)" : undefined, color: layer.color, fontSize: layer.fontSize, textShadow: "0 2px 5px #000, 0 0 3px #000" }}>{layer.text}</div>)}
            {previewFadeOpacity > 0 && <div className="pointer-events-none absolute inset-0 bg-black transition-opacity duration-100 ease-linear" style={{ opacity: previewFadeOpacity }} />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void togglePreview()} disabled={!selectedClip} className="esports-action inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-40">{previewPlaying ? <Pause className="h-4 w-4"/> : <Play className="h-4 w-4"/>}{previewPlaying ? (en ? "Pause" : "ခဏရပ်") : (en ? "Play" : "ဖွင့်မည်")}</button>
            <span className="text-xs tabular-nums text-muted-foreground">{formatTime(playhead)} / {formatTime(totalDuration)}</span>
            <button type="button" onClick={splitAtPlayhead} disabled={!selectedClip} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold disabled:opacity-40"><Scissors className="h-4 w-4"/>{en ? "Split" : "ခွဲမည်"}</button>
            <button type="button" onClick={removeSelected} disabled={!selectedClip} className="inline-flex items-center gap-2 rounded-lg border border-destructive/30 px-3 py-2 text-xs font-semibold text-destructive disabled:opacity-40"><Trash2 className="h-4 w-4"/>{en ? "Delete clip" : "ဖျက်မည်"}</button>
          </div>
          <label className="block space-y-1 text-xs text-muted-foreground">{en ? "Playhead" : "Timeline နေရာရွေးရန်"}<input aria-label="Timeline playhead" className="w-full accent-primary" type="range" min={0} max={Math.max(0.1, totalDuration)} step="0.05" value={Math.min(playhead, totalDuration)} disabled={!selectedClip} onChange={(event) => { const value = Number(event.target.value); const position = getTimelineClipAtTime(clips, value); playheadRef.current = value; setPlayhead(value); syncAudioTracks(value, false); if (position) { const targetTime = position.clip.start + position.offset * getClipSpeed(position.clip); if (position.clip.id !== selectedId) { pendingSeekRef.current = targetTime; setSelectedId(position.clip.id); } else if (videoRef.current) { videoRef.current.currentTime = targetTime; } } }}/></label>
        </div>

        <div className="space-y-3 rounded-xl border border-border p-3">
          <h3 className="text-sm font-bold">{en ? "Clip properties" : "Clip အပြင်အဆင်"}</h3>
          {selectedClip ? <>
            <p className="break-all text-xs font-semibold">{selectedClip.name}</p>
            <label className="block space-y-1 text-xs">{en ? "Trim start" : "အစဖြတ်မည့်နေရာ"} · {selectedClip.start.toFixed(1)}s<input className="w-full accent-primary" type="range" min="0" max={Math.max(0.1, selectedClip.sourceDuration)} step="0.1" value={selectedClip.start} onChange={(event) => updateTrim("start", Number(event.target.value))}/></label>
            <label className="block space-y-1 text-xs">{en ? "Trim end" : "အဆုံးဖြတ်မည့်နေရာ"} · {selectedClip.end.toFixed(1)}s<input className="w-full accent-primary" type="range" min={Math.max(0, selectedClip.start + 0.1)} max={Math.max(selectedClip.start + 0.1, selectedClip.sourceDuration)} step="0.1" value={selectedClip.end} onChange={(event) => updateTrim("end", Number(event.target.value))}/></label>
            <div className="space-y-2 rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-2">
              <label className="block space-y-1 text-xs">{en ? "Original video audio" : "မူရင်း Video အသံ"} · {Math.round(getClipVideoVolume(selectedClip) * 100)}%<input aria-label="Original video audio volume" className="w-full accent-primary" type="range" min="0" max="1" step="0.01" value={selectedClip.videoVolume ?? 1} onChange={(event) => updateClipSettings({ videoVolume: Number(event.target.value) })}/></label>
              <label className="flex items-center gap-2 text-xs"><input aria-label="Mute original video audio" type="checkbox" checked={selectedClip.videoMuted ?? false} onChange={(event) => updateClipSettings({ videoMuted: event.target.checked })}/>{en ? "Mute original clip audio" : "မူရင်း Video အသံပိတ်မည်"}</label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-xs">{en ? "Playback speed" : "Playback Speed"}<select className="field w-full" value={selectedClip.speed ?? 1} onChange={(event) => updateClipSettings({ speed: Number(event.target.value) })}><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1">1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label>
              <label className="space-y-1 text-xs">{en ? "Video filter" : "Video Filter"}<select className="field w-full" value={selectedClip.filter ?? "none"} onChange={(event) => updateClipSettings({ filter: event.target.value as TimelineClip["filter"] })}><option value="none">{en ? "Original" : "မူရင်း"}</option><option value="grayscale">{en ? "Grayscale" : "အဖြူအမည်း"}</option><option value="sepia">Sepia</option><option value="vivid">{en ? "Vivid" : "အရောင်တောက်"}</option><option value="cinematic">Cinematic</option><option value="bright">{en ? "Bright" : "အလင်းတိုး"}</option></select></label>
            </div>
            <div className="space-y-2 rounded-lg border border-sky-500/25 bg-sky-500/5 p-2">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-xs">{en ? "Rotate" : "လှည့်ရန်"}<select aria-label="Clip rotation" className="field w-full" value={getClipTransform(selectedClip).rotation} onChange={(event) => updateClipSettings({ rotation: Number(event.target.value) })}><option value="0">0°</option><option value="90">90°</option><option value="180">180°</option><option value="270">270°</option></select></label>
                <label className="space-y-1 text-xs">{en ? "Zoom / crop" : "Zoom / Crop"} · {(selectedClip.zoom ?? 1).toFixed(2)}×<input aria-label="Clip zoom" className="w-full accent-primary" type="range" min="1" max="2" step="0.05" value={getClipTransform(selectedClip).zoom} onChange={(event) => updateClipSettings({ zoom: Number(event.target.value) })}/></label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-2 text-xs"><input aria-label="Mirror horizontally" type="checkbox" checked={selectedClip.mirrorHorizontal ?? false} onChange={(event) => updateClipSettings({ mirrorHorizontal: event.target.checked })}/>{en ? "Mirror horizontal" : "အလျားပြောင်းပြန်"}</label>
                <label className="flex items-center gap-2 text-xs"><input aria-label="Mirror vertically" type="checkbox" checked={selectedClip.mirrorVertical ?? false} onChange={(event) => updateClipSettings({ mirrorVertical: event.target.checked })}/>{en ? "Mirror vertical" : "ဒေါင်လိုက်ပြောင်းပြန်"}</label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-xs">{en ? "Crop horizontal" : "အလျား Crop"} · {(getClipTransform(selectedClip).panX).toFixed(2)}<input aria-label="Crop horizontal position" className="w-full accent-primary" type="range" min="-1" max="1" step="0.05" disabled={getClipTransform(selectedClip).zoom <= 1} value={getClipTransform(selectedClip).panX} onChange={(event) => updateClipSettings({ panX: Number(event.target.value) })}/></label>
                <label className="space-y-1 text-xs">{en ? "Crop vertical" : "ဒေါင်လိုက် Crop"} · {(getClipTransform(selectedClip).panY).toFixed(2)}<input aria-label="Crop vertical position" className="w-full accent-primary" type="range" min="-1" max="1" step="0.05" disabled={getClipTransform(selectedClip).zoom <= 1} value={getClipTransform(selectedClip).panY} onChange={(event) => updateClipSettings({ panY: Number(event.target.value) })}/></label>
              </div>
              <button type="button" onClick={() => updateClipSettings({ rotation: 0, mirrorHorizontal: false, mirrorVertical: false, zoom: 1, panX: 0, panY: 0 })} className="w-full rounded-md border border-border px-2 py-1.5 text-xs font-semibold">{en ? "Reset transform" : "မူလအတိုင်း ပြန်ထားမည်"}</button>
            </div>
            <label className="block space-y-1 text-xs">{en ? "Transition style" : "Transition ပုံစံ"}<select aria-label="Clip transition style" className="field w-full" value={selectedClip.transitionEffect ?? "fade"} onChange={(event) => updateClipSettings({ transitionEffect: event.target.value as LocalClip["transitionEffect"] })}><option value="fade">{en ? "Fade through black" : "အမည်းရောင် Fade"}</option><option value="zoom">{en ? "Zoom in / out" : "Zoom အဝင် / အထွက်"}</option><option value="slide-left">{en ? "Slide from left" : "ဘယ်ဘက်မှ Slide"}</option><option value="slide-right">{en ? "Slide from right" : "ညာဘက်မှ Slide"}</option></select></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-xs">{en ? "Transition in" : "အစ Transition"} · {(selectedClip.transitionIn ?? 0).toFixed(2)}s<input aria-label="Clip fade in" className="w-full accent-primary" type="range" min="0" max="2" step="0.25" value={selectedClip.transitionIn ?? 0} onChange={(event) => updateClipSettings({ transitionIn: Number(event.target.value) })}/></label>
              <label className="space-y-1 text-xs">{en ? "Transition out" : "အဆုံး Transition"} · {(selectedClip.transitionOut ?? 0).toFixed(2)}s<input aria-label="Clip fade out" className="w-full accent-primary" type="range" min="0" max="2" step="0.25" value={selectedClip.transitionOut ?? 0} onChange={(event) => updateClipSettings({ transitionOut: Number(event.target.value) })}/></label>
            </div>
            <div className="flex gap-2"><button type="button" onClick={() => setClips((current) => moveTimelineClip(current, selectedClip.id, -1))} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-border px-2 py-2 text-xs"><ArrowLeft className="h-4 w-4"/>{en ? "Move left" : "ဘယ်ရွှေ့"}</button><button type="button" onClick={() => setClips((current) => moveTimelineClip(current, selectedClip.id, 1))} className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-border px-2 py-2 text-xs"><ArrowRight className="h-4 w-4"/>{en ? "Move right" : "ညာရွှေ့"}</button></div>
          </> : <p className="text-xs text-muted-foreground">{en ? "Select a clip in the timeline." : "Timeline မှ Clip ကို ရွေးပါ။"}</p>}
          <div className="border-t border-border pt-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><label className="flex items-center gap-2 text-xs font-semibold"><Type className="h-4 w-4"/>{en ? "Timed text layers" : "အချိန်သတ်မှတ် စာတန်းများ"}</label><div className="flex flex-wrap gap-2">{captionSegments.length > 0 && <button type="button" onClick={importReviewedCaptions} disabled={totalDuration <= 0} className="rounded-md border border-violet-500/40 px-2 py-1 text-xs font-semibold disabled:opacity-40">{en ? "Import reviewed captions (" + captionSegments.length + ")" : "စစ်ပြီး Caption " + captionSegments.length + " ကြောင်း ထည့်မည်"}</button>}<button type="button" onClick={addTextLayer} className="rounded-md border border-border px-2 py-1 text-xs font-semibold">{en ? "Add text" : "စာတန်းထည့်"}</button></div></div>
            {selectedText ? <div className="space-y-2"><input aria-label="Text content" className="field w-full" value={selectedText.text} onChange={(event) => updateTextLayer({ text: event.target.value })}/><label className="block space-y-1 text-xs">{en ? "Start" : "စတင်ချိန်"} · {selectedText.startAt.toFixed(1)}s<input aria-label="Text start time" className="w-full accent-primary" type="range" min="0" max={Math.max(totalDuration, selectedText.endAt)} step="0.1" value={selectedText.startAt} onChange={(event) => updateTextLayer({ startAt: Number(event.target.value) })}/></label><label className="block space-y-1 text-xs">{en ? "End" : "ပြီးဆုံးချိန်"} · {selectedText.endAt.toFixed(1)}s<input aria-label="Text end time" className="w-full accent-primary" type="range" min={selectedText.startAt + 0.1} max={Math.max(totalDuration, selectedText.endAt, selectedText.startAt + 0.1)} step="0.1" value={selectedText.endAt} onChange={(event) => updateTextLayer({ endAt: Number(event.target.value) })}/></label><div className="grid grid-cols-2 gap-2"><label className="space-y-1 text-xs">{en ? "Font size" : "စာလုံးအရွယ်"}<input aria-label="Text font size" className="w-full accent-primary" type="range" min="12" max="64" value={selectedText.fontSize} onChange={(event) => updateTextLayer({ fontSize: Number(event.target.value) })}/></label><label className="space-y-1 text-xs">{en ? "Color" : "အရောင်"}<input aria-label="Text color" className="h-9 w-full" type="color" value={selectedText.color} onChange={(event) => updateTextLayer({ color: event.target.value })}/></label></div><div className="flex items-center gap-2"><select aria-label="Text position" className="field min-w-0 flex-1" value={selectedText.position} onChange={(event) => updateTextLayer({ position: event.target.value as TextLayer["position"] })}><option value="top">{en ? "Top" : "အပေါ်"}</option><option value="center">{en ? "Center" : "အလယ်"}</option><option value="bottom">{en ? "Bottom" : "အောက်"}</option></select><button type="button" onClick={() => { setTextLayers((current) => current.filter((layer) => layer.id !== selectedText.id)); setSelectedTextId(""); }} className="rounded-md border border-destructive/30 px-3 py-2 text-xs text-destructive">{en ? "Delete" : "ဖျက်"}</button></div></div> : <p className="text-xs text-muted-foreground">{en ? "Add a text layer to place timed titles on the video." : "Video ပေါ်မှာ အချိန်သတ်မှတ် စာတန်းထည့်ရန် စာတန်းအသစ်ထည့်ပါ။"}</p>}
          </div>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-bold">{en ? "Timeline" : "Editing Timeline"}</h3><span className="text-xs text-muted-foreground">{clips.length} {en ? "clips" : "Clip"} · {formatTime(totalDuration)}</span></div>
        <div className="space-y-2">
          <div className="grid grid-cols-[64px_minmax(0,1fr)] items-start gap-2"><span className="pt-2 text-[11px] font-semibold text-muted-foreground">VIDEO</span><div className="flex min-h-14 gap-1 overflow-x-auto rounded-lg bg-secondary/40 p-1">{clips.length ? clips.map((clip, index) => <button type="button" key={clip.id} onClick={() => { setSelectedId(clip.id); const time = getTimelineClipStart(clips, clip.id); playheadRef.current = time; setPlayhead(time); }} className={"min-w-28 flex-1 rounded-md border p-2 text-left text-xs " + (selectedClip?.id === clip.id ? "border-primary bg-primary/15" : "border-border bg-card")}><span className="block truncate font-semibold">{index + 1}. {clip.name}</span><span className="text-muted-foreground">{formatTime(getTimelineClipDuration(clip))}</span></button>) : <span className="p-3 text-xs text-muted-foreground">{en ? "No video clips" : "Video Clip မရှိသေးပါ"}</span>}</div></div>
          <div className="grid grid-cols-[64px_minmax(0,1fr)] items-start gap-2"><span className="pt-2 text-[11px] font-semibold text-muted-foreground">AUDIO</span><div className="min-h-14 space-y-1 rounded-lg bg-secondary/40 p-2">{audioTracks.length ? audioTracks.map((track) => <div key={track.id} className={"flex items-center gap-2 rounded-md border p-2 text-xs " + (activeAudioId === track.id ? "border-emerald-500 bg-emerald-500/15" : "border-emerald-500/30 bg-emerald-500/5")}><AudioLines className="h-4 w-4 shrink-0 text-emerald-600"/><button type="button" onClick={() => setActiveAudioId(track.id)} className="min-w-0 flex-1 truncate text-left">{track.file.name}</button><span className="text-[10px] text-muted-foreground">{formatTime(track.startAt)} · {Math.round(track.volume * 100)}%</span><button type="button" onClick={() => { setAudioTracks((current) => current.filter((item) => item.id !== track.id)); if (activeAudioId === track.id) setActiveAudioId(""); audioElementsRef.current[track.id]?.pause(); const graph = audioGraphRef.current[track.id]; graph?.source.disconnect(); graph?.gain.disconnect(); delete audioGraphRef.current[track.id]; delete audioElementsRef.current[track.id]; URL.revokeObjectURL(track.url); }} className="text-destructive"><Trash2 className="h-4 w-4"/></button></div>) : <span className="text-xs text-muted-foreground">{en ? "Add a music or audio file" : "Music / Audio မထည့်ရသေးပါ"}</span>}</div></div>
          <div className="grid grid-cols-[64px_minmax(0,1fr)] items-start gap-2"><span className="pt-2 text-[11px] font-semibold text-muted-foreground">TEXT</span><div className="flex min-h-12 flex-wrap gap-2 rounded-lg border border-violet-500/30 bg-violet-500/10 p-2 text-xs">{textLayers.length ? textLayers.map((layer) => <button type="button" key={layer.id} onClick={() => { setSelectedTextId(layer.id); playheadRef.current = layer.startAt; setPlayhead(layer.startAt); const position = getTimelineClipAtTime(clips, layer.startAt); if (position) { const targetTime = position.clip.start + position.offset * getClipSpeed(position.clip); if (position.clip.id !== selectedId) { pendingSeekRef.current = targetTime; setSelectedId(position.clip.id); } else if (videoRef.current) videoRef.current.currentTime = targetTime; } }} className={"rounded-md border px-2 py-1 " + (selectedTextId === layer.id ? "border-violet-500 bg-violet-500/20" : "border-violet-500/30")}>{layer.text.slice(0, 28)} · {formatTime(layer.startAt)}–{formatTime(layer.endAt)}</button>) : <span className="p-2 text-muted-foreground">{en ? "No text layers" : "စာတန်းမရှိသေးပါ"}</span>}</div></div>
        </div>
        {selectedAudio && <div className="space-y-2 border-t border-border pt-3"><p className="break-all text-xs font-semibold">{en ? "Audio track settings" : "Audio Track အပြင်အဆင်"} · {selectedAudio.file.name}</p><label className="block space-y-1 text-xs">{en ? "Timeline start" : "Timeline စတင်ချိန်"} · {selectedAudio.startAt.toFixed(1)}s<input aria-label="Audio start time" className="w-full accent-primary" type="range" min="0" max={Math.max(totalDuration + 30, selectedAudio.startAt)} step="0.1" value={selectedAudio.startAt} onChange={(event) => updateAudioSettings(selectedAudio.id, { startAt: Number(event.target.value) })}/></label>{selectedAudio.sourceDuration > 0 && <><label className="block space-y-1 text-xs">{en ? "Trim start" : "Audio အစဖြတ်"} · {selectedAudio.trimStart.toFixed(1)}s<input aria-label="Audio trim start" className="w-full accent-primary" type="range" min="0" max={Math.max(0, selectedAudio.trimEnd - 0.1)} step="0.1" value={selectedAudio.trimStart} onChange={(event) => updateAudioSettings(selectedAudio.id, { trimStart: Number(event.target.value) })}/></label><label className="block space-y-1 text-xs">{en ? "Trim end" : "Audio အဆုံးဖြတ်"} · {selectedAudio.trimEnd.toFixed(1)}s<input aria-label="Audio trim end" className="w-full accent-primary" type="range" min={selectedAudio.trimStart + 0.1} max={selectedAudio.sourceDuration} step="0.1" value={selectedAudio.trimEnd} onChange={(event) => updateAudioSettings(selectedAudio.id, { trimEnd: Number(event.target.value) })}/></label></> }<label className="block space-y-1 text-xs">{en ? "Volume" : "အသံအတိုးအကျယ်"} · {Math.round(selectedAudio.volume * 100)}%<input aria-label="Audio volume" className="w-full accent-primary" type="range" min="0" max="1" step="0.01" value={selectedAudio.volume} onChange={(event) => updateAudioSettings(selectedAudio.id, { volume: Number(event.target.value) })}/></label><div className="grid grid-cols-2 gap-2"><label className="space-y-1 text-xs">{en ? "Fade in" : "အသံတဖြည်းဖြည်းတိုး"} · {selectedAudio.fadeIn.toFixed(1)}s<input aria-label="Audio fade in" className="w-full accent-primary" type="range" min="0" max={Math.max(0, selectedAudio.trimEnd - selectedAudio.trimStart)} step="0.1" value={selectedAudio.fadeIn} onChange={(event) => updateAudioSettings(selectedAudio.id, { fadeIn: Number(event.target.value) })}/></label><label className="space-y-1 text-xs">{en ? "Fade out" : "အသံတဖြည်းဖြည်းလျော့"} · {selectedAudio.fadeOut.toFixed(1)}s<input aria-label="Audio fade out" className="w-full accent-primary" type="range" min="0" max={Math.max(0, selectedAudio.trimEnd - selectedAudio.trimStart)} step="0.1" value={selectedAudio.fadeOut} onChange={(event) => updateAudioSettings(selectedAudio.id, { fadeOut: Number(event.target.value) })}/></label></div></div>}
        {audioTracks.map((track) => <audio key={track.id} ref={(element) => { audioElementsRef.current[track.id] = element; }} src={track.url} preload="metadata" className="hidden" onLoadedMetadata={(event) => updateAudioDuration(track.id, event.currentTarget.duration)}/>)}
      </div>
      </fieldset>
      <canvas ref={exportCanvasRef} className="hidden" aria-hidden="true"/>
      <div className="space-y-3 rounded-xl border border-primary/30 p-3">
        <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-bold">{en ? "Export MP4" : "MP4 ဖိုင်ထုတ်မည်"}</h3><span className="text-xs text-muted-foreground">{en ? "Local · H.264" : "ဖုန်းထဲတွင်သာ · H.264"}</span></div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-xs">{en ? "Resolution" : "Resolution"}<select disabled={exporting} className="field w-full" value={exportResolution} onChange={(event) => setExportResolution(event.target.value as LocalExportResolution)}><option value="720">720p</option><option value="1080">1080p</option><option value="1440">1440p</option><option value="2160">4K / 2160p</option></select></label>
          <label className="space-y-1 text-xs">{en ? "Frame rate" : "FPS"}<select disabled={exporting} className="field w-full" value={exportFps} onChange={(event) => setExportFps(Number(event.target.value) as LocalExportFps)}><option value="24">24 FPS</option><option value="30">30 FPS</option><option value="60">60 FPS</option></select></label>
          <label className="space-y-1 text-xs">{en ? "Video bitrate" : "Video Bitrate"} · {exportBitrate} Mbps<input disabled={exporting} aria-label="Video bitrate" className="w-full accent-primary" type="range" min="2" max="50" step="1" value={exportBitrate} onChange={(event) => setExportBitrate(Number(event.target.value))}/></label>
          <label className="space-y-1 text-xs">{en ? "Audio bitrate" : "Audio Bitrate"}<select disabled={exporting} className="field w-full" value={exportAudioBitrate} onChange={(event) => setExportAudioBitrate(Number(event.target.value))}><option value="128">128 kbps</option><option value="192">192 kbps</option><option value="256">256 kbps</option><option value="320">320 kbps</option></select></label>
        </div>
        <p className="text-xs text-muted-foreground">{en ? "Estimated file size: " : "ခန့်မှန်းဖိုင်အရွယ်အစား: "}<strong>{formatBytes(estimatedExportBytes)}</strong> · {en ? "Maximum 10 minutes / 1 GB. Actual codec support depends on your browser and phone." : "အများဆုံး ၁၀ မိနစ် / 1GB။ Codec ထောက်ပံ့မှုက Browser နဲ့ ဖုန်းပေါ် မူတည်ပါတယ်။"}</p>
        {estimatedExportBytes > 1_073_741_824 && <p className="text-xs text-destructive">{en ? "Estimated output is over 1 GB. Reduce bitrate or duration." : "ခန့်မှန်းဖိုင်အရွယ်အစား 1GB ကျော်နေပါတယ်။ Bitrate သို့မဟုတ် ကြာချိန် လျှော့ပါ။"}</p>}
        {exporting && <div className="space-y-2"><div className="flex justify-between text-xs"><span>{en ? "Rendering locally…" : "ဖုန်းထဲမှာ Render လုပ်နေသည်…"}</span><span className="tabular-nums">{exportProgress}%</span></div><div className="h-2 overflow-hidden rounded-full bg-secondary"><div className="h-full rounded-full bg-primary transition-all" style={{ width: exportProgress + "%" }}/></div></div>}
        <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void renderMp4()} disabled={!projectReady || !clips.length || exporting || totalDuration <= 0 || totalDuration > 600 || estimatedExportBytes <= 0 || estimatedExportBytes > 1_073_741_824} className="esports-action rounded-lg px-4 py-2 text-xs font-bold disabled:opacity-40">{en ? "Export MP4" : "MP4 ထုတ်မည်"}</button>{exporting && <button type="button" onClick={cancelExport} className="rounded-lg border border-destructive/40 px-3 py-2 text-xs font-semibold text-destructive">{en ? "Cancel export" : "Export ပယ်ဖျက်"}</button>}{exportUrl && <a href={exportUrl} download={exportName} className="rounded-lg border border-emerald-500/40 px-3 py-2 text-xs font-semibold text-emerald-600">{en ? "Download MP4" : "MP4 ဒေါင်းလုဒ်"}</a>}</div>
        {exportError && <p role="alert" className="text-xs text-destructive">{exportError}</p>}
        {exportUrl && <video src={exportUrl} controls playsInline className="aspect-video w-full rounded-lg bg-black"/>}
      </div>
      <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs leading-5 text-muted-foreground">
        <p className="font-semibold text-foreground">{en ? "Local editing and MP4 export" : "Local Editing အခြေခံလုပ်ဆောင်ချက်"}</p>
        <p>{en ? "Video clips, trim, split, reorder, timed text and multi-track audio are edited locally. MP4 export prefers WebCodecs H.264/AAC with local OPFS streaming, then falls back only to browser MP4/H.264 MediaRecorder; WebM is never produced. Clip speed, visual filters, fade-through-black transitions, original video audio volume/mute and additional audio-track mixing are supported. Audio synchronization is browser-timed, not sample-accurate. Xiaomi device runtime validation is still required. Selected media is never uploaded." : "Video Clip ထည့်ခြင်း၊ Trim၊ Split၊ အစီအစဉ်ပြောင်းခြင်း၊ အချိန်သတ်မှတ် Text နဲ့ Audio Track အများအပြားကို ဖုန်း Browser ထဲမှာပဲ Edit လုပ်နိုင်ပါတယ်။ MP4 Export မှာ WebCodecs H.264/AAC နဲ့ Local OPFS Streaming ကို အရင်သုံးပြီး မရမှ Browser MP4/H.264 MediaRecorder ကို အစားထိုးသုံးပါတယ်။ WebM မထုတ်ပါ။ Clip Speed၊ Visual Filter၊ Fade Transition၊ မူရင်း Video အသံအတိုးအကျယ်/ပိတ်ခြင်းနဲ့ ထပ်ထည့်ထားတဲ့ Audio Track များ ရောစပ်ခြင်း ပါဝင်ပါတယ်။ Audio Sync က Browser အချိန်ညှိမှုဖြစ်ပြီး Sample-accurate မဟုတ်ပါ။ Xiaomi ဖုန်းပေါ် Runtime စမ်းသပ်မှု ဆက်လိုအပ်ပါသေးတယ်။ Media ဖိုင်တွေကို Server သို့ Upload မလုပ်ပါ။ ရွေးထားတဲ့ Media ဖိုင်တွေကို Server သို့ Upload မလုပ်ပါ။"}
        </p>
      </div>
    </section>
  );
}
