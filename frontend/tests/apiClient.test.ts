import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  createSession,
  deleteSession,
  fetchRecordingFile,
  getHealth,
  getRecordingFileUrl,
  replaceSessionLines,
  transcribeRecording,
  uploadRecording,
} from '@/api/client';

describe('API client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fetches health status via /api/health', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: 'ok', version: '0.1.0' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const health = await getHealth();
    expect(health).toEqual({ status: 'ok', version: '0.1.0' });
    expect(fetchMock).toHaveBeenCalledWith('/api/health', undefined);
  });

  it('parses `{detail, code}` payloads into ApiError', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({ detail: 'Transcription disabled', code: 'transcription_disabled' }),
            { status: 501, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(transcribeRecording('rec-1')).rejects.toMatchObject({
      name: 'ApiError',
      status: 501,
      code: 'transcription_disabled',
      detail: 'Transcription disabled',
    });
    await expect(transcribeRecording('rec-1')).rejects.toBeInstanceOf(ApiError);
  });

  it('sends JSON bodies for session creation and line replacement', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 's1',
            name: 'Demo',
            created_at: '2026-12-07T00:00:00Z',
            updated_at: '2026-12-07T00:00:00Z',
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const session = await createSession({ name: 'Demo' });
    expect(session.id).toBe('s1');

    const lines = await replaceSessionLines('s1', [
      { ax: 0.1, ay: 0.2, bx: 0.8, by: 0.9, hue_index: 0 },
    ]);
    expect(lines).toEqual([]);

    await deleteSession('s1');
    expect(fetchMock).toHaveBeenLastCalledWith('/api/sessions/s1', { method: 'DELETE' });
  });

  it('uploads recordings via FormData and builds Range/media URLs', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'r1',
            session_id: 's1',
            filename: 'r1.webm',
            mime: 'video/webm',
            size_bytes: 5,
            duration_s: 2.5,
            created_at: '2026-12-07T00:00:00Z',
            transcript_text: null,
            transcript_status: 'none',
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(new Response('chunk', { status: 206 }));
    vi.stubGlobal('fetch', fetchMock);

    const blob = new Blob(['hello'], { type: 'video/webm' });
    const uploaded = await uploadRecording(blob, { sessionId: 's1', durationS: 2.5 });
    expect(uploaded.id).toBe('r1');

    const firstCallInit = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(firstCallInit?.method).toBe('POST');
    expect(firstCallInit?.body).toBeInstanceOf(FormData);

    expect(getRecordingFileUrl('r1')).toBe('/api/recordings/r1/file');
    const rangeRes = await fetchRecordingFile('r1', 'bytes=0-4');
    expect(rangeRes.status).toBe(206);
  });

  it('reports XHR upload progress when onProgress is supplied', async () => {
    class MockXhr {
      status = 201;
      statusText = 'Created';
      responseText = JSON.stringify({
        id: 'r-xhr',
        session_id: null,
        filename: 'r-xhr.webm',
        mime: 'video/webm',
        size_bytes: 5,
        duration_s: 1.5,
        created_at: '2026-12-07T00:00:00Z',
        transcript_text: null,
        transcript_status: 'none',
      });
      upload: { onprogress: ((ev: ProgressEvent) => void) | null } = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      open(): void {}
      send(): void {
        this.upload.onprogress?.({
          lengthComputable: true,
          loaded: 5,
          total: 10,
        } as ProgressEvent);
        this.onload?.();
      }
    }

    vi.stubGlobal('XMLHttpRequest', MockXhr);
    const seen: number[] = [];
    const uploaded = await uploadRecording(new Blob(['hello'], { type: 'video/webm' }), {
      onProgress: (p) => {
        seen.push(p);
      },
    });
    expect(uploaded.id).toBe('r-xhr');
    expect(seen).toEqual([0.5, 1]);
    vi.unstubAllGlobals();
  });

  it('maps non-JSON HTTP error payloads into ApiError with http_error code', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getHealth()).rejects.toMatchObject({
      name: 'ApiError',
      status: 502,
      code: 'http_error',
      detail: 'Bad Gateway',
    });
    vi.unstubAllGlobals();
  });
});
