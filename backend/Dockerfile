FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY pyproject.toml ./
COPY app ./app

RUN mkdir -p /app/data/recordings

ENV DATABASE_URL=sqlite:////app/data/gesture_lines.db \
    STORAGE_DIR=/app/data/recordings \
    ENABLE_TRANSCRIPTION=false \
    CORS_ORIGINS=["http://localhost:8080","http://localhost:5173"]

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
