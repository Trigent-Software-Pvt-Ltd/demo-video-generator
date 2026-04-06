# Demo Video Generator — AI Assistant Instructions

You are helping the user generate narrated demo videos. This toolkit converts a script + web app URL into a production-ready MP4 with synced voiceover, browser recording, and visual highlights.

## Quick reference

- **Generate video**: `node lib/generate-demo.js --config demo-config.json`
- **Generate + audit**: `node lib/generate-demo.js --config demo-config.json --audit`
- **Setup**: `npm run setup`
- **Preview voice**: `edge-tts --voice en-US-RogerNeural --text "Sample" --write-media sample.mp3`

## When the user asks to create a video

1. Check if `demo-config.json` and `segments.json` exist
2. If not, help create them from any script/markdown the user provides
3. Run `npm run generate` (or `node lib/generate-demo.js --config demo-config.json`)
4. Report the output file, duration, and size
5. Suggest running with `--audit` to verify sync

## When converting a script to segments.json

- Each narration block becomes a segment with: `id`, `title`, `url`, `voiceover`, `actions`, `highlights`
- Replace `—` (em dashes) with commas for TTS clarity
- Replace standalone `AI` with `A I` for correct pronunciation
- `highlights` use `{delay, x, y, w, h, dur}` — all in ms and viewport pixels (1920x1080)
- `actions` support `{"type": "scroll", "target": "top|bottom|<number>"}` and `{"type": "click", "target": "Button Text"}`

## Key principles

1. **Early > Late**: Navigate to pages BEFORE the audio mentions them. Use `navigationLeadTime` (default 5s).
2. **Whisper sync**: The pipeline uses Whisper transcription for timestamp-based navigation, not estimated durations.
3. **Highlight boxes > cursor dots**: Glowing amber bounding boxes with breathing animation draw attention effectively.
4. **Audit every build**: Extract frames at 30s intervals to verify alignment. Early is OK, late is never OK.

## Config shape (demo-config.json)

```json
{
  "baseUrl": "https://app-url.com",
  "segmentsFile": "segments.json",
  "outputFile": "demo-final.mp4",
  "voice": "en-US-RogerNeural",
  "audioRate": "-5%",
  "audioSpeedMultiplier": 1.2,
  "openingImages": [{"file": "slide.png", "duration": 10}],
  "navigationLeadTime": 5,
  "scrollLeadTime": 3,
  "videoWidth": 1920,
  "videoHeight": 1080,
  "cursorColor": "255, 160, 0"
}
```

## Segment shape (segments.json)

```json
{
  "id": "section_id",
  "title": "Display Title",
  "url": "/page/path",
  "voiceover": "Narrator text for this segment.",
  "actions": [{"type": "scroll", "target": "top"}],
  "highlights": [{"delay": 0, "x": 200, "y": 300, "w": 800, "h": 150, "dur": 8000}]
}
```

## Prerequisites

Node.js 18+, Python 3.10+, ffmpeg on PATH. Run `npm run setup` to install Playwright, edge-tts, and faster-whisper.

## Troubleshooting

- **Sync issues**: Increase `navigationLeadTime` to 7-10
- **Whisper missing**: `uv pip install faster-whisper` (falls back to estimated timings)
- **Large PNGs slow**: Install `sharp` (`npm install sharp`)
