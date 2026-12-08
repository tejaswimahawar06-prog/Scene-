import { useState } from 'react';
import { Check, Copy, Download, ExternalLink, FileCode2, FolderArchive, Globe } from 'lucide-react';
import type { BundleFile } from '../types';
import { copyToClipboard } from '../utils/clipboard';

interface LocalBundleViewProps {
  files: BundleFile[];
  onDownloadZip: () => void;
}

export function LocalBundleView({ files, onDownloadZip }: LocalBundleViewProps) {
  const [selectedPath, setSelectedPath] = useState<string>(files[0]?.path || 'app.py');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const activeFile = files.find((f) => f.path === selectedPath) || files[0];

  async function handleCopyFile(file: BundleFile) {
    const ok = await copyToClipboard(file.content);
    if (ok) {
      setCopiedPath(file.path);
      setTimeout(() => {
        setCopiedPath((prev) => (prev === file.path ? null : prev));
      }, 1400);
    }
  }

  function handleDownloadSingle(file: BundleFile) {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.path.split('/').pop() || 'file.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Static HTML Build for GitHub Pages */}
      <section className="bg-[#141A26]/90 backdrop-blur-sm border border-indigo-400/20 rounded-xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-300 mb-1">
              <Globe className="w-3.5 h-3.5" />
              GitHub Pages Ready (Pure HTML / CSS / JS)
            </div>
            <h1 className="text-lg font-semibold text-white">Host on GitHub Pages (Static HTML .zip)</h1>
            <p className="text-sm text-slate-400 mt-0.5">
              Download the compiled static HTML package (<code className="text-slate-200">index.html</code>,{' '}
              <code className="text-slate-200">assets/</code>, <code className="text-slate-200">favicon.svg</code>,{' '}
              <code className="text-slate-200">.nojekyll</code>) with built-in browser persistence so SceneCue runs directly on GitHub Pages without any server.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href="/api/github-pages/zip"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-500 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4" />
              Open Static HTML ZIP in New Tab
            </a>
            <a
              href="/api/github-pages/zip"
              download="scenecue-github-pages-html.zip"
              className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-200 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.12] transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Direct ZIP Download
            </a>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-white/[0.08] text-sm">
          <div>
            <h2 className="font-semibold text-white mb-2">Option A: Manual HTML Upload on GitHub.com</h2>
            <ol className="list-decimal list-inside space-y-1.5 text-slate-300 text-[13px]">
              <li>
                Download and unzip <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">scenecue-github-pages-html.zip</code>.
              </li>
              <li>
                In your GitHub repo, click <strong className="text-white">Add file &rarr; Upload files</strong> and drop the extracted contents (<code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">index.html</code>, <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">assets/</code>, <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">favicon.svg</code>, <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">.nojekyll</code>) directly into the repo root.
              </li>
              <li>
                Go to <strong className="text-white">Settings &rarr; Pages</strong>, choose <strong className="text-white">Deploy from a branch</strong> &rarr; <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">main</code> / <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">/ (root)</code>, and Save.
              </li>
            </ol>
          </div>
          <div>
            <h2 className="font-semibold text-white mb-2">Option B: Auto-Build Full Source Repo</h2>
            <ol className="list-decimal list-inside space-y-1.5 text-slate-300 text-[13px]">
              <li>
                If you upload the full project source code to GitHub, a workflow file at <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">.github/workflows/deploy-pages.yml</code> is already included.
              </li>
              <li>
                Open <strong className="text-white">Settings &rarr; Pages</strong> and set <strong className="text-white">Source</strong> to <strong className="text-white">GitHub Actions</strong>.
              </li>
              <li>
                Every push automatically runs <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">npm run build</code> and publishes the compiled HTML site live.
              </li>
            </ol>
          </div>
        </div>
      </section>

      {/* Quick Windows & Chrome Instructions */}
      <section className="bg-[#141A26]/90 backdrop-blur-sm border border-white/[0.08] rounded-xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-white">Local Python Backend &amp; Chrome Extension Bundle</h2>
            <p className="text-sm text-slate-400 mt-0.5">
              Download the complete ready-to-run folder for Windows (`app.py`, `templates/index.html`, and the Manifest V3 Chrome Side Panel extension).
            </p>
          </div>
          <button
            type="button"
            onClick={onDownloadZip}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
          >
            <FolderArchive className="w-4 h-4" />
            Download All Files (.zip)
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-white/[0.08] text-sm">
          <div>
            <h3 className="font-semibold text-white mb-2">Step 1: Run Python Server on Windows</h3>
            <ol className="list-decimal list-inside space-y-1.5 text-slate-300 text-[13px]">
              <li>Extract the downloaded ZIP into a folder (e.g. <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">C:\SceneCue</code>).</li>
              <li>Open Command Prompt in that folder and create a virtual environment: <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">python -m venv venv &amp;&amp; venv\Scripts\activate</code>.</li>
              <li>Install Flask and CORS: <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">pip install -r requirements.txt</code>.</li>
              <li>Start the dashboard: <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">python app.py</code>, then open <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">http://127.0.0.1:5000</code>.</li>
            </ol>
          </div>
          <div>
            <h3 className="font-semibold text-white mb-2">Step 2: Load Chrome Side Panel Extension</h3>
            <ol className="list-decimal list-inside space-y-1.5 text-slate-300 text-[13px]">
              <li>Open Chrome and navigate to <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">chrome://extensions/</code>.</li>
              <li>Turn on <strong className="text-white">Developer mode</strong> in the top-right corner.</li>
              <li>Click <strong className="text-white">Load unpacked</strong> and choose the extracted <code className="text-xs bg-white/[0.07] text-slate-100 px-1.5 py-0.5 rounded">extension</code> folder.</li>
              <li>Pin <strong className="text-white">SceneCue</strong> in the toolbar and click it on any AI video website to dock your live prompt queue on the right.</li>
            </ol>
          </div>
        </div>
      </section>

      {/* File-by-file Code Browser */}
      <section className="bg-[#141A26]/90 backdrop-blur-sm border border-white/[0.08] rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[540px]">
        <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#101521] p-3 space-y-1">
          <div className="px-2 py-1.5 text-xs font-semibold text-slate-400">Bundle Files</div>
          {files.map((file) => {
            const selected = file.path === activeFile?.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => setSelectedPath(file.path)}
                className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors flex items-start gap-2.5 ${
                  selected
                    ? 'bg-white/[0.09] border border-white/[0.12] text-white'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200 border border-transparent'
                }`}
              >
                <FileCode2 className={`w-4 h-4 mt-0.5 shrink-0 ${selected ? 'text-blue-400' : 'text-slate-500'}`} />
                <div className="min-w-0">
                  <div className="font-mono text-xs font-semibold truncate">{file.path}</div>
                  <div className="text-[11px] text-slate-500 truncate">{file.label}</div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-8 flex flex-col min-w-0">
          {activeFile ? (
            <>
              <div className="px-4 py-3 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 bg-[#101521]">
                <div className="min-w-0">
                  <div className="font-mono text-xs font-semibold text-white truncate">{activeFile.path}</div>
                  <div className="text-xs text-slate-400">{activeFile.label}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDownloadSingle(activeFile)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.06] border border-white/[0.1] rounded-lg hover:bg-white/[0.12] whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download File
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyFile(activeFile)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                      copiedPath === activeFile.path
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-white text-slate-950 border-white hover:bg-slate-200'
                    }`}
                  >
                    {copiedPath === activeFile.path ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Code
                      </>
                    )}
                  </button>
                </div>
              </div>
              <pre className="p-4 bg-[#080B11] text-slate-100 text-xs font-mono leading-relaxed overflow-auto flex-1 max-h-[520px]">
                <code>{activeFile.content}</code>
              </pre>
            </>
          ) : (
            <div className="p-8 text-sm text-slate-400">Loading local bundle files...</div>
          )}
        </div>
      </section>
    </div>
  );
}
