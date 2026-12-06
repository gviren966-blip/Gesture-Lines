# Gesture Lines

A webcam app where the user pinches with both hands to stretch glowing, ruler-like lines across live video. Hand tracking runs in the browser via MediaPipe HandLandmarker; a FastAPI backend persists sessions and recordings.

## Prerequisites

- **Node.js** 20+ and **pnpm** 9+
- **Python** 3.11+ and **uv** (or `pip`)

## Setup

### 1. Frontend

```bash
cd frontend
pnpm install
```

### 2. Backend

```bash
cd backend
uv venv
# Windows (PowerShell): .venv\Scripts\Activate.ps1
# macOS/Linux:          source .venv/bin/activate
uv pip install -r requirements.txt
```

## Running the App (Two Terminals)

**Terminal 1 — Backend (http://localhost:8000):**

```bash
cd backend
# With .venv activated:
uvicorn app.main:app --reload
```

**Terminal 2 — Frontend (http://localhost:5173):**

```bash
cd frontend
pnpm dev
```

Vite proxies `/api/*` requests to `http://localhost:8000`.

## Running Both with One Command

From `gesture-lines/`:

```bash
# Cross-platform Node runner (requires backend/.venv or Python on PATH)
pnpm dev

# Or on Windows PowerShell:
./scripts/dev.ps1
```

## Verification Commands

**Frontend (`frontend/`):**

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

**Backend (`backend/`, with `.venv` activated):**

```bash
ruff check .
ruff format --check .
mypy app tests
pytest
```
