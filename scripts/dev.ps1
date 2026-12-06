$ErrorActionPreference = 'Stop'

$RootDir = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $RootDir 'backend'
$FrontendDir = Join-Path $RootDir 'frontend'
$VenvPython = Join-Path $BackendDir '.venv\Scripts\python.exe'
$PythonExe = if (Test-Path $VenvPython) { $VenvPython } else { 'python' }

$BackendProc = Start-Process -FilePath $PythonExe `
  -ArgumentList '-m', 'uvicorn', 'app.main:app', '--reload', '--port', '8000' `
  -WorkingDirectory $BackendDir `
  -PassThru -NoNewWindow

try {
  Push-Location $FrontendDir
  pnpm dev
}
finally {
  Pop-Location
  if (-not $BackendProc.HasExited) {
    Stop-Process -Id $BackendProc.Id -Force -ErrorAction SilentlyContinue
  }
}
