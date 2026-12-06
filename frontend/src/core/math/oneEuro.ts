import { CONFIG } from '@/core/config';

/**
 * Configuration options for a `OneEuroFilter` instance.
 */
export interface OneEuroFilterOptions {
  /** Hz: minimum cutoff frequency at zero velocity */
  readonly minCutoff?: number;
  /** 1/unit: speed coefficient controlling lag reduction */
  readonly beta?: number;
  /** Hz: cutoff frequency for derivative smoothing */
  readonly dCutoff?: number;
}

class LowPassFilter {
  private initialized = false;
  private rawPrev = 0;
  private hatPrev = 0;

  filter(value: number, alpha: number): number {
    this.rawPrev = value;
    if (!this.initialized) {
      this.hatPrev = value;
      this.initialized = true;
      return value;
    }
    const filtered = alpha * value + (1 - alpha) * this.hatPrev;
    this.hatPrev = filtered;
    return filtered;
  }

  lastRaw(): number {
    return this.rawPrev;
  }

  lastFiltered(): number {
    return this.hatPrev;
  }

  reset(): void {
    this.initialized = false;
    this.rawPrev = 0;
    this.hatPrev = 0;
  }
}

function smoothingAlpha(cutoffHz: number, dtSeconds: number): number {
  const safeCutoff = Math.max(cutoffHz, CONFIG.math.epsilon);
  const tau = 1 / (2 * Math.PI * safeCutoff);
  return 1 / (1 + tau / dtSeconds);
}

/**
 * Adaptive low-pass filter (Casiez et al., 2012) that reduces jitter at rest
 * while minimizing lag during rapid motion.
 */
export class OneEuroFilter {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;
  private readonly xFilter = new LowPassFilter();
  private readonly dxFilter = new LowPassFilter();
  private lastTimestampMs: number | null = null;

  constructor(options: OneEuroFilterOptions = {}) {
    this.minCutoff = options.minCutoff ?? CONFIG.smoothing.oneEuroMinCutoff;
    this.beta = options.beta ?? CONFIG.smoothing.oneEuroBeta;
    this.dCutoff = options.dCutoff ?? CONFIG.smoothing.oneEuroDCutoff;
  }

  /**
   * Filter a scalar sample at `timestampMs` (monotonically increasing milliseconds).
   */
  filter(value: number, timestampMs: number): number {
    if (this.lastTimestampMs === null) {
      this.lastTimestampMs = timestampMs;
      this.dxFilter.filter(0, 1);
      return this.xFilter.filter(value, 1);
    }

    const dtSeconds = (timestampMs - this.lastTimestampMs) / CONFIG.smoothing.msPerSecond;
    if (dtSeconds <= CONFIG.math.epsilon) {
      // Ignore duplicate or out-of-order timestamps to avoid NaN/Inf derivatives.
      return this.xFilter.lastFiltered();
    }

    this.lastTimestampMs = timestampMs;
    const dx = (value - this.xFilter.lastRaw()) / dtSeconds;
    const edx = this.dxFilter.filter(dx, smoothingAlpha(this.dCutoff, dtSeconds));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);

    return this.xFilter.filter(value, smoothingAlpha(cutoff, dtSeconds));
  }

  /**
   * Reset internal filter state so the next sample starts fresh.
   */
  reset(): void {
    this.lastTimestampMs = null;
    this.xFilter.reset();
    this.dxFilter.reset();
  }
}
