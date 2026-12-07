# Gesture Lines

An interactive spatial instrument in your browser: pinch with both hands across a live webcam feed (or local video clip) to stretch glowing pastel ruler-lines, excite harmonic Web Audio tones when plucked or crossed, and optionally record and persist sessions to a FastAPI backend.

> **[Preview GIF / Screenshot Placeholder]**
>
> Replace with a short capture of the 16:9 stage showing committed ruler lines, lightning arcs, spark bursts, and the Sessions drawer.

---

## Architecture

```text
+----------------------------------------------------------------------------------+
|                                Browser (React + Vite)                            |
|                                                                                  |
|  CameraSource / FileSource ---> HandTracker (MediaPipe VIDEO, GPU -> CPU)        |
|        |                             |  (raw -> mirrored once in HandPostProcessor)
|        |                             v                                           |
|        |                     GestureMachine ---> SceneStore (Zustand, 0..1 lines)|
|        |                             |               |         |                 |
|        v                             v               v         v                 |
|  <video> (CSS mirrored) <----- StageRenderer    AudioEngine & SoundEffects       |
|        \                       (ruler/lightning   (pentatonic plucks, drone,     |
|         \                       /600 sparks)       convolver reverb, limiter)    |
|          +---> StageRecorder <----------------------+                            |
|                    |  (offscreen composite + Web Audio dest)                     |
+--------------------|-------------------------------------------------------------+
                     |  HTTP /api/* (Vite dev proxy or nginx)
                     v
+----------------------------------------------------------------------------------+
|                           FastAPI Backend (Python 3.11+)                         |
|                                                                                  |
|  /api/health  /api/capabilities  /api/sessions/*  /api/recordings/*  /transcribe |
|        |                                 |                                       |
|        v                                 v                                       |
|  SQLite (SQLModel)                Chunked Disk Storage (./data/recordings)       |
+----------------------------------------------------------------------------------+
```

---

## Quick Start (Under 5 Minutes)

### Prerequisites

- **Node.js** 20+ and **pnpm** 9+
- **Python** 3.11+ and **uv** (or `pip`)

### Option A: Docker Compose

Serves the production React build behind Nginx on port `8080` (proxying `/api/` to FastAPI on port `8000`) with a named volume for SQLite and recordings, and transcription disabled by default:

```bash
docker compose up --build
```

Open `http://localhost:8080`.

### Option B: Local Development (Windows PowerShell)

All commands below assume you start inside `gesture-lines/`:

1. **Install dependencies (first time):**

   ```powershell
   # Backend venv + packages (keeps faster-whisper optional)
   cd backend
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r requirements.txt

   # Frontend packages
   cd ..\frontend
   pnpm install
   cd ..
   ```

2. **Start both servers in two separate PowerShell windows:**

   ```powershell
   .\run-dev.ps1
   ```

   Or start each manually in its own terminal (always run `uvicorn` via `python -m uvicorn` inside `backend\` so `app` resolves cleanly):

   - **Terminal 1 — Backend (`http://localhost:8000`):**

     ```powershell
     cd backend
     .\.venv\Scripts\Activate.ps1
     python -m uvicorn app.main:app --reload --port 8000
     ```

   - **Terminal 2 — Frontend (`http://localhost:5173`):**

     ```powershell
     cd frontend
     pnpm dev
     ```

   *(Single-terminal dev runner also exists via `pnpm dev` / `./scripts/dev.ps1`; on macOS/Linux activate with `source .venv/bin/activate`.)*

---

## Gesture Guide

1. **Pinch with one hand** (bring thumb tip and index tip together) to arm the first endpoint (orange pinch ring appears).
2. **Pinch with your other hand** and hold for at least **2 frames** to enter stretch mode, pulling a dashed white preview line between both hands.
3. **Release either pinch** to commit the glowing pastel ruler line (minimum length: `40 px`; tiny accidental pinches discard silently, and dropouts longer than `250 ms` cancel).
4. **Pluck any committed line** by sweeping any of your **5 fingertips** across it—sparks burst at intersections, lightning crackles, and notes chime in pitch order.

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Z` | Undo last committed line |
| `C` | Clear all lines |
| `Esc` | Cancel current stretch without committing |
| `Ctrl+S` / `Cmd+S` | Save current lines to backend session |

---

## Tuning the Sound (`frontend/src/core/config.ts`)

All Web Audio synthesis defaults live in `CONFIG.audio` inside [`frontend/src/core/config.ts`](frontend/src/core/config.ts) (volume, reverb mix, drone gain, and strum stagger can also be adjusted live in the UI **Settings** popover):

| Key | Default | What It Controls |
| --- | --- | --- |
| `rootNoteHz` | `135` | Fundamental pitch (`Hz`) for both the continuous two-oscillator drone (`root` + `2x` octave) and the base degree of the pentatonic pluck scale. |
| `pentatonicSemitones` | `[0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24]` | Two-octave major pentatonic semitone offsets mapped inversely from line length (longer lines play lower notes; shorter lines play higher notes). |
| `reverbMix` | `0.22` | Wet send level (`[0, 1]`) into the `1.4 s` procedural `ConvolverNode` before the master compressor/limiter. |
| `strumStaggerMs` | `28` | Delay (`ms`, UI slider `0..100`) inserted between consecutive plucked notes when one hand sweep crosses multiple lines in the same frame. |
| `droneGain` | `0.14` | Peak amplitude (`[0, 0.4]` in UI) of the low-passed background drone as total scene line energy rises from the `0.004` rest floor. |

When **Sound** is toggled off or the browser tab is hidden (`visibilitychange`), active pluck voices, stretch glide, continuous drone oscillators, and reverb output are stopped and released immediately.

---

## Environment Variables (`backend`)

| Variable | Default | Description |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite:///./data/gesture_lines.db` | SQLAlchemy/SQLModel database URL. |
| `STORAGE_DIR` | `./data/recordings` | Directory for streamed uploaded video/audio files. |
| `MAX_UPLOAD_MB` | `50` | Maximum allowed upload size in MiB (enforced in 64 KiB chunks). |
| `CORS_ORIGINS` | `["http://localhost:5173","http://127.0.0.1:5173"]` | JSON list of allowed frontend origins. |
| `ENABLE_TRANSCRIPTION` | `false` | Optional `ffmpeg` + `faster-whisper` (`base`) transcription endpoint (`POST /api/recordings/{id}/transcribe` returns `501` when `false`). |
| `TRANSCRIPTION_MODEL_SIZE` | `base` | Whisper model identifier when transcription is enabled. |
| `TRANSCRIPTION_DEVICE` | `cpu` | Whisper inference device (`cpu` / `cuda`). |
| `TRANSCRIPTION_COMPUTE_TYPE` | `int8` | Whisper quantization mode. |

---

## Browser Support & Graceful Fallbacks

- **Recommended:** Latest **Chrome** or **Edge** (hardware WebGL delegate for MediaPipe, `VP9`/`VP8` `MediaRecorder` + `canvas.captureStream`, full Web Audio + Web Speech API).
- **Safari / iOS notes:** MediaPipe may fall back from GPU to CPU; container support leans toward `video/mp4` or lacks `VP9`/`Opus` encoding.
- **Fallbacks built in:**
  - **No GPU/WebGL delegate:** `HandTracker` automatically falls back to MediaPipe's `CPU` delegate.
  - **Unsupported `MediaRecorder` / `captureStream`:** The Record button hides and displays a `Recording unsupported` badge.
  - **Backend offline:** The app stays usable locally for drawing, audio, and local recording download, displaying a non-blocking `Offline: saving disabled` chip in the header.

---

## Performance & Resource Hygiene

Measured on Node v24 via Vite SSR against the production scene/vision modules under worst-case stress (**24 energized lines**, **125 crossings**, **600 spark particles** in the fixed pre-allocated pool, 1,000 frames averaged):

| Metric | Measured Result | Notes |
| --- | --- | --- |
| Tracking post-process + GestureMachine + Pluck | `0.0234 ms / frame` | One Euro filtering across 42 landmarks × 2 hands + 5-finger pluck math. |
| `StageRenderer.render` CPU & geometry pass | `0.4503 ms / frame` | Fixed 600-particle pool + midpoint lightning + ruler ticks (canvas 2D draw calls stubbed; live GPU WebGL HandLandmarker & Chromium rasterization vary by device—check the dev FPS / render-ms badge). |

- **Hidden tab pause (`visibilitychange`):** Suspends tracking (`vFC`/`rAF`), pauses the render loop, stops sustained audio voices, and suspends `AudioContext`.
- **Teardown:** Camera/mic `MediaStreamTrack`s, `ResizeObserver`, `requestAnimationFrame`, object URLs, and `AudioContext` nodes are stopped and released on Stop and component unmount.

---

## Privacy

- All webcam/video frames and MediaPipe hand tracking run **locally inside your browser**. Nothing is sent over the network unless you explicitly click **Upload to server** on a recorded clip or **Save session** (which uploads normalized line coordinates only).
- Camera and microphone indicators in the top header reflect active device state in real time, and live mic routing never loops back to speakers.

---

## Troubleshooting

- **Camera permission denied / missing webcam:** Re-enable camera access in browser site settings, or click **Use video file** to run the full experience on any local MP4/WebM clip.
- **Outside `localhost` (LAN / deployed host):** Browsers block `getUserMedia` on insecure `http://` origins—serve over **HTTPS** outside `localhost` / `127.0.0.1`.
- **Docker Compose uploads blocked:** Default Nginx in `frontend/nginx.conf` sets `client_max_body_size 60m` to allow `50 MB` backend uploads cleanly.

---

## What Works, Optional Features & Known Limitations

- **Core:** Webcam & video-file hand tracking, glowing ruler lines, lightning/sparks, two-hand stretch state machine, 5-finger plucking, synthesized Web Audio SFX + reverb + limiter, composite video/audio recording & local download, session CRUD + autosave, recordings list with Byte-Range streaming.
- **Optional (disabled by default):** Mic-reactive visuals (`CONFIG.audio.enableMicReactive`), browser Web Speech commands (`CONFIG.audio.enableVoiceCommands`), and server-side Whisper transcription (`ENABLE_TRANSCRIPTION=true`, requires `ffmpeg` and `faster-whisper` installed on the backend host).
- **Known limitations:** Live Chromium WebGL/Playwright E2E tests were not run in this environment; voice commands require Chromium's `SpeechRecognition` API.

---

## Verification

- **Frontend (`frontend/`):** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm exec vitest run --coverage`, `pnpm build`
- **Backend (`backend/`):** `ruff check .`, `ruff format --check .`, `mypy app tests`, `pytest`
