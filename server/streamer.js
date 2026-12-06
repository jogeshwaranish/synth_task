// Receives the finished program feed (canvas + mixed audio) from the director
// browser as a MediaRecorder stream over a WebSocket, and hands it to ffmpeg,
// which encodes broadcast-grade H.264/AAC and pushes it to YouTube (RTMP)
// and/or records it to disk.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';

const KEY_RE = /^[A-Za-z0-9_\-.]{4,128}$/;

/** Find ffmpeg: FFMPEG_PATH, then the system one, then the ffmpeg-static package. */
export async function resolveFfmpeg() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  if (spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0) return 'ffmpeg';
  try {
    const mod = await import('ffmpeg-static');
    if (mod.default && fs.existsSync(mod.default)) return mod.default;
  } catch { /* optional dependency not installed */ }
  return null;
}

const clampInt = (v, lo, hi, dflt) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

/** Validate the client's request and return a clean config or throw. */
export function validateConfig(raw, now = new Date()) {
  const cfg = {
    fps: clampInt(raw.fps, 15, 60, 30),
    videoKbps: clampInt(raw.videoKbps, 1000, 20000, 6000),
    audioKbps: clampInt(raw.audioKbps, 64, 320, 160),
    record: Boolean(raw.record),
    rtmpTarget: null,
    recordFile: null,
  };
  if (raw.streamKey) {
    const server = String(raw.server || 'rtmp://a.rtmp.youtube.com/live2').trim().replace(/\/+$/, '');
    if (!/^rtmps?:\/\/[A-Za-z0-9.\-]+(:\d+)?(\/[A-Za-z0-9_\-./]*)?$/.test(server)) {
      throw new Error('Server URL must look like rtmp://host/app');
    }
    const key = String(raw.streamKey).trim();
    if (!KEY_RE.test(key)) throw new Error('Stream key has unexpected characters');
    cfg.rtmpTarget = `${server}/${key}`;
  }
  if (cfg.record) {
    const stamp = now.toISOString().replace(/[:T]/g, '-').slice(0, 19);
    cfg.recordFile = `utsav-${stamp}.mkv`;
  }
  if (!cfg.rtmpTarget && !cfg.record) throw new Error('Enter a stream key or turn on recording');
  return cfg;
}

/** Build ffmpeg arguments. Kept pure so it can be unit-tested. */
export function buildArgs(cfg, { recordDir = 'recordings', encoder = process.env.VIDEO_ENCODER || 'libx264' } = {}) {
  const gop = cfg.fps * 2; // keyframe every 2 s (YouTube recommends <= 4 s)
  const v = cfg.videoKbps;
  const args = [
    '-hide_banner', '-loglevel', 'warning', '-stats',
    '-fflags', '+genpts', '-thread_queue_size', '1024',
    '-i', 'pipe:0',
    '-map', '0:v:0', '-map', '0:a:0?',
    '-c:v', encoder,
  ];
  if (encoder === 'libx264') args.push('-preset', process.env.X264_PRESET || 'veryfast', '-profile:v', 'high');
  args.push(
    '-pix_fmt', 'yuv420p',
    '-r', String(cfg.fps), '-fps_mode', 'cfr',
    '-g', String(gop), '-keyint_min', String(gop), '-sc_threshold', '0',
    '-b:v', `${v}k`, '-maxrate', `${v}k`, '-bufsize', `${v * 2}k`,
    '-c:a', 'aac', '-b:a', `${cfg.audioKbps}k`, '-ar', '48000', '-ac', '2',
  );
  const recPath = cfg.recordFile ? path.join(recordDir, cfg.recordFile) : null;
  if (cfg.rtmpTarget && recPath) {
    // One encode, two outputs. If YouTube drops, the local recording keeps going.
    args.push('-f', 'tee',
      `[f=flv:flvflags=no_duration_filesize:onfail=ignore]${cfg.rtmpTarget}|[f=matroska]${recPath}`);
  } else if (cfg.rtmpTarget) {
    args.push('-f', 'flv', '-flvflags', 'no_duration_filesize', cfg.rtmpTarget);
  } else {
    args.push('-f', 'matroska', recPath);
  }
  return args;
}

/** Hide the stream key whenever we print anything. */
export function redact(text, cfg) {
  if (!cfg?.rtmpTarget) return text;
  const key = cfg.rtmpTarget.split('/').pop();
  return key ? String(text).split(key).join('****') : text;
}

export function parseStats(line) {
  const m = /frame=\s*(\d+).*?fps=\s*([\d.]+).*?time=\s*([\d:.]+).*?bitrate=\s*([\d.]+|N\/A)\s*kbits\/s.*?speed=\s*([\d.]+|N\/A)x?/.exec(line);
  if (!m) return null;
  return {
    frame: Number(m[1]),
    fps: Number(m[2]),
    time: m[3],
    kbps: m[4] === 'N/A' ? null : Number(m[4]),
    speed: m[5] === 'N/A' ? null : Number(m[5]),
  };
}

export function createStreamer({ recordDir, ffmpegPath }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
  let active = null;

  wss.on('connection', (ws) => {
    const reply = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
    if (active) {
      reply({ type: 'error', message: 'A stream is already running from another window.' });
      ws.close();
      return;
    }
    let proc = null;
    let cfg = null;
    const tail = [];

    ws.once('message', (first, isBinary) => {
      if (isBinary) { ws.close(); return; }
      try {
        cfg = validateConfig(JSON.parse(first.toString()));
      } catch (e) {
        reply({ type: 'error', message: e.message });
        ws.close();
        return;
      }
      if (cfg.record) fs.mkdirSync(recordDir, { recursive: true });
      const args = buildArgs(cfg, { recordDir });
      console.log('[stream] starting ffmpeg', redact(args.join(' '), cfg));
      proc = spawn(ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'] });
      active = proc;

      let buf = '';
      proc.stderr.on('data', (d) => {
        buf += d.toString();
        const parts = buf.split(/[\r\n]+/);
        buf = parts.pop();
        for (const line of parts) {
          const s = parseStats(line);
          if (s) { reply({ type: 'stats', ...s }); continue; }
          if (!line.trim()) continue;
          const clean = redact(line, cfg);
          tail.push(clean);
          if (tail.length > 20) tail.shift();
          reply({ type: 'log', line: clean });
        }
      });
      proc.stdin.on('error', () => { /* ffmpeg exited; handled below */ });
      proc.on('error', (e) => {
        reply({ type: 'error', message: e.code === 'ENOENT'
          ? 'ffmpeg not found. Install ffmpeg or set FFMPEG_PATH.' : e.message });
      });
      proc.on('close', (code) => {
        if (active === proc) active = null;
        console.log(`[stream] ffmpeg exited with code ${code}`);
        reply({ type: 'ended', code, file: cfg.recordFile, tail });
        ws.close();
      });
      reply({ type: 'started', record: cfg.recordFile, youtube: Boolean(cfg.rtmpTarget) });

      ws.on('message', (data, bin) => {
        if (bin) { if (proc.stdin.writable) proc.stdin.write(data); return; }
        // {"type":"stop"}: finish the file cleanly, report back, then close.
        try { if (JSON.parse(data.toString()).type === 'stop') proc.stdin.end(); } catch { /* ignore */ }
      });
    });

    ws.on('close', () => {
      if (!proc) return;
      try { proc.stdin.end(); } catch { /* ignore */ }
      const p = proc;
      setTimeout(() => { if (p.exitCode === null) p.kill('SIGKILL'); }, 8000);
    });
  });

  return wss;
}
