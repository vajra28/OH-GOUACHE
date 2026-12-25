import { Point2D, TransformQuad } from '../types/studio';

export function findLayerContentBounds(
  canvas: HTMLCanvasElement
): { x: number; y: number; w: number; h: number } | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width <= 0 || canvas.height <= 0) return null;
  const W = canvas.width;
  const H = canvas.height;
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
  return {
    x: minX,
    y: minY,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
  };
}

export function quadFromBounds(b: { x: number; y: number; w: number; h: number }): TransformQuad {
  return {
    tl: { x: b.x, y: b.y },
    tr: { x: b.x + b.w, y: b.y },
    br: { x: b.x + b.w, y: b.y + b.h },
    bl: { x: b.x, y: b.y + b.h },
  };
}

export function quadCenter(q: TransformQuad): Point2D {
  return {
    x: (q.tl.x + q.tr.x + q.br.x + q.bl.x) * 0.25,
    y: (q.tl.y + q.tr.y + q.br.y + q.bl.y) * 0.25,
  };
}

export function bilerpQuad(q: TransformQuad, u: number, v: number): Point2D {
  const topX = q.tl.x + (q.tr.x - q.tl.x) * u;
  const topY = q.tl.y + (q.tr.y - q.tl.y) * u;
  const botX = q.bl.x + (q.br.x - q.bl.x) * u;
  const botY = q.bl.y + (q.br.y - q.bl.y) * u;
  return {
    x: topX + (botX - topX) * v,
    y: topY + (botY - topY) * v,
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

  // Clip with a subtle 0.45px outward bleed to prevent hairline seams between grid triangles
  const [c0, c1, c2] = expandTriangle(d0, d1, d2, 0.45);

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

export function drawWarpedCanvas(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  quad: TransformQuad,
  subdivisions = 8
) {
  const sw = src.width;
  const sh = src.height;
  if (sw <= 0 || sh <= 0) return;

  // Fast path: axis-aligned rectangle (move / scale without rotation or warp)
  const isRect =
    Math.abs(quad.tl.y - quad.tr.y) < 0.05 &&
    Math.abs(quad.bl.y - quad.br.y) < 0.05 &&
    Math.abs(quad.tl.x - quad.bl.x) < 0.05 &&
    Math.abs(quad.tr.x - quad.br.x) < 0.05 &&
    quad.tr.x > quad.tl.x &&
    quad.bl.y > quad.tl.y;

  if (isRect) {
    ctx.drawImage(
      src,
      0,
      0,
      sw,
      sh,
      quad.tl.x,
      quad.tl.y,
      quad.tr.x - quad.tl.x,
      quad.bl.y - quad.tl.y
    );
    return;
  }

  // Fast affine parallelogram path: smooth 60fps rotation, scale, shear, and flip with zero seams
  const ux = quad.tr.x - quad.tl.x;
  const uy = quad.tr.y - quad.tl.y;
  const vx = quad.bl.x - quad.tl.x;
  const vy = quad.bl.y - quad.tl.y;
  const isParallelogram =
    Math.abs((quad.br.x - quad.bl.x) - ux) < 0.25 &&
    Math.abs((quad.br.y - quad.bl.y) - uy) < 0.25 &&
    Math.abs(ux * vy - uy * vx) > 1;
  if (isParallelogram) {
    ctx.save();
    ctx.transform(ux / sw, uy / sw, vx / sh, vy / sh, quad.tl.x, quad.tl.y);
    ctx.drawImage(src, 0, 0);
    ctx.restore();
    return;
  }

  const N = Math.max(2, subdivisions);
  for (let iy = 0; iy < N; iy++) {
    const v0 = iy / N;
    const v1 = (iy + 1) / N;
    const sy0 = v0 * sh;
    const sy1 = v1 * sh;
    for (let ix = 0; ix < N; ix++) {
      const u0 = ix / N;
      const u1 = (ix + 1) / N;
      const sx0 = u0 * sw;
      const sx1 = u1 * sw;

      const s00 = { x: sx0, y: sy0 };
      const s10 = { x: sx1, y: sy0 };
      const s01 = { x: sx0, y: sy1 };
      const s11 = { x: sx1, y: sy1 };

      const d00 = bilerpQuad(quad, u0, v0);
      const d10 = bilerpQuad(quad, u1, v0);
      const d01 = bilerpQuad(quad, u0, v1);
      const d11 = bilerpQuad(quad, u1, v1);

      drawTexturedTriangle(ctx, src, s00, s10, s01, d00, d10, d01);
      drawTexturedTriangle(ctx, src, s10, s11, s01, d10, d11, d01);
    }
  }
}

export function pointInQuad(p: Point2D, q: TransformQuad): boolean {
  const poly = [q.tl, q.tr, q.br, q.bl];
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x,
      yi = poly[i].y;
    const xj = poly[j].x,
      yj = poly[j].y;
    const intersect =
      yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
