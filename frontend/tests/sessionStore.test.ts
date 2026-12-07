import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as apiClient from '@/api/client';
import { ApiError } from '@/api/client';
import { useSceneStore } from '@/scene/sceneStore';
import { linesGeometrySignature, useSessionStore } from '@/ui/hooks/useSessionStore';

describe('useSessionStore optimistic persistence', () => {
  beforeEach(() => {
    useSceneStore.getState().clear();
    useSessionStore.setState({
      sessions: [],
      activeSessionId: null,
      loadingSessions: false,
      saveStatus: 'idle',
      lastSavedSig: '',
      toasts: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rolls back rename and surfaces an error toast on API failure', async () => {
    const initial = {
      id: 's1',
      name: 'Original',
      created_at: '2026-12-07T00:00:00Z',
      updated_at: '2026-12-07T00:00:00Z',
    };
    useSessionStore.setState({ sessions: [initial], activeSessionId: 's1' });
    vi.spyOn(apiClient, 'updateSession').mockRejectedValue(
      new ApiError(500, 'internal_error', 'Server down'),
    );

    await useSessionStore.getState().renameSession('s1', 'Broken Name');

    expect(useSessionStore.getState().sessions[0]?.name).toBe('Original');
    expect(useSessionStore.getState().toasts.at(-1)).toMatchObject({
      kind: 'error',
      text: 'Server down',
    });
  });

  it('rolls back delete on API failure and restores activeSessionId', async () => {
    const initial = {
      id: 's1',
      name: 'Keep Me',
      created_at: '2026-12-07T00:00:00Z',
      updated_at: '2026-12-07T00:00:00Z',
    };
    useSessionStore.setState({ sessions: [initial], activeSessionId: 's1' });
    vi.spyOn(apiClient, 'deleteSession').mockRejectedValue(
      new ApiError(404, 'not_found', 'Delete failed'),
    );

    await useSessionStore.getState().deleteSession('s1');

    expect(useSessionStore.getState().sessions).toHaveLength(1);
    expect(useSessionStore.getState().activeSessionId).toBe('s1');
    expect(useSessionStore.getState().toasts.at(-1)?.kind).toBe('error');
  });

  it('opens a session into sceneStore and saves lines back via PUT', async () => {
    vi.spyOn(apiClient, 'getSession').mockResolvedValue({
      id: 's1',
      name: 'Loaded',
      created_at: '2026-12-07T00:00:00Z',
      updated_at: '2026-12-07T00:00:00Z',
      lines: [
        {
          id: 'l1',
          session_id: 's1',
          ax: 0.1,
          ay: 0.2,
          bx: 0.8,
          by: 0.9,
          hue_index: 2,
          created_at: '2026-12-07T00:00:00Z',
        },
      ],
    });
    const replaceSpy = vi.spyOn(apiClient, 'replaceSessionLines').mockResolvedValue([]);

    await useSessionStore.getState().openSession('s1');
    expect(useSessionStore.getState().activeSessionId).toBe('s1');
    expect(useSceneStore.getState().lines).toHaveLength(1);

    useSceneStore.getState().add({ x: 0.2, y: 0.2 }, { x: 0.7, y: 0.7 }, 100);
    const sigBefore = linesGeometrySignature(useSceneStore.getState().lines);
    const ok = await useSessionStore.getState().saveCurrentLines(true);

    expect(ok).toBe(true);
    expect(replaceSpy).toHaveBeenCalledTimes(1);
    expect(useSessionStore.getState().lastSavedSig).toBe(sigBefore);
  });

  it('marks backendOffline without startup toast on network failure and recovers online', async () => {
    useSessionStore.setState({ backendOffline: false, toasts: [] });
    vi.spyOn(apiClient, 'listSessions').mockRejectedValue(new TypeError('Failed to fetch'));

    await useSessionStore.getState().loadSessions();
    expect(useSessionStore.getState().backendOffline).toBe(true);
    expect(useSessionStore.getState().toasts).toHaveLength(0);

    // Static hosting 404 on /api/capabilities also sets backendOffline cleanly.
    useSessionStore.setState({ backendOffline: false });
    vi.spyOn(apiClient, 'getCapabilities').mockRejectedValue(
      new ApiError(404, 'http_error', 'Not Found'),
    );
    await useSessionStore.getState().fetchCapabilities();
    expect(useSessionStore.getState().backendOffline).toBe(true);

    vi.spyOn(apiClient, 'getCapabilities').mockResolvedValue({
      transcription: false,
      maxUploadMb: 50,
    });
    await useSessionStore.getState().fetchCapabilities();
    expect(useSessionStore.getState().backendOffline).toBe(false);
  });
});
