import React, { useMemo, useState } from 'react';
import {
  Archive,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Clock,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  Film,
  FolderOpen,
  History as HistoryIcon,
  Image as ImageIcon,
  Layers,
  Music2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AIToolMapping,
  AttachedMedia,
  HistoryEntry,
  HistoryEntryType,
  SavedCreationItem,
  SceneItem,
  TimelineClip,
  VaultFileCategory,
} from '../types';
import { copyToClipboard } from '../utils/clipboard';
import { formatBytes, formatTimecode, getVaultBlob } from '../utils/mediaStore';
import { triggerFileDownload } from '../utils/timelineExporter';
import { triggerTactileRipple } from '../utils/ripple';

interface HistoryVaultViewProps {
  scenes: SceneItem[];
  tools: AIToolMapping[];
  mediaList: AttachedMedia[];
  clips: TimelineClip[];
  projectUpdatedAt?: string;
  history: HistoryEntry[];
  vaultItems: SavedCreationItem[];
  onSaveVaultFiles: (
    files: FileList | File[],
    meta: { title: string; sourceTool: string; notes: string }
  ) => Promise<void>;
  onSaveVaultText: (meta: { title: string; sourceTool: string; content: string }) => Promise<void>;
  onDeleteVaultItem: (id: string) => Promise<void>;
  onSendVaultMediaToTimeline: (item: SavedCreationItem) => Promise<void>;
  onSaveSnapshot: (title: string, notes: string) => Promise<void>;
  onRestoreHistorySnapshot: (historyId: string) => Promise<boolean>;
  onDeleteHistoryEntry: (historyId: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
  onOpenQueueTab: () => void;
  onOpenTimelineTab: () => void;
}

type PanelView = 'all' | 'history' | 'vault';
type VaultFilter = 'all' | VaultFileCategory;
type HistoryFilter = 'all' | 'snapshots' | 'files' | 'scenes';

const DEFAULT_SOURCE_OPTIONS = [
  'CapCut',
  'Gemini',
  'ChatGPT',
  'Google Flow',
  'Google Flow Music',
  'Kling AI',
  'Hailuo AI',
  'Midjourney',
  'ElevenLabs',
  'Suno',
  'SceneCue Studio',
  'Other',
];

function formatDateTime(iso: string): string {
  if (!iso) return 'Just now';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function getHistoryTypeMeta(type: HistoryEntryType): {
  label: string;
  icon: typeof HistoryIcon;
  accent: string;
  badgeCls: string;
} {
  switch (type) {
    case 'snapshot':
      return {
        label: 'Project Snapshot',
        icon: BookmarkPlus,
        accent: 'text-sky-300',
        badgeCls: 'bg-sky-500/12 border-sky-400/25 text-sky-200',
      };
    case 'script_imported':
      return {
        label: 'Script Imported',
        icon: Layers,
        accent: 'text-cyan-300',
        badgeCls: 'bg-cyan-500/12 border-cyan-400/25 text-cyan-200',
      };
    case 'scene_added':
      return {
        label: 'Scene Added',
        icon: Plus,
        accent: 'text-sky-300',
        badgeCls: 'bg-sky-500/12 border-sky-400/25 text-sky-200',
      };
    case 'scene_completed':
      return {
        label: 'Scene Done',
        icon: CheckCircle2,
        accent: 'text-emerald-300',
        badgeCls: 'bg-emerald-500/12 border-emerald-400/25 text-emerald-200',
      };
    case 'file_saved':
      return {
        label: 'Vault File',
        icon: Archive,
        accent: 'text-indigo-300',
        badgeCls: 'bg-indigo-500/12 border-indigo-400/25 text-indigo-200',
      };
    case 'master_export':
      return {
        label: 'Master Export',
        icon: Film,
        accent: 'text-emerald-300',
        badgeCls: 'bg-emerald-500/12 border-emerald-400/25 text-emerald-200',
      };
    default:
      return {
        label: 'Activity',
        icon: Clock,
        accent: 'text-slate-300',
        badgeCls: 'bg-white/[0.06] border-white/[0.1] text-slate-300',
      };
  }
}

export function HistoryVaultView({
  scenes,
  tools,
  mediaList,
  clips,
  projectUpdatedAt,
  history,
  vaultItems,
  onSaveVaultFiles,
  onSaveVaultText,
  onDeleteVaultItem,
  onSendVaultMediaToTimeline,
  onSaveSnapshot,
  onRestoreHistorySnapshot,
  onDeleteHistoryEntry,
  onClearHistory,
  onOpenQueueTab,
  onOpenTimelineTab,
}: HistoryVaultViewProps) {
  const [panelView, setPanelView] = useState<PanelView>('all');
  const [showCurrentScenes, setShowCurrentScenes] = useState(false);
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<string[]>([]);
  const [uploaderOpen, setUploaderOpen] = useState(false);

  const [saveMode, setSaveMode] = useState<'file' | 'text'>('file');
  const [creationTitle, setCreationTitle] = useState('');
  const [sourceTool, setSourceTool] = useState('CapCut');
  const [creationNotes, setCreationNotes] = useState('');
  const [textContent, setTextContent] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [savingVault, setSavingVault] = useState(false);
  const [vaultFlash, setVaultFlash] = useState<string | null>(null);

  const [snapshotTitle, setSnapshotTitle] = useState('');
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [snapshotFlash, setSnapshotFlash] = useState<string | null>(null);
  const [restoredHistoryId, setRestoredHistoryId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sentToTimelineId, setSentToTimelineId] = useState<string | null>(null);

  const [vaultFilter, setVaultFilter] = useState<VaultFilter>('all');
  const [vaultQuery, setVaultQuery] = useState('');
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
  const [historyQuery, setHistoryQuery] = useState('');

  const sourceOptions = useMemo(() => {
    const combined = new Set(DEFAULT_SOURCE_OPTIONS);
    for (const t of tools) combined.add(t.name);
    return Array.from(combined);
  }, [tools]);

  const currentStats = useMemo(() => {
    const total = scenes.length;
    const done = scenes.filter((s) => s.status === 'done').length;
    const pending = Math.max(0, total - done);
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const videos = mediaList.filter((m) => m.kind === 'video').length;
    const audios = mediaList.filter((m) => m.kind === 'audio').length;
    const usedTools = Array.from(
      new Set(scenes.map((s) => s.matchedToolName || s.tool).filter(Boolean))
    );
    return { total, done, pending, pct, videos, audios, usedTools };
  }, [scenes, mediaList]);

  const filteredVaultItems = useMemo(() => {
    const q = vaultQuery.trim().toLowerCase();
    return vaultItems.filter((item) => {
      if (vaultFilter !== 'all' && item.category !== vaultFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.fileName.toLowerCase().includes(q) ||
        item.sourceTool.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q)
      );
    });
  }, [vaultItems, vaultFilter, vaultQuery]);

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase();
    return history.filter((entry) => {
      if (historyFilter === 'snapshots' && entry.type !== 'snapshot' && entry.type !== 'script_imported') return false;
      if (historyFilter === 'files' && entry.type !== 'file_saved' && entry.type !== 'master_export') return false;
      if (historyFilter === 'scenes' && entry.type !== 'scene_added' && entry.type !== 'scene_completed') return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.detail.toLowerCase().includes(q) ||
        (entry.tool || '').toLowerCase().includes(q) ||
        (entry.promptText || '').toLowerCase().includes(q)
      );
    });
  }, [history, historyFilter, historyQuery]);

  const totalVaultSize = useMemo(
    () => vaultItems.reduce((acc, item) => acc + (item.size || 0), 0),
    [vaultItems]
  );

  function toggleHistoryExpand(id: string) {
    setExpandedHistoryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleFilesChosen(files: FileList | File[]) {
    if (!files || files.length === 0) return;
    setSavingVault(true);
    try {
      await onSaveVaultFiles(files, {
        title: creationTitle.trim(),
        sourceTool: sourceTool.trim() || 'External Creation',
        notes: creationNotes.trim(),
      });
      setCreationTitle('');
      setCreationNotes('');
      setVaultFlash(`${files.length} file${files.length === 1 ? '' : 's'} saved in Vault`);
      window.setTimeout(() => setVaultFlash(null), 2600);
    } finally {
      setSavingVault(false);
    }
  }

  async function handleSaveTextNote(e: React.FormEvent) {
    e.preventDefault();
    if (!textContent.trim()) return;
    setSavingVault(true);
    try {
      await onSaveVaultText({
        title: creationTitle.trim() || `${sourceTool} Note`,
        sourceTool: sourceTool.trim() || 'External Creation',
        content: textContent.trim(),
      });
      setCreationTitle('');
      setTextContent('');
      setVaultFlash('Note saved in Vault');
      window.setTimeout(() => setVaultFlash(null), 2600);
    } finally {
      setSavingVault(false);
    }
  }

  async function handleBookmarkSnapshot(e: React.FormEvent) {
    e.preventDefault();
    setSavingSnapshot(true);
    try {
      const defaultTitle =
        scenes.length > 0
          ? `Project Checkpoint (${currentStats.done}/${currentStats.total} done)`
          : 'Empty Workspace Snapshot';
      const titleToSave = snapshotTitle.trim() || defaultTitle;
      await onSaveSnapshot(titleToSave, 'Saved checkpoint from History & Projects.');
      setSnapshotTitle('');
      setSnapshotFlash(`Saved checkpoint "${titleToSave}"`);
      window.setTimeout(() => setSnapshotFlash(null), 2600);
    } finally {
      setSavingSnapshot(false);
    }
  }

  async function handleDownloadVaultItem(item: SavedCreationItem) {
    const blob = await getVaultBlob(item.id, item.objectUrl);
    if (!blob) return;
    triggerFileDownload(blob, item.fileName);
  }

  async function handleCopyText(id: string, text: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    }
  }

  async function handleRestore(entry: HistoryEntry) {
    const ok = await onRestoreHistorySnapshot(entry.id);
    if (ok) {
      setRestoredHistoryId(entry.id);
      window.setTimeout(() => {
        setRestoredHistoryId((cur) => (cur === entry.id ? null : cur));
      }, 2400);
    }
  }

  const showHistorySection = panelView === 'all' || panelView === 'history';
  const showVaultSection = panelView === 'all' || panelView === 'vault';

  return (
    <div className="space-y-5">
      {/* Standardized Header & Clean View Switcher */}
      <section className="studio-surface border border-white/[0.08] rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <HistoryIcon className="w-4 h-4 text-sky-300 shrink-0" />
            <h1 className="text-base font-semibold text-white">History, Current Project &amp; Vault</h1>
          </div>
          <p className="text-xs text-slate-400">
            Track your live active project, inspect or restore past checkpoints, and manage saved exports or files.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#0B0F17] border border-white/[0.08]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'history', label: `Projects & History (${history.length + 1})` },
                { id: 'vault', label: `Saved Vault (${vaultItems.length})` },
              ] as { id: PanelView; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  setPanelView(tab.id);
                }}
                className={`btn-tactile px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                  panelView === tab.id
                    ? 'bg-sky-500/20 text-white border border-sky-400/30'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 1: Current Active Project + Past Projects & Activity Timeline */}
      {showHistorySection && (
        <section className="space-y-4">
          {/* Pinned Live Current Project Card */}
          <div className="studio-spotlight relative border border-cyan-400/35 rounded-xl p-4 sm:p-5 space-y-4 overflow-hidden">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/70 to-transparent"
            />

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-semibold text-emerald-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Current Project (Active)
                  </span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    Updated {formatDateTime(projectUpdatedAt || '')}
                  </span>
                </div>

                <h2 className="text-sm sm:text-base font-semibold text-white">
                  {currentStats.total > 0
                    ? `Active Scene Queue (${currentStats.done}/${currentStats.total} scenes completed)`
                    : 'Active Workspace (Empty Queue)'}
                </h2>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 tabular-nums">
                  <span>{currentStats.pct}% progress</span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span>
                    {currentStats.videos} video, {currentStats.audios} audio attached
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span>{clips.length} timeline clips</span>
                </div>

                {currentStats.usedTools.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {currentStats.usedTools.slice(0, 6).map((toolName) => (
                      <span
                        key={toolName}
                        className="px-2 py-0.5 rounded bg-white/[0.06] border border-white/[0.08] text-[11px] text-sky-200"
                      >
                        {toolName}
                      </span>
                    ))}
                    {currentStats.usedTools.length > 6 && (
                      <span className="text-[11px] text-slate-400">
                        +{currentStats.usedTools.length - 6} more
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    triggerTactileRipple(e);
                    onOpenQueueTab();
                  }}
                  className="btn-tactile inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-950 bg-sky-400 rounded-lg hover:bg-sky-300 whitespace-nowrap"
                >
                  <Layers className="w-3.5 h-3.5" />
                  Open Queue
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    triggerTactileRipple(e);
                    onOpenTimelineTab();
                  }}
                  className="btn-tactile inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-100 bg-white/[0.07] border border-white/[0.12] rounded-lg hover:bg-white/[0.12] whitespace-nowrap"
                >
                  <Clapperboard className="w-3.5 h-3.5 text-sky-300" />
                  Timeline
                </button>
                {scenes.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      triggerTactileRipple(e);
                      setShowCurrentScenes((prev) => !prev);
                    }}
                    className="btn-tactile inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.05] border border-white/[0.1] rounded-lg hover:bg-white/[0.1] whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5 text-cyan-300" />
                    {showCurrentScenes ? 'Hide Scenes' : `View Scenes (${scenes.length})`}
                    {showCurrentScenes ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                )}
              </div>
            </div>

            {/* Live Progress Bar + Quick Checkpoint Save */}
            <div className="space-y-3">
              <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="queue-progress-fill h-full bg-gradient-to-r from-sky-400 to-emerald-400 rounded-full"
                  style={{ width: `${currentStats.pct}%` }}
                />
              </div>

              <form onSubmit={handleBookmarkSnapshot} className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1 min-w-[240px]">
                  <input
                    type="text"
                    value={snapshotTitle}
                    onChange={(e) => setSnapshotTitle(e.target.value)}
                    placeholder="Name this checkpoint to save current project in history..."
                    className="scenecue-input flex-1 min-w-[180px] rounded-lg border border-white/[0.1] bg-[#0B0F17]/90 px-3 py-1.5 text-xs text-white placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={savingSnapshot || scenes.length === 0}
                    onClick={triggerTactileRipple}
                    className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-100 bg-sky-500/20 border border-sky-400/35 rounded-lg hover:bg-sky-500/30 disabled:opacity-45 whitespace-nowrap"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    {savingSnapshot ? 'Saving...' : 'Save Checkpoint'}
                  </button>
                </div>

                {snapshotFlash && (
                  <span className="text-xs text-emerald-300 font-medium inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {snapshotFlash}
                  </span>
                )}
              </form>
            </div>

            {/* Expandable Live Scene List inside Current Project */}
            {showCurrentScenes && scenes.length > 0 && (
              <div className="rounded-lg border border-white/[0.08] bg-[#0B0F17]/85 divide-y divide-white/[0.06] max-h-72 overflow-y-auto">
                {scenes.map((scene) => (
                  <div
                    key={scene.id}
                    className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-white tabular-nums">{scene.timestamp}</span>
                        <span className="text-sky-300 font-medium">{scene.matchedToolName || scene.tool}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            scene.status === 'done'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-white/[0.06] text-slate-400'
                          }`}
                        >
                          {scene.status === 'done' ? 'Done' : 'Pending'}
                        </span>
                      </div>
                      <p className="text-slate-300 leading-relaxed">{scene.prompt}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        triggerTactileRipple(e);
                        handleCopyText(`curr-${scene.id}`, scene.prompt);
                      }}
                      className="btn-tactile self-start sm:self-center inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-white/[0.05] border border-white/[0.1] rounded hover:bg-white/[0.1] shrink-0"
                    >
                      {copiedId === `curr-${scene.id}` ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-300" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Standardized Past Work & Project History */}
          <div className="studio-surface border border-white/[0.08] rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Past Work &amp; Saved Checkpoints ({filteredHistory.length})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Browse earlier projects, inspect saved scenes, copy prompts, or restore any previous checkpoint.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={historyQuery}
                    onChange={(e) => setHistoryQuery(e.target.value)}
                    placeholder="Search history..."
                    className="scenecue-input pl-8 pr-3 py-1.5 w-40 sm:w-48 rounded-lg border border-white/[0.1] bg-[#0B0F17] text-xs text-white placeholder:text-slate-500"
                  />
                </div>

                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0F17] border border-white/[0.08] overflow-x-auto">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'snapshots', label: 'Projects' },
                      { id: 'files', label: 'Exports & Files' },
                      { id: 'scenes', label: 'Scenes' },
                    ] as { id: HistoryFilter; label: string }[]
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setHistoryFilter(tab.id)}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap ${
                        historyFilter === tab.id ? 'bg-white/[0.12] text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      triggerTactileRipple(e);
                      onClearHistory();
                    }}
                    className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/10 rounded-lg whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                )}
              </div>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="rounded-lg border border-white/[0.07] bg-[#0B0F17]/60 p-6 text-center space-y-1.5">
                <p className="text-xs font-medium text-slate-300">
                  {history.length === 0
                    ? 'No past checkpoints logged yet.'
                    : 'No past entries match your filter.'}
                </p>
                <p className="text-xs text-slate-500">
                  Your current project is live above. Click "Save Checkpoint" above or import/export scenes to build a version timeline.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#0E131E] overflow-hidden">
                {filteredHistory.map((entry) => {
                  const meta = getHistoryTypeMeta(entry.type);
                  const Icon = meta.icon;
                  const snapshotList = Array.isArray(entry.scenesSnapshot) ? entry.scenesSnapshot : [];
                  const hasSnapshot = snapshotList.length > 0;
                  const isExpanded = expandedHistoryIds.includes(entry.id);
                  const justRestored = restoredHistoryId === entry.id;
                  const isCopied = copiedId === entry.id;

                  return (
                    <div key={entry.id} className="p-4 space-y-3 hover:bg-white/[0.015] transition-colors">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-[#0B0F17] border border-white/[0.09] flex items-center justify-center shrink-0 mt-0.5">
                            <Icon className={`w-4 h-4 ${meta.accent}`} />
                          </div>

                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-white">{entry.title}</span>
                              <span className={`px-1.5 py-0.5 rounded border text-[10px] font-medium ${meta.badgeCls}`}>
                                {meta.label}
                              </span>
                              {entry.tool && (
                                <span className="text-[11px] font-medium text-sky-300">{entry.tool}</span>
                              )}
                            </div>

                            {entry.detail && (
                              <p className="text-xs text-slate-400 leading-relaxed break-words">{entry.detail}</p>
                            )}

                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                              <span>{formatDateTime(entry.createdAt)}</span>
                              {typeof entry.sceneCount === 'number' && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {entry.doneCount ?? 0}/{entry.sceneCount} scenes done
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0 sm:pl-2">
                          {hasSnapshot && (
                            <button
                              type="button"
                              onClick={(e) => {
                                triggerTactileRipple(e);
                                toggleHistoryExpand(entry.id);
                              }}
                              className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] border border-white/[0.1] rounded-lg hover:bg-white/[0.1] whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5 text-cyan-300" />
                              {isExpanded ? 'Hide' : `Preview (${snapshotList.length})`}
                            </button>
                          )}

                          {hasSnapshot && (
                            <button
                              type="button"
                              onClick={(e) => {
                                triggerTactileRipple(e);
                                handleRestore(entry);
                              }}
                              className={`btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap ${
                                justRestored
                                  ? 'bg-emerald-400 text-slate-950'
                                  : 'bg-sky-500/15 border border-sky-400/35 text-sky-200 hover:bg-sky-500/25'
                              }`}
                            >
                              {justRestored ? <Check className="w-3.5 h-3.5" /> : <RotateCcw className="w-3.5 h-3.5" />}
                              {justRestored ? 'Restored' : 'Restore'}
                            </button>
                          )}

                          {justRestored && (
                            <button
                              type="button"
                              onClick={onOpenQueueTab}
                              className="inline-flex items-center gap-1 text-xs font-medium text-sky-300 hover:underline whitespace-nowrap"
                            >
                              <Sparkles className="w-3 h-3" />
                              Open Queue
                            </button>
                          )}

                          {entry.promptText && (
                            <button
                              type="button"
                              onClick={(e) => {
                                triggerTactileRipple(e);
                                handleCopyText(entry.id, entry.promptText!);
                              }}
                              className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] border border-white/[0.1] rounded-lg hover:bg-white/[0.1] whitespace-nowrap"
                            >
                              {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                              {isCopied ? 'Copied' : 'Copy'}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              triggerTactileRipple(e);
                              onDeleteHistoryEntry(entry.id);
                            }}
                            aria-label={`Remove ${entry.title}`}
                            className="btn-tactile p-1.5 text-slate-500 hover:text-red-400 rounded-md hover:bg-white/[0.04]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {hasSnapshot && isExpanded && (
                        <div className="ml-0 sm:ml-11 rounded-lg border border-white/[0.08] bg-[#0B0F17]/90 divide-y divide-white/[0.06] max-h-60 overflow-y-auto">
                          {snapshotList.map((sc, idx) => (
                            <div
                              key={`${entry.id}-${sc.id || idx}`}
                              className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono font-semibold text-white tabular-nums">{sc.timestamp}</span>
                                  <span className="text-sky-300 font-medium">{sc.matchedToolName || sc.tool}</span>
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                      sc.status === 'done'
                                        ? 'bg-emerald-500/15 text-emerald-300'
                                        : 'bg-white/[0.06] text-slate-400'
                                    }`}
                                  >
                                    {sc.status === 'done' ? 'Done' : 'Pending'}
                                  </span>
                                </div>
                                <p className="text-slate-300 leading-relaxed">{sc.prompt}</p>
                              </div>
                              <button
                                type="button"
                                onClick={(e) => {
                                  triggerTactileRipple(e);
                                  handleCopyText(`hist-${entry.id}-${idx}`, sc.prompt);
                                }}
                                className="btn-tactile self-start sm:self-center inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-300 bg-white/[0.05] border border-white/[0.08] rounded hover:bg-white/[0.1] shrink-0"
                              >
                                {copiedId === `hist-${entry.id}-${idx}` ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-300" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    Copy
                                  </>
                                )}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* SECTION 2: Saved Creations & Exports Vault */}
      {showVaultSection && (
        <section className="studio-surface border border-white/[0.08] rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">
                Saved Files &amp; Creations Vault ({filteredVaultItems.length})
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {formatBytes(totalVaultSize)} stored locally — videos, audio tracks, images, prompts, and rendered exports.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  setUploaderOpen((prev) => !prev);
                }}
                className={`btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap ${
                  uploaderOpen
                    ? 'bg-white/[0.08] border-white/[0.15] text-slate-200'
                    : 'bg-sky-400 border-sky-300 text-slate-950 hover:bg-sky-300'
                }`}
              >
                {uploaderOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                {uploaderOpen ? 'Close Uploader' : 'Save File or Note'}
              </button>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={vaultQuery}
                  onChange={(e) => setVaultQuery(e.target.value)}
                  placeholder="Search vault..."
                  className="scenecue-input pl-8 pr-3 py-1.5 w-36 sm:w-44 rounded-lg border border-white/[0.1] bg-[#0B0F17] text-xs text-white placeholder:text-slate-500"
                />
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0F17] border border-white/[0.08] overflow-x-auto">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'video', label: 'Video' },
                    { id: 'audio', label: 'Audio' },
                    { id: 'image', label: 'Image' },
                    { id: 'document', label: 'Text' },
                  ] as { id: VaultFilter; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setVaultFilter(tab.id)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap ${
                      vaultFilter === tab.id ? 'bg-white/[0.12] text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Collapsible Save File / Note Drawer */}
          {uploaderOpen && (
            <div className="rounded-xl border border-white/[0.1] bg-[#0B0F17]/80 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">
                  Store a Creation from CapCut, Gemini, ChatGPT, or Your Device
                </span>
                <div className="inline-flex items-center p-1 rounded-lg bg-[#101521] border border-white/[0.08]">
                  <button
                    type="button"
                    onClick={(e) => {
                      triggerTactileRipple(e);
                      setSaveMode('file');
                    }}
                    className={`btn-tactile px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap ${
                      saveMode === 'file' ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Upload File
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      triggerTactileRipple(e);
                      setSaveMode('text');
                    }}
                    className={`btn-tactile px-2.5 py-1 text-[11px] font-medium rounded whitespace-nowrap ${
                      saveMode === 'text' ? 'bg-sky-500/20 text-sky-200 border border-sky-400/30' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    Save Text / Prompt
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="vault-title" className="block text-xs font-medium text-slate-300 mb-1">
                    Creation Title (optional)
                  </label>
                  <input
                    id="vault-title"
                    type="text"
                    value={creationTitle}
                    onChange={(e) => setCreationTitle(e.target.value)}
                    placeholder="e.g., Neon City Intro Cut v2"
                    className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0E131E] px-3 py-2 text-xs text-white placeholder:text-slate-500"
                  />
                </div>

                <div>
                  <label htmlFor="vault-source" className="block text-xs font-medium text-slate-300 mb-1">
                    Created With (App / Tool)
                  </label>
                  <select
                    id="vault-source"
                    value={sourceTool}
                    onChange={(e) => setSourceTool(e.target.value)}
                    className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0E131E] px-3 py-2 text-xs text-white"
                  >
                    {sourceOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {saveMode === 'file' ? (
                <div className="space-y-3">
                  <input
                    id="vault-notes"
                    type="text"
                    value={creationNotes}
                    onChange={(e) => setCreationNotes(e.target.value)}
                    placeholder="Prompt or notes (optional)..."
                    className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0E131E] px-3 py-2 text-xs text-white placeholder:text-slate-500"
                  />
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragActive(true);
                    }}
                    onDragLeave={() => setDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragActive(false);
                      if (e.dataTransfer.files?.length) {
                        handleFilesChosen(e.dataTransfer.files);
                      }
                    }}
                    className={`rounded-xl border border-dashed p-5 text-center transition-colors ${
                      dragActive ? 'border-sky-400 bg-sky-500/10' : 'border-white/[0.14] bg-[#0E131E]/70'
                    }`}
                  >
                    <div className="flex flex-col items-center gap-2">
                      <Upload className="w-5 h-5 text-sky-300" />
                      <div className="text-xs text-slate-300">
                        Drag &amp; drop any video, audio, image, document, or project file
                      </div>
                      <label className="btn-tactile inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-white rounded-lg hover:bg-slate-200 cursor-pointer whitespace-nowrap">
                        <FolderOpen className="w-3.5 h-3.5" />
                        {savingVault ? 'Saving...' : 'Choose File from Device'}
                        <input
                          type="file"
                          multiple
                          className="sr-only"
                          onChange={(e) => {
                            if (e.target.files?.length) {
                              handleFilesChosen(e.target.files);
                              e.target.value = '';
                            }
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSaveTextNote} className="space-y-3">
                  <textarea
                    id="vault-text-body"
                    rows={3}
                    value={textContent}
                    onChange={(e) => setTextContent(e.target.value)}
                    placeholder="Paste script, dialogue, or prompts from Gemini / ChatGPT..."
                    className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0E131E] p-3 text-xs text-white placeholder:text-slate-500"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingVault || !textContent.trim()}
                      onClick={triggerTactileRipple}
                      className="btn-tactile inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-white rounded-lg hover:bg-slate-200 disabled:opacity-45 whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingVault ? 'Saving...' : 'Save Note into Vault'}
                    </button>
                  </div>
                </form>
              )}

              {vaultFlash && (
                <div className="confirm-flash px-3 py-2 rounded-lg border border-emerald-400/35 bg-emerald-500/10 text-xs font-medium text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{vaultFlash}</span>
                </div>
              )}
            </div>
          )}

          {filteredVaultItems.length === 0 ? (
            <div className="rounded-lg border border-white/[0.07] bg-[#0B0F17]/60 p-8 text-center space-y-1.5">
              <p className="text-xs font-medium text-slate-300">
                {vaultItems.length === 0 ? 'No saved creations yet.' : 'No saved files match your filter.'}
              </p>
              <p className="text-xs text-slate-500">
                Click "Save File or Note" above, or render a master export in Timeline &amp; Export to store it here automatically.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredVaultItems.map((item) => {
                const isMedia = item.category === 'video' || item.category === 'audio';
                const copyTarget = item.textPreview || item.notes;
                const isCopied = copiedId === item.id;
                const wasSent = sentToTimelineId === item.id;

                return (
                  <article
                    key={item.id}
                    className="rounded-xl border border-white/[0.08] bg-[#0E131E] p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            {item.category === 'video' ? (
                              <Film className="w-4 h-4 text-sky-400 shrink-0" />
                            ) : item.category === 'audio' ? (
                              <Music2 className="w-4 h-4 text-cyan-300 shrink-0" />
                            ) : item.category === 'image' ? (
                              <ImageIcon className="w-4 h-4 text-indigo-300 shrink-0" />
                            ) : item.category === 'document' ? (
                              <FileText className="w-4 h-4 text-emerald-300 shrink-0" />
                            ) : (
                              <FileCode2 className="w-4 h-4 text-slate-300 shrink-0" />
                            )}
                            <h3 className="text-sm font-semibold text-white truncate" title={item.title}>
                              {item.title}
                            </h3>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
                            <span className="text-sky-300/90 font-medium">{item.sourceTool}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[160px]" title={item.fileName}>
                              {item.fileName}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{formatBytes(item.size)}</span>
                            {typeof item.duration === 'number' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{formatTimecode(item.duration)}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{formatDateTime(item.createdAt)}</span>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            triggerTactileRipple(e);
                            onDeleteVaultItem(item.id);
                          }}
                          aria-label={`Delete ${item.title}`}
                          className="btn-tactile p-1.5 text-slate-500 hover:text-red-400 rounded-md hover:bg-white/[0.04] shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {item.category === 'video' && item.objectUrl && (
                        <video
                          src={item.objectUrl}
                          controls
                          preload="metadata"
                          className="w-full max-h-48 rounded-lg bg-black border border-white/[0.07]"
                        />
                      )}

                      {item.category === 'audio' && item.objectUrl && (
                        <audio src={item.objectUrl} controls preload="metadata" className="w-full h-10" />
                      )}

                      {item.category === 'image' && item.objectUrl && (
                        <div className="rounded-lg overflow-hidden border border-white/[0.07] bg-[#070A10]">
                          <img
                            src={item.objectUrl}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full max-h-48 object-contain"
                          />
                        </div>
                      )}

                      {item.textPreview && (
                        <pre className="rounded-lg border border-white/[0.07] bg-[#070A10] p-2.5 text-[11px] font-mono text-slate-300 whitespace-pre-wrap max-h-32 overflow-y-auto">
                          {item.textPreview}
                        </pre>
                      )}

                      {item.notes && item.notes !== item.textPreview && (
                        <p className="text-xs text-slate-300/90 leading-relaxed line-clamp-3">{item.notes}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          handleDownloadVaultItem(item);
                        }}
                        className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-white rounded-lg hover:bg-slate-200 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download
                      </button>

                      {isMedia && (
                        <button
                          type="button"
                          onClick={async (e) => {
                            triggerTactileRipple(e);
                            await onSendVaultMediaToTimeline(item);
                            setSentToTimelineId(item.id);
                            window.setTimeout(() => {
                              setSentToTimelineId((cur) => (cur === item.id ? null : cur));
                            }, 2200);
                          }}
                          className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-sky-200 bg-sky-500/15 border border-sky-400/30 rounded-lg hover:bg-sky-500/25 whitespace-nowrap"
                        >
                          {wasSent ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Plus className="w-3.5 h-3.5" />}
                          {wasSent ? 'Added to Timeline' : 'Send to Timeline'}
                        </button>
                      )}

                      {wasSent && (
                        <button
                          type="button"
                          onClick={onOpenTimelineTab}
                          className="text-xs font-medium text-sky-300 hover:underline whitespace-nowrap"
                        >
                          Open Timeline
                        </button>
                      )}

                      {copyTarget && (
                        <button
                          type="button"
                          onClick={(e) => {
                            triggerTactileRipple(e);
                            handleCopyText(item.id, copyTarget);
                          }}
                          className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] border border-white/[0.1] rounded-lg hover:bg-white/[0.1] whitespace-nowrap"
                        >
                          {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                          {isCopied ? 'Copied' : 'Copy Text'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
