import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Bot, Clapperboard, Code2, Download, ExternalLink, EyeOff, Film, History, Layers, Link2, Menu, Music2, PanelLeftClose, PanelLeftOpen, PanelRight, Scissors, Snowflake, Sparkles, Tv2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { AIToolMapping, AppStatePayload, AttachedMedia, BundleFile, HistoryEntry, SavedCreationItem, SceneItem, TimelineClip, TrackId, WorkspaceTab } from './types';
import { createZipBlob } from './utils/zip';
import { triggerTactileRipple } from './utils/ripple';
import { getExternalLinkAttrs, isRunningInIframe, readInitialOpenInSameTab, saveOpenInSameTab } from './utils/externalLinks';
import {
  localAddHistory,
  localClearHistory,
  localClearScenes,
  localDeleteHistory,
  localDeleteScene,
  localDeleteTool,
  localGetState,
  localParseScenes,
  localResetSample,
  localRestoreHistory,
  localSaveTool,
  localToggleScene,
  localUpdateScene,
} from './utils/localStateFallback';
import {
  deleteMediaRecord,
  deleteVaultItem,
  getVaultBlob,
  inspectMediaFile,
  loadAllMedia,
  loadTimelineClips,
  loadVaultItems,
  parseTimestampStartSeconds,
  saveMediaFile,
  saveTimelineClips,
  saveVaultFile,
  saveVaultTextCreation,
} from './utils/mediaStore';
import { SnowAmbientLayer, type AmbientMode } from './components/SnowAmbientLayer';
import { SceneCueLogo } from './components/SceneCueLogo';
import { SceneQueueView } from './components/SceneQueueView';
import { TimelineStudioView } from './components/TimelineStudioView';
import { HistoryVaultView } from './components/HistoryVaultView';
import { ToolSettingsView } from './components/ToolSettingsView';
import { SidePanelPreviewView } from './components/SidePanelPreviewView';
import { LocalBundleView } from './components/LocalBundleView';
import { DownloadModal } from './components/DownloadModal';
import { LogoModal } from './components/LogoModal';

const STORAGE_MODE_KEY = 'scenecue_ambient_mode';
const STORAGE_AUTO_KEY = 'scenecue_ambient_auto';
const AUTO_CYCLE_MS = 3 * 60 * 1000;

const MODE_LABELS: Record<AmbientMode, string> = {
  snow: 'Snow',
  dust: 'Floating Dust',
  grain: 'Film Grain',
  off: 'Off',
};

function readInitialMode(): AmbientMode {
  if (typeof window === 'undefined') return 'snow';
  const stored = window.localStorage.getItem(STORAGE_MODE_KEY);
  if (stored === 'snow' || stored === 'dust' || stored === 'grain' || stored === 'off') return stored;
  if (stored === 'mist') return 'dust';
  return 'snow';
}

function readInitialAuto(): boolean {
  if (typeof window === 'undefined') return true;
  const stored = window.localStorage.getItem(STORAGE_AUTO_KEY);
  if (stored === 'false') return false;
  return true;
}

const NAV_ITEMS: { id: WorkspaceTab; label: string; icon: typeof Layers }[] = [
  { id: 'queue', label: 'Scene Queue', icon: Layers },
  { id: 'timeline', label: 'Timeline & Export', icon: Clapperboard },
  { id: 'history', label: 'History & Vault', icon: History },
  { id: 'tools', label: 'AI Tool Links', icon: Link2 },
  { id: 'preview', label: 'Side Panel Preview', icon: PanelRight },
  { id: 'bundle', label: 'Local Setup & Code', icon: Code2 },
];

function trackEndSec(clips: TimelineClip[], track: TrackId): number {
  return clips
    .filter((c) => c.track === track)
    .reduce((max, c) => Math.max(max, c.startSec + c.duration), 0);
}

function hasOverlap(clips: TimelineClip[], track: TrackId, start: number, duration: number): boolean {
  const end = start + duration;
  return clips.some(
    (c) => c.track === track && c.startSec < end - 0.05 && c.startSec + c.duration > start + 0.05
  );
}

function appendMediaClipToTimeline(
  prevClips: TimelineClip[],
  media: AttachedMedia,
  preferredTrack?: TrackId,
  linkedSceneTimestamp?: string
): TimelineClip[] {
  const dur = Math.max(0.5, media.duration || 5);
  let track: TrackId;
  let startSec = 0;

  if (preferredTrack) {
    track = preferredTrack;
    startSec = trackEndSec(prevClips, track);
  } else if (media.kind === 'video') {
    track = 'V1';
    startSec = trackEndSec(prevClips, 'V1');
  } else {
    const parsedStart = linkedSceneTimestamp ? parseTimestampStartSeconds(linkedSceneTimestamp) : null;
    if (parsedStart !== null) {
      if (!hasOverlap(prevClips, 'A1', parsedStart, dur)) {
        track = 'A1';
        startSec = parsedStart;
      } else if (!hasOverlap(prevClips, 'A2', parsedStart, dur)) {
        track = 'A2';
        startSec = parsedStart;
      } else {
        track = 'A1';
        startSec = trackEndSec(prevClips, 'A1');
      }
    } else {
      track = 'A1';
      startSec = trackEndSec(prevClips, 'A1');
    }
  }

  const clip: TimelineClip = {
    id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    mediaId: media.id,
    sceneId: media.sceneId,
    track,
    label: media.name,
    kind: media.kind,
    startSec: Math.round(startSec * 4) / 4,
    trimStart: 0,
    duration: dur,
    sourceDuration: dur,
    volume: 1,
    muted: false,
    fadeInSec: 0,
    fadeOutSec: 0,
    opacity: 1,
  };

  return [...prevClips, clip];
}

const ACTIVE_TAB_SESSION_KEY = 'scenecue_active_tab';

function readInitialActiveTab(): WorkspaceTab {
  if (typeof window === 'undefined') return 'queue';
  try {
    const saved = window.sessionStorage.getItem(ACTIVE_TAB_SESSION_KEY);
    if (saved === 'queue' || saved === 'timeline' || saved === 'history' || saved === 'tools' || saved === 'preview' || saved === 'bundle') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'queue';
}

const DESKTOP_SIDEBAR_KEY = 'scenecue_sidebar_collapsed';

function readInitialDesktopCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(DESKTOP_SIDEBAR_KEY) === 'true';
  } catch {
    return false;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(readInitialActiveTab);
  const [tabHistory, setTabHistory] = useState<WorkspaceTab[]>(() => {
    const initial = readInitialActiveTab();
    return initial === 'queue' ? ['queue'] : ['queue', initial];
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState<boolean>(readInitialDesktopCollapsed);
  const [scenes, setScenes] = useState<SceneItem[]>([]);
  const [tools, setTools] = useState<AIToolMapping[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [bundleFiles, setBundleFiles] = useState<BundleFile[]>([]);
  const [mediaList, setMediaList] = useState<AttachedMedia[]>([]);
  const [vaultItems, setVaultItems] = useState<SavedCreationItem[]>([]);
  const [clips, setClips] = useState<TimelineClip[]>(() => loadTimelineClips());
  const [projectUpdatedAt, setProjectUpdatedAt] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [ambientMode, setAmbientMode] = useState<AmbientMode>(readInitialMode);
  const [autoCycle, setAutoCycle] = useState<boolean>(readInitialAuto);
  const [openInSameTab, setOpenInSameTab] = useState<boolean>(readInitialOpenInSameTab);
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [logoModalOpen, setLogoModalOpen] = useState(false);
  const [recentlyAddedIds, setRecentlyAddedIds] = useState<string[]>([]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(ACTIVE_TAB_SESSION_KEY, activeTab);
    } catch {
      // Ignore storage errors
    }
  }, [activeTab]);

  useEffect(() => {
    try {
      window.localStorage.setItem(DESKTOP_SIDEBAR_KEY, String(desktopSidebarCollapsed));
    } catch {
      // Ignore storage errors
    }
  }, [desktopSidebarCollapsed]);

  const navigateToTab = useCallback((nextTab: WorkspaceTab) => {
    setMobileSidebarOpen(false);
    setActiveTab((prev) => {
      if (prev === nextTab) return prev;
      setTabHistory((stack) => {
        if (nextTab === 'queue') return ['queue'];
        const trimmed = stack[stack.length - 1] === nextTab ? stack : [...stack.slice(-29), nextTab];
        return trimmed;
      });
      return nextTab;
    });
  }, []);

  const canGoBack = activeTab !== 'queue';
  const previousTab: WorkspaceTab | null = canGoBack
    ? tabHistory.length > 1
      ? tabHistory[tabHistory.length - 2]
      : 'queue'
    : null;
  const previousTabLabel = previousTab
    ? NAV_ITEMS.find((item) => item.id === previousTab)?.label || 'Scene Queue'
    : 'Scene Queue';

  const handleGoBack = useCallback(() => {
    setMobileSidebarOpen(false);
    if (activeTab === 'queue') return;
    if (tabHistory.length > 1) {
      const target = tabHistory[tabHistory.length - 2];
      setTabHistory((stack) => (target === 'queue' ? ['queue'] : stack.slice(0, -1)));
      setActiveTab(target);
      return;
    }
    setTabHistory(['queue']);
    setActiveTab('queue');
  }, [tabHistory, activeTab]);

  useEffect(() => {
    saveOpenInSameTab(openInSameTab);
  }, [openInSameTab]);

  useEffect(() => {
    loadAllMedia()
      .then((loaded) => setMediaList(loaded))
      .catch((err) => console.error('Failed to restore media library:', err));
    loadVaultItems()
      .then((loaded) => setVaultItems(loaded))
      .catch((err) => console.error('Failed to restore vault files:', err));
  }, []);

  useEffect(() => {
    saveTimelineClips(clips);
  }, [clips]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_MODE_KEY, ambientMode);
    } catch {
      // Ignore storage quota errors
    }
  }, [ambientMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_AUTO_KEY, String(autoCycle));
    } catch {
      // Ignore storage quota errors
    }
  }, [autoCycle]);

  useEffect(() => {
    if (!autoCycle) return;
    const timer = window.setInterval(() => {
      setAmbientMode((prev) => {
        if (prev === 'off') return 'off';
        if (prev === 'snow') return 'dust';
        if (prev === 'dust') return 'grain';
        return 'snow';
      });
    }, AUTO_CYCLE_MS);
    return () => window.clearInterval(timer);
  }, [autoCycle]);

  function cycleAmbientMode() {
    setAmbientMode((prev) => {
      if (prev === 'snow') return 'dust';
      if (prev === 'dust') return 'grain';
      if (prev === 'grain') return 'off';
      return 'snow';
    });
  }

  function flashNewScenes(prevScenes: SceneItem[], nextScenes: SceneItem[]) {
    const prevIds = new Set(prevScenes.map((s) => s.id));
    const added = nextScenes.filter((s) => !prevIds.has(s.id)).map((s) => s.id);
    if (added.length > 0) {
      setRecentlyAddedIds(added);
      window.setTimeout(() => {
        setRecentlyAddedIds([]);
      }, 650);
    }
  }

  async function fetchApiJson<T>(
    url: string,
    init?: RequestInit
  ): Promise<{ ok: true; data: T } | { ok: false; staticMode: boolean; error?: string }> {
    try {
      const res = await fetch(url, init);
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return { ok: false, staticMode: true };
      }
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, staticMode: false, error: data?.error };
      }
      return { ok: true, data: data as T };
    } catch {
      return { ok: false, staticMode: true };
    }
  }

  function applyStatePayload(data: AppStatePayload) {
    setScenes(data.scenes || []);
    if (data.tools) setTools(data.tools);
    if (data.history) setHistory(data.history);
    if (data.updatedAt) setProjectUpdatedAt(data.updatedAt);
  }

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as AppStatePayload;
        applyStatePayload(data);
      } else {
        applyStatePayload(localGetState());
      }
    } catch {
      applyStatePayload(localGetState());
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchBundle = useCallback(async () => {
    try {
      const res = await fetch('/api/bundle', { cache: 'no-store' });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) return;
      const data = (await res.json()) as { files: BundleFile[] };
      setBundleFiles(data.files || []);
    } catch {
      // Static HTML hosting without backend: leave bundleFiles empty silently
    }
  }, []);

  useEffect(() => {
    fetchState();
    fetchBundle();
  }, [fetchState, fetchBundle]);

  async function handleParseScript(rawText: string, mode: 'replace' | 'append'): Promise<string | null> {
    const prev = scenes;
    const result = await fetchApiJson<AppStatePayload>('/api/scenes/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText, mode }),
    });
    if (result.ok) {
      applyStatePayload(result.data);
      flashNewScenes(mode === 'replace' ? [] : prev, result.data.scenes || []);
      return null;
    }
    if (!result.staticMode) {
      return result.error || 'Could not parse lines.';
    }
    const localRes = localParseScenes({ mode, rawText });
    if (localRes.error || !localRes.data) return localRes.error || 'Could not parse lines.';
    applyStatePayload(localRes.data);
    flashNewScenes(mode === 'replace' ? [] : prev, localRes.data.scenes || []);
    return null;
  }

  async function handleAddSingleScene(scene: { timestamp: string; tool: string; prompt: string }): Promise<string | null> {
    const prev = scenes;
    const explicit = [{ timestamp: scene.timestamp, tool: scene.tool, prompt: scene.prompt, status: 'pending' as const }];
    const result = await fetchApiJson<AppStatePayload>('/api/scenes/parse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'append', scenes: explicit }),
    });
    if (result.ok) {
      applyStatePayload(result.data);
      flashNewScenes(prev, result.data.scenes || []);
      return null;
    }
    if (!result.staticMode) {
      return result.error || 'Could not add scene.';
    }
    const localRes = localParseScenes({ mode: 'append', scenes: explicit });
    if (localRes.error || !localRes.data) return localRes.error || 'Could not add scene.';
    applyStatePayload(localRes.data);
    flashNewScenes(prev, localRes.data.scenes || []);
    return null;
  }

  async function handleUpdateScene(
    id: string,
    scene: { timestamp: string; tool: string; prompt: string }
  ): Promise<string | null> {
    const result = await fetchApiJson<AppStatePayload>(`/api/scenes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        timestamp: scene.timestamp,
        tool: scene.tool,
        prompt: scene.prompt,
      }),
    });
    if (result.ok) {
      applyStatePayload(result.data);
    } else if (!result.staticMode) {
      return result.error || 'Could not update scene.';
    } else {
      const localRes = localUpdateScene(id, scene);
      if (localRes.error || !localRes.data) return localRes.error || 'Could not update scene.';
      applyStatePayload(localRes.data);
    }
    setRecentlyAddedIds([id]);
    window.setTimeout(() => {
      setRecentlyAddedIds((prev) => prev.filter((item) => item !== id));
    }, 650);
    return null;
  }

  async function handleToggleScene(id: string) {
    const result = await fetchApiJson<AppStatePayload>(`/api/scenes/${encodeURIComponent(id)}/toggle`, {
      method: 'POST',
    });
    if (result.ok) {
      applyStatePayload(result.data);
    } else if (result.staticMode) {
      applyStatePayload(localToggleScene(id));
    }
  }

  async function handleDeleteScene(id: string) {
    const result = await fetchApiJson<AppStatePayload>(`/api/scenes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (result.ok) {
      applyStatePayload(result.data);
    } else if (result.staticMode) {
      applyStatePayload(localDeleteScene(id));
    }
  }

  async function handleClearScenes() {
    const result = await fetchApiJson<AppStatePayload>('/api/scenes/clear', { method: 'POST' });
    if (result.ok) {
      applyStatePayload(result.data);
    } else if (result.staticMode) {
      applyStatePayload(localClearScenes());
    }
  }

  async function handleResetSample() {
    const result = await fetchApiJson<AppStatePayload>('/api/scenes/reset-sample', { method: 'POST' });
    const data = result.ok ? result.data : result.staticMode ? localResetSample() : null;
    if (data) {
      applyStatePayload(data);
      flashNewScenes([], data.scenes || []);
    }
  }

  async function handleSaveTool(payload: { id?: string; name: string; url: string; aliases: string }): Promise<string | null> {
    const result = await fetchApiJson<AppStatePayload>('/api/tools', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (result.ok) {
      applyStatePayload(result.data);
      return null;
    }
    if (!result.staticMode) {
      return result.error || 'Could not save tool.';
    }
    const localRes = localSaveTool(payload);
    if (localRes.error || !localRes.data) return localRes.error || 'Could not save tool.';
    applyStatePayload(localRes.data);
    return null;
  }

  async function handleDeleteTool(id: string) {
    const result = await fetchApiJson<AppStatePayload>(`/api/tools/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (result.ok) {
      applyStatePayload(result.data);
    } else if (result.staticMode) {
      applyStatePayload(localDeleteTool(id));
    }
  }

  const handleAddClipFromMedia = useCallback(
    (media: AttachedMedia, preferredTrack?: TrackId) => {
      const linkedTimestamp = media.sceneId
        ? scenes.find((s) => s.id === media.sceneId)?.timestamp
        : undefined;
      setClips((prev) => appendMediaClipToTimeline(prev, media, preferredTrack, linkedTimestamp));
    },
    [scenes]
  );

  const handleAttachFilesToScene = useCallback(
    async (sceneId: string, files: FileList | File[]) => {
      const fileArray = Array.from(files);
      const addedMedia: AttachedMedia[] = [];
      for (const file of fileArray) {
        const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv)$/i.test(file.name);
        const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name);
        if (!isVideo && !isAudio) continue;
        const inspected = await inspectMediaFile(file, sceneId);
        await saveMediaFile(inspected, file);
        addedMedia.push(inspected);
      }
      if (addedMedia.length === 0) return;

      const linkedTimestamp = scenes.find((s) => s.id === sceneId)?.timestamp;
      setMediaList((prev) => [...prev, ...addedMedia]);
      setClips((prev) => {
        let next = prev;
        for (const item of addedMedia) {
          next = appendMediaClipToTimeline(next, item, undefined, linkedTimestamp);
        }
        return next;
      });
    },
    [scenes]
  );

  const handleUploadStandaloneMedia = useCallback(async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    const addedMedia: AttachedMedia[] = [];
    for (const file of fileArray) {
      const isVideo = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv)$/i.test(file.name);
      const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(file.name);
      if (!isVideo && !isAudio) continue;
      const inspected = await inspectMediaFile(file, undefined);
      await saveMediaFile(inspected, file);
      addedMedia.push(inspected);
    }
    if (addedMedia.length === 0) return;

    setMediaList((prev) => [...prev, ...addedMedia]);
    setClips((prev) => {
      let next = prev;
      for (const item of addedMedia) {
        next = appendMediaClipToTimeline(next, item);
      }
      return next;
    });
  }, []);

  const handleRemoveMedia = useCallback(async (mediaId: string) => {
    await deleteMediaRecord(mediaId);
    setMediaList((prev) => {
      const target = prev.find((m) => m.id === mediaId);
      if (target) {
        URL.revokeObjectURL(target.objectUrl);
      }
      return prev.filter((m) => m.id !== mediaId);
    });
    setClips((prev) => prev.filter((c) => c.mediaId !== mediaId));
  }, []);

  const recordHistoryEntry = useCallback(
    async (payload: {
      type: HistoryEntry['type'];
      title: string;
      detail: string;
      tool?: string;
      vaultItemId?: string;
      promptText?: string;
      includeScenesSnapshot?: boolean;
    }) => {
      try {
        const res = await fetch('/api/history', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = (await res.json()) as AppStatePayload;
          if (data.history) setHistory(data.history);
          return;
        }
        const localData = localAddHistory(payload);
        if (localData.history) setHistory(localData.history);
      } catch {
        const localData = localAddHistory(payload);
        if (localData.history) setHistory(localData.history);
      }
    },
    []
  );

  const handleSaveVaultFiles = useCallback(
    async (files: FileList | File[], meta: { title: string; sourceTool: string; notes: string }) => {
      const fileArr = Array.from(files);
      const savedList: SavedCreationItem[] = [];
      for (const file of fileArr) {
        const saved = await saveVaultFile(file, {
          title: fileArr.length === 1 && meta.title ? meta.title : file.name,
          fileName: file.name,
          sourceTool: meta.sourceTool,
          notes: meta.notes,
          mimeType: file.type,
        });
        savedList.push(saved);
        await recordHistoryEntry({
          type: 'file_saved',
          title: `Saved "${saved.title}"`,
          detail: meta.notes || `${saved.fileName} saved in Vault.`,
          tool: saved.sourceTool,
          vaultItemId: saved.id,
          promptText: meta.notes || undefined,
        });
      }
      if (savedList.length > 0) {
        setVaultItems((prev) => [...savedList, ...prev]);
      }
    },
    [recordHistoryEntry]
  );

  const handleSaveVaultText = useCallback(
    async (meta: { title: string; sourceTool: string; content: string }) => {
      const saved = await saveVaultTextCreation(meta);
      setVaultItems((prev) => [saved, ...prev]);
      await recordHistoryEntry({
        type: 'file_saved',
        title: `Saved "${saved.title}"`,
        detail: meta.content.slice(0, 140) + (meta.content.length > 140 ? '...' : ''),
        tool: saved.sourceTool,
        vaultItemId: saved.id,
        promptText: meta.content,
      });
    },
    [recordHistoryEntry]
  );

  const handleDeleteVaultItem = useCallback(async (id: string) => {
    await deleteVaultItem(id);
    setVaultItems((prev) => {
      const target = prev.find((v) => v.id === id);
      if (target?.objectUrl) URL.revokeObjectURL(target.objectUrl);
      return prev.filter((v) => v.id !== id);
    });
  }, []);

  const handleSendVaultMediaToTimeline = useCallback(async (item: SavedCreationItem) => {
    if (item.category !== 'video' && item.category !== 'audio') return;
    const blob = await getVaultBlob(item.id, item.objectUrl);
    if (!blob) return;
    const file = new File([blob], item.fileName, { type: item.mimeType || blob.type });
    const inspected = await inspectMediaFile(file, undefined);
    await saveMediaFile(inspected, file);
    setMediaList((prev) => [...prev, inspected]);
    setClips((prev) => appendMediaClipToTimeline(prev, inspected));
  }, []);

  const handleArchiveExportToHistory = useCallback(
    async ({ blob, filename, title, notes }: { blob: Blob; filename: string; title: string; notes: string }) => {
      const saved = await saveVaultFile(blob, {
        title,
        fileName: filename,
        sourceTool: 'SceneCue Studio',
        notes,
        mimeType: blob.type,
      });
      setVaultItems((prev) => [saved, ...prev]);
      await recordHistoryEntry({
        type: 'master_export',
        title,
        detail: `${filename} — ${notes}`,
        tool: 'SceneCue Studio',
        vaultItemId: saved.id,
      });
    },
    [recordHistoryEntry]
  );

  const handleSaveSnapshot = useCallback(
    async (title: string, notes: string) => {
      await recordHistoryEntry({
        type: 'snapshot',
        title,
        detail: notes,
        includeScenesSnapshot: true,
      });
    },
    [recordHistoryEntry]
  );

  const handleRestoreHistorySnapshot = useCallback(async (historyId: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/history/${encodeURIComponent(historyId)}/restore`, {
        method: 'POST',
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as AppStatePayload;
        const nextScenes = data.scenes || [];
        setScenes(nextScenes);
        if (data.history) setHistory(data.history);
        if (data.updatedAt) setProjectUpdatedAt(data.updatedAt);
        flashNewScenes([], nextScenes);
        return true;
      }
      if (!contentType.includes('application/json')) {
        const localData = localRestoreHistory(historyId);
        if (!localData) return false;
        setScenes(localData.scenes || []);
        if (localData.history) setHistory(localData.history);
        if (localData.updatedAt) setProjectUpdatedAt(localData.updatedAt);
        flashNewScenes([], localData.scenes || []);
        return true;
      }
      return false;
    } catch {
      const localData = localRestoreHistory(historyId);
      if (!localData) return false;
      setScenes(localData.scenes || []);
      if (localData.history) setHistory(localData.history);
      if (localData.updatedAt) setProjectUpdatedAt(localData.updatedAt);
      flashNewScenes([], localData.scenes || []);
      return true;
    }
  }, []);

  const handleDeleteHistoryEntry = useCallback(async (historyId: string) => {
    try {
      const res = await fetch(`/api/history/${encodeURIComponent(historyId)}`, { method: 'DELETE' });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as AppStatePayload;
        if (data.history) setHistory(data.history);
        return;
      }
      if (!contentType.includes('application/json')) {
        const localData = localDeleteHistory(historyId);
        if (localData.history) setHistory(localData.history);
      }
    } catch {
      const localData = localDeleteHistory(historyId);
      if (localData.history) setHistory(localData.history);
    }
  }, []);

  const handleClearHistory = useCallback(async () => {
    try {
      const res = await fetch('/api/history/clear', { method: 'POST' });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as AppStatePayload;
        setHistory(data.history || []);
        return;
      }
      if (!contentType.includes('application/json')) {
        const localData = localClearHistory();
        setHistory(localData.history || []);
      }
    } catch {
      const localData = localClearHistory();
      setHistory(localData.history || []);
    }
  }, []);

  const handleAutoArrangeFromScenes = useCallback(() => {
    const nextClips: TimelineClip[] = [];
    const sceneStartMap = new Map<string, number>();
    let v1Cursor = 0;

    // 1. Place scene-linked videos sequentially on V1 in scene order
    for (const scene of scenes) {
      sceneStartMap.set(scene.id, v1Cursor);
      const sceneVideos = mediaList.filter((m) => m.sceneId === scene.id && m.kind === 'video');
      for (const vid of sceneVideos) {
        const dur = Math.max(0.5, vid.duration || 5);
        nextClips.push({
          id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          mediaId: vid.id,
          sceneId: scene.id,
          track: 'V1',
          label: vid.name,
          kind: vid.kind,
          startSec: Math.round(v1Cursor * 4) / 4,
          trimStart: 0,
          duration: dur,
          sourceDuration: dur,
          volume: 1,
          muted: false,
          fadeInSec: 0,
          fadeOutSec: 0,
          opacity: 1,
        });
        v1Cursor += dur;
      }
    }

    // 2. Append unlinked videos onto V1
    const knownSceneIds = new Set(scenes.map((s) => s.id));
    const unlinkedVideos = mediaList.filter(
      (m) => m.kind === 'video' && (!m.sceneId || !knownSceneIds.has(m.sceneId))
    );
    for (const vid of unlinkedVideos) {
      const dur = Math.max(0.5, vid.duration || 5);
      nextClips.push({
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        mediaId: vid.id,
        sceneId: vid.sceneId,
        track: 'V1',
        label: vid.name,
        kind: vid.kind,
        startSec: Math.round(v1Cursor * 4) / 4,
        trimStart: 0,
        duration: dur,
        sourceDuration: dur,
        volume: 1,
        muted: false,
        fadeInSec: 0,
        fadeOutSec: 0,
        opacity: 1,
      });
      v1Cursor += dur;
    }

    // 3. Place scene-linked audio on A1 aligned with its scene video (or A2 if overlapping)
    for (const scene of scenes) {
      const sceneAudios = mediaList.filter((m) => m.sceneId === scene.id && m.kind === 'audio');
      for (const aud of sceneAudios) {
        const dur = Math.max(0.5, aud.duration || 5);
        const preferredStart =
          sceneStartMap.has(scene.id) && v1Cursor > 0
            ? sceneStartMap.get(scene.id)!
            : parseTimestampStartSeconds(scene.timestamp) ?? trackEndSec(nextClips, 'A1');
        const targetTrack: TrackId = !hasOverlap(nextClips, 'A1', preferredStart, dur)
          ? 'A1'
          : !hasOverlap(nextClips, 'A2', preferredStart, dur)
            ? 'A2'
            : 'A1';
        const finalStart =
          targetTrack === 'A1' && hasOverlap(nextClips, 'A1', preferredStart, dur)
            ? trackEndSec(nextClips, 'A1')
            : preferredStart;

        nextClips.push({
          id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          mediaId: aud.id,
          sceneId: scene.id,
          track: targetTrack,
          label: aud.name,
          kind: aud.kind,
          startSec: Math.round(finalStart * 4) / 4,
          trimStart: 0,
          duration: dur,
          sourceDuration: dur,
          volume: 1,
          muted: false,
          fadeInSec: 0,
          fadeOutSec: 0,
          opacity: 1,
        });
      }
    }

    // 4. Place unlinked soundtracks on A2 (or A1 if A2 occupied)
    const unlinkedAudios = mediaList.filter(
      (m) => m.kind === 'audio' && (!m.sceneId || !knownSceneIds.has(m.sceneId))
    );
    for (const aud of unlinkedAudios) {
      const dur = Math.max(0.5, aud.duration || 5);
      const track: TrackId = trackEndSec(nextClips, 'A2') === 0 ? 'A2' : 'A1';
      const startSec = trackEndSec(nextClips, track);
      nextClips.push({
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        mediaId: aud.id,
        sceneId: aud.sceneId,
        track,
        label: aud.name,
        kind: aud.kind,
        startSec: Math.round(startSec * 4) / 4,
        trimStart: 0,
        duration: dur,
        sourceDuration: dur,
        volume: 0.85,
        muted: false,
        fadeInSec: 0,
        fadeOutSec: 0,
        opacity: 1,
      });
    }

    setClips(nextClips);
  }, [mediaList, scenes]);

  function handleDownloadZip() {
    if (bundleFiles.length > 0) {
      const blob = createZipBlob(
        bundleFiles.map((f) => ({
          path: `scenecue-local/${f.path}`,
          content: f.content,
        }))
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'scenecue-local-bundle.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
    setDownloadModalOpen(true);
  }

  const doneCount = scenes.filter((s) => s.status === 'done').length;
  const progressPct = scenes.length > 0 ? Math.round((doneCount / scenes.length) * 100) : 0;
  const nextPending = scenes.find((s) => s.status !== 'done');
  const activeTabLabel = NAV_ITEMS.find((item) => item.id === activeTab)?.label || 'Scene Queue';

  const googleFlowUrl =
    tools.find((t) => t.id === 'google-flow' || t.name.toLowerCase() === 'google flow')?.url ||
    'https://labs.google/fx/tools/flow';
  const googleFlowMusicUrl =
    tools.find((t) => t.id === 'google-flow-music' || t.name.toLowerCase() === 'google flow music')?.url ||
    'https://labs.google/fx/tools/music-fx';
  const geminiUrl =
    tools.find((t) => t.id === 'gemini' || t.name.toLowerCase() === 'gemini')?.url ||
    'https://gemini.google.com/';
  const chatgptUrl =
    tools.find((t) => t.id === 'chatgpt' || t.name.toLowerCase() === 'chatgpt')?.url ||
    'https://chatgpt.com/';
  const capcutUrl =
    tools.find((t) => t.id === 'capcut' || t.name.toLowerCase() === 'capcut')?.url ||
    'https://www.capcut.com/editor';

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col lg:flex-row relative overflow-x-hidden">
      {/* Cool Winter Ambient Snowflakes, Floating Dust & Film Grain Layer */}
      <SnowAmbientLayer mode={ambientMode} />

      {/* Subtle Top Atmospheric Studio Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-80 z-0 bg-[radial-gradient(ellipse_75%_55%_at_55%_-10%,rgba(56,189,248,0.12),rgba(129,140,248,0.05)_48%,transparent_78%)]"
      />

      {/* Mobile Sidebar Backdrop */}
      {mobileSidebarOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/65 backdrop-blur-[2px] lg:hidden"
        />
      )}

      {/* Collapsible Sidebar Drawer (slide-over on mobile, dockable on desktop) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 lg:w-64 bg-[#0D121D]/95 lg:bg-[#0D121D]/90 backdrop-blur-xl border-r border-white/[0.08] shadow-[inset_-1px_0_0_rgba(255,255,255,0.03)] flex flex-col shrink-0 transition-transform duration-200 ease-out overflow-y-auto ${
          mobileSidebarOpen ? 'translate-x-0 pointer-events-auto' : '-translate-x-full pointer-events-none'
        } ${
          desktopSidebarCollapsed
            ? 'lg:hidden'
            : 'lg:static lg:translate-x-0 lg:pointer-events-auto'
        }`}
      >
        <div className="h-16 px-4 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              triggerTactileRipple(e);
              setLogoModalOpen(true);
            }}
            title="View & download SceneCue logo picture"
            className="flex items-center gap-3 min-w-0 text-left rounded-lg p-1 -ml-1 hover:bg-white/[0.04] transition-colors cursor-pointer"
          >
            <SceneCueLogo className="w-9 h-9" />
            <div className="min-w-0 leading-none">
              <span className="block font-display text-[17px] font-bold tracking-tight text-white whitespace-nowrap">
                SceneCue
              </span>
              <span className="mt-1 block text-[9.5px] font-semibold uppercase tracking-[0.2em] text-sky-300/70 whitespace-nowrap">
                AI Video Studio
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={(e) => {
              triggerTactileRipple(e);
              setMobileSidebarOpen(false);
            }}
            aria-label="Close navigation menu"
            title="Close menu"
            className="btn-tactile lg:hidden p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              triggerTactileRipple(e);
              setDesktopSidebarCollapsed(true);
            }}
            aria-label="Hide sidebar"
            title="Hide sidebar for full-screen focus"
            className="btn-tactile hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] shrink-0"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        <nav className="p-3 flex flex-col gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  navigateToTab(item.id);
                }}
                className={`btn-tactile flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg whitespace-nowrap shrink-0 border ${
                  isActive
                    ? 'bg-gradient-to-r from-sky-500/[0.14] to-indigo-500/[0.08] border-sky-400/25 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'border-transparent text-slate-400 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-300' : 'text-slate-500'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Quick Launch AI & Creative Apps */}
        <div className="px-3 pb-3 pt-3 border-t border-white/[0.08]">
          <div className="flex items-center justify-between px-3 pb-2 gap-2">
            <span className="text-xs font-semibold text-slate-400 whitespace-nowrap">Quick Launch</span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  setOpenInSameTab((prev) => !prev);
                }}
                title={
                  openInSameTab
                    ? 'Opening apps in same tab so phone Back button returns to SceneCue'
                    : 'Opening apps in a separate browser tab'
                }
                className={`btn-tactile inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-medium border whitespace-nowrap ${
                  openInSameTab
                    ? 'bg-sky-500/15 border-cyan-400/40 text-cyan-200'
                    : 'bg-white/[0.04] border-white/[0.1] text-slate-300 hover:text-white'
                }`}
              >
                {openInSameTab && <ArrowLeft className="w-2.5 h-2.5" />}
                {openInSameTab ? 'Phone Back' : 'New Tab'}
              </button>
              <button
                type="button"
                onClick={() => navigateToTab('tools')}
                className="text-[11px] font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
              >
                All ({tools.length})
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <a
              href={googleFlowUrl}
              {...getExternalLinkAttrs(openInSameTab)}
              onClick={(e) => {
                triggerTactileRipple(e);
                setMobileSidebarOpen(false);
              }}
              className="btn-tactile flex items-center justify-between gap-2 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-white/[0.08] rounded-lg hover:bg-white/[0.09] hover:text-white whitespace-nowrap shrink-0"
            >
              <span className="inline-flex items-center gap-2">
                <Film className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                Google Flow
              </span>
              <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
            </a>
            <a
              href={googleFlowMusicUrl}
              {...getExternalLinkAttrs(openInSameTab)}
              onClick={(e) => {
                triggerTactileRipple(e);
                setMobileSidebarOpen(false);
              }}
              className="btn-tactile flex items-center justify-between gap-2 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-white/[0.08] rounded-lg hover:bg-white/[0.09] hover:text-white whitespace-nowrap shrink-0"
            >
              <span className="inline-flex items-center gap-2">
                <Music2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                Google Flow Music
              </span>
              <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
            </a>
            <a
              href={geminiUrl}
              {...getExternalLinkAttrs(openInSameTab)}
              onClick={(e) => {
                triggerTactileRipple(e);
                setMobileSidebarOpen(false);
              }}
              className="btn-tactile flex items-center justify-between gap-2 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-white/[0.08] rounded-lg hover:bg-white/[0.09] hover:text-white whitespace-nowrap shrink-0"
            >
              <span className="inline-flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                Gemini
              </span>
              <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
            </a>
            <a
              href={chatgptUrl}
              {...getExternalLinkAttrs(openInSameTab)}
              onClick={(e) => {
                triggerTactileRipple(e);
                setMobileSidebarOpen(false);
              }}
              className="btn-tactile flex items-center justify-between gap-2 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-white/[0.08] rounded-lg hover:bg-white/[0.09] hover:text-white whitespace-nowrap shrink-0"
            >
              <span className="inline-flex items-center gap-2">
                <Bot className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                ChatGPT
              </span>
              <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
            </a>
            <a
              href={capcutUrl}
              {...getExternalLinkAttrs(openInSameTab)}
              onClick={(e) => {
                triggerTactileRipple(e);
                setMobileSidebarOpen(false);
              }}
              className="btn-tactile flex items-center justify-between gap-2 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-white/[0.08] rounded-lg hover:bg-white/[0.09] hover:text-white whitespace-nowrap shrink-0"
            >
              <span className="inline-flex items-center gap-2">
                <Scissors className="w-3.5 h-3.5 text-violet-300 shrink-0" />
                CapCut
              </span>
              <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
            </a>
          </div>
          {openInSameTab && (
            <p className="mt-2 px-1 lg:px-3 text-[10.5px] text-slate-400 leading-snug">
              {isRunningInIframe()
                ? 'Opens in a new browser tab inside preview so apps launch cleanly.'
                : "Tap any app — press your phone's Back button to return here."}
            </p>
          )}
        </div>

        <div className="hidden lg:block mt-auto p-4 border-t border-white/[0.08] text-xs space-y-2.5">
          <div className="flex items-center justify-between text-slate-300 font-semibold">
            <span>Queue Progress</span>
            <span className="tabular-nums text-slate-400">{progressPct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
            <div
              className="queue-progress-fill h-full bg-sky-400 rounded-full"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="tabular-nums text-slate-400">
            {doneCount} of {scenes.length} scenes done
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500 truncate">
              {nextPending ? `Next: ${nextPending.timestamp}` : 'All scenes completed'}
            </span>
            <button
              type="button"
              onClick={(e) => {
                triggerTactileRipple(e);
                setLogoModalOpen(true);
              }}
              className="text-[11px] font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap shrink-0"
            >
              Logo PNG
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Drawer toggle + Gemini-style Back arrow + Title left, controls & CTA right */}
        <header className="h-14 sm:h-16 bg-[#0E1421]/85 backdrop-blur-xl border-b border-white/[0.08] shadow-[inset_0_-1px_0_rgba(255,255,255,0.03)] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            {/* Open Sidebar Drawer (Mobile) */}
            <button
              type="button"
              onClick={(e) => {
                triggerTactileRipple(e);
                setMobileSidebarOpen(true);
              }}
              aria-label="Open navigation menu"
              title="Open menu"
              className="btn-tactile lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-white/[0.08] bg-white/[0.04] text-slate-200 hover:text-white hover:bg-white/[0.09] shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* Re-open Sidebar when collapsed on Desktop */}
            {desktopSidebarCollapsed && (
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  setDesktopSidebarCollapsed(false);
                }}
                aria-label="Show sidebar"
                title="Show sidebar"
                className="btn-tactile hidden lg:inline-flex items-center justify-center w-9 h-9 rounded-lg border border-white/[0.08] bg-white/[0.04] text-slate-200 hover:text-white hover:bg-white/[0.09] shrink-0"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}

            {/* Contextual Integrated Back Control — smoothly disappears on Main Menu */}
            <AnimatePresence initial={false}>
              {canGoBack && (
                <motion.button
                  key="header-back-btn"
                  type="button"
                  initial={{ opacity: 0, x: -6, scale: 0.95 }}
                  animate={{ opacity: 1, x: 0, scale: 1 }}
                  exit={{ opacity: 0, x: -6, scale: 0.95 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  onClick={(e) => {
                    triggerTactileRipple(e);
                    handleGoBack();
                  }}
                  aria-label={`Back to ${previousTabLabel}`}
                  title={`Back to ${previousTabLabel}`}
                  className="btn-tactile group inline-flex items-center gap-1.5 pl-2 pr-2.5 h-8 rounded-lg bg-white/[0.05] hover:bg-sky-500/15 border border-white/[0.08] hover:border-sky-400/30 text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-sky-300 transition-transform duration-150 group-hover:-translate-x-0.5 shrink-0" />
                  <span className="hidden sm:inline">{previousTabLabel}</span>
                </motion.button>
              )}
            </AnimatePresence>

            <div className="flex items-center gap-2 text-sm text-slate-400 min-w-0 pl-0.5">
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  setLogoModalOpen(true);
                }}
                aria-label="View and download SceneCue logo"
                title="View & download SceneCue logo picture"
                className={`rounded-lg hover:opacity-90 transition-opacity shrink-0 ${
                  desktopSidebarCollapsed ? 'inline-flex' : 'inline-flex lg:hidden'
                }`}
              >
                <SceneCueLogo className="w-7 h-7" />
              </button>
              {canGoBack ? (
                <span aria-hidden="true" className="hidden sm:inline text-slate-600 text-xs">/</span>
              ) : (
                <>
                  <span className="hidden md:inline whitespace-nowrap">Workspace</span>
                  <span aria-hidden="true" className="hidden md:inline text-slate-600">/</span>
                </>
              )}
              <span className="font-semibold text-white truncate">{activeTabLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <div className="inline-flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 rounded-lg border border-white/[0.08] bg-white/[0.03]">
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  cycleAmbientMode();
                }}
                title="Switch ambient background (Snow / Floating Dust / Film Grain / Off)"
                className="btn-tactile inline-flex items-center gap-1.5 text-xs font-medium text-slate-200 hover:text-white whitespace-nowrap shrink-0 px-1 py-0.5 rounded"
              >
                {ambientMode === 'snow' ? (
                  <Snowflake className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                ) : ambientMode === 'dust' ? (
                  <Sparkles className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                ) : ambientMode === 'grain' ? (
                  <Tv2 className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                ) : (
                  <EyeOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                )}
                <span className="hidden sm:inline">{MODE_LABELS[ambientMode]}</span>
              </button>

              <span className="hidden sm:inline h-3.5 w-px bg-white/[0.1]" aria-hidden="true" />

              <label className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-400 hover:text-slate-200 cursor-pointer select-none whitespace-nowrap shrink-0">
                <input
                  type="checkbox"
                  checked={autoCycle}
                  onChange={(e) => setAutoCycle(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-white/20 bg-[#0B0F17] accent-sky-400 cursor-pointer"
                />
                <span>Auto</span>
              </label>
            </div>

            <button
              type="button"
              onClick={(e) => {
                triggerTactileRipple(e);
                handleDownloadZip();
              }}
              className="btn-tactile inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 text-xs font-semibold text-slate-950 bg-white rounded-lg hover:bg-slate-200 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Download Local Bundle</span>
              <span className="sm:hidden">Export App</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-3 py-3.5 sm:p-6 max-w-6xl w-full mx-auto">
          {/* Mobile-only 1-Tap Workspace Switcher for Queue, Video Editor, History & Apps */}
          <nav
            aria-label="Mobile workspace navigation"
            className="md:hidden grid grid-cols-4 gap-1 p-1 mb-3.5 rounded-xl bg-[#101521]/95 border border-white/[0.08]"
          >
            {(
              [
                { id: 'queue', shortLabel: 'Queue', icon: Layers },
                { id: 'timeline', shortLabel: 'Editor', icon: Clapperboard },
                { id: 'history', shortLabel: 'History', icon: History },
                { id: 'tools', shortLabel: 'AI Apps', icon: Link2 },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={(e) => {
                    triggerTactileRipple(e);
                    navigateToTab(tab.id);
                  }}
                  className={`btn-tactile flex flex-col items-center justify-center gap-0.5 py-2 px-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-sky-500/20 text-white border border-sky-400/35'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'text-sky-300' : 'text-slate-500'}`} />
                  <span>{tab.shortLabel}</span>
                </button>
              );
            })}
          </nav>

          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeTab === 'queue' && (
                <SceneQueueView
                  scenes={scenes}
                  tools={tools}
                  loading={loading}
                  recentlyAddedIds={recentlyAddedIds}
                  mediaList={mediaList}
                  openInSameTab={openInSameTab}
                  onParseScript={handleParseScript}
                  onAddSingleScene={handleAddSingleScene}
                  onUpdateScene={handleUpdateScene}
                  onToggleScene={handleToggleScene}
                  onDeleteScene={handleDeleteScene}
                  onClearScenes={handleClearScenes}
                  onResetSample={handleResetSample}
                  onOpenToolsTab={() => navigateToTab('tools')}
                  onAttachFilesToScene={handleAttachFilesToScene}
                  onRemoveMedia={handleRemoveMedia}
                  onOpenTimelineTab={() => navigateToTab('timeline')}
                />
              )}

              {activeTab === 'timeline' && (
                <TimelineStudioView
                  scenes={scenes}
                  mediaList={mediaList}
                  clips={clips}
                  onSetClips={setClips}
                  onUploadStandaloneMedia={handleUploadStandaloneMedia}
                  onAddClipFromMedia={handleAddClipFromMedia}
                  onAutoArrangeFromScenes={handleAutoArrangeFromScenes}
                  onRemoveMedia={handleRemoveMedia}
                  onArchiveExportToHistory={handleArchiveExportToHistory}
                />
              )}

              {activeTab === 'history' && (
                <HistoryVaultView
                  scenes={scenes}
                  tools={tools}
                  mediaList={mediaList}
                  clips={clips}
                  projectUpdatedAt={projectUpdatedAt}
                  history={history}
                  vaultItems={vaultItems}
                  onSaveVaultFiles={handleSaveVaultFiles}
                  onSaveVaultText={handleSaveVaultText}
                  onDeleteVaultItem={handleDeleteVaultItem}
                  onSendVaultMediaToTimeline={handleSendVaultMediaToTimeline}
                  onSaveSnapshot={handleSaveSnapshot}
                  onRestoreHistorySnapshot={handleRestoreHistorySnapshot}
                  onDeleteHistoryEntry={handleDeleteHistoryEntry}
                  onClearHistory={handleClearHistory}
                  onOpenQueueTab={() => navigateToTab('queue')}
                  onOpenTimelineTab={() => navigateToTab('timeline')}
                />
              )}

              {activeTab === 'tools' && (
                <ToolSettingsView
                  tools={tools}
                  openInSameTab={openInSameTab}
                  onSetOpenInSameTab={setOpenInSameTab}
                  onSaveTool={handleSaveTool}
                  onDeleteTool={handleDeleteTool}
                />
              )}

              {activeTab === 'preview' && (
                <SidePanelPreviewView
                  scenes={scenes}
                  onToggleScene={handleToggleScene}
                />
              )}

              {activeTab === 'bundle' && (
                <LocalBundleView
                  files={bundleFiles}
                  onDownloadZip={handleDownloadZip}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      <DownloadModal
        open={downloadModalOpen}
        files={bundleFiles}
        onClose={() => setDownloadModalOpen(false)}
        onOpenCodeTab={() => navigateToTab('bundle')}
      />

      <LogoModal
        open={logoModalOpen}
        onClose={() => setLogoModalOpen(false)}
        onSaveToVault={async (blob, fileName, title) => {
          const file = new File([blob], fileName, { type: 'image/png' });
          await handleSaveVaultFiles([file], {
            title,
            sourceTool: 'SceneCue Studio',
            notes: 'Modified SceneCue studio ribbon play logo.',
          });
        }}
      />
    </div>
  );
}
