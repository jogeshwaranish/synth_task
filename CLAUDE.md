# CLAUDE.md: Utsav Live

Multi-camera event streaming studio. Node (ESM, no build step) + vanilla browser JS.

- `server/`: express HTTPS, `ws` signaling (`/ws`) and ingest (`/ingest`) → ffmpeg.
- `public/js/director/`: compositor, effects, synth, audio, cameras, streaming, presets.
- `public/js/camera.js`: phone camera page.
- Never log the stream key; route ffmpeg output through `redact()`. Keep `validateConfig` strict because its values reach ffmpeg args.
- Tests: `npm test` (node:test). Browser flow: run `npm start` and drive it with Playwright using Chromium's fake media flags.
