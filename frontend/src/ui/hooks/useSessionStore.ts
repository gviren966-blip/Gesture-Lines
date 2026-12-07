import { create } from 'zustand';
import {
  ApiError,
  createSession as apiCreateSession,
  deleteSession as apiDeleteSession,
  getCapabilities,
  getSession as apiGetSession,
  listSessions as apiListSessions,
  replaceSessionLines,
  updateSession as apiUpdateSession,
  type CapabilitiesResponse,
  type SessionRead,
} from '@/api/client';
import type { Line } from '@/core/types';
import { useSceneStore } from '@/scene/sceneStore';

/** Save lifecycle badge for the active session. */
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

/** User-facing toast notification entry. */
export interface ToastMessage {
  readonly id: string;
  readonly kind: 'info' | 'error';
  readonly text: string;
}

/** Stable signature of active line endpoints used to trigger debounced autosave. */
export function linesGeometrySignature(lines: readonly Line[]): string {
  return lines
    .filter((line) => line.evictingAt === null)
    .map(
      (line) =>
        `${line.a.x.toFixed(4)},${line.a.y.toFixed(4)},${line.b.x.toFixed(4)},${line.b.y.toFixed(4)},${String(line.hueIndex)}`,
    )
    .join('|');
}

/** Return true when an error indicates the backend service is unreachable/offline. */
export function isBackendOfflineError(err: unknown): boolean {
  return !(err instanceof ApiError) || err.status === 0 || err.status >= 502;
}

/** Return true when an endpoint fails because no backend API is hosted (404/405/network/502+). */
export function isApiUnavailableError(err: unknown): boolean {
  return (
    isBackendOfflineError(err) ||
    (err instanceof ApiError && (err.status === 404 || err.status === 405))
  );
}

function errorText(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    return err.detail;
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

let toastSeq = 0;
function makeToast(kind: 'info' | 'error', text: string): ToastMessage {
  toastSeq += 1;
  return { id: `toast-${String(toastSeq)}`, kind, text };
}

/** Zustand store coordinating backend capabilities, sessions CRUD, autosave, and toasts. */
export interface SessionStoreState {
  readonly capabilities: CapabilitiesResponse;
  readonly backendOffline: boolean;
  readonly sessions: readonly SessionRead[];
  readonly activeSessionId: string | null;
  readonly loadingSessions: boolean;
  readonly saveStatus: SaveStatus;
  readonly lastSavedSig: string;
  readonly toasts: readonly ToastMessage[];
  setBackendOffline: (offline: boolean) => void;
  pushToast: (kind: 'info' | 'error', text: string) => void;
  dismissToast: (id: string) => void;
  fetchCapabilities: () => Promise<void>;
  loadSessions: () => Promise<void>;
  createSession: (name: string) => Promise<SessionRead | null>;
  openSession: (sessionId: string) => Promise<void>;
  renameSession: (sessionId: string, name: string) => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
  saveCurrentLines: (silent?: boolean) => Promise<boolean>;
}

export const useSessionStore = create<SessionStoreState>((set, get) => ({
  capabilities: { transcription: false, maxUploadMb: 50 },
  backendOffline: false,
  sessions: [],
  activeSessionId: null,
  loadingSessions: false,
  saveStatus: 'idle',
  lastSavedSig: '',
  toasts: [],

  setBackendOffline: (offline) => {
    set({ backendOffline: offline });
  },

  pushToast: (kind, text) => {
    const toast = makeToast(kind, text);
    set((s) => ({ toasts: [...s.toasts, toast] }));
  },

  dismissToast: (id) => {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },

  fetchCapabilities: async () => {
    try {
      const capabilities = await getCapabilities();
      set({ capabilities, backendOffline: false });
    } catch (err) {
      if (isApiUnavailableError(err)) {
        set({ backendOffline: true });
      }
    }
  },

  loadSessions: async () => {
    set({ loadingSessions: true });
    try {
      const sessions = await apiListSessions();
      set({ sessions, loadingSessions: false, backendOffline: false });
    } catch (err) {
      const offline = isApiUnavailableError(err);
      set({ loadingSessions: false, backendOffline: offline || get().backendOffline });
      if (!offline) {
        get().pushToast('error', errorText(err, 'Failed to load sessions from backend.'));
      }
    }
  },

  createSession: async (name) => {
    const cleaned = name.trim();
    if (!cleaned) {
      return null;
    }
    try {
      const created = await apiCreateSession({ name: cleaned });
      const linesDto = useSceneStore.getState().toDTO();
      if (linesDto.length > 0) {
        await replaceSessionLines(created.id, linesDto);
      }
      const sig = linesGeometrySignature(useSceneStore.getState().lines);
      set((s) => ({
        sessions: [created, ...s.sessions],
        activeSessionId: created.id,
        lastSavedSig: sig,
        saveStatus: 'saved',
        backendOffline: false,
      }));
      get().pushToast('info', `Created session "${created.name}".`);
      return created;
    } catch (err) {
      if (isBackendOfflineError(err)) {
        set({ backendOffline: true });
      }
      get().pushToast('error', errorText(err, 'Could not create session.'));
      return null;
    }
  },

  openSession: async (sessionId) => {
    try {
      const detail = await apiGetSession(sessionId);
      useSceneStore.getState().loadFromDTO(detail.lines ?? []);
      const sig = linesGeometrySignature(useSceneStore.getState().lines);
      set({ activeSessionId: detail.id, lastSavedSig: sig, saveStatus: 'saved' });
    } catch (err) {
      get().pushToast('error', errorText(err, 'Could not open session.'));
    }
  },

  renameSession: async (sessionId, name) => {
    const cleaned = name.trim();
    if (!cleaned) {
      return;
    }
    const prevSessions = get().sessions;
    set({
      sessions: prevSessions.map((s) => (s.id === sessionId ? { ...s, name: cleaned } : s)),
    });
    try {
      const updated = await apiUpdateSession(sessionId, { name: cleaned });
      set((s) => ({
        sessions: s.sessions.map((item) => (item.id === sessionId ? updated : item)),
      }));
    } catch (err) {
      set({ sessions: prevSessions });
      get().pushToast('error', errorText(err, 'Rename failed; reverted previous name.'));
    }
  },

  deleteSession: async (sessionId) => {
    const prevSessions = get().sessions;
    const prevActive = get().activeSessionId;
    set({
      sessions: prevSessions.filter((s) => s.id !== sessionId),
      activeSessionId: prevActive === sessionId ? null : prevActive,
    });
    try {
      await apiDeleteSession(sessionId);
    } catch (err) {
      set({ sessions: prevSessions, activeSessionId: prevActive });
      get().pushToast('error', errorText(err, 'Delete failed; session restored.'));
    }
  },

  saveCurrentLines: async (silent = false) => {
    const prevStatus = get().saveStatus;
    const prevSig = get().lastSavedSig;
    const targetSig = linesGeometrySignature(useSceneStore.getState().lines);
    let sessionId = get().activeSessionId;

    set({ saveStatus: 'saving' });
    try {
      if (!sessionId) {
        const label = `Session ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        const created = await apiCreateSession({ name: label });
        sessionId = created.id;
        set((s) => ({ sessions: [created, ...s.sessions], activeSessionId: created.id }));
      }
      await replaceSessionLines(sessionId, useSceneStore.getState().toDTO());
      set({ saveStatus: 'saved', lastSavedSig: targetSig, backendOffline: false });
      if (!silent) {
        get().pushToast('info', 'Session saved.');
      }
      return true;
    } catch (err) {
      set({
        saveStatus: prevStatus === 'saved' ? 'error' : prevStatus,
        lastSavedSig: prevSig,
        backendOffline: isBackendOfflineError(err) ? true : get().backendOffline,
      });
      get().pushToast('error', errorText(err, 'Failed to save session lines.'));
      return false;
    }
  },
}));
