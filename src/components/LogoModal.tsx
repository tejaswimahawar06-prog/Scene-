import { useState } from 'react';
import { Check, Download, Image as ImageIcon, Sparkles, X } from 'lucide-react';
import { SceneCueLogo } from './SceneCueLogo';
import { triggerFileDownload } from '../utils/timelineExporter';
import { triggerTactileRipple } from '../utils/ripple';

interface LogoModalProps {
  open: boolean;
  onClose: () => void;
  onSaveToVault?: (blob: Blob, fileName: string, title: string) => Promise<void>;
}

function buildLogoSvgString(size: number, includeBackgroundTile: boolean): string {
  const tileMarkup = includeBackgroundTile
    ? `
  <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#sc-dl-bg)" />
  <rect x="2.5" y="2.5" width="59" height="59" rx="15.5" stroke="url(#sc-dl-stroke)" stroke-width="1" />
  <circle cx="32" cy="32" r="17" fill="#38BDF8" fill-opacity="0.06" />`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none">
  <defs>
    <linearGradient id="sc-dl-bg" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#162033" />
      <stop offset="55%" stop-color="#0E1422" />
      <stop offset="100%" stop-color="#090D16" />
    </linearGradient>
    <linearGradient id="sc-dl-stroke" x1="10" y1="4" x2="54" y2="60" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#7DD3FC" stop-opacity="0.34" />
      <stop offset="45%" stop-color="#818CF8" stop-opacity="0.16" />
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.06" />
    </linearGradient>
    <linearGradient id="sc-dl-top" x1="14" y1="22" x2="50" y2="27" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#38BDF8" />
      <stop offset="52%" stop-color="#3B82F6" />
      <stop offset="100%" stop-color="#7C7CF8" />
    </linearGradient>
    <linearGradient id="sc-dl-bot" x1="20" y1="48" x2="50" y2="38" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#2563EB" />
      <stop offset="52%" stop-color="#5B5CF0" />
      <stop offset="100%" stop-color="#8B5CF6" />
    </linearGradient>
    <linearGradient id="sc-dl-lfold" x1="14" y1="31" x2="29" y2="23" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1D4ED8" />
      <stop offset="70%" stop-color="#2563EB" />
      <stop offset="100%" stop-color="#38BDF8" />
    </linearGradient>
    <linearGradient id="sc-dl-lwing" x1="14" y1="35" x2="36" y2="49" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#38BDF8" />
      <stop offset="58%" stop-color="#2563EB" />
      <stop offset="100%" stop-color="#4338CA" />
    </linearGradient>
    <linearGradient id="sc-dl-tunder" x1="28" y1="22" x2="50" y2="33" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#1E3A8A" />
      <stop offset="65%" stop-color="#312E81" />
      <stop offset="100%" stop-color="#1E1B4B" />
    </linearGradient>
    <linearGradient id="sc-dl-bunder" x1="29" y1="41" x2="45" y2="34" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#2E2A78" />
      <stop offset="60%" stop-color="#4F46E5" />
      <stop offset="100%" stop-color="#3730A3" />
    </linearGradient>
  </defs>${tileMarkup}
  <path d="M14.2 24.0 L14.2 28.4 C14.2 30.0 14.9 31.0 16.3 31.8 L26.6 37.8 C27.4 38.2 28.0 37.8 28.0 36.9 L28.0 22.0 L17.6 22.0 Z" fill="url(#sc-dl-lfold)" />
  <path d="M28.0 22.0 L45.2 32.0 C46.9 33.0 48.4 32.8 49.5 31.8 L50.2 31.0 L50.2 25.4 L32.2 18.6 Z" fill="url(#sc-dl-tunder)" />
  <path d="M30.0 40.4 C29.3 40.8 29.3 41.4 30.0 41.8 L36.6 45.6 L45.8 36.6 L42.4 34.4 C41.6 33.9 40.7 34.0 39.8 34.5 Z" fill="url(#sc-dl-bunder)" />
  <path d="M16.1 34.4 C14.9 33.7 14.2 34.3 14.2 35.7 L14.2 41.8 C14.2 43.9 15.1 45.3 16.9 46.3 L27.4 52.4 L37.6 46.4 Z" fill="url(#sc-dl-lwing)" />
  <path d="M14.2 29.0 C15.6 25.3 21.8 22.0 28.0 22.0 C35.3 22.0 44.2 26.4 50.2 30.6 L50.2 23.6 C50.2 21.5 49.3 20.1 47.5 19.1 L34.7 11.7 C33.0 10.7 31.0 10.7 29.3 11.7 L16.9 19.1 C15.1 20.1 14.2 21.5 14.2 23.6 Z" fill="url(#sc-dl-top)" />
  <path d="M22.2 49.4 L29.3 53.5 C31.0 54.5 33.0 54.5 34.7 53.5 L47.5 46.1 C49.3 45.1 50.2 43.7 50.2 41.6 L50.2 39.0 C50.2 37.9 49.6 37.1 48.6 36.5 L42.8 33.1 C41.4 32.3 40.0 32.6 39.1 33.2 C42.1 32.7 43.8 34.9 42.0 37.8 C38.8 42.9 29.9 48.5 22.2 49.4 Z" fill="url(#sc-dl-bot)" />
  <path d="M14.9 23.4 C14.9 21.7 15.6 20.6 17.2 19.7 L29.5 12.5 C31.1 11.6 32.9 11.6 34.5 12.5 L47.2 19.7 C48.7 20.6 49.5 21.7 49.5 23.4" stroke="#E0F2FE" stroke-opacity="0.28" stroke-width="0.85" stroke-linecap="round" />
</svg>`;
}

async function renderLogoPngBlob(size: number, includeBackgroundTile: boolean): Promise<Blob> {
  const svgString = buildLogoSvgString(size, includeBackgroundTile);
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not render SVG logo to image.'));
      image.src = svgUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');
    ctx.drawImage(img, 0, 0, size, size);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG export failed.'));
      }, 'image/png');
    });
    return pngBlob;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}

export function LogoModal({ open, onClose, onSaveToVault }: LogoModalProps) {
  const [transparentBg, setTransparentBg] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  if (!open) return null;

  const svgDataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    buildLogoSvgString(512, !transparentBg)
  )}`;

  async function handleDownloadPng() {
    setBusy(true);
    try {
      const pngBlob = await renderLogoPngBlob(1024, !transparentBg);
      const name = transparentBg ? 'scenecue-emblem-transparent.png' : 'scenecue-logo-1024.png';
      triggerFileDownload(pngBlob, name);
      setSavedNotice(`Downloaded ${name}`);
      window.setTimeout(() => setSavedNotice(null), 2400);
    } finally {
      setBusy(false);
    }
  }

  function handleDownloadSvg() {
    const svgBlob = new Blob([buildLogoSvgString(512, !transparentBg)], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const name = transparentBg ? 'scenecue-emblem-transparent.svg' : 'scenecue-logo.svg';
    triggerFileDownload(svgBlob, name);
    setSavedNotice(`Downloaded ${name}`);
    window.setTimeout(() => setSavedNotice(null), 2400);
  }

  async function handleSaveVault() {
    if (!onSaveToVault) return;
    setBusy(true);
    try {
      const pngBlob = await renderLogoPngBlob(1024, !transparentBg);
      const name = transparentBg ? 'scenecue-emblem-transparent.png' : 'scenecue-logo-1024.png';
      await onSaveToVault(
        pngBlob,
        name,
        transparentBg ? 'SceneCue Ribbon Emblem (Transparent)' : 'SceneCue Studio Logo (1024×1024)'
      );
      setSavedNotice('Saved logo image to History & Vault');
      window.setTimeout(() => setSavedNotice(null), 2600);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="SceneCue Logo Preview and Download"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#111726] border border-white/[0.12] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SceneCueLogo className="w-6 h-6" />
            <h2 className="text-sm font-semibold text-white">SceneCue Brand Logo</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close logo preview"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* High-res live preview stage */}
          <div
            className={`rounded-xl border border-white/[0.09] p-8 flex flex-col items-center justify-center gap-3 ${
              transparentBg
                ? 'bg-[radial-gradient(#334155_1px,transparent_1px)] [background-size:14px_14px] bg-[#0B0F17]'
                : 'bg-[#080B12]'
            }`}
          >
            <img
              src={svgDataUri}
              alt="SceneCue Modified Logo"
              className="w-40 h-40 drop-shadow-[0_12px_32px_rgba(56,189,248,0.24)] select-none"
            />
            <span className="text-[11px] font-mono text-slate-400">
              1024 × 1024 HD PNG · Vector SVG
            </span>
          </div>

          {/* Background toggle */}
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0B0F17] border border-white/[0.08]">
            <span className="text-xs text-slate-300">Background Style</span>
            <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-[#121928] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setTransparentBg(false)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded ${
                  !transparentBg ? 'bg-sky-500/20 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Dark Glass Tile
              </button>
              <button
                type="button"
                onClick={() => setTransparentBg(true)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded ${
                  transparentBg ? 'bg-sky-500/20 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Transparent
              </button>
            </div>
          </div>

          {/* Download & Save actions */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={(e) => {
                triggerTactileRipple(e);
                handleDownloadPng();
              }}
              className="btn-tactile inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-950 bg-sky-400 rounded-lg hover:bg-sky-300 disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download PNG
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={(e) => {
                triggerTactileRipple(e);
                handleDownloadSvg();
              }}
              className="btn-tactile inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-100 bg-white/[0.07] border border-white/[0.12] rounded-lg hover:bg-white/[0.12] whitespace-nowrap"
            >
              <ImageIcon className="w-3.5 h-3.5 text-sky-300" />
              Download SVG
            </button>
          </div>

          {onSaveToVault && (
            <button
              type="button"
              disabled={busy}
              onClick={(e) => {
                triggerTactileRipple(e);
                handleSaveVault();
              }}
              className="btn-tactile w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-sky-200 bg-sky-500/12 border border-sky-400/30 rounded-lg hover:bg-sky-500/20 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Save Logo Picture in History &amp; Vault
            </button>
          )}

          {savedNotice && (
            <div className="flex items-center justify-center gap-1.5 text-xs font-medium text-emerald-300">
              <Check className="w-3.5 h-3.5" />
              <span>{savedNotice}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
