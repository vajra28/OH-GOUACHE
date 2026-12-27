import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Check, SlidersHorizontal } from 'lucide-react';
import {
  ActiveSelection,
  BrushSettings,
  CropRect,
  LayerMeta,
  PenAnchor,
  PenPathData,
  Point2D,
  PointerTelemetry,
  PuppetSession,
  PuppetShape,
  StrokePoint,
  ToolId,
  TransformQuad,
  TransformSession,
} from '../types/studio';
import { OnionSkinOverlay } from '../types/animation';
import {
  AnimationRigState,
  BonePoseTransform,
  LiquidFloorLine,
  SmartBoneRecordSession,
} from '../types/rig';
import {
  createShapePresetAnchors,
  drawRigBoundLayerCanvas,
  evaluateSkeleton,
  evaluateSmartBoneDrivers,
  evaluateVectorsAtFrame,
  hitTestEvaluatedBones,
  hitTestVectorShapes,
  isBoneRigStoppedAtFrame,
  normalizeAngleRad,
  renderVectorAndLiquidShapesForLayer,
  sampleBonePoseAtFrame,
  samplePuppetPointsAtFrame,
  solveChainIK,
} from '../utils/boneRigEngine';
import { clamp, sampleDirtyRibbon } from '../engine/gouacheEngine';
import { StylusInputFilter, extractStylusAngles, polishPositionPath, polishStrokeForRender } from '../utils/stylusFilter';
import {
  CanvasDirtyRect,
  CanvasReliefField,
  applyCanvasWetLight,
  buildCanvasReliefField,
  getCanvasReliefPatchReadRect,
  updateCanvasReliefPatch,
} from '../utils/canvasWetLighting';
import {
  PAPER_TILE_SIZE,
  UNDERPAINT_WASH_H,
  UNDERPAINT_WASH_W,
  drawUnderpaintWashCover,
  renderPaperBackgroundTile,
  renderUnderpaintWashRgba,
} from '../utils/paperTexture';
import { drawWarpedCanvas, pointInQuad, quadCenter } from '../utils/transformRenderer';
import {
  drawPuppetWarpedCanvas,
  findClosestPolygonEdge,
  hitTestPuppetShape,
  pointInPolygon,
} from '../utils/puppetWarp';
import {
  computeBaseBrushDiameter,
  computeFanBarrelOffsetRad,
  computeStrokePressureMetrics,
  unwrapAngleDeg,
} from '../utils/maskBuilder';
import { pointsHaveRealPressure } from '../utils/pressureCurve';
import {
  anchorHasInHandle,
  anchorHasOutHandle,
  createPenAnchor,
  findClosestPenSegment,
  insertAnchorOnSegment,
  simplifyPointsToSmoothAnchors,
  togglePenAnchorCornerSmooth,
} from '../utils/penPath';
import {
  MaskingTapeMode,
  MaskingTapeStrip,
  buildMaskingTapeBuffers,
  drawLiveTapePreview,
  hitTestMaskingTapeStrip,
} from '../utils/maskingTape';
import {
  dirtyRibbonToGradient,
  sampleDirtyRibbonFromRgba,
} from '../utils/dirtyPatchSampler';
import { computeQuadAngleDeg } from '../utils/shapeSelectionUtils';

export interface ViewportState {
  scale: number;
  tx: number;
  ty: number;
}

export interface AnimTrackOverlay {
  canvas: HTMLCanvasElement;
  opacity: number;
  placement: 'below' | 'above';
}

export interface PaintCanvasHandle {
  redrawComposite: (nextPaintVersion?: number, dirtyRect?: CanvasDirtyRect) => void;
  clearPendingOverlay: () => void;
  fitToScreen: () => void;
  setZoom: (nextScale: number) => void;
  zoomBy: (factor: number) => void;
  exportFlattenedPng: () => string | null;
  exportFlattenedBlob: () => Promise<Blob | null>;
  exportFlattenedRgba: () => { data: Uint8ClampedArray; width: number; height: number } | null;
  samplePaintRegion: (ox: number, oy: number, W: number, H: number) => Uint8ClampedArray | null;
  paintPlaybackFrame: (frameCanvas: HTMLCanvasElement) => void;
}

interface PaintCanvasProps {
  docW: number;
  docH: number;
  tool: ToolId;
  settings: BrushSettings;
  fgColor: [number, number, number];
  dirtyColors?: number[] | null;
  dirtyMode?: boolean;
  layers: LayerMeta[];
  activeLayerId: string;
  paperVisible: boolean;
  canvasTextureScale?: number;
  canvasTextureEnabled?: boolean;
  wetPaper?: boolean;
  paperUnderpaint?: number;
  paperUnderpaintColor?: string;
  paintVersion?: number;
  isRendering?: boolean;
  selection: ActiveSelection | null;
  penPath?: PenPathData;
  penSelectedIdx?: number | null;
  onChangePenPath?: (next: PenPathData, nextSelectedIdx: number | null) => void;
  onSelectPenAnchor?: (idx: number | null) => void;
  tapeStrips?: MaskingTapeStrip[];
  tapeEnabled?: boolean;
  tapeMode?: MaskingTapeMode;
  tapeWidth?: number;
  tapeSubAction?: 'draw' | 'peelOne';
  onAddTapeStrip?: (strip: MaskingTapeStrip) => void;
  onRemoveTapeStrip?: (stripId: string) => void;
  onTapeMaskChange?: (mask: Uint8Array | null) => void;
  layerCanvasesRef: React.MutableRefObject<Map<string, HTMLCanvasElement>>;
  transformSession?: TransformSession | null;
  onUpdateTransform?: (updater: (prev: TransformSession) => TransformSession) => void;
  onPickTransformShape?: (docPt: Point2D) => void;
  puppetShapes?: PuppetShape[];
  puppetSession?: PuppetSession | null;
  puppetRefGhost?: boolean;
  puppetEnvelopeMode?: boolean;
  onSelectPuppetShape?: (shapeId: string, clickPt: Point2D) => void;
  onPickPuppetAtPoint?: (docPt: Point2D) => void;
  onUpdatePuppet?: (updater: (prev: PuppetSession) => PuppetSession) => void;
  onClearPuppetSession?: () => void;
  onSelectionComplete: (sel: ActiveSelection) => void;
  onBrushStrokeComplete: (points: StrokePoint[], isEraser: boolean) => void;
  onPickColor: (rgb: [number, number, number], done?: boolean, dirtyColors?: number[] | null) => void;
  onPointerTelemetry: (t: PointerTelemetry) => void;
  onCanvasInteract?: () => void;
  onZoomChange?: (scalePct: number) => void;
  onionSkins?: OnionSkinOverlay[];
  onionSkinVersion?: number;
  isPlayingAnimation?: boolean;
  onStopPlaybackRequest?: () => void;
  // Moho-style Bone Puppet + Smart Bone + Vector/Liquid Props
  rigState?: AnimationRigState | null;
  rigFrameIndex?: number;
  rigPoseOverride?: Record<string, BonePoseTransform> | null;
  rigRenderVersion?: number;
  selectedBoneId?: string | null;
  selectedVectorShapeId?: string | null;
  selectedVectorAnchorIdx?: number | null;
  vectorDraftKind?: 'freehand' | 'oval' | 'pill' | 'rect';
  smartRecordSession?: SmartBoneRecordSession | null;
  showRigOverlay?: boolean;
  onSelectBone?: (boneId: string | null) => void;
  onAddBone?: (head: Point2D, tail: Point2D, parentId: string | null) => void;
  onUpdateBonePoseLive?: (nextPoses: Record<string, BonePoseTransform>, commitKey: boolean) => void;
  onReparentBone?: (childId: string, newParentId: string | null) => void;
  onBindAtPoint?: (boneId: string | null, docPt: Point2D) => void;
  onSelectVectorShape?: (shapeId: string | null, anchorIdx?: number | null) => void;
  onCreateVectorShape?: (anchors: PenAnchor[], closed: boolean, isLiquid: boolean) => void;
  onUpdateVectorAnchors?: (shapeId: string, anchors: PenAnchor[], commitKey: boolean) => void;
  onUpdateFloorLine?: (patch: Partial<LiquidFloorLine>, commit?: boolean) => void;
  onPuppetDragEnd?: () => void;
  animTrackOverlays?: AnimTrackOverlay[];
  animTrackVersion?: number;
  grayscalePreview?: boolean;
  liveResizeActive?: boolean;
  liveResizeMode?: 'scale' | 'canvas';
  onLiveResizeModeChange?: (mode: 'scale' | 'canvas') => void;
  onCommitLiveResize?: (
    w: number,
    h: number,
    mode: 'scale' | 'canvas',
    anchor: 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br'
  ) => void;
  onOpenResizeModal?: () => void;
  onCloseLiveResize?: () => void;
}

const EMPTY_TAPE_STRIPS: MaskingTapeStrip[] = [];
const EMPTY_PUPPET_SHAPES: PuppetShape[] = [];
const EMPTY_ONION_SKINS: OnionSkinOverlay[] = [];
const EMPTY_TRACK_OVERLAYS: AnimTrackOverlay[] = [];

export const PaintCanvas = React.forwardRef<PaintCanvasHandle, PaintCanvasProps>(
  (
    {
      docW,
      docH,
      tool,
      settings,
      fgColor,
      dirtyColors = null,
      dirtyMode = false,
      layers,
      activeLayerId,
      paperVisible,
      canvasTextureScale = 100,
      canvasTextureEnabled = true,
      wetPaper = false,
      paperUnderpaint = 0,
      paperUnderpaintColor = '#d9a441',
      paintVersion = 0,
      isRendering = false,
      selection,
      penPath,
      penSelectedIdx = null,
      onChangePenPath,
      onSelectPenAnchor,
      tapeStrips = EMPTY_TAPE_STRIPS,
      tapeEnabled = true,
      tapeMode = 'strip',
      tapeWidth = 56,
      tapeSubAction = 'draw',
      onAddTapeStrip,
      onRemoveTapeStrip,
      onTapeMaskChange,
      layerCanvasesRef,
      transformSession = null,
      onUpdateTransform,
      onPickTransformShape,
      puppetShapes = EMPTY_PUPPET_SHAPES,
      puppetSession = null,
      puppetRefGhost = true,
      puppetEnvelopeMode = false,
      onSelectPuppetShape,
      onPickPuppetAtPoint,
      onUpdatePuppet,
      onClearPuppetSession,
      onSelectionComplete,
      onBrushStrokeComplete,
      onPickColor,
      onPointerTelemetry,
      onCanvasInteract,
      onZoomChange,
      onionSkins = EMPTY_ONION_SKINS,
      onionSkinVersion = 0,
      isPlayingAnimation = false,
      onStopPlaybackRequest,
      rigState = null,
      rigFrameIndex = 0,
      rigPoseOverride = null,
      rigRenderVersion = 0,
      selectedBoneId = null,
      selectedVectorShapeId = null,
      selectedVectorAnchorIdx = null,
      vectorDraftKind = 'oval',
      smartRecordSession = null,
      showRigOverlay = true,
      onSelectBone,
      onAddBone,
      onUpdateBonePoseLive,
      onReparentBone,
      onBindAtPoint,
      onSelectVectorShape,
      onCreateVectorShape,
      onUpdateVectorAnchors,
      onUpdateFloorLine,
      onPuppetDragEnd,
      animTrackOverlays = EMPTY_TRACK_OVERLAYS,
      animTrackVersion = 0,
      grayscalePreview = false,
      liveResizeActive = false,
      liveResizeMode = 'canvas',
      onLiveResizeModeChange,
      onCommitLiveResize,
      onOpenResizeModal,
      onCloseLiveResize,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const displayCanvasRef = useRef<HTMLCanvasElement>(null);
    const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
    const tapeCanvasRef = useRef<HTMLCanvasElement>(null);
    const pendingCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const hasPendingOverlayRef = useRef<boolean>(false);
    const pendingFallbackTimerRef = useRef<number | null>(null);
    const isRenderingRef = useRef<boolean>(isRendering);
    isRenderingRef.current = isRendering;
    const liveResizeDragRef = useRef<{
      handle: 't' | 'b' | 'l' | 'r' | 'tl' | 'tr' | 'bl' | 'br';
      startClientX: number;
      startClientY: number;
      startW: number;
      startH: number;
      curX: number;
      curY: number;
      curW: number;
      curH: number;
    } | null>(null);
    const [liveResizeDraft, setLiveResizeDraft] = useState<{
      handle: 't' | 'b' | 'l' | 'r' | 'tl' | 'tr' | 'bl' | 'br';
      x: number;
      y: number;
      w: number;
      h: number;
    } | null>(null);
    const stampSpriteRef = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
    const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const onionSkinCacheRef = useRef<{
      key: string;
      entries: Array<{
        bodyCanvas: HTMLCanvasElement;
        edgeCanvas: HTMLCanvasElement;
        opacity: number;
        edgeOpacity: number;
      }>;
    } | null>(null);
    const puppetGhostScratchRef = useRef<HTMLCanvasElement | null>(null);
    const puppetScratchRef = useRef<HTMLCanvasElement | null>(null);
    const paintCompCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const wetOutCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const wetOutImgDataRef = useRef<ImageData | null>(null);
    const wetCanvasClearedForFieldRef = useRef<CanvasReliefField | null>(null);
    const paperTileCacheRef = useRef<{
      key: string;
      canvas: HTMLCanvasElement;
      img: ImageData;
    } | null>(null);
    const underpaintCacheRef = useRef<{
      key: string;
      canvas: HTMLCanvasElement;
      img: ImageData;
    } | null>(null);
    const reliefCacheRef = useRef<{
      field: CanvasReliefField;
      docW: number;
      docH: number;
      layers: LayerMeta[];
      transformSession: TransformSession | null;
      puppetSession: PuppetSession | null;
      puppetRefGhost: boolean;
      paintVersion: number;
      canvasTextureScale: number;
      canvasTextureEnabled: boolean;
      wetPaper: boolean;
      animTrackVersion: number;
    } | null>(null);
    const forceRebuildReliefRef = useRef(true);
    const skipOnionForExportRef = useRef(false);
    const sampleRegCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const sampleClipCanvasRef = useRef<HTMLCanvasElement | null>(null);

    const [vp, setVp] = useState<ViewportState>({ scale: 0.6, tx: 40, ty: 40 });
    const vpRef = useRef(vp);
    const vpRafRef = useRef<number | null>(null);
    const compositeRafRef = useRef<number | null>(null);
    const lastCompositedStateRef = useRef<{
      key: string;
      paperBgKey: string;
      lightKey: string;
      layers: LayerMeta[];
      transformSession: TransformSession | null;
      puppetSession: PuppetSession | null;
      puppetRefGhost: boolean;
    } | null>(null);

    const containerRectRef = useRef<DOMRect | null>(null);
    const vpSettleTimerRef = useRef<number | null>(null);
    const zoomCommitTimerRef = useRef<number | null>(null);

    const refreshContainerRect = useCallback((): DOMRect | null => {
      const el = containerRef.current;
      if (!el) {
        containerRectRef.current = null;
        return null;
      }
      const rect = el.getBoundingClientRect();
      containerRectRef.current = rect;
      return rect;
    }, []);

    const applyViewportLive = useCallback((next: ViewportState) => {
      vpRef.current = next;
      if (stageRef.current) {
        stageRef.current.style.transform = `translate3d(${next.tx}px, ${next.ty}px, 0) scale(${next.scale})`;
      }
      syncTipReticleRef.current?.();
      // Defer React state sync until zoom/pan settles so App.tsx doesn't re-render on every 120Hz pinch frame
      if (vpSettleTimerRef.current !== null) {
        window.clearTimeout(vpSettleTimerRef.current);
      }
      vpSettleTimerRef.current = window.setTimeout(() => {
        vpSettleTimerRef.current = null;
        setVp(vpRef.current);
      }, 110);
    }, []);

    useEffect(() => {
      if (!onZoomChange) return;
      if (zoomCommitTimerRef.current !== null) {
        window.clearTimeout(zoomCommitTimerRef.current);
      }
      const pct = Math.round(vp.scale * 100);
      zoomCommitTimerRef.current = window.setTimeout(() => {
        zoomCommitTimerRef.current = null;
        onZoomChange(pct);
      }, 40);
    }, [vp.scale, onZoomChange]);

    const [spaceDown, setSpaceDown] = useState(false);

    // Drawing state refs
    const activePointerId = useRef<number | null>(null);
    const panPointerId = useRef<number | null>(null);
    const panLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
    const touchPointsRef = useRef<Map<number, { x: number; y: number }>>(new Map());
    const pinchLastRef = useRef<{ dist: number; cx: number; cy: number } | null>(null);

    const strokePointsRef = useRef<StrokePoint[]>([]);
    const lastDrawnStrokeIdxRef = useRef<number>(0);
    const liveStrokeLenRef = useRef<number>(0);
    const overlayRafRef = useRef<number | null>(null);
    const overlayFullPendingRef = useRef<boolean>(false);
    const overlayDirtyRectRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
    const lassoPointsRef = useRef<Array<{ x: number; y: number; pressure?: number; hasPressure?: boolean; t?: number }>>([]);
    const hoverCursorRef = useRef<{
      x: number;
      y: number;
      twist: number;
      tiltX: number;
      tiltY: number;
      altitudeAngle: number;
      azimuthAngle: number;
      active: boolean;
    } | null>(null);
    const tipReticleWrapRef = useRef<HTMLDivElement | null>(null);
    const tipReticleSvgRef = useRef<SVGSVGElement | null>(null);
    const syncTipReticleRef = useRef<(() => void) | null>(null);
    const marqueeStartRef = useRef<{ x: number; y: number } | null>(null);
    const marqueeCurrRef = useRef<{ x: number; y: number } | null>(null);
    const isBarrelPickRef = useRef(false);
    const isLongHoldPickRef = useRef(false);
    const isErasingRef = useRef(false);
    const activePointerTypeRef = useRef<string | null>(null);
    const penSeenPressureRef = useRef<boolean>(false);
    const mouseSeenPressureRef = useRef<boolean>(false);
    const initialSyntheticPressureRef = useRef<boolean>(false);
    const lastPenPressureRef = useRef<number>(0.65);
    const lastTelemetryTimeRef = useRef<number>(0);
    const stylusFilterRef = useRef<StylusInputFilter>(new StylusInputFilter());
    const strokeWasPenRef = useRef<boolean>(false);

    type TransformHandleId =
      | 'move'
      | 'tl'
      | 'tr'
      | 'br'
      | 'bl'
      | 't'
      | 'r'
      | 'b'
      | 'l'
      | 'rotate';
    const transformDragRef = useRef<{
      pointerId: number;
      handle: TransformHandleId;
      startDoc: Point2D;
      origQuad: TransformQuad;
      origCrop: CropRect;
    } | null>(null);

    const penDragRef = useRef<{
      pointerId: number;
      mode: 'new' | 'anchor' | 'inHandle' | 'outHandle' | 'closeCurve';
      anchorIdx: number;
      startDoc: Point2D;
      origAnchor: PenAnchor;
      hasDragged: boolean;
    } | null>(null);
    const penDoubleTapRef = useRef<{ time: number; idx: number } | null>(null);
    const [penHoverDoc, setPenHoverDoc] = useState<Point2D | null>(null);
    const penPathRef = useRef<PenPathData | undefined>(penPath);
    penPathRef.current = penPath;
    const penSelectedIdxRef = useRef<number | null>(penSelectedIdx);
    penSelectedIdxRef.current = penSelectedIdx;

    const puppetDragRef = useRef<{
      pointerId: number;
      mode: 'point' | 'move';
      pointIdx: number;
      startDoc: Point2D;
      origCurrPoints: Point2D[];
    } | null>(null);
    const [puppetHoverShapeId, setPuppetHoverShapeId] = useState<string | null>(null);
    const puppetShapesRef = useRef<PuppetShape[]>(puppetShapes);
    puppetShapesRef.current = puppetShapes;
    const puppetSessionRef = useRef<PuppetSession | null>(puppetSession);
    puppetSessionRef.current = puppetSession;
    const puppetEnvelopeModeRef = useRef<boolean>(puppetEnvelopeMode);
    puppetEnvelopeModeRef.current = puppetEnvelopeMode;
    const layersRef = useRef<LayerMeta[]>(layers);
    layersRef.current = layers;

    // Interactive Bone & Vector/Liquid Shape Drag Refs + Preview State
    const rigStateRef = useRef<AnimationRigState | null>(rigState);
    rigStateRef.current = rigState;
    const rigPoseOverrideRef = useRef<Record<string, BonePoseTransform> | null>(rigPoseOverride);
    rigPoseOverrideRef.current = rigPoseOverride;
    const rigFrameIndexRef = useRef<number>(rigFrameIndex);
    rigFrameIndexRef.current = rigFrameIndex;

    const [boneAddPreview, setBoneAddPreview] = useState<{
      head: Point2D;
      tail: Point2D;
      parentId: string | null;
    } | null>(null);
    const boneAddDragRef = useRef<{
      pointerId: number;
      head: Point2D;
      tail: Point2D;
      parentId: string | null;
    } | null>(null);

    const bonePoseDragRef = useRef<{
      pointerId: number;
      mode: 'ik' | 'fk' | 'translate';
      boneId: string;
      startDoc: Point2D;
      origPoses: Record<string, BonePoseTransform>;
      pivotWorld: Point2D;
      startMouseAngle: number;
      parentWorldAngle: number;
      lastPoses: Record<string, BonePoseTransform>;
    } | null>(null);

    const [vectorDraftPreview, setVectorDraftPreview] = useState<{
      anchors: PenAnchor[];
      closed: boolean;
      isLiquid: boolean;
    } | null>(null);
    const vectorDraftDragRef = useRef<{
      pointerId: number;
      kind: 'freehand' | 'oval' | 'pill' | 'rect';
      isLiquid: boolean;
      startDoc: Point2D;
      points: Point2D[];
    } | null>(null);

    const pointTweakDragRef = useRef<{
      pointerId: number;
      shapeId: string;
      mode: 'anchor' | 'inHandle' | 'outHandle' | 'moveShape';
      anchorIdx: number;
      startDoc: Point2D;
      origAnchors: PenAnchor[];
      lastAnchors: PenAnchor[];
    } | null>(null);

    const floorDragRef = useRef<{
      pointerId: number;
      mode: 'start' | 'end' | 'line';
      startDoc: Point2D;
      origFloor: LiquidFloorLine;
    } | null>(null);

    useEffect(() => {
      if (tool !== 'penTool') {
        setPenHoverDoc(null);
        penDragRef.current = null;
      }
      if (tool !== 'tapeTool') {
        tapeDraftRef.current = null;
      }
      if (tool !== 'puppetTool') {
        puppetDragRef.current = null;
        setPuppetHoverShapeId(null);
      }
      if (tool !== 'boneAdd') {
        boneAddDragRef.current = null;
        setBoneAddPreview(null);
      }
      if (tool !== 'bonePose') {
        bonePoseDragRef.current = null;
      }
      if (tool !== 'vectorShape' && tool !== 'liquidShape') {
        vectorDraftDragRef.current = null;
        setVectorDraftPreview(null);
      }
      if (tool !== 'pointTweak') {
        pointTweakDragRef.current = null;
      }
    }, [tool]);

    const tapeDraftRef = useRef<{
      pointerId: number;
      mode: MaskingTapeMode;
      points: Point2D[];
      width: number;
      seed: number;
    } | null>(null);
    const tapeProtectionMaskRef = useRef<Uint8Array | null>(null);
    const onTapeMaskChangeRef = useRef(onTapeMaskChange);
    onTapeMaskChangeRef.current = onTapeMaskChange;

    useEffect(() => {
      const { protectionMask } = buildMaskingTapeBuffers(
        tapeStrips,
        docW,
        docH,
        tapeCanvasRef.current
      );
      tapeProtectionMaskRef.current = tapeStrips.length > 0 ? protectionMask : null;
      onTapeMaskChangeRef.current?.(
        tapeEnabled && tapeStrips.length > 0 ? protectionMask : null
      );
    }, [tapeStrips, docW, docH, tapeEnabled]);

    const longHoldTimerRef = useRef<number | null>(null);
    const longHoldOriginRef = useRef<{ pointerId: number; clientX: number; clientY: number } | null>(null);
    const hoverDwellTimerRef = useRef<number | null>(null);
    const hoverGraceTimerRef = useRef<number | null>(null);
    const hoverDwellOriginRef = useRef<{ clientX: number; clientY: number } | null>(null);
    const hoverLatestClientRef = useRef<{ clientX: number; clientY: number } | null>(null);
    const hoverDwellPickedColorRef = useRef<[number, number, number]>(fgColor);
    const hoverDwellDirtyRibbonRef = useRef<number[] | null>(null);
    const hoverCommitSwallowPointerIdRef = useRef<number | null>(null);
    const isHoverDwellPickRef = useRef(false);
    const isHoverPickRef = useRef(false);
    const pickPrevColorRef = useRef<[number, number, number]>(fgColor);

    const fgColorRef = useRef(fgColor);
    fgColorRef.current = fgColor;
    const dirtyModeRef = useRef(dirtyMode);
    dirtyModeRef.current = dirtyMode;
    const onPickColorRef = useRef(onPickColor);
    onPickColorRef.current = onPickColor;
    const docSizeRef = useRef({ w: docW, h: docH });
    docSizeRef.current = { w: docW, h: docH };

    const [pickLoupe, setPickLoupe] = useState<{
      x: number;
      y: number;
      color: [number, number, number];
      prevColor: [number, number, number];
      cw: number;
      ch: number;
      isHoverPreview?: boolean;
      dirtyRibbon?: number[] | null;
      patchDiameterPx?: number;
    } | null>(null);

    const containerSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
    const lastOrientationRef = useRef<boolean>(
      typeof window !== 'undefined' ? window.innerWidth > window.innerHeight : true
    );

    const clearLongHoldTimer = useCallback(() => {
      if (longHoldTimerRef.current !== null) {
        window.clearTimeout(longHoldTimerRef.current);
        longHoldTimerRef.current = null;
      }
      longHoldOriginRef.current = null;
    }, []);

    const clearHoverGraceTimer = useCallback(() => {
      if (hoverGraceTimerRef.current !== null) {
        window.clearTimeout(hoverGraceTimerRef.current);
        hoverGraceTimerRef.current = null;
      }
    }, []);

    const clearHoverDwellTimer = useCallback(() => {
      if (hoverDwellTimerRef.current !== null) {
        window.clearTimeout(hoverDwellTimerRef.current);
        hoverDwellTimerRef.current = null;
      }
      clearHoverGraceTimer();
      hoverDwellOriginRef.current = null;
      hoverLatestClientRef.current = null;
    }, [clearHoverGraceTimer]);

    useEffect(() => {
      return () => {
        clearLongHoldTimer();
        clearHoverDwellTimer();
        if (overlayRafRef.current !== null) {
          cancelAnimationFrame(overlayRafRef.current);
          overlayRafRef.current = null;
        }
        if (vpRafRef.current !== null) {
          cancelAnimationFrame(vpRafRef.current);
          vpRafRef.current = null;
        }
        if (compositeRafRef.current !== null) {
          cancelAnimationFrame(compositeRafRef.current);
          compositeRafRef.current = null;
        }
        if (pendingFallbackTimerRef.current !== null) {
          window.clearTimeout(pendingFallbackTimerRef.current);
          pendingFallbackTimerRef.current = null;
        }
        if (vpSettleTimerRef.current !== null) {
          window.clearTimeout(vpSettleTimerRef.current);
          vpSettleTimerRef.current = null;
        }
        if (zoomCommitTimerRef.current !== null) {
          window.clearTimeout(zoomCommitTimerRef.current);
          zoomCommitTimerRef.current = null;
        }
      };
    }, [clearLongHoldTimer, clearHoverDwellTimer]);

    const fitToScreen = useCallback(() => {
      const el = containerRef.current;
      if (!el) return;
      const cw = el.clientWidth || 800;
      const ch = el.clientHeight || 600;
      const pad = cw < 640 || ch < 480 ? 20 : 48;
      const s = clamp(Math.min((cw - pad) / docW, (ch - pad) / docH), 0.12, 2.5);
      const tx = Math.round((cw - docW * s) / 2);
      const ty = Math.round((ch - docH * s) / 2);
      containerSizeRef.current = { w: cw, h: ch };
      const nextVp = { scale: s, tx, ty };
      vpRef.current = nextVp;
      setVp(nextVp);
    }, [docW, docH]);

    useEffect(() => {
      fitToScreen();
      const el = containerRef.current;
      let orientTimer: number | null = null;

      const handleContainerResize = () => {
        if (!el) return;
        refreshContainerRect();
        const cw = el.clientWidth;
        const ch = el.clientHeight;
        if (cw <= 0 || ch <= 0) return;

        const isNowLandscape = window.innerWidth > window.innerHeight;
        const prev = containerSizeRef.current;

        if (isNowLandscape !== lastOrientationRef.current || prev.w === 0 || prev.h === 0) {
          lastOrientationRef.current = isNowLandscape;
          fitToScreen();
        } else if (prev.w !== cw || prev.h !== ch) {
          const dx = (cw - prev.w) / 2;
          const dy = (ch - prev.h) / 2;
          containerSizeRef.current = { w: cw, h: ch };
          setVp((cur) => {
            const next = { ...cur, tx: cur.tx + dx, ty: cur.ty + dy };
            vpRef.current = next;
            return next;
          });
        }
      };

      const handleOrientationEvent = () => {
        lastOrientationRef.current = window.innerWidth > window.innerHeight;
        refreshContainerRect();
        fitToScreen();
        if (orientTimer !== null) window.clearTimeout(orientTimer);
        orientTimer = window.setTimeout(() => {
          lastOrientationRef.current = window.innerWidth > window.innerHeight;
          refreshContainerRect();
          fitToScreen();
        }, 160);
      };

      const handleScrollInvalidate = () => {
        containerRectRef.current = null;
      };

      refreshContainerRect();
      const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(handleContainerResize) : null;
      if (ro && el) ro.observe(el);

      const orientObj = typeof screen !== 'undefined' ? screen.orientation : undefined;
      window.addEventListener('resize', handleContainerResize);
      window.addEventListener('scroll', handleScrollInvalidate, { passive: true, capture: true });
      window.addEventListener('orientationchange', handleOrientationEvent);
      orientObj?.addEventListener?.('change', handleOrientationEvent);
      return () => {
        if (orientTimer !== null) window.clearTimeout(orientTimer);
        ro?.disconnect();
        window.removeEventListener('resize', handleContainerResize);
        window.removeEventListener('scroll', handleScrollInvalidate, true);
        window.removeEventListener('orientationchange', handleOrientationEvent);
        orientObj?.removeEventListener?.('change', handleOrientationEvent);
      };
    }, [fitToScreen, refreshContainerRect]);

    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.code === 'Space' && !e.repeat && document.activeElement?.tagName !== 'INPUT') {
          e.preventDefault();
          setSpaceDown(true);
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.code === 'Space') setSpaceDown(false);
      };
      const onBlur = () => {
        setSpaceDown(false);
        panPointerId.current = null;
        touchPointsRef.current.clear();
        pinchLastRef.current = null;
      };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onBlur);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', onBlur);
      };
    }, []);

    const redrawComposite = useCallback((nextPaintVersion?: number, dirtyRect?: CanvasDirtyRect) => {
      const effectivePaintVersion = nextPaintVersion ?? paintVersion;
      const canvas = displayCanvasRef.current;
      if (!canvas) return;
      if (canvas.width !== docW) canvas.width = docW;
      if (canvas.height !== docH) canvas.height = docH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      const drawPuppetGhostOverlay = (
        destCtx: CanvasRenderingContext2D,
        srcCanvas: HTMLCanvasElement,
        ox: number,
        oy: number,
        alphaScale: number
      ) => {
        const sw = srcCanvas.width;
        const sh = srcCanvas.height;
        if (sw <= 0 || sh <= 0) return;
        if (!puppetGhostScratchRef.current) {
          puppetGhostScratchRef.current = document.createElement('canvas');
        }
        const gScr = puppetGhostScratchRef.current;
        if (gScr.width !== sw) gScr.width = sw;
        if (gScr.height !== sh) gScr.height = sh;
        const gctx = gScr.getContext('2d');
        if (!gctx) {
          destCtx.save();
          destCtx.globalAlpha = clamp(alphaScale * 0.28, 0.05, 0.5);
          destCtx.drawImage(srcCanvas, ox, oy);
          destCtx.restore();
          return;
        }
        gctx.save();
        gctx.globalCompositeOperation = 'source-over';
        gctx.clearRect(0, 0, sw, sh);
        gctx.drawImage(srcCanvas, 0, 0);
        gctx.globalCompositeOperation = 'source-atop';
        gctx.fillStyle = 'rgba(186, 230, 253, 0.48)';
        gctx.fillRect(0, 0, sw, sh);
        gctx.restore();

        destCtx.save();
        destCtx.globalAlpha = clamp(alphaScale * 0.30, 0.06, 0.48);
        destCtx.drawImage(gScr, ox, oy);
        destCtx.restore();
      };

      const hasRigActive = Boolean(
        rigState &&
          (rigState.bones.length > 0 ||
            rigState.vectorShapes.length > 0 ||
            rigState.puppetKeyframes.length > 0 ||
            rigState.floorLine?.enabled ||
            Object.keys(rigState.layerBindings).length > 0 ||
            Object.keys(rigState.layerEffects).length > 0)
      );
      const rigPosesNow = hasRigActive && rigState
        ? rigPoseOverride ?? sampleBonePoseAtFrame(rigState.bones, rigState.boneKeyframes, rigFrameIndex)
        : {};
      const rigEvalMapNow = hasRigActive && rigState
        ? evaluateSkeleton(rigState.bones, rigPosesNow, true)
        : new Map();
      const rigSmartEvalNow = hasRigActive && rigState
        ? evaluateSmartBoneDrivers(rigState.bones, rigPosesNow)
        : null;
      const rigVectorsNow = hasRigActive && rigState && rigSmartEvalNow
        ? evaluateVectorsAtFrame(rigState, rigFrameIndex, rigEvalMapNow, rigSmartEvalNow)
        : [];
      const isLayerVisNow = (l: LayerMeta) => {
        const over = rigSmartEvalNow?.layerVisOverrides.get(l.id);
        return over !== undefined ? over : l.visible;
      };
      const allLayerIdSet = new Set(layers.map((l) => l.id));
      const fallbackRigLayerId = layers.find((l) => isLayerVisNow(l))?.id ?? null;
      const drawLayerBitmapWithRig = (
        dctx: CanvasRenderingContext2D,
        layerMeta: LayerMeta,
        layerBmp: HTMLCanvasElement | undefined,
        activePuppet?: PuppetSession | null,
        ghostAlphaScale = 1
      ) => {
        const fx = rigState?.layerEffects[layerMeta.id];
        const keyedPuppets =
          hasRigActive && rigState && rigState.puppetKeyframes.length > 0
            ? puppetShapes
                .filter(
                  (ps) =>
                    ps.layerId === layerMeta.id &&
                    ps.id !== activePuppet?.shapeId &&
                    ps.restSrcCanvas &&
                    ps.restControlPoints &&
                    rigState.puppetKeyframes.some((kf) => Boolean(kf.shapes[ps.id]))
                )
                .sort((a, b) => a.order - b.order)
            : [];
        const drawBody = (c: CanvasRenderingContext2D) => {
          if (layerBmp) {
            if (hasRigActive && rigState && rigEvalMapNow.size > 0) {
              drawRigBoundLayerCanvas(
                c,
                layerBmp,
                rigState.layerBindings[layerMeta.id],
                rigState.bones,
                rigEvalMapNow
              );
            } else {
              c.drawImage(layerBmp, 0, 0);
            }
          }
          for (const kp of keyedPuppets) {
            if (!kp.restSrcCanvas || !kp.restControlPoints || !rigState) continue;
            const pts = samplePuppetPointsAtFrame(kp, rigState.puppetKeyframes, rigFrameIndex);
            if (!pts) continue;
            drawPuppetWarpedCanvas(
              c,
              kp.restSrcCanvas,
              kp.restOx ?? kp.ox,
              kp.restOy ?? kp.oy,
              kp.restControlPoints,
              pts,
              18
            );
          }
          if (activePuppet) {
            drawPuppetWarpedCanvas(
              c,
              activePuppet.srcCanvas,
              activePuppet.ox,
              activePuppet.oy,
              activePuppet.origPoints,
              activePuppet.currPoints,
              18
            );
            if (puppetRefGhost && activePuppet.dirty) {
              drawPuppetGhostOverlay(
                c,
                activePuppet.srcCanvas,
                activePuppet.ox,
                activePuppet.oy,
                ghostAlphaScale
              );
            }
          }
          if (rigVectorsNow.length > 0) {
            renderVectorAndLiquidShapesForLayer(
              c,
              rigVectorsNow,
              layerMeta.id,
              docW,
              docH,
              allLayerIdSet,
              layerMeta.id === fallbackRigLayerId
            );
          }
        };
        if (fx?.dropShadow?.enabled) {
          dctx.save();
          dctx.shadowColor = fx.dropShadow.color;
          dctx.shadowBlur = fx.dropShadow.blur;
          dctx.shadowOffsetX = fx.dropShadow.offsetX;
          dctx.shadowOffsetY = fx.dropShadow.offsetY;
          drawBody(dctx);
          dctx.restore();
        } else if (fx?.glow?.enabled) {
          dctx.save();
          dctx.shadowColor = fx.glow.color;
          dctx.shadowBlur = fx.glow.blur;
          dctx.shadowOffsetX = 0;
          dctx.shadowOffsetY = 0;
          drawBody(dctx);
          dctx.restore();
        } else {
          drawBody(dctx);
        }
      };

      const hasAnyClipped = layers.some((l) => l.clipped);
      const drawLayersTo = (targetCtx: CanvasRenderingContext2D) => {
        let scratch: HTMLCanvasElement | null = null;
        let sctx: CanvasRenderingContext2D | null = null;
        if (hasAnyClipped) {
          if (!scratchCanvasRef.current) {
            scratchCanvasRef.current = document.createElement('canvas');
          }
          scratch = scratchCanvasRef.current;
          if (scratch.width !== docW) scratch.width = docW;
          if (scratch.height !== docH) scratch.height = docH;
          sctx = scratch.getContext('2d');
          if (sctx) {
            sctx.imageSmoothingEnabled = true;
            sctx.imageSmoothingQuality = 'high';
          }
        }

        // Background timeline tracks placed below active track
        for (const ov of animTrackOverlays) {
          if (ov.placement !== 'below') continue;
          targetCtx.save();
          targetCtx.globalAlpha = clamp((ov.opacity ?? 100) / 100, 0, 1);
          targetCtx.drawImage(ov.canvas, 0, 0);
          targetCtx.restore();
        }

        // Render layers bottom-to-top honoring clipping mask chains (like Photoshop)
        let i = 0;
        while (i < layers.length) {
          const base = layers[i];
          let j = i + 1;
          while (j < layers.length && layers[j].clipped) {
            j++;
          }

          const hasClipChildren = j > i + 1;
          if (!isLayerVisNow(base)) {
            i = j;
            continue;
          }

          const baseCanvas = layerCanvasesRef.current.get(base.id);
          const isBaseTransform =
            (transformSession?.kind === 'layer' || transformSession?.kind === 'shape') &&
            transformSession.layerId === base.id &&
            transformSession.srcCanvas;
          const isBasePuppet =
            !isBaseTransform &&
            puppetSession &&
            puppetSession.layerId === base.id;

          if (!hasClipChildren) {
            if (isBaseTransform && transformSession?.srcCanvas) {
              targetCtx.save();
              targetCtx.globalAlpha = clamp(base.opacity / 100, 0, 1);
              if (transformSession.kind === 'shape') {
                const under = transformSession.keepSourceOnLayer
                  ? baseCanvas
                  : transformSession.baseLayerCanvas ?? baseCanvas;
                if (under) targetCtx.drawImage(under, 0, 0);
              }
              drawWarpedCanvas(targetCtx, transformSession.srcCanvas, transformSession.quad, 8);
              targetCtx.restore();
            } else if (isBasePuppet && puppetSession) {
              targetCtx.save();
              const baseAlpha = clamp(base.opacity / 100, 0, 1);
              targetCtx.globalAlpha = baseAlpha;
              drawLayerBitmapWithRig(
                targetCtx,
                base,
                puppetSession.baseLayerCanvas,
                puppetSession,
                baseAlpha
              );
              targetCtx.restore();
            } else {
              targetCtx.save();
              targetCtx.globalAlpha = clamp(base.opacity / 100, 0, 1);
              drawLayerBitmapWithRig(targetCtx, base, baseCanvas);
              targetCtx.restore();
            }
          } else if (sctx && scratch) {
            sctx.clearRect(0, 0, docW, docH);
            if (isBaseTransform && transformSession?.srcCanvas) {
              sctx.save();
              sctx.globalAlpha = clamp(base.opacity / 100, 0, 1);
              if (transformSession.kind === 'shape') {
                const under = transformSession.keepSourceOnLayer
                  ? baseCanvas
                  : transformSession.baseLayerCanvas ?? baseCanvas;
                if (under) sctx.drawImage(under, 0, 0);
              }
              drawWarpedCanvas(sctx, transformSession.srcCanvas, transformSession.quad, 8);
              sctx.restore();
            } else if (isBasePuppet && puppetSession) {
              sctx.save();
              const baseAlpha = clamp(base.opacity / 100, 0, 1);
              sctx.globalAlpha = baseAlpha;
              drawLayerBitmapWithRig(
                sctx,
                base,
                puppetSession.baseLayerCanvas,
                puppetSession,
                baseAlpha
              );
              sctx.restore();
            } else {
              sctx.save();
              sctx.globalAlpha = clamp(base.opacity / 100, 0, 1);
              drawLayerBitmapWithRig(sctx, base, baseCanvas);
              sctx.restore();
            }
            for (let k = i + 1; k < j; k++) {
              const child = layers[k];
              if (!isLayerVisNow(child)) continue;
              const childCanvas = layerCanvasesRef.current.get(child.id);
              const isChildTransform =
                (transformSession?.kind === 'layer' || transformSession?.kind === 'shape') &&
                transformSession.layerId === child.id &&
                transformSession.srcCanvas;
              const isChildPuppet =
                !isChildTransform &&
                puppetSession &&
                puppetSession.layerId === child.id;
              sctx.save();
              sctx.globalCompositeOperation = 'source-atop';
              sctx.globalAlpha = clamp(child.opacity / 100, 0, 1);
              if (isChildTransform && transformSession?.srcCanvas) {
                if (transformSession.kind === 'shape') {
                  if (!puppetScratchRef.current) {
                    puppetScratchRef.current = document.createElement('canvas');
                  }
                  const tScr = puppetScratchRef.current;
                  if (tScr.width !== docW) tScr.width = docW;
                  if (tScr.height !== docH) tScr.height = docH;
                  const tScrCtx = tScr.getContext('2d');
                  if (tScrCtx) {
                    tScrCtx.clearRect(0, 0, docW, docH);
                    const under = transformSession.keepSourceOnLayer
                      ? childCanvas
                      : transformSession.baseLayerCanvas ?? childCanvas;
                    if (under) tScrCtx.drawImage(under, 0, 0);
                    drawWarpedCanvas(tScrCtx, transformSession.srcCanvas, transformSession.quad, 8);
                    sctx.drawImage(tScr, 0, 0);
                  } else {
                    drawWarpedCanvas(sctx, transformSession.srcCanvas, transformSession.quad, 8);
                  }
                } else {
                  drawWarpedCanvas(sctx, transformSession.srcCanvas, transformSession.quad, 8);
                }
              } else if (isChildPuppet && puppetSession) {
                if (!puppetScratchRef.current) {
                  puppetScratchRef.current = document.createElement('canvas');
                }
                const pScr = puppetScratchRef.current;
                if (pScr.width !== docW) pScr.width = docW;
                if (pScr.height !== docH) pScr.height = docH;
                const pScrCtx = pScr.getContext('2d');
                if (pScrCtx) {
                  pScrCtx.clearRect(0, 0, docW, docH);
                  drawLayerBitmapWithRig(
                    pScrCtx,
                    child,
                    puppetSession.baseLayerCanvas,
                    puppetSession,
                    1
                  );
                  sctx.drawImage(pScr, 0, 0);
                }
              } else {
                drawLayerBitmapWithRig(sctx, child, childCanvas);
              }
              sctx.restore();
            }
            targetCtx.drawImage(scratch, 0, 0);
          }

          i = j;
        }
        if (puppetSession?.psHostTarget) {
          targetCtx.save();
          targetCtx.drawImage(puppetSession.baseLayerCanvas, 0, 0);
          drawPuppetWarpedCanvas(
            targetCtx,
            puppetSession.srcCanvas,
            puppetSession.ox,
            puppetSession.oy,
            puppetSession.origPoints,
            puppetSession.currPoints,
            18
          );
          if (puppetRefGhost && puppetSession.dirty) {
            drawPuppetGhostOverlay(
              targetCtx,
              puppetSession.srcCanvas,
              puppetSession.ox,
              puppetSession.oy,
              1
            );
          }
          targetCtx.restore();
        }

        // Foreground timeline tracks placed above active track
        for (const ov of animTrackOverlays) {
          if (ov.placement !== 'above') continue;
          targetCtx.save();
          targetCtx.globalAlpha = clamp((ov.opacity ?? 100) / 100, 0, 1);
          targetCtx.drawImage(ov.canvas, 0, 0);
          targetCtx.restore();
        }
      };

      const spotAngleDeg = clamp(
        Math.round(
          (Math.atan2(
            (settings.canvasWetLightX ?? 24) - 50,
            50 - (settings.canvasWetLightY ?? 24)
          ) *
            180) /
            Math.PI
        ),
        -90,
        90
      );
      const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
      const tileAngleBucket = settings.canvasWetLook
        ? Math.round(spotAngleDeg / 3) * 3
        : -45;
      const underpaintPct = clamp(Number.isFinite(paperUnderpaint) ? paperUnderpaint : 0, 0, 100);
      const underpaintHex = (paperUnderpaintColor || '#d9a441').toLowerCase();
      const paperBgKey = `${docW}x${docH}|${paperVisible ? 1 : 0}|${
        canvasTextureEnabled ? texScale : 'flat'
      }|${wetPaper ? 1 : 0}|${settings.canvasWetLook ? 1 : 0}|${tileAngleBucket}|up:${underpaintPct}:${underpaintHex}`;
      const lightKey = `${settings.canvasWetLook ? 1 : 0}|${settings.canvasWetLightX},${settings.canvasWetLightY}|${
        settings.canvasWetReach
      }|${settings.canvasWetIntensity}|${settings.canvasWetSpecTightness}|${
        settings.canvasWetShadowStrength
      }|${settings.canvasWetHeightStrength}`;
      const onionKey = isPlayingAnimation
        ? 'playing'
        : onionSkins.length > 0
        ? `on:${onionSkinVersion}:${onionSkins.length}`
        : 'off';
      const compositeKey = `${docW}x${docH}|${paperVisible ? 1 : 0}|${
        canvasTextureEnabled ? texScale : 'flat'
      }|${wetPaper ? 1 : 0}|up:${underpaintPct}:${underpaintHex}|${effectivePaintVersion}|${lightKey}|${onionKey}|${
        puppetRefGhost ? 1 : 0
      }|rig:${rigRenderVersion}:${rigFrameIndex}|trk:${animTrackVersion}:${animTrackOverlays.length}`;

      const getPreparedOnionSkins = () => {
        if (isPlayingAnimation || onionSkins.length === 0) return [];
        const cacheKey = `${docW}x${docH}|${onionSkinVersion}|${onionSkins.length}`;
        if (onionSkinCacheRef.current && onionSkinCacheRef.current.key === cacheKey) {
          return onionSkinCacheRef.current.entries;
        }
        const entries: Array<{
          bodyCanvas: HTMLCanvasElement;
          edgeCanvas: HTMLCanvasElement;
          opacity: number;
          edgeOpacity: number;
        }> = [];
        for (let sIdx = 0; sIdx < onionSkins.length; sIdx++) {
          const skin = onionSkins[sIdx];
          if (!skin || skin.opacity <= 0.005) continue;
          const sw = skin.canvas.width;
          const sh = skin.canvas.height;
          if (sw <= 0 || sh <= 0) continue;
          const sctx = skin.canvas.getContext('2d', { willReadFrequently: true });
          if (!sctx) continue;

          const bodyCanvas = document.createElement('canvas');
          bodyCanvas.width = sw;
          bodyCanvas.height = sh;
          const bctx = bodyCanvas.getContext('2d');

          const edgeCanvas = document.createElement('canvas');
          edgeCanvas.width = sw;
          edgeCanvas.height = sh;
          const ectx = edgeCanvas.getContext('2d');
          if (!bctx || !ectx) continue;

          const srcData = sctx.getImageData(0, 0, sw, sh).data;
          const bodyImg = bctx.createImageData(sw, sh);
          const edgeImg = ectx.createImageData(sw, sh);
          const bd = bodyImg.data;
          const ed = edgeImg.data;

          let tr = 96;
          let tg = 165;
          let tb = 250;
          const hasTint = Boolean(skin.tintColor);
          if (skin.tintColor && skin.tintColor.startsWith('#') && skin.tintColor.length >= 7) {
            const parsed = parseInt(skin.tintColor.slice(1, 7), 16);
            if (Number.isFinite(parsed)) {
              tr = (parsed >> 16) & 255;
              tg = (parsed >> 8) & 255;
              tb = parsed & 255;
            }
          }

          for (let y = 0; y < sh; y++) {
            const row = y * sw;
            for (let x = 0; x < sw; x++) {
              const i = row + x;
              const o4 = i * 4;
              const a = srcData[o4 + 3];
              if (a <= 10) continue;

              const r = srcData[o4];
              const g = srcData[o4 + 1];
              const b = srcData[o4 + 2];

              if (hasTint) {
                bd[o4] = Math.round(tr * 0.78 + r * 0.22);
                bd[o4 + 1] = Math.round(tg * 0.78 + g * 0.22);
                bd[o4 + 2] = Math.round(tb * 0.78 + b * 0.22);
              } else {
                bd[o4] = r;
                bd[o4 + 1] = g;
                bd[o4 + 2] = b;
              }
              bd[o4 + 3] = a;

              // Detect outer boundary & steep internal alpha/tonal steps so closed shapes read clearly
              const aL1 = x > 0 ? srcData[(i - 1) * 4 + 3] : 0;
              const aR1 = x + 1 < sw ? srcData[(i + 1) * 4 + 3] : 0;
              const aU1 = y > 0 ? srcData[(i - sw) * 4 + 3] : 0;
              const aD1 = y + 1 < sh ? srcData[(i + sw) * 4 + 3] : 0;
              const aL2 = x > 1 ? srcData[(i - 2) * 4 + 3] : 0;
              const aR2 = x + 2 < sw ? srcData[(i + 2) * 4 + 3] : 0;
              const aU2 = y > 1 ? srcData[(i - sw * 2) * 4 + 3] : 0;
              const aD2 = y + 2 < sh ? srcData[(i + sw * 2) * 4 + 3] : 0;
              const minNbA = Math.min(aL1, aR1, aU1, aD1, aL2, aR2, aU2, aD2);
              let isEdge = minNbA < Math.min(92, a * 0.52);

              if (!isEdge && x > 1 && x + 2 < sw && y > 1 && y + 2 < sh) {
                const iL = (i - 2) * 4;
                const iR = (i + 2) * 4;
                const iU = (i - sw * 2) * 4;
                const iD = (i + sw * 2) * 4;
                const lumC = r * 0.3 + g * 0.59 + b * 0.11;
                const lumDiff =
                  Math.max(
                    Math.abs(lumC - (srcData[iL] * 0.3 + srcData[iL + 1] * 0.59 + srcData[iL + 2] * 0.11)),
                    Math.abs(lumC - (srcData[iR] * 0.3 + srcData[iR + 1] * 0.59 + srcData[iR + 2] * 0.11)),
                    Math.abs(lumC - (srcData[iU] * 0.3 + srcData[iU + 1] * 0.59 + srcData[iU + 2] * 0.11)),
                    Math.abs(lumC - (srcData[iD] * 0.3 + srcData[iD + 1] * 0.59 + srcData[iD + 2] * 0.11))
                  );
                if (lumDiff > 34) isEdge = true;
              }

              if (isEdge) {
                if (hasTint) {
                  ed[o4] = tr;
                  ed[o4 + 1] = tg;
                  ed[o4 + 2] = tb;
                } else {
                  ed[o4] = Math.round(r * 0.65);
                  ed[o4 + 1] = Math.round(g * 0.65);
                  ed[o4 + 2] = Math.round(b * 0.65);
                }
                ed[o4 + 3] = Math.min(255, Math.max(a, 185));
              }
            }
          }

          bctx.putImageData(bodyImg, 0, 0);
          ectx.putImageData(edgeImg, 0, 0);
          entries.push({
            bodyCanvas,
            edgeCanvas,
            opacity: skin.opacity,
            edgeOpacity: clamp(skin.opacity * 1.48, 0.24, 0.90),
          });
        }
        onionSkinCacheRef.current = { key: cacheKey, entries };
        return entries;
      };

      const drawOnionSkinsTo = (
        targetCtx: CanvasRenderingContext2D,
        rx: number,
        ry: number,
        rw: number,
        rh: number
      ) => {
        if (skipOnionForExportRef.current || isPlayingAnimation || onionSkins.length === 0 || rw <= 0 || rh <= 0) return;
        const prepared = getPreparedOnionSkins();
        for (let sIdx = 0; sIdx < prepared.length; sIdx++) {
          const entry = prepared[sIdx];
          targetCtx.save();
          targetCtx.globalAlpha = clamp(entry.opacity * 0.54, 0.04, 0.48);
          targetCtx.drawImage(entry.bodyCanvas, rx, ry, rw, rh, rx, ry, rw, rh);
          targetCtx.globalAlpha = entry.edgeOpacity;
          targetCtx.drawImage(entry.edgeCanvas, rx, ry, rw, rh, rx, ry, rw, rh);
          targetCtx.restore();
        }
      };

      const drawOnionSkinEdgesOver = (
        targetCtx: CanvasRenderingContext2D,
        rx: number,
        ry: number,
        rw: number,
        rh: number
      ) => {
        if (skipOnionForExportRef.current || isPlayingAnimation || onionSkins.length === 0 || rw <= 0 || rh <= 0) return;
        const prepared = getPreparedOnionSkins();
        for (let sIdx = 0; sIdx < prepared.length; sIdx++) {
          const entry = prepared[sIdx];
          targetCtx.save();
          targetCtx.globalAlpha = clamp(entry.opacity * 0.44, 0.14, 0.34);
          targetCtx.drawImage(entry.edgeCanvas, rx, ry, rw, rh, rx, ry, rw, rh);
          targetCtx.restore();
        }
      };

      const drawPaperUnderpaintRect = (rx: number, ry: number, rw: number, rh: number) => {
        if (underpaintPct <= 0.4) return;
        const upKey = `${underpaintHex}|${wetPaper ? 1 : 0}`;
        let cache = underpaintCacheRef.current;
        if (!cache) {
          const wc = document.createElement('canvas');
          wc.width = UNDERPAINT_WASH_W;
          wc.height = UNDERPAINT_WASH_H;
          const wctx = wc.getContext('2d');
          if (!wctx) return;
          cache = {
            key: '',
            canvas: wc,
            img: wctx.createImageData(UNDERPAINT_WASH_W, UNDERPAINT_WASH_H),
          };
          underpaintCacheRef.current = cache;
        }
        if (cache.key !== upKey) {
          renderUnderpaintWashRgba(cache.img.data, underpaintHex, wetPaper);
          const wctx = cache.canvas.getContext('2d');
          if (wctx) {
            wctx.putImageData(cache.img, 0, 0);
          }
          cache.key = upKey;
        }
        drawUnderpaintWashCover(ctx, cache.canvas, docW, docH, underpaintPct, rx, ry, rw, rh);
      };

      const paintPaperRect = (rx: number, ry: number, rw: number, rh: number) => {
        if (!paperVisible) return;
        if (!canvasTextureEnabled) {
          ctx.fillStyle = wetPaper ? '#ececea' : '#f8f5ed';
          ctx.fillRect(rx, ry, rw, rh);
          drawPaperUnderpaintRect(rx, ry, rw, rh);
          return;
        }
        const tileKey = `${settings.canvasWetLook ? 1 : 0}|${tileAngleBucket}|${wetPaper ? 1 : 0}`;
        let tileCache = paperTileCacheRef.current;
        if (!tileCache) {
          const tc = document.createElement('canvas');
          tc.width = PAPER_TILE_SIZE;
          tc.height = PAPER_TILE_SIZE;
          const tctx = tc.getContext('2d');
          if (tctx) {
            tileCache = {
              key: '',
              canvas: tc,
              img: tctx.createImageData(PAPER_TILE_SIZE, PAPER_TILE_SIZE),
            };
            paperTileCacheRef.current = tileCache;
          }
        }
        if (tileCache && tileCache.key !== tileKey) {
          renderPaperBackgroundTile(
            tileCache.img.data,
            settings.canvasWetLook,
            spotAngleDeg,
            true,
            wetPaper
          );
          const tctx = tileCache.canvas.getContext('2d');
          if (tctx) {
            tctx.putImageData(tileCache.img, 0, 0);
          }
          tileCache.key = tileKey;
        }
        const pat = tileCache ? ctx.createPattern(tileCache.canvas, 'repeat') : null;
        if (pat) {
          const scaleFactor = texScale / 100;
          if (typeof pat.setTransform === 'function') {
            pat.setTransform(new DOMMatrix().scale(scaleFactor, scaleFactor));
          }
          ctx.fillStyle = pat;
          ctx.fillRect(rx, ry, rw, rh);
        } else {
          ctx.fillStyle = wetPaper ? '#ececea' : '#f8f5ed';
          ctx.fillRect(rx, ry, rw, rh);
        }
        drawPaperUnderpaintRect(rx, ry, rw, rh);
      };

      const cached = reliefCacheRef.current;
      const prevComposite = lastCompositedStateRef.current;

      // Fast incremental path for individual strokes/fills in Canvas Wet Lighting mode
      if (
        settings.canvasWetLook &&
        !forceRebuildReliefRef.current &&
        dirtyRect &&
        dirtyRect.w > 0 &&
        dirtyRect.h > 0 &&
        dirtyRect.w * dirtyRect.h < docW * docH * 0.55 &&
        cached !== null &&
        cached.docW === docW &&
        cached.docH === docH &&
        cached.layers === layers &&
        transformSession === null &&
        puppetSession === null &&
        cached.transformSession === null &&
        cached.puppetSession === null &&
        cached.paintVersion + 1 === effectivePaintVersion &&
        cached.canvasTextureScale === texScale &&
        cached.canvasTextureEnabled === canvasTextureEnabled &&
        cached.wetPaper === wetPaper &&
        prevComposite !== null &&
        prevComposite.paperBgKey === paperBgKey &&
        prevComposite.lightKey === lightKey
      ) {
        const dx0 = clamp(Math.floor(dirtyRect.x), 0, Math.max(0, docW - 1));
        const dy0 = clamp(Math.floor(dirtyRect.y), 0, Math.max(0, docH - 1));
        const dx1 = clamp(Math.ceil(dirtyRect.x + dirtyRect.w) - 1, dx0, Math.max(0, docW - 1));
        const dy1 = clamp(Math.ceil(dirtyRect.y + dirtyRect.h) - 1, dy0, Math.max(0, docH - 1));
        const clampedDirty = { x: dx0, y: dy0, w: dx1 - dx0 + 1, h: dy1 - dy0 + 1 };
        const readRect = getCanvasReliefPatchReadRect(clampedDirty, docW, docH);
        const patchRgba = samplePaintRegion(readRect.x, readRect.y, readRect.w, readRect.h);

        if (!wetOutCanvasRef.current) {
          wetOutCanvasRef.current = document.createElement('canvas');
        }
        const wetCanvas = wetOutCanvasRef.current;
        if (wetCanvas.width !== docW) wetCanvas.width = docW;
        if (wetCanvas.height !== docH) wetCanvas.height = docH;
        const wctx = wetCanvas.getContext('2d');

        if (patchRgba && wctx) {
          if (
            !wetOutImgDataRef.current ||
            wetOutImgDataRef.current.width !== docW ||
            wetOutImgDataRef.current.height !== docH
          ) {
            wetOutImgDataRef.current = wctx.createImageData(docW, docH);
            wetCanvasClearedForFieldRef.current = null;
          }
          if (wetCanvasClearedForFieldRef.current !== cached.field) {
            wetOutImgDataRef.current.data.fill(0);
            wctx.clearRect(0, 0, docW, docH);
            wetCanvasClearedForFieldRef.current = cached.field;
          }

          const shadeRect = updateCanvasReliefPatch(
            cached.field,
            patchRgba,
            readRect.x,
            readRect.y,
            readRect.w,
            readRect.h,
            clampedDirty.x,
            clampedDirty.y,
            clampedDirty.w,
            clampedDirty.h,
            texScale,
            canvasTextureEnabled,
            wetPaper
          );
          cached.paintVersion = effectivePaintVersion;

          if (shadeRect) {
            applyCanvasWetLight(cached.field, {
              angleDeg: spotAngleDeg,
              lightX: settings.canvasWetLightX,
              lightY: settings.canvasWetLightY,
              reachPct: settings.canvasWetReach,
              intensityPct: settings.canvasWetIntensity,
              specTightness: settings.canvasWetSpecTightness,
              shadowStrength: settings.canvasWetShadowStrength,
              heightStrength: settings.canvasWetHeightStrength,
              outRgba: wetOutImgDataRef.current.data,
              dirtyRect: shadeRect,
              baseInitialized: true,
            });
            wctx.putImageData(
              wetOutImgDataRef.current,
              0,
              0,
              shadeRect.x,
              shadeRect.y,
              shadeRect.w,
              shadeRect.h
            );

            ctx.save();
            ctx.beginPath();
            ctx.rect(shadeRect.x, shadeRect.y, shadeRect.w, shadeRect.h);
            ctx.clip();
            ctx.clearRect(shadeRect.x, shadeRect.y, shadeRect.w, shadeRect.h);
            paintPaperRect(shadeRect.x, shadeRect.y, shadeRect.w, shadeRect.h);
            drawOnionSkinsTo(ctx, shadeRect.x, shadeRect.y, shadeRect.w, shadeRect.h);
            ctx.drawImage(
              wetCanvas,
              shadeRect.x,
              shadeRect.y,
              shadeRect.w,
              shadeRect.h,
              shadeRect.x,
              shadeRect.y,
              shadeRect.w,
              shadeRect.h
            );
            drawOnionSkinEdgesOver(ctx, shadeRect.x, shadeRect.y, shadeRect.w, shadeRect.h);
            ctx.restore();
          }

          lastCompositedStateRef.current = {
            key: compositeKey,
            paperBgKey,
            lightKey,
            layers,
            transformSession,
            puppetSession,
            puppetRefGhost,
          };
          return;
        }
      }

      ctx.clearRect(0, 0, docW, docH);
      paintPaperRect(0, 0, docW, docH);
      drawOnionSkinsTo(ctx, 0, 0, docW, docH);

      if (!settings.canvasWetLook) {
        drawLayersTo(ctx);
        drawOnionSkinEdgesOver(ctx, 0, 0, docW, docH);
        forceRebuildReliefRef.current = false;
        lastCompositedStateRef.current = {
          key: compositeKey,
          paperBgKey,
          lightKey,
          layers,
          transformSession,
          puppetSession,
          puppetRefGhost,
        };
        return;
      }

      // Global Canvas Wet Look: cache paint composite + relief field cleanly so Light Direction & Reach sliders stay 60fps
      const cacheValid =
        !forceRebuildReliefRef.current &&
        cached !== null &&
        cached.docW === docW &&
        cached.docH === docH &&
        cached.layers === layers &&
        cached.transformSession === transformSession &&
        cached.puppetSession === puppetSession &&
        cached.puppetRefGhost === puppetRefGhost &&
        cached.paintVersion === effectivePaintVersion &&
        cached.canvasTextureScale === texScale &&
        cached.canvasTextureEnabled === canvasTextureEnabled &&
        cached.wetPaper === wetPaper &&
        cached.animTrackVersion === animTrackVersion;

      if (!cacheValid) {
        if (!paintCompCanvasRef.current) {
          paintCompCanvasRef.current = document.createElement('canvas');
        }
        const paintComp = paintCompCanvasRef.current;
        if (paintComp.width !== docW) paintComp.width = docW;
        if (paintComp.height !== docH) paintComp.height = docH;
        const pctx = paintComp.getContext('2d', { willReadFrequently: true });
        if (!pctx) {
          drawLayersTo(ctx);
          return;
        }
        pctx.clearRect(0, 0, docW, docH);
        drawLayersTo(pctx);
        const img = pctx.getImageData(0, 0, docW, docH);
        reliefCacheRef.current = {
          field: buildCanvasReliefField(
            img.data,
            docW,
            docH,
            texScale,
            canvasTextureEnabled,
            wetPaper,
            cached?.field ?? null
          ),
          docW,
          docH,
          layers,
          transformSession,
          puppetSession,
          puppetRefGhost,
          paintVersion: effectivePaintVersion,
          canvasTextureScale: texScale,
          canvasTextureEnabled,
          wetPaper,
          animTrackVersion,
        };
        wetCanvasClearedForFieldRef.current = null;
        forceRebuildReliefRef.current = false;
      }

      const activeField = reliefCacheRef.current?.field;
      if (!activeField || activeField.empty) {
        lastCompositedStateRef.current = {
          key: compositeKey,
          paperBgKey,
          lightKey,
          layers,
          transformSession,
          puppetSession,
          puppetRefGhost,
        };
        return;
      }

      if (!wetOutCanvasRef.current) {
        wetOutCanvasRef.current = document.createElement('canvas');
      }
      const wetCanvas = wetOutCanvasRef.current;
      if (wetCanvas.width !== docW) wetCanvas.width = docW;
      if (wetCanvas.height !== docH) wetCanvas.height = docH;
      const wctx = wetCanvas.getContext('2d');
      if (!wctx) {
        drawLayersTo(ctx);
        lastCompositedStateRef.current = {
          key: compositeKey,
          paperBgKey,
          lightKey,
          layers,
          transformSession,
          puppetSession,
          puppetRefGhost,
        };
        return;
      }

      if (
        !wetOutImgDataRef.current ||
        wetOutImgDataRef.current.width !== docW ||
        wetOutImgDataRef.current.height !== docH
      ) {
        wetOutImgDataRef.current = wctx.createImageData(docW, docH);
        wetCanvasClearedForFieldRef.current = null;
      }

      const wasFieldInitialized = wetCanvasClearedForFieldRef.current === activeField;
      applyCanvasWetLight(activeField, {
        angleDeg: spotAngleDeg,
        lightX: settings.canvasWetLightX,
        lightY: settings.canvasWetLightY,
        reachPct: settings.canvasWetReach,
        intensityPct: settings.canvasWetIntensity,
        specTightness: settings.canvasWetSpecTightness,
        shadowStrength: settings.canvasWetShadowStrength,
        heightStrength: settings.canvasWetHeightStrength,
        outRgba: wetOutImgDataRef.current.data,
        baseInitialized: wasFieldInitialized,
      });
      if (!wasFieldInitialized) {
        wctx.clearRect(0, 0, docW, docH);
        wetCanvasClearedForFieldRef.current = activeField;
      }
      wctx.putImageData(
        wetOutImgDataRef.current,
        0,
        0,
        activeField.bx0,
        activeField.by0,
        activeField.bw,
        activeField.bh
      );
      ctx.drawImage(wetCanvas, 0, 0);
      drawOnionSkinEdgesOver(ctx, 0, 0, docW, docH);
      lastCompositedStateRef.current = {
        key: compositeKey,
        paperBgKey,
        lightKey,
        layers,
        transformSession,
        puppetSession,
        puppetRefGhost,
      };
    }, [
      docW,
      docH,
      layers,
      paperVisible,
      canvasTextureScale,
      canvasTextureEnabled,
      wetPaper,
      paperUnderpaint,
      paperUnderpaintColor,
      paintVersion,
      layerCanvasesRef,
      transformSession,
      puppetSession,
      puppetRefGhost,
      settings.canvasWetLook,
      settings.canvasWetLightX,
      settings.canvasWetLightY,
      settings.canvasWetReach,
      settings.canvasWetIntensity,
      settings.canvasWetSpecTightness,
      settings.canvasWetShadowStrength,
      settings.canvasWetHeightStrength,
      onionSkins,
      onionSkinVersion,
      isPlayingAnimation,
      rigState,
      rigFrameIndex,
      rigPoseOverride,
      rigRenderVersion,
      puppetShapes,
      animTrackOverlays,
      animTrackVersion,
    ]);

    useEffect(() => {
      const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
      const lightKey = `${settings.canvasWetLook ? 1 : 0}|${settings.canvasWetLightX},${settings.canvasWetLightY}|${
        settings.canvasWetReach
      }|${settings.canvasWetIntensity}|${settings.canvasWetSpecTightness}|${
        settings.canvasWetShadowStrength
      }|${settings.canvasWetHeightStrength}`;
      const onionKey = isPlayingAnimation
        ? 'playing'
        : onionSkins.length > 0
        ? `on:${onionSkinVersion}:${onionSkins.length}`
        : 'off';
      const underpaintPct = clamp(Number.isFinite(paperUnderpaint) ? paperUnderpaint : 0, 0, 100);
      const underpaintHex = (paperUnderpaintColor || '#d9a441').toLowerCase();
      const currentKey = `${docW}x${docH}|${paperVisible ? 1 : 0}|${
        canvasTextureEnabled ? texScale : 'flat'
      }|${wetPaper ? 1 : 0}|up:${underpaintPct}:${underpaintHex}|${paintVersion}|${lightKey}|${onionKey}|${
        puppetRefGhost ? 1 : 0
      }|rig:${rigRenderVersion}:${rigFrameIndex}|trk:${animTrackVersion}:${animTrackOverlays.length}`;
      const prev = lastCompositedStateRef.current;
      if (
        !forceRebuildReliefRef.current &&
        prev &&
        prev.key === currentKey &&
        prev.layers === layers &&
        prev.transformSession === transformSession &&
        prev.puppetSession === puppetSession &&
        prev.puppetRefGhost === puppetRefGhost
      ) {
        return;
      }
      if (compositeRafRef.current !== null) return;
      compositeRafRef.current = requestAnimationFrame(() => {
        compositeRafRef.current = null;
        redrawComposite();
      });
    }, [
      redrawComposite,
      docW,
      docH,
      paperVisible,
      canvasTextureScale,
      canvasTextureEnabled,
      wetPaper,
      paperUnderpaint,
      paperUnderpaintColor,
      paintVersion,
      layers,
      transformSession,
      puppetSession,
      puppetRefGhost,
      settings.canvasWetLook,
      settings.canvasWetLightX,
      settings.canvasWetLightY,
      settings.canvasWetReach,
      settings.canvasWetIntensity,
      settings.canvasWetSpecTightness,
      settings.canvasWetShadowStrength,
      settings.canvasWetHeightStrength,
      onionSkins,
      onionSkinVersion,
      isPlayingAnimation,
      rigRenderVersion,
      rigFrameIndex,
    ]);

    const getPreviewStampSprite = useCallback(
      (isErasing: boolean): HTMLCanvasElement | null => {
        const isSmudge = !isErasing && (settings.smudgeMode || settings.oilSmudge);
        const stampMode = isErasing
          ? 'eraser'
          : isSmudge
          ? settings.oilSmudge
            ? 'oilSmudge'
            : settings.wetSmudge
            ? 'wetSmudge'
            : 'classicSmudge'
          : tool === 'fanBrush'
          ? 'fanBrush'
          : tool === 'washBrush'
          ? 'washBrush'
          : tool === 'watercolorBrush'
          ? 'watercolorBrush'
          : tool === 'oilBrush'
          ? 'oilBrush'
          : settings.brushMode
          ? 'gouache'
          : 'simple';

        const dryBucket = Math.round(settings.dry / 10);
        const edgeBucket = Math.round(settings.edge / 15);
        const oilWetFlag = !settings.canvasWetLook && settings.oilWetLook ? 1 : 0;
        const wetAngBucket = Math.round(
          (settings.canvasWetLook ? settings.canvasWetAngle : settings.wetLightAngle) / 15
        );
        const bVarBucket = Math.round(settings.oilBristleColorVar / 20);
        const wetIntBucket = Math.round((settings.wetLightIntensity ?? 100) / 15);
        const oilStyle = settings.oilBristleStyle ?? 'hogFlat';
        const oilMixFlag = settings.oilSmudge && settings.oilMix ? 1 : 0;
        const toolBucket =
          stampMode === 'fanBrush' || (stampMode === 'oilSmudge' && tool === 'fanBrush')
            ? `${tool === 'fanBrush' ? 'fan-' : ''}${Math.round(settings.fanSpread / 12)}-${Math.round(settings.fanSeparation / 12)}`
            : stampMode === 'oilBrush' || stampMode === 'oilSmudge'
            ? `${oilStyle}-${oilMixFlag}`
            : stampMode === 'washBrush'
            ? `${Math.round(settings.washDilution / 12)}-${Math.round(settings.washConcentration / 12)}-${Math.round(settings.washPooling / 15)}`
            : stampMode === 'watercolorBrush'
            ? `${wetPaper ? 1 : 0}-${Math.round(settings.wcDilution / 12)}-${Math.round(settings.wcPigment / 12)}-${Math.round(settings.wcBloom / 15)}`
            : '';
        const dirtyKey =
          (stampMode === 'oilBrush' ||
            stampMode === 'fanBrush' ||
            stampMode === 'watercolorBrush' ||
            stampMode === 'gouache' ||
            stampMode === 'simple') &&
          dirtyColors &&
          dirtyColors.length >= 6
            ? `${dirtyColors.slice(0, 6).join(',')}-${dirtyColors.slice(-3).join(',')}-${dirtyColors.length}`
            : '';
        const key = `${stampMode}|${tool}|${fgColor[0]},${fgColor[1]},${fgColor[2]}|${dryBucket}|${edgeBucket}|${oilWetFlag}|${wetAngBucket}|${wetIntBucket}|${bVarBucket}|${toolBucket}|${dirtyKey}`;

        if (stampSpriteRef.current?.key === key) {
          return stampSpriteRef.current.canvas;
        }

        const size = 192;
        const c = stampSpriteRef.current?.canvas ?? document.createElement('canvas');
        if (c.width !== size) c.width = size;
        if (c.height !== size) c.height = size;
        const sctx = c.getContext('2d');
        if (!sctx) return null;
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        sctx.clearRect(0, 0, size, size);

        const cx = size * 0.5;
        const cy = size * 0.5;
        const rad = 72;
        const dryN = settings.dry / 100;
        const edgeN = settings.edge / 100;
        const bVar = settings.oilBristleColorVar / 100;
        const [r0, g0, b0] = fgColor;
        const dirtySlots =
          dirtyColors && dirtyColors.length >= 6 ? Math.floor(dirtyColors.length / 3) : 0;

        const detRand = (n: number) => {
          const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
          return x - Math.floor(x);
        };

        if (stampMode === 'eraser') {
          const grad = sctx.createRadialGradient(cx, cy, rad * 0.35, cx, cy, rad);
          grad.addColorStop(0, 'rgba(255, 118, 118, 0.78)');
          grad.addColorStop(0.7, 'rgba(255, 118, 118, 0.42)');
          grad.addColorStop(1, 'rgba(255, 118, 118, 0)');
          sctx.fillStyle = grad;
          sctx.beginPath();
          sctx.arc(cx, cy, rad, 0, Math.PI * 2);
          sctx.fill();
        } else if (stampMode === 'simple') {
          if (dirtySlots >= 2 && dirtyColors) {
            const lin = sctx.createLinearGradient(cx, cy - rad, cx, cy + rad);
            for (let s = 0; s < dirtySlots; s++) {
              const t = dirtySlots > 1 ? s / (dirtySlots - 1) : 0.5;
              const [sr, sg, sb] = sampleDirtyRibbon(dirtyColors, dirtySlots, t);
              lin.addColorStop(t, `rgba(${Math.round(sr)}, ${Math.round(sg)}, ${Math.round(sb)}, 1)`);
            }
            sctx.save();
            sctx.beginPath();
            sctx.arc(cx, cy, rad * 0.94, 0, Math.PI * 2);
            sctx.clip();
            sctx.fillStyle = lin;
            sctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
            sctx.restore();
          } else {
            const grad = sctx.createRadialGradient(cx, cy, rad * 0.55, cx, cy, rad);
            grad.addColorStop(0, `rgba(${r0}, ${g0}, ${b0}, 1)`);
            grad.addColorStop(1, `rgba(${r0}, ${g0}, ${b0}, 0)`);
            sctx.fillStyle = grad;
            sctx.beginPath();
            sctx.arc(cx, cy, rad, 0, Math.PI * 2);
            sctx.fill();
          }
        } else if (stampMode === 'oilSmudge') {
          const isMix = settings.oilMix;
          const colMain = isMix ? '52, 211, 153' : '245, 166, 35';
          const colRim = isMix ? '16, 185, 129' : '217, 119, 6';
          if (tool === 'fanBrush') {
            const tuftCount = 15;
            const spanY = rad * 1.78;
            const halfThickX = rad * 0.24;
            const spreadN = clamp(settings.fanSpread / 100, 0.05, 1);
            const sepN = clamp(settings.fanSeparation / 100, 0.05, 1);
            let accSlot = 0;
            const slots: number[] = [];
            let totalSlot = 0;
            for (let p = 0; p < tuftCount; p++) {
              const s = 0.48 + 1.05 * detRand(p + 11);
              slots.push(s);
              totalSlot += s;
            }
            for (let p = 0; p < tuftCount; p++) {
              const slotW = (slots[p] / totalSlot) * 2;
              const u = -1 + accSlot + slotW * (0.34 + 0.32 * detRand(p + 23));
              accSlot += slotW;
              const py = cy + u * spanY * 0.5;
              const bowX = -(6 + spreadN * 8) * u * u;
              const px = cx + bowX + (detRand(p + 31) - 0.5) * 6;
              const rx = halfThickX * (0.62 + detRand(p + 43) * 0.58);
              const ry = Math.max(
                1.5,
                (spanY / tuftCount) * (0.76 - sepN * 0.36 - dryN * 0.08 + detRand(p + 61) * 0.32)
              );
              const a = clamp(0.46 - Math.abs(u) * 0.12, 0.18, 0.56);
              sctx.save();
              sctx.translate(px, py);
              sctx.rotate(u * (0.18 + spreadN * 0.30));
              sctx.fillStyle = `rgba(${colMain}, ${a.toFixed(2)})`;
              sctx.beginPath();
              sctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
              sctx.fill();
              sctx.restore();
            }
          } else if (oilStyle === 'knife') {
            // Rectangular spring-steel Palette Knife blade preview matching PaintMixTraySim
            const bw = rad * 1.12;
            const bt = Math.max(8, rad * 0.34);
            const grad = sctx.createLinearGradient(cx, cy - bw, cx, cy + bw);
            grad.addColorStop(0, `rgba(${colRim}, 0.52)`);
            grad.addColorStop(0.14, `rgba(${colMain}, 0.34)`);
            grad.addColorStop(0.86, `rgba(${colMain}, 0.34)`);
            grad.addColorStop(1, `rgba(${colRim}, 0.52)`);
            sctx.fillStyle = grad;
            sctx.fillRect(cx - bt, cy - bw, bt * 2, bw * 2);
            sctx.strokeStyle = `rgba(${colMain}, 0.72)`;
            sctx.lineWidth = 2;
            sctx.strokeRect(cx - bt, cy - bw, bt * 2, bw * 2);
          } else {
            const grad = sctx.createRadialGradient(cx, cy, 6, cx, cy, rad);
            grad.addColorStop(0, `rgba(${colMain}, 0.38)`);
            grad.addColorStop(0.62, `rgba(${colRim}, 0.18)`);
            grad.addColorStop(1, `rgba(${colRim}, 0)`);
            sctx.fillStyle = grad;
            sctx.beginPath();
            sctx.arc(cx, cy, rad, 0, Math.PI * 2);
            sctx.fill();
            const ribs = 16;
            for (let k = 0; k < ribs; k++) {
              const u = (k / (ribs - 1)) * 2 - 1;
              const py = cy + u * rad * 0.84 + (detRand(k + 13) - 0.5) * 4;
              const px = cx + (detRand(k + 29) - 0.5) * 14;
              const rx = 28 + detRand(k + 43) * 24;
              const ry = 3.2 + (1 - dryN * 0.4) * 3.0;
              sctx.fillStyle = `rgba(${colMain}, ${(0.28 + detRand(k + 67) * 0.28).toFixed(2)})`;
              sctx.beginPath();
              sctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
              sctx.fill();
            }
          }
        } else if (stampMode === 'wetSmudge' || stampMode === 'classicSmudge') {
          const col = stampMode === 'wetSmudge' ? '45, 212, 191' : '230, 182, 115';
          const grad = sctx.createRadialGradient(cx, cy, 8, cx, cy, rad);
          grad.addColorStop(0, `rgba(${col}, 0.58)`);
          grad.addColorStop(0.55, `rgba(${col}, 0.28)`);
          grad.addColorStop(1, `rgba(${col}, 0)`);
          sctx.fillStyle = grad;
          sctx.beginPath();
          sctx.arc(cx, cy, rad, 0, Math.PI * 2);
          sctx.fill();
          if (stampMode === 'classicSmudge') {
            for (let k = 0; k < 12; k++) {
              const py = cy + ((k / 11) - 0.5) * rad * 1.45;
              const px = cx + (detRand(k + 3) - 0.5) * 28;
              const rx = 20 + detRand(k + 19) * 24;
              const ry = 4.4 + detRand(k + 37) * 4.4;
              sctx.fillStyle = `rgba(${col}, ${0.22 + detRand(k + 51) * 0.25})`;
              sctx.beginPath();
              sctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
              sctx.fill();
            }
          }
        } else if (stampMode === 'fanBrush') {
          // Organic clustered fan gouache clumps + feathered outer bristle tips
          const tuftCount = 15;
          const spanY = rad * 1.78;
          const halfThickX = rad * 0.25;
          const spreadN = clamp(settings.fanSpread / 100, 0.05, 1);
          const sepN = clamp(settings.fanSeparation / 100, 0.05, 1);
          const jitterAmt = bVar * 34;
          let accSlot = 0;
          const slots: number[] = [];
          let totalSlot = 0;
          for (let p = 0; p < tuftCount; p++) {
            const s = 0.48 + 1.05 * detRand(p + 11);
            slots.push(s);
            totalSlot += s;
          }
          for (let p = 0; p < tuftCount; p++) {
            const slotW = (slots[p] / totalSlot) * 2;
            const u = -1 + accSlot + slotW * (0.34 + 0.32 * detRand(p + 23));
            accSlot += slotW;
            const py = cy + u * spanY * 0.5;
            const bowX = -(6 + spreadN * 8) * u * u;
            const px = cx + bowX + (detRand(p + 31) - 0.5) * 7.5;
            const rx = halfThickX * (0.62 + detRand(p + 43) * 0.58);
            const ry = Math.max(
              1.6,
              (spanY / tuftCount) * (0.76 - sepN * 0.36 - dryN * 0.08 + detRand(p + 61) * 0.32)
            );
            let jR: number;
            let jG: number;
            let jB: number;
            if (dirtySlots >= 2 && dirtyColors) {
              const [sr, sg, sb] = sampleDirtyRibbon(dirtyColors, dirtySlots, (u + 1) * 0.5);
              jR = clamp(Math.round(sr), 0, 255);
              jG = clamp(Math.round(sg), 0, 255);
              jB = clamp(Math.round(sb), 0, 255);
            } else {
              jR = clamp(Math.round(r0 + (detRand(p + 71) - 0.5) * jitterAmt), 0, 255);
              jG = clamp(Math.round(g0 + (detRand(p + 83) - 0.5) * jitterAmt), 0, 255);
              jB = clamp(Math.round(b0 + (detRand(p + 97) - 0.5) * jitterAmt), 0, 255);
            }
            const a = dirtySlots >= 2 ? 1 : clamp(0.86 - Math.abs(u) * 0.16 - dryN * 0.16, 0.42, 0.94);
            sctx.save();
            sctx.translate(px, py);
            sctx.rotate(u * (0.18 + spreadN * 0.30));
            sctx.fillStyle = `rgba(${jR}, ${jG}, ${jB}, ${a.toFixed(2)})`;
            sctx.beginPath();
            sctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
            sctx.fill();
            sctx.restore();
          }
        } else if (stampMode === 'washBrush') {
          // Soft translucent watercolor mop wash tuned by dilution, concentration & pooling
          const dilN = clamp(settings.washDilution / 100, 0, 1);
          const concN = clamp(settings.washConcentration / 100, 0.05, 1);
          const poolN = clamp(settings.washPooling / 100, 0, 1);
          const lift = clamp((dilN * 0.36 + (1 - dryN) * 0.22) * (1 - concN * 0.45), 0, 0.52);
          const wR = Math.round(r0 + (248 - r0) * lift);
          const wG = Math.round(g0 + (247 - g0) * lift);
          const wB = Math.round(b0 + (244 - b0) * lift);
          const rimDark = clamp(0.86 - poolN * 0.16, 0.65, 0.94);
          const rimR = Math.max(0, Math.round(r0 * rimDark));
          const rimG = Math.max(0, Math.round(g0 * rimDark));
          const rimB = Math.max(0, Math.round(b0 * rimDark));
          const washAlpha = clamp((0.28 + concN * 0.46 + dryN * 0.20) * (1 - dilN * 0.42), 0.18, 0.92);
          const rimAlpha = clamp(washAlpha * (0.72 + poolN * 0.48), 0.25, 0.96);
          const grad = sctx.createRadialGradient(cx, cy, rad * 0.18, cx, cy, rad * 0.96);
          grad.addColorStop(0, `rgba(${wR}, ${wG}, ${wB}, ${(washAlpha * 0.80).toFixed(2)})`);
          grad.addColorStop(0.74, `rgba(${wR}, ${wG}, ${wB}, ${(washAlpha * 0.90).toFixed(2)})`);
          grad.addColorStop(0.90, `rgba(${rimR}, ${rimG}, ${rimB}, ${rimAlpha.toFixed(2)})`);
          grad.addColorStop(1, `rgba(${rimR}, ${rimG}, ${rimB}, 0)`);
          sctx.fillStyle = grad;
          sctx.beginPath();
          sctx.ellipse(cx, cy, rad * 0.82, rad * 0.96, 0, 0, Math.PI * 2);
          sctx.fill();
        } else if (stampMode === 'watercolorBrush') {
          const dilN = clamp(settings.wcDilution / 100, 0, 1);
          const pigN = clamp(settings.wcPigment / 100, 0.05, 1);
          const edgeDN = clamp(settings.wcEdgeDark / 100, 0, 1);
          const lift = clamp((dilN * 0.34 + (wetPaper ? 0.18 : 0.05)) * (1 - pigN * 0.40), 0, 0.56);
          const [sr, sg, sb] =
            dirtySlots >= 2 && dirtyColors ? sampleDirtyRibbon(dirtyColors, dirtySlots, 0.5) : [r0, g0, b0];
          const wR = Math.round(sr + (248 - sr) * lift);
          const wG = Math.round(sg + (247 - sg) * lift);
          const wB = Math.round(sb + (244 - sb) * lift);
          const rimDark = clamp(0.84 - edgeDN * 0.18, 0.62, 0.92);
          const rimR = Math.max(0, Math.round(sr * rimDark));
          const rimG = Math.max(0, Math.round(sg * rimDark));
          const rimB = Math.max(0, Math.round(sb * rimDark));
          const baseA = clamp((0.28 + pigN * 0.48 + dryN * 0.18) * (1 - dilN * 0.38), 0.18, 0.90);
          const rimA = clamp(baseA * (0.76 + edgeDN * 0.44), 0.25, 0.96);
          const outerScale = wetPaper ? 1.12 : 0.94;
          const grad = sctx.createRadialGradient(cx, cy, rad * 0.14, cx, cy, rad * outerScale);
          grad.addColorStop(0, `rgba(${wR}, ${wG}, ${wB}, ${(baseA * 0.72).toFixed(2)})`);
          grad.addColorStop(wetPaper ? 0.64 : 0.78, `rgba(${wR}, ${wG}, ${wB}, ${(baseA * 0.88).toFixed(2)})`);
          grad.addColorStop(wetPaper ? 0.84 : 0.92, `rgba(${rimR}, ${rimG}, ${rimB}, ${rimA.toFixed(2)})`);
          grad.addColorStop(1, `rgba(${rimR}, ${rimG}, ${rimB}, 0)`);
          sctx.fillStyle = grad;
          sctx.beginPath();
          sctx.ellipse(cx, cy, rad * (wetPaper ? 1.02 : 0.84), rad * outerScale, 0, 0, Math.PI * 2);
          sctx.fill();
        } else if (stampMode === 'oilBrush') {
          // Textured impasto bristle ribs + multi-color dirty ribbon load + optional wet specular highlight
          if (dirtySlots >= 2 && dirtyColors) {
            const coreLin = sctx.createLinearGradient(cx, cy - rad * 0.85, cx, cy + rad * 0.85);
            for (let s = 0; s < dirtySlots; s++) {
              const t = dirtySlots > 1 ? s / (dirtySlots - 1) : 0.5;
              const [sr, sg, sb] = sampleDirtyRibbon(dirtyColors, dirtySlots, t);
              coreLin.addColorStop(t, `rgba(${Math.round(sr)}, ${Math.round(sg)}, ${Math.round(sb)}, 1)`);
            }
            sctx.fillStyle = coreLin;
            sctx.beginPath();
            sctx.ellipse(cx, cy, rad * 0.54, rad * 0.84, 0, 0, Math.PI * 2);
            sctx.fill();
          }
          const ribs =
            oilStyle === 'knife'
              ? 6
              : oilStyle === 'sable'
              ? 30
              : oilStyle === 'rake'
              ? 12
              : oilStyle === 'bright'
              ? 18
              : 22;
          for (let k = 0; k < ribs; k++) {
            const u = (k / (ribs - 1)) * 2 - 1;
            if (oilStyle === 'scumble' && detRand(k + 17) < 0.34) continue;
            if (dirtySlots < 2 && oilStyle !== 'knife' && oilStyle !== 'sable' && dryN > 0.35 && detRand(k + 11) < (dryN - 0.3) * 0.45) continue;
            const py = cy + u * rad * (oilStyle === 'filbert' ? 0.78 : oilStyle === 'knife' ? 0.62 : 0.88) + (detRand(k + 23) - 0.5) * (oilStyle === 'knife' ? 1.5 : 5);
            const px = cx + (detRand(k + 37) - 0.5) * (oilStyle === 'knife' ? 6 : 16);
            const daggerScale = oilStyle === 'dagger' ? 0.52 + 0.62 * ((u + 1) * 0.5) : 1;
            const rx = (oilStyle === 'knife' ? 46 : oilStyle === 'bright' ? 30 : 36 + detRand(k + 53) * 24) * daggerScale;
            const ry =
              oilStyle === 'knife'
                ? 15
                : oilStyle === 'sable'
                ? 4.4
                : oilStyle === 'rake'
                ? 2.8 + (1 - dryN * 0.3) * 1.4
                : 5.4 + (1 - dryN * 0.45) * 3.8;
            let jR: number;
            let jG: number;
            let jB: number;
            if (dirtySlots >= 2 && dirtyColors) {
              const [sr, sg, sb] = sampleDirtyRibbon(dirtyColors, dirtySlots, k / (ribs - 1));
              jR = clamp(Math.round(sr), 0, 255);
              jG = clamp(Math.round(sg), 0, 255);
              jB = clamp(Math.round(sb), 0, 255);
            } else {
              const jitterAmt = bVar * 44;
              jR = clamp(Math.round(r0 + (detRand(k + 71) - 0.5) * jitterAmt), 0, 255);
              jG = clamp(Math.round(g0 + (detRand(k + 83) - 0.5) * jitterAmt), 0, 255);
              jB = clamp(Math.round(b0 + (detRand(k + 97) - 0.5) * jitterAmt), 0, 255);
            }
            const a =
              dirtySlots >= 2
                ? 1
                : oilStyle === 'sable'
                ? (0.68 + detRand(k + 109) * 0.24) * (1 - Math.abs(u) * 0.24)
                : oilStyle === 'knife'
                ? 0.90 + detRand(k + 109) * 0.08
                : (0.76 + detRand(k + 109) * 0.22) * (1 - Math.abs(u) * (oilStyle === 'filbert' ? 0.36 : 0.28));
            sctx.fillStyle = `rgba(${jR}, ${jG}, ${jB}, ${a.toFixed(2)})`;
            sctx.beginPath();
            sctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
            sctx.fill();
          }
          if (oilWetFlag) {
            const wetSpecAlpha = clamp(0.38 * clamp((settings.wetLightIntensity ?? 100) / 100, 0, 2), 0, 0.78);
            const lRad =
              ((settings.canvasWetLook ? settings.canvasWetAngle : settings.wetLightAngle) * Math.PI) / 180;
            const hlX = cx + Math.sin(lRad) * 18;
            const hlY = cy - Math.cos(lRad) * 18;
            const grad = sctx.createRadialGradient(hlX, hlY, 2, hlX, hlY, rad * 0.46);
            grad.addColorStop(0, `rgba(255, 255, 255, ${wetSpecAlpha.toFixed(2)})`);
            grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            sctx.fillStyle = grad;
            sctx.beginPath();
            sctx.arc(hlX, hlY, rad * 0.46, 0, Math.PI * 2);
            sctx.fill();
          }
        } else {
          // Gouache Brush Mode: soft organic bristle cluster with paper-tooth modulation & dirty ribbon load
          const tufts = 26;
          const baseFillAlpha = dirtySlots >= 2 ? 1 : clamp(1 - dryN * 0.38, 0.45, 0.94);
          if (dirtySlots >= 2 && dirtyColors) {
            const washLin = sctx.createLinearGradient(cx, cy - rad * 0.9, cx, cy + rad * 0.9);
            for (let s = 0; s < dirtySlots; s++) {
              const t = dirtySlots > 1 ? s / (dirtySlots - 1) : 0.5;
              const [sr, sg, sb] = sampleDirtyRibbon(dirtyColors, dirtySlots, t);
              washLin.addColorStop(
                t,
                `rgba(${Math.round(sr)}, ${Math.round(sg)}, ${Math.round(sb)}, ${(
                  dryN <= 0.60 ? 1 : clamp(1 - (dryN - 0.60) * 1.4, 0.35, 1)
                ).toFixed(2)})`
              );
            }
            sctx.fillStyle = washLin;
            sctx.beginPath();
            sctx.arc(cx, cy, rad * 0.90, 0, Math.PI * 2);
            sctx.fill();
          } else if (dryN < 0.45) {
            const washG = sctx.createRadialGradient(cx, cy, rad * 0.2, cx, cy, rad * 0.94);
            washG.addColorStop(0, `rgba(${r0}, ${g0}, ${b0}, ${(0.45 * (1 - dryN * 1.4)).toFixed(2)})`);
            washG.addColorStop(1, `rgba(${r0}, ${g0}, ${b0}, 0)`);
            sctx.fillStyle = washG;
            sctx.beginPath();
            sctx.arc(cx, cy, rad * 0.94, 0, Math.PI * 2);
            sctx.fill();
          }
          for (let k = 0; k < tufts; k++) {
            const u = (k / (tufts - 1)) * 2 - 1;
            const skipThresh = dirtySlots >= 2 ? dryN * 0.22 : dryN * 0.55;
            if (detRand(k + 211) < skipThresh * (0.45 + 0.55 * Math.abs(u))) continue;
            const py = cy + u * rad * 0.84 + (detRand(k + 13) - 0.5) * 8;
            const px = cx + (detRand(k + 29) - 0.5) * 28;
            const rx = 24 + detRand(k + 43) * 28;
            const ry = 5.4 + detRand(k + 67) * 6.2 * (1 - dryN * 0.35);
            let jR: number;
            let jG: number;
            let jB: number;
            if (dirtySlots >= 2 && dirtyColors) {
              const [sr, sg, sb] = sampleDirtyRibbon(dirtyColors, dirtySlots, (u + 1) * 0.5);
              jR = clamp(Math.round(sr), 0, 255);
              jG = clamp(Math.round(sg), 0, 255);
              jB = clamp(Math.round(sb), 0, 255);
            } else {
              const jitterAmt = bVar * 32;
              jR = clamp(Math.round(r0 + (detRand(k + 79) - 0.5) * jitterAmt), 0, 255);
              jG = clamp(Math.round(g0 + (detRand(k + 91) - 0.5) * jitterAmt), 0, 255);
              jB = clamp(Math.round(b0 + (detRand(k + 103) - 0.5) * jitterAmt), 0, 255);
            }
            const tuftA = dirtySlots >= 2 ? 1 : baseFillAlpha * (0.65 + 0.35 * detRand(k + 131));
            sctx.fillStyle = `rgba(${jR}, ${jG}, ${jB}, ${tuftA.toFixed(2)})`;
            sctx.beginPath();
            sctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
            sctx.fill();
          }
          if (oilWetFlag) {
            const wetSpecAlpha = clamp(0.30 * clamp((settings.wetLightIntensity ?? 100) / 100, 0, 2), 0, 0.68);
            const canvasSpotDeg = clamp(
              Math.round(
                (Math.atan2(
                  (settings.canvasWetLightX ?? 24) - 50,
                  50 - (settings.canvasWetLightY ?? 24)
                ) *
                  180) /
                  Math.PI
              ),
              -90,
              90
            );
            const lRad =
              ((settings.canvasWetLook ? canvasSpotDeg : settings.wetLightAngle) * Math.PI) / 180;
            const hlX = cx + Math.sin(lRad) * 16;
            const hlY = cy - Math.cos(lRad) * 16;
            const grad = sctx.createRadialGradient(hlX, hlY, 2, hlX, hlY, rad * 0.42);
            grad.addColorStop(0, `rgba(255, 255, 255, ${wetSpecAlpha.toFixed(2)})`);
            grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            sctx.fillStyle = grad;
            sctx.beginPath();
            sctx.arc(hlX, hlY, rad * 0.42, 0, Math.PI * 2);
            sctx.fill();
          }
        }

        stampSpriteRef.current = { key, canvas: c };
        return c;
      },
      [
        tool,
        fgColor,
        dirtyColors,
        settings.smudgeMode,
        settings.oilSmudge,
        settings.oilMix,
        settings.wetSmudge,
        settings.brushMode,
        settings.dry,
        settings.edge,
        settings.canvasWetLook,
        settings.canvasWetLightX,
        settings.canvasWetLightY,
        settings.wetLightAngle,
        settings.wetLightIntensity,
        settings.oilWetLook,
        settings.oilBristleColorVar,
        settings.oilBristleStyle,
        settings.fanSpread,
        settings.fanSeparation,
        settings.washDilution,
        settings.washConcentration,
        settings.washPooling,
        settings.wcDilution,
        settings.wcPigment,
        settings.wcBloom,
        settings.wcEdgeDark,
        wetPaper,
      ]
    );

    const drawLiveStrokeSegmentDabs = useCallback(
      (
        ctx: CanvasRenderingContext2D,
        pts: StrokePoint[],
        startIdx: number,
        isErasing: boolean
      ) => {
        if (pts.length === 0 || startIdx >= pts.length) return;
        const sprite = getPreviewStampSprite(isErasing);
        if (!sprite) return;

        const baseD = computeBaseBrushDiameter(docW, settings.brush);
        const smudgeActive = !isErasing && (settings.smudgeMode || settings.oilSmudge);
        const isFan = tool === 'fanBrush' && !isErasing && (!smudgeActive || settings.oilSmudge);
        const isWash = tool === 'washBrush' && !isErasing && !smudgeActive;
        const isWatercolor = tool === 'watercolorBrush' && !isErasing && !smudgeActive;
        const fanSpreadN = clamp(settings.fanSpread / 100, 0.05, 1);
        const baseR = isFan
          ? Math.max(12, baseD * (0.64 + fanSpreadN * 0.46))
          : isWash
          ? Math.max(6, baseD * 0.62)
          : isWatercolor
          ? Math.max(6, baseD * (wetPaper ? 0.72 : 0.60))
          : Math.max(4, baseD * 0.5);
        const baseDryNorm = settings.dry / 100;
        const isOil = tool === 'oilBrush' && !isErasing && !smudgeActive;
        const isAccum =
          settings.accumulateReal &&
          !isErasing &&
          !smudgeActive &&
          (tool === 'brushTool' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush');
        const accumRefSpan = isFan ? Math.max(baseD * 3.8, 190) : Math.max(baseD * 4.5, 220);
        const fallbackPhi = isFan
          ? ((settings.angle - 35) * Math.PI) / 180
          : (settings.angle * Math.PI) / 180;
        const spriteSize = sprite.width || 192;
        const spriteScaleBase = 1 / 72; // sprite radius is 72px inside 192x192 canvas
        const spacingMul = clamp(settings.spacing / 100, 0.35, 2.2);
        const pSizeAmt = clamp(settings.pressureSize / 100, 0, 1);
        const curveAmt = clamp((settings.pressureSizeCurve ?? 68) / 100, 0, 1);
        const fanGamma = 1.0 + curveAmt * 2.15;
        const minFanScale = pSizeAmt <= 0.001 ? 1 : Math.max(0.04, Math.pow(1 - pSizeAmt, 2.1));
        const stiffN = clamp((settings.fanStiffness ?? 55) / 100, 0.05, 1);
        const cantBiasRad = -0.59 * (0.65 + 0.35 * stiffN);

        const strokeHasPressure = pointsHaveRealPressure(pts);
        const hasDirtyLive =
          !isErasing && !smudgeActive && Boolean(dirtyColors && dirtyColors.length >= 6);
        const stampOne = (px: number, py: number, pressure: number, ang: number, arcLen: number) => {
          const pNorm = clamp(Number.isFinite(pressure) ? pressure : 0.75, 0.004, 1);
          const { radius: rawR, alpha: pAlpha, dry: pDry } = computeStrokePressureMetrics(
            pNorm,
            baseR,
            settings.pressureSize,
            isFan ? settings.pressureOpacity * 0.75 : settings.pressureOpacity,
            settings.pressureDry,
            baseDryNorm,
            settings.pressureSizeCurve,
            strokeHasPressure
          );
          const r = isFan ? baseR : rawR;
          let accumMul = 1;
          if (isAccum) {
            const progEst = clamp(arcLen / accumRefSpan, 0, 1);
            const startFade = isFan ? 0.14 : 0.22;
            const fade = progEst <= startFade ? 0 : clamp((progEst - startFade) / (0.95 - startFade), 0, 1);
            accumMul = 1 - fade * (isFan ? 0.80 : isWash ? 0.62 : 0.70);
          }
          const alpha =
            clamp(pAlpha, 0.12, 1) * (settings.opacity / 100) * accumMul;
          const washWeight = clamp(
            (0.28 + (settings.washConcentration / 100) * 0.44 + baseDryNorm * 0.24) *
              (1 - (settings.washDilution / 100) * 0.45),
            0.16,
            0.94
          );
          const wcWeight = hasDirtyLive
            ? 0.94
            : clamp(
                (0.28 + (settings.wcPigment / 100) * 0.44 + baseDryNorm * 0.22) *
                  (1 - (settings.wcDilution / 100) * 0.42),
                0.16,
                0.94
              );
          const modeWeight =
            smudgeActive
              ? 0.58
              : hasDirtyLive && (isOil || isFan || tool === 'brushTool')
              ? 1
              : isOil
              ? 0.98
              : isFan
              ? 0.94
              : isWash
              ? washWeight
              : isWatercolor
              ? wcWeight
              : 0.98;
          ctx.globalAlpha = clamp(alpha * modeWeight, 0.08, 1);

          const drawSize = spriteSize * (r * spriteScaleBase);
          const half = drawSize * 0.5;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(ang);
          if (isFan) {
            const pNonLin = Math.pow(pNorm, fanGamma);
            const pCurve = clamp(minFanScale + (1 - minFanScale) * pNonLin, minFanScale, 1);
            const maxSpreadSpan = 0.78 + fanSpreadN * 0.28;
            const fanSpreadScale = clamp(
              minFanScale + (maxSpreadSpan - minFanScale) * pCurve,
              minFanScale,
              1.08
            );
            const fanThickScale = clamp(minFanScale * 1.2 + (1 - minFanScale * 1.2) * pCurve, minFanScale, 1);
            ctx.scale(fanThickScale, fanSpreadScale);
          }
          ctx.drawImage(sprite, -half, -half, drawSize, drawSize);
          ctx.restore();
        };

        const baseStepPx = isFan
          ? Math.max(1.4, baseR * 0.24 * 0.36 * spacingMul)
          : isWash || isWatercolor
          ? Math.max(1.6, Math.min(5.0, baseR * 0.14))
          : Math.max(1.2, Math.min(4.2, baseR * 0.12));
        let baseStrokeAng = isFan && settings.auto ? fallbackPhi + cantBiasRad : fallbackPhi;
        let unwrappedTwists: Float32Array | null = null;
        if (isFan) {
          unwrappedTwists = new Float32Array(pts.length);
          for (let i = 0; i < pts.length; i++) {
            const rawTw = Number.isFinite(pts[i].twist) ? (pts[i].twist as number) : 0;
            unwrappedTwists[i] = i === 0 ? rawTw : unwrapAngleDeg(unwrappedTwists[i - 1], rawTw);
          }
        }

        if (startIdx === 0) {
          liveStrokeLenRef.current = 0;
          if (pts.length > 1 && settings.auto) {
            const dx0 = pts[1].x - pts[0].x;
            const dy0 = pts[1].y - pts[0].y;
            if (dx0 * dx0 + dy0 * dy0 > 0.01) {
              baseStrokeAng = Math.atan2(dy0, dx0) + (isFan ? cantBiasRad : 0);
            }
          }
          const rot0 = isFan
            ? computeFanBarrelOffsetRad(
                unwrappedTwists ? unwrappedTwists[0] : 0,
                pts[0].tiltX,
                pts[0].tiltY,
                settings
              )
            : 0;
          stampOne(pts[0].x, pts[0].y, pts[0].pressure, baseStrokeAng + rot0, 0);
        }

        const loopStart = Math.max(1, startIdx);
        for (let i = loopStart; i < pts.length; i++) {
          const a = pts[i - 1];
          const b = pts[i];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          if (settings.auto && dist > 0.05) {
            baseStrokeAng = Math.atan2(dy, dx) + (isFan ? cantBiasRad : 0);
          }
          const rA = computeStrokePressureMetrics(
            a.pressure,
            baseR,
            settings.pressureSize,
            isFan ? settings.pressureOpacity * 0.75 : settings.pressureOpacity,
            settings.pressureDry,
            baseDryNorm,
            settings.pressureSizeCurve,
            strokeHasPressure
          ).radius;
          const rB = computeStrokePressureMetrics(
            b.pressure,
            baseR,
            settings.pressureSize,
            isFan ? settings.pressureOpacity * 0.75 : settings.pressureOpacity,
            settings.pressureDry,
            baseDryNorm,
            settings.pressureSizeCurve,
            strokeHasPressure
          ).radius;
          const stepPx = Math.max(0.75, Math.min(baseStepPx, Math.min(rA, rB) * 0.28));
          const steps = Math.max(1, Math.ceil(dist / stepPx));
          const twA = unwrappedTwists ? unwrappedTwists[i - 1] : 0;
          const twB = unwrappedTwists ? unwrappedTwists[i] : 0;
          const txA = a.tiltX ?? 0;
          const txB = b.tiltX ?? 0;
          const tyA = a.tiltY ?? 0;
          const tyB = b.tiltY ?? 0;
          for (let s = 1; s <= steps; s++) {
            const t = s / steps;
            const arc = liveStrokeLenRef.current + dist * t;
            const rot = isFan
              ? computeFanBarrelOffsetRad(
                  twA + (twB - twA) * t,
                  txA + (txB - txA) * t,
                  tyA + (tyB - tyA) * t,
                  settings
                )
              : 0;
            stampOne(
              a.x + dx * t,
              a.y + dy * t,
              a.pressure + (b.pressure - a.pressure) * t,
              baseStrokeAng + rot,
              arc
            );
          }
          liveStrokeLenRef.current += dist;
        }
      },
      [
        docW,
        tool,
        settings.brush,
        settings.dry,
        settings.spacing,
        settings.auto,
        settings.smudgeMode,
        settings.oilSmudge,
        settings.accumulateReal,
        settings.angle,
        settings.pressureSize,
        settings.pressureSizeCurve,
        settings.pressureOpacity,
        settings.pressureDry,
        settings.opacity,
        settings.fanSpread,
        settings.fanStiffness,
        settings.fanBarrelRotation,
        settings.fanTiltRotation,
        settings.fanTipAngle,
        settings.washDilution,
        settings.washConcentration,
        settings.wcDilution,
        settings.wcPigment,
        wetPaper,
        getPreviewStampSprite,
      ]
    );

    const redrawOverlay = useCallback(() => {
      const ov = overlayCanvasRef.current;
      if (!ov) return;
      if (ov.width !== docW) {
        ov.width = docW;
        overlayDirtyRectRef.current = null;
      }
      if (ov.height !== docH) {
        ov.height = docH;
        overlayDirtyRectRef.current = null;
      }
      const ctx = ov.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'low';

      const hasLiveLasso = lassoPointsRef.current.length > 0;
      const hasLiveMarquee = Boolean(marqueeStartRef.current && marqueeCurrRef.current);
      const canDirtyClear =
        !hasPendingOverlayRef.current &&
        !selection &&
        strokePointsRef.current.length === 0 &&
        (hasLiveLasso || hasLiveMarquee);

      if (canDirtyClear) {
        let minX = Infinity,
          minY = Infinity,
          maxX = -Infinity,
          maxY = -Infinity;
        if (hasLiveLasso) {
          const pts = lassoPointsRef.current;
          for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
          }
        }
        if (hasLiveMarquee && marqueeStartRef.current && marqueeCurrRef.current) {
          const a = marqueeStartRef.current;
          const b = marqueeCurrRef.current;
          minX = Math.min(minX, a.x, b.x);
          minY = Math.min(minY, a.y, b.y);
          maxX = Math.max(maxX, a.x, b.x);
          maxY = Math.max(maxY, a.y, b.y);
        }
        const pad = Math.ceil(Math.max(12, 14 / vpRef.current.scale));
        const nx0 = clamp(Math.floor(minX - pad), 0, docW);
        const ny0 = clamp(Math.floor(minY - pad), 0, docH);
        const nx1 = clamp(Math.ceil(maxX + pad), nx0, docW);
        const ny1 = clamp(Math.ceil(maxY + pad), ny0, docH);
        const nextRect = { x: nx0, y: ny0, w: nx1 - nx0, h: ny1 - ny0 };

        const prev = overlayDirtyRectRef.current;
        if (prev) {
          const ux0 = Math.min(prev.x, nextRect.x);
          const uy0 = Math.min(prev.y, nextRect.y);
          const ux1 = Math.max(prev.x + prev.w, nextRect.x + nextRect.w);
          const uy1 = Math.max(prev.y + prev.h, nextRect.y + nextRect.h);
          ctx.clearRect(ux0, uy0, ux1 - ux0, uy1 - uy0);
        } else {
          ctx.clearRect(0, 0, docW, docH);
        }
        overlayDirtyRectRef.current = nextRect;
      } else {
        ctx.clearRect(0, 0, docW, docH);
        overlayDirtyRectRef.current = null;
      }

      // Keep uncommitted finished strokes/fills visible until async worker updates displayCanvas
      if (hasPendingOverlayRef.current && pendingCanvasRef.current) {
        const pCan = pendingCanvasRef.current;
        if (pCan.width === docW && pCan.height === docH) {
          ctx.drawImage(pCan, 0, 0);
        }
      }

      // Draw active committed selection when instant fill is off
      if (selection && lassoPointsRef.current.length === 0 && !marqueeStartRef.current) {
        const isSmudgeSel =
          selection.mode === 'smudge' ||
          ((settings.smudgeMode || settings.oilSmudge) && !settings.eraserMode);
        const isEraseSel = settings.eraserMode && selection.mode !== 'smudge';
        const isOilSmudgeSel = isSmudgeSel && settings.oilSmudge;
        const isWetBloom = isSmudgeSel && !isOilSmudgeSel && settings.wetSmudge;
        const isWashSel = !isEraseSel && !isSmudgeSel && !settings.proMode && settings.washMode;
        ctx.save();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.2, 1.5 / vpRef.current.scale);
        ctx.setLineDash([6 / vpRef.current.scale, 4 / vpRef.current.scale]);
        ctx.beginPath();
        if (selection.type === 'lasso' && selection.points.length > 1) {
          selection.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.closePath();
        } else if (selection.type === 'rect') {
          ctx.rect(selection.x, selection.y, selection.w, selection.h);
        } else if (selection.type === 'ellipse') {
          ctx.ellipse(
            selection.x + selection.w / 2,
            selection.y + selection.h / 2,
            selection.w / 2,
            selection.h / 2,
            0,
            0,
            Math.PI * 2
          );
        }
        ctx.stroke();
        ctx.strokeStyle = isEraseSel
          ? '#ff6b6b'
          : isOilSmudgeSel
          ? '#f59e0b'
          : isWetBloom
          ? '#2dd4bf'
          : isSmudgeSel
          ? '#e6b673'
          : settings.proMode
          ? '#f59e0b'
          : isWashSel
          ? '#38bdf8'
          : '#4584f3';
        ctx.lineDashOffset = 5 / vpRef.current.scale;
        ctx.stroke();
        ctx.restore();
      }

      // Live lasso drawing (coral-red Eraser, rich gold Oil Smudge, teal Wet Smudge, amber Classic Smudge, warm gold Pro Mode, sky cyan Wash Lasso, blue Standard)
      if (lassoPointsRef.current.length > 1) {
        const pts = lassoPointsRef.current;
        const isSmudge =
          tool === 'smudgeLasso' ||
          ((settings.smudgeMode || settings.oilSmudge) && !settings.eraserMode);
        const isErase = settings.eraserMode && tool !== 'smudgeLasso';
        const isOilSmudge = isSmudge && settings.oilSmudge;
        const isWetBloom = isSmudge && !isOilSmudge && settings.wetSmudge;
        const isPro = !isErase && !isSmudge && settings.proMode;
        const isWash = !isErase && !isSmudge && !isPro && settings.washMode;
        ctx.save();
        ctx.fillStyle = isErase
          ? 'rgba(255, 107, 107, 0.14)'
          : isOilSmudge
          ? 'rgba(245, 158, 11, 0.16)'
          : isWetBloom
          ? 'rgba(45, 212, 191, 0.14)'
          : isSmudge
          ? 'rgba(230, 182, 115, 0.14)'
          : isPro
          ? 'rgba(245, 158, 11, 0.12)'
          : isWash
          ? 'rgba(56, 189, 248, 0.14)'
          : 'rgba(69, 132, 243, 0.10)';
        ctx.strokeStyle = isErase
          ? '#ff6b6b'
          : isOilSmudge
          ? '#f59e0b'
          : isWetBloom
          ? '#2dd4bf'
          : isSmudge
          ? '#e6b673'
          : isPro
          ? '#f59e0b'
          : isWash
          ? '#38bdf8'
          : '#4584f3';
        ctx.lineWidth = Math.max(1.5, 2 / vpRef.current.scale);
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let idx = 1; idx < pts.length; idx++) {
          ctx.lineTo(pts[idx].x, pts[idx].y);
        }
        ctx.stroke();
        ctx.setLineDash([5 / vpRef.current.scale, 4 / vpRef.current.scale]);
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.restore();
      }

      // Live marquee drawing
      if (marqueeStartRef.current && marqueeCurrRef.current) {
        const a = marqueeStartRef.current;
        const b = marqueeCurrRef.current;
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const w = Math.abs(b.x - a.x);
        const h = Math.abs(b.y - a.y);
        const isErase = settings.eraserMode;
        const isSmudge = !isErase && (settings.smudgeMode || settings.oilSmudge);
        const isOilSmudge = isSmudge && settings.oilSmudge;
        const isWetBloom = isSmudge && !isOilSmudge && settings.wetSmudge;
        const isPro = !isErase && !isSmudge && settings.proMode;
        const isWash = !isErase && !isSmudge && !isPro && settings.washMode;
        ctx.save();
        if (isErase) {
          ctx.fillStyle = 'rgba(255, 107, 107, 0.12)';
        } else if (isOilSmudge) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.15)';
        } else if (isWetBloom) {
          ctx.fillStyle = 'rgba(45, 212, 191, 0.12)';
        } else if (isSmudge) {
          ctx.fillStyle = 'rgba(230, 182, 115, 0.12)';
        } else if (isPro) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.10)';
        } else if (isWash) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
        }
        ctx.strokeStyle = isErase
          ? '#ff6b6b'
          : isOilSmudge
          ? '#f59e0b'
          : isWetBloom
          ? '#2dd4bf'
          : isSmudge
          ? '#e6b673'
          : isPro
          ? '#f59e0b'
          : isWash
          ? '#38bdf8'
          : '#4584f3';
        ctx.lineWidth = Math.max(1.5, 2 / vpRef.current.scale);
        ctx.beginPath();
        if (tool === 'ellipseMarquee') {
          ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        } else {
          ctx.rect(x, y, w, h);
        }
        if (isSmudge || isErase || isPro || isWash) ctx.fill();
        ctx.stroke();
        ctx.setLineDash([5 / vpRef.current.scale, 4 / vpRef.current.scale]);
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.restore();
      }

      // Live real-time textured brush/oil/fan/smudge stroke preview
      if (strokePointsRef.current.length > 0) {
        const pts = strokePointsRef.current;
        ctx.save();
        drawLiveStrokeSegmentDabs(ctx, pts, 0, isErasingRef.current);
        ctx.restore();
        lastDrawnStrokeIdxRef.current = pts.length;
      } else {
        lastDrawnStrokeIdxRef.current = 0;
        liveStrokeLenRef.current = 0;
      }

      // Live photorealistic masking tape draft preview
      if (tapeDraftRef.current && tapeDraftRef.current.points.length > 0) {
        const td = tapeDraftRef.current;
        drawLiveTapePreview(ctx, td.mode, td.points, td.width, td.seed);
      }

      // Note: Live tip visualizer is rendered via GPU-composited floating SVG (tipReticleWrapRef)
      // so it stays visible during hover, active painting, and lift-off on iPad without redrawing strokes.
    }, [docW, docH, selection, tool, settings, transformSession, drawLiveStrokeSegmentDabs]);

    const getTipVisualizerMode = useCallback((): 'pro' | 'oilPro' | 'classicFan' | null => {
      if (settings.showTipVisualizer === false || settings.eraserMode || transformSession) return null;
      const isBrushTool =
        tool === 'brushTool' ||
        tool === 'oilBrush' ||
        tool === 'fanBrush' ||
        tool === 'washBrush' ||
        tool === 'watercolorBrush';
      if (
        settings.proBrush &&
        !settings.proMode &&
        !settings.smudgeMode &&
        !settings.oilSmudge &&
        !settings.pureNoise &&
        !settings.hatchingCharcoal &&
        isBrushTool
      ) {
        return 'pro';
      }
      if (
        settings.oilPro &&
        !settings.proMode &&
        !settings.smudgeMode &&
        !settings.oilSmudge &&
        !settings.pureNoise &&
        !settings.hatchingCharcoal &&
        isBrushTool
      ) {
        return 'oilPro';
      }
      if (tool === 'fanBrush' && (!settings.smudgeMode || settings.oilSmudge)) {
        return 'classicFan';
      }
      return null;
    }, [settings, tool, transformSession]);

    const syncTipReticle = useCallback(() => {
      const wrap = tipReticleWrapRef.current;
      const svg = tipReticleSvgRef.current;
      if (!wrap || !svg) return;
      const mode = getTipVisualizerMode();
      const hc = hoverCursorRef.current;
      if (!mode || !hc) {
        wrap.style.opacity = '0';
        return;
      }

      const vpNow = vpRef.current;
      const sx = vpNow.tx + hc.x * vpNow.scale;
      const sy = vpNow.ty + hc.y * vpNow.scale;
      const baseD = computeBaseBrushDiameter(docW, settings.brush);
      const baseR = clamp(baseD * 0.5, 1.2, 220) * vpNow.scale;

      let deg = 0;
      let shapeHtml = '';
      let pad = 24;

      if (mode === 'pro') {
        const tip = settings.proBrushTip;
        const isProFan = tip === 'fanBarrel';
        const isProFlat = tip === 'smallFlat';
        const flatness = clamp((Math.PI * 0.5 - hc.altitudeAngle - 0.14) / (Math.PI * 0.36), 0, 1);
        const tiltMul = 1 + flatness * (isProFan ? 0.48 : isProFlat ? 0.34 : 0.45);
        const hasTwist = settings.proBrushBarrelRoll && Math.abs(hc.twist || 0) > 0.01;
        const hasTilt = settings.proBrushTiltFollow && (Math.hypot(hc.tiltX || 0, hc.tiltY || 0) > 6 || flatness > 0.05);
        const liveDeg = hasTwist
          ? hc.twist
          : hasTilt
          ? ((flatness > 0.05 ? hc.azimuthAngle : Math.atan2(hc.tiltY, hc.tiltX)) * 180) / Math.PI
          : 0;
        deg = liveDeg + (settings.proBrushTipAngle || 0);

        if (isProFan) {
          const halfW = Math.max(4, baseR * 1.55 * tiltMul);
          const bow = halfW * 0.34;
          pad = Math.ceil(halfW + 14);
          const pts: string[] = [];
          for (let k = 0; k <= 16; k++) {
            const u = (k / 16) * 2 - 1;
            const px = u * halfW;
            const py = (1 - Math.cos(u * 0.72)) * bow * 2.1 - bow * 0.4;
            pts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
          }
          const poly = pts.join(' ');
          const leadY = (-halfW * 0.14 - 2.6).toFixed(1);
          shapeHtml = `<polyline points="${poly}" fill="none" stroke="rgba(12,16,22,0.18)" stroke-width="2.2" stroke-linecap="round"/><polyline points="${poly}" fill="none" stroke="rgba(125,211,252,0.52)" stroke-width="1.2" stroke-linecap="round"/><circle cx="0" cy="${leadY}" r="1.9" fill="rgba(251,191,36,0.56)"/>`;
        } else if (isProFlat) {
          const halfW = Math.max(3, baseR * 0.88 * tiltMul);
          const halfH = Math.max(2, halfW * 0.26);
          pad = Math.ceil(Math.hypot(halfW, halfH) + 14);
          const leadY = (-halfH - 2.8).toFixed(1);
          shapeHtml = `<rect x="${(-halfW).toFixed(1)}" y="${(-halfH).toFixed(1)}" width="${(halfW * 2).toFixed(1)}" height="${(halfH * 2).toFixed(1)}" rx="1.5" fill="none" stroke="rgba(12,16,22,0.18)" stroke-width="2.2"/><rect x="${(-halfW).toFixed(1)}" y="${(-halfH).toFixed(1)}" width="${(halfW * 2).toFixed(1)}" height="${(halfH * 2).toFixed(1)}" rx="1.5" fill="none" stroke="rgba(125,211,252,0.50)" stroke-width="1.2"/><circle cx="0" cy="${leadY}" r="1.8" fill="rgba(251,191,36,0.55)"/>`;
        } else {
          const thinR = Math.max(2.2, baseR * 0.26 * tiltMul);
          pad = Math.ceil(thinR + 12);
          shapeHtml = `<circle cx="0" cy="0" r="${thinR.toFixed(1)}" fill="none" stroke="rgba(12,16,22,0.18)" stroke-width="2.2"/><circle cx="0" cy="0" r="${thinR.toFixed(1)}" fill="none" stroke="rgba(186,230,253,0.52)" stroke-width="1.2"/>`;
        }
      } else if (mode === 'oilPro') {
        const style = settings.oilProStyle;
        const widthMul =
          style === 'hogBlock'
            ? 1.08
            : style === 'impastoLoad'
            ? 1.04
            : style === 'filbertBlend'
            ? 0.98
            : style === 'splitRake'
            ? 1.12
            : style === 'softGlaze'
            ? 0.86
            : 1.02;
        const halfW = Math.max(3, baseR * widthMul);
        const halfH = Math.max(2, halfW * (style === 'filbertBlend' ? 0.42 : 0.28));
        pad = Math.ceil(Math.hypot(halfW, halfH) + 12);
        deg = (hc.twist || 0) + (settings.angle || 0);
        if (style === 'filbertBlend' || style === 'softGlaze') {
          shapeHtml = `<ellipse cx="0" cy="0" rx="${halfW.toFixed(1)}" ry="${halfH.toFixed(1)}" fill="none" stroke="rgba(16,14,10,0.18)" stroke-width="2.2"/><ellipse cx="0" cy="0" rx="${halfW.toFixed(1)}" ry="${halfH.toFixed(1)}" fill="none" stroke="rgba(251,191,36,0.46)" stroke-width="1.2"/>`;
        } else {
          shapeHtml = `<rect x="${(-halfW).toFixed(1)}" y="${(-halfH).toFixed(1)}" width="${(halfW * 2).toFixed(1)}" height="${(halfH * 2).toFixed(1)}" fill="none" stroke="rgba(16,14,10,0.18)" stroke-width="2.2"/><rect x="${(-halfW).toFixed(1)}" y="${(-halfH).toFixed(1)}" width="${(halfW * 2).toFixed(1)}" height="${(halfH * 2).toFixed(1)}" fill="none" stroke="rgba(251,191,36,0.46)" stroke-width="1.2"/>`;
        }
      } else {
        const spreadN = clamp((settings.fanSpread ?? 65) / 100, 0.05, 1);
        const stiffN = clamp((settings.fanStiffness ?? 55) / 100, 0.05, 1);
        const fanHalfW = Math.max(12, baseD * (0.64 + spreadN * 0.46)) * vpNow.scale;
        const cantBiasRad = -0.59 * (0.65 + 0.35 * stiffN);
        const fallbackPhi = ((settings.angle - 35) * Math.PI) / 180;
        const baseAng = settings.auto ? fallbackPhi + cantBiasRad : fallbackPhi;
        const rotRad = computeFanBarrelOffsetRad(hc.twist, hc.tiltX, hc.tiltY, settings);
        deg = ((baseAng + rotRad) * 180) / Math.PI;
        const thick = Math.max(4, fanHalfW * 0.24);
        const bow = thick * (0.30 + spreadN * 0.34);
        pad = Math.ceil(fanHalfW + 14);
        const pts: string[] = [];
        for (let k = 0; k <= 16; k++) {
          const u = (k / 16) * 2 - 1;
          pts.push(`${(-bow * u * u).toFixed(1)},${(u * fanHalfW).toFixed(1)}`);
        }
        const poly = pts.join(' ');
        shapeHtml = `<polyline points="${poly}" fill="none" stroke="rgba(16,16,22,0.18)" stroke-width="2.2" stroke-linecap="round"/><polyline points="${poly}" fill="none" stroke="rgba(255,255,255,0.48)" stroke-width="1.2" stroke-linecap="round"/><circle cx="2.6" cy="0" r="1.7" fill="rgba(255,255,255,0.5)"/>`;
      }

      const size = Math.min(900, Math.max(48, pad * 2));
      const half = size * 0.5;
      wrap.style.width = `${size}px`;
      wrap.style.height = `${size}px`;
      wrap.style.opacity = hc.active ? '0.92' : '0.78';
      wrap.style.transform = `translate3d(${(sx - half).toFixed(1)}px, ${(sy - half).toFixed(1)}px, 0) rotate(${deg.toFixed(1)}deg)`;
      svg.setAttribute('viewBox', `${-half} ${-half} ${size} ${size}`);
      svg.innerHTML = shapeHtml;
    }, [docW, settings, getTipVisualizerMode]);

    syncTipReticleRef.current = syncTipReticle;

    useEffect(() => {
      syncTipReticle();
    }, [syncTipReticle, vp.scale, vp.tx, vp.ty]);

    const flushBrushPreviewSegments = useCallback(() => {
      const ov = overlayCanvasRef.current;
      const pts = strokePointsRef.current;
      if (!ov || pts.length <= lastDrawnStrokeIdxRef.current) return;
      if (ov.width !== docW || ov.height !== docH) {
        redrawOverlay();
        return;
      }
      const ctx = ov.getContext('2d');
      if (!ctx) return;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'low';

      ctx.save();
      drawLiveStrokeSegmentDabs(ctx, pts, lastDrawnStrokeIdxRef.current, isErasingRef.current);
      ctx.restore();
      lastDrawnStrokeIdxRef.current = pts.length;
    }, [docW, docH, redrawOverlay, drawLiveStrokeSegmentDabs]);

    const scheduleOverlayDraw = useCallback(
      (full: boolean) => {
        if (full) overlayFullPendingRef.current = true;
        if (overlayRafRef.current !== null) return;
        overlayRafRef.current = requestAnimationFrame(() => {
          overlayRafRef.current = null;
          if (overlayFullPendingRef.current) {
            overlayFullPendingRef.current = false;
            redrawOverlay();
          } else {
            flushBrushPreviewSegments();
          }
        });
      },
      [redrawOverlay, flushBrushPreviewSegments]
    );

    useEffect(() => {
      redrawOverlay();
    }, [redrawOverlay]);

    // Clear the pending bridge overlay right after async render commits paintVersion & finishes rendering
    useEffect(() => {
      if (!isRendering && hasPendingOverlayRef.current) {
        hasPendingOverlayRef.current = false;
        if (pendingFallbackTimerRef.current !== null) {
          window.clearTimeout(pendingFallbackTimerRef.current);
          pendingFallbackTimerRef.current = null;
        }
        if (pendingCanvasRef.current) {
          const pctx = pendingCanvasRef.current.getContext('2d');
          pctx?.clearRect(0, 0, pendingCanvasRef.current.width, pendingCanvasRef.current.height);
        }
        redrawOverlay();
      }
    }, [paintVersion, isRendering, redrawOverlay]);

    // Reset pending canvas when canvas dimensions change
    useEffect(() => {
      hasPendingOverlayRef.current = false;
      if (pendingCanvasRef.current) {
        pendingCanvasRef.current.width = docW;
        pendingCanvasRef.current.height = docH;
      }
    }, [docW, docH]);

    const applyCenterZoom = useCallback((nextScale: number) => {
      const el = containerRef.current;
      if (!el) return;
      const sOld = vpRef.current.scale;
      const sNew = clamp(nextScale, 0.15, 6);
      const cx = el.clientWidth / 2;
      const cy = el.clientHeight / 2;
      const tx = cx - ((cx - vpRef.current.tx) / sOld) * sNew;
      const ty = cy - ((cy - vpRef.current.ty) / sOld) * sNew;
      const nextVp = { scale: sNew, tx, ty };
      vpRef.current = nextVp;
      setVp(nextVp);
    }, []);

    const samplePaintRegion = useCallback(
      (ox: number, oy: number, W: number, H: number): Uint8ClampedArray | null => {
        if (W <= 0 || H <= 0) return null;

        // Fast direct read when there is only 1 visible unclipped layer at full opacity
        const visibleLayers = layers.filter((l) => l.visible);
        if (visibleLayers.length === 1 && !visibleLayers[0].clipped && visibleLayers[0].opacity >= 100) {
          const singleCanvas = layerCanvasesRef.current.get(visibleLayers[0].id);
          const sctx = singleCanvas?.getContext('2d', { willReadFrequently: true });
          if (sctx) {
            return sctx.getImageData(ox, oy, W, H).data;
          }
        }

        if (!sampleRegCanvasRef.current) {
          sampleRegCanvasRef.current = document.createElement('canvas');
        }
        const reg = sampleRegCanvasRef.current;
        if (reg.width !== W) reg.width = W;
        if (reg.height !== H) reg.height = H;
        const rctx = reg.getContext('2d', { willReadFrequently: true });
        if (!rctx) return null;
        rctx.imageSmoothingEnabled = true;
        rctx.imageSmoothingQuality = 'medium';
        rctx.clearRect(0, 0, W, H);

        let clipCtx: CanvasRenderingContext2D | null = null;

        let i = 0;
        while (i < layers.length) {
          const base = layers[i];
          let j = i + 1;
          while (j < layers.length && layers[j].clipped) {
            j++;
          }
          const hasClipChildren = j > i + 1;
          if (!base.visible) {
            i = j;
            continue;
          }

          const baseCanvas = layerCanvasesRef.current.get(base.id);
          if (!hasClipChildren) {
            if (baseCanvas) {
              rctx.save();
              rctx.globalAlpha = clamp(base.opacity / 100, 0, 1);
              rctx.drawImage(baseCanvas, ox, oy, W, H, 0, 0, W, H);
              rctx.restore();
            }
          } else {
            if (!sampleClipCanvasRef.current) {
              sampleClipCanvasRef.current = document.createElement('canvas');
            }
            const clipScratch = sampleClipCanvasRef.current;
            if (clipScratch.width !== W) clipScratch.width = W;
            if (clipScratch.height !== H) clipScratch.height = H;
            if (!clipCtx) clipCtx = clipScratch.getContext('2d');
            if (clipCtx) {
              clipCtx.clearRect(0, 0, W, H);
              if (baseCanvas) {
                clipCtx.save();
                clipCtx.globalAlpha = clamp(base.opacity / 100, 0, 1);
                clipCtx.drawImage(baseCanvas, ox, oy, W, H, 0, 0, W, H);
                clipCtx.restore();
              }
              for (let k = i + 1; k < j; k++) {
                const child = layers[k];
                if (!child.visible) continue;
                const childCanvas = layerCanvasesRef.current.get(child.id);
                if (!childCanvas) continue;
                clipCtx.save();
                clipCtx.globalCompositeOperation = 'source-atop';
                clipCtx.globalAlpha = clamp(child.opacity / 100, 0, 1);
                clipCtx.drawImage(childCanvas, ox, oy, W, H, 0, 0, W, H);
                clipCtx.restore();
              }
              rctx.drawImage(clipScratch, 0, 0);
            }
          }
          i = j;
        }

        return rctx.getImageData(0, 0, W, H).data;
      },
      [layers, layerCanvasesRef]
    );

    const clearPendingOverlay = useCallback(() => {
      if (!hasPendingOverlayRef.current && pendingFallbackTimerRef.current === null) return;
      hasPendingOverlayRef.current = false;
      if (pendingFallbackTimerRef.current !== null) {
        window.clearTimeout(pendingFallbackTimerRef.current);
        pendingFallbackTimerRef.current = null;
      }
      if (pendingCanvasRef.current) {
        const pctx = pendingCanvasRef.current.getContext('2d');
        pctx?.clearRect(0, 0, pendingCanvasRef.current.width, pendingCanvasRef.current.height);
      }
      redrawOverlay();
    }, [redrawOverlay]);

    useImperativeHandle(
      ref,
      () => ({
        redrawComposite: (nextPaintVersion?: number, dirtyRect?: CanvasDirtyRect) => {
          if (compositeRafRef.current !== null) {
            cancelAnimationFrame(compositeRafRef.current);
            compositeRafRef.current = null;
          }
          if (!dirtyRect) {
            forceRebuildReliefRef.current = true;
          }
          redrawComposite(nextPaintVersion, dirtyRect);
        },
        clearPendingOverlay,
        fitToScreen,
        setZoom: (nextScale: number) => applyCenterZoom(nextScale),
        zoomBy: (factor: number) => applyCenterZoom(vpRef.current.scale * factor),
        exportFlattenedPng: () => {
          if (compositeRafRef.current !== null) {
            cancelAnimationFrame(compositeRafRef.current);
            compositeRafRef.current = null;
          }
          const hadOnion = onionSkins.length > 0 && !isPlayingAnimation;
          if (hadOnion) skipOnionForExportRef.current = true;
          try {
            if (!reliefCacheRef.current || reliefCacheRef.current.paintVersion !== paintVersion) {
              forceRebuildReliefRef.current = true;
            }
            redrawComposite();
            return displayCanvasRef.current ? displayCanvasRef.current.toDataURL('image/png') : null;
          } finally {
            if (hadOnion) {
              skipOnionForExportRef.current = false;
              requestAnimationFrame(() => redrawComposite());
            }
          }
        },
        exportFlattenedBlob: () => {
          if (compositeRafRef.current !== null) {
            cancelAnimationFrame(compositeRafRef.current);
            compositeRafRef.current = null;
          }
          const hadOnion = onionSkins.length > 0 && !isPlayingAnimation;
          if (hadOnion) skipOnionForExportRef.current = true;
          const restore = () => {
            if (hadOnion) {
              skipOnionForExportRef.current = false;
              requestAnimationFrame(() => redrawComposite());
            }
          };
          if (!reliefCacheRef.current || reliefCacheRef.current.paintVersion !== paintVersion) {
            forceRebuildReliefRef.current = true;
          }
          redrawComposite();
          const c = displayCanvasRef.current;
          if (!c) {
            restore();
            return Promise.resolve(null);
          }
          if (typeof c.toBlob !== 'function') {
            restore();
            return Promise.resolve(null);
          }
          return new Promise<Blob | null>((resolve) => {
            try {
              c.toBlob((blob) => {
                restore();
                resolve(blob);
              }, 'image/png');
            } catch {
              restore();
              resolve(null);
            }
          });
        },
        exportFlattenedRgba: () => {
          if (compositeRafRef.current !== null) {
            cancelAnimationFrame(compositeRafRef.current);
            compositeRafRef.current = null;
          }
          const hadOnion = onionSkins.length > 0 && !isPlayingAnimation;
          if (hadOnion) skipOnionForExportRef.current = true;
          try {
            if (!reliefCacheRef.current || reliefCacheRef.current.paintVersion !== paintVersion) {
              forceRebuildReliefRef.current = true;
            }
            redrawComposite();
            const c = displayCanvasRef.current;
            if (!c) return null;
            const ctx = c.getContext('2d');
            if (!ctx) return null;
            const img = ctx.getImageData(0, 0, c.width, c.height);
            return { data: img.data, width: c.width, height: c.height };
          } finally {
            if (hadOnion) {
              skipOnionForExportRef.current = false;
              requestAnimationFrame(() => redrawComposite());
            }
          }
        },
        samplePaintRegion,
        paintPlaybackFrame: (frameCanvas: HTMLCanvasElement) => {
          if (compositeRafRef.current !== null) {
            cancelAnimationFrame(compositeRafRef.current);
            compositeRafRef.current = null;
          }
          const dc = displayCanvasRef.current;
          if (!dc) return;
          if (dc.width !== docW) dc.width = docW;
          if (dc.height !== docH) dc.height = docH;
          const dctx = dc.getContext('2d');
          if (!dctx) return;
          dctx.clearRect(0, 0, docW, docH);
          dctx.drawImage(frameCanvas, 0, 0);
        },
      }),
      [redrawComposite, clearPendingOverlay, fitToScreen, applyCenterZoom, samplePaintRegion, docW, docH, onionSkins.length, isPlayingAnimation, paintVersion]
    );

    const screenToDoc = useCallback((clientX: number, clientY: number) => {
      const rect = containerRectRef.current ?? refreshContainerRect();
      if (!rect) return { x: 0, y: 0 };
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      return {
        x: (sx - vpRef.current.tx) / vpRef.current.scale,
        y: (sy - vpRef.current.ty) / vpRef.current.scale,
      };
    }, [refreshContainerRect]);

    const hasPaintedPixelAt = useCallback(
      (docX: number, docY: number): boolean => {
        const { w: curDocW, h: curDocH } = docSizeRef.current;
        if (docX < 0 || docX >= curDocW || docY < 0 || docY >= curDocH) return false;
        const x0 = Math.max(0, Math.floor(docX) - 1);
        const y0 = Math.max(0, Math.floor(docY) - 1);
        const x1 = Math.min(curDocW - 1, Math.floor(docX) + 1);
        const y1 = Math.min(curDocH - 1, Math.floor(docY) + 1);
        const sw = x1 - x0 + 1;
        const sh = y1 - y0 + 1;
        for (let i = layers.length - 1; i >= 0; i--) {
          const l = layers[i];
          if (!l.visible) continue;
          const lc = layerCanvasesRef.current.get(l.id);
          if (!lc) continue;
          const lctx = lc.getContext('2d', { willReadFrequently: true });
          if (!lctx) continue;
          const data = lctx.getImageData(x0, y0, sw, sh).data;
          for (let a = 3; a < data.length; a += 4) {
            if (data[a] > 3) return true;
          }
        }
        return false;
      },
      [layers, layerCanvasesRef]
    );

    const sampleAtClientWithLoupe = useCallback(
      (clientX: number, clientY: number, done?: boolean, previewOnly = false) => {
        const el = containerRef.current;
        const c = displayCanvasRef.current;
        if (!el || !c) {
          if (done) setPickLoupe(null);
          return;
        }
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          if (done) setPickLoupe(null);
          return;
        }
        const { w: curDocW, h: curDocH } = docSizeRef.current;
        const docPt = screenToDoc(clientX, clientY);
        const x = clamp(Math.floor(docPt.x), 0, curDocW - 1);
        const y = clamp(Math.floor(docPt.y), 0, curDocH - 1);
        const px = ctx.getImageData(x, y, 1, 1).data;

        const isDirtyPick = Boolean(dirtyModeRef.current);
        let picked: [number, number, number] = hoverDwellPickedColorRef.current ?? fgColorRef.current;
        let pickedRibbon: number[] | null = null;
        let patchR = 24;

        if (isDirtyPick) {
          patchR = clamp(
            Math.round(computeBaseBrushDiameter(curDocW, settings.brush) * 0.65),
            14,
            54
          );
          const sx0 = clamp(x - patchR, 0, Math.max(0, curDocW - 1));
          const sy0 = clamp(y - patchR, 0, Math.max(0, curDocH - 1));
          const sx1 = clamp(x + patchR, sx0, Math.max(0, curDocW - 1));
          const sy1 = clamp(y + patchR, sy0, Math.max(0, curDocH - 1));
          const sw = Math.max(1, sx1 - sx0 + 1);
          const sh = Math.max(1, sy1 - sy0 + 1);

          const paintBuf = samplePaintRegion(sx0, sy0, sw, sh);
          let dirtyRes = paintBuf
            ? sampleDirtyRibbonFromRgba(paintBuf, sw, sh, x - sx0, y - sy0, patchR, 18)
            : null;
          if (!dirtyRes && px[3] > 0) {
            const compBuf = ctx.getImageData(sx0, sy0, sw, sh).data;
            dirtyRes = sampleDirtyRibbonFromRgba(compBuf, sw, sh, x - sx0, y - sy0, patchR, 128);
          }
          if (dirtyRes) {
            picked = dirtyRes.primary;
            pickedRibbon = dirtyRes.ribbon;
          }
        }

        if (pickedRibbon) {
          hoverDwellPickedColorRef.current = picked;
          hoverDwellDirtyRibbonRef.current = pickedRibbon;
          if (!previewOnly) {
            onPickColorRef.current(picked, done, pickedRibbon);
          }
        } else if (px[3] > 0) {
          picked = [px[0], px[1], px[2]];
          hoverDwellPickedColorRef.current = picked;
          hoverDwellDirtyRibbonRef.current = null;
          if (!previewOnly) {
            onPickColorRef.current(picked, done, null);
          }
        } else if (done) {
          picked = previewOnly ? hoverDwellPickedColorRef.current : fgColorRef.current;
          const dwellRibbon = isDirtyPick && previewOnly ? hoverDwellDirtyRibbonRef.current : null;
          onPickColorRef.current(picked, true, dwellRibbon);
        }

        if (done) {
          setPickLoupe(null);
        } else {
          const rect = el.getBoundingClientRect();
          setPickLoupe({
            x: clientX - rect.left,
            y: clientY - rect.top,
            color: picked,
            prevColor: pickPrevColorRef.current,
            cw: rect.width,
            ch: rect.height,
            isHoverPreview: previewOnly,
            dirtyRibbon: isDirtyPick ? pickedRibbon : null,
            patchDiameterPx: isDirtyPick ? patchR * 2 * vpRef.current.scale : undefined,
          });
        }
      },
      [screenToDoc, samplePaintRegion, settings.brush]
    );

    const normalizePressure = (
      ev: PointerEvent | React.PointerEvent<HTMLDivElement>,
      isInitial = false,
      fallbackPressure?: number,
      parentButtons = 0
    ): number => {
      const btnActive =
        (ev.buttons & 1) !== 0 ||
        (parentButtons & 1) !== 0 ||
        activePointerId.current !== null;

      if (ev.pointerType === 'pen') {
        if (ev.pressure > 0.001) {
          penSeenPressureRef.current = true;
          const pVal = clamp(ev.pressure, 0.004, 1);
          lastPenPressureRef.current = pVal;
          return pVal;
        }
        if (isInitial) {
          lastPenPressureRef.current = 0.46;
          return 0.46;
        }
        if (btnActive) {
          if (!penSeenPressureRef.current) {
            // Graceful fallback for desktop tablet drivers without Windows Ink sending pressure=0
            return 0.65;
          }
          // Preserve last real pressure on coalesced sub-events whose synthetic pressure or buttons is 0
          return clamp(fallbackPressure ?? lastPenPressureRef.current, 0.04, 1);
        }
        return 0.02;
      }

      // Some Wacom drivers without Windows Ink report pointerType === 'mouse' while still streaming real stylus pressure
      if (ev.pointerType !== 'touch') {
        const isFractionalMousePressure =
          ev.pressure > 0.002 &&
          ev.pressure < 0.996 &&
          Math.abs(ev.pressure - 0.5) > 0.006;
        if (
          isFractionalMousePressure ||
          (mouseSeenPressureRef.current && ev.pressure > 0.001 && ev.pressure < 0.998)
        ) {
          mouseSeenPressureRef.current = true;
          const pVal = clamp(ev.pressure, 0.004, 1);
          lastPenPressureRef.current = pVal;
          return pVal;
        }
        if (mouseSeenPressureRef.current && btnActive) {
          return clamp(fallbackPressure ?? lastPenPressureRef.current, 0.04, 1);
        }
      }

      return 1;
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      const el = containerRef.current;
      if (!el) return;
      refreshContainerRect();

      // Never allow stray palm/finger touch to interrupt an active S Pen stroke
      if (
        e.pointerType === 'touch' &&
        activePointerId.current !== null &&
        activePointerTypeRef.current === 'pen'
      ) {
        return;
      }

      // Track touch pointers for two-finger pinch/pan
      if (e.pointerType === 'touch') {
        touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touchPointsRef.current.size >= 2) {
          clearLongHoldTimer();
          if (activePointerTypeRef.current !== 'pen') {
            activePointerId.current = null;
            activePointerTypeRef.current = null;
            isLongHoldPickRef.current = false;
            isBarrelPickRef.current = false;
            setPickLoupe(null);
            strokePointsRef.current = [];
            lastDrawnStrokeIdxRef.current = 0;
            liveStrokeLenRef.current = 0;
            lassoPointsRef.current = [];
            marqueeStartRef.current = null;
            marqueeCurrRef.current = null;
            redrawOverlay();
          }

          const pts = Array.from(touchPointsRef.current.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const cx = (pts[0].x + pts[1].x) / 2;
          const cy = (pts[0].y + pts[1].y) / 2;
          pinchLastRef.current = { dist, cx, cy };
          return;
        }
      }

      // Pan via Spacebar + drag or Middle Mouse
      if (spaceDown || e.button === 1) {
        e.preventDefault();
        clearLongHoldTimer();
        panPointerId.current = e.pointerId;
        panLast.current = { x: e.clientX, y: e.clientY };
        try { el.setPointerCapture(e.pointerId); } catch {}
        return;
      }

      if (isPlayingAnimation) {
        onStopPlaybackRequest?.();
        return;
      }

      // Palm rejection: ignore finger touches when S Pen Only is enabled
      if (settings.sPenOnly && e.pointerType === 'touch') {
        return;
      }

      if (e.button !== 0 && e.button !== 2 && e.button !== 5 && e.pointerType !== 'pen') return;

      onCanvasInteract?.();
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch {}

      const pt = screenToDoc(e.clientX, e.clientY);

      // Interactive Layer Transform / Shape Cutout / Canvas Crop pointer hit-testing
      if (transformSession && onUpdateTransform) {
        if (transformSession.kind === 'shape' && !transformSession.srcCanvas) {
          onPickTransformShape?.(pt);
          return;
        }
        const hitTol = 24 / vpRef.current.scale;
        let hitHandle: TransformHandleId | null = null;

        if (transformSession.kind === 'crop') {
          const c = transformSession.crop;
          const handles: Array<[TransformHandleId, number, number]> = [
            ['tl', c.x, c.y],
            ['tr', c.x + c.w, c.y],
            ['br', c.x + c.w, c.y + c.h],
            ['bl', c.x, c.y + c.h],
            ['t', c.x + c.w * 0.5, c.y],
            ['r', c.x + c.w, c.y + c.h * 0.5],
            ['b', c.x + c.w * 0.5, c.y + c.h],
            ['l', c.x, c.y + c.h * 0.5],
          ];
          let bestDist = hitTol;
          for (const [id, hx, hy] of handles) {
            const d = Math.hypot(pt.x - hx, pt.y - hy);
            if (d <= bestDist) {
              bestDist = d;
              hitHandle = id;
            }
          }
          if (
            !hitHandle &&
            pt.x >= c.x &&
            pt.x <= c.x + c.w &&
            pt.y >= c.y &&
            pt.y <= c.y + c.h
          ) {
            hitHandle = 'move';
          }
        } else {
          const q = transformSession.quad;
          const topMid = { x: (q.tl.x + q.tr.x) * 0.5, y: (q.tl.y + q.tr.y) * 0.5 };
          const cen = quadCenter(q);
          const upDx = topMid.x - cen.x;
          const upDy = topMid.y - cen.y;
          const upLen = Math.hypot(upDx, upDy) || 1;
          const rotHandle = {
            x: topMid.x + (upDx / upLen) * (28 / vpRef.current.scale),
            y: topMid.y + (upDy / upLen) * (28 / vpRef.current.scale),
          };
          const handles: Array<[TransformHandleId, number, number]> = [
            ['tl', q.tl.x, q.tl.y],
            ['tr', q.tr.x, q.tr.y],
            ['br', q.br.x, q.br.y],
            ['bl', q.bl.x, q.bl.y],
            ['t', topMid.x, topMid.y],
            ['r', (q.tr.x + q.br.x) * 0.5, (q.tr.y + q.br.y) * 0.5],
            ['b', (q.bl.x + q.br.x) * 0.5, (q.bl.y + q.br.y) * 0.5],
            ['l', (q.tl.x + q.bl.x) * 0.5, (q.tl.y + q.bl.y) * 0.5],
          ];
          if (transformSession.layerSubMode === 'scale') {
            handles.push(['rotate', rotHandle.x, rotHandle.y]);
          }
          let bestDist = hitTol;
          for (const [id, hx, hy] of handles) {
            const d = Math.hypot(pt.x - hx, pt.y - hy);
            if (d <= bestDist) {
              bestDist = d;
              hitHandle = id;
            }
          }
          if (!hitHandle && pointInQuad(pt, q)) {
            hitHandle = 'move';
          }
          if (!hitHandle) {
            hitHandle = 'move';
          }
        }

        if (hitHandle) {
          transformDragRef.current = {
            pointerId: e.pointerId,
            handle: hitHandle,
            startDoc: pt,
            origQuad: {
              tl: { ...transformSession.quad.tl },
              tr: { ...transformSession.quad.tr },
              br: { ...transformSession.quad.br },
              bl: { ...transformSession.quad.bl },
            },
            origCrop: { ...transformSession.crop },
          };
        }
        return;
      }

      penSeenPressureRef.current = false;
      mouseSeenPressureRef.current = false;
      initialSyntheticPressureRef.current = e.pointerType === 'pen' && e.pressure <= 0.001;
      lastPenPressureRef.current = 0.46;
      const downAngles = extractStylusAngles(e.nativeEvent as PointerEvent & { altitudeAngle?: number; azimuthAngle?: number });
      const p = normalizePressure(e, true, undefined, e.buttons);
      onPointerTelemetry({
        pointerType: e.pointerType,
        pressure: p,
        tiltX: downAngles.tiltX,
        tiltY: downAngles.tiltY,
        twist: downAngles.twist,
        altitudeAngle: downAngles.altitudeAngle,
        azimuthAngle: downAngles.azimuthAngle,
        active: true,
      });

      const hitTestPen = (pt: Point2D) => {
        const curPen = penPathRef.current;
        if (!curPen || curPen.anchors.length === 0) return null;
        const hitTol = 14 / vpRef.current.scale;
        const anchors = curPen.anchors;
        const selIdx = penSelectedIdxRef.current;

        // 1. Check handles (selected anchor first, then any visible handles)
        const order: number[] = [];
        if (selIdx !== null && selIdx >= 0 && selIdx < anchors.length) order.push(selIdx);
        for (let i = anchors.length - 1; i >= 0; i--) {
          if (i !== selIdx) order.push(i);
        }
        for (const i of order) {
          const a = anchors[i];
          if (anchorHasOutHandle(a) && Math.hypot(pt.x - a.outX, pt.y - a.outY) <= hitTol) {
            return { kind: 'outHandle' as const, idx: i };
          }
          if (anchorHasInHandle(a) && Math.hypot(pt.x - a.inX, pt.y - a.inY) <= hitTol) {
            return { kind: 'inHandle' as const, idx: i };
          }
        }

        // 2. Check anchor points
        let bestAnchorIdx = -1;
        let bestAnchorDist = hitTol;
        for (let i = 0; i < anchors.length; i++) {
          const d = Math.hypot(pt.x - anchors[i].x, pt.y - anchors[i].y);
          if (d <= bestAnchorDist) {
            bestAnchorDist = d;
            bestAnchorIdx = i;
          }
        }
        if (bestAnchorIdx >= 0) {
          return { kind: 'anchor' as const, idx: bestAnchorIdx };
        }

        // 3. Check path segment for inserting a point
        const segHit = findClosestPenSegment(curPen, pt, 10 / vpRef.current.scale);
        if (segHit) {
          return { kind: 'segment' as const, segHit };
        }
        return null;
      };

      const isPen = e.pointerType === 'pen';
      // Wacom eraser tip sends button 5 / buttons & 32 when flipped; S Pen barrel sends buttons & 32; Wacom lower switch sends button 2 / buttons & 2
      const wacomBackEraserPressed =
        settings.wacomEraserTip && isPen && (e.button === 5 || (e.buttons & 32) !== 0);
      const penBarrelPick =
        isPen &&
        ((e.button === 2 || (e.buttons & 2) !== 0) ||
          (!settings.wacomEraserTip && (e.button === 5 || (e.buttons & 32) !== 0)));
      const penHitsNodeOrHandle =
        tool === 'penTool' &&
        (() => {
          const h = hitTestPen(pt);
          return Boolean(h && (h.kind === 'inHandle' || h.kind === 'outHandle' || h.kind === 'anchor'));
        })();
      const barrelPressed =
        penBarrelPick ||
        (!isPen && (e.button === 5 || (e.buttons & 32) !== 0)) ||
        (e.altKey && !penHitsNodeOrHandle);
      if (tool === 'eyedropper' || barrelPressed) {
        clearHoverDwellTimer();
        isHoverDwellPickRef.current = false;
        clearLongHoldTimer();
        activePointerId.current = e.pointerId;
        activePointerTypeRef.current = e.pointerType;
        isBarrelPickRef.current = true;
        isLongHoldPickRef.current = false;
        pickPrevColorRef.current = fgColor;
        sampleAtClientWithLoupe(e.clientX, e.clientY, false);
        return;
      }

      // Interactive Pen Tool point/curve creation & manipulation
      if (tool === 'penTool' && onChangePenPath) {
        clearHoverDwellTimer();
        clearLongHoldTimer();
        isHoverDwellPickRef.current = false;
        isHoverPickRef.current = false;
        activePointerId.current = e.pointerId;
        activePointerTypeRef.current = e.pointerType;
        setPenHoverDoc(null);

        const curPen = penPathRef.current ?? { anchors: [], closed: false };
        const hit = hitTestPen(pt);

        if (hit && (hit.kind === 'inHandle' || hit.kind === 'outHandle')) {
          const orig = { ...curPen.anchors[hit.idx] };
          onSelectPenAnchor?.(hit.idx);
          penDragRef.current = {
            pointerId: e.pointerId,
            mode: hit.kind,
            anchorIdx: hit.idx,
            startDoc: pt,
            origAnchor: orig,
            hasDragged: false,
          };
          return;
        }

        if (hit && hit.kind === 'anchor') {
          const nowTs = performance.now();
          const prevTap = penDoubleTapRef.current;
          if (prevTap && nowTs - prevTap.time < 320 && prevTap.idx === hit.idx) {
            penDoubleTapRef.current = null;
            const toggled = togglePenAnchorCornerSmooth(curPen, hit.idx);
            onChangePenPath(toggled, hit.idx);
            activePointerId.current = null;
            return;
          }
          penDoubleTapRef.current = { time: nowTs, idx: hit.idx };

          // Alt+Click an anchor toggles corner/smooth immediately
          if (e.altKey) {
            const toggled = togglePenAnchorCornerSmooth(curPen, hit.idx);
            onChangePenPath(toggled, hit.idx);
            activePointerId.current = null;
            return;
          }

          // Clicking start anchor (idx 0) on an open path with >= 2 anchors closes the path cleanly
          if (
            !curPen.closed &&
            curPen.anchors.length >= 2 &&
            hit.idx === 0 &&
            penSelectedIdxRef.current !== 0
          ) {
            const closedPath: PenPathData = {
              anchors: curPen.anchors,
              closed: true,
            };
            onChangePenPath(closedPath, 0);
            penDragRef.current = {
              pointerId: e.pointerId,
              mode: 'closeCurve',
              anchorIdx: 0,
              startDoc: pt,
              origAnchor: { ...curPen.anchors[0] },
              hasDragged: false,
            };
            return;
          }

          onSelectPenAnchor?.(hit.idx);
          penDragRef.current = {
            pointerId: e.pointerId,
            mode: 'anchor',
            anchorIdx: hit.idx,
            startDoc: pt,
            origAnchor: { ...curPen.anchors[hit.idx] },
            hasDragged: false,
          };
          return;
        }

        if (hit && hit.kind === 'segment') {
          const { nextPath, insertedIndex } = insertAnchorOnSegment(
            curPen,
            hit.segHit.segIndex,
            hit.segHit.t
          );
          onChangePenPath(nextPath, insertedIndex);
          penDragRef.current = {
            pointerId: e.pointerId,
            mode: 'anchor',
            anchorIdx: insertedIndex,
            startDoc: pt,
            origAnchor: { ...nextPath.anchors[insertedIndex] },
            hasDragged: false,
          };
          return;
        }

        // Empty canvas click/drag
        if (curPen.closed) {
          onSelectPenAnchor?.(null);
          activePointerId.current = null;
          return;
        }

        const newAnchor = createPenAnchor(pt.x, pt.y, { corner: true });
        const nextAnchors = [...curPen.anchors, newAnchor];
        const newIdx = nextAnchors.length - 1;
        onChangePenPath({ anchors: nextAnchors, closed: false }, newIdx);
        penDragRef.current = {
          pointerId: e.pointerId,
          mode: 'new',
          anchorIdx: newIdx,
          startDoc: pt,
          origAnchor: { ...newAnchor },
          hasDragged: false,
        };
        return;
      }

      // Liquid Physics Floor Line dragging (endpoint handles always draggable when visible; bar on rig/vector tools)
      const activeFloor = rigStateRef.current?.floorLine;
      const floorEditableTool =
        tool === 'liquidShape' ||
        tool === 'vectorShape' ||
        tool === 'pointTweak' ||
        tool === 'bonePose' ||
        tool === 'boneAdd' ||
        tool === 'boneReparent' ||
        tool === 'boneBind' ||
        tool === 'puppetTool';
      if (showRigOverlay && activeFloor?.enabled && onUpdateFloorLine) {
        const flHitTol = 14 / Math.max(0.2, vpRef.current.scale);
        const dStart = Math.hypot(pt.x - activeFloor.x1, pt.y - activeFloor.y1);
        const dEnd = Math.hypot(pt.x - activeFloor.x2, pt.y - activeFloor.y2);
        const vx = activeFloor.x2 - activeFloor.x1;
        const vy = activeFloor.y2 - activeFloor.y1;
        const len2 = Math.max(1e-4, vx * vx + vy * vy);
        const tSeg = clamp(((pt.x - activeFloor.x1) * vx + (pt.y - activeFloor.y1) * vy) / len2, 0, 1);
        const projX = activeFloor.x1 + vx * tSeg;
        const projY = activeFloor.y1 + vy * tSeg;
        const dLine = Math.hypot(pt.x - projX, pt.y - projY);

        if (dStart <= flHitTol || dEnd <= flHitTol || (floorEditableTool && dLine <= flHitTol * 0.75)) {
          clearHoverDwellTimer();
          clearLongHoldTimer();
          activePointerId.current = e.pointerId;
          activePointerTypeRef.current = e.pointerType;
          floorDragRef.current = {
            pointerId: e.pointerId,
            mode: dStart <= flHitTol ? 'start' : dEnd <= flHitTol ? 'end' : 'line',
            startDoc: pt,
            origFloor: { ...activeFloor },
          };
          return;
        }
      }

      // Interactive Shape Puppet Tool hit-testing, edge point dragging/inserting & shape switching
      if (tool === 'puppetTool') {
        clearHoverDwellTimer();
        clearLongHoldTimer();
        isHoverDwellPickRef.current = false;
        isHoverPickRef.current = false;

        const hasUnpickedCanvasPixelAt = (docPt: Point2D): boolean => {
          const px = Math.floor(docPt.x);
          const py = Math.floor(docPt.y);
          if (px < 0 || py < 0) return false;
          const curLayers = layersRef.current;
          for (let li = curLayers.length - 1; li >= 0; li--) {
            const l = curLayers[li];
            if (!l.visible) continue;
            const lc = layerCanvasesRef.current.get(l.id);
            if (!lc || px >= lc.width || py >= lc.height) continue;
            const lctx = lc.getContext('2d', { willReadFrequently: true });
            if (lctx && lctx.getImageData(px, py, 1, 1).data[3] > 14) {
              const matchingExisting = puppetShapesRef.current.some(
                (s) => s.layerId === l.id && hitTestPuppetShape(docPt, s, true)
              );
              if (!matchingExisting) return true;
            }
          }
          return false;
        };

        const findTopPuppetHit = (docPt: Point2D, skipId?: string): PuppetShape | null => {
          const curLayers = layersRef.current;
          const visibleLayerIds = new Set(curLayers.filter((l) => l.visible).map((l) => l.id));
          const layerRank = new Map<string, number>();
          curLayers.forEach((l, idx) => layerRank.set(l.id, idx));
          const candidates = puppetShapesRef.current
            .filter((s) => s.id !== skipId && visibleLayerIds.has(s.layerId))
            .sort((a, b) => {
              const ra = layerRank.get(a.layerId) ?? -1;
              const rb = layerRank.get(b.layerId) ?? -1;
              if (rb !== ra) return rb - ra;
              return b.order - a.order;
            });
          for (const shape of candidates) {
            if (hitTestPuppetShape(docPt, shape, true)) return shape;
          }
          if (hasUnpickedCanvasPixelAt(docPt)) {
            return null;
          }
          for (const shape of candidates) {
            if (hitTestPuppetShape(docPt, shape, false)) return shape;
          }
          return null;
        };

        const curPuppet = puppetSessionRef.current;
        if (curPuppet && onUpdatePuppet) {
          const hitTol = 18 / vpRef.current.scale;
          let bestIdx = -1;
          let bestDist = hitTol;
          for (let i = 0; i < curPuppet.currPoints.length; i++) {
            const d = Math.hypot(pt.x - curPuppet.currPoints[i].x, pt.y - curPuppet.currPoints[i].y);
            if (d <= bestDist) {
              bestDist = d;
              bestIdx = i;
            }
          }

          if (bestIdx >= 0) {
            onUpdatePuppet((prev) => ({ ...prev, selectedPointIdx: bestIdx }));
            puppetDragRef.current = {
              pointerId: e.pointerId,
              mode: 'point',
              pointIdx: bestIdx,
              startDoc: pt,
              origCurrPoints: curPuppet.currPoints.map((p) => ({ x: p.x, y: p.y })),
            };
            return;
          }

          // Click edge segment between control points to insert & immediately drag a new handle
          const edgeHit = findClosestPolygonEdge(
            pt,
            curPuppet.currPoints,
            10 / vpRef.current.scale
          );
          if (edgeHit && curPuppet.currPoints.length < 28) {
            const idx = edgeHit.segIndex;
            const nPts = curPuppet.currPoints.length;
            const ca = curPuppet.currPoints[idx];
            const cb = curPuppet.currPoints[(idx + 1) % nPts];
            const cvx = cb.x - ca.x;
            const cvy = cb.y - ca.y;
            const len2 = Math.max(1e-4, cvx * cvx + cvy * cvy);
            const t = clamp(((pt.x - ca.x) * cvx + (pt.y - ca.y) * cvy) / len2, 0.08, 0.92);
            const oa = curPuppet.origPoints[idx];
            const ob = curPuppet.origPoints[(idx + 1) % nPts];
            const origInsert: Point2D = {
              x: oa.x + (ob.x - oa.x) * t,
              y: oa.y + (ob.y - oa.y) * t,
            };
            const currInsert: Point2D = { x: edgeHit.proj.x, y: edgeHit.proj.y };
            const insertAt = idx + 1;
            const nextOrig = [...curPuppet.origPoints];
            nextOrig.splice(insertAt, 0, origInsert);
            const nextCurr = [...curPuppet.currPoints];
            nextCurr.splice(insertAt, 0, currInsert);
            onUpdatePuppet((prev) => ({
              ...prev,
              origPoints: nextOrig,
              currPoints: nextCurr,
              selectedPointIdx: insertAt,
            }));
            puppetDragRef.current = {
              pointerId: e.pointerId,
              mode: 'point',
              pointIdx: insertAt,
              startDoc: pt,
              origCurrPoints: nextCurr.map((p) => ({ x: p.x, y: p.y })),
            };
            return;
          }

          if (pointInPolygon(pt, curPuppet.currPoints)) {
            onUpdatePuppet((prev) => ({ ...prev, selectedPointIdx: null }));
            puppetDragRef.current = {
              pointerId: e.pointerId,
              mode: 'move',
              pointIdx: -1,
              startDoc: pt,
              origCurrPoints: curPuppet.currPoints.map((p) => ({ x: p.x, y: p.y })),
            };
            return;
          }

          if (curPuppet.isEnvelope || puppetEnvelopeModeRef.current) {
            if (!curPuppet.dirty) {
              onClearPuppetSession?.();
            }
            return;
          }

          const otherHit = findTopPuppetHit(pt, curPuppet.shapeId);
          if (otherHit) {
            onSelectPuppetShape?.(otherHit.id, pt);
            return;
          }

          if (onPickPuppetAtPoint) {
            onPickPuppetAtPoint(pt);
            return;
          }

          if (!curPuppet.dirty) {
            onClearPuppetSession?.();
          }
          return;
        }

        if (puppetEnvelopeModeRef.current) {
          onPickPuppetAtPoint?.(pt);
          return;
        }

        const hit = findTopPuppetHit(pt);
        if (hit) {
          setPuppetHoverShapeId(null);
          onSelectPuppetShape?.(hit.id, pt);
          return;
        }
        onPickPuppetAtPoint?.(pt);
        return;
      }

      // Moho Bone Tools & Vector/Liquid Tools
      if (
        tool === 'boneAdd' ||
        tool === 'bonePose' ||
        tool === 'boneReparent' ||
        tool === 'boneBind' ||
        tool === 'vectorShape' ||
        tool === 'liquidShape' ||
        tool === 'pointTweak'
      ) {
        clearHoverDwellTimer();
        clearLongHoldTimer();
        isHoverDwellPickRef.current = false;
        isHoverPickRef.current = false;
        const curRig = rigStateRef.current;
        const curFrame = rigFrameIndexRef.current;
        const curPoses =
          rigPoseOverrideRef.current ??
          (curRig ? sampleBonePoseAtFrame(curRig.bones, curRig.boneKeyframes, curFrame) : {});
        const evalMap = curRig ? evaluateSkeleton(curRig.bones, curPoses, true) : new Map();

        if (tool === 'boneAdd') {
          let head = pt;
          let parentId: string | null = selectedBoneId ?? null;
          if (evalMap.size > 0) {
            const hit = hitTestEvaluatedBones(pt, evalMap, vpRef.current.scale);
            if (hit) {
              const eb = evalMap.get(hit.boneId);
              if (eb) {
                parentId = eb.id;
                head = hit.part === 'head' ? { ...eb.worldStart } : { ...eb.worldEnd };
              }
            }
          }
          activePointerId.current = e.pointerId;
          activePointerTypeRef.current = e.pointerType;
          boneAddDragRef.current = { pointerId: e.pointerId, head, tail: pt, parentId };
          setBoneAddPreview({ head, tail: pt, parentId });
          return;
        }

        if (tool === 'bonePose') {
          const scaleNow = Math.max(0.15, vpRef.current.scale);
          // 1) Check selected bone's Move & Rotate Gizmo handles first
          if (selectedBoneId && curRig) {
            const selEb = evalMap.get(selectedBoneId);
            const selNode = curRig.bones.find((b) => b.id === selectedBoneId);
            if (selEb && selNode) {
              const parentEb = selNode.parentId ? evalMap.get(selNode.parentId) : null;
              const parentWorldAngle = parentEb ? parentEb.worldAngleRad : 0;
              const boneLenPx = selEb.length * scaleNow;
              const ringRDoc = Math.max(26, Math.min(72, boneLenPx * 0.55)) / scaleNow;
              const knobX = selEb.worldStart.x + Math.cos(selEb.worldAngleRad) * ringRDoc;
              const knobY = selEb.worldStart.y + Math.sin(selEb.worldAngleRad) * ringRDoc;
              const dKnob = Math.hypot(pt.x - knobX, pt.y - knobY);
              const dCenter = Math.hypot(pt.x - selEb.worldStart.x, pt.y - selEb.worldStart.y);
              const dRing = Math.abs(dCenter - ringRDoc);

              let gizmoMode: 'fk' | 'translate' | null = null;
              if (dKnob <= 16 / scaleNow || (dRing <= 9 / scaleNow && dCenter > 15 / scaleNow)) {
                gizmoMode = 'fk';
              } else if (dCenter <= 13 / scaleNow) {
                gizmoMode = 'translate';
              }
              if (gizmoMode) {
                const origPoses: Record<string, BonePoseTransform> = {};
                for (const b of curRig.bones) {
                  origPoses[b.id] = { ...(curPoses[b.id] ?? { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 }) };
                }
                const startMouseAngle = Math.atan2(pt.y - selEb.worldStart.y, pt.x - selEb.worldStart.x);
                activePointerId.current = e.pointerId;
                activePointerTypeRef.current = e.pointerType;
                bonePoseDragRef.current = {
                  pointerId: e.pointerId,
                  mode: gizmoMode,
                  boneId: selectedBoneId,
                  startDoc: pt,
                  origPoses,
                  pivotWorld: { ...selEb.worldStart },
                  startMouseAngle,
                  parentWorldAngle,
                  lastPoses: origPoses,
                };
                return;
              }
            }
          }

          const hit = hitTestEvaluatedBones(pt, evalMap, scaleNow);
          if (!hit) {
            onSelectBone?.(null);
            return;
          }
          onSelectBone?.(hit.boneId);
          const eb = evalMap.get(hit.boneId);
          if (!eb || !curRig) return;

          const node = curRig.bones.find((b) => b.id === hit.boneId);
          const isRoot = !node?.parentId;
          const parentEb = node?.parentId ? evalMap.get(node.parentId) : null;
          const parentWorldAngle = parentEb ? parentEb.worldAngleRad : 0;
          const mode: 'ik' | 'fk' | 'translate' =
            e.altKey || (isRoot && hit.part === 'head')
              ? 'translate'
              : hit.part === 'tail' && !e.shiftKey && Boolean(node?.ikEnabled)
              ? 'ik'
              : 'fk';

          const origPoses: Record<string, BonePoseTransform> = {};
          for (const b of curRig.bones) {
            origPoses[b.id] = { ...(curPoses[b.id] ?? { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 }) };
          }
          const startMouseAngle = Math.atan2(pt.y - eb.worldStart.y, pt.x - eb.worldStart.x);
          activePointerId.current = e.pointerId;
          activePointerTypeRef.current = e.pointerType;
          bonePoseDragRef.current = {
            pointerId: e.pointerId,
            mode,
            boneId: hit.boneId,
            startDoc: pt,
            origPoses,
            pivotWorld: { ...eb.worldStart },
            startMouseAngle,
            parentWorldAngle,
            lastPoses: origPoses,
          };
          return;
        }

        if (tool === 'boneReparent') {
          const hit = hitTestEvaluatedBones(pt, evalMap, vpRef.current.scale);
          if (!selectedBoneId) {
            if (hit) onSelectBone?.(hit.boneId);
            return;
          }
          if (!hit) {
            onReparentBone?.(selectedBoneId, null);
            return;
          }
          if (hit.boneId === selectedBoneId) {
            onSelectBone?.(null);
            return;
          }
          onReparentBone?.(selectedBoneId, hit.boneId);
          return;
        }

        if (tool === 'boneBind') {
          const hit = hitTestEvaluatedBones(pt, evalMap, vpRef.current.scale);
          if (hit) {
            onSelectBone?.(hit.boneId);
            onBindAtPoint?.(hit.boneId, pt);
          } else {
            onBindAtPoint?.(selectedBoneId ?? null, pt);
          }
          return;
        }

        if (tool === 'vectorShape' || tool === 'liquidShape') {
          const isLiquid = tool === 'liquidShape';
          activePointerId.current = e.pointerId;
          activePointerTypeRef.current = e.pointerType;
          vectorDraftDragRef.current = {
            pointerId: e.pointerId,
            kind: vectorDraftKind,
            isLiquid,
            startDoc: pt,
            points: [pt],
          };
          const initAnchors = createShapePresetAnchors(pt.x, pt.y, pt.x + 4, pt.y + 4, 'oval');
          setVectorDraftPreview({ anchors: initAnchors, closed: true, isLiquid });
          return;
        }

        if (tool === 'pointTweak' && curRig) {
          const smartEval = evaluateSmartBoneDrivers(curRig.bones, curPoses);
          const evalShapes = evaluateVectorsAtFrame(curRig, curFrame, evalMap, smartEval);
          const hitTol = 14 / vpRef.current.scale;

          // 1. Check handles & anchors on currently selected shape first
          const orderedShapes = [...evalShapes].sort((a, b) => {
            if (a.id === selectedVectorShapeId) return -1;
            if (b.id === selectedVectorShapeId) return 1;
            return b.order - a.order;
          });

          for (const sh of orderedShapes) {
            for (let i = 0; i < sh.anchors.length; i++) {
              const a = sh.anchors[i];
              if (
                sh.id === selectedVectorShapeId &&
                anchorHasOutHandle(a) &&
                Math.hypot(pt.x - a.outX, pt.y - a.outY) <= hitTol
              ) {
                activePointerId.current = e.pointerId;
                activePointerTypeRef.current = e.pointerType;
                onSelectVectorShape?.(sh.id, i);
                const cloned = sh.anchors.map((ptA) => ({ ...ptA }));
                pointTweakDragRef.current = {
                  pointerId: e.pointerId,
                  shapeId: sh.id,
                  mode: 'outHandle',
                  anchorIdx: i,
                  startDoc: pt,
                  origAnchors: cloned,
                  lastAnchors: cloned,
                };
                return;
              }
              if (
                sh.id === selectedVectorShapeId &&
                anchorHasInHandle(a) &&
                Math.hypot(pt.x - a.inX, pt.y - a.inY) <= hitTol
              ) {
                activePointerId.current = e.pointerId;
                activePointerTypeRef.current = e.pointerType;
                onSelectVectorShape?.(sh.id, i);
                const cloned = sh.anchors.map((ptA) => ({ ...ptA }));
                pointTweakDragRef.current = {
                  pointerId: e.pointerId,
                  shapeId: sh.id,
                  mode: 'inHandle',
                  anchorIdx: i,
                  startDoc: pt,
                  origAnchors: cloned,
                  lastAnchors: cloned,
                };
                return;
              }
              if (Math.hypot(pt.x - a.x, pt.y - a.y) <= hitTol) {
                if (e.altKey) {
                  const toggled = togglePenAnchorCornerSmooth(
                    { anchors: sh.anchors, closed: sh.closed },
                    i
                  );
                  onSelectVectorShape?.(sh.id, i);
                  onUpdateVectorAnchors?.(sh.id, toggled.anchors, true);
                  return;
                }
                activePointerId.current = e.pointerId;
                activePointerTypeRef.current = e.pointerType;
                onSelectVectorShape?.(sh.id, i);
                const cloned = sh.anchors.map((ptA) => ({ ...ptA }));
                pointTweakDragRef.current = {
                  pointerId: e.pointerId,
                  shapeId: sh.id,
                  mode: 'anchor',
                  anchorIdx: i,
                  startDoc: pt,
                  origAnchors: cloned,
                  lastAnchors: cloned,
                };
                return;
              }
            }

            // Click segment edge on selected shape to insert new point
            if (sh.id === selectedVectorShapeId) {
              const segHit = findClosestPenSegment(
                { anchors: sh.anchors, closed: sh.closed },
                pt,
                10 / vpRef.current.scale
              );
              if (segHit) {
                const { nextPath, insertedIndex } = insertAnchorOnSegment(
                  { anchors: sh.anchors, closed: sh.closed },
                  segHit.segIndex,
                  segHit.t
                );
                onSelectVectorShape?.(sh.id, insertedIndex);
                onUpdateVectorAnchors?.(sh.id, nextPath.anchors, false);
                activePointerId.current = e.pointerId;
                activePointerTypeRef.current = e.pointerType;
                const cloned = nextPath.anchors.map((ptA) => ({ ...ptA }));
                pointTweakDragRef.current = {
                  pointerId: e.pointerId,
                  shapeId: sh.id,
                  mode: 'anchor',
                  anchorIdx: insertedIndex,
                  startDoc: pt,
                  origAnchors: cloned,
                  lastAnchors: cloned,
                };
                return;
              }
            }
          }

          // 2. Click inside any vector shape body to select & move whole shape
          const hitShape = hitTestVectorShapes(pt, evalShapes, layersRef.current);
          if (hitShape) {
            onSelectVectorShape?.(hitShape.id, null);
            activePointerId.current = e.pointerId;
            activePointerTypeRef.current = e.pointerType;
            const cloned = hitShape.anchors.map((ptA) => ({ ...ptA }));
            pointTweakDragRef.current = {
              pointerId: e.pointerId,
              shapeId: hitShape.id,
              mode: 'moveShape',
              anchorIdx: -1,
              startDoc: pt,
              origAnchors: cloned,
              lastAnchors: cloned,
            };
          } else {
            onSelectVectorShape?.(null, null);
          }
          return;
        }
      }

      // Blue Crepe Masking Tape tool interaction
      if (tool === 'tapeTool') {
        clearHoverDwellTimer();
        clearLongHoldTimer();
        isHoverDwellPickRef.current = false;
        isHoverPickRef.current = false;

        if (tapeSubAction === 'peelOne' || e.button === 2) {
          const hitId = hitTestMaskingTapeStrip(tapeStrips, pt);
          if (hitId) {
            onRemoveTapeStrip?.(hitId);
          }
          return;
        }

        activePointerId.current = e.pointerId;
        activePointerTypeRef.current = e.pointerType;
        tapeDraftRef.current = {
          pointerId: e.pointerId,
          mode: tapeMode,
          points: [pt],
          width: tapeWidth,
          seed: Math.round(Math.random() * 100000),
        };
        redrawOverlay();
        return;
      }

      // Tap-to-commit when hover dwell color preview is active
      if (isHoverDwellPickRef.current && !wacomBackEraserPressed) {
        clearHoverDwellTimer();
        isHoverDwellPickRef.current = false;
        isHoverPickRef.current = false;
        hoverCommitSwallowPointerIdRef.current = e.pointerId;
        if (hasPaintedPixelAt(pt.x, pt.y)) {
          sampleAtClientWithLoupe(e.clientX, e.clientY, true, false);
        } else {
          onPickColorRef.current(
            hoverDwellPickedColorRef.current,
            true,
            dirtyModeRef.current ? hoverDwellDirtyRibbonRef.current : null
          );
          setPickLoupe(null);
        }
        return;
      }

      activePointerId.current = e.pointerId;
      activePointerTypeRef.current = e.pointerType;
      isBarrelPickRef.current = false;
      isLongHoldPickRef.current = false;

      // Arm long-hold eyedropper (touch gated by toggle; configurable delay so dots/strokes never misfire)
      clearHoverDwellTimer();
      clearLongHoldTimer();
      isHoverPickRef.current = false;
      const allowHoldPick =
        e.pointerType === 'touch' ? Boolean(settings.touchColorPick) : true;
      const holdPickDelayMs = clamp(
        Number.isFinite(settings.colorPickDelayMs) ? settings.colorPickDelayMs : 850,
        350,
        1800
      );
      if (
        allowHoldPick &&
        !wacomBackEraserPressed &&
        pt.x >= -16 &&
        pt.x <= docW + 16 &&
        pt.y >= -16 &&
        pt.y <= docH + 16
      ) {
        const origin = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY };
        longHoldOriginRef.current = origin;
        longHoldTimerRef.current = window.setTimeout(() => {
          if (
            activePointerId.current !== origin.pointerId ||
            longHoldOriginRef.current?.pointerId !== origin.pointerId
          ) {
            return;
          }
          longHoldTimerRef.current = null;
          longHoldOriginRef.current = null;

          // Clear uncommitted draw preview so long-hold never leaves an accidental dot/lasso
          strokePointsRef.current = [];
          lastDrawnStrokeIdxRef.current = 0;
          liveStrokeLenRef.current = 0;
          lassoPointsRef.current = [];
          marqueeStartRef.current = null;
          marqueeCurrRef.current = null;
          isErasingRef.current = false;
          redrawOverlay();

          isLongHoldPickRef.current = true;
          pickPrevColorRef.current = fgColorRef.current;
          sampleAtClientWithLoupe(origin.clientX, origin.clientY, false);
          try { navigator.vibrate?.(12); } catch {}
        }, holdPickDelayMs);
      }

      const hasRealP = e.pointerType === 'pen' || mouseSeenPressureRef.current;
      strokeWasPenRef.current = hasRealP;
      if (hasRealP) {
        stylusFilterRef.current.reset({
          x: pt.x,
          y: pt.y,
          pressure: p,
          tiltX: downAngles.tiltX,
          tiltY: downAngles.tiltY,
          twist: downAngles.twist,
          altitudeAngle: downAngles.altitudeAngle,
          azimuthAngle: downAngles.azimuthAngle,
          t: e.timeStamp,
        });
      } else {
        stylusFilterRef.current.reset();
      }
      if (wacomBackEraserPressed) {
        hoverCursorRef.current = null;
        syncTipReticle();
        isErasingRef.current = true;
        lastDrawnStrokeIdxRef.current = 0;
        liveStrokeLenRef.current = 0;
        strokePointsRef.current = [
          {
            x: pt.x,
            y: pt.y,
            pressure: p,
            hasPressure: hasRealP,
            tiltX: downAngles.tiltX,
            tiltY: downAngles.tiltY,
            twist: downAngles.twist,
            altitudeAngle: downAngles.altitudeAngle,
            azimuthAngle: downAngles.azimuthAngle,
            t: e.timeStamp,
          },
        ];
        redrawOverlay();
      } else if (tool === 'lasso' || tool === 'smudgeLasso') {
        hoverCursorRef.current = null;
        syncTipReticle();
        lassoPointsRef.current = [{ x: pt.x, y: pt.y, pressure: p, hasPressure: hasRealP, t: e.timeStamp }];
        redrawOverlay();
      } else if (tool === 'rectMarquee' || tool === 'ellipseMarquee') {
        hoverCursorRef.current = null;
        syncTipReticle();
        marqueeStartRef.current = pt;
        marqueeCurrRef.current = pt;
        redrawOverlay();
      } else if (
        tool === 'brushTool' ||
        tool === 'oilBrush' ||
        tool === 'fanBrush' ||
        tool === 'washBrush' ||
        tool === 'watercolorBrush' ||
        tool === 'eraser'
      ) {
        isErasingRef.current = tool === 'eraser' || settings.eraserMode;
        if (getTipVisualizerMode() && !isErasingRef.current) {
          hoverCursorRef.current = {
            x: pt.x,
            y: pt.y,
            twist: downAngles.twist,
            tiltX: downAngles.tiltX,
            tiltY: downAngles.tiltY,
            altitudeAngle: downAngles.altitudeAngle,
            azimuthAngle: downAngles.azimuthAngle,
            active: true,
          };
        } else {
          hoverCursorRef.current = null;
        }
        syncTipReticle();
        lastDrawnStrokeIdxRef.current = 0;
        liveStrokeLenRef.current = 0;
        strokePointsRef.current = [
          {
            x: pt.x,
            y: pt.y,
            pressure: p,
            hasPressure: hasRealP,
            tiltX: downAngles.tiltX,
            tiltY: downAngles.tiltY,
            twist: downAngles.twist,
            altitudeAngle: downAngles.altitudeAngle,
            azimuthAngle: downAngles.azimuthAngle,
            t: e.timeStamp,
          },
        ];
        redrawOverlay();
      }
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'touch' && touchPointsRef.current.has(e.pointerId)) {
        touchPointsRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touchPointsRef.current.size >= 2 && pinchLastRef.current) {
          const pts = Array.from(touchPointsRef.current.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const cx = (pts[0].x + pts[1].x) / 2;
          const cy = (pts[0].y + pts[1].y) / 2;
          const rect = containerRectRef.current ?? refreshContainerRect();
          if (rect && pinchLastRef.current.dist > 8 && dist > 8) {
            const rawFactor = dist / pinchLastRef.current.dist;
            const zoomFactor = clamp(1 + (rawFactor - 1) * 0.85, 0.9, 1.12);
            const dx = cx - pinchLastRef.current.cx;
            const dy = cy - pinchLastRef.current.cy;
            const sOld = vpRef.current.scale;
            const sNew = clamp(sOld * zoomFactor, 0.15, 6);
            const relX = cx - rect.left;
            const relY = cy - rect.top;
            const tx = relX - ((relX - vpRef.current.tx) / sOld) * sNew + dx;
            const ty = relY - ((relY - vpRef.current.ty) / sOld) * sNew + dy;
            applyViewportLive({ scale: sNew, tx, ty });
          }
          pinchLastRef.current = { dist, cx, cy };
          return;
        }
      }

      if (panPointerId.current === e.pointerId) {
        const dx = e.clientX - panLast.current.x;
        const dy = e.clientY - panLast.current.y;
        panLast.current = { x: e.clientX, y: e.clientY };
        applyViewportLive({
          scale: vpRef.current.scale,
          tx: vpRef.current.tx + dx,
          ty: vpRef.current.ty + dy,
        });
        return;
      }

      if (transformDragRef.current && transformDragRef.current.pointerId === e.pointerId && onUpdateTransform) {
        const td = transformDragRef.current;
        const pt = screenToDoc(e.clientX, e.clientY);
        const dx = pt.x - td.startDoc.x;
        const dy = pt.y - td.startDoc.y;

        onUpdateTransform((prev) => {
          if (prev.kind === 'crop') {
            const c = { ...td.origCrop };
            const minS = 64;
            if (td.handle === 'move') {
              c.x = Math.round(td.origCrop.x + dx);
              c.y = Math.round(td.origCrop.y + dy);
            } else {
              let left = td.origCrop.x;
              let top = td.origCrop.y;
              let right = td.origCrop.x + td.origCrop.w;
              let bottom = td.origCrop.y + td.origCrop.h;
              if (td.handle.includes('l')) left = Math.min(right - minS, Math.round(left + dx));
              if (td.handle.includes('r')) right = Math.max(left + minS, Math.round(right + dx));
              if (td.handle.includes('t')) top = Math.min(bottom - minS, Math.round(top + dy));
              if (td.handle.includes('b')) bottom = Math.max(top + minS, Math.round(bottom + dy));
              c.x = left;
              c.y = top;
              c.w = right - left;
              c.h = bottom - top;
            }
            return { ...prev, crop: c };
          }

          const oq = td.origQuad;
          if (td.handle === 'move') {
            return {
              ...prev,
              dirtySinceBake: true,
              quad: {
                tl: { x: oq.tl.x + dx, y: oq.tl.y + dy },
                tr: { x: oq.tr.x + dx, y: oq.tr.y + dy },
                br: { x: oq.br.x + dx, y: oq.br.y + dy },
                bl: { x: oq.bl.x + dx, y: oq.bl.y + dy },
              },
            };
          }

          if (prev.layerSubMode === 'warp') {
            const nextQ: TransformQuad = {
              tl: { ...oq.tl },
              tr: { ...oq.tr },
              br: { ...oq.br },
              bl: { ...oq.bl },
            };
            if (td.handle === 'tl') nextQ.tl = { x: oq.tl.x + dx, y: oq.tl.y + dy };
            else if (td.handle === 'tr') nextQ.tr = { x: oq.tr.x + dx, y: oq.tr.y + dy };
            else if (td.handle === 'br') nextQ.br = { x: oq.br.x + dx, y: oq.br.y + dy };
            else if (td.handle === 'bl') nextQ.bl = { x: oq.bl.x + dx, y: oq.bl.y + dy };
            else if (td.handle === 't') {
              nextQ.tl.x += dx; nextQ.tl.y += dy;
              nextQ.tr.x += dx; nextQ.tr.y += dy;
            } else if (td.handle === 'b') {
              nextQ.bl.x += dx; nextQ.bl.y += dy;
              nextQ.br.x += dx; nextQ.br.y += dy;
            } else if (td.handle === 'l') {
              nextQ.tl.x += dx; nextQ.tl.y += dy;
              nextQ.bl.x += dx; nextQ.bl.y += dy;
            } else if (td.handle === 'r') {
              nextQ.tr.x += dx; nextQ.tr.y += dy;
              nextQ.br.x += dx; nextQ.br.y += dy;
            }
            return { ...prev, dirtySinceBake: true, quad: nextQ };
          }

          // Scale / Rotate sub-mode
          if (td.handle === 'rotate') {
            const cen = quadCenter(oq);
            const a0 = Math.atan2(td.startDoc.y - cen.y, td.startDoc.x - cen.x);
            const a1 = Math.atan2(pt.y - cen.y, pt.x - cen.x);
            let da = a1 - a0;
            if (e.shiftKey) {
              const origDeg = Math.atan2(oq.tr.y - oq.tl.y, oq.tr.x - oq.tl.x) * (180 / Math.PI);
              const nextDeg = origDeg + (da * 180) / Math.PI;
              const snappedDeg = Math.round(nextDeg / 15) * 15;
              da = ((snappedDeg - origDeg) * Math.PI) / 180;
            }
            const cs = Math.cos(da);
            const sn = Math.sin(da);
            const rotPt = (p0: Point2D): Point2D => {
              const rx = p0.x - cen.x;
              const ry = p0.y - cen.y;
              return { x: cen.x + rx * cs - ry * sn, y: cen.y + rx * sn + ry * cs };
            };
            return {
              ...prev,
              dirtySinceBake: true,
              quad: {
                tl: rotPt(oq.tl),
                tr: rotPt(oq.tr),
                br: rotPt(oq.br),
                bl: rotPt(oq.bl),
              },
            };
          }

          // Scale relative to opposite anchor along quad's local axes (preserves rotation!)
          const uVec = { x: oq.tr.x - oq.tl.x, y: oq.tr.y - oq.tl.y };
          const vVec = { x: oq.bl.x - oq.tl.x, y: oq.bl.y - oq.tl.y };
          const uLen = Math.hypot(uVec.x, uVec.y) || 1;
          const vLen = Math.hypot(vVec.x, vVec.y) || 1;
          const uHat = { x: uVec.x / uLen, y: uVec.y / uLen };
          const vHat = { x: vVec.x / vLen, y: vVec.y / vLen };
          const du = dx * uHat.x + dy * uHat.y;
          const dv = dx * vHat.x + dy * vHat.y;

          let su0 = 0,
            su1 = 1,
            sv0 = 0,
            sv1 = 1;
          const minRatioU = 14 / uLen;
          const minRatioV = 14 / vLen;

          if (td.handle === 'r') su1 = Math.max(minRatioU, 1 + du / uLen);
          else if (td.handle === 'l') su0 = Math.min(1 - minRatioU, du / uLen);
          else if (td.handle === 'b') sv1 = Math.max(minRatioV, 1 + dv / vLen);
          else if (td.handle === 't') sv0 = Math.min(1 - minRatioV, dv / vLen);
          else {
            // Corner handles scale proportionally anchored at opposite corner
            const signU = td.handle === 'tr' || td.handle === 'br' ? 1 : -1;
            const signV = td.handle === 'bl' || td.handle === 'br' ? 1 : -1;
            const dScale = ((signU * du) / uLen + (signV * dv) / vLen) * 0.5;
            const sFactor = Math.max(Math.max(minRatioU, minRatioV), 1 + dScale);
            if (signU > 0) su1 = sFactor;
            else su0 = 1 - sFactor;
            if (signV > 0) sv1 = sFactor;
            else sv0 = 1 - sFactor;
          }

          const mapLocal = (u: number, v: number): Point2D => ({
            x: oq.tl.x + uVec.x * u + vVec.x * v,
            y: oq.tl.y + uVec.y * u + vVec.y * v,
          });
          return {
            ...prev,
            dirtySinceBake: true,
            quad: {
              tl: mapLocal(su0, sv0),
              tr: mapLocal(su1, sv0),
              br: mapLocal(su1, sv1),
              bl: mapLocal(su0, sv1),
            },
          };
        });
        return;
      }

      const now = performance.now();
      if (e.pointerType === 'pen' && activePointerId.current === null) {
        const minCadence = settings.proBrush || settings.oilPro || tool === 'fanBrush' ? 32 : 90;
        if (now - lastTelemetryTimeRef.current >= minCadence) {
          lastTelemetryTimeRef.current = now;
          const hoverAng = extractStylusAngles(e.nativeEvent as PointerEvent & { altitudeAngle?: number; azimuthAngle?: number });
          onPointerTelemetry({
            pointerType: 'pen',
            pressure: e.pressure || 0,
            tiltX: hoverAng.tiltX,
            tiltY: hoverAng.tiltY,
            twist: hoverAng.twist,
            altitudeAngle: hoverAng.altitudeAngle,
            azimuthAngle: hoverAng.azimuthAngle,
            active: false,
          });
        }
      }

      if (puppetDragRef.current && puppetDragRef.current.pointerId === e.pointerId && onUpdatePuppet) {
        const pd = puppetDragRef.current;
        const pt = screenToDoc(e.clientX, e.clientY);
        const dx = pt.x - pd.startDoc.x;
        const dy = pt.y - pd.startDoc.y;
        const moved = Math.hypot(dx, dy) > 0.35;
        onUpdatePuppet((prev) => {
          if (pd.mode === 'move') {
            return {
              ...prev,
              currPoints: pd.origCurrPoints.map((p) => ({ x: p.x + dx, y: p.y + dy })),
              dirty: prev.dirty || moved,
            };
          }
          const origPt = pd.origCurrPoints[pd.pointIdx];
          if (!origPt) return prev;
          const nextPts = prev.currPoints.map((p, idx) =>
            idx === pd.pointIdx ? { x: origPt.x + dx, y: origPt.y + dy } : p
          );
          return {
            ...prev,
            currPoints: nextPts,
            selectedPointIdx: pd.pointIdx,
            dirty: prev.dirty || moved,
          };
        });
        return;
      }

      if (hoverCommitSwallowPointerIdRef.current === e.pointerId) {
        return;
      }

      if (activePointerId.current === null) {
        const isHoverPenBarrel =
          e.pointerType === 'pen' &&
          ((e.buttons & 2) !== 0 || (!settings.wacomEraserTip && (e.buttons & 32) !== 0));
        const hoverPickActive =
          !transformSession &&
          e.pointerType !== 'touch' &&
          (isHoverPenBarrel || e.altKey);
        if (hoverPickActive) {
          clearHoverDwellTimer();
          isHoverDwellPickRef.current = false;
          if (!isHoverPickRef.current) {
            isHoverPickRef.current = true;
            pickPrevColorRef.current = fgColorRef.current;
          }
          if (hoverCursorRef.current) {
            hoverCursorRef.current = null;
            syncTipReticle();
          }
          sampleAtClientWithLoupe(e.clientX, e.clientY, false);
          return;
        }
        if (isHoverPickRef.current) {
          isHoverPickRef.current = false;
          sampleAtClientWithLoupe(e.clientX, e.clientY, true);
        }

        const isSelectionTool =
          tool === 'lasso' || tool === 'smudgeLasso' || tool === 'rectMarquee' || tool === 'ellipseMarquee';
        if (isSelectionTool && !transformSession && e.pointerType !== 'touch') {
          const docPt = screenToDoc(e.clientX, e.clientY);
          hoverLatestClientRef.current = { clientX: e.clientX, clientY: e.clientY };

          if (isHoverDwellPickRef.current) {
            if (hasPaintedPixelAt(docPt.x, docPt.y)) {
              clearHoverGraceTimer();
              hoverDwellOriginRef.current = { clientX: e.clientX, clientY: e.clientY };
              sampleAtClientWithLoupe(e.clientX, e.clientY, false, true);
            } else {
              const origin = hoverDwellOriginRef.current;
              const movedFarAway =
                origin && Math.hypot(e.clientX - origin.clientX, e.clientY - origin.clientY) > 110;
              if (movedFarAway) {
                clearHoverDwellTimer();
                isHoverDwellPickRef.current = false;
                setPickLoupe(null);
              } else if (hoverGraceTimerRef.current === null) {
                hoverGraceTimerRef.current = window.setTimeout(() => {
                  hoverGraceTimerRef.current = null;
                  isHoverDwellPickRef.current = false;
                  hoverDwellOriginRef.current = null;
                  setPickLoupe(null);
                }, 1400);
              }
            }
            return;
          }

          if (docPt.x >= 0 && docPt.x < docW && docPt.y >= 0 && docPt.y < docH) {
            const origin = hoverDwellOriginRef.current;
            const movedOutsideJitter =
              !origin || Math.hypot(e.clientX - origin.clientX, e.clientY - origin.clientY) > 7;
            if (hoverDwellTimerRef.current === null || movedOutsideJitter) {
              if (hoverDwellTimerRef.current !== null) {
                window.clearTimeout(hoverDwellTimerRef.current);
              }
              const dwellDelayMs = Math.max(
                950,
                clamp(
                  Number.isFinite(settings.colorPickDelayMs) ? settings.colorPickDelayMs : 850,
                  350,
                  1800
                ) + 250
              );
              hoverDwellOriginRef.current = { clientX: e.clientX, clientY: e.clientY };
              hoverDwellTimerRef.current = window.setTimeout(() => {
                hoverDwellTimerRef.current = null;
                if (activePointerId.current !== null || transformSession) return;
                const latest = hoverLatestClientRef.current;
                if (!latest) return;
                const ptCheck = screenToDoc(latest.clientX, latest.clientY);
                if (!hasPaintedPixelAt(ptCheck.x, ptCheck.y)) {
                  hoverDwellOriginRef.current = null;
                  return;
                }
                isHoverDwellPickRef.current = true;
                pickPrevColorRef.current = fgColorRef.current;
                sampleAtClientWithLoupe(latest.clientX, latest.clientY, false, true);
              }, dwellDelayMs);
            }
          } else {
            clearHoverDwellTimer();
          }
        } else {
          clearHoverDwellTimer();
          if (isHoverDwellPickRef.current) {
            isHoverDwellPickRef.current = false;
            setPickLoupe(null);
          }
        }

        const showTipCursor = e.pointerType !== 'touch' && getTipVisualizerMode() !== null;
        if (showTipCursor) {
          const pt = screenToDoc(e.clientX, e.clientY);
          const ang = extractStylusAngles(e.nativeEvent as PointerEvent & { altitudeAngle?: number; azimuthAngle?: number });
          hoverCursorRef.current = {
            x: pt.x,
            y: pt.y,
            twist: ang.twist,
            tiltX: ang.tiltX,
            tiltY: ang.tiltY,
            altitudeAngle: ang.altitudeAngle,
            azimuthAngle: ang.azimuthAngle,
            active: false,
          };
          syncTipReticle();
        } else if (hoverCursorRef.current) {
          hoverCursorRef.current = null;
          syncTipReticle();
        }

        if (tool === 'penTool' && !transformSession && e.pointerType !== 'touch') {
          setPenHoverDoc(screenToDoc(e.clientX, e.clientY));
        } else if (penHoverDoc) {
          setPenHoverDoc(null);
        }

        if (
          tool === 'puppetTool' &&
          !transformSession &&
          !puppetSessionRef.current &&
          !puppetEnvelopeModeRef.current &&
          e.pointerType !== 'touch'
        ) {
          const hPt = screenToDoc(e.clientX, e.clientY);
          const curLayers = layersRef.current;
          const visibleLayerIds = new Set(curLayers.filter((l) => l.visible).map((l) => l.id));
          const layerRank = new Map<string, number>();
          curLayers.forEach((l, idx) => layerRank.set(l.id, idx));
          const candidates = puppetShapesRef.current
            .filter((s) => visibleLayerIds.has(s.layerId))
            .sort((a, b) => {
              const ra = layerRank.get(a.layerId) ?? -1;
              const rb = layerRank.get(b.layerId) ?? -1;
              if (rb !== ra) return rb - ra;
              return b.order - a.order;
            });
          let foundId: string | null = null;
          for (const shape of candidates) {
            if (hitTestPuppetShape(hPt, shape, true)) {
              foundId = shape.id;
              break;
            }
          }
          if (!foundId) {
            let unpickedPixel = false;
            const px = Math.floor(hPt.x);
            const py = Math.floor(hPt.y);
            if (px >= 0 && py >= 0) {
              for (let li = curLayers.length - 1; li >= 0; li--) {
                const l = curLayers[li];
                if (!l.visible) continue;
                const lc = layerCanvasesRef.current.get(l.id);
                if (!lc || px >= lc.width || py >= lc.height) continue;
                const lctx = lc.getContext('2d', { willReadFrequently: true });
                if (lctx && lctx.getImageData(px, py, 1, 1).data[3] > 14) {
                  unpickedPixel = true;
                  break;
                }
              }
            }
            if (!unpickedPixel) {
              for (const shape of candidates) {
                if (hitTestPuppetShape(hPt, shape, false)) {
                  foundId = shape.id;
                  break;
                }
              }
            }
          }
          if (foundId !== puppetHoverShapeId) {
            setPuppetHoverShapeId(foundId);
          }
        } else if (puppetHoverShapeId) {
          setPuppetHoverShapeId(null);
        }
        return;
      }

      if (activePointerId.current !== e.pointerId) return;

      if (boneAddDragRef.current && boneAddDragRef.current.pointerId === e.pointerId) {
        const pt = screenToDoc(e.clientX, e.clientY);
        boneAddDragRef.current.tail = pt;
        setBoneAddPreview({
          head: boneAddDragRef.current.head,
          tail: pt,
          parentId: boneAddDragRef.current.parentId,
        });
        return;
      }

      if (bonePoseDragRef.current && bonePoseDragRef.current.pointerId === e.pointerId) {
        const bd = bonePoseDragRef.current;
        const curRig = rigStateRef.current;
        if (!curRig) return;
        const pt = screenToDoc(e.clientX, e.clientY);
        let nextPoses: Record<string, BonePoseTransform> = {};
        if (bd.mode === 'ik') {
          nextPoses = solveChainIK(curRig.bones, bd.origPoses, bd.boneId, pt);
        } else if (bd.mode === 'translate') {
          for (const k of Object.keys(bd.origPoses)) nextPoses[k] = { ...bd.origPoses[k] };
          const curP = nextPoses[bd.boneId] ?? { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 };
          const wdx = pt.x - bd.startDoc.x;
          const wdy = pt.y - bd.startDoc.y;
          const cosP = Math.cos(bd.parentWorldAngle);
          const sinP = Math.sin(bd.parentWorldAngle);
          const dtx = wdx * cosP + wdy * sinP;
          const dty = -wdx * sinP + wdy * cosP;
          nextPoses[bd.boneId] = {
            ...curP,
            tx: (curP.tx ?? 0) + dtx,
            ty: (curP.ty ?? 0) + dty,
          };
        } else {
          for (const k of Object.keys(bd.origPoses)) nextPoses[k] = { ...bd.origPoses[k] };
          const curAng = Math.atan2(pt.y - bd.pivotWorld.y, pt.x - bd.pivotWorld.x);
          const delta = normalizeAngleRad(curAng - bd.startMouseAngle);
          const curP = nextPoses[bd.boneId] ?? { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 };
          const node = curRig.bones.find((b) => b.id === bd.boneId);
          let nextRot = normalizeAngleRad((curP.rotationRad ?? 0) + delta);
          if (node && typeof node.minAngleDeg === 'number' && typeof node.maxAngleDeg === 'number') {
            const lo = (Math.min(node.minAngleDeg, node.maxAngleDeg) * Math.PI) / 180;
            const hi = (Math.max(node.minAngleDeg, node.maxAngleDeg) * Math.PI) / 180;
            nextRot = clamp(nextRot, lo, hi);
          }
          nextPoses[bd.boneId] = { ...curP, rotationRad: nextRot };
        }
        bd.lastPoses = nextPoses;
        onUpdateBonePoseLive?.(nextPoses, false);
        return;
      }

      if (floorDragRef.current && floorDragRef.current.pointerId === e.pointerId) {
        const fd = floorDragRef.current;
        const pt = screenToDoc(e.clientX, e.clientY);
        const dx = pt.x - fd.startDoc.x;
        const dy = pt.y - fd.startDoc.y;
        const clampX = (v: number) => clamp(Math.round(v), -Math.round(docW * 0.4), Math.round(docW * 1.4));
        const clampY = (v: number) => clamp(Math.round(v), -Math.round(docH * 0.15), Math.round(docH * 1.3));
        if (fd.mode === 'start') {
          onUpdateFloorLine?.({ x1: clampX(fd.origFloor.x1 + dx), y1: clampY(fd.origFloor.y1 + dy) }, false);
        } else if (fd.mode === 'end') {
          onUpdateFloorLine?.({ x2: clampX(fd.origFloor.x2 + dx), y2: clampY(fd.origFloor.y2 + dy) }, false);
        } else {
          onUpdateFloorLine?.(
            {
              x1: clampX(fd.origFloor.x1 + dx),
              y1: clampY(fd.origFloor.y1 + dy),
              x2: clampX(fd.origFloor.x2 + dx),
              y2: clampY(fd.origFloor.y2 + dy),
            },
            false
          );
        }
        return;
      }

      if (vectorDraftDragRef.current && vectorDraftDragRef.current.pointerId === e.pointerId) {
        const vd = vectorDraftDragRef.current;
        const pt = screenToDoc(e.clientX, e.clientY);
        if (vd.kind === 'freehand') {
          const prev = vd.points[vd.points.length - 1];
          if (Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 5 / Math.max(0.25, vpRef.current.scale)) {
            vd.points.push(pt);
          }
          const anchors =
            vd.points.length >= 3
              ? simplifyPointsToSmoothAnchors(vd.points, 6, true)
              : vd.points.map((p) => createPenAnchor(p.x, p.y, { corner: false }));
          setVectorDraftPreview({ anchors, closed: true, isLiquid: vd.isLiquid });
        } else {
          const anchors = createShapePresetAnchors(
            vd.startDoc.x,
            vd.startDoc.y,
            pt.x,
            pt.y,
            vd.kind
          );
          setVectorDraftPreview({ anchors, closed: true, isLiquid: vd.isLiquid });
        }
        return;
      }

      if (pointTweakDragRef.current && pointTweakDragRef.current.pointerId === e.pointerId) {
        const td = pointTweakDragRef.current;
        const pt = screenToDoc(e.clientX, e.clientY);
        const dx = pt.x - td.startDoc.x;
        const dy = pt.y - td.startDoc.y;
        let nextAnchors: PenAnchor[];
        if (td.mode === 'moveShape') {
          nextAnchors = td.origAnchors.map((a) => ({
            ...a,
            x: a.x + dx,
            y: a.y + dy,
            inX: a.inX + dx,
            inY: a.inY + dy,
            outX: a.outX + dx,
            outY: a.outY + dy,
          }));
        } else {
          nextAnchors = td.origAnchors.map((a, idx) => {
            if (idx !== td.anchorIdx) return a;
            if (td.mode === 'anchor') {
              return {
                ...a,
                x: a.x + dx,
                y: a.y + dy,
                inX: a.inX + dx,
                inY: a.inY + dy,
                outX: a.outX + dx,
                outY: a.outY + dy,
              };
            }
            if (td.mode === 'outHandle') {
              const hx = pt.x;
              const hy = pt.y;
              const breakSym = e.altKey || a.corner;
              return {
                ...a,
                outX: hx,
                outY: hy,
                inX: breakSym ? a.inX : a.x - (hx - a.x),
                inY: breakSym ? a.inY : a.y - (hy - a.y),
              };
            }
            const hx = pt.x;
            const hy = pt.y;
            const breakSym = e.altKey || a.corner;
            return {
              ...a,
              inX: hx,
              inY: hy,
              outX: breakSym ? a.outX : a.x - (hx - a.x),
              outY: breakSym ? a.outY : a.y - (hy - a.y),
            };
          });
        }
        td.lastAnchors = nextAnchors;
        onUpdateVectorAnchors?.(td.shapeId, nextAnchors, false);
        return;
      }

      if (penDragRef.current && penDragRef.current.pointerId === e.pointerId && onChangePenPath) {
        const pd = penDragRef.current;
        const curPen = penPathRef.current;
        if (!curPen || pd.anchorIdx < 0 || pd.anchorIdx >= curPen.anchors.length) return;
        const pt = screenToDoc(e.clientX, e.clientY);
        const dragThresh = 3 / vpRef.current.scale;
        const dist = Math.hypot(pt.x - pd.startDoc.x, pt.y - pd.startDoc.y);
        if (!pd.hasDragged && dist < dragThresh) return;
        pd.hasDragged = true;

        const orig = pd.origAnchor;
        let nextAnchor: PenAnchor = curPen.anchors[pd.anchorIdx];

        if (pd.mode === 'anchor') {
          const dx = pt.x - pd.startDoc.x;
          const dy = pt.y - pd.startDoc.y;
          nextAnchor = {
            ...orig,
            x: orig.x + dx,
            y: orig.y + dy,
            inX: orig.inX + dx,
            inY: orig.inY + dy,
            outX: orig.outX + dx,
            outY: orig.outY + dy,
          };
        } else if (pd.mode === 'new' || pd.mode === 'closeCurve') {
          const dx = pt.x - orig.x;
          const dy = pt.y - orig.y;
          const breakSym = e.altKey;
          nextAnchor = {
            ...orig,
            corner: breakSym,
            outX: pt.x,
            outY: pt.y,
            inX: breakSym ? orig.inX : orig.x - dx,
            inY: breakSym ? orig.inY : orig.y - dy,
          };
        } else if (pd.mode === 'outHandle') {
          const dx = pt.x - orig.x;
          const dy = pt.y - orig.y;
          const breakSym = e.altKey || orig.corner;
          nextAnchor = {
            ...orig,
            corner: breakSym,
            outX: pt.x,
            outY: pt.y,
            inX: breakSym ? orig.inX : orig.x - dx,
            inY: breakSym ? orig.inY : orig.y - dy,
          };
        } else if (pd.mode === 'inHandle') {
          const dx = pt.x - orig.x;
          const dy = pt.y - orig.y;
          const breakSym = e.altKey || orig.corner;
          nextAnchor = {
            ...orig,
            corner: breakSym,
            inX: pt.x,
            inY: pt.y,
            outX: breakSym ? orig.outX : orig.x - dx,
            outY: breakSym ? orig.outY : orig.y - dy,
          };
        }

        const nextAnchors = curPen.anchors.map((a, i) => (i === pd.anchorIdx ? nextAnchor : a));
        onChangePenPath({ anchors: nextAnchors, closed: curPen.closed }, pd.anchorIdx);
        return;
      }

      if (isBarrelPickRef.current || isLongHoldPickRef.current) {
        sampleAtClientWithLoupe(e.clientX, e.clientY, false);
        return;
      }

      // Cancel long-hold eyedropper once pen/pointer moves cleanly into a stroke/selection
      if (longHoldOriginRef.current && longHoldOriginRef.current.pointerId === e.pointerId) {
        const moveDist = Math.hypot(
          e.clientX - longHoldOriginRef.current.clientX,
          e.clientY - longHoldOriginRef.current.clientY
        );
        if (moveDist > 8) {
          clearLongHoldTimer();
        }
      }

      const coalesced =
        typeof e.nativeEvent.getCoalescedEvents === 'function'
          ? e.nativeEvent.getCoalescedEvents()
          : [e.nativeEvent];

      const events = coalesced.length > 0 ? coalesced : [e.nativeEvent];
      const parentButtons = e.buttons || 1;
      const parentPenPressure =
        (e.pointerType === 'pen' || mouseSeenPressureRef.current) && e.pressure > 0.001
          ? clamp(e.pressure, 0.004, 1)
          : lastPenPressureRef.current;
      // Keep mid-stroke React telemetry updates calm (180ms) so App.tsx doesn't stutter Apple Pencil strokes
      if (now - lastTelemetryTimeRef.current >= 180) {
        lastTelemetryTimeRef.current = now;
        const lastEv = events[events.length - 1];
        const teleAng = extractStylusAngles(
          lastEv as PointerEvent & { altitudeAngle?: number; azimuthAngle?: number },
          e.nativeEvent as PointerEvent & { altitudeAngle?: number; azimuthAngle?: number }
        );
        onPointerTelemetry({
          pointerType: mouseSeenPressureRef.current && e.pointerType !== 'pen' ? 'pen' : e.pointerType,
          pressure: normalizePressure(lastEv, false, parentPenPressure, parentButtons),
          tiltX: teleAng.tiltX,
          tiltY: teleAng.tiltY,
          twist: teleAng.twist,
          altitudeAngle: teleAng.altitudeAngle,
          azimuthAngle: teleAng.azimuthAngle,
          active: true,
        });
      }

      if (
        isErasingRef.current ||
        tool === 'brushTool' ||
        tool === 'oilBrush' ||
        tool === 'fanBrush' ||
        tool === 'washBrush' ||
        tool === 'watercolorBrush' ||
        tool === 'eraser'
      ) {
        const isStylusInput = e.pointerType === 'pen' || mouseSeenPressureRef.current;
        if (isStylusInput) strokeWasPenRef.current = true;
        const invScale2 = 1 / Math.max(0.04, vpRef.current.scale * vpRef.current.scale);
        const minBrushDistSq = isStylusInput
          ? Math.max(1.0, 1.44 * invScale2)
          : Math.max(2.25, 3.24 * invScale2);
        const parentAng = extractStylusAngles(e.nativeEvent as PointerEvent & { altitudeAngle?: number; azimuthAngle?: number });
        let latestTipSample: {
          x: number;
          y: number;
          twist: number;
          tiltX: number;
          tiltY: number;
          altitudeAngle: number;
          azimuthAngle: number;
        } | null = null;
        for (const ce of events) {
          const rawPt = screenToDoc(ce.clientX, ce.clientY);
          const rawPr = normalizePressure(ce, false, parentPenPressure, parentButtons);
          const ceAng = extractStylusAngles(
            ce as PointerEvent & { altitudeAngle?: number; azimuthAngle?: number },
            parentAng
          );
          const rawTime = Number.isFinite(ce.timeStamp) && ce.timeStamp > 0 ? ce.timeStamp : e.timeStamp;
          const hasRealP = isStylusInput;

          if (hasRealP && strokePointsRef.current.length > 0 && !strokePointsRef.current[0].hasPressure) {
            for (const spItem of strokePointsRef.current) {
              spItem.hasPressure = true;
            }
          }
          if (
            initialSyntheticPressureRef.current &&
            penSeenPressureRef.current &&
            strokePointsRef.current.length >= 1
          ) {
            initialSyntheticPressureRef.current = false;
            const seededP = clamp(rawPr * 0.72, 0.04, 1);
            strokePointsRef.current[0].pressure = seededP;
            if (hasRealP) {
              stylusFilterRef.current.reset({
                x: strokePointsRef.current[0].x,
                y: strokePointsRef.current[0].y,
                pressure: seededP,
                tiltX: ceAng.tiltX,
                tiltY: ceAng.tiltY,
                twist: ceAng.twist,
                altitudeAngle: ceAng.altitudeAngle,
                azimuthAngle: ceAng.azimuthAngle,
                t: strokePointsRef.current[0].t ?? rawTime,
              });
            }
          }

          const filtered = hasRealP
            ? stylusFilterRef.current.update({
                x: rawPt.x,
                y: rawPt.y,
                pressure: rawPr,
                tiltX: ceAng.tiltX,
                tiltY: ceAng.tiltY,
                twist: ceAng.twist,
                altitudeAngle: ceAng.altitudeAngle,
                azimuthAngle: ceAng.azimuthAngle,
                t: rawTime,
              })
            : {
                x: rawPt.x,
                y: rawPt.y,
                pressure: rawPr,
                tiltX: ceAng.tiltX,
                tiltY: ceAng.tiltY,
                twist: ceAng.twist,
                altitudeAngle: ceAng.altitudeAngle,
                azimuthAngle: ceAng.azimuthAngle,
                t: rawTime,
              };

          latestTipSample = filtered;

          const prev = strokePointsRef.current[strokePointsRef.current.length - 1];
          let pushIt = !prev;
          if (prev) {
            const dx = filtered.x - prev.x;
            const dy = filtered.y - prev.y;
            pushIt = dx * dx + dy * dy >= minBrushDistSq;
          }
          if (pushIt) {
            strokePointsRef.current.push({
              x: filtered.x,
              y: filtered.y,
              pressure: filtered.pressure,
              hasPressure: hasRealP,
              tiltX: filtered.tiltX,
              tiltY: filtered.tiltY,
              twist: filtered.twist,
              altitudeAngle: filtered.altitudeAngle,
              azimuthAngle: filtered.azimuthAngle,
              t: filtered.t,
            });
          }
        }
        // Keep the live GPU tip visualizer glued to the Apple Pencil tip & barrel angle during painting
        if (latestTipSample && !isErasingRef.current && getTipVisualizerMode()) {
          hoverCursorRef.current = {
            x: latestTipSample.x,
            y: latestTipSample.y,
            twist: latestTipSample.twist,
            tiltX: latestTipSample.tiltX,
            tiltY: latestTipSample.tiltY,
            altitudeAngle: latestTipSample.altitudeAngle,
            azimuthAngle: latestTipSample.azimuthAngle,
            active: true,
          };
          syncTipReticle();
        }
        scheduleOverlayDraw(false);
      } else if (tool === 'lasso' || tool === 'smudgeLasso') {
        const isStylusInput = e.pointerType === 'pen' || mouseSeenPressureRef.current;
        if (isStylusInput) strokeWasPenRef.current = true;
        const invScale2 = 1 / Math.max(0.04, vpRef.current.scale * vpRef.current.scale);
        const minLassoDistSq = Math.max(9, 12.25 * invScale2);
        for (const ce of events) {
          const rawPt = screenToDoc(ce.clientX, ce.clientY);
          const rawTime = Number.isFinite(ce.timeStamp) && ce.timeStamp > 0 ? ce.timeStamp : e.timeStamp;
          const filtered = isStylusInput
            ? stylusFilterRef.current.updatePositionOnly(rawPt.x, rawPt.y, rawTime)
            : { x: rawPt.x, y: rawPt.y, t: rawTime };
          const prev = lassoPointsRef.current[lassoPointsRef.current.length - 1];
          if (!prev) {
            lassoPointsRef.current.push({
              x: filtered.x,
              y: filtered.y,
              hasPressure: isStylusInput,
              t: filtered.t,
            });
          } else {
            const dx = filtered.x - prev.x;
            const dy = filtered.y - prev.y;
            if (dx * dx + dy * dy >= minLassoDistSq) {
              lassoPointsRef.current.push({
                x: filtered.x,
                y: filtered.y,
                hasPressure: isStylusInput,
                t: filtered.t,
              });
            }
          }
        }
        scheduleOverlayDraw(true);
      } else if (tool === 'rectMarquee' || tool === 'ellipseMarquee') {
        marqueeCurrRef.current = screenToDoc(e.clientX, e.clientY);
        scheduleOverlayDraw(true);
      } else if (tool === 'tapeTool' && tapeDraftRef.current && tapeDraftRef.current.pointerId === e.pointerId) {
        const draft = tapeDraftRef.current;
        const pt = screenToDoc(e.clientX, e.clientY);
        if (draft.mode === 'strip') {
          draft.points = [draft.points[0], pt];
        } else {
          const invScale2 = 1 / Math.max(0.04, vpRef.current.scale * vpRef.current.scale);
          const minDistSq = Math.max(9, 14 * invScale2);
          for (const ce of events) {
            const cpt = screenToDoc(ce.clientX, ce.clientY);
            const prev = draft.points[draft.points.length - 1];
            const dx = cpt.x - prev.x;
            const dy = cpt.y - prev.y;
            if (dx * dx + dy * dy >= minDistSq) {
              draft.points.push(cpt);
            }
          }
        }
        scheduleOverlayDraw(true);
      }
    };

    const finishPointer = (e: React.PointerEvent<HTMLDivElement>) => {
      const el = containerRef.current;
      if (el) {
        try {
          if (el.hasPointerCapture?.(e.pointerId)) {
            el.releasePointerCapture(e.pointerId);
          }
        } catch {}
      }

      if (e.pointerType === 'touch') {
        touchPointsRef.current.delete(e.pointerId);
        if (touchPointsRef.current.size < 2) {
          pinchLastRef.current = null;
        }
      }

      if (panPointerId.current === e.pointerId) {
        panPointerId.current = null;
        return;
      }

      if (transformDragRef.current?.pointerId === e.pointerId) {
        transformDragRef.current = null;
        return;
      }

      if (puppetDragRef.current?.pointerId === e.pointerId) {
        puppetDragRef.current = null;
        onPuppetDragEnd?.();
        return;
      }

      if (longHoldOriginRef.current?.pointerId === e.pointerId) {
        clearLongHoldTimer();
      }

      if (hoverCommitSwallowPointerIdRef.current === e.pointerId) {
        hoverCommitSwallowPointerIdRef.current = null;
        return;
      }

      if (activePointerId.current !== e.pointerId) return;
      activePointerId.current = null;
      activePointerTypeRef.current = null;

      const upAng = extractStylusAngles(e.nativeEvent as PointerEvent & { altitudeAngle?: number; azimuthAngle?: number });
      onPointerTelemetry({
        pointerType: e.pointerType,
        pressure: 0,
        tiltX: upAng.tiltX,
        tiltY: upAng.tiltY,
        twist: upAng.twist,
        altitudeAngle: upAng.altitudeAngle,
        azimuthAngle: upAng.azimuthAngle,
        active: false,
      });
      if (hoverCursorRef.current && getTipVisualizerMode()) {
        if (e.pointerType === 'pen') {
          const upPt = screenToDoc(e.clientX, e.clientY);
          hoverCursorRef.current = {
            ...hoverCursorRef.current,
            x: upPt.x,
            y: upPt.y,
            active: false,
          };
          syncTipReticle();
        } else {
          hoverCursorRef.current = null;
          syncTipReticle();
        }
      }

      if (floorDragRef.current && floorDragRef.current.pointerId === e.pointerId) {
        floorDragRef.current = null;
        onUpdateFloorLine?.({}, true);
        return;
      }

      if (boneAddDragRef.current && boneAddDragRef.current.pointerId === e.pointerId) {
        const { head, tail, parentId } = boneAddDragRef.current;
        boneAddDragRef.current = null;
        setBoneAddPreview(null);
        if (Math.hypot(tail.x - head.x, tail.y - head.y) >= 10) {
          onAddBone?.(head, tail, parentId);
        }
        return;
      }

      if (bonePoseDragRef.current && bonePoseDragRef.current.pointerId === e.pointerId) {
        const { lastPoses } = bonePoseDragRef.current;
        bonePoseDragRef.current = null;
        onUpdateBonePoseLive?.(lastPoses, true);
        return;
      }

      if (vectorDraftDragRef.current && vectorDraftDragRef.current.pointerId === e.pointerId) {
        const vd = vectorDraftDragRef.current;
        vectorDraftDragRef.current = null;
        const pt = screenToDoc(e.clientX, e.clientY);
        const finalAnchors =
          vd.kind === 'freehand'
            ? simplifyPointsToSmoothAnchors(vd.points, 7.5, true)
            : createShapePresetAnchors(vd.startDoc.x, vd.startDoc.y, pt.x, pt.y, vd.kind);
        setVectorDraftPreview(null);
        if (
          (vd.kind === 'freehand' && vd.points.length >= 3 && finalAnchors.length >= 3) ||
          (vd.kind !== 'freehand' && Math.hypot(pt.x - vd.startDoc.x, pt.y - vd.startDoc.y) >= 10)
        ) {
          onCreateVectorShape?.(finalAnchors, true, vd.isLiquid);
        }
        return;
      }

      if (pointTweakDragRef.current && pointTweakDragRef.current.pointerId === e.pointerId) {
        const td = pointTweakDragRef.current;
        pointTweakDragRef.current = null;
        onUpdateVectorAnchors?.(td.shapeId, td.lastAnchors, true);
        return;
      }

      if (penDragRef.current && penDragRef.current.pointerId === e.pointerId) {
        penDragRef.current = null;
        return;
      }

      if (isBarrelPickRef.current || isLongHoldPickRef.current) {
        sampleAtClientWithLoupe(e.clientX, e.clientY, true);
        isBarrelPickRef.current = false;
        isLongHoldPickRef.current = false;
        return;
      }

      if (overlayRafRef.current !== null) {
        cancelAnimationFrame(overlayRafRef.current);
        overlayRafRef.current = null;
        overlayFullPendingRef.current = false;
      }

      const armPendingClearSafety = () => {
        if (pendingFallbackTimerRef.current !== null) {
          window.clearTimeout(pendingFallbackTimerRef.current);
        }
        pendingFallbackTimerRef.current = window.setTimeout(() => {
          pendingFallbackTimerRef.current = null;
          if (!isRenderingRef.current && hasPendingOverlayRef.current) {
            hasPendingOverlayRef.current = false;
            if (pendingCanvasRef.current) {
              const pctx = pendingCanvasRef.current.getContext('2d');
              pctx?.clearRect(0, 0, pendingCanvasRef.current.width, pendingCanvasRef.current.height);
            }
            redrawOverlay();
          }
        }, 280);
      };

      const ensurePendingCtx = (): CanvasRenderingContext2D | null => {
        if (!pendingCanvasRef.current) {
          pendingCanvasRef.current = document.createElement('canvas');
        }
        const pCan = pendingCanvasRef.current;
        if (pCan.width !== docW) pCan.width = docW;
        if (pCan.height !== docH) pCan.height = docH;
        return pCan.getContext('2d');
      };

      const wasPenStroke = strokeWasPenRef.current;
      const finalDenoisedPressure = stylusFilterRef.current.getLastPressure();
      penSeenPressureRef.current = false;
      mouseSeenPressureRef.current = false;
      initialSyntheticPressureRef.current = false;
      strokeWasPenRef.current = false;
      stylusFilterRef.current.reset();

      if (
        isErasingRef.current ||
        tool === 'brushTool' ||
        tool === 'oilBrush' ||
        tool === 'fanBrush' ||
        tool === 'washBrush' ||
        tool === 'watercolorBrush' ||
        tool === 'eraser'
      ) {
        let pts = strokePointsRef.current;
        const erasing = isErasingRef.current;

        // Guarantee every stroke finishes RIGHT under the exact stylus lift-off tip!
        if (pts.length >= 1 && e.type === 'pointerup') {
          const endPt = screenToDoc(e.clientX, e.clientY);
          const lastPt = pts[pts.length - 1];
          const endDist = Math.hypot(endPt.x - lastPt.x, endPt.y - lastPt.y);
          if (endDist > 0.35 && endDist < docW * 0.4) {
            const endPressure = wasPenStroke
              ? clamp(finalDenoisedPressure * 0.92, 0.04, 1)
              : lastPt.pressure;
            pts = [
              ...pts,
              {
                x: endPt.x,
                y: endPt.y,
                pressure: endPressure,
                hasPressure: lastPt.hasPressure,
                tiltX: lastPt.tiltX,
                tiltY: lastPt.tiltY,
                twist: lastPt.twist,
                altitudeAngle: lastPt.altitudeAngle,
                azimuthAngle: lastPt.azimuthAngle,
                t: e.timeStamp,
              },
            ];
          } else if (endDist <= 0.35 && wasPenStroke && pts.length >= 2) {
            pts = pts.slice();
            pts[pts.length - 1] = {
              ...pts[pts.length - 1],
              x: endPt.x,
              y: endPt.y,
            };
          }
        }

        // Zero-phase interior polish for pen strokes (pins exact start & exact lift-off end!)
        if (wasPenStroke && pts.length >= 3) {
          pts = polishStrokeForRender(pts);
        }

        const needsAsyncBridge =
          !erasing &&
          (tool === 'oilBrush' ||
            tool === 'fanBrush' ||
            tool === 'washBrush' ||
            tool === 'watercolorBrush' ||
            settings.proBrush ||
            settings.oilPro ||
            settings.smudgeMode ||
            settings.oilSmudge ||
            settings.brushMode ||
            (!settings.canvasWetLook && settings.oilWetLook) ||
            Boolean(dirtyColors && dirtyColors.length >= 6));

        if (pts.length >= 1 && needsAsyncBridge) {
          flushBrushPreviewSegments();
          const ov = overlayCanvasRef.current;
          const pctx = ensurePendingCtx();
          if (ov && pctx && ov.width === docW && ov.height === docH) {
            if (!hasPendingOverlayRef.current) pctx.clearRect(0, 0, docW, docH);
            pctx.drawImage(ov, 0, 0);
            hasPendingOverlayRef.current = true;
            armPendingClearSafety();
          }
        }

        strokePointsRef.current = [];
        lastDrawnStrokeIdxRef.current = 0;
        liveStrokeLenRef.current = 0;
        isErasingRef.current = false;
        redrawOverlay();
        if (pts.length >= 1) {
          onBrushStrokeComplete(pts, erasing);
        }
      } else if (tool === 'lasso' || tool === 'smudgeLasso') {
        let pts = lassoPointsRef.current;
        lassoPointsRef.current = [];
        if (wasPenStroke && pts.length >= 1 && e.type === 'pointerup') {
          const endPt = screenToDoc(e.clientX, e.clientY);
          const lastPt = pts[pts.length - 1];
          const endDist = Math.hypot(endPt.x - lastPt.x, endPt.y - lastPt.y);
          if (endDist > 0.5 && endDist < docW * 0.4) {
            pts = [...pts, { x: endPt.x, y: endPt.y, hasPressure: true, t: e.timeStamp }];
          } else if (endDist <= 0.5 && pts.length >= 2) {
            pts = pts.slice();
            pts[pts.length - 1] = { ...pts[pts.length - 1], x: endPt.x, y: endPt.y };
          }
        }
        if (wasPenStroke && pts.length >= 4) {
          pts = polishPositionPath(pts);
        }
        const selMode: 'fill' | 'smudge' =
          tool === 'smudgeLasso' || ((settings.smudgeMode || settings.oilSmudge) && !settings.eraserMode)
            ? 'smudge'
            : 'fill';
        const isWashBridge = selMode === 'fill' && settings.washMode && !settings.proMode && !settings.eraserMode;
        if (pts.length >= 3 && settings.instant && !(settings.eraserMode && selMode !== 'smudge')) {
          const pctx = ensurePendingCtx();
          if (pctx) {
            if (!hasPendingOverlayRef.current) pctx.clearRect(0, 0, docW, docH);
            pctx.save();
            pctx.globalAlpha =
              selMode === 'smudge'
                ? 0.16
                : isWashBridge
                ? clamp((settings.opacity / 100) * 0.36, 0.10, 0.45)
                : clamp((settings.opacity / 100) * 0.55, 0.12, 0.65);
            pctx.fillStyle =
              selMode === 'smudge'
                ? settings.oilSmudge
                  ? '#f59e0b'
                  : settings.wetSmudge
                  ? '#2dd4bf'
                  : '#e6b673'
                : `rgb(${fgColor[0]}, ${fgColor[1]}, ${fgColor[2]})`;
            pctx.beginPath();
            pts.forEach((p, idx) => (idx === 0 ? pctx.moveTo(p.x, p.y) : pctx.lineTo(p.x, p.y)));
            pctx.closePath();
            pctx.fill();
            pctx.restore();
            hasPendingOverlayRef.current = true;
            armPendingClearSafety();
          }
        }
        if (pts.length >= 3) {
          onSelectionComplete({
            type: 'lasso',
            points: pts,
            mode: selMode,
          });
        }
        redrawOverlay();
      } else if (tool === 'rectMarquee' || tool === 'ellipseMarquee') {
        const a = marqueeStartRef.current;
        const b = marqueeCurrRef.current || screenToDoc(e.clientX, e.clientY);
        marqueeStartRef.current = null;
        marqueeCurrRef.current = null;
        if (a) {
          const x = Math.min(a.x, b.x);
          const y = Math.min(a.y, b.y);
          const w = Math.abs(b.x - a.x);
          const h = Math.abs(b.y - a.y);
          const selMode: 'fill' | 'smudge' =
            (settings.smudgeMode || settings.oilSmudge) && !settings.eraserMode ? 'smudge' : 'fill';
          const isWashBridge = selMode === 'fill' && settings.washMode && !settings.proMode && !settings.eraserMode;
          if (w >= 3 && h >= 3 && settings.instant && !(settings.eraserMode && selMode !== 'smudge')) {
            const pctx = ensurePendingCtx();
            if (pctx) {
              if (!hasPendingOverlayRef.current) pctx.clearRect(0, 0, docW, docH);
              pctx.save();
              pctx.globalAlpha =
                selMode === 'smudge'
                  ? 0.16
                  : isWashBridge
                  ? clamp((settings.opacity / 100) * 0.36, 0.10, 0.45)
                  : clamp((settings.opacity / 100) * 0.55, 0.12, 0.65);
              pctx.fillStyle =
                selMode === 'smudge'
                  ? settings.oilSmudge
                    ? '#f59e0b'
                    : settings.wetSmudge
                    ? '#2dd4bf'
                    : '#e6b673'
                  : `rgb(${fgColor[0]}, ${fgColor[1]}, ${fgColor[2]})`;
              pctx.beginPath();
              if (tool === 'ellipseMarquee') {
                pctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
              } else {
                pctx.rect(x, y, w, h);
              }
              pctx.fill();
              pctx.restore();
              hasPendingOverlayRef.current = true;
              armPendingClearSafety();
            }
          }
          if (w >= 3 && h >= 3) {
            onSelectionComplete({
              type: tool === 'ellipseMarquee' ? 'ellipse' : 'rect',
              x,
              y,
              w,
              h,
              mode: selMode,
            });
          }
        }
        redrawOverlay();
      } else if (tool === 'tapeTool' && tapeDraftRef.current && tapeDraftRef.current.pointerId === e.pointerId) {
        const draft = tapeDraftRef.current;
        tapeDraftRef.current = null;
        if (draft.mode === 'outside') {
          if (draft.points.length >= 3) {
            onAddTapeStrip?.({
              id: `tape-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              mode: 'outside',
              points: draft.points,
              width: draft.width,
              seed: draft.seed,
            });
          }
        } else if (draft.points.length >= 2) {
          const totalLen =
            draft.mode === 'strip'
              ? Math.hypot(
                  draft.points[draft.points.length - 1].x - draft.points[0].x,
                  draft.points[draft.points.length - 1].y - draft.points[0].y
                )
              : draft.points.reduce(
                  (acc, p, idx) =>
                    idx === 0 ? 0 : acc + Math.hypot(p.x - draft.points[idx - 1].x, p.y - draft.points[idx - 1].y),
                  0
                );
          if (totalLen >= 8) {
            onAddTapeStrip?.({
              id: `tape-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              mode: draft.mode,
              points: draft.points,
              width: draft.width,
              seed: draft.seed,
            });
          }
        }
        redrawOverlay();
      }
    };

    const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = containerRectRef.current ?? refreshContainerRect();
      if (!rect) return;
      // Smooth exponential wheel zoom scaled gently by deltaY
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      const zoomFactor = Math.exp(-clamp(dy, -120, 120) * 0.0014);
      const sOld = vpRef.current.scale;
      const sNew = clamp(sOld * zoomFactor, 0.15, 6);
      const rx = e.clientX - rect.left;
      const ry = e.clientY - rect.top;
      const tx = rx - ((rx - vpRef.current.tx) / sOld) * sNew;
      const ty = ry - ((ry - vpRef.current.ty) / sOld) * sNew;
      applyViewportLive({ scale: sNew, tx, ty });
    };

    const handlePointerLeave = () => {
      clearHoverDwellTimer();
      if (isHoverDwellPickRef.current) {
        isHoverDwellPickRef.current = false;
        setPickLoupe(null);
      }
      if (isHoverPickRef.current) {
        isHoverPickRef.current = false;
        setPickLoupe(null);
      }
      if (hoverCursorRef.current) {
        hoverCursorRef.current = null;
        syncTipReticle();
      }
      if (penHoverDoc) {
        setPenHoverDoc(null);
      }
      if (puppetHoverShapeId) {
        setPuppetHoverShapeId(null);
      }
    };

    const pickHex = pickLoupe
      ? '#' +
        pickLoupe.color
          .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase()
      : '';
    const loupeX = pickLoupe ? clamp(pickLoupe.x, 44, Math.max(44, pickLoupe.cw - 44)) : 0;
    const loupeY = pickLoupe
      ? pickLoupe.y < 105
        ? Math.min(pickLoupe.ch - 44, pickLoupe.y + 70)
        : pickLoupe.y - 70
      : 0;

    return (
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onLostPointerCapture={finishPointer}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative flex-1 min-w-0 min-h-0 overflow-hidden bg-[#101014] touch-none select-none ${
          spaceDown ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
        }`}
      >
        <div
          ref={stageRef}
          style={{
            transform: `translate3d(${vp.tx}px, ${vp.ty}px, 0) scale(${vp.scale})`,
            transformOrigin: '0 0',
            willChange: 'transform',
            width: docW,
            height: docH,
          }}
          className="relative studio-stage-shadow studio-checker"
        >
          <canvas
            ref={displayCanvasRef}
            width={docW}
            height={docH}
            className={`block w-full h-full pointer-events-none transform-gpu ${
              grayscalePreview ? 'grayscale' : ''
            }`}
          />
          <canvas
            ref={overlayCanvasRef}
            width={docW}
            height={docH}
            className="absolute inset-0 w-full h-full pointer-events-none transform-gpu"
          />
          <canvas
            ref={tapeCanvasRef}
            width={tapeStrips.length > 0 ? docW : 1}
            height={tapeStrips.length > 0 ? docH : 1}
            className={`absolute inset-0 w-full h-full pointer-events-none transition-opacity duration-150 ${
              tapeEnabled && tapeStrips.length > 0 ? 'opacity-100' : 'opacity-0'
            }`}
          />
        </div>

        {/* Interactive Layer Transform / Canvas Crop SVG Overlay (crisp at any zoom, supports expanding outside canvas) */}
        {transformSession && (() => {
          const toScr = (p: Point2D) => ({
            x: vp.tx + p.x * vp.scale,
            y: vp.ty + p.y * vp.scale,
          });

          if (transformSession.kind === 'crop') {
            const c = transformSession.crop;
            const x0 = vp.tx + c.x * vp.scale;
            const y0 = vp.ty + c.y * vp.scale;
            const w = c.w * vp.scale;
            const h = c.h * vp.scale;
            const x1 = x0 + w;
            const y1 = y0 + h;
            const xm = x0 + w * 0.5;
            const ym = y0 + h * 0.5;

            return (
              <svg className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-visible">
                <path
                  d={`M -10000 -10000 H 20000 V 20000 H -10000 Z M ${x0} ${y0} H ${x1} V ${y1} H ${x0} Z`}
                  fill="rgba(8, 8, 12, 0.62)"
                  fillRule="evenodd"
                />
                {/* Rule of thirds guides */}
                <line x1={x0 + w / 3} y1={y0} x2={x0 + w / 3} y2={y1} stroke="rgba(255,255,255,0.22)" strokeWidth={1} />
                <line x1={x0 + (w * 2) / 3} y1={y0} x2={x0 + (w * 2) / 3} y2={y1} stroke="rgba(255,255,255,0.22)" strokeWidth={1} />
                <line x1={x0} y1={y0 + h / 3} x2={x1} y2={y0 + h / 3} stroke="rgba(255,255,255,0.22)" strokeWidth={1} />
                <line x1={x0} y1={y0 + (h * 2) / 3} x2={x1} y2={y0 + (h * 2) / 3} stroke="rgba(255,255,255,0.22)" strokeWidth={1} />

                {/* Crop box frame */}
                <rect x={x0} y={y0} width={w} height={h} fill="none" stroke="#ffffff" strokeWidth={1.75} />

                {/* Corner handles */}
                {[
                  [x0, y0],
                  [x1, y0],
                  [x1, y1],
                  [x0, y1],
                ].map(([hx, hy], idx) => (
                  <circle key={idx} cx={hx} cy={hy} r={6.5} fill="#ffffff" stroke="#4584f3" strokeWidth={2.5} />
                ))}
                {/* Edge handles */}
                <rect x={xm - 12} y={y0 - 3} width={24} height={6} rx={3} fill="#ffffff" stroke="#4584f3" strokeWidth={1.5} />
                <rect x={xm - 12} y={y1 - 3} width={24} height={6} rx={3} fill="#ffffff" stroke="#4584f3" strokeWidth={1.5} />
                <rect x={x0 - 3} y={ym - 12} width={6} height={24} rx={3} fill="#ffffff" stroke="#4584f3" strokeWidth={1.5} />
                <rect x={x1 - 3} y={ym - 12} width={6} height={24} rx={3} fill="#ffffff" stroke="#4584f3" strokeWidth={1.5} />

                {/* Dimensions readout */}
                <g transform={`translate(${xm}, ${Math.max(20, y0 - 12)})`}>
                  <rect x={-48} y={-11} width={96} height={20} rx={5} fill="rgba(20,20,26,0.9)" stroke="#4584f3" strokeWidth={1} />
                  <text
                    x={0}
                    y={3}
                    textAnchor="middle"
                    fill="#eceef2"
                    fontSize={10.5}
                    fontFamily="ui-monospace, monospace"
                    fontWeight={600}
                  >
                    {Math.round(c.w)} × {Math.round(c.h)}
                  </text>
                </g>
              </svg>
            );
          }

          if (transformSession.kind === 'shape' && !transformSession.srcCanvas) {
            return null;
          }

          const tl = toScr(transformSession.quad.tl);
          const tr = toScr(transformSession.quad.tr);
          const br = toScr(transformSession.quad.br);
          const bl = toScr(transformSession.quad.bl);
          const tMid = { x: (tl.x + tr.x) * 0.5, y: (tl.y + tr.y) * 0.5 };
          const rMid = { x: (tr.x + br.x) * 0.5, y: (tr.y + br.y) * 0.5 };
          const bMid = { x: (bl.x + br.x) * 0.5, y: (bl.y + br.y) * 0.5 };
          const lMid = { x: (tl.x + bl.x) * 0.5, y: (tl.y + bl.y) * 0.5 };
          const cen = {
            x: (tl.x + tr.x + br.x + bl.x) * 0.25,
            y: (tl.y + tr.y + br.y + bl.y) * 0.25,
          };
          const upDx = tMid.x - cen.x;
          const upDy = tMid.y - cen.y;
          const upLen = Math.hypot(upDx, upDy) || 1;
          const rotKnob = {
            x: tMid.x + (upDx / upLen) * 28,
            y: tMid.y + (upDy / upLen) * 28,
          };
          const rotAngleDeg = computeQuadAngleDeg(transformSession.quad);
          const rotBadge = {
            x: rotKnob.x + (upDx / upLen) * 18,
            y: rotKnob.y + (upDy / upLen) * 18,
          };

          const warpGridLines: Array<[Point2D, Point2D]> = [];
          if (transformSession.layerSubMode === 'warp') {
            for (const f of [0.333, 0.667]) {
              warpGridLines.push([
                { x: tl.x + (tr.x - tl.x) * f, y: tl.y + (tr.y - tl.y) * f },
                { x: bl.x + (br.x - bl.x) * f, y: bl.y + (br.y - bl.y) * f },
              ]);
              warpGridLines.push([
                { x: tl.x + (bl.x - tl.x) * f, y: tl.y + (bl.y - tl.y) * f },
                { x: tr.x + (br.x - tr.x) * f, y: tr.y + (br.y - tr.y) * f },
              ]);
            }
          }

          return (
            <svg className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-visible">
              <polygon
                points={`${tl.x},${tl.y} ${tr.x},${tr.y} ${br.x},${br.y} ${bl.x},${bl.y}`}
                fill="rgba(69, 132, 243, 0.05)"
                stroke="#4584f3"
                strokeWidth={1.75}
                strokeDasharray="6 4"
              />
              {warpGridLines.map(([a, b], idx) => (
                <line
                  key={idx}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="rgba(122, 176, 255, 0.4)"
                  strokeWidth={1}
                />
              ))}
              {transformSession.layerSubMode === 'scale' && (
                <>
                  <line x1={tMid.x} y1={tMid.y} x2={rotKnob.x} y2={rotKnob.y} stroke="#60a5fa" strokeWidth={1.75} />
                  <circle cx={rotKnob.x} cy={rotKnob.y} r={7.5} fill="#e6b673" stroke="#19191e" strokeWidth={2.2} />
                  {rotAngleDeg !== 0 && (
                    <g transform={`translate(${rotBadge.x}, ${rotBadge.y})`}>
                      <rect x={-20} y={-9} width={40} height={18} rx={4} fill="rgba(19,20,25,0.88)" stroke="rgba(230,182,115,0.55)" strokeWidth={1} />
                      <text
                        x={0}
                        y={3.5}
                        textAnchor="middle"
                        fill="#f3d19e"
                        fontSize={10}
                        fontFamily="ui-monospace, monospace"
                        fontWeight={600}
                      >
                        {rotAngleDeg}°
                      </text>
                    </g>
                  )}
                </>
              )}
              {[tMid, rMid, bMid, lMid].map((m, idx) => (
                <circle key={`m-${idx}`} cx={m.x} cy={m.y} r={4.5} fill="#cfe0ff" stroke="#2c5eb8" strokeWidth={1.8} />
              ))}
              {[tl, tr, br, bl].map((cPt, idx) => (
                <circle
                  key={`c-${idx}`}
                  cx={cPt.x}
                  cy={cPt.y}
                  r={6.5}
                  fill="#ffffff"
                  stroke={transformSession.layerSubMode === 'warp' ? '#e6b673' : '#4584f3'}
                  strokeWidth={2.5}
                />
              ))}
            </svg>
          );
        })()}

        {/* Interactive Pen Tool Bezier / Angular Path SVG Overlay */}
        {!transformSession && tool === 'penTool' && penPath && (() => {
          const toScr = (x: number, y: number) => ({
            x: vp.tx + x * vp.scale,
            y: vp.ty + y * vp.scale,
          });
          const anchors = penPath.anchors;
          let pathD = '';
          if (anchors.length > 0) {
            const p0 = toScr(anchors[0].x, anchors[0].y);
            pathD = `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)}`;
            const segCount = penPath.closed ? anchors.length : anchors.length - 1;
            for (let i = 0; i < segCount; i++) {
              const a = anchors[i];
              const b = anchors[(i + 1) % anchors.length];
              const aOut = toScr(a.outX, a.outY);
              const bIn = toScr(b.inX, b.inY);
              const bEnd = toScr(b.x, b.y);
              if (!anchorHasOutHandle(a) && !anchorHasInHandle(b)) {
                pathD += ` L ${bEnd.x.toFixed(2)} ${bEnd.y.toFixed(2)}`;
              } else {
                pathD += ` C ${aOut.x.toFixed(2)} ${aOut.y.toFixed(2)}, ${bIn.x.toFixed(2)} ${bIn.y.toFixed(2)}, ${bEnd.x.toFixed(2)} ${bEnd.y.toFixed(2)}`;
              }
            }
            if (penPath.closed) pathD += ' Z';
          }

          let rubberD = '';
          let snapCloseTarget = false;
          if (!penPath.closed && anchors.length > 0 && penHoverDoc && !penDragRef.current) {
            const last = anchors[anchors.length - 1];
            const first = anchors[0];
            if (
              anchors.length >= 2 &&
              Math.hypot(penHoverDoc.x - first.x, penHoverDoc.y - first.y) <= 14 / vp.scale
            ) {
              snapCloseTarget = true;
            }
            const endDoc = snapCloseTarget ? first : penHoverDoc;
            const s0 = toScr(last.x, last.y);
            const c1 = toScr(last.outX, last.outY);
            const s1 = toScr(endDoc.x, endDoc.y);
            if (anchorHasOutHandle(last)) {
              rubberD = `M ${s0.x.toFixed(2)} ${s0.y.toFixed(2)} C ${c1.x.toFixed(2)} ${c1.y.toFixed(2)}, ${s1.x.toFixed(2)} ${s1.y.toFixed(2)}, ${s1.x.toFixed(2)} ${s1.y.toFixed(2)}`;
            } else {
              rubberD = `M ${s0.x.toFixed(2)} ${s0.y.toFixed(2)} L ${s1.x.toFixed(2)} ${s1.y.toFixed(2)}`;
            }
          }

          const pathAccent =
            settings.eraserMode
              ? '#ff6b6b'
              : settings.oilSmudge || settings.smudgeMode
              ? '#f59e0b'
              : '#4584f3';

          return (
            <svg className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-visible">
              {pathD && (
                <>
                  <path d={pathD} fill="none" stroke="rgba(12, 14, 20, 0.78)" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" />
                  <path d={pathD} fill="none" stroke={pathAccent} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
                </>
              )}
              {rubberD && (
                <path
                  d={rubberD}
                  fill="none"
                  stroke={snapCloseTarget ? '#34d399' : 'rgba(147, 197, 253, 0.75)'}
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                />
              )}
              {anchors.map((a, idx) => {
                const isSelected = penSelectedIdx === idx;
                const showHandles =
                  isSelected ||
                  (penSelectedIdx !== null && Math.abs(penSelectedIdx - idx) <= 1) ||
                  anchors.length <= 16;
                if (!showHandles) return null;
                const pt = toScr(a.x, a.y);
                const hIn = toScr(a.inX, a.inY);
                const hOut = toScr(a.outX, a.outY);
                const hasIn = anchorHasInHandle(a);
                const hasOut = anchorHasOutHandle(a);
                return (
                  <g key={`h-${a.id}`}>
                    {hasIn && (
                      <>
                        <line x1={pt.x} y1={pt.y} x2={hIn.x} y2={hIn.y} stroke={isSelected ? '#93c5fd' : 'rgba(147, 197, 253, 0.55)'} strokeWidth={1.25} />
                        <circle cx={hIn.x} cy={hIn.y} r={isSelected ? 4.4 : 3.4} fill={a.corner ? '#fbbf24' : '#93c5fd'} stroke="#121318" strokeWidth={1.4} />
                      </>
                    )}
                    {hasOut && (
                      <>
                        <line x1={pt.x} y1={pt.y} x2={hOut.x} y2={hOut.y} stroke={isSelected ? '#93c5fd' : 'rgba(147, 197, 253, 0.55)'} strokeWidth={1.25} />
                        <circle cx={hOut.x} cy={hOut.y} r={isSelected ? 4.4 : 3.4} fill={a.corner ? '#fbbf24' : '#93c5fd'} stroke="#121318" strokeWidth={1.4} />
                      </>
                    )}
                  </g>
                );
              })}
              {anchors.map((a, idx) => {
                const pt = toScr(a.x, a.y);
                const isSelected = penSelectedIdx === idx;
                const isStart = idx === 0;
                const isCornerNode = a.corner && !anchorHasInHandle(a) && !anchorHasOutHandle(a);
                const nodeFill = isSelected ? '#4584f3' : '#ffffff';
                const nodeStroke = isStart && snapCloseTarget ? '#34d399' : '#121318';
                return (
                  <g key={`a-${a.id}`}>
                    {isStart && snapCloseTarget && (
                      <circle cx={pt.x} cy={pt.y} r={10} fill="none" stroke="#34d399" strokeWidth={2} />
                    )}
                    {isCornerNode ? (
                      <rect
                        x={pt.x - (isSelected ? 5 : 4)}
                        y={pt.y - (isSelected ? 5 : 4)}
                        width={isSelected ? 10 : 8}
                        height={isSelected ? 10 : 8}
                        rx={1}
                        fill={nodeFill}
                        stroke={nodeStroke}
                        strokeWidth={1.8}
                      />
                    ) : (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isSelected ? 5.4 : 4.2}
                        fill={nodeFill}
                        stroke={nodeStroke}
                        strokeWidth={1.8}
                      />
                    )}
                  </g>
                );
              })}
            </svg>
          );
        })()}

        {/* Interactive Shape Puppet Tool Edge Control Points SVG Overlay */}
        {!transformSession &&
          (puppetSession || (tool === 'puppetTool' && puppetHoverShapeId)) &&
          (() => {
            const toScr = (p: Point2D) => ({
              x: vp.tx + p.x * vp.scale,
              y: vp.ty + p.y * vp.scale,
            });
            if (puppetSession) {
              const isEnv = Boolean(puppetSession.isEnvelope);
              const accentStroke = isEnv ? '#f59e0b' : '#38bdf8';
              const accentFill = isEnv ? 'rgba(245, 158, 11, 0.045)' : 'rgba(56, 189, 248, 0.04)';
              const handleStroke = isEnv ? '#b45309' : '#0284c7';
              const ghostStroke = isEnv ? 'rgba(252, 211, 77, 0.72)' : 'rgba(125, 211, 252, 0.72)';
              const origScr = puppetSession.origPoints.map(toScr);
              const origPolyStr = origScr.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
              const pts = puppetSession.currPoints.map(toScr);
              const polyStr = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
              return (
                <svg className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-visible">
                  {puppetRefGhost && puppetSession.dirty && origScr.length >= 3 && (
                    <>
                      <polygon
                        points={origPolyStr}
                        fill="none"
                        stroke="rgba(10, 14, 22, 0.58)"
                        strokeWidth={2.6}
                        strokeDasharray="4 3"
                        strokeLinejoin="round"
                      />
                      <polygon
                        points={origPolyStr}
                        fill="none"
                        stroke={ghostStroke}
                        strokeWidth={1.35}
                        strokeDasharray="4 3"
                        strokeLinejoin="round"
                      />
                    </>
                  )}
                  {pts.length >= 2 && (
                    <>
                      <polygon
                        points={polyStr}
                        fill={accentFill}
                        stroke="rgba(10, 14, 22, 0.85)"
                        strokeWidth={3.2}
                        strokeLinejoin="round"
                      />
                      <polygon
                        points={polyStr}
                        fill="none"
                        stroke={accentStroke}
                        strokeWidth={1.75}
                        strokeDasharray={isEnv ? '8 4' : '6 4'}
                        strokeLinejoin="round"
                      />
                    </>
                  )}
                  {pts.map((p, idx) => {
                    const isSel = puppetSession.selectedPointIdx === idx;
                    return (
                      <g key={`pp-${idx}`}>
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={isSel ? 7.2 : 5.8}
                          fill={isSel ? (isEnv ? '#38bdf8' : '#f59e0b') : '#ffffff'}
                          stroke={isSel ? '#111827' : handleStroke}
                          strokeWidth={2.3}
                        />
                        {isSel && (
                          <circle
                            cx={p.x}
                            cy={p.y}
                            r={10.5}
                            fill="none"
                            stroke={isEnv ? 'rgba(56, 189, 248, 0.55)' : 'rgba(245, 158, 11, 0.55)'}
                            strokeWidth={1.5}
                          />
                        )}
                      </g>
                    );
                  })}
                </svg>
              );
            }
            const hovered = puppetShapes.find((s) => s.id === puppetHoverShapeId);
            if (!hovered || hovered.controlPoints.length < 3) return null;
            const pts = hovered.controlPoints.map(toScr);
            const polyStr = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
            return (
              <svg className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-visible">
                <polygon
                  points={polyStr}
                  fill="rgba(56, 189, 248, 0.09)"
                  stroke="rgba(56, 189, 248, 0.85)"
                  strokeWidth={1.75}
                  strokeDasharray="5 4"
                  strokeLinejoin="round"
                />
                {pts.map((p, idx) => (
                  <circle
                    key={`hp-${idx}`}
                    cx={p.x}
                    cy={p.y}
                    r={3.5}
                    fill="#38bdf8"
                    stroke="#0f172a"
                    strokeWidth={1.4}
                  />
                ))}
              </svg>
            );
          })()}

        {/* Interactive Moho-style Bone Skeleton + Smart Bone + Vector/Liquid Points SVG Overlay */}
        {!transformSession &&
          !isPlayingAnimation &&
          showRigOverlay &&
          (rigState || boneAddPreview || vectorDraftPreview) &&
          (() => {
            const toScr = (p: Point2D) => ({
              x: vp.tx + p.x * vp.scale,
              y: vp.ty + p.y * vp.scale,
            });
            const curRig = rigState;
            const curPoses =
              rigPoseOverride ??
              (curRig ? sampleBonePoseAtFrame(curRig.bones, curRig.boneKeyframes, rigFrameIndex) : {});
            const evalMap = curRig ? evaluateSkeleton(curRig.bones, curPoses, true) : new Map();
            const smartEval = curRig ? evaluateSmartBoneDrivers(curRig.bones, curPoses) : null;
            const evalVectors =
              curRig && smartEval ? evaluateVectorsAtFrame(curRig, rigFrameIndex, evalMap, smartEval) : [];

            const showBones =
              (curRig?.bones.length ?? 0) > 0 ||
              boneAddPreview !== null ||
              tool === 'boneAdd' ||
              tool === 'bonePose' ||
              tool === 'boneReparent' ||
              tool === 'boneBind';

            const showVectorPoints =
              tool === 'pointTweak' ||
              tool === 'vectorShape' ||
              tool === 'liquidShape' ||
              Boolean(smartRecordSession);

            const drawBonePolygon = (s0: Point2D, s1: Point2D, widthPx = 9) => {
              const dx = s1.x - s0.x;
              const dy = s1.y - s0.y;
              const len = Math.hypot(dx, dy);
              if (len < 2) return `${s0.x},${s0.y}`;
              const ux = dx / len;
              const uy = dy / len;
              const px = -uy;
              const py = ux;
              const neck = Math.min(len * 0.28, 16);
              const w = Math.min(widthPx, Math.max(4, len * 0.16));
              const bL = { x: s0.x + ux * neck + px * w, y: s0.y + uy * neck + py * w };
              const bR = { x: s0.x + ux * neck - px * w, y: s0.y + uy * neck - py * w };
              return `${s0.x.toFixed(1)},${s0.y.toFixed(1)} ${bL.x.toFixed(1)},${bL.y.toFixed(1)} ${s1.x.toFixed(1)},${s1.y.toFixed(1)} ${bR.x.toFixed(1)},${bR.y.toFixed(1)}`;
            };

            return (
              <svg className="pointer-events-none absolute inset-0 w-full h-full z-10 overflow-visible">
                {/* Vector Draft Preview */}
                {vectorDraftPreview && vectorDraftPreview.anchors.length >= 2 && (() => {
                  const first = toScr(vectorDraftPreview.anchors[0]);
                  let d = `M ${first.x.toFixed(1)} ${first.y.toFixed(1)}`;
                  const sc = vectorDraftPreview.closed ? vectorDraftPreview.anchors.length : vectorDraftPreview.anchors.length - 1;
                  for (let i = 0; i < sc; i++) {
                    const a = vectorDraftPreview.anchors[i];
                    const b = vectorDraftPreview.anchors[(i + 1) % vectorDraftPreview.anchors.length];
                    const aO = toScr({ x: a.outX, y: a.outY });
                    const bI = toScr({ x: b.inX, y: b.inY });
                    const bE = toScr(b);
                    d += ` C ${aO.x.toFixed(1)} ${aO.y.toFixed(1)}, ${bI.x.toFixed(1)} ${bI.y.toFixed(1)}, ${bE.x.toFixed(1)} ${bE.y.toFixed(1)}`;
                  }
                  if (vectorDraftPreview.closed) d += ' Z';
                  return (
                    <path
                      d={d}
                      fill={vectorDraftPreview.isLiquid ? 'rgba(56, 189, 248, 0.16)' : 'rgba(69, 132, 243, 0.14)'}
                      stroke={vectorDraftPreview.isLiquid ? '#38bdf8' : '#60a5fa'}
                      strokeWidth={1.8}
                      strokeDasharray="5 4"
                    />
                  );
                })()}

                {/* Editable Vector & Liquid Curve Anchors Overlay */}
                {showVectorPoints &&
                  evalVectors.map((sh) => {
                    const isSel = sh.id === selectedVectorShapeId;
                    if (sh.anchors.length < 2) return null;
                    const s0 = toScr(sh.anchors[0]);
                    let d = `M ${s0.x.toFixed(1)} ${s0.y.toFixed(1)}`;
                    const segCount = sh.closed ? sh.anchors.length : sh.anchors.length - 1;
                    for (let i = 0; i < segCount; i++) {
                      const a = sh.anchors[i];
                      const b = sh.anchors[(i + 1) % sh.anchors.length];
                      const aOut = toScr({ x: a.outX, y: a.outY });
                      const bIn = toScr({ x: b.inX, y: b.inY });
                      const bEnd = toScr(b);
                      d += ` C ${aOut.x.toFixed(1)} ${aOut.y.toFixed(1)}, ${bIn.x.toFixed(1)} ${bIn.y.toFixed(1)}, ${bEnd.x.toFixed(1)} ${bEnd.y.toFixed(1)}`;
                    }
                    if (sh.closed) d += ' Z';
                    return (
                      <g key={`vec-${sh.id}`}>
                        <path
                          d={d}
                          fill="none"
                          stroke={isSel ? (sh.isLiquid ? '#38bdf8' : '#f59e0b') : 'rgba(148, 163, 184, 0.45)'}
                          strokeWidth={isSel ? 1.85 : 1.15}
                          strokeDasharray={sh.isLiquid ? '4 3' : undefined}
                        />
                        {isSel &&
                          sh.anchors.map((a, idx) => {
                            const ptS = toScr(a);
                            const isPtSel = idx === selectedVectorAnchorIdx;
                            const hInS = toScr({ x: a.inX, y: a.inY });
                            const hOutS = toScr({ x: a.outX, y: a.outY });
                            return (
                              <g key={`va-${sh.id}-${idx}`}>
                                {anchorHasInHandle(a) && (
                                  <>
                                    <line x1={ptS.x} y1={ptS.y} x2={hInS.x} y2={hInS.y} stroke="#93c5fd" strokeWidth={1.1} />
                                    <circle cx={hInS.x} cy={hInS.y} r={3.5} fill="#93c5fd" stroke="#0f172a" strokeWidth={1.2} />
                                  </>
                                )}
                                {anchorHasOutHandle(a) && (
                                  <>
                                    <line x1={ptS.x} y1={ptS.y} x2={hOutS.x} y2={hOutS.y} stroke="#93c5fd" strokeWidth={1.1} />
                                    <circle cx={hOutS.x} cy={hOutS.y} r={3.5} fill="#93c5fd" stroke="#0f172a" strokeWidth={1.2} />
                                  </>
                                )}
                                <circle
                                  cx={ptS.x}
                                  cy={ptS.y}
                                  r={isPtSel ? 5.6 : 4.2}
                                  fill={isPtSel ? '#f59e0b' : '#ffffff'}
                                  stroke="#0f172a"
                                  strokeWidth={1.8}
                                />
                              </g>
                            );
                          })}
                      </g>
                    );
                  })}

                {/* Bone Hierarchy Connectors + Tapered Moho Bones */}
                {showBones &&
                  curRig?.bones.map((node) => {
                    const eb = evalMap.get(node.id);
                    if (!eb) return null;
                    const s0 = toScr(eb.worldStart);
                    const s1 = toScr(eb.worldEnd);
                    const isSel = node.id === selectedBoneId;
                    const isRecordingSmart = smartRecordSession?.boneId === node.id;
                    const strokeCol = isRecordingSmart
                      ? '#f43f5e'
                      : isSel
                      ? '#38bdf8'
                      : eb.isSmartBone
                      ? '#f59e0b'
                      : eb.color || '#cbd5e1';
                    const fillCol = isRecordingSmart
                      ? 'rgba(244, 63, 94, 0.28)'
                      : isSel
                      ? 'rgba(56, 189, 248, 0.28)'
                      : eb.isSmartBone
                      ? 'rgba(245, 158, 11, 0.24)'
                      : 'rgba(148, 163, 184, 0.18)';

                    const parentEval = node.parentId ? evalMap.get(node.parentId) : null;
                    const pEnd = parentEval ? toScr(parentEval.worldEnd) : null;
                    const offsetConnector =
                      pEnd && Math.hypot(pEnd.x - s0.x, pEnd.y - s0.y) > 4;

                    return (
                      <g key={`bone-${node.id}`}>
                        {offsetConnector && pEnd && (
                          <line
                            x1={pEnd.x}
                            y1={pEnd.y}
                            x2={s0.x}
                            y2={s0.y}
                            stroke="rgba(148, 163, 184, 0.55)"
                            strokeWidth={1.2}
                            strokeDasharray="4 4"
                          />
                        )}
                        {eb.isSmartBone && (
                          <circle
                            cx={s0.x}
                            cy={s0.y}
                            r={16}
                            fill="none"
                            stroke={isRecordingSmart ? '#f43f5e' : 'rgba(245, 158, 11, 0.65)'}
                            strokeWidth={1.5}
                            strokeDasharray="3 3"
                          />
                        )}
                        <polygon
                          points={drawBonePolygon(s0, s1, isSel ? 10 : 8.5)}
                          fill={fillCol}
                          stroke="rgba(10, 12, 18, 0.85)"
                          strokeWidth={3.1}
                          strokeLinejoin="round"
                        />
                        <polygon
                          points={drawBonePolygon(s0, s1, isSel ? 10 : 8.5)}
                          fill="none"
                          stroke={strokeCol}
                          strokeWidth={1.7}
                          strokeLinejoin="round"
                        />
                        <circle
                          cx={s0.x}
                          cy={s0.y}
                          r={isSel ? 5.2 : 4.2}
                          fill={eb.pinned ? '#f43f5e' : '#ffffff'}
                          stroke="#0f172a"
                          strokeWidth={1.8}
                        />
                        <circle
                          cx={s1.x}
                          cy={s1.y}
                          r={isSel ? 4.4 : 3.2}
                          fill={strokeCol}
                          stroke="#0f172a"
                          strokeWidth={1.5}
                        />
                      </g>
                    );
                  })}

                {/* Bone Pose Tool Transform Gizmo (Move Center + Rotate Ring) */}
                {tool === 'bonePose' && selectedBoneId && (() => {
                  const selEb = evalMap.get(selectedBoneId);
                  if (!selEb) return null;
                  const s0 = toScr(selEb.worldStart);
                  const s1 = toScr(selEb.worldEnd);
                  const boneLenPx = Math.hypot(s1.x - s0.x, s1.y - s0.y);
                  const ringR = Math.max(26, Math.min(72, Math.round(boneLenPx * 0.55)));
                  const ang = selEb.worldAngleRad;
                  const restAng = selEb.restWorldAngleRad;
                  const knob = {
                    x: s0.x + Math.cos(ang) * ringR,
                    y: s0.y + Math.sin(ang) * ringR,
                  };
                  const restTick0 = {
                    x: s0.x + Math.cos(restAng) * (ringR - 4),
                    y: s0.y + Math.sin(restAng) * (ringR - 4),
                  };
                  const restTick1 = {
                    x: s0.x + Math.cos(restAng) * (ringR + 4),
                    y: s0.y + Math.sin(restAng) * (ringR + 4),
                  };
                  const poseDeg = Math.round(((curPoses[selectedBoneId]?.rotationRad ?? 0) * 180) / Math.PI);
                  const rigStopped = curRig ? isBoneRigStoppedAtFrame(curRig, rigFrameIndex) : false;

                  return (
                    <g>
                      {/* Outer Rotate Ring */}
                      <circle
                        cx={s0.x}
                        cy={s0.y}
                        r={ringR}
                        fill="none"
                        stroke="rgba(10, 12, 18, 0.72)"
                        strokeWidth={4}
                      />
                      <circle
                        cx={s0.x}
                        cy={s0.y}
                        r={ringR}
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth={1.7}
                        strokeDasharray="6 4"
                      />
                      {/* Rest Angle Reference Tick */}
                      <line
                        x1={restTick0.x}
                        y1={restTick0.y}
                        x2={restTick1.x}
                        y2={restTick1.y}
                        stroke="rgba(255, 255, 255, 0.65)"
                        strokeWidth={1.6}
                      />
                      {/* Rotate Arm + Knob */}
                      <line
                        x1={s0.x}
                        y1={s0.y}
                        x2={knob.x}
                        y2={knob.y}
                        stroke="rgba(56, 189, 248, 0.7)"
                        strokeWidth={1.5}
                      />
                      <circle
                        cx={knob.x}
                        cy={knob.y}
                        r={6.2}
                        fill="#38bdf8"
                        stroke="#0f172a"
                        strokeWidth={2}
                      />
                      {/* Center Move Crosshair Handle */}
                      <circle
                        cx={s0.x}
                        cy={s0.y}
                        r={12}
                        fill="rgba(16, 185, 129, 0.16)"
                        stroke="#34d399"
                        strokeWidth={1.6}
                      />
                      <line x1={s0.x - 8} y1={s0.y} x2={s0.x + 8} y2={s0.y} stroke="#34d399" strokeWidth={1.8} />
                      <line x1={s0.x} y1={s0.y - 8} x2={s0.x} y2={s0.y + 8} stroke="#34d399" strokeWidth={1.8} />
                      <circle cx={s0.x} cy={s0.y} r={3.6} fill="#ffffff" stroke="#0f172a" strokeWidth={1.5} />

                      {/* Live Angle & Key Stop Badge */}
                      <g transform={`translate(${(s0.x + ringR + 10).toFixed(1)}, ${(s0.y - 12).toFixed(1)})`}>
                        <rect
                          x={0}
                          y={0}
                          width={rigStopped ? 88 : 42}
                          height={18}
                          rx={4}
                          fill="rgba(15, 18, 26, 0.9)"
                          stroke={rigStopped ? '#f59e0b' : '#38bdf8'}
                          strokeWidth={1}
                        />
                        <text
                          x={6}
                          y={12.5}
                          fontSize={9.5}
                          fontWeight={700}
                          fill="#e2e8f0"
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        >
                          {`${poseDeg >= 0 ? '+' : ''}${poseDeg}°${rigStopped ? ' HOLD' : ''}`}
                        </text>
                      </g>
                    </g>
                  );
                })()}

                {/* Live Add-Bone Rubber Band Preview */}
                {boneAddPreview && (() => {
                  const s0 = toScr(boneAddPreview.head);
                  const s1 = toScr(boneAddPreview.tail);
                  return (
                    <g>
                      <polygon
                        points={drawBonePolygon(s0, s1, 9.5)}
                        fill="rgba(56, 189, 248, 0.25)"
                        stroke="#38bdf8"
                        strokeWidth={1.8}
                        strokeDasharray="5 3"
                      />
                      <circle cx={s0.x} cy={s0.y} r={4.5} fill="#ffffff" stroke="#0284c7" strokeWidth={2} />
                      <circle cx={s1.x} cy={s1.y} r={3.6} fill="#38bdf8" stroke="#0f172a" strokeWidth={1.5} />
                    </g>
                  );
                })()}

                {/* Interactive Liquid Gravity & Floor Line */}
                {curRig?.floorLine?.enabled && (() => {
                  const fl = curRig.floorLine;
                  const f0 = toScr({ x: fl.x1, y: fl.y1 });
                  const f1 = toScr({ x: fl.x2, y: fl.y2 });
                  const mx = (f0.x + f1.x) * 0.5;
                  const my = (f0.y + f1.y) * 0.5;
                  const accent = fl.bodyMode === 'soft' ? '#2dd4bf' : '#f59e0b';
                  const dx = f1.x - f0.x;
                  const dy = f1.y - f0.y;
                  const len = Math.max(1, Math.hypot(dx, dy));
                  let nx = -dy / len;
                  let ny = dx / len;
                  if (ny < 0) {
                    nx = -nx;
                    ny = -ny;
                  }
                  const gTip = { x: mx + nx * 18, y: my + ny * 18 };
                  return (
                    <g>
                      <polygon
                        points={`${f0.x.toFixed(1)},${f0.y.toFixed(1)} ${f1.x.toFixed(1)},${f1.y.toFixed(1)} ${(f1.x + nx * 24).toFixed(1)},${(f1.y + ny * 24).toFixed(1)} ${(f0.x + nx * 24).toFixed(1)},${(f0.y + ny * 24).toFixed(1)}`}
                        fill={fl.bodyMode === 'soft' ? 'rgba(45, 212, 191, 0.08)' : 'rgba(245, 158, 11, 0.08)'}
                      />
                      <line
                        x1={f0.x}
                        y1={f0.y}
                        x2={f1.x}
                        y2={f1.y}
                        stroke="rgba(10, 12, 18, 0.85)"
                        strokeWidth={4.2}
                        strokeLinecap="round"
                      />
                      <line
                        x1={f0.x}
                        y1={f0.y}
                        x2={f1.x}
                        y2={f1.y}
                        stroke={accent}
                        strokeWidth={2}
                        strokeDasharray="7 4"
                        strokeLinecap="round"
                      />
                      <line
                        x1={mx}
                        y1={my}
                        x2={gTip.x}
                        y2={gTip.y}
                        stroke={accent}
                        strokeWidth={1.6}
                      />
                      <rect
                        x={mx - 38}
                        y={my - 20}
                        width={76}
                        height={15}
                        rx={4}
                        fill="rgba(15, 18, 26, 0.88)"
                        stroke={accent}
                        strokeWidth={1}
                      />
                      <text
                        x={mx}
                        y={my - 9.5}
                        textAnchor="middle"
                        fontSize={8.5}
                        fontWeight={700}
                        fill={accent}
                        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      >
                        {fl.bodyMode === 'soft' ? 'SOFT FLOOR' : 'RIGID FLOOR'}
                      </text>
                      <circle cx={f0.x} cy={f0.y} r={5.5} fill="#ffffff" stroke={accent} strokeWidth={2} />
                      <circle cx={f1.x} cy={f1.y} r={5.5} fill="#ffffff" stroke={accent} strokeWidth={2} />
                    </g>
                  );
                })()}
              </svg>
            );
          })()}

        {/* Live S Pen Long-Hold / Eyedropper Color Loupe */}
        {pickLoupe && (
          <>
            {pickLoupe.dirtyRibbon ? (
              <div
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.85)]"
                style={{
                  left: pickLoupe.x,
                  top: pickLoupe.y,
                  width: `${Math.min(104, Math.max(20, Math.round(pickLoupe.patchDiameterPx ?? 32)))}px`,
                  height: `${Math.min(104, Math.max(20, Math.round(pickLoupe.patchDiameterPx ?? 32)))}px`,
                }}
              />
            ) : (
              <div
                className="pointer-events-none absolute -ml-[7px] -mt-[7px] w-[14px] h-[14px] rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.85)]"
                style={{ left: pickLoupe.x, top: pickLoupe.y }}
              />
            )}
            <div
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1"
              style={{ left: loupeX, top: loupeY }}
            >
              <div className="w-[54px] h-[54px] rounded-full overflow-hidden border-[3px] border-white shadow-[0_6px_20px_rgba(0,0,0,0.75)] ring-1 ring-black/70 flex flex-col">
                <div
                  className="w-full h-1/2"
                  style={
                    pickLoupe.dirtyRibbon
                      ? { background: dirtyRibbonToGradient(pickLoupe.dirtyRibbon) }
                      : {
                          backgroundColor: `rgb(${pickLoupe.color[0]}, ${pickLoupe.color[1]}, ${pickLoupe.color[2]})`,
                        }
                  }
                />
                <div
                  className="w-full h-1/2 border-t border-black/25"
                  style={{
                    backgroundColor: `rgb(${pickLoupe.prevColor[0]}, ${pickLoupe.prevColor[1]}, ${pickLoupe.prevColor[2]})`,
                  }}
                />
              </div>
              {pickLoupe.dirtyRibbon ? (
                <div className="px-1.5 py-0.5 rounded bg-[#141418]/92 border border-[#e08b4f]/80 flex items-center gap-1 shadow">
                  <span
                    className="w-6 h-2 rounded-[2px] border border-white/40"
                    style={{ background: dirtyRibbonToGradient(pickLoupe.dirtyRibbon) }}
                  />
                  <span className="text-[9px] font-mono tabular-nums text-[#ffe1c6]">DIRTY</span>
                </div>
              ) : (
                <span className="px-1.5 py-0.5 rounded bg-[#141418]/90 border border-[#343440] text-[10px] font-mono tabular-nums text-[#eceef2] shadow">
                  {pickHex}
                </span>
              )}
              {pickLoupe.isHoverPreview && (
                <span className="px-1.5 py-0.5 rounded bg-[#0d9488]/95 border border-[#5eead4]/70 text-[9px] font-semibold text-white shadow">
                  Tap to commit
                </span>
              )}
            </div>
          </>
        )}

        {/* GPU-composited live rotated tip visualizer (zero React rerenders; works on iPad hover, painting & lift-off) */}
        <div
          ref={tipReticleWrapRef}
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 z-20 will-change-transform opacity-0 transition-opacity duration-75"
        >
          <svg
            ref={tipReticleSvgRef}
            className="block w-full h-full overflow-visible"
          />
        </div>

        {/* Live Edge Canvas Resize Controls (active whenever the Resize toggle is ON) */}
        {liveResizeActive && !transformSession && (() => {
          const rx = liveResizeDraft ? liveResizeDraft.x : 0;
          const ry = liveResizeDraft ? liveResizeDraft.y : 0;
          const rw = liveResizeDraft ? liveResizeDraft.w : docW;
          const rh = liveResizeDraft ? liveResizeDraft.h : docH;

          const x0 = vp.tx + rx * vp.scale;
          const y0 = vp.ty + ry * vp.scale;
          const sw = rw * vp.scale;
          const sh = rh * vp.scale;
          const x1 = x0 + sw;
          const y1 = y0 + sh;
          const xm = x0 + sw * 0.5;
          const ym = y0 + sh * 0.5;

          const origX0 = vp.tx;
          const origY0 = vp.ty;
          const origW = docW * vp.scale;
          const origH = docH * vp.scale;
          const isDragging = Boolean(liveResizeDraft);
          const deltaW = Math.round(rw - docW);
          const deltaH = Math.round(rh - docH);

          type EdgeHandle = 't' | 'b' | 'l' | 'r' | 'tl' | 'tr' | 'bl' | 'br';
          const handleToAnchor = (
            h: EdgeHandle
          ): 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br' => {
            switch (h) {
              case 'r':
                return 'ml';
              case 'l':
                return 'mr';
              case 'b':
                return 'tc';
              case 't':
                return 'bc';
              case 'tl':
                return 'br';
              case 'tr':
                return 'bl';
              case 'bl':
                return 'tr';
              case 'br':
                return 'tl';
            }
          };

          const startDrag = (handle: EdgeHandle) => (e: React.PointerEvent<HTMLDivElement>) => {
            e.preventDefault();
            e.stopPropagation();
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {}
            liveResizeDragRef.current = {
              handle,
              startClientX: e.clientX,
              startClientY: e.clientY,
              startW: docW,
              startH: docH,
              curX: 0,
              curY: 0,
              curW: docW,
              curH: docH,
            };
            setLiveResizeDraft({ handle, x: 0, y: 0, w: docW, h: docH });
          };

          const moveDrag = (e: React.PointerEvent<HTMLDivElement>) => {
            const d = liveResizeDragRef.current;
            if (!d) return;
            e.preventDefault();
            e.stopPropagation();
            const scale = Math.max(0.05, vpRef.current.scale);
            const dxDoc = (e.clientX - d.startClientX) / scale;
            const dyDoc = (e.clientY - d.startClientY) / scale;

            let nx = 0;
            let ny = 0;
            let nw = d.startW;
            let nh = d.startH;

            if (d.handle.includes('r')) {
              nw = clamp(Math.round(d.startW + dxDoc), 64, 4096);
            }
            if (d.handle.includes('l')) {
              nw = clamp(Math.round(d.startW - dxDoc), 64, 4096);
              nx = d.startW - nw;
            }
            if (d.handle.includes('b')) {
              nh = clamp(Math.round(d.startH + dyDoc), 64, 4096);
            }
            if (d.handle.includes('t')) {
              nh = clamp(Math.round(d.startH - dyDoc), 64, 4096);
              ny = d.startH - nh;
            }

            d.curX = nx;
            d.curY = ny;
            d.curW = nw;
            d.curH = nh;
            setLiveResizeDraft({ handle: d.handle, x: nx, y: ny, w: nw, h: nh });
          };

          const endDrag = (commit: boolean) => (e: React.PointerEvent<HTMLDivElement>) => {
            const d = liveResizeDragRef.current;
            if (!d) return;
            e.preventDefault();
            e.stopPropagation();
            try {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            } catch {}
            liveResizeDragRef.current = null;
            setLiveResizeDraft(null);
            if (commit && (d.curW !== d.startW || d.curH !== d.startH)) {
              onCommitLiveResize?.(d.curW, d.curH, liveResizeMode, handleToAnchor(d.handle));
            }
          };

          const stripThick = 24;
          const cornerHit = 34;

          return (
            <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
              {/* Crisp live preview frame & guides */}
              <svg className="pointer-events-none absolute inset-0 w-full h-full overflow-visible">
                {isDragging && liveResizeMode === 'canvas' && (
                  <path
                    d={`M -10000 -10000 H 20000 V 20000 H -10000 Z M ${x0} ${y0} H ${x1} V ${y1} H ${x0} Z`}
                    fill="rgba(8, 8, 12, 0.48)"
                    fillRule="evenodd"
                  />
                )}
                {isDragging && (
                  <rect
                    x={origX0}
                    y={origY0}
                    width={origW}
                    height={origH}
                    fill="none"
                    stroke="rgba(255,255,255,0.45)"
                    strokeWidth={1.25}
                    strokeDasharray="6 5"
                  />
                )}
                {isDragging && liveResizeMode === 'scale' && (
                  <rect
                    x={x0}
                    y={y0}
                    width={sw}
                    height={sh}
                    fill="rgba(69,132,243,0.12)"
                  />
                )}
                {/* Active canvas border */}
                <rect
                  x={x0}
                  y={y0}
                  width={sw}
                  height={sh}
                  fill="none"
                  stroke="#4584f3"
                  strokeWidth={isDragging ? 2.25 : 1.75}
                />
                {/* Corner dots */}
                {[
                  [x0, y0],
                  [x1, y0],
                  [x1, y1],
                  [x0, y1],
                ].map(([hx, hy], idx) => (
                  <circle
                    key={idx}
                    cx={hx}
                    cy={hy}
                    r={6.5}
                    fill="#ffffff"
                    stroke="#4584f3"
                    strokeWidth={2.5}
                  />
                ))}
                {/* Edge pill grips */}
                <rect x={xm - 18} y={y0 - 4} width={36} height={8} rx={4} fill="#ffffff" stroke="#4584f3" strokeWidth={1.75} />
                <rect x={xm - 18} y={y1 - 4} width={36} height={8} rx={4} fill="#ffffff" stroke="#4584f3" strokeWidth={1.75} />
                <rect x={x0 - 4} y={ym - 18} width={8} height={36} rx={4} fill="#ffffff" stroke="#4584f3" strokeWidth={1.75} />
                <rect x={x1 - 4} y={ym - 18} width={8} height={36} rx={4} fill="#ffffff" stroke="#4584f3" strokeWidth={1.75} />
              </svg>

              {/* Live drag dimensions badge right next to the active box */}
              {isDragging && (
                <div
                  style={{
                    left: `${Math.round(xm)}px`,
                    top: `${Math.round(Math.max(60, y0 - 20))}px`,
                  }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-full px-2.5 py-1 rounded-lg bg-[#141418]/95 border border-[#4584f3] shadow-xl flex items-center gap-2 whitespace-nowrap"
                >
                  <span className="text-[11px] font-mono font-semibold tabular-nums text-white">
                    {Math.round(rw)} × {Math.round(rh)} px
                  </span>
                  {(deltaW !== 0 || deltaH !== 0) && (
                    <span className="text-[10px] font-mono tabular-nums text-[#8ab4ff]">
                      ({deltaW >= 0 ? `+${deltaW}` : deltaW}, {deltaH >= 0 ? `+${deltaH}` : deltaH})
                    </span>
                  )}
                </div>
              )}

              {/* Generous edge drag strips (positioned slightly outside edge so drawing near edges stays natural) */}
              <div
                onPointerDown={startDrag('t')}
                onPointerMove={moveDrag}
                onPointerUp={endDrag(true)}
                onPointerCancel={endDrag(false)}
                title="Drag top edge to resize canvas"
                style={{
                  left: `${x0 + cornerHit * 0.5}px`,
                  top: `${y0 - stripThick * 0.72}px`,
                  width: `${Math.max(24, sw - cornerHit)}px`,
                  height: `${stripThick}px`,
                  touchAction: 'none',
                }}
                className="pointer-events-auto absolute cursor-ns-resize"
              />
              <div
                onPointerDown={startDrag('b')}
                onPointerMove={moveDrag}
                onPointerUp={endDrag(true)}
                onPointerCancel={endDrag(false)}
                title="Drag bottom edge to resize canvas"
                style={{
                  left: `${x0 + cornerHit * 0.5}px`,
                  top: `${y1 - stripThick * 0.28}px`,
                  width: `${Math.max(24, sw - cornerHit)}px`,
                  height: `${stripThick}px`,
                  touchAction: 'none',
                }}
                className="pointer-events-auto absolute cursor-ns-resize"
              />
              <div
                onPointerDown={startDrag('l')}
                onPointerMove={moveDrag}
                onPointerUp={endDrag(true)}
                onPointerCancel={endDrag(false)}
                title="Drag left edge to resize canvas"
                style={{
                  left: `${x0 - stripThick * 0.72}px`,
                  top: `${y0 + cornerHit * 0.5}px`,
                  width: `${stripThick}px`,
                  height: `${Math.max(24, sh - cornerHit)}px`,
                  touchAction: 'none',
                }}
                className="pointer-events-auto absolute cursor-ew-resize"
              />
              <div
                onPointerDown={startDrag('r')}
                onPointerMove={moveDrag}
                onPointerUp={endDrag(true)}
                onPointerCancel={endDrag(false)}
                title="Drag right edge to resize canvas"
                style={{
                  left: `${x1 - stripThick * 0.28}px`,
                  top: `${y0 + cornerHit * 0.5}px`,
                  width: `${stripThick}px`,
                  height: `${Math.max(24, sh - cornerHit)}px`,
                  touchAction: 'none',
                }}
                className="pointer-events-auto absolute cursor-ew-resize"
              />

              {/* Generous corner drag targets */}
              {(
                [
                  ['tl', x0, y0, 'cursor-nwse-resize'],
                  ['tr', x1, y0, 'cursor-nesw-resize'],
                  ['bl', x0, y1, 'cursor-nesw-resize'],
                  ['br', x1, y1, 'cursor-nwse-resize'],
                ] as const
              ).map(([id, cx, cy, cursorCls]) => (
                <div
                  key={id}
                  onPointerDown={startDrag(id)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag(true)}
                  onPointerCancel={endDrag(false)}
                  title="Drag corner to resize canvas"
                  style={{
                    left: `${cx - cornerHit * 0.5}px`,
                    top: `${cy - cornerHit * 0.5}px`,
                    width: `${cornerHit}px`,
                    height: `${cornerHit}px`,
                    touchAction: 'none',
                  }}
                  className={`pointer-events-auto absolute ${cursorCls}`}
                />
              ))}

              {/* Floating live resize bar (front green Done tick, Bounds/Scale toggle, Size modal trigger) */}
              <div
                className="pointer-events-auto absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-1.5 py-1 rounded-xl bg-[#18181f]/95 border border-[#343440] shadow-2xl whitespace-nowrap"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={onCloseLiveResize}
                  title="Done resizing"
                  aria-label="Done resizing"
                  className="h-7 px-2 rounded-lg bg-[#22c55e] hover:bg-[#16a34a] text-[#052e16] font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.75]" />
                  <span>Done</span>
                </button>
                <div className="h-4 w-px bg-[#343440]" />
                <span className="px-1 text-[11px] font-mono tabular-nums text-[#eceef2]">
                  {Math.round(rw)} × {Math.round(rh)}
                </span>
                <div className="flex items-center rounded-lg bg-[#24242b] p-0.5 border border-[#343440]">
                  <button
                    type="button"
                    onClick={() => onLiveResizeModeChange?.('canvas')}
                    className={`h-6 px-2 rounded-md text-[10.5px] font-medium cursor-pointer transition-colors ${
                      liveResizeMode === 'canvas'
                        ? 'bg-[#4584f3] text-white'
                        : 'text-[#989aa6] hover:text-white'
                    }`}
                  >
                    Bounds
                  </button>
                  <button
                    type="button"
                    onClick={() => onLiveResizeModeChange?.('scale')}
                    className={`h-6 px-2 rounded-md text-[10.5px] font-medium cursor-pointer transition-colors ${
                      liveResizeMode === 'scale'
                        ? 'bg-[#4584f3] text-white'
                        : 'text-[#989aa6] hover:text-white'
                    }`}
                  >
                    Scale
                  </button>
                </div>
                {onOpenResizeModal && (
                  <button
                    type="button"
                    onClick={onOpenResizeModal}
                    title="Enter exact dimensions or presets"
                    aria-label="Exact canvas size"
                    className="h-7 px-2 rounded-lg bg-[#24242b] hover:bg-[#2e2e38] border border-[#343440] text-[10.5px] font-medium text-[#d4d6de] hover:text-white inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    <span>Size…</span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}
      </div>
    );
  }
);
PaintCanvas.displayName = 'PaintCanvas';
