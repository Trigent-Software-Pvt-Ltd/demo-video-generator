# Demo Video Generator

Generate narrated screen-recording demo videos with AI voiceover, Whisper-synced browser automation, and visual highlight overlays.

**Give it a URL, a script, and a config — get a production-ready MP4.**

https://github.com/user/demo-video-generator

---

## What it does

1. **Converts your script** into natural TTS voiceover (15+ voice options)
2. **Records your web app** via Playwright, navigating through pages automatically
3. **Syncs video to audio** using Whisper transcription timestamps
4. **Highlights key areas** with glowing bounding boxes as the narrator discusses them
5. **Adds opening images** (landing screens, infographics) before the live recording
6. **Outputs a single MP4** ready to share

**Key principle: The viewer always sees the page *before* the narrator talks about it.**

---

## Quick Start

```bash
# Clone
git clone https://github.com/user/demo-video-generator.git
cd demo-video-generator

# Install
npm run setup

# Edit your config
cp demo-config.example.json demo-config.json
# Edit demo-config.json with your app URL
# Edit segments.json with your script

# Generate
npm run generate
```

Output: `demo-final.mp4`

---

## Prerequisites

| Tool | Version | Install |
|---|---|---|
| Node.js | 18+ | [nodejs.org](https://nodejs.org) |
| Python | 3.10+ | [python.org](https://python.org) or `uv` |
| ffmpeg | any | [ffmpeg.org](https://ffmpeg.org) |

The `npm run setup` command handles the rest (Playwright, edge-tts, faster-whisper).

---

## Configuration

### `demo-config.json`

```json
{
  "baseUrl": "https://your-app.com",
  "segmentsFile": "segments.json",
  "outputFile": "demo-final.mp4",

  "voice": "en-US-RogerNeural",
  "audioRate": "-5%",
  "audioSpeedMultiplier": 1.2,

  "openingImages": [
    {"file": "intro-slide.png", "duration": 10}
  ],

  "navigationLeadTime": 5,
  "scrollLeadTime": 3,

  "videoWidth": 1920,
  "videoHeight": 1080,
  "cursorColor": "255, 160, 0"
}
```

### `segments.json`

```json
[
  {
    "id": "intro",
    "title": "Introduction",
    "url": "/dashboard",
    "voiceover": "This is what your CEO sees on Monday morning.",
    "actions": [{"type": "scroll", "target": "top"}],
    "highlights": [
      {"delay": 0, "x": 300, "y": 150, "w": 900, "h": 120, "dur": 8000}
    ]
  }
]
```

Each segment = one narration block + one screen view. The generator navigates to the `url`, performs `actions`, shows `highlights`, and records while the voiceover plays.

---

## Using with AI Coding Tools

This toolkit works with **any** AI coding assistant. Each tool has its own instruction format:

### Claude Code
```bash
# Built-in slash command
/demo-video

# Or with options
/demo-video --audit
```
Instructions are in `.claude/commands/demo-video.md`

### Cursor
Instructions are in `.cursor/rules/demo-video.mdc`

### Windsurf
Instructions are in `.windsurf/rules/demo-video.md`

### GitHub Copilot
Instructions are in `.github/copilot-instructions.md`

### Any other AI tool
Point it at `INSTRUCTIONS.md` in the repo root — it contains the full context.

### No AI tool (standalone CLI)
```bash
node lib/generate-demo.js --config demo-config.json
node lib/generate-demo.js --config demo-config.json --audit
```

---

## Voices

| Voice | Style |
|---|---|
| `en-US-RogerNeural` | Deep, authoritative (default) |
| `en-US-AndrewNeural` | Warm, conversational |
| `en-US-BrianNeural` | Clear, polished |
| `en-US-EricNeural` | Energetic |
| `en-GB-RyanNeural` | British, authoritative |
| `en-US-AriaNeural` | Female, professional |

Preview: `edge-tts --voice en-US-RogerNeural --text "Hello world" --write-media sample.mp3`

---

## Auditing

Always verify sync after generation:

```bash
node lib/generate-demo.js --config demo-config.json --audit
```

Extracts frames every 30s into `audit_frames/` with a report. **Early is OK. Late is never OK.**

---

## How it works (pipeline)

```
segments.json
    ↓
[1] TTS Audio Generation (edge-tts, per segment)
    ↓
[2] Speed Adjustment (ffmpeg atempo)
    ↓
[3] Audio Concatenation (ffmpeg concat)
    ↓
[4] Whisper Transcription (faster-whisper, word timestamps)
    ↓
[5] Navigation Cue Builder (timestamps - leadTime = early navigation)
    ↓
[6] Playwright Browser Recording (navigate + highlight boxes)
    ↓
[7] Opening Image Clips (sharp resize + ffmpeg)
    ↓
[8] Final Assembly (concat clips + merge audio → MP4)
    ↓
[9] Audit (optional: extract frames, verify alignment)
```

---

## License

MIT
