import type { AttachedMedia, MediaKind, SavedCreationItem, TimelineClip, VaultFileCategory } from '../types';

const DB_NAME = 'scenecue-media-hub';
const DB_VERSION = 2;
const MEDIA_STORE = 'media';
const VAULT_STORE = 'vault_files';
const TIMELINE_KEY = 'scenecue_timeline_clips_v1';

interface StoredMediaRecord {
  id: string;
  sceneId?: string;
  name: string;
  kind: MediaKind;
  mimeType: string;
  size: number;
  duration: number;
  width?: number;
  height?: number;
  waveform?: number[];
  blob: Blob;
}

interface StoredVaultRecord {
  id: string;
  title: string;
  fileName: string;
  category: VaultFileCategory;
  mimeType: string;
  size: number;
  sourceTool: string;
  notes: string;
  createdAt: string;
  duration?: number;
  width?: number;
  height?: number;
  textPreview?: string;
  blob: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(MEDIA_STORE)) {
        db.createObjectStore(MEDIA_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(VAULT_STORE)) {
        db.createObjectStore(VAULT_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open media DB'));
  });
}

export async function loadAllMedia(): Promise<AttachedMedia[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readonly');
      const store = tx.objectStore(MEDIA_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const records = (req.result || []) as StoredMediaRecord[];
        resolve(
          records.map((rec) => ({
            id: rec.id,
            sceneId: rec.sceneId,
            name: rec.name,
            kind: rec.kind,
            mimeType: rec.mimeType,
            size: rec.size,
            duration: rec.duration,
            width: rec.width,
            height: rec.height,
            waveform: rec.waveform,
            objectUrl: URL.createObjectURL(rec.blob),
          }))
        );
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveMediaFile(media: AttachedMedia, blob: Blob): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readwrite');
      const store = tx.objectStore(MEDIA_STORE);
      const record: StoredMediaRecord = {
        id: media.id,
        sceneId: media.sceneId,
        name: media.name,
        kind: media.kind,
        mimeType: media.mimeType,
        size: media.size,
        duration: media.duration,
        width: media.width,
        height: media.height,
        waveform: media.waveform,
        blob,
      };
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Non-fatal: media stays in active session memory
  }
}

export async function deleteMediaRecord(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readwrite');
      const req = tx.objectStore(MEDIA_STORE).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore
  }
}

export async function getMediaBlob(id: string, fallbackUrl?: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    const rec = await new Promise<StoredMediaRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readonly');
      const req = tx.objectStore(MEDIA_STORE).get(id);
      req.onsuccess = () => resolve(req.result as StoredMediaRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (rec?.blob) return rec.blob;
  } catch {
    // Fallback below
  }
  if (fallbackUrl) {
    try {
      const res = await fetch(fallbackUrl);
      return await res.blob();
    } catch {
      return null;
    }
  }
  return null;
}

export function loadTimelineClips(): TimelineClip[] {
  try {
    const raw = localStorage.getItem(TIMELINE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveTimelineClips(clips: TimelineClip[]): void {
  try {
    localStorage.setItem(TIMELINE_KEY, JSON.stringify(clips));
  } catch {
    // Ignore quota errors
  }
}

async function computeAudioWaveform(file: File, barCount = 40): Promise<number[]> {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return [];
    const ctx = new AudioCtx();
    const buf = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(buf);
    const channel = decoded.getChannelData(0);
    const step = Math.max(1, Math.floor(channel.length / barCount));
    const peaks: number[] = [];
    for (let i = 0; i < barCount; i++) {
      let max = 0;
      const start = i * step;
      const end = Math.min(channel.length, start + step);
      for (let j = start; j < end; j++) {
        const abs = Math.abs(channel[j]);
        if (abs > max) max = abs;
      }
      peaks.push(Math.max(0.08, Math.min(1, Number(max.toFixed(3)))));
    }
    await ctx.close();
    return peaks;
  } catch {
    return Array.from({ length: barCount }, (_, i) => 0.25 + ((i * 7) % 5) * 0.12);
  }
}

export async function inspectMediaFile(file: File, sceneId?: string): Promise<AttachedMedia> {
  const isVideo =
    file.type.startsWith('video/') ||
    /\.(mp4|webm|mov|m4v|mkv|ogv)$/i.test(file.name);
  const kind: MediaKind = isVideo ? 'video' : 'audio';
  const objectUrl = URL.createObjectURL(file);

  const meta = await new Promise<{ duration: number; width?: number; height?: number }>((resolve) => {
    const el = document.createElement(kind === 'video' ? 'video' : 'audio');
    el.preload = 'metadata';
    el.muted = true;
    let settled = false;
    const finish = (res: { duration: number; width?: number; height?: number }) => {
      if (settled) return;
      settled = true;
      el.removeAttribute('src');
      resolve(res);
    };

    const timeout = window.setTimeout(() => finish({ duration: 5 }), 3500);
    el.onloadedmetadata = () => {
      window.clearTimeout(timeout);
      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 5;
      if (kind === 'video') {
        const v = el as HTMLVideoElement;
        finish({ duration: Number(dur.toFixed(2)), width: v.videoWidth || 1280, height: v.videoHeight || 720 });
      } else {
        finish({ duration: Number(dur.toFixed(2)) });
      }
    };
    el.onerror = () => {
      window.clearTimeout(timeout);
      finish({ duration: 5 });
    };
    el.src = objectUrl;
  });

  const waveform = kind === 'audio' ? await computeAudioWaveform(file) : undefined;

  return {
    id: `media-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    sceneId,
    name: file.name,
    kind,
    mimeType: file.type || (kind === 'video' ? 'video/mp4' : 'audio/mpeg'),
    size: file.size,
    duration: meta.duration,
    width: meta.width,
    height: meta.height,
    objectUrl,
    waveform,
  };
}

export function parseTimestampStartSeconds(timestamp: string): number {
  const m = timestamp.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return 0;
  if (m[3] !== undefined) {
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  }
  return Number(m[1]) * 60 + Number(m[2]);
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function detectVaultCategory(mimeType: string, fileName: string): VaultFileCategory {
  const lowerMime = (mimeType || '').toLowerCase();
  const lowerName = (fileName || '').toLowerCase();
  if (lowerMime.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|ogv|avi)$/i.test(lowerName)) {
    return 'video';
  }
  if (lowerMime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i.test(lowerName)) {
    return 'audio';
  }
  if (lowerMime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg|avif|bmp)$/i.test(lowerName)) {
    return 'image';
  }
  if (
    lowerMime.startsWith('text/') ||
    lowerMime.includes('json') ||
    lowerMime.includes('pdf') ||
    /\.(txt|md|json|csv|srt|vtt|pdf|doc|docx)$/i.test(lowerName)
  ) {
    return 'document';
  }
  return 'other';
}

async function probeMediaMeta(
  blob: Blob,
  category: VaultFileCategory
): Promise<{ duration?: number; width?: number; height?: number }> {
  if (category !== 'video' && category !== 'audio' && category !== 'image') {
    return {};
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    if (category === 'image') {
      return await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => resolve({});
        img.src = objectUrl;
      });
    }
    return await new Promise((resolve) => {
      const el = document.createElement(category === 'video' ? 'video' : 'audio');
      el.preload = 'metadata';
      el.muted = true;
      let settled = false;
      const done = (meta: { duration?: number; width?: number; height?: number }) => {
        if (settled) return;
        settled = true;
        el.removeAttribute('src');
        resolve(meta);
      };
      const timer = window.setTimeout(() => done({}), 2500);
      el.onloadedmetadata = () => {
        window.clearTimeout(timer);
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? Number(el.duration.toFixed(2)) : undefined;
        if (category === 'video') {
          const v = el as HTMLVideoElement;
          done({ duration: dur, width: v.videoWidth || undefined, height: v.videoHeight || undefined });
        } else {
          done({ duration: dur });
        }
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        done({});
      };
      el.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function extractTextPreview(blob: Blob, category: VaultFileCategory, fileName: string): Promise<string | undefined> {
  if (category !== 'document') return undefined;
  const isReadableText =
    blob.type.startsWith('text/') ||
    blob.type.includes('json') ||
    /\.(txt|md|json|csv|srt|vtt)$/i.test(fileName);
  if (!isReadableText || blob.size > 512 * 1024) return undefined;
  try {
    const text = await blob.text();
    return text.slice(0, 1200);
  } catch {
    return undefined;
  }
}

export async function loadVaultItems(): Promise<SavedCreationItem[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(VAULT_STORE, 'readonly');
      const req = tx.objectStore(VAULT_STORE).getAll();
      req.onsuccess = () => {
        const records = (req.result || []) as StoredVaultRecord[];
        const items: SavedCreationItem[] = records
          .map((rec) => ({
            id: rec.id,
            title: rec.title,
            fileName: rec.fileName,
            category: rec.category,
            mimeType: rec.mimeType,
            size: rec.size,
            sourceTool: rec.sourceTool,
            notes: rec.notes,
            createdAt: rec.createdAt,
            duration: rec.duration,
            width: rec.width,
            height: rec.height,
            textPreview: rec.textPreview,
            objectUrl: rec.blob ? URL.createObjectURL(rec.blob) : undefined,
          }))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveVaultFile(
  file: Blob,
  meta: {
    title?: string;
    fileName: string;
    sourceTool?: string;
    notes?: string;
    mimeType?: string;
  }
): Promise<SavedCreationItem> {
  const mimeType = meta.mimeType || file.type || 'application/octet-stream';
  const category = detectVaultCategory(mimeType, meta.fileName);
  const mediaMeta = await probeMediaMeta(file, category);
  const textPreview = await extractTextPreview(file, category, meta.fileName);
  const cleanTitle = (meta.title || meta.fileName).trim() || meta.fileName;

  const record: StoredVaultRecord = {
    id: `vault-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    title: cleanTitle,
    fileName: meta.fileName,
    category,
    mimeType,
    size: file.size,
    sourceTool: (meta.sourceTool || 'External Creation').trim(),
    notes: (meta.notes || '').trim(),
    createdAt: new Date().toISOString(),
    duration: mediaMeta.duration,
    width: mediaMeta.width,
    height: mediaMeta.height,
    textPreview,
    blob: file,
  };

  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VAULT_STORE, 'readwrite');
      const req = tx.objectStore(VAULT_STORE).put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Non-fatal: still returns session item
  }

  return {
    id: record.id,
    title: record.title,
    fileName: record.fileName,
    category: record.category,
    mimeType: record.mimeType,
    size: record.size,
    sourceTool: record.sourceTool,
    notes: record.notes,
    createdAt: record.createdAt,
    duration: record.duration,
    width: record.width,
    height: record.height,
    textPreview: record.textPreview,
    objectUrl: URL.createObjectURL(file),
  };
}

export async function saveVaultTextCreation(meta: {
  title: string;
  sourceTool: string;
  content: string;
  fileName?: string;
}): Promise<SavedCreationItem> {
  const safeSlug =
    meta.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'creation-note';
  const fileName = meta.fileName || `${safeSlug}.txt`;
  const blob = new Blob([meta.content], { type: 'text/plain;charset=utf-8' });
  return saveVaultFile(blob, {
    title: meta.title,
    fileName,
    sourceTool: meta.sourceTool,
    notes: meta.content,
    mimeType: 'text/plain',
  });
}

export async function deleteVaultItem(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VAULT_STORE, 'readwrite');
      const req = tx.objectStore(VAULT_STORE).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore
  }
}

export async function getVaultBlob(id: string, fallbackUrl?: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    const rec = await new Promise<StoredVaultRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(VAULT_STORE, 'readonly');
      const req = tx.objectStore(VAULT_STORE).get(id);
      req.onsuccess = () => resolve(req.result as StoredVaultRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    if (rec?.blob) return rec.blob;
  } catch {
    // Fallback below
  }
  if (fallbackUrl) {
    try {
      const res = await fetch(fallbackUrl);
      return await res.blob();
    } catch {
      return null;
    }
  }
  return null;
}
