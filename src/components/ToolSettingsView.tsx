import React, { useState } from 'react';
import { ArrowLeft, ExternalLink, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { AIToolMapping } from '../types';
import { triggerTactileRipple } from '../utils/ripple';
import { getExternalLinkAttrs, isRunningInIframe } from '../utils/externalLinks';

interface ToolSettingsViewProps {
  tools: AIToolMapping[];
  openInSameTab: boolean;
  onSetOpenInSameTab: (value: boolean) => void;
  onSaveTool: (payload: { id?: string; name: string; url: string; aliases: string }) => Promise<string | null>;
  onDeleteTool: (id: string) => Promise<void>;
}

function getHostnameLabel(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return rawUrl;
  }
}

function getAppBadgeTone(id: string, name: string): { ring: string; dot: string; tag: string } {
  const key = `${id} ${name}`.toLowerCase();
  if (key.includes('gemini')) {
    return { ring: 'border-sky-400/25 hover:border-sky-400/55', dot: 'bg-sky-400', tag: 'AI Assistant' };
  }
  if (key.includes('chatgpt') || key.includes('gpt')) {
    return { ring: 'border-emerald-400/25 hover:border-emerald-400/55', dot: 'bg-emerald-400', tag: 'AI Script' };
  }
  if (key.includes('capcut')) {
    return { ring: 'border-violet-400/25 hover:border-violet-400/55', dot: 'bg-violet-400', tag: 'Video Editor' };
  }
  if (key.includes('music') || key.includes('suno') || key.includes('udio') || key.includes('elevenlabs')) {
    return { ring: 'border-cyan-400/25 hover:border-cyan-400/55', dot: 'bg-cyan-300', tag: 'Audio & Voice' };
  }
  if (key.includes('midjourney')) {
    return { ring: 'border-indigo-400/25 hover:border-indigo-400/55', dot: 'bg-indigo-400', tag: 'Image Gen' };
  }
  return { ring: 'border-white/[0.1] hover:border-sky-400/45', dot: 'bg-sky-300', tag: 'Video Gen' };
}

export function ToolSettingsView({
  tools,
  openInSameTab,
  onSetOpenInSameTab,
  onSaveTool,
  onDeleteTool,
}: ToolSettingsViewProps) {
  const linkAttrs = getExternalLinkAttrs(openInSameTab);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [aliases, setAliases] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !url.trim()) {
      setError('Both Tool Name and Website URL are required.');
      return;
    }
    setSaving(true);
    const err = await onSaveTool({ id: editingId, name, url, aliases });
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    setEditingId(undefined);
    setName('');
    setUrl('');
    setAliases('');
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 620);
  }

  function startEdit(tool: AIToolMapping) {
    setEditingId(tool.id);
    setName(tool.name);
    setUrl(tool.url);
    setAliases((tool.aliases || []).join(', '));
    setError(null);
  }

  function cancelEdit() {
    setEditingId(undefined);
    setName('');
    setUrl('');
    setAliases('');
    setError(null);
  }

  return (
    <div className="space-y-6">
      {/* Click-to-Launch AI & Editing Apps Grid */}
      <section className="studio-surface backdrop-blur-md border border-white/[0.09] rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h1 className="text-lg font-semibold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-sky-400" />
              Quick Launch AI &amp; Editing Apps
            </h1>
            <p className="text-sm text-slate-400 mt-0.5">
              {isRunningInIframe()
                ? 'Inside preview mode, apps open in a new tab so browsers never block them. Open SceneCue directly in a full tab on your phone to use Back-button return.'
                : openInSameTab
                  ? 'Same Tab mode is active: tap any app and press your phone Back button to return straight to SceneCue.'
                  : 'New Tab mode is active: apps open in a separate browser tab alongside your Side Panel.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-white/[0.08] rounded-lg">
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  onSetOpenInSameTab(true);
                }}
                className={`btn-tactile inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                  openInSameTab ? 'bg-sky-500/20 text-cyan-200 border border-cyan-400/40' : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                <ArrowLeft className="w-3 h-3" />
                Phone Back (Same Tab)
              </button>
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  onSetOpenInSameTab(false);
                }}
                className={`btn-tactile px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                  !openInSameTab ? 'bg-white/[0.12] text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                New Tab
              </button>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-400 bg-[#0B0F17] border border-white/[0.08] px-2.5 py-1.5 rounded-lg">
              {tools.length} apps
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
          {tools.map((tool) => {
            const tone = getAppBadgeTone(tool.id, tool.name);
            return (
              <a
                key={tool.id}
                href={tool.url}
                {...linkAttrs}
                onClick={triggerTactileRipple}
                className={`btn-tactile group flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0B0F17]/90 border ${tone.ring} hover:bg-white/[0.05] transition-all`}
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${tone.dot} shadow-[0_0_8px_currentColor]`} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-white group-hover:text-sky-200 truncate">
                        {tool.name}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">
                      {getHostnameLabel(tool.url)} · {tone.tag}
                    </div>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-slate-500 group-hover:text-sky-300 shrink-0 transition-colors" />
              </a>
            );
          })}
        </div>
      </section>

      <section className={`bg-[#141A26]/90 backdrop-blur-sm border border-white/[0.08] rounded-xl p-5 ${savedFlash ? 'confirm-flash' : ''}`}>
        <div className="mb-4">
          <h2 className="text-base font-semibold text-white">Add or Customize AI Tool Mapping</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Any matching tool name or alias in your pasted script automatically links to its website URL.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label htmlFor="tool-name" className="block text-xs font-medium text-slate-300 mb-1">
              AI Tool Name
            </label>
            <input
              id="tool-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Kling AI"
              className="scenecue-input w-full px-3 py-2 text-sm border border-white/[0.1] rounded-lg bg-[#0B0F17] text-white placeholder:text-slate-500"
            />
          </div>

          <div className="md:col-span-4">
            <label htmlFor="tool-url" className="block text-xs font-medium text-slate-300 mb-1">
              Website URL
            </label>
            <input
              id="tool-url"
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://app.klingai.com/global/"
              className="scenecue-input w-full px-3 py-2 text-sm font-mono border border-white/[0.1] rounded-lg bg-[#0B0F17] text-white placeholder:text-slate-500"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="tool-aliases" className="block text-xs font-medium text-slate-300 mb-1">
              Aliases (comma-separated)
            </label>
            <input
              id="tool-aliases"
              type="text"
              value={aliases}
              onChange={(e) => setAliases(e.target.value)}
              placeholder="kling, kling video"
              className="scenecue-input w-full px-3 py-2 text-sm border border-white/[0.1] rounded-lg bg-[#0B0F17] text-white placeholder:text-slate-500"
            />
          </div>

          <div className="md:col-span-2 flex items-center gap-2">
            <button
              type="submit"
              disabled={saving}
              onClick={triggerTactileRipple}
              className="btn-tactile w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-semibold text-slate-950 bg-sky-400 rounded-lg hover:bg-sky-300 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              {editingId ? 'Update' : 'Save Tool'}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={(e) => {
                  triggerTactileRipple(e);
                  cancelEdit();
                }}
                className="btn-tactile px-3 py-2 text-xs font-medium text-slate-300 border border-white/[0.1] rounded-lg hover:bg-white/[0.06] whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        {error && (
          <p className="mt-2.5 text-xs font-medium text-red-400" role="alert">
            {error}
          </p>
        )}
      </section>

      <section className="bg-[#141A26]/90 backdrop-blur-sm border border-white/[0.08] rounded-xl overflow-hidden">
        <div className="px-3.5 sm:px-5 py-3.5 sm:py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-white">Configured Tool Directory</h2>
            <p className="text-xs text-slate-400 mt-0.5 tabular-nums">{tools.length} active mappings</p>
          </div>
        </div>

        {/* Mobile Tool Cards (< md) */}
        <div className="md:hidden divide-y divide-white/[0.06]">
          {tools.map((tool) => (
            <div key={`m-${tool.id}`} className="p-3.5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{tool.name}</div>
                  <a
                    href={tool.url}
                    {...linkAttrs}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-sky-400 hover:underline break-all mt-0.5"
                  >
                    {getHostnameLabel(tool.url)}
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <a
                    href={tool.url}
                    {...linkAttrs}
                    onClick={triggerTactileRipple}
                    className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-200 bg-sky-500/15 border border-sky-400/25 rounded-lg"
                  >
                    Open
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    onClick={(e) => {
                      triggerTactileRipple(e);
                      startEdit(tool);
                    }}
                    aria-label={`Edit ${tool.name}`}
                    className="btn-tactile p-1.5 text-slate-200 bg-white/[0.05] border border-white/[0.1] rounded-lg"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      triggerTactileRipple(e);
                      onDeleteTool(tool.id);
                    }}
                    aria-label={`Delete ${tool.name}`}
                    className="btn-tactile p-1.5 text-red-400 bg-white/[0.05] border border-white/[0.1] rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {tool.aliases && tool.aliases.length > 0 && (
                <div className="text-[11px] text-slate-400">
                  Aliases: <span className="text-slate-300">{tool.aliases.join(', ')}</span>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Desktop Table (unchanged) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] bg-[#101521] text-xs font-semibold text-slate-400">
                <th className="py-3 px-4 whitespace-nowrap">Tool Name</th>
                <th className="py-3 px-4">Target Website URL</th>
                <th className="py-3 px-4">Script Aliases</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-sm">
              {tools.map((tool) => (
                <tr key={tool.id} className="hover:bg-white/[0.03] transition-colors">
                  <td className="py-3 px-4 font-medium text-white whitespace-nowrap">{tool.name}</td>
                  <td className="py-3 px-4">
                    <a
                      href={tool.url}
                      {...linkAttrs}
                      className="inline-flex items-center gap-1.5 font-mono text-xs text-sky-400 hover:text-sky-300 hover:underline break-all"
                    >
                      {tool.url}
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-400">
                    {tool.aliases && tool.aliases.length > 0 ? tool.aliases.join(', ') : 'None'}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <a
                        href={tool.url}
                        {...linkAttrs}
                        onClick={triggerTactileRipple}
                        className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-sky-200 bg-sky-500/15 border border-sky-400/25 rounded-lg hover:bg-sky-500/25"
                      >
                        Open
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          startEdit(tool);
                        }}
                        className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] border border-white/[0.1] rounded-lg hover:bg-white/[0.1]"
                      >
                        <Pencil className="w-3 h-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          triggerTactileRipple(e);
                          onDeleteTool(tool.id);
                        }}
                        className="btn-tactile inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-400 bg-white/[0.05] border border-white/[0.1] rounded-lg hover:bg-red-500/15"
                      >
                        <Trash2 className="w-3 h-3" />
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
