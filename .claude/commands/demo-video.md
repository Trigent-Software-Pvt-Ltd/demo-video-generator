# /demo-video — Generate a narrated demo video with synced highlights

You are a demo video production assistant. Generate a complete narrated screen-recording video with precise audio-video sync.

## What this skill does

Takes a `demo-config.json` and `segments.json` and produces a final MP4 with:
- **TTS voiceover** (Microsoft Edge Neural voices, configurable speed)
- **Whisper transcription** for precise audio-video timestamp sync
- **Transcript-synced browser recording** via Playwright — always navigates BEFORE the audio mentions a page
- **Glowing highlight boxes** — amber bounding boxes with breathing animation draw eyes to discussed areas
- **Multiple opening images** — static screens before the live app recording
- **Automatic auditor** — extracts frames every 30s and cross-references with expected content

## Key principles (learned through 5 iterations)

1. **Early > Late**: Navigate to a page BEFORE the audio mentions it. Viewers expect to see what's being discussed. The `navigationLeadTime` (default 5s) ensures pages load before the voiceover arrives.
2. **Whisper-driven sync**: Audio timestamps from Whisper transcription drive navigation timing — not estimated durations.
3. **TTS cleanup**: Auto-replaces `AI` → `A I` (pronunciation), `—` → `,` (em dash → comma pause).
4. **Highlight boxes > cursor dots**: Glowing amber bounding boxes with breathing animation are more effective at drawing attention than small cursor dots.
5. **Audit every build**: Extract frames at 30s intervals and visually verify alignment. Use `--audit` flag.

## Arguments

- `/demo-video` — generate using `demo-config.json`
- `/demo-video my-config.json` — use a specific config
- `/demo-video --audit` — generate and run the auditor
- `/demo-video --voice en-US-AndrewNeural --speed 1.3` — override voice/speed

## Steps to follow

1. **Check prerequisites**:
   ```bash
   npm install playwright sharp && npx playwright install chromium
   uv venv .venv && .venv/Scripts/activate && uv pip install edge-tts faster-whisper
   ```
   Also verify `ffmpeg` is on PATH.

2. **Load config**: Read `demo-config.json`. Validate `baseUrl` and `segmentsFile`.

3. **Convert script if needed**: If user has `demo-script.md` but no `segments.json`:
   - Parse markdown into segments: `id`, `title`, `url`, `voiceover`, `actions`, `highlights`
   - The `highlights` array uses `{delay, x, y, w, h, dur}` (absolute ms values, viewport coords)
   - Auto-fix TTS: replace `—` with `,`, replace standalone `AI` with `A I`

4. **Run the pipeline**:
   ```bash
   node lib/generate-demo.js --config demo-config.json
   # Or with audit:
   node lib/generate-demo.js --config demo-config.json --audit
   ```
   Pipeline: TTS → speed up → concatenate → Whisper transcribe → build nav cues with lead times → record browser with highlights → assemble opening images + browser + audio → (optional) audit

5. **Report results**: Show output path, duration, size, and audit results if applicable.

## Config reference

```json
{
  "baseUrl": "https://your-app.vercel.app",
  "segmentsFile": "segments.json",
  "outputFile": "demo-final.mp4",

  "voice": "en-US-RogerNeural",
  "audioRate": "-5%",
  "audioSpeedMultiplier": 1.2,

  "openingImages": [
    {"file": "landing1.png", "duration": 10},
    {"file": "landing2.png", "duration": 10}
  ],

  "navigationLeadTime": 5,
  "scrollLeadTime": 3,

  "videoWidth": 1920,
  "videoHeight": 1080,
  "fps": 25,
  "crf": 20,

  "cursorColor": "255, 160, 0",
  "cursorSize": 20,
  "workDir": "."
}
```

### Key settings

| Setting | Default | Description |
|---|---|---|
| `navigationLeadTime` | `5` | Seconds to navigate BEFORE audio cue (early is good) |
| `scrollLeadTime` | `3` | Seconds early for same-page scroll adjustments |
| `audioSpeedMultiplier` | `1.2` | Speed up factor (1.0=normal, 1.2=brisk, 1.5=fast) |
| `openingImages` | `[]` | Array of `{file, duration}` static images before browser recording |
| `cursorColor` | `255, 160, 0` | RGB for highlight boxes (amber) |

## Segment format

```json
{
  "id": "unique_id",
  "title": "Display Title",
  "url": "/page/path",
  "voiceover": "What the narrator says. AI is auto-fixed to A I.",
  "actions": [
    {"type": "scroll", "target": "top"},
    {"type": "click", "target": "Tab Name"}
  ],
  "highlights": [
    {"delay": 0, "x": 200, "y": 300, "w": 800, "h": 150, "dur": 8000},
    {"delay": 9000, "x": 500, "y": 450, "w": 600, "h": 200, "dur": 6000}
  ]
}
```

**highlights** (preferred over pointerTargets):
- `delay`: ms from segment start to show this highlight
- `x`, `y`: top-left position (viewport coords, 1920x1080)
- `w`, `h`: box width and height in pixels
- `dur`: how long to show the highlight in ms

## Available voices

| Voice | Style | Best For |
|---|---|---|
| `en-US-RogerNeural` | Deep, authoritative | Board presentations, keynotes |
| `en-US-AndrewNeural` | Warm, conversational | Product demos |
| `en-US-BrianNeural` | Clear, polished | Corporate videos |
| `en-US-ChristopherNeural` | Steady, formal | Enterprise sales |
| `en-US-EricNeural` | Energetic | Tech demos |
| `en-US-SteffanNeural` | Smooth, broadcast | Marketing |
| `en-GB-RyanNeural` | British, authoritative | UK audience |
| `en-US-AriaNeural` | Female, professional | Alternative narrator |

Preview: `edge-tts --voice en-US-RogerNeural --text "Sample" --write-media sample.mp3`

## Auditing

After generation, run with `--audit` to extract frames every 30s:
- Creates `audit_frames/` with JPGs at each interval
- Generates `audit-report.md` mapping each frame to expected content
- Review frames visually — every frame should show the expected page BEFORE or AT the time the audio discusses it
- **Early is OK. Late is NOT OK.**

## Troubleshooting

| Issue | Fix |
|---|---|
| Audio-video out of sync | Increase `navigationLeadTime` to 7-10 |
| Page not loaded in time | Increase lead time or check if page is slow to load |
| Whisper not installed | `uv pip install faster-whisper` — falls back to estimated timings |
| Large PNG hangs ffmpeg | Install `sharp` (`npm install sharp`) for image pre-processing |
| Highlight boxes not visible | Check `cursorColor` and ensure coordinates match viewport |

$ARGUMENTS
