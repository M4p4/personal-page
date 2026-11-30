'use client';

import { useEffect, useRef } from 'react';

// ── Tuning ────────────────────────────────────────────────────────────────
const STAR_LAYERS = [
  { count: 40, speed: 6, size: 0.7, twinkle: 0.4 },
  { count: 26, speed: 14, size: 1.1, twinkle: 0.7 },
  { count: 12, speed: 26, size: 1.7, twinkle: 1.0 },
];
const ASTEROID_MIN_COUNT = 2;
const ASTEROID_MAX_COUNT = 5;
const ASTEROID_PX_PER_ROCK = 220; // one rock per this many px of width
const ASTEROID_MIN_SPEED = 18;
const ASTEROID_MAX_SPEED = 46;
const ASTEROID_MIN_R = 4;
const ASTEROID_MAX_R = 9;
const SHIP_X_RATIO = 0.26; // horizontal position of the capsule
const SHIP_Y_OFFSET = -6; // px above the vertical centre
const SHIP_BOB_AMP = 5; // px the capsule bobs up/down
const SHIP_BOB_SPEED = 1.2;
const SHIP_SWAY = 0.07; // radians the capsule rocks back and forth
const SHIP_SCALE = 1.7;
const SHIP_SCALE_NARROW = 1.2; // below NARROW_WIDTH
const NARROW_WIDTH = 520;
const PLANET_RADIUS_RATIO = 2.4; // planet radius relative to scene width
const PLANET_RISE = 26; // px of planet visible at the bottom centre
const TRAIN_COUNT = 14;
const TRAIN_SPACING = 17;
const TRAIN_SPEED = 20;
const TRAIN_SLOPE = 0.035;
const PUFF_MIN_GAP = 0.8; // seconds between thruster puffs
const PUFF_MAX_GAP = 2;
const PUFF_DURATION = 0.16;
const PUFF_PER_SEC = 160;
const MAX_PARTICLES = 90;
const LIGHT_ANGLE = 3.93; // facets facing the upper left are lit

type Theme = 'dark' | 'light';
type RGB = [number, number, number];

interface Palette {
  star: string;
  rockHi: RGB;
  rockLo: RGB;
  rockEdge: string;
  hull: string;
  hullShade: string;
  edge: string;
  dark: string;
  accent: string;
  window: string;
  ice: string;
  smoke: string;
  planet: string;
  cell: string;
}

const palette = (theme: Theme): Palette =>
  theme === 'dark'
    ? {
        star: '255, 255, 255',
        rockHi: [120, 120, 130],
        rockLo: [36, 36, 40],
        rockEdge: '#52525b', // zinc-600
        hull: '#f4f4f5', // zinc-100
        hullShade: 'rgba(24, 24, 27, 0.24)',
        edge: '#a1a1aa', // zinc-400
        dark: '#52525b', // zinc-600
        accent: '#fb923c', // orange-400
        window: '#7dd3fc', // sky-300
        ice: '186, 230, 253', // sky-200
        smoke: '212, 212, 216', // zinc-300
        planet: '#172230',
        cell: '#1e3a5f',
      }
    : {
        star: '113, 113, 122', // zinc-500
        rockHi: [232, 232, 236],
        rockLo: [150, 150, 160],
        rockEdge: '#a1a1aa', // zinc-400
        hull: '#ffffff',
        hullShade: 'rgba(24, 24, 27, 0.13)',
        edge: '#52525b', // zinc-600
        dark: '#27272a', // zinc-800
        accent: '#ea580c', // orange-600
        window: '#0ea5e9', // sky-500
        ice: '14, 165, 233', // sky-500
        smoke: '161, 161, 170', // zinc-400
        planet: '#e0f2fe', // sky-100
        cell: '#1e40af', // blue-800
      };

interface Star {
  x: number;
  y: number;
  r: number;
  speed: number;
  phase: number;
  twinkle: number;
}

interface Asteroid {
  x: number;
  y: number;
  r: number;
  speed: number;
  rot: number;
  spin: number;
  hub: number; // angle of the off-centre point the facets meet at
  verts: number[]; // jagged radius multipliers
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
}

const TAU = Math.PI * 2;
const rand = (min: number, max: number) => min + Math.random() * (max - min);
const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));
const mix = (a: RGB, b: RGB, k: number) =>
  `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(', ')})`;

const makeAsteroidVerts = () => {
  const n = Math.floor(rand(7, 11));
  return Array.from({ length: n }, () => rand(0.62, 1.0));
};

const SpaceScene = () => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;

    let w = 0;
    let h = 0;
    let dpr = 1;
    let shipScale = SHIP_SCALE;

    let theme: Theme = document.documentElement.classList.contains('dark')
      ? 'dark'
      : 'light';
    let colors = palette(theme);

    let stars: Star[] = [];
    let asteroids: Asteroid[] = [];
    const particles: Particle[] = [];

    let trainX = 0;
    let puffIn = 0.6; // seconds until the next thruster puff
    let puffLeft = 0; // seconds left in the current puff
    let puffSide = 1; // which side of the capsule fires

    const seedAsteroid = (a: Asteroid, fromRight: boolean) => {
      a.r = rand(ASTEROID_MIN_R, ASTEROID_MAX_R);
      a.x = fromRight ? w + a.r + rand(0, w * 0.6) : rand(0, w);
      a.y = rand(a.r, h - a.r);
      a.speed = rand(ASTEROID_MIN_SPEED, ASTEROID_MAX_SPEED) * (a.r / 14);
      a.rot = rand(0, TAU);
      a.spin = rand(-0.6, 0.6);
      a.hub = rand(0, TAU);
      a.verts = makeAsteroidVerts();
    };

    const build = () => {
      stars = [];
      for (const layer of STAR_LAYERS) {
        for (let i = 0; i < layer.count; i++) {
          stars.push({
            x: rand(0, w),
            y: rand(0, h),
            r: layer.size * rand(0.6, 1.2),
            speed: layer.speed,
            phase: rand(0, TAU),
            twinkle: layer.twinkle,
          });
        }
      }
      asteroids = [];
      const count = Math.round(
        clamp(w / ASTEROID_PX_PER_ROCK, ASTEROID_MIN_COUNT, ASTEROID_MAX_COUNT),
      );
      for (let i = 0; i < count; i++) {
        const a = {} as Asteroid;
        seedAsteroid(a, false);
        asteroids.push(a);
      }
      particles.length = 0;
      trainX = w * 0.55;
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = wrap.clientWidth;
      h = wrap.clientHeight;
      shipScale = w < NARROW_WIDTH ? SHIP_SCALE_NARROW : SHIP_SCALE;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      build();
    };

    // ── Drawing ───────────────────────────────────────────────────────────
    const drawStars = (t: number) => {
      for (const s of stars) {
        const tw = 0.55 + 0.45 * Math.sin(t * 2 + s.phase) * s.twinkle;
        ctx.fillStyle = `rgba(${colors.star}, ${Math.max(0.1, tw)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, TAU);
        ctx.fill();
      }
    };

    // the curved edge of a planet along the bottom of the footer
    const drawPlanet = () => {
      const radius = w * PLANET_RADIUS_RATIO;
      const cy = h + radius - PLANET_RISE;
      ctx.beginPath();
      ctx.arc(w / 2, cy, radius, 0, TAU);
      ctx.fillStyle = colors.planet;
      ctx.fill();
      ctx.strokeStyle = `rgba(${colors.ice}, 0.7)`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // thin atmosphere haze
      ctx.beginPath();
      ctx.arc(w / 2, cy, radius + 4, 0, TAU);
      ctx.strokeStyle = `rgba(${colors.ice}, 0.16)`;
      ctx.lineWidth = 6;
      ctx.stroke();
    };

    // a row of small satellites crossing the sky, glinting in turn
    const drawTrain = (t: number) => {
      for (let i = 0; i < TRAIN_COUNT; i++) {
        const x = trainX + i * TRAIN_SPACING;
        if (x < -8 || x > w + 8) continue;
        const y = h * 0.2 + (x - w / 2) * TRAIN_SLOPE;
        const glint = 0.45 + 0.55 * Math.abs(Math.sin(t * 1.8 + i * 0.7));
        ctx.strokeStyle = `rgba(${colors.ice}, ${glint})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x - 5, y + 1.5);
        ctx.lineTo(x + 5, y - 1.5);
        ctx.stroke();
        ctx.fillStyle = `rgba(${colors.star}, ${glint})`;
        ctx.fillRect(x - 1.3, y - 1.3, 2.6, 2.6);
      }
    };

    // low-poly rock: flat-shaded facets lit from the upper left
    const drawAsteroid = (a: Asteroid) => {
      const n = a.verts.length;
      const hx = a.r * 0.18 * Math.cos(a.hub);
      const hy = a.r * 0.18 * Math.sin(a.hub);
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(a.rot);
      ctx.lineJoin = 'round';
      ctx.lineWidth = 0.7;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * TAU;
        const a1 = ((i + 1) / n) * TAU;
        const r0 = a.verts[i] * a.r;
        const r1 = a.verts[(i + 1) % n] * a.r;
        const lit = clamp(
          0.5 +
            0.5 * Math.cos(a.rot + (a0 + a1) / 2 - LIGHT_ANGLE) +
            (a.verts[i] - 0.8) * 0.5,
          0,
          1,
        );
        const shade = mix(colors.rockLo, colors.rockHi, lit);
        ctx.fillStyle = shade;
        ctx.strokeStyle = shade;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.lineTo(Math.cos(a0) * r0, Math.sin(a0) * r0);
        ctx.lineTo(Math.cos(a1) * r1, Math.sin(a1) * r1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const ang = (i / n) * TAU;
        const rr = a.r * a.verts[i];
        if (i === 0) ctx.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
        else ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
      }
      ctx.closePath();
      ctx.strokeStyle = colors.rockEdge;
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.restore();
    };

    // crew capsule with trunk, nose pointing right
    const drawShip = (cx: number, cy: number, tilt: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(tilt);
      ctx.scale(shipScale, shipScale);

      // trunk
      ctx.fillStyle = colors.hull;
      ctx.fillRect(-24, -9.5, 18, 19);
      ctx.fillStyle = colors.hullShade;
      ctx.fillRect(-24, 2.4, 18, 7.1);
      ctx.strokeStyle = colors.edge;
      ctx.lineWidth = 0.6;
      ctx.strokeRect(-24, -9.5, 18, 19);

      // solar cells on the upper half of the trunk
      ctx.fillStyle = colors.cell;
      ctx.fillRect(-23.4, -9, 16.8, 8.4);
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 0.4;
      for (let x = -19; x < -7; x += 4.2) {
        ctx.beginPath();
        ctx.moveTo(x, -9);
        ctx.lineTo(x, -0.6);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // trunk fins
      ctx.fillStyle = colors.dark;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-24, side * 9.5);
        ctx.lineTo(-17, side * 9.5);
        ctx.lineTo(-25, side * 14.5);
        ctx.closePath();
        ctx.fill();
      }

      // capsule body
      ctx.beginPath();
      ctx.moveTo(-6, -9.5);
      ctx.lineTo(10, -5.2);
      ctx.quadraticCurveTo(15.5, -4, 15.5, 0);
      ctx.quadraticCurveTo(15.5, 4, 10, 5.2);
      ctx.lineTo(-6, 9.5);
      ctx.closePath();
      ctx.fillStyle = colors.hull;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.fillStyle = colors.hullShade;
      ctx.fillRect(-6, 2.5, 22, 8);
      ctx.restore();
      ctx.strokeStyle = colors.edge;
      ctx.lineWidth = 0.6;
      ctx.stroke();

      // heat shield
      ctx.strokeStyle = colors.dark;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-6, -9.5);
      ctx.lineTo(-6, 9.5);
      ctx.stroke();

      // windows
      ctx.fillStyle = colors.window;
      ctx.fillRect(0, -5.4, 3.4, 2.6);
      ctx.fillRect(5.6, -4.2, 2.6, 2.2);

      // thruster pods
      ctx.fillStyle = colors.dark;
      ctx.beginPath();
      ctx.arc(2, -7.2, 1, 0, TAU);
      ctx.arc(2, 7.2, 1, 0, TAU);
      ctx.fill();

      // hull decal: 1337 :)
      ctx.fillStyle = colors.accent;
      ctx.font = 'bold 4.6px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('1337', -15, 5);

      ctx.restore();
    };

    // short cold-gas burst from one of the thruster pods
    const emitPuff = (x: number, y: number, side: number, dt: number) => {
      const n = PUFF_PER_SEC * dt;
      const count = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        if (particles.length >= MAX_PARTICLES) break;
        const maxLife = rand(0.25, 0.5);
        particles.push({
          x,
          y,
          vx: rand(-16, 16),
          vy: side * rand(40, 95),
          life: maxLife,
          maxLife,
          size: 1.2,
        });
      }
    };

    const drawParticles = () => {
      for (const p of particles) {
        const f = p.life / p.maxLife; // 1 → 0
        ctx.fillStyle = `rgba(${colors.smoke}, ${f * 0.55})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, TAU);
        ctx.fill();
      }
    };

    // ── Loop ────────────────────────────────────────────────────────────
    let raf = 0;
    let last = performance.now();
    let running = true;

    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const t = now / 1000;

      ctx.clearRect(0, 0, w, h);
      drawStars(t);
      for (const s of stars) {
        s.x -= s.speed * dt;
        if (s.x < -2) {
          s.x = w + 2;
          s.y = rand(0, h);
        }
      }

      drawPlanet();

      trainX -= TRAIN_SPEED * dt;
      if (trainX + TRAIN_COUNT * TRAIN_SPACING < -12) {
        trainX = w + rand(60, 360);
      }
      drawTrain(t);

      for (const a of asteroids) {
        a.x -= a.speed * dt;
        a.rot += a.spin * dt;
        if (a.x + a.r < -4) seedAsteroid(a, true);
        drawAsteroid(a);
      }

      const shipX = w * SHIP_X_RATIO;
      const shipY =
        h / 2 + SHIP_Y_OFFSET + Math.sin(t * SHIP_BOB_SPEED) * SHIP_BOB_AMP;
      const tilt = Math.sin(t * 0.7) * SHIP_SWAY;

      puffIn -= dt;
      if (puffIn <= 0) {
        puffIn = rand(PUFF_MIN_GAP, PUFF_MAX_GAP);
        puffLeft = PUFF_DURATION;
        puffSide = Math.random() < 0.5 ? -1 : 1;
      }
      if (puffLeft > 0) {
        puffLeft -= dt;
        emitPuff(
          shipX + 2 * shipScale,
          shipY + puffSide * 8 * shipScale,
          puffSide,
          dt,
        );
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.size += 7 * dt;
      }
      drawParticles();
      drawShip(shipX, shipY, tilt);

      if (running) raf = requestAnimationFrame(frame);
    };

    const renderStatic = () => {
      ctx.clearRect(0, 0, w, h);
      drawStars(0);
      drawPlanet();
      drawTrain(0);
      for (const a of asteroids) drawAsteroid(a);
      drawShip(w * SHIP_X_RATIO, h / 2 + SHIP_Y_OFFSET, 0);
    };

    // ── Observers ─────────────────────────────────────────────────────────
    const resizeObserver = new ResizeObserver(() => {
      resize();
      if (reduceMotion) renderStatic();
    });
    resizeObserver.observe(wrap);

    const themeObserver = new MutationObserver(() => {
      const next: Theme = document.documentElement.classList.contains('dark')
        ? 'dark'
        : 'light';
      if (next !== theme) {
        theme = next;
        colors = palette(theme);
        if (reduceMotion) renderStatic();
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    resize();

    let visObserver: IntersectionObserver | null = null;
    if (reduceMotion) {
      renderStatic();
    } else {
      visObserver = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting && !running) {
            running = true;
            last = performance.now();
            raf = requestAnimationFrame(frame);
          } else if (!entry.isIntersecting && running) {
            running = false;
            cancelAnimationFrame(raf);
          }
        },
        { threshold: 0 },
      );
      visObserver.observe(wrap);
      raf = requestAnimationFrame(frame);
    }

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      visObserver?.disconnect();
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      aria-hidden="true"
      className="relative h-36 w-full overflow-hidden md:h-44"
    >
      <canvas ref={canvasRef} className="absolute inset-0" />
    </div>
  );
};

export default SpaceScene;
