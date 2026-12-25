import { sampleDryToothInv } from '../utils/paperTexture';
import { clamp } from './gouacheEngine';

export type OilProStyle =
  | 'hogBlock'
  | 'filbertBlend'
  | 'impastoLoad'
  | 'allaPrimaMix'
  | 'splitRake'
  | 'softGlaze';

export interface OilProStrokePoint {
  x: number;
  y: number;
  pressure?: number;
  hasPressure?: boolean;
  tiltX?: number;
  tiltY?: number;
  altitudeAngle?: number;
  azimuthAngle?: number;
}

export interface OilProParams {
  mask: Uint8Array;
  alphaMask?: Float32Array | null;
  edgeFadeAlpha?: Float32Array | null;
  opMask?: Float32Array | null;
  dryMask?: Float32Array | null;
  srcRgba?: Uint8ClampedArray | null;
  W: number;
  H: number;
  ox: number;
  oy: number;
  fg: [number, number, number];
  dirtyColors?: number[] | null;
  bandW: number;
  edge: number;
  dry: number;
  cv: number;
  wc: number;
  opacity: number;
  phi: number;
  seed: number;
  dryScale?: number;
  canvasTextureScale?: number;
  canvasTextureEnabled?: boolean;
  wetPaper?: boolean;
  strokePoints?: OilProStrokePoint[];
  oilMixPressureSize?: number;
  oilMixPressureOpacity?: number;
  oilMixPressureDry?: number;
  oilMixPressureSizeCurve?: number;
  oilWet?: boolean;
  globalCanvasWet?: boolean;
  wetLightAngle?: number;
  wetLightIntensity?: number;
  bristleVar?: number;
  strokeVar?: number;
  oilProStyle?: OilProStyle;
  oilProSplay?: number;
  oilProBody?: number;
  oilProMix?: number;
  oilProLoad?: number;
  lassoArchSign?: number | null;
  lassoSpeed?: number | null;
  pencilTiltBrushEdges?: boolean;
  pencilTiltStrength?: number;
}

function makeRng(seed: number): () => number {
  let s = (Math.floor(seed * 2654435761) >>> 0) || 1337;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const POW_138_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  POW_138_LUT[i] = Math.pow(clamp(i / 255, 0.004, 1), 1.38);
}
const POW_INV_138_LUT = new Float32Array(1025);
for (let i = 0; i <= 1024; i++) {
  POW_INV_138_LUT[i] = Math.pow(i / 1024, 1 / 1.38) * 255;
}

let _mpR = 0;
let _mpG = 0;
let _mpB = 0;

/** Smooth subtractive-inspired pigment mix (avoids muddy linear RGB midtones). */
function mixPigmentInto(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  t: number
): void {
  const k = clamp(t, 0, 1);
  if (k <= 0.001) {
    _mpR = r1;
    _mpG = g1;
    _mpB = b1;
    return;
  }
  if (k >= 0.999) {
    _mpR = r2;
    _mpG = g2;
    _mpB = b2;
    return;
  }
  const i1r = clamp(Math.round(r1), 0, 255);
  const i1g = clamp(Math.round(g1), 0, 255);
  const i1b = clamp(Math.round(b1), 0, 255);
  const i2r = clamp(Math.round(r2), 0, 255);
  const i2g = clamp(Math.round(g2), 0, 255);
  const i2b = clamp(Math.round(b2), 0, 255);
  const inv = 1 - k;
  const lr = POW_138_LUT[i1r] * inv + POW_138_LUT[i2r] * k;
  const lg = POW_138_LUT[i1g] * inv + POW_138_LUT[i2g] * k;
  const lb = POW_138_LUT[i1b] * inv + POW_138_LUT[i2b] * k;
  _mpR = clamp(POW_INV_138_LUT[clamp(Math.round(lr * 1024), 0, 1024)], 0, 255);
  _mpG = clamp(POW_INV_138_LUT[clamp(Math.round(lg * 1024), 0, 1024)], 0, 255);
  _mpB = clamp(POW_INV_138_LUT[clamp(Math.round(lb * 1024), 0, 1024)], 0, 255);
}

/** Shifts a base RGB slightly warmer (+amt) or cooler (-amt) while keeping natural value. */
function shiftTemp(
  rgb: [number, number, number],
  amt: number
): [number, number, number] {
  if (Math.abs(amt) < 0.005) return rgb;
  const [r, g, b] = rgb;
  if (amt > 0) {
    return [
      clamp(r + amt * 28, 0, 255),
      clamp(g + amt * 9, 0, 255),
      clamp(b - amt * 26, 0, 255),
    ];
  }
  const c = -amt;
  return [
    clamp(r - c * 24, 0, 255),
    clamp(g + c * 6, 0, 255),
    clamp(b + c * 28, 0, 255),
  ];
}

interface ResampledSample {
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  pressure: number;
  hasPressure: boolean;
  tiltFlatness: number;
  tiltAzimuth: number;
  progress: number;
  curvature: number;
  dist: number;
}

function computeTiltSample(
  tiltX?: number,
  tiltY?: number,
  altitudeAngle?: number,
  azimuthAngle?: number
): { tiltFlatness: number; tiltAzimuth: number } {
  const tx = typeof tiltX === 'number' && Number.isFinite(tiltX) ? tiltX : 0;
  const ty = typeof tiltY === 'number' && Number.isFinite(tiltY) ? tiltY : 0;
  const hasAlt = typeof altitudeAngle === 'number' && Number.isFinite(altitudeAngle);
  const alt = hasAlt
    ? clamp(altitudeAngle as number, 0, Math.PI * 0.5)
    : Math.atan2(
        1,
        Math.hypot(
          Math.tan(clamp(tx, -89, 89) * (Math.PI / 180)),
          Math.tan(clamp(ty, -89, 89) * (Math.PI / 180))
        )
      );
  const tiltFlatness = clamp((Math.PI * 0.5 - alt - 0.14) / (Math.PI * 0.36), 0, 1);
  const tiltAzimuth =
    typeof azimuthAngle === 'number' && Number.isFinite(azimuthAngle)
      ? ((azimuthAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
      : Math.atan2(ty, tx);
  return { tiltFlatness, tiltAzimuth };
}

function resamplePolyline(
  pts: OilProStrokePoint[],
  stepPx: number
): ResampledSample[] {
  if (pts.length === 0) return [];
  if (pts.length === 1) {
    const p = pts[0];
    const tm = computeTiltSample(p.tiltX, p.tiltY, p.altitudeAngle, p.azimuthAngle);
    return [
      {
        x: p.x,
        y: p.y,
        tx: 1,
        ty: 0,
        nx: 0,
        ny: 1,
        pressure: p.hasPressure ? (p.pressure ?? 0.72) : 0.72,
        hasPressure: Boolean(p.hasPressure),
        tiltFlatness: tm.tiltFlatness,
        tiltAzimuth: tm.tiltAzimuth,
        progress: 0.5,
        curvature: 0,
        dist: 0,
      },
    ];
  }

  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    cum.push(total);
  }
  if (total < 0.5) {
    const p = pts[0];
    const tm = computeTiltSample(p.tiltX, p.tiltY, p.altitudeAngle, p.azimuthAngle);
    return [
      {
        x: p.x,
        y: p.y,
        tx: 1,
        ty: 0,
        nx: 0,
        ny: 1,
        pressure: p.hasPressure ? (p.pressure ?? 0.72) : 0.72,
        hasPressure: Boolean(p.hasPressure),
        tiltFlatness: tm.tiltFlatness,
        tiltAzimuth: tm.tiltAzimuth,
        progress: 0.5,
        curvature: 0,
        dist: 0,
      },
    ];
  }

  const count = Math.max(2, Math.min(2600, Math.ceil(total / Math.max(0.65, stepPx))));
  const out: ResampledSample[] = [];
  let seg = 0;
  for (let i = 0; i <= count; i++) {
    const d = (i / count) * total;
    while (seg < cum.length - 2 && cum[seg + 1] < d) seg++;
    const segLen = Math.max(0.0001, cum[seg + 1] - cum[seg]);
    const t = clamp((d - cum[seg]) / segLen, 0, 1);
    const a = pts[seg];
    const b = pts[seg + 1];
    const itx = (a.tiltX ?? 0) * (1 - t) + (b.tiltX ?? 0) * t;
    const ity = (a.tiltY ?? 0) * (1 - t) + (b.tiltY ?? 0) * t;
    const hasAlt =
      typeof a.altitudeAngle === 'number' &&
      Number.isFinite(a.altitudeAngle) &&
      typeof b.altitudeAngle === 'number' &&
      Number.isFinite(b.altitudeAngle);
    const iAlt = hasAlt
      ? (a.altitudeAngle as number) * (1 - t) + (b.altitudeAngle as number) * t
      : typeof a.altitudeAngle === 'number' && Number.isFinite(a.altitudeAngle)
      ? a.altitudeAngle
      : typeof b.altitudeAngle === 'number' && Number.isFinite(b.altitudeAngle)
      ? b.altitudeAngle
      : undefined;
    let iAz: number | undefined;
    if (
      typeof a.azimuthAngle === 'number' &&
      Number.isFinite(a.azimuthAngle) &&
      typeof b.azimuthAngle === 'number' &&
      Number.isFinite(b.azimuthAngle)
    ) {
      let dAz = (b.azimuthAngle as number) - (a.azimuthAngle as number);
      while (dAz > Math.PI) dAz -= Math.PI * 2;
      while (dAz < -Math.PI) dAz += Math.PI * 2;
      iAz = (a.azimuthAngle as number) + dAz * t;
    }
    const tm = computeTiltSample(itx, ity, iAlt, iAz);
    out.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      tx: 1,
      ty: 0,
      nx: 0,
      ny: 1,
      pressure: (a.hasPressure ? (a.pressure ?? 0.75) : 0.75) * (1 - t) + (b.hasPressure ? (b.pressure ?? 0.75) : 0.75) * t,
      hasPressure: Boolean(a.hasPressure || b.hasPressure),
      tiltFlatness: tm.tiltFlatness,
      tiltAzimuth: tm.tiltAzimuth,
      progress: i / count,
      curvature: 0,
      dist: d,
    });
  }

  // Smooth tangents & measure turn curvature for realistic bristle splay & bending
  for (let i = 0; i < out.length; i++) {
    const i0 = Math.max(0, i - 3);
    const i1 = Math.min(out.length - 1, i + 3);
    const dx = out[i1].x - out[i0].x;
    const dy = out[i1].y - out[i0].y;
    const len = Math.hypot(dx, dy);
    if (len > 0.001) {
      out[i].tx = dx / len;
      out[i].ty = dy / len;
    } else if (i > 0) {
      out[i].tx = out[i - 1].tx;
      out[i].ty = out[i - 1].ty;
    }
    out[i].nx = -out[i].ty;
    out[i].ny = out[i].tx;
  }

  for (let i = 1; i < out.length - 1; i++) {
    const cross = out[i - 1].tx * out[i + 1].ty - out[i - 1].ty * out[i + 1].tx;
    out[i].curvature = clamp(cross * 4.5, -1, 1);
  }
  return out;
}

/**
 * Generates natural curved parallel stroke sweeps covering a masked Lasso/Rect/Ellipse region
 * so Oil Pro feels hand-painted inside shape selections too.
 */
function buildMaskSweepPaths(
  mask: Uint8Array,
  W: number,
  H: number,
  phi: number,
  brushRadius: number,
  archSign: number | null,
  rand: () => number
): OilProStrokePoint[][] {
  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  const cx = W * 0.5;
  const cy = H * 0.5;

  const stride = Math.max(1, Math.floor(Math.sqrt((W * H) / 16000)));
  for (let y = 0; y < H; y += stride) {
    const dy = y - cy;
    const row = y * W;
    for (let x = 0; x < W; x += stride) {
      if (mask[row + x] === 0) continue;
      const dx = x - cx;
      const u = dx * cosP + dy * sinP;
      const v = -dx * sinP + dy * cosP;
      if (u < uMin) uMin = u;
      if (u > uMax) uMax = u;
      if (v < vMin) vMin = v;
      if (v > vMax) vMax = v;
    }
  }
  if (!Number.isFinite(uMin)) return [];

  const spanU = Math.max(12, uMax - uMin);
  const spanV = Math.max(8, vMax - vMin);
  const stepV = Math.max(6, Math.min(brushRadius * 0.92, spanV / 2.2));
  const bendDir = archSign !== null && archSign !== 0 ? Math.sign(archSign) : rand() < 0.5 ? 1 : -1;
  const bendAmp = Math.min(spanV * 0.14, spanU * 0.065) * bendDir;
  const paths: OilProStrokePoint[][] = [];

  for (let v = vMin + stepV * 0.35; v <= vMax - stepV * 0.15; v += stepV) {
    const jitterV = (rand() - 0.5) * stepV * 0.25;
    const baseV = v + jitterV;
    const segs = Math.max(6, Math.min(28, Math.round(spanU / 18)));
    const path: OilProStrokePoint[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const u = uMin - 4 + t * (spanU + 8);
      const arch = Math.sin(t * Math.PI) * bendAmp * (0.7 + rand() * 0.4);
      const vv = baseV + arch;
      const px = cx + u * cosP - vv * sinP;
      const py = cy + u * sinP + vv * cosP;
      const edgeTaper = Math.sin(clamp(t, 0.04, 0.96) * Math.PI);
      path.push({
        x: px,
        y: py,
        pressure: clamp(0.45 + 0.52 * Math.pow(edgeTaper, 0.45), 0.25, 1),
        hasPressure: true,
      });
    }
    paths.push(path);
  }
  return paths;
}

/**
 * OIL Pro — Physical Multi-Filament Bristle Tip & Live Wet-on-Wet Color Mixing Engine.
 * Simulates real interlocking hog/filbert/bright/rake/sable tips with per-filament pigment
 * reservoirs, curvature-driven splay, subtractive wet pickup, thick impasto side beads,
 * and zero-tiling world-space canvas tooth skip.
 */
export function oilProPaint(p: OilProParams): Uint8Array {
  const {
    mask,
    alphaMask = null,
    edgeFadeAlpha = null,
    opMask = null,
    dryMask = null,
    srcRgba = null,
    W,
    H,
    ox,
    oy,
    fg,
    dirtyColors = null,
    bandW,
    edge = 0.42,
    dry = 0.26,
    cv = 0.16,
    wc = 0.32,
    opacity = 1,
    phi = 0,
    seed = 1,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
    wetPaper = false,
    strokePoints,
    oilMixPressureSize = 80,
    oilMixPressureOpacity = 50,
    oilMixPressureDry = 65,
    oilMixPressureSizeCurve = 68,
    oilWet = false,
    globalCanvasWet = false,
    wetLightAngle = -45,
    wetLightIntensity = 100,
    bristleVar = 0.4,
    strokeVar = 0.24,
    oilProStyle = 'hogBlock',
    oilProSplay = 58,
    oilProBody = 68,
    oilProMix = 62,
    oilProLoad = 74,
    lassoArchSign = null,
    pencilTiltBrushEdges = true,
    pencilTiltStrength = 75,
  } = p;

  const N = W * H;
  const out = new Uint8Array(N * 4);
  if (W <= 0 || H <= 0) return out;

  const rand = makeRng(seed + 17.3);

  const isHog = oilProStyle === 'hogBlock';
  const isFilbert = oilProStyle === 'filbertBlend';
  const isImpasto = oilProStyle === 'impastoLoad';
  const isMix = oilProStyle === 'allaPrimaMix';
  const isRake = oilProStyle === 'splitRake';
  const isGlaze = oilProStyle === 'softGlaze';

  const splayN = clamp(oilProSplay > 1 ? oilProSplay / 100 : oilProSplay, 0, 1);
  const bodyN = clamp(oilProBody > 1 ? oilProBody / 100 : oilProBody, 0, 1);
  const mixN = clamp(oilProMix > 1 ? oilProMix / 100 : oilProMix, 0, 1);
  const loadN = clamp(oilProLoad > 1 ? oilProLoad / 100 : oilProLoad, 0.05, 1);
  const tiltStrengthN = pencilTiltBrushEdges
    ? clamp(pencilTiltStrength > 1 ? pencilTiltStrength / 100 : pencilTiltStrength, 0, 1)
    : 0;
  const dryN = clamp(dry, 0, 1);
  const edgeN = clamp(edge, 0, 1);
  const masterOp = clamp(opacity, 0.04, 1);
  const baseRadius = clamp(bandW * 0.5, 1.2, 220);

  // Per-style physical bristle architecture
  const numFilaments = isGlaze ? 64 : isRake ? 32 : isImpasto ? 44 : isFilbert ? 54 : 50;
  const styleWidthMul = isHog ? 1.08 : isImpasto ? 1.04 : isFilbert ? 0.98 : isRake ? 1.12 : isGlaze ? 0.86 : 1.02;
  const styleBodyMul = isImpasto ? 1.42 : isHog ? 1.05 : isFilbert ? 0.78 : isMix ? 0.92 : isRake ? 0.82 : 0.28;
  const styleMixMul = isMix ? 1.42 : isFilbert ? 1.08 : isGlaze ? 0.62 : isImpasto ? 0.58 : isRake ? 0.64 : 0.85;
  const styleDryMul = isRake ? 1.55 : isGlaze ? 0.28 : isImpasto ? 0.62 : isMix ? 0.55 : 0.95;
  const styleBeadMul = isImpasto ? 1.48 : isHog ? 1.24 : isMix ? 0.88 : isFilbert ? 0.66 : isRake ? 0.72 : 0.22;
  const styleOpMul = isGlaze ? 0.56 : isImpasto ? 1.0 : isMix ? 0.94 : isFilbert ? 0.96 : 0.98;
  const effWetBoost = wetPaper ? 0.14 : 0;

  // World-space canvas weave tooth cache (zero tiling)
  const texEnabled = canvasTextureEnabled !== false;
  const invToothScale = texEnabled
    ? (100 / clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300)) *
      (100 / clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300))
    : 1;
  const toothCache = texEnabled ? new Float32Array(N).fill(-1) : null;
  const sampleTooth = (x: number, y: number): number => {
    if (!toothCache) return 0.58;
    const idx = y * W + x;
    if (idx < 0 || idx >= N) return sampleDryToothInv(ox + x, oy + y, invToothScale, true);
    let v = toothCache[idx];
    if (v < 0) {
      v = sampleDryToothInv(ox + x, oy + y, invToothScale, true);
      toothCache[idx] = v;
    }
    return v;
  };

  // Pressure curves aligned with studio pen controls
  const pSizeN = clamp(oilMixPressureSize / 100, 0, 1);
  const pOpN = clamp(oilMixPressureOpacity / 100, 0, 1);
  const pDryN = clamp(oilMixPressureDry / 100, 0, 1);
  const curveAmt = clamp(oilMixPressureSizeCurve / 100, 0, 1);
  const sizeGamma = 1.0 + curveAmt * (isGlaze ? 1.55 : 1.25);
  const sizeMinScale = pSizeN <= 0.001 ? 1 : Math.max(0.08, Math.pow(1 - pSizeN, 1.85));

  const accR = new Float32Array(N);
  const accG = new Float32Array(N);
  const accB = new Float32Array(N);
  const accA = new Float32Array(N);
  const accH = new Float32Array(N);

  const hasSrc = Boolean(srcRgba && srcRgba.length >= N * 4);
  const hasDirty = Boolean(dirtyColors && dirtyColors.length >= 6);
  const isFreehand = Boolean(strokePoints && strokePoints.length >= 2);
  const strokeShiftAmt = (rand() * 2 - 1) * clamp(strokeVar, 0, 1) * 0.65;
  const strokeBaseRgb = shiftTemp(
    [
      clamp(fg[0] + (rand() * 2 - 1) * cv * 18, 0, 255),
      clamp(fg[1] + (rand() * 2 - 1) * cv * 14, 0, 255),
      clamp(fg[2] + (rand() * 2 - 1) * cv * 18, 0, 255),
    ],
    strokeShiftAmt * clamp(wc, 0.15, 1)
  );

  // Per-filament properties (fixed head shape across stroke)
  const filOffset = new Float32Array(numFilaments); // -1..+1 across ferrule width
  const filThick = new Float32Array(numFilaments);  // relative hair diameter
  const filStiff = new Float32Array(numFilaments);  // resistance to bending/splay
  const filCrown = new Float32Array(numFilaments);  // tip length reach (filbert dome vs flat)
  const filGap = new Float32Array(numFilaments);    // split-rake comb dropout
  const filStartCut = new Float32Array(numFilaments); // slight micro-stagger on touchdown
  const filTailCut = new Float32Array(numFilaments);  // independent comb-teeth lift-off cutoff
  const filR = new Float32Array(numFilaments);
  const filG = new Float32Array(numFilaments);
  const filB = new Float32Array(numFilaments);
  const filLoad = new Float32Array(numFilaments);
  const filDrift = new Float32Array(numFilaments);

  const isFlatChisel = isHog || isImpasto || isMix || isRake;
  const rakeGroups = 5 + Math.floor(rand() * 4);
  const hogClumpFreq = 10 + rand() * 8;
  const hogClumpPhase = rand() * Math.PI * 2;
  const tailToothFreq = 7 + rand() * 7;
  const tailToothPhase = rand() * Math.PI * 2;

  for (let i = 0; i < numFilaments; i++) {
    const u = (i / Math.max(1, numFilaments - 1)) * 2 - 1;
    const absU = Math.abs(u);
    filOffset[i] = clamp(u + (rand() - 0.5) * (isGlaze ? 0.014 : 0.042), -1.04, 1.04);
    filThick[i] = isGlaze
      ? 0.85 + rand() * 0.45
      : isImpasto
      ? 0.92 + rand() * 0.68
      : isRake
      ? 0.58 + rand() * 0.78
      : 0.72 + rand() * 0.64;
    filStiff[i] = isHog || isImpasto ? 0.72 + rand() * 0.42 : isGlaze ? 0.34 + rand() * 0.28 : 0.52 + rand() * 0.42;
    filCrown[i] = isFilbert
      ? Math.sqrt(Math.max(0.1, 1 - absU * absU * 0.9))
      : isGlaze
      ? Math.pow(Math.max(0.08, 1 - absU * absU * 0.86), 0.72)
      : isFlatChisel
      ? 0.94 + (rand() - 0.5) * 0.08
      : 0.8 + rand() * 0.22;

    if (isRake) {
      const grp = Math.sin((u * 0.5 + 0.5) * Math.PI * rakeGroups);
      filGap[i] = grp > -0.2 ? 1 : 0.07;
    } else if (isHog || isImpasto) {
      // Natural stiff hog-bristle bundle clumping (visible comb notches on flat block-in)
      const clump = Math.sin(u * hogClumpFreq + hogClumpPhase) * (isImpasto ? 0.13 : 0.18);
      filGap[i] = clamp(0.88 + clump, 0.52, 1);
    } else {
      filGap[i] = 1;
    }

    // Crisp flat-ferrule touchdown with subtle bristle micro-serration
    filStartCut[i] = isFlatChisel
      ? rand() * 0.022 + absU * 0.012
      : isFilbert
      ? (1 - filCrown[i]) * 0.055 + rand() * 0.02
      : rand() * 0.04;

    // Signature etude comb-teeth lift-off: bristles detach in grouped uneven notches
    const combWave = 0.5 + 0.5 * Math.sin(u * tailToothFreq + tailToothPhase);
    filTailCut[i] = isFlatChisel
      ? clamp(0.965 - combWave * (isRake ? 0.22 : isHog ? 0.14 : 0.11) - rand() * 0.045, 0.68, 0.99)
      : isFilbert
      ? clamp(0.95 - (1 - filCrown[i]) * 0.12 - rand() * 0.06, 0.72, 0.99)
      : clamp(0.94 - combWave * 0.08 - rand() * 0.06, 0.74, 0.99);

    filDrift[i] = (rand() - 0.5) * (isFlatChisel ? 0.065 : 0.09);
  }

  const paths: OilProStrokePoint[][] = isFreehand && strokePoints
    ? [strokePoints]
    : buildMaskSweepPaths(mask, W, H, phi, baseRadius, lassoArchSign, rand);

  // Light direction for baked micro-relief on thick impasto ridges (harmonizes with Canvas Wet Lighting)
  const lRad = ((wetLightAngle ?? -45) * Math.PI) / 180;
  const lightX = Math.cos(lRad);
  const lightY = Math.sin(lRad);
  const wetSheenStrength =
    (oilWet && !globalCanvasWet ? 0.22 : 0.09) *
    clamp((wetLightIntensity ?? 100) / 100, 0, 1.8) *
    (0.35 + bodyN * 0.95);

  for (let pIdx = 0; pIdx < paths.length; pIdx++) {
    const rawPath = paths[pIdx];
    const stepPx = clamp(baseRadius * 0.11, 0.8, 3.6);
    const samples = resamplePolyline(rawPath, stepPx);
    if (samples.length === 0) continue;

    // Reload every filament reservoir at the start of each stroke sweep
    // Adds subtle dual-corner un-homogenized oil palette ribbons (like dipping one ferrule corner deeper)
    const passShift = pIdx === 0 ? 0 : (rand() * 2 - 1) * strokeVar * 0.45;
    const cornerSign = rand() < 0.5 ? 1 : -1;
    const cornerLoadAmt = (isImpasto ? 0.85 : isMix ? 0.92 : isHog ? 0.58 : 0.34) * clamp(bristleVar, 0, 1);
    for (let i = 0; i < numFilaments; i++) {
      let baseCol: [number, number, number];
      if (hasDirty && dirtyColors) {
        const count = Math.floor(dirtyColors.length / 3);
        const u01 = clamp(filOffset[i] * 0.5 + 0.5 + (rand() - 0.5) * 0.08, 0, 0.999);
        const idx = Math.floor(u01 * count) * 3;
        baseCol = [dirtyColors[idx], dirtyColors[idx + 1], dirtyColors[idx + 2]];
      } else {
        // Asymmetric ferrule corner shift: smooth linear-ish ramp with organic clump ripples
        const cornerBias = clamp(
          Math.pow(clamp((filOffset[i] * cornerSign + 0.35) / 1.35, 0, 1), 1.4),
          0,
          1
        );
        const cornerTempShift = cornerBias * cornerLoadAmt * (0.45 + wc * 0.7) * (cornerSign > 0 ? 0.78 : -0.72);
        const cornerValShift = cornerBias * cornerLoadAmt * (-14 - cv * 22);
        const cCol = shiftTemp(strokeBaseRgb, passShift + cornerTempShift);
        baseCol = [
          clamp(cCol[0] + cornerValShift * 0.92, 0, 255),
          clamp(cCol[1] + cornerValShift * 1.0, 0, 255),
          clamp(cCol[2] + cornerValShift * 1.12, 0, 255),
        ];
      }
      const bAmt = clamp(bristleVar, 0, 1);
      const tJitter = (rand() * 2 - 1) * bAmt * (0.55 + wc * 0.65);
      const vJitter = (rand() * 2 - 1) * bAmt * (15 + cv * 25);
      const shifted = shiftTemp(baseCol, tJitter);
      filR[i] = clamp(shifted[0] + vJitter, 0, 255);
      filG[i] = clamp(shifted[1] + vJitter * 0.92, 0, 255);
      filB[i] = clamp(shifted[2] + vJitter * 0.85, 0, 255);
      // Center filaments carry fuller charge; outer edges run drier faster so comb tails separate naturally
      const absU = Math.abs(filOffset[i]);
      filLoad[i] = clamp(
        (0.88 + loadN * 0.44 + effWetBoost) * (1 - absU * (isImpasto ? 0.06 : 0.2)) + (rand() - 0.5) * 0.14,
        0.24,
        1.28
      );
    }

    const totalLen = samples[samples.length - 1].dist || 1;
    // Distance before bristle paint reservoir starts to break into dry streaks
    const reservoirSpan = Math.max(
      40,
      baseRadius * (isImpasto ? 14 : isGlaze ? 18 : isRake ? 7 : 11) * (0.42 + loadN * 1.35)
    );

    for (let sIdx = 0; sIdx < samples.length; sIdx++) {
      const sp = samples[sIdx];
      const pNorm = sp.hasPressure ? clamp(sp.pressure, 0.05, 1) : 0.78;
      const sizeScale = sp.hasPressure
        ? sizeMinScale + (1 - sizeMinScale) * Math.pow(pNorm, sizeGamma)
        : 1;

      // Flat chisel brushes land crisp & full-width square (not pill-shaped);
      // filberts & sables keep a gentle natural entry/exit taper.
      const entryT = clamp(sp.progress / (isFlatChisel ? 0.03 : 0.06), isFlatChisel ? 0.92 : 0.3, 1);
      const exitT = clamp((1 - sp.progress) / (isFlatChisel ? 0.05 : isFilbert || isGlaze ? 0.12 : 0.08), isFlatChisel ? 0.88 : 0.2, 1);
      const tipProfile = Math.min(entryT, exitT);
      const splayPressure = 1 + (pNorm - 0.55) * 0.58 * splayN;
      const tiltAmt =
        tiltStrengthN > 0.001 && sp.tiltFlatness > 0.04
          ? sp.tiltFlatness * tiltStrengthN
          : 0;
      const tiltWidthMul = 1 + tiltAmt * 1.15;
      let effNx = sp.nx;
      let effNy = sp.ny;
      if (tiltAmt > 0.01) {
        // Align brush ribbon edge smoothly with tilted Pencil shaft direction for authentic side-of-brush marks
        let tiltEdgeX = -Math.sin(sp.tiltAzimuth);
        let tiltEdgeY = Math.cos(sp.tiltAzimuth);
        if (tiltEdgeX * sp.nx + tiltEdgeY * sp.ny < 0) {
          tiltEdgeX = -tiltEdgeX;
          tiltEdgeY = -tiltEdgeY;
        }
        const blend = clamp(tiltAmt * 0.65, 0, 0.72);
        const mx = sp.nx * (1 - blend) + tiltEdgeX * blend;
        const my = sp.ny * (1 - blend) + tiltEdgeY * blend;
        const ml = Math.hypot(mx, my);
        if (ml > 1e-4) {
          effNx = mx / ml;
          effNy = my / ml;
        }
      }
      const effHalfW = Math.max(
        1.2,
        baseRadius *
          styleWidthMul *
          sizeScale *
          splayPressure *
          tiltWidthMul *
          (isFlatChisel ? 0.93 + tipProfile * 0.07 : 0.76 + tipProfile * 0.24)
      );

      const opPressure = sp.hasPressure ? (1 - pOpN) + pOpN * Math.pow(pNorm, 0.8) : 1;
      const dryPressure = sp.hasPressure ? (1 - pNorm) * pDryN * 0.42 : 0;
      const progDeplete = clamp((sp.dist / Math.max(reservoirSpan, totalLen * 0.38)) * (0.4 + dryN * 1.05), 0, 1);
      const stepDist = sIdx === 0 ? stepPx : Math.max(0.5, sp.dist - samples[sIdx - 1].dist);
      const depleteRate =
        (stepDist / reservoirSpan) *
        (0.45 + dryN * 1.25) *
        styleDryMul *
        (1 + dryPressure * 1.2) *
        (wetPaper ? 0.58 : 1);

      // Curvature causes outer bristle edge to fan slightly wider like a real turning flat brush
      const bendShift = sp.curvature * splayN * effHalfW * 0.22;

      for (let f = 0; f < numFilaments; f++) {
        if (filGap[f] < 0.12 && rand() > 0.22) continue;
        // Per-filament blunt touchdown & serrated comb-teeth lift-off (hallmark of etude flat strokes)
        if (sp.progress < filStartCut[f]) continue;
        if (sp.progress > filTailCut[f]) continue;
        const tailZoneFade = clamp((filTailCut[f] - sp.progress) / 0.06, 0.2, 1);

        const absU = Math.abs(filOffset[f]);
        const isEdgeBead = absU > 0.76;
        const edgeLag = isFilbert || isGlaze ? (1 - filCrown[f]) * effHalfW * 0.28 : 0;

        // Splay deflection increases naturally with pressure & depletion
        const fanOut = (1 + progDeplete * 0.24 * splayN) * (1 + (1 - filStiff[f]) * 0.14 * splayN);
        const lat = filOffset[f] * effHalfW * fanOut + bendShift * (1 - filStiff[f] * 0.4) + Math.sin(sp.progress * 11 + f * 1.7) * filDrift[f] * effHalfW;
        const px = sp.x + effNx * lat - sp.tx * edgeLag;
        const py = sp.y + effNy * lat - sp.ty * edgeLag;

        const ix = Math.round(px);
        const iy = Math.round(py);
        if (ix < 0 || ix >= W || iy < 0 || iy >= H) continue;
        const idx = iy * W + ix;

        // Clip strictly to shape selection mask when painting inside Lasso / Marquee
        if (!isFreehand && mask[idx] === 0) continue;

        // Live per-filament wet-on-wet canvas pigment pickup & subtractive mixing.
        // Center core of loaded impasto/flat strokes stays crisp & bright over wet dark paint,
        // while thinner outer flank filaments and depleting tails pull delicate dark streaks forward.
        if (hasSrc && srcRgba && mixN > 0.01) {
          const sa = srcRgba[idx * 4 + 3] / 255;
          if (sa > 0.06) {
            const sr = srcRgba[idx * 4];
            const sg = srcRgba[idx * 4 + 1];
            const sb = srcRgba[idx * 4 + 2];
            const coreShield =
              1 -
              (1 - clamp(absU, 0, 1)) *
                (isImpasto ? 0.74 : isHog ? 0.48 : isMix ? 0.2 : 0.18) *
                clamp(filLoad[f], 0, 1);
            const pickup = clamp(
              mixN *
                styleMixMul *
                sa *
                coreShield *
                (0.042 + (1 - filLoad[f] * 0.45) * 0.065) *
                (wetPaper ? 1.22 : 1),
              0,
              0.38
            );
            mixPigmentInto(filR[f], filG[f], filB[f], sr, sg, sb, pickup);
            filR[f] = _mpR;
            filG[f] = _mpG;
            filB[f] = _mpB;
            // Wet canvas extends bristle glide gently (especially on Alla Prima Mix)
            if (isMix || filLoad[f] < 0.48) {
              filLoad[f] = clamp(filLoad[f] + pickup * 0.28, 0.08, 1.15);
            }
          }
        }

        // Deplete this filament's individual paint load
        const loadDrop = depleteRate * (0.72 + absU * 0.58) / Math.max(0.45, filThick[f]);
        filLoad[f] = Math.max(0.02, filLoad[f] - loadDrop);

        // Stamp footprint size for this filament (wider for impasto/flat, silky tight for sable)
        const filRad = Math.max(
          0.72,
          (effHalfW / Math.max(12, numFilaments * 0.44)) * filThick[f] * (isGlaze ? 1.38 : isImpasto ? 1.48 : 1.28)
        );
        const rCeil = Math.min(6, Math.ceil(filRad));

        // Base height profile: longitudinal furrow + pushed side paint bead + flat heel touchdown rim
        const beadBoost = isEdgeBead ? (0.48 + 0.62 * ((absU - 0.76) / 0.28)) * styleBeadMul * bodyN : 0;
        const heelRim = (sp.progress < 0.065 ? (1 - sp.progress / 0.065) * (isImpasto ? 0.52 : 0.34) : 0) * bodyN * styleBodyMul;
        const tailRim = (sp.progress > filTailCut[f] - 0.045 ? 0.18 : 0) * bodyN * styleBodyMul;
        const filHeightBase = clamp(
          (0.28 + 0.52 * filThick[f] + beadBoost + heelRim + tailRim) * bodyN * styleBodyMul * filLoad[f] * tailZoneFade,
          0,
          1.75
        );

        const maxR = filRad + 0.65;
        const maxR2 = maxR * maxR;
        const denom = Math.max(0.65, filRad + 0.5);
        const invDenom2 = 0.85 / (denom * denom);
        const crownFade = isFilbert || isGlaze ? clamp(filCrown[f] + 0.18, 0.25, 1) : 1;
        const filLoadBoost = clamp(filLoad[f] * 1.18, 0.14, 1);
        const depBase = crownFade * filGap[f] * tailZoneFade * filLoadBoost * opPressure * styleOpMul;
        const skipBase = (1 - filLoad[f]) * 0.78;
        const toothDenom = 1 / (0.28 + (1 - edgeN) * 0.22);

        for (let dy = -rCeil; dy <= rCeil; dy++) {
          const yy = iy + dy;
          if (yy < 0 || yy >= H) continue;
          const row = yy * W;
          const dy2 = dy * dy;
          for (let dx = -rCeil; dx <= rCeil; dx++) {
            const xx = ix + dx;
            if (xx < 0 || xx >= W) continue;
            const d2 = dx * dx + dy2;
            if (d2 > maxR2) continue;
            const kIdx = row + xx;
            if (!isFreehand && mask[kIdx] === 0) continue;

            const prof = 1 - d2 * invDenom2;
            if (prof <= 0) continue;

            // Canvas weave tooth skip intensifies smoothly as filament dries or Dry slider increases
            // When tilted, outer heel edge breaks up gently over canvas valleys while inner toe stays sharper
            const tiltHeelDry = tiltAmt > 0.01 ? tiltAmt * (0.08 + clamp(absU * 0.9, 0, 1) * 0.24) : 0;
            const tooth = sampleTooth(xx, yy);
            const localDry = dryMask ? clamp(dryN + (dryMask[kIdx] - 0.5) * 0.35 + tiltHeelDry, 0, 1) : clamp(dryN + tiltHeelDry, 0, 1);
            const skipThresh = clamp(
              (localDry * 0.72 + dryPressure * 0.55 + skipBase) * styleDryMul * 0.68 - 0.14,
              0,
              0.88
            );
            const toothPass = texEnabled
              ? clamp((tooth + 0.16 - skipThresh) * toothDenom, 0, 1)
              : 1;
            if (toothPass <= 0.015) continue;

            const dep = clamp(prof * toothPass * depBase, 0, 1);
            if (dep <= 0.008) continue;

            const prevA = accA[kIdx];
            const mixW = prevA <= 0.002 ? 1 : clamp(dep / (prevA + dep * 0.8), isImpasto ? 0.24 : 0.14, 0.88);
            accR[kIdx] = accR[kIdx] * (1 - mixW) + filR[f] * mixW;
            accG[kIdx] = accG[kIdx] * (1 - mixW) + filG[f] * mixW;
            accB[kIdx] = accB[kIdx] * (1 - mixW) + filB[f] * mixW;
            accA[kIdx] = Math.min(1, prevA + dep * (1 - prevA * 0.78));
            const hVal = filHeightBase * (0.45 + 0.55 * prof) * toothPass;
            if (hVal > accH[kIdx]) {
              accH[kIdx] = hVal;
            }
          }
        }
      }
    }
  }

  // Final pass: subtle directional impasto ridge shading + wet catchlights + edge/opacity masks
  for (let y = 0; y < H; y++) {
    const row = y * W;
    const yUp = Math.max(0, y - 1) * W;
    const yDn = Math.min(H - 1, y + 1) * W;
    for (let x = 0; x < W; x++) {
      const idx = row + x;
      let a = accA[idx];
      if (a <= 0.005) continue;

      if (!isFreehand && mask[idx] === 0) continue;
      if (alphaMask) a *= alphaMask[idx];
      if (edgeFadeAlpha) a *= edgeFadeAlpha[idx];
      const localOp = opMask ? opMask[idx] : 1;
      a = clamp(a * localOp * masterOp, 0, 1);
      if (a <= 0.004) continue;

      let r = accR[idx];
      let g = accG[idx];
      let b = accB[idx];

      // Physical impasto bevel normal lighting from bristle ridge heightfield
      if (bodyN > 0.04) {
        const xL = Math.max(0, x - 1);
        const xR = Math.min(W - 1, x + 1);
        const gx = accH[row + xR] - accH[row + xL];
        const gy = accH[yDn + x] - accH[yUp + x];
        const slopeDot = -(gx * lightX + gy * lightY);
        const relief = clamp(slopeDot * (0.28 + wetSheenStrength * 1.15), -0.26, 0.34);
        if (relief > 0) {
          // Warm studio catchlight glint on raised impasto lip
          const spec = Math.pow(relief / 0.34, 1.8) * wetSheenStrength * 72;
          r = clamp(r + relief * 52 + spec, 0, 255);
          g = clamp(g + relief * 48 + spec * 0.96, 0, 255);
          b = clamp(b + relief * 40 + spec * 0.88, 0, 255);
        } else if (relief < 0) {
          // Cool subtle trough shadow behind raised bristle furrows
          const shade = -relief * (34 + bodyN * 18);
          r = clamp(r - shade * 1.05, 0, 255);
          g = clamp(g - shade * 1.0, 0, 255);
          b = clamp(b - shade * 0.86, 0, 255);
        }
      }

      const o = idx * 4;
      out[o] = Math.round(r);
      out[o + 1] = Math.round(g);
      out[o + 2] = Math.round(b);
      out[o + 3] = Math.round(a * 255);
    }
  }

  return out;
}
