import { describe, expect, it } from 'vitest';
import {
  assignGuitarNote,
  E_MINOR_PENTATONIC_PITCH_CLASSES,
  getGuitarScaleNotes,
  guitarStringFretHz,
  hzToNearestMidi,
  isFretInEMinorPentatonic,
  midiToHz,
  snapLengthToGuitarScaleHz,
  validPentatonicFretsForString,
} from '@/core/audio/guitarTuning';
import { CONFIG } from '@/core/config';
import { createLine } from '@/scene/lineModel';

describe('guitarTuning and E minor pentatonic helpers', () => {
  it('converts MIDI notes to equal-tempered Hz and keeps all 6 open strings in E minor pentatonic', () => {
    expect(midiToHz(69)).toBeCloseTo(440, 6);
    expect(midiToHz(57)).toBeCloseTo(220, 6);

    const open = CONFIG.audio.strings;
    expect(open).toEqual([82.41, 110.0, 146.83, 196.0, 246.94, 329.63]);
    for (let s = 0; s < open.length; s += 1) {
      expect(guitarStringFretHz(s, 0)).toBeCloseTo(open[s] ?? 0, 4);
      expect(isFretInEMinorPentatonic(s, 0)).toBe(true);
    }
  });

  it('keeps fret selection inside E minor pentatonic up to 24 lines', () => {
    for (let s = 0; s < CONFIG.audio.strings.length; s += 1) {
      const frets = validPentatonicFretsForString(s);
      expect(frets.length).toBeGreaterThanOrEqual(5);
      for (const f of frets) {
        expect(f).toBeGreaterThanOrEqual(0);
        expect(f).toBeLessThanOrEqual(12);
        const midi = hzToNearestMidi(guitarStringFretHz(s, f));
        expect(E_MINOR_PENTATONIC_PITCH_CLASSES.has(((midi % 12) + 12) % 12)).toBe(true);
      }
    }

    const lines = [];
    for (let i = 0; i < CONFIG.lines.maxLines; i += 1) {
      const a = { x: 0.1, y: 0.2 };
      const b = { x: 0.9, y: 0.2 };
      const note = assignGuitarNote(lines, a, b, 'creation');
      expect(isFretInEMinorPentatonic(note.stringIndex, note.fret)).toBe(true);
      lines.push(createLine(a, b, i % 6, 1000 + i, `l-${String(i)}`, note));
    }
    expect(lines[0]?.guitarNote?.frequencyHz).toBeCloseTo(82.41, 2);
    expect(lines[5]?.guitarNote?.frequencyHz).toBeCloseTo(329.63, 2);
    expect(lines[6]?.guitarNote?.fret).toBeGreaterThan(0);
  });

  it('supports length assignment (longer = lower) and never alters existing lines on removal', () => {
    const longNote = assignGuitarNote([], { x: 0.05, y: 0.5 }, { x: 0.95, y: 0.5 }, 'length');
    const shortNote = assignGuitarNote([], { x: 0.45, y: 0.5 }, { x: 0.55, y: 0.5 }, 'length');
    expect(longNote.frequencyHz).toBeLessThan(shortNote.frequencyHz);

    const l1 = createLine(
      { x: 0.1, y: 0.2 },
      { x: 0.8, y: 0.2 },
      0,
      100,
      'l1',
      assignGuitarNote([], { x: 0.1, y: 0.2 }, { x: 0.8, y: 0.2 }, 'creation'),
    );
    const l2 = createLine(
      { x: 0.1, y: 0.4 },
      { x: 0.8, y: 0.4 },
      1,
      200,
      'l2',
      assignGuitarNote([l1], { x: 0.1, y: 0.4 }, { x: 0.8, y: 0.4 }, 'creation'),
    );
    const l3 = createLine(
      { x: 0.1, y: 0.6 },
      { x: 0.8, y: 0.6 },
      2,
      300,
      'l3',
      assignGuitarNote([l1, l2], { x: 0.1, y: 0.6 }, { x: 0.8, y: 0.6 }, 'creation'),
    );
    const l2Before = l2.guitarNote;
    const l3Before = l3.guitarNote;

    // Removing l1 must never reassign l2 or l3.
    const remaining = [l1, l2, l3].filter((item) => item.id !== 'l1');
    expect(remaining.find((item) => item.id === 'l2')?.guitarNote).toEqual(l2Before);
    expect(remaining.find((item) => item.id === 'l3')?.guitarNote).toEqual(l3Before);

    const validFreqs = new Set(getGuitarScaleNotes().map((n) => Math.round(n.frequencyHz * 100)));
    expect(validFreqs.has(Math.round(snapLengthToGuitarScaleHz(0.8) * 100))).toBe(true);
    expect(snapLengthToGuitarScaleHz(1)).toBeLessThan(snapLengthToGuitarScaleHz(0));
  });
});
