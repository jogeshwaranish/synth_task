// Audio engine: camera mics + soundboard -> limiter -> program feed.
//
//  camera mic ─┐
//  camera mic ─┼─> camBus ─┐
//              │           ├─> program ─> limiter ─┬─> stream (MediaStreamDestination)
//  soundboard ─┴─> sfxBus ─┘                       ├─> meter
//                    └─> sfxMonitor ─> speakers    └─> programMonitor ─> speakers/headphones
import { VOICES } from './synth.js';

export class AudioEngine {
  constructor() {
    const ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    this.ctx = ctx;
    this.program = ctx.createGain();
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -3;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.2;
    this.dest = ctx.createMediaStreamDestination();
    this.dest.channelCount = 2;
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 1024;
    this.program.connect(this.limiter);
    this.limiter.connect(this.dest);
    this.limiter.connect(this.meter);

    this.camBus = ctx.createGain();
    this.camBus.connect(this.program);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.program);

    this.sfxMonitor = ctx.createGain();
    this.programMonitor = ctx.createGain();
    this.programMonitor.gain.value = 0;
    this.sfxBus.connect(this.sfxMonitor).connect(ctx.destination);
    this.limiter.connect(this.programMonitor).connect(ctx.destination);

    this.cams = new Map();     // id -> { source, gain, analyser, level, muted }
    this.followVideo = true;
    this.programCams = new Set();
    this.voices = new Set();   // currently playing soundboard voices
    this.custom = new Map();   // name -> AudioBuffer
    this.meterBuf = new Float32Array(1024);
  }

  resume() { if (this.ctx.state !== 'running') this.ctx.resume(); }

  get stream() { return this.dest.stream; }

  setMonitor(mode) {
    const t = this.ctx.currentTime;
    this.sfxMonitor.gain.setTargetAtTime(mode === 'sfx' ? 1 : 0, t, 0.02);
    this.programMonitor.gain.setTargetAtTime(mode === 'program' ? 1 : 0, t, 0.02);
  }

  // ---------------------------------------------------------- camera mics
  addCamera(id, mediaStream) {
    this.removeCamera(id);
    const track = mediaStream.getAudioTracks()[0];
    if (!track) return;
    const source = this.ctx.createMediaStreamSource(new MediaStream([track]));
    const gain = this.ctx.createGain();
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    source.connect(gain).connect(this.camBus);
    const prev = this.camSettings?.[id] || {};
    this.cams.set(id, { source, gain, analyser, level: prev.level ?? 1, muted: prev.muted ?? false, buf: new Float32Array(512) });
    this.applyCamGains();
  }

  removeCamera(id) {
    const c = this.cams.get(id);
    if (!c) return;
    this.camSettings = { ...this.camSettings, [id]: { level: c.level, muted: c.muted } };
    c.source.disconnect(); c.gain.disconnect();
    this.cams.delete(id);
  }

  setCamLevel(id, level) { const c = this.cams.get(id); if (c) { c.level = level; this.applyCamGains(); } }
  setCamMuted(id, muted) { const c = this.cams.get(id); if (c) { c.muted = muted; this.applyCamGains(); } }

  /** Tell the engine which cameras are on air (main + PiP) for audio-follows-video. */
  setProgramCams(ids) { this.programCams = new Set(ids); this.applyCamGains(); }
  setFollowVideo(on) { this.followVideo = on; this.applyCamGains(); }

  applyCamGains() {
    const t = this.ctx.currentTime;
    for (const [id, c] of this.cams) {
      const onAir = !this.followVideo || this.programCams.has(id);
      c.gain.gain.setTargetAtTime(c.muted || !onAir ? 0 : c.level, t, 0.12);
    }
  }

  camLevel(id) {
    const c = this.cams.get(id);
    return c ? rms(c.analyser, c.buf) : 0;
  }
  programLevel() { return rms(this.meter, this.meterBuf); }

  // ---------------------------------------------------------- soundboard
  setSfxVolume(v) { this.sfxBus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }
  setCamBusVolume(v) { this.camBus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }

  /** Play a built-in voice by id or a custom clip by name. Returns a handle. */
  play(id, volume = 1) {
    this.resume();
    const out = this.ctx.createGain();
    out.gain.value = volume;
    out.connect(this.sfxBus);
    const t0 = this.ctx.currentTime + 0.02;
    let dur;
    const voice = VOICES.find((v) => v.id === id);
    if (voice) dur = voice.play(this.ctx, out, t0);
    else if (this.custom.has(id)) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.custom.get(id);
      src.connect(out);
      src.start(t0);
      dur = src.buffer.duration;
    } else return null;
    const handle = { id, out, ends: t0 + dur };
    this.voices.add(handle);
    handle.timer = setTimeout(() => this.release(handle), (dur + 0.5) * 1000);
    return handle;
  }

  release(h) {
    clearTimeout(h.timer);
    this.voices.delete(h);
    setTimeout(() => h.out.disconnect(), 300);
  }

  stop(h) {
    h.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    this.release(h);
  }

  stopAll() { for (const h of [...this.voices]) this.stop(h); }

  isPlaying(id) { for (const h of this.voices) if (h.id === id) return true; return false; }

  async loadCustom(name, url) {
    const res = await fetch(url);
    const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
    this.custom.set(name, buf);
  }
}

function rms(analyser, buf) {
  analyser.getFloatTimeDomainData(buf);
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / buf.length);
}
