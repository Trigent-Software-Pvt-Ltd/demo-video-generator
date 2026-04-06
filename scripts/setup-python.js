#!/usr/bin/env node
/**
 * Cross-platform Python venv setup for edge-tts and faster-whisper.
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const isWin = os.platform() === 'win32';
const venvDir = path.join(process.cwd(), '.venv');
const activate = isWin
  ? path.join(venvDir, 'Scripts', 'activate')
  : path.join(venvDir, 'bin', 'activate');

function run(cmd) {
  console.log(`> ${cmd}`);
  execSync(cmd, { stdio: 'inherit' });
}

try {
  // Check for uv
  execSync('uv --version', { stdio: 'pipe' });

  if (!fs.existsSync(venvDir)) {
    run('uv venv .venv');
  }

  if (isWin) {
    run(`cmd /c ".venv\\Scripts\\activate && uv pip install edge-tts faster-whisper"`);
  } else {
    run(`bash -c "source .venv/bin/activate && uv pip install edge-tts faster-whisper"`);
  }

  console.log('\nPython setup complete: edge-tts + faster-whisper installed');
} catch (e) {
  // Fallback to pip
  console.log('uv not found, trying pip...');
  try {
    if (!fs.existsSync(venvDir)) {
      run('python -m venv .venv');
    }
    const pip = isWin ? '.venv\\Scripts\\pip' : '.venv/bin/pip';
    run(`${pip} install edge-tts faster-whisper`);
    console.log('\nPython setup complete');
  } catch (e2) {
    console.error('\nCould not set up Python automatically.');
    console.error('Please manually run:');
    console.error('  python -m venv .venv');
    console.error(`  ${isWin ? '.venv\\Scripts\\pip' : '.venv/bin/pip'} install edge-tts faster-whisper`);
    process.exit(1);
  }
}
