import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface AIToolMapping {
  id: string;
  name: string;
  url: string;
  aliases: string[];
}

export interface SceneItem {
  id: string;
  timestamp: string;
  tool: string;
  prompt: string;
  status: 'pending' | 'done';
}

export type HistoryEntryType =
  | 'snapshot'
  | 'script_imported'
  | 'scene_added'
  | 'scene_completed'
  | 'file_saved'
  | 'master_export';

export interface HistoryEntry {
  id: string;
  type: HistoryEntryType;
  title: string;
  detail: string;
  tool?: string;
  createdAt: string;
  sceneCount?: number;
  doneCount?: number;
  scenesSnapshot?: SceneItem[];
  vaultItemId?: string;
  promptText?: string;
}

interface StoredState {
  tools: AIToolMapping[];
  scenes: SceneItem[];
  history?: HistoryEntry[];
  updatedAt: string;
  seededToolIds?: string[];
}

const DATA_DIR = path.resolve(__dirname, 'data');
const STATE_PATH = path.join(DATA_DIR, 'scenecue-state.json');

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

const AUTO_SEED_TOOL_IDS = [
  'google-flow-music',
  'gemini',
  'chatgpt',
  'capcut',
  'pika',
  'elevenlabs',
  'sora',
  'udio',
];

function loadState(): StoredState {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STATE_PATH)) {
    const initial: StoredState = {
      tools: DEFAULT_TOOLS,
      scenes: DEFAULT_SCENES,
      updatedAt: new Date().toISOString(),
      seededToolIds: DEFAULT_TOOLS.map((t) => t.id),
    };
    fs.writeFileSync(STATE_PATH, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_PATH, 'utf-8')) as Partial<StoredState>;
    const tools = Array.isArray(parsed.tools) ? [...parsed.tools] : [...DEFAULT_TOOLS];
    const seeded = new Set(Array.isArray(parsed.seededToolIds) ? parsed.seededToolIds : []);
    let mutated = false;

    for (const seedId of AUTO_SEED_TOOL_IDS) {
      if (!seeded.has(seedId)) {
        if (!tools.some((t) => t.id === seedId)) {
          const def = DEFAULT_TOOLS.find((t) => t.id === seedId);
          if (def) {
            if (seedId === 'google-flow-music') {
              const flowIdx = tools.findIndex((t) => t.id === 'google-flow');
              tools.splice(flowIdx >= 0 ? flowIdx + 1 : 0, 0, { ...def });
            } else {
              tools.push({ ...def });
            }
          }
        }
        seeded.add(seedId);
        mutated = true;
      }
    }

    const result: StoredState = {
      tools,
      scenes: Array.isArray(parsed.scenes) ? parsed.scenes : DEFAULT_SCENES,
      history: Array.isArray(parsed.history) ? parsed.history : [],
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      seededToolIds: Array.from(seeded),
    };
    if (mutated) {
      fs.writeFileSync(STATE_PATH, JSON.stringify({ ...result, updatedAt: new Date().toISOString() }, null, 2), 'utf-8');
    }
    return result;
  } catch {
    return {
      tools: DEFAULT_TOOLS,
      scenes: DEFAULT_SCENES,
      history: [],
      updatedAt: new Date().toISOString(),
      seededToolIds: DEFAULT_TOOLS.map((t) => t.id),
    };
  }
}

function appendHistoryEntry(
  state: StoredState,
  entry: Omit<HistoryEntry, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
): HistoryEntry {
  const nextEntry: HistoryEntry = {
    id: entry.id || `hist-${crypto.randomUUID().slice(0, 8)}`,
    createdAt: entry.createdAt || new Date().toISOString(),
    type: entry.type,
    title: entry.title,
    detail: entry.detail,
    tool: entry.tool,
    sceneCount: entry.sceneCount,
    doneCount: entry.doneCount,
    scenesSnapshot: entry.scenesSnapshot ? entry.scenesSnapshot.map((s) => ({ ...s })) : undefined,
    vaultItemId: entry.vaultItemId,
    promptText: entry.promptText,
  };
  const existing = Array.isArray(state.history) ? state.history : [];
  state.history = [nextEntry, ...existing].slice(0, 150);
  return nextEntry;
}

function saveState(state: StoredState): StoredState {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const next: StoredState = {
    ...state,
    history: Array.isArray(state.history) ? state.history.slice(0, 150) : [],
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(STATE_PATH, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

function matchTool(toolName: string, tools: AIToolMapping[]): AIToolMapping | null {
  const cleaned = toolName.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  if (!cleaned) return null;

  const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();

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

function enrichState(state: StoredState) {
  return {
    tools: state.tools,
    history: Array.isArray(state.history) ? state.history : [],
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
          id: `scene-${crypto.randomUUID().slice(0, 8)}`,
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
          id: `scene-${crypto.randomUUID().slice(0, 8)}`,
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
        id: `scene-${crypto.randomUUID().slice(0, 8)}`,
        timestamp: ts,
        tool,
        prompt,
        status: 'pending',
      });
    }
  }
  return scenes;
}

function readLocalBundleFiles() {
  const bundleRoot = path.resolve(__dirname, 'local_bundle');
  const fileSpecs = [
    { path: 'app.py', language: 'python', label: 'Python Flask Backend' },
    { path: 'templates/index.html', language: 'html', label: 'Local HTML Dashboard' },
    { path: 'requirements.txt', language: 'text', label: 'Python Dependencies' },
    { path: 'extension/manifest.json', language: 'json', label: 'Chrome Extension Manifest V3' },
    { path: 'extension/background.js', language: 'javascript', label: 'Extension Service Worker' },
    { path: 'extension/sidepanel.html', language: 'html', label: 'Side Panel UI' },
    { path: 'extension/sidepanel.js', language: 'javascript', label: 'Side Panel Logic' },
    { path: 'README_WINDOWS.md', language: 'markdown', label: 'Windows & Chrome Guide' },
  ];

  return fileSpecs.map((spec) => {
    const abs = path.join(bundleRoot, spec.path);
    const content = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf-8') : '';
    return {
      ...spec,
      content,
    };
  });
}

const ZIP_CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function zipCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = ZIP_CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildBundleZipBuffer(
  files: { path: string; content: string | Buffer }[],
  rootPrefix = 'scenecue-local/'
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const cleanPath = file.path.replace(/^\/+/, '');
    const nameBytes = Buffer.from(`${rootPrefix}${cleanPath}`, 'utf-8');
    const dataBytes = Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content, 'utf-8');
    const crc = zipCrc32(dataBytes);

    const localHeader = Buffer.alloc(30 + nameBytes.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(0, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBytes.length, 18);
    localHeader.writeUInt32LE(dataBytes.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBytes.copy(localHeader, 30);

    localParts.push(localHeader, dataBytes);

    const centralHeader = Buffer.alloc(46 + nameBytes.length);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBytes.length, 20);
    centralHeader.writeUInt32LE(dataBytes.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);
    nameBytes.copy(centralHeader, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((acc, part) => acc + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function collectFilesRecursively(dirPath: string, baseDir = dirPath): { path: string; content: Buffer }[] {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const results: { path: string; content: Buffer }[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursively(fullPath, baseDir));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, fullPath).split(path.sep).join('/');
      results.push({ path: rel, content: fs.readFileSync(fullPath) });
    }
  }
  return results;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (_req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/state', (_req, res) => {
    res.json(enrichState(loadState()));
  });

  app.get('/api/bundle', (_req, res) => {
    res.json({ files: readLocalBundleFiles() });
  });

  app.get('/api/bundle/zip', (_req, res) => {
    const files = readLocalBundleFiles();
    const zipBuffer = buildBundleZipBuffer(files);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="scenecue-local-bundle.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  });

  app.get('/api/github-pages/zip', async (_req, res) => {
    try {
      const distDir = path.resolve(__dirname, 'dist');
      try {
        const { build } = await import('vite');
        await build({ logLevel: 'silent' });
      } catch (buildErr) {
        if (!fs.existsSync(path.join(distDir, 'index.html'))) {
          throw buildErr;
        }
      }

      const distFiles = collectFilesRecursively(distDir);
      if (distFiles.length === 0) {
        res.status(500).json({ error: 'Static HTML build output not found.' });
        return;
      }

      const allFiles: { path: string; content: string | Buffer }[] = [
        ...distFiles,
        { path: '.nojekyll', content: '' },
      ];
      const zipBuffer = buildBundleZipBuffer(allFiles, '');
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="scenecue-github-pages-html.zip"');
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.send(zipBuffer);
    } catch (err) {
      console.error('Failed to build GitHub Pages static ZIP:', err);
      res.status(500).json({ error: 'Could not build static HTML package.' });
    }
  });

  app.post('/api/scenes/parse', (req, res) => {
    const mode = req.body?.mode === 'append' ? 'append' : 'replace';
    const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText : '';
    const explicitScenes = Array.isArray(req.body?.scenes) ? req.body.scenes : null;

    let parsed: SceneItem[] = [];
    if (explicitScenes && explicitScenes.length > 0) {
      parsed = explicitScenes
        .map((item: Partial<SceneItem>) => ({
          id: item.id || `scene-${crypto.randomUUID().slice(0, 8)}`,
          timestamp: String(item.timestamp || '').trim(),
          tool: String(item.tool || '').trim(),
          prompt: String(item.prompt || '').trim(),
          status: (item.status === 'done' ? 'done' : 'pending') as 'pending' | 'done',
        }))
        .filter((s: SceneItem) => s.timestamp && s.prompt);
    } else {
      parsed = parseScriptText(rawText);
    }

    if (parsed.length === 0) {
      res.status(400).json({
        error: 'No valid scenes found. Format each line as "00:00 - 00:05 | AI Tool | Exact Prompt".',
      });
      return;
    }

    const state = loadState();
    const previousScenes = state.scenes;
    if (mode === 'replace' && previousScenes.length > 0) {
      appendHistoryEntry(state, {
        type: 'snapshot',
        title: `Previous Queue Backup (${previousScenes.length} scenes)`,
        detail: 'Auto-saved before replacing queue with a new script.',
        sceneCount: previousScenes.length,
        doneCount: previousScenes.filter((s) => s.status === 'done').length,
        scenesSnapshot: previousScenes,
      });
    }

    state.scenes = mode === 'append' ? [...state.scenes, ...parsed] : parsed;

    if (explicitScenes && explicitScenes.length === 1 && mode === 'append') {
      const added = parsed[0];
      appendHistoryEntry(state, {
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
      appendHistoryEntry(state, {
        type: 'script_imported',
        title:
          mode === 'append'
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

    res.json(enrichState(saveState(state)));
  });

  app.post('/api/scenes/:id/toggle', (req, res) => {
    const state = loadState();
    const target = state.scenes.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Scene not found' });
      return;
    }
    target.status = target.status === 'done' ? 'pending' : 'done';
    if (target.status === 'done') {
      appendHistoryEntry(state, {
        type: 'scene_completed',
        title: `Completed ${target.timestamp}`,
        detail: `${target.tool} — ${target.prompt.slice(0, 110)}${target.prompt.length > 110 ? '...' : ''}`,
        tool: target.tool,
        sceneCount: state.scenes.length,
        doneCount: state.scenes.filter((s) => s.status === 'done').length,
        promptText: target.prompt,
      });
    }
    res.json(enrichState(saveState(state)));
  });

  app.put('/api/scenes/:id', (req, res) => {
    const state = loadState();
    const target = state.scenes.find((s) => s.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Scene not found' });
      return;
    }
    const nextTimestamp = typeof req.body?.timestamp === 'string' ? req.body.timestamp.trim() : target.timestamp;
    const nextTool = typeof req.body?.tool === 'string' ? req.body.tool.trim() : target.tool;
    const nextPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : target.prompt;

    if (!nextTimestamp || !nextTool || !nextPrompt) {
      res.status(400).json({ error: 'Timestamp, AI tool, and prompt are required.' });
      return;
    }

    target.timestamp = nextTimestamp;
    target.tool = nextTool;
    target.prompt = nextPrompt;
    if (req.body?.status === 'done' || req.body?.status === 'pending') target.status = req.body.status;
    res.json(enrichState(saveState(state)));
  });

  app.delete('/api/scenes/:id', (req, res) => {
    const state = loadState();
    state.scenes = state.scenes.filter((s) => s.id !== req.params.id);
    res.json(enrichState(saveState(state)));
  });

  app.post('/api/scenes/clear', (_req, res) => {
    const state = loadState();
    if (state.scenes.length > 0) {
      appendHistoryEntry(state, {
        type: 'snapshot',
        title: `Cleared Queue Backup (${state.scenes.length} scenes)`,
        detail: 'Automatic snapshot saved before clearing the active queue.',
        sceneCount: state.scenes.length,
        doneCount: state.scenes.filter((s) => s.status === 'done').length,
        scenesSnapshot: state.scenes,
      });
    }
    state.scenes = [];
    res.json(enrichState(saveState(state)));
  });

  app.post('/api/scenes/reset-sample', (_req, res) => {
    const state = loadState();
    if (state.scenes.length > 0) {
      appendHistoryEntry(state, {
        type: 'snapshot',
        title: `Queue Backup (${state.scenes.length} scenes)`,
        detail: 'Saved before loading the sample project.',
        sceneCount: state.scenes.length,
        doneCount: state.scenes.filter((s) => s.status === 'done').length,
        scenesSnapshot: state.scenes,
      });
    }
    state.scenes = DEFAULT_SCENES.map((s) => ({ ...s }));
    res.json(enrichState(saveState(state)));
  });

  app.post('/api/history', (req, res) => {
    const state = loadState();
    const validTypes: HistoryEntryType[] = [
      'snapshot',
      'script_imported',
      'scene_added',
      'scene_completed',
      'file_saved',
      'master_export',
    ];
    const type: HistoryEntryType = validTypes.includes(req.body?.type) ? req.body.type : 'snapshot';
    const title = String(req.body?.title || 'Workspace Snapshot').trim().slice(0, 120);
    const detail = String(req.body?.detail || '').trim().slice(0, 320);
    const tool = typeof req.body?.tool === 'string' ? req.body.tool.trim().slice(0, 80) : undefined;
    const vaultItemId = typeof req.body?.vaultItemId === 'string' ? req.body.vaultItemId : undefined;
    const promptText = typeof req.body?.promptText === 'string' ? req.body.promptText : undefined;
    const includeSnapshot = Boolean(req.body?.includeScenesSnapshot);

    appendHistoryEntry(state, {
      type,
      title: title || 'Workspace Snapshot',
      detail,
      tool,
      vaultItemId,
      promptText,
      sceneCount: typeof req.body?.sceneCount === 'number' ? req.body.sceneCount : state.scenes.length,
      doneCount:
        typeof req.body?.doneCount === 'number'
          ? req.body.doneCount
          : state.scenes.filter((s) => s.status === 'done').length,
      scenesSnapshot: includeSnapshot ? state.scenes : undefined,
    });

    res.json(enrichState(saveState(state)));
  });

  app.post('/api/history/:id/restore', (req, res) => {
    const state = loadState();
    const entry = (state.history || []).find((h) => h.id === req.params.id);
    if (!entry || !Array.isArray(entry.scenesSnapshot) || entry.scenesSnapshot.length === 0) {
      res.status(404).json({ error: 'No scene snapshot found on this history entry.' });
      return;
    }

    if (state.scenes.length > 0) {
      appendHistoryEntry(state, {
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
      id: s.id || `scene-${crypto.randomUUID().slice(0, 8)}`,
    }));

    res.json(enrichState(saveState(state)));
  });

  app.delete('/api/history/:id', (req, res) => {
    const state = loadState();
    state.history = (state.history || []).filter((h) => h.id !== req.params.id);
    res.json(enrichState(saveState(state)));
  });

  app.post('/api/history/clear', (_req, res) => {
    const state = loadState();
    state.history = [];
    res.json(enrichState(saveState(state)));
  });

  app.post('/api/tools', (req, res) => {
    const name = String(req.body?.name || '').trim();
    let url = String(req.body?.url || '').trim();
    const rawAliases = req.body?.aliases;
    const id = typeof req.body?.id === 'string' && req.body.id ? req.body.id : '';

    if (!name || !url) {
      res.status(400).json({ error: 'Tool name and URL are required.' });
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      url = `https://${url}`;
    }

    const aliases = Array.isArray(rawAliases)
      ? rawAliases.map((a) => String(a).trim()).filter(Boolean)
      : String(rawAliases || '')
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean);

    const state = loadState();
    if (id) {
      const existing = state.tools.find((t) => t.id === id);
      if (existing) {
        existing.name = name;
        existing.url = url;
        existing.aliases = aliases;
      } else {
        state.tools.push({ id, name, url, aliases });
      }
    } else {
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tool';
      state.tools.push({
        id: `${slug}-${crypto.randomUUID().slice(0, 4)}`,
        name,
        url,
        aliases,
      });
    }
    res.json(enrichState(saveState(state)));
  });

  app.delete('/api/tools/:id', (req, res) => {
    const state = loadState();
    state.tools = state.tools.filter((t) => t.id !== req.params.id);
    res.json(enrichState(saveState(state)));
  });

  const isProd = process.env.NODE_ENV === 'production' || fs.existsSync(path.resolve(__dirname, 'dist/index.html')) && process.env.VITE_DEV !== 'true';
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Silence unused warning when isProd evaluated
  void isProd;

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`SceneCue server listening on http://localhost:${port}`);
  });
}

startServer();
