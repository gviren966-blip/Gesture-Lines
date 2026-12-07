/**
 * Centralized configuration for Gesture Lines.
 * Every tunable constant lives here with a comment stating its unit.
 */
export const CONFIG = {
  tracking: {
    /** count: maximum simultaneous hands tracked */
    maxHands: 2,
    /** probability [0, 1]: minimum confidence to detect a new hand */
    minDetectionConfidence: 0.6,
    /** probability [0, 1]: minimum confidence to keep tracking a hand */
    minTrackingConfidence: 0.6,
    /** probability [0, 1]: minimum hand presence confidence across frames */
    minPresenceConfidence: 0.6,
    /** URL: MediaPipe HandLandmarker task bundle */
    modelUrl:
      'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    /** URL: MediaPipe Tasks Vision WASM asset base path matching installed package version */
    wasmBaseUrl: 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm',
    /** milliseconds: elapsed absence before resetting a hand's One Euro filters */
    filterResetTimeoutMs: 500,
    /** normalized [0, 1]: maximum inter-frame wrist jump to retain a hand's stable ID */
    handMatchMaxDist: 0.25,
    /** milliseconds: averaging window for the dev FPS readout */
    fpsSampleWindowMs: 500,
  },
  camera: {
    /** pixels: ideal webcam capture width */
    width: 1280,
    /** pixels: ideal webcam capture height */
    height: 720,
    /** string: preferred front-facing webcam constraint */
    facingMode: 'user',
  },
  pinch: {
    /** dimensionless ratio: thumb-index tip distance / palm size to enter pinch (hysteresis low) */
    enterRatio: 0.25,
    /** dimensionless ratio: thumb-index tip distance / palm size to exit pinch (hysteresis high) */
    exitRatio: 0.35,
  },
  gesture: {
    /** frames: consecutive frames both hands must pinch before STRETCHING begins */
    minPinchHoldFrames: 2,
    /** milliseconds: maximum hand dropout time while STRETCHING before cancelling */
    handLostCancelMs: 250,
  },
  smoothing: {
    /** Hz: One Euro minimum cutoff frequency when stationary */
    oneEuroMinCutoff: 1.5,
    /** 1/unit: One Euro speed coefficient reducing lag during fast motion */
    oneEuroBeta: 0.02,
    /** Hz: One Euro cutoff frequency for velocity derivative smoothing */
    oneEuroDCutoff: 1.0,
    /** milliseconds per second: timestamp conversion factor */
    msPerSecond: 1000,
  },
  lines: {
    /** count: maximum active ruler lines allowed in the scene */
    maxLines: 24,
    /** pixels: minimum line length required to commit a stretched line */
    minLengthPx: 40,
    /** pixels: spacing between minor ruler ticks along a line */
    tickSpacingPx: 18,
    /** count: number of minor tick intervals between major ruler ticks */
    majorTickEvery: 5,
    /** pixels: default stroke thickness of a ruler line */
    defaultThicknessPx: 2.5,
    /** milliseconds: fade-out duration when the oldest line is evicted past maxLines */
    evictFadeMs: 600,
    /** pixels: simple placeholder stroke width used before final ruler styling */
    simpleLineWidthPx: 2,
    /** pixels: dash and gap lengths for the live dashed preview segment */
    previewDashPx: [8, 6] as readonly number[],
  },
  pluck: {
    /** boolean flag (OPTIONAL): enable fingertip line plucking */
    pluckEnabled: true,
    /** landmark indices: MediaPipe thumb, index, middle, ring, pinky tips */
    fingertips: [4, 8, 12, 16, 20] as readonly number[],
    /** normalized [0, 1]: maximum fingertip-to-line distance to trigger a pluck */
    hitThresholdNorm: 0.025,
    /** normalized units / second: minimum fingertip speed required to pluck */
    minSpeedNormPerSec: 0.35,
    /** normalized units / second: reference fingertip speed mapping to normalized speed 1.0 */
    maxSpeedNormPerSec: 3.0,
    /** milliseconds: minimum debounce interval between consecutive plucks on the same line */
    debounceMs: 250,
  },
  energy: {
    /** seconds: excitation decay duration back to rest */
    decaySeconds: 2.5,
    /** count: polyline segments used when rendering electric arc jitter */
    arcSegments: 14,
    /** pixels: peak perpendicular arc displacement at full energy */
    arcJitterPx: 10,
  },
  particles: {
    /** count: maximum simultaneous spark particles in the pool */
    maxParticles: 600,
    /** milliseconds: lifetime of a newly emitted spark particle */
    sparkLifeMs: 550,
  },
  skeleton: {
    /** pixels: stroke thickness for hand skeleton bones */
    boneWidthPx: 2,
    /** pixels: radius for hand landmark joint dots */
    jointRadiusPx: 4,
    /** pixels: radius for active pinch ring */
    pinchRingRadiusPx: 12,
    /** pixels: stroke width for active pinch ring */
    pinchRingWidthPx: 2.5,
  },
  audio: {
    /** linear gain [0, 1]: Web Audio master output level */
    masterGain: 0.5,
    /** boolean flag: enable synthesized sound effects */
    enableSfx: true,
    /** boolean flag: enable microphone-reactive visual modulation */
    enableMicReactive: true,
    /** boolean flag (OPTIONAL): enable voice commands */
    enableVoiceCommands: false,
  },
  api: {
    /** URL path prefix: proxied by Vite dev server to the FastAPI backend */
    baseUrl: '/api',
    /** HTTP status code: 204 No Content */
    noContentStatus: 204,
  },
  shortcuts: {
    /** key: undo last committed line */
    undo: 'z',
    /** key: clear all committed lines */
    clear: 'c',
    /** key: cancel active stretched line */
    cancel: 'Escape',
  },
  math: {
    /** dimensionless: floating-point tolerance for collinearity and zero-length guards */
    epsilon: 1e-9,
  },
  theme: {
    /** hex sRGB strings: pastel line tints cycled in order as lines are created */
    linePalette: [
      '#FFFFFF', // white
      '#A8FFE4', // mint
      '#FFB3E6', // pink
      '#FFF7A8', // pale yellow
      '#C9B8FF', // lavender
      '#A8DCFF', // sky
    ] as const,
    /** hex sRGB string: hand skeleton bone stroke color */
    skeletonBoneColor: '#3DDC4A',
    /** hex sRGB string: hand skeleton joint marker color */
    skeletonJointColor: '#E5262B',
    /** hex sRGB string: active pinch ring highlight color */
    pinchRingColor: '#FF6A3D',
    /** hex sRGB string: Stage 4 neutral segment stroke color */
    simpleLineColor: '#FFFFFF',
  },
} as const;

export type AppConfig = typeof CONFIG;
