import test from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig, buildArgs, redact, parseStats } from '../server/streamer.js';
import { cleanName } from '../server/signaling.js';

test('validateConfig builds a YouTube target and clamps numbers', () => {
  const cfg = validateConfig({ streamKey: 'abcd-1234-efgh', fps: 999, videoKbps: 50 });
  assert.equal(cfg.rtmpTarget, 'rtmp://a.rtmp.youtube.com/live2/abcd-1234-efgh');
  assert.equal(cfg.fps, 60);
  assert.equal(cfg.videoKbps, 1000);
});

test('validateConfig rejects injection attempts', () => {
  assert.throws(() => validateConfig({ streamKey: 'abc; rm -rf /' }));
  assert.throws(() => validateConfig({ streamKey: 'abcd', server: 'file:///etc/passwd' }));
  assert.throws(() => validateConfig({ streamKey: 'abcd', server: 'rtmp://x.com/a|[f=matroska]/tmp/x' }));
  assert.throws(() => validateConfig({}));
});

test('record-only config writes a local mkv', () => {
  const cfg = validateConfig({ record: true }, new Date('2026-12-06T10:20:30Z'));
  assert.equal(cfg.recordFile, 'utsav-2026-12-06-10-20-30.mkv');
  const args = buildArgs(cfg, { recordDir: 'rec' });
  assert.deepEqual(args.slice(-3), ['-f', 'matroska', 'rec/utsav-2026-12-06-10-20-30.mkv']);
});

test('stream + record uses tee with keyframes every 2 seconds', () => {
  const cfg = validateConfig({ streamKey: 'key-1234', record: true, fps: 30, videoKbps: 6000 });
  const args = buildArgs(cfg, { recordDir: 'rec', encoder: 'libx264' });
  assert.equal(args[args.indexOf('-g') + 1], '60');
  assert.equal(args[args.indexOf('-b:v') + 1], '6000k');
  assert.ok(args.includes('tee'));
  assert.match(args.at(-1), /^\[f=flv.*onfail=ignore\]rtmp:\/\/a\.rtmp\.youtube\.com\/live2\/key-1234\|\[f=matroska\]rec\//);
});

test('redact hides the stream key', () => {
  const cfg = validateConfig({ streamKey: 'secret-key-99' });
  assert.equal(redact('pushing to rtmp://a/live2/secret-key-99 now', cfg), 'pushing to rtmp://a/live2/**** now');
});

test('parseStats reads ffmpeg progress lines', () => {
  const s = parseStats('frame= 1234 fps= 30 q=21.0 size=   10240kB time=00:00:41.13 bitrate=6012.3kbits/s speed=1.01x');
  assert.deepEqual(s, { frame: 1234, fps: 30, time: '00:00:41.13', kbps: 6012.3, speed: 1.01 });
  assert.equal(parseStats('random warning'), null);
});

test('cleanName strips markup and control characters', () => {
  assert.equal(cleanName('<b>Puja</b>\u0007 room'), 'bPuja/b room');
  assert.equal(cleanName('   '), 'Camera');
});
