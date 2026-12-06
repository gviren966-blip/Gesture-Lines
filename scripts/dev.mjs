import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(ROOT_DIR, 'backend');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');

/**
 * Resolve the Python executable, preferring the backend virtualenv if present.
 */
function resolvePythonExecutable() {
  const isWin = process.platform === 'win32';
  const venvPython = isWin
    ? path.join(BACKEND_DIR, '.venv', 'Scripts', 'python.exe')
    : path.join(BACKEND_DIR, '.venv', 'bin', 'python');

  if (existsSync(venvPython)) {
    return venvPython;
  }
  return isWin ? 'python' : 'python3';
}

/**
 * Spawn a child process with inherited stdio so logs stream directly to the terminal.
 */
function launchProcess(command, args, cwd) {
  return spawn(command, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
}

const backendOnly = process.argv.includes('--backend-only');
const pythonExe = resolvePythonExecutable();
const children = [];

const backendProc = launchProcess(
  pythonExe,
  ['-m', 'uvicorn', 'app.main:app', '--reload', '--port', '8000'],
  BACKEND_DIR,
);
children.push(backendProc);

if (!backendOnly) {
  const frontendProc = launchProcess('pnpm', ['dev'], FRONTEND_DIR);
  children.push(frontendProc);
}

let shuttingDown = false;

/**
 * Terminate all spawned child processes cleanly.
 */
function shutdown(exitCode = 0) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }
  process.exit(exitCode);
}

for (const child of children) {
  child.on('exit', (code) => {
    if (!shuttingDown) {
      shutdown(code ?? 0);
    }
  });
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
