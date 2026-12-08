export function triggerTactileRipple(event: React.MouseEvent<HTMLElement>) {
  const target = event.currentTarget;
  if (!target) return;

  if (
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }

  const rect = target.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height) * 1.4;
  const x = event.clientX ? event.clientX - rect.left - size / 2 : rect.width / 2 - size / 2;
  const y = event.clientY ? event.clientY - rect.top - size / 2 : rect.height / 2 - size / 2;

  const span = document.createElement('span');
  span.className = 'tactile-ripple';
  span.style.width = `${size}px`;
  span.style.height = `${size}px`;
  span.style.left = `${x}px`;
  span.style.top = `${y}px`;

  target.appendChild(span);
  window.setTimeout(() => {
    span.remove();
  }, 520);
}
