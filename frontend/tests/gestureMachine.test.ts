import { describe, expect, it } from 'vitest';
import { CONFIG } from '@/core/config';
import type { TrackedHand } from '@/core/types';
import { GestureMachine } from '@/vision/gestureMachine';

const VIEWPORT = { width: 1000, height: 600 };

function hand(
  id: string,
  side: 'left' | 'right',
  x: number,
  y: number,
  isPinching: boolean,
): TrackedHand {
  return {
    id,
    hand: side,
    landmarks: [],
    thumbTip: { x, y },
    indexTip: { x, y },
    pinchMidpoint: { x, y },
    pinchRatio: isPinching ? 0.18 : 0.6,
    isPinching,
    confidence: 0.95,
  };
}

describe('GestureMachine', () => {
  it('transitions IDLE -> ARMED_ONE -> STRETCHING (after >=2 frames) -> COMMIT -> IDLE', () => {
    const gm = new GestureMachine();
    expect(gm.getPhase()).toBe('IDLE');

    // One hand pinching enters ARMED_ONE.
    const r1 = gm.step([hand('h1', 'left', 0.2, 0.5, true)], 100, VIEWPORT);
    expect(r1.phase).toBe('ARMED_ONE');
    expect(r1.events).toEqual([]);

    // Frame 1 of both pinching stays ARMED_ONE until minPinchHoldFrames (2) is reached.
    const r2 = gm.step(
      [hand('h2', 'right', 0.7, 0.5, true), hand('h1', 'left', 0.2, 0.5, true)],
      116,
      VIEWPORT,
    );
    expect(r2.phase).toBe('ARMED_ONE');
    expect(r2.events).toEqual([]);

    // Frame 2 of both pinching starts STRETCHING ordered left-to-right in screen space.
    const r3 = gm.step(
      [hand('h2', 'right', 0.7, 0.4, true), hand('h1', 'left', 0.2, 0.6, true)],
      132,
      VIEWPORT,
    );
    expect(r3.phase).toBe('STRETCHING');
    expect(r3.liveLine).toEqual({ a: { x: 0.2, y: 0.6 }, b: { x: 0.7, y: 0.4 } });
    expect(r3.events).toEqual([
      { type: 'stretchStart' },
      { type: 'stretchUpdate', a: { x: 0.2, y: 0.6 }, b: { x: 0.7, y: 0.4 } },
    ]);

    // Release commits line because pixel length (500+ px) >= minLengthPx (40 px).
    const r4 = gm.step(
      [hand('h1', 'left', 0.2, 0.6, false), hand('h2', 'right', 0.7, 0.4, true)],
      148,
      VIEWPORT,
    );
    expect(r4.phase).toBe('IDLE');
    expect(r4.liveLine).toBeNull();
    expect(r4.events).toEqual([
      { type: 'commit', line: { a: { x: 0.2, y: 0.6 }, b: { x: 0.7, y: 0.4 } } },
    ]);
  });

  it('discards silently when released shorter than lines.minLengthPx', () => {
    const gm = new GestureMachine();
    const hLeft = hand('h1', 'left', 0.5, 0.5, true);
    const hRight = hand('h2', 'right', 0.52, 0.5, true); // 20px apart at 1000px width

    gm.step([hLeft, hRight], 100, VIEWPORT);
    const stretching = gm.step([hLeft, hRight], 116, VIEWPORT);
    expect(stretching.phase).toBe('STRETCHING');

    const released = gm.step([hLeft, hand('h2', 'right', 0.52, 0.5, false)], 132, VIEWPORT);
    expect(released.phase).toBe('IDLE');
    expect(released.events).toEqual([]);
  });

  it('tolerates brief hand loss <= 250ms and cancels without commit after > 250ms', () => {
    const gm = new GestureMachine();
    const hLeft = hand('h1', 'left', 0.2, 0.5, true);
    const hRight = hand('h2', 'right', 0.8, 0.5, true);

    gm.step([hLeft, hRight], 100, VIEWPORT);
    gm.step([hLeft, hRight], 116, VIEWPORT);

    // One hand lost for 200ms -> keeps STRETCHING and retains liveLine.
    const briefDrop = gm.step([hLeft], 200, VIEWPORT);
    expect(briefDrop.phase).toBe('STRETCHING');
    expect(briefDrop.events).toEqual([]);
    expect(briefDrop.liveLine).not.toBeNull();

    // Exceeds handLostCancelMs (250ms) -> cancels without committing.
    const timedOut = gm.step([hLeft], 200 + CONFIG.gesture.handLostCancelMs + 1, VIEWPORT);
    expect(timedOut.phase).toBe('IDLE');
    expect(timedOut.liveLine).toBeNull();
    expect(timedOut.events).toEqual([{ type: 'cancel' }]);
  });

  it('resets 2-frame hold requirement on pinch jitter before entering STRETCHING', () => {
    const gm = new GestureMachine();
    const h1 = hand('h1', 'left', 0.2, 0.5, true);
    const h2 = hand('h2', 'right', 0.8, 0.5, true);

    gm.step([h1, h2], 100, VIEWPORT); // both frame 1
    const dropped = gm.step([h1, hand('h2', 'right', 0.8, 0.5, false)], 116, VIEWPORT);
    expect(dropped.phase).toBe('ARMED_ONE');

    // Re-pinch must require 2 consecutive frames again.
    const rePinch1 = gm.step([h1, h2], 132, VIEWPORT);
    expect(rePinch1.phase).toBe('ARMED_ONE');
    const rePinch2 = gm.step([h1, h2], 148, VIEWPORT);
    expect(rePinch2.phase).toBe('STRETCHING');
  });

  it('supports explicit cancel() for Esc shortcut', () => {
    const gm = new GestureMachine();
    const h1 = hand('h1', 'left', 0.2, 0.5, true);
    const h2 = hand('h2', 'right', 0.8, 0.5, true);

    gm.step([h1, h2], 100, VIEWPORT);
    gm.step([h1, h2], 116, VIEWPORT);

    const cancelled = gm.cancel();
    expect(cancelled.phase).toBe('IDLE');
    expect(cancelled.liveLine).toBeNull();
    expect(cancelled.events).toEqual([{ type: 'cancel' }]);

    expect(gm.cancel().events).toEqual([]);
  });
});
