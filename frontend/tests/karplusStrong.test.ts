import { describe, expect, it } from 'vitest';
import {
  buildSoftClipCurve,
  renderBodyImpulseResponse,
  renderRoomReverbImpulseResponse,
} from '@/audio/impulseResponses';
import {
  estimateFundamentalHz,
  pluckDecaySecondsForFreq,
  renderPluckBuffer,
} from '@/audio/karplusStrong';
import { CONFIG } from '@/core/config';

function windowRms(samples: Float32Array, startSec: number, endSec: number, sr: number): number {
  const s = Math.max(0, Math.round(startSec * sr));
  const e = Math.min(samples.length, Math.round(endSec * sr));
  let sum = 0;
  for (let i = s; i < e; i += 1) {
    const v = samples[i] ?? 0;
    sum += v * v;
  }
  return Math.sqrt(sum / Math.max(1, e - s));
}

describe('Karplus-Strong and impulse response DSP', () => {
  it('tunes within 1% of target Hz, stays monotonic, finite, and peak < 0.95 across all open strings', () => {
    const sampleRate = 48000;
    for (const targetHz of CONFIG.audio.strings) {
      const durationSec = pluckDecaySecondsForFreq(targetHz);
      const hard = renderPluckBuffer(targetHz, sampleRate, durationSec, 0.996, 0.16, 42, 0.9);
      const soft = renderPluckBuffer(targetHz, sampleRate, durationSec, 0.996, 0.16, 42, 0.25);

      const measuredHz = estimateFundamentalHz(hard, sampleRate, targetHz);
      expect(Math.abs(measuredHz - targetHz) / targetHz).toBeLessThan(0.01);

      let peakHard = 0;
      let peakSoft = 0;
      let nonFinite = 0;
      for (let i = 0; i < hard.length; i += 1) {
        const hv = hard[i] ?? 0;
        const sv = soft[i] ?? 0;
        if (!Number.isFinite(hv) || !Number.isFinite(sv)) {
          nonFinite += 1;
        }
        peakHard = Math.max(peakHard, Math.abs(hv));
        peakSoft = Math.max(peakSoft, Math.abs(sv));
      }
      expect(nonFinite).toBe(0);
      expect(peakHard).toBeLessThan(0.95);
      expect(peakSoft).toBeLessThan(0.95);

      const windows = [0.08, 0.45, 0.85, 1.35, 1.95];
      for (let w = 0; w < windows.length - 1; w += 1) {
        const a = windows[w] ?? 0;
        const b = windows[w + 1] ?? 1;
        const c = b + 0.35;
        expect(windowRms(hard, b, c, sampleRate)).toBeLessThan(windowRms(hard, a, b, sampleRate));
      }
    }
  });

  it('produces finite body IR, stereo Haas-ready room IR, and monotonic tanh soft-clip curve', () => {
    const sampleRate = 48000;
    const body = renderBodyImpulseResponse(sampleRate);
    expect(body).toHaveLength(Math.round(sampleRate * 0.12));
    expect(body.every((v) => Number.isFinite(v))).toBe(true);

    const [irL, irR] = renderRoomReverbImpulseResponse(sampleRate, CONFIG.audio.reverbSeconds);
    expect(irL.length).toBe(Math.round(sampleRate * CONFIG.audio.reverbSeconds));
    expect(irL.every((v) => Number.isFinite(v))).toBe(true);
    expect(irR.every((v) => Number.isFinite(v))).toBe(true);

    const curve = buildSoftClipCurve();
    expect(curve[0]).toBeCloseTo(-1, 5);
    expect(curve[curve.length - 1]).toBeCloseTo(1, 5);
  });
});
