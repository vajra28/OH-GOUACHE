import {
  AnimationRigState,
  BoneInterpolation,
  BoneKeyframe,
  BoneNode,
  BonePoseTransform,
  EvaluatedBone,
  LayerEffects,
  LayerRigBinding,
  LiquidFloorLine,
  PuppetKeyframe,
  SmartBoneStop,
  VectorKeyframe,
  VectorShapeItem,
} from '../types/rig';
import { LayerMeta, PenAnchor, Point2D, PuppetShape } from '../types/studio';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function normalizeAngleRad(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function lerpAngleRad(a: number, b: number, t: number): number {
  const diff = normalizeAngleRad(b - a);
  return a + diff * t;
}

function applyInterpolation(t: number, easing: BoneInterpolation): number {
  const u = clamp(t, 0, 1);
  if (easing === 'step') return 0;
  if (easing === 'smooth') return u * u * (3 - 2 * u);
  return u;
}

export function sampleBonePoseAtFrame(
  bones: BoneNode[],
  keyframes: BoneKeyframe[],
  frame: number
): Record<string, BonePoseTransform> {
  const out: Record<string, BonePoseTransform> = {};
  for (const b of bones) {
    out[b.id] = { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 };
  }
  if (keyframes.length === 0) return out;

  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0].frame) {
    const p = sorted[0].poses;
    for (const b of bones) {
      if (p[b.id]) out[b.id] = { ...out[b.id], ...p[b.id] };
    }
    return out;
  }
  const last = sorted[sorted.length - 1];
  if (frame >= last.frame) {
    const p = last.poses;
    for (const b of bones) {
      if (p[b.id]) out[b.id] = { ...out[b.id], ...p[b.id] };
    }
    return out;
  }

  let prev = sorted[0];
  let next = last;
  for (let i = 0; i < sorted.length - 1; i++) {
    if (frame >= sorted[i].frame && frame <= sorted[i + 1].frame) {
      prev = sorted[i];
      next = sorted[i + 1];
      break;
    }
  }
  const span = Math.max(1e-5, next.frame - prev.frame);
  const rawT = (frame - prev.frame) / span;
  const u = applyInterpolation(rawT, prev.easing);

  for (const b of bones) {
    const a = prev.poses[b.id] ?? { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 };
    const c = next.poses[b.id] ?? a;
    out[b.id] = {
      rotationRad: lerpAngleRad(a.rotationRad ?? 0, c.rotationRad ?? 0, u),
      tx: (a.tx ?? 0) + ((c.tx ?? 0) - (a.tx ?? 0)) * u,
      ty: (a.ty ?? 0) + ((c.ty ?? 0) - (a.ty ?? 0)) * u,
      lengthScale: (a.lengthScale ?? 1) + ((c.lengthScale ?? 1) - (a.lengthScale ?? 1)) * u,
    };
  }
  return out;
}

export interface SmartBoneEvaluation {
  vectorDeltas: Map<string, Array<{ dx: number; dy: number; dInX: number; dInY: number; dOutX: number; dOutY: number }>>;
  boneRotOffsets: Map<string, number>;
  layerVisOverrides: Map<string, boolean>;
  liquidSmoothnessDelta: number;
}

function interpolateStopsForBone(
  stops: SmartBoneStop[],
  deltaDeg: number
): { a: SmartBoneStop; b: SmartBoneStop; t: number } | { single: SmartBoneStop; weight: number } | null {
  if (stops.length === 0) return null;
  const sorted = [...stops].sort((p, q) => p.angleDeg - q.angleDeg);
  // Zero-rest virtual stop
  if (Math.abs(deltaDeg) < 0.25) return null;

  // Find bracketing stops or interpolate towards 0
  if (deltaDeg > 0) {
    const pos = sorted.filter((s) => s.angleDeg > 0);
    if (pos.length === 0) return null;
    if (deltaDeg <= pos[0].angleDeg) {
      return { single: pos[0], weight: clamp(deltaDeg / Math.max(1e-3, pos[0].angleDeg), 0, 1) };
    }
    for (let i = 0; i < pos.length - 1; i++) {
      if (deltaDeg >= pos[i].angleDeg && deltaDeg <= pos[i + 1].angleDeg) {
        const span = Math.max(1e-3, pos[i + 1].angleDeg - pos[i].angleDeg);
        return { a: pos[i], b: pos[i + 1], t: (deltaDeg - pos[i].angleDeg) / span };
      }
    }
    return { single: pos[pos.length - 1], weight: 1 };
  } else {
    const neg = sorted.filter((s) => s.angleDeg < 0).sort((a, b) => b.angleDeg - a.angleDeg); // closest to 0 first
    if (neg.length === 0) return null;
    if (deltaDeg >= neg[0].angleDeg) {
      return { single: neg[0], weight: clamp(deltaDeg / Math.min(-1e-3, neg[0].angleDeg), 0, 1) };
    }
    for (let i = 0; i < neg.length - 1; i++) {
      if (deltaDeg <= neg[i].angleDeg && deltaDeg >= neg[i + 1].angleDeg) {
        const span = Math.max(1e-3, Math.abs(neg[i + 1].angleDeg - neg[i].angleDeg));
        return { a: neg[i], b: neg[i + 1], t: Math.abs(deltaDeg - neg[i].angleDeg) / span };
      }
    }
    return { single: neg[neg.length - 1], weight: 1 };
  }
}

export function evaluateSmartBoneDrivers(
  bones: BoneNode[],
  poses: Record<string, BonePoseTransform>,
  skipBoneId?: string
): SmartBoneEvaluation {
  const vectorDeltas = new Map<
    string,
    Array<{ dx: number; dy: number; dInX: number; dInY: number; dOutX: number; dOutY: number }>
  >();
  const boneRotOffsets = new Map<string, number>();
  const layerVisOverrides = new Map<string, boolean>();
  let liquidSmoothnessDelta = 0;

  for (const b of bones) {
    if (!b.smartAction?.enabled || b.smartAction.stops.length === 0) continue;
    if (skipBoneId && b.id === skipBoneId) continue;

    const p = poses[b.id];
    const deltaDeg = ((p?.rotationRad ?? 0) * 180) / Math.PI;
    const match = interpolateStopsForBone(b.smartAction.stops, deltaDeg);
    if (!match) continue;

    const applyStop = (stop: SmartBoneStop, weight: number) => {
      if (weight <= 0.001) return;
      for (const vm of stop.vectorMorphs) {
        let cur = vectorDeltas.get(vm.shapeId);
        if (!cur) {
          cur = vm.anchorDeltas.map((d) => ({
            dx: d.dx * weight,
            dy: d.dy * weight,
            dInX: d.dInX * weight,
            dInY: d.dInY * weight,
            dOutX: d.dOutX * weight,
            dOutY: d.dOutY * weight,
          }));
          vectorDeltas.set(vm.shapeId, cur);
        } else {
          for (let i = 0; i < vm.anchorDeltas.length; i++) {
            const d = vm.anchorDeltas[i];
            if (!cur[i]) {
              cur[i] = {
                dx: d.dx * weight,
                dy: d.dy * weight,
                dInX: d.dInX * weight,
                dInY: d.dInY * weight,
                dOutX: d.dOutX * weight,
                dOutY: d.dOutY * weight,
              };
            } else {
              cur[i].dx += d.dx * weight;
              cur[i].dy += d.dy * weight;
              cur[i].dInX += d.dInX * weight;
              cur[i].dInY += d.dInY * weight;
              cur[i].dOutX += d.dOutX * weight;
              cur[i].dOutY += d.dOutY * weight;
            }
          }
        }
      }
      for (const bo of stop.boneOffsets) {
        if (bo.boneId === b.id) continue;
        boneRotOffsets.set(bo.boneId, (boneRotOffsets.get(bo.boneId) ?? 0) + bo.dRotationRad * weight);
      }
      if (weight >= 0.48) {
        for (const ls of stop.layerSwitches) {
          layerVisOverrides.set(ls.layerId, ls.visibleWhenInRange);
        }
      }
      if (stop.liquidSmoothnessDelta) {
        liquidSmoothnessDelta += stop.liquidSmoothnessDelta * weight;
      }
    };

    if ('single' in match) {
      applyStop(match.single, match.weight);
    } else {
      applyStop(match.a, 1 - match.t);
      applyStop(match.b, match.t);
    }
  }

  return { vectorDeltas, boneRotOffsets, layerVisOverrides, liquidSmoothnessDelta };
}

export function evaluateSkeleton(
  bones: BoneNode[],
  poses: Record<string, BonePoseTransform>,
  applySmartOffsets = true
): Map<string, EvaluatedBone> {
  const result = new Map<string, EvaluatedBone>();
  if (bones.length === 0) return result;

  const smartEval = applySmartOffsets ? evaluateSmartBoneDrivers(bones, poses) : null;
  const boneMap = new Map<string, BoneNode>();
  for (const b of bones) boneMap.set(b.id, b);

  const visited = new Set<string>();
  const visiting = new Set<string>();

  const evalBone = (id: string): EvaluatedBone | null => {
    const existing = result.get(id);
    if (existing) return existing;
    if (visiting.has(id)) return null;
    const b = boneMap.get(id);
    if (!b) return null;
    visiting.add(id);

    const parentEval = b.parentId ? evalBone(b.parentId) : null;
    const pose = poses[b.id] ?? { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 };
    const smartRot = smartEval?.boneRotOffsets.get(b.id) ?? 0;

    let deltaRot = (pose.rotationRad ?? 0) + smartRot;
    if (typeof b.minAngleDeg === 'number' && typeof b.maxAngleDeg === 'number') {
      const minR = (b.minAngleDeg * Math.PI) / 180;
      const maxR = (b.maxAngleDeg * Math.PI) / 180;
      deltaRot = clamp(deltaRot, Math.min(minR, maxR), Math.max(minR, maxR));
    }

    const restLocalAngle = b.restAngleRad;
    let restStart: Point2D;
    let restWorldAngle: number;
    let worldStart: Point2D;
    let worldAngle: number;

    if (parentEval) {
      const cosR = Math.cos(parentEval.restWorldAngleRad);
      const sinR = Math.sin(parentEval.restWorldAngleRad);
      restStart = {
        x: parentEval.restWorldEnd.x + b.localOffsetX * cosR - b.localOffsetY * sinR,
        y: parentEval.restWorldEnd.y + b.localOffsetX * sinR + b.localOffsetY * cosR,
      };
      restWorldAngle = parentEval.restWorldAngleRad + restLocalAngle;

      const cosW = Math.cos(parentEval.worldAngleRad);
      const sinW = Math.sin(parentEval.worldAngleRad);
      worldStart = {
        x: parentEval.worldEnd.x + (b.localOffsetX + (pose.tx ?? 0)) * cosW - (b.localOffsetY + (pose.ty ?? 0)) * sinW,
        y: parentEval.worldEnd.y + (b.localOffsetX + (pose.tx ?? 0)) * sinW + (b.localOffsetY + (pose.ty ?? 0)) * cosW,
      };
      worldAngle = parentEval.worldAngleRad + restLocalAngle + deltaRot;
    } else {
      restStart = { x: b.x, y: b.y };
      restWorldAngle = restLocalAngle;
      worldStart = { x: b.x + (pose.tx ?? 0), y: b.y + (pose.ty ?? 0) };
      worldAngle = restLocalAngle + deltaRot;
    }

    const len = Math.max(4, b.length * (pose.lengthScale ?? 1));
    const restEnd: Point2D = {
      x: restStart.x + Math.cos(restWorldAngle) * b.length,
      y: restStart.y + Math.sin(restWorldAngle) * b.length,
    };
    const worldEnd: Point2D = {
      x: worldStart.x + Math.cos(worldAngle) * len,
      y: worldStart.y + Math.sin(worldAngle) * len,
    };

    const evaluated: EvaluatedBone = {
      id: b.id,
      worldStart,
      worldEnd,
      worldAngleRad: worldAngle,
      restWorldStart: restStart,
      restWorldEnd: restEnd,
      restWorldAngleRad: restWorldAngle,
      deltaRotationRad: normalizeAngleRad(worldAngle - restWorldAngle),
      length: len,
      parentId: b.parentId,
      color: b.color,
      isSmartBone: Boolean(b.smartAction?.enabled),
      pinned: Boolean(b.pinned),
    };
    visiting.delete(id);
    visited.add(id);
    result.set(id, evaluated);
    return evaluated;
  };

  for (const b of bones) {
    if (!visited.has(b.id)) evalBone(b.id);
  }
  return result;
}

/**
 * Multi-joint Inverse Kinematics solver (CCD with angle limits & pinned-bone chain stop).
 * Dragging a hand/wrist bone end naturally bends the elbow & shoulder in real time.
 */
export function solveChainIK(
  bones: BoneNode[],
  basePoses: Record<string, BonePoseTransform>,
  effectorBoneId: string,
  targetWorld: Point2D,
  maxChainLength = 4
): Record<string, BonePoseTransform> {
  const nextPoses: Record<string, BonePoseTransform> = {};
  for (const k of Object.keys(basePoses)) {
    nextPoses[k] = { ...basePoses[k] };
  }
  for (const b of bones) {
    if (!nextPoses[b.id]) nextPoses[b.id] = { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 };
  }

  const boneMap = new Map<string, BoneNode>();
  for (const b of bones) boneMap.set(b.id, b);

  // Build ancestor chain from effector up to root or nearest pinned ancestor
  const chain: BoneNode[] = [];
  let cur: BoneNode | undefined = boneMap.get(effectorBoneId);
  while (cur && chain.length < maxChainLength) {
    chain.push(cur);
    if (cur.pinned && chain.length > 1) break;
    if (!cur.parentId) break;
    const parent = boneMap.get(cur.parentId);
    if (!parent || !parent.ikEnabled) break;
    cur = parent;
  }

  if (chain.length === 0) return nextPoses;

  const clampBoneRotation = (node: BoneNode, rot: number) => {
    let r = normalizeAngleRad(rot);
    if (typeof node.minAngleDeg === 'number' && typeof node.maxAngleDeg === 'number') {
      const minR = (node.minAngleDeg * Math.PI) / 180;
      const maxR = (node.maxAngleDeg * Math.PI) / 180;
      r = clamp(r, Math.min(minR, maxR), Math.max(minR, maxR));
    }
    return r;
  };

  // Iterative CCD from effector to root
  const iterations = chain.length === 1 ? 1 : 12;
  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 0; i < chain.length; i++) {
      const node = chain[i];
      const evalMap = evaluateSkeleton(bones, nextPoses, false);
      const effEval = evalMap.get(effectorBoneId);
      const jointEval = evalMap.get(node.id);
      if (!effEval || !jointEval) continue;

      const curEnd = effEval.worldEnd;
      const jx = jointEval.worldStart.x;
      const jy = jointEval.worldStart.y;

      const toEffX = curEnd.x - jx;
      const toEffY = curEnd.y - jy;
      const toTargetX = targetWorld.x - jx;
      const toTargetY = targetWorld.y - jy;

      if (Math.hypot(toEffX, toEffY) < 1e-3 || Math.hypot(toTargetX, toTargetY) < 1e-3) continue;

      const aEff = Math.atan2(toEffY, toEffX);
      const aTgt = Math.atan2(toTargetY, toTargetX);
      const delta = normalizeAngleRad(aTgt - aEff);

      const damp = chain.length > 2 && i === chain.length - 1 ? 0.72 : 1;
      const curRot = nextPoses[node.id]?.rotationRad ?? 0;
      nextPoses[node.id] = {
        ...nextPoses[node.id],
        rotationRad: clampBoneRotation(node, curRot + delta * damp),
      };
    }
  }

  return nextPoses;
}

export interface BoneHitResult {
  boneId: string;
  part: 'tail' | 'head' | 'body';
  dist: number;
}

export function pointToSegmentDist(p: Point2D, a: Point2D, b: Point2D): { dist: number; t: number } {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  if (len2 < 1e-4) return { dist: Math.hypot(p.x - a.x, p.y - a.y), t: 0 };
  const t = clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / len2, 0, 1);
  const px = a.x + vx * t;
  const py = a.y + vy * t;
  return { dist: Math.hypot(p.x - px, p.y - py), t };
}

export function hitTestEvaluatedBones(
  pt: Point2D,
  evalMap: Map<string, EvaluatedBone>,
  scale: number
): BoneHitResult | null {
  const jointTol = 15 / Math.max(0.15, scale);
  const bodyTol = 13 / Math.max(0.15, scale);

  let bestTail: BoneHitResult | null = null;
  let bestHead: BoneHitResult | null = null;
  let bestBody: BoneHitResult | null = null;

  evalMap.forEach((eb) => {
    const dTail = Math.hypot(pt.x - eb.worldEnd.x, pt.y - eb.worldEnd.y);
    if (dTail <= jointTol && (!bestTail || dTail < bestTail.dist)) {
      bestTail = { boneId: eb.id, part: 'tail', dist: dTail };
    }
    const dHead = Math.hypot(pt.x - eb.worldStart.x, pt.y - eb.worldStart.y);
    if (dHead <= jointTol && (!bestHead || dHead < bestHead.dist)) {
      bestHead = { boneId: eb.id, part: 'head', dist: dHead };
    }
    const seg = pointToSegmentDist(pt, eb.worldStart, eb.worldEnd);
    if (seg.dist <= bodyTol && (!bestBody || seg.dist < bestBody.dist)) {
      bestBody = { boneId: eb.id, part: seg.t > 0.78 ? 'tail' : seg.t < 0.22 ? 'head' : 'body', dist: seg.dist };
    }
  });

  return bestTail ?? bestHead ?? bestBody;
}

/**
 * Computes rigid or LBS deformed world position for a rest-pose document point under bone weights.
 */
export function deformPointByBones(
  pt: Point2D,
  bones: BoneNode[],
  evalMap: Map<string, EvaluatedBone>,
  singleBoneId?: string | null,
  allowedBoneIds?: string[]
): Point2D {
  if (evalMap.size === 0) return pt;

  if (singleBoneId) {
    const eb = evalMap.get(singleBoneId);
    if (!eb) return pt;
    const dAng = eb.worldAngleRad - eb.restWorldAngleRad;
    const dx = pt.x - eb.restWorldStart.x;
    const dy = pt.y - eb.restWorldStart.y;
    const c = Math.cos(dAng);
    const s = Math.sin(dAng);
    return {
      x: eb.worldStart.x + dx * c - dy * s,
      y: eb.worldStart.y + dx * s + dy * c,
    };
  }

  // Multi-bone Linear Blend Skinning using inverse-distance capsule weights
  let sumX = 0;
  let sumY = 0;
  let sumW = 0;
  const allowSet = allowedBoneIds && allowedBoneIds.length > 0 ? new Set(allowedBoneIds) : null;

  for (const b of bones) {
    if (allowSet && !allowSet.has(b.id)) continue;
    const eb = evalMap.get(b.id);
    if (!eb) continue;
    const strength = Math.max(8, b.strength || 80);
    const { dist } = pointToSegmentDist(pt, eb.restWorldStart, eb.restWorldEnd);
    const falloff = dist / strength;
    const w = 1 / (0.04 + falloff * falloff * falloff + falloff * 0.35);

    const dAng = eb.worldAngleRad - eb.restWorldAngleRad;
    const dx = pt.x - eb.restWorldStart.x;
    const dy = pt.y - eb.restWorldStart.y;
    const c = Math.cos(dAng);
    const s = Math.sin(dAng);
    const tx = eb.worldStart.x + dx * c - dy * s;
    const ty = eb.worldStart.y + dx * s + dy * c;
    sumX += tx * w;
    sumY += ty * w;
    sumW += w;
  }

  if (sumW <= 1e-6) return pt;
  return { x: sumX / sumW, y: sumY / sumW };
}

function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  img: HTMLCanvasElement,
  sx0: number,
  sy0: number,
  sx1: number,
  sy1: number,
  sx2: number,
  sy2: number,
  dx0: number,
  dy0: number,
  dx1: number,
  dy1: number,
  dx2: number,
  dy2: number
) {
  const denom = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
  if (Math.abs(denom) < 1e-5) return;

  const inv = 1 / denom;
  const a = ((dx1 - dx0) * (sy2 - sy0) - (dx2 - dx0) * (sy1 - sy0)) * inv;
  const b = ((dy1 - dy0) * (sy2 - sy0) - (dy2 - dy0) * (sy1 - sy0)) * inv;
  const c = ((dx2 - dx0) * (sx1 - sx0) - (dx1 - dx0) * (sx2 - sx0)) * inv;
  const d = ((dy2 - dy0) * (sx1 - sx0) - (dy1 - dy0) * (sx2 - sx0)) * inv;
  const e = dx0 - a * sx0 - c * sy0;
  const f = dy0 - b * sx0 - d * sy0;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(dx0, dy0);
  ctx.lineTo(dx1, dy1);
  ctx.lineTo(dx2, dy2);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

const layerBoundsCache = new WeakMap<HTMLCanvasElement, { w: number; h: number; bounds: { x: number; y: number; w: number; h: number } | null }>();

function getFastNonEmptyBounds(canvas: HTMLCanvasElement): { x: number; y: number; w: number; h: number } | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const w = canvas.width;
  const h = canvas.height;
  if (w <= 0 || h <= 0) return null;
  const data = ctx.getImageData(0, 0, w, h).data;
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  const step = 2;
  for (let y = 0; y < h; y += step) {
    const row = y * w;
    for (let x = 0; x < w; x += step) {
      if (data[(row + x) * 4 + 3] > 3) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;
  return {
    x: Math.max(0, minX - 4),
    y: Math.max(0, minY - 4),
    w: Math.min(w - Math.max(0, minX - 4), maxX - minX + 10),
    h: Math.min(h - Math.max(0, minY - 4), maxY - minY + 10),
  };
}

export function invalidateRigBoundsCache(canvas: HTMLCanvasElement | undefined) {
  if (canvas) layerBoundsCache.delete(canvas);
}

/**
 * Draws a layer canvas transformed by either Rigid Layer Bind or Multi-Bone Flexi-Bind.
 */
export function drawRigBoundLayerCanvas(
  targetCtx: CanvasRenderingContext2D,
  layerCanvas: HTMLCanvasElement,
  binding: LayerRigBinding | undefined,
  bones: BoneNode[],
  evalMap: Map<string, EvaluatedBone>
) {
  if (!binding || binding.mode === 'none' || evalMap.size === 0 || bones.length === 0) {
    targetCtx.drawImage(layerCanvas, 0, 0);
    return;
  }

  if (binding.mode === 'layer') {
    const eb = binding.boneId ? evalMap.get(binding.boneId) : null;
    if (!eb) {
      targetCtx.drawImage(layerCanvas, 0, 0);
      return;
    }
    const dAng = eb.worldAngleRad - eb.restWorldAngleRad;
    targetCtx.save();
    targetCtx.translate(eb.worldStart.x, eb.worldStart.y);
    targetCtx.rotate(dAng);
    targetCtx.translate(-eb.restWorldStart.x, -eb.restWorldStart.y);
    targetCtx.drawImage(layerCanvas, 0, 0);
    targetCtx.restore();
    return;
  }

  // Flexi-bind: 14x14 mesh over non-empty bounding box
  let cached = layerBoundsCache.get(layerCanvas);
  if (!cached || cached.w !== layerCanvas.width || cached.h !== layerCanvas.height) {
    cached = { w: layerCanvas.width, h: layerCanvas.height, bounds: getFastNonEmptyBounds(layerCanvas) };
    layerBoundsCache.set(layerCanvas, cached);
  }
  const bounds = cached.bounds;
  if (!bounds || bounds.w < 2 || bounds.h < 2) return;

  const gridN = 14;
  const cols = gridN + 1;
  const srcPts: Point2D[] = new Array(cols * cols);
  const dstPts: Point2D[] = new Array(cols * cols);

  for (let iy = 0; iy <= gridN; iy++) {
    const v = iy / gridN;
    const sy = bounds.y + v * bounds.h;
    for (let ix = 0; ix <= gridN; ix++) {
      const u = ix / gridN;
      const sx = bounds.x + u * bounds.w;
      const sp = { x: sx, y: sy };
      const idx = iy * cols + ix;
      srcPts[idx] = sp;
      dstPts[idx] = deformPointByBones(sp, bones, evalMap, null, binding.flexiBoneIds);
    }
  }

  for (let iy = 0; iy < gridN; iy++) {
    for (let ix = 0; ix < gridN; ix++) {
      const i00 = iy * cols + ix;
      const i10 = i00 + 1;
      const i01 = i00 + cols;
      const i11 = i01 + 1;

      const s00 = srcPts[i00], s10 = srcPts[i10], s01 = srcPts[i01], s11 = srcPts[i11];
      const d00 = dstPts[i00], d10 = dstPts[i10], d01 = dstPts[i01], d11 = dstPts[i11];

      drawTexturedTriangle(targetCtx, layerCanvas, s00.x, s00.y, s10.x, s10.y, s11.x, s11.y, d00.x, d00.y, d10.x, d10.y, d11.x, d11.y);
      drawTexturedTriangle(targetCtx, layerCanvas, s00.x, s00.y, s11.x, s11.y, s01.x, s01.y, d00.x, d00.y, d11.x, d11.y, d01.x, d01.y);
    }
  }
}

function interpolateAnchors(a: PenAnchor[], b: PenAnchor[], t: number): PenAnchor[] {
  const n = Math.min(a.length, b.length);
  const out: PenAnchor[] = new Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = {
      id: a[i].id,
      x: a[i].x + (b[i].x - a[i].x) * t,
      y: a[i].y + (b[i].y - a[i].y) * t,
      inX: a[i].inX + (b[i].inX - a[i].inX) * t,
      inY: a[i].inY + (b[i].inY - a[i].inY) * t,
      outX: a[i].outX + (b[i].outX - a[i].outX) * t,
      outY: a[i].outY + (b[i].outY - a[i].outY) * t,
      corner: a[i].corner,
    };
  }
  if (a.length > n) {
    for (let i = n; i < a.length; i++) out.push({ ...a[i] });
  }
  return out;
}

export function isBoneRigStoppedAtFrame(rig: AnimationRigState, frame: number): boolean {
  if (typeof rig.boneStopFrame === 'number' && frame > rig.boneStopFrame) return true;
  if (rig.boneKeyframes.length >= 2) {
    let maxF = -Infinity;
    for (const k of rig.boneKeyframes) {
      if (k.frame > maxF) maxF = k.frame;
    }
    if (frame > maxF) return true;
  }
  return false;
}

export function samplePuppetPointsAtFrame(
  shape: PuppetShape,
  keyframes: PuppetKeyframe[],
  frame: number,
  ignoreStopCutoff = false
): Point2D[] | null {
  if (!keyframes || keyframes.length === 0) return null;
  const shapeKeys = keyframes
    .filter((kf) => Boolean(kf.shapes[shape.id]))
    .sort((a, b) => a.frame - b.frame);
  if (shapeKeys.length === 0) return null;

  const firstKey = shapeKeys[0];
  const lastKey = shapeKeys[shapeKeys.length - 1];
  // When keyed with a span (2+ keys), stop puppet animation past the last keyframe until another key is added
  if (!ignoreStopCutoff && shapeKeys.length >= 2) {
    if (frame < firstKey.frame || frame > lastKey.frame) return null;
  }

  let prev: PuppetKeyframe | null = null;
  let next: PuppetKeyframe | null = null;
  for (const kf of shapeKeys) {
    if (kf.frame <= frame) prev = kf;
    if (kf.frame >= frame && !next) next = kf;
  }
  if (!prev && !next) return null;
  if (prev && next && prev !== next) {
    const pPts = prev.shapes[shape.id];
    const nPts = next.shapes[shape.id];
    const span = Math.max(1e-5, next.frame - prev.frame);
    const u = applyInterpolation((frame - prev.frame) / span, prev.easing);
    const count = Math.min(pPts.length, nPts.length);
    const out: Point2D[] = new Array(count);
    for (let i = 0; i < count; i++) {
      out[i] = {
        x: pPts[i].x + (nPts[i].x - pPts[i].x) * u,
        y: pPts[i].y + (nPts[i].y - pPts[i].y) * u,
      };
    }
    return out;
  }
  const single = (prev ?? next)!;
  return single.shapes[shape.id].map((p) => ({ x: p.x, y: p.y }));
}

function evaluateBaseVectorsAtFrame(
  rig: AnimationRigState,
  frame: number,
  evalMap: Map<string, EvaluatedBone>,
  smartEval: SmartBoneEvaluation,
  ignoreStopCutoff = false
): VectorShapeItem[] {
  if (rig.vectorShapes.length === 0) return [];
  const sortedKeys = [...rig.vectorKeyframes].sort((a, b) => a.frame - b.frame);
  const bonesStopped = !ignoreStopCutoff && isBoneRigStoppedAtFrame(rig, frame);

  const out: VectorShapeItem[] = [];
  for (const shape of rig.vectorShapes) {
    const shapeKeys = sortedKeys.filter((kf) => Boolean(kf.shapes[shape.id]));
    if (!ignoreStopCutoff) {
      if (shapeKeys.length >= 2) {
        const minF = shapeKeys[0].frame;
        const maxF = shapeKeys[shapeKeys.length - 1].frame;
        if (frame < minF || frame > maxF) continue;
      } else if (shapeKeys.length === 1 && shape.stoppedAfterKey) {
        if (frame !== shapeKeys[0].frame) continue;
      } else if (shapeKeys.length === 0 && typeof shape.startFrame === 'number') {
        if (frame < shape.startFrame) continue;
      }
      const shapeLayerBind = rig.layerBindings[shape.layerId];
      const hasBoneBinding =
        Boolean(shape.boundBoneId) ||
        Boolean(shape.anchorBoneIds?.some(Boolean)) ||
        shapeLayerBind?.mode === 'layer' ||
        shapeLayerBind?.mode === 'flexi';
      if (bonesStopped && hasBoneBinding) continue;
    }

    let anchors = shape.anchors.map((a) => ({ ...a }));
    let fillColor = shape.fillColor;
    let strokeColor = shape.strokeColor;
    let opacity = shape.opacity;
    let liquidSmoothness = shape.liquidSmoothness;

    // 1. Keyframe interpolation
    if (shapeKeys.length > 0) {
      let prev: VectorKeyframe | null = null;
      let next: VectorKeyframe | null = null;
      for (const kf of shapeKeys) {
        if (kf.frame <= frame) prev = kf;
        if (kf.frame >= frame && !next) next = kf;
      }
      if (prev && next && prev !== next) {
        const pPose = prev.shapes[shape.id];
        const nPose = next.shapes[shape.id];
        const span = Math.max(1e-5, next.frame - prev.frame);
        const u = applyInterpolation((frame - prev.frame) / span, prev.easing);
        anchors = interpolateAnchors(pPose.anchors, nPose.anchors, u);
        if (pPose.opacity !== undefined && nPose.opacity !== undefined) {
          opacity = pPose.opacity + (nPose.opacity - pPose.opacity) * u;
        }
        if (pPose.liquidSmoothness !== undefined && nPose.liquidSmoothness !== undefined) {
          liquidSmoothness = pPose.liquidSmoothness + (nPose.liquidSmoothness - pPose.liquidSmoothness) * u;
        }
        if (u < 0.5 && pPose.fillColor) fillColor = pPose.fillColor;
        else if (u >= 0.5 && nPose.fillColor) fillColor = nPose.fillColor;
        if (u < 0.5 && pPose.strokeColor) strokeColor = pPose.strokeColor;
        else if (u >= 0.5 && nPose.strokeColor) strokeColor = nPose.strokeColor;
      } else if (prev && prev.shapes[shape.id]) {
        const pose = prev.shapes[shape.id];
        anchors = pose.anchors.map((a) => ({ ...a }));
        if (pose.fillColor) fillColor = pose.fillColor;
        if (pose.strokeColor) strokeColor = pose.strokeColor;
        if (pose.opacity !== undefined) opacity = pose.opacity;
        if (pose.liquidSmoothness !== undefined) liquidSmoothness = pose.liquidSmoothness;
      } else if (next && next.shapes[shape.id]) {
        const pose = next.shapes[shape.id];
        anchors = pose.anchors.map((a) => ({ ...a }));
        if (pose.fillColor) fillColor = pose.fillColor;
        if (pose.strokeColor) strokeColor = pose.strokeColor;
        if (pose.opacity !== undefined) opacity = pose.opacity;
        if (pose.liquidSmoothness !== undefined) liquidSmoothness = pose.liquidSmoothness;
      }
    }

    // 2. Smart Bone morph deltas
    const deltas = smartEval.vectorDeltas.get(shape.id);
    if (deltas) {
      anchors = anchors.map((a, i) => {
        const d = deltas[i];
        if (!d) return a;
        return {
          ...a,
          x: a.x + d.dx,
          y: a.y + d.dy,
          inX: a.inX + d.dInX,
          inY: a.inY + d.dInY,
          outX: a.outX + d.dOutX,
          outY: a.outY + d.dOutY,
        };
      });
    }

    if (shape.isLiquid && smartEval.liquidSmoothnessDelta !== 0) {
      liquidSmoothness = clamp(liquidSmoothness + smartEval.liquidSmoothnessDelta, 2, 48);
    }

    // 3. Bone deformation (per-shape or per-anchor or automatic flexi when layer has flexi bind)
    const layerBinding = rig.layerBindings[shape.layerId];
    const hasPointBinds = shape.anchorBoneIds?.some(Boolean);
    const shouldFlexi = !shape.boundBoneId && !hasPointBinds && layerBinding?.mode === 'flexi';
    const effectiveShapeBone =
      shape.boundBoneId ?? (layerBinding?.mode === 'layer' ? layerBinding.boneId : null);

    if (evalMap.size > 0 && (effectiveShapeBone || hasPointBinds || shouldFlexi)) {
      anchors = anchors.map((a, idx) => {
        const bId = shape.anchorBoneIds?.[idx] ?? effectiveShapeBone;
        const p0 = deformPointByBones(
          { x: a.x, y: a.y },
          rig.bones,
          evalMap,
          bId,
          shouldFlexi ? layerBinding?.flexiBoneIds : undefined
        );
        const pIn = deformPointByBones(
          { x: a.inX, y: a.inY },
          rig.bones,
          evalMap,
          bId,
          shouldFlexi ? layerBinding?.flexiBoneIds : undefined
        );
        const pOut = deformPointByBones(
          { x: a.outX, y: a.outY },
          rig.bones,
          evalMap,
          bId,
          shouldFlexi ? layerBinding?.flexiBoneIds : undefined
        );
        return {
          ...a,
          x: p0.x,
          y: p0.y,
          inX: pIn.x,
          inY: pIn.y,
          outX: pOut.x,
          outY: pOut.y,
        };
      });
    }

    out.push({
      ...shape,
      anchors,
      fillColor,
      strokeColor,
      opacity,
      liquidSmoothness,
    });
  }
  return out;
}

interface FloorGeom {
  x1: number;
  y1: number;
  segLen: number;
  tx: number;
  ty: number;
  nx: number;
  ny: number;
}

function buildFloorGeom(fl: LiquidFloorLine): FloorGeom | null {
  const dx = fl.x2 - fl.x1;
  const dy = fl.y2 - fl.y1;
  const segLen = Math.hypot(dx, dy);
  if (segLen < 4) return null;
  const tx = dx / segLen;
  const ty = dy / segLen;
  // Choose upward normal (negative Y in canvas screen coordinates)
  let nx = -ty;
  let ny = tx;
  if (ny > 0) {
    nx = ty;
    ny = -tx;
  }
  return { x1: fl.x1, y1: fl.y1, segLen, tx, ty, nx, ny };
}

interface RigidSimSnapshot {
  kind: 'rigid';
  cx: number;
  cy: number;
  vx: number;
  vy: number;
  theta: number;
  omega: number;
}

interface SoftSimSnapshot {
  kind: 'soft';
  px: Float64Array;
  py: Float64Array;
  vx: Float64Array;
  vy: Float64Array;
}

type ShapeSimSnapshot = RigidSimSnapshot | SoftSimSnapshot;

const simStepCache = new WeakMap<
  AnimationRigState,
  Map<string, Map<number, ShapeSimSnapshot>>
>();

function simulateRigidBodyFrames(
  baseAnchors: PenAnchor[],
  floor: FloorGeom,
  fl: LiquidFloorLine,
  targetFrame: number,
  shapeCache?: Map<number, ShapeSimSnapshot>
): PenAnchor[] {
  if (targetFrame <= 0 || baseAnchors.length < 2) return baseAnchors;
  const n = baseAnchors.length;
  let cx0 = 0;
  let cy0 = 0;
  for (const a of baseAnchors) {
    cx0 += a.x;
    cy0 += a.y;
  }
  cx0 /= n;
  cy0 /= n;

  const locals = baseAnchors.map((a) => ({
    rx: a.x - cx0,
    ry: a.y - cy0,
    inRx: a.inX - cx0,
    inRy: a.inY - cy0,
    outRx: a.outX - cx0,
    outRy: a.outY - cy0,
  }));

  // Sample Bezier curve midpoints so rounded shapes collide cleanly with angled floors
  const sampleLocals: Array<{ rx: number; ry: number }> = [];
  for (let i = 0; i < n; i++) {
    sampleLocals.push({ rx: locals[i].rx, ry: locals[i].ry });
    const b = locals[(i + 1) % n];
    const a = locals[i];
    sampleLocals.push({
      rx: 0.125 * a.rx + 0.375 * a.outRx + 0.375 * b.inRx + 0.125 * b.rx,
      ry: 0.125 * a.ry + 0.375 * a.outRy + 0.375 * b.inRy + 0.125 * b.ry,
    });
  }

  // Resume from closest cached simulation frame <= targetFrame (O(1) per frame during scrubbing/playback!)
  let startF = 0;
  let cx = cx0;
  let cy = cy0;
  let vx = 0;
  let vy = 0;
  let theta = 0;
  let omega = 0;

  if (shapeCache) {
    const exact = shapeCache.get(targetFrame);
    if (exact && exact.kind === 'rigid') {
      cx = exact.cx;
      cy = exact.cy;
      theta = exact.theta;
      startF = targetFrame;
    } else {
      for (let f = targetFrame - 1; f >= 1; f--) {
        const snap = shapeCache.get(f);
        if (snap && snap.kind === 'rigid') {
          cx = snap.cx;
          cy = snap.cy;
          vx = snap.vx;
          vy = snap.vy;
          theta = snap.theta;
          omega = snap.omega;
          startF = f;
          break;
        }
      }
    }
  }

  const g = clamp(fl.gravity, 0.1, 4) * 860;
  const bounce = clamp(fl.bounce, 0, 0.88);
  const friction = clamp(fl.friction, 0, 1);
  const substeps = 2;
  const subDt = 1 / (18 * substeps);
  const endF = Math.min(400, targetFrame);

  for (let f = startF + 1; f <= endF; f++) {
    for (let step = 0; step < substeps; step++) {
      vy += g * subDt;
      cx += vx * subDt;
      cy += vy * subDt;
      theta += omega * subDt;

      const c = Math.cos(theta);
      const s = Math.sin(theta);

      let minDist = Infinity;
      let hitX = cx;
      let hitY = cy;
      for (let i = 0; i < sampleLocals.length; i++) {
        const sl = sampleLocals[i];
        const wx = cx + sl.rx * c - sl.ry * s;
        const wy = cy + sl.rx * s + sl.ry * c;
        const proj = (wx - floor.x1) * floor.tx + (wy - floor.y1) * floor.ty;
        if (proj < -24 || proj > floor.segLen + 24) continue;
        const d = (wx - floor.x1) * floor.nx + (wy - floor.y1) * floor.ny;
        if (d < minDist) {
          minDist = d;
          hitX = wx;
          hitY = wy;
        }
      }

      if (minDist < 0) {
        cx += -minDist * floor.nx;
        cy += -minDist * floor.ny;
        const rx = hitX - cx;
        const ry = hitY - cy;
        const vpx = vx - omega * ry;
        const vpy = vy + omega * rx;
        const vn = vpx * floor.nx + vpy * floor.ny;
        let vt = vpx * floor.tx + vpy * floor.ty;

        let nextVn = vn;
        if (vn < 0) {
          nextVn = Math.abs(vn) < 28 ? 0 : -vn * bounce;
          const jN = nextVn - vn;
          const torque = rx * floor.ny - ry * floor.nx;
          omega += -torque * jN * 0.00028;
        }
        const slopeAngle = Math.atan2(floor.ty, floor.tx);
        const angDiff = normalizeAngleRad(slopeAngle - theta);
        if (Math.abs(angDiff) < 0.7) {
          omega += angDiff * 1.4 * subDt * 60 * 0.09;
        }
        vt *= 1 - friction * 0.16;
        vx = vt * floor.tx + nextVn * floor.nx;
        vy = vt * floor.ty + nextVn * floor.ny;
        omega *= 0.85;
      }

      vx *= 0.996;
      vy *= 0.996;
      omega *= 0.95;
    }

    shapeCache?.set(f, { kind: 'rigid', cx, cy, vx, vy, theta, omega });
  }

  const cf = Math.cos(theta);
  const sf = Math.sin(theta);
  return baseAnchors.map((a, i) => {
    const l = locals[i];
    return {
      ...a,
      x: cx + l.rx * cf - l.ry * sf,
      y: cy + l.rx * sf + l.ry * cf,
      inX: cx + l.inRx * cf - l.inRy * sf,
      inY: cy + l.inRx * sf + l.inRy * cf,
      outX: cx + l.outRx * cf - l.outRy * sf,
      outY: cy + l.outRx * sf + l.outRy * cf,
    };
  });
}

function simulateSoftBodyFrames(
  baseAnchors: PenAnchor[],
  floor: FloorGeom,
  fl: LiquidFloorLine,
  targetFrame: number,
  shapeCache?: Map<number, ShapeSimSnapshot>
): PenAnchor[] {
  if (targetFrame <= 0 || baseAnchors.length < 2) return baseAnchors;
  const n = baseAnchors.length;
  let cx0 = 0;
  let cy0 = 0;
  for (const a of baseAnchors) {
    cx0 += a.x;
    cy0 += a.y;
  }
  cx0 /= n;
  cy0 /= n;

  const rx0 = baseAnchors.map((a) => a.x - cx0);
  const ry0 = baseAnchors.map((a) => a.y - cy0);
  const inOffX = baseAnchors.map((a) => a.inX - a.x);
  const inOffY = baseAnchors.map((a) => a.inY - a.y);
  const outOffX = baseAnchors.map((a) => a.outX - a.x);
  const outOffY = baseAnchors.map((a) => a.outY - a.y);

  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const vx = new Float64Array(n);
  const vy = new Float64Array(n);

  let startF = 0;
  let foundExact = false;
  if (shapeCache) {
    const exact = shapeCache.get(targetFrame);
    if (exact && exact.kind === 'soft' && exact.px.length === n) {
      px.set(exact.px);
      py.set(exact.py);
      startF = targetFrame;
      foundExact = true;
    } else {
      for (let f = targetFrame - 1; f >= 1; f--) {
        const snap = shapeCache.get(f);
        if (snap && snap.kind === 'soft' && snap.px.length === n) {
          px.set(snap.px);
          py.set(snap.py);
          vx.set(snap.vx);
          vy.set(snap.vy);
          startF = f;
          break;
        }
      }
    }
  }
  if (startF === 0 && !foundExact) {
    for (let i = 0; i < n; i++) {
      px[i] = baseAnchors[i].x;
      py[i] = baseAnchors[i].y;
    }
  }

  const g = clamp(fl.gravity, 0.1, 4) * 860;
  const bounce = clamp(fl.bounce, 0, 0.88);
  const friction = clamp(fl.friction, 0, 1);
  const squish = clamp(fl.squish, 0.1, 1);
  const stiffness = 20 * (1 - squish * 0.68);
  const substeps = 2;
  const subDt = 1 / (18 * substeps);
  const endF = Math.min(400, targetFrame);

  for (let f = startF + 1; f <= endF; f++) {
    for (let step = 0; step < substeps; step++) {
      let cx = 0;
      let cy = 0;
      for (let i = 0; i < n; i++) {
        cx += px[i];
        cy += py[i];
      }
      cx /= n;
      cy /= n;

      // Check whether any vertex is currently resting near floor to activate gentle puddle compression
      let floorContactFrac = 0;
      for (let i = 0; i < n; i++) {
        const proj = (px[i] - floor.x1) * floor.tx + (py[i] - floor.y1) * floor.ty;
        if (proj < -24 || proj > floor.segLen + 24) continue;
        const dist = (px[i] - floor.x1) * floor.nx + (py[i] - floor.y1) * floor.ny;
        if (dist <= 6) floorContactFrac += 1 / n;
      }
      const squashX = 1 + squish * 0.42 * Math.min(1, floorContactFrac * 2.2);
      const squashY = 1 / Math.max(0.55, 1 + squish * 0.34 * Math.min(1, floorContactFrac * 2.2));

      // 1. Gravity + Volume-Preserving Soft Rest-Shape Spring
      for (let i = 0; i < n; i++) {
        vy[i] += g * subDt;
        const tgtX = cx + rx0[i] * squashX;
        const tgtY = cy + ry0[i] * squashY;
        vx[i] += (tgtX - px[i]) * stiffness * subDt * 3.8;
        vy[i] += (tgtY - py[i]) * stiffness * subDt * 3.8;

        const j = (i + 1) % n;
        const restLen = Math.hypot(rx0[j] - rx0[i], ry0[j] - ry0[i]);
        const curDx = px[j] - px[i];
        const curDy = py[j] - py[i];
        const curLen = Math.hypot(curDx, curDy);
        if (curLen > 1e-3 && restLen > 1e-3) {
          const diff = (curLen - restLen) / curLen;
          const kEdge = stiffness * 2.1 * subDt;
          const fx = curDx * diff * kEdge;
          const fy = curDy * diff * kEdge;
          vx[i] += fx;
          vy[i] += fy;
          vx[j] -= fx;
          vy[j] -= fy;
        }
      }

      // 2. Integrate + Collide & Smooth Puddle Spread on Floor Line
      for (let i = 0; i < n; i++) {
        px[i] += vx[i] * subDt;
        py[i] += vy[i] * subDt;

        const proj = (px[i] - floor.x1) * floor.tx + (py[i] - floor.y1) * floor.ty;
        if (proj >= -24 && proj <= floor.segLen + 24) {
          const dist = (px[i] - floor.x1) * floor.nx + (py[i] - floor.y1) * floor.ny;
          if (dist < 0) {
            px[i] += -dist * floor.nx;
            py[i] += -dist * floor.ny;

            const vn = vx[i] * floor.nx + vy[i] * floor.ny;
            let vt = vx[i] * floor.tx + vy[i] * floor.ty;
            let nextVn = vn;
            if (vn < 0) {
              nextVn = Math.abs(vn) < 26 ? 0 : -vn * bounce * 0.42;
            }
            const lat = (px[i] - cx) * floor.tx + (py[i] - cy) * floor.ty;
            const spreadImpulse = Math.min(36, -dist * 2.4) * squish;
            vt += Math.sign(lat || (rx0[i] >= 0 ? 1 : -1)) * spreadImpulse;
            vt *= 1 - friction * 0.22;

            vx[i] = vt * floor.tx + nextVn * floor.nx;
            vy[i] = vt * floor.ty + nextVn * floor.ny;
          }
        }

        vx[i] *= 0.962;
        vy[i] *= 0.962;
      }
    }

    shapeCache?.set(f, {
      kind: 'soft',
      px: new Float64Array(px),
      py: new Float64Array(py),
      vx: new Float64Array(vx),
      vy: new Float64Array(vy),
    });
  }

  return baseAnchors.map((a, i) => {
    let inX = px[i] + inOffX[i];
    let inY = py[i] + inOffY[i];
    let outX = px[i] + outOffX[i];
    let outY = py[i] + outOffY[i];
    const dIn = (inX - floor.x1) * floor.nx + (inY - floor.y1) * floor.ny;
    if (dIn < 0) {
      inX += -dIn * floor.nx;
      inY += -dIn * floor.ny;
    }
    const dOut = (outX - floor.x1) * floor.nx + (outY - floor.y1) * floor.ny;
    if (dOut < 0) {
      outX += -dOut * floor.nx;
      outY += -dOut * floor.ny;
    }
    return { ...a, x: px[i], y: py[i], inX, inY, outX, outY };
  });
}

const physicsFrameCache = new WeakMap<
  AnimationRigState,
  Map<number, VectorShapeItem[]>
>();

/**
 * Evaluates all Vector & Liquid shapes at `frame`, combining vector keyframes + Smart Bone morphs + Bone deformations + Incremental Floor Line Physics.
 */
export function evaluateVectorsAtFrame(
  rig: AnimationRigState,
  frame: number,
  evalMap: Map<string, EvaluatedBone>,
  smartEval: SmartBoneEvaluation,
  ignoreStopCutoff = false
): VectorShapeItem[] {
  const baseShapes = evaluateBaseVectorsAtFrame(rig, frame, evalMap, smartEval, ignoreStopCutoff);
  if (baseShapes.length === 0 || !rig.floorLine?.enabled || frame <= 0) {
    return baseShapes;
  }

  const floor = buildFloorGeom(rig.floorLine);
  if (!floor) return baseShapes;

  if (!ignoreStopCutoff) {
    let rigCache = physicsFrameCache.get(rig);
    if (!rigCache) {
      rigCache = new Map();
      physicsFrameCache.set(rig, rigCache);
    }
    const cached = rigCache.get(frame);
    if (cached) return cached;
  }

  let stepRigMap = simStepCache.get(rig);
  if (!stepRigMap) {
    stepRigMap = new Map();
    simStepCache.set(rig, stepRigMap);
  }

  const out = baseShapes.map((sh) => {
    const mode =
      sh.physicsMode !== undefined
        ? sh.physicsMode
        : sh.isLiquid
        ? rig.floorLine.bodyMode
        : 'none';
    if (mode === 'none') return sh;
    let startFrame = sh.startFrame ?? 0;
    for (const kf of rig.vectorKeyframes) {
      if (kf.shapes[sh.id] && kf.frame <= frame && kf.frame > startFrame) {
        startFrame = kf.frame;
      }
    }
    const simFrame = Math.max(0, frame - startFrame);
    if (simFrame === 0) return sh;

    const cacheKey = `${sh.id}:${mode}:${startFrame}`;
    let shapeCache = stepRigMap!.get(cacheKey);
    if (!shapeCache) {
      shapeCache = new Map();
      stepRigMap!.set(cacheKey, shapeCache);
    }

    const deformedAnchors =
      mode === 'rigid'
        ? simulateRigidBodyFrames(sh.anchors, floor, rig.floorLine, simFrame, shapeCache)
        : simulateSoftBodyFrames(sh.anchors, floor, rig.floorLine, simFrame, shapeCache);
    return { ...sh, anchors: deformedAnchors };
  });

  if (!ignoreStopCutoff) {
    let rigCache = physicsFrameCache.get(rig);
    if (!rigCache) {
      rigCache = new Map();
      physicsFrameCache.set(rig, rigCache);
    }
    rigCache.set(frame, out);
  }
  return out;
}

function traceShapePath(ctx: CanvasRenderingContext2D, anchors: PenAnchor[], closed: boolean) {
  if (anchors.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(anchors[0].x, anchors[0].y);
  const segCount = closed ? anchors.length : anchors.length - 1;
  for (let i = 0; i < segCount; i++) {
    const a = anchors[i];
    const b = anchors[(i + 1) % anchors.length];
    const hasOut = Math.hypot(a.outX - a.x, a.outY - a.y) > 0.75;
    const hasIn = Math.hypot(b.inX - b.x, b.inY - b.y) > 0.75;
    if (!hasOut && !hasIn) {
      ctx.lineTo(b.x, b.y);
    } else {
      ctx.bezierCurveTo(a.outX, a.outY, b.inX, b.inY, b.x, b.y);
    }
  }
  if (closed) ctx.closePath();
}

function applyCanvasEffects(
  ctx: CanvasRenderingContext2D,
  effects: LayerEffects | undefined,
  drawCallback: (c: CanvasRenderingContext2D) => void
) {
  if (!effects) {
    drawCallback(ctx);
    return;
  }
  if (effects.dropShadow?.enabled) {
    ctx.save();
    ctx.shadowColor = effects.dropShadow.color;
    ctx.shadowBlur = effects.dropShadow.blur;
    ctx.shadowOffsetX = effects.dropShadow.offsetX;
    ctx.shadowOffsetY = effects.dropShadow.offsetY;
    drawCallback(ctx);
    ctx.restore();
    return;
  }
  if (effects.glow?.enabled) {
    ctx.save();
    ctx.shadowColor = effects.glow.color;
    ctx.shadowBlur = effects.glow.blur;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    drawCallback(ctx);
    ctx.restore();
    return;
  }
  drawCallback(ctx);
}

let liquidScratchA: HTMLCanvasElement | null = null;
let liquidScratchB: HTMLCanvasElement | null = null;

function ensureScratch(cur: HTMLCanvasElement | null, w: number, h: number): HTMLCanvasElement {
  const c = cur ?? document.createElement('canvas');
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  return c;
}

/**
 * Renders a Liquid Shape group via fast metaball blur + crisp threshold pass inside tight bounds.
 */
function renderLiquidShapeGroup(
  targetCtx: CanvasRenderingContext2D,
  groupShapes: VectorShapeItem[],
  docW: number,
  docH: number
) {
  if (groupShapes.length === 0) return;

  let minX = docW;
  let minY = docH;
  let maxX = 0;
  let maxY = 0;
  let maxSmooth = 4;

  for (const s of groupShapes) {
    maxSmooth = Math.max(maxSmooth, s.liquidSmoothness);
    for (const a of s.anchors) {
      minX = Math.min(minX, a.x, a.inX, a.outX);
      minY = Math.min(minY, a.y, a.inY, a.outY);
      maxX = Math.max(maxX, a.x, a.inX, a.outX);
      maxY = Math.max(maxY, a.y, a.inY, a.outY);
    }
  }
  const pad = Math.ceil(maxSmooth * 1.6 + 14);
  const bx = Math.max(0, Math.floor(minX - pad));
  const by = Math.max(0, Math.floor(minY - pad));
  const bw = Math.min(docW - bx, Math.ceil(maxX + pad) - bx);
  const bh = Math.min(docH - by, Math.ceil(maxY + pad) - by);
  if (bw <= 2 || bh <= 2) return;

  const area = bw * bh;
  const ds = area > 48_000 ? 0.5 : 1;
  const sw = Math.max(2, Math.round(bw * ds));
  const sh = Math.max(2, Math.round(bh * ds));

  liquidScratchA = ensureScratch(liquidScratchA, sw, sh);
  liquidScratchB = ensureScratch(liquidScratchB, sw, sh);
  const actx = liquidScratchA.getContext('2d');
  const bctx = liquidScratchB.getContext('2d', { willReadFrequently: true });
  if (!actx || !bctx) return;

  actx.clearRect(0, 0, sw, sh);
  actx.save();
  actx.scale(ds, ds);
  actx.translate(-bx, -by);
  for (const s of groupShapes) {
    if (s.anchors.length < 2) continue;
    actx.save();
    if (s.liquidMode === 'subtract') {
      actx.globalCompositeOperation = 'destination-out';
      actx.fillStyle = '#000000';
      traceShapePath(actx, s.anchors, s.closed);
      actx.fill();
    } else {
      actx.globalCompositeOperation = 'source-over';
      actx.globalAlpha = clamp(s.opacity / 100, 0.05, 1);
      traceShapePath(actx, s.anchors, s.closed);
      if (s.fillEnabled) {
        actx.fillStyle = s.fillColor;
        actx.fill();
      }
      if (s.strokeEnabled && s.strokeWidth > 0) {
        actx.strokeStyle = s.strokeColor;
        actx.lineWidth = s.strokeWidth;
        actx.lineJoin = 'round';
        actx.lineCap = 'round';
        actx.stroke();
      }
    }
    actx.restore();
  }
  actx.restore();

  // Fast metaball fusion blur + alpha contrast threshold (0.5x downscaled on large shapes for 60fps smoothness)
  const blurPx = clamp(Math.round(maxSmooth * 0.55 * ds), 1, 20);
  bctx.clearRect(0, 0, sw, sh);
  bctx.save();
  bctx.filter = `blur(${blurPx}px)`;
  bctx.drawImage(liquidScratchA, 0, 0);
  bctx.restore();

  const img = bctx.getImageData(0, 0, sw, sh);
  const data = img.data;
  for (let i = 3, n = data.length; i < n; i += 4) {
    const a = data[i];
    if (a < 105) {
      data[i] = 0;
    } else if (a < 145) {
      data[i] = ((a - 105) * 255) / 40 | 0;
    } else {
      data[i] = 255;
    }
  }
  bctx.putImageData(img, 0, 0);

  const primary = groupShapes.find((s) => s.liquidMode !== 'subtract') ?? groupShapes[0];
  targetCtx.save();
  targetCtx.imageSmoothingEnabled = true;
  targetCtx.imageSmoothingQuality = 'high';
  applyCanvasEffects(targetCtx, primary.effects, (c) => {
    c.drawImage(liquidScratchB!, 0, 0, sw, sh, bx, by, bw, bh);
    if (primary.strokeEnabled && primary.strokeWidth > 0 && primary.effects?.outline?.enabled) {
      c.save();
      c.strokeStyle = primary.effects.outline.color;
      c.lineWidth = primary.effects.outline.width;
      c.strokeRect(bx, by, 0, 0);
      c.restore();
    }
  });
  targetCtx.restore();
}

/**
 * Renders all Vector & Liquid shapes assigned to `layerId` onto `targetCtx`.
 * If `isFallbackOwner` is true and a shape's `layerId` belongs to another frame's layer stack
 * (not in `allLayerIds`), it also renders on this layer so shapes persist across frames.
 */
export function renderVectorAndLiquidShapesForLayer(
  targetCtx: CanvasRenderingContext2D,
  shapes: VectorShapeItem[],
  layerId: string,
  docW: number,
  docH: number,
  allLayerIds?: Set<string>,
  isFallbackOwner = false
) {
  const layerShapes = shapes
    .filter(
      (s) =>
        s.layerId === layerId ||
        (isFallbackOwner && (!allLayerIds || !allLayerIds.has(s.layerId)))
    )
    .sort((a, b) => a.order - b.order);
  if (layerShapes.length === 0) return;

  const drawnLiquidGroups = new Set<string>();

  for (const s of layerShapes) {
    if (s.isLiquid) {
      if (drawnLiquidGroups.has(s.liquidGroupId)) continue;
      drawnLiquidGroups.add(s.liquidGroupId);
      const group = layerShapes.filter((item) => item.isLiquid && item.liquidGroupId === s.liquidGroupId);
      renderLiquidShapeGroup(targetCtx, group, docW, docH);
      continue;
    }

    if (s.anchors.length < 2) continue;
    targetCtx.save();
    targetCtx.globalAlpha = clamp(s.opacity / 100, 0, 1);
    applyCanvasEffects(targetCtx, s.effects, (c) => {
      traceShapePath(c, s.anchors, s.closed);
      if (s.fillEnabled && s.closed) {
        if (s.painterlyStyle === 'watercolor') {
          c.save();
          c.globalAlpha *= 0.62;
          c.fillStyle = s.fillColor;
          c.fill();
          c.lineWidth = 4;
          c.strokeStyle = s.fillColor;
          c.stroke();
          c.restore();
        } else if (s.painterlyStyle === 'gouache') {
          c.fillStyle = s.fillColor;
          c.fill();
          c.save();
          c.globalAlpha *= 0.25;
          c.lineWidth = 3;
          c.strokeStyle = '#ffffff';
          c.stroke();
          c.restore();
        } else {
          c.fillStyle = s.fillColor;
          c.fill();
        }
      }
      if (s.strokeEnabled && s.strokeWidth > 0) {
        c.strokeStyle = s.strokeColor;
        c.lineWidth = s.strokeWidth;
        c.lineJoin = 'round';
        c.lineCap = 'round';
        c.stroke();
      }
    });
    targetCtx.restore();
  }
}

export function hitTestVectorShapes(
  pt: Point2D,
  shapes: VectorShapeItem[],
  layers: LayerMeta[]
): VectorShapeItem | null {
  const visSet = new Set(layers.filter((l) => l.visible).map((l) => l.id));
  const allLayerIds = new Set(layers.map((l) => l.id));
  const hasVisibleLayer = visSet.size > 0;
  const sorted = [...shapes]
    .filter((s) => visSet.has(s.layerId) || (hasVisibleLayer && !allLayerIds.has(s.layerId)))
    .sort((a, b) => b.order - a.order);
  for (const s of sorted) {
    if (s.anchors.length < 2) continue;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const a of s.anchors) {
      if (a.x < minX) minX = a.x;
      if (a.y < minY) minY = a.y;
      if (a.x > maxX) maxX = a.x;
      if (a.y > maxY) maxY = a.y;
    }
    if (pt.x < minX - 18 || pt.x > maxX + 18 || pt.y < minY - 18 || pt.y > maxY + 18) continue;

    // Ray-cast against sampled polygon approximation
    const pts: Point2D[] = [];
    const segCount = s.closed ? s.anchors.length : s.anchors.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = s.anchors[i];
      const b = s.anchors[(i + 1) % s.anchors.length];
      for (let k = 0; k < 8; k++) {
        const t = k / 8;
        const u = 1 - t;
        pts.push({
          x: u * u * u * a.x + 3 * u * u * t * a.outX + 3 * u * t * t * b.inX + t * t * t * b.x,
          y: u * u * u * a.y + 3 * u * u * t * a.outY + 3 * u * t * t * b.inY + t * t * t * b.y,
        });
      }
    }
    if (!s.closed) {
      for (let i = 0; i < pts.length - 1; i++) {
        if (pointToSegmentDist(pt, pts[i], pts[i + 1]).dist <= Math.max(12, s.strokeWidth)) return s;
      }
      continue;
    }
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y;
      const xj = pts[j].x, yj = pts[j].y;
      const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-7) + xi;
      if (intersect) inside = !inside;
    }
    if (inside) return s;
  }
  return null;
}

export function createShapePresetAnchors(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  kind: 'oval' | 'pill' | 'rect'
): PenAnchor[] {
  const cx = (x0 + x1) * 0.5;
  const cy = (y0 + y1) * 0.5;
  const rx = Math.max(8, Math.abs(x1 - x0) * 0.5);
  const ry = Math.max(8, Math.abs(y1 - y0) * 0.5);
  const uid = () => `va-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  if (kind === 'rect') {
    const lx = cx - rx, rxP = cx + rx, ty = cy - ry, by = cy + ry;
    return [
      { id: uid(), x: lx, y: ty, inX: lx, inY: ty, outX: lx, outY: ty, corner: true },
      { id: uid(), x: rxP, y: ty, inX: rxP, inY: ty, outX: rxP, outY: ty, corner: true },
      { id: uid(), x: rxP, y: by, inX: rxP, inY: by, outX: rxP, outY: by, corner: true },
      { id: uid(), x: lx, y: by, inX: lx, inY: by, outX: lx, outY: by, corner: true },
    ];
  }

  // Smooth cubic bezier oval / blob (kappa = 0.55228)
  const k = kind === 'pill' ? 0.68 : 0.55228;
  const kx = rx * k;
  const ky = ry * k;
  return [
    { id: uid(), x: cx, y: cy - ry, inX: cx - kx, inY: cy - ry, outX: cx + kx, outY: cy - ry, corner: false },
    { id: uid(), x: cx + rx, y: cy, inX: cx + rx, inY: cy - ky, outX: cx + rx, outY: cy + ky, corner: false },
    { id: uid(), x: cx, y: cy + ry, inX: cx + kx, inY: cy + ry, outX: cx - kx, outY: cy + ry, corner: false },
    { id: uid(), x: cx - rx, y: cy, inX: cx - rx, inY: cy + ky, outX: cx - rx, outY: cy - ky, corner: false },
  ];
}
