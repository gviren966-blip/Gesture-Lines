import { create } from 'zustand';

/** High-level tracking lifecycle status displayed in the UI status chip. */
export type TrackingStatus = 'idle' | 'loading' | 'tracking' | 'no_hand' | 'error';

/** Active video source mode. */
export type ActiveInputKind = 'camera' | 'file' | null;

/** Zustand store state for Stage 3 input and tracking controls. */
export interface TrackingStoreState {
  readonly inputKind: ActiveInputKind;
  readonly trackingStatus: TrackingStatus;
  readonly cameraOn: boolean;
  readonly micOn: boolean;
  readonly fps: number;
  readonly handCount: number;
  readonly errorMessage: string | null;
  setLoading: (kind: Exclude<ActiveInputKind, null>, cameraOn: boolean, micOn: boolean) => void;
  setFrameMetrics: (handCount: number, fps: number) => void;
  setStopped: () => void;
  setError: (message: string) => void;
  clearError: () => void;
}

/** Shared Zustand store for input source state, privacy indicators, and tracking status. */
export const useTrackingStore = create<TrackingStoreState>((set) => ({
  inputKind: null,
  trackingStatus: 'idle',
  cameraOn: false,
  micOn: false,
  fps: 0,
  handCount: 0,
  errorMessage: null,
  setLoading: (kind, cameraOn, micOn) => {
    set({
      inputKind: kind,
      trackingStatus: 'loading',
      cameraOn,
      micOn,
      fps: 0,
      handCount: 0,
      errorMessage: null,
    });
  },
  setFrameMetrics: (handCount, fps) => {
    set({
      trackingStatus: handCount > 0 ? 'tracking' : 'no_hand',
      handCount,
      fps,
    });
  },
  setStopped: () => {
    set({
      inputKind: null,
      trackingStatus: 'idle',
      cameraOn: false,
      micOn: false,
      fps: 0,
      handCount: 0,
    });
  },
  setError: (message) => {
    set({
      trackingStatus: 'error',
      cameraOn: false,
      micOn: false,
      fps: 0,
      handCount: 0,
      errorMessage: message,
    });
  },
  clearError: () => {
    set({ errorMessage: null });
  },
}));
