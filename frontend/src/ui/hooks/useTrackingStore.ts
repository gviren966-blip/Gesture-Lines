import { create } from 'zustand';
import type { TrackedHand } from '@/core/types';
import type { InputErrorCode } from '@/input/inputSource';

/** High-level tracking lifecycle status displayed in the UI status chip. */
export type TrackingStatus = 'idle' | 'loading' | 'tracking' | 'no_hand' | 'error';

/** Active video source mode. */
export type ActiveInputKind = 'camera' | 'file' | null;

/** Zustand store state for input, tracking, and designed error states. */
export interface TrackingStoreState {
  readonly inputKind: ActiveInputKind;
  readonly trackingStatus: TrackingStatus;
  readonly cameraOn: boolean;
  readonly micOn: boolean;
  readonly fps: number;
  readonly renderMs: number;
  readonly hands: readonly TrackedHand[];
  readonly errorMessage: string | null;
  readonly errorCode: InputErrorCode | null;
  setLoading: (kind: Exclude<ActiveInputKind, null>, cameraOn: boolean, micOn: boolean) => void;
  setFrame: (hands: readonly TrackedHand[], fps: number) => void;
  setRenderMs: (renderMs: number) => void;
  setMicOn: (micOn: boolean) => void;
  setStopped: () => void;
  setError: (message: string, code?: InputErrorCode | null) => void;
  clearError: () => void;
}

/** Shared Zustand store for input source state, tracked hands, privacy flags, and status. */
export const useTrackingStore = create<TrackingStoreState>((set) => ({
  inputKind: null,
  trackingStatus: 'idle',
  cameraOn: false,
  micOn: false,
  fps: 0,
  renderMs: 0,
  hands: [],
  errorMessage: null,
  errorCode: null,
  setLoading: (kind, cameraOn, micOn) => {
    set({
      inputKind: kind,
      trackingStatus: 'loading',
      cameraOn,
      micOn,
      fps: 0,
      hands: [],
      errorMessage: null,
      errorCode: null,
    });
  },
  setFrame: (hands, fps) => {
    set({
      trackingStatus: hands.length > 0 ? 'tracking' : 'no_hand',
      hands,
      fps,
    });
  },
  setRenderMs: (renderMs) => {
    set({ renderMs });
  },
  setMicOn: (micOn) => {
    set({ micOn });
  },
  setStopped: () => {
    set({
      inputKind: null,
      trackingStatus: 'idle',
      cameraOn: false,
      micOn: false,
      fps: 0,
      hands: [],
    });
  },
  setError: (message, code = null) => {
    set({
      trackingStatus: 'error',
      cameraOn: false,
      micOn: false,
      fps: 0,
      hands: [],
      errorMessage: message,
      errorCode: code,
    });
  },
  clearError: () => {
    set({ errorMessage: null, errorCode: null });
  },
}));
