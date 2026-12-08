import { useState } from 'react';
import { Check, Copy, ExternalLink, PanelRight } from 'lucide-react';
import type { SceneItem } from '../types';
import { copyToClipboard } from '../utils/clipboard';
import { triggerTactileRipple } from '../utils/ripple';

interface SidePanelPreviewViewProps {
  scenes: SceneItem[];
  onToggleScene: (id: string) => Promise<void>;
}

export function SidePanelPreviewView({ scenes, onToggleScene }: SidePanelPreviewViewProps) {
  const [filter, setFilter] = useState<'all' | 'pending'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [flashedId, setFlashedId] = useState<string | null>(null);
  const [pasteScratchpad, setPasteScratchpad] = useState('');
  const [scratchFocused, setScratchFocused] = useState(false);

  const doneCount = scenes.filter((s) => s.status === 'done').length;
  const progressPct = scenes.length > 0 ? Math.round((doneCount / scenes.length) * 100) : 0;
  const activeScene = scenes.find((s) => s.status !== 'done') || scenes[0];
  const activeId = scenes.find((s) => s.status !== 'done')?.id || null;

  const scratchTrim = pasteScratchpad.trim();
  const scratchWords = scratchTrim ? scratchTrim.split(/\s+/).length : 0;

  const visibleScenes = scenes.filter((s) => {
    if (filter === 'pending') return s.status !== 'done';
    return true;
  });

  async function handleCopy(scene: SceneItem) {
    const ok = await copyToClipboard(scene.prompt);
    if (ok) {
      setCopiedId(scene.id);
      setFlashedId(scene.id);
      setTimeout(() => {
        setFlashedId((prev) => (prev === scene.id ? null : prev));
      }, 620);
      setTimeout(() => {
        setCopiedId((prev) => (prev === scene.id ? null : prev));
      }, 1400);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-white">Chrome Side Panel Live Simulator</h1>
        <p className="text-sm text-slate-400 mt-0.5">
          Test the exact right-pinned Manifest V3 Side Panel workflow synced with your queue. Actions here update your main queue immediately.
        </p>
      </div>

      {/* Simulated Chrome Browser Frame */}
      <div className="border border-white/[0.1] rounded-xl overflow-hidden bg-[#121824]">
        {/* Chrome Address Bar Mock */}
        <div className="bg-[#0B0F17] border-b border-white/[0.08] px-4 py-2.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-slate-400 whitespace-nowrap">
            <span className="font-medium text-slate-200">Google Chrome</span>
            <span aria-hidden="true">/</span>
            <span>Active Tab + Pinned Side Panel</span>
          </div>
          <div className="flex-1 max-w-xl bg-[#161D2B] border border-white/[0.08] rounded-md px-3 py-1 text-xs font-mono text-slate-300 truncate">
            {activeScene?.toolUrl || 'https://app.klingai.com/global/'}
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0">
            <PanelRight className="w-4 h-4 text-sky-400" />
            Side Panel Open
          </div>
        </div>

        {/* Split Browser Viewport: Left AI Website Tab + Right Pinned Side Panel */}
        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[580px]">
          {/* Left: Simulated AI Video Tool Website */}
          <div className="lg:col-span-8 p-6 bg-[#101521] border-b lg:border-b-0 lg:border-r border-white/[0.08] flex flex-col justify-between">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div>
                  <div className="text-xs font-medium text-slate-400">Simulated AI Generator Tab</div>
                  <h2 className="text-xl font-semibold text-white mt-0.5">
                    {activeScene ? `${activeScene.matchedToolName || activeScene.tool} Workspace` : 'AI Video Generator'}
                  </h2>
                </div>
                {activeScene?.toolUrl && (
                  <a
                    href={activeScene.toolUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={triggerTactileRipple}
                    className="btn-tactile inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-white/[0.07] border border-white/[0.12] rounded-lg hover:bg-white/[0.12] whitespace-nowrap shrink-0"
                  >
                    Open Real {activeScene.matchedToolName || activeScene.tool} Tab
                    <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                  </a>
                )}
              </div>

              <div className="bg-[#161D2B] border border-white/[0.08] rounded-xl p-5">
                <label htmlFor="paste-test-box" className="block text-xs font-semibold text-slate-200 mb-2">
                  Prompt Input Box (Click &ldquo;Copy Prompt&rdquo; on the right panel, then paste here with Ctrl+V to test)
                </label>
                <div className="relative">
                  <textarea
                    id="paste-test-box"
                    rows={5}
                    value={pasteScratchpad}
                    onChange={(e) => setPasteScratchpad(e.target.value)}
                    onFocus={() => setScratchFocused(true)}
                    onBlur={() => setScratchFocused(false)}
                    placeholder="Paste your copied prompt here..."
                    className="scenecue-input w-full rounded-lg border border-white/[0.1] bg-[#0B0F17] px-3 pt-3 pb-8 text-sm text-white placeholder:text-slate-500"
                  />
                  <div
                    aria-live="polite"
                    className={`pointer-events-none absolute bottom-2.5 right-3 px-2 py-0.5 rounded-full bg-[#101521]/95 border border-sky-400/25 text-[11px] font-mono tabular-nums text-sky-200 transition-opacity duration-200 ${
                      scratchFocused ? 'opacity-100' : 'opacity-0'
                    }`}
                  >
                    {scratchWords} words · {pasteScratchpad.length} chars
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
                  <span>In Chrome, your Side Panel stays pinned here while you switch between Google Flow, Kling AI, Hailuo, and Google Flow Music.</span>
                  {pasteScratchpad && (
                    <button
                      type="button"
                      onClick={(e) => {
                        triggerTactileRipple(e);
                        setPasteScratchpad('');
                      }}
                      className="btn-tactile text-slate-300 hover:text-white font-medium whitespace-nowrap ml-3 px-2 py-1 rounded"
                    >
                      Clear Box
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 border-t border-white/[0.08] text-xs text-slate-400">
              <div>
                <div className="font-semibold text-white mb-1">1. Click Open Tool</div>
                Opens the mapped AI site in a Chrome tab while the Side Panel remains anchored on the right.
              </div>
              <div>
                <div className="font-semibold text-white mb-1">2. Copy in One Click</div>
                Grab the exact prompt for the highlighted timestamp without switching tabs back and forth.
              </div>
              <div>
                <div className="font-semibold text-white mb-1">3. Mark Done</div>
                Toggling Done automatically highlights the next pending timestamp across both panel and dashboard.
              </div>
            </div>
          </div>

          {/* Right: Pinned Chrome Side Panel */}
          <aside className="lg:col-span-4 bg-[#0B0F17] text-slate-100 flex flex-col max-h-[640px]">
            <div className="px-4 py-3.5 bg-[#080B11] border-b border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-sm text-white">SceneCue Queue</span>
                <span className="text-xs text-slate-400 tabular-nums">{doneCount} / {scenes.length} Done</span>
              </div>
              <div className="h-1 w-full rounded-full bg-white/[0.07] overflow-hidden">
                <div
                  className="queue-progress-fill h-full bg-sky-400 rounded-full"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    triggerTactileRipple(e);
                    setFilter('all');
                  }}
                  className={`btn-tactile px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap ${
                    filter === 'all' ? 'bg-sky-500 text-slate-950' : 'bg-white/[0.06] text-slate-300 hover:text-white'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    triggerTactileRipple(e);
                    setFilter('pending');
                  }}
                  className={`btn-tactile px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap ${
                    filter === 'pending' ? 'bg-sky-500 text-slate-950' : 'bg-white/[0.06] text-slate-300 hover:text-white'
                  }`}
                >
                  Pending
                </button>
              </div>
            </div>

            <div className="p-3 space-y-2.5 overflow-y-auto flex-1">
              {visibleScenes.length === 0 ? (
                <div className="text-center py-10 px-4 text-xs text-slate-400 border border-dashed border-white/[0.1] rounded-lg">
                  {scenes.length === 0 ? 'Queue is empty.' : 'All scenes marked Done.'}
                </div>
              ) : (
                visibleScenes.map((scene) => {
                  const isActive = scene.id === activeId;
                  const isDone = scene.status === 'done';
                  const isCopied = copiedId === scene.id;
                  const isFlashing = flashedId === scene.id;

                  return (
                    <div
                      key={scene.id}
                      className={`rounded-lg p-3 border transition-colors ${
                        isFlashing
                          ? 'confirm-flash border-emerald-400/50'
                          : isActive
                          ? 'bg-sky-500/[0.09] border-sky-400/50'
                          : isDone
                          ? 'bg-[#111722] border-white/[0.05] opacity-55'
                          : 'bg-[#141A26] border-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-white tabular-nums">
                            {scene.timestamp}
                          </span>
                          {isActive && (
                            <span className="text-[11px] font-semibold text-sky-300">
                              Next Pending
                            </span>
                          )}
                        </div>
                        {scene.toolUrl && (
                          <a
                            href={scene.toolUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={triggerTactileRipple}
                            className="btn-tactile text-xs font-medium text-sky-400 hover:underline whitespace-nowrap px-1.5 py-0.5 rounded"
                          >
                            Open {scene.matchedToolName || scene.tool}
                          </a>
                        )}
                      </div>

                      <div className="text-xs font-medium text-slate-300 mb-2">
                        {scene.tool}
                      </div>

                      <div className="bg-[#0B0F17] border border-white/[0.07] rounded-md p-2.5 text-xs text-slate-200 leading-relaxed mb-2.5">
                        {scene.prompt}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            triggerTactileRipple(e);
                            handleCopy(scene);
                          }}
                          className={`btn-tactile flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-md text-xs font-bold whitespace-nowrap ${
                            isCopied
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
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
                        <button
                          type="button"
                          onClick={(e) => {
                            triggerTactileRipple(e);
                            onToggleScene(scene.id);
                          }}
                          className={`btn-tactile py-2 px-3 rounded-md text-xs font-semibold border whitespace-nowrap ${
                            isDone
                              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                              : 'bg-[#0B0F17] border-white/[0.1] text-slate-200 hover:bg-white/[0.06]'
                          }`}
                        >
                          {isDone ? 'Done' : 'Mark Done'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
