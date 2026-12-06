// Sends the program canvas + mixed audio to the local server, which runs
// ffmpeg to push to YouTube and/or record to disk.

function pickMime() {
  const options = [
    'video/webm;codecs=h264,opus',  // hardware-encoded on most laptops
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
  ];
  return options.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

export class Broadcaster extends EventTarget {
  constructor() { super(); this.ws = null; this.rec = null; this.live = false; }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  async start({ canvas, fps, audioStream, config }) {
    if (this.live) return;
    const video = canvas.captureStream(fps).getVideoTracks()[0];
    video.contentHint = 'motion';
    const stream = new MediaStream([video, ...audioStream.getAudioTracks()]);

    const ws = new WebSocket(`wss://${location.host}/ingest`);
    this.ws = ws;
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('Could not reach the server')); });

    const started = new Promise((res, rej) => {
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        if (m.type === 'started') res(m);
        else if (m.type === 'error') rej(new Error(m.message));
        this.onServer(m);
      };
      ws.onclose = () => { rej(new Error('Server closed the stream')); this.finish(); };
    });
    ws.send(JSON.stringify(config));
    const info = await started;

    const rec = new MediaRecorder(stream, {
      mimeType: pickMime(),
      // The browser->server hop is local, so keep it near-lossless; ffmpeg sets the final bitrate.
      videoBitsPerSecond: Math.max(10_000_000, config.videoKbps * 2500),
      audioBitsPerSecond: 256_000,
    });
    this.rec = rec;
    rec.ondataavailable = (e) => {
      if (e.data.size && ws.readyState === 1) ws.send(e.data);
      if (ws.bufferedAmount > 16 * 1024 * 1024) this.emit('warn', { message: 'Laptop is falling behind: lower the quality' });
    };
    rec.onstop = () => {
      // Let ffmpeg finish the file and report back; the server closes the socket.
      setTimeout(() => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'stop' })); }, 300);
      setTimeout(() => ws.close(), 15000);
    };
    rec.start(250);
    this.live = true;
    this.startedAt = Date.now();
    this.emit('started', info);
  }

  onServer(m) {
    if (m.type === 'stats') this.emit('stats', m);
    else if (m.type === 'log') this.emit('log', m);
    else if (m.type === 'ended') this.emit('ended', m);
    else if (m.type === 'error') this.emit('error', m);
  }

  stop() {
    if (this.rec && this.rec.state !== 'inactive') this.rec.stop();
    else this.ws?.close();
  }

  finish() {
    if (!this.live && !this.ws) return;
    this.live = false;
    this.rec = null;
    this.ws = null;
    this.emit('stopped', {});
  }
}
