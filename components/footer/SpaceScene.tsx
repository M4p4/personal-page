'use client';

import { useEffect, useRef } from 'react';

// ── Tuning ────────────────────────────────────────────────────────────────
const STAR_LAYERS = [
  { count: 40, speed: 6, size: 0.7, twinkle: 0.4 },
  { count: 26, speed: 14, size: 1.1, twinkle: 0.7 },
  { count: 12, speed: 26, size: 1.7, twinkle: 1.0 },
];
const ASTEROID_MIN_COUNT = 5;
const ASTEROID_MAX_COUNT = 12;
const ASTEROID_PX_PER_ROCK = 90; // one rock per this many px of width
const ASTEROID_MIN_SPEED = 18;
const ASTEROID_MAX_SPEED = 46;
const ASTEROID_MIN_R = 7;
const ASTEROID_MAX_R = 20;
const SHIP_X_RATIO = 0.3; // where the rocket cruises before separation
const SHIP_BOB_AMP = 5; // px the rocket bobs up/down
const SHIP_BOB_SPEED = 1.6;
const SHIP_SCALE = 1.15;
const SHIP_SCALE_NARROW = 0.8; // below NARROW_WIDTH
const NARROW_WIDTH = 520;
const MAX_PARTICLES = 140;
const SPARKS_PER_SEC = 90;
const GAS_PER_SEC = 40;
const TRAIN_COUNT = 14; // satellites in the background train
const TRAIN_SPACING = 17;
const TRAIN_SPEED = 20;
const TRAIN_SLOPE = 0.035;

// Flight timeline, in seconds from the start of each loop
const LOOP = 14;
const T_ARRIVE = 2; // rocket has flown in from the left
const T_MECO = 5; // main engine cutoff
const T_SEPARATE = 5.4; // booster lets go
const T_IGNITE = 6.2; // second stage lights
const T_FAIRING = 8; // fairing halves peel off
const STATIC_TIME = 3; // moment shown when motion is reduced

type Theme = 'dark' | 'light';

interface Flame {
  core: string;
  mid: string;
  edge: string;
}

interface Palette {
  additive: boolean; // glow by adding light (only reads on a dark ground)
  star: string;
  rockLine: string;
  hull: string;
  hullShade: string;
  edge: string;
  dark: string;
  darkEdge: string;
  accent: string;
  window: string;
  gold: string;
  smoke: string;
  ice: string;
  kerosene: Flame;
  vacuum: Flame;
}

const palette = (theme: Theme): Palette =>
  theme === 'dark'
    ? {
        additive: true,
        star: '255, 255, 255',
        rockLine: '#a1a1aa', // zinc-400
        hull: '#f4f4f5', // zinc-100
        hullShade: 'rgba(24, 24, 27, 0.24)',
        edge: '#a1a1aa', // zinc-400
        dark: '#52525b', // zinc-600
        darkEdge: '#a1a1aa', // zinc-400
        accent: '#fb923c', // orange-400
        window: '#7dd3fc', // sky-300
        gold: '#fbbf24', // amber-400
        smoke: '212, 212, 216', // zinc-300
        ice: '186, 230, 253', // sky-200
        kerosene: {
          core: '255, 255, 255',
          mid: '253, 224, 71', // amber-300
          edge: '249, 115, 22', // orange-500
        },
        vacuum: {
          core: '255, 255, 255',
          mid: '165, 180, 252', // indigo-300
          edge: '96, 165, 250', // blue-400
        },
      }
    : {
        additive: false,
        star: '113, 113, 122', // zinc-500
        rockLine: '#52525b', // zinc-600
        hull: '#ffffff',
        hullShade: 'rgba(24, 24, 27, 0.13)',
        edge: '#52525b', // zinc-600
        dark: '#27272a', // zinc-800
        darkEdge: '#27272a',
        accent: '#ea580c', // orange-600
        window: '#0ea5e9', // sky-500
        gold: '#d97706', // amber-600
        smoke: '161, 161, 170', // zinc-400
        ice: '14, 165, 233', // sky-500
        kerosene: {
          core: '254, 240, 138', // yellow-200
          mid: '251, 146, 60', // orange-400
          edge: '234, 88, 12', // orange-600
        },
        vacuum: {
          core: '224, 231, 255', // indigo-100
          mid: '129, 140, 248', // indigo-400
          edge: '59, 130, 246', // blue-500
        },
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
  verts: number[]; // jagged radius multipliers
}

interface Particle {
  kind: 'spark' | 'gas';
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
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const easeOut = (k: number) => 1 - Math.pow(1 - clamp01(k), 3);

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

    const seedAsteroid = (a: Asteroid, fromRight: boolean) => {
      a.r = rand(ASTEROID_MIN_R, ASTEROID_MAX_R);
      a.x = fromRight ? w + a.r + rand(0, w * 0.6) : rand(0, w);
      a.y = rand(a.r, h - a.r);
      a.speed = rand(ASTEROID_MIN_SPEED, ASTEROID_MAX_SPEED) * (a.r / 14);
      a.rot = rand(0, TAU);
      a.spin = rand(-0.6, 0.6);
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
        Math.max(
          ASTEROID_MIN_COUNT,
          Math.min(ASTEROID_MAX_COUNT, w / ASTEROID_PX_PER_ROCK),
        ),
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

    const glowOn = () => {
      ctx.globalCompositeOperation = colors.additive
        ? 'lighter'
        : 'source-over';
    };
    const glowOff = () => {
      ctx.globalCompositeOperation = 'source-over';
    };

    // ── Background ────────────────────────────────────────────────────────
    const drawStars = (t: number) => {
      for (const s of stars) {
        const tw = 0.55 + 0.45 * Math.sin(t * 2 + s.phase) * s.twinkle;
        ctx.fillStyle = `rgba(${colors.star}, ${Math.max(0.1, tw)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, TAU);
        ctx.fill();
      }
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

    // outline-only rock with one crack line
    const drawAsteroid = (a: Asteroid) => {
      const n = a.verts.length;
      const vert = (i: number, k: number): [number, number] => {
        const ang = (i / n) * TAU;
        const rr = a.r * a.verts[i] * k;
        return [Math.cos(ang) * rr, Math.sin(ang) * rr];
      };
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate(a.rot);
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const [px, py] = vert(i, 1);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = colors.rockLine;
      ctx.lineJoin = 'round';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      const [sx, sy] = vert(0, 1);
      const [ex, ey] = vert(Math.floor(n / 2) + 1, 0.45);
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(a.r * 0.1, -a.r * 0.12);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      ctx.restore();
    };

    // ── Flames (rocket frame: nose toward +x, exhaust toward -x) ──────────
    const drawPlume = (
      x: number,
      len: number,
      wid: number,
      t: number,
      flame: Flame,
      alpha: number,
    ) => {
      if (len < 1 || alpha <= 0) return;
      const l = len * (1 + 0.08 * Math.sin(t * 31) + 0.05 * Math.sin(t * 47));
      const layers: [number, string, number][] = [
        [1, flame.edge, 0.55],
        [0.72, flame.mid, 0.8],
        [0.42, flame.core, 0.95],
      ];
      for (const [k, color, a] of layers) {
        const g = ctx.createLinearGradient(x, 0, x - l * k, 0);
        g.addColorStop(0, `rgba(${color}, ${a * alpha})`);
        g.addColorStop(1, `rgba(${color}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x, (-wid * k) / 2);
        ctx.quadraticCurveTo(x - l * k * 0.35, -wid * k * 0.75, x - l * k, 0);
        ctx.quadraticCurveTo(
          x - l * k * 0.35,
          wid * k * 0.75,
          x,
          (wid * k) / 2,
        );
        ctx.fill();
      }
    };

    const drawShockDiamonds = (
      x: number,
      len: number,
      wid: number,
      t: number,
      flame: Flame,
    ) => {
      for (let i = 1; i <= 4; i++) {
        const rr = wid * (0.36 - i * 0.05) * (1 + 0.15 * Math.sin(t * 40 + i));
        ctx.fillStyle = `rgba(${flame.core}, ${0.75 - i * 0.15})`;
        ctx.beginPath();
        ctx.ellipse(x - len * (0.08 + i * 0.13), 0, rr * 1.5, rr, 0, 0, TAU);
        ctx.fill();
      }
    };

    // ── Rocket parts (origin mid-stack, nose at +x) ───────────────────────
    const drawTube = (x0: number, x1: number, r: number, dark = false) => {
      ctx.fillStyle = dark ? colors.dark : colors.hull;
      ctx.fillRect(x0, -r, x1 - x0, 2 * r);
      if (!dark) {
        ctx.fillStyle = colors.hullShade;
        ctx.fillRect(x0, r * 0.25, x1 - x0, r * 0.75);
      }
      ctx.strokeStyle = dark ? colors.darkEdge : colors.edge;
      ctx.lineWidth = 0.6;
      ctx.strokeRect(x0, -r, x1 - x0, 2 * r);
    };

    // first stage with interstage; fins is 0 (stowed) to 1 (deployed)
    const drawBooster = (fins: number) => {
      // engine nozzles
      ctx.fillStyle = colors.dark;
      for (const y of [-3.2, 0, 3.2]) {
        ctx.beginPath();
        ctx.moveTo(-60, y - 1);
        ctx.lineTo(-63.5, y - 1.7);
        ctx.lineTo(-63.5, y + 1.7);
        ctx.lineTo(-60, y + 1);
        ctx.fill();
      }
      drawTube(-60, 10, 5);
      drawTube(10, 20, 5, true); // interstage
      ctx.fillStyle = colors.dark;
      ctx.fillRect(-60, -5, 3.5, 10); // engine section

      // hull decal: 1337 :)
      ctx.fillStyle = colors.accent;
      ctx.font = 'bold 6px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('1337', -22, 0.4);

      // grid fins
      if (fins > 0) {
        ctx.fillStyle = colors.dark;
        ctx.strokeStyle = colors.darkEdge;
        ctx.lineWidth = 0.5;
        for (const side of [-1, 1]) {
          ctx.fillRect(12, side * 5, 4.5, side * 6.5 * fins);
          ctx.strokeRect(12, side * 5, 4.5, side * 6.5 * fins);
        }
      }

      // folded landing legs
      ctx.strokeStyle = colors.dark;
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.2;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(-50, side * 5.4);
        ctx.lineTo(-27, side * 7);
        ctx.stroke();
      }
    };

    const drawSecondStage = (showNozzle: boolean) => {
      if (showNozzle) {
        ctx.beginPath();
        ctx.moveTo(20, -2);
        ctx.lineTo(11, -4.6);
        ctx.lineTo(11, 4.6);
        ctx.lineTo(20, 2);
        ctx.closePath();
        ctx.fillStyle = colors.dark;
        ctx.fill();
        ctx.strokeStyle = colors.darkEdge;
        ctx.lineWidth = 0.5;
        ctx.stroke();
      }
      drawTube(20, 38, 5);
    };

    const drawPayload = () => {
      ctx.fillStyle = colors.gold;
      ctx.fillRect(39, -3.2, 7, 6.4);
      ctx.fillStyle = colors.window;
      ctx.fillRect(41, -6.4, 3, 3);
      ctx.fillRect(41, 3.4, 3, 3);
    };

    // side is 1 for the upper half, -1 for the lower half
    const drawFairingHalf = (side: number) => {
      ctx.save();
      ctx.scale(1, side);
      ctx.beginPath();
      ctx.moveTo(38, -5);
      ctx.lineTo(41, -7);
      ctx.lineTo(50, -7);
      ctx.quadraticCurveTo(57.5, -6.5, 61, 0);
      ctx.lineTo(38, 0);
      ctx.closePath();
      ctx.fillStyle = colors.hull;
      ctx.fill();
      if (side < 0) {
        ctx.fillStyle = colors.hullShade;
        ctx.fill();
      }
      ctx.strokeStyle = colors.edge;
      ctx.lineWidth = 0.6;
      ctx.stroke();
      ctx.restore();
    };

    // ── Particles ─────────────────────────────────────────────────────────
    const emit = (rate: number, dt: number, make: () => Particle) => {
      const n = rate * dt;
      const count = Math.floor(n) + (Math.random() < n % 1 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        if (particles.length >= MAX_PARTICLES) break;
        particles.push(make());
      }
    };

    const makeSpark = (x: number, y: number): Particle => {
      const maxLife = rand(0.25, 0.6);
      return {
        kind: 'spark',
        x: x + rand(-1, 1),
        y: y + rand(-2.5, 2.5),
        vx: rand(-150, -80),
        vy: rand(-16, 16),
        life: maxLife,
        maxLife,
        size: rand(1.2, 3),
      };
    };

    const makeGas = (x: number, y: number): Particle => {
      const maxLife = rand(0.3, 0.6);
      return {
        kind: 'gas',
        x,
        y: y + rand(-4, 4),
        vx: rand(20, 60),
        vy: rand(-30, 30),
        life: maxLife,
        maxLife,
        size: 1.5,
      };
    };

    const stepParticles = (dt: number) => {
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind === 'gas') p.size += 7 * dt;
      }
    };

    const drawParticles = () => {
      const flame = colors.kerosene;
      for (const p of particles) {
        const f = p.life / p.maxLife; // 1 → 0
        if (p.kind === 'spark') {
          glowOn();
          const color =
            f > 0.66 ? flame.core : f > 0.33 ? flame.mid : flame.edge;
          ctx.fillStyle = `rgba(${color}, ${f})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.4 + f * 0.6), 0, TAU);
        } else {
          glowOff();
          ctx.fillStyle = `rgba(${colors.smoke}, ${f * 0.4})`;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, TAU);
        }
        ctx.fill();
      }
      glowOff();
    };

    // ── Flight ────────────────────────────────────────────────────────────
    // u is seconds into the loop; dt of 0 draws without emitting particles
    const drawFlight = (u: number, t: number, dt: number) => {
      const k = shipScale;
      const cruiseX = w * SHIP_X_RATIO;
      const y = h / 2 + Math.sin(t * SHIP_BOB_SPEED) * SHIP_BOB_AMP;

      // Full stack: fly in, cruise, engine cutoff
      if (u < T_SEPARATE) {
        const x =
          u < T_ARRIVE
            ? lerp(-150 * k, cruiseX, easeOut(u / T_ARRIVE))
            : cruiseX;
        const burn = clamp01((T_MECO - u) / 0.15);
        if (burn > 0 && dt > 0) {
          emit(SPARKS_PER_SEC, dt, () => makeSpark(x - 64 * k, y));
        }
        drawParticles();
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(k, k);
        glowOn();
        drawPlume(-63, 78, 9, t, colors.kerosene, burn);
        if (burn > 0.9) drawShockDiamonds(-63, 78, 9, t, colors.kerosene);
        glowOff();
        drawBooster(0);
        drawSecondStage(false);
        drawFairingHalf(1);
        drawFairingHalf(-1);
        ctx.restore();
        return;
      }

      // After separation
      const sinceSep = u - T_SEPARATE;
      const sinceIgnite = Math.max(0, u - T_IGNITE);
      const sinceFairing = Math.max(0, u - T_FAIRING);
      // acceleration that carries the second stage off the right edge by loop end
      const accel = (2 * (w * 0.8 + 220)) / Math.pow(LOOP - T_IGNITE, 2);
      const stageX =
        cruiseX + sinceSep * 6 + 0.5 * accel * sinceIgnite * sinceIgnite;
      const boosterX = cruiseX - sinceSep * (26 + sinceSep * 5);
      const boosterY = y + sinceSep * 5;

      if (sinceSep < 1.4 && dt > 0) {
        emit(GAS_PER_SEC, dt, () => makeGas(boosterX + 18 * k, boosterY));
      }
      drawParticles();

      // booster drifts back and pitches over
      ctx.save();
      ctx.translate(boosterX, boosterY);
      ctx.scale(k, k);
      ctx.translate(-20, 0);
      ctx.rotate(-sinceSep * 0.33);
      ctx.translate(20, 0);
      drawBooster(clamp01(sinceSep / 1.5));
      ctx.restore();

      // second stage lights its vacuum engine and pulls away
      ctx.save();
      ctx.translate(stageX, y);
      ctx.scale(k, k);
      if (sinceIgnite > 0) {
        const burn = clamp01(sinceIgnite / 0.3);
        glowOn();
        drawPlume(11, 95, 30, t, colors.vacuum, 0.5 * burn);
        drawPlume(11, 40, 8, t, colors.vacuum, burn);
        glowOff();
      }
      drawSecondStage(true);
      if (sinceFairing > 0) drawPayload();
      for (const side of [1, -1]) {
        ctx.save();
        ctx.translate(
          (-0.5 * accel * sinceFairing * sinceFairing - 8 * sinceFairing) / k,
          -side * 14 * sinceFairing,
        );
        ctx.translate(50, -side * 3.5);
        ctx.rotate(-side * 0.7 * sinceFairing);
        ctx.translate(-50, side * 3.5);
        drawFairingHalf(side);
        ctx.restore();
      }
      ctx.restore();
    };

    // ── Loop ────────────────────────────────────────────────────────────
    let raf = 0;
    let last = performance.now();
    let running = true;
    let clock = 0; // advances only while the footer is on screen

    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const t = now / 1000;
      clock += dt;

      ctx.clearRect(0, 0, w, h);
      drawStars(t);
      for (const s of stars) {
        s.x -= s.speed * dt;
        if (s.x < -2) {
          s.x = w + 2;
          s.y = rand(0, h);
        }
      }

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

      stepParticles(dt);
      drawFlight(clock % LOOP, t, dt);

      if (running) raf = requestAnimationFrame(frame);
    };

    const renderStatic = () => {
      ctx.clearRect(0, 0, w, h);
      drawStars(0);
      drawTrain(0);
      for (const a of asteroids) drawAsteroid(a);
      drawFlight(STATIC_TIME, 0, 0);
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
