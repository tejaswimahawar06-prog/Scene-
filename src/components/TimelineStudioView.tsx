import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  Layers,
  Music2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scissors,
  Sliders,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import type { AttachedMedia, SceneItem, TimelineClip, TrackId } from '../types';
import { formatBytes, formatTimecode } from '../utils/mediaStore';
import { triggerTactileRipple } from '../utils/ripple';
import {
  drawVideoContain,
  exportMasterVideoWebM,
  exportMixedAudioWav,
  exportSingleMediaFile,
  getTimelineTotalDuration,
  triggerFileDownload,
} from '../utils/timelineExporter';

interface TimelineStudioViewProps {
  scenes: SceneItem[];
  mediaList: AttachedMedia[];
  clips: TimelineClip[];
  onSetClips: React.Dispatch<React.SetStateAction<TimelineClip[]>>;
  onUploadStandaloneMedia: (files: FileList | File[]) => Promise<void>;
  onAddClipFromMedia: (media: AttachedMedia, track?: TrackId) => void;
  onAutoArrangeFromScenes: () => void;
  onRemoveMedia: (mediaId: string) => Promise<void>;
  onArchiveExportToHistory?: (payload: { blob: Blob; filename: string; title: string; notes: string }) => Promise<void>;
}

const TRACKS: { id: TrackId; label: string; kind: 'video' | 'audio'; hint: string }[] = [
  { id: 'V1', label: 'V1 · Main Video', kind: 'video', hint: 'Base scene clips' },
  { id: 'V2', label: 'V2 · Overlay / B-Roll', kind: 'video', hint: 'Layered video' },
  { id: 'A1', label: 'A1 · Soundtrack', kind: 'audio', hint: 'Music & ambience' },
  { id: 'A2', label: 'A2 · Voice / SFX', kind: 'audio', hint: 'Dialogue & effects' },
];

export function TimelineStudioView({
  scenes,
  mediaList,
  clips,
  onSetClips,
  onUploadStandaloneMedia,
  onAddClipFromMedia,
  onAutoArrangeFromScenes,
  onRemoveMedia,
  onArchiveExportToHistory,
}: TimelineStudioViewProps) {
  const [playheadSec, setPlayheadSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [zoomPxPerSec, setZoomPxPerSec] = useState(40);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [mobileStudioTab, setMobileStudioTab] = useState<'timeline' | 'media' | 'export'>('timeline');
  const [exportRes, setExportRes] = useState<'720p' | '1080p'>('720p');
  const [rendering, setRendering] = useState(false);
  const [renderPct, setRenderPct] = useState(0);
  const [renderStatus, setRenderStatus] = useState<string>('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExportUrl, setLastExportUrl] = useState<{ url: string; filename: string; sizeText: string } | null>(null);
  const [binDragOver, setBinDragOver] = useState(false);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoPoolRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const audioPoolRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const playheadRef = useRef(0);
  const isPlayingRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  playheadRef.current = playheadSec;
  isPlayingRef.current = isPlaying;

  const mediaMap = useMemo(() => new Map(mediaList.map((m) => [m.id, m])), [mediaList]);
  const totalDuration = useMemo(() => Math.max(10, getTimelineTotalDuration(clips)), [clips]);
  const actualContentDuration = useMemo(() => getTimelineTotalDuration(clips), [clips]);
  const selectedClip = useMemo(() => clips.find((c) => c.id === selectedClipId) || null, [clips, selectedClipId]);

  // Keep media element pools synced with timeline clips
  useEffect(() => {
    const vPool = videoPoolRef.current;
    const aPool = audioPoolRef.current;
    const activeIds = new Set(clips.map((c) => c.id));

    for (const [id, el] of vPool.entries()) {
      if (!activeIds.has(id)) {
        el.pause();
        el.removeAttribute('src');
        vPool.delete(id);
      }
    }
    for (const [id, el] of aPool.entries()) {
      if (!activeIds.has(id)) {
        el.pause();
        el.removeAttribute('src');
        aPool.delete(id);
      }
    }

    for (const clip of clips) {
      const media = mediaMap.get(clip.mediaId);
      if (!media) continue;
      if (clip.kind === 'video') {
        let vid = vPool.get(clip.id);
        if (!vid || vid.src !== media.objectUrl) {
          vid = document.createElement('video');
          vid.src = media.objectUrl;
          vid.playsInline = true;
          vid.preload = 'auto';
          vPool.set(clip.id, vid);
        }
        vid.muted = clip.muted;
        vid.volume = Math.max(0, Math.min(1, clip.volume));
      } else {
        let aud = aPool.get(clip.id);
        if (!aud || aud.src !== media.objectUrl) {
          aud = new Audio(media.objectUrl);
          aud.preload = 'auto';
          aPool.set(clip.id, aud);
        }
        aud.muted = clip.muted;
        aud.volume = Math.max(0, Math.min(1, clip.volume));
      }
    }
  }, [clips, mediaMap]);

  // Clean up pools on unmount
  useEffect(() => {
    const vPool = videoPoolRef.current;
    const aPool = audioPoolRef.current;
    return () => {
      for (const el of vPool.values()) {
        el.pause();
        el.removeAttribute('src');
      }
      for (const el of aPool.values()) {
        el.pause();
        el.removeAttribute('src');
      }
    };
  }, []);

  const renderPreviewFrame = useCallback(
    (t: number, playing: boolean) => {
      const canvas = previewCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const cw = canvas.width;
      const ch = canvas.height;
      ctx.fillStyle = '#070A10';
      ctx.fillRect(0, 0, cw, ch);

      const v1 = clips.filter((c) => c.kind === 'video' && c.track === 'V1');
      const v2 = clips.filter((c) => c.kind === 'video' && c.track === 'V2');

      const syncVideoTrack = (trackClips: TimelineClip[]) => {
        for (const clip of trackClips) {
          const vid = videoPoolRef.current.get(clip.id);
          if (!vid) continue;
          const isActive = t >= clip.startSec && t < clip.startSec + clip.duration;
          if (isActive) {
            const targetTime = clip.trimStart + (t - clip.startSec);
            if (Math.abs(vid.currentTime - targetTime) > (playing ? 0.28 : 0.06)) {
              try {
                vid.currentTime = targetTime;
              } catch {
                // Ignore seek error
              }
            }
            if (playing && vid.paused) {
              vid.play().catch(() => {});
            } else if (!playing && !vid.paused) {
              vid.pause();
            }
            vid.muted = clip.muted;
            vid.volume = Math.max(0, Math.min(1, clip.volume));
            drawVideoContain(ctx, vid, cw, ch, clip.track === 'V2' ? clip.opacity : 1);
          } else if (!vid.paused) {
            vid.pause();
          }
        }
      };

      syncVideoTrack(v1);
      syncVideoTrack(v2);

      // Sync audio tracks
      for (const clip of clips) {
        if (clip.kind !== 'audio') continue;
        const aud = audioPoolRef.current.get(clip.id);
        if (!aud) continue;
        const isActive = t >= clip.startSec && t < clip.startSec + clip.duration;
        if (isActive && playing && !clip.muted) {
          const targetTime = clip.trimStart + (t - clip.startSec);
          if (Math.abs(aud.currentTime - targetTime) > 0.28) {
            try {
              aud.currentTime = targetTime;
            } catch {
              // Ignore
            }
          }
          // Compute simple fade envelope
          let fadeMult = 1;
          const elapsedInClip = t - clip.startSec;
          const remainInClip = clip.duration - elapsedInClip;
          if (clip.fadeInSec > 0.02 && elapsedInClip < clip.fadeInSec) {
            fadeMult = Math.min(fadeMult, elapsedInClip / clip.fadeInSec);
          }
          if (clip.fadeOutSec > 0.02 && remainInClip < clip.fadeOutSec) {
            fadeMult = Math.min(fadeMult, Math.max(0, remainInClip / clip.fadeOutSec));
          }
          aud.volume = Math.max(0, Math.min(1, clip.volume * fadeMult));
          if (aud.paused) {
            aud.play().catch(() => {});
          }
        } else if (!aud.paused) {
          aud.pause();
        }
      }

      if (clips.length === 0) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
        ctx.font = '500 15px "DM Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Attach video or audio clips on Scene Queue or drop media below to assemble', cw / 2, ch / 2);
      }
    },
    [clips]
  );

  // Render current frame when paused or scrubbing
  useEffect(() => {
    if (!isPlaying) {
      renderPreviewFrame(playheadSec, false);
    }
  }, [isPlaying, playheadSec, renderPreviewFrame]);

  // Active playback loop
  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastWall = performance.now();

    const step = (now: number) => {
      if (!isPlayingRef.current) return;
      const dt = Math.min(0.1, (now - lastWall) / 1000);
      lastWall = now;

      const limit = Math.max(0.1, actualContentDuration);
      const next = playheadRef.current + dt;
      if (next >= limit) {
        setPlayheadSec(0);
        setIsPlaying(false);
        renderPreviewFrame(0, false);
        return;
      }

      setPlayheadSec(next);
      renderPreviewFrame(next, true);
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying, actualContentDuration, renderPreviewFrame]);

  function handleStop() {
    setIsPlaying(false);
    setPlayheadSec(0);
    renderPreviewFrame(0, false);
  }

  function handleTogglePlay() {
    if (actualContentDuration <= 0) return;
    if (playheadSec >= actualContentDuration) {
      setPlayheadSec(0);
    }
    setIsPlaying((prev) => !prev);
  }

  function handleRulerClick(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, e.clientX - rect.left);
    const sec = Math.min(totalDuration, Number((x / zoomPxPerSec).toFixed(2)));
    setPlayheadSec(sec);
    renderPreviewFrame(sec, isPlaying);
  }

  function handleClipPointerDown(e: React.PointerEvent<HTMLDivElement>, clip: TimelineClip) {
    e.stopPropagation();
    setSelectedClipId(clip.id);
    const startX = e.clientX;
    const origStart = clip.startSec;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const rawSec = Math.max(0, origStart + dx / zoomPxPerSec);
      const snapped = Math.round(rawSec * 4) / 4; // 0.25s grid snap
      onSetClips((prev) =>
        prev.map((c) => (c.id === clip.id ? { ...c, startSec: Number(snapped.toFixed(2)) } : c))
      );
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function updateSelectedClip(patch: Partial<TimelineClip>) {
    if (!selectedClipId) return;
    onSetClips((prev) =>
      prev.map((c) => (c.id === selectedClipId ? { ...c, ...patch } : c))
    );
  }

  function deleteClip(clipId: string) {
    onSetClips((prev) => prev.filter((c) => c.id !== clipId));
    if (selectedClipId === clipId) setSelectedClipId(null);
  }

  async function handleMasterVideoExport() {
    if (actualContentDuration <= 0) {
      setExportError('Add at least one clip to the timeline before exporting.');
      return;
    }
    setIsPlaying(false);
    setExportError(null);
    setRendering(true);
    setRenderPct(0);
    setRenderStatus('Preparing video & audio tracks...');

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const width = exportRes === '1080p' ? 1920 : 1280;
      const height = exportRes === '1080p' ? 1080 : 720;
      const blob = await exportMasterVideoWebM({
        clips,
        mediaList,
        width,
        height,
        fps: 30,
        signal: controller.signal,
        onProgress: (pct, cur, tot) => {
          setRenderPct(pct);
          setRenderStatus(`Rendering ${formatTimecode(cur)} / ${formatTimecode(tot)} (${pct}%)`);
        },
      });
      const filename = `scenecue-master-${exportRes}.webm`;
      const url = triggerFileDownload(blob, filename);
      setLastExportUrl({ url, filename, sizeText: formatBytes(blob.size) });
      setRenderStatus(`Master export ready (${formatBytes(blob.size)})`);
      if (onArchiveExportToHistory) {
        onArchiveExportToHistory({
          blob,
          filename,
          title: `Master Video Render (${exportRes})`,
          notes: `Rendered ${clips.length} timeline clips (${formatTimecode(actualContentDuration)}).`,
        }).catch(() => {});
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Master export failed.');
    } finally {
      setRendering(false);
      abortControllerRef.current = null;
    }
  }

  async function handleMasterAudioExport() {
    if (actualContentDuration <= 0) {
      setExportError('Add at least one clip with audio before exporting the audio mix.');
      return;
    }
    setExportError(null);
    setRendering(true);
    setRenderPct(35);
    setRenderStatus('Mixing audio tracks into WAV...');
    try {
      const blob = await exportMixedAudioWav(clips, mediaList);
      const filename = 'scenecue-master-audio.wav';
      const url = triggerFileDownload(blob, filename);
      setLastExportUrl({ url, filename, sizeText: formatBytes(blob.size) });
      setRenderPct(100);
      setRenderStatus(`Audio mixdown ready (${formatBytes(blob.size)})`);
      if (onArchiveExportToHistory) {
        onArchiveExportToHistory({
          blob,
          filename,
          title: 'Master Audio Mixdown (WAV)',
          notes: `Mixed audio layers (${formatTimecode(actualContentDuration)}).`,
        }).catch(() => {});
      }
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Audio mixdown failed.');
    } finally {
      setRendering(false);
    }
  }

  function handleExportProjectJson() {
    const payload = {
      exportedAt: new Date().toISOString(),
      totalDurationSec: actualContentDuration,
      scenes,
      clips,
      media: mediaList.map(({ objectUrl: _omit, ...rest }) => rest),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = triggerFileDownload(blob, 'scenecue-project.json');
    setLastExportUrl({ url, filename: 'scenecue-project.json', sizeText: formatBytes(blob.size) });
    if (onArchiveExportToHistory) {
      onArchiveExportToHistory({
        blob,
        filename: 'scenecue-project.json',
        title: `Project Snapshot (${scenes.length} scenes)`,
        notes: `Exported timeline JSON (${clips.length} clips, ${formatTimecode(actualContentDuration)}).`,
      }).catch(() => {});
    }
  }

  const timelineWidthPx = Math.max(460, Math.ceil(totalDuration * zoomPxPerSec));
  const rulerTicks = useMemo(() => {
    const step = zoomPxPerSec >= 55 ? 1 : zoomPxPerSec >= 28 ? 2 : 5;
    const ticks: number[] = [];
    for (let s = 0; s <= totalDuration; s += step) {
      ticks.push(s);
    }
    return ticks;
  }, [totalDuration, zoomPxPerSec]);

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Top Preview Monitor & Master Export Hub */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
        {/* 16:9 Synchronized Canvas Preview */}
        <div
          className={`lg:col-span-7 bg-[#141A26]/90 backdrop-blur-sm border border-white/[0.08] rounded-xl overflow-hidden flex-col ${
            mobileStudioTab === 'media' ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 sm:gap-3 bg-[#101521]">
            <div className="flex items-center gap-2 text-xs min-w-0">
              <span className="font-semibold text-white truncate">
                <span className="hidden sm:inline">Synchronized </span>Program Monitor
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="font-mono tabular-nums text-sky-300 whitespace-nowrap">
                {formatTimecode(playheadSec)} / {formatTimecode(actualContentDuration)}
              </span>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  handleTogglePlay();
                }}
                disabled={actualContentDuration <= 0 || rendering}
                className="btn-tactile inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 rounded-lg hover:bg-sky-300 disabled:opacity-45 whitespace-nowrap"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  handleStop();
                }}
                className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.12] whitespace-nowrap"
              >
                <Square className="w-3 h-3" />
                Stop
              </button>
            </div>
          </div>

          <div className="p-2.5 sm:p-3 bg-[#070A10] flex-1 flex items-center justify-center">
            <canvas
              ref={previewCanvasRef}
              width={960}
              height={540}
              className="w-full aspect-video rounded-lg border border-white/[0.07] bg-black"
            />
          </div>
        </div>

        {/* Mobile Video Editor Mode Switcher (Phone-only) */}
        <div
          role="tablist"
          aria-label="Mobile video editor panels"
          className="md:hidden grid grid-cols-3 gap-1 p-1 bg-[#101521] border border-white/[0.08] rounded-xl"
        >
          {(
            [
              { id: 'timeline', label: `Timeline (${clips.length})` },
              { id: 'media', label: `Media (${mediaList.length})` },
              { id: 'export', label: 'Export Video' },
            ] as const
          ).map((tab) => {
            const active = mobileStudioTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={(e) => {
                  triggerTactileRipple(e);
                  setMobileStudioTab(tab.id);
                }}
                className={`btn-tactile py-2 px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-sky-500/20 text-white border border-sky-400/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Master Export Hub */}
        <div
          className={`lg:col-span-5 bg-[#141A26]/90 backdrop-blur-sm border border-white/[0.08] rounded-xl p-4 sm:p-5 flex-col justify-between space-y-4 ${
            mobileStudioTab === 'export' ? 'flex' : 'hidden md:flex'
          }`}
        >
          <div className="space-y-3">
            <div>
              <h1 className="text-base font-semibold text-white">Master Assembly &amp; Export</h1>
              <p className="text-xs text-slate-400 mt-0.5">
                Render all synchronized video tracks (`V1` + `V2`) and mixed audio layers (`A1` + `A2`) directly to your computer.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-lg bg-[#0B0F17] border border-white/[0.07]">
                <div className="text-slate-400">Timeline Length</div>
                <div className="font-mono text-sm font-semibold text-white tabular-nums mt-0.5">
                  {formatTimecode(actualContentDuration)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#0B0F17] border border-white/[0.07]">
                <div className="text-slate-400">Active Clips</div>
                <div className="font-mono text-sm font-semibold text-white tabular-nums mt-0.5">
                  {clips.length} layers
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="export-res" className="block text-xs font-medium text-slate-300 mb-1.5">
                Master Video Resolution (30 FPS WebM)
              </label>
              <select
                id="export-res"
                value={exportRes}
                onChange={(e) => setExportRes(e.target.value as '720p' | '1080p')}
                disabled={rendering}
                className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0B0F17] px-3 py-2 text-xs text-white"
              >
                <option value="720p">1280 × 720 (HD · Fast Render)</option>
                <option value="1080p">1920 × 1080 (Full HD)</option>
              </select>
            </div>

            {rendering && (
              <div className="space-y-2 p-3 rounded-lg bg-[#0B0F17] border border-sky-400/30">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-sky-300 font-medium">{renderStatus}</span>
                  <button
                    type="button"
                    onClick={() => abortControllerRef.current?.abort()}
                    className="text-red-400 hover:underline font-medium"
                  >
                    Cancel
                  </button>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="queue-progress-fill h-full bg-gradient-to-r from-sky-400 to-emerald-400 rounded-full"
                    style={{ width: `${renderPct}%` }}
                  />
                </div>
              </div>
            )}

            {exportError && (
              <p className="text-xs font-medium text-red-400" role="alert">
                {exportError}
              </p>
            )}

            {lastExportUrl && !rendering && (
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-400/30 flex flex-wrap items-center justify-between gap-2 confirm-flash">
                <div className="text-xs">
                  <div className="font-semibold text-emerald-300">Ready: {lastExportUrl.filename}</div>
                  <div className="text-slate-400 tabular-nums">{lastExportUrl.sizeText}</div>
                </div>
                <a
                  href={lastExportUrl.url}
                  download={lastExportUrl.filename}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={triggerTactileRipple}
                  className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-emerald-400 rounded-lg hover:bg-emerald-300 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Save File
                </a>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <button
              type="button"
              disabled={rendering || actualContentDuration <= 0}
              onClick={(e) => {
                triggerTactileRipple(e);
                handleMasterVideoExport();
              }}
              className="btn-tactile w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-slate-950 bg-sky-400 rounded-lg hover:bg-sky-300 disabled:opacity-45 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Render &amp; Export Master Video (.webm)
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={rendering || actualContentDuration <= 0}
                onClick={(e) => {
                  triggerTactileRipple(e);
                  handleMasterAudioExport();
                }}
                className="btn-tactile inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-100 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.12] disabled:opacity-45 whitespace-nowrap"
              >
                <Music2 className="w-3.5 h-3.5 text-cyan-300" />
                Export Audio (.wav)
              </button>
              <button
                type="button"
                disabled={clips.length === 0}
                onClick={(e) => {
                  triggerTactileRipple(e);
                  handleExportProjectJson();
                }}
                className="btn-tactile inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-100 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.12] disabled:opacity-45 whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5 text-slate-400" />
                Project JSON
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Multi-Track Visual Timeline Editor */}
      <section
        className={`bg-[#141A26]/90 backdrop-blur-sm border border-white/[0.08] rounded-xl overflow-hidden ${
          mobileStudioTab === 'timeline' ? 'block' : 'hidden md:block'
        }`}
      >
        <div className="px-3.5 sm:px-5 py-3 sm:py-3.5 border-b border-white/[0.08] flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 sm:gap-4 bg-[#101521]">
          <div>
            <h2 className="text-sm font-semibold text-white">Multi-Track Arrangement Timeline</h2>
            <p className="hidden sm:block text-xs text-slate-400">
              Drag clips horizontally to adjust sync, click the ruler to scrub, or select any clip to trim &amp; mix volume.
            </p>
            <p className="sm:hidden text-[11px] text-slate-400 mt-0.5">
              Tap ruler to scrub · Tap any clip below to move, trim, or mute
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-slate-400">
              <span>Zoom</span>
              <input
                type="range"
                min={18}
                max={85}
                value={zoomPxPerSec}
                onChange={(e) => setZoomPxPerSec(Number(e.target.value))}
                className="w-20 sm:w-24 accent-sky-400 cursor-pointer"
              />
            </label>

            <button
              type="button"
              onClick={(e) => {
                triggerTactileRipple(e);
                onAutoArrangeFromScenes();
              }}
              className="btn-tactile inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-100 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.12] whitespace-nowrap"
            >
              <Wand2 className="w-3.5 h-3.5 text-sky-300" />
              <span className="sm:hidden">Auto-Sequence</span>
              <span className="hidden sm:inline">Auto-Sequence Scene Clips</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                triggerTactileRipple(e);
                setMobileStudioTab('media');
              }}
              className="md:hidden btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 rounded-lg whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Clip
            </button>

            <button
              type="button"
              disabled={clips.length === 0}
              onClick={(e) => {
                triggerTactileRipple(e);
                onSetClips([]);
                setSelectedClipId(null);
              }}
              className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/10 rounded-lg disabled:opacity-40 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear Timeline</span>
              <span className="sm:hidden">Clear</span>
            </button>
          </div>
        </div>

        <div className="flex overflow-x-auto relative select-none">
          {/* Fixed Track Labels Column (compact on phone so 83%+ of screen shows tracks) */}
          <div className="w-14 sm:w-32 md:w-44 shrink-0 bg-[#101521] border-r border-white/[0.08] z-10 sticky left-0">
            <div className="h-8 border-b border-white/[0.08] px-2 sm:px-3 flex items-center text-[10px] sm:text-[11px] font-mono text-slate-500">
              <span className="sm:hidden">TRK</span>
              <span className="hidden sm:inline">TIMECODE</span>
            </div>
            {TRACKS.map((track) => (
              <div
                key={track.id}
                className="h-16 border-b border-white/[0.06] px-2 sm:px-3 flex flex-col justify-center"
              >
                <div className="sm:hidden flex flex-col items-center gap-0.5 text-center">
                  {track.kind === 'video' ? (
                    <Film className="w-3.5 h-3.5 text-sky-400" />
                  ) : (
                    <Music2 className="w-3.5 h-3.5 text-cyan-300" />
                  )}
                  <span className="text-[11px] font-mono font-bold text-white">{track.id}</span>
                </div>
                <div className="hidden sm:block text-xs font-semibold text-white truncate">{track.label}</div>
                <div className="hidden sm:block text-[11px] text-slate-500 truncate">{track.hint}</div>
              </div>
            ))}
          </div>

          {/* Scrollable Tracks & Time Ruler */}
          <div className="relative flex-1" style={{ minWidth: `${timelineWidthPx}px` }}>
            {/* Time Ruler */}
            <div
              onClick={handleRulerClick}
              className="h-8 border-b border-white/[0.08] bg-[#0B0F17] relative cursor-pointer"
            >
              {rulerTicks.map((sec) => (
                <div
                  key={sec}
                  className="absolute top-0 bottom-0 border-l border-white/[0.1] pl-1 text-[10px] font-mono tabular-nums text-slate-400 flex items-center pointer-events-none"
                  style={{ left: `${sec * zoomPxPerSec}px` }}
                >
                  {formatTimecode(sec).slice(0, 5)}
                </div>
              ))}
            </div>

            {/* Tracks */}
            {TRACKS.map((track) => {
              const trackClips = clips.filter((c) => c.track === track.id);
              return (
                <div
                  key={track.id}
                  className="h-16 border-b border-white/[0.06] relative bg-[#0B0F17]/55"
                >
                  {trackClips.map((clip) => {
                    const media = mediaMap.get(clip.mediaId);
                    const isSelected = clip.id === selectedClipId;
                    const leftPx = clip.startSec * zoomPxPerSec;
                    const widthPx = Math.max(38, clip.duration * zoomPxPerSec);
                    const isVideo = clip.kind === 'video';

                    return (
                      <div
                        key={clip.id}
                        onPointerDown={(e) => handleClipPointerDown(e, clip)}
                        style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                        title={`${clip.label} (${formatTimecode(clip.duration)}) — Drag to move`}
                        className={`absolute top-1.5 bottom-1.5 rounded-lg px-2 py-1 cursor-grab active:cursor-grabbing overflow-hidden border transition-shadow flex flex-col justify-between ${
                          isSelected
                            ? 'ring-2 ring-sky-300 border-sky-300 z-10'
                            : isVideo
                            ? 'bg-sky-500/20 border-sky-400/45 hover:border-sky-300/80'
                            : 'bg-cyan-500/20 border-cyan-400/45 hover:border-cyan-300/80'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-white truncate">
                          <span className="truncate">{clip.label}</span>
                          <span className="font-mono text-[10px] text-slate-300 tabular-nums shrink-0">
                            {clip.duration.toFixed(1)}s
                          </span>
                        </div>

                        {!isVideo && media?.waveform && media.waveform.length > 0 ? (
                          <div className="flex items-end gap-[2px] h-5 opacity-80" aria-hidden="true">
                            {media.waveform.map((amp, i) => (
                              <span
                                key={i}
                                className="flex-1 rounded-sm bg-cyan-300/75"
                                style={{ height: `${Math.max(18, Math.round(amp * 100))}%` }}
                              />
                            ))}
                          </div>
                        ) : (
                          <div className="flex items-center justify-between text-[10px] font-mono text-slate-300/80 tabular-nums">
                            <span>@{clip.startSec.toFixed(1)}s</span>
                            {clip.muted && <span className="text-red-300">Muted</span>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* Playhead Needle */}
            <div
              className="absolute top-0 bottom-0 w-0.5 bg-sky-300 pointer-events-none z-20"
              style={{ left: `${playheadSec * zoomPxPerSec}px` }}
            >
              <div className="w-2.5 h-2.5 -ml-[4px] bg-sky-300 rotate-45 rounded-[1px]" />
            </div>
          </div>
        </div>

        {/* Selected Clip Trim, Mix & Export Inspector */}
        {selectedClip && (
          <div className="p-3.5 sm:p-4 bg-[#101521] border-t border-white/[0.08] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
              <div className="flex items-center gap-2 text-xs min-w-0">
                <Sliders className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span className="font-semibold text-white truncate">Clip: {selectedClip.label}</span>
                <span className="text-slate-400 font-mono tabular-nums whitespace-nowrap">
                  ({selectedClip.sourceDuration.toFixed(1)}s)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {mediaMap.get(selectedClip.mediaId) && (
                  <button
                    type="button"
                    onClick={(e) => {
                      triggerTactileRipple(e);
                      const m = mediaMap.get(selectedClip.mediaId);
                      if (m) exportSingleMediaFile(m);
                    }}
                    className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-300 bg-sky-500/10 border border-sky-400/25 rounded-lg hover:bg-sky-500/20"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Clip
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    triggerTactileRipple(e);
                    deleteClip(selectedClip.id);
                  }}
                  className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-400 bg-white/[0.05] border border-white/[0.1] rounded-lg hover:bg-red-500/15"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove
                </button>
              </div>
            </div>

            {/* Mobile Touch-Friendly Nudge & Quick Trim Bar */}
            <div className="md:hidden grid grid-cols-2 gap-2">
              <div className="flex items-center justify-between gap-1 p-1.5 rounded-lg bg-[#0B0F17] border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() =>
                    updateSelectedClip({
                      startSec: Math.max(0, Number((selectedClip.startSec - 0.25).toFixed(2))),
                    })
                  }
                  className="p-2 rounded bg-white/[0.06] text-slate-200 active:scale-95"
                  aria-label="Move clip earlier by 0.25s"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <div className="text-center">
                  <div className="text-[10px] text-slate-400">Move</div>
                  <div className="text-[11px] font-mono text-white tabular-nums">
                    @{selectedClip.startSec.toFixed(2)}s
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateSelectedClip({
                      startSec: Number((selectedClip.startSec + 0.25).toFixed(2)),
                    })
                  }
                  className="p-2 rounded bg-white/[0.06] text-slate-200 active:scale-95"
                  aria-label="Move clip later by 0.25s"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-1 p-1.5 rounded-lg bg-[#0B0F17] border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => {
                    const maxDur = Math.max(0.25, selectedClip.sourceDuration - selectedClip.trimStart);
                    updateSelectedClip({
                      duration: Math.max(0.25, Math.min(maxDur, Number((selectedClip.duration - 0.5).toFixed(2)))),
                    });
                  }}
                  className="px-2.5 py-2 rounded bg-white/[0.06] text-xs font-mono text-slate-200 active:scale-95"
                  aria-label="Shorten clip duration by 0.5s"
                >
                  -0.5s
                </button>
                <div className="text-center">
                  <div className="text-[10px] text-slate-400">Length</div>
                  <div className="text-[11px] font-mono text-white tabular-nums">
                    {selectedClip.duration.toFixed(1)}s
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const maxDur = Math.max(0.25, selectedClip.sourceDuration - selectedClip.trimStart);
                    updateSelectedClip({
                      duration: Math.max(0.25, Math.min(maxDur, Number((selectedClip.duration + 0.5).toFixed(2)))),
                    });
                  }}
                  className="px-2.5 py-2 rounded bg-white/[0.06] text-xs font-mono text-slate-200 active:scale-95"
                  aria-label="Extend clip duration by 0.5s"
                >
                  +0.5s
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Track</label>
                <select
                  value={selectedClip.track}
                  onChange={(e) => updateSelectedClip({ track: e.target.value as TrackId })}
                  className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0B0F17] px-2.5 py-1.5 text-white"
                >
                  {selectedClip.kind === 'video' ? (
                    <>
                      <option value="V1">V1 · Main Video</option>
                      <option value="V2">V2 · Overlay</option>
                    </>
                  ) : (
                    <>
                      <option value="A1">A1 · Soundtrack</option>
                      <option value="A2">A2 · Voice / SFX</option>
                    </>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Start (sec)</label>
                <input
                  type="number"
                  step={0.25}
                  min={0}
                  value={selectedClip.startSec}
                  onChange={(e) => updateSelectedClip({ startSec: Math.max(0, Number(e.target.value) || 0) })}
                  className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0B0F17] px-2.5 py-1.5 font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">
                  <span className="inline-flex items-center gap-1"><Scissors className="w-3 h-3" /> Trim In (s)</span>
                </label>
                <input
                  type="number"
                  step={0.25}
                  min={0}
                  max={Math.max(0, selectedClip.sourceDuration - 0.5)}
                  value={selectedClip.trimStart}
                  onChange={(e) => {
                    const trim = Math.max(0, Math.min(selectedClip.sourceDuration - 0.25, Number(e.target.value) || 0));
                    const maxDur = Math.max(0.25, selectedClip.sourceDuration - trim);
                    updateSelectedClip({ trimStart: trim, duration: Math.min(selectedClip.duration, maxDur) });
                  }}
                  className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0B0F17] px-2.5 py-1.5 font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Duration (s)</label>
                <input
                  type="number"
                  step={0.25}
                  min={0.25}
                  max={Math.max(0.25, selectedClip.sourceDuration - selectedClip.trimStart)}
                  value={selectedClip.duration}
                  onChange={(e) => {
                    const maxDur = Math.max(0.25, selectedClip.sourceDuration - selectedClip.trimStart);
                    updateSelectedClip({ duration: Math.max(0.25, Math.min(maxDur, Number(e.target.value) || 1)) });
                  }}
                  className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0B0F17] px-2.5 py-1.5 font-mono text-white"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Volume ({Math.round(selectedClip.volume * 100)}%)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={selectedClip.volume}
                    onChange={(e) => updateSelectedClip({ volume: Number(e.target.value) })}
                    className="w-full accent-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => updateSelectedClip({ muted: !selectedClip.muted })}
                    className="p-1.5 rounded bg-white/[0.06] border border-white/[0.1] text-slate-200"
                    title={selectedClip.muted ? 'Unmute' : 'Mute'}
                  >
                    {selectedClip.muted ? <VolumeX className="w-3.5 h-3.5 text-red-400" /> : <Volume2 className="w-3.5 h-3.5 text-sky-300" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Fade In / Out (s)</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="number"
                    step={0.25}
                    min={0}
                    max={5}
                    value={selectedClip.fadeInSec}
                    onChange={(e) => updateSelectedClip({ fadeInSec: Math.max(0, Number(e.target.value) || 0) })}
                    title="Fade In seconds"
                    className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0B0F17] px-2 py-1.5 font-mono text-white"
                  />
                  <input
                    type="number"
                    step={0.25}
                    min={0}
                    max={5}
                    value={selectedClip.fadeOutSec}
                    onChange={(e) => updateSelectedClip({ fadeOutSec: Math.max(0, Number(e.target.value) || 0) })}
                    title="Fade Out seconds"
                    className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0B0F17] px-2 py-1.5 font-mono text-white"
                  />
                </div>
              </div>

              {selectedClip.kind === 'video' && (
                <div>
                  <label className="block text-slate-400 mb-1">Overlay Opacity ({Math.round(selectedClip.opacity * 100)}%)</label>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={selectedClip.opacity}
                    onChange={(e) => updateSelectedClip({ opacity: Number(e.target.value) })}
                    className="w-full accent-sky-400 mt-2"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Media Library & Individual Clip / Soundtrack Exporter */}
      <section
        className={`bg-[#141A26]/90 backdrop-blur-sm border border-white/[0.08] rounded-xl p-3.5 sm:p-5 space-y-4 ${
          mobileStudioTab === 'media' ? 'block' : 'hidden md:block'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 sm:gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">Media Bin &amp; Clip / Soundtrack Exports</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Drop additional B-roll videos, voiceovers, or soundtracks here, place them onto any timeline track, or export individual files.
            </p>
          </div>

          <label className="btn-tactile w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3.5 py-2.5 sm:py-2 text-xs font-semibold text-slate-950 bg-white rounded-lg hover:bg-slate-200 cursor-pointer whitespace-nowrap shrink-0">
            <Upload className="w-3.5 h-3.5" />
            Upload Video / Audio Files
            <input
              type="file"
              accept="video/*,audio/*"
              multiple
              className="sr-only"
              onChange={(e) => {
                if (e.target.files) {
                  onUploadStandaloneMedia(e.target.files);
                  e.target.value = '';
                }
              }}
            />
          </label>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setBinDragOver(true);
          }}
          onDragLeave={() => setBinDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setBinDragOver(false);
            if (e.dataTransfer.files?.length) {
              onUploadStandaloneMedia(e.dataTransfer.files);
            }
          }}
          className={`rounded-xl border border-dashed p-4 transition-colors ${
            binDragOver ? 'border-sky-400 bg-sky-500/10' : 'border-white/[0.12] bg-[#0B0F17]/60'
          }`}
        >
          {mediaList.length === 0 ? (
            <div className="text-center py-6 text-xs text-slate-400">
              No video clips or soundtracks uploaded yet. Drag &amp; drop MP4, WebM, MP3, or WAV files here—or attach them directly on any scene card.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {mediaList.map((media) => {
                const isVideo = media.kind === 'video';
                const linkedScene = scenes.find((s) => s.id === media.sceneId);
                return (
                  <div
                    key={media.id}
                    className="rounded-lg bg-[#141A26] border border-white/[0.08] p-3 flex flex-col justify-between gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        {isVideo ? (
                          <Film className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
                        ) : (
                          <Music2 className="w-4 h-4 text-cyan-300 mt-0.5 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate" title={media.name}>
                            {media.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-400 tabular-nums mt-0.5">
                            {formatTimecode(media.duration)} · {formatBytes(media.size)}
                            {linkedScene ? ` · ${linkedScene.timestamp}` : ''}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          onRemoveMedia(media.id);
                        }}
                        aria-label={`Delete ${media.name}`}
                        className="btn-tactile p-1 text-slate-400 hover:text-red-400 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/[0.06]">
                      {isVideo ? (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              triggerTactileRipple(e);
                              onAddClipFromMedia(media, 'V1');
                            }}
                            className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-100 bg-white/[0.06] border border-white/[0.1] rounded hover:bg-white/[0.12]"
                          >
                            <Plus className="w-3 h-3" /> V1
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              triggerTactileRipple(e);
                              onAddClipFromMedia(media, 'V2');
                            }}
                            className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-100 bg-white/[0.06] border border-white/[0.1] rounded hover:bg-white/[0.12]"
                          >
                            <Plus className="w-3 h-3" /> V2
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              triggerTactileRipple(e);
                              onAddClipFromMedia(media, 'A1');
                            }}
                            className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-100 bg-white/[0.06] border border-white/[0.1] rounded hover:bg-white/[0.12]"
                          >
                            <Plus className="w-3 h-3" /> A1
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              triggerTactileRipple(e);
                              onAddClipFromMedia(media, 'A2');
                            }}
                            className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-100 bg-white/[0.06] border border-white/[0.1] rounded hover:bg-white/[0.12]"
                          >
                            <Plus className="w-3 h-3" /> A2
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          exportSingleMediaFile(media);
                        }}
                        className="btn-tactile ml-auto inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-sky-300 bg-sky-500/10 border border-sky-400/25 rounded hover:bg-sky-500/20"
                      >
                        <Download className="w-3 h-3" />
                        Export Clip
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
