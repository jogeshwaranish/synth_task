// Receives camera feeds from phones over WebRTC (peer-to-peer on the LAN).
import { Signal } from '../signal.js';

export class CameraHub extends EventTarget {
  constructor() {
    super();
    this.peers = new Map(); // id -> { pc, name, stream }
    this.names = new Map();
    this.signal = new Signal(() => ({ type: 'hello', role: 'director' }));
    this.signal.addEventListener('message', (e) => this.onMessage(e.detail));
    this.signal.addEventListener('close', () => this.emit('server', { up: false }));
    this.signal.addEventListener('open', () => this.emit('server', { up: true }));
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  async onMessage(msg) {
    switch (msg.type) {
      case 'cameras':
        for (const id of [...this.names.keys()]) if (!msg.list.some((c) => c.id === id)) this.drop(id);
        for (const c of msg.list) this.announce(c.id, c.name);
        break;
      case 'camera-joined': this.announce(msg.id, msg.name); break;
      case 'camera-renamed':
        this.names.set(msg.id, msg.name);
        this.emit('renamed', { id: msg.id, name: msg.name });
        break;
      case 'camera-left': this.drop(msg.id); break;
      case 'replaced':
        this.emit('replaced', {});
        break;
      case 'signal': await this.onSignal(msg.from, msg.data || {}); break;
    }
  }

  announce(id, name) {
    const isNew = !this.names.has(id);
    this.names.set(id, name);
    if (isNew) this.emit('joined', { id, name });
    else this.emit('renamed', { id, name });
  }

  drop(id) {
    this.peers.get(id)?.pc.close();
    this.peers.delete(id);
    if (this.names.delete(id)) this.emit('left', { id });
  }

  async onSignal(id, d) {
    if (d.kind === 'offer') {
      this.peers.get(id)?.pc.close();
      const pc = new RTCPeerConnection({ iceServers: [] });
      const peer = { pc, stream: new MediaStream() };
      this.peers.set(id, peer);
      pc.ontrack = (e) => {
        peer.stream.addTrack(e.track);
        e.track.onunmute = () => this.emit('stream', { id, stream: peer.stream });
        this.emit('stream', { id, stream: peer.stream });
      };
      pc.onicecandidate = (e) => {
        if (e.candidate) this.signal.send({ type: 'signal', to: id, data: { kind: 'ice', candidate: e.candidate } });
      };
      pc.onconnectionstatechange = () => this.emit('state', { id, state: pc.connectionState });
      await pc.setRemoteDescription(d.sdp);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.signal.send({ type: 'signal', to: id, data: { kind: 'answer', sdp: pc.localDescription } });
    } else if (d.kind === 'ice') {
      await this.peers.get(id)?.pc.addIceCandidate(d.candidate).catch(() => {});
    }
  }

  tally(id, state) {
    this.signal.send({ type: 'signal', to: id, data: { kind: 'tally', state } });
  }

  /** Inbound video fps + bitrate for each camera, for the tile labels. */
  async stats(id) {
    const peer = this.peers.get(id);
    if (!peer) return null;
    const report = await peer.pc.getStats();
    let out = null;
    report.forEach((r) => {
      if (r.type === 'inbound-rtp' && r.kind === 'video') {
        const prev = peer.lastStats;
        let kbps = null;
        if (prev && r.timestamp > prev.timestamp) kbps = ((r.bytesReceived - prev.bytes) * 8) / (r.timestamp - prev.timestamp);
        peer.lastStats = { bytes: r.bytesReceived, timestamp: r.timestamp };
        out = { fps: r.framesPerSecond, kbps, width: r.frameWidth, height: r.frameHeight };
      }
    });
    return out;
  }
}
