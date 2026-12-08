import type { AIToolMapping, AppStatePayload, HistoryEntry, HistoryEntryType, SceneItem } from '../types';

const STATIC_STATE_KEY = 'scenecue_static_state_v1';

interface StoredLocalState {
  tools: AIToolMapping[];
  scenes: SceneItem[];
  history: HistoryEntry[];
  updatedAt: string;
}

const DEFAULT_TOOLS: AIToolMapping[] = [
  { id: 'google-flow', name: 'Google Flow', url: 'https://labs.google/fx/tools/flow', aliases: ['flow', 'veo', 'google veo'] },
  { id: 'google-flow-music', name: 'Google Flow Music', url: 'https://labs.google/fx/tools/music-fx', aliases: ['flow music', 'musicfx', 'music fx', 'google music', 'lyria'] },
  { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/', aliases: ['google gemini', 'bard'] },
  { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', aliases: ['chat gpt', 'openai', 'gpt'] },
  { id: 'capcut', name: 'CapCut', url: 'https://www.capcut.com/editor', aliases: ['cap cut', 'capcut web', 'capcut editor'] },
  { id: 'kling-ai', name: 'Kling AI', url: 'https://app.klingai.com/global/', aliases: ['kling'] },
  { id: 'hailuo-ai', name: 'Hailuo AI', url: 'https://hailuoai.video/', aliases: ['hailuo', 'minimax'] },
  { id: 'pixverse', name: 'PixVerse', url: 'https://app.pixverse.ai/', aliases: ['pix verse'] },
  { id: 'haiper-ai', name: 'Haiper AI', url: 'https://haiper.ai/', aliases: ['haiper'] },
  { id: 'suno', name: 'Suno', url: 'https://suno.com/', aliases: ['suno ai'] },
  { id: 'runway', name: 'Runway', url: 'https://app.runwayml.com/', aliases: ['runwayml', 'gen-3', 'gen-4'] },
  { id: 'luma', name: 'Luma Dream Machine', url: 'https://lumalabs.ai/dream-machine', aliases: ['luma', 'dream machine'] },
  { id: 'midjourney', name: 'Midjourney', url: 'https://www.midjourney.com/', aliases: ['mj'] },
  { id: 'pika', name: 'Pika', url: 'https://pika.art/', aliases: ['pika art', 'pika labs'] },
  { id: 'elevenlabs', name: 'ElevenLabs', url: 'https://elevenlabs.io/', aliases: ['eleven labs', '11labs', 'voiceover'] },
  { id: 'sora', name: 'Sora', url: 'https://sora.com/', aliases: ['openai sora'] },
  { id: 'udio', name: 'Udio', url: 'https://www.udio.com/', aliases: ['udio ai'] },
];

const DEFAULT_SCENES: SceneItem[] = [
  {
    id: 'scene-01',
    timestamp: '00:00 - 00:05',
    tool: 'Google Flow',
    prompt: 'Slow aerial dolly over a rain-slicked neon alley at dusk, wet asphalt reflections, 35mm anamorphic lens, subtle volumetric mist.',
    status: 'pending',
  },
  {
    id: 'scene-02',
    timestamp: '00:05 - 00:10',
    tool: 'Kling AI',
    prompt: 'Close-up tracking shot of a protagonist stepping out of a vintage coupe under streetlamps, shallow depth of field, cinematic film grain.',
    status: 'pending',
  },
  {
    id: 'scene-03',
    timestamp: '00:10 - 00:16',
    tool: 'Hailuo AI',
    prompt: 'Wide architectural shot of a minimalist glass studio overlooking misty pine cliffs at sunrise, golden rim light, calm camera pan.',
    status: 'pending',
  },
  {
    id: 'scene-04',
    timestamp: '00:16 - 00:22',
    tool: 'PixVerse',
    prompt: 'Macro slow-motion shot of espresso pouring into a ceramic cup with rising morning steam, warm directional backlight.',
    status: 'pending',
  },
  {
    id: 'scene-05',
    timestamp: '00:22 - 00:28',
    tool: 'Haiper AI',
    prompt: 'Smooth orbital camera move around a kinetic brushed-steel sculpture inside a concrete gallery.',
    status: 'pending',
  },
  {
    id: 'scene-06',
    timestamp: '00:00 - 00:30',
    tool: 'Google Flow Music',
    prompt: 'Atmospheric ambient electronic score, warm analog synth pads, subtle sub-bass pulse, 92 BPM, instrumental only.',
    status: 'pending',
  },
];

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function loadLocalState(): StoredLocalState {
  if (typeof window === 'undefined') {
    return {
      tools: DEFAULT_TOOLS.map((t) => ({ ...t })),
      scenes: DEFAULT_SCENES.map((s) => ({ ...s })),
      history: [],
      updatedAt: new Date().toISOString(),
    };
  }
  try {
    const raw = window.localStorage.getItem(STATIC_STATE_KEY);
    if (!raw) {
      const initial: StoredLocalState = {
        tools: DEFAULT_TOOLS.map((t) => ({ ...t })),
        scenes: DEFAULT_SCENES.map((s) => ({ ...s })),
        history: [],
        updatedAt: new Date().toISOString(),
      };
      window.localStorage.setItem(STATIC_STATE_KEY, JSON.stringify(initial));
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<StoredLocalState>;
    return {
      tools: Array.isArray(parsed.tools) && parsed.tools.length > 0 ? parsed.tools : DEFAULT_TOOLS.map((t) => ({ ...t })),
      scenes: Array.isArray(parsed.scenes) ? parsed.scenes : DEFAULT_SCENES.map((s) => ({ ...s })),
      history: Array.isArray(parsed.history) ? parsed.history : [],
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return {
      tools: DEFAULT_TOOLS.map((t) => ({ ...t })),
      scenes: DEFAULT_SCENES.map((s) => ({ ...s })),
      history: [],
      updatedAt: new Date().toISOString(),
    };
  }
}

function saveLocalState(state: StoredLocalState): StoredLocalState {
  const next: StoredLocalState = {
    ...state,
    history: state.history.slice(0, 150),
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STATIC_STATE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

function matchTool(toolName: string, tools: AIToolMapping[]): AIToolMapping | null {
  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const cleaned = normalize(toolName);
  if (!cleaned) return null;

  for (const tool of tools) {
    if (normalize(tool.name) === cleaned) return tool;
  }
  for (const tool of tools) {
    if ((tool.aliases || []).some((a) => normalize(a) === cleaned)) return tool;
  }

  let bestTool: AIToolMapping | null = null;
  let bestScore = 0;
  for (const tool of tools) {
    const candidates = [tool.name, ...(tool.aliases || [])].map(normalize).filter(Boolean);
    for (const c of candidates) {
      if ((cleaned.includes(c) || c.includes(cleaned)) && c.length > bestScore) {
        bestScore = c.length;
        bestTool = tool;
      }
    }
  }
  return bestTool;
}

function enrichState(state: StoredLocalState): AppStatePayload {
  return {
    tools: state.tools,
    history: state.history,
    updatedAt: state.updatedAt,
    scenes: state.scenes.map((scene) => {
      const matched = matchTool(scene.tool, state.tools);
      return {
        ...scene,
        toolUrl: matched ? matched.url : '',
        matchedToolName: matched ? matched.name : scene.tool,
      };
    }),
  };
}

function appendHistory(
  state: StoredLocalState,
  entry: Omit<HistoryEntry, 'id' | 'createdAt'>
) {
  const nextEntry: HistoryEntry = {
    id: makeId('hist'),
    createdAt: new Date().toISOString(),
    ...entry,
    scenesSnapshot: entry.scenesSnapshot ? entry.scenesSnapshot.map((s) => ({ ...s })) : undefined,
  };
  state.history = [nextEntry, ...state.history].slice(0, 150);
}

function parseScriptText(rawText: string): SceneItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const scenes: SceneItem[] = [];
  const tsPattern = /^[\[\(\*\-\d\.\)]*\s*(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[-–—to]+\s*\d{1,2}:\d{2}(?::\d{2})?)?)\s*[\]\)\:\|\-]*\s*(.+)$/i;

  for (const line of lines) {
    if (/^\|?[\s\-:]+\|[\s\-:|]+$/.test(line)) continue;

    if (line.includes('|')) {
      const parts = line
        .replace(/^\|+|\|+$/g, '')
        .split('|')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 3) {
        const ts = parts[0];
        const tool = parts[1];
        const prompt = parts.slice(2).join(' | ');
        if (
          ['timestamp', 'time', 'scene'].includes(ts.toLowerCase()) &&
          ['ai tool', 'tool', 'ai'].includes(tool.toLowerCase())
        ) {
          continue;
        }
        scenes.push({
          id: makeId('scene'),
          timestamp: ts,
          tool,
          prompt,
          status: 'pending',
        });
        continue;
      }
    }

    if (line.includes('\t')) {
      const parts = line
        .split('\t')
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 3) {
        scenes.push({
          id: makeId('scene'),
          timestamp: parts[0],
          tool: parts[1],
          prompt: parts.slice(2).join(' '),
          status: 'pending',
        });
        continue;
      }
    }

    const match = line.match(tsPattern);
    if (match) {
      const ts = match[1].trim();
      const rest = match[2].trim();
      const toolSplit = rest.match(/^([^:\-\|]{2,32}?)\s*(?:\:|\-{1,2}|\|)\s*(.+)$/);
      const tool = toolSplit ? toolSplit[1].replace(/^[\[\(\s]+|[\]\)\s]+$/g, '') : 'Custom AI';
      const prompt = toolSplit ? toolSplit[2].trim() : rest;
      scenes.push({
        id: makeId('scene'),
        timestamp: ts,
        tool,
        prompt,
        status: 'pending',
      });
    }
  }
  return scenes;
}

export function localGetState(): AppStatePayload {
  return enrichState(loadLocalState());
}

export function localParseScenes(payload: {
  mode: 'replace' | 'append';
  rawText?: string;
  scenes?: Partial<SceneItem>[];
}): { data?: AppStatePayload; error?: string } {
  let parsed: SceneItem[] = [];
  if (Array.isArray(payload.scenes) && payload.scenes.length > 0) {
    parsed = payload.scenes
      .map((item) => ({
        id: item.id || makeId('scene'),
        timestamp: String(item.timestamp || '').trim(),
        tool: String(item.tool || '').trim(),
        prompt: String(item.prompt || '').trim(),
        status: (item.status === 'done' ? 'done' : 'pending') as 'pending' | 'done',
      }))
      .filter((s) => s.timestamp && s.prompt);
  } else {
    parsed = parseScriptText(payload.rawText || '');
  }

  if (parsed.length === 0) {
    return {
      error: 'No valid scenes found. Format each line as "00:00 - 00:05 | AI Tool | Exact Prompt".',
    };
  }

  const state = loadLocalState();
  const previousScenes = state.scenes;
  if (payload.mode === 'replace' && previousScenes.length > 0) {
    appendHistory(state, {
      type: 'snapshot',
      title: `Previous Queue Backup (${previousScenes.length} scenes)`,
      detail: 'Auto-saved before replacing queue with a new script.',
      sceneCount: previousScenes.length,
      doneCount: previousScenes.filter((s) => s.status === 'done').length,
      scenesSnapshot: previousScenes,
    });
  }

  state.scenes = payload.mode === 'append' ? [...state.scenes, ...parsed] : parsed;

  if (payload.scenes && payload.scenes.length === 1 && payload.mode === 'append') {
    const added = parsed[0];
    appendHistory(state, {
      type: 'scene_added',
      title: `Added Scene (${added.timestamp})`,
      detail: `${added.tool} — ${added.prompt.slice(0, 120)}${added.prompt.length > 120 ? '...' : ''}`,
      tool: added.tool,
      sceneCount: state.scenes.length,
      doneCount: state.scenes.filter((s) => s.status === 'done').length,
      promptText: added.prompt,
      scenesSnapshot: state.scenes,
    });
  } else {
    appendHistory(state, {
      type: 'script_imported',
      title:
        payload.mode === 'append'
          ? `Appended ${parsed.length} Scene${parsed.length === 1 ? '' : 's'}`
          : `Imported Script (${parsed.length} scenes)`,
      detail: parsed
        .slice(0, 3)
        .map((s) => `${s.timestamp} (${s.tool})`)
        .join(' · '),
      sceneCount: state.scenes.length,
      doneCount: state.scenes.filter((s) => s.status === 'done').length,
      scenesSnapshot: state.scenes,
    });
  }

  return { data: enrichState(saveLocalState(state)) };
}

export function localUpdateScene(
  id: string,
  patch: { timestamp: string; tool: string; prompt: string }
): { data?: AppStatePayload; error?: string } {
  const state = loadLocalState();
  const target = state.scenes.find((s) => s.id === id);
  if (!target) return { error: 'Scene not found' };

  const nextTimestamp = patch.timestamp.trim();
  const nextTool = patch.tool.trim();
  const nextPrompt = patch.prompt.trim();
  if (!nextTimestamp || !nextTool || !nextPrompt) {
    return { error: 'Timestamp, AI tool, and prompt are required.' };
  }

  target.timestamp = nextTimestamp;
  target.tool = nextTool;
  target.prompt = nextPrompt;
  return { data: enrichState(saveLocalState(state)) };
}

export function localToggleScene(id: string): AppStatePayload {
  const state = loadLocalState();
  const target = state.scenes.find((s) => s.id === id);
  if (target) {
    target.status = target.status === 'done' ? 'pending' : 'done';
    if (target.status === 'done') {
      appendHistory(state, {
        type: 'scene_completed',
        title: `Completed ${target.timestamp}`,
        detail: `${target.tool} — ${target.prompt.slice(0, 110)}${target.prompt.length > 110 ? '...' : ''}`,
        tool: target.tool,
        sceneCount: state.scenes.length,
        doneCount: state.scenes.filter((s) => s.status === 'done').length,
        promptText: target.prompt,
      });
    }
  }
  return enrichState(saveLocalState(state));
}

export function localDeleteScene(id: string): AppStatePayload {
  const state = loadLocalState();
  state.scenes = state.scenes.filter((s) => s.id !== id);
  return enrichState(saveLocalState(state));
}

export function localClearScenes(): AppStatePayload {
  const state = loadLocalState();
  if (state.scenes.length > 0) {
    appendHistory(state, {
      type: 'snapshot',
      title: `Cleared Queue Backup (${state.scenes.length} scenes)`,
      detail: 'Automatic snapshot saved before clearing the active queue.',
      sceneCount: state.scenes.length,
      doneCount: state.scenes.filter((s) => s.status === 'done').length,
      scenesSnapshot: state.scenes,
    });
  }
  state.scenes = [];
  return enrichState(saveLocalState(state));
}

export function localResetSample(): AppStatePayload {
  const state = loadLocalState();
  if (state.scenes.length > 0) {
    appendHistory(state, {
      type: 'snapshot',
      title: `Queue Backup (${state.scenes.length} scenes)`,
      detail: 'Saved before loading the sample project.',
      sceneCount: state.scenes.length,
      doneCount: state.scenes.filter((s) => s.status === 'done').length,
      scenesSnapshot: state.scenes,
    });
  }
  state.scenes = DEFAULT_SCENES.map((s) => ({ ...s }));
  return enrichState(saveLocalState(state));
}

export function localSaveTool(payload: {
  id?: string;
  name: string;
  url: string;
  aliases: string;
}): { data?: AppStatePayload; error?: string } {
  const name = payload.name.trim();
  let url = payload.url.trim();
  if (!name || !url) return { error: 'Tool name and URL are required.' };
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;

  const aliases = payload.aliases
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);

  const state = loadLocalState();
  if (payload.id) {
    const existing = state.tools.find((t) => t.id === payload.id);
    if (existing) {
      existing.name = name;
      existing.url = url;
      existing.aliases = aliases;
    } else {
      state.tools.push({ id: payload.id, name, url, aliases });
    }
  } else {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tool';
    state.tools.push({ id: makeId(slug), name, url, aliases });
  }
  return { data: enrichState(saveLocalState(state)) };
}

export function localDeleteTool(id: string): AppStatePayload {
  const state = loadLocalState();
  state.tools = state.tools.filter((t) => t.id !== id);
  return enrichState(saveLocalState(state));
}

export function localAddHistory(payload: {
  type: HistoryEntryType;
  title: string;
  detail: string;
  tool?: string;
  vaultItemId?: string;
  promptText?: string;
  includeScenesSnapshot?: boolean;
}): AppStatePayload {
  const state = loadLocalState();
  appendHistory(state, {
    type: payload.type,
    title: payload.title || 'Workspace Snapshot',
    detail: payload.detail || '',
    tool: payload.tool,
    vaultItemId: payload.vaultItemId,
    promptText: payload.promptText,
    sceneCount: state.scenes.length,
    doneCount: state.scenes.filter((s) => s.status === 'done').length,
    scenesSnapshot: payload.includeScenesSnapshot ? state.scenes : undefined,
  });
  return enrichState(saveLocalState(state));
}

export function localRestoreHistory(historyId: string): AppStatePayload | null {
  const state = loadLocalState();
  const entry = state.history.find((h) => h.id === historyId);
  if (!entry || !Array.isArray(entry.scenesSnapshot) || entry.scenesSnapshot.length === 0) {
    return null;
  }

  if (state.scenes.length > 0) {
    appendHistory(state, {
      type: 'snapshot',
      title: `Auto-Backup Before Restore (${state.scenes.length} scenes)`,
      detail: `Saved automatically before restoring "${entry.title}".`,
      sceneCount: state.scenes.length,
      doneCount: state.scenes.filter((s) => s.status === 'done').length,
      scenesSnapshot: state.scenes,
    });
  }

  state.scenes = entry.scenesSnapshot.map((s) => ({
    ...s,
    id: s.id || makeId('scene'),
  }));
  return enrichState(saveLocalState(state));
}

export function localDeleteHistory(historyId: string): AppStatePayload {
  const state = loadLocalState();
  state.history = state.history.filter((h) => h.id !== historyId);
  return enrichState(saveLocalState(state));
}

export function localClearHistory(): AppStatePayload {
  const state = loadLocalState();
  state.history = [];
  return enrichState(saveLocalState(state));
}
