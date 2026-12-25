import { ActiveSelection, Point2D, TransformQuad } from '../types/studio';
import { quadCenter } from './transformRenderer';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export interface ShapeCutoutResult {
  srcCanvas: HTMLCanvasElement;
  bounds: { x: number; y: number; w: number; h: number };
  baseLayerCanvas: HTMLCanvasElement;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function traceSelectionPath(ctx: CanvasRenderingContext2D, sel: ActiveSelection) {
  ctx.beginPath();
  if (sel.type === 'lasso') {
    const pts = sel.points;
    if (pts.length === 0) return;
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.closePath();
  } else if (sel.type === 'rect') {
    ctx.rect(sel.x, sel.y, sel.w, sel.h);
  } else {
    ctx.ellipse(
      sel.x + sel.w * 0.5,
      sel.y + sel.h * 0.5,
      Math.max(0.5, sel.w * 0.5),
      Math.max(0.5, sel.h * 0.5),
      0,
      0,
      Math.PI * 2
    );
  }
}

export function extractSelectionCutout(
  layerCanvas: HTMLCanvasElement,
  sel: ActiveSelection,
  removeFromSource: boolean
): ShapeCutoutResult | null {
  const W = layerCanvas.width;
  const H = layerCanvas.height;
  if (W <= 0 || H <= 0) return null;
  if (sel.type === 'lasso' && sel.points.length < 3) return null;
  if (sel.type !== 'lasso' && (sel.w < 2 || sel.h < 2)) return null;

  const fullExtract = makeCanvas(W, H);
  const fctx = fullExtract.getContext('2d', { willReadFrequently: true });
  if (!fctx) return null;

  fctx.save();
  traceSelectionPath(fctx, sel);
  fctx.clip();
  fctx.drawImage(layerCanvas, 0, 0);
  fctx.restore();

  const img = fctx.getImageData(0, 0, W, H).data;
  let minX = W;
  let minY = H;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W * 4;
    for (let x = 0; x < W; x++) {
      if (img[row + x * 4 + 3] > 2) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const srcCanvas = makeCanvas(bw, bh);
  const sctx = srcCanvas.getContext('2d');
  if (!sctx) return null;
  sctx.drawImage(fullExtract, minX, minY, bw, bh, 0, 0, bw, bh);

  const baseLayerCanvas = makeCanvas(W, H);
  const bctx = baseLayerCanvas.getContext('2d');
  if (bctx) {
    bctx.drawImage(layerCanvas, 0, 0);
    if (removeFromSource) {
      bctx.save();
      traceSelectionPath(bctx, sel);
      bctx.clip();
      bctx.clearRect(minX - 2, minY - 2, bw + 4, bh + 4);
      bctx.restore();
    }
  }

  return {
    srcCanvas,
    bounds: { x: minX, y: minY, w: bw, h: bh },
    baseLayerCanvas,
  };
}

/**
 * Extracts a single connected painted stroke or shape island around `docPt`
 * using 8-connected flood fill (+1px anti-aliased edge fringe capture).
 */
export function extractStrokeIslandCutout(
  layerCanvas: HTMLCanvasElement,
  docPt: Point2D,
  removeFromSource: boolean,
  searchRadiusPx = 18
): ShapeCutoutResult | null {
  const W = layerCanvas.width;
  const H = layerCanvas.height;
  if (W <= 0 || H <= 0) return null;
  const ctx = layerCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const srcImg = ctx.getImageData(0, 0, W, H);
  const src = srcImg.data;
  const sx0 = clamp(Math.round(docPt.x), 0, W - 1);
  const sy0 = clamp(Math.round(docPt.y), 0, H - 1);

  let seedX = -1;
  let seedY = -1;
  if (src[(sy0 * W + sx0) * 4 + 3] > 6) {
    seedX = sx0;
    seedY = sy0;
  } else {
    let bestD2 = searchRadiusPx * searchRadiusPx + 1;
    const xMin = Math.max(0, sx0 - searchRadiusPx);
    const xMax = Math.min(W - 1, sx0 + searchRadiusPx);
    const yMin = Math.max(0, sy0 - searchRadiusPx);
    const yMax = Math.min(H - 1, sy0 + searchRadiusPx);
    for (let y = yMin; y <= yMax; y++) {
      const dy = y - sy0;
      const row = y * W;
      for (let x = xMin; x <= xMax; x++) {
        if (src[(row + x) * 4 + 3] > 6) {
          const d2 = (x - sx0) * (x - sx0) + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            seedX = x;
            seedY = y;
          }
        }
      }
    }
  }

  if (seedX < 0 || seedY < 0) return null;

  const N = W * H;
  const visited = new Uint8Array(N);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;
  const seedIdx = seedY * W + seedX;
  visited[seedIdx] = 1;
  queue[tail++] = seedIdx;

  let minX = seedX;
  let maxX = seedX;
  let minY = seedY;
  let maxY = seedY;

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % W;
    const y = (idx / W) | 0;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;

    const xLo = x > 0 ? x - 1 : 0;
    const xHi = x + 1 < W ? x + 1 : W - 1;
    const yLo = y > 0 ? y - 1 : 0;
    const yHi = y + 1 < H ? y + 1 : H - 1;
    for (let ny = yLo; ny <= yHi; ny++) {
      const row = ny * W;
      for (let nx = xLo; nx <= xHi; nx++) {
        const nIdx = row + nx;
        if (visited[nIdx]) continue;
        const a = src[nIdx * 4 + 3];
        if (a > 4) {
          visited[nIdx] = 1;
          queue[tail++] = nIdx;
        }
      }
    }
  }

  // Capture 1px soft anti-aliased fringe around core flood-filled island
  const coreCount = tail;
  for (let i = 0; i < coreCount; i++) {
    const idx = queue[i];
    const x = idx % W;
    const y = (idx / W) | 0;
    const xLo = x > 0 ? x - 1 : 0;
    const xHi = x + 1 < W ? x + 1 : W - 1;
    const yLo = y > 0 ? y - 1 : 0;
    const yHi = y + 1 < H ? y + 1 : H - 1;
    for (let ny = yLo; ny <= yHi; ny++) {
      const row = ny * W;
      for (let nx = xLo; nx <= xHi; nx++) {
        const nIdx = row + nx;
        if (visited[nIdx]) continue;
        if (src[nIdx * 4 + 3] > 0) {
          visited[nIdx] = 1;
          if (nx < minX) minX = nx;
          if (nx > maxX) maxX = nx;
          if (ny < minY) minY = ny;
          if (ny > maxY) maxY = ny;
        }
      }
    }
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  if (bw <= 0 || bh <= 0) return null;

  const srcCanvas = makeCanvas(bw, bh);
  const sctx = srcCanvas.getContext('2d');
  if (!sctx) return null;
  const cutImg = sctx.createImageData(bw, bh);
  const cut = cutImg.data;

  const baseLayerCanvas = makeCanvas(W, H);
  const bctx = baseLayerCanvas.getContext('2d');
  if (!bctx) return null;
  const baseImg = bctx.createImageData(W, H);
  baseImg.data.set(src);
  const base = baseImg.data;

  for (let y = minY; y <= maxY; y++) {
    const rowW = y * W;
    const rowCut = (y - minY) * bw;
    for (let x = minX; x <= maxX; x++) {
      const idx = rowW + x;
      if (!visited[idx]) continue;
      const s4 = idx * 4;
      const d4 = (rowCut + (x - minX)) * 4;
      cut[d4] = src[s4];
      cut[d4 + 1] = src[s4 + 1];
      cut[d4 + 2] = src[s4 + 2];
      cut[d4 + 3] = src[s4 + 3];
      if (removeFromSource) {
        base[s4] = 0;
        base[s4 + 1] = 0;
        base[s4 + 2] = 0;
        base[s4 + 3] = 0;
      }
    }
  }

  sctx.putImageData(cutImg, 0, 0);
  bctx.putImageData(baseImg, 0, 0);

  return {
    srcCanvas,
    bounds: { x: minX, y: minY, w: bw, h: bh },
    baseLayerCanvas,
  };
}

/**
 * Picks any painted stroke/shape island at `docPt`, and if `docPt` falls inside the
 * hollow interior of a closed stroke/outline wider than `searchRadiusPx`, casts 8
 * radial rays across the layer to pick the enclosing outline shape cleanly.
 */
export function extractShapeOrLoopCutout(
  layerCanvas: HTMLCanvasElement,
  docPt: Point2D,
  removeFromSource: boolean,
  searchRadiusPx = 24
): ShapeCutoutResult | null {
  const direct = extractStrokeIslandCutout(layerCanvas, docPt, removeFromSource, searchRadiusPx);
  if (direct) return direct;

  const W = layerCanvas.width;
  const H = layerCanvas.height;
  if (W <= 0 || H <= 0) return null;
  const ctx = layerCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  const src = ctx.getImageData(0, 0, W, H).data;
  const sx0 = clamp(Math.round(docPt.x), 0, W - 1);
  const sy0 = clamp(Math.round(docPt.y), 0, H - 1);
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ];
  const maxSteps = Math.max(W, H);
  let rayHits = 0;
  let nearestDist2 = Infinity;
  let nearestPt: Point2D | null = null;

  for (const [dx, dy] of dirs) {
    let x = sx0 + dx;
    let y = sy0 + dy;
    for (let step = 1; step <= maxSteps; step++, x += dx, y += dy) {
      if (x < 0 || y < 0 || x >= W || y >= H) break;
      if (src[(y * W + x) * 4 + 3] > 8) {
        rayHits++;
        const d2 = (x - sx0) * (x - sx0) + (y - sy0) * (y - sy0);
        if (d2 < nearestDist2) {
          nearestDist2 = d2;
          nearestPt = { x, y };
        }
        break;
      }
    }
  }

  if (rayHits >= 4 && nearestPt) {
    const loopCutout = extractStrokeIslandCutout(layerCanvas, nearestPt, removeFromSource, 4);
    if (
      loopCutout &&
      sx0 >= loopCutout.bounds.x - 4 &&
      sx0 <= loopCutout.bounds.x + loopCutout.bounds.w + 4 &&
      sy0 >= loopCutout.bounds.y - 4 &&
      sy0 <= loopCutout.bounds.y + loopCutout.bounds.h + 4
    ) {
      return loopCutout;
    }
  }

  return null;
}

export function computeQuadAngleDeg(quad: TransformQuad): number {
  const deg = (Math.atan2(quad.tr.y - quad.tl.y, quad.tr.x - quad.tl.x) * 180) / Math.PI;
  let norm = Math.round(deg);
  while (norm > 180) norm -= 360;
  while (norm <= -180) norm += 360;
  return Object.is(norm, -0) ? 0 : norm;
}

export function rotateQuadByDeg(quad: TransformQuad, deltaDeg: number): TransformQuad {
  const rad = (deltaDeg * Math.PI) / 180;
  const cs = Math.cos(rad);
  const sn = Math.sin(rad);
  const cen = quadCenter(quad);
  const rot = (p: Point2D): Point2D => {
    const rx = p.x - cen.x;
    const ry = p.y - cen.y;
    return {
      x: cen.x + rx * cs - ry * sn,
      y: cen.y + rx * sn + ry * cs,
    };
  };
  return {
    tl: rot(quad.tl),
    tr: rot(quad.tr),
    br: rot(quad.br),
    bl: rot(quad.bl),
  };
}

export function flipQuad(quad: TransformQuad, axis: 'h' | 'v'): TransformQuad {
  if (axis === 'h') {
    return {
      tl: { ...quad.tr },
      tr: { ...quad.tl },
      br: { ...quad.bl },
      bl: { ...quad.br },
    };
  }
  return {
    tl: { ...quad.bl },
    tr: { ...quad.br },
    br: { ...quad.tr },
    bl: { ...quad.tl },
  };
}
