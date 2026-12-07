import { CONFIG } from '@/core/config';

/**
 * Precomputed RGBA lookup tables built once at startup so the 60 fps canvas loop
 * performs zero per-frame string allocations.
 */
interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const ENERGY_STEPS = 16;
const ALPHA_STEPS = 16;
const WHITE_RGB: RgbColor = { r: 255, g: 255, b: 255 };

function parseHexRgb(hex: string): RgbColor {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return {
    r: Number.isFinite(r) ? r : WHITE_RGB.r,
    g: Number.isFinite(g) ? g : WHITE_RGB.g,
    b: Number.isFinite(b) ? b : WHITE_RGB.b,
  };
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function formatRgba(rgb: RgbColor, alpha: number): string {
  return `rgba(${String(rgb.r)},${String(rgb.g)},${String(rgb.b)},${alpha.toFixed(2)})`;
}

// Dimensions: [hueIndex][energyBucket][alphaBucket]
const PALETTE_RGBA_LUT: readonly (readonly (readonly string[])[])[] = CONFIG.theme.linePalette.map(
  (hex) => {
    const tint = parseHexRgb(hex);
    return Array.from({ length: ENERGY_STEPS + 1 }, (_, eIdx) => {
      const energy = eIdx / ENERGY_STEPS;
      const mix = CONFIG.lines.restTintMix + (1 - CONFIG.lines.restTintMix) * energy;
      const blended: RgbColor = {
        r: lerpChannel(WHITE_RGB.r, tint.r, mix),
        g: lerpChannel(WHITE_RGB.g, tint.g, mix),
        b: lerpChannel(WHITE_RGB.b, tint.b, mix),
      };
      return Array.from({ length: ALPHA_STEPS + 1 }, (_v, aIdx) =>
        formatRgba(blended, aIdx / ALPHA_STEPS),
      );
    });
  },
);

// Saturated palette LUT [hueIndex][alphaBucket] for full-tint lightning core.
const SATURATED_RGBA_LUT: readonly (readonly string[])[] = CONFIG.theme.linePalette.map((hex) => {
  const tint = parseHexRgb(hex);
  return Array.from({ length: ALPHA_STEPS + 1 }, (_, aIdx) => formatRgba(tint, aIdx / ALPHA_STEPS));
});

const WHITE_RGBA_LUT: readonly string[] = Array.from({ length: ALPHA_STEPS + 1 }, (_, aIdx) =>
  formatRgba(WHITE_RGB, aIdx / ALPHA_STEPS),
);

function paletteSlot(hueIndex: number): number {
  const len = CONFIG.theme.linePalette.length;
  return ((hueIndex % len) + len) % len;
}

/**
 * Return a precomputed RGBA string blending near-white at rest (energy 0)
 * proportionally toward the line's pastel tint as energy approaches 1.
 */
export function getBlendedLineRgba(hueIndex: number, energy: number, alpha: number): string {
  const slot = paletteSlot(hueIndex);
  const eBucket = Math.round(clampUnit(energy) * ENERGY_STEPS);
  const aBucket = Math.round(clampUnit(alpha) * ALPHA_STEPS);
  return PALETTE_RGBA_LUT[slot]?.[eBucket]?.[aBucket] ?? 'rgba(255,255,255,1.00)';
}

/** Return a precomputed saturated pastel RGBA string for lightning glow/core passes. */
export function getPaletteRgba(hueIndex: number, alpha: number): string {
  const slot = paletteSlot(hueIndex);
  const aBucket = Math.round(clampUnit(alpha) * ALPHA_STEPS);
  return SATURATED_RGBA_LUT[slot]?.[aBucket] ?? 'rgba(255,255,255,1.00)';
}

/** Return a precomputed white RGBA string for sparks and white-hot lightning cores. */
export function getWhiteRgba(alpha: number): string {
  const aBucket = Math.round(clampUnit(alpha) * ALPHA_STEPS);
  return WHITE_RGBA_LUT[aBucket] ?? 'rgba(255,255,255,1.00)';
}
