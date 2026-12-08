import { useMemo, useState } from 'react';
import { Check, Code2, Copy, Download, ExternalLink, Globe, Terminal, X } from 'lucide-react';
import type { BundleFile } from '../types';
import { copyToClipboard } from '../utils/clipboard';

interface DownloadModalProps {
  open: boolean;
  files: BundleFile[];
  onClose: () => void;
  onOpenCodeTab: () => void;
}

function toBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function DownloadModal({ open, files, onClose, onOpenCodeTab }: DownloadModalProps) {
  const [copiedPs, setCopiedPs] = useState(false);

  const powerShellScript = useMemo(() => {
    if (files.length === 0) return '';
    const lines = [
      '$root = Join-Path (Get-Location) "SceneCue"',
      'New-Item -ItemType Directory -Force -Path $root, (Join-Path $root "templates"), (Join-Path $root "extension") | Out-Null',
    ];
    for (const file of files) {
      const winPath = file.path.replace(/\//g, '\\');
      const b64 = toBase64Utf8(file.content);
      lines.push(
        `[IO.File]::WriteAllBytes((Join-Path $root "${winPath}"), [Convert]::FromBase64String("${b64}"))`
      );
    }
    lines.push('Write-Host "SceneCue files created in $root" -ForegroundColor Green');
    return lines.join('\n');
  }, [files]);

  if (!open) return null;

  async function handleCopyPowerShell() {
    if (!powerShellScript) return;
    const ok = await copyToClipboard(powerShellScript);
    if (ok) {
      setCopiedPs(true);
      setTimeout(() => setCopiedPs(false), 1800);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-modal-title"
    >
      <div className="w-full max-w-xl bg-[#141A26] border border-white/[0.12] rounded-2xl overflow-hidden shadow-2xl max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-4 bg-[#101521] shrink-0">
          <div>
            <h2 id="download-modal-title" className="text-base font-semibold text-white">
              Download SceneCue Packages
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Download the static HTML site for GitHub Pages or the local Windows Python + Chrome Extension bundle.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close download options"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/[0.08] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* GitHub Pages Static HTML Build */}
          <div className="p-4 rounded-xl bg-[#0B0F17] border border-indigo-400/25 space-y-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
                <Globe className="w-4 h-4 text-indigo-400" />
                GitHub Pages Static HTML (.zip)
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Ready-to-upload compiled <code className="text-slate-200">index.html</code> + <code className="text-slate-200">assets/</code> folder. Unzip and upload its files to your GitHub repo root for GitHub Pages.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href="/api/github-pages/zip"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-500 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Static HTML ZIP in New Tab
              </a>
              <a
                href="/api/github-pages/zip"
                download="scenecue-github-pages-html.zip"
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.12] transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Direct Static HTML ZIP
              </a>
            </div>
          </div>

          {/* Method 1: Open /api/bundle/zip in New Tab (bypasses iframe sandbox download blocks) */}
          <div className="p-4 rounded-xl bg-[#0B0F17] border border-white/[0.08] space-y-3">
            <div>
              <div className="text-sm font-semibold text-white">Method 1: Local Python + Extension ZIP</div>
              <p className="text-xs text-slate-400 mt-0.5">
                If clicking inside the preview frame does not start a download, use &ldquo;Open ZIP in New Tab&rdquo; so Chrome saves <code className="text-slate-200">scenecue-local-bundle.zip</code> directly.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <a
                href="/api/bundle/zip"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open ZIP in New Tab
              </a>
              <a
                href="/api/bundle/zip"
                download="scenecue-local-bundle.zip"
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.12] transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Direct ZIP Link
              </a>
            </div>
          </div>

          {/* Method 2: Instant Windows PowerShell Creator (Zero download needed) */}
          <div className="p-4 rounded-xl bg-[#0B0F17] border border-white/[0.08] space-y-3">
            <div>
              <div className="text-sm font-semibold text-white">Method 2: One-Paste Windows PowerShell Installer</div>
              <p className="text-xs text-slate-400 mt-0.5">
                If your browser blocks ZIP downloads completely, copy this command, open <strong>PowerShell</strong> on Windows, paste and press Enter—it creates the entire <code className="text-slate-200">SceneCue</code> folder automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyPowerShell}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                copiedPs
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-white text-slate-950 hover:bg-slate-200'
              }`}
            >
              {copiedPs ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied! Now Paste in Windows PowerShell
                </>
              ) : (
                <>
                  <Terminal className="w-3.5 h-3.5" />
                  Copy Windows PowerShell Setup Script
                </>
              )}
            </button>
          </div>

          {/* Method 3: Copy individual files */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-400">
              Want to copy files one by one instead?
            </span>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCodeTab();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.12] transition-colors whitespace-nowrap"
            >
              <Code2 className="w-3.5 h-3.5" />
              Open File-by-File Code Viewer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
