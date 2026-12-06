import { describe, expect, it } from 'vitest';
import { OneEuroFilter } from '@/core/math/oneEuro';

describe('OneEuroFilter', () => {
  it('returns the initial sample unchanged', () => {
    const filter = new OneEuroFilter();
    expect(filter.filter(42, 1000)).toBe(42);
  });

  it('smooths alternating high-frequency jitter around zero', () => {
    const filter = new OneEuroFilter({ minCutoff: 1.0, beta: 0.0 });
    const rawValues = [0, 10, -10, 10, -10, 10, -10];
    const outputs = rawValues.map((value, idx) => filter.filter(value, 1000 + idx * 16));

    const maxFiltered = Math.max(...outputs.slice(1).map((v) => Math.abs(v)));
    expect(maxFiltered).toBeLessThan(10);
  });

  it('reduces lag during fast motion when beta is increased', () => {
    const lowBeta = new OneEuroFilter({ minCutoff: 1.0, beta: 0.0 });
    const highBeta = new OneEuroFilter({ minCutoff: 1.0, beta: 0.5 });

    let outLow = 0;
    let outHigh = 0;
    for (let i = 0; i < 15; i += 1) {
      const t = 1000 + i * 16;
      const target = i * 40;
      outLow = lowBeta.filter(target, t);
      outHigh = highBeta.filter(target, t);
    }

    const finalTarget = 14 * 40;
    expect(Math.abs(finalTarget - outHigh)).toBeLessThan(Math.abs(finalTarget - outLow));
  });

  it('guards duplicate or non-increasing timestamps without producing NaN', () => {
    const filter = new OneEuroFilter();
    const first = filter.filter(10, 1000);
    const duplicate = filter.filter(20, 1000);
    const backwards = filter.filter(30, 995);

    expect(Number.isFinite(duplicate)).toBe(true);
    expect(duplicate).toBe(first);
    expect(Number.isFinite(backwards)).toBe(true);
    expect(backwards).toBe(first);
  });

  it('resets state so subsequent input starts fresh', () => {
    const filter = new OneEuroFilter();
    filter.filter(0, 1000);
    filter.filter(100, 1016);
    filter.reset();

    expect(filter.filter(250, 2000)).toBe(250);
  });
});
