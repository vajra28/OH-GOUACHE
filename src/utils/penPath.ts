import { PenAnchor, PenPathData, Point2D, StrokePoint } from '../types/studio';

let nextPenAnchorCounter = 1;

export function createPenAnchor(
  x: number,
  y: number,
  options?: Partial<Omit<PenAnchor, 'x' | 'y'>>
): PenAnchor {
  return {
    id: options?.id ?? `pa-${Date.now()}-${nextPenAnchorCounter++}`,
    x,
    y,
    inX: options?.inX ?? x,
    inY: options?.inY ?? y,
    outX: options?.outX ?? x,
    outY: options?.outY ?? y,
    corner: options?.corner ?? true,
  };
}

export function anchorHasInHandle(a: PenAnchor): boolean {
  return Math.hypot(a.inX - a.x, a.inY - a.y) > 0.75;
}

export function anchorHasOutHandle(a: PenAnchor): boolean {
  return Math.hypot(a.outX - a.x, a.outY - a.y) > 0.75;
}

export function evalCubicBezier(
  p0x: number,
  p0y: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  p1x: number,
  p1y: number,
  t: number
): Point2D {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  const b0 = u2 * u;
  const b1 = 3 * u2 * t;
  const b2 = 3 * u * t2;
  const b3 = t2 * t;
  return {
    x: b0 * p0x + b1 * c1x + b2 * c2x + b3 * p1x,
    y: b0 * p0y + b1 * c1y + b2 * c2y + b3 * p1y,
  };
}

function segmentControlLength(a: PenAnchor, b: PenAnchor): number {
  const d1 = Math.hypot(a.outX - a.x, a.outY - a.y);
  const d2 = Math.hypot(b.inX - a.outX, b.inY - a.outY);
  const d3 = Math.hypot(b.x - b.inX, b.y - b.inY);
  return d1 + d2 + d3;
}

function isSegmentStraight(a: PenAnchor, b: PenAnchor): boolean {
  return !anchorHasOutHandle(a) && !anchorHasInHandle(b);
}

/**
 * Samples an open or closed PenPathData into evenly-spaced StrokePoint[] ready for all brush engines.
 */
export function samplePenPathToStrokePoints(
  path: PenPathData,
  options?: {
    stepPx?: number;
    simulatePressure?: boolean;
    basePressure?: number;
  }
): StrokePoint[] {
  const { anchors, closed } = path;
  if (anchors.length === 0) return [];
  if (anchors.length === 1) {
    const a = anchors[0];
    return [
      {
        x: a.x,
        y: a.y,
        pressure: options?.basePressure ?? 0.85,
        hasPressure: Boolean(options?.simulatePressure),
        t: 0,
      },
    ];
  }

  const stepPx = Math.max(1.25, options?.stepPx ?? 2.4);
  const simulatePressure = Boolean(options?.simulatePressure);
  const basePressure = options?.basePressure ?? 0.92;

  const rawPoints: Array<{ x: number; y: number; cornerSplit?: boolean }> = [];
  const segCount = closed ? anchors.length : anchors.length - 1;

  for (let i = 0; i < segCount; i++) {
    const a = anchors[i];
    const b = anchors[(i + 1) % anchors.length];

    if (i === 0) {
      rawPoints.push({ x: a.x, y: a.y });
    }

    if (isSegmentStraight(a, b)) {
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const steps = Math.max(1, Math.ceil(dist / stepPx));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        rawPoints.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          cornerSplit: s === steps && b.corner,
        });
      }
    } else {
      const polyLen = segmentControlLength(a, b);
      const subSteps = Math.min(240, Math.max(12, Math.ceil(polyLen / 2.5)));
      const fine: Point2D[] = [{ x: a.x, y: a.y }];
      const cumLen: number[] = [0];
      let total = 0;

      for (let s = 1; s <= subSteps; s++) {
        const pt = evalCubicBezier(
          a.x,
          a.y,
          a.outX,
          a.outY,
          b.inX,
          b.inY,
          b.x,
          b.y,
          s / subSteps
        );
        const prev = fine[fine.length - 1];
        total += Math.hypot(pt.x - prev.x, pt.y - prev.y);
        fine.push(pt);
        cumLen.push(total);
      }

      if (total < 0.5) {
        rawPoints.push({ x: b.x, y: b.y, cornerSplit: b.corner });
      } else {
        const outCount = Math.max(2, Math.ceil(total / stepPx));
        let cursor = 1;
        for (let s = 1; s <= outCount; s++) {
          const targetD = (s / outCount) * total;
          while (cursor < cumLen.length - 1 && cumLen[cursor] < targetD) {
            cursor++;
          }
          const d0 = cumLen[cursor - 1];
          const d1 = cumLen[cursor];
          const frac = d1 > d0 ? (targetD - d0) / (d1 - d0) : 1;
          const pA = fine[cursor - 1];
          const pB = fine[cursor];
          rawPoints.push({
            x: pA.x + (pB.x - pA.x) * frac,
            y: pA.y + (pB.y - pA.y) * frac,
            cornerSplit: s === outCount && b.corner,
          });
        }
      }
    }
  }

  // Deduplicate accidental zero-length points except keep path start/end
  const cleaned: Point2D[] = [];
  for (let i = 0; i < rawPoints.length; i++) {
    const p = rawPoints[i];
    if (cleaned.length === 0) {
      cleaned.push({ x: p.x, y: p.y });
    } else {
      const last = cleaned[cleaned.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) >= 0.45 || i === rawPoints.length - 1) {
        cleaned.push({ x: p.x, y: p.y });
      }
    }
  }

  const n = cleaned.length;
  const out: StrokePoint[] = new Array(n);
  for (let i = 0; i < n; i++) {
    let p = basePressure;
    if (simulatePressure && n >= 4) {
      const u = i / (n - 1);
      // Smooth bell-shaped brush stroke taper at entry and exit (kept high through middle)
      const edgeTaper = Math.sin(Math.PI * Math.pow(u, 0.72));
      const endEase = Math.sin(Math.PI * (1 - Math.pow(1 - u, 0.72)));
      const env = Math.min(edgeTaper, endEase);
      p = Math.max(0.18, Math.min(1, 0.18 + 0.82 * Math.pow(env, 0.45)));
    }
    out[i] = {
      x: cleaned[i].x,
      y: cleaned[i].y,
      pressure: p,
      hasPressure: simulatePressure,
      t: i * 4,
    };
  }

  return out;
}

export interface PenSegmentHit {
  segIndex: number;
  t: number;
  x: number;
  y: number;
  dist: number;
}

/**
 * Finds the closest point on any segment of the PenPathData within maxDist.
 */
export function findClosestPenSegment(
  path: PenPathData,
  pt: Point2D,
  maxDist: number
): PenSegmentHit | null {
  const { anchors, closed } = path;
  if (anchors.length < 2) return null;
  const segCount = closed ? anchors.length : anchors.length - 1;
  let best: PenSegmentHit | null = null;
  let bestDist = maxDist;

  for (let i = 0; i < segCount; i++) {
    const a = anchors[i];
    const b = anchors[(i + 1) % anchors.length];

    if (isSegmentStraight(a, b)) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-4) continue;
      const t = Math.max(0.05, Math.min(0.95, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      const d = Math.hypot(pt.x - px, pt.y - py);
      if (d < bestDist) {
        bestDist = d;
        best = { segIndex: i, t, x: px, y: py, dist: d };
      }
    } else {
      const steps = 40;
      let prev = { x: a.x, y: a.y };
      for (let s = 1; s <= steps; s++) {
        const t1 = s / steps;
        const curr = evalCubicBezier(a.x, a.y, a.outX, a.outY, b.inX, b.inY, b.x, b.y, t1);
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const lenSq = dx * dx + dy * dy;
        const localU =
          lenSq > 1e-5
            ? Math.max(0, Math.min(1, ((pt.x - prev.x) * dx + (pt.y - prev.y) * dy) / lenSq))
            : 0;
        const px = prev.x + dx * localU;
        const py = prev.y + dy * localU;
        const d = Math.hypot(pt.x - px, pt.y - py);
        const tFull = (s - 1 + localU) / steps;
        if (tFull > 0.04 && tFull < 0.96 && d < bestDist) {
          bestDist = d;
          best = { segIndex: i, t: tFull, x: px, y: py, dist: d };
        }
        prev = curr;
      }
    }
  }

  return best;
}

/**
 * Inserts an anchor point at segment `segIndex` and parameter `t` using exact De Casteljau splitting.
 */
export function insertAnchorOnSegment(
  path: PenPathData,
  segIndex: number,
  t: number
): { nextPath: PenPathData; insertedIndex: number } {
  const { anchors, closed } = path;
  const idxA = segIndex;
  const idxB = (segIndex + 1) % anchors.length;
  const a = anchors[idxA];
  const b = anchors[idxB];
  const u = 1 - t;

  const p01x = u * a.x + t * a.outX;
  const p01y = u * a.y + t * a.outY;
  const p12x = u * a.outX + t * b.inX;
  const p12y = u * a.outY + t * b.inY;
  const p23x = u * b.inX + t * b.x;
  const p23y = u * b.inY + t * b.y;

  const p012x = u * p01x + t * p12x;
  const p012y = u * p01y + t * p12y;
  const p123x = u * p12x + t * p23x;
  const p123y = u * p12y + t * p23y;

  const px = u * p012x + t * p123x;
  const py = u * p012y + t * p123y;

  const straight = isSegmentStraight(a, b);
  const nextA: PenAnchor = {
    ...a,
    outX: straight ? a.x : p01x,
    outY: straight ? a.y : p01y,
  };
  const nextB: PenAnchor = {
    ...b,
    inX: straight ? b.x : p23x,
    inY: straight ? b.y : p23y,
  };
  const mid: PenAnchor = createPenAnchor(px, py, {
    inX: straight ? px : p012x,
    inY: straight ? py : p012y,
    outX: straight ? px : p123x,
    outY: straight ? py : p123y,
    corner: straight,
  });

  const nextAnchors = anchors.map((item, i) => {
    if (i === idxA) return nextA;
    if (i === idxB) return nextB;
    return item;
  });
  const insertAt = idxA + 1;
  nextAnchors.splice(insertAt, 0, mid);

  return {
    nextPath: { anchors: nextAnchors, closed },
    insertedIndex: insertAt,
  };
}

/**
 * Toggles an anchor between corner (collapsed handles) and smooth symmetric curve (Catmull-like tangent).
 */
export function togglePenAnchorCornerSmooth(
  path: PenPathData,
  idx: number
): PenPathData {
  const { anchors, closed } = path;
  if (idx < 0 || idx >= anchors.length) return path;
  const cur = anchors[idx];
  const hasHandles = anchorHasInHandle(cur) || anchorHasOutHandle(cur);

  if (!cur.corner || hasHandles) {
    // Collapse handles into a crisp angular corner point
    return {
      closed,
      anchors: anchors.map((a, i) =>
        i === idx
          ? { ...a, inX: a.x, inY: a.y, outX: a.x, outY: a.y, corner: true }
          : a
      ),
    };
  }

  // Compute smooth mirrored curve handles from adjacent anchors
  const prev =
    idx > 0 ? anchors[idx - 1] : closed ? anchors[anchors.length - 1] : null;
  const next =
    idx < anchors.length - 1 ? anchors[idx + 1] : closed ? anchors[0] : null;

  let tx = 1;
  let ty = 0;
  let span = 48;

  if (prev && next && prev !== cur && next !== cur) {
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const d = Math.hypot(dx, dy);
    if (d > 1) {
      tx = dx / d;
      ty = dy / d;
      span = Math.max(16, Math.min(180, d * 0.22));
    }
  } else if (next && next !== cur) {
    const dx = next.x - cur.x;
    const dy = next.y - cur.y;
    const d = Math.hypot(dx, dy);
    if (d > 1) {
      tx = dx / d;
      ty = dy / d;
      span = Math.max(16, Math.min(140, d * 0.28));
    }
  } else if (prev && prev !== cur) {
    const dx = cur.x - prev.x;
    const dy = cur.y - prev.y;
    const d = Math.hypot(dx, dy);
    if (d > 1) {
      tx = dx / d;
      ty = dy / d;
      span = Math.max(16, Math.min(140, d * 0.28));
    }
  }

  return {
    closed,
    anchors: anchors.map((a, i) =>
      i === idx
        ? {
            ...a,
            inX: a.x - tx * span,
            inY: a.y - ty * span,
            outX: a.x + tx * span,
            outY: a.y + ty * span,
            corner: false,
          }
        : a
    ),
  };
}

function rdpPerpDist(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function rdpSimplifyRange(pts: Point2D[], eps: number): Point2D[] {
  if (pts.length <= 2) return pts;
  let maxD = 0;
  let idx = 0;
  const end = pts.length - 1;
  for (let i = 1; i < end; i++) {
    const d = rdpPerpDist(pts[i], pts[0], pts[end]);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > eps) {
    const left = rdpSimplifyRange(pts.slice(0, idx + 1), eps);
    const right = rdpSimplifyRange(pts.slice(idx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0], pts[end]];
}

/**
 * Converts a raw Lasso or Freehand contour into simplified, editable smooth Bezier anchors
 * so point-tweak handles work cleanly on Lasso-created Liquid & Vector shapes.
 */
export function simplifyPointsToSmoothAnchors(
  rawPoints: Point2D[],
  tolerancePx = 7.5,
  closed = true
): PenAnchor[] {
  if (rawPoints.length === 0) return [];
  const dedup: Point2D[] = [];
  for (const p of rawPoints) {
    const prev = dedup[dedup.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) >= 3) {
      dedup.push({ x: p.x, y: p.y });
    }
  }
  if (dedup.length < 3) {
    return dedup.map((p) => createPenAnchor(p.x, p.y, { corner: false }));
  }

  // Adaptive RDP tolerance so very large or tiny shapes both keep 6..22 clean control points
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of dedup) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const diag = Math.hypot(maxX - minX, maxY - minY);
  let eps = Math.max(tolerancePx, diag * 0.022);
  let simplified: Point2D[] = [];

  if (closed) {
    // Split closed loop at farthest point from index 0 to run RDP cleanly on both halves
    let farIdx = 1;
    let farDist = -1;
    for (let i = 1; i < dedup.length; i++) {
      const d = Math.hypot(dedup[i].x - dedup[0].x, dedup[i].y - dedup[0].y);
      if (d > farDist) {
        farDist = d;
        farIdx = i;
      }
    }
    const h1 = dedup.slice(0, farIdx + 1);
    const h2 = [...dedup.slice(farIdx), dedup[0]];
    for (let attempt = 0; attempt < 4; attempt++) {
      const s1 = rdpSimplifyRange(h1, eps);
      const s2 = rdpSimplifyRange(h2, eps);
      simplified = [...s1.slice(0, -1), ...s2.slice(0, -1)];
      if (simplified.length <= 24) break;
      eps *= 1.45;
    }
  } else {
    for (let attempt = 0; attempt < 4; attempt++) {
      simplified = rdpSimplifyRange(dedup, eps);
      if (simplified.length <= 24) break;
      eps *= 1.45;
    }
  }

  if (simplified.length < 3) {
    simplified = dedup.filter((_, i) => i % Math.max(1, Math.floor(dedup.length / 6)) === 0);
  }

  const n = simplified.length;
  return simplified.map((pt, i) => {
    const prev = i > 0 ? simplified[i - 1] : closed ? simplified[n - 1] : null;
    const next = i < n - 1 ? simplified[i + 1] : closed ? simplified[0] : null;
    if (prev && next) {
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const span = Math.hypot(dx, dy);
      if (span > 1) {
        const dPrev = Math.hypot(pt.x - prev.x, pt.y - prev.y);
        const dNext = Math.hypot(next.x - pt.x, next.y - pt.y);
        const ux = dx / span;
        const uy = dy / span;
        const handleIn = Math.min(80, dPrev * 0.34);
        const handleOut = Math.min(80, dNext * 0.34);
        return createPenAnchor(pt.x, pt.y, {
          inX: pt.x - ux * handleIn,
          inY: pt.y - uy * handleIn,
          outX: pt.x + ux * handleOut,
          outY: pt.y + uy * handleOut,
          corner: false,
        });
      }
    }
    return createPenAnchor(pt.x, pt.y, { corner: false });
  });
}
