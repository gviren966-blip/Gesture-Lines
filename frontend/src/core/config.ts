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
    /** pixels: base stroke width of a committed ruler line */
    defaultThicknessPx: 1.5,
    /** alpha [0, 1]: committed ruler line opacity at rest */
    restOpacity: 0.9,
    /** pixels: minor perpendicular ruler tick length */
    minorTickLengthPx: 6,
    /** pixels: major perpendicular ruler tick length */
    majorTickLengthPx: 12,
    /** pixels: ruler tick mark stroke width */
    tickWidthPx: 1,
    /** pixels: distance from line endpoints over which ticks fade out */
    tickEndFadePx: 36,
    /** pixels: length of perpendicular end-cap bar at each endpoint */
    endCapBarLengthPx: 10,
    /** pixels: radius of tiny diamond cap at each endpoint */
    endCapDiamondRadiusPx: 3.5,
    /** ratio [0, 1]: faint palette tint blended into near-white at rest (energy 0) */
    restTintMix: 0.14,
    /** milliseconds: fade-out duration when the oldest line is evicted past maxLines */
    evictFadeMs: 600,
    /** pixels: stroke width for live preview dashed line */
    simpleLineWidthPx: 1.5,
    /** pixels: dash and gap lengths for the live dashed preview segment */
    previewDashPx: [8, 6] as readonly number[],
    /** normalized [0, 1]: base arc energy of the live preview line while stretching */
    liveBaseEnergy: 0.8,
    /** normalized [0, 1]: extra arc energy added when hands stretch rapidly */
    liveSpeedBoost: 0.2,
    /** normalized units / second: stretch speed giving full liveSpeedBoost */
    liveSpeedScaleNormPerSec: 1.5,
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
    /** count: legacy polyline segment count */
    arcSegments: 14,
    /** count: midpoint displacement iterations for jagged lightning arcs */
    arcIterations: 4,
    /** pixels: peak perpendicular arc displacement at full energy */
    arcJitterPx: 10,
    /** Hz: lightning re-seed frequency per second */
    arcReseedHz: 30,
    /** pixels: shadowBlur radius for wide soft lightning glow pass */
    arcGlowBlurPx: 12,
    /** pixels: stroke width for wide soft lightning glow pass */
    arcGlowWidthPx: 6,
    /** pixels: stroke width for medium colored lightning core pass */
    arcCoreWidthPx: 2.5,
    /** pixels: stroke width for thin white-hot lightning core pass */
    arcHotWidthPx: 1.1,
    /** alpha [0, 1]: opacity multiplier for wide lightning glow pass */
    arcGlowAlpha: 0.35,
    /** probability [0, 1]: chance a secondary lightning branch spawns at arc vertices */
    arcBranchProbability: 0.3,
    /** ratio [0, 1]: secondary branch length as fraction of parent segment */
    arcBranchLengthRatio: 0.18,
    /** count: sample points in the vibrating standing-wave string polyline */
    stringWavePoints: 24,
    /** pixels: peak perpendicular standing-wave amplitude at full energy */
    stringWaveAmpPx: 8,
    /** radians / second: standing-wave oscillation angular frequency */
    stringWaveFreqRadPerSec: 42,
    /** 1 / second: standing-wave exponential damping rate */
    stringWaveDecayPerSec: 1.6,
  },
  particles: {
    /** count: maximum simultaneous spark particles in the pool */
    maxParticles: 600,
    /** milliseconds: lifetime of a newly emitted spark particle */
    sparkLifeMs: 550,
    /** ratio [0, 1]: random +/- lifetime variation fraction for newly spawned sparks */
    sparkLifeJitterRatio: 0.3,
    /** normalized [0, 1]: minimum line energy required to emit sparks */
    energyThreshold: 0.2,
    /** particles / second: spark emission rate along an energized line */
    lineEmitRatePerSec: 28,
    /** particles / second: spark emission rate at an energized line intersection */
    intersectionEmitRatePerSec: 45,
    /** count: sparks burst from each endpoint when a line commits */
    commitBurstCount: 14,
    /** pixels / second: minimum initial spark drift speed */
    sparkMinSpeedPx: 20,
    /** pixels / second: maximum initial spark drift speed */
    sparkMaxSpeedPx: 110,
    /** pixels: rendered radius of a spark particle */
    sparkRadiusPx: 1.6,
    /** 1 / second: velocity damping rate for drifting sparks */
    sparkDragPerSec: 2.2,
  },
  skeleton: {
    /** pixels: stroke thickness for hand skeleton bones */
    boneWidthPx: 2,
    /** pixels: radius for hand landmark joint dots */
    jointRadiusPx: 4,
    /** pixels: radius of separate thumb/index rings before pinch merge */
    fingerTipRingRadiusPx: 6,
    /** pixels: stroke width of separate thumb/index rings */
    fingerTipRingWidthPx: 1.8,
    /** pixels: radius for merged active pinch ring */
    pinchRingRadiusPx: 12,
    /** pixels: stroke width for active pinch ring */
    pinchRingWidthPx: 2.5,
  },
  audio: {
    /** linear gain [0, 1]: low default Web Audio master output level (feedback guard) */
    masterGain: 0.35,
    /** boolean flag: enable synthesized sound effects */
    enableSfx: true,
    /** boolean flag (OPTIONAL): enable mic/file audio reactive visuals (default off) */
    enableMicReactive: false,
    /** boolean flag (OPTIONAL): enable voice commands (default off) */
    enableVoiceCommands: false,
    /** Hz: root frequency for the continuous low drone and pentatonic scale (~135 Hz) */
    rootNoteHz: 135,
    /** semitones: major pentatonic intervals cycled across two octaves */
    pentatonicSemitones: [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24] as readonly number[],
    /** linear ratio [0, 1]: wet convolution reverb send mix */
    reverbMix: 0.22,
    /** seconds: procedural reverb impulse tail length */
    reverbSeconds: 1.4,
    /** milliseconds: stagger delay between notes when multiple lines pluck in one sweep */
    strumStaggerMs: 28,
    /** linear gain [0, 1]: peak continuous low drone gain at full scene energy */
    droneGain: 0.14,
    /** linear gain [0, 1]: near-silent resting drone floor when no lines are energized */
    droneIdleGain: 0.004,
    /** linear gain [0, 1]: maximum plucked-string voice gain */
    pluckGain: 0.24,
    /** seconds: plucked-string amplitude and lowpass decay duration */
    pluckDecaySeconds: 0.85,
    /** count: maximum simultaneous synth pluck voices before stealing oldest */
    maxPolyphony: 8,
    /** seconds: filtered noise click duration on pinch down */
    pinchClickSeconds: 0.02,
    /** linear gain [0, 1]: pinch click amplitude */
    pinchClickGain: 0.12,
    /** Hz: bandpass center frequency for pinch click */
    pinchClickHz: 2200,
    /** seconds: theremin-like stretch tone smoothing time constant (`setTargetAtTime`) */
    stretchSmoothSeconds: 0.035,
    /** linear gain [0, 1]: sustained stretch tone gain */
    stretchGain: 0.09,
    /** Hz: lowest stretch tone frequency (at longest line) */
    stretchMinHz: 180,
    /** Hz: highest stretch tone frequency (at shortest line) */
    stretchMaxHz: 660,
    /** seconds: commit zap downward sweep duration */
    commitZapSeconds: 0.25,
    /** linear gain [0, 1]: commit zap peak gain */
    commitZapGain: 0.2,
    /** seconds: rising filtered-noise sweep duration on large spark burst */
    sparkSweepSeconds: 1.0,
    /** linear gain [0, 1]: peak spark burst sweep gain */
    sparkSweepGain: 0.16,
    /** count: energized line intersections required simultaneously to trigger spark sweep */
    sparkSweepMinCrossings: 3,
    /** milliseconds: cooldown between consecutive spark burst sweeps */
    sparkSweepCooldownMs: 1200,
    /** seconds: smoothing time constant for drone level and gain updates */
    droneSmoothSeconds: 0.18,
    /** count: FFT window size for micAnalyser (`AnalyserNode.fftSize`) */
    analyserFftSize: 1024,
    /** coefficient [0, 1]: fast attack smoothing weight for RMS mic meter */
    micAttackAlpha: 0.45,
    /** coefficient [0, 1]: slower release smoothing weight for RMS mic meter */
    micReleaseAlpha: 0.12,
    /** multiplier: gain applied to raw RMS amplitude before clamping [0, 1] */
    micRmsGain: 3.5,
    /** multiplier: extra lightning jitter amplitude added at mic level 1.0 */
    micJitterBoost: 1.5,
    /** multiplier: extra spark emission rate added at mic level 1.0 */
    micSparkBoost: 2.0,
    /** dB: master DynamicsCompressor threshold */
    compressorThresholdDb: -12,
    /** ratio: master DynamicsCompressor compression ratio */
    compressorRatio: 8,
  },
  api: {
    /** URL path prefix: proxied by Vite dev server to the FastAPI backend */
    baseUrl: '/api',
    /** HTTP status code: 204 No Content */
    noContentStatus: 204,
  },
  persistence: {
    /** milliseconds: debounce delay before autosaving edited lines to an open session */
    autosaveDebounceMs: 1500,
    /** string: localStorage key remembering dismissed onboarding card */
    onboardingStorageKey: 'gesture-lines:onboarding-dismissed',
    /** milliseconds: auto-dismiss duration for error/status toast notifications */
    toastDurationMs: 4200,
  },
  recording: {
    /** fps: frame rate passed to `canvas.captureStream` */
    captureFps: 30,
    /** milliseconds: MediaRecorder chunk emission interval */
    timesliceMs: 500,
    /** milliseconds: UI recording timer refresh interval */
    timerTickMs: 250,
    /** pixels: maximum offscreen composite canvas width */
    maxCompositeWidth: 1280,
    /** pixels: maximum offscreen composite canvas height */
    maxCompositeHeight: 720,
    /** milliseconds: interval between transcription status polls */
    transcriptPollMs: 2000,
    /** count: maximum transcription status polls before stopping */
    transcriptPollMaxAttempts: 60,
    /** bytes / MiB: multiplier converting megabytes into bytes */
    bytesPerMib: 1048576,
    /** MIME types: ordered MediaRecorder codec preference list */
    mimeCandidates: [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
      'video/mp4',
    ] as readonly string[],
  },
  ui: {
    /** boolean: show hand skeleton overlay by default */
    showSkeletonDefault: true,
    /** milliseconds: interval cycling the 3-step onboarding hint highlight */
    onboardingStepMs: 1800,
    /** pixels: minimum accessible interactive touch target dimension */
    minTouchTargetPx: 44,
    /** linear ratio [0, 0.4]: upper slider bound for continuous drone level */
    maxDroneGain: 0.4,
    /** milliseconds: upper slider bound for strum chord stagger */
    maxStrumStaggerMs: 100,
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
    /** hex sRGB string: Stage 4/live neutral white stroke color */
    simpleLineColor: '#FFFFFF',
  },
} as const;

export type AppConfig = typeof CONFIG;
