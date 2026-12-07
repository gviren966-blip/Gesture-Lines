const SECONDS_PER_MIN = 60;
const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1048576;

/** Format seconds into `MM:SS`, or an em dash when absent. */
export function formatDurationSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) {
    return '—';
  }
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / SECONDS_PER_MIN);
  const secs = total % SECONDS_PER_MIN;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Format byte count into a compact KB or MB label. */
export function formatByteSize(bytes: number): string {
  if (bytes < BYTES_PER_MB) {
    return `${String(Math.max(1, Math.round(bytes / BYTES_PER_KB)))} KB`;
  }
  return `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;
}
