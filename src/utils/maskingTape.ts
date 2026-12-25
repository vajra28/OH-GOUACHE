import { clamp } from '../engine/gouacheEngine';
import { Point2D } from '../types/studio';

export type MaskingTapeMode = 'strip' | 'curved' | 'outside';

export interface MaskingTapeStrip {
  id: string;
  mode: MaskingTapeMode;
  points: Point2D[];
  width: number;
  seed: number;
}

export interface MaskingTapeBuffers {
  visualCanvas: HTMLCanvasElement;
  protectionMask: Uint8Array; // 0 = open paintable canvas, 255 = covered by masking tape
}

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function hash2(x: number, y: number, seed: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smoothNoise1D(t: number, seed: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  const a = hash1(i + seed * 19.31);
  const b = hash1(i + 1 + seed * 19.31);
  return a + (b - a) * u;
}

function smoothNoise2D(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const n00 = hash2(xi, yi, seed);
  const n10 = hash2(xi + 1, yi, seed);
  const n01 = hash2(xi, yi + 1, seed);
  const n11 = hash2(xi + 1, yi + 1, seed);
  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

// Seamless 256x256 cobalt-blue crepe painter's tape grain texture matching reference
let cachedCrepeTileCanvas: HTMLCanvasElement | null = null;

function getCrepeTileCanvas(): HTMLCanvasElement {
  if (cachedCrepeTileCanvas) return cachedCrepeTileCanvas;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const img = ctx.createImageData(size, size);
  const d = img.data;

  const pVal = (x: number, y: number, periodX: number, periodY: number, seed: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const x0 = ((xi % periodX) + periodX) % periodX;
    const x1 = (x0 + 1) % periodX;
    const y0 = ((yi % periodY) + periodY) % periodY;
    const y1 = (y0 + 1) % periodY;
    const n00 = hash2(x0, y0, seed);
    const n10 = hash2(x1, y0, seed);
    const n01 = hash2(x0, y1, seed);
    const n11 = hash2(x1, y1, seed);
    return (n00 + (n10 - n00) * u) * (1 - v) + (n01 + (n11 - n01) * u) * v;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Transverse crepe wrinkles (tight perpendicular crinkles along x = tape axis, broader along y = tape width)
      const warp = (pVal(x / 16, y / 16, 16, 16, 3.1) - 0.5) * 3.4;
      const crepe1 = Math.sin(((x + warp) / size) * Math.PI * 2 * 44);
      const crepe2 = pVal(x / 2.6, y / 14, 98, 18, 7.4) - 0.5;
      const crepe3 = pVal(x / 5.2, y / 28, 49, 9, 13.7) - 0.5;
      const fiber = hash2(x, y, 41.9) - 0.5;
      const broadMottle = pVal(x / 32, y / 32, 8, 8, 22.3) - 0.5;

      // Crinkle lighting relief (-1..+1)
      const relief = clamp(
        crepe1 * 0.24 + crepe2 * 0.55 + crepe3 * 0.36 + fiber * 0.16 + broadMottle * 0.22,
        -1,
        1
      );

      // Authentic cobalt-blue 3M/painter's crepe tape palette (#195ec6 .. #3482e4)
      const baseR = 32;
      const baseG = 104;
      const baseB = 208;

      const r = clamp(Math.round(baseR + relief * 24 + (relief > 0.35 ? (relief - 0.35) * 26 : 0)), 10, 118);
      const g = clamp(Math.round(baseG + relief * 30 + (relief > 0.35 ? (relief - 0.35) * 24 : 0)), 52, 186);
      const b = clamp(Math.round(baseB + relief * 26 - (relief < -0.35 ? (-relief - 0.35) * 18 : 0)), 135, 250);

      const o = (y * size + x) * 4;
      d[o] = r;
      d[o + 1] = g;
      d[o + 2] = b;
      d[o + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  cachedCrepeTileCanvas = c;
  return c;
}

function buildStraightStripPolygon(
  p0: Point2D,
  p1: Point2D,
  width: number,
  seed: number
): { pts: Point2D[]; angle: number; length: number } {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const length = Math.max(8, Math.hypot(dx, dy));
  const ux = length > 0.001 ? dx / length : 1;
  const uy = length > 0.001 ? dy / length : 0;
  const nx = -uy;
  const ny = ux;
  const angle = Math.atan2(dy, dx);
  const halfW = Math.max(6, width * 0.5);

  const longSteps = clamp(Math.ceil(length / 5), 6, 360);
  const endSteps = clamp(Math.ceil(width / 4), 6, 48);

  const startSlant = (hash1(seed + 1.7) - 0.5) * Math.min(22, width * 0.22);
  const endSlant = (hash1(seed + 4.9) - 0.5) * Math.min(22, width * 0.22);
  const bowAmp = (hash1(seed + 9.2) - 0.5) * Math.min(3.2, length * 0.007);

  const pts: Point2D[] = [];

  // 1. Top long edge (p0 -> p1) with subtle paper flex & crepe tooth
  for (let i = 0; i <= longSteps; i++) {
    const t = i / longSteps;
    const s = t * length;
    const flex = Math.sin(t * Math.PI) * bowAmp;
    const crepeWave = (smoothNoise1D(s * 0.14, seed + 11) - 0.5) * 1.45;
    const microTooth = (smoothNoise1D(s * 0.65, seed + 23) - 0.5) * 0.75;
    const offN = -halfW + flex + crepeWave + microTooth;
    pts.push({
      x: p0.x + ux * s + nx * offN,
      y: p0.y + uy * s + ny * offN,
    });
  }

  // 2. Torn right/end edge (top -> bottom)
  for (let j = 1; j < endSteps; j++) {
    const v = j / endSteps;
    const uNorm = v * 2 - 1;
    const tearJagged =
      (smoothNoise1D(v * 7.5, seed + 37) - 0.5) * Math.min(18, width * 0.16) +
      (smoothNoise1D(v * 21.0, seed + 51) - 0.5) * 4.4 +
      (hash1(seed + j * 3.17) - 0.5) * 2.0;
    const offU = length + uNorm * endSlant + tearJagged;
    const offN = uNorm * halfW;
    pts.push({
      x: p0.x + ux * offU + nx * offN,
      y: p0.y + uy * offU + ny * offN,
    });
  }

  // 3. Bottom long edge (p1 -> p0)
  for (let i = longSteps; i >= 0; i--) {
    const t = i / longSteps;
    const s = t * length;
    const flex = Math.sin(t * Math.PI) * bowAmp;
    const crepeWave = (smoothNoise1D(s * 0.14, seed + 67) - 0.5) * 1.45;
    const microTooth = (smoothNoise1D(s * 0.65, seed + 79) - 0.5) * 0.75;
    const offN = halfW + flex + crepeWave + microTooth;
    pts.push({
      x: p0.x + ux * s + nx * offN,
      y: p0.y + uy * s + ny * offN,
    });
  }

  // 4. Torn left/start edge (bottom -> top)
  for (let j = endSteps - 1; j >= 1; j--) {
    const v = j / endSteps;
    const uNorm = v * 2 - 1;
    const tearJagged =
      (smoothNoise1D(v * 7.5, seed + 93) - 0.5) * Math.min(18, width * 0.16) +
      (smoothNoise1D(v * 21.0, seed + 107) - 0.5) * 4.4 +
      (hash1(seed + j * 5.41) - 0.5) * 2.0;
    const offU = uNorm * startSlant + tearJagged;
    const offN = uNorm * halfW;
    pts.push({
      x: p0.x + ux * offU + nx * offN,
      y: p0.y + uy * offU + ny * offN,
    });
  }

  return { pts, angle, length };
}

function resamplePolyline(points: Point2D[], stepPx: number): Point2D[] {
  if (points.length <= 2) return points;
  const out: Point2D[] = [points[0]];
  let accum = 0;
  let prev = points[0];
  for (let i = 1; i < points.length; i++) {
    const cur = points[i];
    const segLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    if (segLen < 0.01) continue;
    let walked = 0;
    while (accum + (segLen - walked) >= stepPx) {
      const need = stepPx - accum;
      walked += need;
      const t = walked / segLen;
      const np = { x: prev.x + (cur.x - prev.x) * t, y: prev.y + (cur.y - prev.y) * t };
      out.push(np);
      accum = 0;
    }
    accum += segLen - walked;
    prev = cur;
  }
  const last = points[points.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(last.x - tail.x, last.y - tail.y) > 0.5) {
    out.push(last);
  }
  return out;
}

function buildCurvedRibbonPolygon(
  rawPoints: Point2D[],
  width: number,
  seed: number
): { pts: Point2D[]; angle: number; length: number } {
  const ptsResampled = resamplePolyline(rawPoints, 5);
  if (ptsResampled.length < 2) {
    return buildStraightStripPolygon(
      rawPoints[0],
      { x: rawPoints[0].x + 12, y: rawPoints[0].y },
      width,
      seed
    );
  }
  const halfW = Math.max(6, width * 0.5);
  const n = ptsResampled.length;
  const leftSide: Point2D[] = [];
  const rightSide: Point2D[] = [];
  let totalLen = 0;

  const tangents: Point2D[] = [];
  for (let i = 0; i < n; i++) {
    const a = ptsResampled[Math.max(0, i - 1)];
    const b = ptsResampled[Math.min(n - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    tangents.push({ x: dx / l, y: dy / l });
  }

  for (let i = 0; i < n; i++) {
    if (i > 0) {
      totalLen += Math.hypot(
        ptsResampled[i].x - ptsResampled[i - 1].x,
        ptsResampled[i].y - ptsResampled[i - 1].y
      );
    }
    const tx = tangents[i].x;
    const ty = tangents[i].y;
    const nx = -ty;
    const ny = tx;

    const wA = (smoothNoise1D(totalLen * 0.14, seed + 17) - 0.5) * 1.45 + (smoothNoise1D(totalLen * 0.6, seed + 29) - 0.5) * 0.7;
    const wB = (smoothNoise1D(totalLen * 0.14, seed + 71) - 0.5) * 1.45 + (smoothNoise1D(totalLen * 0.6, seed + 83) - 0.5) * 0.7;

    leftSide.push({
      x: ptsResampled[i].x + nx * (-halfW + wA),
      y: ptsResampled[i].y + ny * (-halfW + wA),
    });
    rightSide.push({
      x: ptsResampled[i].x + nx * (halfW + wB),
      y: ptsResampled[i].y + ny * (halfW + wB),
    });
  }

  const poly: Point2D[] = [...leftSide];
  const endSteps = clamp(Math.ceil(width / 4), 6, 48);
  const endCenter = ptsResampled[n - 1];
  const endT = tangents[n - 1];
  const endN = { x: -endT.y, y: endT.x };
  const endSlant = (hash1(seed + 4.9) - 0.5) * Math.min(22, width * 0.16);

  for (let j = 1; j < endSteps; j++) {
    const v = j / endSteps;
    const uNorm = v * 2 - 1;
    const tear =
      (smoothNoise1D(v * 7.5, seed + 37) - 0.5) * Math.min(18, width * 0.16) +
      (smoothNoise1D(v * 20.0, seed + 51) - 0.5) * 4.4;
    const offU = uNorm * endSlant + tear;
    poly.push({
      x: endCenter.x + endT.x * offU + endN.x * (uNorm * halfW),
      y: endCenter.y + endT.y * offU + endN.y * (uNorm * halfW),
    });
  }

  for (let i = rightSide.length - 1; i >= 0; i--) {
    poly.push(rightSide[i]);
  }

  const startCenter = ptsResampled[0];
  const startT = tangents[0];
  const startN = { x: -startT.y, y: startT.x };
  const startSlant = (hash1(seed + 1.7) - 0.5) * Math.min(22, width * 0.16);
  for (let j = endSteps - 1; j >= 1; j--) {
    const v = j / endSteps;
    const uNorm = v * 2 - 1;
    const tear =
      (smoothNoise1D(v * 7.5, seed + 93) - 0.5) * Math.min(18, width * 0.16) +
      (smoothNoise1D(v * 20.0, seed + 107) - 0.5) * 4.4;
    const offU = uNorm * startSlant + tear;
    poly.push({
      x: startCenter.x + startT.x * offU + startN.x * (uNorm * halfW),
      y: startCenter.y + startT.y * offU + startN.y * (uNorm * halfW),
    });
  }

  const angle = Math.atan2(
    ptsResampled[n - 1].y - ptsResampled[0].y,
    ptsResampled[n - 1].x - ptsResampled[0].x
  );
  return { pts: poly, angle, length: Math.max(8, totalLen) };
}

function buildPerturbedLoopPoints(points: Point2D[], seed: number): Point2D[] {
  const resampled = resamplePolyline([...points, points[0]], 4);
  if (resampled.length < 3) return points;
  const out: Point2D[] = [];
  let arc = 0;
  for (let i = 0; i < resampled.length; i++) {
    const a = resampled[(i - 1 + resampled.length) % resampled.length];
    const b = resampled[(i + 1) % resampled.length];
    const p = resampled[i];
    if (i > 0) arc += Math.hypot(p.x - resampled[i - 1].x, p.y - resampled[i - 1].y);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const offset =
      (smoothNoise1D(arc * 0.16, seed + 19) - 0.5) * 1.6 +
      (smoothNoise1D(arc * 0.65, seed + 47) - 0.5) * 0.8;
    out.push({ x: p.x + nx * offset, y: p.y + ny * offset });
  }
  return out;
}

function tracePolygonPath(ctx: CanvasRenderingContext2D, pts: Point2D[]) {
  if (pts.length === 0) return;
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
}

function drawCrepeDetailsInClip(
  ctx: CanvasRenderingContext2D,
  angle: number,
  seed: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  tileCanvas: HTMLCanvasElement
) {
  const pat = ctx.createPattern(tileCanvas, 'repeat');
  if (pat) {
    const mat = new DOMMatrix();
    const ox = (hash1(seed + 3.3) - 0.5) * 180;
    const oy = (hash1(seed + 8.1) - 0.5) * 180;
    mat.translateSelf(ox, oy);
    mat.rotateSelf((angle * 180) / Math.PI);
    const sc = 0.82 + hash1(seed + 14.2) * 0.28;
    mat.scaleSelf(sc, sc);
    pat.setTransform(mat);
    ctx.fillStyle = pat;
    ctx.fillRect(minX - 4, minY - 4, maxX - minX + 8, maxY - minY + 8);
  } else {
    ctx.fillStyle = '#2068ce';
    ctx.fillRect(minX - 4, minY - 4, maxX - minX + 8, maxY - minY + 8);
  }

  // Subtle diagonal handling fold creases (matching reference image creases)
  const w = maxX - minX;
  const h = maxY - minY;
  const creaseCount = w + h > 420 ? 3 : 2;
  for (let k = 0; k < creaseCount; k++) {
    if (hash1(seed + k * 17.3 + 5.1) < 0.25) continue;
    const cx = minX + (0.18 + 0.64 * hash1(seed + k * 19.7)) * w;
    const cy = minY + (0.18 + 0.64 * hash1(seed + k * 29.3)) * h;
    const cAng = angle + (hash1(seed + k * 41.1) > 0.5 ? 0.55 : -0.62) + (hash1(seed + k * 7.7) - 0.5) * 0.25;
    const cLen = Math.max(w, h) * 0.45 + 60;
    const ux = Math.cos(cAng);
    const uy = Math.sin(cAng);
    const nx = -uy;
    const ny = ux;

    ctx.strokeStyle = 'rgba(10, 32, 82, 0.22)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(cx - ux * cLen, cy - uy * cLen);
    ctx.lineTo(cx + ux * cLen, cy + uy * cLen);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(130, 185, 255, 0.16)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - ux * cLen + nx * 1.8, cy - uy * cLen + ny * 1.8);
    ctx.lineTo(cx + ux * cLen + nx * 1.8, cy + uy * cLen + ny * 1.8);
    ctx.stroke();
  }
}

export function drawLiveTapePreview(
  ctx: CanvasRenderingContext2D,
  mode: MaskingTapeMode,
  points: Point2D[],
  width: number,
  seed: number
) {
  if (points.length === 0) return;
  const tile = getCrepeTileCanvas();

  ctx.save();
  ctx.globalAlpha = 0.82;
  if (mode === 'outside') {
    if (points.length >= 2) {
      ctx.strokeStyle = 'rgba(42, 128, 240, 0.95)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      if (points.length >= 3) ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);

      if (points.length >= 3) {
        ctx.fillStyle = 'rgba(26, 98, 208, 0.22)';
        ctx.beginPath();
        points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  const poly =
    mode === 'curved' && points.length >= 2
      ? buildCurvedRibbonPolygon(points, width, seed)
      : points.length >= 2
      ? buildStraightStripPolygon(points[0], points[points.length - 1], width, seed)
      : buildStraightStripPolygon(points[0], { x: points[0].x + 2, y: points[0].y }, width, seed);

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of poly.pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }

  ctx.beginPath();
  tracePolygonPath(ctx, poly.pts);
  ctx.clip();
  drawCrepeDetailsInClip(ctx, poly.angle, seed, minX, minY, maxX, maxY, tile);
  ctx.restore();
}

let cachedStripScratch: HTMLCanvasElement | null = null;
let cachedMaskScratch: HTMLCanvasElement | null = null;

export function buildMaskingTapeBuffers(
  strips: MaskingTapeStrip[],
  docW: number,
  docH: number,
  targetVisualCanvas?: HTMLCanvasElement | null
): MaskingTapeBuffers {
  const visualCanvas = targetVisualCanvas ?? document.createElement('canvas');
  if (strips.length === 0) {
    if (visualCanvas.width !== 1) visualCanvas.width = 1;
    if (visualCanvas.height !== 1) visualCanvas.height = 1;
    return { visualCanvas, protectionMask: new Uint8Array(0) };
  }
  if (visualCanvas.width !== docW) visualCanvas.width = docW;
  if (visualCanvas.height !== docH) visualCanvas.height = docH;
  const vctx = visualCanvas.getContext('2d');
  vctx?.clearRect(0, 0, docW, docH);

  const protectionMask = new Uint8Array(docW * docH);
  if (!vctx) {
    return { visualCanvas, protectionMask };
  }

  if (!cachedStripScratch) cachedStripScratch = document.createElement('canvas');
  if (cachedStripScratch.width !== docW) cachedStripScratch.width = docW;
  if (cachedStripScratch.height !== docH) cachedStripScratch.height = docH;
  const sctx = cachedStripScratch.getContext('2d');

  if (!cachedMaskScratch) cachedMaskScratch = document.createElement('canvas');
  if (cachedMaskScratch.width !== docW) cachedMaskScratch.width = docW;
  if (cachedMaskScratch.height !== docH) cachedMaskScratch.height = docH;
  const mctx = cachedMaskScratch.getContext('2d', { willReadFrequently: true });

  if (!sctx || !mctx) {
    return { visualCanvas, protectionMask };
  }

  mctx.clearRect(0, 0, docW, docH);
  const tile = getCrepeTileCanvas();

  for (const strip of strips) {
    if (strip.points.length < 2) continue;

    if (strip.mode === 'outside') {
      if (strip.points.length < 3) continue;
      const holePts = buildPerturbedLoopPoints(strip.points, strip.seed);

      // 1. Visual masked exterior sheet (realistic crinkled painter's tape film outside the drawn loop)
      sctx.clearRect(0, 0, docW, docH);
      sctx.save();
      sctx.beginPath();
      sctx.rect(0, 0, docW, docH);
      sctx.moveTo(holePts[0].x, holePts[0].y);
      for (let i = 1; i < holePts.length; i++) {
        sctx.lineTo(holePts[i].x, holePts[i].y);
      }
      sctx.closePath();
      sctx.clip('evenodd');
      drawCrepeDetailsInClip(sctx, 0.08, strip.seed, 0, 0, docW, docH, tile);
      // Subtle paper rim highlight right around the interior cutout edge
      sctx.strokeStyle = 'rgba(175, 215, 255, 0.35)';
      sctx.lineWidth = 2.2;
      sctx.beginPath();
      tracePolygonPath(sctx, holePts);
      sctx.stroke();
      sctx.restore();

      vctx.save();
      vctx.shadowColor = 'rgba(6, 16, 40, 0.24)';
      vctx.shadowBlur = 4;
      vctx.shadowOffsetX = 1.2;
      vctx.shadowOffsetY = 1.8;
      vctx.globalAlpha = 0.89;
      vctx.drawImage(cachedStripScratch, 0, 0);
      vctx.restore();

      // 2. Protection mask (pure alpha without shadow bleed)
      mctx.save();
      mctx.fillStyle = '#000000';
      mctx.beginPath();
      mctx.rect(0, 0, docW, docH);
      mctx.moveTo(holePts[0].x, holePts[0].y);
      for (let i = 1; i < holePts.length; i++) {
        mctx.lineTo(holePts[i].x, holePts[i].y);
      }
      mctx.closePath();
      mctx.fill('evenodd');
      mctx.restore();
      continue;
    }

    const poly =
      strip.mode === 'curved'
        ? buildCurvedRibbonPolygon(strip.points, strip.width, strip.seed)
        : buildStraightStripPolygon(
            strip.points[0],
            strip.points[strip.points.length - 1],
            strip.width,
            strip.seed
          );

    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const p of poly.pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const bx = clamp(Math.floor(minX) - 6, 0, docW);
    const by = clamp(Math.floor(minY) - 6, 0, docH);
    const bx1 = clamp(Math.ceil(maxX) + 6, bx, docW);
    const by1 = clamp(Math.ceil(maxY) + 6, by, docH);
    const bw = bx1 - bx;
    const bh = by1 - by;
    if (bw <= 0 || bh <= 0) continue;

    // 1. Render crisp crepe strip into scratch, then composite onto visualCanvas with semi-translucency + shadow
    sctx.clearRect(bx, by, bw, bh);
    sctx.save();
    sctx.beginPath();
    tracePolygonPath(sctx, poly.pts);
    sctx.clip();
    drawCrepeDetailsInClip(sctx, poly.angle, strip.seed, minX, minY, maxX, maxY, tile);
    // Subtle top/edge paper rim sheen
    sctx.strokeStyle = 'rgba(180, 218, 255, 0.24)';
    sctx.lineWidth = 1.4;
    sctx.beginPath();
    tracePolygonPath(sctx, poly.pts);
    sctx.stroke();
    sctx.restore();

    vctx.save();
    vctx.shadowColor = 'rgba(6, 16, 40, 0.24)';
    vctx.shadowBlur = 3.5;
    vctx.shadowOffsetX = 1.2;
    vctx.shadowOffsetY = 1.6;
    vctx.globalAlpha = 0.90; // Semi-translucent so crossed/overlapping strips visibly layer & darken
    vctx.drawImage(cachedStripScratch, bx, by, bw, bh, bx, by, bw, bh);
    vctx.restore();

    // 2. Render exact solid tape geometry onto mask scratch (for paint blocking)
    mctx.save();
    mctx.fillStyle = '#000000';
    mctx.beginPath();
    tracePolygonPath(mctx, poly.pts);
    mctx.fill();
    mctx.restore();
  }

  // Extract 0..255 protection mask + subtle crepe-fiber micro-tooth right on partial boundary pixels
  const mData = mctx.getImageData(0, 0, docW, docH).data;
  const total = docW * docH;
  for (let i = 0; i < total; i++) {
    const a = mData[i * 4 + 3];
    if (a === 0 || a === 255) {
      protectionMask[i] = a;
    } else {
      const px = i % docW;
      const py = (i - px) / docW;
      // Subtle 1px crepe-fiber tooth modulation along the boundary so edges look tactile & paper-blocked
      const tooth = (smoothNoise2D(px * 0.72, py * 0.72, 91.3) - 0.5) * 48;
      protectionMask[i] = clamp(Math.round(a + tooth), 0, 255);
    }
  }

  return { visualCanvas, protectionMask };
}

export function hitTestMaskingTapeStrip(
  strips: MaskingTapeStrip[],
  pt: Point2D
): string | null {
  // Check top-most strip first
  for (let idx = strips.length - 1; idx >= 0; idx--) {
    const s = strips[idx];
    if (s.mode === 'outside') {
      if (s.points.length < 3) continue;
      // Outside mode covers exterior; hit near border or anywhere outside loop
      let inside = false;
      for (let i = 0, j = s.points.length - 1; i < s.points.length; j = i++) {
        const xi = s.points[i].x,
          yi = s.points[i].y;
        const xj = s.points[j].x,
          yj = s.points[j].y;
        const intersect =
          yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
        if (intersect) inside = !inside;
      }
      if (!inside) return s.id;
      continue;
    }

    const halfW = s.width * 0.5 + 4;
    if (s.points.length < 2) continue;
    for (let i = 1; i < s.points.length; i++) {
      const a = s.points[i - 1];
      const b = s.points[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l2 = dx * dx + dy * dy;
      if (l2 < 1e-6) continue;
      const t = clamp(((pt.x - a.x) * dx + (pt.y - a.y) * dy) / l2, 0, 1);
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      if (Math.hypot(pt.x - px, pt.y - py) <= halfW) {
        return s.id;
      }
    }
  }
  return null;
}
