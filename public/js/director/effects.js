// Procedural visual effects and overlays, all drawn on the program canvas.
// No image assets: everything (petals, toran, rangoli, diyas…) is drawn in code
// so it stays crisp at any resolution.
const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

export const MARIGOLD = ['#ff9f1c', '#ffb703', '#fb8500', '#ffd166', '#f77f00'];
const ROSE = ['#e63946', '#d00000', '#ff4d6d'];
const FESTIVE = ['#ff006e', '#ffbe0b', '#3a86ff', '#8338ec', '#06d6a0', '#fb5607', '#ffffff'];

// ---------------------------------------------------------------- particles
function system({ duration, rate, create, update, draw, burst = 0, composite = 'source-over' }) {
  return { t: 0, duration, rate, create, update, draw, burst, composite, ps: [], acc: 0, started: false };
}

export class ParticleField {
  constructor() { this.systems = []; }
  add(sys) { this.systems.push(sys); }
  clear() { this.systems = []; }
  get active() { return this.systems.length > 0; }

  update(dt, W, H) {
    const S = H / 1080;
    for (const s of this.systems) {
      s.t += dt;
      if (!s.started) {
        s.started = true;
        for (let i = 0; i < s.burst; i++) s.ps.push(s.create(W, H, S));
      }
      if (s.t < s.duration && s.rate) {
        s.acc += s.rate * dt;
        while (s.acc >= 1) { s.acc -= 1; s.ps.push(s.create(W, H, S)); }
      }
      for (const p of s.ps) s.update(p, dt, W, H, S, s);
      s.ps = s.ps.filter((p) => !p.dead && p.y < H + 120 * S && p.y > -800 * S && p.x > -300 && p.x < W + 300);
    }
    this.systems = this.systems.filter((s) => s.t < s.duration || s.ps.length);
  }

  draw(ctx, W, H) {
    const S = H / 1080;
    for (const s of this.systems) {
      ctx.save();
      ctx.globalCompositeOperation = s.composite;
      for (const p of s.ps) s.draw(ctx, p, S);
      ctx.restore();
    }
  }
}

export const EFFECTS = {
  petals: () => system({
    duration: 7, rate: 55,
    create: (W, H, S) => ({
      x: rand(-50, W + 50), y: rand(-60, -10) * S, vy: rand(90, 190) * S, vx: rand(-30, 30) * S,
      r: rand(9, 20) * S, rot: rand(0, TAU), vr: rand(-3, 3), ph: rand(0, TAU),
      c: Math.random() < 0.72 ? pick(MARIGOLD) : pick(ROSE),
    }),
    update: (p, dt, W, H, S, s) => {
      p.x += (p.vx + Math.sin(s.t * 2 + p.ph) * 50 * S) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
    },
    draw: (ctx, p) => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(p.rot * 1.3)));
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.moveTo(0, -p.r);
      ctx.quadraticCurveTo(p.r * 0.9, 0, 0, p.r);
      ctx.quadraticCurveTo(-p.r * 0.9, 0, 0, -p.r);
      ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,.12)';
      ctx.fillRect(-0.6, -p.r * 0.8, 1.2, p.r * 1.6);
      ctx.restore();
    },
  }),

  akshat: () => system({ // rice grains thrown as blessing
    duration: 3.5, rate: 220,
    create: (W, H, S) => ({
      x: W / 2 + rand(-W * 0.35, W * 0.35), y: rand(-30, 0) * S,
      vx: rand(-120, 120) * S, vy: rand(250, 520) * S, rot: rand(0, TAU), vr: rand(-10, 10),
      c: Math.random() < 0.8 ? '#fffaf0' : '#ffd23f', l: rand(5, 8) * S,
    }),
    update: (p, dt, W, H, S) => { p.vy += 500 * S * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; },
    draw: (ctx, p) => {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.c; ctx.beginPath(); ctx.ellipse(0, 0, p.l, p.l * 0.38, 0, 0, TAU); ctx.fill();
      ctx.restore();
    },
  }),

  confetti: () => system({
    duration: 0.6, rate: 700,
    create: (W, H, S) => {
      const left = Math.random() < 0.5;
      return {
        x: left ? -10 : W + 10, y: H + 10,
        vx: (left ? 1 : -1) * rand(250, 950) * S, vy: -rand(1000, 1750) * S,
        w: rand(10, 18) * S, h: rand(6, 10) * S, rot: rand(0, TAU), vr: rand(-12, 12), flip: rand(0, TAU),
        c: pick(FESTIVE),
      };
    },
    update: (p, dt, W, H, S) => {
      p.vy += 1100 * S * dt; p.vx *= 1 - 1.4 * dt; p.vy *= 1 - 0.9 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.flip += 9 * dt;
    },
    draw: (ctx, p) => {
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.cos(p.flip));
      ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    },
  }),

  fireworks: () => system({
    duration: 6, rate: 1.6, burst: 1, composite: 'lighter',
    create: (W, H, S) => ({
      kind: 'rocket', x: rand(W * 0.15, W * 0.85), y: H, vx: rand(-60, 60) * S, vy: -rand(900, 1200) * S,
      hue: rand(0, 360), fuse: rand(0.75, 1.1),
    }),
    update: (p, dt, W, H, S, s) => {
      if (p.kind === 'rocket') {
        p.vy += 500 * S * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.fuse -= dt;
        if (p.fuse <= 0) {
          p.dead = true;
          const n = 90, sp = rand(280, 460) * S;
          for (let i = 0; i < n; i++) {
            const a = (i / n) * TAU, v = sp * rand(0.6, 1);
            s.ps.push({ kind: 'spark', x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
              life: rand(1.1, 1.8), max: 1.8, hue: p.hue + rand(-20, 20) });
          }
        }
      } else {
        p.vy += 260 * S * dt; p.vx *= 1 - 1.2 * dt; p.vy *= 1 - 1.2 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
        if (p.life <= 0) p.dead = true;
      }
    },
    draw: (ctx, p, S) => {
      const a = p.kind === 'rocket' ? 1 : Math.max(0, p.life / p.max);
      ctx.fillStyle = `hsla(${p.hue},100%,${p.kind === 'rocket' ? 85 : 62}%,${a})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, (p.kind === 'rocket' ? 4 : 3) * S, 0, TAU); ctx.fill();
    },
  }),

  balloons: () => system({
    duration: 4, rate: 6,
    create: (W, H, S) => ({ x: rand(40, W - 40), y: H + 80 * S, vy: -rand(170, 280) * S, ph: rand(0, TAU),
      r: rand(38, 58) * S, c: pick(FESTIVE.slice(0, 6)) }),
    update: (p, dt, W, H, S, s) => { p.y += p.vy * dt; p.x += Math.sin(s.t * 1.7 + p.ph) * 35 * S * dt; },
    draw: (ctx, p, S) => {
      ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.5 * S;
      ctx.beginPath(); ctx.moveTo(p.x, p.y + p.r * 1.2);
      ctx.bezierCurveTo(p.x - 12 * S, p.y + p.r * 1.8, p.x + 12 * S, p.y + p.r * 2.3, p.x, p.y + p.r * 3); ctx.stroke();
      ctx.fillStyle = p.c; ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r * 0.85, p.r * 1.1, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.moveTo(p.x - 6 * S, p.y + p.r * 1.22); ctx.lineTo(p.x + 6 * S, p.y + p.r * 1.22);
      ctx.lineTo(p.x, p.y + p.r * 1.05); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.35)';
      ctx.beginPath(); ctx.ellipse(p.x - p.r * 0.32, p.y - p.r * 0.4, p.r * 0.16, p.r * 0.3, -0.5, 0, TAU); ctx.fill();
    },
  }),

  hearts: () => system({
    duration: 4, rate: 14,
    create: (W, H, S) => ({ x: rand(W * 0.1, W * 0.9), y: H + 30 * S, vy: -rand(140, 260) * S, ph: rand(0, TAU),
      r: rand(16, 34) * S, c: pick(['#ff4d6d', '#ff006e', '#ff8fab', '#e63946']), life: 0 }),
    update: (p, dt, W, H, S, s) => { p.life += dt; p.y += p.vy * dt; p.x += Math.sin(s.t * 3 + p.ph) * 40 * S * dt; if (p.life > 5) p.dead = true; },
    draw: (ctx, p) => {
      ctx.save(); ctx.translate(p.x, p.y); ctx.globalAlpha = Math.max(0, 1 - p.life / 5);
      ctx.fillStyle = p.c; heartPath(ctx, p.r); ctx.fill(); ctx.restore();
    },
  }),

  sparkles: () => system({
    duration: 4, rate: 45, composite: 'lighter',
    create: (W, H, S) => ({ x: rand(0, W), y: rand(0, H), life: 0, max: rand(0.6, 1.3), r: rand(10, 26) * S,
      c: pick(['#fff3b0', '#ffd166', '#ffffff']) }),
    update: (p, dt) => { p.life += dt; if (p.life > p.max) p.dead = true; },
    draw: (ctx, p) => {
      const k = Math.sin((p.life / p.max) * Math.PI);
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.life * 1.5); ctx.globalAlpha = k;
      ctx.fillStyle = p.c; starPath(ctx, p.r * k); ctx.fill(); ctx.restore();
    },
  }),
};

export function textPop(text, { color = 'gold', hold = 3.2 } = {}) {
  return system({
    duration: 0.01, burst: 1,
    create: () => ({ life: 0, x: 0, y: 0 }),
    update: (p, dt) => { p.life += dt; if (p.life > hold + 0.6) p.dead = true; },
    draw: (ctx, p, S) => {
      const W = ctx.canvas.width, H = ctx.canvas.height;
      const t = p.life;
      const inK = Math.min(1, t / 0.45);
      const scale = 0.4 + 0.6 * easeOutBack(inK);
      const alpha = t > hold ? Math.max(0, 1 - (t - hold) / 0.6) : Math.min(1, t / 0.15);
      ctx.save();
      ctx.translate(W / 2, H * 0.42);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      let size = 120 * S;
      ctx.font = `800 ${size}px "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
      const maxW = W * 0.86;
      const w = ctx.measureText(text).width;
      if (w > maxW) { size *= maxW / w; ctx.font = `800 ${size}px "Trebuchet MS", "Segoe UI", system-ui, sans-serif`; }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 24 * S; ctx.shadowOffsetY = 6 * S;
      ctx.lineWidth = 14 * S; ctx.strokeStyle = '#5a0f0f'; ctx.strokeText(text, 0, 0);
      ctx.shadowColor = 'transparent';
      const g = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
      if (color === 'gold') { g.addColorStop(0, '#fff6c2'); g.addColorStop(0.5, '#ffc93c'); g.addColorStop(1, '#e07a00'); }
      else { g.addColorStop(0, '#ffffff'); g.addColorStop(1, color); }
      ctx.fillStyle = g; ctx.fillText(text, 0, 0);
      ctx.restore();
    },
  });
}

function easeOutBack(x) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2; }

function heartPath(ctx, r) {
  ctx.beginPath();
  ctx.moveTo(0, r * 0.35);
  ctx.bezierCurveTo(-r * 1.2, -r * 0.5, -r * 0.5, -r * 1.25, 0, -r * 0.55);
  ctx.bezierCurveTo(r * 0.5, -r * 1.25, r * 1.2, -r * 0.5, 0, r * 0.35);
  ctx.closePath();
}
function starPath(ctx, r) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU, rr = i % 2 ? r * 0.22 : r;
    ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
}

// ---------------------------------------------------------------- overlays
export function drawMandala(ctx, cx, cy, R, t, palette = ['#ff006e', '#ffbe0b', '#fb5607', '#8338ec', '#06d6a0', '#ffffff']) {
  ctx.save();
  ctx.translate(cx, cy);
  const rings = 5;
  for (let i = rings; i >= 1; i--) {
    const r = (R * i) / rings;
    const n = 6 + i * 4;
    ctx.save();
    ctx.rotate(t * (i % 2 ? 0.08 : -0.06));
    ctx.fillStyle = palette[i % palette.length];
    for (let k = 0; k < n; k++) {
      ctx.rotate(TAU / n);
      ctx.beginPath();
      ctx.moveTo(0, r * 0.55);
      ctx.quadraticCurveTo(r * (1.4 / n) * 2.2, r * 0.8, 0, r);
      ctx.quadraticCurveTo(-r * (1.4 / n) * 2.2, r * 0.8, 0, r * 0.55);
      ctx.fill();
    }
    ctx.fillStyle = palette[(i + 2) % palette.length];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * TAU + TAU / n / 2;
      ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.62, Math.sin(a) * r * 0.62, Math.max(2, r * 0.035), 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  ctx.fillStyle = palette[1]; ctx.beginPath(); ctx.arc(0, 0, R * 0.12, 0, TAU); ctx.fill();
  ctx.fillStyle = palette[0]; ctx.beginPath(); ctx.arc(0, 0, R * 0.06, 0, TAU); ctx.fill();
  ctx.restore();
}

export function drawRangoliCorners(ctx, W, H, t) {
  const R = H * 0.2;
  ctx.save();
  ctx.globalAlpha = 0.92;
  for (const [x, y] of [[0, 0], [W, 0], [0, H], [W, H]]) drawMandala(ctx, x, y, R, t);
  ctx.restore();
}

export function drawToran(ctx, W, H, t) {
  const S = H / 1080;
  const sag = 26 * S, top = 6 * S;
  const yAt = (x) => top + sag * Math.sin((Math.PI * x) / W);
  // Mango leaves hanging below the garland
  const step = 64 * S;
  for (let x = step / 2, i = 0; x < W; x += step, i++) {
    const y = yAt(x) + 8 * S;
    const sway = Math.sin(t * 1.6 + i * 0.7) * 0.08;
    const L = (i % 3 === 1 ? 70 : 56) * S;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(sway);
    const g = ctx.createLinearGradient(0, 0, 0, L);
    g.addColorStop(0, i % 2 ? '#2d6a4f' : '#1b4332');
    g.addColorStop(1, i % 2 ? '#52b788' : '#40916c');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(L * 0.34, L * 0.25, L * 0.22, L * 0.8, 0, L);
    ctx.bezierCurveTo(-L * 0.22, L * 0.8, -L * 0.34, L * 0.25, 0, 0);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1.2 * S;
    ctx.beginPath(); ctx.moveTo(0, 2 * S); ctx.lineTo(0, L * 0.92); ctx.stroke();
    ctx.restore();
  }
  // Marigold garland rope
  const fs = 13 * S;
  for (let x = 0, i = 0; x <= W + fs; x += fs * 1.6, i++) {
    marigold(ctx, x, yAt(x), fs, i % 3 === 0 ? '#ffd23f' : '#fb8500');
  }
  // Hanging marigold strings with bells at intervals
  for (let x = W / 8, j = 0; x < W; x += W / 4, j++) {
    const swing = Math.sin(t * 1.3 + j) * 6 * S;
    for (let k = 1; k <= 5; k++) marigold(ctx, x + swing * (k / 5), yAt(x) + k * fs * 1.5, fs * 0.9, k % 2 ? '#ff9f1c' : '#ffd23f');
    bell(ctx, x + swing, yAt(x) + 6 * fs * 1.5, 14 * S);
  }
}

function marigold(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(160,60,0,.35)';
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU;
    ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, r * 0.22, 0, TAU); ctx.fill();
  }
}
function bell(ctx, x, y, r) {
  const g = ctx.createLinearGradient(x - r, y, x + r, y);
  g.addColorStop(0, '#a86b00'); g.addColorStop(0.5, '#ffe08a'); g.addColorStop(1, '#a86b00');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - r * 0.25, y - r);
  ctx.quadraticCurveTo(x - r * 0.6, y, x - r, y + r * 0.6);
  ctx.lineTo(x + r, y + r * 0.6);
  ctx.quadraticCurveTo(x + r * 0.6, y, x + r * 0.25, y - r);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(x, y + r * 0.75, r * 0.2, 0, TAU); ctx.fill();
}

export function drawDiya(ctx, x, y, size, t, seed = 0) {
  const flick = 1 + 0.08 * Math.sin(t * 13 + seed) + 0.05 * Math.sin(t * 23 + seed * 2.1);
  // glow
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const gl = ctx.createRadialGradient(x, y - size * 0.9, 0, x, y - size * 0.9, size * 2.4 * flick);
  gl.addColorStop(0, 'rgba(255,190,80,.55)'); gl.addColorStop(1, 'rgba(255,120,0,0)');
  ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y - size * 0.9, size * 2.4 * flick, 0, TAU); ctx.fill();
  ctx.restore();
  // flame
  const fh = size * 1.1 * flick, fw = size * 0.32;
  const sway = Math.sin(t * 7 + seed) * size * 0.05;
  const fg = ctx.createRadialGradient(x, y - size * 0.45, 1, x, y - size * 0.55, fh);
  fg.addColorStop(0, '#fffbe6'); fg.addColorStop(0.35, '#ffd23f'); fg.addColorStop(1, '#ff6d00');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(x, y - size * 0.25);
  ctx.bezierCurveTo(x + fw, y - size * 0.45, x + fw * 0.4 + sway, y - fh * 0.8, x + sway, y - fh - size * 0.25);
  ctx.bezierCurveTo(x - fw * 0.4 + sway, y - fh * 0.8, x - fw, y - size * 0.45, x, y - size * 0.25);
  ctx.fill();
  // clay bowl
  const bg = ctx.createLinearGradient(x, y - size * 0.3, x, y + size * 0.5);
  bg.addColorStop(0, '#d9822b'); bg.addColorStop(1, '#7f3b08');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.moveTo(x - size, y - size * 0.25);
  ctx.quadraticCurveTo(x, y - size * 0.05, x + size * 1.15, y - size * 0.4);
  ctx.quadraticCurveTo(x + size * 0.8, y + size * 0.55, x, y + size * 0.5);
  ctx.quadraticCurveTo(x - size * 0.8, y + size * 0.5, x - size, y - size * 0.25);
  ctx.fill();
  ctx.fillStyle = '#ffd23f';
  for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.arc(x + k * size * 0.32, y + size * 0.15, size * 0.06, 0, TAU); ctx.fill(); }
}

export function drawDiyaRow(ctx, W, H, t, bottomPad = 0) {
  const S = H / 1080;
  const n = 9, size = 30 * S, y = H - bottomPad - 34 * S;
  for (let i = 0; i < n; i++) {
    if (i === Math.floor(n / 2)) continue; // keep the centre clear for faces / lower thirds
    drawDiya(ctx, ((i + 0.5) / n) * W, y, size, t, i * 1.7);
  }
}

export function drawLowerThird(ctx, W, H, title, subtitle, k, bottomPad = 0) {
  if (k <= 0) return;
  const S = H / 1080;
  const e = 1 - (1 - k) ** 3;
  const x = 80 * S - (1 - e) * 700 * S;
  const y = H - bottomPad - 210 * S;
  ctx.save();
  ctx.globalAlpha = Math.min(1, k * 1.5);
  ctx.font = `700 ${50 * S}px "Trebuchet MS", system-ui, sans-serif`;
  const tw = ctx.measureText(title).width;
  ctx.font = `500 ${32 * S}px system-ui, sans-serif`;
  const sw = subtitle ? ctx.measureText(subtitle).width : 0;
  const w = Math.max(tw, sw) + 70 * S;
  const h = subtitle ? 130 * S : 86 * S;
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, 'rgba(110,14,14,.95)'); g.addColorStop(1, 'rgba(110,14,14,.75)');
  ctx.fillStyle = g; roundRect(ctx, x, y, w, h, 14 * S); ctx.fill();
  const gold = ctx.createLinearGradient(0, y, 0, y + h);
  gold.addColorStop(0, '#ffd166'); gold.addColorStop(1, '#f77f00');
  ctx.fillStyle = gold; roundRect(ctx, x, y, 12 * S, h, 6 * S); ctx.fill();
  ctx.fillStyle = '#fff6e0'; ctx.textBaseline = 'top';
  ctx.font = `700 ${50 * S}px "Trebuchet MS", system-ui, sans-serif`;
  ctx.fillText(title, x + 36 * S, y + 16 * S);
  if (subtitle) {
    ctx.fillStyle = '#ffd59e'; ctx.font = `500 ${32 * S}px system-ui, sans-serif`;
    ctx.fillText(subtitle, x + 36 * S, y + 78 * S);
  }
  ctx.restore();
}

export function drawTicker(ctx, W, H, text, t) {
  const S = H / 1080, h = 58 * S, y = H - h;
  ctx.save();
  ctx.fillStyle = 'rgba(70,8,8,.92)'; ctx.fillRect(0, y, W, h);
  ctx.fillStyle = '#ffb703'; ctx.fillRect(0, y, W, 4 * S);
  ctx.font = `600 ${32 * S}px system-ui, sans-serif`; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff6e0';
  const sep = '     ✦     ';
  const unit = text + sep;
  const uw = ctx.measureText(unit).width || 1;
  const off = (t * 140 * S) % uw;
  for (let x = W - off - uw * Math.ceil(W / uw); x < W; x += uw) ctx.fillText(unit, x + uw, y + h / 2 + 2 * S);
  ctx.restore();
  return h;
}

export function drawLiveBadge(ctx, W, H, { live, clock }) {
  const S = H / 1080;
  ctx.save();
  ctx.font = `700 ${28 * S}px system-ui, sans-serif`; ctx.textBaseline = 'middle';
  let x = W - 40 * S;
  if (clock) {
    const s = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const w = ctx.measureText(s).width + 32 * S;
    x -= w;
    ctx.fillStyle = 'rgba(0,0,0,.55)'; roundRect(ctx, x, 40 * S, w, 50 * S, 10 * S); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.fillText(s, x + 16 * S, 66 * S);
    x -= 14 * S;
  }
  if (live) {
    const w = 130 * S;
    x -= w;
    ctx.fillStyle = '#e11d2e'; roundRect(ctx, x, 40 * S, w, 50 * S, 10 * S); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.globalAlpha = 0.6 + 0.4 * Math.sin(Date.now() / 300);
    ctx.beginPath(); ctx.arc(x + 26 * S, 65 * S, 9 * S, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillText('LIVE', x + 46 * S, 66 * S);
  }
  ctx.restore();
}

export function drawWatermark(ctx, W, H, text) {
  if (!text) return;
  const S = H / 1080;
  ctx.save();
  ctx.font = `700 ${30 * S}px "Trebuchet MS", system-ui, sans-serif`; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 8 * S;
  ctx.fillStyle = 'rgba(255,240,210,.92)';
  ctx.fillText(text, 44 * S, 66 * S);
  ctx.restore();
}

export function drawSlate(ctx, W, H, t, title, subtitle) {
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.1, W / 2, H / 2, W * 0.75);
  g.addColorStop(0, '#8a1c1c'); g.addColorStop(0.6, '#4a0d0d'); g.addColorStop(1, '#1f0606');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.18; drawMandala(ctx, W / 2, H / 2, H * 0.62, t); ctx.restore();
  ctx.save(); ctx.globalAlpha = 0.9; drawMandala(ctx, W / 2, H * 0.27, H * 0.11, t * 2); ctx.restore();
  const S = H / 1080;
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let size = 110 * S;
  ctx.font = `800 ${size}px "Trebuchet MS", system-ui, sans-serif`;
  const w = ctx.measureText(title).width;
  if (w > W * 0.88) { size *= (W * 0.88) / w; ctx.font = `800 ${size}px "Trebuchet MS", system-ui, sans-serif`; }
  const tg = ctx.createLinearGradient(0, H * 0.5 - size / 2, 0, H * 0.5 + size / 2);
  tg.addColorStop(0, '#fff6c2'); tg.addColorStop(0.55, '#ffc93c'); tg.addColorStop(1, '#e07a00');
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 20 * S;
  ctx.fillStyle = tg; ctx.fillText(title, W / 2, H * 0.52);
  ctx.shadowBlur = 0;
  ctx.font = `500 ${44 * S}px system-ui, sans-serif`; ctx.fillStyle = '#ffe1b8';
  ctx.fillText(subtitle, W / 2, H * 0.65);
  ctx.restore();
  for (let i = 0; i < 7; i++) drawDiya(ctx, ((i + 0.5) / 7) * W, H * 0.86, 30 * S, t, i * 2.3);
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
