// Phone/laptop camera: captures video+audio and sends it over WebRTC
// directly to the director console on the same Wi-Fi.
import { Signal } from './signal.js';

const $ = (id) => document.getElementById(id);
const store = window.localStorage;

const camId = store.getItem('utsav.camId') || (() => {
  const id = 'cam-' + Math.random().toString(36).slice(2, 10);
  store.setItem('utsav.camId', id);
  return id;
})();

$('name').value = store.getItem('utsav.camName') || '';
$('quality').value = store.getItem('utsav.quality') || $('quality').value;

let stream = null;
let pc = null;
let started = false;
let directorReady = false;
let micOn = true;
let wakeLock = null;
let facing = 'environment';

const signal = new Signal(() => ({ type: 'hello', role: 'camera', id: camId, name: $('name').value || 'Camera' }));

function setBadge(text, cls = '') {
  $('badge').textContent = text;
  $('badge').className = 'badge ' + cls;
}

function qualitySpec() {
  const [res, fps] = $('quality').value.split('@');
  const [w, h] = res.split('x').map(Number);
  return { w, h, fps: Number(fps) };
}

// Bitrate ceiling for the LAN hop. Wi-Fi at home easily carries this; the
// final YouTube bitrate is set separately on the director.
function maxBitrate({ h, fps }) {
  if (h >= 2160) return 25_000_000;
  if (h >= 1080) return fps > 30 ? 14_000_000 : 10_000_000;
  return 5_000_000;
}

async function listDevices() {
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  const sel = $('device');
  const keep = sel.value;
  sel.innerHTML = '';
  for (const [v, label] of [['facing:environment', 'Back camera'], ['facing:user', 'Front camera (selfie)']]) {
    sel.add(new Option(label, v));
  }
  devices.forEach((d, i) => { if (d.label) sel.add(new Option(d.label || `Camera ${i + 1}`, 'id:' + d.deviceId)); });
  sel.value = keep || store.getItem('utsav.device') || 'facing:environment';
  if (!sel.value) sel.value = 'facing:environment';
}

async function getMedia() {
  const q = qualitySpec();
  const choice = $('device').value || 'facing:environment';
  const video = {
    width: { ideal: q.w }, height: { ideal: q.h }, frameRate: { ideal: q.fps },
  };
  if (choice.startsWith('id:')) video.deviceId = { exact: choice.slice(3) };
  else { facing = choice.slice(7); video.facingMode = { ideal: facing }; }
  const cleanup = $('cleanup').checked;
  const audio = $('mic').checked ? {
    echoCancellation: cleanup, noiseSuppression: cleanup, autoGainControl: cleanup,
    channelCount: { ideal: 2 }, sampleRate: { ideal: 48000 },
  } : false;
  const s = await navigator.mediaDevices.getUserMedia({ video, audio });
  const vt = s.getVideoTracks()[0];
  if (vt) vt.contentHint = 'motion';
  s.getAudioTracks().forEach((t) => { t.contentHint = 'music'; t.enabled = micOn; });
  return s;
}

function tuneSender(sender) {
  if (sender.track?.kind !== 'video') return;
  const p = sender.getParameters();
  if (!p.encodings || !p.encodings.length) p.encodings = [{}];
  p.encodings[0].maxBitrate = maxBitrate(qualitySpec());
  p.encodings[0].maxFramerate = qualitySpec().fps;
  // Safari rejects the whole call if it dislikes degradationPreference, so
  // retry without it rather than silently losing the bitrate setting.
  p.degradationPreference = 'maintain-resolution';
  sender.setParameters(p).catch(() => {
    const q = sender.getParameters();
    if (!q.encodings || !q.encodings.length) return;
    q.encodings[0].maxBitrate = maxBitrate(qualitySpec());
    q.encodings[0].maxFramerate = qualitySpec().fps;
    sender.setParameters(q).catch(() => {});
  });
}

async function connectToDirector() {
  if (!started || !directorReady || !stream) return;
  pc?.close();
  const conn = new RTCPeerConnection({ iceServers: [] }); // same LAN: no STUN/TURN needed
  pc = conn;
  for (const t of stream.getTracks()) conn.addTrack(t, stream);
  conn.onicecandidate = (e) => {
    if (e.candidate) signal.send({ type: 'signal', data: { kind: 'ice', candidate: e.candidate } });
  };
  conn.onconnectionstatechange = () => {
    if (pc !== conn) return;
    const st = conn.connectionState;
    if (st === 'connected') { setBadge('Connected · standby'); conn.getSenders().forEach(tuneSender); }
    else if (st === 'failed') { setBadge('Connection failed · retrying'); setTimeout(connectToDirector, 1500); }
    else if (st === 'disconnected') setBadge('Reconnecting…');
  };
  const offer = await conn.createOffer();
  await conn.setLocalDescription(offer);
  signal.send({ type: 'signal', data: { kind: 'offer', sdp: conn.localDescription } });
  setBadge('Connecting to director…');
}

function setTally(state) {
  $('tally').className = 'tally ' + state;
  if (state === 'program') setBadge('● LIVE', 'live');
  else if (state === 'preview') setBadge('Next up', 'next');
  else if (pc?.connectionState === 'connected') setBadge('Connected · standby');
  if (state === 'program' && navigator.vibrate) navigator.vibrate(120);
}

signal.addEventListener('message', async ({ detail: msg }) => {
  if (msg.type === 'director-ready') { directorReady = true; connectToDirector(); }
  else if (msg.type === 'director-gone') { directorReady = false; setTally('off'); setBadge('Waiting for director…'); }
  else if (msg.type === 'signal') {
    const d = msg.data || {};
    if (d.kind === 'answer' && pc) await pc.setRemoteDescription(d.sdp).catch(console.warn);
    else if (d.kind === 'ice' && pc) await pc.addIceCandidate(d.candidate).catch(() => {});
    else if (d.kind === 'tally') setTally(d.state);
  }
});
signal.addEventListener('close', () => { directorReady = false; if (started) setBadge('Server lost · reconnecting…'); });
signal.addEventListener('open', () => { if (started) setBadge('Waiting for director…'); });

async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
}
document.addEventListener('visibilitychange', () => { if (started && document.visibilityState === 'visible') keepAwake(); });

async function start() {
  store.setItem('utsav.camName', $('name').value);
  store.setItem('utsav.quality', $('quality').value);
  store.setItem('utsav.device', $('device').value);
  // Release the current camera first: iPhones (and many Androids) can't open a
  // second camera while one is running, so getUserMedia would fail or freeze.
  stream?.getTracks().forEach((t) => t.stop());
  const fresh = await getMedia();
  // Swap tracks in place if we're already connected, otherwise (re)negotiate.
  const senders = pc?.getSenders() || [];
  stream = fresh;
  $('preview').srcObject = stream;
  $('preview').style.transform = facing === 'user' ? 'scaleX(-1)' : '';
  started = true;
  signal.send({ type: 'rename', name: $('name').value || 'Camera' });
  const sameShape = senders.length === stream.getTracks().length &&
    stream.getTracks().every((t) => senders.some((s) => s.track?.kind === t.kind));
  if (pc && pc.connectionState === 'connected' && sameShape) {
    for (const t of stream.getTracks()) {
      const s = senders.find((x) => x.track?.kind === t.kind);
      await s.replaceTrack(t);
      tuneSender(s);
    }
  } else {
    await connectToDirector();
  }
  if (!directorReady) setBadge('Waiting for director…');
  $('setup').classList.add('hidden');
  $('controls').classList.remove('hidden');
  keepAwake();
  listDevices();
}

$('setup').addEventListener('submit', (e) => {
  e.preventDefault();
  start().catch((err) => {
    alert('Could not open the camera: ' + err.message +
      (location.protocol !== 'https:' ? '\nThis page must be opened over https://' : ''));
  });
});
$('settings').onclick = () => { $('setup').classList.toggle('hidden'); };
$('flip').onclick = () => {
  $('device').value = facing === 'user' ? 'facing:environment' : 'facing:user';
  start().catch((e) => alert(e.message));
};
$('muteBtn').onclick = () => {
  micOn = !micOn;
  stream?.getAudioTracks().forEach((t) => { t.enabled = micOn; });
  $('muteBtn').textContent = micOn ? '🎤 On' : '🔇 Off';
};

listDevices().catch(() => {});
setBadge('Tap “Start camera”');
