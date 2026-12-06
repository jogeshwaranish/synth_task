// WebRTC signaling relay. Cameras (phones) send their video straight to the
// director browser over the LAN; this server only passes small JSON messages.
//
// Roles:
//   director – the laptop console (one at a time; a newer one replaces the older)
//   camera   – any phone/laptop opening /camera
//
// Cameras may only talk to the director; the director may talk to any camera.
import { WebSocketServer } from 'ws';

const MAX_MSG = 64 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

export function cleanName(name, fallback = 'Camera') {
  const s = String(name ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40);
  return s || fallback;
}

export function createSignaling() {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MSG });
  let director = null;
  const cameras = new Map(); // id -> { ws, name }

  const send = (ws, msg) => {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  };
  const cameraList = () => [...cameras].map(([id, c]) => ({ id, name: c.name }));

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    let role = null;
    let camId = null;

    ws.on('message', (raw, isBinary) => {
      if (isBinary) return;
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'hello' && !role) {
        if (msg.role === 'director') {
          role = 'director';
          if (director && director !== ws) {
            send(director, { type: 'replaced' });
            director.close(4000, 'replaced');
          }
          director = ws;
          send(ws, { type: 'cameras', list: cameraList() });
          for (const c of cameras.values()) send(c.ws, { type: 'director-ready' });
        } else if (msg.role === 'camera') {
          const id = ID_RE.test(msg.id) ? msg.id : Math.random().toString(36).slice(2, 12);
          const old = cameras.get(id);
          if (old && old.ws !== ws) old.ws.close(4001, 'reconnected elsewhere');
          role = 'camera';
          camId = id;
          const name = cleanName(msg.name);
          cameras.set(id, { ws, name });
          send(ws, { type: 'welcome', id });
          send(director, { type: 'camera-joined', id, name });
          if (director) send(ws, { type: 'director-ready' });
        }
        return;
      }

      if (msg.type === 'signal' && role) {
        if (role === 'camera') {
          send(director, { type: 'signal', from: camId, data: msg.data });
        } else if (role === 'director') {
          const target = cameras.get(msg.to);
          if (target) send(target.ws, { type: 'signal', from: 'director', data: msg.data });
        }
        return;
      }

      if (msg.type === 'rename' && role === 'camera') {
        const c = cameras.get(camId);
        if (c && c.ws === ws) {
          c.name = cleanName(msg.name);
          send(director, { type: 'camera-renamed', id: camId, name: c.name });
        }
      }
    });

    ws.on('close', () => {
      if (role === 'director' && director === ws) {
        director = null;
        for (const c of cameras.values()) send(c.ws, { type: 'director-gone' });
      }
      if (role === 'camera') {
        const c = cameras.get(camId);
        if (c && c.ws === ws) {
          cameras.delete(camId);
          send(director, { type: 'camera-left', id: camId });
        }
      }
    });
  });

  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, 15000);
  wss.on('close', () => clearInterval(beat));

  return wss;
}
