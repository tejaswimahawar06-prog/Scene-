import type { AttachedMedia, TimelineClip } from '../types';
import { getMediaBlob } from './mediaStore';

export function triggerFileDownload(blob: Blob, filename: string): string {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return url;
}

export async function exportSingleMediaFile(media: AttachedMedia): Promise<string | null> {
  const blob = await getMediaBlob(media.id, media.objectUrl);
  if (!blob) return null;
  return triggerFileDownload(blob, media.name);
}

export function getTimelineTotalDuration(clips: TimelineClip[]): number {
  if (clips.length === 0) return 0;
  return clips.reduce((max, c) => Math.max(max, c.startSec + c.duration), 0);
}

function encodeAudioBufferToWav(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const wavBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(wavBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] || 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([wavBuffer], { type: 'audio/wav' });
}

async function decodeClipAudio(
  ctx: BaseAudioContext,
  clip: TimelineClip,
  mediaMap: Map<string, AttachedMedia>
): Promise<AudioBuffer | null> {
  const media = mediaMap.get(clip.mediaId);
  if (!media) return null;
  const blob = await getMediaBlob(media.id, media.objectUrl);
  if (!blob) return null;
  try {
    const arr = await blob.arrayBuffer();
    return await ctx.decodeAudioData(arr);
  } catch {
    return null;
  }
}

function scheduleAudioClip(
  ctx: BaseAudioContext,
  destination: AudioNode,
  buffer: AudioBuffer,
  clip: TimelineClip,
  baseStartTime: number
) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const gain = ctx.createGain();
  const clipStart = baseStartTime + Math.max(0, clip.startSec);
  const playDur = Math.max(0.05, Math.min(clip.duration, Math.max(0.05, buffer.duration - clip.trimStart)));
  const vol = clip.muted ? 0 : Math.max(0, Math.min(1.5, clip.volume));

  if (clip.fadeInSec > 0.02 && vol > 0) {
    const fi = Math.min(clip.fadeInSec, playDur / 2);
    gain.gain.setValueAtTime(0.0001, clipStart);
    gain.gain.linearRampToValueAtTime(vol, clipStart + fi);
  } else {
    gain.gain.setValueAtTime(vol, clipStart);
  }

  if (clip.fadeOutSec > 0.02 && vol > 0) {
    const fo = Math.min(clip.fadeOutSec, playDur / 2);
    const fadeStart = clipStart + playDur - fo;
    gain.gain.setValueAtTime(vol, fadeStart);
    gain.gain.linearRampToValueAtTime(0.0001, clipStart + playDur);
  }

  src.connect(gain);
  gain.connect(destination);
  src.start(clipStart, Math.max(0, clip.trimStart), playDur);
}

export async function exportMixedAudioWav(
  clips: TimelineClip[],
  mediaList: AttachedMedia[]
): Promise<Blob> {
  const totalSec = Math.max(0.5, getTimelineTotalDuration(clips));
  const sampleRate = 44100;
  const frameCount = Math.ceil(totalSec * sampleRate);
  const offline = new OfflineAudioContext(2, frameCount, sampleRate);
  const mediaMap = new Map(mediaList.map((m) => [m.id, m]));

  const audioEligible = clips.filter((c) => !c.muted && c.volume > 0);
  const decodedPairs = await Promise.all(
    audioEligible.map(async (clip) => ({
      clip,
      buffer: await decodeClipAudio(offline, clip, mediaMap),
    }))
  );

  for (const { clip, buffer } of decodedPairs) {
    if (buffer) {
      scheduleAudioClip(offline, offline.destination, buffer, clip, 0);
    }
  }

  const rendered = await offline.startRendering();
  return encodeAudioBufferToWav(rendered);
}

export function drawVideoContain(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  canvasWidth: number,
  canvasHeight: number,
  opacity = 1
) {
  if (!video.videoWidth || !video.videoHeight) return;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const scale = Math.min(canvasWidth / vw, canvasHeight / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  const dx = (canvasWidth - dw) / 2;
  const dy = (canvasHeight - dh) / 2;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
  ctx.drawImage(video, dx, dy, dw, dh);
  ctx.restore();
}

export interface MasterRenderOptions {
  clips: TimelineClip[];
  mediaList: AttachedMedia[];
  width: number;
  height: number;
  fps?: number;
  onProgress: (percent: number, currentSec: number, totalSec: number) => void;
  signal?: AbortSignal;
}

export async function exportMasterVideoWebM({
  clips,
  mediaList,
  width,
  height,
  fps = 30,
  onProgress,
  signal,
}: MasterRenderOptions): Promise<Blob> {
  const totalSec = getTimelineTotalDuration(clips);
  if (totalSec <= 0) {
    throw new Error('Add at least one video or audio clip to the timeline before exporting.');
  }

  const mediaMap = new Map(mediaList.map((m) => [m.id, m]));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D render context.');

  // Prepare hidden video elements for video clips
  const videoClips = clips.filter((c) => c.kind === 'video');
  const videoElements = new Map<string, HTMLVideoElement>();

  await Promise.all(
    videoClips.map(async (clip) => {
      const media = mediaMap.get(clip.mediaId);
      if (!media) return;
      const vid = document.createElement('video');
      vid.src = media.objectUrl;
      vid.muted = true; // Audio is routed through Web Audio API for exact mix & fades
      vid.playsInline = true;
      vid.preload = 'auto';
      await new Promise<void>((resolve) => {
        const done = () => resolve();
        vid.oncanplay = done;
        vid.onerror = done;
        window.setTimeout(done, 3000);
        vid.load();
      });
      videoElements.set(clip.id, vid);
    })
  );

  // Setup Web Audio API destination for mixed soundtrack + clip audio
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  const audioDest = audioCtx.createMediaStreamDestination();

  const audioClips = clips.filter((c) => !c.muted && c.volume > 0);
  const decodedAudio = await Promise.all(
    audioClips.map(async (clip) => ({
      clip,
      buffer: await decodeClipAudio(audioCtx, clip, mediaMap),
    }))
  );

  // Combine canvas video stream + mixed audio stream
  const canvasStream = canvas.captureStream(fps);
  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...audioDest.stream.getAudioTracks(),
  ]);

  const mimeCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const selectedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  const recorder = new MediaRecorder(
    combinedStream,
    selectedMime ? { mimeType: selectedMime, videoBitsPerSecond: 6_000_000 } : { videoBitsPerSecond: 6_000_000 }
  );

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }

  const baseAudioTime = audioCtx.currentTime + 0.08;
  for (const { clip, buffer } of decodedAudio) {
    if (buffer) {
      scheduleAudioClip(audioCtx, audioDest, buffer, clip, baseAudioTime);
    }
  }

  const v1Clips = videoClips.filter((c) => c.track === 'V1').sort((a, b) => a.startSec - b.startSec);
  const v2Clips = videoClips.filter((c) => c.track === 'V2').sort((a, b) => a.startSec - b.startSec);

  return await new Promise<Blob>((resolve, reject) => {
    let timerId = 0;
    let finished = false;
    const startWall = performance.now();

    const cleanup = () => {
      if (timerId) window.clearInterval(timerId);
      for (const vid of videoElements.values()) {
        vid.pause();
        vid.removeAttribute('src');
      }
      audioCtx.close().catch(() => {});
    };

    recorder.onstop = () => {
      cleanup();
      if (signal?.aborted) {
        reject(new Error('Export cancelled.'));
        return;
      }
      resolve(new Blob(chunks, { type: selectedMime || 'video/webm' }));
    };

    recorder.onerror = () => {
      cleanup();
      reject(new Error('MediaRecorder failed while encoding video.'));
    };

    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          if (!finished && recorder.state !== 'inactive') {
            finished = true;
            recorder.stop();
          }
        },
        { once: true }
      );
    }

    recorder.start(250);

    const drawFrame = () => {
      if (finished) return;
      if (signal?.aborted) {
        finished = true;
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }

      const elapsed = (performance.now() - startWall) / 1000;
      const t = Math.min(totalSec, elapsed);
      const pct = Math.min(100, Math.round((t / totalSec) * 100));
      onProgress(pct, t, totalSec);

      ctx.fillStyle = '#080B11';
      ctx.fillRect(0, 0, width, height);

      const renderTrack = (trackClips: TimelineClip[]) => {
        for (const clip of trackClips) {
          const vid = videoElements.get(clip.id);
          if (!vid) continue;
          const active = t >= clip.startSec && t < clip.startSec + clip.duration;
          if (active) {
            const desiredTime = clip.trimStart + (t - clip.startSec);
            if (Math.abs(vid.currentTime - desiredTime) > 0.25) {
              try {
                vid.currentTime = desiredTime;
              } catch {
                // Ignore seek race
              }
            }
            if (vid.paused) {
              vid.play().catch(() => {});
            }
            drawVideoContain(ctx, vid, width, height, clip.track === 'V2' ? clip.opacity : 1);
          } else if (!vid.paused) {
            vid.pause();
          }
        }
      };

      renderTrack(v1Clips);
      renderTrack(v2Clips);

      if (elapsed >= totalSec) {
        finished = true;
        onProgress(100, totalSec, totalSec);
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      }
    };

    drawFrame();
    timerId = window.setInterval(drawFrame, Math.round(1000 / fps));
  });
}
