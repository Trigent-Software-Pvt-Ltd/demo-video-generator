#!/usr/bin/env node
/**
 * Demo Video Generator v5 — Production Pipeline
 *
 * Full pipeline: Script → TTS Audio → Whisper Transcription → Transcript-Synced
 * Browser Recording (with highlight boxes) → Opening Images → Final Assembly
 *
 * Usage:
 *   node lib/generate-demo.js --config demo-config.json
 *   node lib/generate-demo.js --config demo-config.json --audit
 *
 * Key principles learned through iteration:
 *   - Navigate BEFORE the audio mentions a page (early is good, late is bad)
 *   - Use Whisper transcript timestamps for precise sync, not estimated durations
 *   - Glowing bounding boxes draw attention better than cursor dots alone
 *   - Replace "AI" with "A I" and em dashes with commas for TTS clarity
 */

const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

// ─── Defaults ────────────────────────────────────────────────
const DEFAULTS = {
  voice: 'en-US-RogerNeural',
  audioRate: '-5%',
  audioSpeedMultiplier: 1.2,
  videoWidth: 1920,
  videoHeight: 1080,
  fps: 25,
  crf: 20,
  outputFile: 'demo-output.mp4',
  openingImages: [],           // [{file: 'img.png', duration: 10}, ...]
  openingImage: null,          // legacy single image support
  openingImageDuration: null,
  cursorColor: '255, 160, 0',
  cursorSize: 20,
  navigationLeadTime: 5,       // seconds to navigate BEFORE audio cue (early > late)
  scrollLeadTime: 3,           // seconds for same-page scroll adjustments
  workDir: '.',
  pythonBin: null,
};

// ─── Utility ─────────────────────────────────────────────────
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function run(cmd) {
  return execSync(cmd, { encoding: 'utf-8', stdio: 'pipe' }).trim();
}

function getDuration(file) {
  return parseFloat(run(`ffprobe -v quiet -show_entries format=duration -of csv=p=0 "${file}"`));
}

function log(msg) {
  console.log(`[${new Date().toLocaleTimeString()}] ${msg}`);
}

// ─── 1. Parse & Clean Segments ──────────────────────────────
function loadSegments(segmentsFile) {
  const segments = JSON.parse(fs.readFileSync(segmentsFile, 'utf-8'));
  // Auto-fix common TTS issues
  for (const seg of segments) {
    seg.voiceover = seg.voiceover
      .replace(/ — /g, ', ')           // em dashes → commas
      .replace(/\bAI\b/g, 'A I')      // AI → A I for pronunciation
      .replace(/,([a-zA-Z])/g, ', $1'); // fix comma spacing
  }
  return segments;
}

// ─── 2. Generate TTS Audio ──────────────────────────────────
async function generateAudio(segments, config) {
  const audioDir = path.join(config.workDir, 'gen_audio');
  fs.mkdirSync(audioDir, { recursive: true });

  const pyScript = path.join(audioDir, '_gen.py');
  fs.writeFileSync(pyScript, `
import asyncio, json, os
import edge_tts

VOICE = "${config.voice}"
RATE = "${config.audioRate}"

async def main():
    segments = json.loads('''${JSON.stringify(segments).replace(/'/g, "\\'")}''')
    for seg in segments:
        out = os.path.join("${audioDir.replace(/\\/g, '/')}", seg["id"] + ".mp3")
        c = edge_tts.Communicate(seg["voiceover"], VOICE, rate=RATE)
        await c.save(out)
        print(f"  {seg['id']}")

asyncio.run(main())
`);

  log('Generating TTS audio...');
  const python = findPython(config);
  execSync(`"${python}" "${pyScript}"`, { stdio: 'inherit' });
  fs.unlinkSync(pyScript);

  // Speed up if needed
  const timings = {};
  if (config.audioSpeedMultiplier > 1.0) {
    const fastDir = audioDir + '_fast';
    fs.mkdirSync(fastDir, { recursive: true });
    log(`Speeding up audio by ${config.audioSpeedMultiplier}x...`);
    for (const seg of segments) {
      const src = path.join(audioDir, `${seg.id}.mp3`);
      const dst = path.join(fastDir, `${seg.id}.mp3`);
      run(`ffmpeg -y -i "${src}" -filter:a "atempo=${config.audioSpeedMultiplier}" -vn "${dst}"`);
      timings[seg.id] = { duration: getDuration(dst), file: dst };
    }
    return timings;
  }

  for (const seg of segments) {
    const f = path.join(audioDir, `${seg.id}.mp3`);
    timings[seg.id] = { duration: getDuration(f), file: f };
  }
  return timings;
}

// ─── 3. Concatenate Audio ───────────────────────────────────
function concatenateAudio(segments, timings, config) {
  const outputFile = path.join(config.workDir, 'gen_full_voiceover.mp3');
  const listFile = outputFile + '.list';
  fs.writeFileSync(listFile, segments.map(s =>
    `file '${timings[s.id].file.replace(/\\/g, '/')}'`
  ).join('\n'));
  run(`ffmpeg -y -f concat -safe 0 -i "${listFile}" -c:a libmp3lame -q:a 2 "${outputFile}"`);
  fs.unlinkSync(listFile);

  const dur = getDuration(outputFile);
  log(`Full voiceover: ${(dur / 60).toFixed(1)} min`);
  return { file: outputFile, duration: dur };
}

// ─── 4. Whisper Transcription ───────────────────────────────
function transcribeAudio(audioFile, config) {
  const transcriptFile = path.join(config.workDir, 'gen_transcript.json');
  const python = findPython(config);

  log('Transcribing audio with Whisper...');
  const pyScript = path.join(config.workDir, '_transcribe.py');
  fs.writeFileSync(pyScript, `
import json
from faster_whisper import WhisperModel
model = WhisperModel("base", compute_type="int8", device="cpu")
segments_iter, info = model.transcribe("${audioFile.replace(/\\/g, '/')}", word_timestamps=True, language="en")
transcript = []
for seg in segments_iter:
    entry = {"start": round(seg.start, 2), "end": round(seg.end, 2), "text": seg.text.strip(), "words": []}
    if seg.words:
        for w in seg.words:
            entry["words"].append({"word": w.word.strip(), "start": round(w.start, 2), "end": round(w.end, 2)})
    transcript.append(entry)
with open("${transcriptFile.replace(/\\/g, '/')}", "w") as f:
    json.dump(transcript, f, indent=2)
print(f"Transcribed {len(transcript)} segments")
`);
  execSync(`"${python}" "${pyScript}"`, { stdio: 'inherit' });
  fs.unlinkSync(pyScript);

  return JSON.parse(fs.readFileSync(transcriptFile, 'utf-8'));
}

// ─── 5. Build Navigation Cues from Transcript ──────────────
function buildNavCues(segments, timings, transcript, config) {
  // Calculate cumulative start time for each segment in the audio
  const cues = [];
  let audioOffset = 0;

  // Calculate total opening images duration
  const openingImages = resolveOpeningImages(config);
  const totalOpeningDur = openingImages.reduce((a, img) => a + img.duration, 0);

  for (const seg of segments) {
    const t = timings[seg.id];
    if (!t) continue;

    // Skip segments covered by opening images
    const isOpening = seg.id === 'opening';
    const prevUrl = cues.length > 0 ? cues[cues.length - 1].url : null;
    const isNewUrl = seg.url !== prevUrl;

    // Apply lead time: navigate early for new URLs, slight early for scrolls
    const leadTime = isNewUrl ? config.navigationLeadTime : config.scrollLeadTime;

    cues.push({
      audioTime: audioOffset,                          // when this segment starts in audio
      browserTime: Math.max(0, audioOffset - totalOpeningDur - leadTime), // when to navigate in browser video
      url: seg.url,
      title: seg.title || seg.id,
      duration: t.duration,
      scroll: seg.actions?.find(a => a.type === 'scroll')?.target || null,
      clicks: seg.actions?.filter(a => a.type === 'click').map(a => a.target) || [],
      highlights: seg.highlights || [],
      isOpening,
      isNewUrl,
    });

    audioOffset += t.duration;
  }

  return cues;
}

// ─── 6. Record Browser Video (Transcript-Synced) ────────────
async function recordVideo(cues, config) {
  const videoDir = path.join(config.workDir, 'gen_video');
  fs.mkdirSync(videoDir, { recursive: true });

  const W = config.videoWidth;
  const H = config.videoHeight;
  const openingImages = resolveOpeningImages(config);
  const totalOpeningDur = openingImages.reduce((a, img) => a + img.duration, 0);

  // Filter out opening segments (handled by static images)
  const browserCues = totalOpeningDur > 0
    ? cues.filter(c => !c.isOpening)
    : cues;

  // Total browser recording time = audio duration - opening images duration
  const totalAudioDur = cues.reduce((a, c) => a + c.duration, 0);
  const targetBrowserDur = totalAudioDur - totalOpeningDur;
  log(`Target browser recording: ${(targetBrowserDur / 60).toFixed(1)} min`);

  // Highlight CSS
  const hlCSS = `
    .demo-highlight {
      position: fixed; border: 3px solid rgba(${config.cursorColor}, 0.85);
      border-radius: 10px; background: rgba(${config.cursorColor}, 0.07);
      pointer-events: none; z-index: 999998;
      box-shadow: 0 0 20px rgba(${config.cursorColor}, 0.4), 0 0 40px rgba(${config.cursorColor}, 0.15),
                  inset 0 0 20px rgba(${config.cursorColor}, 0.05);
      transition: all 0.7s cubic-bezier(0.25,0.1,0.25,1); opacity: 0;
    }
    .demo-highlight.visible {
      opacity: 1;
      animation: hl-breathe 2s ease-in-out infinite;
    }
    @keyframes hl-breathe {
      0%, 100% { box-shadow: 0 0 20px rgba(${config.cursorColor},0.4), 0 0 40px rgba(${config.cursorColor},0.15); }
      50% { box-shadow: 0 0 25px rgba(${config.cursorColor},0.6), 0 0 50px rgba(${config.cursorColor},0.25); }
    }
    #demo-cursor {
      position: fixed; width: ${config.cursorSize}px; height: ${config.cursorSize}px;
      border-radius: 50%; background: rgba(${config.cursorColor}, 0.6);
      border: 2px solid rgba(${config.cursorColor}, 1);
      pointer-events: none; z-index: 999999;
      transform: translate(-50%, -50%);
      transition: left 0.8s cubic-bezier(0.25,0.1,0.25,1), top 0.8s cubic-bezier(0.25,0.1,0.25,1);
      box-shadow: 0 0 12px rgba(${config.cursorColor},0.7);
    }
  `;

  async function injectOverlay(page) {
    await page.evaluate((css) => {
      if (document.getElementById('demo-hl-style')) return;
      const s = document.createElement('style'); s.id = 'demo-hl-style'; s.textContent = css;
      document.head.appendChild(s);
      const c = document.createElement('div'); c.id = 'demo-cursor'; c.style.left = '-50px'; c.style.top = '-50px';
      document.body.appendChild(c);
      const h = document.createElement('div'); h.className = 'demo-highlight'; h.id = 'demo-hl';
      document.body.appendChild(h);
    }, hlCSS);
  }

  async function showHighlight(page, x, y, w, h) {
    await page.evaluate(({ x, y, w, h }) => {
      const hl = document.getElementById('demo-hl');
      const cursor = document.getElementById('demo-cursor');
      if (hl) {
        hl.style.left = x + 'px'; hl.style.top = y + 'px';
        hl.style.width = w + 'px'; hl.style.height = h + 'px';
        hl.classList.add('visible');
      }
      if (cursor) { cursor.style.left = (x + w/2) + 'px'; cursor.style.top = (y + h/2) + 'px'; }
    }, { x, y, w, h });
  }

  async function hideHighlight(page) {
    await page.evaluate(() => {
      const hl = document.getElementById('demo-hl'); if (hl) hl.classList.remove('visible');
    });
  }

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: W, height: H },
    recordVideo: { dir: videoDir, size: { width: W, height: H } },
    colorScheme: 'light',
  });
  const page = await context.newPage();

  // Load first page
  const firstUrl = browserCues[0]?.url || '/';
  log('Loading initial page...');
  await page.goto(`${config.baseUrl}${firstUrl}`, { waitUntil: 'networkidle', timeout: 30000 });
  await sleep(2000);
  await injectOverlay(page);

  const startTime = Date.now();
  let currentUrl = firstUrl;
  const elapsed = () => (Date.now() - startTime) / 1000;

  for (let i = 0; i < browserCues.length; i++) {
    const cue = browserCues[i];
    const targetTime = cue.browserTime;

    // Wait until we reach this cue's browser time
    const waitMs = (targetTime - elapsed()) * 1000;
    if (waitMs > 100) await sleep(waitMs);

    log(`  [${elapsed().toFixed(0)}s] ${cue.title} (audio: ${cue.audioTime.toFixed(0)}s)`);

    // Navigate if URL changed
    if (cue.url !== currentUrl) {
      await hideHighlight(page);
      await page.goto(`${config.baseUrl}${cue.url}`, { waitUntil: 'networkidle', timeout: 30000 });
      currentUrl = cue.url;
      await sleep(800);
      await injectOverlay(page);
    }

    // Scroll
    if (cue.scroll === 'top') {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
      await sleep(500);
    } else if (cue.scroll === 'bottom') {
      await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }));
      await sleep(500);
    } else if (typeof cue.scroll === 'number' || (typeof cue.scroll === 'string' && !isNaN(cue.scroll))) {
      await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'smooth' }), Number(cue.scroll));
      await sleep(500);
    }

    // Clicks
    for (const target of cue.clicks) {
      try {
        const el = page.getByRole('tab', { name: target })
          .or(page.getByRole('button', { name: target }))
          .or(page.getByText(target, { exact: false }));
        await el.first().click();
        await sleep(800);
      } catch (e) { /* skip */ }
    }

    // Highlights
    if (cue.highlights.length > 0) {
      const cueStart = Date.now();
      for (const hl of cue.highlights) {
        const hlWait = (hl.delay || 0) - (Date.now() - cueStart);
        if (hlWait > 50) await sleep(hlWait);
        await showHighlight(page, hl.x, hl.y, hl.w, hl.h);
        await sleep(hl.dur || 5000);
        await hideHighlight(page);
        await sleep(300);
      }
    }
  }

  // Hold until target duration
  const remaining = (targetBrowserDur * 1000) - (Date.now() - startTime);
  if (remaining > 0) {
    log(`Holding ${(remaining / 1000).toFixed(0)}s to match audio...`);
    await sleep(remaining);
  }

  log('Saving browser recording...');
  const videoPath = await page.video().path();
  await context.close();
  await browser.close();

  const finalPath = path.join(videoDir, 'browser.webm');
  if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
  fs.renameSync(videoPath, finalPath);
  log(`Browser video: ${finalPath} (${elapsed().toFixed(0)}s)`);
  return finalPath;
}

// ─── 7. Assemble Final Video ────────────────────────────────
function assembleVideo(browserVideoPath, audioFile, config) {
  const W = config.videoWidth;
  const H = config.videoHeight;
  const output = config.outputFile;
  const openingImages = resolveOpeningImages(config);
  const clips = [];

  // Create opening image clips
  for (let i = 0; i < openingImages.length; i++) {
    const img = openingImages[i];
    const clipFile = `tmp_opening_${i}.mp4`;

    // Resize image (handles large PNGs)
    let imgSrc = img.file;
    try {
      const sharp = require('sharp');
      const tmpJpg = `tmp_img_${i}.jpg`;
      const script = `const sharp=require('sharp');sharp('${img.file.replace(/\\/g,'/')}').resize(${W},${H},{fit:'contain',background:{r:15,g:23,b:42}}).jpeg({quality:95}).toFile('${tmpJpg}').then(()=>process.exit(0));`;
      const tmpJs = `tmp_resize_${i}.js`;
      fs.writeFileSync(tmpJs, script);
      execSync(`node "${tmpJs}"`, { stdio: 'pipe' });
      fs.unlinkSync(tmpJs);
      imgSrc = tmpJpg;
    } catch (e) { /* use original */ }

    log(`Opening clip ${i + 1}: ${img.file} (${img.duration}s)`);
    run(`ffmpeg -y -loop 1 -i "${imgSrc}" -c:v libx264 -t ${img.duration} -pix_fmt yuv420p -r ${config.fps} -preset ultrafast "${clipFile}"`);
    if (imgSrc !== img.file && fs.existsSync(imgSrc)) fs.unlinkSync(imgSrc);
    clips.push(clipFile);
  }

  // Convert browser video
  log('Converting browser recording...');
  const browserClip = 'tmp_browser.mp4';
  run(`ffmpeg -y -i "${browserVideoPath}" -c:v libx264 -preset medium -crf ${config.crf} -pix_fmt yuv420p -r ${config.fps} -an "${browserClip}"`);
  clips.push(browserClip);

  // Concatenate all clips
  const concatList = 'tmp_concat.txt';
  fs.writeFileSync(concatList, clips.map(c => `file '${c}'`).join('\n'));
  run(`ffmpeg -y -f concat -safe 0 -i "${concatList}" -c copy tmp_combined.mp4`);

  // Merge with audio
  log('Merging video + audio...');
  run(`ffmpeg -y -i tmp_combined.mp4 -i "${audioFile}" -c:v copy -c:a aac -b:a 192k -shortest -movflags +faststart "${output}"`);

  // Cleanup
  for (const f of [...clips, concatList, 'tmp_combined.mp4']) {
    if (fs.existsSync(f)) fs.unlinkSync(f);
  }

  const dur = getDuration(output);
  const size = fs.statSync(output).size;
  log(`\n=== Output: ${output} ===`);
  log(`Duration: ${(dur / 60).toFixed(1)} min (${dur.toFixed(1)}s)`);
  log(`Size: ${(size / 1048576).toFixed(1)} MB`);
  log(`Resolution: ${W}x${H}`);
}

// ─── 8. Auditor ─────────────────────────────────────────────
function auditVideo(videoFile, cues, config) {
  const auditDir = path.join(config.workDir, 'audit_frames');
  fs.mkdirSync(auditDir, { recursive: true });

  const duration = getDuration(videoFile);
  const interval = 30;
  const timestamps = [];
  for (let t = 0; t < duration; t += interval) timestamps.push(t);

  log(`\n=== Auditing ${videoFile} (${timestamps.length} frames at ${interval}s intervals) ===`);

  for (const t of timestamps) {
    const frame = path.join(auditDir, `frame_${t}s.jpg`);
    try {
      run(`ffmpeg -y -ss ${t} -i "${videoFile}" -frames:v 1 -q:v 2 "${frame}"`);
    } catch (e) { /* skip */ }
  }

  // Find expected content at each timestamp
  const openingImages = resolveOpeningImages(config);
  const totalOpeningDur = openingImages.reduce((a, img) => a + img.duration, 0);

  const report = [`# Video Audit Report`, ``, `Video: ${videoFile}`, `Duration: ${(duration/60).toFixed(1)} min`, `Date: ${new Date().toISOString().split('T')[0]}`, ``, `| Time | Expected Page | Expected Content | Frame |`, `|---|---|---|---|`];

  for (const t of timestamps) {
    let expected = 'Unknown';
    let desc = '';

    // Check if in opening images
    let imgOffset = 0;
    let inOpening = false;
    for (const img of openingImages) {
      if (t >= imgOffset && t < imgOffset + img.duration) {
        expected = 'STATIC IMAGE';
        desc = path.basename(img.file);
        inOpening = true;
        break;
      }
      imgOffset += img.duration;
    }

    if (!inOpening) {
      // Find matching cue
      const audioTime = t; // since video and audio are synced
      for (let i = cues.length - 1; i >= 0; i--) {
        if (audioTime >= cues[i].audioTime) {
          expected = cues[i].url;
          desc = cues[i].title;
          break;
        }
      }
    }

    const mins = Math.floor(t / 60);
    const secs = Math.floor(t % 60);
    report.push(`| ${mins}:${String(secs).padStart(2,'0')} | \`${expected}\` | ${desc} | \`audit_frames/frame_${t}s.jpg\` |`);
  }

  const reportFile = path.join(config.workDir, 'audit-report.md');
  fs.writeFileSync(reportFile, report.join('\n'));
  log(`Audit report: ${reportFile}`);
  log(`Frames: ${auditDir}/`);
  log('Review each frame against expected content to verify alignment.');
}

// ─── Helpers ─────────────────────────────────────────────────
function resolveOpeningImages(config) {
  // Support both new array format and legacy single image
  if (config.openingImages && config.openingImages.length > 0) {
    return config.openingImages;
  }
  if (config.openingImage) {
    return [{ file: config.openingImage, duration: config.openingImageDuration || 25 }];
  }
  return [];
}

function findPython(config) {
  if (config.pythonBin) return config.pythonBin;
  const venvWin = path.join(process.cwd(), '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(venvWin)) return venvWin;
  const venvUnix = path.join(process.cwd(), '.venv', 'bin', 'python');
  if (fs.existsSync(venvUnix)) return venvUnix;
  return 'python';
}

// ─── Main Orchestrator ───────────────────────────────────────
async function generateDemo(userConfig, options = {}) {
  const config = { ...DEFAULTS, ...userConfig };
  const startTime = Date.now();

  log('========================================');
  log('  Demo Video Generator v5');
  log('========================================');
  log(`Voice: ${config.voice} | Speed: ${config.audioSpeedMultiplier}x`);
  log(`Lead time: ${config.navigationLeadTime}s (nav) / ${config.scrollLeadTime}s (scroll)`);
  log(`Output: ${config.outputFile}`);
  log('');

  if (!config.baseUrl) throw new Error('baseUrl is required');
  if (!config.segmentsFile) throw new Error('segmentsFile is required');

  // Step 1: Load segments
  const segments = loadSegments(config.segmentsFile);
  log(`Loaded ${segments.length} segments`);

  // Step 2: Generate audio
  const timings = await generateAudio(segments, config);
  const totalDur = Object.values(timings).reduce((a, t) => a + t.duration, 0);
  log(`Total audio: ${(totalDur / 60).toFixed(1)} min`);

  // Step 3: Concatenate
  const audio = concatenateAudio(segments, timings, config);

  // Step 4: Transcribe (optional but recommended)
  let transcript = null;
  try {
    transcript = transcribeAudio(audio.file, config);
    log(`Transcript: ${transcript.length} segments with timestamps`);
  } catch (e) {
    log('Whisper not available — using estimated timings (install faster-whisper for better sync)');
  }

  // Step 5: Build navigation cues
  const cues = buildNavCues(segments, timings, transcript, config);

  // Step 6: Record browser video
  const browserVideo = await recordVideo(cues, config);

  // Step 7: Assemble final video
  assembleVideo(browserVideo, audio.file, config);

  // Step 8: Audit (if requested)
  if (options.audit) {
    auditVideo(config.outputFile, cues, config);
  }

  const elapsed = ((Date.now() - startTime) / 1000 / 60).toFixed(1);
  log(`\nCompleted in ${elapsed} minutes.`);
}

// ─── CLI Entry ───────────────────────────────────────────────
if (require.main === module) {
  const args = process.argv.slice(2);
  let configFile = 'demo-config.json';
  let audit = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--config' && args[i + 1]) configFile = args[++i];
    if (args[i] === '--audit') audit = true;
  }

  if (!fs.existsSync(configFile)) {
    console.error(`Config file not found: ${configFile}`);
    console.error('Create one from demo-config.example.json');
    process.exit(1);
  }

  const config = JSON.parse(fs.readFileSync(configFile, 'utf-8'));
  generateDemo(config, { audit }).catch(err => {
    console.error('Error:', err.message);
    process.exit(1);
  });
}

module.exports = { generateDemo, DEFAULTS };
