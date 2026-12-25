import { Point2D, PuppetShape } from '../types/studio';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function findClosestPolygonEdge(
  pt: Point2D,
  poly: Point2D[],
  maxDist: number
): { segIndex: number; proj: Point2D; dist: number } | null {
  if (poly.length < 2) return null;
  let bestDist = maxDist;
  let bestSeg = -1;
  let bestProj: Point2D | null = null;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    if (len2 < 1e-4) continue;
    const t = clamp(((pt.x - a.x) * vx + (pt.y - a.y) * vy) / len2, 0.08, 0.92);
    const px = a.x + vx * t;
    const py = a.y + vy * t;
    const d = Math.hypot(pt.x - px, pt.y - py);
    if (d <= bestDist) {
      bestDist = d;
      bestSeg = i;
      bestProj = { x: px, y: py };
    }
  }
  if (bestSeg < 0 || !bestProj) return null;
  return { segIndex: bestSeg, proj: bestProj, dist: bestDist };
}

export function polygonArea(poly: Point2D[]): number {
  if (poly.length < 3) return 0;
  let area = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    area += poly[j].x * poly[i].y - poly[i].x * poly[j].y;
  }
  return Math.abs(area) * 0.5;
}

export function resampleClosedPolygon(poly: Point2D[], targetCount: number): Point2D[] {
  if (poly.length < 3 || targetCount < 3) return poly.map((p) => ({ x: p.x, y: p.y }));
  const n = poly.length;
  const cum = new Float64Array(n + 1);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    total += Math.hypot(b.x - a.x, b.y - a.y);
    cum[i + 1] = total;
  }
  if (total < 1e-3) return poly.slice(0, targetCount).map((p) => ({ x: p.x, y: p.y }));

  const out: Point2D[] = [];
  let seg = 0;
  for (let k = 0; k < targetCount; k++) {
    const dist = (k / targetCount) * total;
    while (seg < n - 1 && cum[seg + 1] < dist) seg++;
    const segStart = cum[seg];
    const segLen = Math.max(1e-6, cum[seg + 1] - segStart);
    const t = clamp((dist - segStart) / segLen, 0, 1);
    const a = poly[seg];
    const b = poly[(seg + 1) % n];
    out.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    });
  }
  return out;
}

function chaikinSmoothClosed(poly: Point2D[], iterations = 2): Point2D[] {
  let cur = poly;
  for (let it = 0; it < iterations; it++) {
    if (cur.length < 3) break;
    const next: Point2D[] = [];
    for (let i = 0; i < cur.length; i++) {
      const a = cur[i];
      const b = cur[(i + 1) % cur.length];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    cur = next;
  }
  return cur;
}

function perimeterLength(poly: Point2D[]): number {
  let perim = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    perim += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return perim;
}

export function buildBoxHandles(ox: number, oy: number, w: number, h: number): Point2D[] {
  return [
    { x: ox, y: oy },
    { x: ox + w * 0.5, y: oy },
    { x: ox + w, y: oy },
    { x: ox + w, y: oy + h * 0.5 },
    { x: ox + w, y: oy + h },
    { x: ox + w * 0.5, y: oy + h },
    { x: ox, y: oy + h },
    { x: ox, y: oy + h * 0.5 },
  ];
}

/**
 * Extracts evenly spaced control points around the visible outer perimeter of a painted lasso shape.
 * Uses a padded downsampled binary alpha grid + morphological close + Moore-neighbor boundary trace.
 */
export function extractContourHandlesFromCanvas(
  canvas: HTMLCanvasElement,
  ox: number,
  oy: number,
  fallbackPolygon?: Point2D[]
): Point2D[] {
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || W < 4 || H < 4) {
    if (fallbackPolygon && fallbackPolygon.length >= 3) {
      const count = clamp(Math.round(perimeterLength(fallbackPolygon) / 76), 8, 16);
      return resampleClosedPolygon(chaikinSmoothClosed(fallbackPolygon, 1), count);
    }
    return buildBoxHandles(ox, oy, Math.max(8, W), Math.max(8, H));
  }

  const maxGrid = 136;
  const scale = Math.min(1, maxGrid / Math.max(W, H));
  const innerW = Math.max(6, Math.round(W * scale));
  const innerH = Math.max(6, Math.round(H * scale));
  const pad = 2;
  const gw = innerW + pad * 2;
  const gh = innerH + pad * 2;

  const data = ctx.getImageData(0, 0, W, H).data;
  const grid = new Uint8Array(gw * gh);
  const invScaleX = W / innerW;
  const invScaleY = H / innerH;

  for (let gy = 0; gy < innerH; gy++) {
    const sy0 = Math.floor(gy * invScaleY);
    const sy1 = Math.max(sy0 + 1, Math.min(H, Math.ceil((gy + 1) * invScaleY)));
    for (let gx = 0; gx < innerW; gx++) {
      const sx0 = Math.floor(gx * invScaleX);
      const sx1 = Math.max(sx0 + 1, Math.min(W, Math.ceil((gx + 1) * invScaleX)));
      let hit = 0;
      const stepY = Math.max(1, Math.floor((sy1 - sy0) / 3));
      const stepX = Math.max(1, Math.floor((sx1 - sx0) / 3));
      for (let sy = sy0; sy < sy1 && !hit; sy += stepY) {
        const rowOff = sy * W * 4;
        for (let sx = sx0; sx < sx1; sx += stepX) {
          if (data[rowOff + sx * 4 + 3] > 14) {
            hit = 1;
            break;
          }
        }
      }
      if (hit) {
        grid[(gy + pad) * gw + (gx + pad)] = 1;
      }
    }
  }

  // 1-pass morphological closing (dilate then erode) to bridge small dry-brush voids on edges
  const dil = new Uint8Array(gw * gh);
  for (let y = 1; y < gh - 1; y++) {
    for (let x = 1; x < gw - 1; x++) {
      let any = 0;
      for (let dy = -1; dy <= 1 && !any; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (grid[(y + dy) * gw + (x + dx)]) {
            any = 1;
            break;
          }
        }
      }
      dil[y * gw + x] = any;
    }
  }
  const closed = new Uint8Array(gw * gh);
  for (let y = 1; y < gh - 1; y++) {
    for (let x = 1; x < gw - 1; x++) {
      let all = 1;
      for (let dy = -1; dy <= 1 && all; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dil[(y + dy) * gw + (x + dx)]) {
            all = 0;
            break;
          }
        }
      }
      closed[y * gw + x] = all;
    }
  }

  // Find largest connected component so detached stray specks don't hijack contour
  const compId = new Int32Array(gw * gh);
  let nextComp = 1;
  let bestComp = 0;
  let bestCompCount = 0;
  const qx = new Int32Array(gw * gh);
  const qy = new Int32Array(gw * gh);

  for (let y = 1; y < gh - 1; y++) {
    for (let x = 1; x < gw - 1; x++) {
      const idx = y * gw + x;
      if (!closed[idx] || compId[idx] !== 0) continue;
      const cid = nextComp++;
      let head = 0;
      let tail = 0;
      qx[tail] = x;
      qy[tail] = y;
      tail++;
      compId[idx] = cid;
      while (head < tail) {
        const cx = qx[head];
        const cy = qy[head];
        head++;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
            const nIdx = ny * gw + nx;
            if (closed[nIdx] && compId[nIdx] === 0) {
              compId[nIdx] = cid;
              qx[tail] = nx;
              qy[tail] = ny;
              tail++;
            }
          }
        }
      }
      if (tail > bestCompCount) {
        bestCompCount = tail;
        bestComp = cid;
      }
    }
  }

  if (bestComp > 0 && bestCompCount >= 4) {
    // Find topmost-leftmost pixel of bestComp for Moore-neighbor tracing
    let sx = -1;
    let sy = -1;
    for (let y = 1; y < gh - 1 && sx < 0; y++) {
      for (let x = 1; x < gw - 1; x++) {
        if (compId[y * gw + x] === bestComp) {
          sx = x;
          sy = y;
          break;
        }
      }
    }

    if (sx >= 0) {
      // Clockwise 8-neighbor offsets starting from N
      const dirs: ReadonlyArray<[number, number]> = [
        [0, -1],
        [1, -1],
        [1, 0],
        [1, 1],
        [0, 1],
        [-1, 1],
        [-1, 0],
        [-1, -1],
      ];
      const trace: Point2D[] = [];
      let cx = sx;
      let cy = sy;
      let bx = sx - 1;
      let by = sy;
      let firstNext: Point2D | null = null;
      const maxSteps = gw * gh * 3;

      for (let step = 0; step < maxSteps; step++) {
        trace.push({
          x: ox + ((cx - pad + 0.5) / innerW) * W,
          y: oy + ((cy - pad + 0.5) / innerH) * H,
        });

        // Locate direction index of backtrack cell (bx, by) relative to (cx, cy)
        const bdx = clamp(bx - cx, -1, 1);
        const bdy = clamp(by - cy, -1, 1);
        let startDir = 0;
        for (let d = 0; d < 8; d++) {
          if (dirs[d][0] === bdx && dirs[d][1] === bdy) {
            startDir = d;
            break;
          }
        }

        let foundNext = false;
        let prevEmptyX = bx;
        let prevEmptyY = by;
        for (let k = 1; k <= 8; k++) {
          const d = (startDir + k) & 7;
          const nx = cx + dirs[d][0];
          const ny = cy + dirs[d][1];
          if (nx >= 0 && ny >= 0 && nx < gw && ny < gh && compId[ny * gw + nx] === bestComp) {
            if (step === 0) {
              firstNext = { x: nx, y: ny };
            } else if (cx === sx && cy === sy && firstNext && nx === firstNext.x && ny === firstNext.y) {
              foundNext = false;
              break;
            }
            cx = nx;
            cy = ny;
            bx = prevEmptyX;
            by = prevEmptyY;
            foundNext = true;
            break;
          }
          prevEmptyX = nx;
          prevEmptyY = ny;
        }
        if (!foundNext) break;
        if (trace.length > 3 && cx === sx && cy === sy && !firstNext) break;
      }

      if (trace.length >= 6 && polygonArea(trace) >= 20) {
        const smoothed = chaikinSmoothClosed(trace, 2);
        const perim = perimeterLength(smoothed);
        const targetCount = clamp(Math.round(perim / 76), 8, 16);
        return resampleClosedPolygon(smoothed, targetCount);
      }
    }
  }

  if (fallbackPolygon && fallbackPolygon.length >= 3 && polygonArea(fallbackPolygon) >= 20) {
    const smoothed = chaikinSmoothClosed(fallbackPolygon, 1);
    const count = clamp(Math.round(perimeterLength(smoothed) / 76), 8, 16);
    return resampleClosedPolygon(smoothed, count);
  }
  return buildBoxHandles(ox, oy, W, H);
}

/**
 * Moving Least Squares (MLS) bounded similarity deformation from origPts -> currPts.
 * Pins every handle point exactly (within 1e-3 px) while smoothly bending the interior.
 */
export function mlsDeformPoint(
  vx: number,
  vy: number,
  origPts: Point2D[],
  currPts: Point2D[],
  alpha = 1.35
): Point2D {
  const n = Math.min(origPts.length, currPts.length);
  if (n === 0) return { x: vx, y: vy };

  let wSum = 0;
  let px = 0;
  let py = 0;
  let qx = 0;
  let qy = 0;
  const w = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    const dx = vx - origPts[i].x;
    const dy = vy - origPts[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 1e-4) {
      return { x: currPts[i].x, y: currPts[i].y };
    }
    const wi = Math.pow(d2, -alpha);
    w[i] = wi;
    wSum += wi;
    px += wi * origPts[i].x;
    py += wi * origPts[i].y;
    qx += wi * currPts[i].x;
    qy += wi * currPts[i].y;
  }

  if (wSum <= 1e-12) return { x: vx, y: vy };
  const pStarX = px / wSum;
  const pStarY = py / wSum;
  const qStarX = qx / wSum;
  const qStarY = qy / wSum;

  let mu = 0;
  let c = 0;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const wi = w[i];
    const hpx = origPts[i].x - pStarX;
    const hpy = origPts[i].y - pStarY;
    const hqx = currPts[i].x - qStarX;
    const hqy = currPts[i].y - qStarY;
    mu += wi * (hpx * hpx + hpy * hpy);
    c += wi * (hpx * hqx + hpy * hqy);
    s += wi * (hpx * hqy - hpy * hqx);
  }

  if (mu < 1e-6) {
    return { x: qStarX, y: qStarY };
  }

  const csMag = Math.hypot(c, s);
  const simScale = csMag / mu;
  const blendScale = clamp(simScale * 0.65 + 0.35, 0.32, 3.0);
  const invNorm = csMag > 1e-9 ? 1 / csMag : 1;
  const m00 = c * invNorm * blendScale;
  const m10 = s * invNorm * blendScale;
  const dx = vx - pStarX;
  const dy = vy - pStarY;

  return {
    x: qStarX + m00 * dx - m10 * dy,
    y: qStarY + m10 * dx + m00 * dy,
  };
}

function expandTriangle(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  padPx: number
): [Point2D, Point2D, Point2D] {
  const cx = (p0.x + p1.x + p2.x) / 3;
  const cy = (p0.y + p1.y + p2.y) / 3;
  const push = (p: Point2D): Point2D => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return p;
    return { x: p.x + (dx / len) * padPx, y: p.y + (dy / len) * padPx };
  };
  return [push(p0), push(p1), push(p2)];
}

function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  s0: Point2D,
  s1: Point2D,
  s2: Point2D,
  d0: Point2D,
  d1: Point2D,
  d2: Point2D
) {
  const sx0 = s0.x;
  const sy0 = s0.y;
  const sx1 = s1.x;
  const sy1 = s1.y;
  const sx2 = s2.x;
  const sy2 = s2.y;

  const denom = sx0 * (sy2 - sy1) - sx1 * sy2 + sx2 * sy1 + (sx1 - sx2) * sy0;
  if (Math.abs(denom) < 1e-6) return;

  const dx0 = d0.x;
  const dy0 = d0.y;
  const dx1 = d1.x;
  const dy1 = d1.y;
  const dx2 = d2.x;
  const dy2 = d2.y;

  const a = -(sy0 * (dx2 - dx1) - sy1 * dx2 + sy2 * dx1 + (sy1 - sy2) * dx0) / denom;
  const b = (sy1 * dy2 + sy0 * (dy1 - dy2) - sy2 * dy1 + (sy2 - sy1) * dy0) / denom;
  const c = (sx0 * (dx2 - dx1) - sx1 * dx2 + sx2 * dx1 + (sx1 - sx2) * dx0) / denom;
  const d = -(sx1 * dy2 + sx0 * (dy1 - dy2) - sx2 * dy1 + (sx2 - sx1) * dy0) / denom;
  const e =
    (sx0 * (sy2 * dx1 - sy1 * dx2) +
      sy0 * (sx1 * dx2 - sx2 * dx1) +
      (sx2 * sy1 - sx1 * sy2) * dx0) /
    denom;
  const f =
    (sx0 * (sy2 * dy1 - sy1 * dy2) +
      sy0 * (sx1 * dy2 - sx2 * dy1) +
      (sx2 * sy1 - sx1 * sy2) * dy0) /
    denom;

  const [c0, c1, c2] = expandTriangle(d0, d1, d2, 0.48);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(c0.x, c0.y);
  ctx.lineTo(c1.x, c1.y);
  ctx.lineTo(c2.x, c2.y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(src, 0, 0);
  ctx.restore();
}

export function drawPuppetWarpedCanvas(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  ox: number,
  oy: number,
  origPts: Point2D[],
  currPts: Point2D[],
  subdivisions = 18
): void {
  const sw = src.width;
  const sh = src.height;
  if (sw <= 0 || sh <= 0) return;

  const n = Math.min(origPts.length, currPts.length);
  if (n === 0) {
    ctx.drawImage(src, ox, oy);
    return;
  }

  // Fast path: identity or pure rigid translation
  const dx0 = currPts[0].x - origPts[0].x;
  const dy0 = currPts[0].y - origPts[0].y;
  let maxDev = 0;
  for (let i = 1; i < n; i++) {
    const dev = Math.hypot(
      currPts[i].x - origPts[i].x - dx0,
      currPts[i].y - origPts[i].y - dy0
    );
    if (dev > maxDev) maxDev = dev;
  }
  if (maxDev < 0.05) {
    ctx.drawImage(src, ox + dx0, oy + dy0);
    return;
  }

  const N = Math.max(6, subdivisions);
  const cols = N + 1;
  const dstPts: Point2D[] = new Array(cols * cols);

  for (let iy = 0; iy <= N; iy++) {
    const sy = (iy / N) * sh;
    const gy = oy + sy;
    for (let ix = 0; ix <= N; ix++) {
      const sx = (ix / N) * sw;
      const gx = ox + sx;
      dstPts[iy * cols + ix] = mlsDeformPoint(gx, gy, origPts, currPts);
    }
  }

  for (let iy = 0; iy < N; iy++) {
    const sy0 = (iy / N) * sh;
    const sy1 = ((iy + 1) / N) * sh;
    for (let ix = 0; ix < N; ix++) {
      const sx0 = (ix / N) * sw;
      const sx1 = ((ix + 1) / N) * sw;

      const s00 = { x: sx0, y: sy0 };
      const s10 = { x: sx1, y: sy0 };
      const s01 = { x: sx0, y: sy1 };
      const s11 = { x: sx1, y: sy1 };

      const d00 = dstPts[iy * cols + ix];
      const d10 = dstPts[iy * cols + ix + 1];
      const d01 = dstPts[(iy + 1) * cols + ix];
      const d11 = dstPts[(iy + 1) * cols + ix + 1];

      drawTexturedTriangle(ctx, src, s00, s10, s01, d00, d10, d01);
      drawTexturedTriangle(ctx, src, s10, s11, s01, d10, d11, d01);
    }
  }
}

export function hitTestPuppetShape(
  pt: Point2D,
  shape: PuppetShape,
  pixelStrict = false
): boolean {
  const pad = 10;
  if (
    pt.x < shape.ox - pad ||
    pt.x > shape.ox + shape.w + pad ||
    pt.y < shape.oy - pad ||
    pt.y > shape.oy + shape.h + pad
  ) {
    return false;
  }
  const lx = Math.floor(pt.x - shape.ox);
  const ly = Math.floor(pt.y - shape.oy);
  const ctx = shape.srcCanvas.getContext('2d', { willReadFrequently: true });
  if (ctx && lx >= -4 && ly >= -4 && lx < shape.w + 4 && ly < shape.h + 4) {
    const sx0 = clamp(lx - 4, 0, Math.max(0, shape.w - 1));
    const sy0 = clamp(ly - 4, 0, Math.max(0, shape.h - 1));
    const sx1 = clamp(lx + 4, 0, Math.max(0, shape.w - 1));
    const sy1 = clamp(ly + 4, 0, Math.max(0, shape.h - 1));
    const sw = sx1 - sx0 + 1;
    const sh = sy1 - sy0 + 1;
    if (sw > 0 && sh > 0) {
      const data = ctx.getImageData(sx0, sy0, sw, sh).data;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] > 12) return true;
      }
    }
  }
  if (pixelStrict) return false;
  return pointInPolygon(pt, shape.controlPoints);
}

export function trimCanvasToAlpha(
  canvas: HTMLCanvasElement
): { ox: number; oy: number; w: number; h: number; trimmed: HTMLCanvasElement } | null {
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || W <= 0 || H <= 0) return null;
  const data = ctx.getImageData(0, 0, W, H).data;

  let minX = W;
  let minY = H;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < H; y++) {
    const rowOff = y * W * 4;
    for (let x = 0; x < W; x++) {
      if (data[rowOff + x * 4 + 3] > 2) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  const w = maxX - minX + 1;
  const h = maxY - minY + 1;
  const trimmed = document.createElement('canvas');
  trimmed.width = w;
  trimmed.height = h;
  const tctx = trimmed.getContext('2d');
  if (!tctx) return null;
  tctx.drawImage(canvas, minX, minY, w, h, 0, 0, w, h);
  return { ox: minX, oy: minY, w, h, trimmed };
}

/**
 * Rebuilds a clean layer base canvas with `activeShape` temporarily lifted out:
 * - Restores `activeShape.underCanvas` where `activeShape` covered earlier pixels.
 * - Re-composites any later shapes on the same layer cleanly back on top (refreshing their `underCanvas` patches).
 */
export function buildPuppetBaseLayer(
  layerCanvas: HTMLCanvasElement,
  shapesOnLayer: PuppetShape[],
  activeShape: PuppetShape
): { baseCanvas: HTMLCanvasElement; updatedLaterUnder: Map<string, HTMLCanvasElement> } {
  const W = layerCanvas.width;
  const H = layerCanvas.height;
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = W;
  baseCanvas.height = H;
  const bctx = baseCanvas.getContext('2d', { willReadFrequently: true });
  if (!bctx) {
    return { baseCanvas, updatedLaterUnder: new Map() };
  }
  bctx.drawImage(layerCanvas, 0, 0);

  // Restore pre-shape pixels everywhere activeShape originally painted
  const rx0 = clamp(activeShape.ox, 0, W);
  const ry0 = clamp(activeShape.oy, 0, H);
  const rx1 = clamp(activeShape.ox + activeShape.w, 0, W);
  const ry1 = clamp(activeShape.oy + activeShape.h, 0, H);
  const rw = rx1 - rx0;
  const rh = ry1 - ry0;

  if (rw > 0 && rh > 0) {
    const sctx = activeShape.srcCanvas.getContext('2d', { willReadFrequently: true });
    const uctx = activeShape.underCanvas.getContext('2d', { willReadFrequently: true });
    if (sctx && uctx) {
      const sxOff = rx0 - activeShape.ox;
      const syOff = ry0 - activeShape.oy;
      const sData = sctx.getImageData(sxOff, syOff, rw, rh).data;
      const uData = uctx.getImageData(sxOff, syOff, rw, rh).data;
      const bImg = bctx.getImageData(rx0, ry0, rw, rh);
      const bData = bImg.data;
      for (let i = 0; i < bData.length; i += 4) {
        if (sData[i + 3] > 2) {
          bData[i] = uData[i];
          bData[i + 1] = uData[i + 1];
          bData[i + 2] = uData[i + 2];
          bData[i + 3] = uData[i + 3];
        }
      }
      bctx.putImageData(bImg, rx0, ry0);
    }
  }

  // Re-composite later shapes on the same layer in order, updating their underCanvas snapshots
  const later = shapesOnLayer
    .filter((s) => s.id !== activeShape.id && s.order > activeShape.order)
    .sort((a, b) => a.order - b.order);
  const updatedLaterUnder = new Map<string, HTMLCanvasElement>();

  for (const ls of later) {
    const u = document.createElement('canvas');
    u.width = ls.w;
    u.height = ls.h;
    const ux = u.getContext('2d');
    if (ux) {
      const cx0 = clamp(ls.ox, 0, W);
      const cy0 = clamp(ls.oy, 0, H);
      const cx1 = clamp(ls.ox + ls.w, 0, W);
      const cy1 = clamp(ls.oy + ls.h, 0, H);
      const cw = cx1 - cx0;
      const ch = cy1 - cy0;
      if (cw > 0 && ch > 0) {
        ux.drawImage(baseCanvas, cx0, cy0, cw, ch, cx0 - ls.ox, cy0 - ls.oy, cw, ch);
      }
    }
    updatedLaterUnder.set(ls.id, u);
    bctx.drawImage(ls.srcCanvas, ls.ox, ls.oy);
  }

  return { baseCanvas, updatedLaterUnder };
}
