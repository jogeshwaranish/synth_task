// Program compositor: draws the live output (what YouTube sees) onto a canvas.
// Handles layouts (full / picture-in-picture / split), transitions, colour
// looks, persistent overlays and particle effects.
import {
  ParticleField, drawRangoliCorners, drawToran, drawDiyaRow, drawLowerThird,
  drawTicker, drawLiveBadge, drawWatermark, drawSlate, roundRect,
} from './effects.js';

export const LOOKS = {
  none: 'none',
  warm: 'sepia(0.22) saturate(1.25) brightness(1.03)',
  vivid: 'saturate(1.45) contrast(1.08)',
  dreamy: 'brightness(1.08) saturate(1.15) contrast(0.92)',
  bw: 'grayscale(1) contrast(1.1)',
  sepia: 'sepia(0.85) contrast(1.05)',
};

export class Compositor {
  constructor(canvas, sources) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    this.sources = sources; // Map id -> { kind: 'camera'|'slate'|'image', video?, img?, name }
    this.program = 'slate';
    this.layout = 'full';
    this.pip = null;
    this.look = 'none';
    this.transition = null;
    this.particles = new ParticleField();
    this.overlays = { toran: false, rangoli: false, diyas: false, vignette: false, live: true, clock: false, lowerThird: false, ticker: false, watermark: false };
    this.text = { slateTitle: 'Shubh Griha Pravesh', slateSub: 'The stream will begin shortly', lt1: '', lt2: '', ticker: '', watermark: '' };
    this.isLive = false;
    this.ltShownAt = 0;
    this.ltHiddenAt = 0;
    this.last = performance.now();
    this.blur = document.createElement('canvas');
    this.blur.width = 48; this.blur.height = 27;
    this.blurCtx = this.blur.getContext('2d');
  }

  resize(w, h) { this.canvas.width = w; this.canvas.height = h; }

  take(id, type = 'cut', ms = 600) {
    if (id === this.program && !this.transition) return;
    if (type !== 'cut' && ms > 0) this.transition = { from: this.program, type, start: performance.now(), ms };
    else this.transition = null;
    this.program = id;
  }

  setOverlay(name, on) {
    if (name === 'lowerThird' && on !== this.overlays.lowerThird) {
      if (on) this.ltShownAt = performance.now(); else this.ltHiddenAt = performance.now();
    }
    this.overlays[name] = on;
  }

  // ------------------------------------------------------------------ drawing
  drawMedia(media, mw, mh, x, y, w, h, fill) {
    const ctx = this.ctx;
    const ma = mw / mh, ta = w / h;
    if (fill || Math.abs(ma - ta) / ta < 0.12) {
      // cover: crop to fill the box
      let sw = mw, sh = mh, sx = 0, sy = 0;
      if (ma > ta) { sw = mh * ta; sx = (mw - sw) / 2; } else { sh = mw / ta; sy = (mh - sh) / 2; }
      ctx.drawImage(media, sx, sy, sw, sh, x, y, w, h);
      return;
    }
    // Portrait phone in a landscape frame: blurred fill behind a contained image.
    this.blurCtx.drawImage(media, 0, 0, this.blur.width, this.blur.height);
    ctx.save();
    ctx.imageSmoothingQuality = 'low';
    ctx.drawImage(this.blur, x, y, w, h);
    ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(x, y, w, h);
    ctx.restore();
    let dw = w, dh = h;
    if (ma > ta) dh = w / ma; else dw = h * ma;
    ctx.drawImage(media, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  }

  drawSource(id, x, y, w, h, t, fill = false) {
    const ctx = this.ctx;
    const src = this.sources.get(id);
    if (src?.kind === 'slate') {
      ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.translate(x, y);
      drawSlate(ctx, w, h, t, this.text.slateTitle, this.text.slateSub);
      ctx.restore();
      return;
    }
    if (src?.kind === 'image' && src.img?.naturalWidth) {
      ctx.fillStyle = '#000'; ctx.fillRect(x, y, w, h);
      this.drawMedia(src.img, src.img.naturalWidth, src.img.naturalHeight, x, y, w, h, fill);
      return;
    }
    const v = src?.video;
    if (v && v.readyState >= 2 && v.videoWidth) {
      this.drawMedia(v, v.videoWidth, v.videoHeight, x, y, w, h, fill);
      return;
    }
    // No signal card
    ctx.fillStyle = '#140a05'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#c9a27a';
    ctx.font = `600 ${Math.round(h * 0.05)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(src ? `${src.name}: waiting for video…` : 'Camera disconnected', x + w / 2, y + h / 2);
    ctx.textAlign = 'start';
  }

  drawScene(mainId, t) {
    const { ctx } = this;
    const W = this.canvas.width, H = this.canvas.height;
    ctx.filter = LOOKS[this.look] || 'none';
    const pip = this.pip && this.pip !== mainId && this.sources.has(this.pip) ? this.pip : null;
    if (this.layout === 'split' && pip) {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      const g = Math.round(H * 0.008);
      this.drawSource(mainId, 0, 0, W / 2 - g / 2, H, t, true);
      this.drawSource(pip, W / 2 + g / 2, 0, W / 2 - g / 2, H, t, true);
    } else {
      this.drawSource(mainId, 0, 0, W, H, t);
      if (this.layout === 'pip' && pip) {
        const S = H / 1080;
        const pw = W * 0.3, ph = pw * 9 / 16, px = W - pw - 50 * S, py = H - ph - 90 * S;
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 24 * S;
        ctx.fillStyle = '#ffb703'; roundRect(ctx, px - 5 * S, py - 5 * S, pw + 10 * S, ph + 10 * S, 16 * S); ctx.fill();
        ctx.shadowBlur = 0;
        roundRect(ctx, px, py, pw, ph, 12 * S); ctx.clip();
        this.drawSource(pip, px, py, pw, ph, t, true);
        ctx.restore();
      }
    }
    ctx.filter = 'none';
  }

  onAirIds() {
    const ids = [this.program];
    if (this.layout !== 'full' && this.pip && this.pip !== this.program) ids.push(this.pip);
    return ids;
  }

  render(now = performance.now()) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const t = now / 1000;
    const { ctx } = this;
    const W = this.canvas.width, H = this.canvas.height;
    const S = H / 1080;

    // ---- base picture + transition
    const tr = this.transition;
    if (tr) {
      const k = Math.min(1, (now - tr.start) / tr.ms);
      if (tr.type === 'fade') {
        this.drawScene(tr.from, t);
        ctx.globalAlpha = k; this.drawScene(this.program, t); ctx.globalAlpha = 1;
      } else if (tr.type === 'dip' || tr.type === 'flash') {
        this.drawScene(k < 0.5 ? tr.from : this.program, t);
        ctx.fillStyle = tr.type === 'flash' ? '#ffffff' : '#ff9f1c';
        ctx.globalAlpha = 1 - Math.abs(k * 2 - 1); ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1;
      } else if (tr.type === 'wipe') {
        const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        this.drawScene(tr.from, t);
        ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W * e, H); ctx.clip(); this.drawScene(this.program, t); ctx.restore();
        const gx = W * e;
        const g = ctx.createLinearGradient(gx - 30 * S, 0, gx + 6 * S, 0);
        g.addColorStop(0, 'rgba(255,183,3,0)'); g.addColorStop(1, 'rgba(255,183,3,.95)');
        ctx.fillStyle = g; ctx.fillRect(gx - 30 * S, 0, 36 * S, H);
      } else {
        this.drawScene(this.program, t);
      }
      if (k >= 1) this.transition = null;
    } else {
      this.drawScene(this.program, t);
    }

    const o = this.overlays;
    if (o.vignette) {
      const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.65);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.55)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }

    // ---- decorative overlays
    if (o.rangoli) drawRangoliCorners(ctx, W, H, t);
    if (o.toran) drawToran(ctx, W, H, t);
    let bottom = 0;
    if (o.ticker && this.text.ticker) bottom = drawTicker(ctx, W, H, this.text.ticker, t);
    if (o.diyas) { drawDiyaRow(ctx, W, H, t, bottom); bottom += 90 * S; }
    const ltK = o.lowerThird ? Math.min(1, (now - this.ltShownAt) / 500) : Math.max(0, 1 - (now - this.ltHiddenAt) / 350);
    if (this.text.lt1) drawLowerThird(ctx, W, H, this.text.lt1, this.text.lt2, ltK, bottom);
    if (o.watermark && !o.toran) drawWatermark(ctx, W, H, this.text.watermark);

    // ---- effects on top
    this.particles.update(dt, W, H);
    this.particles.draw(ctx, W, H);

    if ((o.live && this.isLive) || o.clock) drawLiveBadge(ctx, W, H, { live: o.live && this.isLive, clock: o.clock });
  }
}

/**
 * Drives render() at the target fps. Uses requestAnimationFrame while the tab is
 * visible and a Worker timer when hidden, so the stream keeps running if the
 * operator switches tabs (browsers freeze rAF in background tabs).
 */
export class FrameClock {
  constructor(fn, fps = 30) {
    this.fn = fn;
    this.fps = fps;
    this.lastFrame = 0;
    const src = 'let id;onmessage=e=>{clearInterval(id);if(e.data>0)id=setInterval(()=>postMessage(0),e.data)}';
    this.worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    this.worker.onmessage = () => { if (document.hidden) this.tick(performance.now()); };
    this.worker.postMessage(1000 / fps);
    const raf = (now) => { if (!document.hidden) this.tick(now); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
  }
  setFps(fps) { this.fps = fps; this.worker.postMessage(1000 / fps); }
  tick(now) {
    if (now - this.lastFrame < 1000 / this.fps - 4) return;
    this.lastFrame = now;
    this.fn(now);
  }
}
