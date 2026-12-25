import { ActiveSelection, BrushSettings, StrokePoint } from '../types/studio';
import { clamp, sstep, chamfer } from '../engine/gouacheEngine';
import { computeBrushPressureSample, computePressureDry, pointsHaveRealPressure } from './pressureCurve';

export interface BuiltRegionMask {
  mask: Uint8Array;
  alphaMask: Float32Array | null;
  edgeFadeAlpha?: Float32Array | null;
  edgeFadeMix?: Float32Array | null;
  noiseGradMask?: Float32Array | null;
  opMask?: Float32Array | null;
  dryMask: Float32Array | null;
  pressureMask?: Float32Array | null;
  flowX?: Float32Array | null;
  flowY?: Float32Array | null;
  acrossDist?: Float32Array | null;
  alongProg?: Float32Array | null;
  speedMask?: Float32Array | null;
  bendMask?: Float32Array | null;
  strokeLen?: number;
  lassoAngleDeg?: number | null;
  lassoArchSign?: number | null;
  lassoSpeed?: number | null;
  W: number;
  H: number;
  ox: number;
  oy: number;
  bandW: number;
  bristleW: number;
}

export function unwrapAngleDeg(prevDeg: number, nextDeg: number): number {
  let d = nextDeg - prevDeg;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return prevDeg + d;
}

export function computeFanBarrelOffsetRad(
  twistDeg: number | undefined,
  tiltX: number | undefined,
  tiltY: number | undefined,
  settings: Pick<BrushSettings, 'fanBarrelRotation' | 'fanTiltRotation' | 'fanTipAngle'>
): number {
  let rad = ((Number.isFinite(settings.fanTipAngle) ? settings.fanTipAngle : 0) * Math.PI) / 180;
  if (settings.fanBarrelRotation !== false && Number.isFinite(twistDeg)) {
    rad += ((twistDeg as number) * Math.PI) / 180;
  }
  if (settings.fanTiltRotation) {
    const tx = Number.isFinite(tiltX) ? (tiltX as number) : 0;
    const ty = Number.isFinite(tiltY) ? (tiltY as number) : 0;
    if (tx * tx + ty * ty >= 36) {
      rad += Math.atan2(ty, tx);
    }
  }
  return rad;
}

export function computeBaseBrushDiameter(docW: number, brushPct: number): number {
  return clamp((docW * brushPct) / 100, 8, 480);
}

export function computeStrokePressureMetrics(
  rawPressure: number,
  baseRadius: number,
  pressureSizePct: number,
  pressureOpacityPct: number,
  pressureDryPct: number,
  baseDryNorm: number,
  pressureSizeCurvePct = 68,
  hasRealPressure = true
): { radius: number; alpha: number; dry: number } {
  const res = computeBrushPressureSample(
    rawPressure,
    baseRadius,
    {
      pressureSize: pressureSizePct,
      pressureOpacity: pressureOpacityPct,
      pressureDry: pressureDryPct,
      dry: baseDryNorm * 100,
      pressureSizeCurve: pressureSizeCurvePct,
    },
    hasRealPressure
  );
  return { radius: res.radius, alpha: res.alpha, dry: res.dry };
}

function computeStrokeKinematics(
  points: StrokePoint[],
  segLens: number[],
  baseDiameter: number
): { speeds: Float32Array; bends: Float32Array } {
  const n = points.length;
  const speeds = new Float32Array(n).fill(0.45);
  const bends = new Float32Array(n);
  if (n < 2) return { speeds, bends };

  let hasTimestamps = true;
  for (let i = 1; i < n; i++) {
    const dt = (points[i].t ?? 0) - (points[i - 1].t ?? 0);
    if (!Number.isFinite(points[i].t) || !Number.isFinite(points[i - 1].t) || dt < 0) {
      hasTimestamps = false;
      break;
    }
  }
  const hasAnyPositiveDt =
    hasTimestamps &&
    Number.isFinite(points[n - 1].t) &&
    Number.isFinite(points[0].t) &&
    (points[n - 1].t as number) > (points[0].t as number);

  // Reference speed scaled gently with brush diameter (px/ms)
  const refPxPerMs = clamp(0.6 + baseDiameter * 0.012, 0.75, 3.2);
  let smoothSpeed = 0.45;
  let prevUx = 0;
  let prevUy = 0;
  let hasPrevDir = false;
  let smoothBend = 0;

  for (let i = 1; i < n; i++) {
    const dist = segLens[i - 1];
    if (hasAnyPositiveDt) {
      const dt = Math.max(4, (points[i].t as number) - (points[i - 1].t as number));
      const vNorm = clamp((dist / dt) / refPxPerMs, 0.04, 1);
      smoothSpeed = i === 1 ? vNorm : smoothSpeed * 0.65 + vNorm * 0.35;
      speeds[i] = smoothSpeed;
      if (i === 1) speeds[0] = smoothSpeed;
    }

    if (dist > 0.5) {
      const ux = (points[i].x - points[i - 1].x) / dist;
      const uy = (points[i].y - points[i - 1].y) / dist;
      if (hasPrevDir) {
        const cross = prevUx * uy - prevUy * ux;
        const rawBend = clamp(cross * 2.2, -1, 1);
        smoothBend = smoothBend * 0.62 + rawBend * 0.38;
      }
      prevUx = ux;
      prevUy = uy;
      hasPrevDir = true;
    } else {
      smoothBend *= 0.8;
    }
    bends[i] = smoothBend;
  }

  return { speeds, bends };
}

function rasterizePolygonScanline(
  pts: Array<{ x: number; y: number }>,
  ox: number,
  oy: number,
  W: number,
  H: number,
  mask: Uint8Array
): number {
  const n = pts.length;
  if (n < 3) return 0;
  let polyMinY = Infinity;
  let polyMaxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = pts[i].y;
    if (y < polyMinY) polyMinY = y;
    if (y > polyMaxY) polyMaxY = y;
  }
  const y0 = clamp(Math.floor(polyMinY - oy), 0, H - 1);
  const y1 = clamp(Math.ceil(polyMaxY - oy), 0, H - 1);
  let count = 0;
  const xs: number[] = [];
  for (let y = y0; y <= y1; y++) {
    const py = oy + y + 0.5;
    xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = pts[i].y;
      const yj = pts[j].y;
      if ((yi > py) !== (yj > py)) {
        const xInt = pts[i].x + ((py - yi) * (pts[j].x - pts[i].x)) / (yj - yi);
        xs.push(xInt - ox);
      }
    }
    if (xs.length < 2) continue;
    // Fast inline insertion sort (zero comparator closure allocation for typical 2–8 crossings)
    for (let i = 1; i < xs.length; i++) {
      const v = xs[i];
      let j = i - 1;
      while (j >= 0 && xs[j] > v) {
        xs[j + 1] = xs[j];
        j--;
      }
      xs[j + 1] = v;
    }
    const row = y * W;
    if (xs.length === 2) {
      const x0 = Math.max(0, Math.ceil(xs[0] - 0.5));
      const x1 = Math.min(W - 1, Math.floor(xs[1] - 0.5));
      if (x0 <= x1) {
        mask.fill(1, row + x0, row + x1 + 1);
        count += x1 - x0 + 1;
      }
    } else {
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const x0 = Math.max(0, Math.ceil(xs[k] - 0.5));
        const x1 = Math.min(W - 1, Math.floor(xs[k + 1] - 0.5));
        for (let x = x0; x <= x1; x++) {
          if (!mask[row + x]) {
            mask[row + x] = 1;
            count++;
          }
        }
      }
    }
  }
  return count;
}

function computeEdgeFadeFromPerimeter(
  mask: Uint8Array,
  edgeDist: Float32Array,
  seedFade: Float32Array,
  W: number,
  H: number,
  maxFadeR: number,
  fadePct: number
): { edgeFadeAlpha: Float32Array; edgeFadeMix: Float32Array } {
  const N = W * H;

  // 2-pass chamfer distance transform carrying nearest perimeter fade radius
  const a = 1;
  const b = 1.41421356;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    const prev = row - W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      let v = edgeDist[i];
      if (v === 0) continue;
      let sf = seedFade[i];
      if (x > 0) {
        const t = edgeDist[i - 1] + a;
        if (t < v) {
          v = t;
          sf = seedFade[i - 1];
        }
        if (y > 0) {
          const t2 = edgeDist[prev + x - 1] + b;
          if (t2 < v) {
            v = t2;
            sf = seedFade[prev + x - 1];
          }
        }
      }
      if (y > 0) {
        const t = edgeDist[prev + x] + a;
        if (t < v) {
          v = t;
          sf = seedFade[prev + x];
        }
        if (x < W - 1) {
          const t2 = edgeDist[prev + x + 1] + b;
          if (t2 < v) {
            v = t2;
            sf = seedFade[prev + x + 1];
          }
        }
      }
      edgeDist[i] = v;
      seedFade[i] = sf;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    const row = y * W;
    const next = row + W;
    for (let x = W - 1; x >= 0; x--) {
      const i = row + x;
      let v = edgeDist[i];
      if (v === 0) continue;
      let sf = seedFade[i];
      if (x < W - 1) {
        const t = edgeDist[i + 1] + a;
        if (t < v) {
          v = t;
          sf = seedFade[i + 1];
        }
        if (y < H - 1) {
          const t2 = edgeDist[next + x + 1] + b;
          if (t2 < v) {
            v = t2;
            sf = seedFade[next + x + 1];
          }
        }
      }
      if (y < H - 1) {
        const t = edgeDist[next + x] + a;
        if (t < v) {
          v = t;
          sf = seedFade[next + x];
        }
        if (x > 0) {
          const t2 = edgeDist[next + x - 1] + b;
          if (t2 < v) {
            v = t2;
            sf = seedFade[next + x - 1];
          }
        }
      }
      edgeDist[i] = v;
      seedFade[i] = sf;
    }
  }

  // Soften medial-axis Voronoi transitions between firm and light perimeter segments
  const bandLimit = maxFadeR * 1.25;
  const smoothFade = new Float32Array(seedFade);
  for (let y = 1; y < H - 1; y++) {
    const row = y * W;
    for (let x = 1; x < W - 1; x++) {
      const i = row + x;
      if (edgeDist[i] > bandLimit || edgeDist[i] === 0) continue;
      smoothFade[i] =
        (seedFade[i] * 2 +
          seedFade[i - 1] +
          seedFade[i + 1] +
          seedFade[i - W] +
          seedFade[i + W] +
          seedFade[i - W - 1] +
          seedFade[i - W + 1] +
          seedFade[i + W - 1] +
          seedFade[i + W + 1]) *
        0.1;
    }
  }

  const fadeStrength = clamp(0.45 + fadePct * 0.55, 0.25, 1.0);
  const edgeFadeAlpha = new Float32Array(N);
  const edgeFadeMix = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const localFadeR = smoothFade[i];
    if (localFadeR <= 0.6) continue;
    const d = edgeDist[i];
    if (d > bandLimit) continue;
    const s = mask[i] ? d : -d;
    const baseMix = clamp((localFadeR - 0.6) / 6.0, 0, 1) * fadeStrength;
    const tailEnd = localFadeR * 0.74;
    if (s >= tailEnd) continue;
    const coreStart = localFadeR * 0.42;
    if (s > coreStart) {
      edgeFadeMix[i] = baseMix * sstep(tailEnd, coreStart, s);
      edgeFadeAlpha[i] = 1;
    } else {
      edgeFadeMix[i] = baseMix;
      const rawA = sstep(-localFadeR * 0.85, coreStart, s);
      edgeFadeAlpha[i] = Math.pow(rawA, 1.1);
    }
  }

  return { edgeFadeAlpha, edgeFadeMix };
}

function buildLassoEdgeFadeFields(
  pts: Array<{ x: number; y: number; pressure?: number }>,
  mask: Uint8Array,
  ox: number,
  oy: number,
  W: number,
  H: number,
  maxFadeR: number,
  fadePct = 1
): { edgeFadeAlpha: Float32Array; edgeFadeMix: Float32Array } | null {
  const n = pts.length;
  if (n < 3 || maxFadeR < 1.5 || fadePct <= 0.005) return null;

  const triggerCeiling = 0.78 + fadePct * 0.18;
  let hasLowPressure = false;
  let smoothP = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const raw = pts[i].pressure;
    const p = clamp(typeof raw === 'number' && Number.isFinite(raw) ? raw : 1, 0.004, 1);
    smoothP[i] = p;
    if (p < triggerCeiling - 0.03) hasLowPressure = true;
  }
  if (!hasLowPressure) return null;

  // Distance-weighted cyclic arc-smoothing along closed lasso contour:
  // densely sampled stylus points smooth out micro-jitter while distant vertices retain crisp pressure contrast
  const distPrev = new Float32Array(n);
  const distNext = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const ip = (i - 1 + n) % n;
    const inx = (i + 1) % n;
    distPrev[i] = Math.hypot(pts[i].x - pts[ip].x, pts[i].y - pts[ip].y);
    distNext[i] = Math.hypot(pts[inx].x - pts[i].x, pts[inx].y - pts[i].y);
  }
  let tmpP = new Float32Array(n);
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < n; i++) {
      const wp = 0.35 * Math.exp(-distPrev[i] / 18);
      const wn = 0.35 * Math.exp(-distNext[i] / 18);
      const wc = 1 - wp - wn;
      const prev = smoothP[(i - 1 + n) % n];
      const cur = smoothP[i];
      const next = smoothP[(i + 1) % n];
      tmpP[i] = prev * wp + cur * wc + next * wn;
    }
    const swap = smoothP;
    smoothP = tmpP;
    tmpP = swap;
  }

  const vFadeR = new Float32Array(n);
  let maxLocalR = 0;
  const pressurePower = 1.25 - fadePct * 0.25;
  for (let i = 0; i < n; i++) {
    const fadeFrac = Math.pow(
      clamp((triggerCeiling - smoothP[i]) / Math.max(0.15, triggerCeiling - 0.04), 0, 1),
      pressurePower
    );
    const fr = fadeFrac * maxFadeR;
    vFadeR[i] = fr;
    if (fr > maxLocalR) maxLocalR = fr;
  }
  if (maxLocalR < 1.2) return null;

  const N = W * H;
  const INF = 1e9;
  const edgeDist = new Float32Array(N).fill(INF);
  const seedFade = new Float32Array(N);

  // Seed closed polygon perimeter with interpolated pressure-derived fade radii
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const ax = pts[i].x - ox;
    const ay = pts[i].y - oy;
    const bx = pts[j].x - ox;
    const by = pts[j].y - oy;
    const fa = vFadeR[i];
    const fb = vFadeR[j];
    const dist = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(dist * 1.5));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = clamp(Math.round(ax + (bx - ax) * t), 0, W - 1);
      const py = clamp(Math.round(ay + (by - ay) * t), 0, H - 1);
      const idx = py * W + px;
      edgeDist[idx] = 0;
      seedFade[idx] = fa + (fb - fa) * t;
    }
  }

  return computeEdgeFadeFromPerimeter(mask, edgeDist, seedFade, W, H, maxFadeR, fadePct);
}

/**
 * Generates organic directional + perimeter-varied pressure-style edge fade
 * for raster Photoshop selection bitmaps where per-vertex stylus pressure is unavailable.
 */
export function buildPsLassoEdgeFade(
  mask: Uint8Array,
  W: number,
  H: number,
  maxFadeR: number,
  fadePct = 0.5
): { edgeFadeAlpha: Float32Array; edgeFadeMix: Float32Array } | null {
  if (W < 3 || H < 3 || maxFadeR < 1.5 || fadePct <= 0.005) return null;

  let count = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      if (!mask[row + x]) continue;
      count++;
      sx += x;
      sy += y;
      sxx += x * x;
      syy += y * y;
      sxy += x * y;
    }
  }
  if (count < 4) return null;

  const cx = sx / count;
  const cy = sy / count;
  const cxx = sxx / count - cx * cx;
  const cyy = syy / count - cy * cy;
  const cxy = sxy / count - cx * cy;
  const phi = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);

  let uMin = Infinity;
  let uMax = -Infinity;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      if (!mask[row + x]) continue;
      const u = (x - cx) * cosP + (y - cy) * sinP;
      if (u < uMin) uMin = u;
      if (u > uMax) uMax = u;
    }
  }
  const halfMajor = Math.max(8, (uMax - uMin) * 0.5);
  const phaseSeed = ((Math.round(cx) * 73856093) ^ (Math.round(cy) * 19349663)) * 1e-6;

  const triggerCeiling = 0.78 + fadePct * 0.18;
  const pressurePower = 1.25 - fadePct * 0.25;
  const N = W * H;
  const INF = 1e9;
  const edgeDist = new Float32Array(N).fill(INF);
  const seedFade = new Float32Array(N);
  let maxLocalR = 0;

  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const idx = row + x;
      if (!mask[idx]) continue;
      const isEdge =
        x === 0 ||
        x === W - 1 ||
        y === 0 ||
        y === H - 1 ||
        !mask[idx - 1] ||
        !mask[idx + 1] ||
        !mask[idx - W] ||
        !mask[idx + W];
      if (!isEdge) continue;

      edgeDist[idx] = 0;
      const alongNorm = clamp(((x - cx) * cosP + (y - cy) * sinP) / halfMajor, -1, 1);
      const ang = Math.atan2(y - cy, x - cx);
      const harmonic =
        0.5 +
        0.34 * Math.sin(ang * 2 + phaseSeed) +
        0.16 * Math.cos(ang * 3 - phaseSeed * 0.7);
      const dirProfile = 0.5 + 0.5 * alongNorm;
      const simPressure = clamp(
        0.18 + 0.72 * (dirProfile * 0.45 + harmonic * 0.55) - fadePct * 0.16,
        0.02,
        1
      );
      const fadeFrac = Math.pow(
        clamp((triggerCeiling - simPressure) / Math.max(0.15, triggerCeiling - 0.04), 0, 1),
        pressurePower
      );
      const localR = fadeFrac * maxFadeR;
      seedFade[idx] = localR;
      if (localR > maxLocalR) maxLocalR = localR;
    }
  }

  if (maxLocalR < 1.2) return null;
  return computeEdgeFadeFromPerimeter(mask, edgeDist, seedFade, W, H, maxFadeR, fadePct);
}

function buildLassoCreatedToClosedGrad(
  pts: Array<{ x: number; y: number }>,
  mask: Uint8Array,
  ox: number,
  oy: number,
  W: number,
  H: number
): Float32Array | null {
  const n = pts.length;
  if (n < 3) return null;

  let openLen = 0;
  for (let i = 0; i < n - 1; i++) {
    openLen += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
  }
  const closingLen = Math.hypot(pts[0].x - pts[n - 1].x, pts[0].y - pts[n - 1].y);
  if (closingLen < Math.max(6, openLen * 0.035)) {
    return null;
  }

  const N = W * H;
  const createdSeed = new Uint8Array(N);
  const closedSeed = new Uint8Array(N);

  for (let i = 0; i < n - 1; i++) {
    const ax = pts[i].x - ox;
    const ay = pts[i].y - oy;
    const bx = pts[i + 1].x - ox;
    const by = pts[i + 1].y - oy;
    const dist = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(dist * 1.5));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const px = clamp(Math.round(ax + (bx - ax) * t), 0, W - 1);
      const py = clamp(Math.round(ay + (by - ay) * t), 0, H - 1);
      createdSeed[py * W + px] = 1;
    }
  }

  const cax = pts[n - 1].x - ox;
  const cay = pts[n - 1].y - oy;
  const cbx = pts[0].x - ox;
  const cby = pts[0].y - oy;
  const cSteps = Math.max(2, Math.ceil(closingLen * 1.5));
  for (let s = 0; s <= cSteps; s++) {
    const t = s / cSteps;
    const px = clamp(Math.round(cax + (cbx - cax) * t), 0, W - 1);
    const py = clamp(Math.round(cay + (cby - cay) * t), 0, H - 1);
    const idx = py * W + px;
    closedSeed[idx] = 1;
    if (t > 0.03 && t < 0.97) {
      createdSeed[idx] = 0;
    }
  }

  const dCreated = chamfer(createdSeed, W, H, 1);
  const dClosed = chamfer(closedSeed, W, H, 1);
  const grad = new Float32Array(N);

  for (let i = 0; i < N; i++) {
    grad[i] = dClosed[i] / (dCreated[i] + dClosed[i] + 0.35);
  }
  return grad;
}

export function buildSelectionMask(
  sel: ActiveSelection,
  docW: number,
  docH: number,
  settings: BrushSettings
): BuiltRegionMask | null {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;

  if (sel.type === 'lasso') {
    if (sel.points.length < 3) return null;
    for (let i = 0; i < sel.points.length; i++) {
      const pt = sel.points[i];
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
  } else {
    if (sel.w < 2 || sel.h < 2) return null;
    minX = sel.x;
    minY = sel.y;
    maxX = sel.x + sel.w;
    maxY = sel.y + sel.h;
  }

  minX = clamp(Math.floor(minX), 0, docW);
  minY = clamp(Math.floor(minY), 0, docH);
  maxX = clamp(Math.ceil(maxX), 0, docW);
  maxY = clamp(Math.ceil(maxY), 0, docH);

  const bw = maxX - minX,
    bh = maxY - minY;
  if (bw < 2 || bh < 2) return null;

  const edge = settings.edge / 100;
  const bandW = clamp((docW * settings.brush) / 100, 10, Math.max(10, Math.min(bw, bh)));
  const bristleW = clamp(bandW / 11, 2, 14);

  const isNoiseMode =
    !settings.eraserMode && !settings.proMode && !settings.washMode && settings.pureNoise;
  const isHatchMode =
    !settings.eraserMode && !settings.proMode && !settings.washMode && !settings.pureNoise && settings.hatchingCharcoal;
  const isMixerMode =
    !settings.eraserMode &&
    !settings.proMode &&
    !settings.washMode &&
    !settings.pureNoise &&
    !settings.hatchingCharcoal &&
    settings.mixerLasso;
  const isNoiseOrHatch = isNoiseMode || isHatchMode || isMixerMode;
  const fadePct = clamp((settings.lassoEdgeFade ?? 0) / 100, 0, 1);
  const fadeDistPx = clamp(settings.lassoEdgeFadeDist ?? 80, 5, 220);
  const maxFadeR =
    (sel.type === 'lasso' || isNoiseOrHatch) && fadePct > 0.005
      ? fadeDistPx
      : 0;

  const mixerSpreadPx = isMixerMode
    ? Math.ceil(clamp(settings.mixerSpread ?? 58, 0, 100) * 0.72 + 24)
    : 0;
  const isHeavyGouachePro =
    !settings.eraserMode &&
    !settings.proMode &&
    !settings.pureNoise &&
    !settings.hatchingCharcoal &&
    settings.gouachePro &&
    settings.gouacheProStyle === 'heavyStroke';
  const heavyStrokePad = isHeavyGouachePro
    ? Math.ceil(clamp(Math.max(bw, bh) * 0.16, 22, 96))
    : 0;
  const isAnySmudge =
    !settings.eraserMode &&
    Boolean(settings.smudgeMode || settings.oilSmudge || settings.wetSmudge);
  const smudgeEdgePad = isAnySmudge ? Math.ceil(Math.max(24, bandW * (0.42 + 0.36 * edge))) : 0;
  const jitNorm = clamp((settings.edgeJitter ?? 0) / 100, 0, 1);
  const jitterPad = jitNorm > 0.004
    ? Math.ceil(jitNorm * (14 + Math.min(38, bandW * 0.45)) * 1.45 + 6)
    : 0;
  const P = isNoiseMode
    ? Math.ceil(6 + jitterPad + settings.wobble * 1.1 + settings.blur * 0.85 + settings.smooth + maxFadeR * 1.02)
    : isMixerMode
    ? Math.ceil(mixerSpreadPx + jitterPad + settings.wobble * 1.1 + settings.blur * 0.85 + settings.smooth + maxFadeR * 1.02)
    : isHatchMode
    ? Math.ceil(
        Math.ceil(clamp(settings.hatchExtend ?? 52, 0, 100) * 0.8 + 8) +
          jitterPad +
          settings.wobble * 1.2 +
          settings.blur * 0.85 +
          settings.smooth +
          maxFadeR * 1.02
      )
    : Math.ceil(
        Math.max(bandW * 0.56 * Math.max(edge, 0.18), 10) +
          10 +
          heavyStrokePad +
          smudgeEdgePad +
          jitterPad +
          settings.wobble * 1.3 +
          settings.blur * 0.95 +
          settings.smooth +
          maxFadeR * 1.01
      );

  const ox = Math.max(0, minX - P);
  const oy = Math.max(0, minY - P);
  const x1 = Math.min(docW, maxX + P);
  const y1 = Math.min(docH, maxY + P);
  const W = x1 - ox;
  const H = y1 - oy;
  if (W <= 0 || H <= 0) return null;

  const N = W * H;
  const mask = new Uint8Array(N);
  let count = 0;

  if (sel.type === 'lasso') {
    count = rasterizePolygonScanline(sel.points, ox, oy, W, H, mask);
  } else if (sel.type === 'rect') {
    const rx0 = clamp(Math.floor(sel.x - ox + 0.5), 0, W);
    const ry0 = clamp(Math.floor(sel.y - oy + 0.5), 0, H);
    const rx1 = clamp(Math.ceil(sel.x + sel.w - ox - 0.5), rx0, W);
    const ry1 = clamp(Math.ceil(sel.y + sel.h - oy - 0.5), ry0, H);
    for (let y = ry0; y < ry1; y++) {
      const row = y * W;
      mask.fill(1, row + rx0, row + rx1);
      count += rx1 - rx0;
    }
  } else {
    const cx = sel.x - ox + sel.w * 0.5;
    const cy = sel.y - oy + sel.h * 0.5;
    const rx = Math.max(0.5, sel.w * 0.5);
    const ry = Math.max(0.5, sel.h * 0.5);
    const invRx2 = 1 / (rx * rx);
    const invRy = 1 / ry;
    const ey0 = clamp(Math.floor(cy - ry), 0, H - 1);
    const ey1 = clamp(Math.ceil(cy + ry), 0, H - 1);
    for (let y = ey0; y <= ey1; y++) {
      const dyNorm = (y + 0.5 - cy) * invRy;
      const dy2 = dyNorm * dyNorm;
      if (dy2 > 1) continue;
      const spanX = Math.sqrt((1 - dy2) / invRx2);
      const ex0 = Math.max(0, Math.ceil(cx - spanX - 0.5));
      const ex1 = Math.min(W - 1, Math.floor(cx + spanX - 0.5));
      if (ex1 >= ex0) {
        const row = y * W;
        mask.fill(1, row + ex0, row + ex1 + 1);
        count += ex1 - ex0 + 1;
      }
    }
  }
  if (count === 0) return null;

  let edgeFadeAlpha: Float32Array | null = null;
  let edgeFadeMix: Float32Array | null = null;
  if (maxFadeR >= 1.5 && fadePct > 0.005) {
    if (sel.type === 'lasso') {
      const fadeFields = buildLassoEdgeFadeFields(sel.points, mask, ox, oy, W, H, maxFadeR, fadePct);
      if (fadeFields) {
        edgeFadeAlpha = fadeFields.edgeFadeAlpha;
        edgeFadeMix = fadeFields.edgeFadeMix;
      } else if (isNoiseOrHatch) {
        const fallbackFade = buildPsLassoEdgeFade(mask, W, H, maxFadeR, fadePct);
        if (fallbackFade) {
          edgeFadeAlpha = fallbackFade.edgeFadeAlpha;
          edgeFadeMix = fallbackFade.edgeFadeMix;
        }
      }
    } else if (isNoiseOrHatch) {
      const marqueeFade = buildPsLassoEdgeFade(mask, W, H, maxFadeR, fadePct);
      if (marqueeFade) {
        edgeFadeAlpha = marqueeFade.edgeFadeAlpha;
        edgeFadeMix = marqueeFade.edgeFadeMix;
      }
    }
  }

  let noiseGradMask: Float32Array | null = null;
  if (
    sel.type === 'lasso' &&
    (settings.pureNoise || settings.mixerLasso) &&
    !settings.proMode &&
    !settings.washMode
  ) {
    noiseGradMask = buildLassoCreatedToClosedGrad(sel.points, mask, ox, oy, W, H);
  }

  let dryMask: Float32Array | null = null;
  let opMask: Float32Array | null = null;
  const needLassoDry =
    sel.type === 'lasso' &&
    sel.points.length >= 3 &&
    (settings.pressureDry ?? 0) > 1 &&
    pointsHaveRealPressure(sel.points);
  const needLassoOp =
    sel.type === 'lasso' &&
    sel.points.length >= 3 &&
    (settings.pressureOpacity ?? 0) > 1 &&
    pointsHaveRealPressure(sel.points);

  if (needLassoDry || needLassoOp) {
    const baseDryNorm = clamp((settings.dry ?? 50) / 100, 0, 1);
    const pOpAmt = clamp((settings.pressureOpacity ?? 0) / 100, 0, 1);
    const pts = sel.points;
    const maxSamples = 36;
    const step = Math.max(1, Math.floor(pts.length / maxSamples));
    const sxArr: number[] = [];
    const syArr: number[] = [];
    const sdArr: number[] = [];
    const soArr: number[] = [];
    for (let i = 0; i < pts.length; i += step) {
      const pt = pts[i];
      const pr = clamp(Number.isFinite(pt.pressure) ? (pt.pressure as number) : 0.46, 0.004, 1);
      sxArr.push(pt.x - ox);
      syArr.push(pt.y - oy);
      if (needLassoDry) {
        sdArr.push(computePressureDry(pr, baseDryNorm, settings.pressureDry, true));
      }
      if (needLassoOp) {
        soArr.push(clamp(1 - pOpAmt * (1 - Math.pow(pr, 0.72)), 0.12, 1));
      }
    }
    const GW = 17;
    const GH = 17;
    const gridDry = needLassoDry ? new Float32Array(GW * GH) : null;
    const gridOp = needLassoOp ? new Float32Array(GW * GH) : null;
    const invWm1 = 1 / Math.max(1, W - 1);
    const invHm1 = 1 / Math.max(1, H - 1);
    const eps = Math.max(64, (W * W + H * H) * 0.0035);
    for (let gy = 0; gy < GH; gy++) {
      const py = (gy / (GH - 1)) * (H - 1);
      for (let gx = 0; gx < GW; gx++) {
        const px = (gx / (GW - 1)) * (W - 1);
        let wSum = 0;
        let dSum = 0;
        let oSum = 0;
        for (let k = 0; k < sxArr.length; k++) {
          const dx = px - sxArr[k];
          const dy = py - syArr[k];
          const w = 1 / (dx * dx + dy * dy + eps);
          wSum += w;
          if (gridDry) dSum += w * sdArr[k];
          if (gridOp) oSum += w * soArr[k];
        }
        const gIdx = gy * GW + gx;
        if (gridDry) gridDry[gIdx] = wSum > 0 ? dSum / wSum : baseDryNorm;
        if (gridOp) gridOp[gIdx] = wSum > 0 ? oSum / wSum : 1;
      }
    }
    if (gridDry) dryMask = new Float32Array(N).fill(baseDryNorm);
    if (gridOp) opMask = new Float32Array(N).fill(1);
    for (let y = 0; y < H; y++) {
      const fy = y * invHm1 * (GH - 1);
      const y0 = Math.min(GH - 2, fy | 0);
      const ty = fy - y0;
      const r0 = y0 * GW;
      const r1 = r0 + GW;
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const idx = row + x;
        if (!mask[idx]) continue;
        const fx = x * invWm1 * (GW - 1);
        const x0 = Math.min(GW - 2, fx | 0);
        const tx = fx - x0;
        if (dryMask && gridDry) {
          const a = gridDry[r0 + x0] + (gridDry[r0 + x0 + 1] - gridDry[r0 + x0]) * tx;
          const b = gridDry[r1 + x0] + (gridDry[r1 + x0 + 1] - gridDry[r1 + x0]) * tx;
          dryMask[idx] = clamp(a + (b - a) * ty, 0, 1);
        }
        if (opMask && gridOp) {
          const a = gridOp[r0 + x0] + (gridOp[r0 + x0 + 1] - gridOp[r0 + x0]) * tx;
          const b = gridOp[r1 + x0] + (gridOp[r1 + x0 + 1] - gridOp[r1 + x0]) * tx;
          opMask[idx] = clamp(a + (b - a) * ty, 0.12, 1);
        }
      }
    }
  }

  let lassoAngleDeg: number | null = null;
  let lassoArchSign: number | null = null;
  let lassoSpeed: number | null = null;
  if (sel.type === 'lasso' && sel.points.length >= 2) {
    const pts = sel.points;
    const p0 = pts[0];

    // Measure cumulative arc length along the user's actual drawn loop
    const nPts = pts.length;
    const cumLen = new Float32Array(nPts);
    let totalLen = 0;
    let farIdx = 0;
    let maxDistSq = -1;
    for (let i = 1; i < nPts; i++) {
      const sdx = pts[i].x - pts[i - 1].x;
      const sdy = pts[i].y - pts[i - 1].y;
      totalLen += Math.hypot(sdx, sdy);
      cumLen[i] = totalLen;
      const dx0 = pts[i].x - p0.x;
      const dy0 = pts[i].y - p0.y;
      const dSq = dx0 * dx0 + dy0 * dy0;
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        farIdx = i;
      }
    }

    const tStart = pts[0].t;
    const tEnd = pts[nPts - 1].t;
    if (typeof tStart === 'number' && typeof tEnd === 'number' && tEnd > tStart + 12 && totalLen > 4) {
      const pxPerMs = totalLen / (tEnd - tStart);
      // 0.16 px/ms = calm deliberate draw (0.0); 2.2 px/ms = fast whip drag (1.0)
      lassoSpeed = clamp((pxPerMs - 0.16) / 2.04, 0, 1);
    }

    if (totalLen > 8 && maxDistSq > 16) {
      // Follow the user's outward drag sweep (first 46% of perimeter) with early-drag priority
      // so CW/CCW loops AND loops started near the middle never flip randomly by 180°.
      const sweepEnd = Math.max(4, totalLen * 0.46);
      let vx = 0;
      let vy = 0;
      for (let i = 1; i < nPts; i++) {
        const prevS = cumLen[i - 1];
        if (prevS >= sweepEnd) break;
        const currS = Math.min(cumLen[i], sweepEnd);
        const segLen = cumLen[i] - prevS;
        if (segLen <= 1e-4) continue;
        const frac = (currS - prevS) / segLen;
        const midS = (prevS + currS) * 0.5;
        const w = 1.0 - 0.72 * clamp(midS / sweepEnd, 0, 1);
        vx += (pts[i].x - pts[i - 1].x) * frac * w;
        vy += (pts[i].y - pts[i - 1].y) * frac * w;
      }

      if (vx * vx + vy * vy > 4) {
        lassoAngleDeg = (Math.atan2(vy, vx) * 180) / Math.PI;
      } else if (farIdx > 0) {
        lassoAngleDeg = (Math.atan2(pts[farIdx].y - p0.y, pts[farIdx].x - p0.x) * 180) / Math.PI;
      }

      // Forward-half lateral curve sign for gentle/pronounced arch consistency
      if (farIdx > 1) {
        const dx = pts[farIdx].x - p0.x;
        const dy = pts[farIdx].y - p0.y;
        const len = Math.sqrt(maxDistSq);
        const nx = -dy / len;
        const ny = dx / len;
        let offSum = 0;
        let offCnt = 0;
        for (let i = 1; i < farIdx; i++) {
          const px = pts[i].x - p0.x;
          const py = pts[i].y - p0.y;
          const along = (px * dx + py * dy) / maxDistSq;
          if (along > 0.18 && along < 0.82) {
            offSum += px * nx + py * ny;
            offCnt++;
          }
        }
        if (offCnt > 0 && Math.abs(offSum / offCnt) > 2.5) {
          lassoArchSign = offSum > 0 ? 1 : -1;
        }
      }
    }
  }

  return {
    mask,
    alphaMask: null,
    edgeFadeAlpha,
    edgeFadeMix,
    noiseGradMask,
    opMask,
    dryMask,
    lassoAngleDeg,
    lassoArchSign,
    lassoSpeed,
    W,
    H,
    ox,
    oy,
    bandW,
    bristleW,
  };
}

interface StrokeTiltField {
  anyTilted: boolean;
  maxAmt: number;
  strengthN: number;
  ptAmt: Float32Array | null;
  ptAz: Float32Array | null;
}

function computePointTiltRaw(pt: StrokePoint): { flatness: number; az: number } {
  const tx = typeof pt.tiltX === 'number' && Number.isFinite(pt.tiltX) ? pt.tiltX : 0;
  const ty = typeof pt.tiltY === 'number' && Number.isFinite(pt.tiltY) ? pt.tiltY : 0;
  const hasAlt = typeof pt.altitudeAngle === 'number' && Number.isFinite(pt.altitudeAngle);
  if (!hasAlt && Math.abs(tx) < 0.01 && Math.abs(ty) < 0.01) {
    return { flatness: 0, az: 0 };
  }
  const alt = hasAlt
    ? clamp(pt.altitudeAngle as number, 0, Math.PI * 0.5)
    : Math.atan2(
        1,
        Math.hypot(
          Math.tan(clamp(tx, -89, 89) * (Math.PI / 180)),
          Math.tan(clamp(ty, -89, 89) * (Math.PI / 180))
        )
      );
  const flatness = clamp((Math.PI * 0.5 - alt - 0.14) / (Math.PI * 0.36), 0, 1);
  const az =
    typeof pt.azimuthAngle === 'number' && Number.isFinite(pt.azimuthAngle)
      ? ((pt.azimuthAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
      : Math.atan2(ty, tx);
  return { flatness, az };
}

function computeStrokeTiltField(points: StrokePoint[], settings: BrushSettings): StrokeTiltField {
  if (settings.pencilTiltBrushEdges === false) {
    return { anyTilted: false, maxAmt: 0, strengthN: 0, ptAmt: null, ptAz: null };
  }
  const strengthN = clamp((settings.pencilTiltStrength ?? 75) / 100, 0, 1);
  if (strengthN <= 0.005 || points.length === 0) {
    return { anyTilted: false, maxAmt: 0, strengthN: 0, ptAmt: null, ptAz: null };
  }
  let maxFlat = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const r = computePointTiltRaw(points[i]);
    if (r.flatness > maxFlat) maxFlat = r.flatness;
  }
  if (maxFlat <= 0.04) {
    return { anyTilted: false, maxAmt: 0, strengthN, ptAmt: null, ptAz: null };
  }
  const ptAmt = new Float32Array(n);
  const ptAz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = computePointTiltRaw(points[i]);
    ptAmt[i] = r.flatness > 0.04 ? r.flatness * strengthN : 0;
    ptAz[i] = r.az;
  }
  return { anyTilted: true, maxAmt: maxFlat * strengthN, strengthN, ptAmt, ptAz };
}

function lerpAzimuthRad(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function buildBrushStrokeMask(
  points: StrokePoint[],
  docW: number,
  docH: number,
  settings: BrushSettings,
  includeFlow = false
): BuiltRegionMask | null {
  if (points.length === 0) return null;

  const baseDiameter = computeBaseBrushDiameter(docW, settings.brush);
  const baseRadius = Math.max(4, baseDiameter * 0.5);
  const pDryAmt = settings.pressureDry / 100;
  const baseDry = settings.dry / 100;

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
    if (i > 0) {
      const dx = pt.x - points[i - 1].x;
      const dy = pt.y - points[i - 1].y;
      const len = Math.sqrt(dx * dx + dy * dy);
      segLens.push(len);
      totalLen += len;
    }
  }

  const edge = settings.edge / 100;
  const bandW = clamp(baseDiameter, 10, 260);
  const bristleW = clamp(bandW / 11, 2, 14);
  const isNoiseOrHatch =
    !settings.eraserMode &&
    !settings.proMode &&
    !settings.washMode &&
    (settings.pureNoise || settings.hatchingCharcoal || settings.mixerLasso);
  const fadePct = isNoiseOrHatch ? clamp((settings.lassoEdgeFade ?? 0) / 100, 0, 1) : 0;
  const fadeDistPx = clamp(settings.lassoEdgeFadeDist ?? 80, 5, 220);
  const maxFadeR = fadePct > 0.005 ? fadeDistPx : 0;
  const noisePad =
    settings.pureNoise && !settings.proMode && !settings.washMode && !settings.pureNoiseInward
      ? Math.ceil(clamp(settings.pureNoiseSpread ?? 48, 0, 100) * 0.28 + 14)
      : 0;
  const hatchPad =
    settings.hatchingCharcoal && !settings.proMode && !settings.washMode
      ? Math.ceil(clamp(settings.hatchExtend ?? 52, 0, 100) * 0.8 + 12)
      : 0;
  const mixerPad =
    !settings.eraserMode && !settings.proMode && !settings.washMode && !settings.pureNoise && !settings.hatchingCharcoal && settings.mixerLasso
      ? Math.ceil(clamp(settings.mixerSpread ?? 58, 0, 100) * 0.68 + 18)
      : 0;
  const isAnySmudge =
    !settings.eraserMode &&
    Boolean(settings.smudgeMode || settings.oilSmudge || settings.wetSmudge);
  const smudgePad = isAnySmudge ? Math.ceil(Math.max(26, bandW * (0.46 + 0.38 * edge))) : 0;
  const jitNorm = clamp((settings.edgeJitter ?? 0) / 100, 0, 1);
  const jitterPad = jitNorm > 0.004
    ? Math.ceil(jitNorm * (14 + Math.min(38, bandW * 0.45)) * 1.45 + 6)
    : 0;
  const isSpecializedBrush = Boolean(settings.oilMix || settings.washMode || settings.gouachePro);
  const tiltInfo = computeStrokeTiltField(points, settings);
  const tiltPad = tiltInfo.anyTilted ? Math.ceil(baseRadius * tiltInfo.maxAmt * 1.15 + 6) : 0;
  const P = Math.ceil(
    baseRadius +
      (isSpecializedBrush
        ? Math.max(10, noisePad, hatchPad, mixerPad)
        : Math.max(bandW * 0.56 * Math.max(edge, 0.16), 8, noisePad, hatchPad, mixerPad)) +
      8 +
      smudgePad +
      jitterPad +
      tiltPad +
      settings.wobble * 1.3 +
      settings.blur * 0.95 +
      maxFadeR * 0.85
  );

  const ox = Math.max(0, Math.floor(minX - P));
  const oy = Math.max(0, Math.floor(minY - P));
  const x1 = Math.min(docW, Math.ceil(maxX + P));
  const y1 = Math.min(docH, Math.ceil(maxY + P));
  const W = x1 - ox;
  const H = y1 - oy;
  if (W <= 0 || H <= 0) return null;

  const N = W * H;
  const alphaMask = new Float32Array(N);
  const strokeHasPressure = pointsHaveRealPressure(points);
  const hasPressureDry = (pDryAmt > 0.01 && strokeHasPressure) || tiltInfo.anyTilted;
  const hasPressureOp = settings.pressureOpacity > 0.5 && strokeHasPressure;
  const dryMask = hasPressureDry ? new Float32Array(N).fill(baseDry) : null;
  const bestDryDist2 = hasPressureDry ? new Float32Array(N).fill(1e12) : null;
  const bestDryProg = hasPressureDry ? new Float32Array(N).fill(-1) : null;
  const opMask = hasPressureOp ? new Float32Array(N).fill(1) : null;
  const bestOpDist2 = hasPressureOp ? new Float32Array(N).fill(1e12) : null;
  const bestOpProg = hasPressureOp ? new Float32Array(N).fill(-1) : null;
  const flowX = includeFlow ? new Float32Array(N) : null;
  const flowY = includeFlow ? new Float32Array(N) : null;
  const acrossDist = includeFlow ? new Float32Array(N) : null;
  const alongProg = includeFlow ? new Float32Array(N) : null;
  const speedMask = includeFlow ? new Float32Array(N).fill(0.45) : null;
  const bestDist2 = includeFlow ? new Float32Array(N).fill(1e12) : null;
  const { speeds } = includeFlow ? computeStrokeKinematics(points, segLens, baseDiameter) : { speeds: null };

  if (points.length === 1) {
    const p = clamp(Number.isFinite(points[0].pressure) ? points[0].pressure : 0.75, 0.004, 1);
    const { radius: r, alpha: targetAlpha, dry: targetDry } = computeStrokePressureMetrics(
      p,
      baseRadius,
      settings.pressureSize,
      settings.pressureOpacity,
      settings.pressureDry,
      baseDry,
      settings.pressureSizeCurve,
      strokeHasPressure
    );
    const lx = points[0].x - ox;
    const ly = points[0].y - oy;
    const t0Amt = tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[0] : 0;
    const t0Az = tiltInfo.anyTilted && tiltInfo.ptAz ? tiltInfo.ptAz[0] : 0;
    const t0ScaleBroad = 1 + t0Amt * 1.02;
    const t0ScaleThin = Math.max(0.58, 1 - t0Amt * 0.26);
    const t0Cos = Math.cos(t0Az);
    const t0Sin = Math.sin(t0Az);
    const rMax = r * t0ScaleBroad;
    const rPad = rMax + 1.5;
    const rPad2 = rPad * rPad;
    const aaHalf = Math.min(0.75, Math.max(0.35, r * 0.45));
    const rInner = Math.max(0, r - aaHalf);
    const rInner2 = rInner * rInner;
    const rOuter = r + aaHalf;
    const invAaSpan = 1 / Math.max(0.5, aaHalf * 2);
    const sx0 = Math.max(0, Math.floor(lx - rPad));
    const sx1 = Math.min(W - 1, Math.ceil(lx + rPad));
    const sy0 = Math.max(0, Math.floor(ly - rPad));
    const sy1 = Math.min(H - 1, Math.ceil(ly + rPad));
    const invR = 1 / Math.max(1, rMax);

    for (let y = sy0; y <= sy1; y++) {
      const dy = y - ly;
      const dy2 = dy * dy;
      const row = y * W;
      for (let x = sx0; x <= sx1; x++) {
        const dx = x - lx;
        let d2: number;
        let effHeelDry = targetDry;
        if (t0Amt > 0.01) {
          const du = (dx * t0Cos + dy * t0Sin) / t0ScaleThin;
          const dv = (-dx * t0Sin + dy * t0Cos) / t0ScaleBroad;
          d2 = du * du + dv * dv;
          const heelFactor = clamp(Math.abs(dv) / Math.max(1, r), 0, 1);
          effHeelDry = clamp(targetDry + t0Amt * (0.08 + heelFactor * 0.24), 0, 1);
        } else {
          d2 = dx * dx + dy2;
        }
        if (d2 > rPad2) continue;
        const cov = d2 <= rInner2 ? 1 : clamp((rOuter - Math.sqrt(d2)) * invAaSpan, 0, 1);
        const idx = row + x;
        if (cov > alphaMask[idx]) alphaMask[idx] = cov;
        if (opMask && bestOpDist2 && cov > 0.03 && d2 <= bestOpDist2[idx]) {
          bestOpDist2[idx] = d2;
          opMask[idx] = targetAlpha;
        }
        if (flowX && flowY && cov > 0.03) {
          flowX[idx] = 1;
          flowY[idx] = 0;
        }
        if (alongProg && bestDist2) {
          bestDist2[idx] = d2;
          alongProg[idx] = 0.5;
          if (acrossDist) acrossDist[idx] = clamp(dy * invR, -1, 1);
          if (speedMask) speedMask[idx] = 0.45;
        }
        if (dryMask && bestDryDist2 && cov > 0.03 && d2 <= bestDryDist2[idx]) {
          bestDryDist2[idx] = d2;
          dryMask[idx] = effHeelDry;
        }
      }
    }
  } else {
    const n = points.length;
    const ptR = new Float32Array(n);
    const ptAlpha = new Float32Array(n);
    const ptDry = new Float32Array(n);
    const cumLen = new Float64Array(n);
    const segUx = new Float32Array(n - 1);
    const segUy = new Float32Array(n - 1);
    let lastUx = 1;
    let lastUy = 0;
    let accLen = 0;

    for (let i = 0; i < n; i++) {
      const rawP = points[i].pressure;
      const p = clamp(Number.isFinite(rawP) ? rawP : 0.75, 0.004, 1);
      const m = computeStrokePressureMetrics(
        p,
        baseRadius,
        settings.pressureSize,
        settings.pressureOpacity,
        settings.pressureDry,
        baseDry,
        settings.pressureSizeCurve,
        strokeHasPressure
      );
      ptR[i] = m.radius;
      ptAlpha[i] = m.alpha;
      ptDry[i] = m.dry;
      if (i > 0) {
        const len = segLens[i - 1];
        accLen += len;
        cumLen[i] = accLen;
        if (len > 1e-4) {
          lastUx = (points[i].x - points[i - 1].x) / len;
          lastUy = (points[i].y - points[i - 1].y) / len;
        }
        segUx[i - 1] = lastUx;
        segUy[i - 1] = lastUy;
      }
    }

    const vUx = new Float32Array(n);
    const vUy = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (i === 0) {
        vUx[i] = segUx[0];
        vUy[i] = segUy[0];
      } else if (i === n - 1) {
        vUx[i] = segUx[n - 2];
        vUy[i] = segUy[n - 2];
      } else {
        const bx = segUx[i - 1] + segUx[i];
        const by = segUy[i - 1] + segUy[i];
        const bl = Math.hypot(bx, by);
        if (bl > 1e-4) {
          vUx[i] = bx / bl;
          vUy[i] = by / bl;
        } else {
          vUx[i] = segUx[i];
          vUy[i] = segUy[i];
        }
      }
    }

    const invTotal = totalLen > 1e-3 ? 1 / totalLen : 1;
    for (let i = 1; i < n; i++) {
      const a = points[i - 1];
      const b = points[i];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const segLen = segLens[i - 1];
      const segLen2 = vx * vx + vy * vy;
      const rA = ptR[i - 1];
      const rB = ptR[i];
      const aA = ptAlpha[i - 1];
      const aB = ptAlpha[i];
      const dA = ptDry[i - 1];
      const dB = ptDry[i];
      const sA = speeds ? speeds[i - 1] : 0.45;
      const sB = speeds ? speeds[i] : 0.45;
      const uxA = vUx[i - 1];
      const uyA = vUy[i - 1];
      const uxB = vUx[i];
      const uyB = vUy[i];
      const baseProg = cumLen[i - 1];

      const invSegLen2 = segLen2 > 1e-6 ? 1 / segLen2 : 0;
      const constR = Math.abs(rB - rA) < 0.01;
      const cR = rA;
      const cRPad2 = (cR + 1.5) * (cR + 1.5);
      const cAaHalf = Math.min(0.75, Math.max(0.35, cR * 0.45));
      const cRInner = Math.max(0, cR - cAaHalf);
      const cRInner2 = cRInner * cRInner;
      const cROuter = cR + cAaHalf;
      const cInvAa = 1 / Math.max(0.5, cAaHalf * 2);
      const cInvR = 1 / Math.max(1, cR);
      const needProg = includeFlow || hasPressureDry || hasPressureOp;
      const ax = a.x;
      const ay = a.y;
      const dUx = uxB - uxA;
      const dUy = uyB - uyA;
      const dS = sB - sA;
      const dR = rB - rA;
      const dAlpha = aB - aA;

      const segTiltA = tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[i - 1] : 0;
      const segTiltB = tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[i] : 0;
      const segAzA = tiltInfo.anyTilted && tiltInfo.ptAz ? tiltInfo.ptAz[i - 1] : 0;
      const segAzB = tiltInfo.anyTilted && tiltInfo.ptAz ? tiltInfo.ptAz[i] : 0;
      const segTilted = segTiltA > 0.01 || segTiltB > 0.01;
      const maxSegTilt = segTiltA > segTiltB ? segTiltA : segTiltB;
      const maxRPad = Math.max(rA, rB) * (1 + maxSegTilt * 1.02) + 2.0;
      const sx0 = Math.max(0, Math.floor(Math.min(ax, b.x) - ox - maxRPad));
      const sx1 = Math.min(W - 1, Math.ceil(Math.max(ax, b.x) - ox + maxRPad));
      const sy0 = Math.max(0, Math.floor(Math.min(ay, b.y) - oy - maxRPad));
      const sy1 = Math.min(H - 1, Math.ceil(Math.max(ay, b.y) - oy + maxRPad));

      for (let y = sy0; y <= sy1; y++) {
        const gy = oy + y;
        const dyA = gy - ay;
        const dyAvy = dyA * vy;
        const row = y * W;
        for (let x = sx0; x <= sx1; x++) {
          const gx = ox + x;
          const dxA = gx - ax;
          let t = 0;
          if (invSegLen2 > 0) {
            t = (dxA * vx + dyAvy) * invSegLen2;
            if (t < 0) t = 0;
            else if (t > 1) t = 1;
          }
          const rx = dxA - vx * t;
          const ry = dyA - vy * t;

          let d2: number;
          let tiltAtPt = 0;
          let heelEdgeFactor = 0;
          if (segTilted) {
            tiltAtPt = segTiltA + (segTiltB - segTiltA) * t;
            const azAtPt = lerpAzimuthRad(segAzA, segAzB, t);
            const cA = Math.cos(azAtPt);
            const sA = Math.sin(azAtPt);
            const sBroad = 1 + tiltAtPt * 1.02;
            const sThin = Math.max(0.58, 1 - tiltAtPt * 0.26);
            const du = (rx * cA + ry * sA) / sThin;
            const dv = (-rx * sA + ry * cA) / sBroad;
            d2 = du * du + dv * dv;
            const rCur = rA + dR * t;
            heelEdgeFactor = clamp(Math.abs(dv) / Math.max(1, rCur), 0, 1);
          } else {
            d2 = rx * rx + ry * ry;
          }

          let r: number;
          let cov: number;
          if (constR && !segTilted) {
            if (d2 > cRPad2) continue;
            r = cR;
            if (d2 <= cRInner2) {
              cov = 1;
            } else {
              const cv = (cROuter - Math.sqrt(d2)) * cInvAa;
              cov = cv < 0 ? 0 : cv > 1 ? 1 : cv;
            }
          } else {
            r = rA + dR * t;
            const rPad = r + 1.5;
            if (d2 > rPad * rPad) continue;
            const aaHalf = r * 0.45 < 0.35 ? 0.35 : r * 0.45 > 0.75 ? 0.75 : r * 0.45;
            const rInner = r > aaHalf ? r - aaHalf : 0;
            if (d2 <= rInner * rInner) {
              cov = 1;
            } else {
              const span = aaHalf * 2;
              const cv = (r + aaHalf - Math.sqrt(d2)) / (span > 0.5 ? span : 0.5);
              cov = cv < 0 ? 0 : cv > 1 ? 1 : cv;
            }
          }

          const idx = row + x;
          if (cov > alphaMask[idx]) {
            alphaMask[idx] = cov;
          }

          if (!needProg) continue;
          const rawProg = (baseProg + segLen * t) * invTotal;
          const prog = rawProg < 0 ? 0 : rawProg > 1 ? 1 : rawProg;

          if (includeFlow && alongProg && bestDist2) {
            if (d2 <= bestDist2[idx] || (cov > 0.12 && prog > alongProg[idx] + 0.22)) {
              let dirX = uxA + dUx * t;
              let dirY = uyA + dUy * t;
              const dLen2 = dirX * dirX + dirY * dirY;
              if (dLen2 > 1e-12) {
                const invDLen = 1 / Math.sqrt(dLen2);
                dirX *= invDLen;
                dirY *= invDLen;
              } else {
                dirX = 1;
                dirY = 0;
              }
              bestDist2[idx] = d2;
              alongProg[idx] = prog;
              if (flowX && flowY) {
                flowX[idx] = dirX;
                flowY[idx] = dirY;
              }
              if (acrossDist) {
                const ac = (rx * -dirY + ry * dirX) * (constR && !segTilted ? cInvR : 1 / (r * (1 + tiltAtPt * 1.02) > 1 ? r * (1 + tiltAtPt * 1.02) : 1));
                acrossDist[idx] = ac < -1 ? -1 : ac > 1 ? 1 : ac;
              }
              if (speedMask) speedMask[idx] = sA + dS * t;
            }
          }

          if (opMask && bestOpDist2 && bestOpProg && cov > 0.03) {
            if (d2 <= bestOpDist2[idx] || prog > bestOpProg[idx] + 0.22) {
              bestOpDist2[idx] = d2;
              bestOpProg[idx] = prog;
              opMask[idx] = aA + dAlpha * t;
            }
          }

          if (dryMask && bestDryDist2 && bestDryProg && cov > 0.03) {
            if (d2 <= bestDryDist2[idx] || prog > bestDryProg[idx] + 0.22) {
              bestDryDist2[idx] = d2;
              bestDryProg[idx] = prog;
              const tiltDryBoost = tiltAtPt > 0.01 ? tiltAtPt * (0.06 + heelEdgeFactor * 0.24) : 0;
              dryMask[idx] = clamp(dA + (dB - dA) * t + tiltDryBoost, 0, 1);
            }
          }
        }
      }
    }
  }

  if (flowX && flowY) {
    for (let i = 0; i < N; i++) {
      const fx = flowX[i];
      const fy = flowY[i];
      const len = Math.sqrt(fx * fx + fy * fy);
      if (len > 1e-4) {
        flowX[i] = fx / len;
        flowY[i] = fy / len;
      }
    }
  }

  const mask = new Uint8Array(N);
  let hasAny = false;
  for (let i = 0; i < N; i++) {
    if (alphaMask[i] >= 0.03) {
      mask[i] = 1;
      hasAny = true;
    }
  }
  if (!hasAny) return null;

  let edgeFadeAlpha: Float32Array | null = null;
  let edgeFadeMix: Float32Array | null = null;
  if (maxFadeR >= 1.5 && fadePct > 0.005) {
    const brushFade = buildPsLassoEdgeFade(mask, W, H, maxFadeR, fadePct);
    if (brushFade) {
      edgeFadeAlpha = brushFade.edgeFadeAlpha;
      edgeFadeMix = brushFade.edgeFadeMix;
    }
  }

  return {
    mask,
    alphaMask,
    edgeFadeAlpha,
    edgeFadeMix,
    opMask,
    dryMask,
    flowX,
    flowY,
    acrossDist,
    alongProg,
    speedMask,
    strokeLen: Math.max(bandW * 1.2, totalLen),
    W,
    H,
    ox,
    oy,
    bandW,
    bristleW,
  };
}

export function buildOilBrushMask(
  points: StrokePoint[],
  docW: number,
  docH: number,
  settings: BrushSettings
): BuiltRegionMask | null {
  if (points.length === 0) return null;

  const baseDiameter = computeBaseBrushDiameter(docW, settings.brush);
  const baseRadius = Math.max(4, baseDiameter * 0.5);
  const baseDry = settings.dry / 100;

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
    if (i > 0) {
      const dx = pt.x - points[i - 1].x;
      const dy = pt.y - points[i - 1].y;
      const len = Math.sqrt(dx * dx + dy * dy);
      segLens.push(len);
      totalLen += len;
    }
  }

  const edge = (settings.edge ?? 50) / 100;
  const bandW = clamp(baseDiameter, 10, 260);
  const bristleW = clamp(bandW / 12, 1.8, 12);
  const isAnySmudge =
    !settings.eraserMode &&
    Boolean(settings.smudgeMode || settings.oilSmudge || settings.wetSmudge);
  const smudgePad = isAnySmudge ? Math.ceil(Math.max(28, bandW * (0.48 + 0.38 * edge))) : 0;
  const tiltInfo = computeStrokeTiltField(points, settings);
  const tiltPad = tiltInfo.anyTilted ? Math.ceil(baseRadius * tiltInfo.maxAmt * 1.15 + 6) : 0;
  const P = Math.ceil(baseRadius + 16 + smudgePad + tiltPad + settings.wobble * 1.4 + settings.blur * 0.95);

  const ox = Math.max(0, Math.floor(minX - P));
  const oy = Math.max(0, Math.floor(minY - P));
  const x1 = Math.min(docW, Math.ceil(maxX + P));
  const y1 = Math.min(docH, Math.ceil(maxY + P));
  const W = x1 - ox;
  const H = y1 - oy;
  if (W <= 0 || H <= 0) return null;

  const N = W * H;
  const alphaMask = new Float32Array(N);
  const opMask = new Float32Array(N).fill(1);
  const flowX = new Float32Array(N);
  const flowY = new Float32Array(N);
  const acrossDist = new Float32Array(N);
  const alongProg = new Float32Array(N);
  const dryMask = new Float32Array(N).fill(baseDry);
  const stampStamp = new Float32Array(N).fill(-1);
  const bestEllip = new Float32Array(N).fill(99);
  const strokeHasPressure = pointsHaveRealPressure(points);

  let stampCounter = 0;

  const stampOilDab = (
    gx: number,
    gy: number,
    rawP: number,
    ux: number,
    uy: number,
    prog: number,
    tiltAmt = 0,
    tiltAz = 0
  ) => {
    stampCounter++;
    const p = clamp(Number.isFinite(rawP) ? rawP : 0.75, 0.004, 1);
    const { radius: rBase, alpha: targetAlpha, dry: pDry } = computeStrokePressureMetrics(
      p,
      baseRadius,
      settings.pressureSize,
      settings.pressureOpacity,
      settings.pressureDry,
      baseDry,
      settings.pressureSizeCurve,
      strokeHasPressure
    );
    const r = rBase * (1 + tiltAmt * 1.05);
    const sScale = Math.max(0.75, rBase * 0.56 * Math.max(0.62, 1 - tiltAmt * 0.26));
    const targetDry = clamp(pDry + (prog > 0.78 ? ((prog - 0.78) / 0.22) * 0.24 : 0) + tiltAmt * 0.22, 0, 1);

    let effUx = ux;
    let effUy = uy;
    if (tiltAmt > 0.01) {
      let tUx = Math.cos(tiltAz);
      let tUy = Math.sin(tiltAz);
      if (tUx * ux + tUy * uy < 0) {
        tUx = -tUx;
        tUy = -tUy;
      }
      const b = clamp(tiltAmt * 0.65, 0, 0.72);
      const mx = ux * (1 - b) + tUx * b;
      const my = uy * (1 - b) + tUy * b;
      const ml = Math.hypot(mx, my);
      if (ml > 1e-4) {
        effUx = mx / ml;
        effUy = my / ml;
      }
    }

    const lx = gx - ox;
    const ly = gy - oy;
    const rPad = r + 3.5;
    const rPad2 = rPad * rPad;
    const sx0 = Math.max(0, Math.floor(lx - rPad));
    const sx1 = Math.min(W - 1, Math.ceil(lx + rPad));
    const sy0 = Math.max(0, Math.floor(ly - rPad));
    const sy1 = Math.min(H - 1, Math.ceil(ly + rPad));
    const nx = -effUy;
    const ny = effUx;
    const invR = 1 / r;
    const invSScale = 1 / sScale;
    const aaNorm = clamp(2.2 * invR, 0.04, 0.42);
    const maxEllip = 1 + aaNorm;
    const maxEllip2 = maxEllip * maxEllip;
    const innerEllip = 1 - aaNorm * 0.6;
    const invAaSpan = 1 / (aaNorm * 1.6);

    for (let y = sy0; y <= sy1; y++) {
      const dy = y - ly;
      const dy2 = dy * dy;
      const row = y * W;
      const dyNx = dy * ny;
      const dyUx = dy * uy;
      for (let x = sx0; x <= sx1; x++) {
        const dx = x - lx;
        if (dx * dx + dy2 > rPad2) continue;

        const uNorm = (dx * nx + dyNx) * invR;
        const sNorm = (dx * ux + dyUx) * invSScale;
        const e2 = uNorm * uNorm + sNorm * sNorm;
        if (e2 >= maxEllip2) continue;
        const ellip = Math.sqrt(e2);

        const cov =
          ellip <= innerEllip
            ? 1
            : clamp((maxEllip - ellip) * invAaSpan, 0, 1);
        if (cov <= 0.01) continue;

        const idx = row + x;
        const uLat = uNorm < -1 ? -1 : uNorm > 1 ? 1 : uNorm;
        const prevS = stampStamp[idx];

        if (cov > alphaMask[idx]) {
          alphaMask[idx] = cov;
        }
        // Keep closest spine projection locally while letting later overlapping passes paint cleanly on top
        if (prevS < 0 || stampCounter - prevS > 6 || ellip < bestEllip[idx]) {
          stampStamp[idx] = stampCounter;
          bestEllip[idx] = ellip;
          opMask[idx] = targetAlpha;
          flowX[idx] = ux;
          flowY[idx] = uy;
          acrossDist[idx] = uLat;
          alongProg[idx] = prog;
          dryMask[idx] = targetDry;
        }
      }
    }
  };

  if (points.length === 1) {
    stampOilDab(
      points[0].x,
      points[0].y,
      points[0].pressure,
      0.92,
      -0.39,
      0.5,
      tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[0] : 0,
      tiltInfo.anyTilted && tiltInfo.ptAz ? tiltInfo.ptAz[0] : 0
    );
  } else {
    const n = points.length;
    const ptR = new Float32Array(n);
    const ptAlpha = new Float32Array(n);
    const ptDry = new Float32Array(n);
    const cumLen = new Float64Array(n);
    const segUx = new Float32Array(n - 1);
    const segUy = new Float32Array(n - 1);
    let lastUx = 1;
    let lastUy = 0;
    let accLen = 0;

    for (let i = 0; i < n; i++) {
      const p = clamp(Number.isFinite(points[i].pressure) ? points[i].pressure : 0.75, 0.004, 1);
      const m = computeStrokePressureMetrics(
        p,
        baseRadius,
        settings.pressureSize,
        settings.pressureOpacity,
        settings.pressureDry,
        baseDry,
        settings.pressureSizeCurve,
        strokeHasPressure
      );
      ptR[i] = m.radius;
      ptAlpha[i] = m.alpha;
      ptDry[i] = m.dry;
      if (i > 0) {
        const len = segLens[i - 1];
        accLen += len;
        cumLen[i] = accLen;
        if (len > 1e-4) {
          lastUx = (points[i].x - points[i - 1].x) / len;
          lastUy = (points[i].y - points[i - 1].y) / len;
        }
        segUx[i - 1] = lastUx;
        segUy[i - 1] = lastUy;
      }
    }

    const vUx = new Float32Array(n);
    const vUy = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (i === 0) {
        vUx[i] = segUx[0];
        vUy[i] = segUy[0];
      } else if (i === n - 1) {
        vUx[i] = segUx[n - 2];
        vUy[i] = segUy[n - 2];
      } else {
        const bx = segUx[i - 1] + segUx[i];
        const by = segUy[i - 1] + segUy[i];
        const bl = Math.hypot(bx, by);
        if (bl > 1e-4) {
          vUx[i] = bx / bl;
          vUy[i] = by / bl;
        } else {
          vUx[i] = segUx[i];
          vUy[i] = segUy[i];
        }
      }
    }

    const invTotal = totalLen > 1e-3 ? 1 / totalLen : 1;
    for (let i = 1; i < n; i++) {
      const a = points[i - 1];
      const b = points[i];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const segLen = segLens[i - 1];
      const segLen2 = vx * vx + vy * vy;
      const rA = ptR[i - 1];
      const rB = ptR[i];
      const aA = ptAlpha[i - 1];
      const aB = ptAlpha[i];
      const dA = ptDry[i - 1];
      const dB = ptDry[i];
      const uxA = vUx[i - 1];
      const uyA = vUy[i - 1];
      const uxB = vUx[i];
      const uyB = vUy[i];
      const baseProg = cumLen[i - 1];

      const segTiltA = tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[i - 1] : 0;
      const segTiltB = tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[i] : 0;
      const segAzA = tiltInfo.anyTilted && tiltInfo.ptAz ? tiltInfo.ptAz[i - 1] : 0;
      const segAzB = tiltInfo.anyTilted && tiltInfo.ptAz ? tiltInfo.ptAz[i] : 0;
      const maxSegTilt = segTiltA > segTiltB ? segTiltA : segTiltB;
      const maxRPad = Math.max(rA, rB) * (1 + maxSegTilt * 1.05) + 3.5;
      const sx0 = Math.max(0, Math.floor(Math.min(a.x, b.x) - ox - maxRPad));
      const sx1 = Math.min(W - 1, Math.ceil(Math.max(a.x, b.x) - ox + maxRPad));
      const sy0 = Math.max(0, Math.floor(Math.min(a.y, b.y) - oy - maxRPad));
      const sy1 = Math.min(H - 1, Math.ceil(Math.max(a.y, b.y) - oy + maxRPad));

      for (let y = sy0; y <= sy1; y++) {
        const gy = oy + y;
        const dyA = gy - a.y;
        const row = y * W;
        for (let x = sx0; x <= sx1; x++) {
          const gx = ox + x;
          const dxA = gx - a.x;
          const t = segLen2 > 1e-6 ? clamp((dxA * vx + dyA * vy) / segLen2, 0, 1) : 0;
          const rx = gx - (a.x + vx * t);
          const ry = gy - (a.y + vy * t);
          const rBase = rA + (rB - rA) * t;
          const tiltAtPt = maxSegTilt > 0.01 ? segTiltA + (segTiltB - segTiltA) * t : 0;
          const r = rBase * (1 + tiltAtPt * 1.05);
          const rPad = r + 3.5;
          if (rx * rx + ry * ry > rPad * rPad) continue;

          let ux = uxA + (uxB - uxA) * t;
          let uy = uyA + (uyB - uyA) * t;
          const uLen = Math.hypot(ux, uy) || 1;
          ux /= uLen;
          uy /= uLen;
          if (tiltAtPt > 0.01) {
            const azPt = lerpAzimuthRad(segAzA, segAzB, t);
            let tUx = Math.cos(azPt);
            let tUy = Math.sin(azPt);
            if (tUx * ux + tUy * uy < 0) {
              tUx = -tUx;
              tUy = -tUy;
            }
            const blend = clamp(tiltAtPt * 0.65, 0, 0.72);
            const mx = ux * (1 - blend) + tUx * blend;
            const my = uy * (1 - blend) + tUy * blend;
            const ml = Math.hypot(mx, my);
            if (ml > 1e-4) {
              ux = mx / ml;
              uy = my / ml;
            }
          }
          const nx = -uy;
          const ny = ux;

          const invR = 1 / Math.max(0.75, r);
          const sScale = Math.max(0.75, rBase * 0.56 * Math.max(0.62, 1 - tiltAtPt * 0.26));
          const uNorm = (rx * nx + ry * ny) * invR;
          const sNorm = (rx * ux + ry * uy) / sScale;
          const e2 = uNorm * uNorm + sNorm * sNorm;
          const aaNorm = clamp(2.2 * invR, 0.04, 0.42);
          const maxEllip = 1 + aaNorm;
          if (e2 >= maxEllip * maxEllip) continue;

          const ellip = Math.sqrt(e2);
          const innerEllip = 1 - aaNorm * 0.6;
          const cov =
            ellip <= innerEllip
              ? 1
              : clamp((maxEllip - ellip) / (aaNorm * 1.6), 0, 1);
          if (cov <= 0.01) continue;

          const idx = row + x;
          if (cov > alphaMask[idx]) {
            alphaMask[idx] = cov;
          }
          const prog = clamp((baseProg + segLen * t) * invTotal, 0, 1);
          if (stampStamp[idx] < 0 || ellip < bestEllip[idx] || (cov > 0.12 && prog > alongProg[idx] + 0.22)) {
            const pDry = dA + (dB - dA) * t;
            const heelDry = tiltAtPt > 0.01 ? tiltAtPt * (0.06 + Math.abs(uNorm) * 0.22) : 0;
            const targetDry = clamp(pDry + (prog > 0.78 ? ((prog - 0.78) / 0.22) * 0.24 : 0) + heelDry, 0, 1);
            stampStamp[idx] = 1;
            bestEllip[idx] = ellip;
            opMask[idx] = aA + (aB - aA) * t;
            flowX[idx] = ux;
            flowY[idx] = uy;
            acrossDist[idx] = uNorm < -1 ? -1 : uNorm > 1 ? 1 : uNorm;
            alongProg[idx] = prog;
            dryMask[idx] = targetDry;
          }
        }
      }
    }
  }

  const mask = new Uint8Array(N);
  let hasAny = false;
  for (let i = 0; i < N; i++) {
    if (alphaMask[i] >= 0.03) {
      mask[i] = 1;
      hasAny = true;
    }
  }
  if (!hasAny) return null;

  return {
    mask,
    alphaMask,
    opMask,
    dryMask,
    flowX,
    flowY,
    acrossDist,
    alongProg,
    strokeLen: Math.max(bandW * 1.5, totalLen),
    W,
    H,
    ox,
    oy,
    bandW,
    bristleW,
  };
}

const fanHash = (a: number, b: number): number => {
  let x = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
};

const fanSnoise = (x: number, y: number, s: number): number => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = fanHash(xi + s * 17, yi);
  const b = fanHash(xi + 1 + s * 17, yi);
  const c = fanHash(xi + s * 17, yi + 1);
  const d = fanHash(xi + 1 + s * 17, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

/**
 * Flat Splayed Chiseled Fan Brush geometry:
 * - Single tap: bold angled flat chiseled tuft with splayed ragged bristle prongs
 * - Dragged sweep: wide splayed blade perpendicular to stroke flow, laying parallel raked tracks
 *   with clean underpaint gaps, strongly driven by Pen Pressure (span & prong thickness).
 */
export function buildFanBrushMask(
  points: StrokePoint[],
  docW: number,
  docH: number,
  settings: BrushSettings
): BuiltRegionMask | null {
  if (points.length === 0) return null;

  const baseDiameter = computeBaseBrushDiameter(docW, settings.brush);
  const spreadN = clamp((settings.fanSpread ?? 65) / 100, 0.05, 1);
  const stiffN = clamp((settings.fanStiffness ?? 55) / 100, 0.05, 1);
  const fanHalfWidth = Math.max(12, baseDiameter * (0.64 + spreadN * 0.46));
  const chiselHalfThick = Math.max(4.0, fanHalfWidth * 0.24);
  const baseDry = settings.dry / 100;
  const pSizeAmt = clamp(settings.pressureSize / 100, 0, 1);

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
    if (i > 0) {
      const dx = pt.x - points[i - 1].x;
      const dy = pt.y - points[i - 1].y;
      const len = Math.sqrt(dx * dx + dy * dy);
      segLens.push(len);
      totalLen += len;
    }
  }

  const { speeds, bends } = computeStrokeKinematics(points, segLens, baseDiameter);
  const bandW = clamp(fanHalfWidth * 1.45, 16, 460);
  const bristleW = clamp(bandW / 18, 1.5, 10);
  const tiltInfo = computeStrokeTiltField(points, settings);
  const tiltPad = tiltInfo.anyTilted ? Math.ceil(fanHalfWidth * tiltInfo.maxAmt * 0.72 + 8) : 0;
  const P = Math.ceil(fanHalfWidth + chiselHalfThick * 1.9 + 14 + tiltPad + settings.wobble * 1.2 + settings.blur * 0.95);

  const ox = Math.max(0, Math.floor(minX - P));
  const oy = Math.max(0, Math.floor(minY - P));
  const x1 = Math.min(docW, Math.ceil(maxX + P));
  const y1 = Math.min(docH, Math.ceil(maxY + P));
  const W = x1 - ox;
  const H = y1 - oy;
  if (W <= 0 || H <= 0) return null;

  const N = W * H;
  const alphaMask = new Float32Array(N);
  const opMask = new Float32Array(N).fill(1);
  const flowX = new Float32Array(N);
  const flowY = new Float32Array(N);
  const acrossDist = new Float32Array(N);
  const alongProg = new Float32Array(N);
  const dryMask = new Float32Array(N).fill(baseDry);
  const pressureMask = new Float32Array(N).fill(0.75);
  const speedMask = new Float32Array(N).fill(0.45);
  const bendMask = new Float32Array(N);
  const stampStamp = new Float32Array(N).fill(-1);
  const bestEllip = new Float32Array(N).fill(99);

  // Manual angle shifted -35 deg default tilt or user angle
  const manualRad = ((settings.angle - 35) * Math.PI) / 180;
  const spacingMul = clamp(settings.spacing / 100, 0.35, 2.2);
  const wobN = clamp(settings.wobble / 100, 0, 1);

  let dabCounter = 0;

  const curveAmt = clamp((settings.pressureSizeCurve ?? 68) / 100, 0, 1);
  const fanGamma = 1.0 + curveAmt * 2.15;
  const minFanScale = pSizeAmt <= 0.001 ? 1 : Math.max(0.04, Math.pow(1 - pSizeAmt, 2.1));
  const strokeHasPressure = pointsHaveRealPressure(points);
  // Natural artist wrist cant (~34° diagonal offset) breaks rigid parallel rake tracks into organic layered tufts
  const cantBiasRad = -0.59 * (0.65 + 0.35 * stiffN);

  const stampChiselFanDab = (
    gx: number,
    gy: number,
    rawP: number,
    ux: number,
    uy: number,
    prog: number,
    isDrag: boolean,
    spd: number,
    bend: number,
    rotRad: number,
    tiltAmt = 0
  ) => {
    dabCounter++;
    const p = clamp(Number.isFinite(rawP) ? rawP : 0.75, 0.004, 1);
    const { alpha: targetAlpha, dry: pDry } = computeStrokePressureMetrics(
      p,
      fanHalfWidth,
      settings.pressureSize,
      settings.pressureOpacity * 0.75,
      settings.pressureDry,
      baseDry,
      settings.pressureSizeCurve,
      strokeHasPressure
    );

    const pNonLin = Math.pow(p, fanGamma);
    const pCurve = clamp(minFanScale + (1 - minFanScale) * pNonLin, minFanScale, 1);
    // Light pressure leaves a fine whisper corner tip; heavier pressure fans organically outward
    const maxSpreadSpan = 0.78 + spreadN * 0.28;
    const spreadSpan = clamp(minFanScale + (maxSpreadSpan - minFanScale) * pCurve, minFanScale, 1.08);
    const activeHalfW = Math.max(2.0, fanHalfWidth * spreadSpan * (1 + tiltAmt * 0.65));
    const sHalfThick = Math.max(
      1.0,
      chiselHalfThick *
        (isDrag ? 1.05 : 1.75) *
        (minFanScale * 1.2 + (1 - minFanScale * 1.2) * pCurve) *
        Math.max(0.58, 1 - tiltAmt * 0.24)
    );
    const targetDry = clamp(pDry + (prog > 0.72 ? ((prog - 0.72) / 0.28) * 0.22 : 0) + tiltAmt * 0.24, 0, 1);

    // Apply oblique wrist cant when Auto Angle is enabled, plus barrel/tip rotation in any 360 deg direction
    const baseStrokeAng = settings.auto ? Math.atan2(uy, ux) + cantBiasRad : manualRad;
    const baseBladeAng = baseStrokeAng + rotRad;
    const bendTilt = bend * (1 - stiffN * 0.65) * 0.24;
    const dabJit = (fanHash(dabCounter, 37) - 0.5) * (0.04 + wobN * 0.18) + bendTilt;
    const bladeAng = baseBladeAng + dabJit;
    const fux = Math.cos(bladeAng);
    const fuy = Math.sin(bladeAng);
    const fnx = -fuy;
    const fny = fux;

    const lx = gx - ox;
    const ly = gy - oy;
    const rPad = Math.hypot(activeHalfW, sHalfThick) + 4;
    const sx0 = Math.max(0, Math.floor(lx - rPad));
    const sx1 = Math.min(W - 1, Math.ceil(lx + rPad));
    const sy0 = Math.max(0, Math.floor(ly - rPad));
    const sy1 = Math.min(H - 1, Math.ceil(ly + rPad));

    const invActiveW = 1 / activeHalfW;
    const invFanW = 1 / fanHalfWidth;
    const invThick = 1 / sHalfThick;
    // Asymmetric organic ferrule crown
    const bowAmt = sHalfThick * (0.30 + spreadN * 0.34);
    const fanRayMaxAngle = (0.20 + spreadN * 0.36) * (0.55 + 0.45 * pCurve);

    for (let y = sy0; y <= sy1; y++) {
      const dy = y - ly;
      const row = y * W;
      const dyLat = dy * fny;
      const dyFwd = dy * fuy;
      for (let x = sx0; x <= sx1; x++) {
        const dx = x - lx;
        const lat = dx * fnx + dyLat;
        const uActive = lat * invActiveW;
        if (uActive < -1.14 || uActive > 1.14) continue;

        const fwd = dx * fux + dyFwd + bowAmt * uActive * uActive;
        const sNorm = fwd * invThick;
        if (sNorm < -1.28 || sNorm > 1.28) continue;

        const eVal = Math.pow(Math.abs(uActive), 2.15) + sNorm * sNorm;
        if (eVal >= 1.28) continue;
        const ellip = Math.sqrt(eVal);
        const cov = sstep(1.12, 0.36, ellip);
        if (cov <= 0.01) continue;

        const idx = row + x;
        const uPhysical = clamp(lat * invFanW, -1, 1);
        const prevS = stampStamp[idx];

        if (cov > alphaMask[idx]) {
          alphaMask[idx] = cov;
        }
        if (prevS < 0 || dabCounter - prevS > 6 || ellip < bestEllip[idx]) {
          stampStamp[idx] = dabCounter;
          bestEllip[idx] = ellip;
          opMask[idx] = targetAlpha;
          const rayAng = uPhysical * fanRayMaxAngle;
          const csR = Math.cos(rayAng);
          const snR = Math.sin(rayAng);
          flowX[idx] = fux * csR - fuy * snR;
          flowY[idx] = fux * snR + fuy * csR;
          acrossDist[idx] = uPhysical;
          alongProg[idx] = prog;
          dryMask[idx] = targetDry;
          pressureMask[idx] = pCurve;
          speedMask[idx] = spd;
          bendMask[idx] = bend;
        }
      }
    }
  };

  const unwrappedTwists = new Float32Array(points.length);
  for (let i = 0; i < points.length; i++) {
    const rawTw = Number.isFinite(points[i].twist) ? (points[i].twist as number) : 0;
    unwrappedTwists[i] = i === 0 ? rawTw : unwrapAngleDeg(unwrappedTwists[i - 1], rawTw);
  }

  if (points.length === 1) {
    const rot0 = computeFanBarrelOffsetRad(unwrappedTwists[0], points[0].tiltX, points[0].tiltY, settings);
    stampChiselFanDab(
      points[0].x,
      points[0].y,
      points[0].pressure,
      Math.cos(manualRad),
      Math.sin(manualRad),
      0.25,
      false,
      0.35,
      0,
      rot0,
      tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[0] : 0
    );
  } else {
    let accLen = 0;
    const invTotal = totalLen > 1e-3 ? 1 / totalLen : 1;
    let smoothUx = Math.cos(manualRad);
    let smoothUy = Math.sin(manualRad);
    let initializedDir = false;

    const baseStepPx = Math.max(1.4, chiselHalfThick * 0.36 * spacingMul);
    let nextDabAt = 0;

    if (segLens[0] > 1e-4 && settings.auto) {
      const inv0 = 1 / segLens[0];
      smoothUx = (points[1].x - points[0].x) * inv0;
      smoothUy = (points[1].y - points[0].y) * inv0;
      initializedDir = true;
    }
    const rot0 = computeFanBarrelOffsetRad(unwrappedTwists[0], points[0].tiltX, points[0].tiltY, settings);
    stampChiselFanDab(
      points[0].x,
      points[0].y,
      points[0].pressure,
      smoothUx,
      smoothUy,
      0,
      true,
      speeds[0],
      bends[0],
      rot0,
      tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[0] : 0
    );
    const p0Scale = clamp(minFanScale + (1 - minFanScale) * Math.pow(clamp(points[0].pressure, 0.004, 1), fanGamma), minFanScale, 1);
    nextDabAt = Math.max(0.9, Math.min(baseStepPx, chiselHalfThick * p0Scale * 0.45));

    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = segLens[i - 1];
      if (settings.auto && dist > 1e-4) {
        const rawUx = dx / dist;
        const rawUy = dy / dist;
        if (!initializedDir) {
          smoothUx = rawUx;
          smoothUy = rawUy;
          initializedDir = true;
        } else {
          const bx = smoothUx * 0.52 + rawUx * 0.48;
          const by = smoothUy * 0.52 + rawUy * 0.48;
          const blen = Math.sqrt(bx * bx + by * by) || 1;
          smoothUx = bx / blen;
          smoothUy = by / blen;
        }
      }

      const segEnd = accLen + dist;
      const twA = unwrappedTwists[i - 1];
      const twB = unwrappedTwists[i];
      const txA = a.tiltX ?? 0;
      const txB = b.tiltX ?? 0;
      const tyA = a.tiltY ?? 0;
      const tyB = b.tiltY ?? 0;
      while (nextDabAt <= segEnd + 0.01 && dist > 1e-4) {
        const t = clamp((nextDabAt - accLen) / dist, 0, 1);
        const prog = clamp(nextDabAt * invTotal, 0, 1);
        const ptP = a.pressure + (b.pressure - a.pressure) * t;
        const rotT = computeFanBarrelOffsetRad(
          twA + (twB - twA) * t,
          txA + (txB - txA) * t,
          tyA + (tyB - tyA) * t,
          settings
        );
        const tAmtA = tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[i - 1] : 0;
        const tAmtB = tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[i] : 0;
        stampChiselFanDab(
          a.x + dx * t,
          a.y + dy * t,
          ptP,
          smoothUx,
          smoothUy,
          prog,
          true,
          speeds[i - 1] + (speeds[i] - speeds[i - 1]) * t,
          bends[i - 1] + (bends[i] - bends[i - 1]) * t,
          rotT,
          tAmtA + (tAmtB - tAmtA) * t
        );
        const curScale = clamp(minFanScale + (1 - minFanScale) * Math.pow(clamp(ptP, 0.004, 1), fanGamma), minFanScale, 1);
        const localStepPx = Math.max(0.9, Math.min(baseStepPx, chiselHalfThick * curScale * 0.45));
        nextDabAt += localStepPx;
      }
      accLen = segEnd;
    }

    if (totalLen >= baseStepPx * 0.25) {
      const last = points[points.length - 1];
      const nLast = points.length - 1;
      const rotLast = computeFanBarrelOffsetRad(unwrappedTwists[nLast], last.tiltX, last.tiltY, settings);
      stampChiselFanDab(
        last.x,
        last.y,
        last.pressure,
        smoothUx,
        smoothUy,
        1,
        true,
        speeds[nLast],
        bends[nLast],
        rotLast,
        tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[nLast] : 0
      );
    }
  }

  const mask = new Uint8Array(N);
  let hasAny = false;
  for (let i = 0; i < N; i++) {
    if (alphaMask[i] >= 0.02) {
      mask[i] = 1;
      hasAny = true;
    }
  }
  if (!hasAny) return null;

  return {
    mask,
    alphaMask,
    opMask,
    dryMask,
    pressureMask,
    speedMask,
    bendMask,
    flowX,
    flowY,
    acrossDist,
    alongProg,
    strokeLen: Math.max(bandW * 0.9, totalLen),
    W,
    H,
    ox,
    oy,
    bandW,
    bristleW,
  };
}

/**
 * Soft Mop / Wash Brush Geometry:
 * Wide soft-feathered oval pool footprint capturing pressure size, opacity & dry mask
 * plus smooth flow & lateral coordinates for watery/medium/creamy watercolor washes.
 */
export function buildWashBrushMask(
  points: StrokePoint[],
  docW: number,
  docH: number,
  settings: BrushSettings
): BuiltRegionMask | null {
  if (points.length === 0) return null;

  const baseDiameter = computeBaseBrushDiameter(docW, settings.brush);
  const baseRadius = Math.max(6, baseDiameter * 0.62);
  const baseDry = settings.dry / 100;

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
    if (i > 0) {
      const dx = pt.x - points[i - 1].x;
      const dy = pt.y - points[i - 1].y;
      const len = Math.sqrt(dx * dx + dy * dy);
      segLens.push(len);
      totalLen += len;
    }
  }

  const { speeds } = computeStrokeKinematics(points, segLens, baseDiameter);
  const bandW = clamp(baseRadius * 2, 12, 320);
  const bristleW = clamp(bandW / 14, 2, 14);
  const tiltInfo = computeStrokeTiltField(points, settings);
  const tiltPad = tiltInfo.anyTilted ? Math.ceil(baseRadius * tiltInfo.maxAmt * 1.0 + 6) : 0;
  const P = Math.ceil(baseRadius * 1.32 + 18 + tiltPad + settings.wobble * 1.4 + settings.blur * 0.95);

  const ox = Math.max(0, Math.floor(minX - P));
  const oy = Math.max(0, Math.floor(minY - P));
  const x1 = Math.min(docW, Math.ceil(maxX + P));
  const y1 = Math.min(docH, Math.ceil(maxY + P));
  const W = x1 - ox;
  const H = y1 - oy;
  if (W <= 0 || H <= 0) return null;

  const N = W * H;
  const alphaMask = new Float32Array(N);
  const opMask = new Float32Array(N).fill(1);
  const flowX = new Float32Array(N);
  const flowY = new Float32Array(N);
  const acrossDist = new Float32Array(N);
  const alongProg = new Float32Array(N);
  const dryMask = new Float32Array(N).fill(baseDry);
  const pressureMask = new Float32Array(N).fill(0.75);
  const speedMask = new Float32Array(N).fill(0.45);
  const stampStamp = new Float32Array(N).fill(-1);
  const bestEllip = new Float32Array(N).fill(99);
  const strokeHasPressure = pointsHaveRealPressure(points);

  let dabCounter = 0;

  const stampWashDab = (
    gx: number,
    gy: number,
    rawP: number,
    ux: number,
    uy: number,
    prog: number,
    spd: number,
    tiltAmt = 0,
    tiltAz = 0
  ) => {
    dabCounter++;
    const p = clamp(Number.isFinite(rawP) ? rawP : 0.75, 0.004, 1);
    const { radius: rawR, alpha: targetAlpha, dry: pDry } = computeStrokePressureMetrics(
      p,
      baseRadius,
      settings.pressureSize,
      settings.pressureOpacity,
      settings.pressureDry,
      baseDry,
      settings.pressureSizeCurve,
      strokeHasPressure
    );
    // Slow pools spread slightly wider; fast strokes pull in cleanly
    const rBase = Math.max(0.85, rawR * (1.06 - spd * 0.14));
    const r = rBase * (1 + tiltAmt * 0.92);

    let effUx = ux;
    let effUy = uy;
    if (tiltAmt > 0.01) {
      let tUx = Math.cos(tiltAz);
      let tUy = Math.sin(tiltAz);
      if (tUx * ux + tUy * uy < 0) {
        tUx = -tUx;
        tUy = -tUy;
      }
      const b = clamp(tiltAmt * 0.65, 0, 0.72);
      const mx = ux * (1 - b) + tUx * b;
      const my = uy * (1 - b) + tUy * b;
      const ml = Math.hypot(mx, my);
      if (ml > 1e-4) {
        effUx = mx / ml;
        effUy = my / ml;
      }
    }

    const lx = gx - ox;
    const ly = gy - oy;
    const rPad = r * 1.15 + 3;
    const rPad2 = rPad * rPad;
    const sx0 = Math.max(0, Math.floor(lx - rPad));
    const sx1 = Math.min(W - 1, Math.ceil(lx + rPad));
    const sy0 = Math.max(0, Math.floor(ly - rPad));
    const sy1 = Math.min(H - 1, Math.ceil(ly + rPad));
    const nx = -effUy;
    const ny = effUx;
    const invR = 1 / Math.max(0.95, r);
    const sScale = Math.max(0.85, rBase * 0.78 * Math.max(0.58, 1 - tiltAmt * 0.28));
    const invS = 1 / sScale;

    for (let y = sy0; y <= sy1; y++) {
      const dy = y - ly;
      const dy2 = dy * dy;
      const row = y * W;
      const dyNx = dy * ny;
      const dyUx = dy * uy;
      for (let x = sx0; x <= sx1; x++) {
        const dx = x - lx;
        if (dx * dx + dy2 > rPad2) continue;

        const uNorm = (dx * nx + dyNx) * invR;
        const sNorm = (dx * ux + dyUx) * invS;
        const e2 = uNorm * uNorm + sNorm * sNorm;
        if (e2 >= 1.25) continue;

        const ellip = Math.sqrt(e2);
        const cov = sstep(1.10, 0.42, ellip);
        if (cov <= 0.01) continue;

        const idx = row + x;
        const prevS = stampStamp[idx];
        if (cov > alphaMask[idx]) {
          alphaMask[idx] = cov;
        }
        if (prevS < 0 || dabCounter - prevS > 6 || ellip < bestEllip[idx]) {
          stampStamp[idx] = dabCounter;
          bestEllip[idx] = ellip;
          opMask[idx] = targetAlpha;
          flowX[idx] = ux;
          flowY[idx] = uy;
          acrossDist[idx] = clamp(uNorm, -1, 1);
          alongProg[idx] = prog;
          dryMask[idx] = clamp(pDry + tiltAmt * 0.22, 0, 1);
          pressureMask[idx] = p;
          speedMask[idx] = spd;
        }
      }
    }
  };

  if (points.length === 1) {
    stampWashDab(
      points[0].x,
      points[0].y,
      points[0].pressure,
      1,
      0,
      0.5,
      0.35,
      tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[0] : 0,
      tiltInfo.anyTilted && tiltInfo.ptAz ? tiltInfo.ptAz[0] : 0
    );
  } else {
    let accLen = 0;
    const invTotal = totalLen > 1e-3 ? 1 / totalLen : 1;
    let smoothUx = 1;
    let smoothUy = 0;
    let initializedDir = false;
    const stepPx = Math.max(2.0, baseRadius * 0.24);

    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = segLens[i - 1];
      const rawUx = dist > 1e-4 ? dx / dist : smoothUx;
      const rawUy = dist > 1e-4 ? dy / dist : smoothUy;
      if (!initializedDir && dist > 1e-4) {
        smoothUx = rawUx;
        smoothUy = rawUy;
        initializedDir = true;
      } else if (dist > 1e-4) {
        const bx = smoothUx * 0.45 + rawUx * 0.55;
        const by = smoothUy * 0.45 + rawUy * 0.55;
        const blen = Math.sqrt(bx * bx + by * by) || 1;
        smoothUx = bx / blen;
        smoothUy = by / blen;
      }

      const sA = speeds[i - 1];
      const sB = speeds[i];
      const rA = computeStrokePressureMetrics(
        a.pressure,
        baseRadius,
        settings.pressureSize,
        settings.pressureOpacity,
        settings.pressureDry,
        baseDry,
        settings.pressureSizeCurve,
        strokeHasPressure
      ).radius;
      const rB = computeStrokePressureMetrics(
        b.pressure,
        baseRadius,
        settings.pressureSize,
        settings.pressureOpacity,
        settings.pressureDry,
        baseDry,
        settings.pressureSizeCurve,
        strokeHasPressure
      ).radius;
      const localStepPx = Math.max(0.8, Math.min(stepPx, Math.min(rA, rB) * 0.42));
      const steps = Math.max(1, Math.ceil(dist / localStepPx));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const arc = clamp((accLen + dist * t) * invTotal, 0, 1);
        const tAmtA = tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[i - 1] : 0;
        const tAmtB = tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[i] : 0;
        const tAzA = tiltInfo.anyTilted && tiltInfo.ptAz ? tiltInfo.ptAz[i - 1] : 0;
        const tAzB = tiltInfo.anyTilted && tiltInfo.ptAz ? tiltInfo.ptAz[i] : 0;
        stampWashDab(
          a.x + dx * t,
          a.y + dy * t,
          a.pressure + (b.pressure - a.pressure) * t,
          smoothUx,
          smoothUy,
          arc,
          sA + (sB - sA) * t,
          tAmtA + (tAmtB - tAmtA) * t,
          lerpAzimuthRad(tAzA, tAzB, t)
        );
      }
      accLen += dist;
    }
  }

  const mask = new Uint8Array(N);
  let hasAny = false;
  for (let i = 0; i < N; i++) {
    if (alphaMask[i] >= 0.02) {
      mask[i] = 1;
      hasAny = true;
    }
  }
  if (!hasAny) return null;

  return {
    mask,
    alphaMask,
    opMask,
    dryMask,
    pressureMask,
    speedMask,
    flowX,
    flowY,
    acrossDist,
    alongProg,
    strokeLen: Math.max(bandW * 1.4, totalLen),
    W,
    H,
    ox,
    oy,
    bandW,
    bristleW,
  };
}

export function buildWatercolorBrushMask(
  points: StrokePoint[],
  docW: number,
  docH: number,
  settings: BrushSettings,
  wetPaper = false
): BuiltRegionMask | null {
  if (points.length === 0) return null;

  const baseDiameter = computeBaseBrushDiameter(docW, settings.brush);
  const baseRadius = Math.max(6, baseDiameter * 0.60);
  const baseDry = settings.dry / 100;
  const bloomBoost = wetPaper
    ? 1.24 + (settings.wcBloom / 100) * 0.22 + (settings.wcDilution / 100) * 0.14
    : 1.0;

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
    if (i > 0) {
      const dx = pt.x - points[i - 1].x;
      const dy = pt.y - points[i - 1].y;
      const len = Math.sqrt(dx * dx + dy * dy);
      segLens.push(len);
      totalLen += len;
    }
  }

  const { speeds } = computeStrokeKinematics(points, segLens, baseDiameter);
  const bandW = clamp(baseRadius * 2, 12, 320);
  const bristleW = clamp(bandW / 14, 2, 14);
  const tiltInfo = computeStrokeTiltField(points, settings);
  const tiltPad = tiltInfo.anyTilted ? Math.ceil(baseRadius * tiltInfo.maxAmt * (wetPaper ? 1.15 : 0.95) + 6) : 0;
  const P = Math.ceil(
    baseRadius * (wetPaper ? 1.55 * bloomBoost : 1.28) +
      (wetPaper ? 28 : 18) +
      tiltPad +
      settings.wobble * 1.4 +
      settings.blur * 0.95
  );

  const ox = Math.max(0, Math.floor(minX - P));
  const oy = Math.max(0, Math.floor(minY - P));
  const x1 = Math.min(docW, Math.ceil(maxX + P));
  const y1 = Math.min(docH, Math.ceil(maxY + P));
  const W = x1 - ox;
  const H = y1 - oy;
  if (W <= 0 || H <= 0) return null;

  const N = W * H;
  const alphaMask = new Float32Array(N);
  const opMask = new Float32Array(N).fill(1);
  const flowX = new Float32Array(N);
  const flowY = new Float32Array(N);
  const acrossDist = new Float32Array(N);
  const alongProg = new Float32Array(N);
  const dryMask = new Float32Array(N).fill(baseDry);
  const pressureMask = new Float32Array(N).fill(0.75);
  const speedMask = new Float32Array(N).fill(0.45);
  const stampStamp = new Float32Array(N).fill(-1);
  const bestEllip = new Float32Array(N).fill(99);
  const strokeHasPressure = pointsHaveRealPressure(points);

  let dabCounter = 0;

  const stampWatercolorDab = (
    gx: number,
    gy: number,
    rawP: number,
    ux: number,
    uy: number,
    prog: number,
    spd: number,
    tiltAmt = 0,
    tiltAz = 0
  ) => {
    dabCounter++;
    const p = clamp(Number.isFinite(rawP) ? rawP : 0.75, 0.004, 1);
    const { radius: rawR, alpha: targetAlpha, dry: pDry } = computeStrokePressureMetrics(
      p,
      baseRadius,
      settings.pressureSize,
      settings.pressureOpacity,
      settings.pressureDry,
      baseDry,
      settings.pressureSizeCurve,
      strokeHasPressure
    );
    const rBase = Math.max(0.85, rawR * (wetPaper ? 1.08 * bloomBoost - spd * 0.12 : 1.02 - spd * 0.12));
    const r = rBase * (1 + tiltAmt * 0.9);

    let effUx = ux;
    let effUy = uy;
    if (tiltAmt > 0.01) {
      let tUx = Math.cos(tiltAz);
      let tUy = Math.sin(tiltAz);
      if (tUx * ux + tUy * uy < 0) {
        tUx = -tUx;
        tUy = -tUy;
      }
      const b = clamp(tiltAmt * 0.65, 0, 0.72);
      const mx = ux * (1 - b) + tUx * b;
      const my = uy * (1 - b) + tUy * b;
      const ml = Math.hypot(mx, my);
      if (ml > 1e-4) {
        effUx = mx / ml;
        effUy = my / ml;
      }
    }

    const lx = gx - ox;
    const ly = gy - oy;
    const rPad = r * (wetPaper ? 1.46 : 1.12) + (wetPaper ? 5 : 3);
    const rPad2 = rPad * rPad;
    const sx0 = Math.max(0, Math.floor(lx - rPad));
    const sx1 = Math.min(W - 1, Math.ceil(lx + rPad));
    const sy0 = Math.max(0, Math.floor(ly - rPad));
    const sy1 = Math.min(H - 1, Math.ceil(ly + rPad));
    const nx = -effUy;
    const ny = effUx;
    const invR = 1 / Math.max(0.95, r);
    const sScale = Math.max(0.85, rBase * (wetPaper ? 0.88 : 0.78) * Math.max(0.58, 1 - tiltAmt * 0.28));
    const invS = 1 / sScale;
    const e2Limit = wetPaper ? 2.02 : 1.18;
    const covOuter = wetPaper ? 1.38 : 1.06;
    const covInner = wetPaper ? 0.24 : 0.46;

    for (let y = sy0; y <= sy1; y++) {
      const dy = y - ly;
      const dy2 = dy * dy;
      const row = y * W;
      const dyNx = dy * ny;
      const dyUx = dy * uy;
      for (let x = sx0; x <= sx1; x++) {
        const dx = x - lx;
        if (dx * dx + dy2 > rPad2) continue;

        const uNorm = (dx * nx + dyNx) * invR;
        const sNorm = (dx * ux + dyUx) * invS;
        const e2 = uNorm * uNorm + sNorm * sNorm;
        if (e2 >= e2Limit) continue;

        const ellip = Math.sqrt(e2);
        const cov = sstep(covOuter, covInner, ellip);
        if (cov <= 0.01) continue;

        const idx = row + x;
        const prevS = stampStamp[idx];
        if (cov > alphaMask[idx]) {
          alphaMask[idx] = cov;
        }
        if (prevS < 0 || dabCounter - prevS > 6 || ellip < bestEllip[idx]) {
          stampStamp[idx] = dabCounter;
          bestEllip[idx] = ellip;
          opMask[idx] = targetAlpha;
          flowX[idx] = ux;
          flowY[idx] = uy;
          acrossDist[idx] = clamp(uNorm, -1, 1);
          alongProg[idx] = prog;
          dryMask[idx] = clamp(pDry + tiltAmt * 0.2, 0, 1);
          pressureMask[idx] = p;
          speedMask[idx] = spd;
        }
      }
    }
  };

  if (points.length === 1) {
    stampWatercolorDab(
      points[0].x,
      points[0].y,
      points[0].pressure,
      1,
      0,
      0.5,
      0.35,
      tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[0] : 0,
      tiltInfo.anyTilted && tiltInfo.ptAz ? tiltInfo.ptAz[0] : 0
    );
  } else {
    let accLen = 0;
    const invTotal = totalLen > 1e-3 ? 1 / totalLen : 1;
    let smoothUx = 1;
    let smoothUy = 0;
    let initializedDir = false;
    const stepPx = Math.max(2.0, baseRadius * 0.24);

    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = segLens[i - 1];
      const rawUx = dist > 1e-4 ? dx / dist : smoothUx;
      const rawUy = dist > 1e-4 ? dy / dist : smoothUy;
      if (!initializedDir && dist > 1e-4) {
        smoothUx = rawUx;
        smoothUy = rawUy;
        initializedDir = true;
      } else if (dist > 1e-4) {
        const bx = smoothUx * 0.45 + rawUx * 0.55;
        const by = smoothUy * 0.45 + rawUy * 0.55;
        const blen = Math.sqrt(bx * bx + by * by) || 1;
        smoothUx = bx / blen;
        smoothUy = by / blen;
      }

      const sA = speeds[i - 1];
      const sB = speeds[i];
      const rA = computeStrokePressureMetrics(
        a.pressure,
        baseRadius,
        settings.pressureSize,
        settings.pressureOpacity,
        settings.pressureDry,
        baseDry,
        settings.pressureSizeCurve,
        strokeHasPressure
      ).radius;
      const rB = computeStrokePressureMetrics(
        b.pressure,
        baseRadius,
        settings.pressureSize,
        settings.pressureOpacity,
        settings.pressureDry,
        baseDry,
        settings.pressureSizeCurve,
        strokeHasPressure
      ).radius;
      const localStepPx = Math.max(0.8, Math.min(stepPx, Math.min(rA, rB) * 0.42));
      const steps = Math.max(1, Math.ceil(dist / localStepPx));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const arc = clamp((accLen + dist * t) * invTotal, 0, 1);
        const tAmtA = tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[i - 1] : 0;
        const tAmtB = tiltInfo.anyTilted && tiltInfo.ptAmt ? tiltInfo.ptAmt[i] : 0;
        const tAzA = tiltInfo.anyTilted && tiltInfo.ptAz ? tiltInfo.ptAz[i - 1] : 0;
        const tAzB = tiltInfo.anyTilted && tiltInfo.ptAz ? tiltInfo.ptAz[i] : 0;
        stampWatercolorDab(
          a.x + dx * t,
          a.y + dy * t,
          a.pressure + (b.pressure - a.pressure) * t,
          smoothUx,
          smoothUy,
          arc,
          sA + (sB - sA) * t,
          tAmtA + (tAmtB - tAmtA) * t,
          lerpAzimuthRad(tAzA, tAzB, t)
        );
      }
      accLen += dist;
    }
  }

  const mask = new Uint8Array(N);
  let hasAny = false;
  for (let i = 0; i < N; i++) {
    if (alphaMask[i] >= 0.02) {
      mask[i] = 1;
      hasAny = true;
    }
  }
  if (!hasAny) return null;

  return {
    mask,
    alphaMask,
    opMask,
    dryMask,
    pressureMask,
    speedMask,
    flowX,
    flowY,
    acrossDist,
    alongProg,
    strokeLen: Math.max(bandW * 1.4, totalLen),
    W,
    H,
    ox,
    oy,
    bandW,
    bristleW,
  };
}

export interface PsBrushFieldResult {
  oilAlphaMask: Float32Array;
  opMask: Float32Array;
  flowX: Float32Array;
  flowY: Float32Array;
  acrossDist: Float32Array;
  alongProg: Float32Array;
  strokeLen: number;
  bandW: number;
  phi: number;
}

/**
 * Reconstructs curved brush tangent flow, lateral bristle coordinates (-1..+1),
 * longitudinal stroke progression, and dilated opacity/feather profiles from
 * an arbitrary Photoshop raster brush stroke alpha silhouette.
 */
export function buildPhotoshopBrushFields(
  mask: Uint8Array,
  rawAlpha: Float32Array,
  W: number,
  H: number,
  fallbackBandW: number,
  needOilFields = true
): PsBrushFieldResult {
  const N = W * H;
  const dIn = new Float32Array(N);
  const INF = 1e9;
  const a = 1;
  const b = 1.41421356;

  // 1. Interior chamfer distance from boundary (0 outside, >0 toward brush spine)
  for (let i = 0; i < N; i++) {
    dIn[i] = mask[i] ? INF : 0;
  }
  for (let y = 0; y < H; y++) {
    const row = y * W;
    const prev = row - W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      let v = dIn[i];
      if (v === 0) continue;
      if (x > 0) {
        const t = dIn[i - 1] + a;
        if (t < v) v = t;
        if (y > 0) {
          const t2 = dIn[prev + x - 1] + b;
          if (t2 < v) v = t2;
        }
      }
      if (y > 0) {
        const t = dIn[prev + x] + a;
        if (t < v) v = t;
        if (x < W - 1) {
          const t2 = dIn[prev + x + 1] + b;
          if (t2 < v) v = t2;
        }
      }
      dIn[i] = v;
    }
  }
  let maxDIn = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  let nCount = 0;
  let mMinX = W;
  let mMinY = H;
  let mMaxX = -1;
  let mMaxY = -1;
  for (let y = H - 1; y >= 0; y--) {
    const row = y * W;
    const next = row + W;
    for (let x = W - 1; x >= 0; x--) {
      const i = row + x;
      let v = dIn[i];
      if (v === 0) continue;
      if (x < W - 1) {
        const t = dIn[i + 1] + a;
        if (t < v) v = t;
        if (y < H - 1) {
          const t2 = dIn[next + x + 1] + b;
          if (t2 < v) v = t2;
        }
      }
      if (y < H - 1) {
        const t = dIn[next + x] + a;
        if (t < v) v = t;
        if (x > 0) {
          const t2 = dIn[next + x - 1] + b;
          if (t2 < v) v = t2;
        }
      }
      dIn[i] = v;
      if (v > maxDIn) maxDIn = v;
      if (x < mMinX) mMinX = x;
      if (x > mMaxX) mMaxX = x;
      if (y < mMinY) mMinY = y;
      if (y > mMaxY) mMaxY = y;
      nCount++;
      sx += x;
      sy += y;
      sxx += x * x;
      syy += y * y;
      sxy += x * y;
    }
  }
  if (mMaxX < mMinX || mMaxY < mMinY) {
    mMinX = 0;
    mMinY = 0;
    mMaxX = W - 1;
    mMaxY = H - 1;
  }

  let phi = 0;
  if (nCount > 0) {
    const mx = sx / nCount;
    const my = sy / nCount;
    const cxx = sxx / nCount - mx * mx;
    const cyy = syy / nCount - my * my;
    const cxy = sxy / nCount - mx * my;
    const tr = cxx + cyy;
    const det = cxx * cyy - cxy * cxy;
    const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    const l1 = tr / 2 + disc;
    const l2 = tr / 2 - disc;
    if (l1 / (l2 + 1e-6) > 1.15) {
      phi = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
    }
  }
  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);

  const measuredBandW = maxDIn > 0 ? maxDIn * 2.15 : fallbackBandW;
  const estBandW = clamp(measuredBandW, 8, 320);
  const halfR = Math.max(2.2, maxDIn > 0 ? maxDIn : estBandW * 0.45);

  // 2. Smooth inward SDF lightly so Photoshop spaced brush stamps yield clean curved normals & acrossDist
  const smoothTmp = new Float32Array(N);
  const smoothArr = (src: Float32Array, r: number): Float32Array => {
    const out = new Float32Array(N);
    const win = 2 * r + 1;
    const pad = r * 2 + 4;
    const ax0 = Math.max(0, mMinX - pad);
    const ax1 = Math.min(W - 1, mMaxX + pad);
    const ay0 = Math.max(0, mMinY - pad);
    const ay1 = Math.min(H - 1, mMaxY + pad);
    const hy0 = Math.max(0, ay0 - r);
    const hy1 = Math.min(H - 1, ay1 + r);

    for (let y = hy0; y <= hy1; y++) {
      const row = y * W;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += src[row + clamp(ax0 + k, 0, W - 1)];
      smoothTmp[row + ax0] = sum / win;
      for (let x = ax0 + 1; x <= ax1; x++) {
        sum += src[row + clamp(x + r, 0, W - 1)] - src[row + clamp(x - r - 1, 0, W - 1)];
        smoothTmp[row + x] = sum / win;
      }
    }
    for (let x = ax0; x <= ax1; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += smoothTmp[clamp(ay0 + k, 0, H - 1) * W + x];
      out[ay0 * W + x] = sum / win;
      for (let y = ay0 + 1; y <= ay1; y++) {
        sum += smoothTmp[clamp(y + r, 0, H - 1) * W + x] - smoothTmp[clamp(y - r - 1, 0, H - 1) * W + x];
        out[y * W + x] = sum / win;
      }
    }
    return out;
  };

  const sdfSmoothR = needOilFields ? clamp(Math.round(halfR * 0.14), 1, 4) : 1;
  const dInSdf = needOilFields ? smoothArr(dIn, sdfSmoothR) : dIn;

  // Local stroke tangent from smoothed inward SDF gradient rotated 90°, smoothed into curved flow
  const rawTx = new Float32Array(N);
  const rawTy = new Float32Array(N);
  const rawNx = needOilFields ? new Float32Array(N) : null;
  const rawNy = needOilFields ? new Float32Array(N) : null;
  const gMinY = Math.max(1, mMinY);
  const gMaxY = Math.min(H - 2, mMaxY);
  const gMinX = Math.max(1, mMinX);
  const gMaxX = Math.min(W - 2, mMaxX);
  for (let y = gMinY; y <= gMaxY; y++) {
    const row = y * W;
    for (let x = gMinX; x <= gMaxX; x++) {
      const i = row + x;
      if (!mask[i]) continue;
      const gx = (dInSdf[i + 1] - dInSdf[i - 1]) * 0.5;
      const gy = (dInSdf[i + W] - dInSdf[i - W]) * 0.5;
      const len = Math.hypot(gx, gy);
      if (len > 0.15) {
        const nx = gx / len;
        const ny = gy / len;
        if (rawNx && rawNy) {
          rawNx[i] = nx;
          rawNy[i] = ny;
        }
        // Tangent candidate (-ny, nx); align hemisphere consistently along global principal axis
        let tx = -ny;
        let ty = nx;
        if (tx * cosP + ty * sinP < 0) {
          tx = -tx;
          ty = -ty;
        }
        const edgeWeight = sstep(halfR * 0.95, 0, dInSdf[i]) * 0.85 + 0.15;
        rawTx[i] = tx * edgeWeight;
        rawTy[i] = ty * edgeWeight;
      } else {
        rawTx[i] = cosP * 0.15;
        rawTy[i] = sinP * 0.15;
      }
    }
  }

  const flowR = clamp(Math.round(halfR * 0.55), 3, 14);
  const sTx = smoothArr(rawTx, flowR);
  const sTy = smoothArr(rawTy, flowR);
  const flowX = new Float32Array(N);
  const flowY = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const len = Math.hypot(sTx[i], sTy[i]);
    if (len > 1e-4) {
      flowX[i] = sTx[i] / len;
      flowY[i] = sTy[i] / len;
    } else {
      flowX[i] = cosP;
      flowY[i] = sinP;
    }
  }

  // 3. Measure longitudinal extent + optional signed lateral coordinate (-1..+1 across stroke)
  let uMin = Infinity;
  let uMax = -Infinity;
  for (let y = mMinY; y <= mMaxY; y++) {
    const row = y * W;
    for (let x = mMinX; x <= mMaxX; x++) {
      if (!mask[row + x]) continue;
      const u = x * cosP + y * sinP;
      if (u < uMin) uMin = u;
      if (u > uMax) uMax = u;
    }
  }
  if (!Number.isFinite(uMin)) {
    uMin = 0;
    uMax = W;
  }
  const uSpan = Math.max(1, uMax - uMin);

  const alongProg = new Float32Array(N);
  let acrossDist: Float32Array;
  let oilAlphaMask: Float32Array;

  if (needOilFields && rawNx && rawNy) {
    const sideSignRaw = new Float32Array(N);
    for (let y = mMinY; y <= mMaxY; y++) {
      const row = y * W;
      for (let x = mMinX; x <= mMaxX; x++) {
        const i = row + x;
        if (!mask[i]) continue;
        const vx = -flowY[i];
        const vy = flowX[i];
        sideSignRaw[i] = rawNx[i] * vx + rawNy[i] * vy;
      }
    }
    const sideSignSmooth = smoothArr(sideSignRaw, Math.max(2, Math.round(flowR * 0.5)));

    acrossDist = new Float32Array(N);
    for (let y = 0; y < H; y++) {
      const row = y * W;
      const ySinP = y * sinP - uMin;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        alongProg[i] = clamp((x * cosP + ySinP) / uSpan, 0, 1);
        const sgn = sideSignSmooth[i] >= 0 ? -1 : 1;
        if (mask[i]) {
          const mag = clamp(1 - dInSdf[i] / halfR, 0, 1);
          acrossDist[i] = sgn * mag;
        } else {
          acrossDist[i] = sgn;
        }
      }
    }
    // 4a. Gently soften PS dab-spaced alpha perimeter for cohesive bristle-edge strokes
    oilAlphaMask = smoothArr(rawAlpha, clamp(Math.round(halfR * 0.12), 1, 3));
  } else {
    acrossDist = new Float32Array(0);
    oilAlphaMask = rawAlpha;
    for (let y = 0; y < H; y++) {
      const row = y * W;
      const ySinP = y * sinP - uMin;
      for (let x = 0; x < W; x++) {
        alongProg[row + x] = clamp((x * cosP + ySinP) / uSpan, 0, 1);
      }
    }
  }

  // 4b. Build dilated opMask so Gouache brush preserves stylus opacity without clipping outward SDF wobble/edge.
  const opMask = new Float32Array(N).fill(1);
  const distOut = new Float32Array(N);
  const nearA = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (mask[i]) {
      distOut[i] = 0;
      nearA[i] = clamp(rawAlpha[i], 0.08, 1);
    } else {
      distOut[i] = INF;
      nearA[i] = 1;
    }
  }
  for (let y = 0; y < H; y++) {
    const row = y * W;
    const prev = row - W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      let v = distOut[i];
      if (v === 0) continue;
      let na = nearA[i];
      if (x > 0) {
        if (distOut[i - 1] + a < v) { v = distOut[i - 1] + a; na = nearA[i - 1]; }
        if (y > 0 && distOut[prev + x - 1] + b < v) { v = distOut[prev + x - 1] + b; na = nearA[prev + x - 1]; }
      }
      if (y > 0) {
        if (distOut[prev + x] + a < v) { v = distOut[prev + x] + a; na = nearA[prev + x]; }
        if (x < W - 1 && distOut[prev + x + 1] + b < v) { v = distOut[prev + x + 1] + b; na = nearA[prev + x + 1]; }
      }
      distOut[i] = v;
      nearA[i] = na;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    const row = y * W;
    const next = row + W;
    for (let x = W - 1; x >= 0; x--) {
      const i = row + x;
      let v = distOut[i];
      if (v === 0) {
        opMask[i] = nearA[i];
        continue;
      }
      let na = nearA[i];
      if (x < W - 1) {
        if (distOut[i + 1] + a < v) { v = distOut[i + 1] + a; na = nearA[i + 1]; }
        if (y < H - 1 && distOut[next + x + 1] + b < v) { v = distOut[next + x + 1] + b; na = nearA[next + x + 1]; }
      }
      if (y < H - 1) {
        if (distOut[next + x] + a < v) { v = distOut[next + x] + a; na = nearA[next + x]; }
        if (x > 0 && distOut[next + x - 1] + b < v) { v = distOut[next + x - 1] + b; na = nearA[next + x - 1]; }
      }
      distOut[i] = v;
      nearA[i] = na;
      opMask[i] = na;
    }
  }

  return {
    oilAlphaMask,
    opMask,
    flowX,
    flowY,
    acrossDist,
    alongProg,
    strokeLen: Math.max(estBandW * 1.4, uSpan),
    bandW: estBandW,
    phi,
  };
}
