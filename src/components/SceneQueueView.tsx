import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clapperboard,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Film,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type { AIToolMapping, AttachedMedia, SceneItem } from '../types';
import { copyToClipboard } from '../utils/clipboard';
import { triggerTactileRipple } from '../utils/ripple';
import { formatBytes, formatTimecode } from '../utils/mediaStore';
import { exportSingleMediaFile } from '../utils/timelineExporter';
import { getExternalLinkAttrs, isRunningInIframe } from '../utils/externalLinks';

interface SceneQueueViewProps {
  scenes: SceneItem[];
  tools: AIToolMapping[];
  mediaList: AttachedMedia[];
  openInSameTab: boolean;
  loading: boolean;
  recentlyAddedIds: string[];
  onParseScript: (rawText: string, mode: 'replace' | 'append') => Promise<string | null>;
  onAddSingleScene: (scene: { timestamp: string; tool: string; prompt: string }) => Promise<string | null>;
  onUpdateScene: (id: string, scene: { timestamp: string; tool: string; prompt: string }) => Promise<string | null>;
  onToggleScene: (id: string) => Promise<void>;
  onDeleteScene: (id: string) => Promise<void>;
  onClearScenes: () => Promise<void>;
  onResetSample: () => Promise<void>;
  onAttachFilesToScene: (sceneId: string, files: FileList | File[]) => Promise<void>;
  onRemoveMedia: (mediaId: string) => Promise<void>;
  onOpenToolsTab: () => void;
  onOpenTimelineTab: () => void;
}

const SAMPLE_SCRIPT = [
  '00:00 - 00:05 | Google Flow | Slow aerial dolly over a rain-slicked neon alley at dusk, wet asphalt reflections, 35mm anamorphic lens.',
  '00:05 - 00:10 | Kling AI | Close-up tracking shot of a protagonist stepping out of a vintage coupe under streetlamps, shallow depth of field.',
  '00:10 - 00:16 | Hailuo AI | Wide architectural shot of a minimalist glass studio overlooking misty pine cliffs at sunrise, golden rim light.',
  '00:16 - 00:22 | PixVerse | Macro slow-motion shot of espresso pouring into a ceramic cup with rising morning steam, warm backlight.',
  '00:22 - 00:28 | Haiper AI | Smooth orbital camera move around a kinetic brushed-steel sculpture inside a concrete gallery.',
  '00:00 - 00:30 | Google Flow Music | Atmospheric ambient electronic score, warm analog synth pads, subtle sub-bass pulse, 92 BPM, instrumental only.',
].join('\n');

function countWordsAndChars(text: string) {
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  return { words, chars: text.length };
}

function parseTsSeconds(token: string): number | null {
  const m = token.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  if (m[3] !== undefined) {
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  }
  return Number(m[1]) * 60 + Number(m[2]);
}

function parseTsRange(ts: string): { startSec: number; endSec: number | null } {
  const matches = ts.match(/\d{1,2}:\d{2}(?::\d{2})?/g);
  if (!matches || matches.length === 0) return { startSec: 0, endSec: null };
  const startSec = parseTsSeconds(matches[0]) ?? 0;
  const endSec = matches.length > 1 ? parseTsSeconds(matches[1]) : null;
  return { startSec, endSec };
}

function formatMmSs(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getNextSuggestedStartSec(scenes: SceneItem[]): number {
  let maxEnd = 0;
  for (const scene of scenes) {
    const { startSec, endSec } = parseTsRange(scene.timestamp);
    const candidate = endSec !== null ? endSec : startSec + 5;
    if (candidate > maxEnd) maxEnd = candidate;
  }
  return maxEnd;
}

function normalizeTimestampKey(ts: string): string {
  const { startSec, endSec } = parseTsRange(ts);
  if (/\d{1,2}:\d{2}/.test(ts)) {
    return `${startSec}-${endSec !== null ? endSec : ''}`;
  }
  return ts.trim().toLowerCase().replace(/\s+/g, '');
}

const VIDEO_DETAIL_CHIPS = [
  '35mm anamorphic lens',
  'slow smooth tracking shot',
  'volumetric cinematic lighting',
  'shallow depth of field, 4K photoreal',
];

const AUDIO_DETAIL_CHIPS = [
  'warm analog synth pads',
  '96 BPM, steady cinematic pulse',
  'wide stereo mix, studio master',
  'instrumental only, no vocals',
];

function isAudioToolName(toolName: string): boolean {
  const lower = toolName.toLowerCase();
  return (
    lower.includes('music') ||
    lower.includes('suno') ||
    lower.includes('udio') ||
    lower.includes('elevenlabs') ||
    lower.includes('audio')
  );
}

function analyzeGuidedPrompt(ts: string, tool: string, prompt: string) {
  const hasTimestamp = /\d{1,2}:\d{2}/.test(ts);
  const hasTool = Boolean(tool.trim());
  const { words, chars } = countWordsAndChars(prompt);
  const hasCorePrompt = words >= 3 && chars >= 12;
  const detailRegex =
    /\b(shot|dolly|pan|zoom|lens|mm|light|lighting|shadow|color|mood|cinematic|close-up|wide|aerial|tracking|bpm|tempo|synth|ambient|instrumental|vocal|voice|4k|slow|fast|angle|neon|sun|rain|mist|warm|cool)\b/i;
  const hasDetailCue = detailRegex.test(prompt) || words >= 8;
  const isReady = hasTimestamp && hasTool && hasCorePrompt;
  return { hasTimestamp, hasTool, hasCorePrompt, hasDetailCue, words, chars, isReady };
}

function analyzeBulkScript(rawText: string) {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const incompleteLines: number[] = [];
  let completeCount = 0;

  lines.forEach((line, idx) => {
    const hasPipeFormat = line.includes('|') && line.split('|').filter((p) => p.trim()).length >= 3;
    const hasTabFormat = line.includes('\t') && line.split('\t').filter((p) => p.trim()).length >= 3;
    const hasTsAndText = /^\s*\d{1,2}:\d{2}/.test(line) && line.length > 14;
    if (hasPipeFormat || hasTabFormat || hasTsAndText) {
      completeCount += 1;
    } else {
      incompleteLines.push(idx + 1);
    }
  });

  return {
    totalLines: lines.length,
    completeCount,
    incompleteLines,
  };
}

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

interface BrowserSpeechRecognitionResult extends ArrayLike<BrowserSpeechRecognitionAlternative> {
  isFinal?: boolean;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  lang: string;
  onstart: (() => void) | null;
  onsoundstart?: (() => void) | null;
  onsoundend?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onaudioend?: (() => void) | null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<BrowserSpeechRecognitionResult> }) => void) | null;
  onerror: ((event: { error?: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

function VoiceLevelBars({ level, active }: { level: number; active: boolean }) {
  const scales = [0.55, 1.0, 0.78, 0.45];
  return (
    <span className="inline-flex items-end gap-[2px] h-3.5" aria-hidden="true">
      {scales.map((mult, idx) => {
        const dynamicHeight = active ? Math.max(24, Math.min(100, Math.round((0.28 + level * 0.72 * mult) * 100))) : 28;
        return (
          <span
            key={idx}
            className={`w-[2.5px] rounded-full transition-all duration-75 ${
              active ? 'bg-cyan-300 shadow-[0_0_6px_rgba(103,232,249,0.7)]' : 'bg-slate-500'
            }`}
            style={{ height: `${dynamicHeight}%` }}
          />
        );
      })}
    </span>
  );
}

function PromptMicButton({
  listening,
  compact = false,
  onClick,
}: {
  listening: boolean;
  compact?: boolean;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
  const gradId = useId().replace(/:/g, '');
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={listening}
      aria-label={listening ? 'Stop voice dictation' : 'Dictate prompt using microphone'}
      title={listening ? 'Listening... click to stop dictation' : 'Voice dictate prompt'}
      className={`btn-tactile relative inline-flex items-center justify-center rounded-full border transition-all duration-200 shrink-0 ${
        compact ? 'w-7 h-7' : 'w-8 h-8'
      } ${
        listening
          ? 'bg-sky-500/25 border-cyan-300 text-cyan-100 shadow-[0_0_18px_rgba(56,189,248,0.55)]'
          : 'bg-[#151E30]/95 border-white/[0.14] text-slate-300 hover:border-cyan-400/55 hover:text-white hover:shadow-[0_0_12px_rgba(56,189,248,0.24)]'
      }`}
    >
      {listening && (
        <>
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full border border-cyan-300/70 animate-ping pointer-events-none"
          />
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-rose-400 border border-[#0B0F17] shadow-[0_0_6px_rgba(251,113,133,0.9)] animate-pulse pointer-events-none"
          />
        </>
      )}
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'}
      >
        <defs>
          <linearGradient id={`mic-grad-${gradId}`} x1="6" y1="3" x2="18" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={listening ? '#A5F3FC' : '#F8FAFC'} />
            <stop offset="55%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#A78BFA" />
          </linearGradient>
        </defs>
        {/* Studio condenser capsule */}
        <rect
          x="9"
          y="2.75"
          width="6"
          height="10.5"
          rx="3"
          fill={`url(#mic-grad-${gradId})`}
          fillOpacity={listening ? 0.42 : 0.16}
          stroke={`url(#mic-grad-${gradId})`}
          strokeWidth="1.75"
        />
        {/* Subtle capsule acoustic grill slits */}
        <path
          d="M10.75 6.25h2.5M10.75 8.5h2.5"
          stroke={`url(#mic-grad-${gradId})`}
          strokeWidth="1.3"
          strokeLinecap="round"
        />
        {/* Shock-mount cradle & stand */}
        <path
          d="M5.75 10.75a6.25 6.25 0 0 0 12.5 0"
          stroke={`url(#mic-grad-${gradId})`}
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <path
          d="M12 17v3.75M8.75 20.75h6.5"
          stroke={`url(#mic-grad-${gradId})`}
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

export function SceneQueueView({
  scenes,
  tools,
  mediaList,
  openInSameTab,
  loading,
  recentlyAddedIds,
  onParseScript,
  onAddSingleScene,
  onUpdateScene,
  onToggleScene,
  onDeleteScene,
  onClearScenes,
  onResetSample,
  onAttachFilesToScene,
  onRemoveMedia,
  onOpenToolsTab,
  onOpenTimelineTab,
}: SceneQueueViewProps) {
  const linkAttrs = getExternalLinkAttrs(openInSameTab);
  const [inputMode, setInputMode] = useState<'paste' | 'single'>(() => {
    if (typeof window === 'undefined') return 'single';
    try {
      const saved = window.sessionStorage.getItem('scenecue_draft_mode');
      if (saved === 'paste' || saved === 'single') return saved;
    } catch {
      // Ignore
    }
    return 'single';
  });
  const [inputExpanded, setInputExpanded] = useState(true);
  const [rawScript, setRawScript] = useState(() => {
    if (typeof window === 'undefined') return SAMPLE_SCRIPT;
    try {
      const saved = window.sessionStorage.getItem('scenecue_draft_raw');
      if (saved !== null) return saved;
    } catch {
      // Ignore
    }
    return SAMPLE_SCRIPT;
  });
  const [bulkDefaultTool, setBulkDefaultTool] = useState(tools[0]?.name || 'Google Flow');
  const [scriptFocused, setScriptFocused] = useState(false);
  const [singleTs, setSingleTs] = useState('00:00 - 00:05');
  const [tsManuallyEdited, setTsManuallyEdited] = useState(false);
  const [singleTool, setSingleTool] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = window.sessionStorage.getItem('scenecue_draft_tool');
        if (saved) return saved;
      } catch {
        // Ignore
      }
    }
    return tools[0]?.name || 'Google Flow';
  });
  const [singlePrompt, setSinglePrompt] = useState(() => {
    if (typeof window === 'undefined') return '';
    try {
      return window.sessionStorage.getItem('scenecue_draft_prompt') || '';
    } catch {
      return '';
    }
  });
  const [singlePromptFocused, setSinglePromptFocused] = useState(false);
  const [editingSceneId, setEditingSceneId] = useState<string | null>(null);
  const [guidedFeedback, setGuidedFeedback] = useState<string | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  useEffect(() => {
    try {
      window.sessionStorage.setItem('scenecue_draft_mode', inputMode);
      window.sessionStorage.setItem('scenecue_draft_raw', rawScript);
      if (!editingSceneId) {
        window.sessionStorage.setItem('scenecue_draft_tool', singleTool);
        window.sessionStorage.setItem('scenecue_draft_prompt', singlePrompt);
      }
    } catch {
      // Ignore storage errors
    }
  }, [inputMode, rawScript, singleTool, singlePrompt, editingSceneId]);
  const [submitting, setSubmitting] = useState(false);
  const [filter, setFilter] = useState<'all' | 'pending' | 'done'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [flashedId, setFlashedId] = useState<string | null>(null);
  const [inputAddFlash, setInputAddFlash] = useState(false);
  const [dragOverSceneId, setDragOverSceneId] = useState<string | null>(null);
  const [previewMediaId, setPreviewMediaId] = useState<string | null>(null);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);
  const [listeningTarget, setListeningTarget] = useState<'paste' | 'single' | null>(null);
  const [interimText, setInterimText] = useState('');
  const [speechLang, setSpeechLang] = useState<'en-US' | 'hi-IN'>('en-US');
  const [micLevel, setMicLevel] = useState(0);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [micNeedsFullTab, setMicNeedsFullTab] = useState(false);
  const guidedSectionRef = useRef<HTMLElement | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const speechSessionRef = useRef(0);
  const micPulseTimerRef = useRef<number | null>(null);
  const micNoticeTimerRef = useRef<number | null>(null);
  const silenceAutoStopTimerRef = useRef<number | null>(null);
  const guidedFeedbackTimerRef = useRef<number | null>(null);
  const dictationBaseTextRef = useRef('');
  const dictationTargetRef = useRef<'paste' | 'single' | null>(null);
  const hadSpeechInSessionRef = useRef(false);

  function showMicNotice(msg: string, needsFullTab = false) {
    setMicNotice(msg);
    setMicNeedsFullTab(needsFullTab);
    if (micNoticeTimerRef.current) {
      window.clearTimeout(micNoticeTimerRef.current);
    }
    micNoticeTimerRef.current = window.setTimeout(() => {
      setMicNotice(null);
      setMicNeedsFullTab(false);
      micNoticeTimerRef.current = null;
    }, needsFullTab ? 12000 : 6000);
  }

  function pulseMicLevel(level: number) {
    setMicLevel(level);
    if (micPulseTimerRef.current) {
      window.clearTimeout(micPulseTimerRef.current);
    }
    micPulseTimerRef.current = window.setTimeout(() => {
      setMicLevel((cur) => (cur > 0.22 ? 0.22 : cur));
      micPulseTimerRef.current = null;
    }, 320);
  }

  function clearSilenceAutoStop() {
    if (silenceAutoStopTimerRef.current) {
      window.clearTimeout(silenceAutoStopTimerRef.current);
      silenceAutoStopTimerRef.current = null;
    }
  }

  function scheduleSilenceAutoStop(sessionId: number, delayMs: number) {
    clearSilenceAutoStop();
    silenceAutoStopTimerRef.current = window.setTimeout(() => {
      silenceAutoStopTimerRef.current = null;
      if (speechSessionRef.current !== sessionId) return;
      stopVoiceDictation();
    }, delayMs);
  }

  function stopVoiceDictation() {
    speechSessionRef.current += 1;
    clearSilenceAutoStop();
    if (micPulseTimerRef.current) {
      window.clearTimeout(micPulseTimerRef.current);
      micPulseTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onsoundstart = null;
        recognitionRef.current.onsoundend = null;
        recognitionRef.current.onspeechstart = null;
        recognitionRef.current.onspeechend = null;
        recognitionRef.current.onaudioend = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        try {
          recognitionRef.current.abort?.();
        } catch {
          // Ignore abort errors
        }
      }
      recognitionRef.current = null;
    }
    hadSpeechInSessionRef.current = false;
    dictationTargetRef.current = null;
    setMicLevel(0);
    setListeningTarget(null);
    setInterimText('');
  }

  useEffect(() => {
    return () => {
      if (micNoticeTimerRef.current) {
        window.clearTimeout(micNoticeTimerRef.current);
      }
      if (micPulseTimerRef.current) {
        window.clearTimeout(micPulseTimerRef.current);
      }
      if (silenceAutoStopTimerRef.current) {
        window.clearTimeout(silenceAutoStopTimerRef.current);
      }
      if (guidedFeedbackTimerRef.current) {
        window.clearTimeout(guidedFeedbackTimerRef.current);
      }
      stopVoiceDictation();
    };
  }, []);

  const activeScene = scenes.find((s) => s.status !== 'done');
  const activeSceneId = activeScene ? activeScene.id : null;
  const doneCount = scenes.filter((s) => s.status === 'done').length;
  const progressPct = scenes.length > 0 ? Math.round((doneCount / scenes.length) * 100) : 0;

  const scriptStats = countWordsAndChars(rawScript);
  const singleStats = countWordsAndChars(singlePrompt);
  const guidedStatus = useMemo(
    () => analyzeGuidedPrompt(singleTs, singleTool, singlePrompt),
    [singleTs, singleTool, singlePrompt]
  );
  const bulkStatus = useMemo(() => analyzeBulkScript(rawScript), [rawScript]);

  const editingScene = useMemo(
    () => (editingSceneId ? scenes.find((s) => s.id === editingSceneId) || null : null),
    [editingSceneId, scenes]
  );

  // Clear stale editingSceneId if that scene was deleted or queue was replaced
  useEffect(() => {
    if (editingSceneId && !scenes.some((s) => s.id === editingSceneId)) {
      setEditingSceneId(null);
    }
  }, [editingSceneId, scenes]);

  // Auto-suggest next sequential timestamp from queue unless user edited manually or is editing an existing scene
  useEffect(() => {
    if (!tsManuallyEdited && !editingSceneId) {
      const nextStart = getNextSuggestedStartSec(scenes);
      setSingleTs(`${formatMmSs(nextStart)} - ${formatMmSs(nextStart + 5)}`);
    }
  }, [scenes, tsManuallyEdited, editingSceneId]);

  const matchingExistingScene = useMemo(() => {
    if (editingSceneId || !singleTs.trim()) return null;
    const key = normalizeTimestampKey(singleTs);
    return scenes.find((s) => normalizeTimestampKey(s.timestamp) === key) || null;
  }, [editingSceneId, singleTs, scenes]);

  const currentTsRange = useMemo(() => parseTsRange(singleTs), [singleTs]);
  const currentDurationSec =
    currentTsRange.endSec !== null && currentTsRange.endSec > currentTsRange.startSec
      ? currentTsRange.endSec - currentTsRange.startSec
      : null;

  const selectedToolObj = useMemo(
    () => tools.find((t) => t.name.toLowerCase() === singleTool.toLowerCase()),
    [tools, singleTool]
  );
  const detailChips = isAudioToolName(singleTool) ? AUDIO_DETAIL_CHIPS : VIDEO_DETAIL_CHIPS;

  const filteredScenes = scenes.filter((scene) => {
    if (filter === 'pending' && scene.status === 'done') return false;
    if (filter === 'done' && scene.status !== 'done') return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        scene.timestamp.toLowerCase().includes(q) ||
        scene.tool.toLowerCase().includes(q) ||
        scene.prompt.toLowerCase().includes(q)
      );
    }
    return true;
  });

  function triggerFlash(targetId: string) {
    setFlashedId(targetId);
    window.setTimeout(() => {
      setFlashedId((prev) => (prev === targetId ? null : prev));
    }, 620);
  }

  async function handleParse(mode: 'replace' | 'append') {
    setParseError(null);
    if (!rawScript.trim()) {
      setParseError('Paste at least one timestamped prompt line before parsing.');
      return;
    }
    setSubmitting(true);
    const err = await onParseScript(rawScript, mode);
    setSubmitting(false);
    if (err) {
      setParseError(err);
      return;
    }
    setInputAddFlash(true);
    window.setTimeout(() => setInputAddFlash(false), 620);
  }

  function showGuidedFeedback(msg: string) {
    setGuidedFeedback(msg);
    if (guidedFeedbackTimerRef.current) {
      window.clearTimeout(guidedFeedbackTimerRef.current);
    }
    guidedFeedbackTimerRef.current = window.setTimeout(() => {
      setGuidedFeedback(null);
      guidedFeedbackTimerRef.current = null;
    }, 3200);
  }

  function loadSceneIntoGuidedBuilder(scene: SceneItem) {
    if (listeningTarget && listeningTarget !== 'single') stopVoiceDictation();
    setEditingSceneId(scene.id);
    setInputMode('single');
    setInputExpanded(true);
    setTsManuallyEdited(true);
    setSingleTs(scene.timestamp);
    setSingleTool(scene.matchedToolName || scene.tool || tools[0]?.name || 'Custom AI');
    setSinglePrompt(scene.prompt);
    setParseError(null);
    setGuidedFeedback(null);
    window.requestAnimationFrame(() => {
      guidedSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }

  function cancelEditMode() {
    setEditingSceneId(null);
    setParseError(null);
    setSinglePrompt('');
    setTsManuallyEdited(false);
    const nextStart = getNextSuggestedStartSec(scenes);
    setSingleTs(`${formatMmSs(nextStart)} - ${formatMmSs(nextStart + 5)}`);
  }

  async function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    setParseError(null);
    if (!singleTs.trim()) {
      setParseError('Select or enter a timestamp slot before saving this scene.');
      return;
    }
    if (!singleTool.trim()) {
      setParseError('Choose which AI tool will generate this scene.');
      return;
    }
    if (!singlePrompt.trim()) {
      setParseError('Write or dictate your scene prompt before saving.');
      return;
    }

    const { startSec, endSec } = parseTsRange(singleTs);
    const clipDuration = endSec !== null && endSec > startSec ? endSec - startSec : 5;
    const nextStart = endSec !== null ? endSec : startSec + clipDuration;

    if (editingSceneId) {
      const targetId = editingSceneId;
      setSubmitting(true);
      const err = await onUpdateScene(targetId, {
        timestamp: singleTs.trim(),
        tool: singleTool || 'Custom AI',
        prompt: singlePrompt.trim(),
      });
      setSubmitting(false);
      if (err) {
        setParseError(err);
        return;
      }
      setEditingSceneId(null);
      setSinglePrompt('');
      setTsManuallyEdited(false);
      const nextSuggested = getNextSuggestedStartSec(
        scenes.map((s) => (s.id === targetId ? { ...s, timestamp: singleTs.trim() } : s))
      );
      setSingleTs(`${formatMmSs(nextSuggested)} - ${formatMmSs(nextSuggested + 5)}`);
      setInputAddFlash(true);
      triggerFlash(targetId);
      showGuidedFeedback(`Updated scene "${singleTs.trim()}" in the queue.`);
      window.setTimeout(() => setInputAddFlash(false), 620);
      return;
    }

    setSubmitting(true);
    const err = await onAddSingleScene({
      timestamp: singleTs.trim(),
      tool: singleTool || 'Custom AI',
      prompt: singlePrompt.trim(),
    });
    setSubmitting(false);
    if (err) {
      setParseError(err);
      return;
    }
    setSinglePrompt('');
    setTsManuallyEdited(false);
    setSingleTs(`${formatMmSs(nextStart)} - ${formatMmSs(nextStart + clipDuration)}`);
    setInputAddFlash(true);
    showGuidedFeedback('Added new scene to your queue.');
    window.setTimeout(() => setInputAddFlash(false), 620);
  }

  function applyDurationPreset(durationSec: number) {
    const { startSec } = parseTsRange(singleTs);
    setTsManuallyEdited(true);
    setSingleTs(`${formatMmSs(startSec)} - ${formatMmSs(startSec + durationSec)}`);
  }

  function applyAutoNextTimestamp(durationSec = 5) {
    const nextStart = getNextSuggestedStartSec(scenes);
    setEditingSceneId(null);
    setTsManuallyEdited(false);
    setSingleTs(`${formatMmSs(nextStart)} - ${formatMmSs(nextStart + durationSec)}`);
  }

  function togglePromptChip(chip: string) {
    setSinglePrompt((prev) => {
      const escaped = chip.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const existingPattern = new RegExp(`(?:,\\s*|\\s+)?${escaped}`, 'i');
      if (existingPattern.test(prev)) {
        return prev
          .replace(existingPattern, '')
          .replace(/^[,\s]+|[,\s]+$/g, '')
          .replace(/,\s*,+/g, ', ')
          .trim();
      }
      const trimmed = prev.trim();
      if (!trimmed) return chip;
      const endsWithPunct = /[,.;:]$/.test(trimmed);
      return `${trimmed}${endsWithPunct ? ' ' : ', '}${chip}`;
    });
  }

  function handleAutoFixBulkLines() {
    const lines = rawScript
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let cursor = getNextSuggestedStartSec(scenes);
    const fallbackTool = bulkDefaultTool || tools[0]?.name || 'Google Flow';

    const fixed = lines.map((line) => {
      const hasPipe = line.includes('|') && line.split('|').filter((p) => p.trim()).length >= 3;
      const hasTab = line.includes('\t') && line.split('\t').filter((p) => p.trim()).length >= 3;
      if (hasPipe || hasTab) {
        if (hasPipe) {
          const parts = line.split('|').map((p) => p.trim());
          const tsMatch = parts[0]?.match(/\d{1,2}:\d{2}(?::\d{2})?/g);
          if (tsMatch && tsMatch.length > 0) {
            const parsedEnd = tsMatch.length > 1 ? parseTsSeconds(tsMatch[1]) : null;
            if (parsedEnd !== null) cursor = Math.max(cursor, parsedEnd);
          }
        }
        return line;
      }

      const tsOnly = line.match(/^(\d{1,2}:\d{2}(?:\s*[-–—to]+\s*\d{1,2}:\d{2})?)\s*[:|\-]?\s*(.+)$/i);
      if (tsOnly) {
        const tsStr = tsOnly[1];
        const rest = tsOnly[2];
        const { startSec, endSec } = parseTsRange(tsStr);
        cursor = Math.max(cursor, endSec !== null ? endSec : startSec + 5);
        return `${tsStr} | ${fallbackTool} | ${rest}`;
      }

      const tsLabel = `${formatMmSs(cursor)} - ${formatMmSs(cursor + 5)}`;
      cursor += 5;
      return `${tsLabel} | ${fallbackTool} | ${line}`;
    });

    setRawScript(fixed.join('\n'));
    setParseError(null);
  }

  async function handleCopy(scene: SceneItem, keyPrefix = '') {
    const ok = await copyToClipboard(scene.prompt);
    if (ok) {
      const token = `${keyPrefix}${scene.id}`;
      setCopiedId(token);
      triggerFlash(token);
      setTimeout(() => {
        setCopiedId((prev) => (prev === token ? null : prev));
      }, 1500);
    }
  }

  async function handleDropFiles(sceneId: string, files: FileList | null) {
    setDragOverSceneId(null);
    if (!files || files.length === 0) return;
    await onAttachFilesToScene(sceneId, files);
    triggerFlash(sceneId);
  }

  function toggleInlineAudio(media: AttachedMedia) {
    if (playingAudioId === media.id) {
      audioPlayerRef.current?.pause();
      setPlayingAudioId(null);
      return;
    }
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
    }
    const audio = new Audio(media.objectUrl);
    audioPlayerRef.current = audio;
    audio.onended = () => setPlayingAudioId(null);
    audio.play().catch(() => {});
    setPlayingAudioId(media.id);
  }

  function joinDictatedText(base: string, spoken: string, asNewLine = false): string {
    const cleanSpoken = spoken.trim();
    if (!cleanSpoken) return base;
    if (!base.trim()) return cleanSpoken;
    if (asNewLine) {
      return base.endsWith('\n') ? `${base}${cleanSpoken}` : `${base}\n${cleanSpoken}`;
    }
    return base.endsWith(' ') || base.endsWith('\n') ? `${base}${cleanSpoken}` : `${base} ${cleanSpoken}`;
  }

  function startSpeechSession(target: 'paste' | 'single', langOverride?: 'en-US' | 'hi-IN') {
    setMicNotice(null);
    setMicNeedsFullTab(false);
    const activeLang = langOverride || speechLang;

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      showMicNotice('Voice dictation requires HTTPS or localhost.');
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const SpeechRecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      showMicNotice(
        'Voice dictation API is not supported in this browser. Try Chrome, or tap the text box to use your phone keyboard mic.',
        isRunningInIframe()
      );
      return;
    }

    stopVoiceDictation();
    const sessionId = speechSessionRef.current;
    const isMobileDevice =
      typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

    dictationTargetRef.current = target;
    dictationBaseTextRef.current = target === 'paste' ? rawScript : singlePrompt;
    hadSpeechInSessionRef.current = false;

    try {
      const recognition = new SpeechRecCtor();
      // Mobile Chrome/Safari handle single-utterance mode reliably without duplicating interim text
      recognition.continuous = !isMobileDevice;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.lang = activeLang;

      recognition.onstart = () => {
        if (speechSessionRef.current !== sessionId) return;
        setListeningTarget(target);
        setMicLevel(0.24);
        // Safety auto-stop if no speech begins within 7 seconds
        scheduleSilenceAutoStop(sessionId, 7000);
      };

      recognition.onsoundstart = () => {
        if (speechSessionRef.current !== sessionId) return;
        pulseMicLevel(0.55);
        scheduleSilenceAutoStop(sessionId, 3800);
      };

      recognition.onspeechstart = () => {
        if (speechSessionRef.current !== sessionId) return;
        hadSpeechInSessionRef.current = true;
        pulseMicLevel(0.75);
        scheduleSilenceAutoStop(sessionId, 3500);
      };

      recognition.onspeechend = () => {
        if (speechSessionRef.current !== sessionId) return;
        if (hadSpeechInSessionRef.current) {
          scheduleSilenceAutoStop(sessionId, 1100);
        }
      };

      recognition.onsoundend = () => {
        if (speechSessionRef.current !== sessionId) return;
        if (hadSpeechInSessionRef.current) {
          scheduleSilenceAutoStop(sessionId, 1100);
        }
      };

      recognition.onaudioend = () => {
        if (speechSessionRef.current !== sessionId) return;
        stopVoiceDictation();
      };

      recognition.onresult = (event) => {
        if (speechSessionRef.current !== sessionId) return;
        pulseMicLevel(0.92);

        const finalizedParts: string[] = [];
        const interimParts: string[] = [];

        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result?.[0]?.transcript || '';
          if (!text.trim()) continue;
          if (result.isFinal) {
            finalizedParts.push(text.trim());
          } else {
            interimParts.push(text.trim());
          }
        }

        const finalText = finalizedParts.join(' ').trim();
        const interimOnly = interimParts.join(' ').trim();
        const combined = [finalText, interimOnly].filter(Boolean).join(' ').trim();

        setInterimText(interimOnly || finalText);

        if (combined) {
          hadSpeechInSessionRef.current = true;
          const nextValue = joinDictatedText(
            dictationBaseTextRef.current,
            combined,
            target === 'paste'
          );
          if (target === 'paste') {
            setRawScript(nextValue);
          } else {
            setSinglePrompt(nextValue);
          }

          // Auto-stop shortly after sentence finalizes or after brief silence following speech
          if (finalText && !interimOnly) {
            scheduleSilenceAutoStop(sessionId, 1500);
          } else {
            scheduleSilenceAutoStop(sessionId, 2400);
          }
        }
      };

      recognition.onerror = (event) => {
        if (speechSessionRef.current !== sessionId) return;
        const errCode = event.error || '';
        stopVoiceDictation();
        const inFrame = isRunningInIframe();
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed') {
          showMicNotice(
            inFrame
              ? 'Microphone access is blocked inside the preview window. Open in a full tab or use your phone keyboard mic.'
              : 'Microphone permission was blocked. Allow microphone access in your browser settings and try again.',
            inFrame
          );
        } else if (errCode === 'audio-capture') {
          showMicNotice('No working microphone was detected on this device.');
        } else if (errCode === 'network') {
          showMicNotice('Speech service is unreachable right now. Check your connection or use your phone keyboard mic.');
        } else if (errCode === 'no-speech') {
          showMicNotice('No speech heard. Tap the mic and speak clearly near your device.');
        } else if (errCode && errCode !== 'aborted') {
          showMicNotice(`Voice dictation stopped (${errCode}).`, inFrame);
        }
      };

      recognition.onend = () => {
        if (speechSessionRef.current !== sessionId) return;
        stopVoiceDictation();
      };

      recognitionRef.current = recognition;
      setListeningTarget(target);
      setInterimText('');
      setMicLevel(0.22);
      recognition.start();
    } catch {
      stopVoiceDictation();
      showMicNotice(
        isRunningInIframe()
          ? 'Microphone access is restricted inside the preview frame. Open in a full tab to dictate.'
          : 'Could not start voice dictation in this browser tab.',
        isRunningInIframe()
      );
    }
  }

  function handleToggleMic(target: 'paste' | 'single') {
    if (listeningTarget === target) {
      stopVoiceDictation();
      return;
    }
    startSpeechSession(target);
  }

  function handleSwitchSpeechLang(nextLang: 'en-US' | 'hi-IN') {
    setSpeechLang(nextLang);
    if (listeningTarget) {
      startSpeechSession(listeningTarget, nextLang);
    }
  }

  return (
    <div className="space-y-6">
      {/* Active Scene Quick-Launch Card */}
      {activeScene && (
        <section
          className={`studio-spotlight relative backdrop-blur-md border border-sky-400/35 rounded-xl p-3.5 sm:p-5 overflow-hidden ${
            flashedId === `spot-${activeScene.id}` ? 'confirm-flash' : ''
          }`}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/65 to-transparent"
          />
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 sm:gap-4 mb-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-sky-300">Next Pending Scene</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="font-mono font-semibold text-white tabular-nums">{activeScene.timestamp}</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="font-medium text-slate-200">{activeScene.matchedToolName || activeScene.tool}</span>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              {activeScene.toolUrl && (
                <a
                  href={activeScene.toolUrl}
                  {...linkAttrs}
                  onClick={triggerTactileRipple}
                  className="btn-tactile inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-semibold text-slate-100 bg-white/[0.06] border border-white/[0.12] rounded-lg hover:bg-white/[0.11] whitespace-nowrap shrink-0"
                >
                  <span className="truncate">Open {activeScene.matchedToolName || activeScene.tool}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </a>
              )}
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  handleCopy(activeScene, 'spot-');
                }}
                className={`btn-tactile inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 ${
                  copiedId === `spot-${activeScene.id}`
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                }`}
              >
                {copiedId === `spot-${activeScene.id}` ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    Copy Active Prompt
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  loadSceneIntoGuidedBuilder(activeScene);
                }}
                className="btn-tactile inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-200 bg-white/[0.05] border border-white/[0.1] rounded-lg hover:bg-white/[0.1] hover:text-white whitespace-nowrap shrink-0"
              >
                <Pencil className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                Edit
              </button>
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  onToggleScene(activeScene.id);
                }}
                className="btn-tactile inline-flex items-center justify-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-semibold text-slate-200 bg-white/[0.05] border border-white/[0.1] rounded-lg hover:bg-emerald-500/15 hover:text-emerald-300 hover:border-emerald-500/30 whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                Mark Done
              </button>
            </div>
          </div>
          <p
            className={`text-sm text-slate-200 leading-relaxed bg-[#0B0F17]/85 border border-white/[0.07] rounded-lg px-3.5 sm:px-4 py-2.5 sm:py-3 break-words ${
              flashedId === `spot-${activeScene.id}` ? 'confirm-flash' : ''
            }`}
          >
            {activeScene.prompt}
          </p>
        </section>
      )}

      {/* Script Input Panel */}
      <section
        ref={guidedSectionRef}
        className={`studio-surface backdrop-blur-md border rounded-xl overflow-hidden ${
          editingScene
            ? 'border-cyan-400/50 shadow-[0_0_24px_-6px_rgba(56,189,248,0.28)]'
            : 'border-white/[0.09]'
        } ${inputAddFlash ? 'confirm-flash' : ''}`}
      >
        <div className="px-3.5 sm:px-5 py-3.5 sm:py-4 flex flex-wrap items-center justify-between gap-3 sm:gap-4 border-b border-white/[0.07]">
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-white">Create &amp; Edit Scene Prompts</h1>
            <p className="hidden sm:block text-xs text-slate-400 mt-0.5">
              Build a new scene or pick any existing timestamp slot to update its AI tool, timing, and prompt in place.
            </p>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
            <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-white/[0.07] rounded-lg">
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  if (listeningTarget && listeningTarget !== 'single') stopVoiceDictation();
                  setInputMode('single');
                  setInputExpanded(true);
                }}
                className={`btn-tactile px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  inputMode === 'single' ? 'bg-white/[0.12] text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Guided Builder
              </button>
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  if (listeningTarget && listeningTarget !== 'paste') stopVoiceDictation();
                  setInputMode('paste');
                  setInputExpanded(true);
                }}
                className={`btn-tactile px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  inputMode === 'paste' ? 'bg-white/[0.12] text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Bulk Script
              </button>
            </div>

            <button
              type="button"
              onClick={(e) => {
                triggerTactileRipple(e);
                setInputExpanded((prev) => !prev);
              }}
              aria-label={inputExpanded ? 'Collapse input panel' : 'Expand input panel'}
              className="btn-tactile p-2 text-slate-400 hover:text-white bg-white/[0.04] border border-white/[0.08] rounded-lg shrink-0"
            >
              {inputExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {inputExpanded && (
          <div className="p-3.5 sm:p-5">
            {inputMode === 'paste' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <span className="text-xs text-slate-400">
                    Format: <code className="text-slate-200 bg-white/[0.06] px-1.5 py-0.5 rounded">00:00 - 00:05 | Kling AI | Exact prompt</code>
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      triggerTactileRipple(e);
                      setRawScript(SAMPLE_SCRIPT);
                    }}
                    className="btn-tactile inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-300 bg-white/[0.05] border border-white/[0.08] rounded-md hover:bg-white/[0.1] hover:text-white whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Insert Sample
                  </button>
                </div>

                <div className="relative">
                  <textarea
                    value={rawScript}
                    onChange={(e) => setRawScript(e.target.value)}
                    onFocus={() => setScriptFocused(true)}
                    onBlur={() => setScriptFocused(false)}
                    rows={5}
                    placeholder="00:00 - 00:05 | Google Flow | Slow aerial dolly over a rain-slicked neon alley..."
                    className={`scenecue-input w-full rounded-lg border bg-[#0B0F17] px-3.5 pt-2.5 pb-11 pr-14 text-[13px] font-mono text-slate-100 placeholder:text-slate-500 transition-all ${
                      listeningTarget === 'paste'
                        ? 'border-cyan-400/75 shadow-[0_0_0_3px_rgba(56,189,248,0.22),0_0_24px_-4px_rgba(56,189,248,0.28)]'
                        : 'border-white/[0.1]'
                    }`}
                  />
                  <div className="absolute bottom-2.5 right-3 flex items-center gap-2">
                    <div
                      aria-live="polite"
                      className={`pointer-events-none inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#101521]/95 border text-[11px] font-mono tabular-nums transition-opacity duration-200 ${
                        listeningTarget === 'paste'
                          ? 'opacity-100 border-cyan-400/50 text-cyan-200'
                          : scriptFocused
                            ? 'opacity-100 border-sky-400/25 text-sky-200'
                            : 'opacity-0 border-sky-400/25 text-sky-200'
                      }`}
                    >
                      {listeningTarget === 'paste' ? (
                        <>
                          <VoiceLevelBars level={micLevel} active />
                          <span>Listening</span>
                        </>
                      ) : (
                        `${scriptStats.words} words · ${scriptStats.chars} chars`
                      )}
                    </div>
                    <PromptMicButton
                      listening={listeningTarget === 'paste'}
                      onClick={(e) => {
                        triggerTactileRipple(e);
                        handleToggleMic('paste');
                      }}
                    />
                  </div>
                </div>

                {listeningTarget === 'paste' && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 rounded-lg bg-sky-500/10 border border-cyan-400/35 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse shrink-0" />
                      <VoiceLevelBars level={micLevel} active />
                      <span className="font-semibold text-cyan-200 shrink-0">Dictating</span>
                      <span className="text-slate-300 truncate italic">
                        {interimText ? `"${interimText}"` : 'Speak naturally — auto-stops when you pause'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSwitchSpeechLang(speechLang === 'en-US' ? 'hi-IN' : 'en-US')}
                        className="px-2 py-0.5 text-[11px] font-mono font-semibold text-sky-200 bg-[#0B0F17]/80 border border-white/[0.12] rounded hover:border-cyan-400/50"
                        title="Switch voice dictation language"
                      >
                        {speechLang === 'en-US' ? 'EN' : 'HI'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          stopVoiceDictation();
                        }}
                        className="btn-tactile inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold text-rose-200 bg-rose-500/15 border border-rose-400/35 rounded hover:bg-rose-500/25"
                      >
                        <Square className="w-2.5 h-2.5 fill-current" />
                        Stop
                      </button>
                    </div>
                  </div>
                )}

                {bulkStatus.totalLines > 0 && (
                  <div
                    className={`mt-2.5 flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 rounded-lg border text-xs ${
                      bulkStatus.incompleteLines.length === 0
                        ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                        : 'bg-amber-500/10 border-amber-400/35 text-amber-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {bulkStatus.incompleteLines.length === 0 ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>
                            All {bulkStatus.completeCount} lines include Timestamp, AI Tool, and Prompt.
                          </span>
                        </>
                      ) : (
                        <>
                          <AlertCircle className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                          <span>
                            {bulkStatus.incompleteLines.length} line(s) missing Timestamp or AI Tool (line{' '}
                            {bulkStatus.incompleteLines.slice(0, 4).join(', ')}
                            {bulkStatus.incompleteLines.length > 4 ? '…' : ''})
                          </span>
                        </>
                      )}
                    </div>
                    {bulkStatus.incompleteLines.length > 0 && (
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          aria-label="Fallback AI tool for auto-fix"
                          value={bulkDefaultTool}
                          onChange={(e) => setBulkDefaultTool(e.target.value)}
                          className="rounded-md border border-white/[0.15] bg-[#0B0F17] px-2 py-1 text-[11px] text-white"
                        >
                          {tools.map((t) => (
                            <option key={t.id} value={t.name}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={(e) => {
                            triggerTactileRipple(e);
                            handleAutoFixBulkLines();
                          }}
                          className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-950 bg-amber-300 rounded-md hover:bg-amber-200 whitespace-nowrap"
                        >
                          <Wand2 className="w-3 h-3" />
                          Auto-Fill Missing
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {micNotice && (
                  <div
                    role="status"
                    className="mt-2.5 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-sky-400/30 bg-sky-500/10 text-xs text-sky-200"
                  >
                    <span>{micNotice}</span>
                    {micNeedsFullTab && typeof window !== 'undefined' && (
                      <a
                        href={window.location.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-400 text-slate-950 font-semibold hover:bg-sky-300 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Open Full Tab for Mic
                      </a>
                    )}
                  </div>
                )}

                {parseError && (
                  <p className="mt-2 text-xs font-medium text-red-400" role="alert">
                    {parseError}
                  </p>
                )}

                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={(e) => {
                        triggerTactileRipple(e);
                        handleParse('replace');
                      }}
                      className="btn-tactile inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 rounded-lg hover:bg-sky-300 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      Parse &amp; Load Queue
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={(e) => {
                        triggerTactileRipple(e);
                        handleParse('append');
                      }}
                      className="btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.1] disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Append to Queue
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        triggerTactileRipple(e);
                        onResetSample();
                      }}
                      className="btn-tactile px-3 py-2 text-xs font-medium text-slate-400 hover:text-white rounded-lg whitespace-nowrap shrink-0"
                    >
                      Restore Demo Queue
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        triggerTactileRipple(e);
                        onClearScenes();
                      }}
                      className="btn-tactile px-3 py-2 text-xs font-medium text-red-400 hover:bg-red-500/10 rounded-lg whitespace-nowrap shrink-0"
                    >
                      Clear Queue
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <form onSubmit={handleQuickAdd} className="space-y-4">
                {editingScene && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-lg bg-cyan-500/12 border border-cyan-400/40 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Pencil className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      <span className="text-cyan-100 font-semibold">
                        Editing existing scene:
                      </span>
                      <span className="font-mono text-white bg-[#0B0F17]/80 px-2 py-0.5 rounded border border-white/[0.1]">
                        {editingScene.timestamp}
                      </span>
                      <span className="text-slate-300 truncate">
                        ({editingScene.matchedToolName || editingScene.tool})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        triggerTactileRipple(e);
                        cancelEditMode();
                      }}
                      className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-200 bg-white/[0.07] border border-white/[0.12] rounded-md hover:bg-white/[0.12] whitespace-nowrap"
                    >
                      <X className="w-3 h-3" />
                      Cancel Edit
                    </button>
                  </div>
                )}

                {/* Mobile Compact Timestamp + Choose AI App (zero button clutter on phone) */}
                <div className="md:hidden space-y-3">
                  {scenes.length > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <select
                        aria-label="Edit an existing timestamp scene on mobile"
                        value={editingSceneId || ''}
                        onChange={(e) => {
                          const pickedId = e.target.value;
                          if (!pickedId) {
                            cancelEditMode();
                            return;
                          }
                          const found = scenes.find((s) => s.id === pickedId);
                          if (found) loadSceneIntoGuidedBuilder(found);
                        }}
                        className="flex-1 min-w-0 rounded-lg border border-white/[0.14] bg-[#0B0F17] px-2.5 py-2 text-xs text-slate-200"
                      >
                        <option value="">Edit existing scene slot...</option>
                        {scenes.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.timestamp} · {s.matchedToolName || s.tool}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => applyAutoNextTimestamp(5)}
                        className="px-2.5 py-2 rounded-lg border border-sky-400/25 bg-sky-500/10 text-xs font-medium text-sky-300 whitespace-nowrap shrink-0"
                      >
                        Auto-Next
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-12 gap-2.5 items-end">
                    <div className="col-span-5 space-y-1">
                      <label htmlFor="quick-ts-mobile" className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300">
                        <Clock className="w-3 h-3 text-sky-400" />
                        Timestamp
                      </label>
                      <input
                        id="quick-ts-mobile"
                        type="text"
                        value={singleTs}
                        onChange={(e) => {
                          setTsManuallyEdited(true);
                          setSingleTs(e.target.value);
                        }}
                        placeholder="00:00 - 00:05"
                        className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0B0F17] px-2.5 py-2 text-xs font-mono text-white placeholder:text-slate-500"
                      />
                    </div>

                    <div className="col-span-7 space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <label htmlFor="quick-tool-mobile" className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300">
                          <Sparkles className="w-3 h-3 text-violet-300" />
                          AI App
                        </label>
                        <div className="flex items-center gap-2">
                          {selectedToolObj?.url && (
                            <a
                              href={selectedToolObj.url}
                              {...linkAttrs}
                              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-sky-300"
                            >
                              Open
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={onOpenToolsTab}
                            className="text-[11px] font-medium text-slate-400 hover:text-white"
                          >
                            Apps
                          </button>
                        </div>
                      </div>
                      <select
                        id="quick-tool-mobile"
                        value={singleTool}
                        onChange={(e) => setSingleTool(e.target.value)}
                        className="scenecue-input w-full rounded-lg border border-cyan-400/35 bg-[#0B0F17] px-2.5 py-2 text-xs font-medium text-white"
                      >
                        {tools.map((tool) => (
                          <option key={tool.id} value={tool.name}>
                            {tool.name}
                          </option>
                        ))}
                        <option value="Custom AI">Custom AI</option>
                      </select>
                    </div>
                  </div>

                  {/* Single swipeable duration line on mobile */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">Duration:</span>
                    {[3, 5, 8, 10, 15, 30].map((sec) => {
                      const isActivePreset = currentDurationSec === sec;
                      return (
                        <button
                          key={sec}
                          type="button"
                          onClick={(e) => {
                            triggerTactileRipple(e);
                            applyDurationPreset(sec);
                          }}
                          className={`btn-tactile px-2.5 py-1 text-[11px] font-mono font-medium rounded-md border whitespace-nowrap shrink-0 ${
                            isActivePreset
                              ? 'bg-sky-500/20 border-cyan-400/65 text-white'
                              : 'text-slate-300 bg-[#0B0F17] border-white/[0.08]'
                          }`}
                        >
                          +{sec}s
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={(e) => {
                        triggerTactileRipple(e);
                        setTsManuallyEdited(true);
                        setSingleTs('00:00 - 00:30');
                      }}
                      className={`btn-tactile px-2.5 py-1 text-[11px] font-mono font-medium rounded-md border whitespace-nowrap shrink-0 ${
                        normalizeTimestampKey(singleTs) === '0-30'
                          ? 'bg-cyan-500/25 border-cyan-300 text-white'
                          : 'text-cyan-200 bg-cyan-500/10 border-cyan-400/25'
                      }`}
                    >
                      00:00–00:30 BG
                    </button>
                  </div>

                  {!editingScene && matchingExistingScene && (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-400/30 text-[11px] text-amber-200">
                      <span className="truncate">
                        Slot exists ({matchingExistingScene.matchedToolName || matchingExistingScene.tool})
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          loadSceneIntoGuidedBuilder(matchingExistingScene);
                        }}
                        className="font-semibold text-amber-100 underline decoration-amber-300/70 whitespace-nowrap shrink-0"
                      >
                        Edit This Scene
                      </button>
                    </div>
                  )}
                </div>

                {/* Desktop Step 1 & 2: Full Timestamp Picker + Visual AI Tool Grid (unchanged on desktop) */}
                <div className="hidden md:grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                  <div className="lg:col-span-5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="quick-ts" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                        <Clock className="w-3.5 h-3.5 text-sky-400" />
                        1. Timestamp Slot
                      </label>
                      <div className="flex items-center gap-2">
                        {scenes.length > 0 && (
                          <select
                            aria-label="Edit an existing timestamp scene"
                            value={editingSceneId || ''}
                            onChange={(e) => {
                              const pickedId = e.target.value;
                              if (!pickedId) {
                                cancelEditMode();
                                return;
                              }
                              const found = scenes.find((s) => s.id === pickedId);
                              if (found) loadSceneIntoGuidedBuilder(found);
                            }}
                            className="rounded-md border border-white/[0.14] bg-[#0B0F17] px-2 py-1 text-[11px] text-slate-200 max-w-[165px]"
                          >
                            <option value="">Edit existing slot...</option>
                            {scenes.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.timestamp} · {s.matchedToolName || s.tool}
                              </option>
                            ))}
                          </select>
                        )}
                        <button
                          type="button"
                          onClick={() => applyAutoNextTimestamp(5)}
                          className="text-[11px] font-medium text-sky-300 hover:text-sky-200 whitespace-nowrap"
                        >
                          Auto-Next
                        </button>
                      </div>
                    </div>
                    <input
                      id="quick-ts"
                      type="text"
                      value={singleTs}
                      onChange={(e) => {
                        setTsManuallyEdited(true);
                        setSingleTs(e.target.value);
                      }}
                      placeholder="00:00 - 00:05"
                      className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0B0F17] px-3 py-2 text-sm font-mono text-white placeholder:text-slate-500"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[3, 5, 8, 10, 15, 30].map((sec) => {
                        const isActivePreset = currentDurationSec === sec;
                        return (
                          <button
                            key={sec}
                            type="button"
                            onClick={(e) => {
                              triggerTactileRipple(e);
                              applyDurationPreset(sec);
                            }}
                            className={`btn-tactile px-2 py-1 text-[11px] font-mono font-medium rounded-md border transition-colors ${
                              isActivePreset
                                ? 'bg-sky-500/20 border-cyan-400/65 text-white'
                                : 'text-slate-300 bg-[#0B0F17] border-white/[0.08] hover:border-sky-400/45 hover:text-white'
                            }`}
                          >
                            +{sec}s
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          setTsManuallyEdited(true);
                          setSingleTs('00:00 - 00:30');
                        }}
                        className={`btn-tactile px-2 py-1 text-[11px] font-mono font-medium rounded-md border transition-colors ${
                          normalizeTimestampKey(singleTs) === '0-30'
                            ? 'bg-cyan-500/25 border-cyan-300 text-white'
                            : 'text-cyan-200 bg-cyan-500/10 border-cyan-400/25 hover:bg-cyan-500/20'
                        }`}
                      >
                        00:00–00:30 BG
                      </button>
                    </div>
                    {!editingScene && matchingExistingScene && (
                      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-400/30 text-[11px] text-amber-200">
                        <span className="truncate">
                          Slot exists ({matchingExistingScene.matchedToolName || matchingExistingScene.tool})
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            triggerTactileRipple(e);
                            loadSceneIntoGuidedBuilder(matchingExistingScene);
                          }}
                          className="font-semibold text-amber-100 underline decoration-amber-300/70 hover:text-white whitespace-nowrap"
                        >
                          Edit This Scene
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Step 2: Visual AI Tool Selector ("this AI or that AI") */}
                  <div className="lg:col-span-7 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                        <Sparkles className="w-3.5 h-3.5 text-violet-300" />
                        2. Choose AI App
                      </span>
                      <div className="flex items-center gap-3">
                        {selectedToolObj?.url && (
                          <a
                            href={selectedToolObj.url}
                            {...linkAttrs}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:text-sky-200"
                          >
                            Open {selectedToolObj.name}
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={onOpenToolsTab}
                          className="text-[11px] font-medium text-slate-400 hover:text-white"
                        >
                          Manage Apps
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {tools.map((tool) => {
                        const selected = singleTool.toLowerCase() === tool.name.toLowerCase();
                        return (
                          <button
                            key={tool.id}
                            type="button"
                            onClick={(e) => {
                              triggerTactileRipple(e);
                              setSingleTool(tool.name);
                            }}
                            className={`btn-tactile inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-all whitespace-nowrap ${
                              selected
                                ? 'bg-sky-500/20 border-cyan-400/70 text-white shadow-[0_0_12px_-2px_rgba(56,189,248,0.4)]'
                                : 'bg-[#0B0F17]/90 border-white/[0.08] text-slate-300 hover:border-white/[0.2] hover:text-white'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                selected ? 'bg-cyan-300' : 'bg-slate-500'
                              }`}
                            />
                            {tool.name}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          setSingleTool('Custom AI');
                        }}
                        className={`btn-tactile px-2.5 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap ${
                          singleTool === 'Custom AI'
                            ? 'bg-sky-500/20 border-cyan-400/70 text-white'
                            : 'bg-[#0B0F17]/90 border-white/[0.08] text-slate-400 hover:text-white'
                        }`}
                      >
                        Custom AI
                      </button>
                    </div>
                  </div>
                </div>

                {/* Step 3: Prompt Box + Voice Mic + Quick Detail Boosters */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="quick-prompt" className="text-xs font-semibold text-slate-200">
                      3. Write or Dictate Scene Prompt
                    </label>
                    <span className="text-[11px] text-slate-400">
                      Target: <strong className="text-sky-300">{singleTool}</strong> ·{' '}
                      <span className="font-mono text-slate-300">{singleTs || 'Set timestamp'}</span>
                    </span>
                  </div>

                  <div className="relative">
                    <textarea
                      id="quick-prompt"
                      rows={3}
                      value={singlePrompt}
                      onChange={(e) => setSinglePrompt(e.target.value)}
                      onFocus={() => setSinglePromptFocused(true)}
                      onBlur={() => setSinglePromptFocused(false)}
                      placeholder={
                        isAudioToolName(singleTool)
                          ? 'Describe mood, instruments, tempo (e.g., Atmospheric synth pads, 94 BPM, warm sub-bass, instrumental only)...'
                          : 'Describe subject, action, camera movement, and lighting (e.g., Slow tracking shot through misty pine forest at golden hour)...'
                      }
                      className={`scenecue-input w-full rounded-lg border bg-[#0B0F17] px-3.5 pt-2.5 pb-11 pr-14 text-sm text-white placeholder:text-slate-500 transition-all ${
                        listeningTarget === 'single'
                          ? 'border-cyan-400/75 shadow-[0_0_0_3px_rgba(56,189,248,0.22),0_0_24px_-4px_rgba(56,189,248,0.28)]'
                          : 'border-white/[0.1]'
                      }`}
                    />
                    <div className="absolute bottom-2.5 right-3 flex items-center gap-2">
                      <div
                        aria-live="polite"
                        className={`pointer-events-none inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#101521]/95 border text-[11px] font-mono tabular-nums transition-opacity duration-200 ${
                          listeningTarget === 'single'
                            ? 'opacity-100 border-cyan-400/50 text-cyan-200'
                            : singlePromptFocused
                              ? 'opacity-100 border-sky-400/25 text-sky-200'
                              : 'opacity-0 border-sky-400/25 text-sky-200'
                        }`}
                      >
                        {listeningTarget === 'single' ? (
                          <>
                            <VoiceLevelBars level={micLevel} active />
                            <span>Listening</span>
                          </>
                        ) : (
                          `${singleStats.words} words · ${singleStats.chars} chars`
                        )}
                      </div>
                      <PromptMicButton
                        listening={listeningTarget === 'single'}
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          handleToggleMic('single');
                        }}
                      />
                    </div>
                  </div>

                  {/* Quick Detail Boosters (single swipe row on mobile, wrapped on desktop) */}
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar md:flex-wrap pt-0.5 pb-0.5">
                    <span className="text-[11px] text-slate-400 mr-1 whitespace-nowrap shrink-0">Add detail:</span>
                    {detailChips.map((chip) => {
                      const active = singlePrompt.toLowerCase().includes(chip.toLowerCase());
                      return (
                        <button
                          key={chip}
                          type="button"
                          aria-pressed={active}
                          onClick={(e) => {
                            triggerTactileRipple(e);
                            togglePromptChip(chip);
                          }}
                          className={`btn-tactile px-2.5 py-1 md:px-2 md:py-0.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-sky-500/20 border-cyan-400/60 text-cyan-100'
                              : 'text-slate-300 bg-white/[0.04] border-white/[0.08] hover:border-sky-400/40 hover:text-sky-200'
                          }`}
                        >
                          {active ? '✓ ' : '+ '}
                          {chip}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {listeningTarget === 'single' && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 rounded-lg bg-sky-500/10 border border-cyan-400/35 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse shrink-0" />
                      <VoiceLevelBars level={micLevel} active />
                      <span className="font-semibold text-cyan-200 shrink-0">Dictating</span>
                      <span className="text-slate-300 truncate italic">
                        {interimText ? `"${interimText}"` : 'Speak naturally — auto-stops when you pause'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleSwitchSpeechLang(speechLang === 'en-US' ? 'hi-IN' : 'en-US')}
                        className="px-2 py-0.5 text-[11px] font-mono font-semibold text-sky-200 bg-[#0B0F17]/80 border border-white/[0.12] rounded hover:border-cyan-400/50"
                        title="Switch voice dictation language"
                      >
                        {speechLang === 'en-US' ? 'EN' : 'HI'}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          stopVoiceDictation();
                        }}
                        className="btn-tactile inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold text-rose-200 bg-rose-500/15 border border-rose-400/35 rounded hover:bg-rose-500/25"
                      >
                        <Square className="w-2.5 h-2.5 fill-current" />
                        Stop
                      </button>
                    </div>
                  </div>
                )}

                {/* Step 4: Live Prompt Completeness & Readiness Guardrail */}
                <div className="flex flex-col md:flex-row md:flex-wrap md:items-center justify-between gap-2.5 sm:gap-3 px-3 sm:px-3.5 py-2.5 rounded-lg bg-[#0B0F17]/85 border border-white/[0.08]">
                  <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4 gap-y-1 text-[11.5px] sm:text-xs">
                    <span className={`inline-flex items-center gap-1.5 ${guidedStatus.hasTimestamp ? 'text-emerald-300' : 'text-amber-300'}`}>
                      {guidedStatus.hasTimestamp ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                      Timestamp {guidedStatus.hasTimestamp ? 'set' : 'missing'}
                    </span>
                    <span className={`inline-flex items-center gap-1.5 ${guidedStatus.hasTool ? 'text-emerald-300' : 'text-amber-300'}`}>
                      {guidedStatus.hasTool ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                      {singleTool || 'No AI tool'}
                    </span>
                    <span className={`inline-flex items-center gap-1.5 ${guidedStatus.hasCorePrompt ? 'text-emerald-300' : 'text-amber-300'}`}>
                      {guidedStatus.hasCorePrompt ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                      {guidedStatus.hasCorePrompt ? `${guidedStatus.words} words` : 'Write 3+ words'}
                    </span>
                    <span className={`hidden sm:inline-flex items-center gap-1.5 ${guidedStatus.hasDetailCue ? 'text-emerald-300' : 'text-sky-300/90'}`}>
                      {guidedStatus.hasDetailCue ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                      {guidedStatus.hasDetailCue ? 'Style / camera cue included' : 'Tip: add camera, light, or mood'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 w-full md:w-auto">
                    {editingScene && (
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          cancelEditMode();
                        }}
                        className="btn-tactile px-3 py-2 text-xs font-medium text-slate-300 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.1] whitespace-nowrap"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={submitting}
                      onClick={triggerTactileRipple}
                      className={`btn-tactile flex-1 md:flex-initial inline-flex items-center justify-center gap-1.5 px-4 py-2.5 md:py-2 text-xs font-semibold rounded-lg disabled:opacity-50 whitespace-nowrap shrink-0 ${
                        guidedStatus.isReady
                          ? 'text-slate-950 bg-sky-400 hover:bg-sky-300 shadow-[0_0_18px_-4px_rgba(56,189,248,0.5)]'
                          : 'text-slate-200 bg-white/[0.08] border border-white/[0.12] hover:bg-white/[0.12]'
                      }`}
                    >
                      {editingScene ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Save Changes
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          Add Scene to Queue
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {guidedFeedback && (
                  <div
                    role="status"
                    className="flex items-center gap-2 px-3 py-2 rounded-lg border border-emerald-400/30 bg-emerald-500/10 text-xs text-emerald-200"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                    <span>{guidedFeedback}</span>
                  </div>
                )}

                {micNotice && (
                  <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-sky-400/30 bg-sky-500/10 text-xs text-sky-200"
                  >
                    <span>{micNotice}</span>
                    {micNeedsFullTab && typeof window !== 'undefined' && (
                      <a
                        href={window.location.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-400 text-slate-950 font-semibold hover:bg-sky-300 whitespace-nowrap"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Open Full Tab for Mic
                      </a>
                    )}
                  </div>
                )}
                {parseError && (
                  <p className="text-xs font-medium text-red-400" role="alert">
                    {parseError}
                  </p>
                )}
              </form>
            )}
          </div>
        )}
      </section>

      {/* Scene Queue Table with Feature-Rich Video & Audio Upload Zones */}
      <section className="studio-surface backdrop-blur-md border border-white/[0.09] rounded-xl overflow-hidden">
        <div className="px-3.5 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.08] space-y-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 sm:gap-4">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-white">Scene Production Queue &amp; Media Drops</h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 mt-0.5 tabular-nums">
                <span>{doneCount} of {scenes.length} done ({progressPct}%)</span>
                <span aria-hidden="true">·</span>
                <span>{mediaList.length} files</span>
                {activeScene && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-sky-300 font-medium truncate">
                      Active: {activeScene.timestamp} ({activeScene.matchedToolName || activeScene.tool})
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  onOpenTimelineTab();
                }}
                className="btn-tactile w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-semibold text-slate-950 bg-sky-400 rounded-lg hover:bg-sky-300 whitespace-nowrap shrink-0"
              >
                <Clapperboard className="w-3.5 h-3.5" />
                Open Timeline &amp; Export
              </button>

              <div className="relative flex-1 sm:flex-initial min-w-[140px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search scenes or tools..."
                  className="scenecue-input pl-8 pr-3 py-1.5 text-xs border border-white/[0.1] rounded-lg bg-[#0B0F17] text-white placeholder:text-slate-500 w-full sm:w-44"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-white/[0.07] rounded-lg shrink-0">
                {(['all', 'pending', 'done'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={(e) => {
                      triggerTactileRipple(e);
                      setFilter(key);
                    }}
                    className={`btn-tactile px-2.5 sm:px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                      filter === key
                        ? 'bg-white/[0.12] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {key === 'all' ? 'All' : key === 'pending' ? 'Pending' : 'Done'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Smooth Animated Queue Progress Bar */}
          <div className="h-1.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
            <div
              className="queue-progress-fill h-full bg-gradient-to-r from-sky-400 to-cyan-300 rounded-full"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Mobile Zero-Scroll Scene Cards (< md) */}
        <div className="md:hidden divide-y divide-white/[0.08]">
          {loading ? (
            Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="p-4 space-y-2.5">
                <div className="h-4 w-36 bg-white/[0.06] rounded animate-pulse" />
                <div className="h-12 w-full bg-white/[0.06] rounded animate-pulse" />
                <div className="h-9 w-full bg-white/[0.06] rounded animate-pulse" />
              </div>
            ))
          ) : filteredScenes.length === 0 ? (
            <div className="py-10 px-4 text-center">
              <p className="text-sm font-medium text-slate-200">
                {scenes.length === 0 ? 'Your scene queue is empty.' : 'No scenes match your current filter.'}
              </p>
              <p className="text-xs text-slate-400 mt-1 mb-4">
                {scenes.length === 0
                  ? 'Add a scene above or load sample scenes.'
                  : 'Switch back to All or clear the search filter.'}
              </p>
              {scenes.length === 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    triggerTactileRipple(e);
                    onResetSample();
                  }}
                  className="btn-tactile px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 rounded-lg hover:bg-sky-300"
                >
                  Load Sample Scenes
                </button>
              )}
            </div>
          ) : (
            filteredScenes.map((scene) => {
              const isActive = scene.id === activeSceneId;
              const isDone = scene.status === 'done';
              const isCopied = copiedId === scene.id;
              const isFlashing = flashedId === scene.id || recentlyAddedIds.includes(scene.id);
              const sceneMedia = mediaList.filter((m) => m.sceneId === scene.id);

              return (
                <div
                  key={`m-${scene.id}`}
                  className={`p-3.5 space-y-3 transition-colors ${
                    editingSceneId === scene.id
                      ? 'bg-cyan-500/12 ring-1 ring-inset ring-cyan-400/65'
                      : isFlashing
                        ? 'confirm-flash'
                        : isActive
                          ? 'bg-sky-500/[0.08]'
                          : isDone
                            ? 'bg-white/[0.01] opacity-65'
                            : ''
                  }`}
                >
                  {/* Card Header: Timestamp · AI Tool + Status / Edit / Delete */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="font-mono font-semibold text-white tabular-nums">
                          {scene.timestamp}
                        </span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="font-semibold text-sky-300 truncate">
                          {scene.matchedToolName || scene.tool}
                        </span>
                      </div>
                      {editingSceneId === scene.id ? (
                        <div className="text-[11px] font-semibold text-cyan-300 mt-0.5">Editing Now</div>
                      ) : isActive ? (
                        <div className="text-[11px] font-semibold text-sky-300 mt-0.5">Next Pending</div>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          onToggleScene(scene.id);
                        }}
                        className={`btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border whitespace-nowrap ${
                          isDone
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-white/[0.05] text-slate-200 border-white/[0.1]'
                        }`}
                      >
                        {isDone ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            Done
                          </>
                        ) : (
                          <>
                            <Circle className="w-3 h-3 text-slate-400" />
                            Pending
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          loadSceneIntoGuidedBuilder(scene);
                        }}
                        aria-label={`Edit scene ${scene.timestamp}`}
                        className="btn-tactile p-1.5 text-sky-300 bg-white/[0.05] border border-white/[0.1] rounded-lg"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          onDeleteScene(scene.id);
                        }}
                        aria-label={`Remove scene ${scene.timestamp}`}
                        className="btn-tactile p-1.5 text-slate-400 hover:text-red-400 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Full-width Readable Prompt */}
                  <p className="text-[13px] text-slate-200 leading-relaxed break-words">
                    {scene.prompt}
                  </p>

                  {/* Compact Upload & Media List */}
                  <div className="space-y-2">
                    <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-dashed border-white/[0.14] bg-[#0B0F17]/75 text-xs text-slate-300 cursor-pointer">
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <Upload className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span className="truncate">Attach Video or Audio Clip</span>
                      </span>
                      <span className="text-[10.5px] font-mono text-slate-500 shrink-0">Browse</span>
                      <input
                        type="file"
                        accept="video/*,audio/*"
                        multiple
                        className="sr-only"
                        onChange={(e) => {
                          if (e.target.files) {
                            handleDropFiles(scene.id, e.target.files);
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>

                    {sceneMedia.length > 0 && (
                      <div className="space-y-1.5">
                        {sceneMedia.map((media) => {
                          const isVideo = media.kind === 'video';
                          const isPreviewOpen = previewMediaId === media.id;
                          const isPlaying = playingAudioId === media.id;
                          return (
                            <div
                              key={`m-media-${media.id}`}
                              className="rounded-lg bg-[#0B0F17] border border-white/[0.08] p-2.5 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  {isVideo ? (
                                    <Film className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                  ) : (
                                    <Music2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                                  )}
                                  <span className="text-xs font-medium text-white truncate">{media.name}</span>
                                </div>
                                <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                                  {formatTimecode(media.duration)}
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    triggerTactileRipple(e);
                                    if (isVideo) {
                                      setPreviewMediaId(isPreviewOpen ? null : media.id);
                                    } else {
                                      toggleInlineAudio(media);
                                    }
                                  }}
                                  className="btn-tactile flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-slate-200 bg-white/[0.06] border border-white/[0.1] rounded"
                                >
                                  <Play className="w-3 h-3 text-sky-300" />
                                  {isVideo ? (isPreviewOpen ? 'Hide' : 'Preview') : isPlaying ? 'Pause' : 'Play'}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    triggerTactileRipple(e);
                                    exportSingleMediaFile(media);
                                  }}
                                  className="btn-tactile flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-sky-300 bg-sky-500/10 border border-sky-400/25 rounded"
                                >
                                  <Download className="w-3 h-3" />
                                  Export
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    triggerTactileRipple(e);
                                    onRemoveMedia(media.id);
                                  }}
                                  aria-label={`Remove ${media.name}`}
                                  className="btn-tactile p-1.5 text-slate-400 hover:text-red-400 rounded bg-white/[0.04]"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              {isVideo && isPreviewOpen && (
                                <video
                                  src={media.objectUrl}
                                  controls
                                  playsInline
                                  className="w-full max-h-44 rounded-md bg-black border border-white/[0.08]"
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Mobile Card Primary Action Bar */}
                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    {scene.toolUrl ? (
                      <a
                        href={scene.toolUrl}
                        {...linkAttrs}
                        onClick={triggerTactileRipple}
                        className="btn-tactile inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-100 bg-white/[0.06] border border-white/[0.1] rounded-lg whitespace-nowrap"
                      >
                        <span className="truncate">Open {scene.matchedToolName || scene.tool}</span>
                        <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          onOpenToolsTab();
                        }}
                        className="btn-tactile inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium text-sky-300 bg-sky-500/10 border border-sky-400/25 rounded-lg whitespace-nowrap"
                      >
                        Map Tool URL
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        triggerTactileRipple(e);
                        handleCopy(scene);
                      }}
                      className={`btn-tactile inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border whitespace-nowrap ${
                        isCopied
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-sky-500 text-slate-950 border-sky-400'
                      }`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Copied!
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy Prompt
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Queue Table (unchanged) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] bg-[#101521] text-xs font-semibold text-slate-400">
                <th className="py-3 px-4 whitespace-nowrap">Timestamp</th>
                <th className="py-3 px-4 whitespace-nowrap">AI Tool</th>
                <th className="py-3 px-4">Prompt &amp; Media Attachments (Video / Audio)</th>
                <th className="py-3 px-4 whitespace-nowrap">Launch &amp; Copy</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-sm">
              {loading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx}>
                    <td className="py-3.5 px-4"><div className="h-4 w-24 bg-white/[0.06] rounded animate-pulse" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-20 bg-white/[0.06] rounded animate-pulse" /></td>
                    <td className="py-3.5 px-4"><div className="h-4 w-full max-w-md bg-white/[0.06] rounded animate-pulse" /></td>
                    <td className="py-3.5 px-4"><div className="h-8 w-44 bg-white/[0.06] rounded animate-pulse" /></td>
                    <td className="py-3.5 px-4"><div className="h-8 w-20 ml-auto bg-white/[0.06] rounded animate-pulse" /></td>
                  </tr>
                ))
              ) : filteredScenes.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 px-6 text-center">
                    <p className="text-sm font-medium text-slate-200">
                      {scenes.length === 0
                        ? 'Your scene queue is empty.'
                        : 'No scenes match your current filter.'}
                    </p>
                    <p className="text-xs text-slate-400 mt-1 mb-4">
                      {scenes.length === 0
                        ? 'Paste a timestamped script above or use Quick Add Scene.'
                        : 'Switch back to All or clear the search filter.'}
                    </p>
                    {scenes.length === 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          onResetSample();
                        }}
                        className="btn-tactile px-4 py-2 text-xs font-semibold text-slate-950 bg-sky-400 rounded-lg hover:bg-sky-300"
                      >
                        Load Sample Scenes
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredScenes.map((scene) => {
                  const isActive = scene.id === activeSceneId;
                  const isDone = scene.status === 'done';
                  const isCopied = copiedId === scene.id;
                  const isFlashing = flashedId === scene.id || recentlyAddedIds.includes(scene.id);
                  const isDragOver = dragOverSceneId === scene.id;
                  const sceneMedia = mediaList.filter((m) => m.sceneId === scene.id);

                  return (
                    <tr
                      key={scene.id}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverSceneId !== scene.id) setDragOverSceneId(scene.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverSceneId === scene.id) setDragOverSceneId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleDropFiles(scene.id, e.dataTransfer.files);
                      }}
                      className={`transition-colors ${
                        isDragOver
                          ? 'bg-sky-500/15 ring-1 ring-inset ring-sky-400'
                          : editingSceneId === scene.id
                          ? 'bg-cyan-500/12 ring-1 ring-inset ring-cyan-400/65'
                          : isFlashing
                          ? 'confirm-flash'
                          : isActive
                          ? 'bg-sky-500/[0.08] ring-1 ring-inset ring-sky-400/35'
                          : isDone
                          ? 'bg-white/[0.01] opacity-60'
                          : 'hover:bg-white/[0.03]'
                      }`}
                    >
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-white tabular-nums">
                          {scene.timestamp}
                        </div>
                        {editingSceneId === scene.id ? (
                          <div className="text-[11px] font-semibold text-cyan-300 mt-1">
                            Editing Now
                          </div>
                        ) : isActive ? (
                          <div className="text-[11px] font-semibold text-sky-300 mt-1">
                            Next Pending
                          </div>
                        ) : null}
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <div className="font-medium text-white">{scene.tool}</div>
                        {scene.matchedToolName && scene.matchedToolName !== scene.tool && (
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            Mapped to {scene.matchedToolName}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top min-w-[320px] max-w-xl space-y-2.5">
                        <p className="text-[13px] text-slate-200 leading-relaxed">{scene.prompt}</p>

                        {/* Feature-Rich Scene Upload Dropzone (Video + Audio) */}
                        <div className="space-y-2">
                          <label
                            className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg border border-dashed cursor-pointer transition-colors ${
                              isDragOver
                                ? 'border-sky-400 bg-sky-500/15 text-sky-200'
                                : 'border-white/[0.12] bg-[#0B0F17]/75 text-slate-400 hover:border-sky-400/45 hover:text-slate-200'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 text-xs">
                              <Upload className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                              <span>
                                Drop video or audio clip here, or <span className="text-sky-300 font-medium">browse files</span>
                              </span>
                            </span>
                            <span className="text-[11px] text-slate-500 font-mono whitespace-nowrap">
                              MP4 · WebM · MP3 · WAV
                            </span>
                            <input
                              type="file"
                              accept="video/*,audio/*"
                              multiple
                              className="sr-only"
                              onChange={(e) => {
                                if (e.target.files) {
                                  handleDropFiles(scene.id, e.target.files);
                                  e.target.value = '';
                                }
                              }}
                            />
                          </label>

                          {/* Attached Video & Audio Clips for this Scene */}
                          {sceneMedia.length > 0 && (
                            <div className="space-y-1.5">
                              {sceneMedia.map((media) => {
                                const isVideo = media.kind === 'video';
                                const isPreviewOpen = previewMediaId === media.id;
                                const isPlaying = playingAudioId === media.id;

                                return (
                                  <div
                                    key={media.id}
                                    className="rounded-lg bg-[#0B0F17] border border-white/[0.08] p-2 space-y-2"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-2 min-w-0">
                                        {isVideo ? (
                                          <Film className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                        ) : (
                                          <Music2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                                        )}
                                        <span className="text-xs font-medium text-white truncate max-w-[180px]" title={media.name}>
                                          {media.name}
                                        </span>
                                        <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
                                          {formatTimecode(media.duration)} · {isVideo && media.width ? `${media.width}×${media.height}` : formatBytes(media.size)}
                                        </span>
                                      </div>

                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            triggerTactileRipple(e);
                                            if (isVideo) {
                                              setPreviewMediaId(isPreviewOpen ? null : media.id);
                                            } else {
                                              toggleInlineAudio(media);
                                            }
                                          }}
                                          className="btn-tactile inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-200 bg-white/[0.06] border border-white/[0.1] rounded hover:bg-white/[0.12] whitespace-nowrap"
                                        >
                                          {isVideo ? (
                                            <>
                                              <Play className="w-3 h-3 text-sky-300" />
                                              {isPreviewOpen ? 'Hide' : 'Preview'}
                                            </>
                                          ) : isPlaying ? (
                                            <>
                                              <Pause className="w-3 h-3 text-emerald-300" />
                                              Pause
                                            </>
                                          ) : (
                                            <>
                                              <Play className="w-3 h-3 text-cyan-300" />
                                              Play
                                            </>
                                          )}
                                        </button>

                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            triggerTactileRipple(e);
                                            exportSingleMediaFile(media);
                                          }}
                                          title={`Export ${media.name}`}
                                          className="btn-tactile inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-300 bg-sky-500/10 border border-sky-400/25 rounded hover:bg-sky-500/20 whitespace-nowrap"
                                        >
                                          <Download className="w-3 h-3" />
                                          Export
                                        </button>

                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            triggerTactileRipple(e);
                                            onRemoveMedia(media.id);
                                          }}
                                          aria-label={`Remove ${media.name}`}
                                          className="btn-tactile p-1 text-slate-400 hover:text-red-400 rounded hover:bg-red-500/10"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </div>

                                    {/* Mini Waveform Strip for Audio */}
                                    {!isVideo && media.waveform && media.waveform.length > 0 && (
                                      <div className="flex items-end gap-[2px] h-5 px-1" aria-hidden="true">
                                        {media.waveform.map((amp, i) => (
                                          <span
                                            key={i}
                                            className="flex-1 rounded-sm bg-cyan-400/55"
                                            style={{ height: `${Math.max(15, Math.round(amp * 100))}%` }}
                                          />
                                        ))}
                                      </div>
                                    )}

                                    {/* Expandable Video Preview */}
                                    {isVideo && isPreviewOpen && (
                                      <video
                                        src={media.objectUrl}
                                        controls
                                        className="w-full max-h-44 rounded-md bg-black border border-white/[0.08]"
                                      />
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {scene.toolUrl ? (
                            <a
                              href={scene.toolUrl}
                              {...linkAttrs}
                              onClick={triggerTactileRipple}
                              className="btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.12] whitespace-nowrap shrink-0"
                            >
                              Open {scene.matchedToolName || scene.tool}
                              <ExternalLink className="w-3 h-3 text-slate-400" />
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                triggerTactileRipple(e);
                                onOpenToolsTab();
                              }}
                              className="btn-tactile inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-sky-300 bg-sky-500/10 border border-sky-400/25 rounded-lg hover:bg-sky-500/20 whitespace-nowrap shrink-0"
                            >
                              Map Tool URL
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              triggerTactileRipple(e);
                              handleCopy(scene);
                            }}
                            className={`btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 ${
                              isCopied
                                ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                                : 'bg-sky-500 text-slate-950 border-sky-400 hover:bg-sky-400'
                            }`}
                          >
                            {isCopied ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                Copied!
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                Copy Prompt
                              </>
                            )}
                          </button>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              triggerTactileRipple(e);
                              loadSceneIntoGuidedBuilder(scene);
                            }}
                            title="Edit timestamp, AI tool, or prompt in Guided Builder"
                            aria-label={`Edit scene ${scene.timestamp}`}
                            className={`btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 ${
                              editingSceneId === scene.id
                                ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
                                : 'bg-white/[0.05] text-slate-200 border-white/[0.1] hover:bg-white/[0.1] hover:text-white'
                            }`}
                          >
                            <Pencil className="w-3 h-3 text-sky-300" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              triggerTactileRipple(e);
                              onToggleScene(scene.id);
                            }}
                            className={`btn-tactile inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap shrink-0 ${
                              isDone
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                                : 'bg-white/[0.05] text-slate-200 border-white/[0.1] hover:bg-white/[0.1]'
                            }`}
                          >
                            {isDone ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Done
                              </>
                            ) : (
                              <>
                                <Circle className="w-3.5 h-3.5 text-slate-400" />
                                Pending
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              triggerTactileRipple(e);
                              onDeleteScene(scene.id);
                            }}
                            aria-label={`Remove scene ${scene.timestamp}`}
                            className="btn-tactile p-1.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
