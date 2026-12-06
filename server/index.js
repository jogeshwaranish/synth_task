// Utsav Live server: serves the director console + camera page over HTTPS,
// relays WebRTC signaling, stores custom soundboard clips, and runs ffmpeg
// to push the program feed to YouTube.
import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import express from 'express';
import QRCode from 'qrcode';
import { lanAddresses, loadOrCreateCert } from './net.js';
import { createSignaling } from './signaling.js';
import { createStreamer, resolveFfmpeg } from './streamer.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8443);
const SOUND_DIR = path.join(ROOT, 'sounds');
const RECORD_DIR = path.resolve(process.env.RECORD_DIR || path.join(ROOT, 'recordings'));
const SOUND_EXT = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.webm', '.flac']);

export function safeSoundName(name) {
  const base = path.basename(String(name || ''));
  const ext = path.extname(base).toLowerCase();
  if (!SOUND_EXT.has(ext)) return null;
  const stem = base.slice(0, -ext.length).replace(/[^A-Za-z0-9 _\-()]/g, '').trim().slice(0, 60);
  return stem ? stem + ext : null;
}

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'no-referrer');
  next();
});
app.use(express.static(path.join(ROOT, 'public'), { extensions: ['html'] }));
app.get('/', (req, res) => res.sendFile(path.join(ROOT, 'public', 'director.html')));
app.get('/camera', (req, res) => res.sendFile(path.join(ROOT, 'public', 'camera.html')));

const urls = () => lanAddresses().map((ip) => `https://${ip}:${PORT}`);

app.get('/api/info', (req, res) => {
  const list = urls();
  res.json({ urls: list, cameraUrl: `${list[0] || `https://localhost:${PORT}`}/camera`, ffmpeg: Boolean(ffmpegPath) });
});

app.get('/api/qr', async (req, res) => {
  const text = String(req.query.text || '');
  if (!urls().some((u) => text.startsWith(u))) return res.status(400).end();
  res.type('image/svg+xml').send(await QRCode.toString(text, { type: 'svg', margin: 1, width: 220 }));
});

fs.mkdirSync(SOUND_DIR, { recursive: true });
app.use('/sounds', express.static(SOUND_DIR));
app.get('/api/sounds', (req, res) => {
  const files = fs.readdirSync(SOUND_DIR).filter((f) => safeSoundName(f) === f).sort();
  res.json(files.map((f) => ({ name: f, url: `/sounds/${encodeURIComponent(f)}` })));
});
app.post('/api/sounds', express.raw({ type: '*/*', limit: '25mb' }), (req, res) => {
  const name = safeSoundName(req.query.name);
  if (!name || !req.body?.length) return res.status(400).json({ error: 'Use an audio file (mp3, wav, ogg, m4a…)' });
  fs.writeFileSync(path.join(SOUND_DIR, name), req.body);
  res.json({ name, url: `/sounds/${encodeURIComponent(name)}` });
});
app.delete('/api/sounds/:name', (req, res) => {
  const name = safeSoundName(req.params.name);
  if (!name) return res.status(400).end();
  fs.rmSync(path.join(SOUND_DIR, name), { force: true });
  res.status(204).end();
});

const ffmpegPath = await resolveFfmpeg();
const server = https.createServer(loadOrCreateCert(path.join(ROOT, '.cert')), app);
const signaling = createSignaling();
const streamer = createStreamer({ recordDir: RECORD_DIR, ffmpegPath: ffmpegPath || 'ffmpeg' });

server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url, 'https://x');
  const target = pathname === '/ws' ? signaling : pathname === '/ingest' ? streamer : null;
  if (!target) return socket.destroy();
  target.handleUpgrade(req, socket, head, (ws) => target.emit('connection', ws, req));
});

server.listen(PORT, '0.0.0.0', () => {
  const list = urls();
  console.log('\n  Utsav Live is running\n');
  console.log(`  Director (this laptop):  https://localhost:${PORT}`);
  for (const u of list) console.log(`  Cameras (phones):        ${u}/camera`);
  if (!ffmpegPath) console.log('\n  ! ffmpeg not found: YouTube streaming/recording disabled. Install ffmpeg or set FFMPEG_PATH.');
  console.log('\n  First visit on each device shows a certificate warning: choose Advanced -> Proceed.\n');
});
