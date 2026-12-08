const STORAGE_OPEN_MODE_KEY = 'scenecue_open_in_same_tab';

export function isRunningInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function readInitialOpenInSameTab(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const stored = window.localStorage.getItem(STORAGE_OPEN_MODE_KEY);
    if (stored === 'true') return true;
    if (stored === 'false') return false;
    const isNarrow = window.innerWidth < 1024;
    const isTouch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    return isNarrow || isTouch;
  } catch {
    return false;
  }
}

export function saveOpenInSameTab(value: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_OPEN_MODE_KEY, String(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function getExternalLinkAttrs(openInSameTab: boolean): { target?: string; rel?: string } {
  // Inside embedded preview iframes, target="_top" and same-frame third-party URLs are blocked
  // by sandbox / X-Frame-Options policies. Opening in _blank guarantees links always launch reliably.
  if (isRunningInIframe() || !openInSameTab) {
    return { target: '_blank', rel: 'noopener noreferrer' };
  }
  return {};
}
