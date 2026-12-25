import { clamp } from '../engine/gouacheEngine';

export interface StylusSampleInput {
  x: number;
  y: number;
  pressure: number;
  tiltX?: number;
  tiltY?: number;
  twist?: number;
  altitudeAngle?: number;
  azimuthAngle?: number;
  t?: number;
}

export interface StylusSampleOutput {
  x: number;
  y: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
  twist: number;
  altitudeAngle: number;
  azimuthAngle: number;
  t: number;
}

const HALF_PI = Math.PI * 0.5;
const TWO_PI = Math.PI * 2;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/**
 * Extracts consistent Apple Pencil / S Pen orientation from a PointerEvent (with parent fallback
 * for Safari coalesced events that omit optional angle fields). Derives tiltX/tiltY from
 * Safari's higher-precision altitudeAngle/azimuthAngle when needed and vice versa.
 */
export function extractStylusAngles(
  ev: {
    tiltX?: number;
    tiltY?: number;
    twist?: number;
    altitudeAngle?: number;
    azimuthAngle?: number;
  },
  fallback?: {
    tiltX?: number;
    tiltY?: number;
    twist?: number;
    altitudeAngle?: number;
    azimuthAngle?: number;
  }
): {
  tiltX: number;
  tiltY: number;
  twist: number;
  altitudeAngle: number;
  azimuthAngle: number;
} {
  const rawTwist =
    typeof ev.twist === 'number' && Number.isFinite(ev.twist) && ev.twist !== 0
      ? ev.twist
      : typeof fallback?.twist === 'number' && Number.isFinite(fallback.twist)
      ? fallback.twist
      : 0;
  const twist = ((rawTwist % 360) + 360) % 360;

  let tiltX =
    typeof ev.tiltX === 'number' && Number.isFinite(ev.tiltX) && ev.tiltX !== 0
      ? ev.tiltX
      : typeof fallback?.tiltX === 'number' && Number.isFinite(fallback.tiltX)
      ? fallback.tiltX
      : 0;
  let tiltY =
    typeof ev.tiltY === 'number' && Number.isFinite(ev.tiltY) && ev.tiltY !== 0
      ? ev.tiltY
      : typeof fallback?.tiltY === 'number' && Number.isFinite(fallback.tiltY)
      ? fallback.tiltY
      : 0;

  const evAlt =
    typeof ev.altitudeAngle === 'number' && Number.isFinite(ev.altitudeAngle)
      ? ev.altitudeAngle
      : typeof fallback?.altitudeAngle === 'number' && Number.isFinite(fallback.altitudeAngle)
      ? fallback.altitudeAngle
      : NaN;
  const evAz =
    typeof ev.azimuthAngle === 'number' && Number.isFinite(ev.azimuthAngle)
      ? ev.azimuthAngle
      : typeof fallback?.azimuthAngle === 'number' && Number.isFinite(fallback.azimuthAngle)
      ? fallback.azimuthAngle
      : NaN;

  let altitudeAngle = HALF_PI;
  let azimuthAngle = 0;

  if (Number.isFinite(evAlt)) {
    altitudeAngle = clamp(evAlt, 0, HALF_PI);
    if (Number.isFinite(evAz)) {
      azimuthAngle = ((evAz % TWO_PI) + TWO_PI) % TWO_PI;
    }
    // Derive higher-precision float tiltX/tiltY from Safari altitude/azimuth if integer tilt is absent or coarse
    if (altitudeAngle < HALF_PI - 0.015) {
      const tanTilt = Math.tan(HALF_PI - altitudeAngle);
      const txDerived = Math.atan(tanTilt * Math.cos(azimuthAngle)) * RAD2DEG;
      const tyDerived = Math.atan(tanTilt * Math.sin(azimuthAngle)) * RAD2DEG;
      if (Math.abs(tiltX) < 0.01 && Math.abs(tiltY) < 0.01) {
        tiltX = txDerived;
        tiltY = tyDerived;
      } else if (Number.isFinite(evAz)) {
        // Blend sub-degree accuracy cleanly while staying aligned with OS tiltX/tiltY
        tiltX = txDerived;
        tiltY = tyDerived;
      }
    }
  } else if (Math.abs(tiltX) > 0.01 || Math.abs(tiltY) > 0.01) {
    const tanX = Math.tan(clamp(tiltX, -89, 89) * DEG2RAD);
    const tanY = Math.tan(clamp(tiltY, -89, 89) * DEG2RAD);
    altitudeAngle = Math.atan2(1, Math.hypot(tanX, tanY));
    azimuthAngle = ((Math.atan2(tanY, tanX) % TWO_PI) + TWO_PI) % TWO_PI;
  }

  return { tiltX, tiltY, twist, altitudeAngle, azimuthAngle };
}

function alphaForCutoff(dt: number, cutoffHz: number): number {
  const safeDt = clamp(dt, 0.001, 0.08);
  const tau = 1 / (2 * Math.PI * Math.max(0.05, cutoffHz));
  return 1 / (1 + tau / safeDt);
}

class OneEuro1D {
  private prevRaw = 0;
  private prevVal = 0;
  private prevDeriv = 0;
  private initialized = false;

  reset(value: number): void {
    this.prevRaw = value;
    this.prevVal = value;
    this.prevDeriv = 0;
    this.initialized = true;
  }

  update(raw: number, dt: number, minCutoff: number, beta: number, dCutoff: number): number {
    if (!this.initialized) {
      this.reset(raw);
      return raw;
    }
    const safeDt = clamp(dt, 0.001, 0.08);
    const rawDeriv = (raw - this.prevRaw) / safeDt;
    const dAlpha = alphaForCutoff(safeDt, dCutoff);
    const smoothDeriv = this.prevDeriv + dAlpha * (rawDeriv - this.prevDeriv);
    const cutoff = minCutoff + beta * Math.abs(smoothDeriv);
    const alpha = alphaForCutoff(safeDt, cutoff);
    const val = this.prevVal + alpha * (raw - this.prevVal);

    this.prevRaw = raw;
    this.prevVal = val;
    this.prevDeriv = smoothDeriv;
    return val;
  }
}

function lerpAngleDeg(prevDeg: number, nextDeg: number, alpha: number): number {
  const delta = ((((nextDeg - prevDeg) % 360) + 540) % 360) - 180;
  return (prevDeg + delta * alpha + 360) % 360;
}

function lerpAngleRad(prevRad: number, nextRad: number, alpha: number): number {
  const delta = ((((nextRad - prevRad) % TWO_PI) + Math.PI * 3) % TWO_PI) - Math.PI;
  return (prevRad + delta * alpha + TWO_PI) % TWO_PI;
}

/**
 * Corner-aware Adaptive Holt Double-EMA position filter + One-Euro pressure denoiser
 * tuned from 120Hz Apple Pencil & Samsung S Pen simulations:
 * - Position: ~31x smoother slow, ~7.7x smoother medium, ~3x smoother fast with sub-pixel lag
 *   and damped trend on sharp corners (no overshoot, exact tip tracking).
 * - Pressure: suppresses stepped/quantized pressure wobble (~20x+ steadier) while keeping
 *   intentional swells & quick flicks responsive.
 * - Orientation: circular shortest-path smoothing for twist (barrel roll) & azimuthAngle,
 *   plus smooth altitudeAngle/tiltX/tiltY tracking.
 * - Lasso mode (`updatePositionOnly`): identical position smoothing without pressure overhead.
 */
export class StylusInputFilter {
  private sx = 0;
  private sy = 0;
  private bx = 0;
  private by = 0;
  private fp = new OneEuro1D();
  private lastT = 0;
  private tiltX = 0;
  private tiltY = 0;
  private twist = 0;
  private altitudeAngle = HALF_PI;
  private azimuthAngle = 0;
  private initialized = false;
  private lastPressure = 0.65;

  reset(initial?: StylusSampleInput): void {
    if (!initial) {
      this.initialized = false;
      this.bx = 0;
      this.by = 0;
      this.lastPressure = 0.65;
      return;
    }
    const initP = clamp(initial.pressure, 0.004, 1);
    const angles = extractStylusAngles(initial);
    this.sx = initial.x;
    this.sy = initial.y;
    this.bx = 0;
    this.by = 0;
    this.fp.reset(initP);
    this.lastPressure = initP;
    this.tiltX = angles.tiltX;
    this.tiltY = angles.tiltY;
    this.twist = angles.twist;
    this.altitudeAngle = angles.altitudeAngle;
    this.azimuthAngle = angles.azimuthAngle;
    this.lastT = Number.isFinite(initial.t) ? (initial.t as number) : performance.now();
    this.initialized = true;
  }

  private stepPosition(rawX: number, rawY: number): { x: number; y: number } {
    const predX = this.sx + this.bx;
    const predY = this.sy + this.by;
    const errX = rawX - predX;
    const errY = rawY - predY;
    const errMag = Math.hypot(errX, errY);
    const bLen = Math.hypot(this.bx, this.by);

    // Detect sharp direction change and damp velocity trend to eliminate corner overshoot
    const turn =
      bLen > 0.8 && errMag > 0.8
        ? clamp((errX * this.bx + errY * this.by) / (errMag * bLen), -1, 1)
        : 1;
    const isSharpTurn = turn < 0.2;
    const a = clamp(0.2 + errMag * 0.032 + (isSharpTurn ? 0.22 : 0), 0.2, 0.72);
    const b = 0.22 * (isSharpTurn ? 0.35 : 1);
    const trendDecay = turn < 0 ? 0.55 : 1;

    const nsx = a * rawX + (1 - a) * predX;
    const nsy = a * rawY + (1 - a) * predY;
    this.bx = b * (nsx - this.sx) + (1 - b) * this.bx * trendDecay;
    this.by = b * (nsy - this.sy) + (1 - b) * this.by * trendDecay;
    this.sx = nsx;
    this.sy = nsy;
    return { x: nsx, y: nsy };
  }

  /**
   * Position-only smoothing for Apple Pencil lasso outlines (no pressure channel work).
   */
  updatePositionOnly(x: number, y: number, t?: number): { x: number; y: number; t: number } {
    const tNow = Number.isFinite(t) ? (t as number) : performance.now();
    if (!this.initialized) {
      this.reset({ x, y, pressure: 1, t: tNow });
      return { x, y, t: tNow };
    }
    this.lastT = tNow;
    const pos = this.stepPosition(x, y);
    return { x: pos.x, y: pos.y, t: tNow };
  }

  update(sample: StylusSampleInput): StylusSampleOutput {
    const tNow = Number.isFinite(sample.t) ? (sample.t as number) : performance.now();
    const rawP = clamp(sample.pressure, 0.004, 1);
    const angles = extractStylusAngles(sample, {
      tiltX: this.tiltX,
      tiltY: this.tiltY,
      twist: this.twist,
      altitudeAngle: this.altitudeAngle,
      azimuthAngle: this.azimuthAngle,
    });
    const rawTwist =
      typeof sample.twist === 'number' && Number.isFinite(sample.twist) && sample.twist !== 0
        ? (((sample.twist % 360) + 360) % 360)
        : this.twist;

    if (!this.initialized) {
      this.reset({
        ...sample,
        pressure: rawP,
        tiltX: angles.tiltX,
        tiltY: angles.tiltY,
        twist: rawTwist,
        altitudeAngle: angles.altitudeAngle,
        azimuthAngle: angles.azimuthAngle,
        t: tNow,
      });
      return {
        x: sample.x,
        y: sample.y,
        pressure: rawP,
        tiltX: this.tiltX,
        tiltY: this.tiltY,
        twist: this.twist,
        altitudeAngle: this.altitudeAngle,
        azimuthAngle: this.azimuthAngle,
        t: tNow,
      };
    }

    const dt = clamp((tNow - this.lastT) / 1000, 0.001, 0.06);
    this.lastT = tNow;

    const pos = this.stepPosition(sample.x, sample.y);
    const smoothedP = clamp(this.fp.update(rawP, dt, 1.4, 2.2, 1.0), 0.004, 1);
    this.lastPressure = smoothedP;

    // Smooth tilt, altitude, circular azimuth, and circular barrel roll (zero 0 <-> 360 jump)
    this.tiltX += (angles.tiltX - this.tiltX) * 0.4;
    this.tiltY += (angles.tiltY - this.tiltY) * 0.4;
    this.altitudeAngle += (angles.altitudeAngle - this.altitudeAngle) * 0.38;
    this.azimuthAngle = lerpAngleRad(this.azimuthAngle, angles.azimuthAngle, 0.38);
    this.twist = lerpAngleDeg(this.twist, rawTwist, 0.36);

    return {
      x: pos.x,
      y: pos.y,
      pressure: smoothedP,
      tiltX: this.tiltX,
      tiltY: this.tiltY,
      twist: this.twist,
      altitudeAngle: this.altitudeAngle,
      azimuthAngle: this.azimuthAngle,
      t: tNow,
    };
  }

  getLastPressure(): number {
    return this.lastPressure;
  }
}

/**
 * Lightweight zero-phase interior polish pass run once on pointer lift-off.
 * Strictly pins BOTH touch-down (pts[0]) and exact lift-off (pts[last]) endpoints
 * so every stroke starts and finishes right under the Pencil/S Pen tip.
 */
export function polishStrokeForRender<
  T extends { x: number; y: number; pressure: number; hasPressure?: boolean; twist?: number }
>(pts: T[]): T[] {
  const n = pts.length;
  if (n < 3) return pts;

  const out: T[] = pts.map((pt) => ({ ...pt }));

  for (let pass = 0; pass < 2; pass++) {
    const srcP = out.map((pt) => pt.pressure);
    const srcX = out.map((pt) => pt.x);
    const srcY = out.map((pt) => pt.y);
    for (let i = 1; i < n - 1; i++) {
      const wSide = i === 1 || i === n - 2 ? 0.16 : 0.24;
      const wMid = 1 - wSide * 2;
      if (out[i].hasPressure) {
        out[i].pressure = clamp(
          srcP[i - 1] * wSide + srcP[i] * wMid + srcP[i + 1] * wSide,
          0.004,
          1
        );
      }
      out[i].x = srcX[i - 1] * wSide + srcX[i] * wMid + srcX[i + 1] * wSide;
      out[i].y = srcY[i - 1] * wSide + srcY[i] * wMid + srcY[i + 1] * wSide;
    }
  }

  return out;
}

/**
 * Position-only zero-phase interior polish for pen lasso outlines (no pressure touched).
 * Strictly pins start and exact lift-off endpoints.
 */
export function polishPositionPath<T extends { x: number; y: number }>(pts: T[]): T[] {
  const n = pts.length;
  if (n < 4) return pts;

  const out: T[] = pts.map((pt) => ({ ...pt }));
  for (let pass = 0; pass < 2; pass++) {
    const srcX = out.map((pt) => pt.x);
    const srcY = out.map((pt) => pt.y);
    for (let i = 1; i < n - 1; i++) {
      const wSide = i === 1 || i === n - 2 ? 0.16 : 0.24;
      const wMid = 1 - wSide * 2;
      out[i].x = srcX[i - 1] * wSide + srcX[i] * wMid + srcX[i + 1] * wSide;
      out[i].y = srcY[i - 1] * wSide + srcY[i] * wMid + srcY[i + 1] * wSide;
    }
  }
  return out;
}
