import { execFileSync } from 'node:child_process';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '..');
const BACKEND_DIR = path.resolve(FRONTEND_DIR, '..', 'backend');
const OUTPUT_FILE = path.join(FRONTEND_DIR, 'src', 'api', 'types.generated.ts');

/**
 * Resolve Python executable, preferring backend/.venv when present.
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

const tempSchemaPath = path.join(os.tmpdir(), `gesture-lines-openapi-${process.pid}.json`);

try {
  const pythonExe = resolvePythonExecutable();
  const openapiJson = execFileSync(
    pythonExe,
    ['-c', 'import json; from app.main import app; print(json.dumps(app.openapi(), indent=2))'],
    { cwd: BACKEND_DIR, encoding: 'utf-8' },
  );
  writeFileSync(tempSchemaPath, openapiJson, 'utf-8');

  const openapiTsCli = path.join(
    FRONTEND_DIR,
    'node_modules',
    'openapi-typescript',
    'bin',
    'cli.js',
  );
  execFileSync(process.execPath, [openapiTsCli, tempSchemaPath, '-o', OUTPUT_FILE], {
    cwd: FRONTEND_DIR,
    stdio: 'inherit',
  });

  const prettierCli = path.join(FRONTEND_DIR, 'node_modules', 'prettier', 'bin', 'prettier.cjs');
  execFileSync(process.execPath, [prettierCli, '--write', OUTPUT_FILE], {
    cwd: FRONTEND_DIR,
    stdio: 'inherit',
  });
} finally {
  if (existsSync(tempSchemaPath)) {
    unlinkSync(tempSchemaPath);
  }
}
