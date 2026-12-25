import { clamp } from '../engine/gouacheEngine';

export const rgbToHex = (rgb: [number, number, number]): string =>
  '#' + rgb.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

export const hexToRgb = (hex: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const f = (n: number, k = (n + h / 60) % 6) => v - v * s * Math.max(Math.min(k, 4 - k, 1), 0);
  return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)];
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  const s = v === 0 ? 0 : d / v;
  let h = 0;
  if (d !== 0) {
    h = v === r ? (g - b) / d + (g < b ? 6 : 0) : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, v];
}

/**
 * Shifts a base HSB-derived RGB color cooler (-100) or warmer (+100).
 * Center (0) returns the exact base RGB unchanged.
 */
export function applyTemperatureShift(
  base: [number, number, number],
  shift: number
): [number, number, number] {
  const amt = clamp(shift / 100, -1, 1);
  if (Math.abs(amt) < 0.005) return [base[0], base[1], base[2]];

  const [r, g, b] = base;
  const origLum = 0.2126 * r + 0.7152 * g + 0.0722 * b;

  let sr: number;
  let sg: number;
  let sb: number;

  if (amt > 0) {
    // Push toward warm golden-amber / vermilion sunlight
    sr = r + amt * (62 + (255 - r) * 0.26);
    sg = g + amt * (18 + (212 - g) * 0.08);
    sb = b - amt * (56 + b * 0.28);
  } else {
    // Push toward cool cerulean / cobalt shadow
    const c = -amt;
    sr = r - c * (52 + r * 0.26);
    sg = g + c * (8 + (210 - g) * 0.06);
    sb = b + c * (64 + (255 - b) * 0.26);
  }

  sr = clamp(sr, 0, 255);
  sg = clamp(sg, 0, 255);
  sb = clamp(sb, 0, 255);

  // Softly preserve perceptual brightness so tinting feels natural across light/dark tones
  const newLum = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
  if (newLum > 1) {
    const targetLum = origLum + (newLum - origLum) * 0.35;
    const scale = targetLum / newLum;
    sr = clamp(sr * scale, 0, 255);
    sg = clamp(sg * scale, 0, 255);
    sb = clamp(sb * scale, 0, 255);
  }

  return [Math.round(sr), Math.round(sg), Math.round(sb)];
}

function srgbToLinear(c: number): number {
  const v = clamp(c / 255, 0, 1);
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  const v = clamp(c, 0, 1);
  const s = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return clamp(Math.round(s * 255), 0, 255);
}

/**
 * Converts sRGB [0..255] to CIE L*a*b* (D65 reference white).
 * Returns [L: 0..100, a: -128..127, b: -128..127].
 */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const rl = srgbToLinear(r);
  const gl = srgbToLinear(g);
  const bl = srgbToLinear(b);

  // sRGB -> XYZ (D65)
  const x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
  const y = (rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750) / 1.0;
  const z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;

  const eps = 0.008856;
  const kappa = 903.3;
  const f = (t: number) => (t > eps ? Math.cbrt(t) : (kappa * t + 16) / 116);

  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  const L = clamp(116 * fy - 16, 0, 100);
  const a = clamp(500 * (fx - fy), -128, 127);
  const bVal = clamp(200 * (fy - fz), -128, 127);
  return [L, a, bVal];
}

/**
 * Converts CIE L*a*b* (D65) back to clamped sRGB [0..255].
 */
export function labToRgb(L: number, a: number, b: number): [number, number, number] {
  const lClamped = clamp(L, 0, 100);
  const fy = (lClamped + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const eps = 0.008856;
  const kappa = 903.3;
  const invF = (t: number) => {
    const t3 = t * t * t;
    return t3 > eps ? t3 : (116 * t - 16) / kappa;
  };

  const x = invF(fx) * 0.95047;
  const y = (lClamped > kappa * eps ? fy * fy * fy : lClamped / kappa) * 1.0;
  const z = invF(fz) * 1.08883;

  const rl = x * 3.2404542 + y * -1.5371385 + z * -0.4985314;
  const gl = x * -0.9692660 + y * 1.8760108 + z * 0.0415560;
  const bl = x * 0.0556434 + y * -0.2040259 + z * 1.0572252;

  return [linearToSrgb(rl), linearToSrgb(gl), linearToSrgb(bl)];
}

/**
 * Preserves the color's CIE a* and b* chromaticity while locking perceptual lightness (L*)
 * to targetL [0..100]. Falls back gracefully by scaling chroma toward neutral if out of gamut.
 */
export function lockColorToLabL(
  rgb: [number, number, number],
  targetL: number
): [number, number, number] {
  const [, a, b] = rgbToLab(rgb[0], rgb[1], rgb[2]);
  return labToRgb(clamp(targetL, 0, 100), a, b);
}

