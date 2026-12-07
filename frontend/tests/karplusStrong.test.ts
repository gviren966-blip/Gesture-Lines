import { describe, expect, it } from 'vitest';
import { estimateFundamentalHz, renderPluckBuffer } from '@/audio/karplusStrong';
import { CONFIG } from '@/core/config';

describe('Karplus-Strong physical model string synthesis', () => {
  it('tunes within 1% of target frequency via autocorrelation for all six open guitar strings', () => {
    const sampleRate = 48000;
    for (const targetHz of CONFIG.audio.strings) {
      const samples = renderPluckBuffer(targetHz, sampleRate, 0.8, 0.996, 0.18, 42);
      const measuredHz = estimateFundamentalHz(samples, sampleRate, targetHz);
      const relativeError = Math.abs(measuredHz - targetHz) / targetHz;
      expect(relativeError).toBeLessThan(0.01);
    }
  });

  it('produces brighter bridge attack than midpoint pick position and stays deterministic', () => {
    const sampleRate = 44100;
    const a = renderPluckBuffer(196, sampleRate, 0.25, 0.996, 0.12, 7);
    const b = renderPluckBuffer(196, sampleRate, 0.25, 0.996, 0.12, 7);
    expect(a).toEqual(b);

    const mid = renderPluckBuffer(196, sampleRate, 0.25, 0.996, 0.5, 7);
    const hfEnergy = (buf: Float32Array): number => {
      let sum = 0;
      for (let i = 1; i < Math.min(2000, buf.length); i += 1) {
        const d = (buf[i] ?? 0) - (buf[i - 1] ?? 0);
        sum += d * d;
      }
      return sum;
    };
    expect(hfEnergy(a)).toBeGreaterThan(hfEnergy(mid));
  });
});
