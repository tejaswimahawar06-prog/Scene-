import { useId } from 'react';

interface SceneCueLogoProps {
  className?: string;
}

export function SceneCueLogo({ className = 'w-9 h-9' }: SceneCueLogoProps) {
  const rawId = useId().replace(/:/g, '');
  const frameBgId = `sc-bg-${rawId}`;
  const frameStrokeId = `sc-stroke-${rawId}`;
  const topRibbonId = `sc-top-${rawId}`;
  const bottomRibbonId = `sc-bot-${rawId}`;
  const leftFoldId = `sc-lfold-${rawId}`;
  const lowerWingId = `sc-lwing-${rawId}`;
  const topUndersideId = `sc-tunder-${rawId}`;
  const botUndersideId = `sc-bunder-${rawId}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`${className} shrink-0 drop-shadow-[0_4px_14px_rgba(56,189,248,0.18)]`}
    >
      <defs>
        {/* Obsidian-glass squircle container matching SceneCue surfaces */}
        <linearGradient id={frameBgId} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#162033" />
          <stop offset="55%" stopColor="#0E1422" />
          <stop offset="100%" stopColor="#090D16" />
        </linearGradient>

        <linearGradient id={frameStrokeId} x1="10" y1="4" x2="54" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#7DD3FC" stopOpacity="0.34" />
          <stop offset="45%" stopColor="#818CF8" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.06" />
        </linearGradient>

        {/* Top S-ribbon arch: luminous sky-blue into electric cobalt & periwinkle */}
        <linearGradient id={topRibbonId} x1="14" y1="22" x2="50" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="52%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#7C7CF8" />
        </linearGradient>

        {/* Bottom wrapping ribbon: deep electric blue into studio violet */}
        <linearGradient id={bottomRibbonId} x1="20" y1="48" x2="50" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2563EB" />
          <stop offset="52%" stopColor="#5B5CF0" />
          <stop offset="100%" stopColor="#8B5CF6" />
        </linearGradient>

        {/* Left shaded ribbon fold (forms left vertical edge of Play triangle) */}
        <linearGradient id={leftFoldId} x1="14" y1="31" x2="29" y2="23" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D4ED8" />
          <stop offset="70%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>

        {/* Lower-left wing */}
        <linearGradient id={lowerWingId} x1="14" y1="35" x2="36" y2="49" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="58%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#4338CA" />
        </linearGradient>

        {/* Top-right inner underside fold */}
        <linearGradient id={topUndersideId} x1="28" y1="22" x2="50" y2="33" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E3A8A" />
          <stop offset="65%" stopColor="#312E81" />
          <stop offset="100%" stopColor="#1E1B4B" />
        </linearGradient>

        {/* Bottom-right inner underside fold */}
        <linearGradient id={botUndersideId} x1="29" y1="41" x2="45" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2E2A78" />
          <stop offset="60%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#3730A3" />
        </linearGradient>
      </defs>

      {/* Seamless dark obsidian-glass tile */}
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${frameBgId})`} />
      <rect x="2.5" y="2.5" width="59" height="59" rx="15.5" stroke={`url(#${frameStrokeId})`} strokeWidth="1" />

      {/* Subtle ambient cool studio glow behind the hexagon */}
      <circle cx="32" cy="32" r="17" fill="#38BDF8" fillOpacity="0.06" />

      {/* 1. Upper-left inner fold (creates vertical left edge of negative-space Play triangle) */}
      <path
        d="M14.2 24.0 L14.2 28.4 C14.2 30.0 14.9 31.0 16.3 31.8 L26.6 37.8 C27.4 38.2 28.0 37.8 28.0 36.9 L28.0 22.0 L17.6 22.0 Z"
        fill={`url(#${leftFoldId})`}
      />

      {/* 2. Upper-right inner underside fold (creates top-right edge of Play triangle) */}
      <path
        d="M28.0 22.0 L45.2 32.0 C46.9 33.0 48.4 32.8 49.5 31.8 L50.2 31.0 L50.2 25.4 L32.2 18.6 Z"
        fill={`url(#${topUndersideId})`}
      />

      {/* 3. Lower-right inner underside fold (creates bottom-right edge of Play triangle) */}
      <path
        d="M30.0 40.4 C29.3 40.8 29.3 41.4 30.0 41.8 L36.6 45.6 L45.8 36.6 L42.4 34.4 C41.6 33.9 40.7 34.0 39.8 34.5 Z"
        fill={`url(#${botUndersideId})`}
      />

      {/* 4. Lower-left wing below the clean diagonal gap */}
      <path
        d="M16.1 34.4 C14.9 33.7 14.2 34.3 14.2 35.7 L14.2 41.8 C14.2 43.9 15.1 45.3 16.9 46.3 L27.4 52.4 L37.6 46.4 Z"
        fill={`url(#${lowerWingId})`}
      />

      {/* 5. Top outer S-ribbon arch */}
      <path
        d="M14.2 29.0 C15.6 25.3 21.8 22.0 28.0 22.0 C35.3 22.0 44.2 26.4 50.2 30.6 L50.2 23.6 C50.2 21.5 49.3 20.1 47.5 19.1 L34.7 11.7 C33.0 10.7 31.0 10.7 29.3 11.7 L16.9 19.1 C15.1 20.1 14.2 21.5 14.2 23.6 Z"
        fill={`url(#${topRibbonId})`}
      />

      {/* 6. Bottom-right wrapping S-ribbon */}
      <path
        d="M22.2 49.4 L29.3 53.5 C31.0 54.5 33.0 54.5 34.7 53.5 L47.5 46.1 C49.3 45.1 50.2 43.7 50.2 41.6 L50.2 39.0 C50.2 37.9 49.6 37.1 48.6 36.5 L42.8 33.1 C41.4 32.3 40.0 32.6 39.1 33.2 C42.1 32.7 43.8 34.9 42.0 37.8 C38.8 42.9 29.9 48.5 22.2 49.4 Z"
        fill={`url(#${bottomRibbonId})`}
      />

      {/* Crisp top specular highlight edge for refined glass finish */}
      <path
        d="M14.9 23.4 C14.9 21.7 15.6 20.6 17.2 19.7 L29.5 12.5 C31.1 11.6 32.9 11.6 34.5 12.5 L47.2 19.7 C48.7 20.6 49.5 21.7 49.5 23.4"
        stroke="#E0F2FE"
        strokeOpacity="0.28"
        strokeWidth="0.85"
        strokeLinecap="round"
      />
    </svg>
  );
}
