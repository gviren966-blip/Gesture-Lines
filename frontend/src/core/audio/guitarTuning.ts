import { CONFIG } from '@/core/config';
import type { Line, Vec2 } from '@/core/types';

/** Assigned permanent guitar note for a committed line (never reassigned). */
export interface GuitarNoteAssignment {
  readonly stringIndex: number;
  readonly fret: number;
  readonly frequencyHz: number;
  readonly midi: number;
}

const SEMITONES_PER_OCTAVE = 12;
const A4_MIDI = 69;
const A4_HZ = 440;
const MAX_FRET = 12;
const FIFTH_SEMITONES = 7;

/** Pitch classes (mod 12) belonging to E minor pentatonic: E(4), G(7), A(9), B(11), D(2). */
export const E_MINOR_PENTATONIC_PITCH_CLASSES: ReadonlySet<number> = new Set([2, 4, 7, 9, 11]);

/** Convert MIDI note number (69 = A4) to frequency in Hz using equal temperament. */
export function midiToHz(midi: number): number {
  return A4_HZ * Math.pow(2, (midi - A4_MIDI) / SEMITONES_PER_OCTAVE);
}

/** Convert frequency in Hz to nearest integer MIDI note number. */
export function hzToNearestMidi(hz: number): number {
  return Math.round(A4_MIDI + SEMITONES_PER_OCTAVE * Math.log2(hz / A4_HZ));
}

/** Compute frequency in Hz for `(stringIndex, fret)` anchored at exact open string Hz. */
export function guitarStringFretHz(
  stringIndex: number,
  fret: number,
  strings: readonly number[] = CONFIG.audio.strings,
): number {
  const safeString = Math.max(0, Math.min(strings.length - 1, stringIndex));
  const openHz = strings[safeString] ?? CONFIG.audio.strings[0] ?? 82.41;
  return openHz * Math.pow(2, fret / SEMITONES_PER_OCTAVE);
}

/** Return true when `(stringIndex, fret)` falls in E minor pentatonic (`E G A B D`). */
export function isFretInEMinorPentatonic(
  stringIndex: number,
  fret: number,
  strings: readonly number[] = CONFIG.audio.strings,
): boolean {
  const midi = hzToNearestMidi(guitarStringFretHz(stringIndex, fret, strings));
  const pitchClass = ((midi % SEMITONES_PER_OCTAVE) + SEMITONES_PER_OCTAVE) % SEMITONES_PER_OCTAVE;
  return E_MINOR_PENTATONIC_PITCH_CLASSES.has(pitchClass);
}

/** List valid E minor pentatonic frets `[0..12]` on a single open string. */
export function validPentatonicFretsForString(
  stringIndex: number,
  strings: readonly number[] = CONFIG.audio.strings,
): number[] {
  const frets: number[] = [];
  for (let fret = 0; fret <= MAX_FRET; fret += 1) {
    if (isFretInEMinorPentatonic(stringIndex, fret, strings)) {
      frets.push(fret);
    }
  }
  return frets;
}

const LOW_E_DEFAULT_HZ = 82.41;

/** E2 + B2 sine drone frequencies derived from the low-E string. */
export const GUITAR_DRONE_FREQS = {
  rootHz: CONFIG.audio.strings[0] ?? LOW_E_DEFAULT_HZ,
  fifthHz:
    (CONFIG.audio.strings[0] ?? LOW_E_DEFAULT_HZ) *
    Math.pow(2, FIFTH_SEMITONES / SEMITONES_PER_OCTAVE),
} as const;

let sortedScaleNotesCache: readonly GuitarNoteAssignment[] | null = null;

/** Sorted list of unique E minor pentatonic notes spanning all 6 strings (`0..12` frets). */
export function getGuitarScaleNotes(
  strings: readonly number[] = CONFIG.audio.strings,
): readonly GuitarNoteAssignment[] {
  if (strings === CONFIG.audio.strings && sortedScaleNotesCache) {
    return sortedScaleNotesCache;
  }
  const byMidi = new Map<number, GuitarNoteAssignment>();
  for (let stringIndex = 0; stringIndex < strings.length; stringIndex += 1) {
    for (const fret of validPentatonicFretsForString(stringIndex, strings)) {
      const frequencyHz = guitarStringFretHz(stringIndex, fret, strings);
      const midi = hzToNearestMidi(frequencyHz);
      if (!byMidi.has(midi)) {
        byMidi.set(midi, { stringIndex, fret, frequencyHz, midi });
      }
    }
  }
  const sorted = [...byMidi.values()].sort((a, b) => a.midi - b.midi);
  if (strings === CONFIG.audio.strings) {
    sortedScaleNotesCache = sorted;
  }
  return sorted;
}

/** Snap normalized length `[0, 1]` (longer = lower note) to an E minor pentatonic guitar note. */
export function snapLengthToGuitarScaleHz(
  lengthNorm: number,
  strings: readonly number[] = CONFIG.audio.strings,
): number {
  const scale = getGuitarScaleNotes(strings);
  const clamped = Math.max(0, Math.min(1, lengthNorm));
  const idx = Math.round((1 - clamped) * Math.max(0, scale.length - 1));
  return scale[idx]?.frequencyHz ?? strings[0] ?? CONFIG.audio.strings[0] ?? LOW_E_DEFAULT_HZ;
}

function slotToAssignment(slot: number, strings: readonly number[]): GuitarNoteAssignment {
  const count = strings.length;
  const stringIndex = ((slot % count) + count) % count;
  const fretTier = Math.floor(slot / count);
  const frets = validPentatonicFretsForString(stringIndex, strings);
  const fret = frets[Math.min(fretTier, Math.max(0, frets.length - 1))] ?? 0;
  const frequencyHz = guitarStringFretHz(stringIndex, fret, strings);
  return {
    stringIndex,
    fret,
    frequencyHz,
    midi: hzToNearestMidi(frequencyHz),
  };
}

function slotKey(note: Pick<GuitarNoteAssignment, 'stringIndex' | 'fret'>): string {
  return `${String(note.stringIndex)}:${String(note.fret)}`;
}

/**
 * Permanently assign a guitar string + E minor pentatonic fret to a newly committed line.
 * Lines 1..6 get open strings E2..E4; 7..24 step onto higher valid frets; never reassigns existing lines.
 */
export function assignGuitarNote(
  existingLines: readonly Line[],
  a: Vec2,
  b: Vec2,
  mode: 'creation' | 'length' = CONFIG.audio.stringAssignment,
  strings: readonly number[] = CONFIG.audio.strings,
): GuitarNoteAssignment {
  const used = new Set(
    existingLines
      .filter((line) => line.evictingAt === null && line.guitarNote !== undefined)
      .map((line) => (line.guitarNote ? slotKey(line.guitarNote) : '')),
  );

  if (mode === 'length') {
    const lenNorm = Math.min(1, Math.hypot(b.x - a.x, b.y - a.y) / Math.SQRT2);
    const scale = getGuitarScaleNotes(strings);
    const desiredIdx = Math.round((1 - lenNorm) * Math.max(0, scale.length - 1));
    let best = scale[desiredIdx] ?? slotToAssignment(0, strings);
    let bestDist = Infinity;
    for (let i = 0; i < scale.length; i += 1) {
      const candidate = scale[i];
      if (!candidate || used.has(slotKey(candidate))) {
        continue;
      }
      const d = Math.abs(i - desiredIdx);
      if (d < bestDist) {
        bestDist = d;
        best = candidate;
      }
    }
    return best;
  }

  for (let slot = 0; slot < CONFIG.lines.maxLines; slot += 1) {
    const candidate = slotToAssignment(slot, strings);
    if (!used.has(slotKey(candidate))) {
      return candidate;
    }
  }
  return slotToAssignment(existingLines.length % strings.length, strings);
}
