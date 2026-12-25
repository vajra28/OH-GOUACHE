import { BrushSettings } from '../types/studio';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export interface PressureSampleResult {
  pressure: number;
  radius: number;
  alpha: number;
  dry: number;
}

/**
 * Returns true if any recorded point comes from a pressure-capable stylus
 * (explicit hasPressure flag, or legacy fractional pressure strictly between 0 and 1).
 * Mouse & finger touch default to fixed 1.0 pressure so they preserve the user's Wet/Dry slider.
 */
export function pointsHaveRealPressure(
  points: ReadonlyArray<{ pressure?: number; hasPressure?: boolean }>
): boolean {
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (pt.hasPressure) return true;
    const pr = pt.pressure;
    if (typeof pr === 'number' && Number.isFinite(pr) && pr > 0.004 && pr < 0.995) {
      return true;
    }
  }
  return false;
}

/**
 * Bidirectional Wet-to-Dry pen pressure curve:
 * - More pressure (above ~0.46) -> decisively wetter, richer flow & long carry
 * - Less pressure (below ~0.46) -> decisively drier canvas-tooth scumble & bristle break
 * - Without real stylus pressure (mouse/touch), preserves baseDryNorm cleanly.
 */
export function computePressureDry(
  rawPressure: number,
  baseDryNorm: number,
  pressureDryPct: number,
  hasRealPressure = true
): number {
  const baseDry = clamp(baseDryNorm, 0, 1);
  const pDryAmt = clamp(pressureDryPct / 100, 0, 1);
  if (!hasRealPressure || pDryAmt <= 0.001) return baseDry;

  const p = clamp(Number.isFinite(rawPressure) ? rawPressure : 0.46, 0.004, 1);
  const pMid = 0.46;
  if (p < pMid) {
    const tLight = Math.pow(clamp((pMid - p) / (pMid - 0.06), 0, 1), 0.78);
    const dryTarget = clamp(baseDry + (1 - baseDry) * pDryAmt * 1.18, baseDry, 1);
    return clamp(baseDry + tLight * (dryTarget - baseDry), 0, 1);
  }
  const tHeavy = Math.pow(clamp((p - pMid) / (0.86 - pMid), 0, 1), 0.80);
  const wetTarget = clamp(baseDry * (1 - pDryAmt * 1.18) - (1 - baseDry) * 0.08 * pDryAmt, 0, baseDry);
  return clamp(baseDry - tHeavy * (baseDry - wetTarget), 0, 1);
}

/**
 * Shared pen-pressure curve shared identically by Gouache Brush,
 * Oil Brush, Fan Brush, Wash Brush, live stroke preview, and direct fallback strokes.
 */
export function computeBrushPressureSample(
  rawPressure: number,
  baseRadius: number,
  settings: Pick<BrushSettings, 'pressureSize' | 'pressureOpacity' | 'pressureDry' | 'dry'> & {
    pressureSizeCurve?: number;
  },
  hasRealPressure = true
): PressureSampleResult {
  const p = clamp(Number.isFinite(rawPressure) ? rawPressure : 0.7, 0.004, 1);
  const pSizeAmt = clamp(settings.pressureSize / 100, 0, 1);
  const curveAmt = clamp((settings.pressureSizeCurve ?? 68) / 100, 0, 1);
  const pOpAmt = clamp(settings.pressureOpacity / 100, 0, 1);
  const baseDry = clamp(settings.dry / 100, 0, 1);

  const gamma = 1.0 + curveAmt * 1.45;
  const pCurve = Math.pow(p, gamma);
  const minScale = pSizeAmt <= 0.001 ? 1 : Math.max(0.016, Math.pow(1 - pSizeAmt, 2.1));
  const sizeScale = minScale + (1 - minScale) * pCurve;
  const radius = Math.max(0.85, baseRadius * sizeScale);

  const pAlpha = hasRealPressure ? clamp(1 - pOpAmt * (1 - Math.pow(p, 0.72)), 0.12, 1) : 1;
  const dry = computePressureDry(p, baseDry, settings.pressureDry, hasRealPressure);

  return { pressure: p, radius, alpha: pAlpha, dry };
}
