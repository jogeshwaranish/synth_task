// Director console: wires cameras, switcher, effects, soundboard and streaming together.
import { Compositor, FrameClock } from './compositor.js';
import { EFFECTS, textPop } from './effects.js';
import { AudioEngine } from './audio.js';
import { VOICES } from './synth.js';
import { CameraHub } from './cameras.js';
import { Broadcaster } from './streaming.js';
import { PRESETS, QUICK_TEXTS } from './presets.js';

const $ = (id) => document.getElementById(id);
const store = window.localStorage;
const PAD_KEYS = 'qwertyuiopasdfghjkl;'.split('');

// ------------------------------------------------------------------ state
const sources = new Map(); // id -> { kind, name, video?, img?, tile, camId?, online }
const order = [];          // tile order
const comp = new Compositor($('program'), sources);
const audio = new AudioEngine();
const hub = new CameraHub();
const caster = new Broadcaster();
const clock = new FrameClock((now) => comp.render(now), 30);
let transition = 'cut';
let cue = null;
const lastTally = new Map();

// ------------------------------------------------------------------ helpers
function toast(msg, ms = 3500) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), ms);
}
function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------------ source tiles
function keyFor(id) {
  if (id === 'slate') return '9';
  if (id === 'image') return '0';
  const cams = order.filter((x) => x.startsWith('cam:'));
  const i = cams.indexOf(id);
  return i >= 0 && i < 8 ? String(i + 1) : '';
}

function renderTiles() {
  const box = $('sources');
  const sorted = [...order.filter((x) => x.startsWith('cam:')), ...order.filter((x) => !x.startsWith('cam:'))];
  for (const id of sorted) {
    const s = sources.get(id);
    s.tile.querySelector('.key').textContent = keyFor(id) || '·';
    box.appendChild(s.tile);
  }
  updateTally();
}

function addSource(id, src) {
  sources.set(id, src);
  if (!order.includes(id)) order.push(id);
  const tile = el('div', 'tile');
  tile.dataset.id = id;
  src.tile = tile;
  let media;
  if (src.kind === 'camera') {
    media = document.createElement('video');
    Object.assign(media, { muted: true, autoplay: true, playsInline: true });
    src.video = media;
  } else if (src.kind === 'image') {
    media = src.img;
  } else {
    media = el('div', 'slate-thumb');
    media.style.cssText = 'width:100%;height:100%;display:grid;place-items:center;background:radial-gradient(#8a1c1c,#1f0606);font-weight:800;color:#ffc93c;font-size:18px';
    media.textContent = '🪔 Title card';
  }
  tile.appendChild(media);
  const top = el('div', 'tile-top', `<span class="key"></span><span class="name"></span><span class="res"></span>`);
  top.querySelector('.name').textContent = src.name;
  tile.appendChild(top);
  tile.appendChild(el('span', 'badge'));
  const bottom = el('div', 'tile-bottom');
  bottom.innerHTML = '<button class="cue" title="Cue as next (Space to take)">Cue</button><button class="pipbtn" title="Use as picture-in-picture / split camera">PiP</button>';
  if (src.kind === 'camera') {
    bottom.insertAdjacentHTML('beforeend', '<input type="range" class="vol" min="0" max="2" step="0.01" value="1" title="Mic level"><button class="mute" title="Mute this mic">🎤</button><div class="meter"><i></i></div><button class="remove hidden" title="Remove">✕</button>');
    const vol = bottom.querySelector('.vol');
    vol.oninput = () => audio.setCamLevel(src.camId, Number(vol.value));
    const mute = bottom.querySelector('.mute');
    mute.onclick = (e) => {
      e.stopPropagation();
      src.muted = !src.muted;
      audio.setCamMuted(src.camId, src.muted);
      mute.textContent = src.muted ? '🔇' : '🎤';
    };
    bottom.querySelector('.remove').onclick = (e) => { e.stopPropagation(); removeSource(id); };
  }
  bottom.querySelector('.cue').onclick = (e) => { e.stopPropagation(); cue = cue === id ? null : id; updateTally(); };
  bottom.querySelector('.pipbtn').onclick = (e) => { e.stopPropagation(); comp.pip = comp.pip === id ? null : id; if (comp.pip && comp.layout === 'full') setLayout('pip'); updateTally(); };
  bottom.addEventListener('click', (e) => e.stopPropagation());
  bottom.addEventListener('input', (e) => e.stopPropagation());
  tile.appendChild(bottom);
  tile.addEventListener('click', () => takeTo(id));
  renderTiles();
}

function removeSource(id) {
  const s = sources.get(id);
  if (!s) return;
  if (comp.program === id) takeTo('slate');
  if (comp.pip === id) comp.pip = null;
  if (cue === id) cue = null;
  s.tile.remove();
  sources.delete(id);
  order.splice(order.indexOf(id), 1);
  renderTiles();
}

function takeTo(id, type = transition) {
  if (!sources.has(id)) return;
  audio.resume();
  comp.take(id, type, Number($('trMs').value));
  if (cue === id) cue = null;
  updateTally();
}

function updateTally() {
  const onAir = comp.onAirIds();
  for (const [id, s] of sources) {
    s.tile.classList.toggle('program', id === comp.program);
    s.tile.classList.toggle('preview', id === cue);
    s.tile.classList.toggle('pip', id === comp.pip && comp.layout !== 'full');
    s.tile.querySelector('.cue')?.classList.toggle('on', id === cue);
    s.tile.querySelector('.pipbtn')?.classList.toggle('on', id === comp.pip);
    if (s.kind === 'camera') {
      const state = onAir.includes(id) ? 'program' : id === cue ? 'preview' : 'off';
      if (lastTally.get(s.camId) !== state) {
        lastTally.set(s.camId, state);
        hub.tally(s.camId, state);
      }
    }
  }
  audio.setProgramCams(onAir.filter((id) => id.startsWith('cam:')).map((id) => id.slice(4)));
}

addSource('slate', { kind: 'slate', name: 'Title card' });

// ------------------------------------------------------------------ cameras
hub.addEventListener('joined', ({ detail: { id, name } }) => {
  const sid = 'cam:' + id;
  if (sources.has(sid)) {
    const s = sources.get(sid);
    s.online = true;
    s.tile.classList.remove('offline');
    s.tile.querySelector('.remove')?.classList.add('hidden');
    s.tile.querySelector('.name').textContent = s.name = name;
    lastTally.delete(id);
  } else {
    addSource(sid, { kind: 'camera', name, camId: id, online: true });
  }
  toast(`📱 ${name} connected`);
  updateTally();
});

hub.addEventListener('renamed', ({ detail: { id, name } }) => {
  const s = sources.get('cam:' + id);
  if (s) s.tile.querySelector('.name').textContent = s.name = name;
});

hub.addEventListener('stream', ({ detail: { id, stream } }) => {
  const s = sources.get('cam:' + id);
  if (!s) return;
  if (s.video.srcObject !== stream) s.video.srcObject = stream;
  s.video.play().catch(() => {});
  const at = stream.getAudioTracks()[0];
  if (at && s.audioTrackId !== at.id) {
    s.audioTrackId = at.id;
    audio.addCamera(id, stream);
    if (s.muted) audio.setCamMuted(id, true);
    audio.setCamLevel(id, Number(s.tile.querySelector('.vol').value));
  }
  lastTally.delete(id);
  updateTally();
});

hub.addEventListener('left', ({ detail: { id } }) => {
  const sid = 'cam:' + id;
  const s = sources.get(sid);
  if (!s) return;
  s.online = false;
  s.audioTrackId = null;
  s.video.srcObject = null;
  audio.removeCamera(id);
  s.tile.classList.add('offline');
  s.tile.querySelector('.remove')?.classList.remove('hidden');
  toast(`⚠️ ${s.name} disconnected`);
  // If the live camera drops and doesn't come back quickly, cut away gracefully.
  setTimeout(() => {
    if (sources.get(sid)?.online === false && comp.program === sid) {
      const backup = order.find((x) => x.startsWith('cam:') && sources.get(x).online) || 'slate';
      takeTo(backup, 'fade');
      toast(`Switched to ${sources.get(backup).name} because ${s.name} dropped`);
    }
  }, 3000);
});

hub.addEventListener('server', ({ detail: { up } }) => {
  $('serverState').textContent = up ? 'Server connected' : 'Server offline: reconnecting…';
  $('serverState').classList.toggle('ok', up);
});
hub.addEventListener('replaced', () => {
  toast('The director console was opened in another window. This one is now inactive.', 10000);
  $('serverState').textContent = 'Inactive (opened elsewhere)';
});

setInterval(async () => {
  for (const [, s] of sources) {
    if (s.kind !== 'camera' || !s.online) { if (s.kind === 'camera') s.tile.querySelector('.res').textContent = 'offline'; continue; }
    const st = await hub.stats(s.camId);
    const v = s.video;
    if (v.videoHeight) {
      const fps = st?.fps ? Math.round(st.fps) : '';
      const mb = st?.kbps ? ` · ${(st.kbps / 1000).toFixed(1)}M` : '';
      s.tile.querySelector('.res').textContent = `${Math.min(v.videoWidth, v.videoHeight)}p${fps}${mb}`;
    }
  }
}, 2000);

// meters + pad lights
setInterval(() => {
  for (const [, s] of sources) {
    if (s.kind !== 'camera') continue;
    const m = s.tile.querySelector('.meter i');
    if (m) m.style.width = Math.min(100, audio.camLevel(s.camId) * 400) + '%';
  }
  $('pgmMeter').style.width = Math.min(100, audio.programLevel() * 300) + '%';
  for (const pad of document.querySelectorAll('.pad')) pad.classList.toggle('playing', audio.isPlaying(pad.dataset.id));
}, 70);

// ------------------------------------------------------------------ switcher controls
function radio(groupId, attr, fn) {
  const group = $(groupId);
  group.addEventListener('click', (e) => {
    const b = e.target.closest(`button[data-${attr}]`);
    if (!b) return;
    fn(b.dataset[attr]);
  });
}
function mark(groupId, attr, value) {
  for (const b of $(groupId).querySelectorAll(`button[data-${attr}]`)) b.classList.toggle('on', b.dataset[attr] === value);
}
function setLayout(l) {
  comp.layout = l;
  if (l !== 'full' && !comp.pip) {
    comp.pip = order.find((x) => x.startsWith('cam:') && x !== comp.program && sources.get(x).online) || null;
    if (!comp.pip) toast('Press PiP on a second camera tile to choose it');
  }
  mark('layouts', 'layout', l);
  updateTally();
}
function setLook(l) { comp.look = l; mark('looks', 'look', l); }
radio('transitions', 'tr', (v) => { transition = v; mark('transitions', 'tr', v); });
radio('layouts', 'layout', setLayout);
radio('looks', 'look', setLook);
$('takeBtn').onclick = () => { if (cue) takeTo(cue); else toast('Cue a source first (Cue button on a tile)'); };

// ------------------------------------------------------------------ side tabs
document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]');
  if (!b) return;
  for (const x of document.querySelectorAll('.tabs button')) x.classList.toggle('on', x === b);
  for (const p of document.querySelectorAll('.tab')) p.classList.toggle('on', p.dataset.panel === b.dataset.tab);
});

// ------------------------------------------------------------------ moments (presets)
function setOverlay(name, on) {
  comp.setOverlay(name, on);
  const box = document.querySelector(`[data-ov="${name}"]`);
  if (box) box.checked = on;
  store.setItem('ov.' + name, on ? '1' : '0');
}

function runPreset(p, btn) {
  audio.resume();
  for (const fx of p.effects || []) comp.particles.add(EFFECTS[fx]());
  for (const [id, delay] of p.sounds || []) setTimeout(() => audio.play(id), delay);
  if (p.text) comp.particles.add(textPop(p.text.replace('{event}', $('eventTitle').value || 'Welcome!')));
  for (const o of p.overlays || []) setOverlay(o, true);
  if (p.look) setLook(p.look);
  if (btn) { btn.classList.add('flash'); setTimeout(() => btn.classList.remove('flash'), 300); }
}

for (const p of PRESETS) {
  const b = el('button', 'preset', `<span class="em">${p.emoji}</span><span class="nm">${esc(p.name)}</span><kbd>${esc(p.key.toUpperCase())}</kbd>`);
  b.onclick = () => runPreset(p, b);
  p.button = b;
  $('presets').appendChild(b);
}

// ------------------------------------------------------------------ effects
document.querySelector('.fx-grid').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-fx]');
  if (b) comp.particles.add(EFFECTS[b.dataset.fx]());
});
$('clearFx').onclick = () => comp.particles.clear();
function popText(text) { if (text.trim()) comp.particles.add(textPop(text.trim())); }
$('popBtn').onclick = () => popText($('popText').value);
$('popText').addEventListener('keydown', (e) => { if (e.key === 'Enter') popText(e.target.value); });
for (const t of QUICK_TEXTS) {
  $('quickTexts').appendChild(new Option(t));
  const b = el('button', null);
  b.textContent = t;
  b.onclick = () => popText(t);
  $('quickTextBtns').appendChild(b);
}

// ------------------------------------------------------------------ graphics
for (const box of document.querySelectorAll('[data-ov]')) {
  const saved = store.getItem('ov.' + box.dataset.ov);
  if (saved != null) box.checked = saved === '1';
  comp.setOverlay(box.dataset.ov, box.checked);
  box.onchange = () => setOverlay(box.dataset.ov, box.checked);
}
for (const input of document.querySelectorAll('[data-store]')) {
  const k = input.dataset.store;
  const saved = store.getItem('txt.' + k);
  if (saved != null) input.value = saved;
  if (k in comp.text) comp.text[k] = input.value;
  input.addEventListener('input', () => {
    store.setItem('txt.' + k, input.value);
    if (k in comp.text) comp.text[k] = input.value;
  });
}
$('imageFile').onchange = () => {
  const f = $('imageFile').files[0];
  if (!f) return;
  const img = new Image();
  img.onload = () => {
    if (sources.has('image')) removeSource('image');
    addSource('image', { kind: 'image', name: f.name.replace(/\.[^.]+$/, '').slice(0, 30), img });
    toast('Picture added as a source (key 0)');
  };
  img.src = URL.createObjectURL(f);
};

// ------------------------------------------------------------------ audio panel
$('monitor').onchange = () => audio.setMonitor($('monitor').value);
$('audioMode').onchange = () => audio.setFollowVideo($('audioMode').value === 'follow');
$('camBusVol').oninput = () => audio.setCamBusVolume(Number($('camBusVol').value));
$('sfxVol').oninput = () => audio.setSfxVolume(Number($('sfxVol').value));

// ------------------------------------------------------------------ soundboard
const pads = [];
function addPad({ id, name, emoji, custom }) {
  const key = PAD_KEYS[pads.length] || '';
  const b = el('button', 'pad' + (custom ? ' custom' : ''));
  b.dataset.id = id;
  b.innerHTML = `<span class="em">${emoji}</span><span class="nm"></span>${key ? `<kbd>${esc(key.toUpperCase())}</kbd>` : ''}`;
  b.querySelector('.nm').textContent = name;
  b.title = name;
  b.onclick = () => togglePad(id);
  if (custom) {
    const del = el('span', 'del', '✕');
    del.title = 'Delete this sound';
    del.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm(`Delete “${name}”?`)) return;
      await fetch('/api/sounds/' + encodeURIComponent(id), { method: 'DELETE' });
      b.remove();
      pads.splice(pads.findIndex((p) => p.id === id), 1);
    };
    b.appendChild(del);
  }
  pads.push({ id, key });
  $('pads').appendChild(b);
}
function togglePad(id) {
  audio.resume();
  if (audio.isPlaying(id)) { for (const h of [...audio.voices]) if (h.id === id) audio.stop(h); }
  else audio.play(id);
}
for (const v of VOICES) addPad({ id: v.id, name: v.name, emoji: v.emoji });

async function loadCustomSounds() {
  const list = await (await fetch('/api/sounds')).json();
  for (const s of list) {
    try {
      await audio.loadCustom(s.name, s.url);
      if (!pads.some((p) => p.id === s.name)) addPad({ id: s.name, name: s.name.replace(/\.[^.]+$/, ''), emoji: '🎵', custom: true });
    } catch { toast(`Couldn't load ${s.name}`); }
  }
}
loadCustomSounds().catch(() => {});

$('soundFile').onchange = async () => {
  for (const f of $('soundFile').files) {
    const res = await fetch('/api/sounds?name=' + encodeURIComponent(f.name), { method: 'POST', body: f });
    const out = await res.json();
    if (!res.ok) { toast(out.error || 'Upload failed'); continue; }
    try {
      await audio.loadCustom(out.name, out.url);
      if (!pads.some((p) => p.id === out.name)) addPad({ id: out.name, name: out.name.replace(/\.[^.]+$/, ''), emoji: '🎵', custom: true });
    } catch { toast(`${f.name} isn't an audio format this browser can play`); }
  }
  $('soundFile').value = '';
};
$('stopAll').onclick = () => audio.stopAll();

// ------------------------------------------------------------------ add camera dialog
$('addCamBtn').onclick = async () => {
  const info = await (await fetch('/api/info')).json();
  $('camUrl').textContent = info.cameraUrl;
  $('qr').innerHTML = info.urls.length ? await (await fetch('/api/qr?text=' + encodeURIComponent(info.cameraUrl))).text()
    : '<p style="color:#000">No Wi-Fi network found on this laptop.</p>';
  $('camDialog').showModal();
};

// ------------------------------------------------------------------ go live
const dlg = $('streamDialog');
function syncDest() {
  const d = $('dest').value;
  $('customServerRow').classList.toggle('hidden', d !== 'custom');
  $('keyRow').classList.toggle('hidden', d === 'none');
}
$('dest').onchange = syncDest;
$('goLiveBtn').onclick = () => {
  if (caster.live) {
    if (confirm('Stop the live stream?')) caster.stop();
    return;
  }
  $('streamKey').value = store.getItem('streamKey') || '';
  $('rememberKey').checked = Boolean(store.getItem('streamKey'));
  $('dest').value = store.getItem('dest') || $('dest').value;
  $('customServer').value = store.getItem('customServer') || '';
  $('quality').value = store.getItem('quality') || $('quality').value;
  $('streamError').textContent = '';
  syncDest();
  dlg.showModal();
};

$('startStream').onclick = async (e) => {
  e.preventDefault();
  const err = $('streamError');
  err.textContent = '';
  const info = await (await fetch('/api/info')).json();
  if (!info.ffmpeg) { err.textContent = 'ffmpeg is not installed on this laptop (see README).'; return; }
  const dest = $('dest').value;
  const key = $('streamKey').value.trim();
  if (dest !== 'none' && !key) { err.textContent = 'Paste your stream key from YouTube Studio.'; return; }
  const [res, rest] = $('quality').value.split('@');
  const [fps, kbps] = rest.split(':').map(Number);
  const [w, h] = res.split('x').map(Number);
  store.setItem('dest', dest);
  store.setItem('quality', $('quality').value);
  store.setItem('customServer', $('customServer').value);
  if ($('rememberKey').checked) store.setItem('streamKey', key); else store.removeItem('streamKey');

  comp.resize(w, h);
  clock.setFps(fps);
  audio.resume();
  $('startStream').disabled = true;
  try {
    await caster.start({
      canvas: $('program'), fps, audioStream: audio.stream,
      config: {
        server: dest === 'custom' ? $('customServer').value : dest === 'none' ? undefined : dest,
        streamKey: dest === 'none' ? undefined : key,
        record: $('record').checked, fps, videoKbps: kbps, audioKbps: 160,
      },
    });
    dlg.close();
  } catch (ex) {
    err.textContent = ex.message;
  } finally {
    $('startStream').disabled = false;
  }
};

const fmt = (sec) => new Date(sec * 1000).toISOString().slice(11, 19);
caster.addEventListener('started', ({ detail }) => {
  comp.isLive = true;
  $('goLiveBtn').textContent = 'End stream';
  $('goLiveBtn').classList.add('stop');
  $('liveStatus').className = 'live-status live';
  $('liveStatus').textContent = detail.youtube ? 'LIVE · starting…' : 'Recording · starting…';
  toast(detail.youtube ? '🔴 Streaming to YouTube. It can take ~10s to show up in YouTube Studio.' : '⏺ Recording started');
});
caster.addEventListener('stats', ({ detail: s }) => {
  const el2 = $('liveStatus');
  const behind = s.speed != null && s.speed < 0.95 && (Date.now() - caster.startedAt) > 8000;
  el2.className = 'live-status live' + (behind ? ' warn' : '');
  const secs = (Date.now() - caster.startedAt) / 1000;
  el2.textContent = `${fmt(secs)} · ${s.kbps ? (s.kbps / 1000).toFixed(1) + ' Mbps' : '…'} · ${Math.round(s.fps)} fps`
    + (behind ? ' · laptop can\'t keep up, lower quality' : '');
});
caster.addEventListener('warn', ({ detail }) => toast(detail.message));
caster.addEventListener('log', ({ detail }) => console.warn('[ffmpeg]', detail.line));
caster.addEventListener('ended', ({ detail }) => {
  const saved = detail.file ? ` Recording saved in recordings/${detail.file}` : '';
  if (detail.code && detail.code !== 255) toast(`Stream stopped with an error: ${detail.tail?.slice(-1)[0] || 'code ' + detail.code}.${saved}`, 10000);
  else toast(`Stream ended.${saved}`, 6000);
});
caster.addEventListener('stopped', () => {
  comp.isLive = false;
  $('goLiveBtn').textContent = 'Go Live';
  $('goLiveBtn').classList.remove('stop');
  $('liveStatus').className = 'live-status';
  $('liveStatus').textContent = 'Off air';
});
window.addEventListener('beforeunload', (e) => { if (caster.live) { e.preventDefault(); e.returnValue = ''; } });

// ------------------------------------------------------------------ start + hotkeys
$('startBtn').onclick = () => { audio.resume(); $('startOverlay').remove(); };
document.addEventListener('pointerdown', () => audio.resume(), { once: true });

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); $('takeBtn').click(); return; }
  if (k === 'escape') { comp.particles.clear(); audio.stopAll(); return; }
  if (/^[0-9]$/.test(k)) {
    const id = order.find((x) => keyFor(x) === k);
    if (id) takeTo(id);
    return;
  }
  const preset = PRESETS.find((p) => p.key === k);
  if (preset) { runPreset(preset, preset.button); return; }
  const pad = pads.find((p) => p.key === k);
  if (pad) togglePad(pad.id);
});
