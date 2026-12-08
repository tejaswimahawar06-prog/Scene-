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
  toolUrl?: string;
  matchedToolName?: string;
}

export interface AppStatePayload {
  scenes: SceneItem[];
  tools: AIToolMapping[];
  history?: HistoryEntry[];
  updatedAt?: string;
}

export interface BundleFile {
  path: string;
  language: string;
  label: string;
  content: string;
}

export type WorkspaceTab = 'queue' | 'timeline' | 'history' | 'tools' | 'preview' | 'bundle';

export type MediaKind = 'video' | 'audio';

export interface AttachedMedia {
  id: string;
  sceneId?: string;
  name: string;
  kind: MediaKind;
  mimeType: string;
  size: number;
  duration: number;
  width?: number;
  height?: number;
  objectUrl: string;
  waveform?: number[];
}

export type TrackId = 'V1' | 'V2' | 'A1' | 'A2';

export interface TimelineClip {
  id: string;
  mediaId: string;
  sceneId?: string;
  track: TrackId;
  label: string;
  kind: MediaKind;
  startSec: number;
  trimStart: number;
  duration: number;
  sourceDuration: number;
  volume: number;
  muted: boolean;
  fadeInSec: number;
  fadeOutSec: number;
  opacity: number;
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

export type VaultFileCategory = 'video' | 'audio' | 'image' | 'document' | 'other';

export interface SavedCreationItem {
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
  objectUrl?: string;
  textPreview?: string;
}
