import { CONFIG } from '@/core/config';
import type { components } from '@/api/types.generated';

type Schemas = components['schemas'];
export type CapabilitiesResponse = Schemas['CapabilitiesResponse'];
export type ErrorResponse = Schemas['ErrorResponse'];
export type HealthResponse = Schemas['HealthResponse'];
export type LineInput = Schemas['LineInput'];
export type LineRead = Schemas['LineRead'];
export type RecordingRead = Schemas['RecordingRead'];
export type SessionCreate = Schemas['SessionCreate'];
export type SessionDetail = Schemas['SessionDetail'];
export type SessionRead = Schemas['SessionRead'];
export type SessionUpdate = Schemas['SessionUpdate'];

/** Options for uploading a recorded media clip. */
export interface UploadRecordingOptions {
  readonly sessionId?: string;
  readonly durationS?: number;
  readonly filename?: string;
  readonly onProgress?: (progress01: number) => void;
}

/** Typed error raised when an API request fails with a `{detail, code}` payload or HTTP error. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: string;

  constructor(status: number, code: string, detail: string) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

function buildUrl(path: string): string {
  return `${CONFIG.api.baseUrl}${path}`;
}

function isErrorResponse(value: unknown): value is ErrorResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'detail' in value &&
    'code' in value &&
    typeof value.detail === 'string' &&
    typeof value.code === 'string'
  );
}

function parseErrorPayload(rawText: string, status: number, fallbackText: string): ApiError {
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText) as unknown;
      if (isErrorResponse(parsed)) {
        return new ApiError(status, parsed.code, parsed.detail);
      }
    } catch {
      // Fall back to raw text when response body is not JSON.
    }
  }
  return new ApiError(status, 'http_error', rawText || fallbackText);
}

async function throwIfNotOk(response: Response): Promise<void> {
  if (response.ok) {
    return;
  }
  const rawText = await response.text();
  throw parseErrorPayload(rawText, response.status, response.statusText);
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(buildUrl(path), init);
  await throwIfNotOk(response);
  const parsed: unknown = JSON.parse(await response.text());
  return parsed as T;
}

async function requestEmpty(path: string, init: RequestInit): Promise<void> {
  const response = await fetch(buildUrl(path), init);
  await throwIfNotOk(response);
  if (response.status !== CONFIG.api.noContentStatus) {
    await response.body?.cancel();
  }
}

function jsonInit(method: string, body: unknown): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

/** Fetch backend health and version (`GET /api/health`). */
export function getHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/health');
}

/** Fetch backend capabilities and upload limits (`GET /api/capabilities`). */
export function getCapabilities(): Promise<CapabilitiesResponse> {
  return requestJson<CapabilitiesResponse>('/capabilities');
}

/** List all saved drawing sessions (`GET /api/sessions`). */
export function listSessions(): Promise<SessionRead[]> {
  return requestJson<SessionRead[]>('/sessions');
}

/** Create a new drawing session (`POST /api/sessions`). */
export function createSession(payload: SessionCreate): Promise<SessionRead> {
  return requestJson<SessionRead>('/sessions', jsonInit('POST', payload));
}

/** Fetch a session and its ordered lines (`GET /api/sessions/{id}`). */
export function getSession(sessionId: string): Promise<SessionDetail> {
  return requestJson<SessionDetail>(`/sessions/${encodeURIComponent(sessionId)}`);
}

/** Update session metadata (`PATCH /api/sessions/{id}`). */
export function updateSession(sessionId: string, payload: SessionUpdate): Promise<SessionRead> {
  return requestJson<SessionRead>(
    `/sessions/${encodeURIComponent(sessionId)}`,
    jsonInit('PATCH', payload),
  );
}

/** Delete a session and its lines (`DELETE /api/sessions/{id}`). */
export function deleteSession(sessionId: string): Promise<void> {
  return requestEmpty(`/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
}

/** Fetch ordered lines for a session (`GET /api/sessions/{id}/lines`). */
export function getSessionLines(sessionId: string): Promise<LineRead[]> {
  return requestJson<LineRead[]>(`/sessions/${encodeURIComponent(sessionId)}/lines`);
}

/** Atomically replace all lines in a session (`PUT /api/sessions/{id}/lines`). */
export function replaceSessionLines(
  sessionId: string,
  lines: readonly LineInput[],
): Promise<LineRead[]> {
  return requestJson<LineRead[]>(
    `/sessions/${encodeURIComponent(sessionId)}/lines`,
    jsonInit('PUT', lines),
  );
}

function uploadWithProgress(
  url: string,
  form: FormData,
  onProgress: (progress01: number) => void,
): Promise<RecordingRead> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.max(0, Math.min(1, ev.loaded / ev.total)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        const parsed: unknown = JSON.parse(xhr.responseText);
        resolve(parsed as RecordingRead);
      } else {
        reject(parseErrorPayload(xhr.responseText, xhr.status, xhr.statusText));
      }
    };
    xhr.onerror = () => {
      reject(new ApiError(0, 'network_error', 'Network error while uploading recording.'));
    };
    xhr.send(form);
  });
}

/** Upload a recording blob via multipart form data (`POST /api/recordings`), with optional XHR progress. */
export function uploadRecording(
  file: Blob,
  options: UploadRecordingOptions = {},
): Promise<RecordingRead> {
  const form = new FormData();
  form.append('file', file, options.filename ?? 'recording.webm');
  if (options.sessionId !== undefined) {
    form.append('session_id', options.sessionId);
  }
  if (options.durationS !== undefined) {
    form.append('duration_s', String(options.durationS));
  }
  if (options.onProgress) {
    return uploadWithProgress(buildUrl('/recordings'), form, options.onProgress);
  }
  return requestJson<RecordingRead>('/recordings', { method: 'POST', body: form });
}

/** List uploaded recordings, optionally filtered by session (`GET /api/recordings`). */
export function listRecordings(sessionId?: string): Promise<RecordingRead[]> {
  const query = sessionId !== undefined ? `?session_id=${encodeURIComponent(sessionId)}` : '';
  return requestJson<RecordingRead[]>(`/recordings${query}`);
}

/** Fetch metadata for a single recording (`GET /api/recordings/{id}`). */
export function getRecording(recordingId: string): Promise<RecordingRead> {
  return requestJson<RecordingRead>(`/recordings/${encodeURIComponent(recordingId)}`);
}

/** Build the streaming media URL for `<video>`/`<audio>` playback (`GET /api/recordings/{id}/file`). */
export function getRecordingFileUrl(recordingId: string): string {
  return buildUrl(`/recordings/${encodeURIComponent(recordingId)}/file`);
}

/** Fetch a recording media stream, optionally requesting a byte range (`GET /api/recordings/{id}/file`). */
export async function fetchRecordingFile(
  recordingId: string,
  rangeHeader?: string,
): Promise<Response> {
  const headers: HeadersInit = rangeHeader ? { Range: rangeHeader } : {};
  const response = await fetch(getRecordingFileUrl(recordingId), { headers });
  await throwIfNotOk(response);
  return response;
}

/** Delete a recording and its stored file (`DELETE /api/recordings/{id}`). */
export function deleteRecording(recordingId: string): Promise<void> {
  return requestEmpty(`/recordings/${encodeURIComponent(recordingId)}`, { method: 'DELETE' });
}

/** Request server-side transcription for a recording (`POST /api/recordings/{id}/transcribe`). */
export function transcribeRecording(recordingId: string): Promise<RecordingRead> {
  return requestJson<RecordingRead>(`/recordings/${encodeURIComponent(recordingId)}/transcribe`, {
    method: 'POST',
  });
}
