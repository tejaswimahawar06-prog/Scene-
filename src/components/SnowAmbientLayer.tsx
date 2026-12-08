import { useEffect, useRef } from 'react';

export type AmbientMode = 'snow' | 'dust' | 'grain' | 'off';

interface SnowAmbientLayerProps {
  mode: AmbientMode;
}

interface Particle {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  speedX: number;
  opacity: number;
  swayAmp: number;
  swaySpeed: number;
  phase: number;
  kind: 'dot' | 'crystal' | 'bokeh';
  rotation: number;
  rotSpeed: number;
}

interface IceSparkle {
  x: number;
  y: number;
  size: number;
  phase: number;
  speed: number;
  maxAlpha: number;
}

const TARGET_FPS = 30;
const FRAME_INTERVAL = 1000 / TARGET_FPS;

export function SnowAmbientLayer({ mode }: SnowAmbientLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const grainCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Lightweight tiled organic film grain generator for 'grain' mode
  useEffect(() => {
    const gCanvas = grainCanvasRef.current;
    if (!gCanvas || mode !== 'grain') return;
    const gCtx = gCanvas.getContext('2d');
    if (!gCtx) return;

    const tile = 160;
    gCanvas.width = tile;
    gCanvas.height = tile;
    const imgData = gCtx.createImageData(tile, tile);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const v = 180 + Math.floor(Math.random() * 75);
      data[i] = v;
      data[i + 1] = Math.min(255, v + 8);
      data[i + 2] = Math.min(255, v + 18);
      data[i + 3] = Math.random() > 0.5 ? 22 : 8;
    }
    gCtx.putImageData(imgData, 0, 0);
  }, [mode]);

  // Snowflakes & Floating Dust 30 FPS Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (mode !== 'snow' && mode !== 'dust') {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let rafId = 0;
    let lastFrameTime = 0;
    let paused = document.hidden;

    function resize() {
      if (!canvas || !ctx) return;
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resize();
    window.addEventListener('resize', resize);

    const isSnowMode = mode === 'snow';
    const particleCount = isSnowMode
      ? Math.min(96, Math.max(52, Math.floor((width * height) / 18000)))
      : Math.min(68, Math.max(36, Math.floor((width * height) / 24000)));

    const particles: Particle[] = Array.from({ length: particleCount }, (_, i) => {
      if (isSnowMode) {
        const mod = i % 10;
        const kind: Particle['kind'] = mod === 0 || mod === 5 ? 'crystal' : mod === 2 ? 'bokeh' : 'dot';
        const radius =
          kind === 'crystal'
            ? 3.2 + Math.random() * 2.8
            : kind === 'bokeh'
            ? 4.5 + Math.random() * 6
            : 0.9 + Math.random() * 1.7;
        const opacity =
          kind === 'bokeh'
            ? 0.03 + Math.random() * 0.05
            : kind === 'crystal'
            ? 0.07 + Math.random() * 0.11
            : 0.04 + Math.random() * 0.13;
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          radius,
          speedY: kind === 'bokeh' ? 0.14 + Math.random() * 0.2 : 0.25 + Math.random() * 0.45,
          speedX: 0.06 + Math.random() * 0.18,
          opacity,
          swayAmp: 0.2 + Math.random() * 0.38,
          swaySpeed: 0.012 + Math.random() * 0.016,
          phase: Math.random() * Math.PI * 2,
          kind,
          rotation: Math.random() * Math.PI,
          rotSpeed: (Math.random() - 0.5) * 0.009,
        };
      }

      // Soft Floating Dust mode: slow upward/lateral suspended micro-motes
      const isBokeh = i % 5 === 0;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        radius: isBokeh ? 3.5 + Math.random() * 4.5 : 0.9 + Math.random() * 1.5,
        speedY: -(0.08 + Math.random() * 0.22),
        speedX: (Math.random() - 0.5) * 0.24,
        opacity: isBokeh ? 0.03 + Math.random() * 0.045 : 0.05 + Math.random() * 0.11,
        swayAmp: 0.18 + Math.random() * 0.35,
        swaySpeed: 0.008 + Math.random() * 0.014,
        phase: Math.random() * Math.PI * 2,
        kind: isBokeh ? 'bokeh' : 'dot',
        rotation: 0,
        rotSpeed: 0,
      };
    });

    const sparkles: IceSparkle[] = isSnowMode
      ? Array.from({ length: 20 }, () => ({
          x: Math.random() * width,
          y: Math.random() * height,
          size: 2.2 + Math.random() * 2.8,
          phase: Math.random() * Math.PI * 2,
          speed: 0.022 + Math.random() * 0.03,
          maxAlpha: 0.07 + Math.random() * 0.11,
        }))
      : [];

    let tick = 0;

    function drawBranchedCrystal(x: number, y: number, r: number, rot: number, alpha: number) {
      if (!ctx) return;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.strokeStyle = `rgba(212, 240, 255, ${alpha})`;
      ctx.lineWidth = 0.8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const angle = (i * Math.PI) / 3;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        ctx.moveTo(0, 0);
        ctx.lineTo(cos * r, sin * r);

        const branchBase = r * 0.58;
        const bx = cos * branchBase;
        const by = sin * branchBase;
        const branchLen = r * 0.32;
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(angle - 0.55) * branchLen, by + Math.sin(angle - 0.55) * branchLen);
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(angle + 0.55) * branchLen, by + Math.sin(angle + 0.55) * branchLen);
      }
      ctx.stroke();
      ctx.restore();
    }

    function drawSparkle(s: IceSparkle, t: number) {
      if (!ctx) return;
      const pulse = (Math.sin(t * s.speed + s.phase) + 1) * 0.5;
      const alpha = s.maxAlpha * Math.pow(pulse, 2.2);
      if (alpha < 0.015) return;

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.strokeStyle = `rgba(186, 230, 253, ${alpha})`;
      ctx.lineWidth = 0.75;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-s.size, 0);
      ctx.lineTo(s.size, 0);
      ctx.moveTo(0, -s.size);
      ctx.lineTo(0, s.size);
      ctx.stroke();
      ctx.restore();
    }

    function render(now: number) {
      if (paused) {
        rafId = 0;
        return;
      }

      rafId = window.requestAnimationFrame(render);
      if (now - lastFrameTime < FRAME_INTERVAL) return;
      lastFrameTime = now;

      if (!ctx) return;
      tick += 1;
      ctx.clearRect(0, 0, width, height);

      for (const s of sparkles) {
        drawSparkle(s, tick);
      }

      const gust = isSnowMode ? Math.sin(tick * 0.008) * 0.2 : 0;
      for (const p of particles) {
        p.y += p.speedY;
        p.x += p.speedX + gust + Math.sin(tick * p.swaySpeed + p.phase) * p.swayAmp;
        p.rotation += p.rotSpeed;

        if (p.y > height + 16) {
          p.y = -14;
          p.x = Math.random() * width;
        } else if (p.y < -16) {
          p.y = height + 14;
          p.x = Math.random() * width;
        }
        if (p.x > width + 16) p.x = -14;
        if (p.x < -16) p.x = width + 14;

        if (p.kind === 'crystal') {
          drawBranchedCrystal(p.x, p.y, p.radius, p.rotation, p.opacity);
        } else if (p.kind === 'bokeh') {
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius);
          const colorBase = isSnowMode ? '186, 230, 253' : '165, 243, 252';
          grad.addColorStop(0, `rgba(${colorBase}, ${p.opacity})`);
          grad.addColorStop(0.6, `rgba(${colorBase}, ${p.opacity * 0.4})`);
          grad.addColorStop(1, `rgba(${colorBase}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = isSnowMode
            ? `rgba(224, 242, 254, ${p.opacity})`
            : `rgba(207, 250, 254, ${p.opacity})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    function handleVisibilityChange() {
      paused = document.hidden;
      if (!paused && rafId === 0) {
        lastFrameTime = performance.now();
        rafId = window.requestAnimationFrame(render);
      } else if (paused && rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (!paused) {
      lastFrameTime = performance.now();
      rafId = window.requestAnimationFrame(render);
    }

    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [mode]);

  const isSnow = mode === 'snow';
  const isDust = mode === 'dust';
  const isGrain = mode === 'grain';
  const isOff = mode === 'off';

  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
      {/* Quiet architectural dot grid */}
      <div
        className={`absolute inset-0 ambient-grid transition-opacity duration-700 ${
          isOff ? 'opacity-20' : 'opacity-45'
        }`}
      />

      {/* Cool Northern Lights / Ice Aurora Curtains */}
      <div
        className={`ambient-aurora absolute -top-28 left-[8%] w-[84%] h-72 blur-3xl transition-opacity duration-1000 ${
          isDust ? 'opacity-85' : isSnow ? 'opacity-50' : isGrain ? 'opacity-35' : 'opacity-0'
        }`}
        style={{
          background:
            'linear-gradient(105deg, transparent 10%, rgba(56, 189, 248, 0.08) 30%, rgba(20, 184, 166, 0.1) 52%, rgba(99, 102, 241, 0.06) 75%, transparent 92%)',
        }}
      />

      {/* Cool Drifting Background Auras */}
      <div
        className={`ambient-glow-a absolute -top-40 -left-24 w-[720px] h-[720px] rounded-full blur-3xl transition-opacity duration-1000 ${
          isDust ? 'opacity-90' : isSnow ? 'opacity-45' : isGrain ? 'opacity-30' : 'opacity-0'
        }`}
      />
      <div
        className={`ambient-glow-b absolute -bottom-48 right-0 w-[680px] h-[680px] rounded-full blur-3xl transition-opacity duration-1000 ${
          isDust ? 'opacity-90' : isSnow ? 'opacity-45' : isGrain ? 'opacity-30' : 'opacity-0'
        }`}
      />

      {/* Distant Snow-Capped Alpine Horizon Silhouette */}
      <svg
        viewBox="0 0 1440 160"
        preserveAspectRatio="none"
        className={`absolute bottom-0 left-0 w-full h-28 sm:h-36 transition-opacity duration-700 ${
          isOff ? 'opacity-0' : isSnow ? 'opacity-70' : 'opacity-40'
        }`}
      >
        <defs>
          <linearGradient id="alpineRidgeFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgba(30, 58, 95, 0.28)" />
            <stop offset="100%" stopColor="rgba(11, 15, 23, 0.05)" />
          </linearGradient>
          <linearGradient id="alpineSnowRim" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="rgba(186, 230, 253, 0.04)" />
            <stop offset="50%" stopColor="rgba(224, 242, 254, 0.16)" />
            <stop offset="100%" stopColor="rgba(186, 230, 253, 0.04)" />
          </linearGradient>
        </defs>
        <path
          d="M0 160 L0 112 L130 74 L245 104 L390 48 L520 96 L675 36 L825 92 L970 54 L1115 98 L1265 44 L1440 88 L1440 160 Z"
          fill="url(#alpineRidgeFill)"
        />
        <path
          d="M0 112 L130 74 L245 104 L390 48 L520 96 L675 36 L825 92 L970 54 L1115 98 L1265 44 L1440 88"
          fill="none"
          stroke="url(#alpineSnowRim)"
          strokeWidth="1.2"
        />
      </svg>

      {/* Delicate Corner Frost Crystal Filigree */}
      <svg
        viewBox="0 0 180 180"
        className={`absolute top-12 right-2 w-36 h-36 transition-opacity duration-700 ${
          isSnow ? 'opacity-20' : 'opacity-0'
        }`}
      >
        <g stroke="#bae6fd" strokeWidth="1" fill="none" strokeLinecap="round">
          <path d="M168 12 L112 68 M148 16 L132 32 M162 34 L144 52 M124 56 L104 56 M124 56 L124 76" />
          <path d="M138 14 L120 44 M166 52 L136 68 M150 24 L158 14 M156 42 L170 40" />
          <circle cx="112" cy="68" r="1.5" fill="#e0f2fe" />
          <circle cx="136" cy="68" r="1.2" fill="#e0f2fe" />
        </g>
      </svg>

      {/* Faint icy frost vignette around viewport edges */}
      <div
        className={`absolute inset-0 transition-opacity duration-700 ${
          isSnow ? 'opacity-100' : isDust ? 'opacity-45' : 'opacity-0'
        }`}
        style={{
          background:
            'radial-gradient(ellipse at center, transparent 56%, rgba(186, 230, 253, 0.045) 85%, rgba(125, 211, 252, 0.09) 100%)',
          boxShadow: 'inset 0 0 90px rgba(147, 197, 253, 0.075)',
        }}
      />

      {/* Lightweight Organic Film Grain Overlay */}
      <div
        className={`fixed -inset-4 pointer-events-none z-0 transition-opacity duration-700 ${
          isGrain ? 'opacity-40' : 'opacity-0'
        }`}
      >
        <canvas
          ref={grainCanvasRef}
          className={`w-full h-full opacity-100 ${isGrain ? 'ambient-grain' : ''}`}
          style={{ imageRendering: 'pixelated' }}
        />
      </div>

      {/* 30 FPS Fixed Canvas for Snow & Soft Floating Dust */}
      <canvas
        ref={canvasRef}
        className={`fixed inset-0 w-full h-full pointer-events-none z-0 transition-opacity duration-700 ${
          isSnow || isDust ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
