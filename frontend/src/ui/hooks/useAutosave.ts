import { useEffect } from 'react';
import { CONFIG } from '@/core/config';
import { useSceneStore } from '@/scene/sceneStore';
import { linesGeometrySignature, useSessionStore } from '@/ui/hooks/useSessionStore';

/**
 * Load initial sessions/capabilities, debounce autosave (1.5 s) when an open session's
 * lines change, and wire `Ctrl+S` / `Cmd+S` save shortcut.
 */
export function useAutosave(): void {
  const lines = useSceneStore((s) => s.lines);
  const activeSessionId = useSessionStore((s) => s.activeSessionId);
  const lastSavedSig = useSessionStore((s) => s.lastSavedSig);
  const backendOffline = useSessionStore((s) => s.backendOffline);

  useEffect(() => {
    void useSessionStore.getState().fetchCapabilities();
    void useSessionStore.getState().loadSessions();
  }, []);

  useEffect(() => {
    if (!activeSessionId || backendOffline) {
      return;
    }
    const currentSig = linesGeometrySignature(lines);
    if (currentSig === lastSavedSig) {
      return;
    }
    const timer = window.setTimeout(() => {
      void useSessionStore.getState().saveCurrentLines(true);
    }, CONFIG.persistence.autosaveDebounceMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [activeSessionId, backendOffline, lastSavedSig, lines]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void useSessionStore.getState().saveCurrentLines(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
