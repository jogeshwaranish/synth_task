# 🪔 Utsav Live

A multi-camera live-streaming studio for housewarmings (Griha Pravesh), pujas, weddings, birthdays and other events.
Your **laptop is the control room**. Any **phone on the same Wi-Fi becomes a camera** after you scan a QR code; no app install needed.
Switch between cameras, add festive effects and graphics, play a soundboard, and stream **straight to YouTube**.
You don't need OBS or VDO.Ninja.

```
 📱 Phone (Entrance) ─┐
 📱 Phone (Puja)     ─┼─ Wi-Fi / WebRTC ─▶ 💻 Director console ──▶ ffmpeg ──▶ YouTube Live
 📱 Phone (Wide)     ─┘   (local network)    switch · effects ·          └──▶ recording.mkv
                                             soundboard · graphics
```

## Features

- **Multi-camera switching**: as many phones as your Wi-Fi handles (3–4 at 1080p is comfortable). Cut, Fade, Dip (saffron), Flash or Wipe.
- **Tally lights**: the phone's screen border turns **red** when it's live and **green** when it's cued next, so whoever holds it knows.
- **Layouts**: full screen, picture-in-picture, or side-by-side split. Portrait phones get a blurred-fill background automatically.
- **One-tap "Moments"**: Grand entry (petals + shankh + title), Puja begins, Aarti, Milk boils over, Blessings (akshat), Celebration, Ta-da!, Sweet moment, Birthday, Oops!. They're all defined as data in `public/js/director/presets.js`, so you can edit them.
- **Effects**: flower-petal shower, akshat (rice) shower, confetti, fireworks, balloons, hearts, sparkles, and big animated text.
- **Graphics**: toran of mango leaves and marigolds with bells, rangoli corners, a row of flickering diyas, a name strip (lower third), a scrolling ticker, a corner title, a clock, a LIVE badge, and a "starting soon" title card.
- **Looks**: Natural, Warm, Vivid, Dreamy, B&W, Vintage.
- **Soundboard**: shankh, temple bell, aarti ghanti, dhol, shehnai, applause, ta-da, air horn, drum roll, cymbal, ba-dum-tss, sad trombone, wolf whistle, whoosh, ding, boing. All are synthesized in the browser, so there are no copyright issues. You can also **upload your own clips**.
- **Audio mixer**: camera mics follow the live camera (or mix all of them with per-camera sliders), a soundboard level, a limiter so nothing clips on YouTube, and a choice of what you hear on the laptop.
- **YouTube streaming**: H.264/AAC with keyframes every 2 s and a constant bitrate, as YouTube recommends. 720p, 1080p30, 1080p60 or 1440p.
- **Local recording** saved alongside the stream. If YouTube drops, the recording keeps going.
- If the live camera disconnects, the console switches to another camera after 3 s instead of showing a dead frame.

## Setup (one time)

You need **Node.js 18+** and **ffmpeg** on the laptop.

```bash
# macOS:   brew install node ffmpeg
# Windows: winget install OpenJS.NodeJS Gyan.FFmpeg
# Linux:   sudo apt install nodejs npm ffmpeg
npm install
```

(If you can't install ffmpeg, `npm install` also tries to fetch a bundled copy via `ffmpeg-static`.)

## Running an event

1. `npm start` on the laptop. It prints the director and camera links.
2. Open **https://localhost:8443** in **Chrome or Edge** on the laptop. The first time, click *Advanced → Proceed*. The certificate is self-signed and belongs to your own laptop.
3. Click **📱 Add a camera** and scan the QR code with each phone. The phones must be on the same Wi-Fi. Accept the warning, name the camera ("Puja", "Entrance", "Wide"), pick the lens and tap **Start camera**.
4. Click a camera tile to put it live. Use the Moments, Effects, Graphics and Soundboard while you run the event.
5. Click **Go Live**, paste your stream key from **YouTube Studio → Create → Go live → Stream**, pick a quality and start.
6. In YouTube Studio, wait for the preview to appear (about 10 s), then press **Go live** there if auto-start is off.

### Keyboard shortcuts

| Key | Action |
|---|---|
| `1`–`8` | Put camera 1–8 live |
| `9` / `0` | Title card / picture source |
| `Space` | Take the cued source |
| `Q` … `;` | Soundboard pads (press again to stop) |
| `Z X C V B N M , . /` | Moments |
| `Esc` | Clear effects and stop all sounds |

## Getting the best quality

- **Upload speed**: 1080p30 needs about 8 Mbps of steady upload, 1080p60 about 15, 1440p about 20. Test at fast.com before the event.
- **Wire the laptop** with Ethernet if you can, and put the router close to the phones. All cameras share the Wi-Fi.
- **Phones**: plug them into power, turn on Do Not Disturb, clean the lens, and lock rotation in landscape. 1080p30 on the phone is the best balance. Use 4K only on strong Wi-Fi.
- **Laptop**: plug in power and keep the director tab visible. It keeps running in a background tab, but Chrome gives visible tabs more resources. If the status bar warns "laptop can't keep up", choose a lower quality or use a hardware encoder:
  ```bash
  VIDEO_ENCODER=h264_videotoolbox npm start   # Mac
  VIDEO_ENCODER=h264_nvenc npm start          # NVIDIA
  VIDEO_ENCODER=h264_qsv npm start            # Intel
  ```
- **Audio**: phone voice processing is off by default because it sounds better for music, bells and chanting. For a single speaker in a noisy room, turn on "Voice cleanup" on that phone. Use headphones if you monitor the full program mix, to avoid feedback.

## Configuration

| Env var | Default | Meaning |
|---|---|---|
| `PORT` | `8443` | HTTPS port |
| `FFMPEG_PATH` | auto | Path to ffmpeg |
| `VIDEO_ENCODER` | `libx264` | ffmpeg video encoder |
| `X264_PRESET` | `veryfast` | x264 speed/quality (`faster`, `medium` …) |
| `RECORD_DIR` | `./recordings` | Where recordings go |

Recordings are `.mkv`, which survives crashes. To convert one to MP4: `ffmpeg -i in.mkv -c copy out.mp4`.

## How it works

- `server/`: Node HTTPS server. `signaling.js` relays the WebRTC handshake between phones and the director (video never passes through the server). `streamer.js` receives the finished program from the browser and runs ffmpeg. `net.js` creates the self-signed LAN certificate that phone cameras require.
- `public/camera.html`: the phone page. getUserMedia → WebRTC, high LAN bitrate, keeps the screen awake, shows the tally.
- `public/director.html` + `public/js/director/`: `compositor.js` (canvas program output), `effects.js` (all graphics drawn in code), `synth.js` (synthesized sounds), `audio.js` (mixer), `cameras.js` (WebRTC receive), `streaming.js` (MediaRecorder → server), `presets.js` (Moments).

Security notes: the stream key is sent only to your own laptop and is never written to disk or logs (it's redacted). It's saved in the browser only if you tick "Remember". Anyone on your Wi-Fi can open the pages, so use a private network.

## Development

```bash
npm test     # unit tests for config validation, ffmpeg args, key redaction
```
