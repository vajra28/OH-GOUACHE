import JSZip from 'jszip';
import {
  AnimationFrame,
  AnimationTimelineTrack,
  DEFAULT_TIMELINE_FRAMES,
  OnionSkinOverlay,
  OnionSkinSettings,
} from '../types/animation';
import { AnimationRigState } from '../types/rig';
import { BrushSettings, LayerMeta, PuppetShape } from '../types/studio';
import { applyCanvasWetLight, buildCanvasReliefField } from './canvasWetLighting';
import { PAPER_TILE_SIZE, renderPaperBackgroundTile } from './paperTexture';
import { MaskingTapeStrip } from './maskingTape';
import { drawPuppetWarpedCanvas } from './puppetWarp';
import {
  drawRigBoundLayerCanvas,
  evaluateSkeleton,
  evaluateSmartBoneDrivers,
  evaluateVectorsAtFrame,
  renderVectorAndLiquidShapesForLayer,
  sampleBonePoseAtFrame,
  samplePuppetPointsAtFrame,
} from './boneRigEngine';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function cloneOffscreenCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d');
  if (ctx && src.width > 0 && src.height > 0) {
    ctx.drawImage(src, 0, 0);
  }
  return c;
}

export function cloneCanvasMap(srcMap: Map<string, HTMLCanvasElement>): Map<string, HTMLCanvasElement> {
  const next = new Map<string, HTMLCanvasElement>();
  srcMap.forEach((canvas, id) => {
    next.set(id, cloneOffscreenCanvas(canvas));
  });
  return next;
}

export function clonePuppetShape(shape: PuppetShape): PuppetShape {
  return {
    ...shape,
    srcCanvas: cloneOffscreenCanvas(shape.srcCanvas),
    underCanvas: cloneOffscreenCanvas(shape.underCanvas),
    controlPoints: shape.controlPoints.map((p) => ({ x: p.x, y: p.y })),
    restSrcCanvas: shape.restSrcCanvas ? cloneOffscreenCanvas(shape.restSrcCanvas) : undefined,
    restBaseLayerCanvas: shape.restBaseLayerCanvas
      ? cloneOffscreenCanvas(shape.restBaseLayerCanvas)
      : undefined,
    restControlPoints: shape.restControlPoints
      ? shape.restControlPoints.map((p) => ({ x: p.x, y: p.y }))
      : undefined,
  };
}

export function clonePuppetShapes(shapes: PuppetShape[]): PuppetShape[] {
  return shapes.map(clonePuppetShape);
}

export function cloneTapeStrips(strips: MaskingTapeStrip[]): MaskingTapeStrip[] {
  return strips.map((s) => ({
    ...s,
    points: s.points.map((p) => ({ ...p })),
  }));
}

export function createBlankAnimationFrame(
  docW: number,
  docH: number,
  uidSuffix?: string
): AnimationFrame {
  const now = Date.now();
  const suffix = uidSuffix ?? `${now}-${Math.random().toString(36).slice(2, 7)}`;
  const layerId = `anim-layer-${suffix}`;
  const c = document.createElement('canvas');
  c.width = docW;
  c.height = docH;
  const layers: LayerMeta[] = [
    {
      id: layerId,
      name: 'Layer 1',
      visible: true,
      opacity: 100,
      clipped: false,
      lockedAlpha: false,
    },
  ];
  return {
    id: `frame-${suffix}`,
    layers,
    activeLayerId: layerId,
    canvases: new Map([[layerId, c]]),
    puppetShapes: [],
    tapeStrips: [],
    holdFrames: 1,
    flatCanvas: null,
    thumbUrl: null,
    dirtyFlat: true,
    undoStack: [],
    redoStack: [],
  };
}

export function createLazyBlankAnimationFrame(uidSuffix?: string): AnimationFrame {
  const suffix = uidSuffix ?? `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    id: `frame-blank-${suffix}`,
    layers: [],
    activeLayerId: '',
    canvases: new Map(),
    puppetShapes: [],
    tapeStrips: [],
    holdFrames: 1,
    isBlankCel: true,
    isHeldExposure: false,
    flatCanvas: null,
    thumbUrl: null,
    dirtyFlat: true,
    undoStack: [],
    redoStack: [],
  };
}

export function createTimelineFrames(
  docW: number,
  docH: number,
  totalFrames = DEFAULT_TIMELINE_FRAMES,
  firstFrame?: AnimationFrame
): AnimationFrame[] {
  const count = Math.max(1, Math.round(totalFrames));
  const out: AnimationFrame[] = new Array(count);
  out[0] = firstFrame ?? createBlankAnimationFrame(docW, docH);
  for (let i = 1; i < count; i++) {
    out[i] = createLazyBlankAnimationFrame(`${i}-${Date.now().toString(36)}`);
  }
  return out;
}

export function resolveExposureFrameIndex(
  frames: AnimationFrame[],
  frameIndex: number
): number {
  if (frames.length === 0) return 0;
  let i = clamp(frameIndex, 0, frames.length - 1);
  while (i > 0 && frames[i]?.isHeldExposure) {
    i--;
  }
  return i;
}

export function cloneAnimationFrame(
  src: AnimationFrame,
  newId?: string
): AnimationFrame {
  const id = newId ?? `frame-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const flatCanvas = src.flatCanvas ? cloneOffscreenCanvas(src.flatCanvas) : null;
  return {
    id,
    layers: src.layers.map((l) => ({ ...l })),
    activeLayerId: src.activeLayerId,
    canvases: cloneCanvasMap(src.canvases),
    puppetShapes: clonePuppetShapes(src.puppetShapes),
    tapeStrips: cloneTapeStrips(src.tapeStrips),
    holdFrames: src.holdFrames,
    isHeldExposure: false,
    flatCanvas,
    thumbUrl: src.thumbUrl,
    dirtyFlat: src.dirtyFlat,
    undoStack: [],
    redoStack: [],
  };
}

/**
 * Composites a frame's layer stack (honoring visibility, opacity, clipping masks, puppet keyframes, and bone/vector rigs)
 * into `frame.flatCanvas` and returns it.
 */
export function ensureFrameFlattened(
  frame: AnimationFrame,
  docW: number,
  docH: number,
  rig?: AnimationRigState | null,
  frameIndex = 0,
  allFrames?: AnimationFrame[],
  renderRigOnFrame = true
): HTMLCanvasElement {
  const sourceIdx =
    allFrames && frame.isHeldExposure ? resolveExposureFrameIndex(allFrames, frameIndex) : frameIndex;
  const sourceFrame = allFrames && frame.isHeldExposure ? allFrames[sourceIdx] ?? frame : frame;

  const hasRig = Boolean(
    renderRigOnFrame &&
      rig &&
      (rig.bones.length > 0 ||
        rig.vectorShapes.length > 0 ||
        rig.puppetKeyframes.length > 0 ||
        rig.floorLine?.enabled ||
        Object.keys(rig.layerBindings).length > 0)
  );
  if (
    !hasRig &&
    !sourceFrame.dirtyFlat &&
    sourceFrame.flatCanvas &&
    sourceFrame.flatCanvas.width === docW &&
    sourceFrame.flatCanvas.height === docH
  ) {
    return sourceFrame.flatCanvas;
  }

  let flat = frame.flatCanvas;
  if (!flat) {
    flat = document.createElement('canvas');
    frame.flatCanvas = flat;
  }
  if (flat.width !== docW) flat.width = docW;
  if (flat.height !== docH) flat.height = docH;

  const ctx = flat.getContext('2d');
  if (!ctx) return flat;
  ctx.clearRect(0, 0, docW, docH);
  if (sourceFrame.isBlankCel && sourceFrame.canvases.size === 0 && !hasRig) {
    frame.dirtyFlat = false;
    return flat;
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const poses = hasRig && rig ? sampleBonePoseAtFrame(rig.bones, rig.boneKeyframes, frameIndex) : {};
  const evalMap = hasRig && rig ? evaluateSkeleton(rig.bones, poses, true) : new Map();
  const smartEval = hasRig && rig ? evaluateSmartBoneDrivers(rig.bones, poses) : null;
  const evalVectors =
    hasRig && rig && smartEval ? evaluateVectorsAtFrame(rig, frameIndex, evalMap, smartEval) : [];

  const isLayerVis = (l: LayerMeta) => {
    const override = smartEval?.layerVisOverrides.get(l.id);
    return override !== undefined ? override : l.visible;
  };

  const allLayerIds = new Set(sourceFrame.layers.map((l) => l.id));
  const fallbackLayerId = sourceFrame.layers.find((l) => isLayerVis(l))?.id ?? null;

  const drawLayerAndVectors = (
    destCtx: CanvasRenderingContext2D,
    layer: LayerMeta,
    layerCanvas: HTMLCanvasElement | undefined
  ) => {
    const keyframedPuppets =
      hasRig && rig && rig.puppetKeyframes.length > 0
        ? sourceFrame.puppetShapes
            .filter(
              (ps) =>
                ps.layerId === layer.id &&
                ps.restSrcCanvas &&
                ps.restControlPoints &&
                samplePuppetPointsAtFrame(ps, rig.puppetKeyframes, frameIndex) !== null
            )
            .sort((a, b) => a.order - b.order)
        : [];

    if (keyframedPuppets.length > 0 && rig) {
      const renderSrc = (c: CanvasRenderingContext2D) => {
        const baseBg = layerCanvas ?? keyframedPuppets[0].restBaseLayerCanvas;
        if (baseBg) c.drawImage(baseBg, 0, 0);
        for (const ps of keyframedPuppets) {
          const pts = samplePuppetPointsAtFrame(ps, rig.puppetKeyframes, frameIndex);
          if (pts && ps.restSrcCanvas && ps.restControlPoints) {
            drawPuppetWarpedCanvas(
              c,
              ps.restSrcCanvas,
              ps.restOx ?? ps.ox,
              ps.restOy ?? ps.oy,
              ps.restControlPoints,
              pts,
              18
            );
          }
        }
      };
      if (evalMap.size > 0 && rig.layerBindings[layer.id]?.mode && rig.layerBindings[layer.id].mode !== 'none') {
        const tmp = document.createElement('canvas');
        tmp.width = docW;
        tmp.height = docH;
        const tctx = tmp.getContext('2d');
        if (tctx) {
          renderSrc(tctx);
          drawRigBoundLayerCanvas(destCtx, tmp, rig.layerBindings[layer.id], rig.bones, evalMap);
        }
      } else {
        renderSrc(destCtx);
      }
    } else if (layerCanvas) {
      if (hasRig && rig && evalMap.size > 0) {
        drawRigBoundLayerCanvas(
          destCtx,
          layerCanvas,
          rig.layerBindings[layer.id],
          rig.bones,
          evalMap
        );
      } else {
        destCtx.drawImage(layerCanvas, 0, 0);
      }
    }
    if (evalVectors.length > 0) {
      renderVectorAndLiquidShapesForLayer(
        destCtx,
        evalVectors,
        layer.id,
        docW,
        docH,
        allLayerIds,
        layer.id === fallbackLayerId
      );
    }
  };

  const layers = sourceFrame.layers;
  const hasAnyClipped = layers.some((l) => l.clipped);
  let scratch: HTMLCanvasElement | null = null;
  let sctx: CanvasRenderingContext2D | null = null;
  if (hasAnyClipped) {
    scratch = document.createElement('canvas');
    scratch.width = docW;
    scratch.height = docH;
    sctx = scratch.getContext('2d');
  }

  let i = 0;
  while (i < layers.length) {
    const base = layers[i];
    let j = i + 1;
    while (j < layers.length && layers[j].clipped) {
      j++;
    }
    const hasClipChildren = j > i + 1;
    if (!isLayerVis(base)) {
      i = j;
      continue;
    }

    const baseCanvas = sourceFrame.canvases.get(base.id);
    if (!hasClipChildren) {
      ctx.save();
      ctx.globalAlpha = clamp(base.opacity / 100, 0, 1);
      drawLayerAndVectors(ctx, base, baseCanvas);
      ctx.restore();
    } else if (sctx && scratch) {
      sctx.clearRect(0, 0, docW, docH);
      sctx.save();
      sctx.globalAlpha = clamp(base.opacity / 100, 0, 1);
      drawLayerAndVectors(sctx, base, baseCanvas);
      sctx.restore();
      for (let k = i + 1; k < j; k++) {
        const child = layers[k];
        if (!isLayerVis(child)) continue;
        const childCanvas = sourceFrame.canvases.get(child.id);
        sctx.save();
        sctx.globalCompositeOperation = 'source-atop';
        sctx.globalAlpha = clamp(child.opacity / 100, 0, 1);
        drawLayerAndVectors(sctx, child, childCanvas);
        sctx.restore();
      }
      ctx.drawImage(scratch, 0, 0);
    }
    i = j;
  }

  // When a lazy blank cel has an active vector/liquid rig, composite all cross-frame vector/liquid shapes cleanly.
  if (layers.length === 0 && evalVectors.length > 0) {
    renderVectorAndLiquidShapesForLayer(ctx, evalVectors, '', docW, docH, allLayerIds, true);
  }

  frame.dirtyFlat = hasRig || Boolean(frame.isHeldExposure);
  return flat;
}

export function renderFrameThumbDataUrl(
  frame: AnimationFrame,
  docW: number,
  docH: number,
  maxThumbDim = 156,
  rig?: AnimationRigState | null,
  frameIndex = 0,
  allFrames?: AnimationFrame[]
): string {
  const flat = ensureFrameFlattened(frame, docW, docH, rig, frameIndex, allFrames);
  const aspect = docW / Math.max(1, docH);
  let tw = maxThumbDim;
  let th = Math.round(maxThumbDim / Math.max(0.25, aspect));
  if (th > maxThumbDim) {
    th = maxThumbDim;
    tw = Math.round(maxThumbDim * aspect);
  }
  tw = Math.max(24, tw);
  th = Math.max(24, th);

  const thumb = document.createElement('canvas');
  thumb.width = tw;
  thumb.height = th;
  const ctx = thumb.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#f8f5ed';
    ctx.fillRect(0, 0, tw, th);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(flat, 0, 0, docW, docH, 0, 0, tw, th);
  }
  const url = thumb.toDataURL('image/png');
  frame.thumbUrl = url;
  return url;
}

export function buildOnionSkinOverlays(
  frames: AnimationFrame[],
  activeIndex: number,
  onion: OnionSkinSettings,
  docW: number,
  docH: number,
  rig?: AnimationRigState | null
): OnionSkinOverlay[] {
  if (!onion.enabled || frames.length <= 1) return [];
  const overlays: OnionSkinOverlay[] = [];
  const baseOp = clamp(onion.opacity / 100, 0.04, 0.85);
  const used = new Set<number>([activeIndex]);

  // Previous frames (drawn furthest -> nearest so nearest stands out cleanest)
  for (let d = onion.prevCount; d >= 1; d--) {
    let idx = activeIndex - d;
    if (idx < 0) {
      if (!onion.loopWrap) continue;
      idx = ((idx % frames.length) + frames.length) % frames.length;
    }
    if (used.has(idx) || idx < 0 || idx >= frames.length) continue;
    used.add(idx);
    const flat = ensureFrameFlattened(frames[idx], docW, docH, rig, idx, frames);
    const falloff = d === 1 ? 1 : d === 2 ? 0.56 : 0.34;
    overlays.push({
      canvas: flat,
      tintColor: onion.tinted ? '#ef4444' : null,
      opacity: clamp(baseOp * falloff, 0.04, 0.85),
    });
  }

  // Next frames
  for (let d = onion.nextCount; d >= 1; d--) {
    let idx = activeIndex + d;
    if (idx >= frames.length) {
      if (!onion.loopWrap) continue;
      idx = idx % frames.length;
    }
    if (used.has(idx) || idx < 0 || idx >= frames.length) continue;
    used.add(idx);
    const flat = ensureFrameFlattened(frames[idx], docW, docH, rig, idx, frames);
    const falloff = d === 1 ? 0.92 : d === 2 ? 0.52 : 0.3;
    overlays.push({
      canvas: flat,
      tintColor: onion.tinted ? '#14b8a6' : null,
      opacity: clamp(baseOp * falloff, 0.04, 0.85),
    });
  }

  return overlays;
}

export interface RenderFullFrameConfig {
  docW: number;
  docH: number;
  paperVisible: boolean;
  canvasTextureEnabled: boolean;
  canvasTextureScale: number;
  wetPaper: boolean;
  settings: BrushSettings;
  rig?: AnimationRigState | null;
  tracks?: AnimationTimelineTrack[];
  activeTrackId?: string;
  startFrameIndex?: number;
  endFrameIndex?: number;
}

export function compositeTimelineTracksAtFrame(
  tracks: AnimationTimelineTrack[],
  activeTrackId: string | undefined,
  frameIndex: number,
  docW: number,
  docH: number,
  rig?: AnimationRigState | null,
  outCanvas?: HTMLCanvasElement
): HTMLCanvasElement {
  const c = outCanvas ?? document.createElement('canvas');
  if (c.width !== docW) c.width = docW;
  if (c.height !== docH) c.height = docH;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  ctx.clearRect(0, 0, docW, docH);

  const visibleTracks = tracks.filter((t) => t.visible);
  const rigOwnerId =
    visibleTracks.find((t) => t.id === activeTrackId)?.id ?? visibleTracks[0]?.id;

  for (const track of visibleTracks) {
    const f = track.frames[frameIndex];
    if (!f) continue;
    const flat = ensureFrameFlattened(
      f,
      docW,
      docH,
      rig,
      frameIndex,
      track.frames,
      track.id === rigOwnerId
    );
    ctx.save();
    ctx.globalAlpha = clamp((track.opacity ?? 100) / 100, 0, 1);
    ctx.drawImage(flat, 0, 0);
    ctx.restore();
  }
  return c;
}

function paintExportPaper(
  ctx: CanvasRenderingContext2D,
  cfg: RenderFullFrameConfig
) {
  const { docW, docH, paperVisible, canvasTextureEnabled, canvasTextureScale, wetPaper, settings } = cfg;
  if (!paperVisible) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, docW, docH);
    return;
  }
  if (!canvasTextureEnabled) {
    ctx.fillStyle = wetPaper ? '#ececea' : '#f8f5ed';
    ctx.fillRect(0, 0, docW, docH);
    return;
  }
  const spotAngleDeg = clamp(
    Math.round(
      (Math.atan2((settings.canvasWetLightX ?? 24) - 50, 50 - (settings.canvasWetLightY ?? 24)) * 180) / Math.PI
    ),
    -90,
    90
  );
  const tc = document.createElement('canvas');
  tc.width = PAPER_TILE_SIZE;
  tc.height = PAPER_TILE_SIZE;
  const tctx = tc.getContext('2d');
  if (tctx) {
    const img = tctx.createImageData(PAPER_TILE_SIZE, PAPER_TILE_SIZE);
    renderPaperBackgroundTile(img.data, settings.canvasWetLook, spotAngleDeg, true, wetPaper);
    tctx.putImageData(img, 0, 0);
    const pat = ctx.createPattern(tc, 'repeat');
    if (pat) {
      const scaleFactor = clamp(canvasTextureScale, 35, 300) / 100;
      if (typeof pat.setTransform === 'function') {
        pat.setTransform(new DOMMatrix().scale(scaleFactor, scaleFactor));
      }
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, docW, docH);
      return;
    }
  }
  ctx.fillStyle = wetPaper ? '#ececea' : '#f8f5ed';
  ctx.fillRect(0, 0, docW, docH);
}

export function createPreRenderedPaperCanvas(cfg: RenderFullFrameConfig): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = cfg.docW;
  c.height = cfg.docH;
  const ctx = c.getContext('2d');
  if (ctx) paintExportPaper(ctx, cfg);
  return c;
}

export function renderAnimationFrameForExport(
  frame: AnimationFrame,
  cfg: RenderFullFrameConfig,
  outCanvas: HTMLCanvasElement,
  preRenderedPaper?: HTMLCanvasElement | null,
  frameIndex = 0,
  allFrames?: AnimationFrame[]
): void {
  const { docW, docH, settings, canvasTextureScale, canvasTextureEnabled, wetPaper, rig } = cfg;
  if (outCanvas.width !== docW) outCanvas.width = docW;
  if (outCanvas.height !== docH) outCanvas.height = docH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return;

  if (preRenderedPaper && preRenderedPaper.width === docW && preRenderedPaper.height === docH) {
    ctx.drawImage(preRenderedPaper, 0, 0);
  } else {
    paintExportPaper(ctx, cfg);
  }
  const flat =
    cfg.tracks && cfg.tracks.length > 0
      ? compositeTimelineTracksAtFrame(
          cfg.tracks,
          cfg.activeTrackId,
          frameIndex,
          docW,
          docH,
          rig
        )
      : ensureFrameFlattened(frame, docW, docH, rig, frameIndex, allFrames);
  if (!settings.canvasWetLook) {
    ctx.drawImage(flat, 0, 0);
    return;
  }

  const fctx = flat.getContext('2d', { willReadFrequently: true });
  if (!fctx) {
    ctx.drawImage(flat, 0, 0);
    return;
  }
  const texScale = clamp(canvasTextureScale, 35, 300);
  const img = fctx.getImageData(0, 0, docW, docH);
  const field = buildCanvasReliefField(img.data, docW, docH, texScale, canvasTextureEnabled, wetPaper);
  if (field.empty) return;

  const wetC = document.createElement('canvas');
  wetC.width = docW;
  wetC.height = docH;
  const wctx = wetC.getContext('2d');
  if (!wctx) {
    ctx.drawImage(flat, 0, 0);
    return;
  }
  const wetImg = wctx.createImageData(docW, docH);
  const spotAngleDeg = clamp(
    Math.round(
      (Math.atan2((settings.canvasWetLightX ?? 24) - 50, 50 - (settings.canvasWetLightY ?? 24)) * 180) / Math.PI
    ),
    -90,
    90
  );
  applyCanvasWetLight(field, {
    angleDeg: spotAngleDeg,
    lightX: settings.canvasWetLightX,
    lightY: settings.canvasWetLightY,
    reachPct: settings.canvasWetReach,
    intensityPct: settings.canvasWetIntensity,
    specTightness: settings.canvasWetSpecTightness,
    shadowStrength: settings.canvasWetShadowStrength,
    heightStrength: settings.canvasWetHeightStrength,
    outRgba: wetImg.data,
  });
  wctx.putImageData(wetImg, 0, 0);
  ctx.drawImage(wetC, 0, 0);
}

function getRigActiveRangeEnd(rig?: AnimationRigState | null): number {
  if (!rig) return -1;
  let maxKey = -1;
  for (const k of rig.boneKeyframes) maxKey = Math.max(maxKey, k.frame);
  for (const k of rig.vectorKeyframes) maxKey = Math.max(maxKey, k.frame);
  for (const k of rig.puppetKeyframes) maxKey = Math.max(maxKey, k.frame);
  if (rig.vectorShapes.some((s) => typeof s.startFrame === 'number') && rig.vectorKeyframes.length === 0) {
    maxKey = Math.max(maxKey, 2000);
  }
  if (rig.floorLine?.enabled && rig.vectorShapes.length > 0) {
    maxKey = Math.max(maxKey, 2000);
  }
  return maxKey;
}

function resolveRangeBounds(framesLength: number, cfg: RenderFullFrameConfig): [number, number] {
  if (framesLength <= 0) return [0, -1];
  const start = clamp(cfg.startFrameIndex ?? 0, 0, framesLength - 1);
  const end = clamp(cfg.endFrameIndex ?? framesLength - 1, start, framesLength - 1);
  return [start, end];
}

export function renderAnimationPlaybackFrames(
  frames: AnimationFrame[],
  cfg: RenderFullFrameConfig
): HTMLCanvasElement[] {
  const paper = createPreRenderedPaperCanvas(cfg);
  const maxAnimatedFrame = getRigActiveRangeEnd(cfg.rig);
  const tracks = cfg.tracks && cfg.tracks.length > 0 ? cfg.tracks : null;
  const out: HTMLCanvasElement[] = new Array(frames.length);
  const [startIdx, endIdx] = resolveRangeBounds(frames.length, cfg);
  for (let idx = startIdx; idx <= endIdx; idx++) {
    const frame = frames[idx];
    const allTracksHeld = tracks
      ? tracks.every((t) => !t.visible || Boolean(t.frames[idx]?.isHeldExposure))
      : Boolean(frame.isHeldExposure);
    if (idx > startIdx && allTracksHeld && idx > maxAnimatedFrame + 1) {
      out[idx] = out[idx - 1];
      continue;
    }
    const c = document.createElement('canvas');
    renderAnimationFrameForExport(frame, cfg, c, paper, idx, frames);
    out[idx] = c;
  }
  return out;
}

export async function exportAnimationAsVideo(
  frames: AnimationFrame[],
  fps: number,
  cfg: RenderFullFrameConfig,
  onProgress?: (pct: number) => void
): Promise<{ blob: Blob; ext: 'webm' | 'mp4' }> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Video recording is not supported in this browser. Try PNG ZIP or Sprite Sheet.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = cfg.docW;
  canvas.height = cfg.docH;
  if (typeof canvas.captureStream !== 'function') {
    throw new Error('Canvas stream recording is not supported in this browser.');
  }

  const mimeCandidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
    'video/mp4',
  ];
  const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
  const ext: 'webm' | 'mp4' = chosenMime.includes('mp4') ? 'mp4' : 'webm';

  const stream = canvas.captureStream(clamp(fps, 1, 60));
  const recorder = new MediaRecorder(stream, {
    ...(chosenMime ? { mimeType: chosenMime } : {}),
    videoBitsPerSecond: 6_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const renderedFrames: HTMLCanvasElement[] = renderAnimationPlaybackFrames(frames, cfg);
  const [startIdx, endIdx] = resolveRangeBounds(frames.length, cfg);

  const frameMs = 1000 / clamp(fps, 1, 60);
  let totalTicks = 0;
  for (let i = startIdx; i <= endIdx; i++) {
    totalTicks += Math.max(1, frames[i]?.holdFrames ?? 1);
  }

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: chosenMime || 'video/webm' }));
    };
    recorder.onerror = () => reject(new Error('Video export failed during encoding.'));
  });

  const ctx = canvas.getContext('2d');
  if (ctx && renderedFrames[startIdx]) {
    ctx.drawImage(renderedFrames[startIdx], 0, 0);
  }
  recorder.start();

  let doneTicks = 0;
  for (let i = startIdx; i <= endIdx; i++) {
    const hold = Math.max(1, frames[i].holdFrames);
    if (ctx && renderedFrames[i]) {
      ctx.clearRect(0, 0, cfg.docW, cfg.docH);
      ctx.drawImage(renderedFrames[i], 0, 0);
    }
    const waitMs = Math.round(frameMs * hold);
    await new Promise((r) => window.setTimeout(r, waitMs));
    doneTicks += hold;
    onProgress?.(Math.round((doneTicks / Math.max(1, totalTicks)) * 100));
  }

  // Brief final hold so last frame encodes cleanly
  await new Promise((r) => window.setTimeout(r, 80));
  recorder.stop();
  const blob = await stopPromise;
  stream.getTracks().forEach((t) => t.stop());
  return { blob, ext };
}

export async function exportAnimationAsPngZip(
  frames: AnimationFrame[],
  cfg: RenderFullFrameConfig,
  onProgress?: (pct: number) => void
): Promise<Blob> {
  const zip = new JSZip();
  const canvas = document.createElement('canvas');
  canvas.width = cfg.docW;
  canvas.height = cfg.docH;

  const [startIdx, endIdx] = resolveRangeBounds(frames.length, cfg);
  const totalCount = Math.max(1, endIdx - startIdx + 1);
  for (let i = startIdx; i <= endIdx; i++) {
    renderAnimationFrameForExport(frames[i], cfg, canvas, null, i, frames);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) {
      const idxStr = String(i - startIdx + 1).padStart(4, '0');
      zip.file(`frame-${idxStr}.png`, blob);
    }
    onProgress?.(Math.round(((i - startIdx + 1) / totalCount) * 100));
  }
  return zip.generateAsync({ type: 'blob' });
}

export function exportAnimationAsSpriteSheet(
  frames: AnimationFrame[],
  cfg: RenderFullFrameConfig
): string | null {
  const [startIdx, endIdx] = resolveRangeBounds(frames.length, cfg);
  const count = endIdx >= startIdx ? endIdx - startIdx + 1 : 0;
  if (count === 0) return null;
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  // Keep spritesheet within safe browser max canvas size (<= 8192)
  const maxCellW = Math.floor(8000 / Math.max(1, cols));
  const maxCellH = Math.floor(8000 / Math.max(1, rows));
  const scale = Math.min(1, maxCellW / cfg.docW, maxCellH / cfg.docH);
  const cellW = Math.max(16, Math.round(cfg.docW * scale));
  const cellH = Math.max(16, Math.round(cfg.docH * scale));

  const sheet = document.createElement('canvas');
  sheet.width = cols * cellW;
  sheet.height = rows * cellH;
  const sctx = sheet.getContext('2d');
  if (!sctx) return null;

  const tmp = document.createElement('canvas');
  for (let i = startIdx; i <= endIdx; i++) {
    renderAnimationFrameForExport(frames[i], cfg, tmp, null, i, frames);
    const sheetIdx = i - startIdx;
    const col = sheetIdx % cols;
    const row = Math.floor(sheetIdx / cols);
    sctx.drawImage(tmp, 0, 0, cfg.docW, cfg.docH, col * cellW, row * cellH, cellW, cellH);
  }
  return sheet.toDataURL('image/png');
}
