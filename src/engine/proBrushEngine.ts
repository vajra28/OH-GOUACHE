import { sampleDryToothInv } from '../utils/paperTexture';
import { clamp } from './gouacheEngine';

export type ProBrushTip = 'fanBarrel' | 'smallFlat' | 'thinDetail';

export interface ProBrushStrokePoint {
  x: number;
  y: number;
  pressure?: number;
  hasPressure?: boolean;
  tiltX?: number;
  tiltY?: number;
  twist?: number;
  altitudeAngle?: number;
  azimuthAngle?: number;
}

export interface ProBrushParams {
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
  strokePoints?: ProBrushStrokePoint[];
  autoAngle?: boolean;
  oilMixPressureSize?: number;
  oilMixPressureOpacity?: number;
  oilMixPressureDry?: number;
  oilMixPressureSizeCurve?: number;
  bristleVar?: number;
  strokeVar?: number;
  proBrushTip?: ProBrushTip;
  proBrushTipAngle?: number; // manual ferrule/barrel angle 0..360 deg
  proBrushBarrelRoll?: boolean; // live Apple Pencil Pro / Wacom Art Pen twist
  proBrushTiltFollow?: boolean; // live tilt azimuth follow
  proBrushSeparation?: number; // 0..100 fan tuft split & dry rake gap
  proBrushChalk?: number; // 0..100 matte opaque gouache body & tooth catch
  proBrushFlow?: number; // 0..100 paint load & fluid glide
  proBrushMix?: number; // 0..100 subtle underlayer reactivation
  lassoArchSign?: number | null;
}

function makeRng(seed: number): () => number {
  let s = (Math.floor(seed * 2654435761) >>> 0) || 4099;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shiftTemp(rgb: [number, number, number], amt: number): [number, number, number] {
  if (Math.abs(amt) < 0.005) return rgb;
  const [r, g, b] = rgb;
  if (amt > 0) {
    return [
      clamp(r + amt * 22, 0, 255),
      clamp(g + amt * 7, 0, 255),
      clamp(b - amt * 20, 0, 255),
    ];
  }
  const c = -amt;
  return [
    clamp(r - c * 20, 0, 255),
    clamp(g + c * 5, 0, 255),
    clamp(b + c * 22, 0, 255),
  ];
}

function mixMatte(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  t: number
): [number, number, number] {
  const k = clamp(t, 0, 1);
  if (k <= 0.001) return [r1, g1, b1];
  if (k >= 0.999) return [r2, g2, b2];
  const inv = 1 - k;
  return [
    clamp(r1 * inv + r2 * k, 0, 255),
    clamp(g1 * inv + g2 * k, 0, 255),
    clamp(b1 * inv + b2 * k, 0, 255),
  ];
}

function shortestAngleRad(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return (d * Math.PI) / 180;
}

interface ResampledProSample {
  x: number;
  y: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
  pressure: number;
  hasPressure: boolean;
  tiltX: number;
  tiltY: number;
  twist: number;
  altitudeAngle: number;
  azimuthAngle: number;
  tiltFlatness: number;
  hasTwist: boolean;
  hasTilt: boolean;
  progress: number;
  dist: number;
}

function resampleProPolyline(
  pts: ProBrushStrokePoint[],
  stepPx: number
): ResampledProSample[] {
  if (pts.length === 0) return [];
  if (pts.length === 1) {
    const p = pts[0];
    const tx = p.tiltX ?? 0;
    const ty = p.tiltY ?? 0;
    const tiltDeg = Math.hypot(tx, ty);
    const hasAlt = typeof p.altitudeAngle === 'number' && Number.isFinite(p.altitudeAngle);
    const alt = hasAlt
      ? clamp(p.altitudeAngle as number, 0, Math.PI * 0.5)
      : Math.atan2(1, Math.hypot(Math.tan(clamp(tx, -89, 89) * (Math.PI / 180)), Math.tan(clamp(ty, -89, 89) * (Math.PI / 180))));
    const az =
      typeof p.azimuthAngle === 'number' && Number.isFinite(p.azimuthAngle)
        ? ((p.azimuthAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
        : Math.atan2(ty, tx);
    const tiltFlatness = clamp((Math.PI * 0.5 - alt - 0.14) / (Math.PI * 0.36), 0, 1);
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
        tiltX: tx,
        tiltY: ty,
        twist: p.twist ?? 0,
        altitudeAngle: alt,
        azimuthAngle: az,
        tiltFlatness,
        hasTwist: typeof p.twist === 'number' && Number.isFinite(p.twist) && p.twist !== 0,
        hasTilt: tiltDeg > 6 || tiltFlatness > 0.05,
        progress: 0.5,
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
  if (total < 0.4) {
    const p = pts[0];
    const tx = p.tiltX ?? 0;
    const ty = p.tiltY ?? 0;
    const tiltDeg = Math.hypot(tx, ty);
    const hasAlt = typeof p.altitudeAngle === 'number' && Number.isFinite(p.altitudeAngle);
    const alt = hasAlt
      ? clamp(p.altitudeAngle as number, 0, Math.PI * 0.5)
      : Math.atan2(1, Math.hypot(Math.tan(clamp(tx, -89, 89) * (Math.PI / 180)), Math.tan(clamp(ty, -89, 89) * (Math.PI / 180))));
    const az =
      typeof p.azimuthAngle === 'number' && Number.isFinite(p.azimuthAngle)
        ? ((p.azimuthAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
        : Math.atan2(ty, tx);
    const tiltFlatness = clamp((Math.PI * 0.5 - alt - 0.14) / (Math.PI * 0.36), 0, 1);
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
        tiltX: tx,
        tiltY: ty,
        twist: p.twist ?? 0,
        altitudeAngle: alt,
        azimuthAngle: az,
        tiltFlatness,
        hasTwist: typeof p.twist === 'number' && Number.isFinite(p.twist) && p.twist !== 0,
        hasTilt: tiltDeg > 6 || tiltFlatness > 0.05,
        progress: 0.5,
        dist: 0,
      },
    ];
  }

  const count = Math.max(2, Math.min(2800, Math.ceil(total / Math.max(0.55, stepPx))));
  const out: ResampledProSample[] = [];
  let seg = 0;
  let anyTwist = false;
  for (let i = 0; i < pts.length; i++) {
    if (typeof pts[i].twist === 'number' && Number.isFinite(pts[i].twist) && pts[i].twist !== 0) {
      anyTwist = true;
      break;
    }
  }

  for (let i = 0; i <= count; i++) {
    const d = (i / count) * total;
    while (seg < cum.length - 2 && cum[seg + 1] < d) seg++;
    const segLen = Math.max(0.0001, cum[seg + 1] - cum[seg]);
    const t = clamp((d - cum[seg]) / segLen, 0, 1);
    const a = pts[seg];
    const b = pts[seg + 1];

    // Shortest-path circular interpolation for barrel rotation twist (0..360)
    const ta = typeof a.twist === 'number' && Number.isFinite(a.twist) ? a.twist : 0;
    const tb = typeof b.twist === 'number' && Number.isFinite(b.twist) ? b.twist : ta;
    let deltaT = tb - ta;
    if (deltaT > 180) deltaT -= 360;
    if (deltaT < -180) deltaT += 360;
    const tw = (ta + deltaT * t + 360) % 360;

    const tiltX = (a.tiltX ?? 0) * (1 - t) + (b.tiltX ?? 0) * t;
    const tiltY = (a.tiltY ?? 0) * (1 - t) + (b.tiltY ?? 0) * t;

    const aHasAlt = typeof a.altitudeAngle === 'number' && Number.isFinite(a.altitudeAngle);
    const bHasAlt = typeof b.altitudeAngle === 'number' && Number.isFinite(b.altitudeAngle);
    const altA = aHasAlt
      ? clamp(a.altitudeAngle as number, 0, Math.PI * 0.5)
      : Math.atan2(1, Math.hypot(Math.tan(clamp(a.tiltX ?? 0, -89, 89) * (Math.PI / 180)), Math.tan(clamp(a.tiltY ?? 0, -89, 89) * (Math.PI / 180))));
    const altB = bHasAlt
      ? clamp(b.altitudeAngle as number, 0, Math.PI * 0.5)
      : Math.atan2(1, Math.hypot(Math.tan(clamp(b.tiltX ?? 0, -89, 89) * (Math.PI / 180)), Math.tan(clamp(b.tiltY ?? 0, -89, 89) * (Math.PI / 180))));
    const altitudeAngle = altA * (1 - t) + altB * t;

    const azA =
      typeof a.azimuthAngle === 'number' && Number.isFinite(a.azimuthAngle)
        ? a.azimuthAngle
        : Math.atan2(a.tiltY ?? 0, a.tiltX ?? 0);
    const azB =
      typeof b.azimuthAngle === 'number' && Number.isFinite(b.azimuthAngle)
        ? b.azimuthAngle
        : Math.atan2(b.tiltY ?? 0, b.tiltX ?? 0);
    let deltaAz = azB - azA;
    if (deltaAz > Math.PI) deltaAz -= Math.PI * 2;
    if (deltaAz < -Math.PI) deltaAz += Math.PI * 2;
    const azimuthAngle = ((azA + deltaAz * t) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    const tiltFlatness = clamp((Math.PI * 0.5 - altitudeAngle - 0.14) / (Math.PI * 0.36), 0, 1);

    out.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      tx: 1,
      ty: 0,
      nx: 0,
      ny: 1,
      pressure: (a.hasPressure ? (a.pressure ?? 0.76) : 0.76) * (1 - t) + (b.hasPressure ? (b.pressure ?? 0.76) : 0.76) * t,
      hasPressure: Boolean(a.hasPressure || b.hasPressure),
      tiltX,
      tiltY,
      twist: tw,
      altitudeAngle,
      azimuthAngle,
      tiltFlatness,
      hasTwist: anyTwist,
      hasTilt: Math.hypot(tiltX, tiltY) > 6 || tiltFlatness > 0.05,
      progress: i / count,
      dist: d,
    });
  }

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
  return out;
}

function buildMaskSweeps(
  mask: Uint8Array,
  W: number,
  H: number,
  phi: number,
  brushRadius: number,
  archSign: number | null,
  rand: () => number
): ProBrushStrokePoint[][] {
  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  const cx = W * 0.5;
  const cy = H * 0.5;

  const stride = Math.max(1, Math.floor(Math.sqrt((W * H) / 14000)));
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

  const spanU = Math.max(10, uMax - uMin);
  const spanV = Math.max(8, vMax - vMin);
  const stepV = Math.max(5, Math.min(brushRadius * 0.85, spanV / 2.2));
  const bendDir = archSign !== null && archSign !== 0 ? Math.sign(archSign) : rand() < 0.5 ? 1 : -1;
  const bendAmp = Math.min(spanV * 0.1, spanU * 0.045) * bendDir;
  const paths: ProBrushStrokePoint[][] = [];

  for (let v = vMin + stepV * 0.35; v <= vMax - stepV * 0.15; v += stepV) {
    const baseV = v + (rand() - 0.5) * stepV * 0.22;
    const segs = Math.max(6, Math.min(26, Math.round(spanU / 16)));
    const path: ProBrushStrokePoint[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const u = uMin - 4 + t * (spanU + 8);
      const vv = baseV + Math.sin(t * Math.PI) * bendAmp;
      path.push({
        x: cx + u * cosP - vv * sinP,
        y: cy + u * sinP + vv * cosP,
        pressure: clamp(0.55 + 0.4 * Math.sin(clamp(t, 0.05, 0.95) * Math.PI), 0.35, 1),
        hasPressure: true,
      });
    }
    paths.push(path);
  }
  return paths;
}

/**
 * PRO Brush Mode — Dedicated 3-Brush Gouache Engine studied from the gouache Short:
 * 1) `fanBarrel`: Tufted radial-arc fan brush whose stroke width, oblique wedge angle,
 *    and asymmetric feathered comb lift-off respond live to stylus barrel rotation / tilt.
 * 2) `smallFlat`: Crisp short-chisel flat brush for opaque architectural place-and-leave blocks.
 * 3) `thinDetail`: Conical pointed liner/detail round for crisp cream-opaque highlights & wires.
 */
export function proBrushPaint(p: ProBrushParams): Uint8Array {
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
    edge = 0.38,
    dry = 0.26,
    cv = 0.12,
    wc = 0.24,
    opacity = 1,
    phi = 0,
    seed = 1,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
    wetPaper = false,
    strokePoints,
    autoAngle = true,
    oilMixPressureSize = 75,
    oilMixPressureOpacity = 35,
    oilMixPressureDry = 55,
    oilMixPressureSizeCurve = 60,
    bristleVar = 0.22,
    strokeVar = 0.14,
    proBrushTip = 'fanBarrel',
    proBrushTipAngle = 0,
    proBrushBarrelRoll = true,
    proBrushTiltFollow = false,
    proBrushSeparation = 62,
    proBrushChalk = 82,
    proBrushFlow = 78,
    proBrushMix = 14,
    lassoArchSign = null,
  } = p;

  const N = W * H;
  const out = new Uint8Array(N * 4);
  if (W <= 0 || H <= 0) return out;

  const rand = makeRng(seed + 41.7);
  const isFan = proBrushTip === 'fanBarrel';
  const isSmallFlat = proBrushTip === 'smallFlat';
  const isThin = proBrushTip === 'thinDetail';

  const sepN = clamp(proBrushSeparation > 1 ? proBrushSeparation / 100 : proBrushSeparation, 0, 1);
  const chalkN = clamp(proBrushChalk > 1 ? proBrushChalk / 100 : proBrushChalk, 0, 1);
  const flowN = clamp(proBrushFlow > 1 ? proBrushFlow / 100 : proBrushFlow, 0.05, 1);
  const mixN = clamp(proBrushMix > 1 ? proBrushMix / 100 : proBrushMix, 0, 1);
  const dryN = clamp(dry, 0, 1);
  const edgeN = clamp(edge, 0, 1);
  const masterOp = clamp(opacity, 0.04, 1);
  const baseRadius = clamp(bandW * 0.5, 0.9, 220);

  // Per-brush physical geometry
  const tipWidthMul = isFan ? 1.55 : isSmallFlat ? 0.88 : 0.26;
  const numFilaments = isFan ? 78 : isSmallFlat ? 36 : 16;
  const fanArcHalfSpan = 0.72; // radians curved fan edge (~82° total fan arc)
  const manualRad = shortestAngleRad(proBrushTipAngle ?? 0);

  // Non-tiling world-space cold-press paper tooth cache
  const texEnabled = canvasTextureEnabled !== false;
  const invToothScale = texEnabled
    ? (100 / clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300)) *
      (100 / clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300))
    : 1;
  const toothCache = texEnabled ? new Float32Array(N).fill(-1) : null;
  const sampleTooth = (x: number, y: number): number => {
    if (!toothCache) return 0.62;
    const idx = y * W + x;
    if (idx < 0 || idx >= N) return sampleDryToothInv(ox + x, oy + y, invToothScale, true);
    let v = toothCache[idx];
    if (v < 0) {
      v = sampleDryToothInv(ox + x, oy + y, invToothScale, true);
      toothCache[idx] = v;
    }
    return v;
  };

  // Non-tiling irregular dry-brush stick-slip chatter along world coordinates & stroke arc
  const sampleChatter = (dist: number, phase: number, wx: number, wy: number): number => {
    const a = Math.sin(dist * 0.047 + phase + Math.sin(wx * 0.013 + wy * 0.017) * 1.45);
    const b = Math.sin(dist * 0.119 - phase * 0.63 + Math.cos(wx * 0.029 - wy * 0.023) * 1.15);
    const c = Math.sin(dist * 0.271 + phase * 1.37);
    return clamp(0.5 + a * 0.30 + b * 0.16 + c * 0.08, 0, 1);
  };

  // Pressure response
  const pSizeN = clamp(oilMixPressureSize / 100, 0, 1);
  const pOpN = clamp(oilMixPressureOpacity / 100, 0, 1);
  const pDryN = clamp(oilMixPressureDry / 100, 0, 1);
  const curveAmt = clamp(oilMixPressureSizeCurve / 100, 0, 1);
  const sizeGamma = 1.0 + curveAmt * (isThin ? 1.65 : 1.15);
  const sizeMinScale = pSizeN <= 0.001 ? 1 : Math.max(isThin ? 0.14 : 0.28, Math.pow(1 - pSizeN, 1.55));

  const accR = new Float32Array(N);
  const accG = new Float32Array(N);
  const accB = new Float32Array(N);
  const accA = new Float32Array(N);

  const hasSrc = Boolean(srcRgba && srcRgba.length >= N * 4);
  const hasDirty = Boolean(dirtyColors && dirtyColors.length >= 6);
  const isFreehand = Boolean(strokePoints && strokePoints.length >= 2);
  const strokeShiftAmt = (rand() * 2 - 1) * clamp(strokeVar, 0, 1) * 0.55;
  const strokeBaseRgb = shiftTemp(
    [
      clamp(fg[0] + (rand() * 2 - 1) * cv * 14, 0, 255),
      clamp(fg[1] + (rand() * 2 - 1) * cv * 12, 0, 255),
      clamp(fg[2] + (rand() * 2 - 1) * cv * 14, 0, 255),
    ],
    strokeShiftAmt * clamp(wc, 0.1, 1)
  );

  // Per-filament head structure
  const filU = new Float32Array(numFilaments);
  const filGroupCenter = new Float32Array(numFilaments);
  const filGroupWidth = new Float32Array(numFilaments);
  const filTuft = new Float32Array(numFilaments);
  const filArcLag = new Float32Array(numFilaments);
  const filThick = new Float32Array(numFilaments);
  const filStart = new Float32Array(numFilaments);
  const filTail = new Float32Array(numFilaments);
  const filWobbleFreq = new Float32Array(numFilaments);
  const filWobblePhase = new Float32Array(numFilaments);
  const filChatterPhase = new Float32Array(numFilaments);
  const filWetBias = new Float32Array(numFilaments);
  const filEndTick = new Float32Array(numFilaments);
  const filR = new Float32Array(numFilaments);
  const filG = new Float32Array(numFilaments);
  const filB = new Float32Array(numFilaments);
  const filLoad = new Float32Array(numFilaments);

  interface FanFascicle {
    centerU: number;
    halfSpan: number;
    weight: number;
    wetBias: number;
    jaggedReach: number;
    doubleProng: boolean;
    prongSplitU: number;
    chatterPhase: number;
    tipLenScale: number;
  }
  const fanGroups: FanFascicle[] = [];

  if (isFan) {
    // Organic wet-clumped fascicles: 2–4 broad merged center ribbons cut by razor-sharp
    // paper-white air fissures + asymmetric flanking dry splinter needles.
    const numGroups = 9 + Math.floor(rand() * 5); // 9–13 real bristle clumps
    const rawWidths: number[] = [];
    const rawGaps: number[] = [];
    let totalRaw = 0;

    for (let g = 0; g < numGroups; g++) {
      const gn = numGroups > 1 ? (g / (numGroups - 1)) * 2 - 1 : 0;
      const absG = Math.abs(gn);
      // Center fascicles coalesce into broad wet slabs; outer wings thin into splinters
      const isCoreSlab = absG < 0.56 && rand() < 0.62;
      const w = isCoreSlab
        ? 1.7 + rand() * 1.65
        : absG > 0.72
        ? 0.28 + rand() * 0.62
        : 0.55 + rand() * 1.15;
      rawWidths.push(w);
      totalRaw += w;
      if (g < numGroups - 1) {
        // Sharp air fissures between clumps widen gently toward outer wings & with sepN
        const gapMul = 0.22 + sepN * (0.68 + absG * 0.52);
        const gap = (rand() < 0.28 ? 0.22 + rand() * 0.36 : 0.62 + rand() * 1.15) * gapMul;
        rawGaps.push(gap);
        totalRaw += gap;
      }
    }

    let cursor = 0;
    const allocatedFil = new Int32Array(numGroups);
    let assigned = 0;
    const widthSum = rawWidths.reduce((s, v) => s + v, 0) || 1;
    for (let g = 0; g < numGroups; g++) {
      const n = Math.max(2, Math.round((rawWidths[g] / widthSum) * numFilaments));
      allocatedFil[g] = n;
      assigned += n;
    }
    // Rebalance filament count exactly to numFilaments
    while (assigned > numFilaments) {
      let maxIdx = 0;
      for (let g = 1; g < numGroups; g++) {
        if (allocatedFil[g] > allocatedFil[maxIdx]) maxIdx = g;
      }
      allocatedFil[maxIdx]--;
      assigned--;
    }
    while (assigned < numFilaments) {
      let maxIdx = 0;
      for (let g = 1; g < numGroups; g++) {
        if (rawWidths[g] > rawWidths[maxIdx]) maxIdx = g;
      }
      allocatedFil[maxIdx]++;
      assigned++;
    }

    let fi = 0;
    for (let g = 0; g < numGroups; g++) {
      const wNorm = (rawWidths[g] / totalRaw) * 2;
      const gStart = -1 + (cursor / totalRaw) * 2;
      const gEnd = gStart + wNorm;
      const gCenter = (gStart + gEnd) * 0.5;
      const absC = Math.abs(gCenter);
      const groupNormW = clamp(rawWidths[g] / 2.8, 0.14, 1);
      const groupWet = clamp((1 - absC * 0.52) * (0.68 + groupNormW * 0.38) + (rand() - 0.5) * 0.22, 0.18, 1);
      const groupChatPhase = rand() * Math.PI * 2;
      const groupTipReach = (rand() - 0.5) * 0.24;
      const groupWobFreq = 0.014 + rand() * 0.019;
      const groupWobPhase = rand() * Math.PI * 2;
      const groupStart = rand() * (0.018 + absC * 0.032);
      const groupTail = clamp(0.992 - absC * (0.045 + sepN * 0.07) - rand() * 0.045, 0.74, 0.998);

      fanGroups.push({
        centerU: gCenter,
        halfSpan: Math.max(0.016, wNorm * 0.5),
        weight: groupNormW,
        wetBias: groupWet,
        jaggedReach: groupTipReach,
        doubleProng: groupNormW > 0.55 && rand() < 0.52,
        prongSplitU: (rand() - 0.5) * 0.28,
        chatterPhase: groupChatPhase,
        tipLenScale: clamp(0.76 + groupWet * 0.42 + (rand() - 0.5) * 0.24, 0.45, 1.25),
      });

      const count = allocatedFil[g];
      for (let k = 0; k < count && fi < numFilaments; k++) {
        const localT = count > 1 ? k / (count - 1) : 0.5;
        const localSigned = localT * 2 - 1;
        const edgeDist = Math.abs(localSigned);
        const u = clamp(gStart + localT * wNorm + (rand() - 0.5) * wNorm * 0.08, -1, 1);

        filU[fi] = u;
        filGroupCenter[fi] = gCenter;
        filGroupWidth[fi] = groupNormW;
        // Crisp fascicle interior; slightly sharper needle drop-off at clump fissure walls
        filTuft[fi] = clamp(1 - Math.pow(edgeDist, 3.2) * (0.28 + sepN * 0.22), 0.48, 1);
        filArcLag[fi] = (1 - Math.cos(u * fanArcHalfSpan)) * 0.96 + groupTipReach * 0.35;
        // Wide inner ribbon bars paired with fine outer needle tracks
        const isNeedle = absC > 0.68 || (edgeDist > 0.78 && rand() < 0.65);
        filThick[fi] = isNeedle
          ? 0.42 + rand() * 0.42
          : clamp(0.76 + groupNormW * 0.78 + (rand() - 0.5) * 0.28, 0.55, 1.72);
        filStart[fi] = groupStart + edgeDist * 0.009 + rand() * 0.01;
        filTail[fi] = clamp(groupTail - edgeDist * (0.018 + sepN * 0.04) - rand() * 0.015, 0.7, 0.999);
        filWobbleFreq[fi] = groupWobFreq + (rand() - 0.5) * 0.004;
        filWobblePhase[fi] = groupWobPhase + localSigned * 0.35;
        filChatterPhase[fi] = groupChatPhase + localSigned * 0.22;
        filWetBias[fi] = clamp(groupWet - edgeDist * 0.14, 0.12, 1);
        filEndTick[fi] = rand() < (0.48 + groupWet * 0.34) ? 0.55 + rand() * 0.65 : 0;
        fi++;
      }

      cursor += rawWidths[g];
      if (g < numGroups - 1) cursor += rawGaps[g];
    }
  } else {
    const flatClumpFreq = 8 + rand() * 5;
    const flatPhase = rand() * Math.PI * 2;
    for (let i = 0; i < numFilaments; i++) {
      const u = (i / Math.max(1, numFilaments - 1)) * 2 - 1;
      const absU = Math.abs(u);
      filU[i] = u;
      filGroupCenter[i] = u;
      filGroupWidth[i] = 1;
      filWobbleFreq[i] = 0;
      filWobblePhase[i] = 0;
      filChatterPhase[i] = rand() * Math.PI * 2;
      filWetBias[i] = 1;
      filEndTick[i] = 0;

      if (isSmallFlat) {
        const clump = 0.88 + Math.sin(u * flatClumpFreq + flatPhase) * 0.12;
        filTuft[i] = clamp(clump, 0.68, 1);
        filArcLag[i] = 0;
        filThick[i] = 0.92 + rand() * 0.36;
        filStart[i] = rand() * 0.015;
        filTail[i] = clamp(0.982 - rand() * (0.04 + dryN * 0.06), 0.82, 0.995);
      } else {
        filTuft[i] = 1;
        filArcLag[i] = absU * 0.25;
        filThick[i] = clamp(1.15 - absU * 0.5, 0.52, 1.18);
        filStart[i] = absU * 0.02;
        filTail[i] = clamp(0.99 - absU * 0.06, 0.86, 1);
      }
    }
  }

  const paths: ProBrushStrokePoint[][] = isFreehand && strokePoints
    ? [strokePoints]
    : buildMaskSweeps(mask, W, H, phi, baseRadius, lassoArchSign, rand);

  for (let pIdx = 0; pIdx < paths.length; pIdx++) {
    const rawPath = paths[pIdx];
    const stepPx = isThin
      ? clamp(baseRadius * 0.16, 0.45, 1.6)
      : isFan
      ? clamp(baseRadius * 0.13, 0.65, 2.9)
      : clamp(baseRadius * 0.12, 0.65, 3.0);
    const samples = resampleProPolyline(rawPath, stepPx);
    if (samples.length === 0) continue;

    // Reload every filament at stroke start
    const passShift = pIdx === 0 ? 0 : (rand() * 2 - 1) * strokeVar * 0.38;
    for (let i = 0; i < numFilaments; i++) {
      let baseCol: [number, number, number];
      if (hasDirty && dirtyColors) {
        const count = Math.floor(dirtyColors.length / 3);
        const u01 = clamp(filU[i] * 0.5 + 0.5 + (rand() - 0.5) * 0.06, 0, 0.999);
        const idx = Math.floor(u01 * count) * 3;
        baseCol = [dirtyColors[idx], dirtyColors[idx + 1], dirtyColors[idx + 2]];
      } else {
        baseCol = shiftTemp(strokeBaseRgb, passShift);
      }
      const bAmt = clamp(bristleVar, 0, 1) * (isThin ? 0.35 : isSmallFlat ? 0.55 : 0.88);
      const tJitter = (rand() * 2 - 1) * bAmt * (0.45 + wc * 0.55);
      const vJitter = (rand() * 2 - 1) * bAmt * (10 + cv * 18);
      const shifted = shiftTemp(baseCol, tJitter);
      filR[i] = clamp(shifted[0] + vJitter, 0, 255);
      filG[i] = clamp(shifted[1] + vJitter * 0.94, 0, 255);
      filB[i] = clamp(shifted[2] + vJitter * 0.88, 0, 255);
      const absU = Math.abs(filU[i]);
      filLoad[i] = isFan
        ? clamp(
            (0.72 + flowN * 0.44 + (wetPaper ? 0.14 : 0)) * (0.64 + filWetBias[i] * 0.52) + (rand() - 0.5) * 0.12,
            0.22,
            1.28
          )
        : clamp(
            (0.84 + flowN * 0.42 + (wetPaper ? 0.14 : 0)) * (1 - absU * (isSmallFlat ? 0.06 : 0.04)) + (rand() - 0.5) * 0.1,
            0.26,
            1.25
          );
    }

    const totalLen = samples[samples.length - 1].dist || 0;

    // Dedicated RADIAL SUNBURST WEDGE STAMP for fan taps / very short dabs
    // (mirrors the splayed jagged ferrule-pivoted impressions in ref images 3 & 4!)
    if (isFan && isFreehand && (samples.length <= 2 || totalLen < Math.max(8, baseRadius * 0.85))) {
      const sp = samples[0];
      const pNorm = sp.hasPressure ? clamp(sp.pressure, 0.1, 1) : 0.78;
      const sizeScale = sp.hasPressure
        ? sizeMinScale + (1 - sizeMinScale) * Math.pow(pNorm, sizeGamma)
        : 1;
      const opPressure = sp.hasPressure ? (1 - pOpN) + pOpN * Math.pow(pNorm, 0.72) : 1;

      let headAngleRad: number;
      if (proBrushBarrelRoll && sp.hasTwist) {
        headAngleRad = shortestAngleRad(sp.twist) + manualRad;
      } else if (proBrushTiltFollow && sp.hasTilt) {
        headAngleRad = (sp.tiltFlatness > 0.05 ? sp.azimuthAngle : Math.atan2(sp.tiltY, sp.tiltX)) + manualRad;
      } else {
        headAngleRad = phi + manualRad;
      }

      const tiltWiden = 1 + sp.tiltFlatness * 0.42;
      const hx = Math.cos(headAngleRad);
      const hy = Math.sin(headAngleRad);
      const fx = -hy;
      const fy = hx;
      const halfWidth = Math.max(4, baseRadius * tipWidthMul * sizeScale * tiltWiden * (0.9 + pNorm * 0.28));
      const pivotDist = halfWidth * (1.35 + (1 - sepN) * 0.25);
      const pivotX = sp.x - fx * pivotDist;
      const pivotY = sp.y - fy * pivotDist;
      const chalkCover = 0.68 + chalkN * 0.42;

      for (let g = 0; g < fanGroups.length; g++) {
        const fgItem = fanGroups[g];
        const absG = Math.abs(fgItem.centerU);
        // Occasionally drop a faint dry wing bristle on high separation
        if (absG > 0.78 && sepN > 0.5 && rand() < 0.24) continue;

        const baseRayAng = fgItem.centerU * fanArcHalfSpan * (0.92 + sepN * 0.26) + (rand() - 0.5) * 0.04;
        const wedgeLen = halfWidth * (0.85 + fgItem.tipLenScale * 0.62) * (0.72 + pNorm * 0.42);
        const rStart = Math.max(2, pivotDist - wedgeLen * (0.62 + fgItem.wetBias * 0.22));
        const rEnd = pivotDist + wedgeLen * (0.28 + fgItem.jaggedReach * 0.55);
        const maxAngularHalf = fgItem.halfSpan * (0.82 + (1 - sepN) * 0.45) * 0.76;

        let baseCol: [number, number, number];
        if (hasDirty && dirtyColors) {
          const count = Math.floor(dirtyColors.length / 3);
          const idx = Math.floor(clamp(fgItem.centerU * 0.5 + 0.5, 0, 0.999) * count) * 3;
          baseCol = [dirtyColors[idx], dirtyColors[idx + 1], dirtyColors[idx + 2]];
        } else {
          baseCol = shiftTemp(strokeBaseRgb, (rand() * 2 - 1) * bristleVar * 0.45);
        }

        const rSteps = Math.max(8, Math.ceil((rEnd - rStart) / 1.25));
        for (let ri = 0; ri <= rSteps; ri++) {
          const tRad = ri / rSteps; // 0 = heel near ferrule, 1 = fat outer contact tip
          const rCur = rStart + (rEnd - rStart) * tRad;
          // Fat dark tip pad tapering back toward ferrule heel
          const widthEnv = clamp(0.18 + Math.pow(tRad, 0.85) * 0.92, 0.14, 1.15);
          const angHalf = maxAngularHalf * widthEnv;
          const arcSpanPx = Math.max(1.2, rCur * angHalf * 2);
          const aSteps = Math.max(2, Math.ceil(arcSpanPx / 0.85));
          // Outer tip is dense & dark; heel fades watery toward ferrule
          const wetFade = clamp(Math.pow(tRad, 1.45) * 0.98 + (wetPaper ? 0.18 : 0.04), 0.08, 1);

          for (let ai = 0; ai <= aSteps; ai++) {
            const uA = aSteps > 0 ? (ai / aSteps) * 2 - 1 : 0;
            // Carve occasional double-prong split inside thick wet core clumps (ref image 4!)
            if (fgItem.doubleProng && tRad > 0.55 && Math.abs(uA - fgItem.prongSplitU) < 0.22 * (tRad - 0.35)) {
              continue;
            }
            const angOff = baseRayAng + uA * angHalf;
            const localX = Math.cos(angOff) * rCur;
            const localY = Math.sin(angOff) * rCur;
            const wx = pivotX + fx * localX + hx * localY;
            const wy = pivotY + fy * localX + hy * localY;
            const ix = Math.round(wx);
            const iy = Math.round(wy);
            if (ix < 0 || ix >= W || iy < 0 || iy >= H) continue;

            const kIdx = iy * W + ix;
            const tooth = sampleTooth(ix, iy);
            const dryThresh = clamp(
              (dryN * 0.58 + (1 - tRad) * 0.34 + absG * 0.14 + sepN * 0.14) - 0.18,
              0,
              0.84
            );
            const toothPass = texEnabled
              ? clamp((tooth + 0.2 - dryThresh) / 0.2, 0, 1)
              : 1;
            if (toothPass <= 0.04) continue;

            const edgeSoft = clamp(1 - Math.pow(Math.abs(uA), 2.8) * 0.45, 0.2, 1);
            const dep = clamp(toothPass * wetFade * edgeSoft * chalkCover * opPressure * (0.65 + fgItem.wetBias * 0.4), 0, 1);
            if (dep <= 0.02) continue;

            const prevA = accA[kIdx];
            const mixW = prevA <= 0.002 ? 1 : clamp(dep / (prevA + dep * 0.65), 0.28, 0.96);
            accR[kIdx] = accR[kIdx] * (1 - mixW) + baseCol[0] * mixW;
            accG[kIdx] = accG[kIdx] * (1 - mixW) + baseCol[1] * mixW;
            accB[kIdx] = accB[kIdx] * (1 - mixW) + baseCol[2] * mixW;
            accA[kIdx] = Math.min(1, prevA + dep * (1 - prevA * 0.62));
          }
        }
      }
      continue;
    }

    // Precompute smoothed signed curvature along the path for dynamic fan turn compression/splay
    const curvs = isFan ? new Float32Array(samples.length) : null;
    if (curvs) {
      for (let i = 0; i < samples.length; i++) {
        const i0 = Math.max(0, i - 4);
        const i1 = Math.min(samples.length - 1, i + 4);
        const cross = samples[i0].tx * samples[i1].ty - samples[i0].ty * samples[i1].tx;
        curvs[i] = clamp(cross * 2.4, -1, 1);
      }
    }

    const reservoirSpan = Math.max(
      42,
      baseRadius * (isThin ? 26 : isSmallFlat ? 14 : 13.5) * (0.45 + flowN * 1.45)
    );
    const fanChatterGlobalPhase = rand() * Math.PI * 2;
    const emitEndTicks = isFan && totalLen >= baseRadius * 2.0;

    for (let sIdx = 0; sIdx < samples.length; sIdx++) {
      const sp = samples[sIdx];
      const pNorm = sp.hasPressure ? clamp(sp.pressure, 0.06, 1) : 0.78;
      const sizeScale = sp.hasPressure
        ? sizeMinScale + (1 - sizeMinScale) * Math.pow(pNorm, sizeGamma)
        : 1;

      const opPressure = sp.hasPressure ? (1 - pOpN) + pOpN * Math.pow(pNorm, 0.72) : 1;
      // Flat-side Apple Pencil shading naturally catches more paper tooth & dry breakup
      const tiltDryBoost = sp.tiltFlatness * (isThin ? 0.16 : isSmallFlat ? 0.20 : 0.24);
      const dryPressure = (sp.hasPressure ? (1 - pNorm) * pDryN * 0.42 : 0) + tiltDryBoost;

      const stepDist = sIdx === 0 ? stepPx : Math.max(0.45, sp.dist - samples[sIdx - 1].dist);
      const depleteRate =
        (stepDist / reservoirSpan) *
        (0.28 + dryN * 1.18) *
        (isFan ? 1.08 : isThin ? 0.48 : 0.78) *
        (1 + dryPressure * 1.15) *
        (wetPaper ? 0.52 : 1);

      let headAngleRad: number;
      if (isFan || isSmallFlat) {
        const travelPerp = Math.atan2(sp.ny, sp.nx);
        if (proBrushBarrelRoll && sp.hasTwist) {
          headAngleRad = shortestAngleRad(sp.twist) + manualRad;
        } else if (proBrushTiltFollow && sp.hasTilt) {
          headAngleRad = (sp.tiltFlatness > 0.05 ? sp.azimuthAngle : Math.atan2(sp.tiltY, sp.tiltX)) + manualRad;
        } else if (autoAngle) {
          headAngleRad = travelPerp + manualRad;
        } else {
          headAngleRad = phi + manualRad;
        }
      } else {
        headAngleRad = Math.atan2(sp.ny, sp.nx);
      }

      const hx = Math.cos(headAngleRad);
      const hy = Math.sin(headAngleRad);
      const fx = -hy;
      const fy = hx;

      // Natural Apple Pencil side-tilt footprint broadening (0 change when upright / mouse)
      const tiltWidthMul = 1 + sp.tiltFlatness * (isFan ? 0.48 : isSmallFlat ? 0.34 : 0.45);
      const halfWidth = Math.max(
        isThin ? 0.65 : 1.5,
        baseRadius *
          tipWidthMul *
          sizeScale *
          tiltWidthMul *
          (isSmallFlat ? 0.96 + (pNorm - 0.5) * 0.16 : isFan ? 0.86 + (pNorm - 0.5) * 0.36 : 1)
      );

      // Dynamic pressure bunching: high pressure merges core tufts together; light pressure or flat tilt fans them apart
      const bunchScale = isFan ? clamp(1.16 - pNorm * 0.24 + sepN * 0.08 + sp.tiltFlatness * 0.14, 0.84, 1.32) : 1;
      const turnK = curvs ? curvs[sIdx] : 0;
      const isHeelLanding = isFan && sp.dist < baseRadius * 0.52;
      const isLiftOff = emitEndTicks && sIdx === samples.length - 1;

      for (let f = 0; f < numFilaments; f++) {
        if (sp.progress < filStart[f] || sp.progress > filTail[f]) {
          // Even if a bristle skipped/faded just before lift-off, allow crisp comb tick at stop
          if (!isLiftOff || filEndTick[f] <= 0.1) continue;
        }

        const uBase = filU[f];
        const absU = Math.abs(uBase);
        let uEff = uBase;
        let arcOffset = isThin ? -filArcLag[f] * halfWidth : 0;

        if (isFan) {
          // Pull filament gently toward its fascicle center under heavy pressure,
          // and splay outer turn bristles slightly wider during curved sweeps (ref image 2!)
          const gCenter = filGroupCenter[f];
          const localOff = uBase - gCenter;
          const turnSide = uBase * turnK; // >0 = outside of turn
          const splayMul = clamp(1 + turnSide * 0.22 - (pNorm - 0.5) * 0.18, 0.78, 1.32);
          const wobble = Math.sin(sp.dist * filWobbleFreq[f] + filWobblePhase[f]) * (0.012 + sepN * 0.014);
          uEff = (gCenter * bunchScale + localOff * splayMul + wobble);
          // Outside curve bristles trail subtly behind
          arcOffset = -(filArcLag[f] * 0.36 + Math.max(0, turnSide) * 0.12) * halfWidth;
        }

        const px = sp.x + hx * (uEff * halfWidth) + fx * arcOffset;
        const py = sp.y + hy * (uEff * halfWidth) + fy * arcOffset;
        const ix = Math.round(px);
        const iy = Math.round(py);
        if (ix < 0 || ix >= W || iy < 0 || iy >= H) continue;
        const idx = iy * W + ix;
        if (!isFreehand && mask[idx] === 0) continue;

        // Subtle matte gouache underlayer reactivation
        if (hasSrc && srcRgba && mixN > 0.01) {
          const sa = srcRgba[idx * 4 + 3] / 255;
          if (sa > 0.08) {
            const pickup = clamp(
              mixN * (isSmallFlat ? 0.38 : isThin ? 0.25 : 0.72) * sa * (0.04 + (1 - filLoad[f] * 0.4) * 0.05) * (wetPaper ? 1.3 : 1),
              0,
              0.24
            );
            const [mr, mg, mb] = mixMatte(
              filR[f],
              filG[f],
              filB[f],
              srcRgba[idx * 4],
              srcRgba[idx * 4 + 1],
              srcRgba[idx * 4 + 2],
              pickup
            );
            filR[f] = mr;
            filG[f] = mg;
            filB[f] = mb;
          }
        }

        // Deplete filament paint reservoir
        filLoad[f] = Math.max(0.03, filLoad[f] - depleteRate * (0.76 + absU * 0.48));

        // Rhythmic stick-slip dry-brush chatter (ref image 5!)
        let chatterGate = 1;
        if (isFan && !isHeelLanding && !isLiftOff) {
          const dryDrive = clamp(dryN * 0.85 + dryPressure * 0.6 + (1 - filLoad[f]) * 0.78 + absU * 0.14 - 0.32, 0, 1);
          if (dryDrive > 0.08) {
            const cGroup = sampleChatter(sp.dist, filChatterPhase[f], ox + ix, oy + iy);
            const cGlobal = sampleChatter(sp.dist * 0.72, fanChatterGlobalPhase, ox + ix, oy + iy);
            const chatVal = cGroup * 0.58 + cGlobal * 0.42;
            const skipLine = clamp(dryDrive * 0.72, 0, 0.74);
            chatterGate = clamp((chatVal - skipLine + 0.18) / 0.22, 0, 1);
            if (chatterGate <= 0.03) continue;
          }
        }

        // Signature perpendicular comb-tooth tick at lift-off end (ref image 5 right edge!)
        if (isLiftOff && filEndTick[f] > 0.1) {
          const tickLen = clamp((2.0 + baseRadius * 0.14) * filEndTick[f], 1.8, 6.5);
          const tickRad = Math.max(0.65, (halfWidth / Math.max(18, numFilaments * 0.56)) * filThick[f]);
          const tSteps = Math.max(2, Math.ceil(tickLen / 0.8));
          for (let ts = 0; ts <= tSteps; ts++) {
            const dTick = ts * (tickLen / tSteps);
            const tx = Math.round(px + sp.tx * dTick);
            const ty = Math.round(py + sp.ty * dTick);
            if (tx < 0 || tx >= W || ty < 0 || ty >= H) continue;
            const tIdx = ty * W + tx;
            if (!isFreehand && mask[tIdx] === 0) continue;
            const tooth = sampleTooth(tx, ty);
            const pass = texEnabled ? clamp((tooth + 0.22 - dryN * 0.32) / 0.22, 0, 1) : 1;
            const tDep = clamp(pass * (0.55 + chalkN * 0.4) * opPressure * (1 - (ts / (tSteps + 1)) * 0.35), 0, 1);
            if (tDep <= 0.02) continue;
            const rT = Math.ceil(tickRad);
            for (let dy = -rT; dy <= rT; dy++) {
              const yy = ty + dy;
              if (yy < 0 || yy >= H) continue;
              for (let dx = -rT; dx <= rT; dx++) {
                const xx = tx + dx;
                if (xx < 0 || xx >= W || dx * dx + dy * dy > (tickRad + 0.35) * (tickRad + 0.35)) continue;
                const kIdx = yy * W + xx;
                if (!isFreehand && mask[kIdx] === 0) continue;
                const prevA = accA[kIdx];
                const mixW = prevA <= 0.002 ? 1 : clamp(tDep / (prevA + tDep * 0.65), 0.25, 0.94);
                accR[kIdx] = accR[kIdx] * (1 - mixW) + filR[f] * mixW;
                accG[kIdx] = accG[kIdx] * (1 - mixW) + filG[f] * mixW;
                accB[kIdx] = accB[kIdx] * (1 - mixW) + filB[f] * mixW;
                accA[kIdx] = Math.min(1, prevA + tDep * (1 - prevA * 0.62));
              }
            }
          }
          continue;
        }

        // Dynamic filament contact radius: swells under heavy pressure to merge wet slabs,
        // narrows under light pressure / high separation for razor-sharp hairline tracks!
        const filRad = isThin
          ? Math.max(0.55, halfWidth * 0.72 * filThick[f])
          : isSmallFlat
          ? Math.max(0.85, (halfWidth / Math.max(10, numFilaments * 0.36)) * filThick[f] * 1.48)
          : Math.max(
              0.52,
              (halfWidth / Math.max(16, numFilaments * 0.52)) *
                filThick[f] *
                (0.95 + pNorm * 0.52 - sepN * 0.34)
            );
        const rCeil = Math.min(5, Math.ceil(filRad));
        const tailFade = clamp((filTail[f] - sp.progress) / 0.045, 0.25, 1);
        const heelBoost = isHeelLanding ? 1.18 : 1;
        const chalkCover = 0.68 + chalkN * 0.44;

        for (let dy = -rCeil; dy <= rCeil; dy++) {
          const yy = iy + dy;
          if (yy < 0 || yy >= H) continue;
          const row = yy * W;
          for (let dx = -rCeil; dx <= rCeil; dx++) {
            const xx = ix + dx;
            if (xx < 0 || xx >= W) continue;
            const d2 = dx * dx + dy * dy;
            if (d2 > (filRad + 0.45) * (filRad + 0.45)) continue;
            const kIdx = row + xx;
            if (!isFreehand && mask[kIdx] === 0) continue;

            const distNorm = Math.sqrt(d2) / Math.max(0.45, filRad + 0.35);
            // Sharper contact edge for fan bristles so air gaps stay razor-crisp
            const prof = Math.max(0, 1 - distNorm * distNorm * (isFan ? 0.92 : isSmallFlat ? 0.72 : 0.85));

            const tooth = sampleTooth(xx, yy);
            const localDry = dryMask ? clamp(dryN + (dryMask[kIdx] - 0.5) * 0.3, 0, 1) : dryN;
            const skipScale = isFan ? 0.92 + sepN * 0.28 : isSmallFlat ? 0.38 : 0.16;
            const skipThresh = clamp(
              (localDry * 0.62 + dryPressure * 0.42 + (1 - filLoad[f]) * 0.66) * skipScale - (isThin ? 0.24 : isFan ? 0.18 : 0.16),
              0,
              0.84
            );
            const toothDenom = isFan ? 0.16 + (1 - edgeN) * 0.12 : 0.24 + (1 - edgeN) * 0.18;
            const toothPass = texEnabled
              ? clamp((tooth + 0.18 - skipThresh) / toothDenom, 0, 1)
              : 1;
            if (toothPass <= 0.02) continue;

            const dep = clamp(
              prof * toothPass * chatterGate * filTuft[f] * tailFade * heelBoost * chalkCover * opPressure * clamp(filLoad[f] * 1.18, 0.2, 1),
              0,
              1
            );
            if (dep <= 0.01) continue;

            const prevA = accA[kIdx];
            const mixW = prevA <= 0.002 ? 1 : clamp(dep / (prevA + dep * 0.68), 0.22, 0.94);
            accR[kIdx] = accR[kIdx] * (1 - mixW) + filR[f] * mixW;
            accG[kIdx] = accG[kIdx] * (1 - mixW) + filG[f] * mixW;
            accB[kIdx] = accB[kIdx] * (1 - mixW) + filB[f] * mixW;
            accA[kIdx] = Math.min(1, prevA + dep * (1 - prevA * 0.68));
          }
        }
      }

      if (totalLen > 1 && sIdx > 2200) break;
    }
  }

  // Matte velvety gouache final pass (no glossy oil highlight — pure chalky tooth finish!)
  for (let y = 0; y < H; y++) {
    const row = y * W;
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

      // Subtle dried gouache chalk micro-texture (zero specular glare)
      if (chalkN > 0.08 && texEnabled) {
        const tooth = sampleTooth(x, y);
        const chalkLift = (tooth - 0.5) * chalkN * 10;
        r = clamp(r + chalkLift, 0, 255);
        g = clamp(g + chalkLift, 0, 255);
        b = clamp(b + chalkLift, 0, 255);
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
