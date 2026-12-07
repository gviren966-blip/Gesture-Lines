$ErrorActionPreference = 'Stop'

$RootDir = $PSScriptRoot
$BackendDir = Join-Path $RootDir 'backend'
$FrontendDir = Join-Path $RootDir 'frontend'
$VenvPython = Join-Path $BackendDir '.venv\Scripts\python.exe'

if (-not (Test-Path $VenvPython)) {
  throw "Backend virtual environment not found at '$VenvPython'. Create it and install backend\requirements.txt first."
}

Start-Process powershell -WorkingDirectory $BackendDir -ArgumentList @(
  '-NoExit',
  '-Command',
  '.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000'
) | Out-Null

Start-Process powershell -WorkingDirectory $FrontendDir -ArgumentList @(
  '-NoExit',
  '-Command',
  'pnpm dev'
) | Out-Null

Write-Host 'Started backend (http://localhost:8000) and frontend (http://localhost:5173) in two windows.'
