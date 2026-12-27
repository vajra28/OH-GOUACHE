import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Blend,
  Bone,
  BookOpen,
  Brush,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  ClipboardCopy,
  ClipboardPaste,
  Crop,
  Download,
  Droplets,
  Eraser,
  Eye,
  EyeOff,
  Feather,
  FilePlus2,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  GitBranch,
  Grip,
  Hash,
  Keyboard,
  Lasso,
  Layers as LayersIcon,
  Lightbulb,
  Link2,
  Maximize2,
  Minimize2,
  MousePointerClick,
  Move,
  Paintbrush,
  Palette,
  PenTool,
  Pipette,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Sliders,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Spline,
  Square,
  Stamp,
  Sun,
  Trash2,
  Undo2,
  Waves,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ActiveSelection,
  BUILT_IN_PRESETS,
  BrushSettings,
  DEFAULT_SETTINGS,
  DEFAULT_SHORTCUTS,
  GOUACHE_PRO_PRESETS,
  GouacheProStyle,
  HistoryEntry,
  LayerMeta,
  MAX_SAVED_PRESETS,
  OIL_BRISTLE_PRESETS,
  OIL_PRO_PRESETS,
  OilBristleStyle,
  OilProStyle,
  PRO_BRUSH_PRESETS,
  PURE_NOISE_PRESETS,
  ProBrushTip,
  PenAnchor,
  PenBrushTarget,
  PenPathData,
  Point2D,
  PointerTelemetry,
  PsActiveBrushInfo,
  PuppetSession,
  PuppetShape,
  PureNoisePreset,
  SHORTCUT_ACTIONS,
  SavedPreset,
  ShortcutActionId,
  ShortcutMap,
  StrokePoint,
  ToolId,
  TransformKind,
  TransformSession,
} from './types/studio';
import { clamp } from './engine/gouacheEngine';
import { HEAVY_STROKE_ALPHAS } from './engine/heavyStrokeAlphas';
import { rgbToHex } from './utils/colorTemp';
import { prewarmGouacheWorker, runGouacheRender } from './engine/engineRunner';
import {
  buildBrushStrokeMask,
  buildFanBrushMask,
  buildOilBrushMask,
  buildPhotoshopBrushFields,
  buildPsLassoEdgeFade,
  buildSelectionMask,
  buildWashBrushMask,
  buildWatercolorBrushMask,
  computeBaseBrushDiameter,
  computeStrokePressureMetrics,
} from './utils/maskBuilder';
import { pointsHaveRealPressure } from './utils/pressureCurve';
import {
  createPenAnchor,
  samplePenPathToStrokePoints,
  simplifyPointsToSmoothAnchors,
  togglePenAnchorCornerSmooth,
} from './utils/penPath';
import { MaskingTapeMode, MaskingTapeStrip } from './utils/maskingTape';
import { drawWarpedCanvas, findLayerContentBounds, quadFromBounds } from './utils/transformRenderer';
import {
  computeQuadAngleDeg,
  extractSelectionCutout,
  extractShapeOrLoopCutout,
  flipQuad,
  rotateQuadByDeg,
} from './utils/shapeSelectionUtils';
import {
  buildBoxHandles,
  buildPuppetBaseLayer,
  drawPuppetWarpedCanvas,
  extractContourHandlesFromCanvas,
  hitTestPuppetShape,
  mlsDeformPoint,
  trimCanvasToAlpha,
} from './utils/puppetWarp';
import { AnimTrackOverlay, PaintCanvas, PaintCanvasHandle } from './components/PaintCanvas';
import { VerticalBrushBar } from './components/VerticalBrushBar';
import {
  AngleDial,
  LightPositionPad,
  PigmentColorDock,
  SliderControl,
  StrokePreviewCard,
  SwitchControl,
} from './components/BrushStudioControls';
import { FloatingLayersDock } from './components/FloatingLayersDock';
import { LayersPanel } from './components/LayersPanel';
import { RigInspectorPanel } from './components/RigInspectorPanel';
import { PaintMixTrayModal } from './components/PaintMixTrayModal';
import { DraggablePanel } from './components/DraggablePanel';
import { PhoneStudioHud } from './components/PhoneStudioHud';
import { ActiveToolLiveBar } from './components/ActiveToolLiveBar';
import { TipVisualizer } from './components/TipVisualizer';
import { StylusScrollArea } from './components/StylusScrollArea';
import {
  isBrushTool,
  isShapeTool,
  resolveActiveToolContext,
} from './utils/activeToolContext';
import { AnimationTimeline, AnimationTimelineHandle } from './components/AnimationTimeline';
import { PaintMixTraySim } from './engine/paintMixTrayEngine';
import {
  AnimationExportFormat,
  AnimationFrame,
  AnimationTimelineTrack,
  DEFAULT_ONION_SKIN,
  DEFAULT_TIMELINE_FRAMES,
  OnionSkinOverlay,
  OnionSkinSettings,
} from './types/animation';
import {
  AnimationRigState,
  BoneInterpolation,
  BoneNode,
  BonePoseTransform,
  LayerEffects,
  LayerRigBinding,
  LiquidFloorLine,
  PuppetKeyframe,
  SmartBoneOffsetTarget,
  SmartBoneRecordSession,
  SmartBoneVectorMorphTarget,
  VectorShapeItem,
  VectorShapePoseSnapshot,
  createEmptyRigState,
} from './types/rig';
import {
  createShapePresetAnchors,
  evaluateSkeleton,
  evaluateSmartBoneDrivers,
  evaluateVectorsAtFrame,
  normalizeAngleRad,
  renderVectorAndLiquidShapesForLayer,
  sampleBonePoseAtFrame,
  samplePuppetPointsAtFrame,
} from './utils/boneRigEngine';
import {
  buildOnionSkinOverlays,
  cloneAnimationFrame,
  cloneCanvasMap,
  cloneOffscreenCanvas,
  clonePuppetShapes,
  cloneTapeStrips,
  createBlankAnimationFrame,
  createLazyBlankAnimationFrame,
  createTimelineFrames,
  ensureFrameFlattened,
  exportAnimationAsPngZip,
  exportAnimationAsSpriteSheet,
  exportAnimationAsVideo,
  renderAnimationPlaybackFrames,
  renderFrameThumbDataUrl,
  resolveExposureFrameIndex,
} from './utils/animationEngine';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import { useViewportLayout } from './hooks/useViewportLayout';
import { requestDeviceTiltPermission, useGyroTiltLighting } from './hooks/useGyroTiltLighting';
import { SketchbookLibrary } from './components/SketchbookLibrary';
import {
  DEFAULT_ALBUM_ID,
  SketchbookAlbum,
  SketchbookPageData,
  SketchbookPageMeta,
  canvasHasVisiblePaint,
  canvasToPngBlob,
  deleteAlbum as deleteSketchbookAlbum,
  deletePageDocument as deleteSketchbookPageDoc,
  duplicatePageDocument as duplicateSketchbookPageDoc,
  listAlbums as listSketchbookAlbums,
  listPageMetas as listSketchbookPageMetas,
  loadPageData as loadSketchbookPageData,
  pngBlobToCanvas,
  renderSketchbookThumbnail,
  saveAlbum as saveSketchbookAlbum,
  savePageDocument as saveSketchbookPageDoc,
  updatePageMeta as updateSketchbookPageMeta,
} from './utils/sketchbookStorage';
import {
  detectPhotoshopHost,
  notifyPhotoshopHostReady,
  postBrushNoopToPhotoshopHost,
  postExportToPhotoshopHost,
  postFgColorToPhotoshopHost,
  postPsPuppetApplyToPhotoshopHost,
  postPullWorkPathFromPhotoshopHost,
  postRequestPsBrushInfo,
  postRequestPsPuppetCapture,
  postRgbaChunksToPhotoshopHost,
  postSelectionNoopToPhotoshopHost,
  postStrokePenPathToPhotoshopHost,
  postStudioStateToPhotoshopHost,
  postSyncToolToPhotoshopHost,
  type PsToolId,
  subscribePhotoshopHostMessages,
  trySavePngToAndroidBridge,
} from './utils/psPluginBridge';

const SETTINGS_KEY = 'gouacheStudioWebSettings_v2';
const PRESETS_KEY = 'gouacheStudioWebPresets_v1';
const PRESET_1_SEEDED_KEY = 'gouacheStudioPreset1Seeded_v1';
const LASSO_DEFAULTS_MIGRATED_KEY = 'gouacheStudioLassoDefaults_v2';
const SHORTCUTS_KEY = 'gouacheStudioShortcuts_v1';
const MAX_HISTORY = 25;

function decodePsRgbaRle(src: Uint8Array, expectedBytes: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(expectedBytes);
  const len = src.length;
  let sp = 0;
  let dp = 0;
  while (sp < len && dp < expectedBytes) {
    const h = src[sp++];
    if (h >= 1 && h <= 127) {
      const byteLen = Math.min(h << 2, len - sp, expectedBytes - dp);
      if (byteLen > 0) {
        out.set(src.subarray(sp, sp + byteLen), dp);
        sp += byteLen;
        dp += byteLen;
      }
    } else if (h >= 128 && h <= 191) {
      dp += Math.min((h - 127) << 2, expectedBytes - dp);
    } else if (h >= 192) {
      if (sp + 3 >= len) break;
      const r = src[sp++];
      const g = src[sp++];
      const b = src[sp++];
      const a = src[sp++];
      const runPx = Math.min(h - 191, (expectedBytes - dp) >>> 2);
      for (let k = 0; k < runPx; k++) {
        out[dp++] = r;
        out[dp++] = g;
        out[dp++] = b;
        out[dp++] = a;
      }
    } else {
      break;
    }
  }
  return out;
}

function sanitizeShortcuts(raw: unknown): ShortcutMap {
  const out: ShortcutMap = { ...DEFAULT_SHORTCUTS };
  if (!raw || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const action of SHORTCUT_ACTIONS) {
    const val = obj[action.id];
    if (typeof val === 'string') {
      out[action.id] = val.trim().toLowerCase().slice(0, 24);
    }
  }
  return out;
}

function loadInitialShortcuts(): ShortcutMap {
  try {
    const raw = localStorage.getItem(SHORTCUTS_KEY);
    return raw ? sanitizeShortcuts(JSON.parse(raw)) : { ...DEFAULT_SHORTCUTS };
  } catch {
    return { ...DEFAULT_SHORTCUTS };
  }
}

function normalizeShortcutEvent(e: KeyboardEvent): string | null {
  const rawKey = e.key;
  if (!rawKey) return null;
  if (rawKey === 'Control' || rawKey === 'Shift' || rawKey === 'Alt' || rawKey === 'Meta') {
    return null;
  }
  const key = rawKey === ' ' ? 'space' : rawKey.toLowerCase();
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('ctrl');
  if (e.altKey) parts.push('alt');
  if (e.shiftKey && (key.length > 1 || /^[a-z]$/.test(key))) parts.push('shift');
  parts.push(key);
  return parts.join('+');
}

function formatShortcutLabel(combo: string): string {
  if (!combo) return '—';
  return combo
    .split('+')
    .map((p) => (p === 'space' ? 'Space' : p.length === 1 ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1)))
    .join('+');
}

const B64_DEC_LOOKUP = (() => {
  const arr = new Uint8Array(256);
  arr.fill(255);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < chars.length; i++) {
    arr[chars.charCodeAt(i)] = i;
  }
  return arr;
})();

function decodeBase64ToBytes(base64: string, maxLen?: number): Uint8Array {
  if (!base64) return new Uint8Array(0);
  const len = base64.length;
  let pad = 0;
  if (len > 0 && base64.charCodeAt(len - 1) === 61) pad++;
  if (len > 1 && base64.charCodeAt(len - 2) === 61) pad++;
  const rawLen = Math.max(0, ((len * 3) >> 2) - pad);
  const outLen = maxLen !== undefined ? Math.min(rawLen, maxLen) : rawLen;
  const out = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < len && p < outLen; i += 4) {
    const c1 = B64_DEC_LOOKUP[base64.charCodeAt(i)];
    const c2 = B64_DEC_LOOKUP[base64.charCodeAt(i + 1)];
    const c3 = B64_DEC_LOOKUP[base64.charCodeAt(i + 2)];
    const c4 = B64_DEC_LOOKUP[base64.charCodeAt(i + 3)];
    out[p++] = (c1 << 2) | (c2 >> 4);
    if (p < outLen && c3 !== 255) out[p++] = ((c2 & 15) << 4) | (c3 >> 2);
    if (p < outLen && c4 !== 255) out[p++] = ((c3 & 3) << 6) | c4;
  }
  return out;
}

function decodePackBits(packed: Uint8Array, expectedLen: number): Uint8Array {
  const out = new Uint8Array(expectedLen);
  let ip = 0;
  let op = 0;
  const n = packed.length;
  while (ip < n && op < expectedLen) {
    const hdr = packed[ip++];
    if (hdr < 128) {
      const count = hdr + 1;
      const copyLen = Math.min(count, expectedLen - op, n - ip);
      if (copyLen <= 0) break;
      out.set(packed.subarray(ip, ip + copyLen), op);
      op += copyLen;
      ip += copyLen;
    } else if (hdr > 128) {
      const count = Math.min(257 - hdr, expectedLen - op);
      if (ip >= n) break;
      const val = packed[ip++];
      out.fill(val, op, op + count);
      op += count;
    }
  }
  return out;
}

function decodeRgbaRle(src: Uint8Array, expectedBytes: number): Uint8Array {
  const out = new Uint8Array(expectedBytes);
  const len = src.length;
  let sp = 0;
  let dp = 0;
  while (sp < len && dp < expectedBytes) {
    const h = src[sp++];
    if (h >= 1 && h <= 127) {
      const byteLen = Math.min(h << 2, len - sp, expectedBytes - dp);
      if (byteLen > 0) {
        out.set(src.subarray(sp, sp + byteLen), dp);
        sp += byteLen;
        dp += byteLen;
      }
    } else if (h >= 128 && h <= 191) {
      const byteLen = Math.min((h - 127) << 2, expectedBytes - dp);
      dp += byteLen;
    } else if (h >= 192) {
      if (sp + 3 >= len) break;
      const r = src[sp++];
      const g = src[sp++];
      const b = src[sp++];
      const a = src[sp++];
      const runPx = Math.min(h - 191, (expectedBytes - dp) >>> 2);
      for (let k = 0; k < runPx; k++) {
        out[dp++] = r;
        out[dp++] = g;
        out[dp++] = b;
        out[dp++] = a;
      }
    } else {
      break;
    }
  }
  return out;
}

type StudioTabId = 'paint' | 'presets' | 'brush' | 'edge' | 'spen' | 'rig';

function computeDefaultLandscapeDocSize(): { w: number; h: number } {
  if (typeof window === 'undefined') return { w: 2200, h: 1240 };
  const vw = Math.max(320, window.innerWidth || 1920);
  const vh = Math.max(320, window.innerHeight || 1080);
  const shortSide = Math.min(vw, vh);
  const longSide = Math.max(vw, vh);
  // Default to widescreen horizontal orientation (16:9 fallback, clamped cleanly)
  const ratio = clamp(shortSide / longSide, 0.5, 0.65);
  const isPhoneScreen = vw < 768 || vh < 540;
  const maxLongEdge = isPhoneScreen ? 1920 : 2200;
  const w = Math.round(maxLongEdge / 2) * 2;
  const h = Math.max(960, Math.round((maxLongEdge * ratio) / 2) * 2);
  return { w, h };
}

const CANVAS_SIZES = [
  { label: 'Widescreen 16:9', w: 2200, h: 1240 },
  { label: 'Landscape HD', w: 2200, h: 1570 },
  { label: 'Portrait HD', w: 1570, h: 2200 },
  { label: '4:3 Studio', w: 2400, h: 1800 },
  { label: 'Square 2.5K', w: 2400, h: 2400 },
  { label: '4K Ultra', w: 3200, h: 2200 },
  { label: 'Fast Mobile', w: 1600, h: 1140 },
];

function sanitizeBrushSettings(raw: Partial<BrushSettings>): BrushSettings {
  const merged: BrushSettings = { ...DEFAULT_SETTINGS, ...raw };
  merged.accumulateReal = Boolean(merged.accumulateReal);
  merged.wacomEraserTip = Boolean(merged.wacomEraserTip);
  merged.touchColorPick = Boolean(merged.touchColorPick);
  merged.colorPickDelayMs = clamp(
    Number.isFinite(merged.colorPickDelayMs)
      ? Math.round(merged.colorPickDelayMs)
      : DEFAULT_SETTINGS.colorPickDelayMs,
    350,
    1800
  );
  merged.washMode = Boolean(merged.washMode);
  merged.wetSmudge = Boolean(merged.wetSmudge);
  merged.oilSmudge = Boolean(merged.oilSmudge);
  merged.oilMix = Boolean(merged.oilMix);
  const validOilStyles: OilBristleStyle[] = ['hogFlat', 'filbert', 'bright', 'rake', 'sable', 'scumble', 'dagger', 'knife'];
  merged.oilBristleStyle = validOilStyles.includes(merged.oilBristleStyle)
    ? merged.oilBristleStyle
    : DEFAULT_SETTINGS.oilBristleStyle;
  merged.organicDryEdge = Boolean(merged.organicDryEdge);
  merged.gouachePro = Boolean(merged.gouachePro);
  const validGouacheProStyles: GouacheProStyle[] = [
    'flatBlock',
    'filbertCream',
    'roundDetail',
    'wetReactivate',
    'dryTooth',
    'washUnderpaint',
    'heavyStroke',
  ];
  merged.gouacheProStyle = validGouacheProStyles.includes(merged.gouacheProStyle)
    ? merged.gouacheProStyle
    : DEFAULT_SETTINGS.gouacheProStyle;
  merged.gouacheProFlow = clamp(
    Number.isFinite(merged.gouacheProFlow) ? merged.gouacheProFlow : DEFAULT_SETTINGS.gouacheProFlow,
    0,
    100
  );
  merged.gouacheProReactivate = clamp(
    Number.isFinite(merged.gouacheProReactivate) ? merged.gouacheProReactivate : DEFAULT_SETTINGS.gouacheProReactivate,
    0,
    100
  );
  merged.gouacheProChalk = clamp(
    Number.isFinite(merged.gouacheProChalk) ? merged.gouacheProChalk : DEFAULT_SETTINGS.gouacheProChalk,
    0,
    100
  );
  merged.gouacheProTooth = clamp(
    Number.isFinite(merged.gouacheProTooth) ? merged.gouacheProTooth : DEFAULT_SETTINGS.gouacheProTooth,
    0,
    100
  );
  merged.oilPro = Boolean(merged.oilPro);
  const validOilProStyles: OilProStyle[] = [
    'hogBlock',
    'filbertBlend',
    'impastoLoad',
    'allaPrimaMix',
    'splitRake',
    'softGlaze',
  ];
  merged.oilProStyle = validOilProStyles.includes(merged.oilProStyle)
    ? merged.oilProStyle
    : DEFAULT_SETTINGS.oilProStyle;
  merged.oilProSplay = clamp(
    Number.isFinite(merged.oilProSplay) ? merged.oilProSplay : DEFAULT_SETTINGS.oilProSplay,
    0,
    100
  );
  merged.oilProBody = clamp(
    Number.isFinite(merged.oilProBody) ? merged.oilProBody : DEFAULT_SETTINGS.oilProBody,
    0,
    100
  );
  merged.oilProMix = clamp(
    Number.isFinite(merged.oilProMix) ? merged.oilProMix : DEFAULT_SETTINGS.oilProMix,
    0,
    100
  );
  merged.oilProLoad = clamp(
    Number.isFinite(merged.oilProLoad) ? merged.oilProLoad : DEFAULT_SETTINGS.oilProLoad,
    10,
    100
  );
  merged.proBrush = Boolean(merged.proBrush);
  const validProBrushTips: ProBrushTip[] = ['fanBarrel', 'smallFlat', 'thinDetail'];
  merged.proBrushTip = validProBrushTips.includes(merged.proBrushTip)
    ? merged.proBrushTip
    : DEFAULT_SETTINGS.proBrushTip;
  merged.proBrushTipAngle = clamp(
    Number.isFinite(merged.proBrushTipAngle) ? ((merged.proBrushTipAngle % 360) + 360) % 360 : DEFAULT_SETTINGS.proBrushTipAngle,
    0,
    360
  );
  merged.proBrushBarrelRoll =
    raw.proBrushBarrelRoll === undefined
      ? DEFAULT_SETTINGS.proBrushBarrelRoll
      : Boolean(merged.proBrushBarrelRoll);
  merged.proBrushTiltFollow = Boolean(merged.proBrushTiltFollow);
  merged.showTipVisualizer =
    raw.showTipVisualizer === undefined
      ? DEFAULT_SETTINGS.showTipVisualizer
      : Boolean(merged.showTipVisualizer);
  merged.proBrushSeparation = clamp(
    Number.isFinite(merged.proBrushSeparation) ? merged.proBrushSeparation : DEFAULT_SETTINGS.proBrushSeparation,
    0,
    100
  );
  merged.proBrushChalk = clamp(
    Number.isFinite(merged.proBrushChalk) ? merged.proBrushChalk : DEFAULT_SETTINGS.proBrushChalk,
    0,
    100
  );
  merged.proBrushFlow = clamp(
    Number.isFinite(merged.proBrushFlow) ? merged.proBrushFlow : DEFAULT_SETTINGS.proBrushFlow,
    10,
    100
  );
  merged.proBrushMix = clamp(
    Number.isFinite(merged.proBrushMix) ? merged.proBrushMix : DEFAULT_SETTINGS.proBrushMix,
    0,
    100
  );
  merged.heavyStrokeAlpha = clamp(
    Number.isFinite(merged.heavyStrokeAlpha) ? Math.round(merged.heavyStrokeAlpha) : DEFAULT_SETTINGS.heavyStrokeAlpha,
    0,
    HEAVY_STROKE_ALPHAS.length - 1
  );
  merged.smudgeDilution =
    raw.smudgeDilution === undefined
      ? DEFAULT_SETTINGS.smudgeDilution
      : Boolean(merged.smudgeDilution);
  merged.fanBarrelRotation =
    raw.fanBarrelRotation === undefined
      ? DEFAULT_SETTINGS.fanBarrelRotation
      : Boolean(merged.fanBarrelRotation);
  merged.fanTiltRotation = Boolean(merged.fanTiltRotation);
  merged.fanTipAngle = clamp(
    Number.isFinite(merged.fanTipAngle) ? merged.fanTipAngle : DEFAULT_SETTINGS.fanTipAngle,
    -180,
    180
  );
  merged.wetLightIntensity = clamp(
    Number.isFinite(merged.wetLightIntensity)
      ? merged.wetLightIntensity
      : DEFAULT_SETTINGS.wetLightIntensity,
    0,
    200
  );
  merged.canvasWetTilt = Boolean(merged.canvasWetTilt);
  merged.canvasWetIntensity = clamp(
    Number.isFinite(merged.canvasWetIntensity)
      ? merged.canvasWetIntensity
      : DEFAULT_SETTINGS.canvasWetIntensity,
    10,
    200
  );
  merged.canvasWetReach = clamp(
    Number.isFinite(merged.canvasWetReach)
      ? merged.canvasWetReach
      : DEFAULT_SETTINGS.canvasWetReach,
    10,
    100
  );
  merged.canvasWetAngle = clamp(
    Number.isFinite(merged.canvasWetAngle) ? merged.canvasWetAngle : DEFAULT_SETTINGS.canvasWetAngle,
    -90,
    90
  );
  merged.canvasWetLightX = clamp(
    Number.isFinite(merged.canvasWetLightX) ? merged.canvasWetLightX : DEFAULT_SETTINGS.canvasWetLightX,
    0,
    100
  );
  merged.canvasWetLightY = clamp(
    Number.isFinite(merged.canvasWetLightY) ? merged.canvasWetLightY : DEFAULT_SETTINGS.canvasWetLightY,
    0,
    100
  );
  merged.canvasWetSpecTightness = clamp(
    Number.isFinite(merged.canvasWetSpecTightness)
      ? merged.canvasWetSpecTightness
      : DEFAULT_SETTINGS.canvasWetSpecTightness,
    5,
    100
  );
  merged.canvasWetShadowStrength = clamp(
    Number.isFinite(merged.canvasWetShadowStrength)
      ? merged.canvasWetShadowStrength
      : DEFAULT_SETTINGS.canvasWetShadowStrength,
    0,
    100
  );
  merged.canvasWetHeightStrength = clamp(
    Number.isFinite(merged.canvasWetHeightStrength)
      ? merged.canvasWetHeightStrength
      : DEFAULT_SETTINGS.canvasWetHeightStrength,
    0,
    200
  );
  merged.dryScale = clamp(
    Number.isFinite(merged.dryScale) ? merged.dryScale : DEFAULT_SETTINGS.dryScale,
    25,
    300
  );
  const clampPct = (val: unknown, fallback: number) =>
    clamp(typeof val === 'number' && Number.isFinite(val) ? val : fallback, 0, 100);
  merged.blur = clamp(
    typeof merged.blur === 'number' && Number.isFinite(merged.blur) ? merged.blur : DEFAULT_SETTINGS.blur,
    0,
    100
  );
  merged.edgeBlurNoise = clampPct(merged.edgeBlurNoise, DEFAULT_SETTINGS.edgeBlurNoise);
  merged.edgeJitter = clampPct(merged.edgeJitter, DEFAULT_SETTINGS.edgeJitter);
  merged.edgeJitterSpacing = clampPct(merged.edgeJitterSpacing, DEFAULT_SETTINGS.edgeJitterSpacing);
  merged.lassoEdgeFade = clampPct(merged.lassoEdgeFade, DEFAULT_SETTINGS.lassoEdgeFade);
  merged.lassoEdgeFadeDist = clamp(
    typeof merged.lassoEdgeFadeDist === 'number' && Number.isFinite(merged.lassoEdgeFadeDist)
      ? merged.lassoEdgeFadeDist
      : DEFAULT_SETTINGS.lassoEdgeFadeDist,
    5,
    220
  );
  merged.fanSpread = clampPct(merged.fanSpread, DEFAULT_SETTINGS.fanSpread);
  merged.fanSeparation = clampPct(merged.fanSeparation, DEFAULT_SETTINGS.fanSeparation);
  merged.fanStiffness = clampPct(merged.fanStiffness, DEFAULT_SETTINGS.fanStiffness);
  merged.fanLoad = clampPct(merged.fanLoad, DEFAULT_SETTINGS.fanLoad);
  merged.washDilution = clampPct(merged.washDilution, DEFAULT_SETTINGS.washDilution);
  merged.washConcentration = clampPct(merged.washConcentration, DEFAULT_SETTINGS.washConcentration);
  merged.washPooling = clampPct(merged.washPooling, DEFAULT_SETTINGS.washPooling);
  merged.washAbsorption = clampPct(merged.washAbsorption, DEFAULT_SETTINGS.washAbsorption);
  merged.wcDilution = clampPct(merged.wcDilution, DEFAULT_SETTINGS.wcDilution);
  merged.wcPigment = clampPct(merged.wcPigment, DEFAULT_SETTINGS.wcPigment);
  merged.wcGranulation = clampPct(merged.wcGranulation, DEFAULT_SETTINGS.wcGranulation);
  merged.wcBloom = clampPct(merged.wcBloom, DEFAULT_SETTINGS.wcBloom);
  merged.wcEdgeDark = clampPct(merged.wcEdgeDark, DEFAULT_SETTINGS.wcEdgeDark);
  merged.smudgePickup = clampPct(merged.smudgePickup, DEFAULT_SETTINGS.smudgePickup);
  merged.smudgeMix = clampPct(merged.smudgeMix, DEFAULT_SETTINGS.smudgeMix);
  merged.smudgeRadius = clampPct(merged.smudgeRadius, DEFAULT_SETTINGS.smudgeRadius);
  merged.smudgeCarry = clampPct(merged.smudgeCarry, DEFAULT_SETTINGS.smudgeCarry);
  merged.pressureSize = clampPct(merged.pressureSize, DEFAULT_SETTINGS.pressureSize);
  merged.pressureSizeCurve = clampPct(merged.pressureSizeCurve, DEFAULT_SETTINGS.pressureSizeCurve);
  merged.pressureDry = clampPct(merged.pressureDry, DEFAULT_SETTINGS.pressureDry);
  merged.pressureOpacity = clampPct(merged.pressureOpacity, DEFAULT_SETTINGS.pressureOpacity);
  merged.pureNoise = Boolean(merged.pureNoise);
  const validNoisePresets: PureNoisePreset[] = ['stipple', 'charcoal', 'spray', 'diagonal', 'spatter'];
  merged.pureNoisePreset = validNoisePresets.includes(merged.pureNoisePreset as PureNoisePreset)
    ? (merged.pureNoisePreset as PureNoisePreset)
    : DEFAULT_SETTINGS.pureNoisePreset;
  merged.pureNoiseSize = clamp(
    typeof merged.pureNoiseSize === 'number' && Number.isFinite(merged.pureNoiseSize)
      ? merged.pureNoiseSize
      : DEFAULT_SETTINGS.pureNoiseSize,
    1,
    100
  );
  merged.pureNoiseSpread = clampPct(merged.pureNoiseSpread, DEFAULT_SETTINGS.pureNoiseSpread);
  merged.pureNoiseDensity = clamp(
    typeof merged.pureNoiseDensity === 'number' && Number.isFinite(merged.pureNoiseDensity)
      ? merged.pureNoiseDensity
      : DEFAULT_SETTINGS.pureNoiseDensity,
    1,
    100
  );
  merged.pureNoiseInward = Boolean(merged.pureNoiseInward);
  merged.hatchingCharcoal = Boolean(merged.hatchingCharcoal);
  merged.hatchDensity = clamp(
    typeof merged.hatchDensity === 'number' && Number.isFinite(merged.hatchDensity)
      ? merged.hatchDensity
      : DEFAULT_SETTINGS.hatchDensity,
    10,
    100
  );
  merged.hatchWeight = clamp(
    typeof merged.hatchWeight === 'number' && Number.isFinite(merged.hatchWeight)
      ? merged.hatchWeight
      : DEFAULT_SETTINGS.hatchWeight,
    10,
    100
  );
  merged.hatchExtend = clampPct(merged.hatchExtend, DEFAULT_SETTINGS.hatchExtend);
  merged.hatchCross = clampPct(merged.hatchCross, DEFAULT_SETTINGS.hatchCross);
  merged.hatchCurve = clamp(
    typeof merged.hatchCurve === 'number' && Number.isFinite(merged.hatchCurve)
      ? merged.hatchCurve
      : DEFAULT_SETTINGS.hatchCurve,
    -100,
    100
  );
  merged.hatchSpacing = clamp(
    typeof merged.hatchSpacing === 'number' && Number.isFinite(merged.hatchSpacing)
      ? merged.hatchSpacing
      : DEFAULT_SETTINGS.hatchSpacing,
    10,
    200
  );
  merged.mixerLasso = Boolean(merged.mixerLasso);
  merged.mixerSpread = clampPct(merged.mixerSpread, DEFAULT_SETTINGS.mixerSpread);
  merged.mixerSize = clamp(
    typeof merged.mixerSize === 'number' && Number.isFinite(merged.mixerSize)
      ? merged.mixerSize
      : DEFAULT_SETTINGS.mixerSize,
    1,
    100
  );
  merged.mixerBalance = clampPct(merged.mixerBalance, DEFAULT_SETTINGS.mixerBalance);
  merged.mixerInvert = Boolean(merged.mixerInvert);
  return merged;
}

const USER_LASSO_DEFAULTS_PATCH: Partial<BrushSettings> = {
  lassoEdgeFade: 0,
  blur: 0,
  edgeBlurNoise: 0,
  colour: 0,
  wobble: 5,
  edge: 6,
  smooth: 0,
};

function loadInitialSettings(): BrushSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const parsed = raw ? sanitizeBrushSettings(JSON.parse(raw)) : { ...DEFAULT_SETTINGS };
    if (localStorage.getItem(LASSO_DEFAULTS_MIGRATED_KEY) !== '1') {
      const updated = sanitizeBrushSettings({ ...parsed, ...USER_LASSO_DEFAULTS_PATCH });
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(updated));
      const presetsRaw = localStorage.getItem(PRESETS_KEY);
      if (presetsRaw) {
        try {
          const pArr = JSON.parse(presetsRaw);
          if (Array.isArray(pArr)) {
            const migratedPresets = pArr.map((p) =>
              p && p.id === 'preset-default-1'
                ? { ...p, settings: sanitizeBrushSettings({ ...p.settings, ...USER_LASSO_DEFAULTS_PATCH }) }
                : p
            );
            localStorage.setItem(PRESETS_KEY, JSON.stringify(migratedPresets));
          }
        } catch {}
      }
      localStorage.setItem(LASSO_DEFAULTS_MIGRATED_KEY, '1');
      return updated;
    }
    return parsed;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadInitialPresets(initialSettings: BrushSettings): SavedPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed
        .filter((p): p is SavedPreset => Boolean(p && typeof p === 'object' && p.id && p.name && p.settings))
        .slice(0, MAX_SAVED_PRESETS)
        .map((p) => ({
          id: String(p.id),
          name: String(p.name),
          settings: sanitizeBrushSettings(p.settings),
        }));
    }
    const alreadySeeded = localStorage.getItem(PRESET_1_SEEDED_KEY) === '1';
    if (!alreadySeeded) {
      const preset1: SavedPreset = {
        id: 'preset-default-1',
        name: 'Preset 1',
        settings: sanitizeBrushSettings(initialSettings),
      };
      localStorage.setItem(PRESET_1_SEEDED_KEY, '1');
      localStorage.setItem(PRESETS_KEY, JSON.stringify([preset1]));
      return [preset1];
    }
    return [];
  } catch {
    return [
      {
        id: 'preset-default-1',
        name: 'Preset 1',
        settings: sanitizeBrushSettings(initialSettings),
      },
    ];
  }
}

function createOffscreenCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d', { willReadFrequently: true });
  return c;
}

const rgbCss = (rgb: [number, number, number]) => `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;

function sampleTapeBlockByte(
  docX: number,
  docY: number,
  refDocW: number,
  refDocH: number,
  mask: Uint8Array,
  studioDocW: number,
  studioDocH: number
): number {
  if (studioDocW <= 0 || studioDocH <= 0 || mask.length !== studioDocW * studioDocH) return 0;
  const sx =
    refDocW === studioDocW
      ? Math.round(docX)
      : Math.round((docX / Math.max(1, refDocW)) * studioDocW);
  const sy =
    refDocH === studioDocH
      ? Math.round(docY)
      : Math.round((docY / Math.max(1, refDocH)) * studioDocH);
  if (sx < 0 || sx >= studioDocW || sy < 0 || sy >= studioDocH) return 0;
  return mask[sy * studioDocW + sx];
}

function mapStudioToolToPsTool(tool: ToolId): PsToolId | null {
  switch (tool) {
    case 'lasso':
    case 'smudgeLasso':
      return 'lassoTool';
    case 'rectMarquee':
      return 'marqueeRectTool';
    case 'ellipseMarquee':
      return 'marqueeEllipTool';
    case 'brushTool':
    case 'oilBrush':
    case 'washBrush':
    case 'watercolorBrush':
    case 'fanBrush':
      return 'paintbrushTool';
    case 'eraser':
      return 'eraserTool';
    case 'eyedropper':
      return 'eyedropperTool';
    default:
      return null;
  }
}

export function App() {
  const [docSize, setDocSize] = useState<{ w: number; h: number }>(() => {
    if (typeof window !== 'undefined' && detectPhotoshopHost() === null) {
      return computeDefaultLandscapeDocSize();
    }
    return { w: 2200, h: 1240 };
  });
  const [tool, setTool] = useState<ToolId>('lasso');
  const [fgColor, setFgColor] = useState<[number, number, number]>([38, 94, 168]);
  const [dirtyMode, setDirtyMode] = useState<boolean>(false);
  const [dirtyBrushColors, setDirtyBrushColors] = useState<number[] | null>(null);
  const [zoomPct, setZoomPct] = useState<number>(60);

  const [settings, setSettings] = useState<BrushSettings>(loadInitialSettings);
  const [savedPresets, setSavedPresets] = useState<SavedPreset[]>(() =>
    loadInitialPresets(loadInitialSettings())
  );
  const [activeBuiltIn, setActiveBuiltIn] = useState<string | null>(() =>
    savedPresets.some((p) => p.id === 'preset-default-1') ? null : 'gouache'
  );
  const [activeSavedId, setActiveSavedId] = useState<string | null>(() =>
    savedPresets.some((p) => p.id === 'preset-default-1') ? 'preset-default-1' : null
  );

  // Desktop/Tablet & Mobile studio settings panels (non-color sliders & brush tabs)
  const [desktopSideTab, setDesktopSideTab] = useState<StudioTabId | null>(null);
  const [swapSides, setSwapSides] = useState(false);

  // Phone bottom dock active tab (strictly below canvas in portrait)
  const [mobileBottomTab, setMobileBottomTab] = useState<StudioTabId | null>(null);
  // Phone landscape side rail active tab (collapsed by default for max rotated canvas)
  const [landscapeSideTab, setLandscapeSideTab] = useState<StudioTabId | null>(null);
  // Show only the active tool/mode/FX settings by default (user can reveal all modes with one tap)
  const [showAllToolSettings, setShowAllToolSettings] = useState(false);
  const [grayscalePreview, setGrayscalePreview] = useState(false);

  const { mode: layoutMode, isLandscape: viewportIsLandscape } = useViewportLayout();
  const isPhonePortrait = layoutMode === 'phone-portrait';
  const isPhoneLandscape = layoutMode === 'phone-landscape';
  const isTabletDesktop: boolean = false;

  const isPhotoshopHost = detectPhotoshopHost() !== null;
  const isPhoneUi = !isPhotoshopHost;
  const [phoneCanvasFocus, setPhoneCanvasFocus] = useState(false);
  const [phoneQuickToolsOpen, setPhoneQuickToolsOpen] = useState(false);
  const [topChromeInset, setTopChromeInset] = useState(0);
  const [psCanvasMinimized, setPsCanvasMinimized] = useState(false);
  const [psToolsCollapsed, setPsToolsCollapsed] = useState(false);
  const isPsCanvasMinimized = isPhotoshopHost && psCanvasMinimized;

  const compactBarBtnClass = isPhotoshopHost
    ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
    : isPhoneUi
    ? 'h-[27px] px-2 rounded-md text-[10px] gap-1'
    : 'h-[34px] px-2.5 sm:px-3 rounded-lg text-[11px] gap-1.5';

  useEffect(() => {
    if (!isPhoneUi && (phoneCanvasFocus || phoneQuickToolsOpen)) {
      setPhoneCanvasFocus(false);
      setPhoneQuickToolsOpen(false);
    }
  }, [isPhoneUi, phoneCanvasFocus, phoneQuickToolsOpen]);

  const togglePhoneCanvasFocus = useCallback(() => {
    setPhoneCanvasFocus((prev) => {
      const next = !prev;
      if (next) setPhoneQuickToolsOpen(false);
      requestAnimationFrame(() => {
        canvasRef.current?.fitToScreen();
      });
      return next;
    });
  }, []);

  const togglePsCanvasMinimized = useCallback(() => {
    setPsCanvasMinimized((prev) => {
      const next = !prev;
      if (!next) {
        requestAnimationFrame(() => {
          canvasRef.current?.fitToScreen();
        });
      }
      return next;
    });
  }, []);

  const [newCanvasOpen, setNewCanvasOpen] = useState(false);
  const [resizeCanvasOpen, setResizeCanvasOpen] = useState(false);
  const [liveResizeActive, setLiveResizeActive] = useState(false);
  const [resizeW, setResizeW] = useState<string>(() => String(docSize.w));
  const [resizeH, setResizeH] = useState<string>(() => String(docSize.h));
  const [resizeKeepAspect, setResizeKeepAspect] = useState(true);
  const [resizeMode, setResizeMode] = useState<'scale' | 'canvas'>('canvas');
  const [resizeAnchor, setResizeAnchor] = useState<'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br'>('mc');
  const resizeRatioRef = useRef<number>(docSize.w / Math.max(1, docSize.h));
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(loadInitialShortcuts);
  const [listeningShortcutId, setListeningShortcutId] = useState<ShortcutActionId | null>(null);

  const [layers, setLayers] = useState<LayerMeta[]>(() => [
    {
      id: 'layer-1',
      name: 'Layer 1',
      visible: true,
      opacity: 100,
      clipped: false,
      lockedAlpha: false,
    },
  ]);
  const [activeLayerId, setActiveLayerId] = useState<string>('layer-1');
  const [paperVisible, setPaperVisible] = useState(true);
  const [canvasTextureEnabled, setCanvasTextureEnabled] = useState(true);
  const [canvasTextureScale, setCanvasTextureScale] = useState<number>(100);
  const [wetPaper, setWetPaper] = useState<boolean>(false);
  const [paperUnderpaint, setPaperUnderpaint] = useState<number>(0);
  const [paperUnderpaintColor, setPaperUnderpaintColor] = useState<string>('#d9a441');
  const [colorDockVisible, setColorDockVisible] = useState(true);
  const [layersDockVisible, setLayersDockVisible] = useState(() => {
    if (typeof window === 'undefined') return true;
    if (detectPhotoshopHost() !== null) return true;
    // Closed by default only on tight phone landscape; open neatly at bottom-right on portrait & desktop
    return !(window.innerWidth > window.innerHeight && window.innerHeight < 540);
  });
  const [mixTrayVisible, setMixTrayVisible] = useState(false);
  const mixTraySimRef = useRef<PaintMixTraySim | null>(null);
  const [activeTuningPopover, setActiveTuningPopover] = useState<
    null | 'canvasWet' | 'fan' | 'smudge' | 'wash' | 'watercolor' | 'oil' | 'gouachePro' | 'oilPro' | 'proBrush' | 'lasso'
  >(null);
  const [layerThumbVersion, setLayerThumbVersion] = useState(0);
  const [selection, setSelection] = useState<ActiveSelection | null>(null);
  const [penPath, setPenPath] = useState<PenPathData>({ anchors: [], closed: false });
  const [penSelectedIdx, setPenSelectedIdx] = useState<number | null>(null);
  const [penBrushTarget, setPenBrushTarget] = useState<PenBrushTarget>('auto');
  const [penMatchPsBrush, setPenMatchPsBrush] = useState(true);
  const [penSimulatePressure, setPenSimulatePressure] = useState(true);
  const [penPsCaptureStudio, setPenPsCaptureStudio] = useState(false);
  const [psBrushInfo, setPsBrushInfo] = useState<PsActiveBrushInfo | null>(null);
  const [psPenStatus, setPsPenStatus] = useState<string | null>(null);
  const [tapeStrips, setTapeStrips] = useState<MaskingTapeStrip[]>([]);
  const [tapeEnabled, setTapeEnabled] = useState<boolean>(true);
  const [tapeMode, setTapeMode] = useState<MaskingTapeMode>('strip');
  const [tapeWidth, setTapeWidth] = useState<number>(58);
  const [tapeSubAction, setTapeSubAction] = useState<'draw' | 'peelOne'>('draw');
  const [transformSession, setTransformSession] = useState<TransformSession | null>(null);
  const [puppetShapes, setPuppetShapes] = useState<PuppetShape[]>([]);
  const [puppetSession, setPuppetSession] = useState<PuppetSession | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [lastAutoDeg, setLastAutoDeg] = useState<number | null>(null);
  const [pointerTelemetry, setPointerTelemetry] = useState<PointerTelemetry>({
    pointerType: 'mouse',
    pressure: 0,
    tiltX: 0,
    tiltY: 0,
    active: false,
  });
  const isSpenTabOpenRef = useRef(false);
  isSpenTabOpenRef.current =
    (isTabletDesktop && desktopSideTab === 'spen') ||
    (isPhoneLandscape && landscapeSideTab === 'spen') ||
    (isPhonePortrait && mobileBottomTab === 'spen');

  const handlePointerTelemetry = useCallback((t: PointerTelemetry) => {
    if (isSpenTabOpenRef.current) {
      setPointerTelemetry(t);
    }
  }, []);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();

  const canvasRef = useRef<PaintCanvasHandle>(null);
  const layerCanvasesRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const compositeScratchRef = useRef<HTMLCanvasElement | null>(null);
  const layerCounterRef = useRef(2);

  const layersRef = useRef(layers);
  layersRef.current = layers;
  const activeLayerIdRef = useRef(activeLayerId);
  activeLayerIdRef.current = activeLayerId;
  const docSizeRef = useRef(docSize);
  docSizeRef.current = docSize;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const fgColorRef = useRef(fgColor);
  fgColorRef.current = fgColor;
  const dirtyModeRef = useRef<boolean>(dirtyMode);
  dirtyModeRef.current = dirtyMode;
  const dirtyBrushColorsRef = useRef<number[] | null>(null);
  dirtyBrushColorsRef.current = dirtyBrushColors;
  const canvasTextureEnabledRef = useRef<boolean>(canvasTextureEnabled);
  canvasTextureEnabledRef.current = canvasTextureEnabled;
  const canvasTextureScaleRef = useRef<number>(canvasTextureScale);
  canvasTextureScaleRef.current = canvasTextureScale;
  const wetPaperRef = useRef<boolean>(wetPaper);
  wetPaperRef.current = wetPaper;
  const paperUnderpaintRef = useRef<number>(paperUnderpaint);
  paperUnderpaintRef.current = paperUnderpaint;
  const paperUnderpaintColorRef = useRef<string>(paperUnderpaintColor);
  paperUnderpaintColorRef.current = paperUnderpaintColor;
  const applySolidFgColor = useCallback((rgb: [number, number, number]) => {
    setFgColor(rgb);
    setDirtyBrushColors(null);
    dirtyBrushColorsRef.current = null;
  }, []);
  const handleSetDirtyMode = useCallback((next: boolean) => {
    setDirtyMode(next);
    dirtyModeRef.current = next;
    if (!next) {
      setDirtyBrushColors(null);
      dirtyBrushColorsRef.current = null;
    }
  }, []);
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;
  const penPathRef = useRef(penPath);
  penPathRef.current = penPath;
  const penSelectedIdxRef = useRef(penSelectedIdx);
  penSelectedIdxRef.current = penSelectedIdx;
  const penBrushTargetRef = useRef(penBrushTarget);
  penBrushTargetRef.current = penBrushTarget;
  const penMatchPsBrushRef = useRef(penMatchPsBrush);
  penMatchPsBrushRef.current = penMatchPsBrush;
  const penSimulatePressureRef = useRef(penSimulatePressure);
  penSimulatePressureRef.current = penSimulatePressure;
  const penPsCaptureStudioRef = useRef(penPsCaptureStudio);
  penPsCaptureStudioRef.current = penPsCaptureStudio;
  const psBrushInfoRef = useRef<PsActiveBrushInfo | null>(psBrushInfo);
  psBrushInfoRef.current = psBrushInfo;
  const tapeStripsRef = useRef<MaskingTapeStrip[]>(tapeStrips);
  tapeStripsRef.current = tapeStrips;
  const tapeMaskRef = useRef<Uint8Array | null>(null);
  const lastDrawToolBeforeTapeRef = useRef<ToolId>('brushTool');
  const lastShapeToolRef = useRef<ToolId>('lasso');
  const lastBrushToolRef = useRef<ToolId>('brushTool');
  const psPenStatusTimerRef = useRef<number | null>(null);
  const flashPenStatus = useCallback((text: string) => {
    setPsPenStatus(text);
    if (psPenStatusTimerRef.current !== null) {
      window.clearTimeout(psPenStatusTimerRef.current);
    }
    psPenStatusTimerRef.current = window.setTimeout(() => {
      setPsPenStatus(null);
      psPenStatusTimerRef.current = null;
    }, 2600);
  }, []);
  const penActionsRef = useRef<{
    stroke: () => void;
    delAnchor: () => void;
    clearPath: () => void;
  }>({
    stroke: () => {},
    delAnchor: () => {},
    clearPath: () => {},
  });
  const transformActionsRef = useRef<{ start: () => void; cancel: () => void }>({
    start: () => {},
    cancel: () => {},
  });
  const puppetShapesRef = useRef<PuppetShape[]>(puppetShapes);
  puppetShapesRef.current = puppetShapes;
  const puppetShapeOrderRef = useRef(1);
  const ephemeralPuppetShapeIdRef = useRef<string | null>(null);
  const puppetSessionRef = useRef<PuppetSession | null>(puppetSession);
  puppetSessionRef.current = puppetSession;
  const puppetActionsRef = useRef<{
    commit: () => PuppetShape[] | null;
    cancel: () => void;
    reset: () => void;
    delPoint: () => void;
  }>({
    commit: () => null,
    cancel: () => {},
    reset: () => {},
    delPoint: () => {},
  });
  const syncAnimFrameAfterPuppetCommitRef = useRef<(() => void) | null>(null);
  const suppressPsColorSyncRef = useRef(false);
  const lastPsOutboundFgRef = useRef<{ rgb: [number, number, number]; ts: number } | null>(null);
  const psInboundBinsRef = useRef<
    Map<string, { totalBytes: number; totalChunks: number; chunks: Uint8Array[]; createdAt: number }>
  >(new Map());
  const layerThumbVersionRef = useRef(layerThumbVersion);
  const docEpochRef = useRef(0);
  const renderChainRef = useRef<Promise<void>>(Promise.resolve());
  const activeRenderCountRef = useRef(0);
  const renderIndicatorTimerRef = useRef<number | null>(null);

  const undoStackRef = useRef<HistoryEntry[]>([]);
  const redoStackRef = useRef<HistoryEntry[]>([]);
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 });
  const altPrevToolRef = useRef<ToolId | null>(null);

  const [animationMode, setAnimationMode] = useState(false);
  const animationModeRef = useRef(false);
  animationModeRef.current = animationMode;
  const [animFrames, setAnimFrames] = useState<AnimationFrame[]>([]);
  const animFramesRef = useRef<AnimationFrame[]>(animFrames);
  animFramesRef.current = animFrames;
  const [animTracks, setAnimTracks] = useState<AnimationTimelineTrack[]>([]);
  const animTracksRef = useRef<AnimationTimelineTrack[]>(animTracks);
  animTracksRef.current = animTracks;
  const [activeAnimTrackId, setActiveAnimTrackId] = useState<string>('track-main');
  const activeAnimTrackIdRef = useRef<string>('track-main');
  activeAnimTrackIdRef.current = activeAnimTrackId;
  const [animTrackOverlays, setAnimTrackOverlays] = useState<AnimTrackOverlay[]>([]);
  const [animTrackVersion, setAnimTrackVersion] = useState(0);
  const [activeAnimFrameIdx, setActiveAnimFrameIdx] = useState(0);
  const activeAnimFrameIdxRef = useRef(0);
  activeAnimFrameIdxRef.current = activeAnimFrameIdx;
  const [animFps, setAnimFps] = useState(12);
  const [animLoop, setAnimLoop] = useState(true);
  const [animIsPlaying, setAnimIsPlaying] = useState(false);
  const animIsPlayingRef = useRef(false);
  animIsPlayingRef.current = animIsPlaying;
  const [onionSkinSettings, setOnionSkinSettings] = useState<OnionSkinSettings>(DEFAULT_ONION_SKIN);
  const onionSkinSettingsRef = useRef<OnionSkinSettings>(onionSkinSettings);
  onionSkinSettingsRef.current = onionSkinSettings;
  const [onionSkins, setOnionSkins] = useState<OnionSkinOverlay[]>([]);
  const [onionSkinVersion, setOnionSkinVersion] = useState(0);
  const [animExportBusy, setAnimExportBusy] = useState(false);
  const [animExportProgress, setAnimExportProgress] = useState<number | null>(null);
  const [puppetRefGhost, setPuppetRefGhost] = useState(true);
  const [puppetEnvelopeMode, setPuppetEnvelopeMode] = useState(false);
  const puppetEnvelopeModeRef = useRef(false);
  puppetEnvelopeModeRef.current = puppetEnvelopeMode;
  const animTimelineRef = useRef<AnimationTimelineHandle>(null);
  const animPlaybackCacheRef = useRef<HTMLCanvasElement[]>([]);
  const [selectedAnimFrames, setSelectedAnimFrames] = useState<number[]>([0]);
  const selectedAnimFramesRef = useRef<number[]>([0]);
  selectedAnimFramesRef.current = selectedAnimFrames;
  const [multiSelectFramesMode, setMultiSelectFramesMode] = useState(false);
  const multiSelectFramesModeRef = useRef(false);
  multiSelectFramesModeRef.current = multiSelectFramesMode;
  const [animPlaybackRange, setAnimPlaybackRange] = useState<{ start: number; end: number } | null>(
    null
  );
  const animPlaybackRangeRef = useRef<{ start: number; end: number } | null>(animPlaybackRange);
  animPlaybackRangeRef.current = animPlaybackRange;
  const frameClipboardRef = useRef<AnimationFrame[]>([]);
  const [canPasteFrames, setCanPasteFrames] = useState(false);
  const shapeClipboardRef = useRef<{
    srcCanvas: HTMLCanvasElement;
    bounds: { x: number; y: number; w: number; h: number };
  } | null>(null);
  const [canPasteShape, setCanPasteShape] = useState(false);
  const copyPasteActionsRef = useRef<{ copy: () => void; paste: () => void }>({
    copy: () => {},
    paste: () => {},
  });
  const [rigState, setRigState] = useState<AnimationRigState>(createEmptyRigState);
  const rigStateRef = useRef<AnimationRigState>(rigState);
  rigStateRef.current = rigState;
  const [rigPoseOverride, setRigPoseOverride] = useState<Record<string, BonePoseTransform> | null>(null);
  const rigPoseOverrideRef = useRef<Record<string, BonePoseTransform> | null>(rigPoseOverride);
  rigPoseOverrideRef.current = rigPoseOverride;
  const [rigRenderVersion, setRigRenderVersion] = useState(0);
  const bumpRigRenderVersion = useCallback(() => {
    setRigRenderVersion((v) => v + 1);
  }, []);
  const [selectedBoneId, setSelectedBoneId] = useState<string | null>(null);
  const [selectedVectorShapeId, setSelectedVectorShapeId] = useState<string | null>(null);
  const [selectedVectorAnchorIdx, setSelectedVectorAnchorIdx] = useState<number | null>(null);
  const [vectorDraftKind, setVectorDraftKind] = useState<'oval' | 'pill' | 'rect' | 'freehand'>('oval');
  const [smartRecordSession, setSmartRecordSession] = useState<SmartBoneRecordSession | null>(null);
  const smartRecordSessionRef = useRef<SmartBoneRecordSession | null>(smartRecordSession);
  smartRecordSessionRef.current = smartRecordSession;
  const [showRigOverlay, setShowRigOverlay] = useState(true);
  const [animRightDockTab, setAnimRightDockTab] = useState<'rig' | 'brush'>('rig');
  const [autoKeyframe, setAutoKeyframe] = useState(true);
  const autoKeyframeRef = useRef(true);
  autoKeyframeRef.current = autoKeyframe;
  const [lassoToLiquidAuto, setLassoToLiquidAuto] = useState(false);
  const lassoToLiquidAutoRef = useRef(false);
  lassoToLiquidAutoRef.current = lassoToLiquidAuto;
  const vectorOrderRef = useRef(1);

  const paintWorkspaceBackupRef = useRef<{
    layers: LayerMeta[];
    activeLayerId: string;
    canvases: Map<string, HTMLCanvasElement>;
    puppetShapes: PuppetShape[];
    tapeStrips: MaskingTapeStrip[];
    undoStack: HistoryEntry[];
    redoStack: HistoryEntry[];
    docSize: { w: number; h: number };
  } | null>(null);
  const animWorkspaceBackupRef = useRef<{
    frames: AnimationFrame[];
    tracks?: AnimationTimelineTrack[];
    activeTrackId?: string;
    activeIndex: number;
    playbackRange?: { start: number; end: number } | null;
    docSize: { w: number; h: number };
    rigState: AnimationRigState;
  } | null>(null);
  const animActionsRef = useRef<{
    step: (delta: number) => void;
    togglePlay: () => void;
    keySpan: () => void;
    holdFrame: () => void;
    deleteSelectedFrames: () => void;
  }>({
    step: () => {},
    togglePlay: () => {},
    keySpan: () => {},
    holdFrame: () => {},
    deleteSelectedFrames: () => {},
  });

  if (!layerCanvasesRef.current.has('layer-1')) {
    layerCanvasesRef.current.set('layer-1', createOffscreenCanvas(docSize.w, docSize.h));
  }

  const [tiltStatusNote, setTiltStatusNote] = useState<string | null>(null);
  const lampPosRafRef = useRef<number | null>(null);
  const lampPosPendingRef = useRef<{ lx: number; ly: number; enableWet: boolean } | null>(null);
  const scheduleLampPosition = useCallback((lx: number, ly: number, enableWet = false) => {
    lampPosPendingRef.current = { lx, ly, enableWet };
    if (lampPosRafRef.current !== null) return;
    lampPosRafRef.current = requestAnimationFrame(() => {
      lampPosRafRef.current = null;
      const next = lampPosPendingRef.current;
      if (!next) return;
      const angleDeg = clamp(
        Math.round((Math.atan2(next.lx - 50, 50 - next.ly) * 180) / Math.PI),
        -90,
        90
      );
      setSettings((prev) => ({
        ...prev,
        ...(next.enableWet ? { canvasWetLook: true } : null),
        canvasWetLightX: next.lx,
        canvasWetLightY: next.ly,
        canvasWetAngle: angleDeg,
      }));
    });
  }, []);
  useEffect(() => {
    return () => {
      if (lampPosRafRef.current !== null) {
        cancelAnimationFrame(lampPosRafRef.current);
        lampPosRafRef.current = null;
      }
    };
  }, []);

  const handleGyroLightChange = useCallback((lx: number, ly: number, angleDeg: number) => {
    setSettings((prev) => ({
      ...prev,
      canvasWetLightX: lx,
      canvasWetLightY: ly,
      canvasWetAngle: angleDeg,
    }));
  }, []);

  const { sensorActive: tiltSensorActive, recalibrate: recalibrateTilt } = useGyroTiltLighting({
    enabled: settings.canvasWetLook && settings.canvasWetTilt && !isPhotoshopHost,
    lightX: settings.canvasWetLightX,
    lightY: settings.canvasWetLightY,
    onLightChange: handleGyroLightChange,
  });

  const handleToggleTiltLighting = useCallback(async (next: boolean) => {
    if (!next) {
      setTiltStatusNote(null);
      setSettings((prev) => ({ ...prev, canvasWetTilt: false }));
      return;
    }
    const perm = await requestDeviceTiltPermission();
    if (perm === 'denied') {
      setTiltStatusNote('Motion access denied — allow Motion & Orientation in browser settings.');
      setSettings((prev) => ({ ...prev, canvasWetTilt: false }));
      return;
    }
    if (perm === 'unsupported') {
      setTiltStatusNote('Tilt sensor is not available on this device.');
      setSettings((prev) => ({ ...prev, canvasWetTilt: false }));
      return;
    }
    setTiltStatusNote(null);
    setSettings((prev) => ({
      ...prev,
      canvasWetLook: true,
      canvasWetTilt: true,
    }));
  }, []);

  const handleZeroTiltLighting = useCallback(async () => {
    const perm = await requestDeviceTiltPermission();
    if (perm === 'denied') {
      setTiltStatusNote('Motion access denied — allow Motion & Orientation in browser settings.');
      return;
    }
    setTiltStatusNote(null);
    recalibrateTilt();
  }, [recalibrateTilt]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      } catch {}
    }, 240);
    return () => window.clearTimeout(timer);
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(SHORTCUTS_KEY, JSON.stringify(shortcuts));
    } catch {}
  }, [shortcuts]);

  useEffect(() => {
    try {
      localStorage.setItem(PRESETS_KEY, JSON.stringify(savedPresets.slice(0, MAX_SAVED_PRESETS)));
    } catch {}
  }, [savedPresets]);

  useEffect(() => {
    if (detectPhotoshopHost() !== null) return;
    const t = window.setTimeout(() => prewarmGouacheWorker(), 80);
    return () => window.clearTimeout(t);
  }, []);

  const paperVisibleRef = useRef<boolean>(paperVisible);
  paperVisibleRef.current = paperVisible;
  const tapeEnabledRef = useRef<boolean>(tapeEnabled);
  tapeEnabledRef.current = tapeEnabled;

  // Offline Gouache Sketchbook Library state
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [sketchAlbums, setSketchAlbums] = useState<SketchbookAlbum[]>([]);
  const [sketchPages, setSketchPages] = useState<SketchbookPageMeta[]>([]);
  const [activeAlbumId, setActiveAlbumId] = useState<string>(DEFAULT_ALBUM_ID);
  const [currentDocId, setCurrentDocId] = useState<string | null>(null);
  const [currentDocTitle, setCurrentDocTitle] = useState<string>('Page 1');
  const [librarySavingState, setLibrarySavingState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [loadingPageId, setLoadingPageId] = useState<string | null>(null);

  const currentDocIdRef = useRef<string | null>(null);
  currentDocIdRef.current = currentDocId;
  const currentDocTitleRef = useRef<string>('Page 1');
  currentDocTitleRef.current = currentDocTitle;
  const activeAlbumIdRef = useRef<string>(DEFAULT_ALBUM_ID);
  activeAlbumIdRef.current = activeAlbumId;
  const docDirtyRef = useRef(false);
  const docCreatedAtRef = useRef<number>(Date.now());
  const autoSaveTimerRef = useRef<number | null>(null);
  const saveInFlightRef = useRef<Promise<string | null> | null>(null);
  const sketchPagesRef = useRef<SketchbookPageMeta[]>([]);
  sketchPagesRef.current = sketchPages;

  const refreshSketchbookIndex = useCallback(async () => {
    const [albs, pgs] = await Promise.all([
      listSketchbookAlbums(),
      listSketchbookPageMetas(),
    ]);
    setSketchAlbums(albs);
    setSketchPages(pgs);
    if (!albs.some((a) => a.id === activeAlbumIdRef.current) && albs[0]) {
      setActiveAlbumId(albs[0].id);
      activeAlbumIdRef.current = albs[0].id;
    }
    return { albs, pgs };
  }, []);

  useEffect(() => {
    if (detectPhotoshopHost() !== null) return;
    void refreshSketchbookIndex();
  }, [refreshSketchbookIndex]);

  const saveCurrentDocToLibrary = useCallback(
    async (opts?: { force?: boolean; silent?: boolean }): Promise<string | null> => {
      if (detectPhotoshopHost() !== null) return null;
      if (saveInFlightRef.current) {
        return saveInFlightRef.current;
      }
      const run = (async () => {
        const curLayers = layersRef.current;
        const canvases = layerCanvasesRef.current;
        const curDoc = docSizeRef.current;
        let hasPaint = false;
        for (let i = 0; i < curLayers.length; i++) {
          if (canvasHasVisiblePaint(canvases.get(curLayers[i].id))) {
            hasPaint = true;
            break;
          }
        }
        // Skip creating empty phantom pages unless forced (e.g., user explicitly clicked Save Page)
        if (!opts?.force && !currentDocIdRef.current && !hasPaint) {
          return null;
        }
        if (!opts?.force && currentDocIdRef.current && !docDirtyRef.current) {
          return currentDocIdRef.current;
        }

        if (!opts?.silent) setLibrarySavingState('saving');
        try {
          const albs = await listSketchbookAlbums();
          const targetAlbumId = albs.some((a) => a.id === activeAlbumIdRef.current)
            ? activeAlbumIdRef.current
            : albs[0]?.id ?? DEFAULT_ALBUM_ID;

          const existingPages = await listSketchbookPageMetas(targetAlbumId);
          const now = Date.now();
          let docId = currentDocIdRef.current;
          let pageNumber = existingPages.length + 1;
          let createdAt = docCreatedAtRef.current;
          let title = currentDocTitleRef.current;

          if (docId) {
            const match = existingPages.find((p) => p.id === docId);
            if (match) {
              pageNumber = match.pageNumber;
              createdAt = match.createdAt;
              title = match.title;
            }
          } else {
            docId = `page-${now}-${Math.random().toString(36).slice(2, 7)}`;
            title = `Page ${pageNumber}`;
            createdAt = now;
            docCreatedAtRef.current = now;
          }

          const layerPayloads = await Promise.all(
            curLayers.map(async (meta) => {
              const lc = canvases.get(meta.id) ?? createOffscreenCanvas(curDoc.w, curDoc.h);
              const pngBlob = await canvasToPngBlob(lc);
              return { meta: { ...meta }, pngBlob };
            })
          );

          const thumbDataUrl = renderSketchbookThumbnail(
            curLayers,
            canvases,
            curDoc.w,
            curDoc.h,
            paperVisibleRef.current,
            canvasTextureEnabledRef.current,
            wetPaperRef.current,
            640,
            paperUnderpaintRef.current,
            paperUnderpaintColorRef.current
          );

          const pageMeta: SketchbookPageMeta = {
            id: docId,
            albumId: targetAlbumId,
            title,
            pageNumber,
            width: curDoc.w,
            height: curDoc.h,
            layerCount: curLayers.length,
            hasContent: hasPaint,
            hasAnimation: Boolean(animationModeRef.current),
            thumbDataUrl,
            paperVisible: paperVisibleRef.current,
            canvasTextureEnabled: canvasTextureEnabledRef.current,
            canvasTextureScale: canvasTextureScaleRef.current,
            wetPaper: wetPaperRef.current,
            paperUnderpaint: paperUnderpaintRef.current,
            paperUnderpaintColor: paperUnderpaintColorRef.current,
            createdAt,
            updatedAt: now,
          };

          const pageData: SketchbookPageData = {
            id: docId,
            layers: layerPayloads,
            activeLayerId: activeLayerIdRef.current,
            tapeStrips: cloneTapeStrips(tapeStripsRef.current),
            tapeEnabled: tapeEnabledRef.current,
          };

          await saveSketchbookPageDoc(pageMeta, pageData);
          currentDocIdRef.current = docId;
          currentDocTitleRef.current = title;
          setCurrentDocId(docId);
          setCurrentDocTitle(title);
          docDirtyRef.current = false;
          await refreshSketchbookIndex();
          if (!opts?.silent) {
            setLibrarySavingState('saved');
            if (opts?.force) {
              flashPenStatus(`Saved "${title}"`);
            }
            window.setTimeout(() => {
              setLibrarySavingState((s) => (s === 'saved' ? 'idle' : s));
            }, 1600);
          }
          return docId;
        } catch (err) {
          console.error('Sketchbook save failed:', err);
          if (!opts?.silent) {
            setLibrarySavingState('idle');
            flashPenStatus('Save failed — storage full or unavailable');
          }
          return null;
        } finally {
          saveInFlightRef.current = null;
        }
      })();
      saveInFlightRef.current = run;
      return run;
    },
    [refreshSketchbookIndex, flashPenStatus]
  );

  const scheduleAutoSave = useCallback(() => {
    if (detectPhotoshopHost() !== null) return;
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null;
      if (docDirtyRef.current) {
        void saveCurrentDocToLibrary({ silent: true });
      }
    }, 6000);
  }, [saveCurrentDocToLibrary]);

  useEffect(() => {
    const flushUnsaved = () => {
      if (detectPhotoshopHost() !== null) return;
      if (docDirtyRef.current) {
        if (autoSaveTimerRef.current !== null) {
          window.clearTimeout(autoSaveTimerRef.current);
          autoSaveTimerRef.current = null;
        }
        void saveCurrentDocToLibrary({ silent: true });
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushUnsaved();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushUnsaved);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushUnsaved);
      if (autoSaveTimerRef.current !== null) {
        window.clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, [saveCurrentDocToLibrary]);

  const bumpThumbVersion = useCallback(() => {
    const next = layerThumbVersionRef.current + 1;
    layerThumbVersionRef.current = next;
    setLayerThumbVersion(next);
    docDirtyRef.current = true;
    scheduleAutoSave();
    return next;
  }, [scheduleAutoSave]);

  const paperAutoSaveMountRef = useRef(true);
  useEffect(() => {
    if (paperAutoSaveMountRef.current) {
      paperAutoSaveMountRef.current = false;
      return;
    }
    docDirtyRef.current = true;
    scheduleAutoSave();
  }, [paperVisible, wetPaper, paperUnderpaint, paperUnderpaintColor, scheduleAutoSave]);

  const syncHistoryCounts = useCallback(() => {
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
  }, []);

  const handleOpenLibrary = useCallback(() => {
    setLibraryOpen(true);
    void refreshSketchbookIndex().then(() => {
      void saveCurrentDocToLibrary({ silent: true });
    });
  }, [refreshSketchbookIndex, saveCurrentDocToLibrary]);

  const handleOpenSketchbookPage = useCallback(
    async (pageId: string) => {
      if (loadingPageId) return;
      if (currentDocIdRef.current === pageId) {
        setLibraryOpen(false);
        return;
      }
      setLoadingPageId(pageId);
      try {
        // Save the current canvas first so no strokes are ever lost
        await saveCurrentDocToLibrary({ silent: true });
        const meta = sketchPagesRef.current.find((p) => p.id === pageId) ?? null;
        const data = await loadSketchbookPageData(pageId);
        if (!meta || !data) {
          setLibraryOpen(false);
          return;
        }
        if (animationModeRef.current) {
          setAnimIsPlaying(false);
          animationModeRef.current = false;
          setAnimationMode(false);
        }
        docEpochRef.current++;
        const nextMap = new Map<string, HTMLCanvasElement>();
        const nextLayers: LayerMeta[] = [];
        for (const item of data.layers) {
          const canvas = await pngBlobToCanvas(item.pngBlob, meta.width, meta.height);
          nextMap.set(item.meta.id, canvas);
          nextLayers.push({ ...item.meta });
        }
        if (nextLayers.length === 0) {
          const fallbackId = `layer-${Date.now()}`;
          nextLayers.push({
            id: fallbackId,
            name: 'Layer 1',
            visible: true,
            opacity: 100,
            clipped: false,
            lockedAlpha: false,
          });
          nextMap.set(fallbackId, createOffscreenCanvas(meta.width, meta.height));
        }

        const nextActiveId = nextMap.has(data.activeLayerId)
          ? data.activeLayerId
          : nextLayers[nextLayers.length - 1].id;

        layerCanvasesRef.current = nextMap;
        docSizeRef.current = { w: meta.width, h: meta.height };
        layersRef.current = nextLayers;
        activeLayerIdRef.current = nextActiveId;
        undoStackRef.current = [];
        redoStackRef.current = [];
        syncHistoryCounts();

        setDocSize({ w: meta.width, h: meta.height });
        setLayers(nextLayers);
        setActiveLayerId(nextActiveId);
        setPaperVisible(meta.paperVisible);
        setCanvasTextureEnabled(meta.canvasTextureEnabled);
        setCanvasTextureScale(meta.canvasTextureScale);
        setWetPaper(meta.wetPaper);
        setPaperUnderpaint(meta.paperUnderpaint ?? 0);
        setPaperUnderpaintColor(meta.paperUnderpaintColor ?? '#d9a441');

        const restoredTape = cloneTapeStrips(data.tapeStrips ?? []);
        tapeStripsRef.current = restoredTape;
        tapeMaskRef.current = null;
        setTapeStrips(restoredTape);
        setTapeEnabled(data.tapeEnabled ?? true);
        setSelection(null);
        setTransformSession(null);
        puppetShapesRef.current = [];
        setPuppetShapes([]);
        setPuppetSession(null);

        currentDocIdRef.current = meta.id;
        currentDocTitleRef.current = meta.title;
        docCreatedAtRef.current = meta.createdAt;
        activeAlbumIdRef.current = meta.albumId;
        setCurrentDocId(meta.id);
        setCurrentDocTitle(meta.title);
        setActiveAlbumId(meta.albumId);
        docDirtyRef.current = false;

        const nextVer = layerThumbVersionRef.current + 1;
        layerThumbVersionRef.current = nextVer;
        setLayerThumbVersion(nextVer);
        setLibraryOpen(false);
        requestAnimationFrame(() => {
          canvasRef.current?.redrawComposite(nextVer);
          canvasRef.current?.fitToScreen();
        });
      } finally {
        setLoadingPageId(null);
      }
    },
    [loadingPageId, saveCurrentDocToLibrary, syncHistoryCounts]
  );

  const handleRenameSketchbookPage = useCallback(
    async (pageId: string, title: string) => {
      await updateSketchbookPageMeta(pageId, { title });
      if (currentDocIdRef.current === pageId) {
        currentDocTitleRef.current = title;
        setCurrentDocTitle(title);
      }
      await refreshSketchbookIndex();
    },
    [refreshSketchbookIndex]
  );

  const handleDuplicateSketchbookPage = useCallback(
    async (pageId: string) => {
      if (currentDocIdRef.current === pageId) {
        await saveCurrentDocToLibrary({ silent: true });
      }
      await duplicateSketchbookPageDoc(pageId);
      await refreshSketchbookIndex();
    },
    [refreshSketchbookIndex, saveCurrentDocToLibrary]
  );

  const handleMoveSketchbookPage = useCallback(
    async (pageId: string, targetAlbumId: string) => {
      await updateSketchbookPageMeta(pageId, { albumId: targetAlbumId });
      if (currentDocIdRef.current === pageId) {
        activeAlbumIdRef.current = targetAlbumId;
      }
      await refreshSketchbookIndex();
    },
    [refreshSketchbookIndex]
  );

  const handleDeleteSketchbookPage = useCallback(
    async (pageId: string) => {
      await deleteSketchbookPageDoc(pageId);
      if (currentDocIdRef.current === pageId) {
        currentDocIdRef.current = null;
        setCurrentDocId(null);
        docDirtyRef.current = false;
      }
      await refreshSketchbookIndex();
    },
    [refreshSketchbookIndex]
  );

  const handleCreateSketchbookAlbum = useCallback(
    async (name: string, coverColor: string, accentColor: string) => {
      const now = Date.now();
      const alb: SketchbookAlbum = {
        id: `album-${now}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        coverColor,
        accentColor,
        createdAt: now,
        updatedAt: now,
      };
      await saveSketchbookAlbum(alb);
      activeAlbumIdRef.current = alb.id;
      setActiveAlbumId(alb.id);
      await refreshSketchbookIndex();
    },
    [refreshSketchbookIndex]
  );

  const handleUpdateSketchbookAlbum = useCallback(
    async (alb: SketchbookAlbum) => {
      await saveSketchbookAlbum(alb);
      await refreshSketchbookIndex();
    },
    [refreshSketchbookIndex]
  );

  const handleDeleteSketchbookAlbum = useCallback(
    async (albumId: string) => {
      await deleteSketchbookAlbum(albumId, DEFAULT_ALBUM_ID);
      if (activeAlbumIdRef.current === albumId) {
        activeAlbumIdRef.current = DEFAULT_ALBUM_ID;
        setActiveAlbumId(DEFAULT_ALBUM_ID);
      }
      await refreshSketchbookIndex();
    },
    [refreshSketchbookIndex]
  );

  const captureSnapshot = useCallback((): Extract<HistoryEntry, { kind: 'full' }> => {
    const curLayers = layersRef.current;
    const canvases: Array<{ id: string; imageData: ImageData }> = [];
    for (const l of curLayers) {
      const c = layerCanvasesRef.current.get(l.id);
      if (c) {
        const ctx = c.getContext('2d');
        if (ctx) {
          canvases.push({ id: l.id, imageData: ctx.getImageData(0, 0, c.width, c.height) });
        }
      }
    }
    return {
      kind: 'full',
      layers: curLayers.map((l) => ({ ...l })),
      activeLayerId: activeLayerIdRef.current,
      canvases,
      docSize: { ...docSizeRef.current },
      puppetShapes: [...puppetShapesRef.current],
    };
  }, []);

  const pushHistoryEntry = useCallback(
    (entry: HistoryEntry) => {
      undoStackRef.current.push(entry);
      if (undoStackRef.current.length > MAX_HISTORY) {
        undoStackRef.current.shift();
      }
      redoStackRef.current = [];
      syncHistoryCounts();
    },
    [syncHistoryCounts]
  );

  const materializeHeldAnimFrameIfNeeded = useCallback(() => {
    if (!animationModeRef.current || isPhotoshopHost) return;
    const framesArr = animFramesRef.current;
    const curIdx = activeAnimFrameIdxRef.current;
    const curFrame = framesArr[curIdx];
    if (!curFrame) return;

    if (curFrame.isBlankCel && !curFrame.isHeldExposure) {
      curFrame.isBlankCel = false;
      curFrame.dirtyFlat = true;
      return;
    }
    if (!curFrame.isHeldExposure) return;

    const srcIdx = resolveExposureFrameIndex(framesArr, curIdx);
    const srcFrame = framesArr[srcIdx];
    const clonedCanvases = srcFrame
      ? cloneCanvasMap(
          srcFrame.canvases.size > 0 ? srcFrame.canvases : layerCanvasesRef.current
        )
      : cloneCanvasMap(layerCanvasesRef.current);
    const clonedLayers = (srcFrame?.layers ?? layersRef.current).map((l) => ({ ...l }));
    const clonedShapes = clonePuppetShapes(srcFrame?.puppetShapes ?? puppetShapesRef.current);
    const clonedTape = cloneTapeStrips(srcFrame?.tapeStrips ?? tapeStripsRef.current);

    curFrame.isHeldExposure = false;
    curFrame.isBlankCel = false;
    curFrame.canvases = clonedCanvases;
    curFrame.layers = clonedLayers;
    curFrame.activeLayerId = srcFrame?.activeLayerId ?? activeLayerIdRef.current;
    curFrame.puppetShapes = clonedShapes;
    curFrame.tapeStrips = clonedTape;
    curFrame.dirtyFlat = true;

    layerCanvasesRef.current = clonedCanvases;
    layersRef.current = clonedLayers;
    setLayers(clonedLayers);
    puppetShapesRef.current = clonedShapes;
    setPuppetShapes(clonedShapes);
    tapeStripsRef.current = clonedTape;
    setTapeStrips(clonedTape);
  }, [isPhotoshopHost]);

  const pushUndo = useCallback(() => {
    materializeHeldAnimFrameIfNeeded();
    pushHistoryEntry(captureSnapshot());
  }, [materializeHeldAnimFrameIfNeeded, captureSnapshot, pushHistoryEntry]);

  const pushPatchUndo = useCallback(
    (
      layerId: string,
      ox: number,
      oy: number,
      W: number,
      H: number,
      prevActiveLayerId: string,
      createdLayerMeta?: LayerMeta,
      createdInsertIdx?: number
    ) => {
      if (W <= 0 || H <= 0) return;
      materializeHeldAnimFrameIfNeeded();
      const puppetSnap = [...puppetShapesRef.current];
      if (createdLayerMeta) {
        pushHistoryEntry({
          kind: 'patch',
          layerId,
          ox,
          oy,
          imageData: new ImageData(W, H),
          prevActiveLayerId,
          createdLayerMeta: { ...createdLayerMeta },
          createdInsertIdx,
          puppetShapes: puppetSnap,
        });
        return;
      }
      const c = layerCanvasesRef.current.get(layerId);
      const ctx = c?.getContext('2d');
      if (!c || !ctx) {
        pushUndo();
        return;
      }
      const imageData = ctx.getImageData(ox, oy, W, H);
      pushHistoryEntry({
        kind: 'patch',
        layerId,
        ox,
        oy,
        imageData,
        prevActiveLayerId,
        puppetShapes: puppetSnap,
      });
    },
    [pushHistoryEntry, pushUndo]
  );

  const restoreFullSnapshot = useCallback(
    (snap: Extract<HistoryEntry, { kind: 'full' }>) => {
      const nextMap = new Map<string, HTMLCanvasElement>();
      for (const item of snap.canvases) {
        const c = createOffscreenCanvas(item.imageData.width, item.imageData.height);
        const ctx = c.getContext('2d');
        if (ctx) ctx.putImageData(item.imageData, 0, 0);
        nextMap.set(item.id, c);
      }
      layerCanvasesRef.current = nextMap;
      if (snap.docSize) {
        docSizeRef.current = snap.docSize;
        setDocSize(snap.docSize);
      }
      const clonedLayers = snap.layers.map((l) => ({ ...l }));
      layersRef.current = clonedLayers;
      activeLayerIdRef.current = snap.activeLayerId;
      setLayers(clonedLayers);
      setActiveLayerId(snap.activeLayerId);
      if (snap.puppetShapes) {
        const restoredShapes = [...snap.puppetShapes];
        puppetShapesRef.current = restoredShapes;
        setPuppetShapes(restoredShapes);
      }
      bumpThumbVersion();
    },
    [bumpThumbVersion]
  );

  const applyHistoryEntry = useCallback(
    (entry: HistoryEntry, direction: 'undo' | 'redo'): HistoryEntry | null => {
      if (entry.kind === 'tape') {
        const prevStrips = tapeStripsRef.current.map((s) => ({
          ...s,
          points: s.points.map((p) => ({ ...p })),
        }));
        const nextStrips = entry.strips.map((s) => ({
          ...s,
          points: s.points.map((p) => ({ ...p })),
        }));
        tapeStripsRef.current = nextStrips;
        setTapeStrips(nextStrips);
        return { kind: 'tape', strips: prevStrips };
      }

      if (entry.kind === 'full') {
        const inverse = captureSnapshot();
        restoreFullSnapshot(entry);
        return inverse;
      }

      const w = entry.imageData.width;
      const h = entry.imageData.height;
      const curPuppetSnap = [...puppetShapesRef.current];

      if (entry.createdLayerMeta) {
        if (direction === 'undo') {
          const c = layerCanvasesRef.current.get(entry.layerId);
          const ctx = c?.getContext('2d');
          const paintedData = c && ctx ? ctx.getImageData(entry.ox, entry.oy, w, h) : new ImageData(w, h);
          layerCanvasesRef.current.delete(entry.layerId);
          const nextLayers = layersRef.current.filter((l) => l.id !== entry.layerId);
          layersRef.current = nextLayers;
          activeLayerIdRef.current = entry.prevActiveLayerId;
          setLayers(nextLayers);
          setActiveLayerId(entry.prevActiveLayerId);
          if (entry.puppetShapes) {
            const nextShapes = [...entry.puppetShapes];
            puppetShapesRef.current = nextShapes;
            setPuppetShapes(nextShapes);
          }
          bumpThumbVersion();
          return {
            kind: 'patch',
            layerId: entry.layerId,
            ox: entry.ox,
            oy: entry.oy,
            imageData: paintedData,
            prevActiveLayerId: entry.prevActiveLayerId,
            createdLayerMeta: entry.createdLayerMeta,
            createdInsertIdx: entry.createdInsertIdx,
            puppetShapes: curPuppetSnap,
          };
        } else {
          const { w: dw, h: dh } = docSizeRef.current;
          const c = createOffscreenCanvas(dw, dh);
          const ctx = c.getContext('2d');
          if (ctx) ctx.putImageData(entry.imageData, entry.ox, entry.oy);
          layerCanvasesRef.current.set(entry.layerId, c);
          const meta = { ...entry.createdLayerMeta };
          const nextLayers = [...layersRef.current];
          const idx = clamp(entry.createdInsertIdx ?? nextLayers.length, 0, nextLayers.length);
          nextLayers.splice(idx, 0, meta);
          layersRef.current = nextLayers;
          activeLayerIdRef.current = entry.layerId;
          setLayers(nextLayers);
          setActiveLayerId(entry.layerId);
          if (entry.puppetShapes) {
            const nextShapes = [...entry.puppetShapes];
            puppetShapesRef.current = nextShapes;
            setPuppetShapes(nextShapes);
          }
          bumpThumbVersion();
          return {
            kind: 'patch',
            layerId: entry.layerId,
            ox: entry.ox,
            oy: entry.oy,
            imageData: new ImageData(w, h),
            prevActiveLayerId: entry.prevActiveLayerId,
            createdLayerMeta: entry.createdLayerMeta,
            createdInsertIdx: entry.createdInsertIdx,
            puppetShapes: curPuppetSnap,
          };
        }
      }

      const target = layerCanvasesRef.current.get(entry.layerId);
      const tctx = target?.getContext('2d');
      if (!target || !tctx) return null;

      const curActiveId = activeLayerIdRef.current;
      const curData = tctx.getImageData(entry.ox, entry.oy, w, h);
      tctx.putImageData(entry.imageData, entry.ox, entry.oy);
      activeLayerIdRef.current = entry.prevActiveLayerId;
      setActiveLayerId(entry.prevActiveLayerId);
      if (entry.puppetShapes) {
        const nextShapes = [...entry.puppetShapes];
        puppetShapesRef.current = nextShapes;
        setPuppetShapes(nextShapes);
      }
      bumpThumbVersion();

      return {
        kind: 'patch',
        layerId: entry.layerId,
        ox: entry.ox,
        oy: entry.oy,
        imageData: curData,
        prevActiveLayerId: curActiveId,
        puppetShapes: curPuppetSnap,
      };
    },
    [bumpThumbVersion, captureSnapshot, restoreFullSnapshot]
  );

  const handleUndo = useCallback(() => {
    if (puppetSessionRef.current?.dirty) {
      setPuppetSession(null);
      return;
    }
    setPuppetSession(null);
    docEpochRef.current++;
    setTransformSession(null);
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    const inverse = applyHistoryEntry(prev, 'undo');
    if (inverse) redoStackRef.current.push(inverse);
    syncHistoryCounts();
  }, [applyHistoryEntry, syncHistoryCounts]);

  const handleRedo = useCallback(() => {
    setPuppetSession(null);
    docEpochRef.current++;
    setTransformSession(null);
    const next = redoStackRef.current.pop();
    if (!next) return;
    const inverse = applyHistoryEntry(next, 'redo');
    if (inverse) undoStackRef.current.push(inverse);
    syncHistoryCounts();
  }, [applyHistoryEntry, syncHistoryCounts]);

  const selectTool = useCallback(
    (nextTool: ToolId) => {
      altPrevToolRef.current = null;
      if (transformSession) setTransformSession(null);
      if (nextTool !== 'puppetTool') {
        if (puppetSessionRef.current) {
          if (puppetSessionRef.current.dirty) {
            puppetActionsRef.current.commit();
          } else {
            setPuppetSession(null);
          }
        }
        setPuppetEnvelopeMode(false);
        puppetEnvelopeModeRef.current = false;
      }
      if (nextTool === 'puppetTool') {
        setSelection(null);
      }
      if (nextTool !== 'tapeTool' && nextTool !== 'eyedropper' && nextTool !== 'puppetTool') {
        lastDrawToolBeforeTapeRef.current = nextTool;
      }
      if (nextTool === 'lasso' || nextTool === 'rectMarquee' || nextTool === 'ellipseMarquee') {
        lastShapeToolRef.current = nextTool;
      } else if (isBrushTool(nextTool)) {
        lastBrushToolRef.current = nextTool;
      }
      if (nextTool === 'tapeTool') {
        setTapeEnabled(true);
      }
      if (nextTool === 'smudgeLasso') {
        setSettings((prev) => (prev.eraserMode ? { ...prev, eraserMode: false } : prev));
      }
      setTool(nextTool);
      if (detectPhotoshopHost() === 'uxp') {
        if (nextTool === 'penTool') {
          postRequestPsBrushInfo();
          return;
        }
        const isBrushKind =
          nextTool === 'brushTool' ||
          nextTool === 'oilBrush' ||
          nextTool === 'washBrush' ||
          nextTool === 'watercolorBrush' ||
          nextTool === 'fanBrush';
        const psTool =
          isBrushKind && settingsRef.current.eraserMode
            ? 'eraserTool'
            : mapStudioToolToPsTool(nextTool);
        if (psTool) postSyncToolToPhotoshopHost(psTool);
      }
    },
    [transformSession]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (listeningShortcutId) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') {
          setListeningShortcutId(null);
          return;
        }
        if (e.key === 'Backspace' || e.key === 'Delete') {
          const targetId = listeningShortcutId;
          setShortcuts((prev) => ({ ...prev, [targetId]: '' }));
          setListeningShortcutId(null);
          return;
        }
        const combo = normalizeShortcutEvent(e);
        if (!combo) return;
        const targetId = listeningShortcutId;
        setShortcuts((prev) => {
          const next: ShortcutMap = { ...prev };
          for (const a of SHORTCUT_ACTIONS) {
            if (a.id !== targetId && next[a.id] === combo) {
              next[a.id] = '';
            }
          }
          next[targetId] = combo;
          return next;
        });
        setListeningShortcutId(null);
        return;
      }

      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;

      if (e.key === 'Escape') {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (mixTrayVisible) {
          setMixTrayVisible(false);
          return;
        }
        if (newCanvasOpen) {
          setNewCanvasOpen(false);
          return;
        }
        if (resizeCanvasOpen) {
          setResizeCanvasOpen(false);
          return;
        }
        if (liveResizeActive) {
          setLiveResizeActive(false);
          return;
        }
        if (showIOSGuide) {
          setShowIOSGuide(false);
          return;
        }
        if (transformSession) {
          setTransformSession(null);
          return;
        }
        if (puppetSessionRef.current) {
          puppetActionsRef.current.cancel();
          return;
        }
        if (activeTuningPopover) {
          setActiveTuningPopover(null);
          return;
        }
        if (tool === 'penTool' && penPathRef.current.anchors.length > 0) {
          if (penSelectedIdxRef.current !== null) {
            setPenSelectedIdx(null);
          } else {
            penActionsRef.current.clearPath();
          }
          return;
        }
        if (tool === 'tapeTool' && tapeSubAction === 'peelOne') {
          setTapeSubAction('draw');
          return;
        }
        setSelection(null);
        return;
      }

      if (shortcutsOpen || newCanvasOpen || resizeCanvasOpen || showIOSGuide) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        copyPasteActionsRef.current.copy();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        copyPasteActionsRef.current.paste();
        return;
      }

      if (puppetSessionRef.current && !transformSession && !e.metaKey && !e.ctrlKey) {
        if (e.key === 'Enter') {
          e.preventDefault();
          puppetActionsRef.current.commit();
          return;
        }
        if (
          (e.key === 'Backspace' || e.key === 'Delete') &&
          puppetSessionRef.current.selectedPointIdx !== null
        ) {
          e.preventDefault();
          puppetActionsRef.current.delPoint();
          return;
        }
      }

      if (tool === 'penTool' && !transformSession && !e.metaKey && !e.ctrlKey) {
        if ((e.key === 'Backspace' || e.key === 'Delete') && penPathRef.current.anchors.length > 0) {
          e.preventDefault();
          penActionsRef.current.delAnchor();
          return;
        }
        if (e.key === 'Enter' && penPathRef.current.anchors.length >= 2) {
          e.preventDefault();
          penActionsRef.current.stroke();
          return;
        }
      }

      if (animationModeRef.current && !isPhotoshopHost && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === ',' || e.key === 'ArrowLeft') {
          e.preventDefault();
          animActionsRef.current.step(-1);
          return;
        }
        if (e.key === '.' || e.key === 'ArrowRight') {
          e.preventDefault();
          animActionsRef.current.step(1);
          return;
        }
        if (e.code === 'Space' && e.shiftKey) {
          e.preventDefault();
          animActionsRef.current.togglePlay();
          return;
        }
        if (e.key.toLowerCase() === 'k') {
          e.preventDefault();
          animActionsRef.current.keySpan();
          return;
        }
        if (e.key.toLowerCase() === 'h' && !e.shiftKey) {
          e.preventDefault();
          animActionsRef.current.holdFrame();
          return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          const multiSelected = selectedAnimFramesRef.current.length >= 2;
          if (multiSelected || (!selection && !transformSession)) {
            e.preventDefault();
            animActionsRef.current.deleteSelectedFrames();
            return;
          }
        }
      }

      if (e.key === 'Alt' && !altPrevToolRef.current && tool !== 'eyedropper' && tool !== 'penTool' && tool !== 'puppetTool') {
        altPrevToolRef.current = tool;
        setTool('eyedropper');
        return;
      }

      const combo = normalizeShortcutEvent(e);
      if (!combo) return;
      const curShortcuts = shortcutsRef.current;
      const matched = SHORTCUT_ACTIONS.find((a) => curShortcuts[a.id] === combo);
      if (!matched) return;

      e.preventDefault();
      switch (matched.id) {
        case 'tool:lasso':
          selectTool('lasso');
          break;
        case 'tool:smudgeLasso':
          selectTool('smudgeLasso');
          break;
        case 'tool:rectMarquee':
          selectTool('rectMarquee');
          break;
        case 'tool:ellipseMarquee':
          selectTool('ellipseMarquee');
          break;
        case 'tool:brushTool':
          selectTool('brushTool');
          break;
        case 'tool:oilBrush':
          selectTool('oilBrush');
          break;
        case 'tool:fanBrush':
          selectTool('fanBrush');
          break;
        case 'tool:washBrush':
          selectTool('washBrush');
          break;
        case 'tool:watercolorBrush':
          selectTool('watercolorBrush');
          break;
        case 'tool:penTool':
          selectTool('penTool');
          break;
        case 'tool:tapeTool':
          selectTool('tapeTool');
          break;
        case 'tool:puppetTool':
          selectTool('puppetTool');
          break;
        case 'tool:eyedropper':
          selectTool('eyedropper');
          break;
        case 'mode:wetPaper':
          setWetPaper((v) => !v);
          break;
        case 'mode:toggleTape':
          if (tapeStripsRef.current.length === 0) {
            selectTool('tapeTool');
          } else {
            setTapeEnabled((v) => !v);
          }
          break;
        case 'mode:eraser': {
          altPrevToolRef.current = null;
          setSettings((prev) => {
            const next = !prev.eraserMode;
            return {
              ...prev,
              eraserMode: next,
              smudgeMode: next ? false : prev.smudgeMode,
              oilSmudge: next ? false : prev.oilSmudge,
              washMode: next ? false : prev.washMode,
            };
          });
          if (tool === 'smudgeLasso') setTool('lasso');
          break;
        }
        case 'mode:smudge': {
          const anySmudgeOn =
            !settingsRef.current.eraserMode &&
            (settingsRef.current.smudgeMode || settingsRef.current.oilSmudge || tool === 'smudgeLasso');
          if (anySmudgeOn) {
            setSettings((prev) => ({
              ...prev,
              smudgeMode: false,
              wetSmudge: false,
              oilSmudge: false,
              oilMix: false,
            }));
            if (tool === 'smudgeLasso') {
              setTool(lastShapeToolRef.current || 'lasso');
            }
          } else {
            setSettings((prev) => ({
              ...prev,
              smudgeMode: true,
              eraserMode: false,
              washMode: false,
              pureNoise: false,
              hatchingCharcoal: false,
              mixerLasso: false,
            }));
          }
          break;
        }
        case 'mode:wetSmudge': {
          const smudgingNow =
            !settingsRef.current.eraserMode &&
            (settingsRef.current.smudgeMode || settingsRef.current.oilSmudge || tool === 'smudgeLasso');
          setSettings((prev) => {
            if (!prev.wetSmudge || prev.oilSmudge) {
              return { ...prev, wetSmudge: true, oilSmudge: false, smudgeMode: true, eraserMode: false, washMode: false, pureNoise: false, hatchingCharcoal: false, mixerLasso: false };
            }
            if (!smudgingNow) {
              return { ...prev, oilSmudge: false, smudgeMode: true, eraserMode: false, washMode: false, pureNoise: false, hatchingCharcoal: false, mixerLasso: false };
            }
            return { ...prev, wetSmudge: false };
          });
          break;
        }
        case 'mode:oilSmudge': {
          const smudgingNow =
            !settingsRef.current.eraserMode &&
            (settingsRef.current.smudgeMode || settingsRef.current.oilSmudge || tool === 'smudgeLasso');
          setSettings((prev) => {
            if (!prev.oilSmudge || !smudgingNow) {
              return {
                ...prev,
                oilSmudge: true,
                wetSmudge: false,
                smudgeMode: true,
                eraserMode: false,
                washMode: false,
                proMode: false,
                pureNoise: false,
                hatchingCharcoal: false,
                mixerLasso: false,
              };
            }
            return { ...prev, oilSmudge: false, smudgeMode: false };
          });
          break;
        }
        case 'mode:oilMix': {
          const smudgingNow =
            !settingsRef.current.eraserMode &&
            (settingsRef.current.smudgeMode || settingsRef.current.oilSmudge || tool === 'smudgeLasso');
          setSettings((prev) => {
            if (!prev.oilMix || !prev.oilSmudge || !smudgingNow) {
              return {
                ...prev,
                oilSmudge: true,
                oilMix: true,
                wetSmudge: false,
                smudgeMode: true,
                eraserMode: false,
                washMode: false,
                proMode: false,
                pureNoise: false,
                hatchingCharcoal: false,
                mixerLasso: false,
              };
            }
            return { ...prev, oilMix: false };
          });
          break;
        }
        case 'mode:mixNoise': {
          const next = !settingsRef.current.mixerLasso;
          setSettings((prev) => ({
            ...prev,
            mixerLasso: next,
            pureNoise: next ? false : prev.pureNoise,
            hatchingCharcoal: next ? false : prev.hatchingCharcoal,
            proMode: next ? false : prev.proMode,
            washMode: next ? false : prev.washMode,
            smudgeMode: next ? false : prev.smudgeMode,
            oilSmudge: next ? false : prev.oilSmudge,
            eraserMode: next ? false : prev.eraserMode,
          }));
          if (next && (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
            setTool('lasso');
          }
          break;
        }
        case 'mode:pureNoise': {
          const next = !settingsRef.current.pureNoise;
          setSettings((prev) => ({
            ...prev,
            pureNoise: next,
            hatchingCharcoal: next ? false : prev.hatchingCharcoal,
            mixerLasso: next ? false : prev.mixerLasso,
            proMode: next ? false : prev.proMode,
            washMode: next ? false : prev.washMode,
            smudgeMode: next ? false : prev.smudgeMode,
            oilSmudge: next ? false : prev.oilSmudge,
            eraserMode: next ? false : prev.eraserMode,
          }));
          if (next && (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
            setTool('lasso');
          }
          break;
        }
        case 'mode:hatchCharcoal': {
          const next = !settingsRef.current.hatchingCharcoal;
          setSettings((prev) => ({
            ...prev,
            hatchingCharcoal: next,
            pureNoise: next ? false : prev.pureNoise,
            mixerLasso: next ? false : prev.mixerLasso,
            proMode: next ? false : prev.proMode,
            washMode: next ? false : prev.washMode,
            smudgeMode: next ? false : prev.smudgeMode,
            oilSmudge: next ? false : prev.oilSmudge,
            eraserMode: next ? false : prev.eraserMode,
          }));
          if (next && (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
            setTool('lasso');
          }
          break;
        }
        case 'noise:stipple':
        case 'noise:charcoal':
        case 'noise:spray':
        case 'noise:diagonal':
        case 'noise:spatter': {
          const preset = matched.id.split(':')[1] as PureNoisePreset;
          setSettings((prev) => ({
            ...prev,
            pureNoise: true,
            pureNoisePreset: preset,
            hatchingCharcoal: false,
            mixerLasso: false,
            proMode: false,
            washMode: false,
            smudgeMode: false,
            oilSmudge: false,
            eraserMode: false,
          }));
          if (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper') {
            setTool('lasso');
          }
          break;
        }
        case 'mode:wash': {
          const next = !settingsRef.current.washMode;
          setSettings((prev) => ({
            ...prev,
            washMode: next,
            proMode: next ? false : prev.proMode,
            smudgeMode: next ? false : prev.smudgeMode,
            oilSmudge: next ? false : prev.oilSmudge,
            eraserMode: next ? false : prev.eraserMode,
            pureNoise: next ? false : prev.pureNoise,
            hatchingCharcoal: next ? false : prev.hatchingCharcoal,
            mixerLasso: next ? false : prev.mixerLasso,
          }));
          if (next && tool === 'smudgeLasso') setTool('lasso');
          break;
        }
        case 'mode:pro': {
          const next = !settingsRef.current.proMode;
          setSettings((prev) => ({
            ...prev,
            proMode: next,
            smudgeMode: next ? false : prev.smudgeMode,
            oilSmudge: next ? false : prev.oilSmudge,
            eraserMode: next ? false : prev.eraserMode,
            washMode: next ? false : prev.washMode,
            pureNoise: next ? false : prev.pureNoise,
            hatchingCharcoal: next ? false : prev.hatchingCharcoal,
            mixerLasso: next ? false : prev.mixerLasso,
          }));
          if (next && (tool === 'smudgeLasso' || tool === 'brushTool' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
            altPrevToolRef.current = null;
            setTool('lasso');
          }
          break;
        }
        case 'mode:oilWet':
          updateSetting('oilWetLook', !settingsRef.current.oilWetLook);
          break;
        case 'mode:gouachePro': {
          const next = !settingsRef.current.gouachePro;
          setSettings((prev) => ({
            ...prev,
            gouachePro: next,
            proBrush: next ? false : prev.proBrush,
            oilPro: next ? false : prev.oilPro,
            smudgeMode: next ? false : prev.smudgeMode,
            oilSmudge: next ? false : prev.oilSmudge,
            eraserMode: next ? false : prev.eraserMode,
          }));
          setActiveTuningPopover(next ? 'gouachePro' : null);
          break;
        }
        case 'mode:canvasWet': {
          const next = !settingsRef.current.canvasWetLook;
          updateSetting('canvasWetLook', next);
          setActiveTuningPopover(next ? 'canvasWet' : null);
          break;
        }
        case 'action:transform':
          if (transformSession) transformActionsRef.current.cancel();
          else transformActionsRef.current.start();
          break;
        case 'action:lassoPopover':
          setActiveTuningPopover((v) => (v === 'lasso' ? null : 'lasso'));
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Alt' && altPrevToolRef.current) {
        setTool(altPrevToolRef.current);
        altPrevToolRef.current = null;
      }
    };

    const onBlur = () => {
      if (altPrevToolRef.current) {
        setTool(altPrevToolRef.current);
        altPrevToolRef.current = null;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    handleUndo,
    handleRedo,
    selectTool,
    tool,
    transformSession,
    listeningShortcutId,
    shortcutsOpen,
    mixTrayVisible,
    newCanvasOpen,
    resizeCanvasOpen,
    liveResizeActive,
    showIOSGuide,
    activeTuningPopover,
    tapeSubAction,
  ]);

  const updateSetting = <K extends keyof BrushSettings>(key: K, value: BrushSettings[K]) => {
    setActiveBuiltIn(null);
    setActiveSavedId(null);
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const applyBuiltInPreset = (key: keyof typeof BUILT_IN_PRESETS) => {
    setActiveBuiltIn(key);
    setActiveSavedId(null);
    setSettings((prev) => ({ ...prev, ...BUILT_IN_PRESETS[key].patch }));
  };

  const handleStorePreset = () => {
    if (savedPresets.length >= MAX_SAVED_PRESETS) return;
    const usedNames = new Set(savedPresets.map((p) => p.name.trim().toLowerCase()));
    let num = 1;
    while (usedNames.has(`preset ${num}`)) num++;
    const next: SavedPreset = {
      id: `preset-${Date.now()}`,
      name: `Preset ${num}`,
      settings: { ...settings },
    };
    setSavedPresets((prev) => [...prev, next].slice(0, MAX_SAVED_PRESETS));
    setActiveSavedId(next.id);
    setActiveBuiltIn(null);
  };

  const handleLoadSavedPreset = (preset: SavedPreset) => {
    setSettings(sanitizeBrushSettings(preset.settings));
    setActiveSavedId(preset.id);
    setActiveBuiltIn(null);
  };

  const handleDeleteSavedPreset = (id: string) => {
    setSavedPresets((prev) => prev.filter((p) => p.id !== id));
    if (activeSavedId === id) setActiveSavedId(null);
  };

  const handleResetSettings = () => {
    setSettings({ ...DEFAULT_SETTINGS });
    setActiveBuiltIn('gouache');
    setActiveSavedId(null);
  };

  const ensureLayerCanvas = useCallback((id: string): HTMLCanvasElement => {
    materializeHeldAnimFrameIfNeeded();
    let c = layerCanvasesRef.current.get(id);
    if (!c) {
      const { w, h } = docSizeRef.current;
      c = createOffscreenCanvas(w, h);
      layerCanvasesRef.current.set(id, c);
    }
    return c;
  }, [materializeHeldAnimFrameIfNeeded]);

  const compositeRgbaOntoLayer = useCallback(
    (
      layer: LayerMeta,
      rgba: Uint8ClampedArray,
      W: number,
      H: number,
      ox: number,
      oy: number,
      isErase = false
    ) => {
      if (W <= 0 || H <= 0) return;
      if (isErase && layer.lockedAlpha) return;
      const target = ensureLayerCanvas(layer.id);
      const tctx = target.getContext('2d');
      if (!tctx) return;

      if (!compositeScratchRef.current) {
        compositeScratchRef.current = document.createElement('canvas');
      }
      const tmp = compositeScratchRef.current;
      if (tmp.width < W) tmp.width = W;
      if (tmp.height < H) tmp.height = H;
      const tmpCtx = tmp.getContext('2d');
      if (!tmpCtx) return;

      const pixelSlice =
        rgba.buffer instanceof ArrayBuffer
          ? new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength)
          : new Uint8ClampedArray(rgba);

      const tMask = tapeMaskRef.current;
      const curDoc = docSizeRef.current;
      let maskedSlice = pixelSlice;
      if (tMask && tMask.length === curDoc.w * curDoc.h) {
        maskedSlice = new Uint8ClampedArray(pixelSlice);
        for (let y = 0; y < H; y++) {
          const gy = oy + y;
          const rowOut = y * W;
          if (gy < 0 || gy >= curDoc.h) {
            for (let x = 0; x < W; x++) maskedSlice[(rowOut + x) * 4 + 3] = 0;
            continue;
          }
          const rowMask = gy * curDoc.w;
          for (let x = 0; x < W; x++) {
            const gx = ox + x;
            if (gx < 0 || gx >= curDoc.w) {
              maskedSlice[(rowOut + x) * 4 + 3] = 0;
              continue;
            }
            const tVal = tMask[rowMask + gx];
            if (tVal > 0) {
              const aIdx = (rowOut + x) * 4 + 3;
              maskedSlice[aIdx] = Math.round((maskedSlice[aIdx] * (255 - tVal)) / 255);
            }
          }
        }
      }

      const img = new ImageData(maskedSlice, W, H);
      tmpCtx.putImageData(img, 0, 0);

      tctx.save();
      tctx.globalCompositeOperation = isErase
        ? 'destination-out'
        : layer.lockedAlpha
        ? 'source-atop'
        : 'source-over';
      tctx.drawImage(tmp, 0, 0, W, H, ox, oy, W, H);
      tctx.restore();
      const nextVer = bumpThumbVersion();
      canvasRef.current?.redrawComposite(nextVer, { x: ox, y: oy, w: W, h: H });
      canvasRef.current?.clearPendingOverlay();
    },
    [ensureLayerCanvas, bumpThumbVersion]
  );

  const addLayerAboveActive = useCallback(
    (
      baseList: LayerMeta[],
      currentActiveId: string
    ): { nextLayers: LayerMeta[]; created: LayerMeta; insertAt: number } => {
      const num = layerCounterRef.current++;
      const created: LayerMeta = {
        id: `layer-${Date.now()}-${num}`,
        name: `Layer ${num}`,
        visible: true,
        opacity: 100,
        clipped: false,
        lockedAlpha: false,
      };
      const { w, h } = docSizeRef.current;
      layerCanvasesRef.current.set(created.id, createOffscreenCanvas(w, h));
      const idx = baseList.findIndex((l) => l.id === currentActiveId);
      const insertAt = idx >= 0 ? idx + 1 : baseList.length;
      const nextLayers = [...baseList];
      nextLayers.splice(insertAt, 0, created);
      return { nextLayers, created, insertAt };
    },
    []
  );

  const compositeSmudgeOntoLayer = useCallback(
    (
      layer: LayerMeta,
      rgba: Uint8ClampedArray,
      smudgeMask: Float32Array | undefined,
      W: number,
      H: number,
      ox: number,
      oy: number
    ) => {
      if (W <= 0 || H <= 0) return;
      if (!smudgeMask) {
        compositeRgbaOntoLayer(layer, rgba, W, H, ox, oy);
        return;
      }
      const target = ensureLayerCanvas(layer.id);
      const tctx = target.getContext('2d');
      if (!tctx) return;

      const dstImg = tctx.getImageData(ox, oy, W, H);
      const dst = dstImg.data;
      const locked = layer.lockedAlpha;
      const pxCount = W * H;
      const tMask = tapeMaskRef.current;
      const curDoc = docSizeRef.current;
      const hasTape = Boolean(tMask && tMask.length === curDoc.w * curDoc.h);

      for (let i = 0; i < pxCount; i++) {
        let m = smudgeMask[i];
        if (m <= 0.002) continue;
        if (hasTape && tMask) {
          const lx = i % W;
          const ly = (i - lx) / W;
          const gx = ox + lx;
          const gy = oy + ly;
          if (gx < 0 || gx >= curDoc.w || gy < 0 || gy >= curDoc.h) continue;
          const tVal = tMask[gy * curDoc.w + gx];
          if (tVal >= 255) continue;
          if (tVal > 0) {
            m *= (255 - tVal) / 255;
            if (m <= 0.002) continue;
          }
        }
        const o4 = i * 4;
        const dA = dst[o4 + 3] / 255;
        const sA = rgba[o4 + 3] / 255;

        if (locked) {
          if (dA <= 0.002 || sA <= 0.002) continue;
          const k = m * sA;
          dst[o4] = clamp(Math.round(dst[o4] + (rgba[o4] - dst[o4]) * k), 0, 255);
          dst[o4 + 1] = clamp(Math.round(dst[o4 + 1] + (rgba[o4 + 1] - dst[o4 + 1]) * k), 0, 255);
          dst[o4 + 2] = clamp(Math.round(dst[o4 + 2] + (rgba[o4 + 2] - dst[o4 + 2]) * k), 0, 255);
        } else {
          const outA = dA + (sA - dA) * m;
          if (outA <= 0.002) {
            dst[o4] = 0;
            dst[o4 + 1] = 0;
            dst[o4 + 2] = 0;
            dst[o4 + 3] = 0;
          } else {
            const dPreR = dst[o4] * dA;
            const dPreG = dst[o4 + 1] * dA;
            const dPreB = dst[o4 + 2] * dA;
            const sPreR = rgba[o4] * sA;
            const sPreG = rgba[o4 + 1] * sA;
            const sPreB = rgba[o4 + 2] * sA;
            dst[o4] = clamp(Math.round((dPreR + (sPreR - dPreR) * m) / outA), 0, 255);
            dst[o4 + 1] = clamp(Math.round((dPreG + (sPreG - dPreG) * m) / outA), 0, 255);
            dst[o4 + 2] = clamp(Math.round((dPreB + (sPreB - dPreB) * m) / outA), 0, 255);
            dst[o4 + 3] = clamp(Math.round(outA * 255), 0, 255);
          }
        }
      }

      tctx.putImageData(dstImg, ox, oy);
      const nextVer = bumpThumbVersion();
      canvasRef.current?.redrawComposite(nextVer, { x: ox, y: oy, w: W, h: H });
      canvasRef.current?.clearPendingOverlay();
    },
    [compositeRgbaOntoLayer, ensureLayerCanvas, bumpThumbVersion]
  );

  const enqueueRenderTask = useCallback((task: (queuedEpoch: number) => Promise<void>) => {
    const queuedEpoch = docEpochRef.current;
    activeRenderCountRef.current += 1;
    if (renderIndicatorTimerRef.current === null) {
      renderIndicatorTimerRef.current = window.setTimeout(() => {
        renderIndicatorTimerRef.current = null;
        if (activeRenderCountRef.current > 0) {
          setIsRendering(true);
        }
      }, 28);
    }
    const run = async () => {
      try {
        if (queuedEpoch === docEpochRef.current) {
          await task(queuedEpoch);
        }
      } finally {
        activeRenderCountRef.current = Math.max(0, activeRenderCountRef.current - 1);
        if (activeRenderCountRef.current === 0) {
          if (renderIndicatorTimerRef.current !== null) {
            window.clearTimeout(renderIndicatorTimerRef.current);
            renderIndicatorTimerRef.current = null;
          }
          setIsRendering(false);
        }
      }
    };
    renderChainRef.current = renderChainRef.current.then(run, run);
    return renderChainRef.current;
  }, []);

  const runSmudgeSelectionTask = useCallback(
    async (sel: ActiveSelection, queuedEpoch: number) => {
      const curSettings = settingsRef.current;
      const curDoc = docSizeRef.current;
      const curFg = fgColorRef.current;
      const built = buildSelectionMask(sel, curDoc.w, curDoc.h, curSettings);
      if (!built) return;

      const srcRgba = canvasRef.current?.samplePaintRegion(built.ox, built.oy, built.W, built.H);
      if (!srcRgba) return;

      let hasPaint = false;
      for (let i = 3; i < srcRgba.length; i += 4) {
        if (srcRgba[i] > 0) {
          hasPaint = true;
          break;
        }
      }
      if (!hasPaint) {
        if (curSettings.instant) setSelection(null);
        return;
      }

      const isMixerSmudge =
        !curSettings.eraserMode &&
        sel.mode !== 'smudge' &&
        !curSettings.smudgeMode &&
        !curSettings.oilSmudge &&
        !curSettings.washMode &&
        !curSettings.proMode &&
        !curSettings.pureNoise &&
        !curSettings.hatchingCharcoal &&
        curSettings.mixerLasso;

      const res = await runGouacheRender({
        kind: 'smudge',
        smoothRadius: curSettings.smooth,
        mask: built.mask,
        alphaMask: null,
        opMask: built.opMask ?? null,
        dryMask: built.dryMask,
        edgeFadeAlpha: built.edgeFadeAlpha ?? null,
        edgeFadeMix: built.edgeFadeMix ?? null,
        noiseGradMask: built.noiseGradMask ?? null,
        alongProg: built.alongProg ?? null,
        strokeLen: built.strokeLen,
        srcRgba,
        W: built.W,
        H: built.H,
        ox: built.ox,
        oy: built.oy,
        fg: curFg,
        bandW: built.bandW,
        bristleW: built.bristleW,
        edge: curSettings.edge / 100,
        dry: curSettings.dry / 100,
        dryScale: curSettings.dryScale,
        cv: curSettings.colour / 100,
        wc: curSettings.warmcool / 100,
        blur: curSettings.blur,
        edgeBlurNoise: curSettings.edgeBlurNoise / 100,
        edgeJitter: curSettings.edgeJitter / 100,
        edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
        wobble: curSettings.wobble,
        spacing: curSettings.spacing / 100,
        curve: curSettings.curve / 100,
        opacity: curSettings.opacity / 100,
        angleDeg: curSettings.angle,
        autoAngle: curSettings.auto,
        oilWet: curSettings.canvasWetLook ? false : curSettings.oilWetLook,
        globalCanvasWet: curSettings.canvasWetLook,
        wetSmudge: curSettings.wetSmudge,
        oilSmudge: !isMixerSmudge && curSettings.oilSmudge,
        oilMix: !isMixerSmudge && curSettings.oilSmudge && curSettings.oilMix,
        wetLightAngle: curSettings.wetLightAngle,
        wetLightIntensity: curSettings.wetLightIntensity / 100,
        bristleVar: curSettings.oilBristleColorVar / 100,
        strokeVar: curSettings.oilStrokeColorVar / 100,
        oilBristleStyle: curSettings.oilBristleStyle,
        oilMixPressureSize: curSettings.pressureSize,
        oilMixPressureOpacity: curSettings.pressureOpacity,
        oilMixPressureDry: curSettings.pressureDry,
        oilMixPressureSizeCurve: curSettings.pressureSizeCurve,
        noiseScale: 1,
        smudgePickup: curSettings.smudgePickup / 100,
        smudgeMix: curSettings.smudgeMix / 100,
        smudgeRadius: curSettings.smudgeRadius / 100,
        smudgeCarry: curSettings.smudgeCarry / 100,
        smudgeDilution: curSettings.smudgeDilution,
        mixerLasso: isMixerSmudge,
        mixerSpread: curSettings.mixerSpread,
        mixerSize: curSettings.mixerSize,
        mixerBalance: curSettings.mixerBalance,
        mixerInvert: curSettings.mixerInvert,
        canvasTextureScale: canvasTextureScaleRef.current,
        canvasTextureEnabled: canvasTextureEnabledRef.current,
        wetPaper: wetPaperRef.current,
      });

      if (queuedEpoch !== docEpochRef.current) return;
      const curLayers = layersRef.current;
      const curActiveId = activeLayerIdRef.current;
      const targetLayer = curLayers.find((l) => l.id === curActiveId) ?? curLayers[curLayers.length - 1];
      if (!targetLayer) return;

      pushPatchUndo(targetLayer.id, res.ox, res.oy, res.W, res.H, curActiveId);
      setLastAutoDeg(res.deg);
      compositeSmudgeOntoLayer(
        targetLayer,
        res.rgba,
        res.smudgeMask,
        res.W,
        res.H,
        res.ox,
        res.oy
      );
      if (curSettings.instant) {
        setSelection(null);
      }
    },
    [pushPatchUndo, compositeSmudgeOntoLayer]
  );

  const applySelection = useCallback(
    (sel: ActiveSelection) =>
      enqueueRenderTask(async (queuedEpoch) => {
        const curSettings = settingsRef.current;
        const isErase = curSettings.eraserMode && sel.mode !== 'smudge';
        const isMixerSel =
          !isErase &&
          sel.mode !== 'smudge' &&
          !curSettings.smudgeMode &&
          !curSettings.oilSmudge &&
          !curSettings.washMode &&
          !curSettings.proMode &&
          !curSettings.pureNoise &&
          !curSettings.hatchingCharcoal &&
          curSettings.mixerLasso;
        if (!isErase && (sel.mode === 'smudge' || curSettings.smudgeMode || curSettings.oilSmudge || isMixerSel)) {
          await runSmudgeSelectionTask(sel, queuedEpoch);
          return;
        }

        const curDoc = docSizeRef.current;
        const curFg = fgColorRef.current;
        const built = buildSelectionMask(sel, curDoc.w, curDoc.h, curSettings);
        if (!built) return;

        const isProBrushSel = !isErase && curSettings.proBrush && !curSettings.proMode && !curSettings.pureNoise && !curSettings.hatchingCharcoal;
        const isOilProSel = !isErase && !isProBrushSel && curSettings.oilPro && !curSettings.proMode && !curSettings.pureNoise && !curSettings.hatchingCharcoal;
        const isGouacheProSel = !isErase && !isProBrushSel && !isOilProSel && curSettings.gouachePro && !curSettings.proMode && !curSettings.pureNoise && !curSettings.hatchingCharcoal;
        const isWashSel = !isErase && !isProBrushSel && !isOilProSel && !isGouacheProSel && curSettings.washMode && !curSettings.proMode;
        const isPureNoiseSel = !isProBrushSel && !isOilProSel && !isGouacheProSel && !isWashSel && curSettings.pureNoise && !curSettings.proMode;
        const isHatchSel = !isProBrushSel && !isOilProSel && !isGouacheProSel && !isWashSel && !isPureNoiseSel && curSettings.hatchingCharcoal && !curSettings.proMode;
        const srcRgba = isWashSel || isGouacheProSel || isOilProSel || isProBrushSel
          ? canvasRef.current?.samplePaintRegion(built.ox, built.oy, built.W, built.H) ?? null
          : null;

        const res = await runGouacheRender(
          isProBrushSel
            ? {
                kind: 'proBrush',
                smoothRadius: curSettings.smooth,
                mask: built.mask,
                alphaMask: null,
                opMask: built.opMask ?? null,
                dryMask: built.dryMask,
                edgeFadeAlpha: built.edgeFadeAlpha ?? null,
                srcRgba,
                W: built.W,
                H: built.H,
                ox: built.ox,
                oy: built.oy,
                fg: curFg,
                dirtyColors: dirtyBrushColorsRef.current,
                bandW: computeBaseBrushDiameter(curDoc.w, curSettings.brush),
                bristleW: built.bristleW,
                edge: curSettings.edge / 100,
                dry: curSettings.dry / 100,
                dryScale: curSettings.dryScale,
                cv: curSettings.colour / 100,
                wc: curSettings.warmcool / 100,
                blur: curSettings.blur,
                edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                edgeJitter: curSettings.edgeJitter / 100,
                edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                wobble: curSettings.wobble,
                spacing: curSettings.spacing / 100,
                curve: curSettings.curve / 100,
                opacity: curSettings.opacity / 100,
                angleDeg: curSettings.angle,
                autoAngle: curSettings.auto,
                accumulateReal: curSettings.accumulateReal,
                canvasTextureScale: canvasTextureScaleRef.current,
                canvasTextureEnabled: canvasTextureEnabledRef.current,
                wetPaper: wetPaperRef.current,
                bristleVar: curSettings.oilBristleColorVar / 100,
                strokeVar: curSettings.oilStrokeColorVar / 100,
                proBrushTip: curSettings.proBrushTip,
                proBrushTipAngle: curSettings.proBrushTipAngle,
                proBrushBarrelRoll: curSettings.proBrushBarrelRoll,
                proBrushTiltFollow: curSettings.proBrushTiltFollow,
                proBrushSeparation: curSettings.proBrushSeparation / 100,
                proBrushChalk: curSettings.proBrushChalk / 100,
                proBrushFlow: curSettings.proBrushFlow / 100,
                proBrushMix: curSettings.proBrushMix / 100,
                lassoArchSign: built.lassoArchSign ?? null,
              }
            : isOilProSel
            ? {
                kind: 'oilPro',
                smoothRadius: curSettings.smooth,
                mask: built.mask,
                alphaMask: null,
                opMask: built.opMask ?? null,
                dryMask: built.dryMask,
                edgeFadeAlpha: built.edgeFadeAlpha ?? null,
                srcRgba,
                W: built.W,
                H: built.H,
                ox: built.ox,
                oy: built.oy,
                fg: curFg,
                dirtyColors: dirtyBrushColorsRef.current,
                bandW: computeBaseBrushDiameter(curDoc.w, curSettings.brush),
                bristleW: built.bristleW,
                edge: curSettings.edge / 100,
                dry: curSettings.dry / 100,
                dryScale: curSettings.dryScale,
                cv: curSettings.colour / 100,
                wc: curSettings.warmcool / 100,
                blur: curSettings.blur,
                edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                edgeJitter: curSettings.edgeJitter / 100,
                edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                wobble: curSettings.wobble,
                spacing: curSettings.spacing / 100,
                curve: curSettings.curve / 100,
                opacity: curSettings.opacity / 100,
                angleDeg: curSettings.angle,
                autoAngle: curSettings.auto,
                accumulateReal: curSettings.accumulateReal,
                canvasTextureScale: canvasTextureScaleRef.current,
                canvasTextureEnabled: canvasTextureEnabledRef.current,
                wetPaper: wetPaperRef.current,
                oilWet: curSettings.canvasWetLook ? false : curSettings.oilWetLook,
                globalCanvasWet: curSettings.canvasWetLook,
                wetLightAngle: curSettings.wetLightAngle,
                wetLightIntensity: curSettings.wetLightIntensity / 100,
                oilProStyle: curSettings.oilProStyle,
                oilProSplay: curSettings.oilProSplay / 100,
                oilProBody: curSettings.oilProBody / 100,
                oilProMix: curSettings.oilProMix / 100,
                oilProLoad: curSettings.oilProLoad / 100,
                bristleVar: curSettings.oilBristleColorVar / 100,
                strokeVar: curSettings.oilStrokeColorVar / 100,
                strokeLen: built.strokeLen,
                lassoAngleDeg: built.lassoAngleDeg ?? null,
                lassoArchSign: built.lassoArchSign ?? null,
                lassoSpeed: built.lassoSpeed ?? null,
              }
            : isGouacheProSel
            ? {
                kind: 'gouachePro',
                smoothRadius: curSettings.smooth,
                mask: built.mask,
                alphaMask: null,
                opMask: built.opMask ?? null,
                dryMask: built.dryMask,
                edgeFadeAlpha: built.edgeFadeAlpha ?? null,
                edgeFadeMix: built.edgeFadeMix ?? null,
                srcRgba,
                W: built.W,
                H: built.H,
                ox: built.ox,
                oy: built.oy,
                fg: curFg,
                dirtyColors: dirtyBrushColorsRef.current,
                bandW: computeBaseBrushDiameter(curDoc.w, curSettings.brush),
                bristleW: built.bristleW,
                edge: curSettings.edge / 100,
                dry: curSettings.dry / 100,
                dryScale: curSettings.dryScale,
                cv: curSettings.colour / 100,
                wc: curSettings.warmcool / 100,
                blur: curSettings.blur,
                edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                edgeJitter: curSettings.edgeJitter / 100,
                edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                wobble: curSettings.wobble,
                spacing: curSettings.spacing / 100,
                curve: curSettings.curve / 100,
                opacity: curSettings.opacity / 100,
                angleDeg: curSettings.angle,
                autoAngle: curSettings.auto,
                accumulateReal: curSettings.accumulateReal,
                canvasTextureScale: canvasTextureScaleRef.current,
                canvasTextureEnabled: canvasTextureEnabledRef.current,
                wetPaper: wetPaperRef.current,
                gouacheProStyle: curSettings.gouacheProStyle,
                gouacheProFlow: curSettings.gouacheProFlow / 100,
                gouacheProReactivate: curSettings.gouacheProReactivate / 100,
                gouacheProChalk: curSettings.gouacheProChalk / 100,
                gouacheProTooth: curSettings.gouacheProTooth / 100,
                bristleVar: curSettings.oilBristleColorVar / 100,
                strokeVar: curSettings.oilStrokeColorVar / 100,
                strokeLen: built.strokeLen,
                lassoAngleDeg: built.lassoAngleDeg ?? null,
                lassoArchSign: built.lassoArchSign ?? null,
                lassoSpeed: built.lassoSpeed ?? null,
                heavyStrokeAlpha: curSettings.heavyStrokeAlpha,
              }
            : isWashSel
            ? {
                kind: 'washBrush',
                smoothRadius: curSettings.smooth,
                mask: built.mask,
                alphaMask: null,
                opMask: built.opMask ?? null,
                dryMask: built.dryMask,
                edgeFadeAlpha: built.edgeFadeAlpha ?? null,
                edgeFadeMix: built.edgeFadeMix ?? null,
                srcRgba,
                W: built.W,
                H: built.H,
                ox: built.ox,
                oy: built.oy,
                fg: curFg,
                bandW: built.bandW,
                bristleW: built.bristleW,
                edge: curSettings.edge / 100,
                dry: curSettings.dry / 100,
                dryScale: curSettings.dryScale,
                cv: curSettings.colour / 100,
                wc: curSettings.warmcool / 100,
                blur: curSettings.blur,
                edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                edgeJitter: curSettings.edgeJitter / 100,
                edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                wobble: curSettings.wobble,
                spacing: curSettings.spacing / 100,
                curve: curSettings.curve / 100,
                opacity: curSettings.opacity / 100,
                angleDeg: curSettings.angle,
                autoAngle: curSettings.auto,
                oilWet: curSettings.canvasWetLook ? false : curSettings.oilWetLook,
                globalCanvasWet: curSettings.canvasWetLook,
                wetLightAngle: curSettings.wetLightAngle,
                wetLightIntensity: curSettings.wetLightIntensity / 100,
                bristleVar: curSettings.oilBristleColorVar / 100,
                strokeVar: curSettings.oilStrokeColorVar / 100,
                oilBristleStyle: curSettings.oilBristleStyle,
                accumulateReal: curSettings.accumulateReal,
                washDilution: curSettings.washDilution / 100,
                washConcentration: curSettings.washConcentration / 100,
                washPooling: curSettings.washPooling / 100,
                washAbsorption: curSettings.washAbsorption / 100,
                canvasTextureScale: canvasTextureScaleRef.current,
                canvasTextureEnabled: canvasTextureEnabledRef.current,
                wetPaper: wetPaperRef.current,
              }
            : {
                kind: 'selection',
                smoothRadius: curSettings.smooth,
                mask: built.mask,
                alphaMask: built.alphaMask,
                opMask: isErase ? null : (built.opMask ?? null),
                dryMask: isErase ? null : built.dryMask,
                edgeFadeAlpha: isErase ? null : (built.edgeFadeAlpha ?? null),
                edgeFadeMix: isErase ? null : (built.edgeFadeMix ?? null),
                noiseGradMask: built.noiseGradMask ?? null,
                W: built.W,
                H: built.H,
                ox: built.ox,
                oy: built.oy,
                fg: curFg,
                dirtyColors: isErase ? null : dirtyBrushColorsRef.current,
                bandW: built.bandW,
                bristleW: built.bristleW,
                edge: isErase ? Math.min(0.4, curSettings.edge / 100) : curSettings.edge / 100,
                organicDryEdge: curSettings.organicDryEdge,
                dry: isErase && !isPureNoiseSel && !isHatchSel ? 0 : curSettings.dry / 100,
                dryScale: curSettings.dryScale,
                cv: isErase ? 0 : curSettings.colour / 100,
                wc: isErase ? 0 : curSettings.warmcool / 100,
                blur: curSettings.blur,
                edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                edgeJitter: curSettings.edgeJitter / 100,
                edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                wobble: curSettings.wobble,
                spacing: curSettings.spacing / 100,
                curve: curSettings.curve / 100,
                opacity: curSettings.opacity / 100,
                angleDeg: curSettings.angle,
                autoAngle: curSettings.auto,
                oilWet: isErase || curSettings.canvasWetLook ? false : curSettings.oilWetLook,
                wetLightAngle: curSettings.wetLightAngle,
                wetLightIntensity: isErase ? 1 : curSettings.wetLightIntensity / 100,
                bristleVar: isErase ? 0 : curSettings.oilBristleColorVar / 100,
                strokeVar: isErase ? 0 : curSettings.oilStrokeColorVar / 100,
                proMode: isErase ? false : curSettings.proMode,
                pureNoise: isPureNoiseSel,
                pureNoisePreset: curSettings.pureNoisePreset,
                pureNoiseSize: curSettings.pureNoiseSize,
                pureNoiseSpread: curSettings.pureNoiseSpread,
                pureNoiseDensity: curSettings.pureNoiseDensity,
                pureNoiseInward: curSettings.pureNoiseInward,
                noiseScale: 1,
                hatchingCharcoal: isHatchSel,
                hatchDensity: curSettings.hatchDensity,
                hatchWeight: curSettings.hatchWeight,
                hatchExtend: curSettings.hatchExtend,
                hatchCross: curSettings.hatchCross,
                hatchCurve: curSettings.hatchCurve,
                hatchSpacing: curSettings.hatchSpacing,
                canvasTextureScale: canvasTextureScaleRef.current,
                canvasTextureEnabled: canvasTextureEnabledRef.current,
                wetPaper: wetPaperRef.current,
              }
        );

        if (queuedEpoch !== docEpochRef.current) return;
        const curLayers = layersRef.current;
        const curActiveId = activeLayerIdRef.current;
        let targetLayer = curLayers.find((l) => l.id === curActiveId) ?? curLayers[curLayers.length - 1];
        if (!targetLayer) return;

        if (curSettings.newLayer && !isErase) {
          const { nextLayers, created, insertAt } = addLayerAboveActive(curLayers, curActiveId);
          pushPatchUndo(created.id, res.ox, res.oy, res.W, res.H, curActiveId, created, insertAt);
          layersRef.current = nextLayers;
          activeLayerIdRef.current = created.id;
          setLayers(nextLayers);
          setActiveLayerId(created.id);
          targetLayer = created;
        } else {
          pushPatchUndo(targetLayer.id, res.ox, res.oy, res.W, res.H, curActiveId);
        }

        let underFullCanvas: HTMLCanvasElement | null = null;
        if (!isErase && sel.type === 'lasso' && res.W > 0 && res.H > 0) {
          const targetCanvasBefore = ensureLayerCanvas(targetLayer.id);
          underFullCanvas = createOffscreenCanvas(res.W, res.H);
          const uctx = underFullCanvas.getContext('2d');
          if (uctx) {
            uctx.drawImage(
              targetCanvasBefore,
              res.ox,
              res.oy,
              res.W,
              res.H,
              0,
              0,
              res.W,
              res.H
            );
          }
        }

        setLastAutoDeg(res.deg);
        compositeRgbaOntoLayer(targetLayer, res.rgba, res.W, res.H, res.ox, res.oy, isErase);

        if (underFullCanvas && !isErase && sel.type === 'lasso' && res.W > 0 && res.H > 0) {
          const capturedMask =
            tapeMaskRef.current && tapeMaskRef.current.length === curDoc.w * curDoc.h
              ? tapeMaskRef.current
              : null;
          // Only clone the buffer when applying a tape mask (which mutates alpha in-place).
          const rawSlice = capturedMask
            ? new Uint8ClampedArray(res.rgba)
            : new Uint8ClampedArray(res.rgba.buffer as ArrayBuffer, res.rgba.byteOffset, res.rgba.byteLength);
          const capturedUnder = underFullCanvas;
          const capturedW = res.W;
          const capturedH = res.H;
          const capturedOx = res.ox;
          const capturedOy = res.oy;
          const capturedDocW = curDoc.w;
          const capturedDocH = curDoc.h;
          const capturedLayerId = targetLayer.id;
          const capturedLockedAlpha = targetLayer.lockedAlpha;
          const capturedPoints = sel.points;

          window.setTimeout(() => {
            if (queuedEpoch !== docEpochRef.current) return;
            const shapeFull = createOffscreenCanvas(capturedW, capturedH);
            const sctx = shapeFull.getContext('2d');
            if (!sctx) return;
            if (capturedMask) {
              for (let y = 0; y < capturedH; y++) {
                const gy = capturedOy + y;
                const rowOut = y * capturedW;
                if (gy < 0 || gy >= capturedDocH) {
                  for (let x = 0; x < capturedW; x++) rawSlice[(rowOut + x) * 4 + 3] = 0;
                  continue;
                }
                const rowMask = gy * capturedDocW;
                for (let x = 0; x < capturedW; x++) {
                  const gx = capturedOx + x;
                  if (gx < 0 || gx >= capturedDocW) {
                    rawSlice[(rowOut + x) * 4 + 3] = 0;
                    continue;
                  }
                  const tVal = capturedMask[rowMask + gx];
                  if (tVal > 0) {
                    const aIdx = (rowOut + x) * 4 + 3;
                    rawSlice[aIdx] = Math.round((rawSlice[aIdx] * (255 - tVal)) / 255);
                  }
                }
              }
            }
            sctx.putImageData(new ImageData(rawSlice, capturedW, capturedH), 0, 0);
            if (capturedLockedAlpha) {
              sctx.save();
              sctx.globalCompositeOperation = 'destination-in';
              sctx.drawImage(capturedUnder, 0, 0);
              sctx.restore();
            }
            const trimmedRes = trimCanvasToAlpha(shapeFull);
            if (trimmedRes && trimmedRes.w >= 4 && trimmedRes.h >= 4) {
              const trimmedUnder = createOffscreenCanvas(trimmedRes.w, trimmedRes.h);
              const tuctx = trimmedUnder.getContext('2d');
              if (tuctx) {
                tuctx.drawImage(
                  capturedUnder,
                  trimmedRes.ox,
                  trimmedRes.oy,
                  trimmedRes.w,
                  trimmedRes.h,
                  0,
                  0,
                  trimmedRes.w,
                  trimmedRes.h
                );
              }
              const absOx = capturedOx + trimmedRes.ox;
              const absOy = capturedOy + trimmedRes.oy;
              const controlPoints = extractContourHandlesFromCanvas(
                trimmedRes.trimmed,
                absOx,
                absOy,
                capturedPoints
              );
              const newShape: PuppetShape = {
                id: `pshape-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                layerId: capturedLayerId,
                ox: absOx,
                oy: absOy,
                w: trimmedRes.w,
                h: trimmedRes.h,
                srcCanvas: trimmedRes.trimmed,
                underCanvas: trimmedUnder,
                controlPoints,
                order: ++puppetShapeOrderRef.current,
              };
              const nextShapes = [...puppetShapesRef.current, newShape].slice(-80);
              puppetShapesRef.current = nextShapes;
              setPuppetShapes(nextShapes);
            }
          }, 0);
        }

        if (curSettings.instant) {
          setSelection(null);
        }
      }),
    [
      enqueueRenderTask,
      runSmudgeSelectionTask,
      pushPatchUndo,
      addLayerAboveActive,
      ensureLayerCanvas,
      compositeRgbaOntoLayer,
    ]
  );

  const handleConvertSelectionToShape = useCallback(
    (sel: ActiveSelection, isLiquid = true, switchToPointTweak = true) => {
      if (isPhotoshopHost || !animationModeRef.current) return;
      let anchors: PenAnchor[] = [];
      if (sel.type === 'lasso') {
        if (sel.points.length < 3) return;
        anchors = simplifyPointsToSmoothAnchors(sel.points, 7.5, true);
      } else if (sel.type === 'rect') {
        if (sel.w < 3 || sel.h < 3) return;
        anchors = [
          createPenAnchor(sel.x, sel.y, { corner: true }),
          createPenAnchor(sel.x + sel.w, sel.y, { corner: true }),
          createPenAnchor(sel.x + sel.w, sel.y + sel.h, { corner: true }),
          createPenAnchor(sel.x, sel.y + sel.h, { corner: true }),
        ];
      } else {
        if (sel.w < 3 || sel.h < 3) return;
        anchors = createShapePresetAnchors(sel.x, sel.y, sel.x + sel.w, sel.y + sel.h, 'oval');
      }
      if (anchors.length < 3) return;

      const curRig = rigStateRef.current;
      const layerId = activeLayerIdRef.current;
      const activeBinding = curRig.layerBindings[layerId];
      const defaultBoneId =
        selectedBoneId ?? (activeBinding?.mode === 'layer' ? activeBinding.boneId : null);
      const id = `vec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const item: VectorShapeItem = {
        id,
        name: isLiquid
          ? `Liquid ${curRig.vectorShapes.length + 1}`
          : `Shape ${curRig.vectorShapes.length + 1}`,
        layerId,
        anchors,
        closed: true,
        fillEnabled: true,
        fillColor: rgbToHex(fgColorRef.current),
        strokeEnabled: !isLiquid,
        strokeColor: '#141418',
        strokeWidth: 3,
        opacity: settingsRef.current.opacity,
        painterlyStyle: 'clean',
        isLiquid,
        liquidGroupId: 'liquid-1',
        liquidMode: 'add',
        liquidSmoothness: 14,
        boundBoneId: defaultBoneId ?? null,
        startFrame: activeAnimFrameIdxRef.current,
        order: ++vectorOrderRef.current,
      };
      const nextRig: AnimationRigState = {
        ...curRig,
        vectorShapes: [...curRig.vectorShapes, item],
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      setSelectedVectorShapeId(id);
      setSelectedVectorAnchorIdx(null);
      setSelection(null);
      if (switchToPointTweak) {
        setTool('pointTweak');
      }
      bumpRigRenderVersion();
      flashPenStatus(
        isLiquid
          ? 'Lasso converted to editable Liquid Shape — drag any point or scrub + press K'
          : 'Selection converted to editable Vector Shape'
      );
    },
    [isPhotoshopHost, selectedBoneId, bumpRigRenderVersion, flashPenStatus]
  );

  const handleSelectionComplete = useCallback(
    (sel: ActiveSelection) => {
      if (
        !isPhotoshopHost &&
        animationModeRef.current &&
        lassoToLiquidAutoRef.current &&
        (tool === 'lasso' || tool === 'smudgeLasso')
      ) {
        handleConvertSelectionToShape(sel, true, true);
        return;
      }
      if (settings.instant) {
        void applySelection(sel);
      } else {
        setSelection(sel);
      }
    },
    [
      isPhotoshopHost,
      tool,
      settings.instant,
      applySelection,
      handleConvertSelectionToShape,
    ]
  );

  const paintDirectStroke = useCallback(
    (layer: LayerMeta, points: StrokePoint[], isEraser: boolean, settingsOverride?: BrushSettings) => {
      if (points.length === 0) return;
      if (isEraser && layer.lockedAlpha) return;

      const curDoc = docSizeRef.current;
      const curSettings = settingsOverride ?? settingsRef.current;
      const curFg = fgColorRef.current;
      const target = ensureLayerCanvas(layer.id);
      const tctx = target.getContext('2d');
      if (!tctx) return;

      const baseD = computeBaseBrushDiameter(curDoc.w, curSettings.brush);
      const baseR = Math.max(4, baseD * 0.5);
      const baseDryNorm = curSettings.dry / 100;
      const strokeHasPressure = pointsHaveRealPressure(points);
      const masterOp = clamp(curSettings.opacity / 100, 0.02, 1);

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of points) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const pad = Math.ceil(baseR) + 4;
      const ox = clamp(Math.floor(minX - pad), 0, curDoc.w - 1);
      const oy = clamp(Math.floor(minY - pad), 0, curDoc.h - 1);
      const ex = clamp(Math.ceil(maxX + pad), ox + 1, curDoc.w);
      const ey = clamp(Math.ceil(maxY + pad), oy + 1, curDoc.h);
      const W = ex - ox;
      const H = ey - oy;

      pushPatchUndo(layer.id, ox, oy, W, H, activeLayerIdRef.current);

      const drawDab = (ctx: CanvasRenderingContext2D, x: number, y: number, p: number) => {
        const { radius: r, alpha: pAlpha } = computeStrokePressureMetrics(
          p,
          baseR,
          curSettings.pressureSize,
          curSettings.pressureOpacity,
          curSettings.pressureDry,
          baseDryNorm,
          curSettings.pressureSizeCurve,
          strokeHasPressure
        );
        const a = clamp(pAlpha, 0.05, 1) * masterOp;
        const grad = ctx.createRadialGradient(x, y, r * 0.55, x, y, r);
        if (isEraser) {
          grad.addColorStop(0, `rgba(0,0,0,${a.toFixed(3)})`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
        } else {
          grad.addColorStop(0, `rgba(${curFg[0]},${curFg[1]},${curFg[2]},${a.toFixed(3)})`);
          grad.addColorStop(1, `rgba(${curFg[0]},${curFg[1]},${curFg[2]},0)`);
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      };

      const renderToCtx = (ctx: CanvasRenderingContext2D) => {
        if (points.length === 1) {
          drawDab(ctx, points[0].x, points[0].y, points[0].pressure);
          return;
        }
        const baseStepPx = Math.max(1.8, baseR * 0.28);
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1];
          const b = points[i];
          const dist = Math.hypot(b.x - a.x, b.y - a.y);
          const rA = computeStrokePressureMetrics(
            a.pressure,
            baseR,
            curSettings.pressureSize,
            curSettings.pressureOpacity,
            curSettings.pressureDry,
            baseDryNorm,
            curSettings.pressureSizeCurve,
            strokeHasPressure
          ).radius;
          const rB = computeStrokePressureMetrics(
            b.pressure,
            baseR,
            curSettings.pressureSize,
            curSettings.pressureOpacity,
            curSettings.pressureDry,
            baseDryNorm,
            curSettings.pressureSizeCurve,
            strokeHasPressure
          ).radius;
          const stepPx = Math.max(0.75, Math.min(baseStepPx, Math.min(rA, rB) * 0.42));
          const steps = Math.max(1, Math.ceil(dist / stepPx));
          for (let s = 0; s <= steps; s++) {
            const t = s / steps;
            drawDab(
              ctx,
              a.x + (b.x - a.x) * t,
              a.y + (b.y - a.y) * t,
              a.pressure + (b.pressure - a.pressure) * t
            );
          }
        }
      };

      if (!compositeScratchRef.current) {
        compositeScratchRef.current = document.createElement('canvas');
      }
      const tmp = compositeScratchRef.current;
      if (tmp.width < W) tmp.width = W;
      if (tmp.height < H) tmp.height = H;
      const tmpCtx = tmp.getContext('2d');
      if (!tmpCtx) return;
      tmpCtx.clearRect(0, 0, W, H);
      tmpCtx.save();
      tmpCtx.translate(-ox, -oy);
      renderToCtx(tmpCtx);
      tmpCtx.restore();

      const tMask = tapeMaskRef.current;
      if (tMask && tMask.length === curDoc.w * curDoc.h) {
        const dImg = tmpCtx.getImageData(0, 0, W, H);
        const dd = dImg.data;
        for (let y = 0; y < H; y++) {
          const rowOut = y * W;
          const rowMask = (oy + y) * curDoc.w;
          for (let x = 0; x < W; x++) {
            const tVal = tMask[rowMask + ox + x];
            if (tVal > 0) {
              const aIdx = (rowOut + x) * 4 + 3;
              dd[aIdx] = Math.round((dd[aIdx] * (255 - tVal)) / 255);
            }
          }
        }
        tmpCtx.putImageData(dImg, 0, 0);
      }

      tctx.save();
      if (isEraser) {
        tctx.globalCompositeOperation = 'destination-out';
      } else {
        tctx.globalCompositeOperation = layer.lockedAlpha ? 'source-atop' : 'source-over';
      }
      tctx.drawImage(tmp, 0, 0, W, H, ox, oy, W, H);
      tctx.restore();
      const nextVer = bumpThumbVersion();
      canvasRef.current?.redrawComposite(nextVer, { x: ox, y: oy, w: W, h: H });
      canvasRef.current?.clearPendingOverlay();
    },
    [ensureLayerCanvas, pushPatchUndo, bumpThumbVersion]
  );

  const handleBrushStrokeComplete = useCallback(
    (
      points: StrokePoint[],
      isEraser: boolean,
      overrideTool?: ToolId,
      settingsOverride?: BrushSettings
    ) => {
      if (points.length === 0) return;
      const toolAtStroke = overrideTool ?? tool;
      const s0 = settingsOverride ?? settingsRef.current;
      const effectiveErase = isEraser || s0.eraserMode;
      const effectivePerStrokeOilWet = !s0.canvasWetLook && s0.oilWetLook;
      const isNoiseOrHatchBrush =
        toolAtStroke === 'brushTool' &&
        !s0.proMode &&
        !s0.washMode &&
        !s0.smudgeMode &&
        !s0.oilSmudge &&
        (s0.pureNoise ||
          s0.hatchingCharcoal ||
          (!effectiveErase && s0.mixerLasso));

      const hasDirtyRibbon =
        !effectiveErase && Boolean(dirtyBrushColorsRef.current && dirtyBrushColorsRef.current.length >= 6);

      if (
        activeRenderCountRef.current === 0 &&
        !isNoiseOrHatchBrush &&
        !hasDirtyRibbon &&
        (effectiveErase ||
          (toolAtStroke !== 'oilBrush' &&
            toolAtStroke !== 'fanBrush' &&
            toolAtStroke !== 'washBrush' &&
            toolAtStroke !== 'watercolorBrush' &&
            !s0.gouachePro &&
            !s0.oilPro &&
            !s0.proBrush &&
            !s0.smudgeMode &&
            !s0.oilSmudge &&
            !s0.brushMode &&
            !effectivePerStrokeOilWet))
      ) {
        const curLayers = layersRef.current;
        const targetLayer =
          curLayers.find((l) => l.id === activeLayerIdRef.current) ?? curLayers[curLayers.length - 1];
        if (targetLayer) {
          paintDirectStroke(targetLayer, points, effectiveErase, s0);
        }
        return;
      }

      void enqueueRenderTask(async (queuedEpoch) => {
        const curLayers = layersRef.current;
        const curActiveId = activeLayerIdRef.current;
        const targetLayer = curLayers.find((l) => l.id === curActiveId) ?? curLayers[curLayers.length - 1];
        if (!targetLayer) return;

        const curSettings = settingsOverride ?? settingsRef.current;
        const curDoc = docSizeRef.current;
        const curFg = fgColorRef.current;
        const eraseNow = isEraser || curSettings.eraserMode;
        const isMixerBrushNow =
          toolAtStroke === 'brushTool' &&
          !eraseNow &&
          !curSettings.proMode &&
          !curSettings.washMode &&
          !curSettings.smudgeMode &&
          !curSettings.oilSmudge &&
          !curSettings.pureNoise &&
          !curSettings.hatchingCharcoal &&
          curSettings.mixerLasso;

        if (!eraseNow && (curSettings.smudgeMode || curSettings.oilSmudge || isMixerBrushNow)) {
          const useMixerSmudge = !curSettings.smudgeMode && !curSettings.oilSmudge && isMixerBrushNow;
          const built =
            !useMixerSmudge && toolAtStroke === 'watercolorBrush'
              ? buildWatercolorBrushMask(points, curDoc.w, curDoc.h, curSettings, wetPaperRef.current)
              : !useMixerSmudge && toolAtStroke === 'washBrush'
              ? buildWashBrushMask(points, curDoc.w, curDoc.h, curSettings)
              : !useMixerSmudge && toolAtStroke === 'fanBrush'
              ? buildFanBrushMask(points, curDoc.w, curDoc.h, curSettings)
              : !useMixerSmudge && toolAtStroke === 'oilBrush'
              ? buildOilBrushMask(points, curDoc.w, curDoc.h, curSettings)
              : buildBrushStrokeMask(points, curDoc.w, curDoc.h, curSettings, true);
          if (!built) return;
          const srcRgba = canvasRef.current?.samplePaintRegion(built.ox, built.oy, built.W, built.H);
          if (!srcRgba) return;
          let hasPaint = false;
          for (let i = 3; i < srcRgba.length; i += 4) {
            if (srcRgba[i] > 0) {
              hasPaint = true;
              break;
            }
          }
          if (!hasPaint) return;

          const res = await runGouacheRender({
            kind: 'smudge',
            smoothRadius: 0,
            mask: built.mask,
            alphaMask: built.alphaMask,
            edgeFadeAlpha: built.edgeFadeAlpha ?? null,
            edgeFadeMix: built.edgeFadeMix ?? null,
            opMask: built.opMask ?? null,
            dryMask: built.dryMask,
            flowX: built.flowX ?? null,
            flowY: built.flowY ?? null,
            acrossDist: built.acrossDist ?? null,
            alongProg: built.alongProg ?? null,
            speedMask: built.speedMask ?? null,
            strokeLen: built.strokeLen,
            srcRgba,
            W: built.W,
            H: built.H,
            ox: built.ox,
            oy: built.oy,
            fg: curFg,
            bandW:
              !useMixerSmudge &&
              curSettings.oilSmudge &&
              curSettings.oilMix &&
              toolAtStroke !== 'fanBrush'
                ? computeBaseBrushDiameter(curDoc.w, curSettings.brush)
                : built.bandW,
            bristleW: built.bristleW,
            edge: curSettings.edge / 100,
            dry: curSettings.dry / 100,
            dryScale: curSettings.dryScale,
            cv: curSettings.colour / 100,
            wc: curSettings.warmcool / 100,
            blur: curSettings.blur,
            edgeBlurNoise: curSettings.edgeBlurNoise / 100,
            edgeJitter: curSettings.edgeJitter / 100,
            edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
            wobble: curSettings.wobble,
            spacing: curSettings.spacing / 100,
            curve: curSettings.curve / 100,
            opacity: curSettings.opacity / 100,
            angleDeg: curSettings.angle,
            autoAngle: curSettings.auto,
            oilWet: curSettings.canvasWetLook
              ? false
              : curSettings.oilWetLook || toolAtStroke === 'oilBrush',
            globalCanvasWet: curSettings.canvasWetLook,
            wetSmudge: curSettings.wetSmudge,
            oilSmudge: !useMixerSmudge && curSettings.oilSmudge,
            oilMix: !useMixerSmudge && curSettings.oilSmudge && curSettings.oilMix,
            wetLightAngle: curSettings.wetLightAngle,
            wetLightIntensity: curSettings.wetLightIntensity / 100,
            bristleVar: curSettings.oilBristleColorVar / 100,
            strokeVar: curSettings.oilStrokeColorVar / 100,
            oilBristleStyle: curSettings.oilBristleStyle,
            strokePoints:
              !useMixerSmudge && curSettings.oilSmudge && curSettings.oilMix
                ? points.map((pt) => ({
                    x: pt.x - built.ox,
                    y: pt.y - built.oy,
                    pressure: pt.pressure,
                    hasPressure: Boolean(pt.hasPressure),
                  }))
                : undefined,
            oilMixPressureSize: curSettings.pressureSize,
            oilMixPressureOpacity: curSettings.pressureOpacity,
            oilMixPressureDry: curSettings.pressureDry,
            oilMixPressureSizeCurve: curSettings.pressureSizeCurve,
            noiseScale: 1,
            smudgePickup: curSettings.smudgePickup / 100,
            smudgeMix: curSettings.smudgeMix / 100,
            smudgeRadius: curSettings.smudgeRadius / 100,
            smudgeCarry: curSettings.smudgeCarry / 100,
            smudgeDilution: curSettings.smudgeDilution,
            mixerLasso: useMixerSmudge,
            mixerSpread: curSettings.mixerSpread,
            mixerSize: curSettings.mixerSize,
            mixerBalance: curSettings.mixerBalance,
            mixerInvert: curSettings.mixerInvert,
            canvasTextureScale: canvasTextureScaleRef.current,
            canvasTextureEnabled: canvasTextureEnabledRef.current,
            wetPaper: wetPaperRef.current,
          });
          if (queuedEpoch !== docEpochRef.current) return;
          pushPatchUndo(targetLayer.id, res.ox, res.oy, res.W, res.H, activeLayerIdRef.current);
          setLastAutoDeg(res.deg);
          compositeSmudgeOntoLayer(
            targetLayer,
            res.rgba,
            res.smudgeMask,
            res.W,
            res.H,
            res.ox,
            res.oy
          );
          return;
        }

        const isNoiseOrHatchBrushNow =
          toolAtStroke === 'brushTool' &&
          !curSettings.proMode &&
          !curSettings.washMode &&
          (curSettings.pureNoise || curSettings.hatchingCharcoal);

        if (eraseNow && !isNoiseOrHatchBrushNow) {
          paintDirectStroke(targetLayer, points, true, curSettings);
          return;
        }

        if (curSettings.proBrush && !eraseNow && !isNoiseOrHatchBrushNow) {
          const built = buildBrushStrokeMask(points, curDoc.w, curDoc.h, curSettings, true);
          if (!built) return;
          const srcRgba = canvasRef.current?.samplePaintRegion(built.ox, built.oy, built.W, built.H) ?? null;
          const res = await runGouacheRender({
            kind: 'proBrush',
            smoothRadius: 0,
            mask: built.mask,
            alphaMask: built.alphaMask,
            edgeFadeAlpha: built.edgeFadeAlpha ?? null,
            opMask: built.opMask ?? null,
            dryMask: built.dryMask,
            srcRgba,
            W: built.W,
            H: built.H,
            ox: built.ox,
            oy: built.oy,
            fg: curFg,
            dirtyColors: dirtyBrushColorsRef.current,
            bandW: computeBaseBrushDiameter(curDoc.w, curSettings.brush),
            bristleW: built.bristleW,
            edge: curSettings.edge / 100,
            dry: curSettings.dry / 100,
            dryScale: curSettings.dryScale,
            cv: curSettings.colour / 100,
            wc: curSettings.warmcool / 100,
            blur: curSettings.blur,
            edgeBlurNoise: curSettings.edgeBlurNoise / 100,
            edgeJitter: curSettings.edgeJitter / 100,
            edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
            wobble: curSettings.wobble,
            spacing: curSettings.spacing / 100,
            curve: curSettings.curve / 100,
            opacity: curSettings.opacity / 100,
            angleDeg: curSettings.angle,
            autoAngle: curSettings.auto,
            accumulateReal: curSettings.accumulateReal,
            canvasTextureScale: canvasTextureScaleRef.current,
            canvasTextureEnabled: canvasTextureEnabledRef.current,
            wetPaper: wetPaperRef.current,
            strokePoints: points.map((pt) => ({
              x: pt.x - built.ox,
              y: pt.y - built.oy,
              pressure: pt.pressure,
              hasPressure: Boolean(pt.hasPressure),
              tiltX: pt.tiltX,
              tiltY: pt.tiltY,
              twist: pt.twist,
            })),
            oilMixPressureSize: curSettings.pressureSize,
            oilMixPressureOpacity: curSettings.pressureOpacity,
            oilMixPressureDry: curSettings.pressureDry,
            oilMixPressureSizeCurve: curSettings.pressureSizeCurve,
            bristleVar: curSettings.oilBristleColorVar / 100,
            strokeVar: curSettings.oilStrokeColorVar / 100,
            proBrushTip: curSettings.proBrushTip,
            proBrushTipAngle: curSettings.proBrushTipAngle,
            proBrushBarrelRoll: curSettings.proBrushBarrelRoll,
            proBrushTiltFollow: curSettings.proBrushTiltFollow,
            proBrushSeparation: curSettings.proBrushSeparation / 100,
            proBrushChalk: curSettings.proBrushChalk / 100,
            proBrushFlow: curSettings.proBrushFlow / 100,
            proBrushMix: curSettings.proBrushMix / 100,
          });
          if (queuedEpoch !== docEpochRef.current) return;
          pushPatchUndo(targetLayer.id, res.ox, res.oy, res.W, res.H, activeLayerIdRef.current);
          setLastAutoDeg(res.deg);
          compositeRgbaOntoLayer(targetLayer, res.rgba, res.W, res.H, res.ox, res.oy);
          return;
        }

        if (curSettings.oilPro && !eraseNow && !isNoiseOrHatchBrushNow) {
          const built = buildBrushStrokeMask(points, curDoc.w, curDoc.h, curSettings, true);
          if (!built) return;
          const srcRgba = canvasRef.current?.samplePaintRegion(built.ox, built.oy, built.W, built.H) ?? null;
          const res = await runGouacheRender({
            kind: 'oilPro',
            smoothRadius: 0,
            mask: built.mask,
            alphaMask: built.alphaMask,
            edgeFadeAlpha: built.edgeFadeAlpha ?? null,
            opMask: built.opMask ?? null,
            dryMask: built.dryMask,
            srcRgba,
            W: built.W,
            H: built.H,
            ox: built.ox,
            oy: built.oy,
            fg: curFg,
            dirtyColors: dirtyBrushColorsRef.current,
            bandW: computeBaseBrushDiameter(curDoc.w, curSettings.brush),
            bristleW: built.bristleW,
            edge: curSettings.edge / 100,
            dry: curSettings.dry / 100,
            dryScale: curSettings.dryScale,
            cv: curSettings.colour / 100,
            wc: curSettings.warmcool / 100,
            blur: curSettings.blur,
            edgeBlurNoise: curSettings.edgeBlurNoise / 100,
            edgeJitter: curSettings.edgeJitter / 100,
            edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
            wobble: curSettings.wobble,
            spacing: curSettings.spacing / 100,
            curve: curSettings.curve / 100,
            opacity: curSettings.opacity / 100,
            angleDeg: curSettings.angle,
            autoAngle: curSettings.auto,
            accumulateReal: curSettings.accumulateReal,
            canvasTextureScale: canvasTextureScaleRef.current,
            canvasTextureEnabled: canvasTextureEnabledRef.current,
            wetPaper: wetPaperRef.current,
            strokePoints: points.map((pt) => ({
              x: pt.x - built.ox,
              y: pt.y - built.oy,
              pressure: pt.pressure,
              hasPressure: Boolean(pt.hasPressure),
            })),
            oilMixPressureSize: curSettings.pressureSize,
            oilMixPressureOpacity: curSettings.pressureOpacity,
            oilMixPressureDry: curSettings.pressureDry,
            oilMixPressureSizeCurve: curSettings.pressureSizeCurve,
            oilWet: curSettings.canvasWetLook ? false : curSettings.oilWetLook,
            globalCanvasWet: curSettings.canvasWetLook,
            wetLightAngle: curSettings.wetLightAngle,
            wetLightIntensity: curSettings.wetLightIntensity / 100,
            oilProStyle: curSettings.oilProStyle,
            oilProSplay: curSettings.oilProSplay / 100,
            oilProBody: curSettings.oilProBody / 100,
            oilProMix: curSettings.oilProMix / 100,
            oilProLoad: curSettings.oilProLoad / 100,
            bristleVar: curSettings.oilBristleColorVar / 100,
            strokeVar: curSettings.oilStrokeColorVar / 100,
          });
          if (queuedEpoch !== docEpochRef.current) return;
          pushPatchUndo(targetLayer.id, res.ox, res.oy, res.W, res.H, activeLayerIdRef.current);
          setLastAutoDeg(res.deg);
          compositeRgbaOntoLayer(targetLayer, res.rgba, res.W, res.H, res.ox, res.oy);
          return;
        }

        if (curSettings.gouachePro && !eraseNow && !isNoiseOrHatchBrushNow) {
          const built = buildBrushStrokeMask(points, curDoc.w, curDoc.h, curSettings, true);
          if (!built) return;
          const srcRgba = canvasRef.current?.samplePaintRegion(built.ox, built.oy, built.W, built.H) ?? null;
          const res = await runGouacheRender({
            kind: 'gouachePro',
            smoothRadius: 0,
            mask: built.mask,
            alphaMask: built.alphaMask,
            edgeFadeAlpha: built.edgeFadeAlpha ?? null,
            edgeFadeMix: built.edgeFadeMix ?? null,
            opMask: built.opMask ?? null,
            dryMask: built.dryMask,
            flowX: built.flowX ?? null,
            flowY: built.flowY ?? null,
            acrossDist: built.acrossDist ?? null,
            alongProg: built.alongProg ?? null,
            strokeLen: built.strokeLen,
            srcRgba,
            W: built.W,
            H: built.H,
            ox: built.ox,
            oy: built.oy,
            fg: curFg,
            dirtyColors: dirtyBrushColorsRef.current,
            bandW: computeBaseBrushDiameter(curDoc.w, curSettings.brush),
            bristleW: built.bristleW,
            edge: curSettings.edge / 100,
            dry: curSettings.dry / 100,
            dryScale: curSettings.dryScale,
            cv: curSettings.colour / 100,
            wc: curSettings.warmcool / 100,
            blur: curSettings.blur,
            edgeBlurNoise: curSettings.edgeBlurNoise / 100,
            edgeJitter: curSettings.edgeJitter / 100,
            edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
            wobble: curSettings.wobble,
            spacing: curSettings.spacing / 100,
            curve: curSettings.curve / 100,
            opacity: curSettings.opacity / 100,
            angleDeg: curSettings.angle,
            autoAngle: curSettings.auto,
            accumulateReal: curSettings.accumulateReal,
            canvasTextureScale: canvasTextureScaleRef.current,
            canvasTextureEnabled: canvasTextureEnabledRef.current,
            wetPaper: wetPaperRef.current,
            strokePoints: points.map((pt) => ({
              x: pt.x - built.ox,
              y: pt.y - built.oy,
              pressure: pt.pressure,
              hasPressure: Boolean(pt.hasPressure),
            })),
            oilMixPressureSize: curSettings.pressureSize,
            oilMixPressureOpacity: curSettings.pressureOpacity,
            oilMixPressureDry: curSettings.pressureDry,
            oilMixPressureSizeCurve: curSettings.pressureSizeCurve,
            gouacheProStyle: curSettings.gouacheProStyle,
            gouacheProFlow: curSettings.gouacheProFlow / 100,
            gouacheProReactivate: curSettings.gouacheProReactivate / 100,
            gouacheProChalk: curSettings.gouacheProChalk / 100,
            gouacheProTooth: curSettings.gouacheProTooth / 100,
            bristleVar: curSettings.oilBristleColorVar / 100,
            strokeVar: curSettings.oilStrokeColorVar / 100,
          });
          if (queuedEpoch !== docEpochRef.current) return;
          pushPatchUndo(targetLayer.id, res.ox, res.oy, res.W, res.H, activeLayerIdRef.current);
          setLastAutoDeg(res.deg);
          compositeRgbaOntoLayer(targetLayer, res.rgba, res.W, res.H, res.ox, res.oy);
          return;
        }

        if (
          toolAtStroke === 'oilBrush' ||
          toolAtStroke === 'fanBrush' ||
          toolAtStroke === 'washBrush' ||
          toolAtStroke === 'watercolorBrush'
        ) {
          const built =
            toolAtStroke === 'watercolorBrush'
              ? buildWatercolorBrushMask(points, curDoc.w, curDoc.h, curSettings, wetPaperRef.current)
              : toolAtStroke === 'washBrush'
              ? buildWashBrushMask(points, curDoc.w, curDoc.h, curSettings)
              : toolAtStroke === 'fanBrush'
              ? buildFanBrushMask(points, curDoc.w, curDoc.h, curSettings)
              : buildOilBrushMask(points, curDoc.w, curDoc.h, curSettings);
          if (!built) return;
          const srcRgba = canvasRef.current?.samplePaintRegion(built.ox, built.oy, built.W, built.H);

          const res = await runGouacheRender({
            kind:
              toolAtStroke === 'watercolorBrush'
                ? 'watercolorBrush'
                : toolAtStroke === 'washBrush'
                ? 'washBrush'
                : toolAtStroke === 'fanBrush'
                ? 'fanBrush'
                : 'oilBrush',
            smoothRadius: 0,
            mask: built.mask,
            alphaMask: built.alphaMask,
            opMask: built.opMask ?? null,
            dryMask: built.dryMask,
            pressureMask: built.pressureMask ?? null,
            speedMask: built.speedMask ?? null,
            bendMask: built.bendMask ?? null,
            flowX: built.flowX ?? null,
            flowY: built.flowY ?? null,
            acrossDist: built.acrossDist ?? null,
            alongProg: built.alongProg ?? null,
            srcRgba: srcRgba ?? null,
            W: built.W,
            H: built.H,
            ox: built.ox,
            oy: built.oy,
            fg: curFg,
            dirtyColors:
              toolAtStroke === 'oilBrush' ||
              toolAtStroke === 'fanBrush' ||
              toolAtStroke === 'watercolorBrush'
                ? dirtyBrushColorsRef.current
                : null,
            bandW: built.bandW,
            bristleW: built.bristleW,
            edge: curSettings.edge / 100,
            dry: curSettings.dry / 100,
            dryScale: curSettings.dryScale,
            cv: curSettings.colour / 100,
            wc: curSettings.warmcool / 100,
            blur: curSettings.blur,
            edgeBlurNoise: curSettings.edgeBlurNoise / 100,
            edgeJitter: curSettings.edgeJitter / 100,
            edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
            wobble: curSettings.wobble,
            spacing: curSettings.spacing / 100,
            curve: curSettings.curve / 100,
            opacity: curSettings.opacity / 100,
            angleDeg: curSettings.angle,
            autoAngle: curSettings.auto,
            oilWet: curSettings.canvasWetLook ? false : curSettings.oilWetLook,
            globalCanvasWet: curSettings.canvasWetLook,
            wetLightAngle: curSettings.wetLightAngle,
            wetLightIntensity: curSettings.wetLightIntensity / 100,
            bristleVar: curSettings.oilBristleColorVar / 100,
            strokeVar: curSettings.oilStrokeColorVar / 100,
            oilBristleStyle: curSettings.oilBristleStyle,
            strokeLen: built.strokeLen,
            accumulateReal: curSettings.accumulateReal,
            fanSpread: curSettings.fanSpread / 100,
            fanSeparation: curSettings.fanSeparation / 100,
            fanStiffness: curSettings.fanStiffness / 100,
            fanLoad: curSettings.fanLoad / 100,
            washDilution: curSettings.washDilution / 100,
            washConcentration: curSettings.washConcentration / 100,
            washPooling: curSettings.washPooling / 100,
            washAbsorption: curSettings.washAbsorption / 100,
            wcDilution: curSettings.wcDilution / 100,
            wcPigment: curSettings.wcPigment / 100,
            wcGranulation: curSettings.wcGranulation / 100,
            wcBloom: curSettings.wcBloom / 100,
            wcEdgeDark: curSettings.wcEdgeDark / 100,
            canvasTextureScale: canvasTextureScaleRef.current,
            canvasTextureEnabled: canvasTextureEnabledRef.current,
            wetPaper: wetPaperRef.current,
          });
          if (queuedEpoch !== docEpochRef.current) return;
          pushPatchUndo(targetLayer.id, res.ox, res.oy, res.W, res.H, activeLayerIdRef.current);
          setLastAutoDeg(res.deg);
          compositeRgbaOntoLayer(targetLayer, res.rgba, res.W, res.H, res.ox, res.oy);
          return;
        }

        const perStrokeOil = !curSettings.canvasWetLook && curSettings.oilWetLook;
        const hasActivePressureDry =
          !eraseNow && curSettings.pressureDry > 0 && pointsHaveRealPressure(points);
        const hasDirtyRibbonNow =
          !eraseNow && Boolean(dirtyBrushColorsRef.current && dirtyBrushColorsRef.current.length >= 6);
        if (
          !curSettings.brushMode &&
          !perStrokeOil &&
          !isNoiseOrHatchBrushNow &&
          !hasActivePressureDry &&
          !hasDirtyRibbonNow
        ) {
          paintDirectStroke(targetLayer, points, false, curSettings);
          return;
        }

        const isPureNoiseBrush = isNoiseOrHatchBrushNow && curSettings.pureNoise;
        const isHatchBrush = isNoiseOrHatchBrushNow && !isPureNoiseBrush && curSettings.hatchingCharcoal;
        const built = buildBrushStrokeMask(points, curDoc.w, curDoc.h, curSettings, true);
        if (!built) return;

        const res = await runGouacheRender({
          kind: 'brush',
          smoothRadius: 0,
          mask: built.mask,
          alphaMask: built.alphaMask,
          edgeFadeAlpha: eraseNow ? null : (built.edgeFadeAlpha ?? null),
          edgeFadeMix: eraseNow ? null : (built.edgeFadeMix ?? null),
          opMask: built.opMask ?? null,
          dryMask: eraseNow && !isPureNoiseBrush && !isHatchBrush ? null : built.dryMask,
          flowX: built.flowX ?? null,
          flowY: built.flowY ?? null,
          alongProg: built.alongProg ?? null,
          strokeLen: built.strokeLen,
          W: built.W,
          H: built.H,
          ox: built.ox,
          oy: built.oy,
          fg: curFg,
          dirtyColors: eraseNow ? null : dirtyBrushColorsRef.current,
          bandW: built.bandW,
          bristleW: built.bristleW,
          edge: eraseNow ? Math.min(0.45, curSettings.edge / 100) : curSettings.edge / 100,
          organicDryEdge: curSettings.organicDryEdge,
          dry: eraseNow && !isPureNoiseBrush && !isHatchBrush ? 0 : curSettings.dry / 100,
          dryScale: curSettings.dryScale,
          cv: eraseNow ? 0 : curSettings.colour / 100,
          wc: eraseNow ? 0 : curSettings.warmcool / 100,
          blur: curSettings.blur,
          edgeBlurNoise: curSettings.edgeBlurNoise / 100,
          edgeJitter: curSettings.edgeJitter / 100,
          edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
          wobble: curSettings.wobble,
          spacing: curSettings.spacing / 100,
          curve: curSettings.curve / 100,
          opacity: curSettings.opacity / 100,
          angleDeg: curSettings.angle,
          autoAngle: curSettings.auto,
          oilWet: eraseNow ? false : perStrokeOil,
          wetLightAngle: curSettings.wetLightAngle,
          wetLightIntensity: eraseNow ? 1 : curSettings.wetLightIntensity / 100,
          bristleVar: eraseNow ? 0 : curSettings.oilBristleColorVar / 100,
          strokeVar: eraseNow ? 0 : curSettings.oilStrokeColorVar / 100,
          accumulateReal: curSettings.accumulateReal,
          pureNoise: isPureNoiseBrush,
          pureNoisePreset: curSettings.pureNoisePreset,
          pureNoiseSize: curSettings.pureNoiseSize,
          pureNoiseSpread: curSettings.pureNoiseSpread,
          pureNoiseDensity: curSettings.pureNoiseDensity,
          pureNoiseInward: curSettings.pureNoiseInward,
          noiseScale: 1,
          hatchingCharcoal: isHatchBrush,
          hatchDensity: curSettings.hatchDensity,
          hatchWeight: curSettings.hatchWeight,
          hatchExtend: curSettings.hatchExtend,
          hatchCross: curSettings.hatchCross,
          hatchCurve: curSettings.hatchCurve,
          hatchSpacing: curSettings.hatchSpacing,
          canvasTextureScale: canvasTextureScaleRef.current,
          canvasTextureEnabled: canvasTextureEnabledRef.current,
          wetPaper: wetPaperRef.current,
        });
        if (queuedEpoch !== docEpochRef.current) return;
        pushPatchUndo(targetLayer.id, res.ox, res.oy, res.W, res.H, activeLayerIdRef.current);
        setLastAutoDeg(res.deg);
        compositeRgbaOntoLayer(targetLayer, res.rgba, res.W, res.H, res.ox, res.oy, eraseNow);
      });
    },
    [
      tool,
      enqueueRenderTask,
      paintDirectStroke,
      pushPatchUndo,
      compositeRgbaOntoLayer,
      compositeSmudgeOntoLayer,
    ]
  );

  const resolveEffectivePenTarget = useCallback(
    (requested: PenBrushTarget): Exclude<PenBrushTarget, 'auto'> => {
      if (requested === 'auto') {
        return detectPhotoshopHost() === 'uxp' ? 'psBrush' : 'brushTool';
      }
      if (requested === 'psBrush' && detectPhotoshopHost() !== 'uxp') {
        return 'brushTool';
      }
      return requested;
    },
    []
  );

  const buildPsMappedBrushSettings = useCallback(
    (base: BrushSettings, psInfo: PsActiveBrushInfo | null, docW: number): BrushSettings => {
      if (!psInfo) return base;
      const mappedPct =
        psInfo.diameter !== null
          ? Math.round(clamp((psInfo.diameter / Math.max(1, docW)) * 100, 1, 25) * 10) / 10
          : base.brush;
      const hardnessNorm = psInfo.hardness !== null ? clamp(psInfo.hardness / 100, 0, 1) : 1;
      const softnessBlur = psInfo.hardness !== null ? Math.round((1 - hardnessNorm) * 18) : base.blur;
      const hasAngle = psInfo.angle !== null && Math.abs(psInfo.angle) > 0.5;
      return {
        ...base,
        brush: clamp(mappedPct, 1, 25),
        opacity: psInfo.opacity !== null ? clamp(Math.round(psInfo.opacity), 5, 100) : base.opacity,
        angle: hasAngle && psInfo.angle !== null ? Math.round(psInfo.angle) : base.angle,
        auto: hasAngle ? false : base.auto,
        blur: Math.max(base.blur, softnessBlur),
        edge:
          psInfo.hardness !== null
            ? Math.round(clamp(base.edge * (0.45 + 0.55 * hardnessNorm), 0, 100))
            : base.edge,
        spacing: psInfo.spacing !== null ? clamp(Math.round(psInfo.spacing), 5, 100) : base.spacing,
      };
    },
    []
  );

  const handleStrokePenPath = useCallback(
    (forceMode?: 'psBrush' | 'studio') => {
      const curPath = penPathRef.current;
      const curSettings = settingsRef.current;
      const effTarget =
        forceMode === 'psBrush'
          ? 'psBrush'
          : forceMode === 'studio' && resolveEffectivePenTarget(penBrushTargetRef.current) === 'psBrush'
          ? 'brushTool'
          : resolveEffectivePenTarget(penBrushTargetRef.current);

      if (effTarget === 'psBrush' && detectPhotoshopHost() === 'uxp') {
        if (curPath.anchors.length === 1) {
          flashPenStatus('Add at least 2 points or clear path to stroke PS canvas path');
          return;
        }
        postStrokePenPathToPhotoshopHost({
          anchors: curPath.anchors,
          closed: curPath.closed,
          studioDocW: docSizeRef.current.w,
          studioDocH: docSizeRef.current.h,
          simulatePressure: penSimulatePressureRef.current,
          isEraser: curSettings.eraserMode,
          captureToStudioEngine: penPsCaptureStudioRef.current,
        });
        flashPenStatus(
          penPsCaptureStudioRef.current
            ? 'Stroking PS path + Studio...'
            : 'Stroking PS active brush...'
        );
        return;
      }

      if (curPath.anchors.length < 2) return;

      const studioTarget: ToolId = effTarget === 'psBrush' ? 'brushTool' : effTarget;
      const psInfo = psBrushInfoRef.current;
      const usePsMetrics = penMatchPsBrushRef.current && psInfo !== null;
      const mappedSettings = usePsMetrics
        ? buildPsMappedBrushSettings(curSettings, psInfo, docSizeRef.current.w)
        : curSettings;
      const baseD = computeBaseBrushDiameter(docSizeRef.current.w, mappedSettings.brush);
      const stepPx = clamp(baseD * 0.16, 1.5, 4.5);
      const pts = samplePenPathToStrokePoints(curPath, {
        stepPx,
        simulatePressure: penSimulatePressureRef.current,
      });
      if (pts.length === 0) return;
      handleBrushStrokeComplete(pts, mappedSettings.eraserMode, studioTarget, mappedSettings);
      const labelMap: Record<string, string> = {
        brushTool: 'Gouache',
        oilBrush: 'Oil',
        fanBrush: 'Fan',
        washBrush: 'Wash',
        watercolorBrush: 'Watercolor',
      };
      flashPenStatus(
        usePsMetrics && psInfo && psInfo.diameter !== null
          ? `Stroked ${labelMap[studioTarget] || 'Brush'} · PS ${psInfo.diameter}px`
          : `Stroked ${labelMap[studioTarget] || 'Brush'}`
      );
    },
    [
      resolveEffectivePenTarget,
      buildPsMappedBrushSettings,
      handleBrushStrokeComplete,
      flashPenStatus,
    ]
  );

  const handleDeleteSelectedPenAnchor = useCallback(() => {
    const cur = penPathRef.current;
    if (cur.anchors.length === 0) return;
    const delIdx =
      penSelectedIdxRef.current !== null &&
      penSelectedIdxRef.current >= 0 &&
      penSelectedIdxRef.current < cur.anchors.length
        ? penSelectedIdxRef.current
        : cur.anchors.length - 1;
    const nextAnchors = cur.anchors.filter((_, idx) => idx !== delIdx);
    const nextClosed = nextAnchors.length >= 3 ? cur.closed : false;
    const nextSel =
      nextAnchors.length === 0 ? null : Math.min(delIdx, nextAnchors.length - 1);
    setPenPath({ anchors: nextAnchors, closed: nextClosed });
    setPenSelectedIdx(nextSel);
  }, []);

  const handleToggleSelectedPenCorner = useCallback(() => {
    const idx = penSelectedIdxRef.current;
    if (idx === null) return;
    setPenPath((prev) => togglePenAnchorCornerSmooth(prev, idx));
  }, []);

  const handleTogglePenClosed = useCallback(() => {
    setPenPath((prev) => {
      if (prev.anchors.length < 3) return prev;
      return { ...prev, closed: !prev.closed };
    });
  }, []);

  const handleClearPenPath = useCallback(() => {
    setPenPath({ anchors: [], closed: false });
    setPenSelectedIdx(null);
  }, []);

  penActionsRef.current = {
    stroke: () => handleStrokePenPath(),
    delAnchor: handleDeleteSelectedPenAnchor,
    clearPath: handleClearPenPath,
  };

  const pushTapeUndo = useCallback(
    (snapshot: MaskingTapeStrip[]) => {
      pushHistoryEntry({
        kind: 'tape',
        strips: snapshot.map((s) => ({
          ...s,
          points: s.points.map((p) => ({ ...p })),
        })),
      });
    },
    [pushHistoryEntry]
  );

  const handleAddTapeStrip = useCallback(
    (strip: MaskingTapeStrip) => {
      const prev = tapeStripsRef.current;
      pushTapeUndo(prev);
      const next = [...prev, strip];
      tapeStripsRef.current = next;
      setTapeStrips(next);
      setTapeEnabled(true);
    },
    [pushTapeUndo]
  );

  const handleRemoveTapeStrip = useCallback(
    (stripId: string) => {
      const prev = tapeStripsRef.current;
      if (!prev.some((s) => s.id === stripId)) return;
      pushTapeUndo(prev);
      const next = prev.filter((s) => s.id !== stripId);
      tapeStripsRef.current = next;
      setTapeStrips(next);
      if (next.length === 0) setTapeSubAction('draw');
    },
    [pushTapeUndo]
  );

  const handleClearTape = useCallback(() => {
    const prev = tapeStripsRef.current;
    if (prev.length === 0) return;
    pushTapeUndo(prev);
    tapeStripsRef.current = [];
    tapeMaskRef.current = null;
    setTapeStrips([]);
    setTapeSubAction('draw');
  }, [pushTapeUndo]);

  const handleClearCanvas = useCallback(() => {
    pushUndo();
    const curLayers = layersRef.current;
    for (const l of curLayers) {
      const c = layerCanvasesRef.current.get(l.id);
      if (c) {
        const ctx = c.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, c.width, c.height);
      }
    }
    setSelection(null);
    setTransformSession(null);
    puppetShapesRef.current = [];
    setPuppetShapes([]);
    setPuppetSession(null);
    docDirtyRef.current = true;
    bumpThumbVersion();
    canvasRef.current?.redrawComposite();
  }, [pushUndo, bumpThumbVersion]);

  const handleToggleTape = useCallback(() => {
    if (tapeStripsRef.current.length === 0) {
      selectTool('tapeTool');
    } else {
      setTapeEnabled((v) => !v);
    }
  }, [selectTool]);

  const handleAddLayer = () => {
    pushUndo();
    const { nextLayers, created } = addLayerAboveActive(layersRef.current, activeLayerIdRef.current);
    layersRef.current = nextLayers;
    activeLayerIdRef.current = created.id;
    setLayers(nextLayers);
    setActiveLayerId(created.id);
  };

  const handleDeleteLayer = (id: string) => {
    const curLayers = layersRef.current;
    if (curLayers.length <= 1) return;
    docEpochRef.current++;
    setTransformSession(null);
    setPuppetSession(null);
    pushUndo();
    const idx = curLayers.findIndex((l) => l.id === id);
    const next = curLayers.filter((l) => l.id !== id);
    if (next[0]?.clipped) next[0] = { ...next[0], clipped: false };
    layerCanvasesRef.current.delete(id);
    layersRef.current = next;
    setLayers(next);
    const remainingShapes = puppetShapesRef.current.filter((s) => s.layerId !== id);
    puppetShapesRef.current = remainingShapes;
    setPuppetShapes(remainingShapes);
    if (activeLayerIdRef.current === id) {
      const pick = next[Math.max(0, idx - 1)] ?? next[0];
      activeLayerIdRef.current = pick.id;
      setActiveLayerId(pick.id);
    }
  };

  const handleMergeDown = (id: string) => {
    const curLayers = layersRef.current;
    const idx = curLayers.findIndex((l) => l.id === id);
    if (idx <= 0) return;
    docEpochRef.current++;
    setTransformSession(null);
    setPuppetSession(null);
    pushUndo();

    const top = curLayers[idx];
    const below = curLayers[idx - 1];
    const topCanvas = ensureLayerCanvas(top.id);
    const belowCanvas = ensureLayerCanvas(below.id);
    const bctx = belowCanvas.getContext('2d');
    if (bctx && top.visible) {
      bctx.save();
      bctx.globalAlpha = clamp(top.opacity / 100, 0, 1);
      bctx.globalCompositeOperation = top.clipped || below.lockedAlpha ? 'source-atop' : 'source-over';
      bctx.drawImage(topCanvas, 0, 0);
      bctx.restore();
    }

    const canKeepTopShapes = top.visible && top.opacity === 100 && !top.clipped && !below.lockedAlpha;
    const mergedShapes = puppetShapesRef.current
      .filter((s) => s.layerId !== top.id || canKeepTopShapes)
      .map((s) =>
        s.layerId === top.id
          ? { ...s, layerId: below.id, order: ++puppetShapeOrderRef.current }
          : s
      );
    puppetShapesRef.current = mergedShapes;
    setPuppetShapes(mergedShapes);

    layerCanvasesRef.current.delete(top.id);
    const next = curLayers.filter((l) => l.id !== top.id);
    layersRef.current = next;
    activeLayerIdRef.current = below.id;
    setLayers(next);
    setActiveLayerId(below.id);
    bumpThumbVersion();
  };

  const handleMoveLayer = (id: string, dir: 'up' | 'down') => {
    const curLayers = layersRef.current;
    const idx = curLayers.findIndex((l) => l.id === id);
    if (idx < 0) return;
    const swapIdx = dir === 'up' ? idx + 1 : idx - 1;
    if (swapIdx < 0 || swapIdx >= curLayers.length) return;
    setTransformSession(null);
    pushUndo();
    const next = [...curLayers];
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
    if (next[0]?.clipped) next[0] = { ...next[0], clipped: false };
    layersRef.current = next;
    setLayers(next);
  };

  const handleNewCanvas = (w: number, h: number, opts?: { albumId?: string; title?: string }) => {
    void saveCurrentDocToLibrary({ silent: true });
    docEpochRef.current++;
    const now = Date.now();
    const targetAlbumId = opts?.albumId ?? activeAlbumIdRef.current ?? DEFAULT_ALBUM_ID;
    const siblingCount = sketchPagesRef.current.filter((p) => p.albumId === targetAlbumId).length;
    currentDocIdRef.current = null;
    currentDocTitleRef.current = opts?.title ?? `Page ${siblingCount + 1}`;
    docCreatedAtRef.current = now;
    activeAlbumIdRef.current = targetAlbumId;
    setCurrentDocId(null);
    setCurrentDocTitle(currentDocTitleRef.current);
    setActiveAlbumId(targetAlbumId);
    const freshId = `layer-${now}`;
    layerCounterRef.current = 2;
    layerCanvasesRef.current = new Map([[freshId, createOffscreenCanvas(w, h)]]);
    undoStackRef.current = [];
    redoStackRef.current = [];
    syncHistoryCounts();
    const freshLayers: LayerMeta[] = [
      {
        id: freshId,
        name: 'Layer 1',
        visible: true,
        opacity: 100,
        clipped: false,
        lockedAlpha: false,
      },
    ];
    docSizeRef.current = { w, h };
    layersRef.current = freshLayers;
    activeLayerIdRef.current = freshId;
    setDocSize({ w, h });
    setLayers(freshLayers);
    setActiveLayerId(freshId);
    setSelection(null);
    setTransformSession(null);
    puppetShapesRef.current = [];
    setPuppetShapes([]);
    setPuppetSession(null);
    setNewCanvasOpen(false);
    tapeStripsRef.current = [];
    tapeMaskRef.current = null;
    setTapeStrips([]);
    setTapeEnabled(true);
    setTapeSubAction('draw');
    if (animationModeRef.current) {
      setAnimIsPlaying(false);
      const freshAnimFrame = createBlankAnimationFrame(w, h);
      freshAnimFrame.layers = freshLayers.map((l) => ({ ...l }));
      freshAnimFrame.activeLayerId = freshId;
      freshAnimFrame.canvases = layerCanvasesRef.current;
      freshAnimFrame.isBlankCel = true;
      const emptyRig = createEmptyRigState(w, h);
      const initialFrames = createTimelineFrames(w, h, DEFAULT_TIMELINE_FRAMES, freshAnimFrame);
      renderFrameThumbDataUrl(freshAnimFrame, w, h, 156, emptyRig, 0, initialFrames);
      const initialTrack: AnimationTimelineTrack = {
        id: 'track-main',
        name: 'Main',
        visible: true,
        opacity: 100,
        locked: false,
        frames: initialFrames,
      };
      animFramesRef.current = initialFrames;
      animTracksRef.current = [initialTrack];
      activeAnimTrackIdRef.current = 'track-main';
      activeAnimFrameIdxRef.current = 0;
      setAnimFrames(initialFrames);
      setAnimTracks([initialTrack]);
      setActiveAnimTrackId('track-main');
      setAnimTrackOverlays([]);
      setAnimTrackVersion((v) => v + 1);
      setActiveAnimFrameIdx(0);
      setSelectedAnimFrames([0]);
      selectedAnimFramesRef.current = [0];
      setAnimPlaybackRange(null);
      animPlaybackRangeRef.current = null;
      rigStateRef.current = emptyRig;
      setRigState(emptyRig);
      setRigPoseOverride(null);
      rigPoseOverrideRef.current = null;
      setSelectedBoneId(null);
      setSelectedVectorShapeId(null);
      setSmartRecordSession(null);
      setOnionSkins([]);
      setOnionSkinVersion((v) => v + 1);
      bumpRigRenderVersion();
    }
    const nextVer = layerThumbVersionRef.current + 1;
    layerThumbVersionRef.current = nextVer;
    setLayerThumbVersion(nextVer);
    docDirtyRef.current = false;
    requestAnimationFrame(() => canvasRef.current?.fitToScreen());
  };

  const openResizeCanvas = useCallback(() => {
    const cur = docSizeRef.current;
    setResizeW(String(cur.w));
    setResizeH(String(cur.h));
    resizeRatioRef.current = cur.w / Math.max(1, cur.h);
    setResizeCanvasOpen(true);
  }, []);

  const toggleLiveResize = useCallback(() => {
    setLiveResizeActive((prev) => {
      const next = !prev;
      if (next) {
        setTransformSession(null);
        requestAnimationFrame(() => canvasRef.current?.fitToScreen());
      }
      return next;
    });
  }, []);

  const handleResizeCanvas = (
    rawW: number,
    rawH: number,
    mode: 'scale' | 'canvas',
    anchor: 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br' = 'mc'
  ) => {
    const newW = clamp(Math.round(rawW), 64, 4096);
    const newH = clamp(Math.round(rawH), 64, 4096);
    const oldW = docSizeRef.current.w;
    const oldH = docSizeRef.current.h;
    if (newW === oldW && newH === oldH) {
      setResizeCanvasOpen(false);
      return;
    }

    const col = anchor[1];
    const row = anchor[0];
    const dx =
      col === 'l' ? 0 : col === 'r' ? newW - oldW : Math.round((newW - oldW) / 2);
    const dy =
      row === 't' ? 0 : row === 'b' ? newH - oldH : Math.round((newH - oldH) / 2);
    const sx = newW / Math.max(1, oldW);
    const sy = newH / Math.max(1, oldH);

    const drawResized = (src: HTMLCanvasElement, targetW: number, targetH: number, ox: number, oy: number) => {
      const next = createOffscreenCanvas(targetW, targetH);
      const nctx = next.getContext('2d');
      if (nctx) {
        if (mode === 'scale') {
          nctx.imageSmoothingEnabled = true;
          nctx.imageSmoothingQuality = 'high';
          nctx.drawImage(src, 0, 0, targetW, targetH);
        } else {
          nctx.drawImage(src, ox, oy);
        }
      }
      return next;
    };

    const transformPuppetShapes = (shapes: PuppetShape[]) => {
      if (shapes.length === 0) return shapes;
      if (mode === 'scale') {
        return shapes.map((s) => {
          const nw = Math.max(1, Math.round(s.w * sx));
          const nh = Math.max(1, Math.round(s.h * sy));
          return {
            ...s,
            ox: s.ox * sx,
            oy: s.oy * sy,
            w: nw,
            h: nh,
            srcCanvas: drawResized(s.srcCanvas, nw, nh, 0, 0),
            underCanvas: drawResized(s.underCanvas, nw, nh, 0, 0),
            controlPoints: s.controlPoints.map((p) => ({ x: p.x * sx, y: p.y * sy })),
            restOx: s.restOx !== undefined ? s.restOx * sx : undefined,
            restOy: s.restOy !== undefined ? s.restOy * sy : undefined,
            restSrcCanvas: s.restSrcCanvas ? drawResized(s.restSrcCanvas, nw, nh, 0, 0) : undefined,
            restBaseLayerCanvas: s.restBaseLayerCanvas
              ? drawResized(s.restBaseLayerCanvas, newW, newH, 0, 0)
              : undefined,
            restControlPoints: s.restControlPoints?.map((p) => ({ x: p.x * sx, y: p.y * sy })),
          };
        });
      }
      return shapes
        .map((s) => ({
          ...s,
          ox: s.ox + dx,
          oy: s.oy + dy,
          controlPoints: s.controlPoints.map((p) => ({ x: p.x + dx, y: p.y + dy })),
          restOx: s.restOx !== undefined ? s.restOx + dx : undefined,
          restOy: s.restOy !== undefined ? s.restOy + dy : undefined,
          restBaseLayerCanvas: s.restBaseLayerCanvas
            ? drawResized(s.restBaseLayerCanvas, newW, newH, dx, dy)
            : undefined,
          restControlPoints: s.restControlPoints?.map((p) => ({ x: p.x + dx, y: p.y + dy })),
        }))
        .filter((s) => s.ox + s.w > 0 && s.oy + s.h > 0 && s.ox < newW && s.oy < newH);
    };

    const transformTapeStrips = (strips: typeof tapeStripsRef.current) => {
      if (strips.length === 0) return strips;
      if (mode === 'scale') {
        return strips.map((s) => ({
          ...s,
          points: s.points.map((p) => ({ x: p.x * sx, y: p.y * sy })),
        }));
      }
      return strips.map((s) => ({
        ...s,
        points: s.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      }));
    };

    pushUndo();
    docEpochRef.current++;

    const oldActiveMap = layerCanvasesRef.current;
    const nextMap = new Map<string, HTMLCanvasElement>();
    for (const l of layersRef.current) {
      const oldCanvas = oldActiveMap.get(l.id);
      nextMap.set(l.id, oldCanvas ? drawResized(oldCanvas, newW, newH, dx, dy) : createOffscreenCanvas(newW, newH));
    }
    layerCanvasesRef.current = nextMap;

    const nextPuppetShapes = transformPuppetShapes(puppetShapesRef.current);
    puppetShapesRef.current = nextPuppetShapes;
    setPuppetShapes(nextPuppetShapes);

    const nextTapeStrips = transformTapeStrips(tapeStripsRef.current);
    tapeStripsRef.current = nextTapeStrips;
    tapeMaskRef.current = null;
    setTapeStrips(nextTapeStrips);

    if (animationModeRef.current && animTracksRef.current.length > 0) {
      const seenCanvases = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();
      const resizeCached = (src: HTMLCanvasElement) => {
        const hit = seenCanvases.get(src);
        if (hit) return hit;
        const resized = drawResized(src, newW, newH, dx, dy);
        seenCanvases.set(src, resized);
        return resized;
      };
      const nextTracks = animTracksRef.current.map((track) => ({
        ...track,
        frames: track.frames.map((frame) => {
          if (frame.canvases === oldActiveMap) {
            return {
              ...frame,
              canvases: nextMap,
              puppetShapes: nextPuppetShapes,
              tapeStrips: nextTapeStrips,
              flatCanvas: null,
              thumbUrl: null,
              dirtyFlat: true,
            };
          }
          if (frame.isBlankCel || frame.isHeldExposure) {
            return {
              ...frame,
              flatCanvas: null,
              thumbUrl: null,
              dirtyFlat: true,
            };
          }
          const resizedFrameMap = new Map<string, HTMLCanvasElement>();
          frame.canvases.forEach((canvasEl, layerId) => {
            resizedFrameMap.set(layerId, resizeCached(canvasEl));
          });
          return {
            ...frame,
            canvases: resizedFrameMap,
            puppetShapes: transformPuppetShapes(frame.puppetShapes),
            tapeStrips: transformTapeStrips(frame.tapeStrips),
            flatCanvas: null,
            thumbUrl: null,
            dirtyFlat: true,
          };
        }),
      }));
      animTracksRef.current = nextTracks;
      setAnimTracks(nextTracks);
      const activeTrack =
        nextTracks.find((t) => t.id === activeAnimTrackIdRef.current) ?? nextTracks[0];
      if (activeTrack) {
        animFramesRef.current = activeTrack.frames;
        setAnimFrames(activeTrack.frames);
      }
      setAnimTrackVersion((v) => v + 1);
      setOnionSkins([]);
      setOnionSkinVersion((v) => v + 1);
    }

    docSizeRef.current = { w: newW, h: newH };
    setDocSize({ w: newW, h: newH });
    setSelection(null);
    setTransformSession(null);
    setPuppetSession(null);
    setResizeCanvasOpen(false);
    bumpThumbVersion();
    docDirtyRef.current = true;
    flashPenStatus(`Canvas ${newW} × ${newH}`);
    requestAnimationFrame(() => canvasRef.current?.fitToScreen());
  };

  const handleExportPng = () => {
    const activeLayerMeta = layers.find((l) => l.id === activeLayerId);
    const host = detectPhotoshopHost();
    if (host === 'uxp') {
      const flat = canvasRef.current?.exportFlattenedRgba();
      if (
        flat &&
        postRgbaChunksToPhotoshopHost(
          flat.data,
          flat.width,
          flat.height,
          activeLayerMeta?.name || 'Gouache Layer',
          'flattened'
        )
      ) {
        return;
      }
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `gouache-studio-${docSize.w}x${docSize.h}-${stamp}.png`;

    if (host !== null || (typeof window !== 'undefined' && typeof window.AndroidExportBridge?.savePng === 'function')) {
      const dataUrl = canvasRef.current?.exportFlattenedPng();
      if (!dataUrl) {
        flashPenStatus('Export failed — canvas unavailable');
        return;
      }
      if (postExportToPhotoshopHost(dataUrl, docSize.w, docSize.h, activeLayerMeta?.name || 'Gouache Layer')) {
        return;
      }
      if (trySavePngToAndroidBridge(dataUrl, filename)) {
        return;
      }
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      window.setTimeout(() => a.remove(), 250);
      flashPenStatus(`Exported ${filename}`);
      return;
    }

    const triggerBlobDownload = (blob: Blob) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      window.setTimeout(() => {
        a.remove();
        URL.revokeObjectURL(url);
      }, 60_000);
      flashPenStatus(`Exported ${filename}`);
    };

    const blobPromise = canvasRef.current?.exportFlattenedBlob();
    if (!blobPromise) {
      flashPenStatus('Export failed — canvas unavailable');
      return;
    }
    void blobPromise.then((blob) => {
      if (blob) {
        triggerBlobDownload(blob);
        return;
      }
      const dataUrl = canvasRef.current?.exportFlattenedPng();
      if (!dataUrl) {
        flashPenStatus('Export failed — could not encode PNG');
        return;
      }
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      window.setTimeout(() => a.remove(), 250);
      flashPenStatus(`Exported ${filename}`);
    });
  };

  useEffect(() => {
    notifyPhotoshopHostReady();
    const resizeAllLayers = (targetW: number, targetH: number) => {
      const nextW = clamp(Math.round(targetW), 64, 4096);
      const nextH = clamp(Math.round(targetH), 64, 4096);
      const curSize = docSizeRef.current;
      if (curSize.w === nextW && curSize.h === nextH) return { w: nextW, h: nextH };
      docEpochRef.current++;
      const nextMap = new Map<string, HTMLCanvasElement>();
      for (const l of layersRef.current) {
        const oldCanvas = layerCanvasesRef.current.get(l.id);
        const nextCanvas = createOffscreenCanvas(nextW, nextH);
        const nctx = nextCanvas.getContext('2d');
        if (nctx && oldCanvas) {
          nctx.drawImage(oldCanvas, 0, 0);
        }
        nextMap.set(l.id, nextCanvas);
      }
      layerCanvasesRef.current = nextMap;
      docSizeRef.current = { w: nextW, h: nextH };
      setDocSize({ w: nextW, h: nextH });
      setSelection(null);
      setTransformSession(null);
      return { w: nextW, h: nextH };
    };

    const placeCanvasAsLayer = (srcCanvas: HTMLCanvasElement, layerName: string, matchDocSize?: boolean) => {
      pushUndo();
      let targetW = docSizeRef.current.w;
      let targetH = docSizeRef.current.h;
      if (matchDocSize) {
        const resized = resizeAllLayers(srcCanvas.width, srcCanvas.height);
        targetW = resized.w;
        targetH = resized.h;
      }
      const { nextLayers, created } = addLayerAboveActive(layersRef.current, activeLayerIdRef.current);
      const namedCreated: LayerMeta = { ...created, name: layerName || created.name };
      const finalLayers = nextLayers.map((l) => (l.id === created.id ? namedCreated : l));
      const destCanvas = createOffscreenCanvas(targetW, targetH);
      const dctx = destCanvas.getContext('2d');
      if (dctx) {
        if (srcCanvas.width === targetW && srcCanvas.height === targetH) {
          dctx.drawImage(srcCanvas, 0, 0);
        } else {
          dctx.drawImage(srcCanvas, 0, 0, targetW, targetH);
        }
      }
      layerCanvasesRef.current.set(namedCreated.id, destCanvas);
      layersRef.current = finalLayers;
      activeLayerIdRef.current = namedCreated.id;
      setLayers(finalLayers);
      setActiveLayerId(namedCreated.id);
      bumpThumbVersion();
      requestAnimationFrame(() => {
        canvasRef.current?.redrawComposite();
        if (matchDocSize) canvasRef.current?.fitToScreen();
      });
    };

    return subscribePhotoshopHostMessages((msg) => {
      if (msg.type === 'request-export') {
        const mode = msg.mode === 'active-layer' ? 'active-layer' : 'flattened';
        const curLayers = layersRef.current;
        const activeMeta = curLayers.find((l) => l.id === activeLayerIdRef.current) ?? curLayers[0];
        let rgba: Uint8ClampedArray | null = null;
        let w = docSizeRef.current.w;
        let h = docSizeRef.current.h;

        if (mode === 'active-layer' && activeMeta) {
          const activeCanvas = ensureLayerCanvas(activeMeta.id);
          const ctx = activeCanvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            w = activeCanvas.width;
            h = activeCanvas.height;
            rgba = ctx.getImageData(0, 0, w, h).data;
          }
        } else {
          const flat = canvasRef.current?.exportFlattenedRgba();
          if (flat) {
            rgba = flat.data;
            w = flat.width;
            h = flat.height;
          }
        }

        if (rgba) {
          const maxW = msg.maxWidth && msg.maxWidth > 0 ? Math.round(msg.maxWidth) : 0;
          const maxH = msg.maxHeight && msg.maxHeight > 0 ? Math.round(msg.maxHeight) : 0;
          if ((maxW > 0 && w > maxW) || (maxH > 0 && h > maxH)) {
            const scale = Math.min(maxW > 0 ? maxW / w : 1, maxH > 0 ? maxH / h : 1);
            const nw = Math.max(1, Math.round(w * scale));
            const nh = Math.max(1, Math.round(h * scale));
            const srcC = createOffscreenCanvas(w, h);
            const sctx = srcC.getContext('2d');
            const dstC = createOffscreenCanvas(nw, nh);
            const dctx = dstC.getContext('2d', { willReadFrequently: true });
            if (sctx && dctx) {
              const copy = new Uint8ClampedArray(rgba);
              sctx.putImageData(new ImageData(copy, w, h), 0, 0);
              dctx.drawImage(srcC, 0, 0, nw, nh);
              rgba = dctx.getImageData(0, 0, nw, nh).data;
              w = nw;
              h = nh;
            }
          }
          postRgbaChunksToPhotoshopHost(
            rgba,
            w,
            h,
            mode === 'active-layer' ? activeMeta?.name || 'Gouache Paint' : `${activeMeta?.name || 'Gouache'} (Flattened)`,
            mode
          );
        }
        return;
      }

      if (msg.type === 'match-doc-size') {
        pushUndo();
        resizeAllLayers(msg.width, msg.height);
        bumpThumbVersion();
        requestAnimationFrame(() => {
          canvasRef.current?.redrawComposite();
          canvasRef.current?.fitToScreen();
        });
        return;
      }

      if (msg.type === 'import-pixels') {
        const w = Math.max(1, Math.round(msg.width));
        const h = Math.max(1, Math.round(msg.height));
        const comps = msg.components === 3 ? 3 : 4;
        try {
          const bin = atob(msg.rgbaBase64);
          const rgba = new Uint8ClampedArray(w * h * 4);
          if (comps === 4) {
            const len = Math.min(bin.length, rgba.length);
            for (let i = 0; i < len; i++) {
              rgba[i] = bin.charCodeAt(i);
            }
          } else {
            const pxCount = Math.min(w * h, Math.floor(bin.length / 3));
            for (let p = 0; p < pxCount; p++) {
              const si = p * 3;
              const di = p * 4;
              rgba[di] = bin.charCodeAt(si);
              rgba[di + 1] = bin.charCodeAt(si + 1);
              rgba[di + 2] = bin.charCodeAt(si + 2);
              rgba[di + 3] = 255;
            }
          }
          const srcCanvas = createOffscreenCanvas(w, h);
          const sctx = srcCanvas.getContext('2d');
          if (sctx) {
            sctx.putImageData(new ImageData(rgba, w, h), 0, 0);
            placeCanvasAsLayer(srcCanvas, msg.layerName || 'PS Layer', msg.matchDocSize);
          }
        } catch (err) {
          console.error('Failed to import PS pixels:', err);
        }
        return;
      }

      if (msg.type === 'import-data-url') {
        const img = new Image();
        img.onload = () => {
          const srcCanvas = createOffscreenCanvas(img.naturalWidth || msg.width, img.naturalHeight || msg.height);
          const sctx = srcCanvas.getContext('2d');
          if (sctx) {
            sctx.drawImage(img, 0, 0);
            placeCanvasAsLayer(srcCanvas, msg.layerName || 'PS Layer', msg.matchDocSize);
          }
        };
        img.src = msg.dataUrl;
        return;
      }

      if (msg.type === 'ps-brush-info') {
        setPsBrushInfo(msg.info);
        return;
      }

      if (msg.type === 'ps-pen-stroke-done') {
        flashPenStatus(
          msg.ok
            ? 'Stroked in Photoshop using active brush'
            : msg.reason || 'Could not stroke Photoshop path'
        );
        return;
      }

      if (msg.type === 'ps-pen-path-imported') {
        const srcW = Math.max(1, Number(msg.docWidth) || docSizeRef.current.w);
        const srcH = Math.max(1, Number(msg.docHeight) || docSizeRef.current.h);
        const dstW = docSizeRef.current.w;
        const dstH = docSizeRef.current.h;
        const sx = dstW / srcW;
        const sy = dstH / srcH;
        const scaledAnchors = (msg.path?.anchors || []).map((a) => ({
          ...a,
          x: a.x * sx,
          y: a.y * sy,
          inX: a.inX * sx,
          inY: a.inY * sy,
          outX: a.outX * sx,
          outY: a.outY * sy,
        }));
        setPenPath({
          anchors: scaledAnchors,
          closed: Boolean(msg.path?.closed),
        });
        setPenSelectedIdx(scaledAnchors.length > 0 ? scaledAnchors.length - 1 : null);
        setTool('penTool');
        flashPenStatus(`Pulled ${scaledAnchors.length} path points from PS`);
        return;
      }

      if (msg.type === 'request-studio-state') {
        const s = settingsRef.current;
        const rawT = toolRef.current;
        const penTarget = penBrushTargetRef.current;
        const t =
          rawT === 'penTool' &&
          (penTarget === 'brushTool' || penTarget === 'oilBrush' || penTarget === 'fanBrush' || penTarget === 'washBrush' || penTarget === 'watercolorBrush')
            ? penTarget
            : rawT;
        const eraserActive = s.eraserMode || t === 'eraser';
        const anySmudgeFlag = s.smudgeMode || s.oilSmudge || t === 'smudgeLasso';
        const washActive = !eraserActive && !anySmudgeFlag && !s.proMode && (t === 'washBrush' || s.washMode);
        const wcActive = !eraserActive && !anySmudgeFlag && !s.proMode && t === 'watercolorBrush';
        const noiseActive = !anySmudgeFlag && !washActive && !wcActive && !s.proMode && s.pureNoise;
        const hatchActive = !anySmudgeFlag && !washActive && !wcActive && !s.proMode && !noiseActive && s.hatchingCharcoal;
        const mixerActive =
          !eraserActive &&
          !s.proMode &&
          !washActive &&
          !wcActive &&
          !noiseActive &&
          !hatchActive &&
          !anySmudgeFlag &&
          t !== 'oilBrush' &&
          t !== 'fanBrush' &&
          t !== 'washBrush' &&
          t !== 'watercolorBrush' &&
          s.mixerLasso;
        const smudgeActive = !eraserActive && (anySmudgeFlag || mixerActive);
        const brushEngine = eraserActive
          ? noiseActive
            ? 'Noise Eraser'
            : hatchActive
            ? 'Hatch Eraser'
            : 'Gouache Eraser'
          : mixerActive
          ? 'Mix Noise'
          : smudgeActive
          ? s.oilSmudge
            ? s.oilMix
              ? s.oilBristleStyle === 'knife'
                ? 'Mix Knife'
                : 'Oil Mix'
              : 'Oil Smudge'
            : s.wetSmudge
            ? 'Wet Smudge'
            : 'Smudge'
          : wcActive
          ? 'Watercolor'
          : washActive
          ? 'Wash Brush'
          : noiseActive
          ? 'Pure Noise'
          : hatchActive
          ? 'Hatch Charcoal'
          : t === 'oilBrush'
          ? 'Oil Brush'
          : t === 'fanBrush'
          ? 'Fan Brush'
          : 'Gouache Brush';
        const refDocW = docSizeRef.current.w;
        const psScale = refDocW > 1500 ? clamp(refDocW / 1300, 1, 2.5) : 1;
        const effSmooth = s.smooth > 0 ? Math.round(s.smooth * psScale) : 0;
        const effWobble = s.wobble > 0 ? Math.round(s.wobble * psScale) : 0;
        const effBlur = s.blur > 0 ? Math.round(s.blur * psScale) : 0;
        const effFadeDist =
          !eraserActive && s.lassoEdgeFade > 0
            ? clamp(Math.round((s.lassoEdgeFadeDist ?? 80) * psScale), 5, 220)
            : 0;
        const effJitterPad =
          (s.edgeJitter ?? 0) > 0
            ? Math.ceil((clamp(s.edgeJitter, 0, 100) / 100) * 52 * psScale + 6)
            : 0;
        const padNeeded = noiseActive
          ? Math.min(
              340,
              Math.ceil(
                (s.pureNoiseInward
                  ? 12 * psScale
                  : clamp(s.pureNoiseSpread ?? 48, 0, 100) * 0.42 * psScale + 18 * psScale) +
                  effWobble * 1.1 +
                  effBlur * 0.85 +
                  effSmooth +
                  effFadeDist * 0.9 +
                  effJitterPad
              )
            )
          : mixerActive
          ? Math.min(
              360,
              Math.ceil(
                clamp(s.mixerSpread ?? 58, 0, 100) * 0.72 * psScale +
                  24 * psScale +
                  effWobble * 1.1 +
                  effBlur * 0.85 +
                  effSmooth +
                  effFadeDist * 0.9 +
                  effJitterPad
              )
            )
          : hatchActive
          ? Math.min(
              360,
              Math.ceil(
                clamp(s.hatchExtend ?? 52, 0, 100) * 0.8 * psScale +
                  10 * psScale +
                  effWobble * 1.2 +
                  effBlur * 0.85 +
                  effSmooth +
                  effFadeDist * 0.9 +
                  effJitterPad
              )
            )
          : Math.min(
              380,
              Math.ceil(
                Math.max(((refDocW * s.brush) / 100) * 0.56 * Math.max(s.edge / 100, 0.35), 16) +
                  18 +
                  effWobble * 1.8 +
                  effBlur * 1.15 +
                  effSmooth +
                  effFadeDist * 0.9 +
                  effJitterPad
              )
            );
        postStudioStateToPhotoshopHost({
          smudgeActive,
          washActive,
          eraserActive,
          dirtyMode: dirtyModeRef.current,
          padNeeded,
          brushEngine,
        });
        return;
      }

      if (msg.type === 'sync-fg-color') {
        const nextR = clamp(Math.round(msg.r), 0, 255);
        const nextG = clamp(Math.round(msg.g), 0, 255);
        const nextB = clamp(Math.round(msg.b), 0, 255);
        const incomingDirty =
          dirtyModeRef.current && Array.isArray(msg.dirtyColors) && msg.dirtyColors.length >= 6
            ? msg.dirtyColors
            : null;
        const recentOut = lastPsOutboundFgRef.current;
        if (
          !incomingDirty &&
          !msg.fromPsPicker &&
          recentOut &&
          Date.now() - recentOut.ts < 1100 &&
          recentOut.rgb[0] === nextR &&
          recentOut.rgb[1] === nextG &&
          recentOut.rgb[2] === nextB
        ) {
          return;
        }
        const cur = fgColorRef.current;
        const rgbChanged = cur[0] !== nextR || cur[1] !== nextG || cur[2] !== nextB;
        if (rgbChanged || incomingDirty) {
          suppressPsColorSyncRef.current = true;
          if (rgbChanged) setFgColor([nextR, nextG, nextB]);
          if (incomingDirty) {
            setDirtyBrushColors(incomingDirty);
            dirtyBrushColorsRef.current = incomingDirty;
          } else if (!msg.keepDirty) {
            setDirtyBrushColors(null);
            dirtyBrushColorsRef.current = null;
          }
          requestAnimationFrame(() => {
            suppressPsColorSyncRef.current = false;
          });
        }
        return;
      }

      if (msg.type === 'ps-bin-start') {
        const now = Date.now();
        for (const [k, v] of psInboundBinsRef.current.entries()) {
          if (now - v.createdAt > 30000) psInboundBinsRef.current.delete(k);
        }
        const totalBytes = clamp(Math.round(msg.totalBytes || 0), 0, 96 * 1024 * 1024);
        const totalChunks = clamp(Math.round(msg.totalChunks || 1), 1, 512);
        psInboundBinsRef.current.set(msg.transferId, {
          totalBytes,
          totalChunks,
          chunks: new Array(totalChunks),
          createdAt: now,
        });
        return;
      }

      if (msg.type === 'ps-bin-chunk') {
        const tr = psInboundBinsRef.current.get(msg.transferId);
        if (!tr) return;
        const idx = Math.max(0, Math.round(msg.index || 0));
        if (idx < tr.totalChunks) {
          tr.chunks[idx] = decodeBase64ToBytes(msg.dataBase64 || '');
        }
        return;
      }

      if (msg.type === 'ps-puppet-done') {
        flashPenStatus(
          msg.ok
            ? 'Fixed warped shape onto Photoshop layer'
            : msg.reason || 'Could not apply Puppet warp to Photoshop'
        );
        return;
      }

      if (msg.type === 'start-ps-puppet') {
        const consumeBin = (tid?: string): Uint8Array | null => {
          if (!tid) return null;
          const tr = psInboundBinsRef.current.get(tid);
          psInboundBinsRef.current.delete(tid);
          if (!tr) return null;
          const out = new Uint8Array(tr.totalBytes);
          let off = 0;
          for (let i = 0; i < tr.chunks.length; i++) {
            const c = tr.chunks[i];
            if (!c) continue;
            const len = Math.min(c.length, out.length - off);
            if (len > 0) {
              out.set(c.subarray(0, len), off);
              off += len;
            }
          }
          return out;
        };

        try {
          const origW = Math.max(1, Math.round(msg.origW));
          const origH = Math.max(1, Math.round(msg.origH));
          const origOx = Math.round(msg.origOx || 0);
          const origOy = Math.round(msg.origOy || 0);
          const psDocW = Math.max(1, Math.round(msg.docWidth));
          const psDocH = Math.max(1, Math.round(msg.docHeight));

          const cutoutExpected = origW * origH * 4;
          let cutoutRgba: Uint8ClampedArray | null = null;
          const cutRleBin = consumeBin(msg.cutoutRleTransferId);
          const cutRawBin = consumeBin(msg.cutoutTransferId);
          if (cutRleBin && cutRleBin.length > 0) {
            cutoutRgba = decodePsRgbaRle(cutRleBin, cutoutExpected);
          } else if (msg.cutoutRleBase64) {
            cutoutRgba = decodePsRgbaRle(decodeBase64ToBytes(msg.cutoutRleBase64), cutoutExpected);
          } else if (cutRawBin && cutRawBin.length >= cutoutExpected) {
            cutoutRgba = new Uint8ClampedArray(cutRawBin.subarray(0, cutoutExpected));
          } else if (msg.cutoutBase64) {
            const raw = decodeBase64ToBytes(msg.cutoutBase64, cutoutExpected);
            cutoutRgba = new Uint8ClampedArray(raw.subarray(0, cutoutExpected));
          }
          if (!cutoutRgba || cutoutRgba.length < cutoutExpected) {
            flashPenStatus('Empty Photoshop shape for Puppet');
            return;
          }

          const bdW = Math.max(1, Math.round(msg.backdropWidth));
          const bdH = Math.max(1, Math.round(msg.backdropHeight));
          const bdExpected = bdW * bdH * 4;
          let bdRgba: Uint8ClampedArray | null = null;
          const bdRleBin = consumeBin(msg.backdropRleTransferId);
          const bdRawBin = consumeBin(msg.backdropTransferId);
          if (bdRleBin && bdRleBin.length > 0) {
            bdRgba = decodePsRgbaRle(bdRleBin, bdExpected);
          } else if (msg.backdropRleBase64) {
            bdRgba = decodePsRgbaRle(decodeBase64ToBytes(msg.backdropRleBase64), bdExpected);
          } else if (bdRawBin && bdRawBin.length >= bdExpected) {
            bdRgba = new Uint8ClampedArray(bdRawBin.subarray(0, bdExpected));
          } else if (msg.backdropBase64) {
            const raw = decodeBase64ToBytes(msg.backdropBase64, bdExpected);
            bdRgba = new Uint8ClampedArray(raw.subarray(0, bdExpected));
          }

          const fullCutoutCanvas = createOffscreenCanvas(origW, origH);
          const fctx = fullCutoutCanvas.getContext('2d');
          if (!fctx) return;
          const cutoutImgData = new ImageData(origW, origH);
          cutoutImgData.data.set(cutoutRgba);
          fctx.putImageData(cutoutImgData, 0, 0);

          const curStudio = docSizeRef.current;
          const fitScale = Math.min(curStudio.w / psDocW, curStudio.h / psDocH);
          const fitW = Math.max(1, psDocW * fitScale);
          const fitH = Math.max(1, psDocH * fitScale);
          const fitOffX = (curStudio.w - fitW) * 0.5;
          const fitOffY = (curStudio.h - fitH) * 0.5;

          const previewOx = fitOffX + origOx * fitScale;
          const previewOy = fitOffY + origOy * fitScale;
          const previewW = Math.max(4, Math.round(origW * fitScale));
          const previewH = Math.max(4, Math.round(origH * fitScale));

          const previewSrcCanvas = createOffscreenCanvas(previewW, previewH);
          const pctx = previewSrcCanvas.getContext('2d');
          if (pctx) {
            pctx.drawImage(fullCutoutCanvas, 0, 0, previewW, previewH);
          }

          const baseLayerCanvas = createOffscreenCanvas(curStudio.w, curStudio.h);
          const bctx = baseLayerCanvas.getContext('2d');
          if (bctx && bdRgba && bdRgba.length >= bdExpected) {
            const bdCanvas = createOffscreenCanvas(bdW, bdH);
            const bdctx = bdCanvas.getContext('2d');
            if (bdctx) {
              const bdImg = new ImageData(bdW, bdH);
              bdImg.data.set(bdRgba);
              bdctx.putImageData(bdImg, 0, 0);
              bctx.fillStyle = '#141417';
              bctx.fillRect(0, 0, curStudio.w, curStudio.h);
              bctx.drawImage(bdCanvas, fitOffX, fitOffY, fitW, fitH);
              // Subtle lifted silhouette cue underneath so dragging shows separation cleanly
              bctx.save();
              bctx.globalCompositeOperation = 'destination-out';
              bctx.globalAlpha = 0.85;
              bctx.drawImage(previewSrcCanvas, previewOx, previewOy);
              bctx.restore();
            }
          }

          const rawCtrl = extractContourHandlesFromCanvas(previewSrcCanvas, previewOx, previewOy);
          const targetLayerId = '__ps_puppet_preview__';
          const nextSession: PuppetSession = {
            shapeId: `ps-puppet-${Date.now()}`,
            layerId: targetLayerId,
            ox: previewOx,
            oy: previewOy,
            w: previewW,
            h: previewH,
            srcCanvas: previewSrcCanvas,
            baseLayerCanvas,
            origPoints: rawCtrl.map((p) => ({ x: p.x, y: p.y })),
            currPoints: rawCtrl.map((p) => ({ x: p.x, y: p.y })),
            selectedPointIdx: null,
            dirty: false,
            psHostTarget: {
              docId: Number(msg.docId) || 0,
              layerId: Number(msg.layerId) || 0,
              layerName: msg.layerName || 'PS Layer',
              docWidth: psDocW,
              docHeight: psDocH,
              origOx,
              origOy,
              origW,
              origH,
              scaleX: fitScale,
              scaleY: fitScale,
              hadSelection: Boolean(msg.hadSelection),
              fullCutoutCanvas,
            },
          };

          setSelection(null);
          setTransformSession(null);
          setTool('puppetTool');
          toolRef.current = 'puppetTool';
          puppetSessionRef.current = nextSession;
          setPuppetSession(nextSession);
          canvasRef.current?.redrawComposite();
          flashPenStatus(`Puppet ready: ${msg.layerName || 'PS Shape'}`);
        } catch (err) {
          console.error('Failed to start PS Puppet session:', err);
          flashPenStatus('Failed to load Photoshop shape');
        }
        return;
      }

      if (msg.type === 'render-ps-selection') {
        const sw = Math.max(1, Math.round(msg.width));
        const sh = Math.max(1, Math.round(msg.height));
        const sx = Math.round(msg.ox || 0);
        const sy = Math.round(msg.oy || 0);
        const curSettings = settingsRef.current;
        const curTool = toolRef.current;
        const curFg: [number, number, number] = msg.fgRgb
          ? [
              clamp(Math.round(msg.fgRgb[0]), 0, 255),
              clamp(Math.round(msg.fgRgb[1]), 0, 255),
              clamp(Math.round(msg.fgRgb[2]), 0, 255),
            ]
          : fgColorRef.current;

        const consumeBin = (tid?: string): Uint8Array | null => {
          if (!tid) return null;
          const tr = psInboundBinsRef.current.get(tid);
          psInboundBinsRef.current.delete(tid);
          if (!tr) return null;
          const out = new Uint8Array(tr.totalBytes);
          let off = 0;
          for (let i = 0; i < tr.chunks.length; i++) {
            const c = tr.chunks[i];
            if (!c) continue;
            const len = Math.min(c.length, out.length - off);
            if (len > 0) {
              out.set(c.subarray(0, len), off);
              off += len;
            }
          }
          return out;
        };

        const maskTransfer = consumeBin(msg.maskTransferId);
        const maskRleTransfer = consumeBin(msg.maskRleTransferId);
        const srcTransfer = consumeBin(msg.srcTransferId);
        const srcRleTransfer = consumeBin(msg.srcRleTransferId);

        void enqueueRenderTask(async () => {
          try {
            const maskLen = sw * sh;
            let rawMaskBytes: Uint8Array | null = null;
            if (maskRleTransfer && maskRleTransfer.length > 0) {
              rawMaskBytes = decodePackBits(maskRleTransfer, maskLen);
            } else if (msg.maskRleBase64) {
              rawMaskBytes = decodePackBits(decodeBase64ToBytes(msg.maskRleBase64), maskLen);
            } else if (maskTransfer && maskTransfer.length >= maskLen) {
              rawMaskBytes = maskTransfer;
            } else if (msg.maskBase64) {
              rawMaskBytes = decodeBase64ToBytes(msg.maskBase64, maskLen);
            }
            if (!rawMaskBytes || rawMaskBytes.length < maskLen) {
              postSelectionNoopToPhotoshopHost('Empty selection');
              return;
            }

            let minX = sw;
            let minY = sh;
            let maxX = -1;
            let maxY = -1;
            for (let y = 0; y < sh; y++) {
              const row = y * sw;
              for (let x = 0; x < sw; x++) {
                if (rawMaskBytes[row + x] >= 96) {
                  if (x < minX) minX = x;
                  if (x > maxX) maxX = x;
                  if (y < minY) minY = y;
                  if (y > maxY) maxY = y;
                }
              }
            }
            if (maxX < minX || maxY < minY) {
              postSelectionNoopToPhotoshopHost('Empty selection');
              return;
            }

            const bw = Math.max(10, maxX - minX + 1);
            const bh = Math.max(10, maxY - minY + 1);
            const refDocW = msg.docWidth && msg.docWidth > 0 ? msg.docWidth : docSizeRef.current.w;
            const refDocH =
              msg.docHeight && msg.docHeight > 0
                ? msg.docHeight
                : Math.max(docSizeRef.current.h, sy + sh);

            const psScale = refDocW > 1500 ? clamp(refDocW / 1300, 1, 2.5) : 1;
            const effSmooth = curSettings.smooth > 0 ? Math.round(curSettings.smooth * psScale) : 0;
            const effWobble = curSettings.wobble > 0 ? Math.round(curSettings.wobble * psScale) : 0;
            const effBlur = curSettings.blur > 0 ? Math.round(curSettings.blur * psScale) : 0;
            const isErase = curSettings.eraserMode || curTool === 'eraser';
            const useNoisePs =
              curSettings.pureNoise && !curSettings.proMode && !(curSettings.washMode && !isErase) && !curSettings.smudgeMode && !curSettings.oilSmudge;
            const useHatchPs =
              !useNoisePs &&
              curSettings.hatchingCharcoal &&
              !curSettings.proMode &&
              !(curSettings.washMode && !isErase) &&
              !curSettings.smudgeMode &&
              !curSettings.oilSmudge;
            const useMixerPs =
              !isErase &&
              !useNoisePs &&
              !useHatchPs &&
              !curSettings.proMode &&
              !curSettings.washMode &&
              !curSettings.smudgeMode &&
              !curSettings.oilSmudge &&
              curTool !== 'smudgeLasso' &&
              curSettings.mixerLasso;
            const fadePct =
              !isErase && (useNoisePs || useHatchPs || useMixerPs || (curTool !== 'rectMarquee' && curTool !== 'ellipseMarquee'))
                ? clamp((curSettings.lassoEdgeFade ?? 0) / 100, 0, 1)
                : 0;
            const effFadeDist =
              fadePct > 0.005
                ? clamp(Math.round((curSettings.lassoEdgeFadeDist ?? 80) * psScale), 5, 220)
                : 0;
            const effJitterPad =
              (curSettings.edgeJitter ?? 0) > 0
                ? Math.ceil((clamp(curSettings.edgeJitter, 0, 100) / 100) * 52 * psScale + 6)
                : 0;

            const bandW = clamp((refDocW * curSettings.brush) / 100, 10, Math.max(10, Math.min(bw, bh)));
            const bristleW = clamp(bandW / 11, 2, Math.max(14, 14 * psScale * 0.7));

            const P = useNoisePs
              ? Math.min(
                  340,
                  Math.ceil(
                    6 * psScale +
                      effWobble * 1.1 +
                      effBlur * 0.85 +
                      effSmooth +
                      effFadeDist * 0.9 +
                      effJitterPad
                  )
                )
              : useMixerPs
              ? Math.min(
                  360,
                  Math.ceil(
                    clamp(curSettings.mixerSpread ?? 58, 0, 100) * 0.72 * psScale +
                      24 * psScale +
                      effWobble * 1.1 +
                      effBlur * 0.85 +
                      effSmooth +
                      effFadeDist * 0.9 +
                      effJitterPad
                  )
                )
              : useHatchPs
              ? Math.min(
                  360,
                  Math.ceil(
                    clamp(curSettings.hatchExtend ?? 52, 0, 100) * 0.8 * psScale +
                      8 * psScale +
                      effWobble * 1.2 +
                      effBlur * 0.85 +
                      effSmooth +
                      effFadeDist * 0.9 +
                      effJitterPad
                  )
                )
              : Math.min(
                  380,
                  Math.ceil(
                    Math.max(bandW * 0.56 * Math.max(curSettings.edge / 100, 0.35), 14) +
                      18 +
                      effWobble * 1.8 +
                      effBlur * 1.15 +
                      effSmooth +
                      effFadeDist * 0.9 +
                      effJitterPad
                  )
                );

            const rx0 = Math.max(0, sx + minX - P);
            const ry0 = Math.max(0, sy + minY - P);
            const rx1 = Math.min(refDocW, sx + maxX + 1 + P);
            const ry1 = Math.min(refDocH, sy + maxY + 1 + P);
            const W = Math.max(1, rx1 - rx0);
            const H = Math.max(1, ry1 - ry0);
            const N = W * H;

            // Expand tight selection bitmap into padded render buffer in memory (zero IPC bloat)
            const mask = new Uint8Array(N);
            const dxBase = sx - rx0;
            const dyBase = sy - ry0;
            for (let y = minY; y <= maxY; y++) {
              const dy = dyBase + y;
              if (dy < 0 || dy >= H) continue;
              const srcRow = y * sw;
              const dstRow = dy * W;
              for (let x = minX; x <= maxX; x++) {
                if (rawMaskBytes[srcRow + x] >= 96) {
                  const dx = dxBase + x;
                  if (dx >= 0 && dx < W) mask[dstRow + dx] = 1;
                }
              }
            }

            const psFade =
              effFadeDist >= 1.5 && fadePct > 0.005
                ? buildPsLassoEdgeFade(mask, W, H, effFadeDist, fadePct)
                : null;

            // Align optional source layer RGBA (sent for Smudge or Wash) into (rx0, ry0, W, H)
            let srcRgba: Uint8ClampedArray | null = null;
            const srcW = msg.srcWidth && msg.srcWidth > 0 ? Math.round(msg.srcWidth) : sw;
            const srcH = msg.srcHeight && msg.srcHeight > 0 ? Math.round(msg.srcHeight) : sh;
            const srcOx = typeof msg.srcOx === 'number' ? Math.round(msg.srcOx) : sx;
            const srcOy = typeof msg.srcOy === 'number' ? Math.round(msg.srcOy) : sy;

            let rawSrcBytes: Uint8Array | null = null;
            const expectedSrcBytes = srcW * srcH * 4;
            if (srcRleTransfer && srcRleTransfer.length > 0) {
              rawSrcBytes = decodeRgbaRle(srcRleTransfer, expectedSrcBytes);
            } else if (msg.srcRleBase64) {
              rawSrcBytes = decodeRgbaRle(decodeBase64ToBytes(msg.srcRleBase64), expectedSrcBytes);
            } else if (srcTransfer && srcTransfer.length >= expectedSrcBytes) {
              rawSrcBytes = srcTransfer;
            } else if (msg.srcBase64) {
              rawSrcBytes = decodeBase64ToBytes(msg.srcBase64, expectedSrcBytes);
            }

            if (rawSrcBytes) {
              srcRgba = new Uint8ClampedArray(N * 4);
              if (srcOx === rx0 && srcOy === ry0 && srcW === W && srcH === H) {
                srcRgba.set(rawSrcBytes.subarray(0, N * 4));
              } else {
                for (let y = 0; y < srcH; y++) {
                  const dy = srcOy + y - ry0;
                  if (dy < 0 || dy >= H) continue;
                  const sStart = Math.max(0, rx0 - srcOx);
                  const sEnd = Math.min(srcW, rx0 + W - srcOx);
                  if (sEnd <= sStart) continue;
                  const dstX = srcOx + sStart - rx0;
                  srcRgba.set(
                    rawSrcBytes.subarray((y * srcW + sStart) * 4, (y * srcW + sEnd) * 4),
                    (dy * W + dstX) * 4
                  );
                }
              }
            }

            const useOilWet = isErase || curSettings.canvasWetLook
              ? false
              : curSettings.oilWetLook || curTool === 'oilBrush';
            const isSmudge =
              !isErase &&
              (curTool === 'smudgeLasso' || curSettings.smudgeMode || curSettings.oilSmudge || useMixerPs);

            if (isSmudge) {
              let hasPaint = false;
              if (srcRgba) {
                for (let i = 3; i < srcRgba.length; i += 4) {
                  if (srcRgba[i] > 0) {
                    hasPaint = true;
                    break;
                  }
                }
              }
              if (!srcRgba || !hasPaint) {
                postSelectionNoopToPhotoshopHost(
                  useMixerPs ? 'Select a painted PS layer to mix' : 'Select a painted PS layer to smudge'
                );
                return;
              }

              const res = await runGouacheRender({
                kind: 'smudge',
                smoothRadius: effSmooth,
                mask,
                alphaMask: null,
                dryMask: null,
                edgeFadeAlpha: psFade?.edgeFadeAlpha ?? null,
                edgeFadeMix: psFade?.edgeFadeMix ?? null,
                srcRgba,
                W,
                H,
                ox: rx0,
                oy: ry0,
                fg: curFg,
                bandW,
                bristleW,
                edge: curSettings.edge / 100,
                dry: curSettings.dry / 100,
                dryScale: curSettings.dryScale,
                cv: curSettings.colour / 100,
                wc: curSettings.warmcool / 100,
                blur: effBlur,
                edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                edgeJitter: curSettings.edgeJitter / 100,
                edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                wobble: effWobble,
                spacing: curSettings.spacing / 100,
                curve: curSettings.curve / 100,
                opacity: curSettings.opacity / 100,
                angleDeg: curSettings.angle,
                autoAngle: curSettings.auto,
                oilWet: useOilWet,
                globalCanvasWet: curSettings.canvasWetLook,
                wetSmudge: curSettings.wetSmudge,
                oilSmudge: !useMixerPs && curSettings.oilSmudge,
                oilMix: !useMixerPs && curSettings.oilSmudge && curSettings.oilMix,
                wetLightAngle: curSettings.wetLightAngle,
                wetLightIntensity: curSettings.wetLightIntensity / 100,
                bristleVar: isErase ? 0 : curSettings.oilBristleColorVar / 100,
                strokeVar: isErase ? 0 : curSettings.oilStrokeColorVar / 100,
                oilBristleStyle: curSettings.oilBristleStyle,
                oilMixPressureSize: curSettings.pressureSize,
                oilMixPressureOpacity: curSettings.pressureOpacity,
                oilMixPressureDry: curSettings.pressureDry,
                oilMixPressureSizeCurve: curSettings.pressureSizeCurve,
                noiseScale: psScale,
                smudgePickup: curSettings.smudgePickup / 100,
                smudgeMix: curSettings.smudgeMix / 100,
                smudgeRadius: curSettings.smudgeRadius / 100,
                smudgeCarry: curSettings.smudgeCarry / 100,
                smudgeDilution: curSettings.smudgeDilution,
                mixerLasso: useMixerPs,
                mixerSpread: curSettings.mixerSpread,
                mixerSize: curSettings.mixerSize,
                mixerBalance: curSettings.mixerBalance,
                mixerInvert: curSettings.mixerInvert,
                canvasTextureScale: canvasTextureScaleRef.current,
                canvasTextureEnabled: canvasTextureEnabledRef.current,
                wetPaper: wetPaperRef.current,
              });

              setLastAutoDeg(res.deg);
              const sMask = res.smudgeMask;
              const sRgba = res.rgba;

              const curTapeMask = tapeMaskRef.current;
              const curStudioDoc = docSizeRef.current;
              let cMinX = W;
              let cMinY = H;
              let cMaxX = -1;
              let cMaxY = -1;
              if (sMask || curTapeMask) {
                for (let y = 0; y < H; y++) {
                  const row = y * W;
                  const gy = res.oy + y;
                  for (let x = 0; x < W; x++) {
                    const baseM = sMask ? sMask[row + x] : 1;
                    if (baseM <= 0.002) continue;
                    const tByte = curTapeMask
                      ? sampleTapeBlockByte(res.ox + x, gy, refDocW, refDocH, curTapeMask, curStudioDoc.w, curStudioDoc.h)
                      : 0;
                    if (baseM * ((255 - tByte) / 255) > 0.002) {
                      if (x < cMinX) cMinX = x;
                      if (x > cMaxX) cMaxX = x;
                      if (y < cMinY) cMinY = y;
                      if (y > cMaxY) cMaxY = y;
                    }
                  }
                }
              } else {
                cMinX = 0;
                cMinY = 0;
                cMaxX = W - 1;
                cMaxY = H - 1;
              }

              if (cMaxX < cMinX || cMaxY < cMinY) {
                postSelectionNoopToPhotoshopHost(
                  curTapeMask ? 'Blocked by masking tape' : 'No paint inside smudge area'
                );
                return;
              }

              const cw = cMaxX - cMinX + 1;
              const ch = cMaxY - cMinY + 1;
              const cropped = new Uint8ClampedArray(cw * ch * 4);

              for (let y = 0; y < ch; y++) {
                const syRow = (cMinY + y) * W;
                const gy = res.oy + cMinY + y;
                for (let x = 0; x < cw; x++) {
                  const i = syRow + (cMinX + x);
                  const o4 = i * 4;
                  const do4 = (y * cw + x) * 4;
                  let m = sMask ? sMask[i] : 1;
                  if (curTapeMask && m > 0.002) {
                    const tByte = sampleTapeBlockByte(
                      res.ox + cMinX + x,
                      gy,
                      refDocW,
                      refDocH,
                      curTapeMask,
                      curStudioDoc.w,
                      curStudioDoc.h
                    );
                    if (tByte > 0) m *= (255 - tByte) / 255;
                  }
                  if (m <= 0.002) {
                    cropped[do4] = srcRgba[o4];
                    cropped[do4 + 1] = srcRgba[o4 + 1];
                    cropped[do4 + 2] = srcRgba[o4 + 2];
                    cropped[do4 + 3] = srcRgba[o4 + 3];
                  } else {
                    const dA = srcRgba[o4 + 3] / 255;
                    const sA = sRgba[o4 + 3] / 255;
                    const outA = dA + (sA - dA) * m;
                    if (outA <= 0.002) {
                      cropped[do4] = 0;
                      cropped[do4 + 1] = 0;
                      cropped[do4 + 2] = 0;
                      cropped[do4 + 3] = 0;
                    } else {
                      const dPreR = srcRgba[o4] * dA;
                      const dPreG = srcRgba[o4 + 1] * dA;
                      const dPreB = srcRgba[o4 + 2] * dA;
                      const sPreR = sRgba[o4] * sA;
                      const sPreG = sRgba[o4 + 1] * sA;
                      const sPreB = sRgba[o4 + 2] * sA;
                      cropped[do4] = clamp(Math.round((dPreR + (sPreR - dPreR) * m) / outA), 0, 255);
                      cropped[do4 + 1] = clamp(Math.round((dPreG + (sPreG - dPreG) * m) / outA), 0, 255);
                      cropped[do4 + 2] = clamp(Math.round((dPreB + (sPreB - dPreB) * m) / outA), 0, 255);
                      cropped[do4 + 3] = clamp(Math.round(outA * 255), 0, 255);
                    }
                  }
                }
              }

              postRgbaChunksToPhotoshopHost(
                cropped,
                cw,
                ch,
                useMixerPs
                  ? 'Mix Noise'
                  : curSettings.oilSmudge
                  ? 'Oil Smudge'
                  : curSettings.wetSmudge
                  ? 'Wet Smudge'
                  : 'Gouache Smudge',
                'ps-selection-smudge',
                { ox: res.ox + cMinX, oy: res.oy + cMinY }
              );
              return;
            }

            const useProBrush = !isErase && curSettings.proBrush && !curSettings.proMode && !curSettings.pureNoise && !curSettings.hatchingCharcoal;
            const useOilPro = !isErase && !useProBrush && curSettings.oilPro && !curSettings.proMode && !curSettings.pureNoise && !curSettings.hatchingCharcoal;
            const useGouachePro = !isErase && !useProBrush && !useOilPro && curSettings.gouachePro && !curSettings.proMode && !curSettings.pureNoise && !curSettings.hatchingCharcoal;
            const useWash = !isErase && !useProBrush && !useOilPro && !useGouachePro && (curTool === 'washBrush' || curSettings.washMode) && !curSettings.proMode;
            const usePureNoise = !useProBrush && !useOilPro && !useGouachePro && !useWash && curSettings.pureNoise && !curSettings.proMode;
            const useHatchCharcoal = !useProBrush && !useOilPro && !useGouachePro && !useWash && !usePureNoise && curSettings.hatchingCharcoal && !curSettings.proMode;

            const res = await runGouacheRender(
              useProBrush
                ? {
                    kind: 'proBrush',
                    smoothRadius: effSmooth,
                    mask,
                    alphaMask: null,
                    dryMask: null,
                    edgeFadeAlpha: psFade?.edgeFadeAlpha ?? null,
                    srcRgba,
                    W,
                    H,
                    ox: rx0,
                    oy: ry0,
                    fg: curFg,
                    dirtyColors: dirtyBrushColorsRef.current,
                    bandW,
                    bristleW,
                    edge: curSettings.edge / 100,
                    dry: curSettings.dry / 100,
                    dryScale: curSettings.dryScale,
                    cv: curSettings.colour / 100,
                    wc: curSettings.warmcool / 100,
                    blur: effBlur,
                    edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                    edgeJitter: curSettings.edgeJitter / 100,
                    edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                    wobble: effWobble,
                    spacing: curSettings.spacing / 100,
                    curve: curSettings.curve / 100,
                    opacity: curSettings.opacity / 100,
                    angleDeg: curSettings.angle,
                    autoAngle: curSettings.auto,
                    accumulateReal: curSettings.accumulateReal,
                    canvasTextureScale: canvasTextureScaleRef.current,
                    canvasTextureEnabled: canvasTextureEnabledRef.current,
                    wetPaper: wetPaperRef.current,
                    bristleVar: curSettings.oilBristleColorVar / 100,
                    strokeVar: curSettings.oilStrokeColorVar / 100,
                    proBrushTip: curSettings.proBrushTip,
                    proBrushTipAngle: curSettings.proBrushTipAngle,
                    proBrushBarrelRoll: curSettings.proBrushBarrelRoll,
                    proBrushTiltFollow: curSettings.proBrushTiltFollow,
                    proBrushSeparation: curSettings.proBrushSeparation / 100,
                    proBrushChalk: curSettings.proBrushChalk / 100,
                    proBrushFlow: curSettings.proBrushFlow / 100,
                    proBrushMix: curSettings.proBrushMix / 100,
                  }
                : useOilPro
                ? {
                    kind: 'oilPro',
                    smoothRadius: effSmooth,
                    mask,
                    alphaMask: null,
                    dryMask: null,
                    edgeFadeAlpha: psFade?.edgeFadeAlpha ?? null,
                    srcRgba,
                    W,
                    H,
                    ox: rx0,
                    oy: ry0,
                    fg: curFg,
                    dirtyColors: dirtyBrushColorsRef.current,
                    bandW,
                    bristleW,
                    edge: curSettings.edge / 100,
                    dry: curSettings.dry / 100,
                    dryScale: curSettings.dryScale,
                    cv: curSettings.colour / 100,
                    wc: curSettings.warmcool / 100,
                    blur: effBlur,
                    edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                    edgeJitter: curSettings.edgeJitter / 100,
                    edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                    wobble: effWobble,
                    spacing: curSettings.spacing / 100,
                    curve: curSettings.curve / 100,
                    opacity: curSettings.opacity / 100,
                    angleDeg: curSettings.angle,
                    autoAngle: curSettings.auto,
                    accumulateReal: curSettings.accumulateReal,
                    canvasTextureScale: canvasTextureScaleRef.current,
                    canvasTextureEnabled: canvasTextureEnabledRef.current,
                    wetPaper: wetPaperRef.current,
                    oilWet: curSettings.canvasWetLook ? false : curSettings.oilWetLook,
                    globalCanvasWet: curSettings.canvasWetLook,
                    wetLightAngle: curSettings.wetLightAngle,
                    wetLightIntensity: curSettings.wetLightIntensity / 100,
                    oilProStyle: curSettings.oilProStyle,
                    oilProSplay: curSettings.oilProSplay / 100,
                    oilProBody: curSettings.oilProBody / 100,
                    oilProMix: curSettings.oilProMix / 100,
                    oilProLoad: curSettings.oilProLoad / 100,
                    bristleVar: curSettings.oilBristleColorVar / 100,
                    strokeVar: curSettings.oilStrokeColorVar / 100,
                  }
                : useGouachePro
                ? {
                    kind: 'gouachePro',
                    smoothRadius: effSmooth,
                    mask,
                    alphaMask: null,
                    dryMask: null,
                    edgeFadeAlpha: psFade?.edgeFadeAlpha ?? null,
                    edgeFadeMix: psFade?.edgeFadeMix ?? null,
                    srcRgba,
                    W,
                    H,
                    ox: rx0,
                    oy: ry0,
                    fg: curFg,
                    dirtyColors: dirtyBrushColorsRef.current,
                    bandW,
                    bristleW,
                    edge: curSettings.edge / 100,
                    dry: curSettings.dry / 100,
                    dryScale: curSettings.dryScale,
                    cv: curSettings.colour / 100,
                    wc: curSettings.warmcool / 100,
                    blur: effBlur,
                    edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                    edgeJitter: curSettings.edgeJitter / 100,
                    edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                    wobble: effWobble,
                    spacing: curSettings.spacing / 100,
                    curve: curSettings.curve / 100,
                    opacity: curSettings.opacity / 100,
                    angleDeg: curSettings.angle,
                    autoAngle: curSettings.auto,
                    accumulateReal: curSettings.accumulateReal,
                    canvasTextureScale: canvasTextureScaleRef.current,
                    canvasTextureEnabled: canvasTextureEnabledRef.current,
                    wetPaper: wetPaperRef.current,
                    gouacheProStyle: curSettings.gouacheProStyle,
                    gouacheProFlow: curSettings.gouacheProFlow / 100,
                    gouacheProReactivate: curSettings.gouacheProReactivate / 100,
                    gouacheProChalk: curSettings.gouacheProChalk / 100,
                    gouacheProTooth: curSettings.gouacheProTooth / 100,
                    heavyStrokeAlpha: curSettings.heavyStrokeAlpha,
                    bristleVar: curSettings.oilBristleColorVar / 100,
                    strokeVar: curSettings.oilStrokeColorVar / 100,
                  }
                : useWash
                ? {
                    kind: 'washBrush',
                    smoothRadius: effSmooth,
                    mask,
                    alphaMask: null,
                    dryMask: null,
                    edgeFadeAlpha: psFade?.edgeFadeAlpha ?? null,
                    edgeFadeMix: psFade?.edgeFadeMix ?? null,
                    srcRgba,
                    W,
                    H,
                    ox: rx0,
                    oy: ry0,
                    fg: curFg,
                    bandW,
                    bristleW,
                    edge: curSettings.edge / 100,
                    dry: curSettings.dry / 100,
                    dryScale: curSettings.dryScale,
                    cv: curSettings.colour / 100,
                    wc: curSettings.warmcool / 100,
                    blur: effBlur,
                    edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                    edgeJitter: curSettings.edgeJitter / 100,
                    edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                    wobble: effWobble,
                    spacing: curSettings.spacing / 100,
                    curve: curSettings.curve / 100,
                    opacity: curSettings.opacity / 100,
                    angleDeg: curSettings.angle,
                    autoAngle: curSettings.auto,
                    oilWet: useOilWet,
                    globalCanvasWet: curSettings.canvasWetLook,
                    wetLightAngle: curSettings.wetLightAngle,
                    wetLightIntensity: curSettings.wetLightIntensity / 100,
                    bristleVar: curSettings.oilBristleColorVar / 100,
                    strokeVar: curSettings.oilStrokeColorVar / 100,
                    oilBristleStyle: curSettings.oilBristleStyle,
                    accumulateReal: curSettings.accumulateReal,
                    washDilution: curSettings.washDilution / 100,
                    washConcentration: curSettings.washConcentration / 100,
                    washPooling: curSettings.washPooling / 100,
                    washAbsorption: curSettings.washAbsorption / 100,
                    canvasTextureScale: canvasTextureScaleRef.current,
                    canvasTextureEnabled: canvasTextureEnabledRef.current,
                    wetPaper: wetPaperRef.current,
                  }
                : {
                    kind: 'selection',
                    smoothRadius: effSmooth,
                    mask,
                    alphaMask: null,
                    dryMask: null,
                    edgeFadeAlpha: psFade?.edgeFadeAlpha ?? null,
                    edgeFadeMix: psFade?.edgeFadeMix ?? null,
                    W,
                    H,
                    ox: rx0,
                    oy: ry0,
                    fg: curFg,
                    dirtyColors: isErase ? null : dirtyBrushColorsRef.current,
                    bandW,
                    bristleW,
                    edge: isErase ? Math.min(0.4, curSettings.edge / 100) : curSettings.edge / 100,
                    organicDryEdge: curSettings.organicDryEdge,
                    dry: isErase && !usePureNoise && !useHatchCharcoal ? 0 : curSettings.dry / 100,
                    dryScale: curSettings.dryScale,
                    cv: isErase ? 0 : curSettings.colour / 100,
                    wc: isErase ? 0 : curSettings.warmcool / 100,
                    blur: effBlur,
                    edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                    edgeJitter: curSettings.edgeJitter / 100,
                    edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                    wobble: effWobble,
                    spacing: curSettings.spacing / 100,
                    curve: curSettings.curve / 100,
                    opacity: curSettings.opacity / 100,
                    angleDeg: curSettings.angle,
                    autoAngle: curSettings.auto,
                    oilWet: useOilWet,
                    wetLightAngle: curSettings.wetLightAngle,
                    wetLightIntensity: isErase ? 1 : curSettings.wetLightIntensity / 100,
                    bristleVar: isErase ? 0 : curSettings.oilBristleColorVar / 100,
                    strokeVar: isErase ? 0 : curSettings.oilStrokeColorVar / 100,
                    proMode: isErase ? false : curSettings.proMode,
                    pureNoise: usePureNoise,
                    pureNoisePreset: curSettings.pureNoisePreset,
                    pureNoiseSize: curSettings.pureNoiseSize,
                    pureNoiseSpread: curSettings.pureNoiseSpread,
                    pureNoiseDensity: curSettings.pureNoiseDensity,
                    pureNoiseInward: curSettings.pureNoiseInward,
                    noiseScale: psScale,
                    hatchingCharcoal: useHatchCharcoal,
                    hatchDensity: curSettings.hatchDensity,
                    hatchWeight: curSettings.hatchWeight,
                    hatchExtend: curSettings.hatchExtend,
                    hatchCross: curSettings.hatchCross,
                    hatchCurve: curSettings.hatchCurve,
                    hatchSpacing: curSettings.hatchSpacing,
                    canvasTextureScale: canvasTextureScaleRef.current,
                    canvasTextureEnabled: canvasTextureEnabledRef.current,
                    wetPaper: wetPaperRef.current,
                  }
            );

            setLastAutoDeg(res.deg);

            const curTapeMask = tapeMaskRef.current;
            const curStudioDoc = docSizeRef.current;
            const outRgba = res.rgba;
            if (curTapeMask) {
              for (let y = 0; y < res.H; y++) {
                const gy = res.oy + y;
                const row4 = y * res.W * 4;
                for (let x = 0; x < res.W; x++) {
                  const aIdx = row4 + x * 4 + 3;
                  if (outRgba[aIdx] === 0) continue;
                  const tByte = sampleTapeBlockByte(
                    res.ox + x,
                    gy,
                    refDocW,
                    refDocH,
                    curTapeMask,
                    curStudioDoc.w,
                    curStudioDoc.h
                  );
                  if (tByte > 0) {
                    outRgba[aIdx] = Math.round((outRgba[aIdx] * (255 - tByte)) / 255);
                  }
                }
              }
            }

            // Crop outgoing fill to tight non-zero alpha bounds so IPC + PS putPixels stays fast
            let fMinX = res.W;
            let fMinY = res.H;
            let fMaxX = -1;
            let fMaxY = -1;
            for (let y = 0; y < res.H; y++) {
              const row4 = y * res.W * 4;
              for (let x = 0; x < res.W; x++) {
                if (outRgba[row4 + x * 4 + 3] > 0) {
                  if (x < fMinX) fMinX = x;
                  if (x > fMaxX) fMaxX = x;
                  if (y < fMinY) fMinY = y;
                  if (y > fMaxY) fMaxY = y;
                }
              }
            }

            if (fMaxX < fMinX || fMaxY < fMinY) {
              postSelectionNoopToPhotoshopHost(curTapeMask ? 'Blocked by masking tape' : 'Empty paint fill');
              return;
            }

            const cw = fMaxX - fMinX + 1;
            const ch = fMaxY - fMinY + 1;
            let sendBuf: Uint8ClampedArray;
            if (fMinX === 0 && fMinY === 0 && cw === res.W && ch === res.H) {
              sendBuf = outRgba;
            } else {
              sendBuf = new Uint8ClampedArray(cw * ch * 4);
              for (let y = 0; y < ch; y++) {
                const srcRow = ((fMinY + y) * res.W + fMinX) * 4;
                sendBuf.set(outRgba.subarray(srcRow, srcRow + cw * 4), y * cw * 4);
              }
            }

            postRgbaChunksToPhotoshopHost(
              sendBuf,
              cw,
              ch,
              isErase
                ? usePureNoise
                  ? 'Noise Eraser'
                  : useHatchCharcoal
                  ? 'Hatch Eraser'
                  : 'Gouache Eraser'
                : useWash
                ? 'Wash Lasso'
                : usePureNoise
                ? 'Pure Noise'
                : useHatchCharcoal
                ? 'Hatch Charcoal'
                : 'Gouache Lasso',
              isErase ? 'ps-selection-erase' : 'ps-selection-fill',
              { ox: res.ox + fMinX, oy: res.oy + fMinY }
            );
          } catch (err) {
            console.error('PS selection render failed:', err);
            postSelectionNoopToPhotoshopHost('Render failed');
          }
        });
      }

      if (msg.type === 'render-ps-brush') {
        const sw = Math.max(1, Math.round(msg.width));
        const sh = Math.max(1, Math.round(msg.height));
        const sx = Math.round(msg.ox || 0);
        const sy = Math.round(msg.oy || 0);
        const curSettings = settingsRef.current;
        const rawCurTool = toolRef.current;
        const penTarget = penBrushTargetRef.current;
        const curTool =
          rawCurTool === 'penTool' &&
          (penTarget === 'brushTool' || penTarget === 'oilBrush' || penTarget === 'fanBrush' || penTarget === 'washBrush' || penTarget === 'watercolorBrush')
            ? penTarget
            : rawCurTool;
        const curFg: [number, number, number] = msg.fgRgb
          ? [
              clamp(Math.round(msg.fgRgb[0]), 0, 255),
              clamp(Math.round(msg.fgRgb[1]), 0, 255),
              clamp(Math.round(msg.fgRgb[2]), 0, 255),
            ]
          : fgColorRef.current;

        const consumeBin = (tid?: string): Uint8Array | null => {
          if (!tid) return null;
          const tr = psInboundBinsRef.current.get(tid);
          psInboundBinsRef.current.delete(tid);
          if (!tr) return null;
          const out = new Uint8Array(tr.totalBytes);
          let off = 0;
          for (let i = 0; i < tr.chunks.length; i++) {
            const c = tr.chunks[i];
            if (!c) continue;
            const len = Math.min(c.length, out.length - off);
            if (len > 0) {
              out.set(c.subarray(0, len), off);
              off += len;
            }
          }
          return out;
        };

        const maskTransfer = consumeBin(msg.maskTransferId);
        const maskRleTransfer = consumeBin(msg.maskRleTransferId);
        const srcTransfer = consumeBin(msg.srcTransferId);
        const srcRleTransfer = consumeBin(msg.srcRleTransferId);

        void enqueueRenderTask(async () => {
          try {
            const maskLen = sw * sh;
            let rawMaskBytes: Uint8Array | null = null;
            if (maskRleTransfer && maskRleTransfer.length > 0) {
              rawMaskBytes = decodePackBits(maskRleTransfer, maskLen);
            } else if (msg.maskRleBase64) {
              rawMaskBytes = decodePackBits(decodeBase64ToBytes(msg.maskRleBase64), maskLen);
            } else if (maskTransfer && maskTransfer.length >= maskLen) {
              rawMaskBytes = maskTransfer;
            } else if (msg.maskBase64) {
              rawMaskBytes = decodeBase64ToBytes(msg.maskBase64, maskLen);
            }
            if (!rawMaskBytes || rawMaskBytes.length < maskLen) {
              postBrushNoopToPhotoshopHost('Empty brush stroke');
              return;
            }

            let minX = sw;
            let minY = sh;
            let maxX = -1;
            let maxY = -1;
            for (let y = 0; y < sh; y++) {
              const row = y * sw;
              for (let x = 0; x < sw; x++) {
                if (rawMaskBytes[row + x] >= 8) {
                  if (x < minX) minX = x;
                  if (x > maxX) maxX = x;
                  if (y < minY) minY = y;
                  if (y > maxY) maxY = y;
                }
              }
            }
            if (maxX < minX || maxY < minY) {
              postBrushNoopToPhotoshopHost('No brush pixels changed');
              return;
            }

            const refDocW = msg.docWidth && msg.docWidth > 0 ? msg.docWidth : docSizeRef.current.w;
            const refDocH =
              msg.docHeight && msg.docHeight > 0
                ? msg.docHeight
                : Math.max(docSizeRef.current.h, sy + sh);

            const psScale = refDocW > 1500 ? clamp(refDocW / 1300, 1, 2.5) : 1;
            const effSmooth = curSettings.smooth > 0 ? Math.round(curSettings.smooth * psScale) : 0;
            const effWobble = curSettings.wobble > 0 ? Math.round(curSettings.wobble * psScale) : 0;
            const effBlur = curSettings.blur > 0 ? Math.round(curSettings.blur * psScale) : 0;
            const fallbackBandW = computeBaseBrushDiameter(refDocW, curSettings.brush);

            const eraseNow = curSettings.eraserMode || curTool === 'eraser' || Boolean(msg.isEraser);
            const useOilWet =
              eraseNow || curSettings.canvasWetLook
                ? false
                : curSettings.oilWetLook || curTool === 'oilBrush';
            const useMixerBrush =
              !eraseNow &&
              !curSettings.proMode &&
              !curSettings.washMode &&
              !curSettings.smudgeMode &&
              !curSettings.oilSmudge &&
              curTool !== 'smudgeLasso' &&
              curTool !== 'oilBrush' &&
              curTool !== 'fanBrush' &&
              curTool !== 'washBrush' &&
              curTool !== 'watercolorBrush' &&
              !curSettings.pureNoise &&
              !curSettings.hatchingCharcoal &&
              curSettings.mixerLasso;
            const isSmudge =
              !eraseNow &&
              (curTool === 'smudgeLasso' || curSettings.smudgeMode || curSettings.oilSmudge || useMixerBrush);
            const useProBrushMode =
              !eraseNow &&
              !isSmudge &&
              curSettings.proBrush &&
              !curSettings.proMode &&
              !curSettings.pureNoise &&
              !curSettings.hatchingCharcoal;
            const useOilProBrush =
              !eraseNow &&
              !isSmudge &&
              !useProBrushMode &&
              curSettings.oilPro &&
              !curSettings.proMode &&
              !curSettings.pureNoise &&
              !curSettings.hatchingCharcoal;
            const useGouacheProBrush =
              !eraseNow &&
              !isSmudge &&
              !useProBrushMode &&
              !useOilProBrush &&
              curSettings.gouachePro &&
              !curSettings.proMode &&
              !curSettings.pureNoise &&
              !curSettings.hatchingCharcoal;
            const useWash =
              !eraseNow && !isSmudge && !useProBrushMode && !useOilProBrush && !useGouacheProBrush && (curTool === 'washBrush' || curSettings.washMode) && !curSettings.proMode;
            const useWatercolor =
              !eraseNow && !isSmudge && !useProBrushMode && !useOilProBrush && !useGouacheProBrush && !useWash && curTool === 'watercolorBrush' && !curSettings.proMode;
            const useOilBrush = !isSmudge && !useProBrushMode && !useOilProBrush && !useGouacheProBrush && !useWash && !useWatercolor && curTool === 'oilBrush';
            const useFanBrush = !isSmudge && !useProBrushMode && !useOilProBrush && !useGouacheProBrush && !useWash && !useWatercolor && curTool === 'fanBrush';
            const usePureNoiseBrush =
              !isSmudge && !useProBrushMode && !useOilProBrush && !useGouacheProBrush && !useWash && !useWatercolor && !useOilBrush && !useFanBrush && curSettings.pureNoise && !curSettings.proMode;
            const useHatchBrush =
              !isSmudge &&
              !useProBrushMode &&
              !useOilProBrush &&
              !useGouacheProBrush &&
              !useWash &&
              !useWatercolor &&
              !useOilBrush &&
              !useFanBrush &&
              !usePureNoiseBrush &&
              curSettings.hatchingCharcoal &&
              !curSettings.proMode;
            const needOilFields = useGouacheProBrush || useOilBrush || useFanBrush || useWash || useWatercolor || isSmudge;
            const fadePct =
              !eraseNow && (usePureNoiseBrush || useHatchBrush || useMixerBrush)
                ? clamp((curSettings.lassoEdgeFade ?? 0) / 100, 0, 1)
                : 0;
            const effFadeDist =
              fadePct > 0.005
                ? clamp(Math.round((curSettings.lassoEdgeFadeDist ?? 80) * psScale), 5, 220)
                : 0;
            const effJitterPad =
              (curSettings.edgeJitter ?? 0) > 0
                ? Math.ceil((clamp(curSettings.edgeJitter, 0, 100) / 100) * 44 * psScale + 4)
                : 0;

            let P: number;
            if (useOilBrush || useFanBrush || useWash || useWatercolor) {
              P = Math.min(110, Math.max(16, Math.ceil(effBlur * 0.9 + effWobble * 1.2 + (useWatercolor && wetPaperRef.current ? 24 : 12) + effJitterPad)));
            } else if (useMixerBrush) {
              P = Math.min(
                280,
                Math.max(
                  20,
                  Math.ceil(
                    clamp(curSettings.mixerSpread ?? 58, 0, 100) * 0.72 * psScale +
                      20 * psScale +
                      effBlur * 0.95 +
                      effWobble * 1.2 +
                      effFadeDist * 0.85 +
                      effJitterPad
                  )
                )
              );
            } else if (isSmudge) {
              P = Math.min(
                150,
                Math.max(16, Math.ceil(effBlur * 0.95 + effWobble * 1.2 + Math.min(fallbackBandW, 64) * 0.35 + 12 + effJitterPad))
              );
            } else if (usePureNoiseBrush) {
              const noisePad = !curSettings.pureNoiseInward
                ? Math.ceil(clamp(curSettings.pureNoiseSpread ?? 48, 0, 100) * 0.42 * psScale + 18 * psScale)
                : Math.ceil(12 * psScale);
              P = Math.min(
                260,
                Math.ceil(noisePad + effWobble * 1.1 + effBlur * 0.85 + effSmooth + effFadeDist * 0.85 + effJitterPad)
              );
            } else if (useHatchBrush) {
              const hatchPad = Math.ceil(clamp(curSettings.hatchExtend ?? 52, 0, 100) * 0.8 * psScale + 8 * psScale);
              P = Math.min(
                280,
                Math.ceil(hatchPad + effWobble * 1.2 + effBlur * 0.85 + effSmooth + effFadeDist * 0.85 + effJitterPad)
              );
            } else {
              const psBrushSpan = clamp(Math.min(maxX - minX + 1, maxY - minY + 1), 10, 240);
              P = Math.min(
                280,
                Math.ceil(
                  Math.max(psBrushSpan * 0.52 * Math.max(curSettings.edge / 100, 0.35), 16) +
                    18 +
                    effWobble * 1.6 +
                    effBlur * 1.1 +
                    effSmooth +
                    effFadeDist * 0.85 +
                    effJitterPad
                )
              );
            }

            const rx0 = Math.max(0, sx + minX - P);
            const ry0 = Math.max(0, sy + minY - P);
            const rx1 = Math.min(refDocW, sx + maxX + 1 + P);
            const ry1 = Math.min(refDocH, sy + maxY + 1 + P);
            const W = Math.max(1, rx1 - rx0);
            const H = Math.max(1, ry1 - ry0);
            const N = W * H;

            const mask = new Uint8Array(N);
            const rawAlpha = new Float32Array(N);
            const dxBase = sx - rx0;
            const dyBase = sy - ry0;
            for (let y = minY; y <= maxY; y++) {
              const dy = dyBase + y;
              if (dy < 0 || dy >= H) continue;
              const srcRow = y * sw;
              const dstRow = dy * W;
              for (let x = minX; x <= maxX; x++) {
                const aByte = rawMaskBytes[srcRow + x];
                if (aByte >= 8) {
                  const dx = dxBase + x;
                  if (dx >= 0 && dx < W) {
                    const idx = dstRow + dx;
                    rawAlpha[idx] = aByte / 255;
                    if (aByte >= 20) mask[idx] = 1;
                  }
                }
              }
            }

            // Ensure mask isn't completely empty if all pixels were soft (24..47)
            let hasMaskPx = false;
            for (let i = 0; i < N; i++) {
              if (mask[i]) {
                hasMaskPx = true;
                break;
              }
            }
            if (!hasMaskPx) {
              for (let i = 0; i < N; i++) {
                if (rawAlpha[i] > 0) mask[i] = 1;
              }
            }

            const fields = buildPhotoshopBrushFields(mask, rawAlpha, W, H, fallbackBandW, needOilFields);
            const bandW = fields.bandW;
            const bristleW = clamp(bandW / 11, 1.8, Math.max(14, 14 * psScale * 0.7));
            const psBrushFade =
              effFadeDist >= 1.5 && fadePct > 0.005
                ? buildPsLassoEdgeFade(mask, W, H, effFadeDist, fadePct)
                : null;

            let srcRgba: Uint8ClampedArray | null = null;
            const srcW = msg.srcWidth && msg.srcWidth > 0 ? Math.round(msg.srcWidth) : sw;
            const srcH = msg.srcHeight && msg.srcHeight > 0 ? Math.round(msg.srcHeight) : sh;
            const srcOx = typeof msg.srcOx === 'number' ? Math.round(msg.srcOx) : sx;
            const srcOy = typeof msg.srcOy === 'number' ? Math.round(msg.srcOy) : sy;

            let rawSrcBytes: Uint8Array | null = null;
            if (!eraseNow) {
              const expectedSrcBytes = srcW * srcH * 4;
              if (srcRleTransfer && srcRleTransfer.length > 0) {
                rawSrcBytes = decodeRgbaRle(srcRleTransfer, expectedSrcBytes);
              } else if (msg.srcRleBase64) {
                rawSrcBytes = decodeRgbaRle(decodeBase64ToBytes(msg.srcRleBase64), expectedSrcBytes);
              } else if (srcTransfer && srcTransfer.length >= expectedSrcBytes) {
                rawSrcBytes = srcTransfer;
              } else if (msg.srcBase64) {
                rawSrcBytes = decodeBase64ToBytes(msg.srcBase64, expectedSrcBytes);
              }
            }

            if (rawSrcBytes) {
              srcRgba = new Uint8ClampedArray(N * 4);
              if (srcOx === rx0 && srcOy === ry0 && srcW === W && srcH === H) {
                srcRgba.set(rawSrcBytes.subarray(0, N * 4));
              } else {
                for (let y = 0; y < srcH; y++) {
                  const dy = srcOy + y - ry0;
                  if (dy < 0 || dy >= H) continue;
                  const sStart = Math.max(0, rx0 - srcOx);
                  const sEnd = Math.min(srcW, rx0 + W - srcOx);
                  if (sEnd <= sStart) continue;
                  const dstX = srcOx + sStart - rx0;
                  srcRgba.set(
                    rawSrcBytes.subarray((y * srcW + sStart) * 4, (y * srcW + sEnd) * 4),
                    (dy * W + dstX) * 4
                  );
                }
              }
            }

            if (isSmudge) {
              let hasPaint = false;
              if (srcRgba) {
                for (let i = 3; i < srcRgba.length; i += 4) {
                  if (srcRgba[i] > 0) {
                    hasPaint = true;
                    break;
                  }
                }
              }
              if (!srcRgba || !hasPaint) {
                postBrushNoopToPhotoshopHost(
                  useMixerBrush ? 'Paint on an existing layer to mix' : 'Paint on an existing layer to smudge'
                );
                return;
              }

              const res = await runGouacheRender({
                kind: 'smudge',
                smoothRadius: effSmooth,
                mask,
                alphaMask: fields.oilAlphaMask,
                edgeFadeAlpha: psBrushFade?.edgeFadeAlpha ?? null,
                edgeFadeMix: psBrushFade?.edgeFadeMix ?? null,
                opMask: fields.opMask,
                dryMask: null,
                flowX: fields.flowX,
                flowY: fields.flowY,
                acrossDist: fields.acrossDist,
                alongProg: fields.alongProg,
                strokeLen: fields.strokeLen,
                srcRgba,
                W,
                H,
                ox: rx0,
                oy: ry0,
                fg: curFg,
                bandW,
                bristleW,
                edge: curSettings.edge / 100,
                dry: curSettings.dry / 100,
                dryScale: curSettings.dryScale,
                cv: curSettings.colour / 100,
                wc: curSettings.warmcool / 100,
                blur: effBlur,
                edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                edgeJitter: curSettings.edgeJitter / 100,
                edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                wobble: effWobble,
                spacing: curSettings.spacing / 100,
                curve: curSettings.curve / 100,
                opacity: curSettings.opacity / 100,
                angleDeg: curSettings.angle,
                autoAngle: curSettings.auto,
                oilWet: useOilWet,
                globalCanvasWet: curSettings.canvasWetLook,
                wetSmudge: curSettings.wetSmudge,
                oilSmudge: !useMixerBrush && curSettings.oilSmudge,
                oilMix: !useMixerBrush && curSettings.oilSmudge && curSettings.oilMix,
                wetLightAngle: curSettings.wetLightAngle,
                wetLightIntensity: curSettings.wetLightIntensity / 100,
                bristleVar: eraseNow ? 0 : curSettings.oilBristleColorVar / 100,
                strokeVar: eraseNow ? 0 : curSettings.oilStrokeColorVar / 100,
                oilBristleStyle: curSettings.oilBristleStyle,
                oilMixPressureSize: curSettings.pressureSize,
                oilMixPressureOpacity: curSettings.pressureOpacity,
                oilMixPressureDry: curSettings.pressureDry,
                oilMixPressureSizeCurve: curSettings.pressureSizeCurve,
                noiseScale: psScale,
                smudgePickup: curSettings.smudgePickup / 100,
                smudgeMix: curSettings.smudgeMix / 100,
                smudgeRadius: curSettings.smudgeRadius / 100,
                smudgeCarry: curSettings.smudgeCarry / 100,
                smudgeDilution: curSettings.smudgeDilution,
                mixerLasso: useMixerBrush,
                mixerSpread: curSettings.mixerSpread,
                mixerSize: curSettings.mixerSize,
                mixerBalance: curSettings.mixerBalance,
                mixerInvert: curSettings.mixerInvert,
                canvasTextureScale: canvasTextureScaleRef.current,
                canvasTextureEnabled: canvasTextureEnabledRef.current,
                wetPaper: wetPaperRef.current,
              });

              setLastAutoDeg(res.deg);
              const sMask = res.smudgeMask;
              const sRgba = res.rgba;

              const curTapeMask = tapeMaskRef.current;
              const curStudioDoc = docSizeRef.current;
              let cMinX = W;
              let cMinY = H;
              let cMaxX = -1;
              let cMaxY = -1;
              if (sMask || curTapeMask) {
                for (let y = 0; y < H; y++) {
                  const row = y * W;
                  const gy = res.oy + y;
                  for (let x = 0; x < W; x++) {
                    const baseM = sMask ? sMask[row + x] : 1;
                    if (baseM <= 0.002) continue;
                    const tByte = curTapeMask
                      ? sampleTapeBlockByte(res.ox + x, gy, refDocW, refDocH, curTapeMask, curStudioDoc.w, curStudioDoc.h)
                      : 0;
                    if (baseM * ((255 - tByte) / 255) > 0.002) {
                      if (x < cMinX) cMinX = x;
                      if (x > cMaxX) cMaxX = x;
                      if (y < cMinY) cMinY = y;
                      if (y > cMaxY) cMaxY = y;
                    }
                  }
                }
              } else {
                cMinX = 0;
                cMinY = 0;
                cMaxX = W - 1;
                cMaxY = H - 1;
              }

              if (cMaxX < cMinX || cMaxY < cMinY) {
                postBrushNoopToPhotoshopHost(
                  curTapeMask ? 'Blocked by masking tape' : 'No paint inside smudge stroke'
                );
                return;
              }

              const cw = cMaxX - cMinX + 1;
              const ch = cMaxY - cMinY + 1;
              const cropped = new Uint8ClampedArray(cw * ch * 4);

              for (let y = 0; y < ch; y++) {
                const syRow = (cMinY + y) * W;
                const gy = res.oy + cMinY + y;
                for (let x = 0; x < cw; x++) {
                  const i = syRow + (cMinX + x);
                  const o4 = i * 4;
                  const do4 = (y * cw + x) * 4;
                  let m = sMask ? sMask[i] : 1;
                  if (curTapeMask && m > 0.002) {
                    const tByte = sampleTapeBlockByte(
                      res.ox + cMinX + x,
                      gy,
                      refDocW,
                      refDocH,
                      curTapeMask,
                      curStudioDoc.w,
                      curStudioDoc.h
                    );
                    if (tByte > 0) m *= (255 - tByte) / 255;
                  }
                  if (m <= 0.002) {
                    cropped[do4] = srcRgba[o4];
                    cropped[do4 + 1] = srcRgba[o4 + 1];
                    cropped[do4 + 2] = srcRgba[o4 + 2];
                    cropped[do4 + 3] = srcRgba[o4 + 3];
                  } else {
                    const dA = srcRgba[o4 + 3] / 255;
                    const sA = sRgba[o4 + 3] / 255;
                    const outA = dA + (sA - dA) * m;
                    if (outA <= 0.002) {
                      cropped[do4] = 0;
                      cropped[do4 + 1] = 0;
                      cropped[do4 + 2] = 0;
                      cropped[do4 + 3] = 0;
                    } else {
                      const dPreR = srcRgba[o4] * dA;
                      const dPreG = srcRgba[o4 + 1] * dA;
                      const dPreB = srcRgba[o4 + 2] * dA;
                      const sPreR = sRgba[o4] * sA;
                      const sPreG = sRgba[o4 + 1] * sA;
                      const sPreB = sRgba[o4 + 2] * sA;
                      cropped[do4] = clamp(Math.round((dPreR + (sPreR - dPreR) * m) / outA), 0, 255);
                      cropped[do4 + 1] = clamp(Math.round((dPreG + (sPreG - dPreG) * m) / outA), 0, 255);
                      cropped[do4 + 2] = clamp(Math.round((dPreB + (sPreB - dPreB) * m) / outA), 0, 255);
                      cropped[do4 + 3] = clamp(Math.round(outA * 255), 0, 255);
                    }
                  }
                }
              }

              postRgbaChunksToPhotoshopHost(
                cropped,
                cw,
                ch,
                useMixerBrush
                  ? 'Mix Noise Brush'
                  : curSettings.oilSmudge
                  ? 'Oil Smudge'
                  : curSettings.wetSmudge
                  ? 'Wet Smudge'
                  : 'Gouache Smudge',
                'ps-brush-smudge',
                { ox: res.ox + cMinX, oy: res.oy + cMinY }
              );
              return;
            }

            const res = await runGouacheRender(
              useProBrushMode
                ? {
                    kind: 'proBrush',
                    smoothRadius: effSmooth,
                    mask,
                    alphaMask: fields.oilAlphaMask,
                    edgeFadeAlpha: psBrushFade?.edgeFadeAlpha ?? null,
                    opMask: fields.opMask,
                    dryMask: null,
                    srcRgba: srcRgba ?? null,
                    W,
                    H,
                    ox: rx0,
                    oy: ry0,
                    fg: curFg,
                    dirtyColors: dirtyBrushColorsRef.current,
                    bandW,
                    bristleW,
                    edge: curSettings.edge / 100,
                    dry: curSettings.dry / 100,
                    dryScale: curSettings.dryScale,
                    cv: curSettings.colour / 100,
                    wc: curSettings.warmcool / 100,
                    blur: effBlur,
                    edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                    edgeJitter: curSettings.edgeJitter / 100,
                    edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                    wobble: effWobble,
                    spacing: curSettings.spacing / 100,
                    curve: curSettings.curve / 100,
                    opacity: curSettings.opacity / 100,
                    angleDeg: curSettings.angle,
                    autoAngle: curSettings.auto,
                    accumulateReal: curSettings.accumulateReal,
                    canvasTextureScale: canvasTextureScaleRef.current,
                    canvasTextureEnabled: canvasTextureEnabledRef.current,
                    wetPaper: wetPaperRef.current,
                    bristleVar: curSettings.oilBristleColorVar / 100,
                    strokeVar: curSettings.oilStrokeColorVar / 100,
                    proBrushTip: curSettings.proBrushTip,
                    proBrushTipAngle: curSettings.proBrushTipAngle,
                    proBrushBarrelRoll: curSettings.proBrushBarrelRoll,
                    proBrushTiltFollow: curSettings.proBrushTiltFollow,
                    proBrushSeparation: curSettings.proBrushSeparation / 100,
                    proBrushChalk: curSettings.proBrushChalk / 100,
                    proBrushFlow: curSettings.proBrushFlow / 100,
                    proBrushMix: curSettings.proBrushMix / 100,
                  }
                : useOilProBrush
                ? {
                    kind: 'oilPro',
                    smoothRadius: effSmooth,
                    mask,
                    alphaMask: fields.oilAlphaMask,
                    edgeFadeAlpha: psBrushFade?.edgeFadeAlpha ?? null,
                    opMask: fields.opMask,
                    dryMask: null,
                    srcRgba: srcRgba ?? null,
                    W,
                    H,
                    ox: rx0,
                    oy: ry0,
                    fg: curFg,
                    dirtyColors: dirtyBrushColorsRef.current,
                    bandW,
                    bristleW,
                    edge: curSettings.edge / 100,
                    dry: curSettings.dry / 100,
                    dryScale: curSettings.dryScale,
                    cv: curSettings.colour / 100,
                    wc: curSettings.warmcool / 100,
                    blur: effBlur,
                    edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                    edgeJitter: curSettings.edgeJitter / 100,
                    edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                    wobble: effWobble,
                    spacing: curSettings.spacing / 100,
                    curve: curSettings.curve / 100,
                    opacity: curSettings.opacity / 100,
                    angleDeg: curSettings.angle,
                    autoAngle: curSettings.auto,
                    accumulateReal: curSettings.accumulateReal,
                    canvasTextureScale: canvasTextureScaleRef.current,
                    canvasTextureEnabled: canvasTextureEnabledRef.current,
                    wetPaper: wetPaperRef.current,
                    oilWet: curSettings.canvasWetLook ? false : curSettings.oilWetLook,
                    globalCanvasWet: curSettings.canvasWetLook,
                    wetLightAngle: curSettings.wetLightAngle,
                    wetLightIntensity: curSettings.wetLightIntensity / 100,
                    oilProStyle: curSettings.oilProStyle,
                    oilProSplay: curSettings.oilProSplay / 100,
                    oilProBody: curSettings.oilProBody / 100,
                    oilProMix: curSettings.oilProMix / 100,
                    oilProLoad: curSettings.oilProLoad / 100,
                    bristleVar: curSettings.oilBristleColorVar / 100,
                    strokeVar: curSettings.oilStrokeColorVar / 100,
                  }
                : useGouacheProBrush
                ? {
                    kind: 'gouachePro',
                    smoothRadius: effSmooth,
                    mask,
                    alphaMask: fields.oilAlphaMask,
                    edgeFadeAlpha: psBrushFade?.edgeFadeAlpha ?? null,
                    edgeFadeMix: psBrushFade?.edgeFadeMix ?? null,
                    opMask: fields.opMask,
                    dryMask: null,
                    flowX: fields.flowX,
                    flowY: fields.flowY,
                    acrossDist: fields.acrossDist,
                    alongProg: fields.alongProg,
                    strokeLen: fields.strokeLen,
                    srcRgba: srcRgba ?? null,
                    W,
                    H,
                    ox: rx0,
                    oy: ry0,
                    fg: curFg,
                    dirtyColors: dirtyBrushColorsRef.current,
                    bandW,
                    bristleW,
                    edge: curSettings.edge / 100,
                    dry: curSettings.dry / 100,
                    dryScale: curSettings.dryScale,
                    cv: curSettings.colour / 100,
                    wc: curSettings.warmcool / 100,
                    blur: effBlur,
                    edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                    edgeJitter: curSettings.edgeJitter / 100,
                    edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                    wobble: effWobble,
                    spacing: curSettings.spacing / 100,
                    curve: curSettings.curve / 100,
                    opacity: curSettings.opacity / 100,
                    angleDeg: curSettings.angle,
                    autoAngle: curSettings.auto,
                    accumulateReal: curSettings.accumulateReal,
                    canvasTextureScale: canvasTextureScaleRef.current,
                    canvasTextureEnabled: canvasTextureEnabledRef.current,
                    wetPaper: wetPaperRef.current,
                    gouacheProStyle: curSettings.gouacheProStyle,
                    gouacheProFlow: curSettings.gouacheProFlow / 100,
                    gouacheProReactivate: curSettings.gouacheProReactivate / 100,
                    gouacheProChalk: curSettings.gouacheProChalk / 100,
                    gouacheProTooth: curSettings.gouacheProTooth / 100,
                    bristleVar: curSettings.oilBristleColorVar / 100,
                    strokeVar: curSettings.oilStrokeColorVar / 100,
                  }
                : useWash || useWatercolor || useOilBrush || useFanBrush
                ? {
                    kind: useWatercolor
                      ? 'watercolorBrush'
                      : useWash
                      ? 'washBrush'
                      : useFanBrush
                      ? 'fanBrush'
                      : 'oilBrush',
                    smoothRadius: effSmooth,
                    mask,
                    alphaMask: fields.oilAlphaMask,
                    dryMask: null,
                    flowX: fields.flowX,
                    flowY: fields.flowY,
                    acrossDist: fields.acrossDist,
                    alongProg: fields.alongProg,
                    strokeLen: fields.strokeLen,
                    srcRgba: srcRgba ?? null,
                    W,
                    H,
                    ox: rx0,
                    oy: ry0,
                    fg: curFg,
                    dirtyColors: !useWash ? dirtyBrushColorsRef.current : null,
                    bandW,
                    bristleW,
                    edge: eraseNow ? Math.min(0.45, curSettings.edge / 100) : curSettings.edge / 100,
                    dry: eraseNow ? 0 : curSettings.dry / 100,
                    dryScale: curSettings.dryScale,
                    cv: eraseNow ? 0 : curSettings.colour / 100,
                    wc: eraseNow ? 0 : curSettings.warmcool / 100,
                    blur: effBlur,
                    edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                    edgeJitter: curSettings.edgeJitter / 100,
                    edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                    wobble: effWobble,
                    spacing: curSettings.spacing / 100,
                    curve: curSettings.curve / 100,
                    opacity: curSettings.opacity / 100,
                    angleDeg: curSettings.angle,
                    autoAngle: curSettings.auto,
                    oilWet: useOilWet,
                    globalCanvasWet: curSettings.canvasWetLook,
                    wetLightAngle: curSettings.wetLightAngle,
                    wetLightIntensity: eraseNow ? 1 : curSettings.wetLightIntensity / 100,
                    bristleVar: eraseNow ? 0 : curSettings.oilBristleColorVar / 100,
                    strokeVar: eraseNow ? 0 : curSettings.oilStrokeColorVar / 100,
                    oilBristleStyle: curSettings.oilBristleStyle,
                    accumulateReal: curSettings.accumulateReal,
                    fanSpread: curSettings.fanSpread / 100,
                    fanSeparation: curSettings.fanSeparation / 100,
                    fanStiffness: curSettings.fanStiffness / 100,
                    fanLoad: curSettings.fanLoad / 100,
                    washDilution: curSettings.washDilution / 100,
                    washConcentration: curSettings.washConcentration / 100,
                    washPooling: curSettings.washPooling / 100,
                    washAbsorption: curSettings.washAbsorption / 100,
                    wcDilution: curSettings.wcDilution / 100,
                    wcPigment: curSettings.wcPigment / 100,
                    wcGranulation: curSettings.wcGranulation / 100,
                    wcBloom: curSettings.wcBloom / 100,
                    wcEdgeDark: curSettings.wcEdgeDark / 100,
                    canvasTextureScale: canvasTextureScaleRef.current,
                    canvasTextureEnabled: canvasTextureEnabledRef.current,
                    wetPaper: wetPaperRef.current,
                  }
                : {
                    kind: 'brush',
                    smoothRadius: effSmooth,
                    mask,
                    alphaMask: null,
                    edgeFadeAlpha: psBrushFade?.edgeFadeAlpha ?? null,
                    edgeFadeMix: psBrushFade?.edgeFadeMix ?? null,
                    opMask: fields.opMask,
                    dryMask: null,
                    flowX: fields.flowX,
                    flowY: fields.flowY,
                    alongProg: fields.alongProg,
                    strokeLen: fields.strokeLen,
                    W,
                    H,
                    ox: rx0,
                    oy: ry0,
                    fg: curFg,
                    dirtyColors: eraseNow ? null : dirtyBrushColorsRef.current,
                    bandW,
                    bristleW,
                    edge: eraseNow ? Math.min(0.45, curSettings.edge / 100) : curSettings.edge / 100,
                    organicDryEdge: curSettings.organicDryEdge,
                    dry: eraseNow && !usePureNoiseBrush && !useHatchBrush ? 0 : curSettings.dry / 100,
                    dryScale: curSettings.dryScale,
                    cv: eraseNow ? 0 : curSettings.colour / 100,
                    wc: eraseNow ? 0 : curSettings.warmcool / 100,
                    blur: effBlur,
                    edgeBlurNoise: curSettings.edgeBlurNoise / 100,
                    edgeJitter: curSettings.edgeJitter / 100,
                    edgeJitterSpacing: curSettings.edgeJitterSpacing / 100,
                    wobble: effWobble,
                    spacing: curSettings.spacing / 100,
                    curve: curSettings.curve / 100,
                    opacity: curSettings.opacity / 100,
                    angleDeg: curSettings.angle,
                    autoAngle: curSettings.auto,
                    oilWet: useOilWet,
                    wetLightAngle: curSettings.wetLightAngle,
                    wetLightIntensity: eraseNow ? 1 : curSettings.wetLightIntensity / 100,
                    bristleVar: eraseNow ? 0 : curSettings.oilBristleColorVar / 100,
                    strokeVar: eraseNow ? 0 : curSettings.oilStrokeColorVar / 100,
                    accumulateReal: curSettings.accumulateReal,
                    pureNoise: usePureNoiseBrush,
                    pureNoisePreset: curSettings.pureNoisePreset,
                    pureNoiseSize: curSettings.pureNoiseSize,
                    pureNoiseSpread: curSettings.pureNoiseSpread,
                    pureNoiseDensity: curSettings.pureNoiseDensity,
                    pureNoiseInward: curSettings.pureNoiseInward,
                    noiseScale: psScale,
                    hatchingCharcoal: useHatchBrush,
                    hatchDensity: curSettings.hatchDensity,
                    hatchWeight: curSettings.hatchWeight,
                    hatchExtend: curSettings.hatchExtend,
                    hatchCross: curSettings.hatchCross,
                    hatchCurve: curSettings.hatchCurve,
                    hatchSpacing: curSettings.hatchSpacing,
                    canvasTextureScale: canvasTextureScaleRef.current,
                    canvasTextureEnabled: canvasTextureEnabledRef.current,
                    wetPaper: wetPaperRef.current,
                  }
            );

            setLastAutoDeg(res.deg);

            const curTapeMask = tapeMaskRef.current;
            const curStudioDoc = docSizeRef.current;
            const outRgba = res.rgba;
            if (curTapeMask) {
              for (let y = 0; y < res.H; y++) {
                const gy = res.oy + y;
                const row4 = y * res.W * 4;
                for (let x = 0; x < res.W; x++) {
                  const aIdx = row4 + x * 4 + 3;
                  if (outRgba[aIdx] === 0) continue;
                  const tByte = sampleTapeBlockByte(
                    res.ox + x,
                    gy,
                    refDocW,
                    refDocH,
                    curTapeMask,
                    curStudioDoc.w,
                    curStudioDoc.h
                  );
                  if (tByte > 0) {
                    outRgba[aIdx] = Math.round((outRgba[aIdx] * (255 - tByte)) / 255);
                  }
                }
              }
            }

            let fMinX = res.W;
            let fMinY = res.H;
            let fMaxX = -1;
            let fMaxY = -1;
            for (let y = 0; y < res.H; y++) {
              const row4 = y * res.W * 4;
              for (let x = 0; x < res.W; x++) {
                if (outRgba[row4 + x * 4 + 3] > 0) {
                  if (x < fMinX) fMinX = x;
                  if (x > fMaxX) fMaxX = x;
                  if (y < fMinY) fMinY = y;
                  if (y > fMaxY) fMaxY = y;
                }
              }
            }

            if (fMaxX < fMinX || fMaxY < fMinY) {
              postBrushNoopToPhotoshopHost(curTapeMask ? 'Blocked by masking tape' : 'Empty brush render');
              return;
            }

            const cw = fMaxX - fMinX + 1;
            const ch = fMaxY - fMinY + 1;
            let sendBuf: Uint8ClampedArray;
            if (fMinX === 0 && fMinY === 0 && cw === res.W && ch === res.H) {
              sendBuf = outRgba;
            } else {
              sendBuf = new Uint8ClampedArray(cw * ch * 4);
              for (let y = 0; y < ch; y++) {
                const srcRow = ((fMinY + y) * res.W + fMinX) * 4;
                sendBuf.set(outRgba.subarray(srcRow, srcRow + cw * 4), y * cw * 4);
              }
            }

            const layerLabel = eraseNow
              ? usePureNoiseBrush
                ? 'Noise Eraser'
                : useHatchBrush
                ? 'Hatch Eraser'
                : 'Gouache Eraser'
              : useWash
              ? 'Wash Brush'
              : usePureNoiseBrush
              ? 'Noise Brush'
              : useHatchBrush
              ? 'Hatch Brush'
              : useOilBrush
              ? 'Oil Brush'
              : useFanBrush
              ? 'Fan Brush'
              : 'Gouache Brush';
            postRgbaChunksToPhotoshopHost(
              sendBuf,
              cw,
              ch,
              layerLabel,
              eraseNow ? 'ps-brush-erase' : 'ps-brush-fill',
              { ox: res.ox + fMinX, oy: res.oy + fMinY }
            );
          } catch (err) {
            console.error('PS brush render failed:', err);
            postBrushNoopToPhotoshopHost('Brush render failed');
          }
        });
      }
    });
  }, [pushUndo, ensureLayerCanvas, bumpThumbVersion, enqueueRenderTask]);

  useEffect(() => {
    if (suppressPsColorSyncRef.current) return;
    if (detectPhotoshopHost() === 'uxp') {
      const rgb: [number, number, number] = [fgColor[0], fgColor[1], fgColor[2]];
      lastPsOutboundFgRef.current = { rgb, ts: Date.now() };
      postFgColorToPhotoshopHost(rgb[0], rgb[1], rgb[2]);
    }
  }, [fgColor]);

  useEffect(() => {
    if (detectPhotoshopHost() === 'uxp') {
      postRequestPsBrushInfo();
    }
  }, []);

  useEffect(() => {
    if (detectPhotoshopHost() !== 'uxp') return;
    const isBrushKind =
      tool === 'brushTool' || tool === 'oilBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'fanBrush';
    if (isBrushKind) {
      postSyncToolToPhotoshopHost(settings.eraserMode ? 'eraserTool' : 'paintbrushTool');
    }
  }, [settings.eraserMode, tool]);

  useEffect(() => {
    if (detectPhotoshopHost() !== 'uxp') return;
    const effectiveTool =
      tool === 'penTool' &&
      (penBrushTarget === 'brushTool' ||
        penBrushTarget === 'oilBrush' ||
        penBrushTarget === 'fanBrush' ||
        penBrushTarget === 'washBrush' ||
        penBrushTarget === 'watercolorBrush')
        ? penBrushTarget
        : tool;
    const eraserActive = settings.eraserMode || effectiveTool === 'eraser';
    const anySmudgeFlag = settings.smudgeMode || settings.oilSmudge || effectiveTool === 'smudgeLasso';
    const washActive =
      !eraserActive &&
      !anySmudgeFlag &&
      !settings.proMode &&
      (effectiveTool === 'washBrush' || settings.washMode);
    const wcActive =
      !eraserActive &&
      !anySmudgeFlag &&
      !settings.proMode &&
      effectiveTool === 'watercolorBrush';
    const noiseActive = !anySmudgeFlag && !washActive && !wcActive && !settings.proMode && settings.pureNoise;
    const hatchActive =
      !anySmudgeFlag && !washActive && !wcActive && !settings.proMode && !noiseActive && settings.hatchingCharcoal;
    const mixerActive =
      !eraserActive &&
      !settings.proMode &&
      !washActive &&
      !wcActive &&
      !noiseActive &&
      !hatchActive &&
      !anySmudgeFlag &&
      effectiveTool !== 'oilBrush' &&
      effectiveTool !== 'fanBrush' &&
      effectiveTool !== 'washBrush' &&
      effectiveTool !== 'watercolorBrush' &&
      settings.mixerLasso;
    const smudgeActive = !eraserActive && (anySmudgeFlag || mixerActive);
    const brushEngine = eraserActive
      ? noiseActive
        ? 'Noise Eraser'
        : hatchActive
        ? 'Hatch Eraser'
        : 'Gouache Eraser'
      : mixerActive
      ? 'Mix Noise'
      : smudgeActive
      ? settings.oilSmudge
        ? settings.oilMix
          ? settings.oilBristleStyle === 'knife'
            ? 'Mix Knife'
            : 'Oil Mix'
          : 'Oil Smudge'
        : settings.wetSmudge
        ? 'Wet Smudge'
        : 'Smudge'
      : wcActive
      ? 'Watercolor'
      : washActive
      ? 'Wash Brush'
      : noiseActive
      ? 'Pure Noise'
      : hatchActive
      ? 'Hatch Charcoal'
      : effectiveTool === 'oilBrush'
      ? 'Oil Brush'
      : effectiveTool === 'fanBrush'
      ? 'Fan Brush'
      : 'Gouache Brush';
    const refDocW = docSize.w;
    const psScale = refDocW > 1500 ? clamp(refDocW / 1300, 1, 2.5) : 1;
    const effSmooth = settings.smooth > 0 ? Math.round(settings.smooth * psScale) : 0;
    const effWobble = settings.wobble > 0 ? Math.round(settings.wobble * psScale) : 0;
    const effBlur = settings.blur > 0 ? Math.round(settings.blur * psScale) : 0;
    const effFadeDist =
      !eraserActive && settings.lassoEdgeFade > 0
        ? clamp(Math.round((settings.lassoEdgeFadeDist ?? 80) * psScale), 5, 220)
        : 0;
    const effJitterPad =
      (settings.edgeJitter ?? 0) > 0
        ? Math.ceil((clamp(settings.edgeJitter, 0, 100) / 100) * 52 * psScale + 6)
        : 0;
    const padNeeded = noiseActive
      ? Math.min(
          340,
          Math.ceil(
            (settings.pureNoiseInward
              ? 12 * psScale
              : clamp(settings.pureNoiseSpread ?? 48, 0, 100) * 0.42 * psScale + 18 * psScale) +
              effWobble * 1.1 +
              effBlur * 0.85 +
              effSmooth +
              effFadeDist * 0.9 +
              effJitterPad
          )
        )
      : mixerActive
      ? Math.min(
          360,
          Math.ceil(
            clamp(settings.mixerSpread ?? 58, 0, 100) * 0.72 * psScale +
              24 * psScale +
              effWobble * 1.1 +
              effBlur * 0.85 +
              effSmooth +
              effFadeDist * 0.9 +
              effJitterPad
          )
        )
      : hatchActive
      ? Math.min(
          360,
          Math.ceil(
            clamp(settings.hatchExtend ?? 52, 0, 100) * 0.8 * psScale +
              10 * psScale +
              effWobble * 1.2 +
              effBlur * 0.85 +
              effSmooth +
              effFadeDist * 0.9 +
              effJitterPad
          )
        )
      : Math.min(
          380,
          Math.ceil(
            Math.max((refDocW * settings.brush) / 100 * 0.56 * Math.max(settings.edge / 100, 0.35), 16) +
              18 +
              effWobble * 1.8 +
              effBlur * 1.15 +
              effSmooth +
              effFadeDist * 0.9 +
              effJitterPad
          )
        );
    postStudioStateToPhotoshopHost({
      smudgeActive,
      washActive,
      eraserActive,
      dirtyMode,
      padNeeded,
      brushEngine,
    });
  }, [settings, tool, docSize.w, penBrushTarget, dirtyMode]);

  const commitPuppetSession = useCallback(
    (sessionOverride?: PuppetSession | null): PuppetShape[] | null => {
      const active = sessionOverride ?? puppetSessionRef.current;
      if (!active) return null;

      if (active.psHostTarget) {
        const ps = active.psHostTarget;
        const curStudio = docSizeRef.current;
        const fitScale = Math.max(0.0001, ps.scaleX);
        const fitOffX = (curStudio.w - ps.docWidth * fitScale) * 0.5;
        const fitOffY = (curStudio.h - ps.docHeight * fitScale) * 0.5;

        const origPtsPs = active.origPoints.map((p) => ({
          x: (p.x - fitOffX) / fitScale,
          y: (p.y - fitOffY) / fitScale,
        }));
        const currPtsPs = active.currPoints.map((p) => ({
          x: (p.x - fitOffX) / fitScale,
          y: (p.y - fitOffY) / fitScale,
        }));

        const warpCanvas = createOffscreenCanvas(ps.docWidth, ps.docHeight);
        const wctx = warpCanvas.getContext('2d', { willReadFrequently: true });
        if (wctx) {
          drawPuppetWarpedCanvas(
            wctx,
            ps.fullCutoutCanvas,
            ps.origOx,
            ps.origOy,
            origPtsPs,
            currPtsPs,
            18
          );
        }

        const fctx = ps.fullCutoutCanvas.getContext('2d', { willReadFrequently: true });
        const origMaskAlpha = new Uint8Array(ps.origW * ps.origH);
        if (fctx) {
          const cutData = fctx.getImageData(0, 0, ps.origW, ps.origH).data;
          for (let i = 0, p = 3; i < origMaskAlpha.length; i++, p += 4) {
            origMaskAlpha[i] = cutData[p];
          }
        }

        const trimmed = trimCanvasToAlpha(warpCanvas);
        if (trimmed && trimmed.w >= 1 && trimmed.h >= 1) {
          const tctx = trimmed.trimmed.getContext('2d', { willReadFrequently: true });
          const warpedRgba = tctx
            ? tctx.getImageData(0, 0, trimmed.w, trimmed.h).data
            : new Uint8ClampedArray(trimmed.w * trimmed.h * 4);
          postPsPuppetApplyToPhotoshopHost({
            docId: ps.docId,
            layerId: ps.layerId,
            hadSelection: ps.hadSelection,
            origOx: ps.origOx,
            origOy: ps.origOy,
            origW: ps.origW,
            origH: ps.origH,
            origMaskAlpha,
            warpedOx: trimmed.ox,
            warpedOy: trimmed.oy,
            warpedW: trimmed.w,
            warpedH: trimmed.h,
            warpedRgba,
          });
        } else {
          postPsPuppetApplyToPhotoshopHost({
            docId: ps.docId,
            layerId: ps.layerId,
            hadSelection: ps.hadSelection,
            origOx: ps.origOx,
            origOy: ps.origOy,
            origW: ps.origW,
            origH: ps.origH,
            origMaskAlpha,
            warpedOx: ps.origOx,
            warpedOy: ps.origOy,
            warpedW: 1,
            warpedH: 1,
            warpedRgba: new Uint8ClampedArray(4),
          });
        }

        puppetSessionRef.current = null;
        setPuppetSession(null);
        canvasRef.current?.redrawComposite();
        return null;
      }

      const animKeyedPuppet =
        animationModeRef.current &&
        !isPhotoshopHost &&
        rigStateRef.current.puppetKeyframes.some((k) => Boolean(k.shapes[active.shapeId]));

      if (animKeyedPuppet) {
        if (active.dirty && autoKeyframeRef.current) {
          const curFrame = activeAnimFrameIdxRef.current;
          const curRig = rigStateRef.current;
          const existing = curRig.puppetKeyframes.find((k) => k.frame === curFrame);
          const nextKeys: PuppetKeyframe[] = [
            ...curRig.puppetKeyframes.filter((k) => k.frame !== curFrame),
            {
              frame: curFrame,
              easing: existing?.easing ?? 'linear',
              shapes: {
                ...(existing?.shapes ?? {}),
                [active.shapeId]: active.currPoints.map((p) => ({ x: p.x, y: p.y })),
              },
            },
          ].sort((a, b) => a.frame - b.frame);
          const nextRig: AnimationRigState = { ...curRig, puppetKeyframes: nextKeys };
          rigStateRef.current = nextRig;
          setRigState(nextRig);
        }

        const framesArr = animFramesRef.current;
        const srcIdx = resolveExposureFrameIndex(framesArr, activeAnimFrameIdxRef.current);
        const srcFrame = framesArr[srcIdx];
        const targetCanvas =
          srcFrame?.canvases.get(active.layerId) ?? layerCanvasesRef.current.get(active.layerId);
        if (targetCanvas) {
          const tctx = targetCanvas.getContext('2d');
          if (tctx) {
            tctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
            tctx.drawImage(active.baseLayerCanvas, 0, 0);
          }
        }
        if (ephemeralPuppetShapeIdRef.current === active.shapeId) {
          ephemeralPuppetShapeIdRef.current = null;
        }
        puppetSessionRef.current = null;
        setPuppetSession(null);
        bumpRigRenderVersion();
        syncAnimFrameAfterPuppetCommitRef.current?.();
        const ver = bumpThumbVersion();
        canvasRef.current?.redrawComposite(ver);
        return puppetShapesRef.current;
      }

      if (active.isEnvelope) {
        docEpochRef.current++;
        pushUndo();

        const target = ensureLayerCanvas(active.layerId);
        const tctx = target.getContext('2d');
        if (tctx) {
          tctx.clearRect(0, 0, target.width, target.height);
          tctx.drawImage(active.baseLayerCanvas, 0, 0);
          drawPuppetWarpedCanvas(
            tctx,
            active.srcCanvas,
            active.ox,
            active.oy,
            active.origPoints,
            active.currPoints,
            18
          );
        }

        // Keep existing individual PuppetShapes warped in place so they remain individually editable
        const nextShapes = puppetShapesRef.current
          .map((s) => {
            if (s.layerId !== active.layerId) return s;
            const warpedSolo = createOffscreenCanvas(target.width, target.height);
            const wsCtx = warpedSolo.getContext('2d');
            if (wsCtx) {
              drawPuppetWarpedCanvas(
                wsCtx,
                s.srcCanvas,
                s.ox,
                s.oy,
                active.origPoints,
                active.currPoints,
                16
              );
            }
            const trimmedS = trimCanvasToAlpha(warpedSolo);
            if (!trimmedS || trimmedS.w < 4 || trimmedS.h < 4) return null;

            const warpedUnderFull = createOffscreenCanvas(target.width, target.height);
            const wuCtx = warpedUnderFull.getContext('2d');
            if (wuCtx) {
              drawPuppetWarpedCanvas(
                wuCtx,
                s.underCanvas,
                s.ox,
                s.oy,
                active.origPoints,
                active.currPoints,
                12
              );
            }
            const nextUnder = createOffscreenCanvas(trimmedS.w, trimmedS.h);
            const nuCtx = nextUnder.getContext('2d');
            if (nuCtx) {
              nuCtx.drawImage(
                warpedUnderFull,
                trimmedS.ox,
                trimmedS.oy,
                trimmedS.w,
                trimmedS.h,
                0,
                0,
                trimmedS.w,
                trimmedS.h
              );
            }
            const nextCtrl = s.controlPoints.map((p) =>
              mlsDeformPoint(p.x, p.y, active.origPoints, active.currPoints)
            );
            return {
              ...s,
              ox: trimmedS.ox,
              oy: trimmedS.oy,
              w: trimmedS.w,
              h: trimmedS.h,
              srcCanvas: trimmedS.trimmed,
              underCanvas: nextUnder,
              controlPoints: nextCtrl,
              restOx: undefined,
              restOy: undefined,
              restSrcCanvas: undefined,
              restBaseLayerCanvas: undefined,
              restControlPoints: undefined,
            } as PuppetShape;
          })
          .filter((s): s is PuppetShape => s !== null);

        puppetShapesRef.current = nextShapes;
        setPuppetShapes(nextShapes);
        puppetSessionRef.current = null;
        setPuppetSession(null);
        if (animationModeRef.current && !isPhotoshopHost) {
          syncAnimFrameAfterPuppetCommitRef.current?.();
        }
        const ver = bumpThumbVersion();
        canvasRef.current?.redrawComposite(ver);
        return nextShapes;
      }

      const preCommitShape = puppetShapesRef.current.find((s) => s.id === active.shapeId);
      docEpochRef.current++;
      pushUndo();

      const target = ensureLayerCanvas(active.layerId);
      const tctx = target.getContext('2d');
      if (tctx) {
        tctx.clearRect(0, 0, target.width, target.height);
        tctx.drawImage(active.baseLayerCanvas, 0, 0);
        drawPuppetWarpedCanvas(
          tctx,
          active.srcCanvas,
          active.ox,
          active.oy,
          active.origPoints,
          active.currPoints,
          18
        );
      }

      const soloCanvas = createOffscreenCanvas(target.width, target.height);
      const sctx = soloCanvas.getContext('2d');
      if (sctx) {
        drawPuppetWarpedCanvas(
          sctx,
          active.srcCanvas,
          active.ox,
          active.oy,
          active.origPoints,
          active.currPoints,
          18
        );
      }
      const trimmed = trimCanvasToAlpha(soloCanvas);
      let nextShapes: PuppetShape[];
      if (trimmed && trimmed.w >= 4 && trimmed.h >= 4) {
        const nextUnder = createOffscreenCanvas(trimmed.w, trimmed.h);
        const nuctx = nextUnder.getContext('2d');
        if (nuctx) {
          nuctx.drawImage(
            active.baseLayerCanvas,
            trimmed.ox,
            trimmed.oy,
            trimmed.w,
            trimmed.h,
            0,
            0,
            trimmed.w,
            trimmed.h
          );
        }
        const nextOrder = ++puppetShapeOrderRef.current;
        const nextCtrl = active.currPoints.map((p) => ({ x: p.x, y: p.y }));
        const updatedShape: PuppetShape = {
          ...(preCommitShape ?? {
            id: active.shapeId,
            layerId: active.layerId,
            ox: trimmed.ox,
            oy: trimmed.oy,
            w: trimmed.w,
            h: trimmed.h,
            srcCanvas: trimmed.trimmed,
            underCanvas: nextUnder,
            controlPoints: nextCtrl,
            order: nextOrder,
          }),
          ox: trimmed.ox,
          oy: trimmed.oy,
          w: trimmed.w,
          h: trimmed.h,
          srcCanvas: trimmed.trimmed,
          underCanvas: nextUnder,
          controlPoints: nextCtrl,
          restOx: undefined,
          restOy: undefined,
          restSrcCanvas: undefined,
          restBaseLayerCanvas: undefined,
          restControlPoints: undefined,
          order: nextOrder,
        };
        const exists = puppetShapesRef.current.some((s) => s.id === active.shapeId);
        nextShapes = exists
          ? puppetShapesRef.current.map((s) => (s.id === active.shapeId ? updatedShape : s))
          : [...puppetShapesRef.current, updatedShape].slice(-80);
      } else {
        nextShapes = puppetShapesRef.current.filter((s) => s.id !== active.shapeId);
      }

      if (ephemeralPuppetShapeIdRef.current === active.shapeId) {
        ephemeralPuppetShapeIdRef.current = null;
      }
      puppetShapesRef.current = nextShapes;
      setPuppetShapes(nextShapes);
      puppetSessionRef.current = null;
      setPuppetSession(null);
      if (animationModeRef.current && !isPhotoshopHost) {
        syncAnimFrameAfterPuppetCommitRef.current?.();
      }
      const ver = bumpThumbVersion();
      canvasRef.current?.redrawComposite(ver);
      return nextShapes;
    },
    [pushUndo, ensureLayerCanvas, bumpThumbVersion, bumpRigRenderVersion, isPhotoshopHost]
  );

  const selectPuppetShape = useCallback(
    (shapeId: string) => {
      let curShapes = puppetShapesRef.current;
      const curSession = puppetSessionRef.current;
      if (curSession) {
        if (curSession.shapeId === shapeId) return;
        if (curSession.dirty) {
          const committed = commitPuppetSession(curSession);
          if (committed) curShapes = committed;
        } else {
          puppetSessionRef.current = null;
          setPuppetSession(null);
        }
      }

      const shape = curShapes.find((s) => s.id === shapeId);
      if (!shape) return;
      const layerCanvas = layerCanvasesRef.current.get(shape.layerId);
      if (!layerCanvas) return;

      if (activeLayerIdRef.current !== shape.layerId) {
        activeLayerIdRef.current = shape.layerId;
        setActiveLayerId(shape.layerId);
      }

      const curRig = rigStateRef.current;
      const curFrame = activeAnimFrameIdxRef.current;
      const keyedPts =
        animationModeRef.current &&
        !isPhotoshopHost &&
        shape.restSrcCanvas &&
        shape.restControlPoints
          ? samplePuppetPointsAtFrame(shape, curRig.puppetKeyframes, curFrame)
          : null;

      if (keyedPts && shape.restSrcCanvas && shape.restControlPoints) {
        // Use the live layerCanvas (which already preserves newly painted strokes and other fixed shapes)
        // rather than a stale restBaseLayerCanvas snapshot from an earlier edit.
        const baseCanvas = cloneOffscreenCanvas(layerCanvas);
        const nextSession: PuppetSession = {
          shapeId: shape.id,
          layerId: shape.layerId,
          ox: shape.restOx ?? shape.ox,
          oy: shape.restOy ?? shape.oy,
          w: shape.restSrcCanvas.width,
          h: shape.restSrcCanvas.height,
          srcCanvas: shape.restSrcCanvas,
          baseLayerCanvas: baseCanvas,
          origPoints: shape.restControlPoints.map((p) => ({ x: p.x, y: p.y })),
          currPoints: keyedPts.map((p) => ({ x: p.x, y: p.y })),
          selectedPointIdx: null,
          dirty: false,
        };
        puppetSessionRef.current = nextSession;
        setPuppetSession(nextSession);
        return;
      }

      const shapesOnLayer = curShapes.filter((s) => s.layerId === shape.layerId);
      const { baseCanvas, updatedLaterUnder } = buildPuppetBaseLayer(
        layerCanvas,
        shapesOnLayer,
        shape
      );

      if (updatedLaterUnder.size > 0) {
        const refreshed = curShapes.map((s) => {
          const u = updatedLaterUnder.get(s.id);
          return u ? { ...s, underCanvas: u } : s;
        });
        puppetShapesRef.current = refreshed;
        setPuppetShapes(refreshed);
      }

      const nextSession: PuppetSession = {
        shapeId: shape.id,
        layerId: shape.layerId,
        ox: shape.ox,
        oy: shape.oy,
        w: shape.w,
        h: shape.h,
        srcCanvas: shape.srcCanvas,
        baseLayerCanvas: baseCanvas,
        origPoints: shape.controlPoints.map((p) => ({ x: p.x, y: p.y })),
        currPoints: shape.controlPoints.map((p) => ({ x: p.x, y: p.y })),
        selectedPointIdx: null,
        dirty: false,
      };
      puppetSessionRef.current = nextSession;
      setPuppetSession(nextSession);
    },
    [commitPuppetSession, isPhotoshopHost]
  );

  const handlePuppetDragEnd = useCallback(() => {
    if (isPhotoshopHost || !animationModeRef.current || !autoKeyframeRef.current) return;
    const active = puppetSessionRef.current;
    if (!active || !active.dirty || active.psHostTarget) return;

    const curFrame = activeAnimFrameIdxRef.current;
    const curRig = rigStateRef.current;
    // Only auto-keyframe shapes that are explicitly tracked on the Puppet Keyframe channel (+Key or K).
    // Regular frame-by-frame puppet shapes remain in the active session and bake onto the frame via "Fix Shape" or shape switch.
    const hasShapeKey = curRig.puppetKeyframes.some((k) => Boolean(k.shapes[active.shapeId]));
    if (!hasShapeKey) return;

    const framesArr = animFramesRef.current;
    const srcIdx = resolveExposureFrameIndex(framesArr, curFrame);
    const srcFrame = framesArr[srcIdx];

    const origRestPts = active.origPoints.map((p) => ({ x: p.x, y: p.y }));
    const currPts = active.currPoints.map((p) => ({ x: p.x, y: p.y }));
    const cleanBase = cloneOffscreenCanvas(active.baseLayerCanvas);

    const updateRestOnList = (list: PuppetShape[]) =>
      list.map((s) => {
        if (s.id !== active.shapeId) return s;
        return {
          ...s,
          restOx: s.restOx ?? active.ox,
          restOy: s.restOy ?? active.oy,
          restSrcCanvas: s.restSrcCanvas ?? active.srcCanvas,
          restBaseLayerCanvas: s.restBaseLayerCanvas ?? cleanBase,
          restControlPoints: s.restControlPoints ?? origRestPts,
        };
      });

    const nextPuppetShapes = updateRestOnList(puppetShapesRef.current);
    puppetShapesRef.current = nextPuppetShapes;
    setPuppetShapes(nextPuppetShapes);
    if (srcFrame) {
      srcFrame.puppetShapes = updateRestOnList(srcFrame.puppetShapes);
      const srcCanvas = srcFrame.canvases.get(active.layerId);
      if (srcCanvas) {
        const sctx = srcCanvas.getContext('2d');
        if (sctx) {
          sctx.clearRect(0, 0, srcCanvas.width, srcCanvas.height);
          sctx.drawImage(active.baseLayerCanvas, 0, 0);
        }
      }
    }
    const liveCanvas = layerCanvasesRef.current.get(active.layerId);
    if (liveCanvas) {
      const lctx = liveCanvas.getContext('2d');
      if (lctx) {
        lctx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
        lctx.drawImage(active.baseLayerCanvas, 0, 0);
      }
    }

    let nextKeys = [...curRig.puppetKeyframes];
    const existingCur = nextKeys.find((k) => k.frame === curFrame);
    nextKeys = [
      ...nextKeys.filter((k) => k.frame !== curFrame),
      {
        frame: curFrame,
        easing: existingCur?.easing ?? 'linear',
        shapes: {
          ...(existingCur?.shapes ?? {}),
          [active.shapeId]: currPts,
        },
      },
    ].sort((a, b) => a.frame - b.frame);

    const nextRig: AnimationRigState = { ...curRig, puppetKeyframes: nextKeys };
    rigStateRef.current = nextRig;
    setRigState(nextRig);
    bumpRigRenderVersion();
    bumpThumbVersion();
  }, [isPhotoshopHost, bumpRigRenderVersion, bumpThumbVersion]);

  const cancelPuppetSession = useCallback(() => {
    const active = puppetSessionRef.current;
    if (active && ephemeralPuppetShapeIdRef.current === active.shapeId) {
      const cleaned = puppetShapesRef.current.filter((s) => s.id !== active.shapeId);
      puppetShapesRef.current = cleaned;
      setPuppetShapes(cleaned);
    }
    ephemeralPuppetShapeIdRef.current = null;
    puppetSessionRef.current = null;
    setPuppetSession(null);
  }, []);

  const registerWarpedTransformShapeForPuppet = useCallback(
    (
      layerId: string,
      warpedSoloCanvas: HTMLCanvasElement,
      underSnapshotCanvas: HTMLCanvasElement | null
    ) => {
      if (isPhotoshopHost) return;
      const trimmed = trimCanvasToAlpha(warpedSoloCanvas);
      if (!trimmed || trimmed.w < 4 || trimmed.h < 4) return;
      const nextUnder = createOffscreenCanvas(trimmed.w, trimmed.h);
      const nuctx = nextUnder.getContext('2d');
      if (nuctx && underSnapshotCanvas) {
        nuctx.drawImage(
          underSnapshotCanvas,
          trimmed.ox,
          trimmed.oy,
          trimmed.w,
          trimmed.h,
          0,
          0,
          trimmed.w,
          trimmed.h
        );
      }
      const controlPoints = extractContourHandlesFromCanvas(
        trimmed.trimmed,
        trimmed.ox,
        trimmed.oy
      );
      const newShape: PuppetShape = {
        id: `pshape-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        layerId,
        ox: trimmed.ox,
        oy: trimmed.oy,
        w: trimmed.w,
        h: trimmed.h,
        srcCanvas: trimmed.trimmed,
        underCanvas: nextUnder,
        controlPoints,
        order: ++puppetShapeOrderRef.current,
      };
      const nextShapes = [...puppetShapesRef.current, newShape].slice(-80);
      puppetShapesRef.current = nextShapes;
      setPuppetShapes(nextShapes);
    },
    [isPhotoshopHost]
  );

  const openPuppetEnvelopeSession = useCallback((): boolean => {
    const curSession = puppetSessionRef.current;
    if (curSession) {
      if (curSession.isEnvelope) return true;
      if (curSession.dirty) {
        commitPuppetSession(curSession);
      } else {
        cancelPuppetSession();
      }
    }

    const findLayerWithContent = (): { layer: LayerMeta; canvas: HTMLCanvasElement; trimmed: NonNullable<ReturnType<typeof trimCanvasToAlpha>> } | null => {
      const curLayers = layersRef.current;
      const curLayerId = activeLayerIdRef.current;
      const orderedLayers: LayerMeta[] = [];
      const activeMeta = curLayers.find((l) => l.id === curLayerId);
      if (activeMeta && activeMeta.visible) {
        orderedLayers.push(activeMeta);
      }
      for (let i = curLayers.length - 1; i >= 0; i--) {
        const l = curLayers[i];
        if (l.id !== curLayerId && l.visible) {
          orderedLayers.push(l);
        }
      }
      for (const layer of orderedLayers) {
        const layerCanvas = layerCanvasesRef.current.get(layer.id);
        if (!layerCanvas) continue;
        const trimmed = trimCanvasToAlpha(layerCanvas);
        if (trimmed && trimmed.w >= 3 && trimmed.h >= 3) {
          return { layer, canvas: layerCanvas, trimmed };
        }
      }
      return null;
    };

    let found = findLayerWithContent();

    if (!found && animationModeRef.current && !isPhotoshopHost) {
      const framesArr = animFramesRef.current;
      const curIdx = activeAnimFrameIdxRef.current;
      const curFrame = framesArr[curIdx];
      if (curFrame && curFrame.isBlankCel && puppetShapesRef.current.length === 0) {
        const seenSrcIdx = new Set<number>();
        for (let pi = curIdx - 1; pi >= 0; pi--) {
          const srcIdx = resolveExposureFrameIndex(framesArr, pi);
          if (seenSrcIdx.has(srcIdx)) continue;
          seenSrcIdx.add(srcIdx);
          const candidate = framesArr[srcIdx];
          if (!candidate || candidate.isBlankCel || candidate.canvases.size === 0) continue;
          const clonedCanvases = cloneCanvasMap(candidate.canvases);
          const clonedLayers = candidate.layers.map((l) => ({ ...l }));
          const clonedShapes = clonePuppetShapes(candidate.puppetShapes);
          const clonedTape = cloneTapeStrips(candidate.tapeStrips);

          curFrame.isBlankCel = false;
          curFrame.isHeldExposure = false;
          curFrame.layers = clonedLayers;
          curFrame.activeLayerId = candidate.activeLayerId;
          curFrame.canvases = clonedCanvases;
          curFrame.puppetShapes = clonedShapes;
          curFrame.tapeStrips = clonedTape;
          curFrame.dirtyFlat = true;

          layerCanvasesRef.current = clonedCanvases;
          layersRef.current = clonedLayers;
          setLayers(clonedLayers);
          activeLayerIdRef.current = candidate.activeLayerId;
          setActiveLayerId(candidate.activeLayerId);
          puppetShapesRef.current = clonedShapes;
          setPuppetShapes(clonedShapes);
          tapeStripsRef.current = clonedTape;
          setTapeStrips(clonedTape);
          syncAnimFrameAfterPuppetCommitRef.current?.();
          bumpThumbVersion();
          found = findLayerWithContent();
          if (found) break;
        }
      }
    }

    if (!found) {
      flashPenStatus('Nothing drawn on active layer to wrap in Envelope');
      return false;
    }

    const { layer, canvas: layerCanvas, trimmed } = found;
    if (activeLayerIdRef.current !== layer.id) {
      activeLayerIdRef.current = layer.id;
      setActiveLayerId(layer.id);
    }
    const baseLayerCanvas = createOffscreenCanvas(layerCanvas.width, layerCanvas.height);
    const controlPoints = buildBoxHandles(trimmed.ox, trimmed.oy, trimmed.w, trimmed.h);
    const nextSession: PuppetSession = {
      shapeId: `__envelope__-${layer.id}`,
      layerId: layer.id,
      ox: trimmed.ox,
      oy: trimmed.oy,
      w: trimmed.w,
      h: trimmed.h,
      srcCanvas: trimmed.trimmed,
      baseLayerCanvas,
      origPoints: controlPoints.map((p) => ({ x: p.x, y: p.y })),
      currPoints: controlPoints.map((p) => ({ x: p.x, y: p.y })),
      selectedPointIdx: null,
      dirty: false,
      isEnvelope: true,
    };
    puppetSessionRef.current = nextSession;
    setPuppetSession(nextSession);
    return true;
  }, [commitPuppetSession, cancelPuppetSession, isPhotoshopHost, bumpThumbVersion, flashPenStatus]);

  const handleTogglePuppetEnvelope = useCallback(() => {
    const next = !puppetEnvelopeModeRef.current;
    if (next) {
      setPuppetEnvelopeMode(true);
      puppetEnvelopeModeRef.current = true;
      const opened = openPuppetEnvelopeSession();
      if (!opened) {
        setPuppetEnvelopeMode(false);
        puppetEnvelopeModeRef.current = false;
      }
    } else {
      const curSession = puppetSessionRef.current;
      if (curSession?.isEnvelope) {
        if (curSession.dirty) {
          commitPuppetSession(curSession);
        } else {
          cancelPuppetSession();
        }
      }
      setPuppetEnvelopeMode(false);
      puppetEnvelopeModeRef.current = false;
    }
  }, [openPuppetEnvelopeSession, commitPuppetSession, cancelPuppetSession]);

  const handlePickPuppetAtPoint = useCallback(
    (docPt: Point2D) => {
      if (puppetEnvelopeModeRef.current) {
        openPuppetEnvelopeSession();
        return;
      }

      const curSession = puppetSessionRef.current;
      if (curSession) {
        if (curSession.dirty) {
          commitPuppetSession(curSession);
        } else {
          cancelPuppetSession();
        }
      }

      const pickOnCurrentLiveDoc = (): boolean => {
        const curLayers = layersRef.current;
        const curLayerId = activeLayerIdRef.current;
        const orderedLayers: LayerMeta[] = [];
        const activeMeta = curLayers.find((l) => l.id === curLayerId);
        if (activeMeta && activeMeta.visible) {
          orderedLayers.push(activeMeta);
        }
        for (let i = curLayers.length - 1; i >= 0; i--) {
          const l = curLayers[i];
          if (l.id !== curLayerId && l.visible) {
            orderedLayers.push(l);
          }
        }

        for (const layer of orderedLayers) {
          const layerCanvas = layerCanvasesRef.current.get(layer.id);
          if (!layerCanvas) continue;

          // Exclude pixels already owned by registered individual PuppetShapes so clicking
          // a touching stroke never swallows neighboring shapes into one combined selection.
          const existingOnLayer = puppetShapesRef.current.filter((s) => s.layerId === layer.id);
          let cutout = null;
          if (existingOnLayer.length > 0) {
            const masked = cloneOffscreenCanvas(layerCanvas);
            const mctx = masked.getContext('2d');
            if (mctx) {
              mctx.save();
              mctx.globalCompositeOperation = 'destination-out';
              for (const es of existingOnLayer) {
                mctx.drawImage(es.srcCanvas, es.ox, es.oy);
              }
              mctx.restore();
            }
            const isolated = extractShapeOrLoopCutout(masked, docPt, false, 26);
            if (isolated && isolated.bounds.w >= 3 && isolated.bounds.h >= 3) {
              const realBase = cloneOffscreenCanvas(layerCanvas);
              const rbCtx = realBase.getContext('2d');
              if (rbCtx) {
                rbCtx.save();
                rbCtx.globalCompositeOperation = 'destination-out';
                rbCtx.drawImage(isolated.srcCanvas, isolated.bounds.x, isolated.bounds.y);
                rbCtx.restore();
              }
              cutout = {
                srcCanvas: isolated.srcCanvas,
                bounds: isolated.bounds,
                baseLayerCanvas: realBase,
              };
            }
          }
          if (!cutout) {
            cutout = extractShapeOrLoopCutout(layerCanvas, docPt, true, 26);
          }
          if (!cutout || cutout.bounds.w < 3 || cutout.bounds.h < 3) continue;

          const controlPoints = extractContourHandlesFromCanvas(
            cutout.srcCanvas,
            cutout.bounds.x,
            cutout.bounds.y
          );
          const newShapeId = `pshape-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const pickedUnder = createOffscreenCanvas(cutout.bounds.w, cutout.bounds.h);
          const puctx = pickedUnder.getContext('2d');
          if (puctx) {
            puctx.drawImage(
              cutout.baseLayerCanvas,
              cutout.bounds.x,
              cutout.bounds.y,
              cutout.bounds.w,
              cutout.bounds.h,
              0,
              0,
              cutout.bounds.w,
              cutout.bounds.h
            );
          }
          const newShape: PuppetShape = {
            id: newShapeId,
            layerId: layer.id,
            ox: cutout.bounds.x,
            oy: cutout.bounds.y,
            w: cutout.bounds.w,
            h: cutout.bounds.h,
            srcCanvas: cutout.srcCanvas,
            underCanvas: pickedUnder,
            controlPoints,
            order: ++puppetShapeOrderRef.current,
          };
          const nextShapes = [...puppetShapesRef.current, newShape].slice(-80);
          puppetShapesRef.current = nextShapes;
          setPuppetShapes(nextShapes);
          ephemeralPuppetShapeIdRef.current = newShapeId;

          if (activeLayerIdRef.current !== layer.id) {
            activeLayerIdRef.current = layer.id;
            setActiveLayerId(layer.id);
          }

          const nextSession: PuppetSession = {
            shapeId: newShapeId,
            layerId: layer.id,
            ox: cutout.bounds.x,
            oy: cutout.bounds.y,
            w: cutout.bounds.w,
            h: cutout.bounds.h,
            srcCanvas: cutout.srcCanvas,
            baseLayerCanvas: cutout.baseLayerCanvas,
            origPoints: controlPoints.map((p) => ({ x: p.x, y: p.y })),
            currPoints: controlPoints.map((p) => ({ x: p.x, y: p.y })),
            selectedPointIdx: null,
            dirty: false,
          };
          puppetSessionRef.current = nextSession;
          setPuppetSession(nextSession);
          return true;
        }
        return false;
      };

      if (pickOnCurrentLiveDoc()) return;

      // Cross-frame Puppet Tool workflow: if current frame is still an empty cel, clicking on
      // a shape carried from the nearest preceding frame pulls an isolated copy into this frame
      // so the user can modify shapes frame-by-frame using only the Puppet Tool.
      if (animationModeRef.current && !isPhotoshopHost) {
        const framesArr = animFramesRef.current;
        const curIdx = activeAnimFrameIdxRef.current;
        const curFrame = framesArr[curIdx];
        const isCurrentEmpty = Boolean(
          curFrame &&
            curFrame.isBlankCel &&
            puppetShapesRef.current.length === 0
        );
        if (curFrame && isCurrentEmpty) {
          let matchedPrev: AnimationFrame | null = null;
          let matchedShapeId: string | null = null;
          const seenSrcIdx = new Set<number>();

          for (let pi = curIdx - 1; pi >= 0; pi--) {
            const srcIdx = resolveExposureFrameIndex(framesArr, pi);
            if (seenSrcIdx.has(srcIdx)) continue;
            seenSrcIdx.add(srcIdx);
            const candidate = framesArr[srcIdx];
            if (!candidate || candidate.isBlankCel) continue;
            if (candidate.puppetShapes.length === 0 && candidate.canvases.size === 0) continue;

            const visIds = new Set(candidate.layers.filter((l) => l.visible).map((l) => l.id));
            const rank = new Map<string, number>();
            candidate.layers.forEach((l, idx) => rank.set(l.id, idx));
            const sortedShapes = [...candidate.puppetShapes]
              .filter((s) => visIds.has(s.layerId))
              .sort((a, b) => {
                const ra = rank.get(a.layerId) ?? -1;
                const rb = rank.get(b.layerId) ?? -1;
                if (rb !== ra) return rb - ra;
                return b.order - a.order;
              });

            for (const s of sortedShapes) {
              if (hitTestPuppetShape(docPt, s, true)) {
                matchedPrev = candidate;
                matchedShapeId = s.id;
                break;
              }
            }
            if (matchedPrev) break;

            for (let li = candidate.layers.length - 1; li >= 0; li--) {
              const l = candidate.layers[li];
              if (!l.visible) continue;
              const lc = candidate.canvases.get(l.id);
              if (!lc) continue;
              const cutout = extractShapeOrLoopCutout(lc, docPt, true, 26);
              if (cutout && cutout.bounds.w >= 3 && cutout.bounds.h >= 3) {
                matchedPrev = candidate;
                break;
              }
            }
            if (!matchedPrev) {
              for (const s of sortedShapes) {
                if (hitTestPuppetShape(docPt, s, false)) {
                  matchedPrev = candidate;
                  matchedShapeId = s.id;
                  break;
                }
              }
            }
            if (matchedPrev) break;
          }

          if (matchedPrev) {
            const clonedCanvases = cloneCanvasMap(matchedPrev.canvases);
            const clonedLayers = matchedPrev.layers.map((l) => ({ ...l }));
            const clonedShapes = clonePuppetShapes(matchedPrev.puppetShapes);
            const clonedTape = cloneTapeStrips(matchedPrev.tapeStrips);

            curFrame.isBlankCel = false;
            curFrame.isHeldExposure = false;
            curFrame.layers = clonedLayers;
            curFrame.activeLayerId = matchedPrev.activeLayerId;
            curFrame.canvases = clonedCanvases;
            curFrame.puppetShapes = clonedShapes;
            curFrame.tapeStrips = clonedTape;
            curFrame.dirtyFlat = true;

            layerCanvasesRef.current = clonedCanvases;
            layersRef.current = clonedLayers;
            setLayers(clonedLayers);
            activeLayerIdRef.current = matchedPrev.activeLayerId;
            setActiveLayerId(matchedPrev.activeLayerId);

            let maxOrder = puppetShapeOrderRef.current;
            for (const s of clonedShapes) {
              if (s.order > maxOrder) maxOrder = s.order;
            }
            puppetShapeOrderRef.current = maxOrder;
            puppetShapesRef.current = clonedShapes;
            setPuppetShapes(clonedShapes);
            tapeStripsRef.current = clonedTape;
            setTapeStrips(clonedTape);

            syncAnimFrameAfterPuppetCommitRef.current?.();
            bumpThumbVersion();

            if (matchedShapeId) {
              selectPuppetShape(matchedShapeId);
              return;
            }
            if (pickOnCurrentLiveDoc()) {
              return;
            }
          }
        }
      }

      flashPenStatus('Click directly on a painted stroke, closed shape, or pasted artwork');
    },
    [
      openPuppetEnvelopeSession,
      commitPuppetSession,
      cancelPuppetSession,
      selectPuppetShape,
      isPhotoshopHost,
      bumpThumbVersion,
      flashPenStatus,
    ]
  );

  const recomputeAnimOnionSkins = useCallback(
    (framesArr: AnimationFrame[], targetIdx: number, onionCfg: OnionSkinSettings) => {
      const { w, h } = docSizeRef.current;
      const skins = buildOnionSkinOverlays(framesArr, targetIdx, onionCfg, w, h, rigStateRef.current);
      setOnionSkins(skins);
      setOnionSkinVersion((v) => v + 1);
    },
    []
  );

  const syncActiveTrackFrames = useCallback(
    (nextFrames: AnimationFrame[], trackIdOverride?: string): AnimationTimelineTrack[] => {
      const tid = trackIdOverride ?? activeAnimTrackIdRef.current;
      const curTracks = animTracksRef.current;
      if (curTracks.length === 0) {
        const created: AnimationTimelineTrack[] = [
          {
            id: tid || 'track-main',
            name: 'Main',
            visible: true,
            opacity: 100,
            locked: false,
            frames: nextFrames,
          },
        ];
        animTracksRef.current = created;
        setAnimTracks(created);
        return created;
      }
      const nextTracks = curTracks.map((t) => (t.id === tid ? { ...t, frames: nextFrames } : t));
      animTracksRef.current = nextTracks;
      setAnimTracks(nextTracks);
      return nextTracks;
    },
    []
  );

  const recomputeAnimTrackOverlays = useCallback(
    (
      tracksList: AnimationTimelineTrack[],
      activeTrackIdNow: string,
      frameIdx: number,
      rig?: AnimationRigState | null
    ) => {
      if (!tracksList || tracksList.length <= 1) {
        setAnimTrackOverlays([]);
        setAnimTrackVersion((v) => v + 1);
        return;
      }
      const activePos = tracksList.findIndex((t) => t.id === activeTrackIdNow);
      const { w, h } = docSizeRef.current;
      const nextOverlays: AnimTrackOverlay[] = [];
      for (let ti = 0; ti < tracksList.length; ti++) {
        if (ti === activePos) continue;
        const t = tracksList[ti];
        if (!t.visible) continue;
        const f = t.frames[frameIdx];
        if (!f) continue;
        if (f.isBlankCel && !f.isHeldExposure && f.canvases.size === 0) continue;
        const flat = ensureFrameFlattened(f, w, h, rig ?? rigStateRef.current, frameIdx, t.frames, false);
        nextOverlays.push({
          canvas: flat,
          opacity: t.opacity ?? 100,
          placement: activePos >= 0 && ti < activePos ? 'below' : 'above',
        });
      }
      setAnimTrackOverlays(nextOverlays);
      setAnimTrackVersion((v) => v + 1);
    },
    []
  );

  const doesAnimFrameHaveContent = useCallback((f?: AnimationFrame | null): boolean => {
    if (!f) return false;
    return (
      !f.isBlankCel ||
      Boolean(f.isHeldExposure) ||
      f.puppetShapes.length > 0 ||
      f.tapeStrips.length > 0
    );
  }, []);

  const effectiveAnimPlayRange = useMemo(() => {
    const total = animFrames.length;
    if (total === 0) return { start: 0, end: 0 };
    if (animPlaybackRange) {
      const s = clamp(animPlaybackRange.start, 0, total - 1);
      const e = clamp(animPlaybackRange.end, s, total - 1);
      return { start: s, end: e };
    }
    let minVis = total;
    let maxVis = -1;
    const scanFrames = (list: AnimationFrame[]) => {
      for (let i = 0; i < list.length && i < total; i++) {
        if (doesAnimFrameHaveContent(list[i])) {
          if (i < minVis) minVis = i;
          if (i > maxVis) maxVis = i;
        }
      }
    };
    if (animTracks.length > 0) {
      for (const tr of animTracks) {
        if (tr.visible) scanFrames(tr.frames);
      }
    } else {
      scanFrames(animFrames);
    }
    for (const k of rigState.boneKeyframes) {
      if (k.frame < minVis) minVis = k.frame;
      if (k.frame > maxVis) maxVis = k.frame;
    }
    for (const k of rigState.vectorKeyframes) {
      if (k.frame < minVis) minVis = k.frame;
      if (k.frame > maxVis) maxVis = k.frame;
    }
    for (const k of rigState.puppetKeyframes) {
      if (k.frame < minVis) minVis = k.frame;
      if (k.frame > maxVis) maxVis = k.frame;
    }
    if (rigState.vectorShapes.length > 0 && rigState.vectorKeyframes.length === 0) {
      for (const sh of rigState.vectorShapes) {
        const sf = sh.startFrame ?? 0;
        if (sf < minVis) minVis = sf;
        if (sf > maxVis) maxVis = sf;
      }
    }
    if (minVis > maxVis) return { start: 0, end: 0 };
    return {
      start: clamp(minVis, 0, total - 1),
      end: clamp(maxVis, 0, total - 1),
    };
  }, [animFrames, animTracks, rigState, animPlaybackRange, doesAnimFrameHaveContent]);

  const effectiveAnimPlayRangeRef = useRef(effectiveAnimPlayRange);
  effectiveAnimPlayRangeRef.current = effectiveAnimPlayRange;

  const flushLiveDocIntoAnimFrame = useCallback(
    (frameIdx: number, framesArr: AnimationFrame[], updateThumb: boolean) => {
      const raw = framesArr[frameIdx];
      if (!raw) return;
      const targetIdx = raw.isHeldExposure ? resolveExposureFrameIndex(framesArr, frameIdx) : frameIdx;
      const target = framesArr[targetIdx];
      if (target && !target.isHeldExposure) {
        target.layers = layersRef.current.map((l) => ({ ...l }));
        target.activeLayerId = activeLayerIdRef.current;
        target.canvases = layerCanvasesRef.current;
        target.puppetShapes = [...puppetShapesRef.current];
        target.tapeStrips = [...tapeStripsRef.current];
        target.undoStack = [...undoStackRef.current];
        target.redoStack = [...redoStackRef.current];
        if (
          target.isBlankCel &&
          (undoStackRef.current.length > 0 ||
            target.puppetShapes.length > 0 ||
            target.tapeStrips.length > 0)
        ) {
          target.isBlankCel = false;
        }
        target.dirtyFlat = true;
      }
      if (updateThumb) {
        const { w, h } = docSizeRef.current;
        renderFrameThumbDataUrl(raw, w, h, 156, rigStateRef.current, frameIdx, framesArr);
      }
    },
    []
  );

  const loadAnimFrameIntoLiveDoc = useCallback(
    (frameOrFrames: AnimationFrame | AnimationFrame[], targetIdx = 0) => {
      const framesArr = Array.isArray(frameOrFrames) ? frameOrFrames : [frameOrFrames];
      const srcIdx = resolveExposureFrameIndex(framesArr, Array.isArray(frameOrFrames) ? targetIdx : 0);
      const frame = framesArr[srcIdx];
      if (!frame) return;
      const { w, h } = docSizeRef.current;
      if (frame.layers.length === 0) {
        const fresh = createBlankAnimationFrame(w, h);
        frame.layers = fresh.layers;
        frame.activeLayerId = fresh.activeLayerId;
        frame.canvases = fresh.canvases;
      } else {
        for (const l of frame.layers) {
          if (!frame.canvases.has(l.id)) {
            frame.canvases.set(l.id, createOffscreenCanvas(w, h));
          }
        }
      }
      layerCanvasesRef.current = frame.canvases;
      const nextLayers = frame.layers.map((l) => ({ ...l }));
      layersRef.current = nextLayers;
      activeLayerIdRef.current = frame.activeLayerId;
      setLayers(nextLayers);
      setActiveLayerId(frame.activeLayerId);

      const nextShapes = [...frame.puppetShapes];
      let maxOrder = puppetShapeOrderRef.current;
      for (const s of nextShapes) {
        if (s.order > maxOrder) maxOrder = s.order;
      }
      puppetShapeOrderRef.current = maxOrder;
      puppetShapesRef.current = nextShapes;
      setPuppetShapes(nextShapes);
      puppetSessionRef.current = null;
      setPuppetSession(null);

      const nextTape = [...frame.tapeStrips];
      tapeStripsRef.current = nextTape;
      setTapeStrips(nextTape);

      setSelection(null);
      setTransformSession(null);

      undoStackRef.current = [...frame.undoStack];
      redoStackRef.current = [...frame.redoStack];
      syncHistoryCounts();
    },
    [syncHistoryCounts]
  );

  syncAnimFrameAfterPuppetCommitRef.current = () => {
    if (!animationModeRef.current || isPhotoshopHost) return;
    const framesArr = animFramesRef.current;
    const curIdx = activeAnimFrameIdxRef.current;
    if (framesArr.length === 0 || !framesArr[curIdx]) return;
    flushLiveDocIntoAnimFrame(curIdx, framesArr, true);
    setAnimFrames([...framesArr]);
    const nextTracks = syncActiveTrackFrames(framesArr);
    recomputeAnimTrackOverlays(nextTracks, activeAnimTrackIdRef.current, curIdx, rigStateRef.current);
    recomputeAnimOnionSkins(framesArr, curIdx, onionSkinSettingsRef.current);
  };

  const commitActivePuppetIfNeeded = useCallback(() => {
    const sess = puppetSessionRef.current;
    if (!sess) return;
    if (sess.dirty) {
      commitPuppetSession(sess);
    } else {
      puppetSessionRef.current = null;
      setPuppetSession(null);
    }
  }, [commitPuppetSession]);

  const handleSelectAnimFrame = useCallback(
    (targetIdx: number, selectionOverride?: number[]) => {
      const framesArr = animFramesRef.current;
      if (framesArr.length === 0) return;
      const clampedIdx = clamp(targetIdx, 0, framesArr.length - 1);
      const nextSel =
        selectionOverride && selectionOverride.length > 0
          ? Array.from(new Set(selectionOverride))
              .filter((i) => i >= 0 && i < framesArr.length)
              .sort((a, b) => a - b)
          : [clampedIdx];
      selectedAnimFramesRef.current = nextSel;
      setSelectedAnimFrames(nextSel);

      const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
      if (!wasPlaying && clampedIdx === activeAnimFrameIdxRef.current) return;

      animIsPlayingRef.current = false;
      animPlaybackCacheRef.current = [];
      setAnimIsPlaying(false);
      commitActivePuppetIfNeeded();
      docEpochRef.current++;

      if (!wasPlaying) {
        flushLiveDocIntoAnimFrame(activeAnimFrameIdxRef.current, framesArr, true);
      }
      loadAnimFrameIntoLiveDoc(framesArr, clampedIdx);
      setRigPoseOverride(null);
      rigPoseOverrideRef.current = null;
      activeAnimFrameIdxRef.current = clampedIdx;
      setActiveAnimFrameIdx(clampedIdx);
      setAnimFrames([...framesArr]);
      const nextTracks = syncActiveTrackFrames(framesArr);
      recomputeAnimTrackOverlays(nextTracks, activeAnimTrackIdRef.current, clampedIdx, rigStateRef.current);
      recomputeAnimOnionSkins(framesArr, clampedIdx, onionSkinSettingsRef.current);
      bumpRigRenderVersion();
      const ver = bumpThumbVersion();
      canvasRef.current?.redrawComposite(ver);
    },
    [
      commitActivePuppetIfNeeded,
      flushLiveDocIntoAnimFrame,
      loadAnimFrameIntoLiveDoc,
      syncActiveTrackFrames,
      recomputeAnimTrackOverlays,
      recomputeAnimOnionSkins,
      bumpRigRenderVersion,
      bumpThumbVersion,
    ]
  );

  const handleSelectAnimFrameCard = useCallback(
    (idx: number, opts?: { shiftKey?: boolean; metaOrCtrlKey?: boolean }) => {
      const total = animFramesRef.current.length;
      if (total === 0) return;
      const target = clamp(idx, 0, total - 1);
      const curActive = activeAnimFrameIdxRef.current;
      let nextSel: number[];
      if (opts?.shiftKey) {
        const lo = Math.min(curActive, target);
        const hi = Math.max(curActive, target);
        nextSel = [];
        for (let k = lo; k <= hi; k++) nextSel.push(k);
      } else if (opts?.metaOrCtrlKey || multiSelectFramesModeRef.current) {
        const prevSet = new Set(selectedAnimFramesRef.current);
        if (prevSet.has(target)) {
          if (prevSet.size > 1) prevSet.delete(target);
        } else {
          prevSet.add(target);
        }
        nextSel = Array.from(prevSet).sort((a, b) => a - b);
      } else {
        nextSel = [target];
      }
      handleSelectAnimFrame(target, nextSel);
    },
    [handleSelectAnimFrame]
  );

  const handleStepAnimFrame = useCallback(
    (delta: number) => {
      const framesArr = animFramesRef.current;
      if (framesArr.length <= 1) return;
      const cur = activeAnimFrameIdxRef.current;
      const next = animLoop
        ? (cur + delta + framesArr.length) % framesArr.length
        : clamp(cur + delta, 0, framesArr.length - 1);
      handleSelectAnimFrame(next);
    },
    [animLoop, handleSelectAnimFrame]
  );

  const handleAddBlankAnimFrame = useCallback(() => {
    const framesArr = [...animFramesRef.current];
    const curIdx = activeAnimFrameIdxRef.current;
    const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
    animIsPlayingRef.current = false;
    animPlaybackCacheRef.current = [];
    setAnimIsPlaying(false);
    commitActivePuppetIfNeeded();
    docEpochRef.current++;

    if (!wasPlaying) {
      flushLiveDocIntoAnimFrame(curIdx, framesArr, true);
    }

    const { w, h } = docSizeRef.current;
    const blank = createBlankAnimationFrame(w, h);
    blank.isBlankCel = true;
    const insertAt = curIdx + 1;
    framesArr.splice(insertAt, 0, blank);
    renderFrameThumbDataUrl(blank, w, h, 156, rigStateRef.current, insertAt, framesArr);

    animFramesRef.current = framesArr;
    loadAnimFrameIntoLiveDoc(framesArr, insertAt);
    setRigPoseOverride(null);
    activeAnimFrameIdxRef.current = insertAt;
    setActiveAnimFrameIdx(insertAt);
    selectedAnimFramesRef.current = [insertAt];
    setSelectedAnimFrames([insertAt]);
    setAnimFrames(framesArr);
    const syncedTracks = animTracksRef.current.map((t) => {
      if (t.id === activeAnimTrackIdRef.current) return { ...t, frames: framesArr };
      const tf = [...t.frames];
      tf.splice(insertAt, 0, createLazyBlankAnimationFrame(`sync-ins-${Date.now().toString(36)}`));
      return { ...t, frames: tf };
    });
    animTracksRef.current = syncedTracks;
    setAnimTracks(syncedTracks);
    recomputeAnimTrackOverlays(syncedTracks, activeAnimTrackIdRef.current, insertAt, rigStateRef.current);
    recomputeAnimOnionSkins(framesArr, insertAt, onionSkinSettingsRef.current);
    bumpRigRenderVersion();
    const ver = bumpThumbVersion();
    canvasRef.current?.redrawComposite(ver);
  }, [
    commitActivePuppetIfNeeded,
    flushLiveDocIntoAnimFrame,
    loadAnimFrameIntoLiveDoc,
    recomputeAnimTrackOverlays,
    recomputeAnimOnionSkins,
    bumpRigRenderVersion,
    bumpThumbVersion,
  ]);

  const handleDuplicateAnimFrame = useCallback(() => {
    const framesArr = [...animFramesRef.current];
    const curIdx = activeAnimFrameIdxRef.current;
    const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
    animIsPlayingRef.current = false;
    animPlaybackCacheRef.current = [];
    setAnimIsPlaying(false);
    commitActivePuppetIfNeeded();
    docEpochRef.current++;

    if (!wasPlaying) {
      flushLiveDocIntoAnimFrame(curIdx, framesArr, true);
    }

    const resolvedSrcIdx = resolveExposureFrameIndex(framesArr, curIdx);
    const src = framesArr[resolvedSrcIdx];
    if (!src) return;
    const dup = cloneAnimationFrame(src);
    dup.isBlankCel = src.isBlankCel;
    const { w, h } = docSizeRef.current;
    const insertAt = curIdx + 1;
    framesArr.splice(insertAt, 0, dup);
    renderFrameThumbDataUrl(dup, w, h, 156, rigStateRef.current, insertAt, framesArr);

    animFramesRef.current = framesArr;
    loadAnimFrameIntoLiveDoc(framesArr, insertAt);
    setRigPoseOverride(null);
    activeAnimFrameIdxRef.current = insertAt;
    setActiveAnimFrameIdx(insertAt);
    selectedAnimFramesRef.current = [insertAt];
    setSelectedAnimFrames([insertAt]);
    setAnimFrames(framesArr);
    const syncedTracks = animTracksRef.current.map((t) => {
      if (t.id === activeAnimTrackIdRef.current) return { ...t, frames: framesArr };
      const tf = [...t.frames];
      tf.splice(insertAt, 0, createLazyBlankAnimationFrame(`sync-dup-${Date.now().toString(36)}`));
      return { ...t, frames: tf };
    });
    animTracksRef.current = syncedTracks;
    setAnimTracks(syncedTracks);
    recomputeAnimTrackOverlays(syncedTracks, activeAnimTrackIdRef.current, insertAt, rigStateRef.current);
    recomputeAnimOnionSkins(framesArr, insertAt, onionSkinSettingsRef.current);
    bumpRigRenderVersion();
    const ver = bumpThumbVersion();
    canvasRef.current?.redrawComposite(ver);
  }, [
    commitActivePuppetIfNeeded,
    flushLiveDocIntoAnimFrame,
    loadAnimFrameIntoLiveDoc,
    recomputeAnimTrackOverlays,
    recomputeAnimOnionSkins,
    bumpRigRenderVersion,
    bumpThumbVersion,
  ]);

  const handleDeleteSelectedFrames = useCallback(
    (indicesOverride?: number[]) => {
      const framesArr = [...animFramesRef.current];
      if (framesArr.length === 0) return;
      const curIdx = activeAnimFrameIdxRef.current;
      const targets =
        indicesOverride && indicesOverride.length > 0
          ? indicesOverride
          : selectedAnimFramesRef.current.length > 0
          ? selectedAnimFramesRef.current
          : [curIdx];
      const sorted = Array.from(new Set(targets))
        .filter((i) => i >= 0 && i < framesArr.length)
        .sort((a, b) => a - b);
      if (sorted.length === 0) return;

      const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
      animIsPlayingRef.current = false;
      animPlaybackCacheRef.current = [];
      setAnimIsPlaying(false);
      commitActivePuppetIfNeeded();
      docEpochRef.current++;

      if (!wasPlaying) {
        flushLiveDocIntoAnimFrame(curIdx, framesArr, true);
      }

      const delSet = new Set(sorted);
      const { w, h } = docSizeRef.current;
      let nextFrames = framesArr.filter((_, i) => !delSet.has(i));
      if (nextFrames.length === 0) {
        const blank = createBlankAnimationFrame(w, h);
        blank.isBlankCel = true;
        renderFrameThumbDataUrl(blank, w, h, 156, rigStateRef.current, 0, [blank]);
        nextFrames = [blank];
      }

      const nextTracks = animTracksRef.current.map((t) => {
        if (t.id === activeAnimTrackIdRef.current) return { ...t, frames: nextFrames };
        let tf = t.frames.filter((_, i) => !delSet.has(i));
        if (tf.length === 0) tf = [createLazyBlankAnimationFrame(`reset-${Date.now().toString(36)}`)];
        while (tf.length < nextFrames.length) {
          tf.push(createLazyBlankAnimationFrame(`pad-${tf.length}-${Date.now().toString(36)}`));
        }
        return { ...t, frames: tf.slice(0, nextFrames.length) };
      });

      const nextIdx = clamp(sorted[0], 0, nextFrames.length - 1);
      animFramesRef.current = nextFrames;
      animTracksRef.current = nextTracks;
      setAnimTracks(nextTracks);
      loadAnimFrameIntoLiveDoc(nextFrames, nextIdx);
      setRigPoseOverride(null);
      rigPoseOverrideRef.current = null;
      activeAnimFrameIdxRef.current = nextIdx;
      setActiveAnimFrameIdx(nextIdx);
      selectedAnimFramesRef.current = [nextIdx];
      setSelectedAnimFrames([nextIdx]);
      setAnimFrames(nextFrames);

      if (animPlaybackRangeRef.current) {
        const r = animPlaybackRangeRef.current;
        const clampedS = clamp(r.start, 0, nextFrames.length - 1);
        const clampedE = clamp(r.end, clampedS, nextFrames.length - 1);
        const nextR = { start: clampedS, end: clampedE };
        animPlaybackRangeRef.current = nextR;
        setAnimPlaybackRange(nextR);
      }

      recomputeAnimTrackOverlays(nextTracks, activeAnimTrackIdRef.current, nextIdx, rigStateRef.current);
      recomputeAnimOnionSkins(nextFrames, nextIdx, onionSkinSettingsRef.current);
      bumpRigRenderVersion();
      const ver = bumpThumbVersion();
      canvasRef.current?.redrawComposite(ver);
      flashPenStatus(
        sorted.length > 1
          ? `Deleted ${sorted.length} frames`
          : framesArr.length === 1
          ? 'Reset frame to blank cel'
          : `Deleted Frame ${sorted[0] + 1}`
      );
    },
    [
      commitActivePuppetIfNeeded,
      flushLiveDocIntoAnimFrame,
      loadAnimFrameIntoLiveDoc,
      recomputeAnimTrackOverlays,
      recomputeAnimOnionSkins,
      bumpRigRenderVersion,
      bumpThumbVersion,
      flashPenStatus,
    ]
  );

  const handleDeleteAnimFrame = useCallback(
    (idx: number) => {
      handleDeleteSelectedFrames([idx]);
    },
    [handleDeleteSelectedFrames]
  );

  const handleMoveAnimFramesBlock = useCallback(
    (sourceIndices: number[], targetIndex: number, placement: 'before' | 'after') => {
      const framesArr = [...animFramesRef.current];
      if (framesArr.length <= 1) return;
      const sortedSrc = Array.from(new Set(sourceIndices))
        .filter((i) => i >= 0 && i < framesArr.length)
        .sort((a, b) => a - b);
      if (sortedSrc.length === 0 || sortedSrc.length >= framesArr.length) return;
      const target = clamp(targetIndex, 0, framesArr.length - 1);

      const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
      animIsPlayingRef.current = false;
      animPlaybackCacheRef.current = [];
      setAnimIsPlaying(false);
      commitActivePuppetIfNeeded();
      const curIdx = activeAnimFrameIdxRef.current;
      if (!wasPlaying) {
        flushLiveDocIntoAnimFrame(curIdx, framesArr, true);
      }

      const srcSet = new Set(sortedSrc);
      const destRaw = placement === 'before' ? target : target + 1;
      let removedBeforeDest = 0;
      for (const s of sortedSrc) {
        if (s < destRaw) removedBeforeDest++;
      }
      const insertAt = clamp(destRaw - removedBeforeDest, 0, framesArr.length - sortedSrc.length);
      const moved = sortedSrc.map((i) => framesArr[i]);
      const remaining = framesArr.filter((_, i) => !srcSet.has(i));
      remaining.splice(insertAt, 0, ...moved);

      const nextSel: number[] = [];
      for (let i = 0; i < moved.length; i++) nextSel.push(insertAt + i);
      const nextActive = nextSel[0] ?? insertAt;

      animFramesRef.current = remaining;
      loadAnimFrameIntoLiveDoc(remaining, nextActive);
      activeAnimFrameIdxRef.current = nextActive;
      setActiveAnimFrameIdx(nextActive);
      selectedAnimFramesRef.current = nextSel;
      setSelectedAnimFrames(nextSel);
      setAnimFrames(remaining);
      const syncedTracks = syncActiveTrackFrames(remaining);
      recomputeAnimTrackOverlays(syncedTracks, activeAnimTrackIdRef.current, nextActive, rigStateRef.current);
      recomputeAnimOnionSkins(remaining, nextActive, onionSkinSettingsRef.current);
      bumpRigRenderVersion();
      const ver = bumpThumbVersion();
      canvasRef.current?.redrawComposite(ver);
      flashPenStatus(
        `Moved ${moved.length} ${moved.length === 1 ? 'frame' : 'frames'} ${placement} F${target + 1}`
      );
    },
    [
      commitActivePuppetIfNeeded,
      flushLiveDocIntoAnimFrame,
      loadAnimFrameIntoLiveDoc,
      syncActiveTrackFrames,
      recomputeAnimTrackOverlays,
      recomputeAnimOnionSkins,
      bumpRigRenderVersion,
      bumpThumbVersion,
      flashPenStatus,
    ]
  );

  const handleCopySelectedFrames = useCallback(
    (indicesOverride?: number[]) => {
      const framesArr = [...animFramesRef.current];
      if (framesArr.length === 0) return;
      const curIdx = activeAnimFrameIdxRef.current;
      const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
      if (!wasPlaying) {
        flushLiveDocIntoAnimFrame(curIdx, framesArr, true);
      }
      const rawTargets =
        indicesOverride && indicesOverride.length > 0
          ? indicesOverride
          : selectedAnimFramesRef.current.length > 0
          ? selectedAnimFramesRef.current
          : [curIdx];
      const sorted = Array.from(new Set(rawTargets))
        .filter((i) => i >= 0 && i < framesArr.length)
        .sort((a, b) => a - b);
      if (sorted.length === 0) return;

      const { w, h } = docSizeRef.current;
      const copies: AnimationFrame[] = sorted.map((idx) => {
        const f = framesArr[idx];
        const srcIdx = f.isHeldExposure ? resolveExposureFrameIndex(framesArr, idx) : idx;
        const src = framesArr[srcIdx] ?? f;
        const cloned = cloneAnimationFrame(src);
        cloned.isHeldExposure = false;
        cloned.isBlankCel = src.isBlankCel;
        if (!cloned.thumbUrl) {
          renderFrameThumbDataUrl(cloned, w, h, 156, rigStateRef.current, idx, framesArr);
        }
        return cloned;
      });
      frameClipboardRef.current = copies;
      setCanPasteFrames(true);
      flashPenStatus(
        copies.length === 1
          ? `Copied Frame ${sorted[0] + 1}`
          : `Copied ${copies.length} frames — click Paste Before or Paste After`
      );
    },
    [flushLiveDocIntoAnimFrame, flashPenStatus]
  );

  const handlePasteFrames = useCallback(
    (placement: 'before' | 'after' = 'after', targetIdxOverride?: number) => {
      const clip = frameClipboardRef.current;
      if (!clip || clip.length === 0) {
        flashPenStatus('No copied frames — select frames & click Copy Frames first');
        return;
      }
      const framesArr = [...animFramesRef.current];
      const curIdx = activeAnimFrameIdxRef.current;
      const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
      animIsPlayingRef.current = false;
      animPlaybackCacheRef.current = [];
      setAnimIsPlaying(false);
      commitActivePuppetIfNeeded();
      docEpochRef.current++;

      if (!wasPlaying) {
        flushLiveDocIntoAnimFrame(curIdx, framesArr, true);
      }

      const target = clamp(targetIdxOverride ?? curIdx, 0, framesArr.length - 1);
      const insertAt = placement === 'before' ? target : target + 1;
      const { w, h } = docSizeRef.current;
      const pasted = clip.map((src, n) => {
        const c = cloneAnimationFrame(src, `paste-${Date.now().toString(36)}-${n}`);
        c.isBlankCel = src.isBlankCel;
        c.isHeldExposure = false;
        renderFrameThumbDataUrl(c, w, h, 156, rigStateRef.current, insertAt + n, framesArr);
        return c;
      });

      framesArr.splice(insertAt, 0, ...pasted);
      const syncedTracks = animTracksRef.current.map((t) => {
        if (t.id === activeAnimTrackIdRef.current) return { ...t, frames: framesArr };
        const tf = [...t.frames];
        const pad = pasted.map((_, n) =>
          createLazyBlankAnimationFrame(`sync-pst-${n}-${Date.now().toString(36)}`)
        );
        tf.splice(insertAt, 0, ...pad);
        return { ...t, frames: tf };
      });

      const nextSel = pasted.map((_, n) => insertAt + n);
      animFramesRef.current = framesArr;
      animTracksRef.current = syncedTracks;
      setAnimTracks(syncedTracks);
      loadAnimFrameIntoLiveDoc(framesArr, insertAt);
      setRigPoseOverride(null);
      rigPoseOverrideRef.current = null;
      activeAnimFrameIdxRef.current = insertAt;
      setActiveAnimFrameIdx(insertAt);
      selectedAnimFramesRef.current = nextSel;
      setSelectedAnimFrames(nextSel);
      setAnimFrames(framesArr);
      recomputeAnimTrackOverlays(syncedTracks, activeAnimTrackIdRef.current, insertAt, rigStateRef.current);
      recomputeAnimOnionSkins(framesArr, insertAt, onionSkinSettingsRef.current);
      bumpRigRenderVersion();
      const ver = bumpThumbVersion();
      canvasRef.current?.redrawComposite(ver);
      flashPenStatus(
        `Pasted ${pasted.length} ${pasted.length === 1 ? 'frame' : 'frames'} ${placement} F${target + 1}`
      );
    },
    [
      commitActivePuppetIfNeeded,
      flushLiveDocIntoAnimFrame,
      loadAnimFrameIntoLiveDoc,
      recomputeAnimTrackOverlays,
      recomputeAnimOnionSkins,
      bumpRigRenderVersion,
      bumpThumbVersion,
      flashPenStatus,
    ]
  );

  const handleClearAnimFrame = useCallback(() => {
    const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
    const framesArr = [...animFramesRef.current];
    const curIdx = activeAnimFrameIdxRef.current;
    animIsPlayingRef.current = false;
    animPlaybackCacheRef.current = [];
    setAnimIsPlaying(false);
    if (wasPlaying && framesArr[curIdx]) {
      loadAnimFrameIntoLiveDoc(framesArr, curIdx);
    }
    commitActivePuppetIfNeeded();
    docEpochRef.current++;
    pushUndo();

    if (framesArr[curIdx]) {
      framesArr[curIdx].isHeldExposure = false;
      framesArr[curIdx].isBlankCel = true;
    }

    const { w, h } = docSizeRef.current;
    for (const l of layersRef.current) {
      const c = layerCanvasesRef.current.get(l.id);
      const ctx = c?.getContext('2d');
      if (c && ctx) ctx.clearRect(0, 0, c.width, c.height);
    }
    puppetShapesRef.current = [];
    setPuppetShapes([]);
    setSelection(null);

    flushLiveDocIntoAnimFrame(curIdx, framesArr, true);
    if (framesArr[curIdx]) {
      framesArr[curIdx].isHeldExposure = false;
      framesArr[curIdx].isBlankCel = true;
    }
    renderFrameThumbDataUrl(framesArr[curIdx], w, h, 156, rigStateRef.current, curIdx, framesArr);
    animFramesRef.current = framesArr;
    setAnimFrames(framesArr);
    syncActiveTrackFrames(framesArr);
    const ver = bumpThumbVersion();
    canvasRef.current?.redrawComposite(ver);
  }, [
    loadAnimFrameIntoLiveDoc,
    commitActivePuppetIfNeeded,
    pushUndo,
    flushLiveDocIntoAnimFrame,
    syncActiveTrackFrames,
    bumpThumbVersion,
  ]);

  const handleMoveAnimFrame = useCallback(
    (idx: number, delta: -1 | 1) => {
      const framesArr = animFramesRef.current;
      const swapIdx = idx + delta;
      if (swapIdx < 0 || swapIdx >= framesArr.length) return;
      handleMoveAnimFramesBlock([idx], swapIdx, delta < 0 ? 'before' : 'after');
    },
    [handleMoveAnimFramesBlock]
  );

  const handleChangeAnimHoldFrames = useCallback((idx: number, hold: number) => {
    const framesArr = [...animFramesRef.current];
    if (!framesArr[idx]) return;
    framesArr[idx] = { ...framesArr[idx], holdFrames: clamp(Math.round(hold), 1, 12) };
    animFramesRef.current = framesArr;
    setAnimFrames(framesArr);
  }, []);

  const handleChangeOnionSkin = useCallback(
    (nextCfg: OnionSkinSettings) => {
      onionSkinSettingsRef.current = nextCfg;
      setOnionSkinSettings(nextCfg);
      if (animationModeRef.current) {
        recomputeAnimOnionSkins(animFramesRef.current, activeAnimFrameIdxRef.current, nextCfg);
      }
    },
    [recomputeAnimOnionSkins]
  );

  const handleImportPaintIntoFrame = useCallback(() => {
    const backup = paintWorkspaceBackupRef.current;
    if (!backup) return;
    const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
    animIsPlayingRef.current = false;
    animPlaybackCacheRef.current = [];
    setAnimIsPlaying(false);
    if (wasPlaying && animFramesRef.current[activeAnimFrameIdxRef.current]) {
      loadAnimFrameIntoLiveDoc(animFramesRef.current, activeAnimFrameIdxRef.current);
    }
    commitActivePuppetIfNeeded();
    docEpochRef.current++;
    pushUndo();

    const { w, h } = docSizeRef.current;
    const clonedCanvases = cloneCanvasMap(backup.canvases);
    const clonedLayers = backup.layers.map((l) => ({ ...l }));
    const clonedShapes = clonePuppetShapes(backup.puppetShapes);
    const clonedTape = cloneTapeStrips(backup.tapeStrips);

    for (const l of clonedLayers) {
      const c = clonedCanvases.get(l.id);
      if (!c) {
        clonedCanvases.set(l.id, createOffscreenCanvas(w, h));
      } else if (c.width !== w || c.height !== h) {
        const resized = createOffscreenCanvas(w, h);
        const rctx = resized.getContext('2d');
        if (rctx) rctx.drawImage(c, 0, 0);
        clonedCanvases.set(l.id, resized);
      }
    }

    const framesArr = [...animFramesRef.current];
    const curIdx = activeAnimFrameIdxRef.current;
    const target = framesArr[curIdx];
    if (!target) return;
    target.isHeldExposure = false;
    target.isBlankCel = false;
    target.layers = clonedLayers;
    target.activeLayerId = backup.activeLayerId;
    target.canvases = clonedCanvases;
    target.puppetShapes = clonedShapes;
    target.tapeStrips = clonedTape;
    target.dirtyFlat = true;
    renderFrameThumbDataUrl(target, w, h, 156, rigStateRef.current, curIdx, framesArr);

    loadAnimFrameIntoLiveDoc(framesArr, curIdx);
    animFramesRef.current = framesArr;
    setAnimFrames(framesArr);
    syncActiveTrackFrames(framesArr);
    recomputeAnimOnionSkins(framesArr, curIdx, onionSkinSettingsRef.current);
    const ver = bumpThumbVersion();
    canvasRef.current?.redrawComposite(ver);
  }, [
    commitActivePuppetIfNeeded,
    pushUndo,
    loadAnimFrameIntoLiveDoc,
    syncActiveTrackFrames,
    recomputeAnimOnionSkins,
    bumpThumbVersion,
  ]);

  const handleToggleAnimationMode = useCallback(() => {
    if (isPhotoshopHost) return;
    const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
    animIsPlayingRef.current = false;
    animPlaybackCacheRef.current = [];
    setAnimIsPlaying(false);
    commitActivePuppetIfNeeded();
    docEpochRef.current++;
    setSelection(null);
    setTransformSession(null);

    if (!animationModeRef.current) {
      paintWorkspaceBackupRef.current = {
        layers: layersRef.current.map((l) => ({ ...l })),
        activeLayerId: activeLayerIdRef.current,
        canvases: layerCanvasesRef.current,
        puppetShapes: [...puppetShapesRef.current],
        tapeStrips: [...tapeStripsRef.current],
        undoStack: [...undoStackRef.current],
        redoStack: [...redoStackRef.current],
        docSize: { ...docSizeRef.current },
      };

      const curDoc = docSizeRef.current;
      let framesToLoad: AnimationFrame[];
      let tracksToLoad: AnimationTimelineTrack[];
      let activeTrackToLoad = 'track-main';
      let idxToLoad = 0;
      let rigToLoad: AnimationRigState = createEmptyRigState(curDoc.w, curDoc.h);

      let playbackRangeToLoad: { start: number; end: number } | null = null;

      if (
        animWorkspaceBackupRef.current &&
        animWorkspaceBackupRef.current.frames.length > 0 &&
        animWorkspaceBackupRef.current.docSize.w === curDoc.w &&
        animWorkspaceBackupRef.current.docSize.h === curDoc.h
      ) {
        framesToLoad = animWorkspaceBackupRef.current.frames;
        idxToLoad = clamp(animWorkspaceBackupRef.current.activeIndex, 0, framesToLoad.length - 1);
        rigToLoad = animWorkspaceBackupRef.current.rigState ?? createEmptyRigState(curDoc.w, curDoc.h);
        playbackRangeToLoad = animWorkspaceBackupRef.current.playbackRange ?? null;
        tracksToLoad =
          animWorkspaceBackupRef.current.tracks && animWorkspaceBackupRef.current.tracks.length > 0
            ? animWorkspaceBackupRef.current.tracks
            : [
                {
                  id: 'track-main',
                  name: 'Main',
                  visible: true,
                  opacity: 100,
                  locked: false,
                  frames: framesToLoad,
                },
              ];
        activeTrackToLoad = animWorkspaceBackupRef.current.activeTrackId ?? tracksToLoad[0].id;
      } else {
        const f1 = createBlankAnimationFrame(curDoc.w, curDoc.h);
        f1.isBlankCel = true;
        framesToLoad = createTimelineFrames(curDoc.w, curDoc.h, DEFAULT_TIMELINE_FRAMES, f1);
        renderFrameThumbDataUrl(f1, curDoc.w, curDoc.h, 156, rigToLoad, 0, framesToLoad);
        tracksToLoad = [
          {
            id: 'track-main',
            name: 'Main',
            visible: true,
            opacity: 100,
            locked: false,
            frames: framesToLoad,
          },
        ];
        activeTrackToLoad = 'track-main';
        idxToLoad = 0;
        playbackRangeToLoad = null;
      }

      rigStateRef.current = rigToLoad;
      setRigState(rigToLoad);
      setRigPoseOverride(null);
      rigPoseOverrideRef.current = null;
      animFramesRef.current = framesToLoad;
      animTracksRef.current = tracksToLoad;
      activeAnimTrackIdRef.current = activeTrackToLoad;
      activeAnimFrameIdxRef.current = idxToLoad;
      selectedAnimFramesRef.current = [idxToLoad];
      setSelectedAnimFrames([idxToLoad]);
      animPlaybackRangeRef.current = playbackRangeToLoad;
      setAnimPlaybackRange(playbackRangeToLoad);
      setAnimFrames(framesToLoad);
      setAnimTracks(tracksToLoad);
      setActiveAnimTrackId(activeTrackToLoad);
      setActiveAnimFrameIdx(idxToLoad);
      loadAnimFrameIntoLiveDoc(framesToLoad, idxToLoad);
      setAnimationMode(true);
      animationModeRef.current = true;
      recomputeAnimTrackOverlays(tracksToLoad, activeTrackToLoad, idxToLoad, rigToLoad);
      recomputeAnimOnionSkins(framesToLoad, idxToLoad, onionSkinSettingsRef.current);
      bumpRigRenderVersion();
      const ver = bumpThumbVersion();
      requestAnimationFrame(() => {
        canvasRef.current?.redrawComposite(ver);
        canvasRef.current?.fitToScreen();
      });
    } else {
      const framesArr = [...animFramesRef.current];
      const curIdx = activeAnimFrameIdxRef.current;
      if (!wasPlaying) {
        flushLiveDocIntoAnimFrame(curIdx, framesArr, true);
      }
      const syncedTracks = syncActiveTrackFrames(framesArr);
      animWorkspaceBackupRef.current = {
        frames: framesArr,
        tracks: syncedTracks,
        activeTrackId: activeAnimTrackIdRef.current,
        activeIndex: curIdx,
        playbackRange: animPlaybackRangeRef.current,
        docSize: { ...docSizeRef.current },
        rigState: rigStateRef.current,
      };

      const paintBackup = paintWorkspaceBackupRef.current;
      if (paintBackup) {
        layerCanvasesRef.current = paintBackup.canvases;
        layersRef.current = paintBackup.layers;
        activeLayerIdRef.current = paintBackup.activeLayerId;
        setLayers(paintBackup.layers);
        setActiveLayerId(paintBackup.activeLayerId);
        puppetShapesRef.current = paintBackup.puppetShapes;
        setPuppetShapes(paintBackup.puppetShapes);
        tapeStripsRef.current = paintBackup.tapeStrips;
        setTapeStrips(paintBackup.tapeStrips);
        undoStackRef.current = paintBackup.undoStack;
        redoStackRef.current = paintBackup.redoStack;
        syncHistoryCounts();
      }
      setSmartRecordSession(null);
      setRigPoseOverride(null);
      setAnimTrackOverlays([]);
      setOnionSkins([]);
      setAnimationMode(false);
      animationModeRef.current = false;
      if (
        tool === 'bonePose' ||
        tool === 'boneAdd' ||
        tool === 'boneReparent' ||
        tool === 'boneBind' ||
        tool === 'vectorShape' ||
        tool === 'liquidShape' ||
        tool === 'pointTweak'
      ) {
        setTool('brushTool');
      }
      const ver = bumpThumbVersion();
      requestAnimationFrame(() => {
        canvasRef.current?.redrawComposite(ver);
      });
    }
  }, [
    isPhotoshopHost,
    tool,
    commitActivePuppetIfNeeded,
    loadAnimFrameIntoLiveDoc,
    syncActiveTrackFrames,
    recomputeAnimTrackOverlays,
    recomputeAnimOnionSkins,
    bumpRigRenderVersion,
    bumpThumbVersion,
    flushLiveDocIntoAnimFrame,
    syncHistoryCounts,
  ]);

  const stopAnimationPlayback = useCallback(
    (finalIdx?: number) => {
      if (!animIsPlayingRef.current && animPlaybackCacheRef.current.length === 0) {
        setAnimIsPlaying(false);
        return;
      }
      animIsPlayingRef.current = false;
      animPlaybackCacheRef.current = [];
      const framesArr = animFramesRef.current;
      const idx =
        framesArr.length > 0
          ? clamp(finalIdx ?? activeAnimFrameIdxRef.current, 0, framesArr.length - 1)
          : 0;
      const targetFrame = framesArr[idx];
      if (targetFrame) {
        loadAnimFrameIntoLiveDoc(framesArr, idx);
        activeAnimFrameIdxRef.current = idx;
        setActiveAnimFrameIdx(idx);
        recomputeAnimOnionSkins(framesArr, idx, onionSkinSettingsRef.current);
        const ver = bumpThumbVersion();
        canvasRef.current?.redrawComposite(ver);
      }
      setAnimIsPlaying(false);
    },
    [loadAnimFrameIntoLiveDoc, recomputeAnimOnionSkins, bumpThumbVersion]
  );

  const handleToggleAnimPlay = useCallback(() => {
    if (isPhotoshopHost || !animationModeRef.current) return;
    if (animIsPlayingRef.current) {
      stopAnimationPlayback(activeAnimFrameIdxRef.current);
      return;
    }
    commitActivePuppetIfNeeded();
    setSelection(null);
    setTransformSession(null);
    const framesArr = animFramesRef.current;
    if (framesArr.length === 0) return;

    flushLiveDocIntoAnimFrame(activeAnimFrameIdxRef.current, framesArr, true);
    const { w, h } = docSizeRef.current;
    const { start: playStart, end: playEnd } = effectiveAnimPlayRangeRef.current;
    for (let fi = playStart; fi <= playEnd; fi++) {
      ensureFrameFlattened(framesArr[fi], w, h, rigStateRef.current, fi, framesArr);
    }
    let startIdx = activeAnimFrameIdxRef.current;
    if (startIdx < playStart || startIdx > playEnd || (!animLoop && startIdx >= playEnd)) {
      startIdx = playStart;
      activeAnimFrameIdxRef.current = playStart;
      setActiveAnimFrameIdx(playStart);
    }
    const cfg = {
      docW: w,
      docH: h,
      paperVisible,
      canvasTextureEnabled: canvasTextureEnabledRef.current,
      canvasTextureScale: canvasTextureScaleRef.current,
      wetPaper: wetPaperRef.current,
      settings: settingsRef.current,
      rig: rigStateRef.current,
      tracks: syncActiveTrackFrames(framesArr),
      activeTrackId: activeAnimTrackIdRef.current,
      startFrameIndex: playStart,
      endFrameIndex: playEnd,
    };
    const cachedFrames = renderAnimationPlaybackFrames(framesArr, cfg);
    animPlaybackCacheRef.current = cachedFrames;
    if (cachedFrames[startIdx]) {
      canvasRef.current?.paintPlaybackFrame(cachedFrames[startIdx]);
    }
    setAnimFrames([...framesArr]);
    animIsPlayingRef.current = true;
    setAnimIsPlaying(true);
  }, [
    isPhotoshopHost,
    stopAnimationPlayback,
    commitActivePuppetIfNeeded,
    flushLiveDocIntoAnimFrame,
    syncActiveTrackFrames,
    animLoop,
    paperVisible,
  ]);

  // Moho-style Bone Rigging (IK/FK + Smart Bones) & Vector/Liquid Shape Callbacks
  const handleAddBone = useCallback(
    (head: Point2D, tail: Point2D, parentId: string | null) => {
      const len = Math.max(14, Math.hypot(tail.x - head.x, tail.y - head.y));
      const worldAngle = Math.atan2(tail.y - head.y, tail.x - head.x);
      const curRig = rigStateRef.current;
      const curFrame = activeAnimFrameIdxRef.current;
      const curPoses =
        rigPoseOverrideRef.current ??
        sampleBonePoseAtFrame(curRig.bones, curRig.boneKeyframes, curFrame);
      const evalMap = evaluateSkeleton(curRig.bones, curPoses, true);
      const validParent = parentId && evalMap.has(parentId) ? parentId : null;
      let restAngleRad = worldAngle;
      let localOffsetX = head.x;
      let localOffsetY = head.y;
      if (validParent) {
        const pEval = evalMap.get(validParent)!;
        restAngleRad = normalizeAngleRad(worldAngle - pEval.worldAngleRad);
        const dx = head.x - pEval.worldEnd.x;
        const dy = head.y - pEval.worldEnd.y;
        const cosA = Math.cos(-pEval.worldAngleRad);
        const sinA = Math.sin(-pEval.worldAngleRad);
        localOffsetX = dx * cosA - dy * sinA;
        localOffsetY = dx * sinA + dy * cosA;
      }
      const boneId = `bone-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const newNode: BoneNode = {
        id: boneId,
        name: `Bone ${curRig.bones.length + 1}`,
        parentId: validParent,
        x: head.x,
        y: head.y,
        localOffsetX,
        localOffsetY,
        restAngleRad,
        length: len,
        color: '#38bdf8',
        strength: 85,
        ikEnabled: true,
        minAngleDeg: -180,
        maxAngleDeg: 180,
        pinned: false,
      };
      const nextRig: AnimationRigState = {
        ...curRig,
        bones: [...curRig.bones, newNode],
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      setSelectedBoneId(boneId);
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const upsertBoneKeyframeAtFrame = useCallback(
    (frame: number, poses: Record<string, BonePoseTransform>, easing?: BoneInterpolation) => {
      const curRig = rigStateRef.current;
      const existing = curRig.boneKeyframes.find((k) => k.frame === frame);
      const clonedPoses: Record<string, BonePoseTransform> = {};
      for (const b of curRig.bones) {
        clonedPoses[b.id] = { ...(poses[b.id] ?? { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 }) };
      }
      const nextKeys = [
        ...curRig.boneKeyframes.filter((k) => k.frame !== frame),
        {
          frame,
          easing: easing ?? existing?.easing ?? 'linear',
          poses: clonedPoses,
        },
      ].sort((a, b) => a.frame - b.frame);
      const nextRig: AnimationRigState = {
        ...curRig,
        boneKeyframes: nextKeys,
        boneStopFrame:
          curRig.boneStopFrame !== null && curRig.boneStopFrame !== undefined && frame > curRig.boneStopFrame
            ? null
            : curRig.boneStopFrame,
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
    },
    []
  );

  const handleUpdateBonePoseLive = useCallback(
    (nextPoses: Record<string, BonePoseTransform>, commitKey: boolean) => {
      const rec = smartRecordSessionRef.current;
      const guardedPoses: Record<string, BonePoseTransform> = { ...nextPoses };
      if (rec) {
        guardedPoses[rec.boneId] = {
          ...(guardedPoses[rec.boneId] ?? { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 }),
          rotationRad: (rec.targetAngleDeg * Math.PI) / 180,
        };
      }
      rigPoseOverrideRef.current = guardedPoses;
      setRigPoseOverride(guardedPoses);
      bumpRigRenderVersion();

      if (commitKey) {
        if (rec) {
          const offsets: SmartBoneOffsetTarget[] = [];
          for (const b of rigStateRef.current.bones) {
            if (b.id === rec.boneId) continue;
            const p = guardedPoses[b.id];
            if (
              p &&
              (Math.abs(p.rotationRad) > 0.005 ||
                Math.abs(p.tx ?? 0) > 0.5 ||
                Math.abs(p.ty ?? 0) > 0.5)
            ) {
              offsets.push({
                boneId: b.id,
                dRotationRad: p.rotationRad,
                dTx: p.tx,
                dTy: p.ty,
              });
            }
          }
          setSmartRecordSession((prev) =>
            prev ? { ...prev, secondaryBoneOffsets: offsets } : null
          );
          return;
        }
        const curFrame = activeAnimFrameIdxRef.current;
        const curRig = rigStateRef.current;
        const hasKeyAtCur = curRig.boneKeyframes.some((k) => k.frame === curFrame);
        if (autoKeyframeRef.current || hasKeyAtCur) {
          if (curFrame > 0 && curRig.boneKeyframes.length === 0) {
            const restPoses: Record<string, BonePoseTransform> = {};
            for (const b of curRig.bones) {
              restPoses[b.id] = { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 };
            }
            upsertBoneKeyframeAtFrame(0, restPoses);
          }
          upsertBoneKeyframeAtFrame(curFrame, guardedPoses);
          rigPoseOverrideRef.current = null;
          setRigPoseOverride(null);
        }
      }
    },
    [bumpRigRenderVersion, upsertBoneKeyframeAtFrame]
  );

  const handleReparentBone = useCallback(
    (childId: string, newParentId: string | null) => {
      const curRig = rigStateRef.current;
      if (childId === newParentId) return;
      // Prevent cyclic hierarchy
      let ancestor = newParentId;
      while (ancestor) {
        if (ancestor === childId) {
          flashPenStatus('Cannot parent a bone to its own child');
          return;
        }
        ancestor = curRig.bones.find((b) => b.id === ancestor)?.parentId ?? null;
      }
      const curFrame = activeAnimFrameIdxRef.current;
      const curPoses =
        rigPoseOverrideRef.current ??
        sampleBonePoseAtFrame(curRig.bones, curRig.boneKeyframes, curFrame);
      const evalMap = evaluateSkeleton(curRig.bones, curPoses, true);
      const childEval = evalMap.get(childId);
      if (!childEval) return;
      let restAngleRad = childEval.worldAngleRad;
      let localOffsetX = childEval.worldStart.x;
      let localOffsetY = childEval.worldStart.y;
      if (newParentId) {
        const pEval = evalMap.get(newParentId);
        if (pEval) {
          restAngleRad = normalizeAngleRad(childEval.worldAngleRad - pEval.worldAngleRad);
          const dx = childEval.worldStart.x - pEval.worldEnd.x;
          const dy = childEval.worldStart.y - pEval.worldEnd.y;
          const cosA = Math.cos(-pEval.worldAngleRad);
          const sinA = Math.sin(-pEval.worldAngleRad);
          localOffsetX = dx * cosA - dy * sinA;
          localOffsetY = dx * sinA + dy * cosA;
        }
      }
      const nextBones = curRig.bones.map((b) =>
        b.id === childId
          ? { ...b, parentId: newParentId, localOffsetX, localOffsetY, restAngleRad }
          : b
      );
      const nextRig: AnimationRigState = { ...curRig, bones: nextBones };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion, flashPenStatus]
  );

  const handleBindAtPoint = useCallback(
    (boneId: string | null, docPt: Point2D) => {
      const curRig = rigStateRef.current;
      const curFrame = activeAnimFrameIdxRef.current;
      const curPoses =
        rigPoseOverrideRef.current ??
        sampleBonePoseAtFrame(curRig.bones, curRig.boneKeyframes, curFrame);
      const evalMap = evaluateSkeleton(curRig.bones, curPoses, true);
      const smartEval = evaluateSmartBoneDrivers(curRig.bones, curPoses);
      const evalVectors = evaluateVectorsAtFrame(curRig, curFrame, evalMap, smartEval);

      // Check if clicking inside a Vector/Liquid shape -> bind shape to selected bone
      for (let i = evalVectors.length - 1; i >= 0; i--) {
        const sh = evalVectors[i];
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const a of sh.anchors) {
          minX = Math.min(minX, a.x);
          minY = Math.min(minY, a.y);
          maxX = Math.max(maxX, a.x);
          maxY = Math.max(maxY, a.y);
        }
        if (docPt.x >= minX - 12 && docPt.x <= maxX + 12 && docPt.y >= minY - 12 && docPt.y <= maxY + 12) {
          const nextShapes = curRig.vectorShapes.map((v) =>
            v.id === sh.id ? { ...v, boundBoneId: boneId } : v
          );
          const nextRig: AnimationRigState = { ...curRig, vectorShapes: nextShapes };
          rigStateRef.current = nextRig;
          setRigState(nextRig);
          setSelectedVectorShapeId(sh.id);
          bumpRigRenderVersion();
          flashPenStatus(boneId ? `Bound ${sh.name} to Bone` : `Unbound ${sh.name}`);
          return;
        }
      }

      // Otherwise bind active layer (Layer Bind <-> Flexi-Bind)
      const layerId = activeLayerIdRef.current;
      const curBinding = curRig.layerBindings[layerId] ?? { layerId, mode: 'none', boneId: null };
      const nextBinding: LayerRigBinding = boneId
        ? curBinding.mode === 'layer' && curBinding.boneId === boneId
          ? { layerId, mode: 'flexi', boneId: null }
          : { layerId, mode: 'layer', boneId }
        : { layerId, mode: 'none', boneId: null };
      const nextRig: AnimationRigState = {
        ...curRig,
        layerBindings: { ...curRig.layerBindings, [layerId]: nextBinding },
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
      flashPenStatus(
        nextBinding.mode === 'flexi'
          ? 'Layer set to Flexi-Bind (Smooth Skinning)'
          : nextBinding.mode === 'layer'
          ? 'Layer Bound to Selected Bone'
          : 'Layer Unbound'
      );
    },
    [bumpRigRenderVersion, flashPenStatus]
  );

  const handleCreateVectorShape = useCallback(
    (anchors: PenAnchor[], closed: boolean, isLiquid: boolean) => {
      const curRig = rigStateRef.current;
      const layerId = activeLayerIdRef.current;
      const activeBinding = curRig.layerBindings[layerId];
      const defaultBoneId =
        selectedBoneId ?? (activeBinding?.mode === 'layer' ? activeBinding.boneId : null);
      const id = `vec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const item: VectorShapeItem = {
        id,
        name: isLiquid ? `Liquid ${curRig.vectorShapes.length + 1}` : `Shape ${curRig.vectorShapes.length + 1}`,
        layerId,
        anchors,
        closed,
        fillEnabled: true,
        fillColor: rgbToHex(fgColor),
        strokeEnabled: !isLiquid,
        strokeColor: '#141418',
        strokeWidth: 3,
        opacity: settingsRef.current.opacity,
        painterlyStyle: 'clean',
        isLiquid,
        liquidGroupId: 'liquid-1',
        liquidMode: 'add',
        liquidSmoothness: 14,
        boundBoneId: defaultBoneId ?? null,
        startFrame: activeAnimFrameIdxRef.current,
        order: ++vectorOrderRef.current,
      };
      const nextRig: AnimationRigState = {
        ...curRig,
        vectorShapes: [...curRig.vectorShapes, item],
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      setSelectedVectorShapeId(id);
      bumpRigRenderVersion();
    },
    [fgColor, selectedBoneId, bumpRigRenderVersion]
  );

  const handleUpdateVectorAnchors = useCallback(
    (shapeId: string, anchors: PenAnchor[], commitKey: boolean) => {
      const curRig = rigStateRef.current;
      const curFrame = activeAnimFrameIdxRef.current;
      const rec = smartRecordSessionRef.current;

      // Updating base shape directly during Smart Record or Frame 0 (when unkeyed), otherwise keyframe
      if (rec || (curFrame === 0 && curRig.vectorKeyframes.length === 0)) {
        const nextShapes = curRig.vectorShapes.map((s) =>
          s.id === shapeId ? { ...s, anchors } : s
        );
        const nextRig: AnimationRigState = { ...curRig, vectorShapes: nextShapes };
        rigStateRef.current = nextRig;
        setRigState(nextRig);
        bumpRigRenderVersion();
        return;
      }

      const existingKey = curRig.vectorKeyframes.find((k) => k.frame === curFrame);
      const shouldKey = Boolean(existingKey) || (commitKey && autoKeyframeRef.current);

      if (shouldKey) {
        let baseKeys = [...curRig.vectorKeyframes];
        // Auto-seed Frame 0 start keyframe so morphing animates smoothly from F1 -> curFrame
        if (curFrame > 0 && !baseKeys.some((k) => Boolean(k.shapes[shapeId]))) {
          const baseShape = curRig.vectorShapes.find((s) => s.id === shapeId);
          if (baseShape) {
            const key0 = baseKeys.find((k) => k.frame === 0);
            baseKeys = [
              ...baseKeys.filter((k) => k.frame !== 0),
              {
                frame: 0,
                easing: key0?.easing ?? ('linear' as BoneInterpolation),
                shapes: {
                  ...(key0?.shapes ?? {}),
                  [shapeId]: {
                    ...(key0?.shapes[shapeId] ?? {}),
                    anchors: baseShape.anchors.map((a) => ({ ...a })),
                    fillColor: baseShape.fillColor,
                    strokeColor: baseShape.strokeColor,
                    opacity: baseShape.opacity,
                    liquidSmoothness: baseShape.liquidSmoothness,
                  },
                },
              },
            ];
          }
        }
        const nextShapesPose: Record<string, VectorShapePoseSnapshot> = {
          ...(existingKey?.shapes ?? {}),
          [shapeId]: {
            ...(existingKey?.shapes[shapeId] ?? {}),
            anchors: anchors.map((a) => ({ ...a })),
          },
        };
        const nextKeys = [
          ...baseKeys.filter((k) => k.frame !== curFrame),
          {
            frame: curFrame,
            easing: existingKey?.easing ?? ('linear' as BoneInterpolation),
            shapes: nextShapesPose,
          },
        ].sort((a, b) => a.frame - b.frame);
        const nextRig: AnimationRigState = {
          ...curRig,
          vectorKeyframes: nextKeys,
          vectorShapes: curRig.vectorShapes.map((s) =>
            s.id === shapeId ? { ...s, stoppedAfterKey: false } : s
          ),
        };
        rigStateRef.current = nextRig;
        setRigState(nextRig);
      } else {
        const nextShapes = curRig.vectorShapes.map((s) =>
          s.id === shapeId ? { ...s, anchors } : s
        );
        const nextRig: AnimationRigState = { ...curRig, vectorShapes: nextShapes };
        rigStateRef.current = nextRig;
        setRigState(nextRig);
      }
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const handleUpdateBone = useCallback(
    (boneId: string, patch: Partial<BoneNode>) => {
      const curRig = rigStateRef.current;
      const nextRig: AnimationRigState = {
        ...curRig,
        bones: curRig.bones.map((b) => (b.id === boneId ? { ...b, ...patch } : b)),
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const handleResetBonePose = useCallback(
    (boneId: string) => {
      const curRig = rigStateRef.current;
      const curFrame = activeAnimFrameIdxRef.current;
      const poses =
        rigPoseOverrideRef.current ??
        sampleBonePoseAtFrame(curRig.bones, curRig.boneKeyframes, curFrame);
      poses[boneId] = { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 };
      upsertBoneKeyframeAtFrame(curFrame, poses);
      setRigPoseOverride(null);
      bumpRigRenderVersion();
    },
    [upsertBoneKeyframeAtFrame, bumpRigRenderVersion]
  );

  const handleDeleteBone = useCallback(
    (boneId: string) => {
      const curRig = rigStateRef.current;
      const nextBones = curRig.bones
        .filter((b) => b.id !== boneId)
        .map((b) => (b.parentId === boneId ? { ...b, parentId: null } : b));
      const nextRig: AnimationRigState = {
        ...curRig,
        bones: nextBones,
        vectorShapes: curRig.vectorShapes.map((s) =>
          s.boundBoneId === boneId ? { ...s, boundBoneId: null } : s
        ),
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      if (selectedBoneId === boneId) setSelectedBoneId(null);
      bumpRigRenderVersion();
    },
    [selectedBoneId, bumpRigRenderVersion]
  );

  const handleStartSmartBoneRecord = useCallback(
    (boneId: string, targetAngleDeg: number) => {
      const curRig = rigStateRef.current;
      const restSnapshot: Record<string, PenAnchor[]> = {};
      for (const s of curRig.vectorShapes) {
        restSnapshot[s.id] = s.anchors.map((a) => ({ ...a }));
      }
      const nextBones = curRig.bones.map((b) =>
        b.id === boneId
          ? {
              ...b,
              smartAction: {
                enabled: true,
                minDeg: b.smartAction?.minDeg ?? -180,
                maxDeg: b.smartAction?.maxDeg ?? 180,
                stops: b.smartAction?.stops ?? [],
              },
            }
          : b
      );
      const nextRig: AnimationRigState = { ...curRig, bones: nextBones };
      rigStateRef.current = nextRig;
      setRigState(nextRig);

      const curPoses = sampleBonePoseAtFrame(
        nextBones,
        nextRig.boneKeyframes,
        activeAnimFrameIdxRef.current
      );
      curPoses[boneId] = {
        ...(curPoses[boneId] ?? { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 }),
        rotationRad: (targetAngleDeg * Math.PI) / 180,
      };
      rigPoseOverrideRef.current = curPoses;
      setRigPoseOverride(curPoses);
      const stopId = `sb-${Date.now().toString(36)}`;
      setSmartRecordSession({
        boneId,
        stopId,
        targetAngleDeg,
        restSnapshot,
        secondaryBoneOffsets: [],
      });
      setTool('pointTweak');
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const handleFinishSmartBoneRecord = useCallback(() => {
    const rec = smartRecordSessionRef.current;
    if (!rec) return;
    const curRig = rigStateRef.current;
    const vectorMorphs: SmartBoneVectorMorphTarget[] = [];
    const restoredShapes = curRig.vectorShapes.map((sh) => {
      const base = rec.restSnapshot[sh.id];
      if (!base || base.length !== sh.anchors.length) return sh;
      const anchorDeltas: SmartBoneVectorMorphTarget['anchorDeltas'] = [];
      let changed = false;
      for (let i = 0; i < base.length; i++) {
        const b = base[i];
        const c = sh.anchors[i];
        const d = {
          dx: c.x - b.x,
          dy: c.y - b.y,
          dInX: c.inX - b.inX,
          dInY: c.inY - b.inY,
          dOutX: c.outX - b.outX,
          dOutY: c.outY - b.outY,
        };
        if (
          Math.abs(d.dx) > 0.2 ||
          Math.abs(d.dy) > 0.2 ||
          Math.abs(d.dInX) > 0.2 ||
          Math.abs(d.dInY) > 0.2 ||
          Math.abs(d.dOutX) > 0.2 ||
          Math.abs(d.dOutY) > 0.2
        ) {
          changed = true;
        }
        anchorDeltas.push(d);
      }
      if (changed) {
        vectorMorphs.push({ shapeId: sh.id, anchorDeltas });
      }
      return { ...sh, anchors: base.map((a) => ({ ...a })) };
    });

    const nextBones = curRig.bones.map((b) => {
      if (b.id !== rec.boneId) return b;
      const existingStops = b.smartAction?.stops ?? [];
      const filtered = existingStops.filter(
        (s) => Math.abs(s.angleDeg - rec.targetAngleDeg) > 4
      );
      const nextStops = [
        ...filtered,
        {
          id: rec.stopId,
          angleDeg: rec.targetAngleDeg,
          vectorMorphs,
          boneOffsets: rec.secondaryBoneOffsets ?? [],
          layerSwitches: [],
        },
      ].sort((a, b2) => a.angleDeg - b2.angleDeg);
      return {
        ...b,
        smartAction: {
          enabled: true,
          minDeg: b.smartAction?.minDeg ?? -180,
          maxDeg: b.smartAction?.maxDeg ?? 180,
          stops: nextStops,
        },
      };
    });

    const nextRig: AnimationRigState = {
      ...curRig,
      bones: nextBones,
      vectorShapes: restoredShapes,
    };
    rigStateRef.current = nextRig;
    setRigState(nextRig);
    setSmartRecordSession(null);
    rigPoseOverrideRef.current = null;
    setRigPoseOverride(null);
    bumpRigRenderVersion();
  }, [bumpRigRenderVersion]);

  const handleCancelSmartBoneRecord = useCallback(() => {
    const rec = smartRecordSessionRef.current;
    if (!rec) return;
    const curRig = rigStateRef.current;
    const restoredShapes = curRig.vectorShapes.map((sh) => {
      const base = rec.restSnapshot[sh.id];
      return base ? { ...sh, anchors: base.map((a) => ({ ...a })) } : sh;
    });
    const nextRig: AnimationRigState = { ...curRig, vectorShapes: restoredShapes };
    rigStateRef.current = nextRig;
    setRigState(nextRig);
    setSmartRecordSession(null);
    rigPoseOverrideRef.current = null;
    setRigPoseOverride(null);
    bumpRigRenderVersion();
  }, [bumpRigRenderVersion]);

  const handleDeleteSmartStop = useCallback(
    (boneId: string, stopId: string) => {
      const curRig = rigStateRef.current;
      const nextBones = curRig.bones.map((b) =>
        b.id === boneId && b.smartAction
          ? {
              ...b,
              smartAction: {
                ...b.smartAction,
                stops: b.smartAction.stops.filter((s) => s.id !== stopId),
              },
            }
          : b
      );
      const nextRig: AnimationRigState = { ...curRig, bones: nextBones };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const handleUpdateVectorShape = useCallback(
    (shapeId: string, patch: Partial<VectorShapeItem>) => {
      const curRig = rigStateRef.current;
      const nextRig: AnimationRigState = {
        ...curRig,
        vectorShapes: curRig.vectorShapes.map((s) => (s.id === shapeId ? { ...s, ...patch } : s)),
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const handleBakeVectorShapeToLayer = useCallback(
    (shapeId: string) => {
      const curRig = rigStateRef.current;
      const shape = curRig.vectorShapes.find((s) => s.id === shapeId);
      if (!shape) return;
      const layerCanvas = ensureLayerCanvas(shape.layerId);
      const ctx = layerCanvas.getContext('2d');
      if (!ctx) return;
      pushUndo();
      const curFrame = activeAnimFrameIdxRef.current;
      const curPoses =
        rigPoseOverrideRef.current ??
        sampleBonePoseAtFrame(curRig.bones, curRig.boneKeyframes, curFrame);
      const evalMap = evaluateSkeleton(curRig.bones, curPoses, true);
      const smartEval = evaluateSmartBoneDrivers(curRig.bones, curPoses);
      const evaluated = evaluateVectorsAtFrame(curRig, curFrame, evalMap, smartEval).filter(
        (v) => v.id === shapeId
      );
      renderVectorAndLiquidShapesForLayer(
        ctx,
        evaluated,
        shape.layerId,
        docSizeRef.current.w,
        docSizeRef.current.h
      );
      const nextRig: AnimationRigState = {
        ...curRig,
        vectorShapes: curRig.vectorShapes.filter((s) => s.id !== shapeId),
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      if (selectedVectorShapeId === shapeId) setSelectedVectorShapeId(null);
      bumpThumbVersion();
      bumpRigRenderVersion();
      flashPenStatus('Baked vector shape onto paint layer');
    },
    [ensureLayerCanvas, pushUndo, selectedVectorShapeId, bumpThumbVersion, bumpRigRenderVersion, flashPenStatus]
  );

  const handleDeleteVectorShape = useCallback(
    (shapeId: string) => {
      const curRig = rigStateRef.current;
      const nextRig: AnimationRigState = {
        ...curRig,
        vectorShapes: curRig.vectorShapes.filter((s) => s.id !== shapeId),
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      if (selectedVectorShapeId === shapeId) setSelectedVectorShapeId(null);
      bumpRigRenderVersion();
    },
    [selectedVectorShapeId, bumpRigRenderVersion]
  );

  const handleUpdateLayerBinding = useCallback(
    (layerId: string, binding: LayerRigBinding) => {
      const curRig = rigStateRef.current;
      const nextRig: AnimationRigState = {
        ...curRig,
        layerBindings: { ...curRig.layerBindings, [layerId]: binding },
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const handleUpdateLayerEffects = useCallback(
    (layerId: string, effects: LayerEffects) => {
      const curRig = rigStateRef.current;
      const nextRig: AnimationRigState = {
        ...curRig,
        layerEffects: { ...curRig.layerEffects, [layerId]: effects },
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const handleAddBoneKeyframe = useCallback(
    (frameIdx: number) => {
      const curRig = rigStateRef.current;
      const poses =
        rigPoseOverrideRef.current ??
        sampleBonePoseAtFrame(curRig.bones, curRig.boneKeyframes, frameIdx);
      upsertBoneKeyframeAtFrame(frameIdx, poses);
      bumpRigRenderVersion();
    },
    [upsertBoneKeyframeAtFrame, bumpRigRenderVersion]
  );

  const handleDeleteBoneKeyframe = useCallback(
    (frameIdx: number) => {
      const curRig = rigStateRef.current;
      const nextRig: AnimationRigState = {
        ...curRig,
        boneKeyframes: curRig.boneKeyframes.filter((k) => k.frame !== frameIdx),
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const handleCycleBoneInterpolation = useCallback(
    (frameIdx: number) => {
      const order: BoneInterpolation[] = ['linear', 'smooth', 'step'];
      const curRig = rigStateRef.current;
      const nextKeys = curRig.boneKeyframes.map((k) => {
        if (k.frame !== frameIdx) return k;
        const nextIdx = (order.indexOf(k.easing) + 1) % order.length;
        return { ...k, easing: order[nextIdx] };
      });
      const nextRig: AnimationRigState = { ...curRig, boneKeyframes: nextKeys };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const handleAddVectorKeyframe = useCallback(
    (frameIdx: number) => {
      const curRig = rigStateRef.current;
      const poses = sampleBonePoseAtFrame(curRig.bones, curRig.boneKeyframes, frameIdx);
      const evalMap = evaluateSkeleton(curRig.bones, poses, true);
      const smartEval = evaluateSmartBoneDrivers(curRig.bones, poses);
      const evalShapes = evaluateVectorsAtFrame(curRig, frameIdx, evalMap, smartEval, true);
      const shapes: Record<string, VectorShapePoseSnapshot> = {};
      for (const sh of evalShapes) {
        shapes[sh.id] = {
          anchors: sh.anchors.map((a) => ({ ...a })),
          fillColor: sh.fillColor,
          strokeColor: sh.strokeColor,
          opacity: sh.opacity,
          liquidSmoothness: sh.liquidSmoothness,
        };
      }
      const nextKeys = [
        ...curRig.vectorKeyframes.filter((k) => k.frame !== frameIdx),
        { frame: frameIdx, easing: 'linear' as const, shapes },
      ].sort((a, b) => a.frame - b.frame);
      const nextRig: AnimationRigState = {
        ...curRig,
        vectorKeyframes: nextKeys,
        vectorShapes: curRig.vectorShapes.map((s) => ({ ...s, stoppedAfterKey: false })),
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const handleDeleteVectorKeyframe = useCallback(
    (frameIdx: number) => {
      const curRig = rigStateRef.current;
      const nextRig: AnimationRigState = {
        ...curRig,
        vectorKeyframes: curRig.vectorKeyframes.filter((k) => k.frame !== frameIdx),
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const handleAddPuppetKeyframe = useCallback(
    (frameIdx: number) => {
      const curRig = rigStateRef.current;
      const shapesMap: Record<string, Point2D[]> = {};
      const activeSess = puppetSessionRef.current;
      if (activeSess) {
        shapesMap[activeSess.shapeId] = activeSess.currPoints.map((p) => ({ x: p.x, y: p.y }));
      }
      const updatedShapes = puppetShapesRef.current.map((ps) => {
        const isLive = activeSess && activeSess.shapeId === ps.id;
        const sampled = isLive ? null : samplePuppetPointsAtFrame(ps, curRig.puppetKeyframes, frameIdx, true);
        const pts = (
          isLive
            ? activeSess.currPoints
            : sampled ?? ps.restControlPoints ?? ps.controlPoints
        ).map((p) => ({ x: p.x, y: p.y }));
        shapesMap[ps.id] = pts;
        const nextRestPts = (
          ps.restControlPoints ??
          (isLive ? activeSess.origPoints : ps.controlPoints)
        ).map((p) => ({ x: p.x, y: p.y }));
        // If shape was previously baked on layerCanvas and not yet lifted out of layerCanvas, lift its cutout cleanly now
        if (!ps.restSrcCanvas) {
          const lc = layerCanvasesRef.current.get(ps.layerId);
          if (lc) {
            const baseOut = isLive
              ? activeSess.baseLayerCanvas
              : buildPuppetBaseLayer(
                  lc,
                  puppetShapesRef.current.filter((s) => s.layerId === ps.layerId),
                  ps
                ).baseCanvas;
            const lctx = lc.getContext('2d');
            if (lctx) {
              lctx.clearRect(0, 0, lc.width, lc.height);
              lctx.drawImage(baseOut, 0, 0);
            }
          }
        }
        return {
          ...ps,
          restOx: ps.restOx ?? (isLive ? activeSess.ox : ps.ox),
          restOy: ps.restOy ?? (isLive ? activeSess.oy : ps.oy),
          restSrcCanvas: ps.restSrcCanvas ?? (isLive ? activeSess.srcCanvas : ps.srcCanvas),
          restControlPoints: nextRestPts,
        };
      });
      if (Object.keys(shapesMap).length === 0) return;
      puppetShapesRef.current = updatedShapes;
      setPuppetShapes(updatedShapes);
      const srcIdx = resolveExposureFrameIndex(animFramesRef.current, frameIdx);
      const srcFr = animFramesRef.current[srcIdx];
      if (srcFr) {
        srcFr.puppetShapes = updatedShapes;
      }
      const existing = curRig.puppetKeyframes.find((k) => k.frame === frameIdx);
      const nextKeys: PuppetKeyframe[] = [
        ...curRig.puppetKeyframes.filter((k) => k.frame !== frameIdx),
        {
          frame: frameIdx,
          easing: existing?.easing ?? 'linear',
          shapes: { ...(existing?.shapes ?? {}), ...shapesMap },
        },
      ].sort((a, b) => a.frame - b.frame);
      const nextRig: AnimationRigState = { ...curRig, puppetKeyframes: nextKeys };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
      bumpThumbVersion();
    },
    [bumpRigRenderVersion, bumpThumbVersion]
  );

  const handleDeletePuppetKeyframe = useCallback(
    (frameIdx: number) => {
      const curRig = rigStateRef.current;
      const nextRig: AnimationRigState = {
        ...curRig,
        puppetKeyframes: curRig.puppetKeyframes.filter((k) => k.frame !== frameIdx),
      };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
      bumpThumbVersion();
    },
    [bumpRigRenderVersion, bumpThumbVersion]
  );

  const handleSetTimelineLength = useCallback(
    (nextCount: number) => {
      const targetCount = clamp(Math.round(nextCount), 1, 2000);
      const curFrames = [...animFramesRef.current];
      if (curFrames.length === 0 || targetCount === curFrames.length) return;
      const resizeList = (list: AnimationFrame[]): AnimationFrame[] => {
        if (targetCount > list.length) {
          const out = [...list];
          for (let i = list.length; i < targetCount; i++) {
            out.push(createLazyBlankAnimationFrame(`ext-${i}-${Date.now().toString(36)}`));
          }
          return out;
        }
        return list.slice(0, targetCount);
      };
      const nextFrames = resizeList(curFrames);
      let nextActiveIdx = activeAnimFrameIdxRef.current;
      if (nextActiveIdx >= targetCount) {
        nextActiveIdx = targetCount - 1;
        loadAnimFrameIntoLiveDoc(nextFrames, nextActiveIdx);
      }
      const nextTracks = animTracksRef.current.map((t) =>
        t.id === activeAnimTrackIdRef.current
          ? { ...t, frames: nextFrames }
          : { ...t, frames: resizeList(t.frames) }
      );
      animFramesRef.current = nextFrames;
      animTracksRef.current = nextTracks;
      activeAnimFrameIdxRef.current = nextActiveIdx;
      setAnimFrames(nextFrames);
      setAnimTracks(nextTracks);
      setActiveAnimFrameIdx(nextActiveIdx);
      recomputeAnimTrackOverlays(nextTracks, activeAnimTrackIdRef.current, nextActiveIdx, rigStateRef.current);
      recomputeAnimOnionSkins(nextFrames, nextActiveIdx, onionSkinSettingsRef.current);
      bumpThumbVersion();
    },
    [loadAnimFrameIntoLiveDoc, recomputeAnimTrackOverlays, recomputeAnimOnionSkins, bumpThumbVersion]
  );

  const handleMoveKeyframe = useCallback(
    (channel: 'bones' | 'vectors' | 'puppet', fromFrame: number, toFrame: number) => {
      const maxFrame = Math.max(0, animFramesRef.current.length - 1);
      const destFrame = clamp(Math.round(toFrame), 0, maxFrame);
      if (fromFrame === destFrame) return;
      const curRig = rigStateRef.current;
      if (channel === 'bones') {
        const src = curRig.boneKeyframes.find((k) => k.frame === fromFrame);
        if (!src) return;
        const nextKeys = [
          ...curRig.boneKeyframes.filter((k) => k.frame !== fromFrame && k.frame !== destFrame),
          { ...src, frame: destFrame },
        ].sort((a, b) => a.frame - b.frame);
        const nextRig: AnimationRigState = { ...curRig, boneKeyframes: nextKeys };
        rigStateRef.current = nextRig;
        setRigState(nextRig);
      } else if (channel === 'vectors') {
        const src = curRig.vectorKeyframes.find((k) => k.frame === fromFrame);
        if (!src) return;
        const nextKeys = [
          ...curRig.vectorKeyframes.filter((k) => k.frame !== fromFrame && k.frame !== destFrame),
          { ...src, frame: destFrame },
        ].sort((a, b) => a.frame - b.frame);
        const nextRig: AnimationRigState = { ...curRig, vectorKeyframes: nextKeys };
        rigStateRef.current = nextRig;
        setRigState(nextRig);
      } else {
        const src = curRig.puppetKeyframes.find((k) => k.frame === fromFrame);
        if (!src) return;
        const nextKeys = [
          ...curRig.puppetKeyframes.filter((k) => k.frame !== fromFrame && k.frame !== destFrame),
          { ...src, frame: destFrame },
        ].sort((a, b) => a.frame - b.frame);
        const nextRig: AnimationRigState = { ...curRig, puppetKeyframes: nextKeys };
        rigStateRef.current = nextRig;
        setRigState(nextRig);
      }
      bumpRigRenderVersion();
      bumpThumbVersion();
    },
    [bumpRigRenderVersion, bumpThumbVersion]
  );

  const handleHoldDrawingToCurrentFrame = useCallback(() => {
    if (isPhotoshopHost || !animationModeRef.current) return;
    const framesArr = [...animFramesRef.current];
    const curIdx = activeAnimFrameIdxRef.current;
    if (curIdx <= 0) {
      flashPenStatus('Scrub forward (e.g. F10), then press H to hold your drawing up to that frame');
      return;
    }
    const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
    animIsPlayingRef.current = false;
    animPlaybackCacheRef.current = [];
    setAnimIsPlaying(false);
    commitActivePuppetIfNeeded();
    if (!wasPlaying) {
      flushLiveDocIntoAnimFrame(curIdx, framesArr, true);
    }

    // Walk backward from curIdx - 1 to locate the nearest drawn cel (never holding across future frames!)
    let srcIdx = -1;
    for (let k = curIdx - 1; k >= 0; k--) {
      const f = framesArr[k];
      if (!f) continue;
      if (!f.isHeldExposure && (!f.isBlankCel || f.puppetShapes.length > 0 || f.undoStack.length > 0)) {
        srcIdx = k;
        break;
      }
    }
    if (srcIdx < 0) {
      srcIdx = resolveExposureFrameIndex(framesArr, curIdx - 1);
    }
    const srcFrame = framesArr[srcIdx];
    if (!srcFrame) {
      flashPenStatus('Draw on an earlier frame first, then scrub ahead and press H to hold');
      return;
    }

    const { w, h } = docSizeRef.current;
    if (!srcFrame.thumbUrl) {
      renderFrameThumbDataUrl(srcFrame, w, h, 156, rigStateRef.current, srcIdx, framesArr);
    }
    const stamp = Date.now().toString(36);
    for (let i = srcIdx + 1; i <= curIdx; i++) {
      const held = createLazyBlankAnimationFrame(`hold-${i}-${stamp}`);
      held.isBlankCel = false;
      held.isHeldExposure = true;
      held.thumbUrl = srcFrame.thumbUrl;
      framesArr[i] = held;
    }

    animFramesRef.current = framesArr;
    loadAnimFrameIntoLiveDoc(framesArr, curIdx);
    setAnimFrames(framesArr);
    const nextTracks = syncActiveTrackFrames(framesArr);
    recomputeAnimTrackOverlays(nextTracks, activeAnimTrackIdRef.current, curIdx, rigStateRef.current);
    recomputeAnimOnionSkins(framesArr, curIdx, onionSkinSettingsRef.current);
    bumpRigRenderVersion();
    const ver = bumpThumbVersion();
    canvasRef.current?.redrawComposite(ver);
    flashPenStatus(`Held F${srcIdx + 1} drawing strictly through F${curIdx + 1}`);
  }, [
    isPhotoshopHost,
    commitActivePuppetIfNeeded,
    flushLiveDocIntoAnimFrame,
    loadAnimFrameIntoLiveDoc,
    syncActiveTrackFrames,
    recomputeAnimTrackOverlays,
    recomputeAnimOnionSkins,
    bumpRigRenderVersion,
    bumpThumbVersion,
    flashPenStatus,
  ]);

  const handleSelectAnimTrack = useCallback(
    (trackId: string) => {
      if (trackId === activeAnimTrackIdRef.current) return;
      const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
      animIsPlayingRef.current = false;
      animPlaybackCacheRef.current = [];
      setAnimIsPlaying(false);
      commitActivePuppetIfNeeded();
      const curIdx = activeAnimFrameIdxRef.current;
      if (!wasPlaying) {
        flushLiveDocIntoAnimFrame(curIdx, animFramesRef.current, true);
      }
      const synced = syncActiveTrackFrames([...animFramesRef.current]);
      const nextTrack = synced.find((t) => t.id === trackId);
      if (!nextTrack) return;

      activeAnimTrackIdRef.current = trackId;
      setActiveAnimTrackId(trackId);
      animFramesRef.current = nextTrack.frames;
      setAnimFrames(nextTrack.frames);
      loadAnimFrameIntoLiveDoc(nextTrack.frames, curIdx);
      recomputeAnimTrackOverlays(synced, trackId, curIdx, rigStateRef.current);
      recomputeAnimOnionSkins(nextTrack.frames, curIdx, onionSkinSettingsRef.current);
      const ver = bumpThumbVersion();
      canvasRef.current?.redrawComposite(ver);
    },
    [
      commitActivePuppetIfNeeded,
      flushLiveDocIntoAnimFrame,
      syncActiveTrackFrames,
      loadAnimFrameIntoLiveDoc,
      recomputeAnimTrackOverlays,
      recomputeAnimOnionSkins,
      bumpThumbVersion,
    ]
  );

  const handleAddAnimTrack = useCallback(
    (placement: 'below' | 'above' = 'below') => {
      const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
      animIsPlayingRef.current = false;
      animPlaybackCacheRef.current = [];
      setAnimIsPlaying(false);
      commitActivePuppetIfNeeded();
      const curIdx = activeAnimFrameIdxRef.current;
      if (!wasPlaying) {
        flushLiveDocIntoAnimFrame(curIdx, animFramesRef.current, true);
      }
      const synced = syncActiveTrackFrames([...animFramesRef.current]);
      const { w, h } = docSizeRef.current;
      const total = Math.max(1, animFramesRef.current.length);
      const f0 = createBlankAnimationFrame(w, h);
      f0.isBlankCel = true;
      const newFrames = createTimelineFrames(w, h, total, f0);
      renderFrameThumbDataUrl(f0, w, h, 156, null, 0, newFrames);
      const bgCount = synced.filter((t) => t.name.startsWith('BG')).length;
      const fgCount = synced.filter((t) => t.name.startsWith('Layer')).length;
      const newTrack: AnimationTimelineTrack = {
        id: `track-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        name: placement === 'below' ? `BG ${bgCount + 1}` : `Layer ${fgCount + 2}`,
        visible: true,
        opacity: 100,
        locked: false,
        frames: newFrames,
      };
      const curPos = synced.findIndex((t) => t.id === activeAnimTrackIdRef.current);
      const insertAt =
        curPos < 0 ? (placement === 'below' ? 0 : synced.length) : placement === 'below' ? curPos : curPos + 1;
      const nextTracks = [...synced];
      nextTracks.splice(insertAt, 0, newTrack);

      animTracksRef.current = nextTracks;
      activeAnimTrackIdRef.current = newTrack.id;
      animFramesRef.current = newFrames;
      setAnimTracks(nextTracks);
      setActiveAnimTrackId(newTrack.id);
      setAnimFrames(newFrames);
      loadAnimFrameIntoLiveDoc(newFrames, curIdx);
      recomputeAnimTrackOverlays(nextTracks, newTrack.id, curIdx, rigStateRef.current);
      recomputeAnimOnionSkins(newFrames, curIdx, onionSkinSettingsRef.current);
      const ver = bumpThumbVersion();
      canvasRef.current?.redrawComposite(ver);
      flashPenStatus(`Added timeline layer "${newTrack.name}"`);
    },
    [
      commitActivePuppetIfNeeded,
      flushLiveDocIntoAnimFrame,
      syncActiveTrackFrames,
      loadAnimFrameIntoLiveDoc,
      recomputeAnimTrackOverlays,
      recomputeAnimOnionSkins,
      bumpThumbVersion,
      flashPenStatus,
    ]
  );

  const handleDeleteAnimTrack = useCallback(
    (trackId: string) => {
      const curTracks = animTracksRef.current;
      if (curTracks.length <= 1) return;
      const nextTracks = curTracks.filter((t) => t.id !== trackId);
      const curIdx = activeAnimFrameIdxRef.current;
      let nextActiveId = activeAnimTrackIdRef.current;
      if (nextActiveId === trackId) {
        nextActiveId = nextTracks[nextTracks.length - 1].id;
        const targetTrack = nextTracks.find((t) => t.id === nextActiveId)!;
        activeAnimTrackIdRef.current = nextActiveId;
        animFramesRef.current = targetTrack.frames;
        setActiveAnimTrackId(nextActiveId);
        setAnimFrames(targetTrack.frames);
        loadAnimFrameIntoLiveDoc(targetTrack.frames, curIdx);
        recomputeAnimOnionSkins(targetTrack.frames, curIdx, onionSkinSettingsRef.current);
      }
      animTracksRef.current = nextTracks;
      setAnimTracks(nextTracks);
      recomputeAnimTrackOverlays(nextTracks, nextActiveId, curIdx, rigStateRef.current);
      const ver = bumpThumbVersion();
      canvasRef.current?.redrawComposite(ver);
    },
    [loadAnimFrameIntoLiveDoc, recomputeAnimTrackOverlays, recomputeAnimOnionSkins, bumpThumbVersion]
  );

  const handleToggleAnimTrackVisible = useCallback(
    (trackId: string) => {
      const synced = syncActiveTrackFrames([...animFramesRef.current]);
      const nextTracks = synced.map((t) => (t.id === trackId ? { ...t, visible: !t.visible } : t));
      animTracksRef.current = nextTracks;
      setAnimTracks(nextTracks);
      recomputeAnimTrackOverlays(nextTracks, activeAnimTrackIdRef.current, activeAnimFrameIdxRef.current, rigStateRef.current);
      const ver = bumpThumbVersion();
      canvasRef.current?.redrawComposite(ver);
    },
    [syncActiveTrackFrames, recomputeAnimTrackOverlays, bumpThumbVersion]
  );

  const handleMoveAnimTrack = useCallback(
    (trackId: string, delta: -1 | 1) => {
      const synced = syncActiveTrackFrames([...animFramesRef.current]);
      const idx = synced.findIndex((t) => t.id === trackId);
      const swapIdx = idx + delta;
      if (idx < 0 || swapIdx < 0 || swapIdx >= synced.length) return;
      const nextTracks = [...synced];
      [nextTracks[idx], nextTracks[swapIdx]] = [nextTracks[swapIdx], nextTracks[idx]];
      animTracksRef.current = nextTracks;
      setAnimTracks(nextTracks);
      recomputeAnimTrackOverlays(nextTracks, activeAnimTrackIdRef.current, activeAnimFrameIdxRef.current, rigStateRef.current);
      const ver = bumpThumbVersion();
      canvasRef.current?.redrawComposite(ver);
    },
    [syncActiveTrackFrames, recomputeAnimTrackOverlays, bumpThumbVersion]
  );

  const handleCreateKeySpan = useCallback(() => {
    if (isPhotoshopHost || !animationModeRef.current) return;
    const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
    animIsPlayingRef.current = false;
    animPlaybackCacheRef.current = [];
    setAnimIsPlaying(false);
    commitActivePuppetIfNeeded();

    const framesArr = [...animFramesRef.current];
    if (framesArr.length === 0) return;
    const curIdx = activeAnimFrameIdxRef.current;
    if (!wasPlaying) {
      flushLiveDocIntoAnimFrame(curIdx, framesArr, true);
    }

    const sel = selectedAnimFramesRef.current;
    const hasMultiSel = sel.length >= 2;
    const endFrame = hasMultiSel ? sel[sel.length - 1] : curIdx;

    // Determine natural start frame from multi-selection, earlier drawings, or vector/rig start frames
    let earliestDrawn = -1;
    for (let i = 0; i <= endFrame; i++) {
      if (doesAnimFrameHaveContent(framesArr[i])) {
        earliestDrawn = i;
        break;
      }
    }
    let curRig = rigStateRef.current;
    let earliestRig = -1;
    for (const k of curRig.boneKeyframes) {
      if (k.frame <= endFrame && (earliestRig < 0 || k.frame < earliestRig)) earliestRig = k.frame;
    }
    for (const k of curRig.vectorKeyframes) {
      if (k.frame <= endFrame && (earliestRig < 0 || k.frame < earliestRig)) earliestRig = k.frame;
    }
    for (const s of curRig.vectorShapes) {
      const sf = s.startFrame ?? 0;
      if (sf <= endFrame && (earliestRig < 0 || sf < earliestRig)) earliestRig = sf;
    }
    for (const k of curRig.puppetKeyframes) {
      if (k.frame <= endFrame && (earliestRig < 0 || k.frame < earliestRig)) earliestRig = k.frame;
    }
    if (curRig.bones.length > 0 && earliestRig < 0) earliestRig = 0;

    const candidateStarts = [earliestDrawn, earliestRig].filter((n) => n >= 0);
    const startFrame = hasMultiSel
      ? sel[0]
      : candidateStarts.length > 0
      ? Math.min(endFrame, ...candidateStarts)
      : endFrame;

    let keyedSomething = false;

    // 0. Regular drawings: if earlier drawn cel sits before blank frames up to endFrame, hold strictly start..endFrame and stop after endFrame
    let srcRegIdx = -1;
    for (let k = endFrame - 1; k >= startFrame; k--) {
      const f = framesArr[k];
      if (!f) continue;
      if (!f.isHeldExposure && (!f.isBlankCel || f.puppetShapes.length > 0 || f.tapeStrips.length > 0 || f.undoStack.length > 0)) {
        srcRegIdx = k;
        break;
      }
    }
    if (srcRegIdx >= 0 && srcRegIdx < endFrame) {
      const hasBlankSpan = framesArr
        .slice(srcRegIdx + 1, endFrame + 1)
        .some((fr) => fr && fr.isBlankCel && !fr.isHeldExposure);
      if (hasBlankSpan) {
        const srcFrame = framesArr[srcRegIdx];
        const { w, h } = docSizeRef.current;
        if (!srcFrame.thumbUrl) {
          renderFrameThumbDataUrl(srcFrame, w, h, 156, curRig, srcRegIdx, framesArr);
        }
        const stamp = Date.now().toString(36);
        for (let i = srcRegIdx + 1; i <= endFrame; i++) {
          if (framesArr[i]?.isBlankCel && !framesArr[i]?.isHeldExposure) {
            const held = createLazyBlankAnimationFrame(`keyhold-${i}-${stamp}`);
            held.isBlankCel = false;
            held.isHeldExposure = true;
            held.thumbUrl = srcFrame.thumbUrl;
            framesArr[i] = held;
          }
        }
        keyedSomething = true;
      }
    }
    if (doesAnimFrameHaveContent(framesArr[endFrame]) || earliestDrawn >= 0) {
      keyedSomething = true;
    }

    const srcIdx = resolveExposureFrameIndex(framesArr, endFrame);
    const srcFrame = framesArr[srcIdx];

    // 1. Bones channel: ensure start + end keyframe & stop beyond endFrame
    if (curRig.bones.length > 0) {
      const startPoses = sampleBonePoseAtFrame(curRig.bones, curRig.boneKeyframes, startFrame);
      const endPoses =
        rigPoseOverrideRef.current ??
        sampleBonePoseAtFrame(curRig.bones, curRig.boneKeyframes, endFrame);
      const clonePoses = (srcMap: Record<string, BonePoseTransform>) => {
        const out: Record<string, BonePoseTransform> = {};
        for (const b of curRig.bones) {
          out[b.id] = { ...(srcMap[b.id] ?? { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 }) };
        }
        return out;
      };
      let nextBoneKeys = [...curRig.boneKeyframes];
      if (endFrame > startFrame && !nextBoneKeys.some((k) => k.frame === startFrame)) {
        nextBoneKeys.push({ frame: startFrame, easing: 'linear', poses: clonePoses(startPoses) });
      }
      const existEnd = nextBoneKeys.find((k) => k.frame === endFrame);
      nextBoneKeys = [
        ...nextBoneKeys.filter((k) => k.frame !== endFrame),
        { frame: endFrame, easing: existEnd?.easing ?? 'linear', poses: clonePoses(endPoses) },
      ].sort((a, b) => a.frame - b.frame);
      curRig = {
        ...curRig,
        boneKeyframes: nextBoneKeys,
        boneStopFrame: nextBoneKeys.length === 1 ? endFrame : null,
      };
      rigPoseOverrideRef.current = null;
      setRigPoseOverride(null);
      keyedSomething = true;
    }

    // 2. Vector / Liquid Shapes channel: respect each shape's startFrame..endFrame & stop past endFrame
    if (curRig.vectorShapes.length > 0) {
      const buildVecSnap = (fi: number, subsetIds?: Set<string>) => {
        const poses = sampleBonePoseAtFrame(curRig.bones, curRig.boneKeyframes, fi);
        const evalMap = evaluateSkeleton(curRig.bones, poses, true);
        const smartEval = evaluateSmartBoneDrivers(curRig.bones, poses);
        const evalShapes = evaluateVectorsAtFrame(curRig, fi, evalMap, smartEval, true);
        const shapes: Record<string, VectorShapePoseSnapshot> = {};
        for (const sh of evalShapes) {
          if (subsetIds && !subsetIds.has(sh.id)) continue;
          shapes[sh.id] = {
            anchors: sh.anchors.map((a) => ({ ...a })),
            fillColor: sh.fillColor,
            strokeColor: sh.strokeColor,
            opacity: sh.opacity,
            liquidSmoothness: sh.liquidSmoothness,
          };
        }
        return shapes;
      };
      const keyMap = new Map<number, VectorShapePoseSnapshot[]>();
      const ensureKeyFrameEntry = (fi: number, shId: string, snap: VectorShapePoseSnapshot) => {
        const list = keyMap.get(fi) ?? [];
        list.push(snap);
        keyMap.set(fi, list);
        void shId;
      };
      void ensureKeyFrameEntry;

      const byFrame = new Map<
        number,
        { easing: BoneInterpolation; shapes: Record<string, VectorShapePoseSnapshot> }
      >();
      for (const kf of curRig.vectorKeyframes) {
        byFrame.set(kf.frame, { easing: kf.easing, shapes: { ...kf.shapes } });
      }
      const endAll = buildVecSnap(endFrame);
      const endEntry = byFrame.get(endFrame) ?? { easing: 'linear' as const, shapes: {} };
      byFrame.set(endFrame, { easing: endEntry.easing, shapes: { ...endEntry.shapes, ...endAll } });

      for (const sh of curRig.vectorShapes) {
        const shStart = clamp(
          hasMultiSel ? startFrame : sh.startFrame ?? startFrame,
          0,
          endFrame
        );
        if (endFrame > shStart && !Array.from(byFrame.values()).some((k) => Boolean(k.shapes[sh.id]))) {
          const snapAtStart = buildVecSnap(shStart, new Set([sh.id]));
          if (snapAtStart[sh.id]) {
            const stEntry = byFrame.get(shStart) ?? { easing: 'linear' as const, shapes: {} };
            byFrame.set(shStart, {
              easing: stEntry.easing,
              shapes: { ...stEntry.shapes, [sh.id]: snapAtStart[sh.id] },
            });
          }
        }
      }
      const nextVecKeys = Array.from(byFrame.entries())
        .map(([frame, data]) => ({ frame, easing: data.easing, shapes: data.shapes }))
        .sort((a, b) => a.frame - b.frame);

      curRig = {
        ...curRig,
        vectorKeyframes: nextVecKeys,
        vectorShapes: curRig.vectorShapes.map((s) => {
          const keyCount = nextVecKeys.filter((k) => Boolean(k.shapes[s.id])).length;
          return {
            ...s,
            stoppedAfterKey: keyCount <= 1,
          };
        }),
      };
      keyedSomething = true;
    }

    // 3. Puppet Shapes channel: non-destructive rest snapshots + keyframe & stop beyond last keyframe
    const activeSess = puppetSessionRef.current;
    if (activeSess || puppetShapesRef.current.length > 0) {
      const startMap: Record<string, Point2D[]> = {};
      const endMap: Record<string, Point2D[]> = {};
      const updatedShapes = puppetShapesRef.current.map((ps) => {
        const isLive = activeSess && activeSess.shapeId === ps.id;
        const restPts = ps.restControlPoints ?? (isLive ? activeSess.origPoints : ps.controlPoints);
        const updated: PuppetShape = isLive
          ? {
              ...ps,
              restOx: ps.restOx ?? activeSess.ox,
              restOy: ps.restOy ?? activeSess.oy,
              restSrcCanvas: ps.restSrcCanvas ?? activeSess.srcCanvas,
              restBaseLayerCanvas:
                ps.restBaseLayerCanvas ?? cloneOffscreenCanvas(activeSess.baseLayerCanvas),
              restControlPoints: restPts.map((p) => ({ x: p.x, y: p.y })),
            }
          : {
              ...ps,
              restOx: ps.restOx ?? ps.ox,
              restOy: ps.restOy ?? ps.oy,
              restSrcCanvas: ps.restSrcCanvas ?? ps.srcCanvas,
              restControlPoints: restPts.map((p) => ({ x: p.x, y: p.y })),
            };
        startMap[ps.id] = restPts.map((p) => ({ x: p.x, y: p.y }));
        endMap[ps.id] = isLive
          ? activeSess.currPoints.map((p) => ({ x: p.x, y: p.y }))
          : (samplePuppetPointsAtFrame(ps, curRig.puppetKeyframes, endFrame, true) ?? restPts).map((p) => ({
              x: p.x,
              y: p.y,
            }));
        return updated;
      });
      puppetShapesRef.current = updatedShapes;
      setPuppetShapes(updatedShapes);
      if (srcFrame) {
        srcFrame.puppetShapes = updatedShapes;
      }
      let nextPuppetKeys = [...curRig.puppetKeyframes];
      if (endFrame > startFrame && !nextPuppetKeys.some((k) => k.frame === startFrame)) {
        nextPuppetKeys.push({ frame: startFrame, easing: 'linear', shapes: startMap });
      }
      const existEnd = nextPuppetKeys.find((k) => k.frame === endFrame);
      nextPuppetKeys = [
        ...nextPuppetKeys.filter((k) => k.frame !== endFrame),
        { frame: endFrame, easing: existEnd?.easing ?? 'linear', shapes: endMap },
      ].sort((a, b) => a.frame - b.frame);
      curRig = { ...curRig, puppetKeyframes: nextPuppetKeys };
      keyedSomething = true;
    }

    if (!keyedSomething) {
      flashPenStatus('Draw a drawing, Liquid Shape, Bone, or Puppet first, then press K to define start & end frames');
      return;
    }

    const nextRange = { start: Math.min(startFrame, endFrame), end: endFrame };
    animPlaybackRangeRef.current = nextRange;
    setAnimPlaybackRange(nextRange);

    rigStateRef.current = curRig;
    setRigState(curRig);

    const { w, h } = docSizeRef.current;
    for (let fi = nextRange.start; fi <= nextRange.end; fi++) {
      if (framesArr[fi]) {
        renderFrameThumbDataUrl(framesArr[fi], w, h, 156, curRig, fi, framesArr);
      }
    }
    animFramesRef.current = framesArr;
    loadAnimFrameIntoLiveDoc(framesArr, curIdx);
    setAnimFrames(framesArr);
    const syncedTracks = syncActiveTrackFrames(framesArr);
    recomputeAnimTrackOverlays(syncedTracks, activeAnimTrackIdRef.current, curIdx, curRig);
    recomputeAnimOnionSkins(framesArr, curIdx, onionSkinSettingsRef.current);
    bumpRigRenderVersion();
    const ver = bumpThumbVersion();
    canvasRef.current?.redrawComposite(ver);
    flashPenStatus(
      nextRange.end > nextRange.start
        ? `Keyed F${nextRange.start + 1}–F${nextRange.end + 1} (visible & playback stop after F${nextRange.end + 1})`
        : `Keyed & locked playback at F${nextRange.start + 1}`
    );
  }, [
    isPhotoshopHost,
    commitActivePuppetIfNeeded,
    flushLiveDocIntoAnimFrame,
    doesAnimFrameHaveContent,
    loadAnimFrameIntoLiveDoc,
    syncActiveTrackFrames,
    recomputeAnimTrackOverlays,
    recomputeAnimOnionSkins,
    bumpRigRenderVersion,
    bumpThumbVersion,
    flashPenStatus,
  ]);

  animActionsRef.current = {
    step: handleStepAnimFrame,
    togglePlay: handleToggleAnimPlay,
    keySpan: handleCreateKeySpan,
    holdFrame: handleHoldDrawingToCurrentFrame,
    deleteSelectedFrames: handleDeleteSelectedFrames,
  };

  const handleUpdateFloorLine = useCallback(
    (patch: Partial<LiquidFloorLine>, _commit?: boolean) => {
      const curRig = rigStateRef.current;
      const nextFloor: LiquidFloorLine = {
        ...curRig.floorLine,
        ...patch,
      };
      const nextRig: AnimationRigState = { ...curRig, floorLine: nextFloor };
      rigStateRef.current = nextRig;
      setRigState(nextRig);
      bumpRigRenderVersion();
    },
    [bumpRigRenderVersion]
  );

  const handleResetFloorLine = useCallback(() => {
    const { w, h } = docSizeRef.current;
    const curRig = rigStateRef.current;
    const fresh = createEmptyRigState(w, h).floorLine;
    const nextRig: AnimationRigState = {
      ...curRig,
      floorLine: { ...fresh, enabled: true, bodyMode: curRig.floorLine.bodyMode },
    };
    rigStateRef.current = nextRig;
    setRigState(nextRig);
    bumpRigRenderVersion();
  }, [bumpRigRenderVersion]);

  // Live thumbnail refresh in Animation Mode after painting/erasing/puppet/rig edits
  useEffect(() => {
    if (!animationMode || animIsPlaying || isPhotoshopHost) return;
    const timer = window.setTimeout(() => {
      const framesArr = animFramesRef.current;
      const idx = activeAnimFrameIdxRef.current;
      const cur = framesArr[idx];
      if (!cur) return;
      if (!cur.isHeldExposure) {
        cur.layers = layersRef.current.map((l) => ({ ...l }));
        cur.activeLayerId = activeLayerIdRef.current;
        cur.canvases = layerCanvasesRef.current;
        cur.puppetShapes = [...puppetShapesRef.current];
        cur.tapeStrips = [...tapeStripsRef.current];
        cur.undoStack = [...undoStackRef.current];
        cur.redoStack = [...redoStackRef.current];
        cur.dirtyFlat = true;
      }
      const { w, h } = docSizeRef.current;
      renderFrameThumbDataUrl(cur, w, h, 156, rigStateRef.current, idx, framesArr);
      setAnimFrames([...framesArr]);
      syncActiveTrackFrames(framesArr);
    }, 95);
    return () => window.clearTimeout(timer);
  }, [layerThumbVersion, rigRenderVersion, animationMode, animIsPlaying, isPhotoshopHost, syncActiveTrackFrames]);

  // Zero-re-render 60fps Pre-Rendered Animation Playback Loop (strictly bounded to active/visible frames)
  useEffect(() => {
    if (!animationMode || !animIsPlaying || isPhotoshopHost) return;
    let rafId = 0;
    let lastTime = performance.now();
    let accumMs = 0;

    const stepFrame = (now: number) => {
      if (!animIsPlayingRef.current) return;
      const framesArr = animFramesRef.current;
      const cache = animPlaybackCacheRef.current;
      const { start: playStart, end: playEnd } = effectiveAnimPlayRangeRef.current;
      if (framesArr.length === 0 || cache.length === 0 || playEnd < playStart) {
        stopAnimationPlayback(activeAnimFrameIdxRef.current);
        return;
      }
      if (playEnd === playStart) {
        const single = cache[playStart];
        if (single) canvasRef.current?.paintPlaybackFrame(single);
        if (!animLoop) {
          stopAnimationPlayback(playStart);
          return;
        }
        rafId = requestAnimationFrame(stepFrame);
        return;
      }

      const dt = Math.min(120, Math.max(0, now - lastTime));
      lastTime = now;
      accumMs += dt;

      let curIdx = activeAnimFrameIdxRef.current;
      if (curIdx < playStart || curIdx > playEnd) curIdx = playStart;
      const baseFrameMs = 1000 / Math.max(1, animFps);
      let advanced = false;

      while (accumMs >= baseFrameMs * Math.max(1, framesArr[curIdx]?.holdFrames ?? 1)) {
        accumMs -= baseFrameMs * Math.max(1, framesArr[curIdx]?.holdFrames ?? 1);
        if (curIdx + 1 <= playEnd) {
          curIdx++;
          advanced = true;
        } else if (animLoop) {
          curIdx = playStart;
          advanced = true;
        } else {
          stopAnimationPlayback(curIdx);
          return;
        }
      }

      if (advanced) {
        activeAnimFrameIdxRef.current = curIdx;
        const cachedCanvas = cache[curIdx];
        if (cachedCanvas) {
          canvasRef.current?.paintPlaybackFrame(cachedCanvas);
        }
        animTimelineRef.current?.setPlayingFrameIndex(curIdx);
      }
      rafId = requestAnimationFrame(stepFrame);
    };

    rafId = requestAnimationFrame(stepFrame);
    return () => cancelAnimationFrame(rafId);
  }, [animationMode, animIsPlaying, animFps, animLoop, isPhotoshopHost, stopAnimationPlayback]);

  const handleExportAnimation = useCallback(
    async (format: AnimationExportFormat) => {
      if (animExportBusy || animFramesRef.current.length === 0) return;
      const wasPlaying = animIsPlayingRef.current || animPlaybackCacheRef.current.length > 0;
      if (wasPlaying) {
        stopAnimationPlayback(activeAnimFrameIdxRef.current);
      }
      commitActivePuppetIfNeeded();
      const framesArr = [...animFramesRef.current];
      flushLiveDocIntoAnimFrame(activeAnimFrameIdxRef.current, framesArr, true);

      const { w, h } = docSizeRef.current;
      const { start: playStart, end: playEnd } = effectiveAnimPlayRangeRef.current;
      const exportCount = Math.max(1, playEnd - playStart + 1);
      const cfg = {
        docW: w,
        docH: h,
        paperVisible,
        canvasTextureEnabled: canvasTextureEnabledRef.current,
        canvasTextureScale: canvasTextureScaleRef.current,
        wetPaper: wetPaperRef.current,
        settings: settingsRef.current,
        rig: rigStateRef.current,
        tracks: syncActiveTrackFrames(framesArr),
        activeTrackId: activeAnimTrackIdRef.current,
        startFrameIndex: playStart,
        endFrameIndex: playEnd,
      };

      setAnimExportBusy(true);
      setAnimExportProgress(0);
      try {
        if (format === 'spritesheet') {
          const dataUrl = exportAnimationAsSpriteSheet(framesArr, cfg);
          setAnimExportProgress(100);
          if (dataUrl) {
            const filename = `gouache-spritesheet-${w}x${h}.png`;
            if (!trySavePngToAndroidBridge(dataUrl, filename)) {
              const a = document.createElement('a');
              a.href = dataUrl;
              a.download = filename;
              a.click();
            }
          }
        } else if (format === 'zip') {
          const blob = await exportAnimationAsPngZip(framesArr, cfg, (pct) => setAnimExportProgress(pct));
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `gouache-frames-${exportCount}f.zip`;
          a.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        } else {
          const { blob, ext } = await exportAnimationAsVideo(framesArr, animFps, cfg, (pct) =>
            setAnimExportProgress(pct)
          );
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `gouache-animation-${animFps}fps.${ext}`;
          a.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        }
      } catch (err) {
        console.error('Animation export failed:', err);
        flashPenStatus(err instanceof Error ? err.message : 'Animation export failed.');
      } finally {
        setAnimExportBusy(false);
        setAnimExportProgress(null);
      }
    },
    [
      animExportBusy,
      stopAnimationPlayback,
      commitActivePuppetIfNeeded,
      flushLiveDocIntoAnimFrame,
      syncActiveTrackFrames,
      paperVisible,
      animFps,
      flashPenStatus,
    ]
  );

  const resetPuppetSession = useCallback(() => {
    setPuppetSession((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        currPoints: prev.origPoints.map((p) => ({ x: p.x, y: p.y })),
        selectedPointIdx: null,
        dirty: false,
      };
    });
  }, []);

  const deleteSelectedPuppetPoint = useCallback(() => {
    setPuppetSession((prev) => {
      if (!prev || prev.selectedPointIdx === null || prev.currPoints.length <= 4) return prev;
      const idx = prev.selectedPointIdx;
      const nextOrig = prev.origPoints.filter((_, i) => i !== idx);
      const nextCurr = prev.currPoints.filter((_, i) => i !== idx);
      return {
        ...prev,
        origPoints: nextOrig,
        currPoints: nextCurr,
        selectedPointIdx: Math.min(idx, nextCurr.length - 1),
        dirty: true,
      };
    });
  }, []);

  puppetActionsRef.current = {
    commit: () => commitPuppetSession(),
    cancel: cancelPuppetSession,
    reset: resetPuppetSession,
    delPoint: deleteSelectedPuppetPoint,
  };

  const startTransform = useCallback(
    (preferredKind?: TransformKind) => {
      if (puppetSessionRef.current) {
        if (puppetSessionRef.current.dirty) {
          commitPuppetSession(puppetSessionRef.current);
        } else {
          setPuppetSession(null);
        }
      }
      const targetLayer = layers.find((l) => l.id === activeLayerId) ?? layers[layers.length - 1];
      if (!targetLayer) return;
      const c = layerCanvasesRef.current.get(targetLayer.id);
      const bounds = c ? findLayerContentBounds(c) : null;
      let srcCanvas: HTMLCanvasElement | null = null;
      if (bounds && c && preferredKind !== 'shape') {
        srcCanvas = createOffscreenCanvas(bounds.w, bounds.h);
        const sctx = srcCanvas.getContext('2d');
        if (sctx) {
          sctx.drawImage(c, bounds.x, bounds.y, bounds.w, bounds.h, 0, 0, bounds.w, bounds.h);
        }
      }
      const quad = bounds
        ? quadFromBounds(bounds)
        : quadFromBounds({
            x: Math.round(docSize.w * 0.25),
            y: Math.round(docSize.h * 0.25),
            w: Math.round(docSize.w * 0.5),
            h: Math.round(docSize.h * 0.5),
          });
      const kind: TransformKind = preferredKind ?? (bounds ? 'layer' : 'crop');
      setSelection(null);
      setTransformSession({
        kind,
        layerSubMode: 'scale',
        layerId: targetLayer.id,
        srcCanvas,
        srcBounds: preferredKind === 'shape' ? null : bounds,
        quad,
        crop: { x: 0, y: 0, w: docSize.w, h: docSize.h },
        baseLayerCanvas: null,
        keepSourceOnLayer: false,
        stampCount: 0,
        dirtySinceBake: true,
      });
    },
    [layers, activeLayerId, docSize.w, docSize.h, commitPuppetSession]
  );

  const handlePickTransformShape = useCallback(
    (docPt: Point2D) => {
      const curLayers = layersRef.current;
      const curLayerId = activeLayerIdRef.current;
      const layer = curLayers.find((l) => l.id === curLayerId) ?? curLayers[curLayers.length - 1];
      if (!layer) return;
      const layerCanvas = layerCanvasesRef.current.get(layer.id);
      if (!layerCanvas) {
        flashPenStatus('Active layer is empty');
        return;
      }

      const activeShapes = puppetShapesRef.current
        .filter((s) => s.layerId === layer.id)
        .sort((a, b) => b.order - a.order);
      for (const shape of activeShapes) {
        if (hitTestPuppetShape(docPt, shape)) {
          const { baseCanvas } = buildPuppetBaseLayer(layerCanvas, activeShapes, shape);
          const srcCopy = cloneOffscreenCanvas(shape.srcCanvas);
          const bounds = { x: shape.ox, y: shape.oy, w: shape.w, h: shape.h };
          setTransformSession({
            kind: 'shape',
            layerSubMode: 'scale',
            layerId: layer.id,
            srcCanvas: srcCopy,
            srcBounds: bounds,
            quad: quadFromBounds(bounds),
            crop: { x: 0, y: 0, w: docSizeRef.current.w, h: docSizeRef.current.h },
            baseLayerCanvas: baseCanvas,
            keepSourceOnLayer: false,
            stampCount: 0,
            dirtySinceBake: true,
          });
          return;
        }
      }

      const baseCanvas = createOffscreenCanvas(layerCanvas.width, layerCanvas.height);
      const bctx = baseCanvas.getContext('2d');
      if (bctx) bctx.drawImage(layerCanvas, 0, 0);
      const cutout = extractShapeOrLoopCutout(baseCanvas, docPt, true, 24);
      if (!cutout) {
        flashPenStatus('Tap directly on a painted stroke or shape to lift');
        return;
      }
      setTransformSession({
        kind: 'shape',
        layerSubMode: 'scale',
        layerId: layer.id,
        srcCanvas: cutout.srcCanvas,
        srcBounds: cutout.bounds,
        quad: quadFromBounds(cutout.bounds),
        crop: { x: 0, y: 0, w: docSizeRef.current.w, h: docSizeRef.current.h },
        baseLayerCanvas: cutout.baseLayerCanvas,
        keepSourceOnLayer: false,
        stampCount: 0,
        dirtySinceBake: true,
      });
    },
    [flashPenStatus]
  );

  const handleLiftSelectionToTransform = useCallback(
    (selOverride?: ActiveSelection | null) => {
      const sel = selOverride ?? selection;
      if (!sel) return;
      const curLayers = layersRef.current;
      const curLayerId = activeLayerIdRef.current;
      const layer = curLayers.find((l) => l.id === curLayerId) ?? curLayers[curLayers.length - 1];
      if (!layer) return;
      const layerCanvas = layerCanvasesRef.current.get(layer.id);
      if (!layerCanvas) {
        flashPenStatus('Nothing painted on active layer');
        return;
      }
      const baseCanvas = createOffscreenCanvas(layerCanvas.width, layerCanvas.height);
      const bctx = baseCanvas.getContext('2d');
      if (bctx) bctx.drawImage(layerCanvas, 0, 0);
      const cutout = extractSelectionCutout(baseCanvas, sel, true);
      if (!cutout) {
        flashPenStatus('Selection is empty on active layer');
        return;
      }
      setSelection(null);
      setTransformSession({
        kind: 'shape',
        layerSubMode: 'scale',
        layerId: layer.id,
        srcCanvas: cutout.srcCanvas,
        srcBounds: cutout.bounds,
        quad: quadFromBounds(cutout.bounds),
        crop: { x: 0, y: 0, w: docSizeRef.current.w, h: docSizeRef.current.h },
        baseLayerCanvas: baseCanvas,
        keepSourceOnLayer: false,
        stampCount: 0,
        dirtySinceBake: true,
      });
    },
    [selection, flashPenStatus]
  );

  const handleCopyShape = useCallback(() => {
    const { w: curDocW, h: curDocH } = docSizeRef.current;

    if (transformSession && transformSession.kind !== 'crop' && transformSession.srcCanvas) {
      const q = transformSession.quad;
      const minX = clamp(Math.floor(Math.min(q.tl.x, q.tr.x, q.br.x, q.bl.x)) - 2, 0, curDocW - 1);
      const minY = clamp(Math.floor(Math.min(q.tl.y, q.tr.y, q.br.y, q.bl.y)) - 2, 0, curDocH - 1);
      const maxX = clamp(Math.ceil(Math.max(q.tl.x, q.tr.x, q.br.x, q.bl.x)) + 2, minX + 1, curDocW);
      const maxY = clamp(Math.ceil(Math.max(q.tl.y, q.tr.y, q.br.y, q.bl.y)) + 2, minY + 1, curDocH);
      const bw = Math.max(1, maxX - minX);
      const bh = Math.max(1, maxY - minY);
      const tmp = createOffscreenCanvas(bw, bh);
      const tctx = tmp.getContext('2d');
      if (tctx) {
        tctx.translate(-minX, -minY);
        drawWarpedCanvas(tctx, transformSession.srcCanvas, q, 10);
      }
      const trimmed = trimCanvasToAlpha(tmp);
      if (trimmed && trimmed.w >= 1 && trimmed.h >= 1) {
        shapeClipboardRef.current = {
          srcCanvas: trimmed.trimmed,
          bounds: { x: minX + trimmed.ox, y: minY + trimmed.oy, w: trimmed.w, h: trimmed.h },
        };
        setCanPasteShape(true);
        flashPenStatus('Copied transformed shape — Paste in Place (Ctrl+V)');
      }
      return;
    }

    if (puppetSessionRef.current) {
      const ps = puppetSessionRef.current;
      const solo = createOffscreenCanvas(curDocW, curDocH);
      const sctx = solo.getContext('2d');
      if (sctx) {
        drawPuppetWarpedCanvas(
          sctx,
          ps.srcCanvas,
          ps.ox,
          ps.oy,
          ps.origPoints,
          ps.currPoints,
          18
        );
      }
      const trimmed = trimCanvasToAlpha(solo);
      if (trimmed && trimmed.w >= 1 && trimmed.h >= 1) {
        shapeClipboardRef.current = {
          srcCanvas: trimmed.trimmed,
          bounds: { x: trimmed.ox, y: trimmed.oy, w: trimmed.w, h: trimmed.h },
        };
        setCanPasteShape(true);
        flashPenStatus('Copied puppet shape — Paste in Place (Ctrl+V)');
      }
      return;
    }

    const curLayers = layersRef.current;
    const curLayerId = activeLayerIdRef.current;
    const layer = curLayers.find((l) => l.id === curLayerId) ?? curLayers[curLayers.length - 1];
    if (!layer) return;
    const layerCanvas = layerCanvasesRef.current.get(layer.id);
    if (!layerCanvas) {
      flashPenStatus('Active layer is empty');
      return;
    }

    if (selection) {
      const cutout = extractSelectionCutout(layerCanvas, selection, false);
      if (!cutout) {
        flashPenStatus('Selection is empty on active layer');
        return;
      }
      shapeClipboardRef.current = cutout;
      setCanPasteShape(true);
      flashPenStatus('Copied selection — Paste in Place (Ctrl+V)');
      return;
    }

    const bounds = findLayerContentBounds(layerCanvas);
    if (!bounds) {
      flashPenStatus('Nothing to copy on active layer');
      return;
    }
    const copyCanvas = createOffscreenCanvas(bounds.w, bounds.h);
    const cctx = copyCanvas.getContext('2d');
    if (cctx) {
      cctx.drawImage(layerCanvas, bounds.x, bounds.y, bounds.w, bounds.h, 0, 0, bounds.w, bounds.h);
    }
    shapeClipboardRef.current = { srcCanvas: copyCanvas, bounds };
    setCanPasteShape(true);
    flashPenStatus('Copied layer artwork — Paste in Place (Ctrl+V)');
  }, [transformSession, selection, flashPenStatus]);

  const handlePasteShapeInPlace = useCallback(() => {
    const clip = shapeClipboardRef.current;
    if (!clip) {
      flashPenStatus('Clipboard empty — Copy a shape or frame first');
      return;
    }
    commitActivePuppetIfNeeded();
    setSelection(null);
    const curLayers = layersRef.current;
    const curLayerId = activeLayerIdRef.current;
    const layer = curLayers.find((l) => l.id === curLayerId) ?? curLayers[curLayers.length - 1];
    if (!layer) return;
    ensureLayerCanvas(layer.id);
    const cloned = cloneOffscreenCanvas(clip.srcCanvas);
    const bounds = { ...clip.bounds };
    if (animationModeRef.current && !isPhotoshopHost) {
      const curFr = animFramesRef.current[activeAnimFrameIdxRef.current];
      if (curFr) curFr.isBlankCel = false;
    }
    setTransformSession({
      kind: 'shape',
      layerSubMode: 'scale',
      layerId: layer.id,
      srcCanvas: cloned,
      srcBounds: bounds,
      quad: quadFromBounds(bounds),
      crop: { x: 0, y: 0, w: docSizeRef.current.w, h: docSizeRef.current.h },
      baseLayerCanvas: null,
      keepSourceOnLayer: true,
      stampCount: 0,
      dirtySinceBake: true,
    });
    flashPenStatus('Pasted in Place — drag/rotate to adjust, Stamp or Done');
  }, [commitActivePuppetIfNeeded, ensureLayerCanvas, isPhotoshopHost, flashPenStatus]);

  copyPasteActionsRef.current = {
    copy: () => {
      if (
        animationModeRef.current &&
        !isPhotoshopHost &&
        selectedAnimFramesRef.current.length >= 2 &&
        !selection &&
        !transformSession &&
        !puppetSessionRef.current
      ) {
        handleCopySelectedFrames();
        return;
      }
      handleCopyShape();
    },
    paste: () => {
      if (
        animationModeRef.current &&
        !isPhotoshopHost &&
        selectedAnimFramesRef.current.length >= 2 &&
        frameClipboardRef.current.length > 0 &&
        !selection &&
        !transformSession &&
        !puppetSessionRef.current
      ) {
        handlePasteFrames('after');
        return;
      }
      handlePasteShapeInPlace();
    },
  };

  const stampCurrentTransform = useCallback(() => {
    if (!transformSession || transformSession.kind === 'crop' || !transformSession.srcCanvas) return;
    const { layerId, srcCanvas, quad, baseLayerCanvas, keepSourceOnLayer } = transformSession;
    docEpochRef.current++;
    pushUndo();
    const target = ensureLayerCanvas(layerId);
    let underSnapshot: HTMLCanvasElement | null = null;
    let soloCanvas: HTMLCanvasElement | null = null;
    if (transformSession.kind === 'shape' && !isPhotoshopHost) {
      const underSrc = keepSourceOnLayer ? target : baseLayerCanvas ?? target;
      underSnapshot = cloneOffscreenCanvas(underSrc);
      soloCanvas = createOffscreenCanvas(target.width, target.height);
      const sctx = soloCanvas.getContext('2d');
      if (sctx) drawWarpedCanvas(sctx, srcCanvas, quad, 10);
    }
    const ctx = target.getContext('2d');
    if (ctx) {
      if (transformSession.kind === 'layer') {
        if (!keepSourceOnLayer) {
          ctx.clearRect(0, 0, target.width, target.height);
        }
        drawWarpedCanvas(ctx, srcCanvas, quad, 10);
      } else {
        if (!keepSourceOnLayer && baseLayerCanvas) {
          ctx.clearRect(0, 0, target.width, target.height);
          ctx.drawImage(baseLayerCanvas, 0, 0);
        }
        drawWarpedCanvas(ctx, srcCanvas, quad, 10);
      }
    }
    if (soloCanvas) {
      registerWarpedTransformShapeForPuppet(layerId, soloCanvas, underSnapshot);
    }
    const ver = bumpThumbVersion();
    canvasRef.current?.redrawComposite(ver);
    setTransformSession((prev) =>
      prev
        ? {
            ...prev,
            baseLayerCanvas: null,
            keepSourceOnLayer: true,
            stampCount: (prev.stampCount ?? 0) + 1,
            dirtySinceBake: false,
          }
        : null
    );
  }, [
    transformSession,
    pushUndo,
    ensureLayerCanvas,
    bumpThumbVersion,
    isPhotoshopHost,
    registerWarpedTransformShapeForPuppet,
  ]);

  const handleStampAndNextFrame = useCallback(() => {
    if (!transformSession || transformSession.kind === 'crop' || !transformSession.srcCanvas) return;
    const savedSrc = cloneOffscreenCanvas(transformSession.srcCanvas);
    const savedBounds = transformSession.srcBounds ? { ...transformSession.srcBounds } : null;
    const savedQuad = {
      tl: { ...transformSession.quad.tl },
      tr: { ...transformSession.quad.tr },
      br: { ...transformSession.quad.br },
      bl: { ...transformSession.quad.bl },
    };
    const savedSubMode = transformSession.layerSubMode;
    stampCurrentTransform();
    if (!animationModeRef.current) return;
    const curIdx = activeAnimFrameIdxRef.current;
    const framesArr = animFramesRef.current;
    if (curIdx + 1 < framesArr.length) {
      handleSelectAnimFrame(curIdx + 1);
    } else {
      handleAddBlankAnimFrame();
    }
    const nextLayerId = activeLayerIdRef.current;
    setTransformSession({
      kind: 'shape',
      layerSubMode: savedSubMode,
      layerId: nextLayerId,
      srcCanvas: savedSrc,
      srcBounds: savedBounds,
      quad: savedQuad,
      crop: { x: 0, y: 0, w: docSizeRef.current.w, h: docSizeRef.current.h },
      baseLayerCanvas: null,
      keepSourceOnLayer: true,
      stampCount: 0,
      dirtySinceBake: true,
    });
  }, [transformSession, stampCurrentTransform, handleSelectAnimFrame, handleAddBlankAnimFrame]);

  const resetTransform = useCallback(() => {
    setTransformSession((prev) => {
      if (!prev) return null;
      if (prev.kind === 'crop') {
        return { ...prev, crop: { x: 0, y: 0, w: docSize.w, h: docSize.h } };
      }
      if (!prev.srcBounds) return prev;
      return { ...prev, dirtySinceBake: true, quad: quadFromBounds(prev.srcBounds) };
    });
  }, [docSize.w, docSize.h]);

  const applyCropPreset = useCallback(
    (preset: 'free' | '16:9' | '4:3' | '1:1' | '3:4') => {
      setTransformSession((prev) => {
        if (!prev) return null;
        if (preset === 'free') {
          return { ...prev, kind: 'crop', crop: { x: 0, y: 0, w: docSize.w, h: docSize.h } };
        }
        const [rw, rh] = preset.split(':').map(Number);
        const targetRatio = rw / rh;
        const curRatio = docSize.w / docSize.h;
        let w = docSize.w;
        let h = docSize.h;
        if (curRatio > targetRatio) {
          w = Math.max(64, Math.round(docSize.h * targetRatio));
        } else {
          h = Math.max(64, Math.round(docSize.w / targetRatio));
        }
        const x = Math.round((docSize.w - w) * 0.5);
        const y = Math.round((docSize.h - h) * 0.5);
        return { ...prev, kind: 'crop', crop: { x, y, w, h } };
      });
    },
    [docSize.w, docSize.h]
  );

  const commitTransform = useCallback(() => {
    if (!transformSession) return;

    if (transformSession.kind === 'layer' || transformSession.kind === 'shape') {
      const { layerId, srcCanvas, quad, baseLayerCanvas, keepSourceOnLayer, stampCount, dirtySinceBake } =
        transformSession;
      if (srcCanvas && !(stampCount && stampCount > 0 && dirtySinceBake === false)) {
        docEpochRef.current++;
        pushUndo();
        const target = ensureLayerCanvas(layerId);
        let underSnapshot: HTMLCanvasElement | null = null;
        let soloCanvas: HTMLCanvasElement | null = null;
        if (transformSession.kind === 'shape' && !isPhotoshopHost) {
          const underSrc = keepSourceOnLayer ? target : baseLayerCanvas ?? target;
          underSnapshot = cloneOffscreenCanvas(underSrc);
          soloCanvas = createOffscreenCanvas(target.width, target.height);
          const sctx = soloCanvas.getContext('2d');
          if (sctx) drawWarpedCanvas(sctx, srcCanvas, quad, 10);
        }
        const ctx = target.getContext('2d');
        if (ctx) {
          if (transformSession.kind === 'layer') {
            if (!keepSourceOnLayer) {
              ctx.clearRect(0, 0, target.width, target.height);
            }
            drawWarpedCanvas(ctx, srcCanvas, quad, 10);
          } else {
            if (!keepSourceOnLayer && baseLayerCanvas) {
              ctx.clearRect(0, 0, target.width, target.height);
              ctx.drawImage(baseLayerCanvas, 0, 0);
            }
            drawWarpedCanvas(ctx, srcCanvas, quad, 10);
          }
        }
        if (soloCanvas) {
          registerWarpedTransformShapeForPuppet(layerId, soloCanvas, underSnapshot);
        }
        if (transformSession.kind === 'layer') {
          const remaining = puppetShapesRef.current.filter((s) => s.layerId !== layerId);
          if (remaining.length !== puppetShapesRef.current.length) {
            puppetShapesRef.current = remaining;
            setPuppetShapes(remaining);
          }
        }
        bumpThumbVersion();
      }
      setTransformSession(null);
      return;
    }

    const cropX = Math.round(transformSession.crop.x);
    const cropY = Math.round(transformSession.crop.y);
    const newW = clamp(Math.round(transformSession.crop.w), 64, 4096);
    const newH = clamp(Math.round(transformSession.crop.h), 64, 4096);

    docEpochRef.current++;
    pushUndo();
    const curLayers = layersRef.current;
    const nextMap = new Map<string, HTMLCanvasElement>();
    for (const l of curLayers) {
      const oldCanvas = layerCanvasesRef.current.get(l.id);
      const nextCanvas = createOffscreenCanvas(newW, newH);
      const nctx = nextCanvas.getContext('2d');
      if (nctx && oldCanvas) {
        nctx.drawImage(oldCanvas, -cropX, -cropY);
      }
      nextMap.set(l.id, nextCanvas);
    }
    layerCanvasesRef.current = nextMap;
    docSizeRef.current = { w: newW, h: newH };
    setDocSize({ w: newW, h: newH });
    if (puppetShapesRef.current.length > 0 && (cropX !== 0 || cropY !== 0)) {
      const shiftedShapes = puppetShapesRef.current
        .map((s) => ({
          ...s,
          ox: s.ox - cropX,
          oy: s.oy - cropY,
          controlPoints: s.controlPoints.map((p) => ({ x: p.x - cropX, y: p.y - cropY })),
        }))
        .filter((s) => s.ox + s.w > 0 && s.oy + s.h > 0 && s.ox < newW && s.oy < newH);
      puppetShapesRef.current = shiftedShapes;
      setPuppetShapes(shiftedShapes);
    }
    if (tapeStripsRef.current.length > 0 && (cropX !== 0 || cropY !== 0)) {
      const shiftedStrips = tapeStripsRef.current.map((s) => ({
        ...s,
        points: s.points.map((p) => ({ x: p.x - cropX, y: p.y - cropY })),
      }));
      tapeStripsRef.current = shiftedStrips;
      setTapeStrips(shiftedStrips);
    }
    setSelection(null);
    setTransformSession(null);
    bumpThumbVersion();
    requestAnimationFrame(() => canvasRef.current?.fitToScreen());
  }, [
    transformSession,
    pushUndo,
    ensureLayerCanvas,
    bumpThumbVersion,
    isPhotoshopHost,
    registerWarpedTransformShapeForPuppet,
  ]);

  const cancelTransform = useCallback(() => {
    setTransformSession(null);
  }, []);

  transformActionsRef.current = {
    start: () => startTransform(),
    cancel: cancelTransform,
  };

  const toolItems: Array<{ id: ToolId; label: string; shortcut: string; icon: React.ReactNode }> = [
    { id: 'lasso', label: 'Lasso', shortcut: formatShortcutLabel(shortcuts['tool:lasso']), icon: <Lasso className="w-4 h-4" /> },
    { id: 'smudgeLasso', label: 'Smudge', shortcut: formatShortcutLabel(shortcuts['tool:smudgeLasso']), icon: <Blend className="w-4 h-4" /> },
    { id: 'rectMarquee', label: 'Rect', shortcut: formatShortcutLabel(shortcuts['tool:rectMarquee']), icon: <Square className="w-4 h-4" /> },
    { id: 'ellipseMarquee', label: 'Ellipse', shortcut: formatShortcutLabel(shortcuts['tool:ellipseMarquee']), icon: <Circle className="w-4 h-4" /> },
    { id: 'brushTool', label: 'Brush', shortcut: formatShortcutLabel(shortcuts['tool:brushTool']), icon: <Brush className="w-4 h-4" /> },
    { id: 'oilBrush', label: 'Oil', shortcut: formatShortcutLabel(shortcuts['tool:oilBrush']), icon: <Paintbrush className="w-4 h-4" /> },
    {
      id: 'fanBrush',
      label: 'Fan',
      shortcut: formatShortcutLabel(shortcuts['tool:fanBrush']),
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
          <path d="M12 21v-6" />
          <path d="M10.5 15h3l1.2-2.2H9.3L10.5 15z" />
          <path d="M9.3 12.8L4 6.5" />
          <path d="M10.4 12.8L7.5 4.5" />
          <path d="M12 12.8V3.5" />
          <path d="M13.6 12.8L16.5 4.5" />
          <path d="M14.7 12.8L20 6.5" />
        </svg>
      ),
    },
    {
      id: 'washBrush',
      label: 'Wash',
      shortcut: formatShortcutLabel(shortcuts['tool:washBrush']),
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
          <path d="M12 21v-5.5" />
          <rect x="8.5" y="11.5" width="7" height="4" rx="1" />
          <path d="M7.5 11.5c0-4.2 1.8-7.5 4.5-7.5s4.5 3.3 4.5 7.5z" />
          <path d="M5 18.5c2 1.2 4.5 1.2 7 0s5-1.2 7 0" opacity="0.7" />
        </svg>
      ),
    },
    {
      id: 'watercolorBrush',
      label: 'Watercolor',
      shortcut: formatShortcutLabel(shortcuts['tool:watercolorBrush']),
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
          <path d="M10.5 20.5v-4.2" />
          <path d="M8.5 16.3h4l.7-2.8H7.8l.7 2.8z" />
          <path d="M7.8 13.5C7.6 9.8 9.2 6.8 10.5 3.8c1.3 3 2.9 6 2.7 9.7z" />
          <path d="M17.8 6.5c1.5 2 2.4 3.4 2.4 4.7a2.4 2.4 0 1 1-4.8 0c0-1.3.9-2.7 2.4-4.7z" />
        </svg>
      ),
    },
    { id: 'penTool', label: 'Pen', shortcut: formatShortcutLabel(shortcuts['tool:penTool']), icon: <PenTool className="w-4 h-4" /> },
    {
      id: 'tapeTool',
      label: 'Tape',
      shortcut: formatShortcutLabel(shortcuts['tool:tapeTool']),
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
          <path d="M3 14.5l13.5-9.5 4.5 5L7.5 19.5l-1.3-1.7-2 .7-.2-2-1-2z" />
          <path d="M8.5 10.6l3 3.4" opacity="0.7" />
          <path d="M12.3 8l3 3.4" opacity="0.7" />
        </svg>
      ),
    },
    {
      id: 'puppetTool',
      label: 'Puppet',
      shortcut: formatShortcutLabel(shortcuts['tool:puppetTool']),
      icon: (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
          <path d="M6.5 6.5l10.5-1.8 2.3 9-8 5.8-6.3-4.7z" strokeDasharray="2.5 2" />
          <circle cx="6.5" cy="6.5" r="2.2" fill="currentColor" />
          <circle cx="17" cy="4.7" r="2.2" fill="currentColor" />
          <circle cx="19.3" cy="13.7" r="2.2" fill="currentColor" />
          <circle cx="11.3" cy="19.5" r="2.2" fill="currentColor" />
          <circle cx="5" cy="14.8" r="2.2" fill="currentColor" />
        </svg>
      ),
    },
    { id: 'eyedropper', label: 'Pick', shortcut: `${formatShortcutLabel(shortcuts['tool:eyedropper'])} / Alt`, icon: <Pipette className="w-4 h-4" /> },
  ];

  const rigToolItems: Array<{ id: ToolId; label: string; group: 'bone' | 'vector'; icon: React.ReactNode }> = [
    { id: 'bonePose', label: 'Pose', group: 'bone', icon: <Move className="w-4 h-4" /> },
    { id: 'boneAdd', label: 'Add Bone', group: 'bone', icon: <Bone className="w-4 h-4" /> },
    { id: 'boneReparent', label: 'Reparent', group: 'bone', icon: <GitBranch className="w-4 h-4" /> },
    { id: 'boneBind', label: 'Bind', group: 'bone', icon: <Link2 className="w-4 h-4" /> },
    { id: 'vectorShape', label: 'Vector', group: 'vector', icon: <Spline className="w-4 h-4" /> },
    { id: 'liquidShape', label: 'Liquid', group: 'vector', icon: <Droplets className="w-4 h-4" /> },
    { id: 'pointTweak', label: 'Points', group: 'vector', icon: <MousePointerClick className="w-4 h-4" /> },
  ];

  const sideTabs: Array<{
    id: StudioTabId;
    label: string;
    title: string;
    icon: React.ReactNode;
  }> = [
    ...(animationMode && !isPhotoshopHost
      ? ([{ id: 'rig', label: 'Rig', title: 'Bones, Smart Bones, Vector & Layer Effects', icon: <Bone className="w-4 h-4" /> }] as const)
      : []),
    { id: 'paint', label: 'Mix', title: 'Pigment Wetness & Opacity', icon: <Droplets className="w-4 h-4" /> },
    { id: 'presets', label: 'Look', title: 'Look & Presets', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'brush', label: 'Tool', title: 'Active Tool, Mode & FX Settings', icon: <Sliders className="w-4 h-4" /> },
    { id: 'edge', label: 'Edge', title: 'Lasso Edge & Fill Mode', icon: <Lasso className="w-4 h-4" /> },
    { id: 'spen', label: 'Pen', title: 'Wacom & S Pen Pressure, Tilt & Palm Rejection', icon: <PenTool className="w-4 h-4" /> },
  ];

  const mobileTabs = sideTabs;

  const activeLayer = layers.find((l) => l.id === activeLayerId);
  const currentActivePoses =
    rigPoseOverride ??
    sampleBonePoseAtFrame(rigState.bones, rigState.boneKeyframes, activeAnimFrameIdx);

  const renderRigInspector = () => (
    <RigInspectorPanel
      tool={tool}
      rigState={rigState}
      activePoses={currentActivePoses}
      selectedBoneId={selectedBoneId}
      selectedVectorShapeId={selectedVectorShapeId}
      vectorDraftKind={vectorDraftKind}
      smartRecordSession={smartRecordSession}
      showRigOverlay={showRigOverlay}
      activeLayer={activeLayer}
      fgColorHex={rgbToHex(fgColor)}
      onToggleShowRigOverlay={() => setShowRigOverlay((v) => !v)}
      onChangeVectorDraftKind={setVectorDraftKind}
      onSelectBone={setSelectedBoneId}
      onUpdateBone={handleUpdateBone}
      onResetBonePose={handleResetBonePose}
      onDeleteBone={handleDeleteBone}
      onStartSmartBoneRecord={handleStartSmartBoneRecord}
      onFinishSmartBoneRecord={handleFinishSmartBoneRecord}
      onCancelSmartBoneRecord={handleCancelSmartBoneRecord}
      onDeleteSmartStop={handleDeleteSmartStop}
      onSelectVectorShape={setSelectedVectorShapeId}
      onUpdateVectorShape={handleUpdateVectorShape}
      onKeyVectorShape={() => handleAddVectorKeyframe(activeAnimFrameIdx)}
      onBakeVectorShapeToLayer={handleBakeVectorShapeToLayer}
      onDeleteVectorShape={handleDeleteVectorShape}
      onUpdateLayerBinding={handleUpdateLayerBinding}
      onUpdateLayerEffects={handleUpdateLayerEffects}
      lassoToLiquid={lassoToLiquidAuto}
      onToggleLassoToLiquid={setLassoToLiquidAuto}
      onUpdateFloorLine={(patch) => handleUpdateFloorLine(patch, true)}
      onResetFloorLine={handleResetFloorLine}
    />
  );

  const renderPigmentMixSection = () => (
    <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5">
      <div className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[#989aa6] mb-1">
        Pigment &amp; Wetness
      </div>
      <SliderControl
        label="Wet to Dry"
        value={settings.dry}
        min={0}
        max={100}
        suffix="%"
        onChange={(v) => updateSetting('dry', v)}
      />
      <SliderControl
        label="Dry Texture Scale"
        value={settings.dryScale}
        min={25}
        max={300}
        step={5}
        suffix="%"
        onChange={(v) => updateSetting('dryScale', v)}
      />
      <SliderControl
        label="Pressure -> Wet / Dry"
        value={settings.pressureDry}
        min={0}
        max={100}
        suffix="%"
        onChange={(v) => updateSetting('pressureDry', v)}
      />
      <SliderControl
        label="Colour Variation"
        value={settings.colour}
        min={0}
        max={100}
        suffix="%"
        onChange={(v) => updateSetting('colour', v)}
      />
      <SliderControl
        label="Warm / Cool Shift"
        value={settings.warmcool}
        min={0}
        max={100}
        suffix="%"
        onChange={(v) => updateSetting('warmcool', v)}
      />
      <SliderControl
        label="Pigment Opacity"
        value={settings.opacity}
        min={5}
        max={100}
        suffix="%"
        onChange={(v) => updateSetting('opacity', v)}
      />
    </div>
  );

  const renderTabBody = (tabId: StudioTabId) => {
    switch (tabId) {
      case 'rig':
        return renderRigInspector();
      case 'paint':
        return renderPigmentMixSection();
      case 'presets':
        return (
          <div className="space-y-2.5">
            <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] px-2.5 py-1.5">
              <SwitchControl
                label="Lighting (Canvas Wet 3D)"
                description="Studio spotlight beam + diffused spill, height cast shadows & wet specular"
                checked={settings.canvasWetLook}
                onChange={(v) => {
                  updateSetting('canvasWetLook', v);
                  if (!v && activeTuningPopover === 'canvasWet') setActiveTuningPopover(null);
                }}
              />
              {!isPhotoshopHost && (
                <>
                  <SwitchControl
                    label="Tilt Lighting"
                    description={
                      settings.canvasWetTilt
                        ? tiltSensorActive
                          ? 'Live gyro active — tilt device to move spotlight'
                          : 'Waiting for device tilt sensor (tap Zero on iOS if needed)'
                        : 'Move 3D spotlight by tilting your phone or tablet'
                    }
                    checked={settings.canvasWetTilt}
                    onChange={(v) => {
                      void handleToggleTiltLighting(v);
                    }}
                  />
                  {tiltStatusNote && (
                    <div className="text-[10px] text-[#f5b041] px-0.5 pb-1">{tiltStatusNote}</div>
                  )}
                </>
              )}
              <div className="pt-1.5 border-t border-[#2c2c34]/80">
                <div className="flex items-center justify-between gap-1.5 mb-1">
                  <span className="text-[10px] text-[#989aa6]">Lamp Presets</span>
                  <div className="flex items-center gap-1">
                    {settings.canvasWetTilt && !isPhotoshopHost && (
                      <button
                        type="button"
                        onClick={() => void handleZeroTiltLighting()}
                        title="Recalibrate neutral tilt position"
                        className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer transition-colors bg-[#2f3b28] text-[#b9f397] hover:bg-[#3b4b32]"
                      >
                        Zero
                      </button>
                    )}
                    {(
                      [
                        { label: 'TL', lx: 22, ly: 22, angle: -45 },
                        { label: 'Top', lx: 50, ly: 16, angle: 0 },
                        { label: 'TR', lx: 78, ly: 22, angle: 45 },
                        { label: 'Ctr', lx: 50, ly: 48, angle: 0 },
                      ] as const
                    ).map((preset) => {
                      const active =
                        Math.abs(settings.canvasWetLightX - preset.lx) <= 4 &&
                        Math.abs(settings.canvasWetLightY - preset.ly) <= 4;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            recalibrateTilt(preset.lx, preset.ly);
                            setSettings((prev) => ({
                              ...prev,
                              canvasWetLook: true,
                              canvasWetLightX: preset.lx,
                              canvasWetLightY: preset.ly,
                              canvasWetAngle: preset.angle,
                            }));
                          }}
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#2b4f81] text-[#e0edff]'
                              : 'bg-[#2a2a34] text-[#989aa6] hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <LightPositionPad
                  x={settings.canvasWetLightX}
                  y={settings.canvasWetLightY}
                  onChange={(lx, ly) => {
                    recalibrateTilt(lx, ly);
                    scheduleLampPosition(lx, ly, true);
                  }}
                />
                <SliderControl
                  label="Light Intensity"
                  value={settings.canvasWetIntensity}
                  min={10}
                  max={200}
                  step={5}
                  suffix="%"
                  onChange={(v) =>
                    setSettings((prev) => ({
                      ...prev,
                      canvasWetLook: true,
                      canvasWetIntensity: v,
                    }))
                  }
                />
                <SliderControl
                  label="Specular Tightness"
                  value={settings.canvasWetSpecTightness}
                  min={5}
                  max={100}
                  step={1}
                  formatValue={(v) => (v / 100).toFixed(2)}
                  onChange={(v) =>
                    setSettings((prev) => ({
                      ...prev,
                      canvasWetLook: true,
                      canvasWetSpecTightness: v,
                    }))
                  }
                />
                <SliderControl
                  label="Shadow Strength"
                  value={settings.canvasWetShadowStrength}
                  min={0}
                  max={100}
                  step={1}
                  formatValue={(v) => (v / 100).toFixed(2)}
                  onChange={(v) =>
                    setSettings((prev) => ({
                      ...prev,
                      canvasWetLook: true,
                      canvasWetShadowStrength: v,
                    }))
                  }
                />
                <SliderControl
                  label="Light Size"
                  value={settings.canvasWetReach}
                  min={10}
                  max={100}
                  step={1}
                  formatValue={(v) => (v / 100).toFixed(2)}
                  onChange={(v) =>
                    setSettings((prev) => ({
                      ...prev,
                      canvasWetLook: true,
                      canvasWetReach: v,
                    }))
                  }
                />
                <SliderControl
                  label="Height Strength"
                  value={settings.canvasWetHeightStrength}
                  min={0}
                  max={200}
                  step={5}
                  formatValue={(v) => (v / 100).toFixed(2)}
                  onChange={(v) =>
                    setSettings((prev) => ({
                      ...prev,
                      canvasWetLook: true,
                      canvasWetHeightStrength: v,
                    }))
                  }
                />
              </div>
            </div>
            <div
              className={`bg-[#212126] border border-[#2c2c34] rounded-[10px] px-2.5 py-1.5 transition-opacity ${
                settings.canvasWetLook ? 'opacity-65' : ''
              }`}
            >
              <SwitchControl
                label="Oil Wet Look (Per Stroke)"
                description={
                  settings.canvasWetLook
                    ? 'Ignored while Canvas Wet (Global) is On — strokes react globally instead'
                    : 'Add glossy impasto ridges & wet specular shine to Lasso, Brush & Oil strokes'
                }
                checked={settings.oilWetLook}
                onChange={(v) => updateSetting('oilWetLook', v)}
              />
              <div className="pt-1 border-t border-[#2c2c34]/80">
                <div className="flex items-center justify-between gap-2 mb-0.5">
                  <span className="text-[10px] text-[#989aa6]">
                    Stroke Wet Light ({settings.wetLightAngle === 0 ? 'Top-Lit' : `${settings.wetLightAngle}°`})
                  </span>
                  {settings.wetLightAngle !== 0 && !settings.canvasWetLook && (
                    <button
                      type="button"
                      onClick={() => updateSetting('wetLightAngle', 0)}
                      className="text-[10px] font-semibold text-[#7ab8ff] hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      Reset 0° (Top)
                    </button>
                  )}
                </div>
                <SliderControl
                  label="Stroke Light Direction"
                  value={settings.wetLightAngle}
                  min={-180}
                  max={180}
                  step={5}
                  suffix="°"
                  disabled={settings.canvasWetLook}
                  onChange={(v) => updateSetting('wetLightAngle', v)}
                />
                <SliderControl
                  label="Oil Highlight Intensity"
                  value={settings.wetLightIntensity}
                  min={0}
                  max={200}
                  step={5}
                  suffix="%"
                  disabled={settings.canvasWetLook}
                  onChange={(v) => updateSetting('wetLightIntensity', v)}
                />
              </div>
            </div>
            <StrokePreviewCard
              settings={settings}
              fgColor={rgbCss(fgColor)}
              activeBuiltIn={activeBuiltIn}
              savedPresets={savedPresets}
              activeSavedId={activeSavedId}
              onApplyBuiltIn={applyBuiltInPreset}
              onStorePreset={handleStorePreset}
              onLoadSaved={handleLoadSavedPreset}
              onDeleteSaved={handleDeleteSavedPreset}
            />
          </div>
        );
      case 'brush': {
        const ctx = resolveActiveToolContext(tool, settings, animationMode);
        const turnOffActiveMode = () => {
          setActiveBuiltIn(null);
          setActiveSavedId(null);
          if (ctx.id === 'eraser') {
            setSettings((prev) => ({ ...prev, eraserMode: false }));
          } else if (ctx.id === 'oilPro') {
            setSettings((prev) => ({ ...prev, oilPro: false }));
          } else if (ctx.id === 'proBrush') {
            setSettings((prev) => ({ ...prev, proBrush: false }));
          } else if (ctx.id === 'gouachePro') {
            setSettings((prev) => ({ ...prev, gouachePro: false }));
          } else if (ctx.id === 'proMode') {
            setSettings((prev) => ({ ...prev, proMode: false }));
          } else if (ctx.id === 'pureNoise') {
            setSettings((prev) => ({ ...prev, pureNoise: false }));
          } else if (ctx.id === 'hatchingCharcoal') {
            setSettings((prev) => ({ ...prev, hatchingCharcoal: false }));
          } else if (ctx.id === 'mixerLasso') {
            setSettings((prev) => ({ ...prev, mixerLasso: false }));
          } else if (ctx.id === 'smudge') {
            setSettings((prev) => ({ ...prev, smudgeMode: false, oilSmudge: false, oilMix: false }));
          } else if (ctx.id === 'wash') {
            setSettings((prev) => ({ ...prev, washMode: false }));
          }
        };

        const modeHeader = (
          <div className="mb-2 pb-2 border-b border-[#2e2f3a] flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: ctx.accent }}
              />
              <span className="text-[12px] font-semibold text-[#f1f3f8] truncate">
                {showAllToolSettings ? 'All Modes & Tools' : ctx.label}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {!showAllToolSettings && ctx.canTurnOffMode && (
                <button
                  type="button"
                  onClick={turnOffActiveMode}
                  className="px-2 py-0.5 rounded-[5px] bg-[#2a2326] hover:bg-[#3b292e] border border-[#f87171]/35 text-[10px] font-semibold text-[#fca5a5] cursor-pointer"
                >
                  Off
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAllToolSettings((v) => !v)}
                aria-pressed={showAllToolSettings}
                title={showAllToolSettings ? 'Show only active tool settings' : 'Show all modes and engines'}
                className={`px-2 py-0.5 rounded-[5px] border text-[10px] font-semibold cursor-pointer transition-colors ${
                  showAllToolSettings
                    ? 'bg-[#4584f3] border-[#93c5fd]/75 text-white'
                    : 'bg-[#262630] border-[#353746] text-[#aeb3c2] hover:text-white'
                }`}
              >
                {showAllToolSettings ? 'Focused' : 'All'}
              </button>
            </div>
          </div>
        );

        const commonBrushSizeAndPressure = ctx.isBrushLike ? (
          <>
            <SliderControl
              label="Brush Size"
              value={settings.brush}
              min={1}
              max={25}
              suffix="%"
              onChange={(v) => updateSetting('brush', v)}
            />
            <SliderControl
              label="Size Pressure"
              value={settings.pressureSize}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('pressureSize', v)}
            />
          </>
        ) : null;

        const commonWetDryControls = (
          <>
            <SliderControl
              label="Wet to Dry"
              value={settings.dry}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('dry', v)}
            />
            <SliderControl
              label="Dry Texture Scale"
              value={settings.dryScale}
              min={25}
              max={300}
              step={5}
              suffix="%"
              onChange={(v) => updateSetting('dryScale', v)}
            />
          </>
        );

        const commonAngleControls = (
          <div className="pt-1.5 mt-1 border-t border-[#2c2c34]/80">
            <SwitchControl
              label="Auto Stroke Angle"
              description="Match longest axis of lasso or brush stroke"
              checked={settings.auto}
              onChange={(v) => updateSetting('auto', v)}
            />
            <AngleDial
              angle={settings.angle}
              auto={settings.auto}
              onChange={(deg) => {
                setActiveBuiltIn(null);
                setActiveSavedId(null);
                setSettings((prev) => ({ ...prev, angle: deg, auto: false }));
              }}
            />
          </div>
        );

        if (!showAllToolSettings) {
          return (
            <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5 space-y-1">
              {modeHeader}

              {ctx.id === 'oilPro' && (
                <div className="space-y-1">
                  <div className="grid grid-cols-2 gap-1 pb-1">
                    {OIL_PRO_PRESETS.map((preset) => {
                      const active = settings.oilProStyle === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.hint}
                          onClick={() => {
                            setActiveBuiltIn(null);
                            setActiveSavedId(null);
                            setSettings((prev) => ({ ...prev, ...preset.patch, oilPro: true }));
                          }}
                          className={`px-2 py-1.5 rounded-md border text-[10.5px] font-semibold text-left truncate cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#b45309]/45 border-[#fbbf24] text-[#fef3c7]'
                              : 'bg-[#251d14] border-[#42301c] text-[#d6be9c] hover:text-white hover:bg-[#312518]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <SliderControl label="Tip Splay & Flex" value={settings.oilProSplay} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilProSplay', v)} />
                  <SliderControl label="Impasto Body" value={settings.oilProBody} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilProBody', v)} />
                  <SliderControl label="Wet Color Mix" value={settings.oilProMix} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilProMix', v)} />
                  <SliderControl label="Paint Load" value={settings.oilProLoad} min={10} max={100} suffix="%" onChange={(v) => updateSetting('oilProLoad', v)} />
                  <SliderControl label="Bristle Color Jitter" value={settings.oilBristleColorVar} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilBristleColorVar', v)} />
                  <SliderControl label="Stroke Color Jitter" value={settings.oilStrokeColorVar} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilStrokeColorVar', v)} />
                  {commonBrushSizeAndPressure}
                  {commonWetDryControls}
                  <SliderControl label="Pressure -> Wet / Dry" value={settings.pressureDry} min={0} max={100} suffix="%" onChange={(v) => updateSetting('pressureDry', v)} />
                  {commonAngleControls}
                </div>
              )}

              {ctx.id === 'proBrush' && (
                <div className="space-y-1">
                  <div className="grid grid-cols-3 gap-1 pb-1">
                    {PRO_BRUSH_PRESETS.map((preset) => {
                      const active = settings.proBrushTip === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.hint}
                          onClick={() => {
                            setActiveBuiltIn(null);
                            setActiveSavedId(null);
                            setSettings((prev) => ({ ...prev, ...preset.patch, proBrush: true }));
                          }}
                          className={`px-1.5 py-1.5 rounded-md border text-[10px] font-semibold text-center truncate cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#0284c7]/45 border-[#7dd3fc] text-[#e0f2fe]'
                              : 'bg-[#16222c] border-[#253b4d] text-[#9ec5de] hover:text-white hover:bg-[#1d2e3c]'
                          }`}
                        >
                          {preset.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                  {settings.showTipVisualizer !== false && (
                    <TipVisualizer settings={settings} telemetry={pointerTelemetry} />
                  )}
                  <SwitchControl
                    label="Tip Visualizer"
                    checked={settings.showTipVisualizer !== false}
                    onChange={(v) => updateSetting('showTipVisualizer', v)}
                  />
                  {settings.proBrushTip !== 'thinDetail' && (
                    <>
                      <SliderControl label="Barrel Rotation" value={settings.proBrushTipAngle} min={0} max={360} suffix="°" onChange={(v) => updateSetting('proBrushTipAngle', v)} />
                      <SwitchControl label="Stylus Barrel Roll" description="Live fan/flat head rotation via Apple Pencil Pro / Art Pen twist" checked={settings.proBrushBarrelRoll} onChange={(v) => updateSetting('proBrushBarrelRoll', v)} />
                      <SwitchControl label="Tilt Azimuth Follow" description="Steer tip angle using pen tilt direction" checked={settings.proBrushTiltFollow} onChange={(v) => updateSetting('proBrushTiltFollow', v)} />
                    </>
                  )}
                  {settings.proBrushTip === 'fanBarrel' && (
                    <SliderControl label="Fan Tuft Separation" value={settings.proBrushSeparation} min={0} max={100} suffix="%" onChange={(v) => updateSetting('proBrushSeparation', v)} />
                  )}
                  <SliderControl label="Matte Chalk Opacity" value={settings.proBrushChalk} min={0} max={100} suffix="%" onChange={(v) => updateSetting('proBrushChalk', v)} />
                  <SliderControl label="Paint Flow & Load" value={settings.proBrushFlow} min={10} max={100} suffix="%" onChange={(v) => updateSetting('proBrushFlow', v)} />
                  <SliderControl label="Underlayer Mix" value={settings.proBrushMix} min={0} max={100} suffix="%" onChange={(v) => updateSetting('proBrushMix', v)} />
                  {commonBrushSizeAndPressure}
                  {commonWetDryControls}
                  <SliderControl label="Pressure -> Wet / Dry" value={settings.pressureDry} min={0} max={100} suffix="%" onChange={(v) => updateSetting('pressureDry', v)} />
                </div>
              )}

              {ctx.id === 'gouachePro' && (
                <div className="space-y-1">
                  <div className="grid grid-cols-2 gap-1 pb-1">
                    {GOUACHE_PRO_PRESETS.map((preset) => {
                      const active = settings.gouacheProStyle === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.hint}
                          onClick={() => {
                            setActiveBuiltIn(null);
                            setActiveSavedId(null);
                            setSettings((prev) => ({ ...prev, ...preset.patch }));
                          }}
                          className={`px-2 py-1.5 rounded-md border text-[10px] font-semibold text-left truncate cursor-pointer transition-colors ${
                            preset.id === 'heavyStroke' ? 'col-span-2 text-center' : ''
                          } ${
                            active
                              ? 'bg-[#b85d3b]/40 border-[#f2b594] text-[#fff1e6]'
                              : 'bg-[#241d1a] border-[#3d2d26] text-[#c7b3a8] hover:text-white hover:bg-[#2f2420]'
                          }`}
                        >
                          {preset.id === 'heavyStroke' ? 'Heavy Stroke (Lasso & All Brushes)' : preset.label}
                        </button>
                      );
                    })}
                  </div>
                  {settings.gouacheProStyle === 'heavyStroke' && (
                    <div className="pt-1 pb-0.5 space-y-1 border-b border-[#3b261e]/80">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold text-[#f2b594] truncate">
                          Lasso Alpha: {HEAVY_STROKE_ALPHAS[clamp(settings.heavyStrokeAlpha, 0, HEAVY_STROKE_ALPHAS.length - 1)]?.name ?? 'Primary'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const max = HEAVY_STROKE_ALPHAS.length - 1;
                            const next = 1 + Math.floor(Math.random() * max);
                            updateSetting('heavyStrokeAlpha', next === settings.heavyStrokeAlpha ? (next % max) + 1 : next);
                          }}
                          className="px-1.5 py-0.5 rounded bg-[#b85d3b]/35 border border-[#f2b594]/50 text-[9px] font-semibold text-[#fff1e6] hover:bg-[#b85d3b]/55 cursor-pointer"
                        >
                          Random
                        </button>
                      </div>
                      <SliderControl label="Alpha Randomize" value={settings.heavyStrokeAlpha} min={0} max={HEAVY_STROKE_ALPHAS.length - 1} step={1} onChange={(v) => updateSetting('heavyStrokeAlpha', Math.round(v))} />
                    </div>
                  )}
                  <SliderControl label="Water / Cream Flow" value={settings.gouacheProFlow} min={0} max={100} suffix="%" onChange={(v) => updateSetting('gouacheProFlow', v)} />
                  <SliderControl label="Underlayer Reactivation" value={settings.gouacheProReactivate} min={0} max={100} suffix="%" onChange={(v) => updateSetting('gouacheProReactivate', v)} />
                  <SliderControl label="Matte Chalk Opacity" value={settings.gouacheProChalk} min={0} max={100} suffix="%" onChange={(v) => updateSetting('gouacheProChalk', v)} />
                  <SliderControl label="Paper Tooth Catch" value={settings.gouacheProTooth} min={0} max={100} suffix="%" onChange={(v) => updateSetting('gouacheProTooth', v)} />
                  <SliderControl label="Bristle Color Jitter" value={settings.oilBristleColorVar} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilBristleColorVar', v)} />
                  <SliderControl label="Stroke Color Jitter" value={settings.oilStrokeColorVar} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilStrokeColorVar', v)} />
                  {commonBrushSizeAndPressure}
                  {commonWetDryControls}
                  <SliderControl label="Pressure -> Wet / Dry" value={settings.pressureDry} min={0} max={100} suffix="%" onChange={(v) => updateSetting('pressureDry', v)} />
                  {commonAngleControls}
                </div>
              )}

              {ctx.id === 'proMode' && (
                <div className="space-y-1">
                  {commonWetDryControls}
                  <SliderControl label="Opacity" value={settings.opacity} min={5} max={100} suffix="%" onChange={(v) => updateSetting('opacity', v)} />
                  <SliderControl label="Dryness Edge" value={settings.edge} min={0} max={100} suffix="%" onChange={(v) => updateSetting('edge', v)} />
                  <SwitchControl label="Organic Dryness Edge" description="Off keeps classic blocky edges; On uses organic woven-canvas edges & heel moat" checked={settings.organicDryEdge} onChange={(v) => updateSetting('organicDryEdge', v)} />
                  <SliderControl label="Smooth Selection" value={settings.smooth} min={0} max={40} suffix="px" onChange={(v) => updateSetting('smooth', v)} />
                  <SliderControl label="Edge Wobble" value={settings.wobble} min={0} max={20} onChange={(v) => updateSetting('wobble', v)} />
                  <SliderControl label="Edge Jitter" value={settings.edgeJitter} min={0} max={100} suffix="%" onChange={(v) => updateSetting('edgeJitter', v)} />
                  <SliderControl label="Edge Blur" value={settings.blur} min={0} max={100} suffix="px" onChange={(v) => updateSetting('blur', v)} />
                  {commonAngleControls}
                </div>
              )}

              {ctx.id === 'pureNoise' && (
                <div className="space-y-1">
                  <div className="flex flex-wrap gap-1 pb-1">
                    {PURE_NOISE_PRESETS.map((np) => (
                      <button
                        key={np.id}
                        type="button"
                        onClick={() => updateSetting('pureNoisePreset', np.id)}
                        className={`px-2 py-1 rounded-[6px] text-[10px] font-semibold cursor-pointer transition-colors border ${
                          settings.pureNoisePreset === np.id
                            ? 'bg-[#0d9488] border-[#5eead4]/75 text-white'
                            : 'bg-[#262730] border-[#343644] text-[#a9acb8] hover:text-white'
                        }`}
                      >
                        {np.label}
                      </button>
                    ))}
                  </div>
                  <SliderControl label="Noise / Grain Size" value={settings.pureNoiseSize} min={1} max={100} onChange={(v) => updateSetting('pureNoiseSize', v)} />
                  <SliderControl label="Noise Spread / Distance" value={settings.pureNoiseSpread} min={0} max={100} suffix="%" onChange={(v) => updateSetting('pureNoiseSpread', v)} />
                  <SliderControl label="Noise / Grain Density" value={settings.pureNoiseDensity} min={1} max={100} suffix="%" onChange={(v) => updateSetting('pureNoiseDensity', v)} />
                  <div className="pt-1 pb-0.5 flex items-center justify-between gap-2 border-t border-[#292931]">
                    <span className="text-[11px] font-medium text-[#d4d6de]">Falloff Direction</span>
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#121217] border border-[#2c2e3a]">
                      <button type="button" onClick={() => updateSetting('pureNoiseInward', false)} className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${!settings.pureNoiseInward ? 'bg-[#0d9488] text-white' : 'text-[#989aa6] hover:text-white'}`}>Created →</button>
                      <button type="button" onClick={() => updateSetting('pureNoiseInward', true)} className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${settings.pureNoiseInward ? 'bg-[#0d9488] text-white' : 'text-[#989aa6] hover:text-white'}`}>← Closed</button>
                    </div>
                  </div>
                  {commonBrushSizeAndPressure}
                  {commonWetDryControls}
                  <SliderControl label="Opacity" value={settings.opacity} min={5} max={100} suffix="%" onChange={(v) => updateSetting('opacity', v)} />
                </div>
              )}

              {ctx.id === 'hatchingCharcoal' && (
                <div className="space-y-1">
                  <SliderControl label="Hatch Line Density" value={settings.hatchDensity} min={10} max={100} suffix="%" onChange={(v) => updateSetting('hatchDensity', v)} />
                  <SliderControl label="Stroke Spacing" value={settings.hatchSpacing} min={10} max={200} suffix="%" onChange={(v) => updateSetting('hatchSpacing', v)} />
                  <SliderControl label="Stroke Curve" value={settings.hatchCurve} min={-100} max={100} suffix="%" centerZero onResetCenter={() => updateSetting('hatchCurve', 0)} onChange={(v) => updateSetting('hatchCurve', v)} />
                  <SliderControl label="Hatch Line Weight" value={settings.hatchWeight} min={10} max={100} suffix="%" onChange={(v) => updateSetting('hatchWeight', v)} />
                  <SliderControl label="Spiky End Overhang" value={settings.hatchExtend} min={0} max={100} suffix="%" onChange={(v) => updateSetting('hatchExtend', v)} />
                  <SliderControl label="Cross-Hatch Depth" value={settings.hatchCross} min={0} max={100} suffix="%" onChange={(v) => updateSetting('hatchCross', v)} />
                  {commonBrushSizeAndPressure}
                  {commonWetDryControls}
                  <SliderControl label="Opacity" value={settings.opacity} min={5} max={100} suffix="%" onChange={(v) => updateSetting('opacity', v)} />
                  {commonAngleControls}
                </div>
              )}

              {ctx.id === 'mixerLasso' && (
                <div className="space-y-1">
                  <SliderControl label="Noise Spread / Reach" value={settings.mixerSpread} min={0} max={100} suffix="%" onChange={(v) => updateSetting('mixerSpread', v)} />
                  <SliderControl label="Dab / Grain Size" value={settings.mixerSize} min={1} max={100} onChange={(v) => updateSetting('mixerSize', v)} />
                  <SliderControl label="Directional Pull" value={settings.mixerBalance} min={0} max={100} suffix="%" onChange={(v) => updateSetting('mixerBalance', v)} />
                  <div className="pt-1 pb-0.5 flex items-center justify-between gap-2 border-t border-[#292931]">
                    <span className="text-[11px] font-medium text-[#d4d6de]">Pull Direction</span>
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#121217] border border-[#2c2e3a]">
                      <button type="button" onClick={() => updateSetting('mixerInvert', false)} className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${!settings.mixerInvert ? 'bg-[#a855f7] text-white' : 'text-[#989aa6] hover:text-white'}`}>Created →</button>
                      <button type="button" onClick={() => updateSetting('mixerInvert', true)} className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${settings.mixerInvert ? 'bg-[#a855f7] text-white' : 'text-[#989aa6] hover:text-white'}`}>← Closed</button>
                    </div>
                  </div>
                  {commonBrushSizeAndPressure}
                  {commonWetDryControls}
                </div>
              )}

              {ctx.id === 'smudge' && (
                <div className="space-y-1">
                  <div className="grid grid-cols-4 gap-1 pb-1">
                    {([
                      { label: 'Classic', active: !settings.wetSmudge && !settings.oilSmudge, onClick: () => setSettings((p) => ({ ...p, smudgeMode: true, wetSmudge: false, oilSmudge: false, oilMix: false })) },
                      { label: 'Wet', active: settings.wetSmudge && !settings.oilSmudge, onClick: () => setSettings((p) => ({ ...p, smudgeMode: true, wetSmudge: true, oilSmudge: false, oilMix: false })) },
                      { label: 'Oil', active: settings.oilSmudge && !settings.oilMix, onClick: () => setSettings((p) => ({ ...p, smudgeMode: true, wetSmudge: false, oilSmudge: true, oilMix: false })) },
                      { label: 'Mix', active: settings.oilSmudge && settings.oilMix, onClick: () => setSettings((p) => ({ ...p, smudgeMode: true, wetSmudge: false, oilSmudge: true, oilMix: true })) },
                    ]).map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={opt.onClick}
                        className={`h-[26px] rounded-md border text-[10px] font-semibold cursor-pointer ${
                          opt.active
                            ? 'bg-[#c9812e] border-[#fde68a]/80 text-white'
                            : 'bg-[#1a1a20] border-[#303240] text-[#b4b8c6] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <SwitchControl label="Dilution" description="Off: drag & mix two colors richly without thinning; On: pale watery fade" checked={settings.smudgeDilution} onChange={(v) => updateSetting('smudgeDilution', v)} />
                  <SliderControl label="Paint Pickup" value={settings.smudgePickup} min={5} max={100} suffix="%" onChange={(v) => updateSetting('smudgePickup', v)} />
                  <SliderControl label="Mixing Strength" value={settings.smudgeMix} min={0} max={100} suffix="%" onChange={(v) => updateSetting('smudgeMix', v)} />
                  <SliderControl label="Blend Radius" value={settings.smudgeRadius} min={5} max={100} suffix="%" onChange={(v) => updateSetting('smudgeRadius', v)} />
                  <SliderControl label="Carry Distance" value={settings.smudgeCarry} min={5} max={100} suffix="%" onChange={(v) => updateSetting('smudgeCarry', v)} />
                  {settings.oilSmudge && (
                    <>
                      <div className="pt-1 pb-0.5">
                        <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#fbbf24] mb-1">Oil Bristle Profile</div>
                        <div className="grid grid-cols-2 gap-1">
                          {OIL_BRISTLE_PRESETS.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setSettings((prev) => ({ ...prev, ...preset.patch }))}
                              className={`px-2 py-1 rounded-md border text-[10px] font-semibold text-left truncate cursor-pointer ${
                                settings.oilBristleStyle === preset.id
                                  ? 'bg-[#b45309]/45 border-[#fbbf24] text-white'
                                  : 'bg-[#212128] border-[#30303a] text-[#b4b7c2] hover:text-white'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <SliderControl label="Bristle Color Jitter" value={settings.oilBristleColorVar} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilBristleColorVar', v)} />
                      <SliderControl label="Stroke Color Jitter" value={settings.oilStrokeColorVar} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilStrokeColorVar', v)} />
                    </>
                  )}
                  {commonBrushSizeAndPressure}
                  {commonWetDryControls}
                  <SliderControl label="Pressure -> Wet / Dry" value={settings.pressureDry} min={0} max={100} suffix="%" onChange={(v) => updateSetting('pressureDry', v)} />
                </div>
              )}

              {ctx.id === 'watercolorBrush' && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 pb-1">
                    <span className="text-[10.5px] font-semibold text-[#93c5fd]">Paper Surface</span>
                    <button
                      type="button"
                      onClick={() => setWetPaper((v) => !v)}
                      aria-pressed={wetPaper}
                      className={`px-2.5 py-1 rounded-md text-[10px] font-semibold cursor-pointer border ${
                        wetPaper
                          ? 'bg-[#0284c7] border-[#7dd3fc]/80 text-white'
                          : 'bg-[#23232c] border-[#343644] text-[#b8bac4] hover:text-white'
                      }`}
                    >
                      {wetPaper ? 'Wet Paper' : 'Dry Paper'}
                    </button>
                  </div>
                  <SliderControl label="Water Flow" value={settings.wcDilution} min={5} max={100} suffix="%" onChange={(v) => updateSetting('wcDilution', v)} />
                  <SliderControl label="Pigment Load" value={settings.wcPigment} min={10} max={100} suffix="%" onChange={(v) => updateSetting('wcPigment', v)} />
                  <SliderControl label="Mineral Granulation" value={settings.wcGranulation} min={0} max={100} suffix="%" onChange={(v) => updateSetting('wcGranulation', v)} />
                  <SliderControl label="Wet Bloom Spread" value={settings.wcBloom} min={0} max={100} suffix="%" onChange={(v) => updateSetting('wcBloom', v)} />
                  <SliderControl label="Backrun Edge Rim" value={settings.wcEdgeDark} min={0} max={100} suffix="%" onChange={(v) => updateSetting('wcEdgeDark', v)} />
                  {commonBrushSizeAndPressure}
                  {commonWetDryControls}
                  <SliderControl label="Pressure -> Wet / Dry" value={settings.pressureDry} min={0} max={100} suffix="%" onChange={(v) => updateSetting('pressureDry', v)} />
                </div>
              )}

              {ctx.id === 'wash' && (
                <div className="space-y-1">
                  <SliderControl label="Water Dilution" value={settings.washDilution} min={0} max={100} suffix="%" onChange={(v) => updateSetting('washDilution', v)} />
                  <SliderControl label="Pigment Concentration" value={settings.washConcentration} min={5} max={100} suffix="%" onChange={(v) => updateSetting('washConcentration', v)} />
                  <SliderControl label="Edge Pooling" value={settings.washPooling} min={0} max={100} suffix="%" onChange={(v) => updateSetting('washPooling', v)} />
                  <SliderControl label="Paper Absorption" value={settings.washAbsorption} min={0} max={100} suffix="%" onChange={(v) => updateSetting('washAbsorption', v)} />
                  {commonBrushSizeAndPressure}
                  {commonWetDryControls}
                  <SliderControl label="Pressure -> Wet / Dry" value={settings.pressureDry} min={0} max={100} suffix="%" onChange={(v) => updateSetting('pressureDry', v)} />
                </div>
              )}

              {ctx.id === 'fanBrush' && (
                <div className="space-y-1">
                  <SliderControl label="Fan Spread" value={settings.fanSpread} min={5} max={100} suffix="%" onChange={(v) => updateSetting('fanSpread', v)} />
                  <SliderControl label="Bristle Separation" value={settings.fanSeparation} min={5} max={100} suffix="%" onChange={(v) => updateSetting('fanSeparation', v)} />
                  <SliderControl label="Bristle Stiffness" value={settings.fanStiffness} min={5} max={100} suffix="%" onChange={(v) => updateSetting('fanStiffness', v)} />
                  <SliderControl label="Paint Load" value={settings.fanLoad} min={5} max={100} suffix="%" onChange={(v) => updateSetting('fanLoad', v)} />
                  <SwitchControl label="Barrel Rotation (Pen Twist)" description="Rotate fan tip 360° live using stylus barrel roll" checked={settings.fanBarrelRotation} onChange={(v) => updateSetting('fanBarrelRotation', v)} />
                  <SwitchControl label="Tilt Azimuth Rotation" description="Steer fan tip direction via stylus X/Y tilt" checked={settings.fanTiltRotation} onChange={(v) => updateSetting('fanTiltRotation', v)} />
                  <SliderControl label="Fan Tip Angle" value={settings.fanTipAngle} min={-180} max={180} step={5} suffix="°" centerZero onResetCenter={() => updateSetting('fanTipAngle', 0)} onChange={(v) => updateSetting('fanTipAngle', v)} />
                  <SliderControl label="Bristle Color Jitter" value={settings.oilBristleColorVar} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilBristleColorVar', v)} />
                  <SliderControl label="Stroke Color Jitter" value={settings.oilStrokeColorVar} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilStrokeColorVar', v)} />
                  {commonBrushSizeAndPressure}
                  {commonWetDryControls}
                  <SliderControl label="Pressure -> Wet / Dry" value={settings.pressureDry} min={0} max={100} suffix="%" onChange={(v) => updateSetting('pressureDry', v)} />
                </div>
              )}

              {ctx.id === 'oilBrush' && (
                <div className="space-y-1">
                  <div className="grid grid-cols-2 gap-1 pb-1">
                    {OIL_BRISTLE_PRESETS.map((preset) => {
                      const active = settings.oilBristleStyle === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.hint}
                          onClick={() => {
                            setActiveBuiltIn(null);
                            setActiveSavedId(null);
                            setSettings((prev) => ({ ...prev, ...preset.patch }));
                          }}
                          className={`px-2 py-1.5 rounded-md border text-[10px] font-semibold text-left truncate cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#1f6feb]/30 border-[#60a5fa] text-white'
                              : 'bg-[#212128] border-[#30303a] text-[#b4b7c2] hover:text-white hover:bg-[#2a2a33]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <SwitchControl label="Oil Wet Look (Per Stroke)" checked={settings.oilWetLook} onChange={(v) => updateSetting('oilWetLook', v)} />
                  {settings.oilWetLook && !settings.canvasWetLook && (
                    <>
                      <SliderControl label="Wet Light Direction" value={settings.wetLightAngle} min={-180} max={180} step={5} suffix="°" onChange={(v) => updateSetting('wetLightAngle', v)} />
                      <SliderControl label="Oil Highlight Intensity" value={settings.wetLightIntensity} min={0} max={200} step={5} suffix="%" onChange={(v) => updateSetting('wetLightIntensity', v)} />
                    </>
                  )}
                  <SliderControl label="Bristle Color Jitter" value={settings.oilBristleColorVar} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilBristleColorVar', v)} />
                  <SliderControl label="Stroke Color Jitter" value={settings.oilStrokeColorVar} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilStrokeColorVar', v)} />
                  {commonBrushSizeAndPressure}
                  {commonWetDryControls}
                  <SliderControl label="Dryness Edge" value={settings.edge} min={0} max={100} suffix="%" onChange={(v) => updateSetting('edge', v)} />
                  <SliderControl label="Pressure -> Wet / Dry" value={settings.pressureDry} min={0} max={100} suffix="%" onChange={(v) => updateSetting('pressureDry', v)} />
                  {commonAngleControls}
                </div>
              )}

              {ctx.id === 'brushTool' && (
                <div className="space-y-1">
                  <SwitchControl label="Gouache Brush Mode" description="Apply wet-to-dry bristle texture to brush strokes" checked={settings.brushMode} onChange={(v) => updateSetting('brushMode', v)} />
                  <SwitchControl label="Accumulate Real" description="Paint starts opaque & thins to paper-tooth scumble as you drag" checked={settings.accumulateReal} onChange={(v) => updateSetting('accumulateReal', v)} />
                  {commonBrushSizeAndPressure}
                  <SliderControl label="Opacity" value={settings.opacity} min={5} max={100} suffix="%" onChange={(v) => updateSetting('opacity', v)} />
                  {commonWetDryControls}
                  <SliderControl label="Dryness Edge" value={settings.edge} min={0} max={100} suffix="%" onChange={(v) => updateSetting('edge', v)} />
                  <SliderControl label="Stroke Spacing" value={settings.spacing} min={10} max={200} suffix="%" onChange={(v) => updateSetting('spacing', v)} />
                  <SliderControl label="Stroke Curve" value={settings.curve} min={0} max={100} suffix="%" onChange={(v) => updateSetting('curve', v)} />
                  <SliderControl label="Pressure -> Wet / Dry" value={settings.pressureDry} min={0} max={100} suffix="%" onChange={(v) => updateSetting('pressureDry', v)} />
                  <SliderControl label="Bristle Color Jitter" value={settings.oilBristleColorVar} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilBristleColorVar', v)} />
                  <SliderControl label="Stroke Color Jitter" value={settings.oilStrokeColorVar} min={0} max={100} suffix="%" onChange={(v) => updateSetting('oilStrokeColorVar', v)} />
                  {commonAngleControls}
                </div>
              )}

              {(ctx.id === 'lasso' || ctx.id === 'rectMarquee' || ctx.id === 'ellipseMarquee') && (
                <div className="space-y-1">
                  <SwitchControl label="Instant Fill on Release" checked={settings.instant} onChange={(v) => updateSetting('instant', v)} />
                  <SwitchControl label="New Layer per Fill" checked={settings.newLayer} onChange={(v) => updateSetting('newLayer', v)} />
                  <SliderControl label="Opacity" value={settings.opacity} min={5} max={100} suffix="%" onChange={(v) => updateSetting('opacity', v)} />
                  {commonWetDryControls}
                  <SliderControl label="Dryness Edge" value={settings.edge} min={0} max={100} suffix="%" onChange={(v) => updateSetting('edge', v)} />
                  <SwitchControl label="Organic Dryness Edge" checked={settings.organicDryEdge} onChange={(v) => updateSetting('organicDryEdge', v)} />
                  <SliderControl label="Smooth Selection" value={settings.smooth} min={0} max={40} suffix="px" onChange={(v) => updateSetting('smooth', v)} />
                  <SliderControl label="Edge Wobble" value={settings.wobble} min={0} max={20} onChange={(v) => updateSetting('wobble', v)} />
                  <SliderControl label="Edge Jitter" value={settings.edgeJitter} min={0} max={100} suffix="%" onChange={(v) => updateSetting('edgeJitter', v)} />
                  <SliderControl label="Edge Fade (Pressure)" value={settings.lassoEdgeFade} min={0} max={100} suffix="%" onChange={(v) => updateSetting('lassoEdgeFade', v)} />
                  <SliderControl label="Edge Blur" value={settings.blur} min={0} max={100} suffix="px" onChange={(v) => updateSetting('blur', v)} />
                  {commonAngleControls}
                </div>
              )}

              {ctx.id === 'eraser' && (
                <div className="space-y-1">
                  {commonBrushSizeAndPressure}
                  <SliderControl label="Opacity" value={settings.opacity} min={5} max={100} suffix="%" onChange={(v) => updateSetting('opacity', v)} />
                  {commonWetDryControls}
                  <SliderControl label="Dryness Edge" value={settings.edge} min={0} max={100} suffix="%" onChange={(v) => updateSetting('edge', v)} />
                  <SliderControl label="Edge Blur" value={settings.blur} min={0} max={100} suffix="px" onChange={(v) => updateSetting('blur', v)} />
                  {ctx.isShapeLike && (
                    <>
                      <SliderControl label="Smooth Selection" value={settings.smooth} min={0} max={40} suffix="px" onChange={(v) => updateSetting('smooth', v)} />
                      <SliderControl label="Edge Wobble" value={settings.wobble} min={0} max={20} onChange={(v) => updateSetting('wobble', v)} />
                      <SliderControl label="Edge Jitter" value={settings.edgeJitter} min={0} max={100} suffix="%" onChange={(v) => updateSetting('edgeJitter', v)} />
                    </>
                  )}
                  <SliderControl label="Pressure -> Wet / Dry" value={settings.pressureDry} min={0} max={100} suffix="%" onChange={(v) => updateSetting('pressureDry', v)} />
                </div>
              )}

              {ctx.id === 'penTool' && (
                <div className="space-y-1.5">
                  <SliderControl label="Path Width" value={settings.brush} min={1} max={120} suffix="px" onChange={(v) => updateSetting('brush', v)} />
                  <SliderControl label="Opacity" value={settings.opacity} min={5} max={100} suffix="%" onChange={(v) => updateSetting('opacity', v)} />
                  {commonWetDryControls}
                  <SliderControl label="Dryness Edge" value={settings.edge} min={0} max={100} suffix="%" onChange={(v) => updateSetting('edge', v)} />
                  <div className="flex gap-1.5 pt-1">
                    <button type="button" disabled={penPath.anchors.length < 2} onClick={() => handleStrokePenPath()} className="flex-1 h-[30px] rounded-md bg-[#4584f3] disabled:opacity-35 text-white text-[11px] font-semibold cursor-pointer">Stroke Path</button>
                    {penPath.anchors.length > 0 && (
                      <button type="button" onClick={handleClearPenPath} className="px-3 h-[30px] rounded-md bg-[#2a1d1f] border border-[#f87171]/40 text-[#fda4af] text-[11px] font-semibold cursor-pointer">Clear</button>
                    )}
                  </div>
                </div>
              )}

              {ctx.id === 'tapeTool' && (
                <div className="space-y-1.5">
                  <SliderControl label="Tape Width" value={tapeWidth} min={12} max={180} suffix="px" onChange={setTapeWidth} />
                  <div className="grid grid-cols-3 gap-1">
                    {(['strip', 'curved', 'outside'] as MaskingTapeMode[]).map((m) => (
                      <button key={m} type="button" onClick={() => setTapeMode(m)} className={`h-[28px] rounded-md border text-[10.5px] font-semibold capitalize cursor-pointer ${tapeMode === m ? 'bg-[#2563eb] border-[#93c5fd] text-white' : 'bg-[#1a1a22] border-[#303240] text-[#b8bcc9]'}`}>{m}</button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button type="button" onClick={() => setTapeSubAction('draw')} className={`h-[28px] rounded-md border text-[10.5px] font-semibold cursor-pointer ${tapeSubAction === 'draw' ? 'bg-[#4584f3] border-[#93c5fd] text-white' : 'bg-[#1a1a22] border-[#303240] text-[#b8bcc9]'}`}>Draw Tape</button>
                    <button type="button" onClick={() => setTapeSubAction('peelOne')} className={`h-[28px] rounded-md border text-[10.5px] font-semibold cursor-pointer ${tapeSubAction === 'peelOne' ? 'bg-[#b45309] border-[#fbbf24] text-white' : 'bg-[#1a1a22] border-[#303240] text-[#b8bcc9]'}`}>Peel One</button>
                  </div>
                  {tapeStrips.length > 0 && (
                    <div className="flex gap-1.5 pt-1">
                      <button type="button" onClick={handleToggleTape} className={`flex-1 h-[28px] rounded-md border text-[10.5px] font-semibold cursor-pointer ${tapeEnabled ? 'bg-[#1d4ed8] border-[#60a5fa] text-white' : 'bg-[#1a1a22] border-[#303240] text-[#93c5fd]'}`}>{tapeEnabled ? 'Mask On' : 'Peeled'}</button>
                      <button type="button" onClick={handleClearTape} className="px-3 h-[28px] rounded-md bg-[#2a1d1f] border border-[#f87171]/40 text-[#fda4af] text-[10.5px] font-semibold cursor-pointer">Clear All</button>
                    </div>
                  )}
                </div>
              )}

              {ctx.id === 'puppetTool' && (
                <div className="space-y-1">
                  <SwitchControl label="Envelope Mode" checked={puppetEnvelopeMode} onChange={() => setPuppetEnvelopeMode((v) => !v)} />
                  <SwitchControl label="Reference Ghost" checked={puppetRefGhost} onChange={() => setPuppetRefGhost((v) => !v)} />
                </div>
              )}

              {ctx.id === 'eyedropper' && (
                <div className="space-y-1">
                  <SwitchControl label="Touch Color Pick" checked={settings.touchColorPick} onChange={(v) => updateSetting('touchColorPick', v)} />
                  <SliderControl label="Hold Pick Delay" value={settings.colorPickDelayMs} min={350} max={1800} step={50} suffix="ms" onChange={(v) => updateSetting('colorPickDelayMs', v)} />
                </div>
              )}

              {ctx.id === 'rig' && renderRigInspector()}
            </div>
          );
        }

        return (
          <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5">
            {modeHeader}
            <SwitchControl
              label="Oil Wet Look"
              description={
                settings.canvasWetLook
                  ? 'Ignored while Canvas Wet (Global) is On — strokes react globally'
                  : 'Realistic glossy oil ridges & unified highlights across Lasso, Brush & Oil'
              }
              checked={settings.oilWetLook}
              onChange={(v) => updateSetting('oilWetLook', v)}
            />
            <div className="pb-1.5 mb-1 border-b border-[#2c2c34]/80">
              <div className="flex items-center justify-between gap-2 mb-0.5">
                <span className="text-[10px] text-[#989aa6]">
                  {settings.wetLightAngle === 0 ? 'Top-Lit (0° Default)' : `${settings.wetLightAngle}° (-90° L · +90° R)`}
                </span>
                {settings.wetLightAngle !== 0 && !settings.canvasWetLook && (
                  <button
                    type="button"
                    onClick={() => updateSetting('wetLightAngle', 0)}
                    className="text-[10px] font-semibold text-[#7ab8ff] hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    Top (0°)
                  </button>
                )}
              </div>
              <SliderControl
                label="Wet Light Direction"
                value={settings.wetLightAngle}
                min={-180}
                max={180}
                step={5}
                suffix="°"
                disabled={settings.canvasWetLook}
                onChange={(v) => updateSetting('wetLightAngle', v)}
              />
              <SliderControl
                label="Oil Highlight Intensity"
                value={settings.wetLightIntensity}
                min={0}
                max={200}
                step={5}
                suffix="%"
                disabled={settings.canvasWetLook}
                onChange={(v) => updateSetting('wetLightIntensity', v)}
              />
              <SliderControl
                label="Bristle Color Jitter"
                value={settings.oilBristleColorVar}
                min={0}
                max={100}
                suffix="%"
                onChange={(v) => updateSetting('oilBristleColorVar', v)}
              />
              <SliderControl
                label="Stroke Color Jitter"
                value={settings.oilStrokeColorVar}
                min={0}
                max={100}
                suffix="%"
                onChange={(v) => updateSetting('oilStrokeColorVar', v)}
              />
              <div className="pt-1.5 pb-1">
                <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#989aa6] mb-1.5">
                  Oil Bristle Brushes
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {OIL_BRISTLE_PRESETS.map((preset) => {
                    const active = settings.oilBristleStyle === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.hint}
                        onClick={() => {
                          setActiveBuiltIn(null);
                          setActiveSavedId(null);
                          setSettings((prev) => ({ ...prev, ...preset.patch }));
                        }}
                        className={`px-2 py-1 rounded-md border text-[10px] font-semibold text-left truncate cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#1f6feb]/30 border-[#60a5fa] text-white'
                            : 'bg-[#212128] border-[#30303a] text-[#b4b7c2] hover:text-white hover:bg-[#2a2a33]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="my-1.5 rounded-lg border border-[#38bdf8]/45 bg-[#10181f] px-2.5 py-2 space-y-1">
              <SwitchControl
                label="Pro Brush Mode"
                description="Gouache trio: barrel-rotating Fan, crisp Small Flat chisel & pointed Thin Detail liner"
                checked={settings.proBrush}
                onChange={(v) =>
                  setSettings((prev) => ({
                    ...prev,
                    proBrush: v,
                    oilPro: v ? false : prev.oilPro,
                    gouachePro: v ? false : prev.gouachePro,
                    proMode: v ? false : prev.proMode,
                    smudgeMode: v ? false : prev.smudgeMode,
                    oilSmudge: v ? false : prev.oilSmudge,
                    eraserMode: v ? false : prev.eraserMode,
                    pureNoise: v ? false : prev.pureNoise,
                    hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                    mixerLasso: v ? false : prev.mixerLasso,
                  }))
                }
              />
              {settings.proBrush && (
                <div className="pt-1 border-t border-[#1e3a4f] space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#7dd3fc] mb-1">
                    Pro Brush Trio
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {PRO_BRUSH_PRESETS.map((preset) => {
                      const active = settings.proBrushTip === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.hint}
                          onClick={() => {
                            setActiveBuiltIn(null);
                            setActiveSavedId(null);
                            setSettings((prev) => ({ ...prev, ...preset.patch, proBrush: true }));
                          }}
                          className={`px-1.5 py-1 rounded-md border text-[9.5px] font-semibold text-center truncate cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#0284c7]/45 border-[#7dd3fc] text-[#e0f2fe]'
                              : 'bg-[#16222c] border-[#253b4d] text-[#9ec5de] hover:text-white hover:bg-[#1d2e3c]'
                          }`}
                        >
                          {preset.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                  {settings.showTipVisualizer !== false && (
                    <TipVisualizer settings={settings} telemetry={pointerTelemetry} />
                  )}
                  <SwitchControl
                    label="Tip Visualizer"
                    checked={settings.showTipVisualizer !== false}
                    onChange={(v) => updateSetting('showTipVisualizer', v)}
                  />
                  {settings.proBrushTip !== 'thinDetail' && (
                    <>
                      <SliderControl
                        label="Barrel Rotation"
                        value={settings.proBrushTipAngle}
                        min={0}
                        max={360}
                        suffix="°"
                        onChange={(v) => updateSetting('proBrushTipAngle', v)}
                      />
                      <SwitchControl
                        label="Stylus Barrel Roll"
                        description="Live fan/flat head rotation via Apple Pencil Pro / Art Pen twist"
                        checked={settings.proBrushBarrelRoll}
                        onChange={(v) => updateSetting('proBrushBarrelRoll', v)}
                      />
                      <SwitchControl
                        label="Tilt Azimuth Follow"
                        description="Steer tip angle using pen tilt direction"
                        checked={settings.proBrushTiltFollow}
                        onChange={(v) => updateSetting('proBrushTiltFollow', v)}
                      />
                    </>
                  )}
                  {settings.proBrushTip === 'fanBarrel' && (
                    <SliderControl
                      label="Fan Tuft Separation"
                      value={settings.proBrushSeparation}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('proBrushSeparation', v)}
                    />
                  )}
                  <SliderControl
                    label="Matte Chalk Opacity"
                    value={settings.proBrushChalk}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('proBrushChalk', v)}
                  />
                  <SliderControl
                    label="Paint Flow & Load"
                    value={settings.proBrushFlow}
                    min={10}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('proBrushFlow', v)}
                  />
                  <SliderControl
                    label="Underlayer Mix"
                    value={settings.proBrushMix}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('proBrushMix', v)}
                  />
                </div>
              )}
            </div>
            <div className="my-1.5 rounded-lg border border-[#d97706]/50 bg-[#1c1610] px-2.5 py-2 space-y-1">
              <SwitchControl
                label="Oil Pro"
                description="Multi-filament oil brush engine with bristle flex, wet-on-wet color mixing & impasto ridges"
                checked={settings.oilPro}
                onChange={(v) =>
                  setSettings((prev) => ({
                    ...prev,
                    oilPro: v,
                    proBrush: v ? false : prev.proBrush,
                    gouachePro: v ? false : prev.gouachePro,
                    proMode: v ? false : prev.proMode,
                    smudgeMode: v ? false : prev.smudgeMode,
                    oilSmudge: v ? false : prev.oilSmudge,
                    eraserMode: v ? false : prev.eraserMode,
                    pureNoise: v ? false : prev.pureNoise,
                    hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                    mixerLasso: v ? false : prev.mixerLasso,
                  }))
                }
              />
              {settings.oilPro && (
                <div className="pt-1 border-t border-[#422c14] space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#fbbf24] mb-1">
                    Oil Pro Brushes
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {OIL_PRO_PRESETS.map((preset) => {
                      const active = settings.oilProStyle === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.hint}
                          onClick={() => {
                            setActiveBuiltIn(null);
                            setActiveSavedId(null);
                            setSettings((prev) => ({ ...prev, ...preset.patch, oilPro: true }));
                          }}
                          className={`px-2 py-1 rounded-md border text-[10px] font-semibold text-left truncate cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#b45309]/45 border-[#fbbf24] text-[#fef3c7]'
                              : 'bg-[#251d14] border-[#42301c] text-[#d6be9c] hover:text-white hover:bg-[#312518]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <SliderControl
                    label="Tip Splay & Flex"
                    value={settings.oilProSplay}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('oilProSplay', v)}
                  />
                  <SliderControl
                    label="Impasto Body"
                    value={settings.oilProBody}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('oilProBody', v)}
                  />
                  <SliderControl
                    label="Wet Color Mix"
                    value={settings.oilProMix}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('oilProMix', v)}
                  />
                  <SliderControl
                    label="Paint Load"
                    value={settings.oilProLoad}
                    min={10}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('oilProLoad', v)}
                  />
                  <SliderControl
                    label="Bristle Color Jitter"
                    value={settings.oilBristleColorVar}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('oilBristleColorVar', v)}
                  />
                  <SliderControl
                    label="Stroke Color Jitter"
                    value={settings.oilStrokeColorVar}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('oilStrokeColorVar', v)}
                  />
                </div>
              )}
            </div>
            <div className="my-1.5 rounded-lg border border-[#b85d3b]/45 bg-[#1b1513] px-2.5 py-2 space-y-1">
              <SwitchControl
                label="Gouache Paint Pro"
                description="Authentic still-life matte gouache with live underlayer reactivation, paper tooth & wet-to-dry flow"
                checked={settings.gouachePro}
                onChange={(v) =>
                  setSettings((prev) => ({
                    ...prev,
                    gouachePro: v,
                    oilPro: v ? false : prev.oilPro,
                    smudgeMode: v ? false : prev.smudgeMode,
                    oilSmudge: v ? false : prev.oilSmudge,
                    eraserMode: v ? false : prev.eraserMode,
                  }))
                }
              />
              {settings.gouachePro && (
                <div className="pt-1 border-t border-[#3b261e] space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#f2b594] mb-1">
                    Gouache Pro Brushes
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {GOUACHE_PRO_PRESETS.map((preset) => {
                      const active = settings.gouacheProStyle === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.hint}
                          onClick={() => {
                            setActiveBuiltIn(null);
                            setActiveSavedId(null);
                            setSettings((prev) => ({ ...prev, ...preset.patch }));
                          }}
                          className={`px-2 py-1 rounded-md border text-[10px] font-semibold text-left truncate cursor-pointer transition-colors ${
                            preset.id === 'heavyStroke' ? 'col-span-2 text-center' : ''
                          } ${
                            active
                              ? 'bg-[#b85d3b]/40 border-[#f2b594] text-[#fff1e6]'
                              : 'bg-[#241d1a] border-[#3d2d26] text-[#c7b3a8] hover:text-white hover:bg-[#2f2420]'
                          }`}
                        >
                          {preset.id === 'heavyStroke' ? 'Heavy Stroke (Lasso & All Brushes)' : preset.label}
                        </button>
                      );
                    })}
                  </div>
                  {settings.gouacheProStyle === 'heavyStroke' && (
                    <div className="pt-1 pb-0.5 space-y-1 border-b border-[#3b261e]/80">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold text-[#f2b594] truncate">
                          Lasso Alpha: {HEAVY_STROKE_ALPHAS[clamp(settings.heavyStrokeAlpha, 0, HEAVY_STROKE_ALPHAS.length - 1)]?.name ?? 'Primary'}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const max = HEAVY_STROKE_ALPHAS.length - 1;
                            const next = 1 + Math.floor(Math.random() * max);
                            updateSetting('heavyStrokeAlpha', next === settings.heavyStrokeAlpha ? (next % max) + 1 : next);
                          }}
                          className="px-1.5 py-0.5 rounded bg-[#b85d3b]/35 border border-[#f2b594]/50 text-[9px] font-semibold text-[#fff1e6] hover:bg-[#b85d3b]/55 cursor-pointer"
                        >
                          Random
                        </button>
                      </div>
                      <SliderControl
                        label="Alpha Randomize"
                        value={settings.heavyStrokeAlpha}
                        min={0}
                        max={HEAVY_STROKE_ALPHAS.length - 1}
                        step={1}
                        onChange={(v) => updateSetting('heavyStrokeAlpha', Math.round(v))}
                      />
                    </div>
                  )}
                  <SliderControl
                    label="Water / Cream Flow"
                    value={settings.gouacheProFlow}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('gouacheProFlow', v)}
                  />
                  <SliderControl
                    label="Underlayer Reactivation"
                    value={settings.gouacheProReactivate}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('gouacheProReactivate', v)}
                  />
                  <SliderControl
                    label="Matte Chalk Opacity"
                    value={settings.gouacheProChalk}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('gouacheProChalk', v)}
                  />
                  <SliderControl
                    label="Paper Tooth Catch"
                    value={settings.gouacheProTooth}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('gouacheProTooth', v)}
                  />
                  <SliderControl
                    label="Bristle Color Jitter"
                    value={settings.oilBristleColorVar}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('oilBristleColorVar', v)}
                  />
                  <SliderControl
                    label="Stroke Color Jitter"
                    value={settings.oilStrokeColorVar}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('oilStrokeColorVar', v)}
                  />
                </div>
              )}
            </div>
            <SwitchControl
              label="Eraser Mode Toggle"
              description="Erase with active Lasso, Rect, Ellipse & Brush tools"
              checked={settings.eraserMode}
              onChange={(v) => {
                setActiveBuiltIn(null);
                setActiveSavedId(null);
                setSettings((prev) => ({
                  ...prev,
                  eraserMode: v,
                  smudgeMode: v ? false : prev.smudgeMode,
                  oilSmudge: v ? false : prev.oilSmudge,
                  washMode: v ? false : prev.washMode,
                }));
                if (v && tool === 'smudgeLasso') setTool('lasso');
              }}
            />
            <div className="my-1.5 rounded-lg border border-[#4a3a22] bg-[#181512] px-2 py-1.5 space-y-0.5">
              <div className="text-[9.5px] font-bold uppercase tracking-[0.08em] text-[#e6b673] pb-1 border-b border-[#3a2e1c]">
                Smudge
              </div>
              <SwitchControl
                label="Smudge Blend Toggle"
                description="Blend colors with active Lasso, Rect, Ellipse & Brush tools"
                checked={settings.smudgeMode}
                onChange={(v) => {
                  setActiveBuiltIn(null);
                  setActiveSavedId(null);
                  setSettings((prev) => ({
                    ...prev,
                    smudgeMode: v,
                    oilSmudge: v ? prev.oilSmudge : false,
                    eraserMode: v ? false : prev.eraserMode,
                    washMode: v ? false : prev.washMode,
                    pureNoise: v ? false : prev.pureNoise,
                    hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                    mixerLasso: v ? false : prev.mixerLasso,
                  }));
                }}
              />
              <SwitchControl
                label="Wet Smudge (Smooth Blend)"
                description="Silky wet-paint diffusion & organic mixing across all tools"
                checked={settings.wetSmudge && !settings.oilSmudge}
                onChange={(v) => {
                  setActiveBuiltIn(null);
                  setActiveSavedId(null);
                  setSettings((prev) => ({
                    ...prev,
                    wetSmudge: v,
                    oilSmudge: v ? false : prev.oilSmudge,
                    smudgeMode: v ? true : prev.smudgeMode,
                    eraserMode: v ? false : prev.eraserMode,
                    washMode: v ? false : prev.washMode,
                    pureNoise: v ? false : prev.pureNoise,
                    hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                    mixerLasso: v ? false : prev.mixerLasso,
                  }));
                }}
              />
              <SwitchControl
                label="Oil Smudge (Realistic Impasto Mix)"
                description="Drag and mix rich oil pigment with hog-bristle ridges across Lasso & Brush tools"
                checked={settings.oilSmudge}
                onChange={(v) => {
                  setActiveBuiltIn(null);
                  setActiveSavedId(null);
                  setSettings((prev) => ({
                    ...prev,
                    oilSmudge: v,
                    wetSmudge: v ? false : prev.wetSmudge,
                    smudgeMode: v ? true : false,
                    eraserMode: v ? false : prev.eraserMode,
                    washMode: v ? false : prev.washMode,
                    proMode: v ? false : prev.proMode,
                    pureNoise: v ? false : prev.pureNoise,
                    hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                    mixerLasso: v ? false : prev.mixerLasso,
                  }));
                }}
              />
              <SwitchControl
                label="Oil Mix (Mix Tray Physics)"
                description="Mix colors directly with the 32-filament Mix Tray brush & palette knife (no smudge drag)"
                checked={settings.oilSmudge && settings.oilMix}
                onChange={(v) => {
                  setActiveBuiltIn(null);
                  setActiveSavedId(null);
                  setSettings((prev) => ({
                    ...prev,
                    oilMix: v,
                    oilSmudge: v ? true : prev.oilSmudge,
                    wetSmudge: v ? false : prev.wetSmudge,
                    smudgeMode: v ? true : prev.smudgeMode,
                    eraserMode: v ? false : prev.eraserMode,
                    washMode: v ? false : prev.washMode,
                    proMode: v ? false : prev.proMode,
                    pureNoise: v ? false : prev.pureNoise,
                    hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                    mixerLasso: v ? false : prev.mixerLasso,
                  }));
                }}
              />
              <div className="mt-1 rounded-md border border-[#3e2944] bg-[#1b161e] px-2 py-1">
                <SwitchControl
                  label="Mix Noise (Canvas Blend)"
                  description="Blends existing colors on your canvas together using an organic noise smudge function"
                  checked={settings.mixerLasso}
                  onChange={(v) => {
                    setSettings((prev) => ({
                      ...prev,
                      mixerLasso: v,
                      pureNoise: v ? false : prev.pureNoise,
                      hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                      proMode: v ? false : prev.proMode,
                      washMode: v ? false : prev.washMode,
                      smudgeMode: v ? false : prev.smudgeMode,
                      oilSmudge: v ? false : prev.oilSmudge,
                      eraserMode: v ? false : prev.eraserMode,
                    }));
                    if (v && (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
                      setTool('lasso');
                    }
                  }}
                />
                {settings.mixerLasso && (
                  <div className="pt-1.5 border-t border-[#322337] space-y-1">
                    <SliderControl
                      label="Noise Spread / Reach"
                      value={settings.mixerSpread}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('mixerSpread', v)}
                    />
                    <SliderControl
                      label="Dab / Grain Size"
                      value={settings.mixerSize}
                      min={1}
                      max={100}
                      onChange={(v) => updateSetting('mixerSize', v)}
                    />
                    <SliderControl
                      label="Directional Pull"
                      value={settings.mixerBalance}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('mixerBalance', v)}
                    />
                    <SliderControl
                      label="Wet to Dry"
                      value={settings.dry}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('dry', v)}
                    />
                    <SliderControl
                      label="Dry Texture Scale"
                      value={settings.dryScale}
                      min={25}
                      max={300}
                      step={5}
                      suffix="%"
                      onChange={(v) => updateSetting('dryScale', v)}
                    />
                    <div className="pt-1 pb-0.5 flex items-center justify-between gap-2 border-t border-[#292931]">
                      <span className="text-[11px] font-medium text-[#d4d6de]">Pull Direction</span>
                      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#121217] border border-[#2c2e3a]">
                        <button
                          type="button"
                          onClick={() => updateSetting('mixerInvert', false)}
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                            !settings.mixerInvert
                              ? 'bg-[#a855f7] text-white'
                              : 'text-[#989aa6] hover:text-white'
                          }`}
                        >
                          Created →
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSetting('mixerInvert', true)}
                          className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                            settings.mixerInvert
                              ? 'bg-[#a855f7] text-white'
                              : 'text-[#989aa6] hover:text-white'
                          }`}
                        >
                          ← Closed
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
            <SwitchControl
              label="Gouache Brush Mode"
              description="Apply wet-to-dry bristle texture to brush strokes"
              checked={settings.brushMode}
              onChange={(v) => updateSetting('brushMode', v)}
            />
            <SwitchControl
              label="Accumulate Real"
              description="Paint starts opaque & thins to paper-tooth scumble as you drag"
              checked={settings.accumulateReal}
              onChange={(v) => updateSetting('accumulateReal', v)}
            />
            <SliderControl
              label="Brush Size"
              value={settings.brush}
              min={1}
              max={25}
              suffix="%"
              onChange={(v) => updateSetting('brush', v)}
            />
            <SliderControl
              label="Size Pressure"
              value={settings.pressureSize}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('pressureSize', v)}
            />
            <SliderControl
              label="Pressure -> Wet / Dry"
              value={settings.pressureDry}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('pressureDry', v)}
            />
            <SliderControl
              label="Stroke Spacing"
              value={settings.spacing}
              min={10}
              max={200}
              suffix="%"
              onChange={(v) => updateSetting('spacing', v)}
            />
            <SliderControl
              label="Stroke Curve"
              value={settings.curve}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('curve', v)}
            />
            {tool === 'fanBrush' && (!settings.smudgeMode || settings.oilSmudge) && !settings.eraserMode && (
              <div className="my-1.5 pt-1.5 pb-1 border-y border-[#2c2c34]/80">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#989aa6] mb-1">
                  Fan Bristle Tuning
                </div>
                <SliderControl
                  label="Fan Spread"
                  value={settings.fanSpread}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('fanSpread', v)}
                />
                <SliderControl
                  label="Bristle Separation"
                  value={settings.fanSeparation}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('fanSeparation', v)}
                />
                <SliderControl
                  label="Bristle Stiffness"
                  value={settings.fanStiffness}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('fanStiffness', v)}
                />
                <SliderControl
                  label="Paint Load"
                  value={settings.fanLoad}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('fanLoad', v)}
                />
                <div className="pt-1 mt-1 border-t border-[#2c2c34]/60">
                  <SwitchControl
                    label="Barrel Rotation (Pen Twist)"
                    description="Rotate fan tip 360° live using stylus barrel roll"
                    checked={settings.fanBarrelRotation}
                    onChange={(v) => updateSetting('fanBarrelRotation', v)}
                  />
                  <SwitchControl
                    label="Tilt Azimuth Rotation"
                    description="Steer fan tip direction via stylus X/Y tilt (S Pen & Intuos)"
                    checked={settings.fanTiltRotation}
                    onChange={(v) => updateSetting('fanTiltRotation', v)}
                  />
                  <div className="flex items-center justify-between gap-2 mb-0.5">
                    <span className="text-[10px] text-[#989aa6]">360° Tip Orientation</span>
                    {settings.fanTipAngle !== 0 && (
                      <button
                        type="button"
                        onClick={() => updateSetting('fanTipAngle', 0)}
                        className="text-[10px] font-semibold text-[#7ab8ff] hover:text-white cursor-pointer whitespace-nowrap"
                      >
                        Reset 0°
                      </button>
                    )}
                  </div>
                  <SliderControl
                    label="Fan Tip Angle"
                    value={settings.fanTipAngle}
                    min={-180}
                    max={180}
                    step={5}
                    suffix="°"
                    onChange={(v) => updateSetting('fanTipAngle', v)}
                  />
                </div>
              </div>
            )}
            {(tool === 'washBrush' || settings.washMode) && !settings.smudgeMode && !settings.oilSmudge && !settings.eraserMode && (
              <div className="my-1.5 pt-1.5 pb-1 border-y border-[#2c2c34]/80">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#989aa6] mb-1">
                  Wash Medium Tuning
                </div>
                <SwitchControl
                  label="Wash Lasso Mode"
                  description="Paint Lasso, Rect & Ellipse selections as translucent watercolor/gouache washes"
                  checked={settings.washMode}
                  onChange={(v) => {
                    setActiveBuiltIn(null);
                    setActiveSavedId(null);
                    setSettings((prev) => ({
                      ...prev,
                      washMode: v,
                      proMode: v ? false : prev.proMode,
                      smudgeMode: v ? false : prev.smudgeMode,
                      oilSmudge: v ? false : prev.oilSmudge,
                      eraserMode: v ? false : prev.eraserMode,
                      pureNoise: v ? false : prev.pureNoise,
                      hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                      mixerLasso: v ? false : prev.mixerLasso,
                    }));
                    if (v && tool === 'smudgeLasso') setTool('lasso');
                  }}
                />
                <SliderControl
                  label="Water Dilution"
                  value={settings.washDilution}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('washDilution', v)}
                />
                <SliderControl
                  label="Pigment Concentration"
                  value={settings.washConcentration}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('washConcentration', v)}
                />
                <SliderControl
                  label="Edge Pooling"
                  value={settings.washPooling}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('washPooling', v)}
                />
                <SliderControl
                  label="Paper Absorption"
                  value={settings.washAbsorption}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('washAbsorption', v)}
                />
              </div>
            )}
            {tool === 'watercolorBrush' && !settings.smudgeMode && !settings.oilSmudge && !settings.eraserMode && (
              <div className="my-1.5 pt-1.5 pb-1 border-y border-[#2c2c34]/80">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#93c5fd]">
                    Watercolor &amp; Wet Paper
                  </span>
                  <button
                    type="button"
                    onClick={() => setWetPaper((v) => !v)}
                    aria-pressed={wetPaper}
                    title={`Toggle Wet Paper Surface (${formatShortcutLabel(shortcuts['mode:wetPaper'])})`}
                    className={`px-2 py-0.5 rounded-[5px] text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                      wetPaper
                        ? 'bg-[#0284c7] border-[#7dd3fc]/80 text-white shadow-[0_2px_8px_rgba(2,132,199,0.4)]'
                        : 'bg-[#23232c] border-[#343644] text-[#b8bac4] hover:text-white'
                    }`}
                  >
                    {wetPaper ? 'WET' : 'DRY'}
                  </button>
                </div>
                <SliderControl
                  label="Water Flow"
                  value={settings.wcDilution}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('wcDilution', v)}
                />
                <SliderControl
                  label="Pigment Load"
                  value={settings.wcPigment}
                  min={10}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('wcPigment', v)}
                />
                <SliderControl
                  label="Mineral Granulation"
                  value={settings.wcGranulation}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('wcGranulation', v)}
                />
                <SliderControl
                  label="Wet Bloom Spread"
                  value={settings.wcBloom}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('wcBloom', v)}
                />
                <SliderControl
                  label="Backrun Edge Rim"
                  value={settings.wcEdgeDark}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('wcEdgeDark', v)}
                />
                <SliderControl
                  label="Wet to Dry"
                  value={settings.dry}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('dry', v)}
                />
                <SliderControl
                  label="Dry Texture Scale"
                  value={settings.dryScale}
                  min={25}
                  max={300}
                  step={5}
                  suffix="%"
                  onChange={(v) => updateSetting('dryScale', v)}
                />
              </div>
            )}
            {(tool === 'smudgeLasso' || ((settings.smudgeMode || settings.oilSmudge) && !settings.eraserMode)) && (
              <div className="my-1.5 pt-1.5 pb-1 border-y border-[#2c2c34]/80">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#989aa6] mb-1">
                  Smudge Physics
                </div>
                <SwitchControl
                  label="Dilution"
                  description="Off: drag & mix two colors richly without thinning; On: pale watery fade"
                  checked={settings.smudgeDilution}
                  onChange={(v) => updateSetting('smudgeDilution', v)}
                />
                <SliderControl
                  label="Paint Pickup"
                  value={settings.smudgePickup}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('smudgePickup', v)}
                />
                <SliderControl
                  label="Mixing Strength"
                  value={settings.smudgeMix}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('smudgeMix', v)}
                />
                <SliderControl
                  label="Blend Radius"
                  value={settings.smudgeRadius}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('smudgeRadius', v)}
                />
                <SliderControl
                  label="Carry Distance"
                  value={settings.smudgeCarry}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('smudgeCarry', v)}
                />
                <SliderControl
                  label="Wet to Dry"
                  value={settings.dry}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('dry', v)}
                />
                <SliderControl
                  label="Dry Texture Scale"
                  value={settings.dryScale}
                  min={25}
                  max={300}
                  step={5}
                  suffix="%"
                  onChange={(v) => updateSetting('dryScale', v)}
                />
                <SliderControl
                  label="Pressure -> Wet / Dry"
                  value={settings.pressureDry}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('pressureDry', v)}
                />
              </div>
            )}
            <SwitchControl
              label="Auto Stroke Angle"
              description="Match longest axis of lasso or brush stroke"
              checked={settings.auto}
              onChange={(v) => updateSetting('auto', v)}
            />
            <AngleDial
              angle={settings.angle}
              auto={settings.auto}
              onChange={(deg) => {
                setActiveBuiltIn(null);
                setActiveSavedId(null);
                setSettings((prev) => ({ ...prev, angle: deg, auto: false }));
              }}
            />
          </div>
        );
      }
      case 'edge':
        return (
          <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5">
            <SwitchControl
              label="Instant Fill on Release"
              description="Fill lasso or marquee automatically on pointer up"
              checked={settings.instant}
              onChange={(v) => updateSetting('instant', v)}
            />
            <SwitchControl
              label="New Layer per Fill"
              description="Create a fresh layer for each lasso/marquee fill"
              checked={settings.newLayer}
              onChange={(v) => updateSetting('newLayer', v)}
            />
            <SwitchControl
              label="Pro Mode (1 Lasso = 1 Stroke)"
              description="Paint each lasso as a single unified flat-brush sweep with comb-rake ends"
              checked={settings.proMode}
              onChange={(v) => {
                setSettings((prev) => ({
                  ...prev,
                  proMode: v,
                  smudgeMode: v ? false : prev.smudgeMode,
                  oilSmudge: v ? false : prev.oilSmudge,
                  eraserMode: v ? false : prev.eraserMode,
                  washMode: v ? false : prev.washMode,
                  pureNoise: v ? false : prev.pureNoise,
                  hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                  mixerLasso: v ? false : prev.mixerLasso,
                }));
                if (v && (tool === 'smudgeLasso' || tool === 'brushTool' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
                  setTool('lasso');
                }
              }}
            />
            <SwitchControl
              label="Wash Lasso Mode"
              description="Fill Lasso, Rect & Ellipse selections with fluid Wash medium & Wet-to-Dry blooms"
              checked={settings.washMode}
              onChange={(v) => {
                setSettings((prev) => ({
                  ...prev,
                  washMode: v,
                  proMode: v ? false : prev.proMode,
                  smudgeMode: v ? false : prev.smudgeMode,
                  oilSmudge: v ? false : prev.oilSmudge,
                  eraserMode: v ? false : prev.eraserMode,
                  pureNoise: v ? false : prev.pureNoise,
                  hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                  mixerLasso: v ? false : prev.mixerLasso,
                }));
                if (v && tool === 'smudgeLasso') {
                  setTool('lasso');
                }
              }}
            />
            <div className="my-1.5 rounded-lg border border-[#2f3545] bg-[#1b1c23] px-2 py-1.5">
              <div className="text-[9.5px] font-bold uppercase tracking-[0.08em] text-[#5eead4] pb-1 mb-0.5 border-b border-[#2b2d38]">
                FX
              </div>
              <SwitchControl
                label="Pure Noise (Stipple / Grunge)"
                description="Fast organic stipple, charcoal, mist & grunge scatter with spread falloff"
                checked={settings.pureNoise}
                onChange={(v) => {
                  setSettings((prev) => ({
                    ...prev,
                    pureNoise: v,
                    hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                    mixerLasso: v ? false : prev.mixerLasso,
                    proMode: v ? false : prev.proMode,
                    washMode: v ? false : prev.washMode,
                    smudgeMode: v ? false : prev.smudgeMode,
                    oilSmudge: v ? false : prev.oilSmudge,
                  }));
                  if (v && (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
                    setTool('lasso');
                  }
                }}
              />
              {settings.pureNoise && (
                <div className="pt-1 border-t border-[#2b2d38] space-y-1">
                  <div className="flex flex-wrap gap-1 py-1">
                    {PURE_NOISE_PRESETS.map((np) => (
                      <button
                        key={np.id}
                        type="button"
                        onClick={() => updateSetting('pureNoisePreset', np.id)}
                        className={`px-2 py-0.5 rounded-[5px] text-[10px] font-semibold cursor-pointer transition-colors border ${
                          settings.pureNoisePreset === np.id
                            ? 'bg-[#0d9488] border-[#5eead4]/75 text-white'
                            : 'bg-[#262730] border-[#343644] text-[#a9acb8] hover:text-white'
                        }`}
                      >
                        {np.label}
                      </button>
                    ))}
                  </div>
                  <SliderControl
                    label="Noise / Grain Size"
                    value={settings.pureNoiseSize}
                    min={1}
                    max={100}
                    onChange={(v) => updateSetting('pureNoiseSize', v)}
                  />
                  <SliderControl
                    label="Noise Spread / Distance"
                    value={settings.pureNoiseSpread}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('pureNoiseSpread', v)}
                  />
                  <SliderControl
                    label="Noise / Grain Density"
                    value={settings.pureNoiseDensity}
                    min={1}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('pureNoiseDensity', v)}
                  />
                  <div className="pt-1 pb-0.5 flex items-center justify-between gap-2 border-t border-[#292931]">
                    <span className="text-[11px] font-medium text-[#d4d6de]">Falloff Direction</span>
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#121217] border border-[#2c2e3a]">
                      <button
                        type="button"
                        onClick={() => updateSetting('pureNoiseInward', false)}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                          !settings.pureNoiseInward
                            ? 'bg-[#0d9488] text-white'
                            : 'text-[#989aa6] hover:text-white'
                        }`}
                      >
                        Created →
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSetting('pureNoiseInward', true)}
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                          settings.pureNoiseInward
                            ? 'bg-[#0d9488] text-white'
                            : 'text-[#989aa6] hover:text-white'
                        }`}
                      >
                        ← Closed
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            <div className="my-1.5 rounded-lg border border-[#3a322b] bg-[#1b1a19] px-2 py-1.5">
              <SwitchControl
                label="Hatching Charcoal (Follows Lasso)"
                description="Crisp hand-drawn charcoal hatch lines following your lasso direction with spiky ends"
                checked={settings.hatchingCharcoal}
                onChange={(v) => {
                  setSettings((prev) => ({
                    ...prev,
                    hatchingCharcoal: v,
                    pureNoise: v ? false : prev.pureNoise,
                    mixerLasso: v ? false : prev.mixerLasso,
                    proMode: v ? false : prev.proMode,
                    washMode: v ? false : prev.washMode,
                    smudgeMode: v ? false : prev.smudgeMode,
                    oilSmudge: v ? false : prev.oilSmudge,
                  }));
                  if (v && (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
                    setTool('lasso');
                  }
                }}
              />
              {settings.hatchingCharcoal && (
                <div className="pt-1 border-t border-[#322d27] space-y-0.5">
                  <SliderControl
                    label="Hatch Line Density"
                    value={settings.hatchDensity}
                    min={10}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('hatchDensity', v)}
                  />
                  <SliderControl
                    label="Stroke Spacing"
                    value={settings.hatchSpacing}
                    min={10}
                    max={200}
                    suffix="%"
                    onChange={(v) => updateSetting('hatchSpacing', v)}
                  />
                  <SliderControl
                    label="Stroke Curve"
                    value={settings.hatchCurve}
                    min={-100}
                    max={100}
                    suffix="%"
                    centerZero
                    onResetCenter={() => updateSetting('hatchCurve', 0)}
                    onChange={(v) => updateSetting('hatchCurve', v)}
                  />
                  <SliderControl
                    label="Hatch Line Weight"
                    value={settings.hatchWeight}
                    min={10}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('hatchWeight', v)}
                  />
                  <SliderControl
                    label="Spiky End Overhang"
                    value={settings.hatchExtend}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('hatchExtend', v)}
                  />
                  <SliderControl
                    label="Cross-Hatch Depth"
                    value={settings.hatchCross}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('hatchCross', v)}
                  />
                </div>
              )}
            </div>
            <SliderControl
              label="Smooth Selection"
              value={settings.smooth}
              min={0}
              max={40}
              suffix="px"
              onChange={(v) => updateSetting('smooth', v)}
            />
            <SliderControl
              label="Edge Wobble"
              value={settings.wobble}
              min={0}
              max={20}
              onChange={(v) => updateSetting('wobble', v)}
            />
            <SliderControl
              label="Dryness Edge"
              value={settings.edge}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('edge', v)}
            />
            <SwitchControl
              label="Organic Dryness Edge"
              description="Off keeps classic blocky edges; On uses organic woven-canvas edges & heel moat"
              checked={settings.organicDryEdge}
              onChange={(v) => updateSetting('organicDryEdge', v)}
            />
            <SliderControl
              label="Edge Jitter"
              value={settings.edgeJitter}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('edgeJitter', v)}
            />
            <SliderControl
              label="Edge Jitter Spacing"
              value={settings.edgeJitterSpacing}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('edgeJitterSpacing', v)}
            />
            <SliderControl
              label="Edge Fade (Pressure)"
              value={settings.lassoEdgeFade}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('lassoEdgeFade', v)}
            />
            <SliderControl
              label="Edge Fade Blur Distance"
              value={settings.lassoEdgeFadeDist}
              min={5}
              max={220}
              suffix="px"
              onChange={(v) => updateSetting('lassoEdgeFadeDist', v)}
            />
            <SliderControl
              label="Edge Blur"
              value={settings.blur}
              min={0}
              max={100}
              suffix="px"
              onChange={(v) => updateSetting('blur', v)}
            />
            <SliderControl
              label="Edge Blur Noise"
              value={settings.edgeBlurNoise}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('edgeBlurNoise', v)}
            />
          </div>
        );
      case 'spen':
        return (
          <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5">
            {pointerTelemetry.pointerType === 'pen' && (
              <div className="mb-1.5 px-2 py-1 rounded bg-[#15151a] border border-[#2c2c34] text-[10px] font-mono tabular-nums text-[#7ab0ff]">
                P {Math.round(pointerTelemetry.pressure * 100)}% · T {Math.round(pointerTelemetry.tiltX)}°/{Math.round(pointerTelemetry.tiltY)}° · R {Math.round(pointerTelemetry.twist || 0)}°
              </div>
            )}
            <SwitchControl
              label="Pen Only"
              checked={settings.sPenOnly}
              onChange={(v) => updateSetting('sPenOnly', v)}
            />
            <div className="pt-1 mt-1 border-t border-[#2c2c34]/80">
              <SwitchControl
                label="Back Eraser"
                checked={settings.wacomEraserTip}
                onChange={(v) => updateSetting('wacomEraserTip', v)}
              />
            </div>
            <div className="pt-1 mt-1 border-t border-[#2c2c34]/80">
              <SwitchControl
                label="Touch Pick"
                checked={settings.touchColorPick}
                onChange={(v) => updateSetting('touchColorPick', v)}
              />
            </div>
            <SliderControl
              label="Hold Delay"
              value={settings.colorPickDelayMs}
              min={350}
              max={1800}
              step={50}
              suffix="ms"
              onChange={(v) => updateSetting('colorPickDelayMs', v)}
            />
            <SliderControl
              label="Size Pressure"
              value={settings.pressureSize}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('pressureSize', v)}
            />
            <SliderControl
              label="Tip Taper"
              value={settings.pressureSizeCurve}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('pressureSizeCurve', v)}
            />
            <SliderControl
              label="Wet / Dry"
              value={settings.pressureDry}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('pressureDry', v)}
            />
            <SliderControl
              label="Opacity"
              value={settings.pressureOpacity}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => updateSetting('pressureOpacity', v)}
            />
          </div>
        );
    }
  };

  // Desktop/Tablet Side Panel: Mix, Look, Brush, Edge, S Pen (Color Bar stays floating over canvas in all orientations)
  const activeDesktopMeta = sideTabs.find((t) => t.id === desktopSideTab);
  const desktopSettingsPanel = isTabletDesktop ? (
    <aside
      style={{
        paddingLeft: swapSides ? 'env(safe-area-inset-left, 0px)' : undefined,
        paddingRight: swapSides ? undefined : 'env(safe-area-inset-right, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
      className={`flex shrink-0 bg-[#16161b] ${
        isPsCanvasMinimized ? 'flex-1 w-full' : ''
      } ${swapSides ? 'border-r' : 'border-l'} border-[#292931] min-h-0 ${swapSides ? 'flex-row-reverse' : 'flex-row'}`}
    >
      {isPsCanvasMinimized && !desktopSideTab && (
        <div className="flex-1 min-w-0 flex items-center justify-between px-3 py-2 bg-[#141418]">
          <span className="text-[11px] text-[#989aa6]">
            Canvas minimized for compact Photoshop panel
          </span>
          <button
            type="button"
            onClick={togglePsCanvasMinimized}
            className="h-[24px] px-2.5 rounded-md bg-[#4584f3] hover:bg-[#5b96f8] text-white text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Show Canvas</span>
          </button>
        </div>
      )}
      {desktopSideTab && (
        <div
          className={`${isPsCanvasMinimized ? 'flex-1 min-w-0' : 'w-[298px] lg:w-[318px]'} h-full flex flex-col min-h-0 bg-[#19191e] ${
            swapSides ? 'border-l' : 'border-r'
          } border-[#292931]`}
        >
          <div className="px-3 py-2 border-b border-[#292931] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[12px] font-semibold text-[#eceef2] truncate">
                {desktopSideTab === 'brush'
                  ? resolveActiveToolContext(tool, settings, animationMode).label
                  : activeDesktopMeta?.title}
              </span>
              {lastAutoDeg !== null && desktopSideTab === 'brush' && (
                <span className="px-1.5 py-0.5 rounded bg-[#2a2a33] text-[10px] font-mono tabular-nums text-[#989aa6]">
                  {lastAutoDeg}°
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleResetSettings}
                title="Reset settings"
                className="p-1.5 rounded-md bg-[#23232b] hover:bg-[#2e2e38] text-[#d4d6de] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDesktopSideTab(null)}
                aria-label="Close settings panel"
                className="p-1.5 rounded-md bg-[#23232b] hover:bg-[#2e2e38] text-[#989aa6] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <StylusScrollArea
            contentClassName="p-2.5"
            railAriaLabel="Scroll desktop settings panel"
          >
            {renderTabBody(desktopSideTab)}
          </StylusScrollArea>
        </div>
      )}

      {/* Slim Vertical Tab Strip on Right (or Left when swapped) */}
      <nav
        aria-label="Browser and Tablet Settings Tabs"
        className="w-[48px] py-2 flex flex-col items-center gap-1.5 shrink-0"
      >
        {sideTabs.map((tab) => {
          const isOpen = desktopSideTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDesktopSideTab((prev) => (prev === tab.id ? null : tab.id))}
              title={tab.title}
              aria-expanded={isOpen}
              className={`w-[40px] py-2 rounded-lg flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                isOpen
                  ? 'bg-[#4584f3] text-white'
                  : 'text-[#989aa6] hover:text-white hover:bg-[#24242d]'
              }`}
            >
              {tab.icon}
              <span className="text-[9px] font-medium leading-none">{tab.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setSwapSides((v) => !v)}
          title="Move Settings Rail Left / Right"
          aria-label="Swap Settings Rail Side"
          className="mt-auto w-[40px] py-2 rounded-lg text-[#989aa6] hover:text-white hover:bg-[#24242d] flex items-center justify-center cursor-pointer"
        >
          <ArrowLeftRight className="w-3.5 h-3.5" />
        </button>
      </nav>
    </aside>
  ) : null;

  // Phone Landscape Side Rail & Expandable Drawer (maximizes canvas height when phone rotates)
  const activeLandscapeMeta = mobileTabs.find((t) => t.id === landscapeSideTab);
  const phoneLandscapeSidePanel =
    isPhoneLandscape && !isPhoneUi ? (
      <aside
        style={{
          paddingLeft: swapSides ? 'env(safe-area-inset-left, 0px)' : undefined,
          paddingRight: swapSides ? undefined : 'env(safe-area-inset-right, 0px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
        className={`flex shrink-0 bg-[#16161b] ${
          isPsCanvasMinimized ? 'flex-1 w-full' : ''
        } ${swapSides ? 'border-r flex-row-reverse' : 'border-l flex-row'} border-[#292931] min-h-0 z-10`}
      >
        {isPsCanvasMinimized && !landscapeSideTab && (
          <div className="flex-1 min-w-0 flex items-center justify-between px-3 py-2 bg-[#141418]">
            <span className="text-[11px] text-[#989aa6]">
              Canvas minimized for compact Photoshop panel
            </span>
            <button
              type="button"
              onClick={togglePsCanvasMinimized}
              className="h-[24px] px-2.5 rounded-md bg-[#4584f3] hover:bg-[#5b96f8] text-white text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Maximize2 className="w-3 h-3" />
              <span>Show Canvas</span>
            </button>
          </div>
        )}
        {landscapeSideTab && (
          <div
            className={`${isPsCanvasMinimized ? 'flex-1 min-w-0' : isPhoneUi ? 'w-[248px]' : 'w-[280px]'} h-full flex flex-col min-h-0 bg-[#19191e] ${
              swapSides ? 'border-l' : 'border-r'
            } border-[#292931]`}
          >
            <div className="px-2.5 py-1.5 border-b border-[#292931] flex items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] font-semibold text-[#eceef2] truncate">
                {landscapeSideTab === 'brush'
                  ? resolveActiveToolContext(tool, settings, animationMode).label
                  : activeLandscapeMeta?.title}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleResetSettings}
                  title="Reset settings"
                  className="p-1 rounded-md bg-[#23232b] hover:bg-[#2e2e38] text-[#d4d6de] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setLandscapeSideTab(null)}
                  aria-label="Close panel"
                  className="p-1 rounded-md bg-[#23232b] hover:bg-[#2e2e38] text-[#989aa6] hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
            <StylusScrollArea
              contentClassName="p-2"
              railAriaLabel="Scroll side settings panel"
            >
              {renderTabBody(landscapeSideTab)}
            </StylusScrollArea>
          </div>
        )}

        <nav
          aria-label="Phone Landscape Studio Tabs"
          className={`${isPhoneUi ? 'w-[40px] py-1' : 'w-[46px] py-1.5'} flex flex-col items-center gap-1 overflow-y-auto studio-scroll shrink-0`}
        >
          {mobileTabs.map((tab) => {
            const isOpen = landscapeSideTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLandscapeSideTab((prev) => (prev === tab.id ? null : tab.id))}
                title={tab.title}
                aria-expanded={isOpen}
                className={`${isPhoneUi ? 'w-[34px] py-1' : 'w-[38px] py-1.5'} rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
                  isOpen
                    ? 'bg-[#4584f3] text-white'
                    : 'text-[#989aa6] hover:text-white hover:bg-[#24242d]'
                }`}
              >
                {tab.icon}
                <span className="text-[8.5px] font-medium leading-none">{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setSwapSides((v) => !v)}
            title="Move Rail Left / Right"
            aria-label="Swap Side Rail"
            className={`mt-auto ${isPhoneUi ? 'w-[34px] py-1' : 'w-[38px] py-1.5'} rounded-lg text-[#989aa6] hover:text-white hover:bg-[#24242d] flex items-center justify-center shrink-0 cursor-pointer`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
          </button>
        </nav>
      </aside>
    ) : null;

  const activeMobileMeta = mobileTabs.find((t) => t.id === mobileBottomTab);

  return (
    <div className="h-[100dvh] w-screen flex flex-col bg-[#101014] text-[#eceef2] overflow-hidden select-none">
      {/* TOP BAR: Shown on Tablet/Desktop/Photoshop; phones use edge-to-edge canvas + PhoneStudioHud */}
      {!isPhoneUi && (
      <header
        style={{
          paddingTop: 'env(safe-area-inset-top, 0px)',
          paddingLeft: 'env(safe-area-inset-left, 0px)',
          paddingRight: 'env(safe-area-inset-right, 0px)',
        }}
        className="bg-[#19191e] border-b border-[#292931] shrink-0 z-20"
      >
        {isPhoneLandscape ? (
          /* Single compact strip in Phone Landscape so canvas keeps full vertical height */
          <div className={`px-2 ${isPhotoshopHost || isPhoneUi ? 'h-[32px]' : 'h-[40px]'} flex items-center justify-between gap-1.5 overflow-x-auto studio-scroll`}>
            <div className="flex items-center gap-1 shrink-0">
              <div className="w-5 h-5 rounded-[5px] bg-gradient-to-br from-[#4584f3] to-[#2654a8] flex items-center justify-center shrink-0">
                <Brush className="w-3 h-3 text-white" />
              </div>
              {!isPhotoshopHost && !isPhoneUi && (
                <span className="px-1.5 py-0.5 rounded bg-[#1d2738] border border-[#38bdf8]/45 text-[9px] font-bold tracking-wider uppercase text-[#7dd3fc] shrink-0">
                  GODLEVELGOSH
                </span>
              )}
              {!isPhotoshopHost && (
                <button
                  type="button"
                  onClick={handleToggleAnimationMode}
                  aria-pressed={animationMode}
                  title={animationMode ? 'Switch back to Paint Studio' : 'Switch to Animation Studio'}
                  className={`h-[24px] px-1.5 rounded-md border inline-flex items-center gap-1 text-[10px] font-semibold cursor-pointer transition-colors shrink-0 ${
                    animationMode
                      ? 'bg-[#4584f3] border-[#8ab4ff] text-white'
                      : 'bg-[#22222a] border-[#31313d] text-[#d4d6de] hover:text-white'
                  }`}
                >
                  <Film className="w-3 h-3" />
                  <span>{animationMode ? 'Paint' : 'Animate'}</span>
                </button>
              )}
              {isPhotoshopHost && (
                <button
                  type="button"
                  onClick={togglePsCanvasMinimized}
                  aria-pressed={isPsCanvasMinimized}
                  title={isPsCanvasMinimized ? 'Restore Canvas Window' : 'Minimize Canvas Window for Compact Panel'}
                  className={`h-[24px] px-1.5 rounded-md border inline-flex items-center gap-1 text-[10px] font-semibold cursor-pointer transition-colors ${
                    isPsCanvasMinimized
                      ? 'bg-[#4584f3] border-[#6ca0ff] text-white'
                      : 'bg-[#22222a] border-[#31313d] text-[#d4d6de] hover:text-white'
                  }`}
                >
                  {isPsCanvasMinimized ? <Maximize2 className="w-3 h-3" /> : <Minimize2 className="w-3 h-3" />}
                  <span>{isPsCanvasMinimized ? 'Canvas' : 'Min'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleUndo}
                disabled={historyCounts.undo === 0}
                title="Undo"
                aria-label="Undo"
                className="w-[24px] h-[24px] rounded-md bg-[#22222a] hover:bg-[#2c2c36] text-[#d4d6de] hover:text-white disabled:opacity-35 inline-flex items-center justify-center cursor-pointer"
              >
                <Undo2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={historyCounts.redo === 0}
                title="Redo"
                aria-label="Redo"
                className="w-[24px] h-[24px] rounded-md bg-[#22222a] hover:bg-[#2c2c36] text-[#d4d6de] hover:text-white disabled:opacity-35 inline-flex items-center justify-center cursor-pointer"
              >
                <Redo2 className="w-3 h-3" />
              </button>
              {!isPsCanvasMinimized && (
                <button
                  type="button"
                  onClick={() => canvasRef.current?.fitToScreen()}
                  title="Fit Canvas"
                  className="h-[24px] px-1.5 rounded-md bg-[#22222a] text-[#d4d6de] inline-flex items-center gap-1 text-[9.5px] font-mono tabular-nums cursor-pointer"
                >
                  <Maximize2 className="w-2.5 h-2.5" />
                  <span>{zoomPct}%</span>
                </button>
              )}
              {!isPhotoshopHost && (
                <>
                  <button
                    type="button"
                    onClick={() => void saveCurrentDocToLibrary({ force: true })}
                    disabled={librarySavingState === 'saving'}
                    title={
                      librarySavingState === 'saved'
                        ? 'Saved to Library (autosave on)'
                        : librarySavingState === 'saving'
                        ? 'Saving to Library...'
                        : 'Save Project to Library (autosave on)'
                    }
                    aria-label="Save Project to Library"
                    className={`w-[24px] h-[24px] rounded-md inline-flex items-center justify-center cursor-pointer transition-colors ${
                      librarySavingState === 'saved'
                        ? 'bg-[#15803d]/35 text-[#86efac]'
                        : 'bg-[#22222a] hover:bg-[#2d2e3a] text-[#d4d6de] hover:text-white'
                    }`}
                  >
                    {librarySavingState === 'saved' ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Save className={`w-3 h-3 ${librarySavingState === 'saving' ? 'animate-pulse' : ''}`} />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenLibrary}
                    title="Sketchbook Library"
                    aria-label="Open Sketchbook Library"
                    className="w-[24px] h-[24px] rounded-md bg-[#22222a] hover:bg-[#2d2e3a] text-[#d4d6de] hover:text-white inline-flex items-center justify-center cursor-pointer"
                  >
                    <BookOpen className="w-3 h-3" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setNewCanvasOpen(true)}
                title="New Canvas"
                aria-label="New Canvas"
                className="w-[24px] h-[24px] rounded-md bg-[#22222a] text-[#d4d6de] inline-flex items-center justify-center cursor-pointer"
              >
                <FilePlus2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={toggleLiveResize}
                aria-pressed={liveResizeActive}
                title={
                  liveResizeActive
                    ? 'Exit Live Canvas Resize'
                    : `Live Resize Canvas (${docSize.w} × ${docSize.h})`
                }
                aria-label="Toggle Live Canvas Resize"
                className={`w-[24px] h-[24px] rounded-md inline-flex items-center justify-center cursor-pointer transition-colors ${
                  liveResizeActive
                    ? 'bg-[#4584f3] text-white'
                    : 'bg-[#22222a] hover:bg-[#2d2e3a] text-[#d4d6de] hover:text-white'
                }`}
              >
                <Maximize2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleClearCanvas}
                title="Clear Canvas (Undoable)"
                aria-label="Clear Canvas"
                className="w-[24px] h-[24px] rounded-md bg-[#2b1f22] hover:bg-[#3d252a] text-[#fca5a5] inline-flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={handleExportPng}
                title="Export PNG"
                aria-label="Export PNG"
                className="w-[24px] h-[24px] rounded-md bg-[#4584f3] text-white inline-flex items-center justify-center cursor-pointer"
              >
                <Download className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setColorDockVisible((v) => !v)}
                aria-pressed={colorDockVisible}
                title={colorDockVisible ? 'Hide Floating Color Bar' : 'Show Floating Color Bar'}
                aria-label="Toggle Floating Color Bar"
                className={`h-[24px] px-1.5 rounded-md border inline-flex items-center justify-center gap-1 cursor-pointer ${
                  colorDockVisible
                    ? 'bg-[#4584f3]/25 border-[#4584f3]/65 text-[#cfe0ff]'
                    : 'bg-[#22222a] border-[#31313d] text-[#d4d6de]'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full border border-white/45 shrink-0"
                  style={{ backgroundColor: rgbCss(fgColor) }}
                />
                <Palette className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setMixTrayVisible((v) => !v)}
                aria-pressed={mixTrayVisible}
                title={mixTrayVisible ? 'Hide Oil Paint Mixing Tray' : 'Open Oil Paint Mixing Tray'}
                aria-label="Toggle Oil Paint Mixing Tray"
                className={`h-[24px] px-1.5 rounded-md border inline-flex items-center justify-center gap-1 cursor-pointer ${
                  mixTrayVisible
                    ? 'bg-[#e8edf7] border-[#ffffff] text-[#181920]'
                    : 'bg-[#22222a] border-[#31313d] text-[#d4d6de]'
                }`}
              >
                <Paintbrush className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => setLayersDockVisible((v) => !v)}
                aria-pressed={layersDockVisible}
                title={layersDockVisible ? 'Hide Floating Layers Dock' : 'Show Floating Layers Dock'}
                aria-label="Toggle Floating Layers Dock"
                className={`w-[24px] h-[24px] rounded-md inline-flex items-center justify-center cursor-pointer ${
                  layersDockVisible
                    ? 'bg-[#e6b673]/20 border border-[#e6b673]/60 text-[#ffd996]'
                    : 'bg-[#22222a] text-[#d4d6de]'
                }`}
              >
                <LayersIcon className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !settings.canvasWetLook;
                  updateSetting('canvasWetLook', next);
                  setActiveTuningPopover(next ? 'canvasWet' : null);
                }}
                aria-pressed={settings.canvasWetLook}
                title={`Canvas Wet Lighting (${formatShortcutLabel(shortcuts['mode:canvasWet'])})`}
                aria-label="Canvas Wet Lighting"
                className={`w-[24px] h-[24px] rounded-md border inline-flex items-center justify-center cursor-pointer transition-colors ${
                  settings.canvasWetLook
                    ? 'bg-[#b45309]/35 border-[#fbbf24]/80 text-[#fde68a] shadow-[0_0_10px_rgba(251,191,36,0.45)]'
                    : 'bg-[#22222a] border-[#31313d] text-[#d4d6de] hover:text-[#fde68a]'
                }`}
              >
                <Lightbulb className="w-3 h-3" />
              </button>
              {isPhoneUi && (
                <button
                  type="button"
                  onClick={togglePhoneCanvasFocus}
                  title="Full-Screen Canvas Focus"
                  aria-label="Enter Full-Screen Canvas Mode"
                  className="h-[24px] px-1.5 rounded-md bg-[#22222a] border border-[#31313d] hover:bg-[#2c2c36] text-[#93c5fd] inline-flex items-center gap-1 text-[9.5px] font-semibold cursor-pointer"
                >
                  <Maximize2 className="w-3 h-3" />
                  <span>Full</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShortcutsOpen(true)}
                title="Customize Keyboard Shortcuts"
                aria-label="Customize Keyboard Shortcuts"
                className="w-[24px] h-[24px] rounded-md bg-[#22222a] hover:bg-[#2c2c36] text-[#d4d6de] hover:text-white inline-flex items-center justify-center cursor-pointer"
              >
                <Keyboard className="w-3 h-3" />
              </button>
              {!isInstalled && isInstallable && (
                <button
                  type="button"
                  onClick={() => void install()}
                  title="Install App"
                  aria-label="Install App"
                  className="w-[24px] h-[24px] rounded-md bg-[#263859] text-[#cfe0ff] inline-flex items-center justify-center cursor-pointer"
                >
                  <Smartphone className="w-3 h-3" />
                </button>
              )}
              {!isInstalled && !isInstallable && isIOS && (
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(true)}
                  title="Install on iOS"
                  aria-label="Install on iOS"
                  className="w-[24px] h-[24px] rounded-md bg-[#22222a] text-[#cfe0ff] inline-flex items-center justify-center cursor-pointer"
                >
                  <Smartphone className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Paint Tools */}
              <div className="flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-[#14151b] border border-[#2a2c38] shrink-0">
                <span className="hidden xl:inline text-[8.5px] font-bold uppercase tracking-[0.06em] text-[#7c8498] px-1">
                  Paint
                </span>
                {(() => {
                  const shapeNow = isShapeTool(tool);
                  const brushNow = isBrushTool(tool);
                  const nextId: ToolId = shapeNow
                    ? lastBrushToolRef.current
                    : brushNow
                    ? lastShapeToolRef.current
                    : lastShapeToolRef.current;
                  const displayId: ToolId = shapeNow || brushNow ? tool : lastShapeToolRef.current;
                  const displayMeta = toolItems.find((i) => i.id === displayId);
                  const nextMeta = toolItems.find((i) => i.id === nextId);
                  const displayLabel = displayMeta?.label ?? (brushNow ? 'Brush' : 'Lasso');
                  const nextLabel = nextMeta?.label ?? (shapeNow ? 'Brush' : 'Lasso');
                  return (
                    <button
                      type="button"
                      onClick={() => selectTool(nextId)}
                      title={`${displayLabel} — click to switch to ${nextLabel}`}
                      aria-label={`${displayLabel} — click to switch to ${nextLabel}`}
                      className={`${isPhoneUi ? 'h-[24px] px-1.5 rounded-md text-[10px]' : 'h-[26px] px-1.5 rounded-md text-[10px]'} flex items-center gap-1 font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        shapeNow || brushNow
                          ? 'bg-[#4584f3] text-white'
                          : 'bg-[#23232b] text-[#b8bac4] hover:text-white'
                      }`}
                    >
                      {displayMeta?.icon}
                      <span className="hidden lg:inline">{displayLabel}</span>
                    </button>
                  );
                })()}
                {toolItems
                  .filter((i) =>
                    ['rectMarquee', 'ellipseMarquee', 'oilBrush', 'fanBrush', 'washBrush', 'watercolorBrush'].includes(i.id)
                  )
                  .map((item) => {
                    const active = tool === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (active) {
                            selectTool(item.id === 'rectMarquee' || item.id === 'ellipseMarquee' ? 'lasso' : 'brushTool');
                          } else {
                            selectTool(item.id);
                          }
                        }}
                        title={
                          active
                            ? `${item.label} (click again for ${item.id === 'rectMarquee' || item.id === 'ellipseMarquee' ? 'Lasso' : 'Brush'})`
                            : `${item.label} (${item.shortcut})`
                        }
                        aria-label={item.label}
                        className={`${isPhoneUi ? 'h-[24px] px-1.5 rounded-md text-[10px]' : 'h-[26px] px-1.5 rounded-md text-[10px]'} flex items-center gap-1 font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          active ? 'bg-[#4584f3] text-white' : 'bg-[#23232b] text-[#b8bac4] hover:text-white'
                        }`}
                      >
                        {item.icon}
                        <span className="hidden lg:inline">{item.label}</span>
                      </button>
                    );
                  })}
                <button
                  type="button"
                  onClick={() => {
                    const next = !settings.washMode;
                    setSettings((prev) => ({
                      ...prev,
                      washMode: next,
                      proMode: next ? false : prev.proMode,
                      smudgeMode: next ? false : prev.smudgeMode,
                      oilSmudge: next ? false : prev.oilSmudge,
                      eraserMode: next ? false : prev.eraserMode,
                      pureNoise: next ? false : prev.pureNoise,
                      hatchingCharcoal: next ? false : prev.hatchingCharcoal,
                      mixerLasso: next ? false : prev.mixerLasso,
                    }));
                    if (next && tool === 'smudgeLasso') setTool('lasso');
                  }}
                  aria-pressed={settings.washMode}
                  title={`Wash Lasso (${formatShortcutLabel(shortcuts['mode:wash'])})`}
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                    settings.washMode && !settings.eraserMode && !settings.smudgeMode && !settings.oilSmudge && !settings.proMode
                      ? 'bg-[#0284c7] border-[#7dd3fc]/75 text-white'
                      : settings.washMode
                      ? 'bg-[#162734] border-[#38bdf8]/45 text-[#7dd3fc]'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Droplets className="w-3 h-3" />
                  <span className="hidden xl:inline">{settings.washMode && !settings.eraserMode && !settings.smudgeMode && !settings.oilSmudge && !settings.proMode ? 'Wash: On' : 'Wash Lasso'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateSetting('oilWetLook', !settings.oilWetLook)}
                  aria-pressed={settings.oilWetLook}
                  title={
                    settings.canvasWetLook
                      ? 'Per-Stroke Oil Wet (ignored while Canvas Wet is On)'
                      : `Per-Stroke Oil Wet Look (${formatShortcutLabel(shortcuts['mode:oilWet'])})`
                  }
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all border ${
                    settings.canvasWetLook
                      ? 'bg-[#23232b] border-[#31313d] text-[#7a7d8a] opacity-55'
                      : settings.oilWetLook
                      ? 'bg-[#1f6feb] border-[#7ab8ff]/70 text-white'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Droplets className="w-3 h-3" />
                  <span className="hidden xl:inline">{settings.oilWetLook && !settings.canvasWetLook ? 'Oil: On' : 'Oil Wet'}</span>
                </button>
                {tool === 'fanBrush' && !settings.eraserMode && (!settings.smudgeMode || settings.oilSmudge) && (
                  <button
                    type="button"
                    onClick={() => setActiveTuningPopover((v) => (v === 'fan' ? null : 'fan'))}
                    aria-pressed={activeTuningPopover === 'fan'}
                    title="Fan Bristle Tuning"
                    aria-label="Open Fan Bristle Tuning Controls"
                    className={`w-[26px] h-[26px] rounded-md flex items-center justify-center shrink-0 cursor-pointer border ${
                      activeTuningPopover === 'fan'
                        ? 'bg-[#4584f3] border-[#bfdbfe]/80 text-white'
                        : 'bg-[#1e2736] border-[#60a5fa]/45 text-[#bfdbfe]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                  </button>
                )}
                {(tool === 'washBrush' || settings.washMode) && !settings.smudgeMode && !settings.oilSmudge && !settings.eraserMode && (
                  <button
                    type="button"
                    onClick={() => setActiveTuningPopover((v) => (v === 'wash' ? null : 'wash'))}
                    aria-pressed={activeTuningPopover === 'wash'}
                    title="Wash Medium Tuning"
                    aria-label="Open Wash Medium Tuning Controls"
                    className={`w-[26px] h-[26px] rounded-md flex items-center justify-center shrink-0 cursor-pointer border ${
                      activeTuningPopover === 'wash'
                        ? 'bg-[#0284c7] border-[#bae6fd]/80 text-white'
                        : 'bg-[#152532] border-[#38bdf8]/45 text-[#7dd3fc]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                  </button>
                )}
                {tool === 'watercolorBrush' && !settings.smudgeMode && !settings.oilSmudge && !settings.eraserMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => setWetPaper((v) => !v)}
                      aria-pressed={wetPaper}
                      title={`Wet Paper (${formatShortcutLabel(shortcuts['mode:wetPaper'])})`}
                      className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                        wetPaper
                          ? 'bg-[#0284c7] border-[#7dd3fc]/80 text-white'
                          : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                      }`}
                    >
                      <span>{wetPaper ? 'WET' : 'DRY'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover((v) => (v === 'watercolor' ? null : 'watercolor'))}
                      aria-pressed={activeTuningPopover === 'watercolor'}
                      title="Watercolor Tuning"
                      aria-label="Open Watercolor Brush Tuning Controls"
                      className={`w-[26px] h-[26px] rounded-md flex items-center justify-center shrink-0 cursor-pointer border ${
                        activeTuningPopover === 'watercolor'
                          ? 'bg-[#0284c7] border-[#bae6fd]/80 text-white'
                          : 'bg-[#152532] border-[#38bdf8]/45 text-[#7dd3fc]'
                      }`}
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                    </button>
                  </>
                )}
                {(tool === 'oilBrush' || settings.oilWetLook || settings.oilSmudge) && !settings.eraserMode && (
                  <button
                    type="button"
                    onClick={() => setActiveTuningPopover((v) => (v === 'oil' ? null : 'oil'))}
                    aria-pressed={activeTuningPopover === 'oil'}
                    title="Oil Brush Tuning"
                    aria-label="Open Oil Brush Tuning Controls"
                    className={`w-[26px] h-[26px] rounded-md flex items-center justify-center shrink-0 cursor-pointer border ${
                      activeTuningPopover === 'oil'
                        ? 'bg-[#1f6feb] border-[#bfdbfe]/80 text-white'
                        : 'bg-[#1a2234] border-[#60a5fa]/45 text-[#93c5fd]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                  </button>
                )}
                {(tool === 'lasso' || tool === 'rectMarquee' || tool === 'ellipseMarquee') && (
                  <button
                    type="button"
                    onClick={() => setActiveTuningPopover((v) => (v === 'lasso' ? null : 'lasso'))}
                    aria-pressed={activeTuningPopover === 'lasso'}
                    title={`Lasso & Edge Tuning (${formatShortcutLabel(shortcuts['action:lassoPopover'])})`}
                    aria-label="Open Lasso & Edge Controls"
                    className={`w-[26px] h-[26px] rounded-md flex items-center justify-center shrink-0 cursor-pointer border ${
                      activeTuningPopover === 'lasso'
                        ? 'bg-[#4584f3] border-[#bfdbfe]/80 text-white'
                        : 'bg-[#1e2736] border-[#60a5fa]/45 text-[#bfdbfe]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Smudge */}
              <div className="flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-[#181511] border border-[#3d301e] shrink-0">
                <span className="hidden xl:inline text-[8.5px] font-bold uppercase tracking-[0.06em] text-[#d6aa6e] px-1">
                  Smudge
                </span>
                <button
                  type="button"
                  onClick={() => selectTool('smudgeLasso')}
                  title={`Smudge Lasso (${formatShortcutLabel(shortcuts['tool:smudgeLasso'])})`}
                  aria-label="Smudge Lasso"
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                    tool === 'smudgeLasso'
                      ? 'bg-[#c9812e] border-[#fde68a]/65 text-white'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Blend className="w-3 h-3" />
                  <span className="hidden xl:inline">Lasso</span>
                </button>
                {(() => {
                  const anySmudgeActive =
                    !settings.eraserMode &&
                    (settings.smudgeMode || settings.oilSmudge || tool === 'smudgeLasso');
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        if (anySmudgeActive) {
                          setSettings((prev) => ({
                            ...prev,
                            smudgeMode: false,
                            wetSmudge: false,
                            oilSmudge: false,
                            oilMix: false,
                          }));
                          if (tool === 'smudgeLasso') {
                            setTool(lastShapeToolRef.current || 'lasso');
                          }
                        } else {
                          setSettings((prev) => ({
                            ...prev,
                            smudgeMode: true,
                            eraserMode: false,
                            washMode: false,
                            pureNoise: false,
                            hatchingCharcoal: false,
                            mixerLasso: false,
                          }));
                        }
                      }}
                      aria-pressed={anySmudgeActive}
                      title={`Smudge Blend — click again to turn off all smudge modes (${formatShortcutLabel(shortcuts['mode:smudge'])})`}
                      className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                        anySmudgeActive
                          ? 'bg-[#c9812e] border-[#e6b673]/60 text-white'
                          : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                      }`}
                    >
                      <span>{anySmudgeActive ? 'Smudge: On' : 'Smudge'}</span>
                    </button>
                  );
                })()}
                <button
                  type="button"
                  onClick={() => {
                    const smudgingNow =
                      !settings.eraserMode && (settings.smudgeMode || settings.oilSmudge || tool === 'smudgeLasso');
                    setSettings((prev) => {
                      if (!prev.wetSmudge || prev.oilSmudge) {
                        return { ...prev, wetSmudge: true, oilSmudge: false, smudgeMode: true, eraserMode: false, washMode: false, pureNoise: false, hatchingCharcoal: false, mixerLasso: false };
                      }
                      if (!smudgingNow) {
                        return { ...prev, oilSmudge: false, smudgeMode: true, eraserMode: false, washMode: false, pureNoise: false, hatchingCharcoal: false, mixerLasso: false };
                      }
                      return { ...prev, wetSmudge: false };
                    });
                  }}
                  aria-pressed={settings.wetSmudge && !settings.oilSmudge}
                  title={`Wet Smudge (${formatShortcutLabel(shortcuts['mode:wetSmudge'])})`}
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                    settings.wetSmudge && !settings.oilSmudge && !settings.eraserMode && (settings.smudgeMode || tool === 'smudgeLasso')
                      ? 'bg-[#0f766e] border-[#2dd4bf]/75 text-white'
                      : settings.wetSmudge && !settings.oilSmudge
                      ? 'bg-[#192829] border-[#2dd4bf]/45 text-[#8ff0e0]'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Waves className="w-3 h-3" />
                  <span>{settings.wetSmudge && !settings.oilSmudge && !settings.eraserMode && (settings.smudgeMode || tool === 'smudgeLasso') ? 'Wet: On' : 'Wet'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const smudgingNow =
                      !settings.eraserMode && (settings.smudgeMode || settings.oilSmudge || tool === 'smudgeLasso');
                    setSettings((prev) => {
                      if (!prev.oilSmudge || !smudgingNow) {
                        return {
                          ...prev,
                          oilSmudge: true,
                          wetSmudge: false,
                          smudgeMode: true,
                          eraserMode: false,
                          washMode: false,
                          proMode: false,
                          pureNoise: false,
                          hatchingCharcoal: false,
                          mixerLasso: false,
                        };
                      }
                      return { ...prev, oilSmudge: false, smudgeMode: false };
                    });
                  }}
                  aria-pressed={settings.oilSmudge}
                  title={`Oil Smudge (${formatShortcutLabel(shortcuts['mode:oilSmudge'])})`}
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                    settings.oilSmudge && !settings.eraserMode
                      ? 'bg-[#b45309] border-[#fbbf24]/80 text-white'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Paintbrush className="w-3 h-3" />
                  <span>{settings.oilSmudge && !settings.eraserMode ? 'Oil: On' : 'Oil'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const smudgingNow =
                      !settings.eraserMode && (settings.smudgeMode || settings.oilSmudge || tool === 'smudgeLasso');
                    setSettings((prev) => {
                      if (!prev.oilMix || !prev.oilSmudge || !smudgingNow) {
                        return {
                          ...prev,
                          oilSmudge: true,
                          oilMix: true,
                          wetSmudge: false,
                          smudgeMode: true,
                          eraserMode: false,
                          washMode: false,
                          proMode: false,
                          pureNoise: false,
                          hatchingCharcoal: false,
                          mixerLasso: false,
                        };
                      }
                      return { ...prev, oilMix: false };
                    });
                  }}
                  aria-pressed={settings.oilSmudge && settings.oilMix}
                  title="Oil Mix (Mix Tray Physics)"
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                    settings.oilSmudge && settings.oilMix && !settings.eraserMode
                      ? 'bg-[#059669] border-[#6ee7b7]/80 text-white'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <span>{settings.oilSmudge && settings.oilMix && !settings.eraserMode ? (settings.oilBristleStyle === 'knife' ? 'Knife' : 'Mix: On') : 'Oil Mix'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !settings.mixerLasso;
                    setSettings((prev) => ({
                      ...prev,
                      mixerLasso: next,
                      pureNoise: next ? false : prev.pureNoise,
                      hatchingCharcoal: next ? false : prev.hatchingCharcoal,
                      proMode: next ? false : prev.proMode,
                      washMode: next ? false : prev.washMode,
                      smudgeMode: next ? false : prev.smudgeMode,
                      oilSmudge: next ? false : prev.oilSmudge,
                      eraserMode: next ? false : prev.eraserMode,
                    }));
                    if (next && (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
                      setTool('lasso');
                    }
                    if (next) setActiveTuningPopover('smudge');
                  }}
                  aria-pressed={settings.mixerLasso}
                  title={`Mix Noise (${formatShortcutLabel(shortcuts['mode:mixNoise'])})`}
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                    settings.mixerLasso && !settings.pureNoise && !settings.hatchingCharcoal && !settings.proMode && !settings.washMode && !settings.smudgeMode && !settings.oilSmudge && !settings.eraserMode
                      ? 'bg-[#9333ea] border-[#e879f9]/80 text-white'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{settings.mixerLasso ? 'Mix Noise: On' : 'Mix Noise'}</span>
                </button>
                {(tool === 'smudgeLasso' || settings.mixerLasso || ((settings.smudgeMode || settings.oilSmudge) && !settings.eraserMode)) && (
                  <button
                    type="button"
                    onClick={() => setActiveTuningPopover((v) => (v === 'smudge' ? null : 'smudge'))}
                    aria-pressed={activeTuningPopover === 'smudge'}
                    title="Smudge & Mix Noise Sliders"
                    aria-label="Open Smudge Physics Controls"
                    className={`w-[26px] h-[26px] rounded-md flex items-center justify-center shrink-0 cursor-pointer border ${
                      activeTuningPopover === 'smudge'
                        ? 'bg-[#c9812e] border-[#fde68a]/80 text-white'
                        : 'bg-[#282118] border-[#e6b673]/45 text-[#f3cd92]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Helpers */}
              <div className="flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-[#14171d] border border-[#2a303d] shrink-0">
                <span className="hidden xl:inline text-[8.5px] font-bold uppercase tracking-[0.06em] text-[#8ea4c8] px-1">
                  Helpers
                </span>
                {toolItems
                  .filter((i) => ['penTool', 'tapeTool', 'puppetTool', 'eyedropper'].includes(i.id))
                  .map((item) => {
                    const active = tool === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => selectTool(item.id)}
                        title={`${item.label} (${item.shortcut})`}
                        aria-label={item.label}
                        className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          active
                            ? item.id === 'puppetTool'
                              ? 'bg-[#0284c7] text-white'
                              : 'bg-[#4584f3] text-white'
                            : 'bg-[#23232b] text-[#b8bac4] hover:text-white'
                        }`}
                      >
                        {item.icon}
                        <span className="hidden lg:inline">{item.label}</span>
                      </button>
                    );
                  })}
                {tapeStrips.length > 0 && (
                  <button
                    type="button"
                    onClick={handleToggleTape}
                    aria-pressed={tapeEnabled}
                    title={`Toggle Masking Tape Peel / Re-Stick (${formatShortcutLabel(shortcuts['mode:toggleTape'])})`}
                    className={`h-[26px] px-1.5 rounded-md text-[9.5px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                      tapeEnabled
                        ? 'bg-[#1d4ed8] border-[#60a5fa]/85 text-white'
                        : 'bg-[#172238] border-[#3b82f6]/45 text-[#93c5fd]'
                    }`}
                  >
                    {tapeEnabled ? 'Tape On' : 'Peeled'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => (transformSession ? cancelTransform() : startTransform())}
                  aria-pressed={Boolean(transformSession)}
                  title={`Transform (${formatShortcutLabel(shortcuts['action:transform'])})`}
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                    transformSession
                      ? 'bg-[#4584f3] border-[#8ab4ff]/70 text-white'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Crop className="w-3 h-3" />
                  <span className="hidden lg:inline">Transform</span>
                </button>
              </div>

              {/* Pro */}
              <div className="flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-[#1b1512] border border-[#442d22] shrink-0">
                <span className="hidden xl:inline text-[8.5px] font-bold uppercase tracking-[0.06em] text-[#f2b594] px-1">
                  Pro
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const next = !settings.proBrush;
                    setSettings((prev) => ({
                      ...prev,
                      proBrush: next,
                      oilPro: next ? false : prev.oilPro,
                      gouachePro: next ? false : prev.gouachePro,
                      proMode: next ? false : prev.proMode,
                      smudgeMode: next ? false : prev.smudgeMode,
                      oilSmudge: next ? false : prev.oilSmudge,
                      eraserMode: next ? false : prev.eraserMode,
                      pureNoise: next ? false : prev.pureNoise,
                      hatchingCharcoal: next ? false : prev.hatchingCharcoal,
                      mixerLasso: next ? false : prev.mixerLasso,
                    }));
                    setActiveTuningPopover(next ? 'proBrush' : null);
                  }}
                  aria-pressed={settings.proBrush}
                  title="Pro Brush Mode (barrel-rotating Fan, Small Flat chisel & Thin Detail liner)"
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                    settings.proBrush
                      ? 'bg-[#0284c7] border-[#7dd3fc]/85 text-[#f0f9ff]'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{settings.proBrush ? 'ProB: On' : 'Pro Brush'}</span>
                </button>
                {settings.proBrush && (
                  <button
                    type="button"
                    onClick={() => setActiveTuningPopover((v) => (v === 'proBrush' ? null : 'proBrush'))}
                    aria-pressed={activeTuningPopover === 'proBrush'}
                    title="Pro Brush Controls"
                    aria-label="Open Pro Brush Controls"
                    className={`w-[26px] h-[26px] rounded-md flex items-center justify-center shrink-0 cursor-pointer border ${
                      activeTuningPopover === 'proBrush'
                        ? 'bg-[#0284c7] border-[#bae6fd] text-white'
                        : 'bg-[#10202e] border-[#38bdf8]/65 text-[#7dd3fc]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const next = !settings.oilPro;
                    setSettings((prev) => ({
                      ...prev,
                      oilPro: next,
                      proBrush: next ? false : prev.proBrush,
                      gouachePro: next ? false : prev.gouachePro,
                      proMode: next ? false : prev.proMode,
                      smudgeMode: next ? false : prev.smudgeMode,
                      oilSmudge: next ? false : prev.oilSmudge,
                      eraserMode: next ? false : prev.eraserMode,
                      pureNoise: next ? false : prev.pureNoise,
                      hatchingCharcoal: next ? false : prev.hatchingCharcoal,
                      mixerLasso: next ? false : prev.mixerLasso,
                    }));
                    setActiveTuningPopover(next ? 'oilPro' : null);
                  }}
                  aria-pressed={settings.oilPro}
                  title="Oil Pro multi-filament brush & wet-on-wet mixer"
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                    settings.oilPro
                      ? 'bg-[#b45309] border-[#fbbf24]/85 text-[#fef3c7]'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Droplets className="w-3 h-3" />
                  <span>{settings.oilPro ? 'Oil: On' : 'Oil Pro'}</span>
                </button>
                {settings.oilPro && (
                  <button
                    type="button"
                    onClick={() => setActiveTuningPopover((v) => (v === 'oilPro' ? null : 'oilPro'))}
                    aria-pressed={activeTuningPopover === 'oilPro'}
                    title="Oil Pro Controls"
                    aria-label="Open Oil Pro Controls"
                    className={`w-[26px] h-[26px] rounded-md flex items-center justify-center shrink-0 cursor-pointer border ${
                      activeTuningPopover === 'oilPro'
                        ? 'bg-[#b45309] border-[#fde68a] text-white'
                        : 'bg-[#2b1e10] border-[#d97706]/65 text-[#fbbf24]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const next = !settings.gouachePro;
                    setSettings((prev) => ({
                      ...prev,
                      gouachePro: next,
                      proBrush: next ? false : prev.proBrush,
                      oilPro: next ? false : prev.oilPro,
                      smudgeMode: next ? false : prev.smudgeMode,
                      oilSmudge: next ? false : prev.oilSmudge,
                      eraserMode: next ? false : prev.eraserMode,
                    }));
                    setActiveTuningPopover(next ? 'gouachePro' : null);
                  }}
                  aria-pressed={settings.gouachePro}
                  title={`Gouache Paint Pro (${formatShortcutLabel(shortcuts['mode:gouachePro']) || 'Still-life matte gouache'})`}
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                    settings.gouachePro
                      ? 'bg-[#b85d3b] border-[#f2b594]/80 text-[#fff5ee]'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Paintbrush className="w-3 h-3" />
                  <span>{settings.gouachePro ? 'Gouache: On' : 'Gouache Pro'}</span>
                </button>
                {settings.gouachePro && (
                  <button
                    type="button"
                    onClick={() => setActiveTuningPopover((v) => (v === 'gouachePro' ? null : 'gouachePro'))}
                    aria-pressed={activeTuningPopover === 'gouachePro'}
                    title="Gouache Pro Controls"
                    aria-label="Open Gouache Paint Pro Controls"
                    className={`w-[26px] h-[26px] rounded-md flex items-center justify-center shrink-0 cursor-pointer border ${
                      activeTuningPopover === 'gouachePro'
                        ? 'bg-[#b85d3b] border-[#fde6cf] text-white'
                        : 'bg-[#2b1b15] border-[#b85d3b]/60 text-[#f2b594]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const next = !settings.proMode;
                    setSettings((prev) => ({
                      ...prev,
                      proMode: next,
                      oilPro: next ? false : prev.oilPro,
                      smudgeMode: next ? false : prev.smudgeMode,
                      oilSmudge: next ? false : prev.oilSmudge,
                      eraserMode: next ? false : prev.eraserMode,
                      washMode: next ? false : prev.washMode,
                      pureNoise: next ? false : prev.pureNoise,
                      hatchingCharcoal: next ? false : prev.hatchingCharcoal,
                      mixerLasso: next ? false : prev.mixerLasso,
                    }));
                    if (next && (tool === 'smudgeLasso' || tool === 'brushTool' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
                      setTool('lasso');
                    }
                  }}
                  aria-pressed={settings.proMode}
                  title={`Pro Mode (${formatShortcutLabel(shortcuts['mode:pro'])})`}
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                    settings.proMode && !settings.eraserMode && !settings.smudgeMode && !settings.oilSmudge && tool !== 'smudgeLasso'
                      ? 'bg-[#d97706] border-[#fbbf24]/80 text-white'
                      : settings.proMode
                      ? 'bg-[#2a2216] border-[#f59e0b]/45 text-[#fcd34d]'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Feather className="w-3 h-3" />
                  <span>{settings.proMode && !settings.eraserMode && !settings.smudgeMode && !settings.oilSmudge && tool !== 'smudgeLasso' ? 'Pro: On' : 'Pro Mode'}</span>
                </button>
              </div>

              {/* FX */}
              <div className="flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-[#141a1a] border border-[#243937] shrink-0">
                <span className="hidden xl:inline text-[8.5px] font-bold uppercase tracking-[0.06em] text-[#5eead4] px-1">
                  FX
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const next = !settings.pureNoise;
                    setSettings((prev) => ({
                      ...prev,
                      pureNoise: next,
                      hatchingCharcoal: next ? false : prev.hatchingCharcoal,
                      mixerLasso: next ? false : prev.mixerLasso,
                      proMode: next ? false : prev.proMode,
                      washMode: next ? false : prev.washMode,
                      smudgeMode: next ? false : prev.smudgeMode,
                      oilSmudge: next ? false : prev.oilSmudge,
                      eraserMode: next ? false : prev.eraserMode,
                    }));
                    if (next && (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
                      setTool('lasso');
                    }
                    if (next) setActiveTuningPopover('lasso');
                  }}
                  aria-pressed={settings.pureNoise}
                  title={`Pure Noise (${formatShortcutLabel(shortcuts['mode:pureNoise'])})`}
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                    settings.pureNoise && !settings.proMode && !settings.washMode && !settings.smudgeMode && !settings.oilSmudge
                      ? 'bg-[#0d9488] border-[#5eead4]/75 text-white'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Grip className="w-3 h-3" />
                  <span>{settings.pureNoise ? 'Noise: On' : 'Pure Noise'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !settings.hatchingCharcoal;
                    setSettings((prev) => ({
                      ...prev,
                      hatchingCharcoal: next,
                      pureNoise: next ? false : prev.pureNoise,
                      mixerLasso: next ? false : prev.mixerLasso,
                      proMode: next ? false : prev.proMode,
                      washMode: next ? false : prev.washMode,
                      smudgeMode: next ? false : prev.smudgeMode,
                      oilSmudge: next ? false : prev.oilSmudge,
                      eraserMode: next ? false : prev.eraserMode,
                    }));
                    if (next && (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
                      setTool('lasso');
                    }
                    if (next) setActiveTuningPopover('lasso');
                  }}
                  aria-pressed={settings.hatchingCharcoal}
                  title={`Hatch Charcoal (${formatShortcutLabel(shortcuts['mode:hatchCharcoal'])})`}
                  className={`h-[26px] px-1.5 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border ${
                    settings.hatchingCharcoal && !settings.pureNoise && !settings.proMode && !settings.washMode && !settings.smudgeMode && !settings.oilSmudge
                      ? 'bg-[#b45309] border-[#fcd34d]/75 text-white'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                  }`}
                >
                  <Hash className="w-3 h-3" />
                  <span>{settings.hatchingCharcoal ? 'Hatch: On' : 'Hatch Charcoal'}</span>
                </button>
                {(settings.pureNoise || settings.hatchingCharcoal) && (
                  <button
                    type="button"
                    onClick={() => setActiveTuningPopover((v) => (v === 'lasso' ? null : 'lasso'))}
                    aria-pressed={activeTuningPopover === 'lasso'}
                    title="FX Tuning Sliders"
                    aria-label="Open FX Controls"
                    className={`w-[26px] h-[26px] rounded-md flex items-center justify-center shrink-0 cursor-pointer border ${
                      activeTuningPopover === 'lasso'
                        ? 'bg-[#0d9488] border-[#5eead4]/80 text-white'
                        : 'bg-[#152928] border-[#2dd4bf]/45 text-[#5eead4]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Eraser */}
              <button
                type="button"
                onClick={() => {
                  const next = !settings.eraserMode;
                  setSettings((prev) => ({
                    ...prev,
                    eraserMode: next,
                    smudgeMode: next ? false : prev.smudgeMode,
                    oilSmudge: next ? false : prev.oilSmudge,
                    washMode: next ? false : prev.washMode,
                  }));
                  if (next && tool === 'smudgeLasso') setTool('lasso');
                }}
                aria-pressed={settings.eraserMode}
                title={`Eraser (${formatShortcutLabel(shortcuts['mode:eraser'])})`}
                className={`h-[26px] px-2 rounded-md flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                  settings.eraserMode
                    ? 'bg-[#d94848] border-[#ff8080]/70 text-white'
                    : 'bg-[#23232b] border-[#31313d] text-[#b8bac4]'
                }`}
              >
                <Eraser className="w-3 h-3" />
                <span>{settings.eraserMode ? 'Erase: On' : 'Erase'}</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Row 1: History, Zoom, Document, Compact PS Canvas Minimize */}
            <div className={`px-2 sm:px-3 ${isPhotoshopHost || isPhoneUi ? 'h-[34px]' : 'h-[38px]'} border-b border-[#24242c] flex items-center justify-between gap-2 overflow-x-auto overflow-y-hidden studio-scroll`}>
              <div className="flex items-center gap-1.5 shrink-0 min-w-0">
                <div className="w-5 h-5 rounded-[5px] bg-gradient-to-br from-[#4584f3] to-[#2654a8] flex items-center justify-center shrink-0">
                  <Brush className="w-3 h-3 text-white" />
                </div>
                {!isPhotoshopHost && (
                  <>
                    <span className="text-[12px] font-semibold tracking-tight truncate hidden sm:inline">
                      {animationMode ? 'Animation Studio' : 'Gouache Studio'}
                    </span>
                    <span className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-gradient-to-r from-[#1d2738] to-[#1a2f42] border border-[#38bdf8]/45 text-[9.5px] font-bold tracking-wider uppercase text-[#7dd3fc] shrink-0">
                      GODLEVELGOSH
                    </span>
                    <div className="flex items-center bg-[#131318] border border-[#2d2e3a] p-0.5 rounded-lg shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (animationMode) handleToggleAnimationMode();
                        }}
                        aria-pressed={!animationMode}
                        className={`h-[22px] ${isPhoneUi ? 'px-1.5 text-[9.5px]' : 'px-2 text-[10.5px]'} rounded-md font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                          !animationMode
                            ? 'bg-[#2a2c38] text-white shadow-sm'
                            : 'text-[#8e92a2] hover:text-white'
                        }`}
                      >
                        <Brush className="w-3 h-3 shrink-0" />
                        <span>Paint</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!animationMode) handleToggleAnimationMode();
                        }}
                        aria-pressed={animationMode}
                        className={`h-[22px] ${isPhoneUi ? 'px-1.5 text-[9.5px]' : 'px-2 text-[10.5px]'} rounded-md font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
                          animationMode
                            ? 'bg-[#4584f3] text-white shadow-sm'
                            : 'text-[#8e92a2] hover:text-white'
                        }`}
                      >
                        <Film className="w-3 h-3 shrink-0" />
                        <span>Animate</span>
                      </button>
                    </div>
                  </>
                )}
                {activeLayer && !isPhoneUi && (
                  <span className="text-[10px] text-[#8d909c] truncate max-w-[64px] sm:max-w-[140px]">
                    {isPhotoshopHost ? activeLayer.name : `· ${activeLayer.name}`}
                  </span>
                )}
                {!isOnline && (
                  <span className="text-[10px] font-medium text-[#ffd996] whitespace-nowrap shrink-0">· Offline</span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {isPhotoshopHost && (
                  <>
                    <button
                      type="button"
                      onClick={togglePsCanvasMinimized}
                      aria-pressed={isPsCanvasMinimized}
                      title={isPsCanvasMinimized ? 'Show Canvas Window' : 'Minimize Canvas Window for Compact Panel'}
                      className={`h-[24px] px-1.5 rounded-md border inline-flex items-center gap-1 text-[10px] font-semibold cursor-pointer transition-colors ${
                        isPsCanvasMinimized
                          ? 'bg-[#4584f3] border-[#6ca0ff] text-white'
                          : 'bg-[#22222a] border-[#31313d] text-[#d4d6de] hover:text-white'
                      }`}
                    >
                      {isPsCanvasMinimized ? (
                        <Maximize2 className="w-3 h-3" />
                      ) : (
                        <Minimize2 className="w-3 h-3" />
                      )}
                      <span>{isPsCanvasMinimized ? 'Canvas' : 'Min'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPsToolsCollapsed((v) => !v)}
                      aria-pressed={psToolsCollapsed}
                      title={psToolsCollapsed ? 'Expand Tools Row' : 'Minimize Tools Row'}
                      aria-label="Toggle Tools Row"
                      className={`h-[24px] px-1.5 rounded-md border inline-flex items-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
                        psToolsCollapsed
                          ? 'bg-[#252836] border-[#4584f3]/60 text-[#cfe0ff]'
                          : 'bg-[#22222a] border-[#31313d] text-[#b8bac4] hover:text-white'
                      }`}
                    >
                      <span>Tools</span>
                      {psToolsCollapsed ? (
                        <ChevronDown className="w-3 h-3" />
                      ) : (
                        <ChevronUp className="w-3 h-3" />
                      )}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={historyCounts.undo === 0}
                  title="Undo (Ctrl+Z)"
                  aria-label="Undo"
                  className={`${isPhotoshopHost || isPhoneUi ? 'w-[24px] h-[24px]' : 'w-[30px] h-[28px]'} rounded-md bg-[#22222a] hover:bg-[#2c2c36] text-[#d4d6de] hover:text-white disabled:opacity-35 inline-flex items-center justify-center cursor-pointer`}
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={historyCounts.redo === 0}
                  title="Redo (Ctrl+Shift+Z)"
                  aria-label="Redo"
                  className={`${isPhotoshopHost || isPhoneUi ? 'w-[24px] h-[24px]' : 'w-[30px] h-[28px]'} rounded-md bg-[#22222a] hover:bg-[#2c2c36] text-[#d4d6de] hover:text-white disabled:opacity-35 inline-flex items-center justify-center cursor-pointer`}
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>

                {!isPsCanvasMinimized && (
                  <>
                    <div className="w-px h-4 bg-[#2d2e38] mx-0.5" />
                    {!isPhotoshopHost && !isPhoneUi && (
                      <button
                        type="button"
                        onClick={() => canvasRef.current?.zoomBy(1 / 1.12)}
                        title="Zoom Out"
                        aria-label="Zoom Out"
                        className="w-[28px] h-[28px] rounded-md bg-[#22222a] hover:bg-[#2c2c36] text-[#d4d6de] hover:text-white inline-flex items-center justify-center cursor-pointer"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => canvasRef.current?.fitToScreen()}
                      title="Fit Canvas to Screen"
                      className={`${isPhotoshopHost || isPhoneUi ? 'h-[24px] px-1.5' : 'h-[28px] px-1.5'} rounded-md bg-[#22222a] hover:bg-[#2c2c36] text-[#d4d6de] hover:text-white inline-flex items-center gap-1 text-[10px] font-mono tabular-nums cursor-pointer`}
                    >
                      <Maximize2 className="w-3 h-3" />
                      <span>{zoomPct}%</span>
                    </button>
                    {!isPhotoshopHost && !isPhoneUi && (
                      <button
                        type="button"
                        onClick={() => canvasRef.current?.zoomBy(1.12)}
                        title="Zoom In"
                        aria-label="Zoom In"
                        className="w-[28px] h-[28px] rounded-md bg-[#22222a] hover:bg-[#2c2c36] text-[#d4d6de] hover:text-white inline-flex items-center justify-center cursor-pointer"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </>
                )}

                <div className="w-px h-4 bg-[#2d2e38] mx-0.5" />

                {!isPhotoshopHost && (
                  <>
                    <button
                      type="button"
                      onClick={() => void saveCurrentDocToLibrary({ force: true })}
                      disabled={librarySavingState === 'saving'}
                      title={
                        librarySavingState === 'saved'
                          ? 'Saved to Library (autosave on)'
                          : librarySavingState === 'saving'
                          ? 'Saving to Library...'
                          : 'Save Project to Library (autosave on)'
                      }
                      aria-label="Save Project to Library"
                      className={`${isPhoneUi ? 'w-[24px] h-[24px]' : 'h-[28px] px-2'} rounded-md border inline-flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer transition-colors ${
                        librarySavingState === 'saved'
                          ? 'bg-[#15803d]/30 border-[#22c55e]/55 text-[#86efac]'
                          : 'bg-[#22222a] hover:bg-[#2c2c36] border-[#31313d] text-[#d4d6de] hover:text-white'
                      }`}
                    >
                      {librarySavingState === 'saved' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Save className={`w-3.5 h-3.5 ${librarySavingState === 'saving' ? 'animate-pulse' : ''}`} />
                      )}
                      {!isPhoneUi && (
                        <span className="hidden sm:inline">
                          {librarySavingState === 'saving' ? 'Saving...' : librarySavingState === 'saved' ? 'Saved' : 'Save'}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenLibrary}
                      title="Sketchbook Library"
                      aria-label="Open Sketchbook Library"
                      className={`${isPhoneUi ? 'w-[24px] h-[24px]' : 'h-[28px] px-2'} rounded-md bg-[#22222a] hover:bg-[#2c2c36] text-[#d4d6de] hover:text-white inline-flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer`}
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      {!isPhoneUi && <span className="hidden sm:inline">Library</span>}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setNewCanvasOpen(true)}
                  title="New Canvas"
                  aria-label="New Canvas"
                  className={`${isPhotoshopHost || isPhoneUi ? 'w-[24px] h-[24px]' : 'h-[28px] px-2'} rounded-md bg-[#22222a] hover:bg-[#2c2c36] text-[#d4d6de] hover:text-white inline-flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer`}
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  {!isPhotoshopHost && !isPhoneUi && <span className="hidden sm:inline">New</span>}
                </button>

                <button
                  type="button"
                  onClick={toggleLiveResize}
                  aria-pressed={liveResizeActive}
                  title={
                    liveResizeActive
                      ? 'Exit Live Canvas Resize'
                      : `Live Resize Canvas (${docSize.w} × ${docSize.h})`
                  }
                  aria-label="Toggle Live Canvas Resize"
                  className={`${isPhotoshopHost || isPhoneUi ? 'w-[24px] h-[24px]' : 'h-[28px] px-2'} rounded-md inline-flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer transition-colors ${
                    liveResizeActive
                      ? 'bg-[#4584f3] text-white'
                      : 'bg-[#22222a] hover:bg-[#2c2c36] text-[#d4d6de] hover:text-white'
                  }`}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  {!isPhotoshopHost && !isPhoneUi && <span className="hidden sm:inline">Resize</span>}
                </button>

                <button
                  type="button"
                  onClick={handleClearCanvas}
                  title="Clear Canvas instantly (Ctrl+Z to Undo)"
                  aria-label="Clear Canvas"
                  className={`${isPhotoshopHost || isPhoneUi ? 'w-[24px] h-[24px]' : 'h-[28px] px-2'} rounded-md bg-[#2b1f22] hover:bg-[#3e252b] border border-[#d94848]/35 text-[#fca5a5] hover:text-white inline-flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer transition-colors`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {!isPhotoshopHost && !isPhoneUi && <span className="hidden sm:inline">Clear</span>}
                </button>

                <button
                  type="button"
                  onClick={handleExportPng}
                  title="Export PNG"
                  aria-label="Export PNG"
                  className={`${isPhotoshopHost || isPhoneUi ? 'w-[24px] h-[24px]' : 'h-[28px] px-2'} rounded-md bg-[#4584f3] hover:bg-[#5b96f8] text-white inline-flex items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer`}
                >
                  <Download className="w-3.5 h-3.5" />
                  {!isPhotoshopHost && !isPhoneUi && <span className="hidden sm:inline">Export</span>}
                </button>

                <button
                  type="button"
                  onClick={() => setColorDockVisible((v) => !v)}
                  aria-pressed={colorDockVisible}
                  title={colorDockVisible ? 'Hide Color Bar' : 'Show Color Bar'}
                  aria-label="Toggle Floating Color Bar"
                  className={`${isPhotoshopHost ? 'w-[24px] h-[24px]' : isPhoneUi ? 'h-[24px] px-1.5' : 'h-[28px] px-2'} rounded-md border inline-flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer transition-colors ${
                    colorDockVisible
                      ? 'bg-[#4584f3]/20 border-[#4584f3]/60 text-[#cfe0ff]'
                      : 'bg-[#22222a] border-[#31313d] text-[#d4d6de] hover:text-white'
                  }`}
                >
                  {isPhoneUi && (
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/45 shrink-0"
                      style={{ backgroundColor: rgbCss(fgColor) }}
                    />
                  )}
                  <Palette className="w-3.5 h-3.5" />
                  {!isPhotoshopHost && !isPhoneUi && <span className="hidden sm:inline">Color</span>}
                </button>

                <button
                  type="button"
                  onClick={() => setMixTrayVisible((v) => !v)}
                  aria-pressed={mixTrayVisible}
                  title={mixTrayVisible ? 'Hide White Paint Mixing Tray' : 'Open Live Oil Paint Mixing Tray'}
                  aria-label="Toggle Oil Paint Mixing Tray"
                  className={`${isPhotoshopHost ? 'w-[24px] h-[24px]' : isPhoneUi ? 'h-[24px] px-1.5' : 'h-[28px] px-2'} rounded-md border inline-flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer transition-colors ${
                    mixTrayVisible
                      ? 'bg-[#f1f3f8] border-[#ffffff] text-[#17181f]'
                      : 'bg-[#22222a] border-[#31313d] text-[#d4d6de] hover:text-white'
                  }`}
                >
                  <Paintbrush className="w-3.5 h-3.5 shrink-0" />
                  {!isPhotoshopHost && !isPhoneUi && <span className="hidden sm:inline whitespace-nowrap">Mix Tray</span>}
                </button>

                {!isPsCanvasMinimized && (
                  <>
                    <button
                      type="button"
                      onClick={() => setLayersDockVisible((v) => !v)}
                      aria-pressed={layersDockVisible}
                      title={layersDockVisible ? 'Hide Floating Layers Dock' : 'Show Floating Layers Dock'}
                      aria-label="Toggle Floating Layers Dock"
                      className={`${isPhotoshopHost || isPhoneUi ? 'w-[24px] h-[24px]' : 'h-[28px] px-2'} rounded-md border inline-flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer transition-colors ${
                        layersDockVisible
                          ? 'bg-[#e6b673]/15 border-[#e6b673]/55 text-[#ffd996]'
                          : 'bg-[#22222a] border-[#31313d] text-[#d4d6de] hover:text-white'
                      }`}
                    >
                      <LayersIcon className="w-3.5 h-3.5" />
                      {!isPhotoshopHost && !isPhoneUi && <span className="hidden sm:inline">Layers</span>}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = !settings.canvasWetLook;
                        updateSetting('canvasWetLook', next);
                        setActiveTuningPopover(next ? 'canvasWet' : null);
                      }}
                      aria-pressed={settings.canvasWetLook}
                      title={`Canvas Wet Lighting (${formatShortcutLabel(shortcuts['mode:canvasWet'])})`}
                      aria-label="Canvas Wet Lighting"
                      className={`${isPhotoshopHost || isPhoneUi ? 'w-[24px] h-[24px]' : 'w-[28px] h-[28px]'} rounded-md border inline-flex items-center justify-center cursor-pointer transition-colors ${
                        settings.canvasWetLook
                          ? 'bg-[#b45309]/35 border-[#fbbf24]/80 text-[#fde68a] shadow-[0_0_10px_rgba(251,191,36,0.45)]'
                          : 'bg-[#22222a] border-[#31313d] text-[#d4d6de] hover:text-[#fde68a]'
                      }`}
                    >
                      <Lightbulb className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}

                {isPhoneUi && (
                  <button
                    type="button"
                    onClick={togglePhoneCanvasFocus}
                    title="Full-Screen Canvas Focus"
                    aria-label="Enter Full-Screen Canvas Mode"
                    className="h-[24px] px-1.5 rounded-md border bg-[#22222a] border-[#31313d] hover:bg-[#2c2c36] text-[#93c5fd] inline-flex items-center gap-1 text-[10px] font-semibold cursor-pointer transition-colors"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Full</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShortcutsOpen(true)}
                  title="Keyboard Shortcuts — Customize tools, smudge, noise & modes"
                  aria-label="Keyboard Shortcuts"
                  className={`${isPhotoshopHost || isPhoneUi ? 'w-[24px] h-[24px]' : 'h-[28px] px-2'} rounded-md border bg-[#22222a] border-[#31313d] hover:bg-[#2c2c36] text-[#d4d6de] hover:text-white inline-flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer transition-colors`}
                >
                  <Keyboard className="w-3.5 h-3.5" />
                  {!isPhotoshopHost && !isPhoneUi && <span className="hidden md:inline">Keys</span>}
                </button>

                {!isInstalled && isInstallable && (
                  <button
                    type="button"
                    onClick={() => void install()}
                    title="Install App"
                    className={`${isPhoneUi ? 'w-[24px] h-[24px]' : 'h-[28px] px-2'} rounded-md bg-[#263859] hover:bg-[#324a75] text-[#cfe0ff] inline-flex items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    {!isPhoneUi && <span className="hidden sm:inline">Install</span>}
                  </button>
                )}

                {!isInstalled && !isInstallable && isIOS && (
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(true)}
                    title="Install on iOS"
                    className={`${isPhoneUi ? 'w-[24px] h-[24px]' : 'h-[28px] px-2'} rounded-md bg-[#22222a] text-[#cfe0ff] inline-flex items-center justify-center cursor-pointer`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Row 2: Always-Visible Lasso & Brush Toolbar Above Canvas (compact & collapsible in Photoshop) */}
            {!(isPhotoshopHost && psToolsCollapsed) && (
            <div
              className={`${
                isPhotoshopHost
                  ? 'px-1.5 py-1 bg-[#19191e] flex flex-wrap items-center gap-1'
                  : isPhoneUi
                  ? 'px-1.5 py-1 bg-[#19191e] flex items-center justify-between gap-1 overflow-x-auto studio-scroll'
                  : 'px-2 py-1.5 bg-[#19191e] flex items-center justify-between gap-1.5 overflow-x-auto studio-scroll'
              }`}
            >
              <div className={isPhotoshopHost ? 'flex flex-wrap items-center gap-1 w-full' : 'flex items-center gap-1.5 mx-auto md:mx-0'}>
                {/* Paint Tools */}
                <div className="flex items-center gap-1 px-1 py-0.5 rounded-lg bg-[#14151b] border border-[#2a2c38] shrink-0">
                  <span className="hidden xl:inline text-[9px] font-bold uppercase tracking-[0.06em] text-[#7c8498] px-1">
                    Paint Tools
                  </span>
                  {(() => {
                    const shapeNow = isShapeTool(tool);
                    const brushNow = isBrushTool(tool);
                    const nextId: ToolId = shapeNow
                      ? lastBrushToolRef.current
                      : brushNow
                      ? lastShapeToolRef.current
                      : lastShapeToolRef.current;
                    const displayId: ToolId = shapeNow || brushNow ? tool : lastShapeToolRef.current;
                    const displayMeta = toolItems.find((i) => i.id === displayId);
                    const nextMeta = toolItems.find((i) => i.id === nextId);
                    const displayLabel = displayMeta?.label ?? (brushNow ? 'Brush' : 'Lasso');
                    const nextLabel = nextMeta?.label ?? (shapeNow ? 'Brush' : 'Lasso');
                    return (
                      <button
                        type="button"
                        onClick={() => selectTool(nextId)}
                        title={`${displayLabel} — click to switch to ${nextLabel}`}
                        aria-label={`${displayLabel} — click to switch to ${nextLabel}`}
                        className={`${compactBarBtnClass} flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          shapeNow || brushNow
                            ? 'bg-[#4584f3] text-white shadow-[0_2px_10px_rgba(69,132,243,0.45)]'
                            : 'bg-[#23232b] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                        }`}
                      >
                        {displayMeta?.icon}
                        <span className={isPhotoshopHost ? 'inline' : 'hidden xs:inline sm:inline'}>
                          {displayLabel}
                        </span>
                      </button>
                    );
                  })()}
                  {toolItems
                    .filter((i) =>
                      ['rectMarquee', 'ellipseMarquee', 'oilBrush', 'fanBrush', 'washBrush', 'watercolorBrush'].includes(i.id)
                    )
                    .map((item) => {
                      const active = tool === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (active) {
                              selectTool(item.id === 'rectMarquee' || item.id === 'ellipseMarquee' ? 'lasso' : 'brushTool');
                            } else {
                              selectTool(item.id);
                            }
                          }}
                          title={
                            active
                              ? `${item.label} (tap again for ${item.id === 'rectMarquee' || item.id === 'ellipseMarquee' ? 'Lasso' : 'Brush'})`
                              : `${item.label} (${item.shortcut})`
                          }
                          aria-label={item.label}
                          className={`${compactBarBtnClass} flex items-center font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#4584f3] text-white shadow-[0_2px_10px_rgba(69,132,243,0.45)]'
                              : 'bg-[#23232b] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                          }`}
                        >
                          {item.icon}
                          <span className={isPhotoshopHost ? 'inline' : 'hidden xs:inline sm:inline'}>
                            {item.label}
                          </span>
                        </button>
                      );
                    })}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !settings.washMode;
                      setSettings((prev) => ({
                        ...prev,
                        washMode: next,
                        proMode: next ? false : prev.proMode,
                        smudgeMode: next ? false : prev.smudgeMode,
                        oilSmudge: next ? false : prev.oilSmudge,
                        eraserMode: next ? false : prev.eraserMode,
                        pureNoise: next ? false : prev.pureNoise,
                        hatchingCharcoal: next ? false : prev.hatchingCharcoal,
                        mixerLasso: next ? false : prev.mixerLasso,
                      }));
                      if (next && tool === 'smudgeLasso') setTool('lasso');
                    }}
                    aria-pressed={settings.washMode}
                    title={`Wash Lasso: Fill Lasso, Rect & Ellipse selections using translucent Wash medium (${formatShortcutLabel(shortcuts['mode:wash'])})`}
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                      settings.washMode && !settings.eraserMode && !settings.smudgeMode && !settings.oilSmudge && !settings.proMode
                        ? 'bg-[#0284c7] border-[#7dd3fc]/75 text-white shadow-[0_2px_10px_rgba(14,165,233,0.45)]'
                        : settings.washMode
                        ? 'bg-[#162734] border-[#38bdf8]/45 text-[#7dd3fc] hover:text-white'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <Droplets className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    <span className="whitespace-nowrap">
                      {settings.washMode && !settings.eraserMode && !settings.smudgeMode && !settings.oilSmudge && !settings.proMode
                        ? 'Wash: On'
                        : 'Wash Lasso'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSetting('oilWetLook', !settings.oilWetLook)}
                    aria-pressed={settings.oilWetLook}
                    title={
                      settings.canvasWetLook
                        ? 'Per-Stroke Oil Wet (ignored while Canvas Wet is On)'
                        : `Toggle Per-Stroke Oil Wet Look on Lasso & Brush tools (${formatShortcutLabel(shortcuts['mode:oilWet'])})`
                    }
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all border ${
                      settings.canvasWetLook
                        ? 'bg-[#23232b] border-[#31313d] text-[#7a7d8a] opacity-55'
                        : settings.oilWetLook
                        ? 'bg-[#1f6feb] border-[#7ab8ff]/70 text-white shadow-[0_2px_10px_rgba(31,111,235,0.45)]'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <Droplets className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    <span className="whitespace-nowrap">
                      {settings.canvasWetLook
                        ? 'Oil Wet'
                        : settings.oilWetLook
                        ? 'Oil Wet: On'
                        : 'Oil Wet'}
                    </span>
                  </button>
                  {tool === 'fanBrush' && !settings.eraserMode && (!settings.smudgeMode || settings.oilSmudge) && (
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover((v) => (v === 'fan' ? null : 'fan'))}
                      aria-pressed={activeTuningPopover === 'fan'}
                      title="Live Preview Sliders: Fan Bristle Tuning & Barrel Rotation"
                      aria-label="Open Fan Bristle Tuning Controls"
                      className={`${
                        isPhotoshopHost ? 'w-[24px] h-[24px] rounded-md' : 'w-[30px] h-[30px] rounded-md'
                      } flex items-center justify-center shrink-0 cursor-pointer transition-colors border ${
                        activeTuningPopover === 'fan'
                          ? 'bg-[#4584f3] border-[#bfdbfe]/80 text-white'
                          : 'bg-[#1e2736] border-[#60a5fa]/45 text-[#bfdbfe] hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    </button>
                  )}
                  {(tool === 'washBrush' || settings.washMode) && !settings.smudgeMode && !settings.oilSmudge && !settings.eraserMode && (
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover((v) => (v === 'wash' ? null : 'wash'))}
                      aria-pressed={activeTuningPopover === 'wash'}
                      title="Live Preview Sliders: Wash Medium Tuning"
                      aria-label="Open Wash Medium Tuning Controls"
                      className={`${
                        isPhotoshopHost ? 'w-[24px] h-[24px] rounded-md' : 'w-[30px] h-[30px] rounded-md'
                      } flex items-center justify-center shrink-0 cursor-pointer transition-colors border ${
                        activeTuningPopover === 'wash'
                          ? 'bg-[#0284c7] border-[#bae6fd]/80 text-white'
                          : 'bg-[#152532] border-[#38bdf8]/45 text-[#7dd3fc] hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    </button>
                  )}
                  {tool === 'watercolorBrush' && !settings.smudgeMode && !settings.oilSmudge && !settings.eraserMode && (
                    <>
                      <button
                        type="button"
                        onClick={() => setWetPaper((v) => !v)}
                        aria-pressed={wetPaper}
                        title={`Wet Paper: Enable wet-on-wet watercolor blooms & starburst pigment diffusion (${formatShortcutLabel(shortcuts['mode:wetPaper'])})`}
                        className={`${
                          isPhotoshopHost
                            ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                            : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                        } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                          wetPaper
                            ? 'bg-[#0284c7] border-[#7dd3fc]/80 text-white shadow-[0_2px_10px_rgba(2,132,199,0.45)]'
                            : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                        }`}
                      >
                        <Droplets className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                        <span className="whitespace-nowrap">{wetPaper ? 'Wet Paper' : 'Dry Paper'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTuningPopover((v) => (v === 'watercolor' ? null : 'watercolor'))}
                        aria-pressed={activeTuningPopover === 'watercolor'}
                        title="Live Preview Sliders: Watercolor Flow, Granulation & Wet Paper Bloom"
                        aria-label="Open Watercolor Brush Tuning Controls"
                        className={`${
                          isPhotoshopHost ? 'w-[24px] h-[24px] rounded-md' : 'w-[30px] h-[30px] rounded-md'
                        } flex items-center justify-center shrink-0 cursor-pointer transition-colors border ${
                          activeTuningPopover === 'watercolor'
                            ? 'bg-[#0284c7] border-[#bae6fd]/80 text-white'
                            : 'bg-[#152532] border-[#38bdf8]/45 text-[#7dd3fc] hover:text-white'
                        }`}
                      >
                        <SlidersHorizontal className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                      </button>
                    </>
                  )}
                  {(tool === 'oilBrush' || settings.oilWetLook || settings.oilSmudge) && !settings.eraserMode && (
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover((v) => (v === 'oil' ? null : 'oil'))}
                      aria-pressed={activeTuningPopover === 'oil'}
                      title="Live Preview Sliders: Oil Brush & Highlight Tuning"
                      aria-label="Open Oil Brush Tuning Controls"
                      className={`${
                        isPhotoshopHost ? 'w-[24px] h-[24px] rounded-md' : 'w-[30px] h-[30px] rounded-md'
                      } flex items-center justify-center shrink-0 cursor-pointer transition-colors border ${
                        activeTuningPopover === 'oil'
                          ? 'bg-[#1f6feb] border-[#bfdbfe]/80 text-white'
                          : 'bg-[#1a2234] border-[#60a5fa]/45 text-[#93c5fd] hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    </button>
                  )}
                  {(tool === 'lasso' || tool === 'rectMarquee' || tool === 'ellipseMarquee') && (
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover((v) => (v === 'lasso' ? null : 'lasso'))}
                      aria-pressed={activeTuningPopover === 'lasso'}
                      title={`Live Preview Sliders: Lasso & Edge Tuning (${formatShortcutLabel(shortcuts['action:lassoPopover'])})`}
                      aria-label="Open Lasso & Edge Controls"
                      className={`${
                        isPhotoshopHost ? 'w-[24px] h-[24px] rounded-md' : 'w-[30px] h-[30px] rounded-md'
                      } flex items-center justify-center shrink-0 cursor-pointer transition-colors border ${
                        activeTuningPopover === 'lasso'
                          ? 'bg-[#4584f3] border-[#bfdbfe]/80 text-white'
                          : 'bg-[#1e2736] border-[#60a5fa]/45 text-[#bfdbfe] hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    </button>
                  )}
                </div>

                {/* Smudge */}
                <div className="flex items-center gap-1 px-1 py-0.5 rounded-lg bg-[#181511] border border-[#3d301e] shrink-0">
                  <span className="hidden xl:inline text-[9px] font-bold uppercase tracking-[0.06em] text-[#d6aa6e] px-1">
                    Smudge
                  </span>
                  <button
                    type="button"
                    onClick={() => selectTool('smudgeLasso')}
                    title={`Smudge Lasso (${formatShortcutLabel(shortcuts['tool:smudgeLasso'])})`}
                    aria-label="Smudge Lasso"
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                      tool === 'smudgeLasso'
                        ? 'bg-[#c9812e] border-[#fde68a]/65 text-white shadow-[0_2px_10px_rgba(201,129,46,0.45)]'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <Blend className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    <span className="whitespace-nowrap">Lasso</span>
                  </button>
                  {(() => {
                    const anySmudgeActive =
                      !settings.eraserMode &&
                      (settings.smudgeMode || settings.oilSmudge || tool === 'smudgeLasso');
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          if (anySmudgeActive) {
                            setSettings((prev) => ({
                              ...prev,
                              smudgeMode: false,
                              wetSmudge: false,
                              oilSmudge: false,
                              oilMix: false,
                            }));
                            if (tool === 'smudgeLasso') {
                              setTool(lastShapeToolRef.current || 'lasso');
                            }
                          } else {
                            setSettings((prev) => ({
                              ...prev,
                              smudgeMode: true,
                              eraserMode: false,
                              washMode: false,
                              pureNoise: false,
                              hatchingCharcoal: false,
                              mixerLasso: false,
                            }));
                          }
                        }}
                        aria-pressed={anySmudgeActive}
                        title={`Toggle Smudge Blend Mode — click again to turn off all smudge modes (${formatShortcutLabel(shortcuts['mode:smudge'])})`}
                        className={`${
                          isPhotoshopHost
                            ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                            : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                        } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                          anySmudgeActive
                            ? 'bg-[#c9812e] border-[#e6b673]/60 text-white shadow-[0_2px_10px_rgba(201,129,46,0.45)]'
                            : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                        }`}
                      >
                        <span className="whitespace-nowrap">
                          {anySmudgeActive ? 'Smudge: On' : 'Smudge'}
                        </span>
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => {
                      const smudgingNow =
                        !settings.eraserMode && (settings.smudgeMode || settings.oilSmudge || tool === 'smudgeLasso');
                      setSettings((prev) => {
                        if (!prev.wetSmudge || prev.oilSmudge) {
                          return { ...prev, wetSmudge: true, oilSmudge: false, smudgeMode: true, eraserMode: false, washMode: false, pureNoise: false, hatchingCharcoal: false, mixerLasso: false };
                        }
                        if (!smudgingNow) {
                          return { ...prev, oilSmudge: false, smudgeMode: true, eraserMode: false, washMode: false, pureNoise: false, hatchingCharcoal: false, mixerLasso: false };
                        }
                        return { ...prev, wetSmudge: false };
                      });
                    }}
                    aria-pressed={settings.wetSmudge && !settings.oilSmudge}
                    title={`Wet Smudge: Smooth wet-paint diffusion & pigment mixing across all tools (${formatShortcutLabel(shortcuts['mode:wetSmudge'])})`}
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                      settings.wetSmudge && !settings.oilSmudge && !settings.eraserMode && (settings.smudgeMode || tool === 'smudgeLasso')
                        ? 'bg-[#0f766e] border-[#2dd4bf]/75 text-white shadow-[0_2px_10px_rgba(20,184,166,0.45)]'
                        : settings.wetSmudge && !settings.oilSmudge
                        ? 'bg-[#192829] border-[#2dd4bf]/45 text-[#8ff0e0] hover:text-white'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <Waves className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    <span className="whitespace-nowrap">
                      {settings.wetSmudge && !settings.oilSmudge && !settings.eraserMode && (settings.smudgeMode || tool === 'smudgeLasso')
                        ? 'Wet: On'
                        : 'Wet Smudge'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const smudgingNow =
                        !settings.eraserMode && (settings.smudgeMode || settings.oilSmudge || tool === 'smudgeLasso');
                      setSettings((prev) => {
                        if (!prev.oilSmudge || !smudgingNow) {
                          return {
                            ...prev,
                            oilSmudge: true,
                            wetSmudge: false,
                            smudgeMode: true,
                            eraserMode: false,
                            washMode: false,
                            proMode: false,
                            pureNoise: false,
                            hatchingCharcoal: false,
                            mixerLasso: false,
                          };
                        }
                        return { ...prev, oilSmudge: false, smudgeMode: false };
                      });
                    }}
                    aria-pressed={settings.oilSmudge}
                    title={`Oil Smudge: Realistic oil impasto hog-bristle color mixing across Lasso & all Brush tools (${formatShortcutLabel(shortcuts['mode:oilSmudge'])})`}
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                      settings.oilSmudge && !settings.eraserMode
                        ? 'bg-[#b45309] border-[#fbbf24]/80 text-white shadow-[0_2px_10px_rgba(245,158,11,0.45)]'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <Paintbrush className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    <span className="whitespace-nowrap">
                      {settings.oilSmudge && !settings.eraserMode ? 'Oil: On' : 'Oil Smudge'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const smudgingNow =
                        !settings.eraserMode && (settings.smudgeMode || settings.oilSmudge || tool === 'smudgeLasso');
                      setSettings((prev) => {
                        if (!prev.oilMix || !prev.oilSmudge || !smudgingNow) {
                          return {
                            ...prev,
                            oilSmudge: true,
                            oilMix: true,
                            wetSmudge: false,
                            smudgeMode: true,
                            eraserMode: false,
                            washMode: false,
                            proMode: false,
                            pureNoise: false,
                            hatchingCharcoal: false,
                            mixerLasso: false,
                          };
                        }
                        return { ...prev, oilMix: false };
                      });
                    }}
                    aria-pressed={settings.oilSmudge && settings.oilMix}
                    title="Oil Mix: Exact Mix Tray 32-filament brush & spring-steel Palette Knife color mixing on the main canvas"
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                      settings.oilSmudge && settings.oilMix && !settings.eraserMode
                        ? 'bg-[#059669] border-[#6ee7b7]/80 text-white shadow-[0_2px_10px_rgba(16,185,129,0.45)]'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <span className="whitespace-nowrap">
                      {settings.oilSmudge && settings.oilMix && !settings.eraserMode
                        ? settings.oilBristleStyle === 'knife'
                          ? 'Mix Knife: On'
                          : 'Oil Mix: On'
                        : 'Oil Mix'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !settings.mixerLasso;
                      setSettings((prev) => ({
                        ...prev,
                        mixerLasso: next,
                        pureNoise: next ? false : prev.pureNoise,
                        hatchingCharcoal: next ? false : prev.hatchingCharcoal,
                        proMode: next ? false : prev.proMode,
                        washMode: next ? false : prev.washMode,
                        smudgeMode: next ? false : prev.smudgeMode,
                        oilSmudge: next ? false : prev.oilSmudge,
                        eraserMode: next ? false : prev.eraserMode,
                      }));
                      if (next && (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
                        setTool('lasso');
                      }
                      if (next && isPhotoshopHost) setActiveTuningPopover('smudge');
                    }}
                    aria-pressed={settings.mixerLasso}
                    title={`Mix Noise: Blend any colors on your canvas using an organic noise smudge function (${formatShortcutLabel(shortcuts['mode:mixNoise'])})`}
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                      settings.mixerLasso && !settings.pureNoise && !settings.hatchingCharcoal && !settings.proMode && !settings.washMode && !settings.smudgeMode && !settings.oilSmudge && !settings.eraserMode
                        ? 'bg-[#9333ea] border-[#e879f9]/80 text-white shadow-[0_2px_10px_rgba(147,51,234,0.45)]'
                        : settings.mixerLasso
                        ? 'bg-[#271b30] border-[#c084fc]/45 text-[#e9d5ff] hover:text-white'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <Sparkles className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    <span className="whitespace-nowrap">
                      {settings.mixerLasso ? 'Mix Noise: On' : 'Mix Noise'}
                    </span>
                  </button>
                  {(tool === 'smudgeLasso' || settings.mixerLasso || ((settings.smudgeMode || settings.oilSmudge) && !settings.eraserMode)) && (
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover((v) => (v === 'smudge' ? null : 'smudge'))}
                      aria-pressed={activeTuningPopover === 'smudge'}
                      title="Live Preview Sliders: Smudge Physics, Oil Mix & Mix Noise"
                      aria-label="Open Smudge Physics Controls"
                      className={`${
                        isPhotoshopHost ? 'w-[24px] h-[24px] rounded-md' : 'w-[30px] h-[30px] rounded-md'
                      } flex items-center justify-center shrink-0 cursor-pointer transition-colors border ${
                        activeTuningPopover === 'smudge'
                          ? 'bg-[#c9812e] border-[#fde68a]/80 text-white'
                          : 'bg-[#282118] border-[#e6b673]/45 text-[#f3cd92] hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    </button>
                  )}
                </div>

                {/* Helpers */}
                <div className="flex items-center gap-1 px-1 py-0.5 rounded-lg bg-[#14171d] border border-[#2a303d] shrink-0">
                  <span className="hidden xl:inline text-[9px] font-bold uppercase tracking-[0.06em] text-[#8ea4c8] px-1">
                    Helpers
                  </span>
                  {toolItems
                    .filter((i) => ['penTool', 'tapeTool', 'puppetTool', 'eyedropper'].includes(i.id))
                    .map((item) => {
                      const active = tool === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectTool(item.id)}
                          title={`${item.label} (${item.shortcut})`}
                          aria-label={item.label}
                          className={`${compactBarBtnClass} flex items-center font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            active
                              ? item.id === 'puppetTool'
                                ? 'bg-[#0284c7] text-white shadow-[0_2px_10px_rgba(2,132,199,0.45)]'
                                : 'bg-[#4584f3] text-white shadow-[0_2px_10px_rgba(69,132,243,0.45)]'
                              : 'bg-[#23232b] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                          }`}
                        >
                          {item.icon}
                          <span className={isPhotoshopHost ? 'inline' : 'hidden xs:inline sm:inline'}>
                            {item.label}
                          </span>
                        </button>
                      );
                    })}
                  {tapeStrips.length > 0 && (
                    <button
                      type="button"
                      onClick={handleToggleTape}
                      aria-pressed={tapeEnabled}
                      title={`Peel Off / Re-Stick Masking Tape (${formatShortcutLabel(shortcuts['mode:toggleTape'])})`}
                      className={`${
                        isPhotoshopHost
                          ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                          : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                      } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                        tapeEnabled
                          ? 'bg-[#1d4ed8] border-[#60a5fa]/85 text-white shadow-[0_2px_10px_rgba(37,99,235,0.45)]'
                          : 'bg-[#172238] border-[#3b82f6]/45 text-[#93c5fd] hover:text-white'
                      }`}
                    >
                      <span className="whitespace-nowrap">{tapeEnabled ? 'Tape: On' : 'Tape: Off'}</span>
                    </button>
                  )}
                  {!isPsCanvasMinimized && (
                    <button
                      type="button"
                      onClick={() => (transformSession ? cancelTransform() : startTransform())}
                      aria-pressed={Boolean(transformSession)}
                      title={`Transform Layer (Move / Scale / Warp) or Crop Canvas (${formatShortcutLabel(shortcuts['action:transform'])})`}
                      className={`${
                        isPhotoshopHost
                          ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                          : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                      } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                        transformSession
                          ? 'bg-[#4584f3] border-[#8ab4ff]/70 text-white shadow-[0_2px_10px_rgba(69,132,243,0.45)]'
                          : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                      }`}
                    >
                      <Crop className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                      <span className="whitespace-nowrap">Transform</span>
                    </button>
                  )}
                </div>

                {/* Pro */}
                <div className="flex items-center gap-1 px-1 py-0.5 rounded-lg bg-[#1b1512] border border-[#442d22] shrink-0">
                  <span className="hidden xl:inline text-[9px] font-bold uppercase tracking-[0.06em] text-[#f2b594] px-1">
                    Pro
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !settings.proBrush;
                      setSettings((prev) => ({
                        ...prev,
                        proBrush: next,
                        oilPro: next ? false : prev.oilPro,
                        gouachePro: next ? false : prev.gouachePro,
                        proMode: next ? false : prev.proMode,
                        smudgeMode: next ? false : prev.smudgeMode,
                        oilSmudge: next ? false : prev.oilSmudge,
                        eraserMode: next ? false : prev.eraserMode,
                        pureNoise: next ? false : prev.pureNoise,
                        hatchingCharcoal: next ? false : prev.hatchingCharcoal,
                        mixerLasso: next ? false : prev.mixerLasso,
                      }));
                      setActiveTuningPopover(next ? 'proBrush' : null);
                    }}
                    aria-pressed={settings.proBrush}
                    title="Toggle Pro Brush Mode (barrel-rotating Fan, Small Flat chisel & Thin Detail liner)"
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all border ${
                      settings.proBrush
                        ? 'bg-[#0284c7] border-[#7dd3fc]/85 text-[#f0f9ff] shadow-[0_2px_10px_rgba(2,132,199,0.45)]'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <Sparkles className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    <span className="whitespace-nowrap">
                      {settings.proBrush ? 'Pro Brush: On' : 'Pro Brush'}
                    </span>
                  </button>
                  {settings.proBrush && (
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover((v) => (v === 'proBrush' ? null : 'proBrush'))}
                      aria-pressed={activeTuningPopover === 'proBrush'}
                      title="Open Pro Brush Trio & Barrel Rotation Sliders"
                      aria-label="Open Pro Brush Controls"
                      className={`${
                        isPhotoshopHost ? 'w-[24px] h-[24px] rounded-md' : 'w-[30px] h-[30px] rounded-md'
                      } flex items-center justify-center shrink-0 cursor-pointer transition-colors border ${
                        activeTuningPopover === 'proBrush'
                          ? 'bg-[#0284c7] border-[#bae6fd] text-white'
                          : 'bg-[#10202e] border-[#38bdf8]/65 text-[#7dd3fc] hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !settings.oilPro;
                      setSettings((prev) => ({
                        ...prev,
                        oilPro: next,
                        proBrush: next ? false : prev.proBrush,
                        gouachePro: next ? false : prev.gouachePro,
                        proMode: next ? false : prev.proMode,
                        smudgeMode: next ? false : prev.smudgeMode,
                        oilSmudge: next ? false : prev.oilSmudge,
                        eraserMode: next ? false : prev.eraserMode,
                        pureNoise: next ? false : prev.pureNoise,
                        hatchingCharcoal: next ? false : prev.hatchingCharcoal,
                        mixerLasso: next ? false : prev.mixerLasso,
                      }));
                      setActiveTuningPopover(next ? 'oilPro' : null);
                    }}
                    aria-pressed={settings.oilPro}
                    title="Toggle Oil Pro multi-filament brush & wet-on-wet mixer"
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all border ${
                      settings.oilPro
                        ? 'bg-[#b45309] border-[#fbbf24]/85 text-[#fef3c7] shadow-[0_2px_10px_rgba(217,119,6,0.45)]'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <Droplets className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    <span className="whitespace-nowrap">
                      {settings.oilPro ? 'Oil Pro: On' : 'Oil Pro'}
                    </span>
                  </button>
                  {settings.oilPro && (
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover((v) => (v === 'oilPro' ? null : 'oilPro'))}
                      aria-pressed={activeTuningPopover === 'oilPro'}
                      title="Open Oil Pro Brushes & Wet-Mix Sliders"
                      aria-label="Open Oil Pro Controls"
                      className={`${
                        isPhotoshopHost ? 'w-[24px] h-[24px] rounded-md' : 'w-[30px] h-[30px] rounded-md'
                      } flex items-center justify-center shrink-0 cursor-pointer transition-colors border ${
                        activeTuningPopover === 'oilPro'
                          ? 'bg-[#b45309] border-[#fde68a] text-white'
                          : 'bg-[#2b1e10] border-[#d97706]/65 text-[#fbbf24] hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !settings.gouachePro;
                      setSettings((prev) => ({
                        ...prev,
                        gouachePro: next,
                        proBrush: next ? false : prev.proBrush,
                        oilPro: next ? false : prev.oilPro,
                        smudgeMode: next ? false : prev.smudgeMode,
                        oilSmudge: next ? false : prev.oilSmudge,
                        eraserMode: next ? false : prev.eraserMode,
                      }));
                      setActiveTuningPopover(next ? 'gouachePro' : null);
                    }}
                    aria-pressed={settings.gouachePro}
                    title="Toggle Gouache Paint Pro Mode (still-life matte gouache & underlayer reactivation)"
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-all border ${
                      settings.gouachePro
                        ? 'bg-[#b85d3b] border-[#f2b594]/80 text-[#fff5ee] shadow-[0_2px_10px_rgba(184,93,59,0.45)]'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <Paintbrush className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    <span className="whitespace-nowrap">
                      {settings.gouachePro ? 'Gouache Pro: On' : 'Gouache Pro'}
                    </span>
                  </button>
                  {settings.gouachePro && (
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover((v) => (v === 'gouachePro' ? null : 'gouachePro'))}
                      aria-pressed={activeTuningPopover === 'gouachePro'}
                      title="Open Gouache Paint Pro Brushes & Flow Sliders"
                      aria-label="Open Gouache Paint Pro Controls"
                      className={`${
                        isPhotoshopHost ? 'w-[24px] h-[24px] rounded-md' : 'w-[30px] h-[30px] rounded-md'
                      } flex items-center justify-center shrink-0 cursor-pointer transition-colors border ${
                        activeTuningPopover === 'gouachePro'
                          ? 'bg-[#b85d3b] border-[#fde6cf] text-white'
                          : 'bg-[#2b1b15] border-[#b85d3b]/60 text-[#f2b594] hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !settings.proMode;
                      setSettings((prev) => ({
                        ...prev,
                        proMode: next,
                        oilPro: next ? false : prev.oilPro,
                        smudgeMode: next ? false : prev.smudgeMode,
                        oilSmudge: next ? false : prev.oilSmudge,
                        eraserMode: next ? false : prev.eraserMode,
                        washMode: next ? false : prev.washMode,
                        pureNoise: next ? false : prev.pureNoise,
                        hatchingCharcoal: next ? false : prev.hatchingCharcoal,
                        mixerLasso: next ? false : prev.mixerLasso,
                      }));
                      if (next && (tool === 'smudgeLasso' || tool === 'brushTool' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
                        setTool('lasso');
                      }
                    }}
                    aria-pressed={settings.proMode}
                    title={`Pro Mode: Paint each lasso as ONE unified flat-brush sweep with comb-rake ends (${formatShortcutLabel(shortcuts['mode:pro'])})`}
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                      settings.proMode && !settings.eraserMode && !settings.smudgeMode && !settings.oilSmudge && tool !== 'smudgeLasso'
                        ? 'bg-[#d97706] border-[#fbbf24]/80 text-white shadow-[0_2px_10px_rgba(217,119,6,0.45)]'
                        : settings.proMode
                        ? 'bg-[#2a2216] border-[#f59e0b]/45 text-[#fcd34d] hover:text-white'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <Feather className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    <span className="whitespace-nowrap">
                      {settings.proMode && !settings.eraserMode && !settings.smudgeMode && !settings.oilSmudge && tool !== 'smudgeLasso'
                        ? 'Pro: On'
                        : 'Pro Mode'}
                    </span>
                  </button>
                </div>

                {/* FX */}
                <div className="flex items-center gap-1 px-1 py-0.5 rounded-lg bg-[#141a1a] border border-[#243937] shrink-0">
                  <span className="hidden xl:inline text-[9px] font-bold uppercase tracking-[0.06em] text-[#5eead4] px-1">
                    FX
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !settings.pureNoise;
                      setSettings((prev) => ({
                        ...prev,
                        pureNoise: next,
                        hatchingCharcoal: next ? false : prev.hatchingCharcoal,
                        mixerLasso: next ? false : prev.mixerLasso,
                        proMode: next ? false : prev.proMode,
                        washMode: next ? false : prev.washMode,
                        smudgeMode: next ? false : prev.smudgeMode,
                        oilSmudge: next ? false : prev.oilSmudge,
                        eraserMode: next ? false : prev.eraserMode,
                      }));
                      if (next && (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
                        setTool('lasso');
                      }
                      if (next && isPhotoshopHost) setActiveTuningPopover('lasso');
                    }}
                    aria-pressed={settings.pureNoise}
                    title={`Pure Noise: Stipple, Charcoal, Mist, Diagonal & Spatter noise presets (${formatShortcutLabel(shortcuts['mode:pureNoise'])})`}
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                      settings.pureNoise && !settings.proMode && !settings.washMode && !settings.smudgeMode && !settings.oilSmudge
                        ? 'bg-[#0d9488] border-[#5eead4]/75 text-white shadow-[0_2px_10px_rgba(13,148,136,0.45)]'
                        : settings.pureNoise
                        ? 'bg-[#132928] border-[#2dd4bf]/45 text-[#5eead4] hover:text-white'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <Grip className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    <span className="whitespace-nowrap">
                      {settings.pureNoise
                        ? 'Noise: On'
                        : isPhotoshopHost
                        ? 'Noise'
                        : 'Pure Noise'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !settings.hatchingCharcoal;
                      setSettings((prev) => ({
                        ...prev,
                        hatchingCharcoal: next,
                        pureNoise: next ? false : prev.pureNoise,
                        mixerLasso: next ? false : prev.mixerLasso,
                        proMode: next ? false : prev.proMode,
                        washMode: next ? false : prev.washMode,
                        smudgeMode: next ? false : prev.smudgeMode,
                        oilSmudge: next ? false : prev.oilSmudge,
                        eraserMode: next ? false : prev.eraserMode,
                      }));
                      if (next && (tool === 'smudgeLasso' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eyedropper')) {
                        setTool('lasso');
                      }
                      if (next && isPhotoshopHost) setActiveTuningPopover('lasso');
                    }}
                    aria-pressed={settings.hatchingCharcoal}
                    title={`Hatching Charcoal: Directional charcoal hatch lines aligned with lasso or brush direction (${formatShortcutLabel(shortcuts['mode:hatchCharcoal'])})`}
                    className={`${
                      isPhotoshopHost
                        ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                        : 'h-[30px] px-2 rounded-md text-[10.5px] gap-1'
                    } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                      settings.hatchingCharcoal && !settings.pureNoise && !settings.proMode && !settings.washMode && !settings.smudgeMode && !settings.oilSmudge
                        ? 'bg-[#b45309] border-[#fcd34d]/75 text-white shadow-[0_2px_10px_rgba(180,83,9,0.45)]'
                        : settings.hatchingCharcoal
                        ? 'bg-[#282016] border-[#f59e0b]/45 text-[#fcd34d] hover:text-white'
                        : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                    }`}
                  >
                    <Hash className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    <span className="whitespace-nowrap">
                      {settings.hatchingCharcoal
                        ? 'Hatch: On'
                        : isPhotoshopHost
                        ? 'Hatch'
                        : 'Hatch Charcoal'}
                    </span>
                  </button>
                  {(settings.pureNoise || settings.hatchingCharcoal) && (
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover((v) => (v === 'lasso' ? null : 'lasso'))}
                      aria-pressed={activeTuningPopover === 'lasso'}
                      title="Live Preview Sliders: Pure Noise, Hatch Charcoal & Edge Tuning"
                      aria-label="Open FX Tuning Controls"
                      className={`${
                        isPhotoshopHost ? 'w-[24px] h-[24px] rounded-md' : 'w-[30px] h-[30px] rounded-md'
                      } flex items-center justify-center shrink-0 cursor-pointer transition-colors border ${
                        activeTuningPopover === 'lasso'
                          ? 'bg-[#0d9488] border-[#5eead4]/80 text-white'
                          : 'bg-[#152928] border-[#2dd4bf]/45 text-[#5eead4] hover:text-white'
                      }`}
                    >
                      <SlidersHorizontal className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                    </button>
                  )}
                </div>

                {/* Eraser */}
                <button
                  type="button"
                  onClick={() => {
                    const next = !settings.eraserMode;
                    setSettings((prev) => ({
                      ...prev,
                      eraserMode: next,
                      smudgeMode: next ? false : prev.smudgeMode,
                      oilSmudge: next ? false : prev.oilSmudge,
                      washMode: next ? false : prev.washMode,
                    }));
                    if (next && tool === 'smudgeLasso') setTool('lasso');
                  }}
                  aria-pressed={settings.eraserMode}
                  title={`Toggle Global Eraser Mode across Lasso, Rect, Ellipse & Brush (${formatShortcutLabel(shortcuts['mode:eraser'])})`}
                  className={`${
                    isPhotoshopHost
                      ? 'h-[24px] px-1.5 rounded-md text-[10px] gap-1'
                      : 'h-[30px] px-2.5 rounded-md text-[10.5px] gap-1'
                  } flex items-center font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
                    settings.eraserMode
                      ? 'bg-[#d94848] border-[#ff8080]/70 text-white shadow-[0_2px_10px_rgba(217,72,72,0.45)]'
                      : 'bg-[#23232b] border-[#31313d] text-[#b8bac4] hover:text-white hover:bg-[#2c2c36]'
                  }`}
                >
                  <Eraser className={isPhotoshopHost ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
                  <span className="whitespace-nowrap">
                    {settings.eraserMode ? 'Erase: On' : 'Eraser'}
                  </span>
                </button>
              </div>

              {selection && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={isRendering}
                    onClick={() => void applySelection(selection)}
                    className={`${
                      isPhotoshopHost ? 'h-[24px] px-2 rounded-md text-[10px]' : 'h-[34px] px-3 rounded-lg text-[11px]'
                    } disabled:opacity-50 text-white font-semibold whitespace-nowrap cursor-pointer ${
                      settings.eraserMode && selection.mode !== 'smudge'
                        ? 'bg-[#d94848] hover:bg-[#e55a5a]'
                        : selection.mode === 'smudge' || settings.smudgeMode || settings.oilSmudge
                        ? 'bg-[#c9812e] hover:bg-[#dc933d]'
                        : settings.mixerLasso && !settings.proMode
                        ? 'bg-[#9333ea] hover:bg-[#a855f7]'
                        : settings.washMode && !settings.proMode
                        ? 'bg-[#0284c7] hover:bg-[#0ea5e9]'
                        : 'bg-[#4584f3] hover:bg-[#5b96f8]'
                    }`}
                  >
                    {isRendering
                      ? settings.eraserMode && selection.mode !== 'smudge'
                        ? 'Erasing...'
                        : selection.mode === 'smudge' || settings.smudgeMode || settings.oilSmudge
                        ? settings.oilSmudge
                          ? 'Oil Smudging...'
                          : 'Smudging...'
                        : settings.mixerLasso && !settings.proMode
                        ? 'Mixing Noise...'
                        : 'Painting...'
                      : settings.eraserMode && selection.mode !== 'smudge'
                      ? 'Erase Selection'
                      : selection.mode === 'smudge' || settings.smudgeMode || settings.oilSmudge
                      ? settings.oilSmudge
                        ? 'Oil Smudge'
                        : 'Smudge Selection'
                      : settings.washMode && !settings.proMode
                      ? 'Wash Selection'
                      : settings.pureNoise && !settings.proMode
                      ? 'Noise Fill'
                      : settings.hatchingCharcoal && !settings.proMode
                      ? 'Hatch Fill'
                      : settings.mixerLasso && !settings.proMode
                      ? 'Mix Noise'
                      : 'Fill Selection'}
                  </button>
                  {!isPhotoshopHost && animationMode && (
                    <button
                      type="button"
                      onClick={() => handleConvertSelectionToShape(selection, true, true)}
                      title="Convert Lasso / Selection into editable Liquid Shape with control points"
                      className="h-[34px] px-2.5 rounded-lg bg-[#0d9488] hover:bg-[#14b8a6] text-white inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                    >
                      <Droplets className="w-3 h-3" />
                      <span>Make Liquid</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleLiftSelectionToTransform(selection)}
                    title="Lift selected artwork to Move / Rotate / Stamp"
                    className={`${
                      isPhotoshopHost ? 'h-[24px] px-1.5 rounded-md text-[10px]' : 'h-[34px] px-2.5 rounded-lg text-[11px]'
                    } bg-[#2a2a33] hover:bg-[#353540] text-[#d4d6de] hover:text-white inline-flex items-center gap-1 font-medium whitespace-nowrap cursor-pointer`}
                  >
                    <Move className="w-3 h-3" />
                    <span>Move</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyShape}
                    title="Copy selected shape for Paste in Place (Ctrl+C)"
                    className={`${
                      isPhotoshopHost ? 'h-[24px] px-1.5 rounded-md text-[10px]' : 'h-[34px] px-2.5 rounded-lg text-[11px]'
                    } bg-[#2a2a33] hover:bg-[#353540] text-[#d4d6de] hover:text-white inline-flex items-center gap-1 font-medium whitespace-nowrap cursor-pointer`}
                  >
                    <ClipboardCopy className="w-3 h-3" />
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelection(null)}
                    className={`${
                      isPhotoshopHost ? 'h-[24px] px-2 rounded-md text-[10px]' : 'h-[34px] px-2.5 rounded-lg text-[11px]'
                    } bg-[#2a2a33] hover:bg-[#353540] text-[#d4d6de] font-medium whitespace-nowrap cursor-pointer`}
                  >
                    Clear
                  </button>
                </div>
              )}

              {!selection && isRendering && (
                <span className="text-[11px] font-medium text-[#8fb8ff] px-2 shrink-0">
                  {settings.eraserMode
                    ? 'Erasing...'
                    : tool === 'smudgeLasso' || settings.smudgeMode || settings.oilSmudge
                    ? settings.oilSmudge
                      ? 'Oil Smudging...'
                      : 'Smudging...'
                    : settings.mixerLasso
                    ? 'Mixing Noise...'
                    : 'Painting...'}
                </span>
              )}
            </div>
            )}
            {!(isPhotoshopHost && psToolsCollapsed) && (
              <ActiveToolLiveBar
                tool={tool}
                settings={settings}
                updateSetting={updateSetting}
                wetPaper={wetPaper}
                onToggleWetPaper={() => setWetPaper((v) => !v)}
                activeTuningPopover={activeTuningPopover}
                onToggleTuningPopover={(id) =>
                  setActiveTuningPopover((prev) => (prev === id ? null : id))
                }
                tapeWidth={tapeWidth}
                onChangeTapeWidth={setTapeWidth}
                tapeMode={tapeMode}
                onChangeTapeMode={setTapeMode}
                tapeSubAction={tapeSubAction}
                onChangeTapeSubAction={setTapeSubAction}
                tapeStripsCount={tapeStrips.length}
                tapeEnabled={tapeEnabled}
                onToggleTapeEnabled={() => setTapeEnabled((v) => !v)}
                onClearTape={handleClearTape}
                penAnchorCount={penPath.anchors.length}
                onStrokePenPath={() => handleStrokePenPath()}
                onClearPenPath={handleClearPenPath}
                puppetActive={Boolean(puppetSession)}
                puppetEnvelopeMode={puppetEnvelopeMode}
                onTogglePuppetEnvelope={() => setPuppetEnvelopeMode((v) => !v)}
                puppetRefGhost={puppetRefGhost}
                onTogglePuppetRefGhost={() => setPuppetRefGhost((v) => !v)}
                compact={isPhotoshopHost}
              />
            )}
          </>
        )}
      </header>
      )}

      {/* FIXED HORIZONTAL COLOR BAR: Shown inline above canvas on Tablet/Desktop/PS; phones render a compact draggable floating card inside <main> */}
      {!isPhoneUi && colorDockVisible && (
        <div
          style={{
            paddingLeft: 'env(safe-area-inset-left, 0px)',
            paddingRight: 'env(safe-area-inset-right, 0px)',
          }}
          className="shrink-0 z-30"
        >
          <PigmentColorDock
            color={fgColor}
            onChange={applySolidFgColor}
            dry={settings.dry}
            onChangeDry={(v) => updateSetting('dry', v)}
            bristleColorVar={settings.oilBristleColorVar}
            strokeColorVar={settings.oilStrokeColorVar}
            onChangeBristleColorVar={(v) => updateSetting('oilBristleColorVar', v)}
            onChangeStrokeColorVar={(v) => updateSetting('oilStrokeColorVar', v)}
            dirtyMode={dirtyMode}
            onToggleDirtyMode={() => handleSetDirtyMode(!dirtyMode)}
            dirtyColors={dirtyBrushColors}
            colorToolsActive={
              tool === 'lasso' ||
              tool === 'rectMarquee' ||
              tool === 'ellipseMarquee' ||
              tool === 'smudgeLasso' ||
              tool === 'brushTool' ||
              tool === 'oilBrush' ||
              tool === 'fanBrush' ||
              tool === 'washBrush' ||
              tool === 'watercolorBrush' ||
              tool === 'penTool'
            }
            oilBrushActive={tool === 'oilBrush' || (settings.oilSmudge && !settings.eraserMode)}
            compact={isPhotoshopHost}
            grayscalePreview={grayscalePreview}
            onToggleGrayscalePreview={() => setGrayscalePreview((v) => !v)}
          />
        </div>
      )}

      {/* MAIN WORKSPACE ROW: Dedicated Moho-inspired Left Tools + Right Layers/Inspector in Animation Mode */}
      <div
        className={
          isPsCanvasMinimized && isPhonePortrait
            ? 'flex-none h-0 overflow-hidden'
            : 'flex-1 min-h-0 flex flex-row overflow-hidden'
        }
      >
        {/* Dedicated Left Animation & Rigging Tools Rail on Tablet/Desktop */}
        {!isPhotoshopHost && animationMode && isTabletDesktop && (
          <aside
            aria-label="Animation Rigging and Paint Tools"
            className="w-[60px] shrink-0 bg-[#15151a] border-r border-[#292933] py-2 px-1 flex flex-col items-center gap-1 overflow-y-auto studio-scroll z-10"
          >
            <span className="text-[8.5px] font-semibold uppercase tracking-wider text-[#7dd3fc] mb-0.5">
              Rig
            </span>
            {rigToolItems.map((rt) => {
              const active = tool === rt.id;
              return (
                <button
                  key={rt.id}
                  type="button"
                  onClick={() => selectTool(rt.id)}
                  title={rt.label}
                  className={`w-[50px] py-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                    active
                      ? rt.group === 'bone'
                        ? 'bg-[#0284c7] text-white shadow-sm'
                        : 'bg-[#d97706] text-white shadow-sm'
                      : 'text-[#b4b7c4] hover:text-white hover:bg-[#22232d]'
                  }`}
                >
                  {rt.icon}
                  <span className="text-[8.5px] font-medium leading-none truncate max-w-full px-0.5">
                    {rt.label}
                  </span>
                </button>
              );
            })}

            <div className="w-8 h-px bg-[#292a36] my-1 shrink-0" />
            <span className="text-[8.5px] font-semibold uppercase tracking-wider text-[#989aa6] mb-0.5">
              Paint
            </span>
            {toolItems.map((item) => {
              const active = tool === item.id;
              return (
                <button
                  key={`rail-${item.id}`}
                  type="button"
                  onClick={() => selectTool(item.id)}
                  title={`${item.label} (${item.shortcut})`}
                  className={`w-[50px] py-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                    active
                      ? item.id === 'puppetTool'
                        ? 'bg-[#0284c7] text-white'
                        : 'bg-[#4584f3] text-white'
                      : 'text-[#9fa2b0] hover:text-white hover:bg-[#22232d]'
                  }`}
                >
                  {item.icon}
                  <span className="text-[8.5px] font-medium leading-none truncate max-w-full px-0.5">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </aside>
        )}

        {isTabletDesktop && !animationMode && swapSides && desktopSettingsPanel}
        {isPhoneLandscape && swapSides && phoneLandscapeSidePanel}

        <main
          style={
            isPhoneUi
              ? undefined
              : {
                  paddingLeft: isPhonePortrait
                    ? 'env(safe-area-inset-left, 0px)'
                    : isPhoneLandscape && !swapSides
                    ? 'env(safe-area-inset-left, 0px)'
                    : undefined,
                  paddingRight: isPhonePortrait
                    ? 'env(safe-area-inset-right, 0px)'
                    : isPhoneLandscape && swapSides
                    ? 'env(safe-area-inset-right, 0px)'
                    : undefined,
                  paddingBottom: isPhoneLandscape ? 'env(safe-area-inset-bottom, 0px)' : undefined,
                }
          }
          className={
            isPsCanvasMinimized
              ? 'h-0 w-0 min-h-0 min-w-0 overflow-hidden opacity-0 pointer-events-none flex-none'
              : 'relative flex-1 min-w-0 min-h-0 flex'
          }
        >
          <div
            style={
              isPhoneUi && !phoneCanvasFocus && topChromeInset > 0
                ? { paddingTop: `${topChromeInset}px` }
                : undefined
            }
            className="relative flex-1 min-w-0 min-h-0 flex bg-[#101014]"
          >
          <PaintCanvas
            ref={canvasRef}
            docW={docSize.w}
            docH={docSize.h}
            tool={tool}
            settings={settings}
            fgColor={fgColor}
            grayscalePreview={grayscalePreview}
            dirtyMode={dirtyMode}
            dirtyColors={
              tool === 'oilBrush' ||
              tool === 'brushTool' ||
              tool === 'fanBrush' ||
              tool === 'watercolorBrush' ||
              tool === 'lasso' ||
              tool === 'rectMarquee' ||
              tool === 'ellipseMarquee' ||
              (tool === 'penTool' &&
                (penBrushTarget === 'oilBrush' ||
                  penBrushTarget === 'brushTool' ||
                  penBrushTarget === 'fanBrush' ||
                  penBrushTarget === 'watercolorBrush' ||
                  penBrushTarget === 'auto'))
                ? dirtyBrushColors
                : null
            }
            layers={layers}
            activeLayerId={activeLayerId}
            paperVisible={paperVisible}
            canvasTextureScale={canvasTextureScale}
            canvasTextureEnabled={canvasTextureEnabled}
            wetPaper={wetPaper}
            paperUnderpaint={paperUnderpaint}
            paperUnderpaintColor={paperUnderpaintColor}
            paintVersion={layerThumbVersion}
            isRendering={isRendering}
            selection={selection}
            penPath={penPath}
            penSelectedIdx={penSelectedIdx}
            onChangePenPath={(next, nextSel) => {
              setPenPath(next);
              setPenSelectedIdx(nextSel);
            }}
            onSelectPenAnchor={setPenSelectedIdx}
            tapeStrips={tapeStrips}
            tapeEnabled={tapeEnabled}
            tapeMode={tapeMode}
            tapeWidth={tapeWidth}
            tapeSubAction={tapeSubAction}
            onAddTapeStrip={handleAddTapeStrip}
            onRemoveTapeStrip={handleRemoveTapeStrip}
            onTapeMaskChange={(mask) => {
              tapeMaskRef.current = mask;
            }}
            layerCanvasesRef={layerCanvasesRef}
            transformSession={transformSession}
            onUpdateTransform={(updater) =>
              setTransformSession((prev) => (prev ? updater(prev) : null))
            }
            onPickTransformShape={handlePickTransformShape}
            puppetShapes={puppetShapes}
            puppetSession={puppetSession}
            puppetRefGhost={puppetRefGhost}
            puppetEnvelopeMode={puppetEnvelopeMode}
            onSelectPuppetShape={(shapeId) => selectPuppetShape(shapeId)}
            onPickPuppetAtPoint={handlePickPuppetAtPoint}
            onUpdatePuppet={(updater) =>
              setPuppetSession((prev) => {
                if (!prev) return null;
                const next = updater(prev);
                puppetSessionRef.current = next;
                return next;
              })
            }
            onClearPuppetSession={cancelPuppetSession}
            onSelectionComplete={handleSelectionComplete}
            onBrushStrokeComplete={handleBrushStrokeComplete}
            onPickColor={(rgb, done, dirtyColors) => {
              if (dirtyModeRef.current && dirtyColors && dirtyColors.length >= 6) {
                setFgColor(rgb);
                setDirtyBrushColors(dirtyColors);
              } else {
                applySolidFgColor(rgb);
              }
              if (done && tool === 'eyedropper' && altPrevToolRef.current) {
                setTool(altPrevToolRef.current);
                altPrevToolRef.current = null;
              }
            }}
            onPointerTelemetry={handlePointerTelemetry}
            onZoomChange={setZoomPct}
            onionSkins={animationMode && !isPhotoshopHost ? onionSkins : undefined}
            onionSkinVersion={onionSkinVersion}
            isPlayingAnimation={animationMode && animIsPlaying && !isPhotoshopHost}
            onStopPlaybackRequest={() => stopAnimationPlayback()}
            rigState={animationMode && !isPhotoshopHost ? rigState : null}
            rigFrameIndex={activeAnimFrameIdx}
            rigPoseOverride={animationMode && !isPhotoshopHost ? rigPoseOverride : null}
            rigRenderVersion={rigRenderVersion}
            selectedBoneId={selectedBoneId}
            selectedVectorShapeId={selectedVectorShapeId}
            selectedVectorAnchorIdx={selectedVectorAnchorIdx}
            vectorDraftKind={vectorDraftKind}
            smartRecordSession={smartRecordSession}
            showRigOverlay={animationMode && !isPhotoshopHost && showRigOverlay}
            onSelectBone={setSelectedBoneId}
            onAddBone={handleAddBone}
            onUpdateBonePoseLive={handleUpdateBonePoseLive}
            onReparentBone={handleReparentBone}
            onBindAtPoint={handleBindAtPoint}
            onSelectVectorShape={(shapeId, anchorIdx) => {
              setSelectedVectorShapeId(shapeId);
              if (anchorIdx !== undefined) setSelectedVectorAnchorIdx(anchorIdx);
            }}
            onCreateVectorShape={handleCreateVectorShape}
            onUpdateVectorAnchors={handleUpdateVectorAnchors}
            onUpdateFloorLine={handleUpdateFloorLine}
            onPuppetDragEnd={handlePuppetDragEnd}
            animTrackOverlays={animationMode && !isPhotoshopHost ? animTrackOverlays : undefined}
            animTrackVersion={animTrackVersion}
            liveResizeActive={liveResizeActive}
            liveResizeMode={resizeMode}
            onLiveResizeModeChange={setResizeMode}
            onCommitLiveResize={(w, h, mode, anchor) => handleResizeCanvas(w, h, mode, anchor)}
            onOpenResizeModal={openResizeCanvas}
            onCloseLiveResize={() => setLiveResizeActive(false)}
          />
          </div>

          {/* Compact ArtRage-inspired Floating Phone HUD: Full-screen canvas, visible Lasso/Brush & Hue/Sat wheel, all else in dropdowns */}
          {isPhoneUi && (
            <PhoneStudioHud
              isLandscape={viewportIsLandscape}
              hudHidden={phoneCanvasFocus}
              onToggleHudHidden={togglePhoneCanvasFocus}
              tool={tool}
              selectTool={selectTool}
              toolItems={toolItems}
              rigToolItems={rigToolItems}
              sideTabs={sideTabs}
              renderTabBody={renderTabBody}
              settings={settings}
              updateSetting={updateSetting}
              setSettings={setSettings}
              onResetSettings={handleResetSettings}
              lastAutoDeg={lastAutoDeg}
              fgColor={fgColor}
              onChangeColor={applySolidFgColor}
              dirtyMode={dirtyMode}
              onToggleDirtyMode={() => handleSetDirtyMode(!dirtyMode)}
              dirtyColors={dirtyBrushColors}
              grayscalePreview={grayscalePreview}
              onToggleGrayscalePreview={() => setGrayscalePreview((v) => !v)}
              eyedropperActive={tool === 'eyedropper'}
              onToggleEyedropper={() => {
                if (tool === 'eyedropper') {
                  setTool(altPrevToolRef.current ?? 'brushTool');
                  altPrevToolRef.current = null;
                } else {
                  altPrevToolRef.current = tool;
                  setTool('eyedropper');
                }
              }}
              historyCounts={historyCounts}
              onUndo={handleUndo}
              onRedo={handleRedo}
              zoomPct={zoomPct}
              onFitToScreen={() => canvasRef.current?.fitToScreen()}
              layersCount={layers.length}
              layersDockVisible={layersDockVisible}
              onToggleLayersDock={() => setLayersDockVisible((v) => !v)}
              onToggleCanvasWet={() => {
                const next = !settings.canvasWetLook;
                updateSetting('canvasWetLook', next);
                setActiveTuningPopover(next ? 'canvasWet' : null);
              }}
              mixTrayVisible={mixTrayVisible}
              onToggleMixTray={() => setMixTrayVisible((v) => !v)}
              animationMode={animationMode}
              onToggleAnimationMode={handleToggleAnimationMode}
              onOpenLibrary={handleOpenLibrary}
              onSaveToLibrary={() => void saveCurrentDocToLibrary({ force: true })}
              savingState={librarySavingState}
              onOpenNewCanvas={() => setNewCanvasOpen(true)}
              onOpenResizeCanvas={toggleLiveResize}
              liveResizeActive={liveResizeActive}
              onClearCanvas={handleClearCanvas}
              onExportPng={handleExportPng}
              onOpenShortcuts={() => setShortcutsOpen(true)}
              showInstallBtn={!isInstalled && isInstallable}
              onInstallApp={() => void install()}
              showIosGuideBtn={!isInstalled && !isInstallable && isIOS}
              onOpenIosGuide={() => setShowIOSGuide(true)}
              tapeStripsCount={tapeStrips.length}
              tapeEnabled={tapeEnabled}
              onToggleTape={handleToggleTape}
              transformActive={Boolean(transformSession)}
              onToggleTransform={() => (transformSession ? cancelTransform() : startTransform())}
              hasSelection={Boolean(selection)}
              selectionIsSmudge={selection?.mode === 'smudge'}
              isRendering={isRendering}
              onApplySelection={() => {
                if (selection) void applySelection(selection);
              }}
              onConvertSelectionToLiquid={() => {
                if (selection) handleConvertSelectionToShape(selection, true, true);
              }}
              onLiftSelectionToTransform={() => {
                if (selection) handleLiftSelectionToTransform(selection);
              }}
              onCopySelection={handleCopyShape}
              onClearSelection={() => setSelection(null)}
              isOnline={isOnline}
              onTopChromeInsetChange={setTopChromeInset}
            />
          )}

          {/* Procreate-inspired Vertical Brush Size + Quick Pick + Opacity Bar on Left Edge */}
          <VerticalBrushBar
            compactPhone={isPhoneUi}
            compactLandscape={isPhoneUi && isPhoneLandscape}
            visible={
              !transformSession &&
              (tool === 'brushTool' ||
                tool === 'oilBrush' ||
                tool === 'fanBrush' ||
                tool === 'washBrush' ||
                tool === 'watercolorBrush' ||
                tool === 'penTool' ||
                tool === 'eraser' ||
                (tool === 'eyedropper' &&
                  (altPrevToolRef.current === 'brushTool' ||
                    altPrevToolRef.current === 'oilBrush' ||
                    altPrevToolRef.current === 'fanBrush' ||
                    altPrevToolRef.current === 'washBrush' ||
                    altPrevToolRef.current === 'watercolorBrush' ||
                    altPrevToolRef.current === 'penTool')))
            }
            brushSize={settings.brush}
            opacity={settings.opacity}
            eyedropperActive={tool === 'eyedropper'}
            onChangeBrushSize={(v) => updateSetting('brush', v)}
            onChangeOpacity={(v) => updateSetting('opacity', v)}
            onToggleEyedropper={() => {
              if (tool === 'eyedropper') {
                setTool(altPrevToolRef.current ?? 'brushTool');
                altPrevToolRef.current = null;
              } else {
                altPrevToolRef.current = tool;
                setTool('eyedropper');
              }
            }}
          />

          <FloatingLayersDock
            layers={layers}
            activeLayerId={activeLayerId}
            paperVisible={paperVisible}
            canvasTextureEnabled={canvasTextureEnabled}
            canvasTextureScale={canvasTextureScale}
            wetPaper={wetPaper}
            paperUnderpaint={paperUnderpaint}
            paperUnderpaintColor={paperUnderpaintColor}
            activeColorHex={rgbToHex(fgColor)}
            layerCanvasesRef={layerCanvasesRef}
            thumbVersion={layerThumbVersion}
            docW={docSize.w}
            docH={docSize.h}
            visible={layersDockVisible && !(animationMode && !isPhotoshopHost && isTabletDesktop)}
            defaultTopOffset={isPhoneUi ? 54 : 12}
            anchorBottom={isPhoneUi}
            compactLandscape={isPhoneUi && isPhoneLandscape}
            onHideDock={() => setLayersDockVisible(false)}
            onSelectLayer={(id) => {
              if (id !== activeLayerId) setTransformSession(null);
              if (puppetSessionRef.current && id !== puppetSessionRef.current.layerId) {
                if (puppetSessionRef.current.dirty) {
                  commitPuppetSession(puppetSessionRef.current);
                } else {
                  setPuppetSession(null);
                }
              }
              activeLayerIdRef.current = id;
              setActiveLayerId(id);
            }}
            onAddLayer={handleAddLayer}
            onDeleteLayer={handleDeleteLayer}
            onToggleVisible={(id) =>
              setLayers((prev) => {
                const next = prev.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l));
                layersRef.current = next;
                return next;
              })
            }
            onToggleClipped={(id) =>
              setLayers((prev) => {
                const next = prev.map((l, idx) => (l.id === id && idx > 0 ? { ...l, clipped: !l.clipped } : l));
                layersRef.current = next;
                return next;
              })
            }
            onToggleLockAlpha={(id) =>
              setLayers((prev) => {
                const next = prev.map((l) => (l.id === id ? { ...l, lockedAlpha: !l.lockedAlpha } : l));
                layersRef.current = next;
                return next;
              })
            }
            onChangeOpacity={(id, opacity) =>
              setLayers((prev) => {
                const next = prev.map((l) => (l.id === id ? { ...l, opacity } : l));
                layersRef.current = next;
                return next;
              })
            }
            onMoveLayer={handleMoveLayer}
            onMergeDown={handleMergeDown}
            onTogglePaper={() => setPaperVisible((v) => !v)}
            onToggleCanvasTexture={() => setCanvasTextureEnabled((v) => !v)}
            onChangeCanvasTextureScale={(s) => setCanvasTextureScale(clamp(Math.round(s), 40, 300))}
            onToggleWetPaper={() => setWetPaper((v) => !v)}
            onChangePaperUnderpaint={(v) => setPaperUnderpaint(clamp(Math.round(v), 0, 100))}
            onChangePaperUnderpaintColor={(hex) => setPaperUnderpaintColor(hex)}
          />

          <PaintMixTrayModal
            visible={mixTrayVisible}
            simRef={mixTraySimRef}
            fgColor={fgColor}
            dirtyMode={dirtyMode}
            onToggleDirtyMode={handleSetDirtyMode}
            dirtyColors={dirtyBrushColors}
            oilDynamics={{
              dry: settings.dry,
              edge: settings.edge,
              pressureSize: settings.pressureSize,
              pressureOpacity: settings.pressureOpacity,
              pressureDry: settings.pressureDry,
              pressureSizeCurve: settings.pressureSizeCurve,
            }}
            isPhoneUi={isPhoneUi}
            isPhotoshopHost={isPhotoshopHost}
            onClose={() => setMixTrayVisible(false)}
            onPickColor={(rgb, dirtyColors) => {
              setFgColor(rgb);
              const nextDirty = dirtyColors ?? null;
              setDirtyBrushColors(nextDirty);
              dirtyBrushColorsRef.current = nextDirty;
            }}
            onActivateOilBrush={() => {
              setTool((cur) =>
                cur === 'oilBrush' ||
                cur === 'brushTool' ||
                cur === 'fanBrush' ||
                cur === 'watercolorBrush' ||
                cur === 'lasso' ||
                cur === 'rectMarquee' ||
                cur === 'ellipseMarquee' ||
                cur === 'penTool'
                  ? cur
                  : 'oilBrush'
              );
              setSettings((prev) => ({ ...prev, eraserMode: false }));
            }}
          />

          {/* Floating Transform / Shape Cutout / Canvas Crop Bar with Stamp & Done */}
          {transformSession && (
            <div
              style={{ bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' }}
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute left-1/2 -translate-x-1/2 z-20 max-w-[97%] overflow-x-auto studio-scroll flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#19191e]/95 border border-[#3a3a48] shadow-[0_12px_32px_rgba(0,0,0,0.7)]"
            >
              {!(transformSession.kind === 'shape' && !transformSession.srcCanvas) && (
                <button
                  type="button"
                  onClick={commitTransform}
                  title="Done — Apply Transform (Enter)"
                  aria-label="Apply Transform"
                  className="h-[28px] w-[32px] rounded-lg bg-[#2da44e] hover:bg-[#38b85b] text-white inline-flex items-center justify-center shrink-0 cursor-pointer shadow-[0_2px_10px_rgba(45,164,78,0.45)]"
                >
                  <Check className="w-4 h-4 stroke-[2.8]" />
                </button>
              )}
              <div className="flex items-center bg-[#23232c] p-0.5 rounded-lg shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const targetLayer =
                      layers.find((l) => l.id === activeLayerId) ?? layers[layers.length - 1];
                    const c = targetLayer ? layerCanvasesRef.current.get(targetLayer.id) : null;
                    const bounds = c ? findLayerContentBounds(c) : null;
                    if (!bounds || !c || !targetLayer) {
                      flashPenStatus('Active layer is empty');
                      return;
                    }
                    const nextSrc = createOffscreenCanvas(bounds.w, bounds.h);
                    const sctx = nextSrc.getContext('2d');
                    if (sctx) {
                      sctx.drawImage(c, bounds.x, bounds.y, bounds.w, bounds.h, 0, 0, bounds.w, bounds.h);
                    }
                    setTransformSession({
                      kind: 'layer',
                      layerSubMode: 'scale',
                      layerId: targetLayer.id,
                      srcCanvas: nextSrc,
                      srcBounds: bounds,
                      quad: quadFromBounds(bounds),
                      crop: { x: 0, y: 0, w: docSize.w, h: docSize.h },
                      baseLayerCanvas: null,
                      keepSourceOnLayer: false,
                      stampCount: 0,
                      dirtySinceBake: true,
                    });
                  }}
                  title="Transform entire active layer"
                  className={`h-[26px] px-2 rounded-md flex items-center gap-1 text-[10.5px] font-semibold whitespace-nowrap cursor-pointer ${
                    transformSession.kind === 'layer'
                      ? 'bg-[#4584f3] text-white'
                      : 'text-[#b8bac4] hover:text-white'
                  }`}
                >
                  <Move className="w-3 h-3" />
                  <span>Layer</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTransformSession((prev) =>
                      prev
                        ? {
                            ...prev,
                            kind: 'shape',
                            srcCanvas: null,
                            srcBounds: null,
                            baseLayerCanvas: null,
                            keepSourceOnLayer: false,
                            stampCount: 0,
                            dirtySinceBake: true,
                          }
                        : null
                    )
                  }
                  title="Tap any individual painted stroke or shape to move, rotate & stamp"
                  className={`h-[26px] px-2 rounded-md flex items-center gap-1 text-[10.5px] font-semibold whitespace-nowrap cursor-pointer ${
                    transformSession.kind === 'shape'
                      ? 'bg-[#e6b673] text-[#141418]'
                      : 'text-[#b8bac4] hover:text-white'
                  }`}
                >
                  <MousePointerClick className="w-3 h-3" />
                  <span>Shape</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setTransformSession((prev) => (prev ? { ...prev, kind: 'crop' } : null))
                  }
                  title="Crop or Expand Canvas Width / Height"
                  className={`h-[26px] px-2 rounded-md flex items-center gap-1 text-[10.5px] font-semibold whitespace-nowrap cursor-pointer ${
                    transformSession.kind === 'crop'
                      ? 'bg-[#4584f3] text-white'
                      : 'text-[#b8bac4] hover:text-white'
                  }`}
                >
                  <Crop className="w-3 h-3" />
                  <span>Crop</span>
                </button>
              </div>

              {transformSession.kind === 'shape' && !transformSession.srcCanvas ? (
                <div className="flex items-center gap-1.5 px-2 shrink-0">
                  <span className="text-[11px] font-medium text-[#f3d19e] whitespace-nowrap">
                    Tap any stroke or shape on canvas to lift &amp; rotate
                  </span>
                </div>
              ) : transformSession.kind !== 'crop' ? (
                <>
                  <div className="flex items-center bg-[#23232c] p-0.5 rounded-lg shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setTransformSession((prev) =>
                          prev ? { ...prev, layerSubMode: 'scale' } : null
                        )
                      }
                      className={`h-[26px] px-2 rounded-md text-[10.5px] font-medium whitespace-nowrap cursor-pointer ${
                        transformSession.layerSubMode === 'scale'
                          ? 'bg-[#353745] text-white'
                          : 'text-[#989aa6] hover:text-white'
                      }`}
                    >
                      Scale/Rot
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setTransformSession((prev) =>
                          prev ? { ...prev, layerSubMode: 'warp' } : null
                        )
                      }
                      className={`h-[26px] px-2 rounded-md text-[10.5px] font-medium whitespace-nowrap cursor-pointer ${
                        transformSession.layerSubMode === 'warp'
                          ? 'bg-[#e6b673] text-[#141418] font-semibold'
                          : 'text-[#989aa6] hover:text-white'
                      }`}
                    >
                      Warp
                    </button>
                  </div>

                  {transformSession.srcCanvas && (
                    <div className="flex items-center gap-0.5 bg-[#23232c] p-0.5 rounded-lg shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setTransformSession((prev) =>
                            prev ? { ...prev, dirtySinceBake: true, quad: rotateQuadByDeg(prev.quad, -15) } : null
                          )
                        }
                        title="Rotate -15°"
                        className="h-[24px] px-1.5 rounded text-[10px] font-mono text-[#d4d6de] hover:bg-[#333342] hover:text-white cursor-pointer"
                      >
                        -15°
                      </button>
                      <span className="px-1 text-[10px] font-mono tabular-nums text-[#f3d19e] whitespace-nowrap">
                        {computeQuadAngleDeg(transformSession.quad)}°
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setTransformSession((prev) =>
                            prev ? { ...prev, dirtySinceBake: true, quad: rotateQuadByDeg(prev.quad, 15) } : null
                          )
                        }
                        title="Rotate +15°"
                        className="h-[24px] px-1.5 rounded text-[10px] font-mono text-[#d4d6de] hover:bg-[#333342] hover:text-white cursor-pointer"
                      >
                        +15°
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setTransformSession((prev) =>
                            prev ? { ...prev, dirtySinceBake: true, quad: flipQuad(prev.quad, 'h') } : null
                          )
                        }
                        title="Flip Horizontal"
                        aria-label="Flip Horizontal"
                        className="h-[24px] px-1.5 rounded text-[#d4d6de] hover:bg-[#333342] hover:text-white cursor-pointer"
                      >
                        <FlipHorizontal2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setTransformSession((prev) =>
                            prev ? { ...prev, dirtySinceBake: true, quad: flipQuad(prev.quad, 'v') } : null
                          )
                        }
                        title="Flip Vertical"
                        aria-label="Flip Vertical"
                        className="h-[24px] px-1.5 rounded text-[#d4d6de] hover:bg-[#333342] hover:text-white cursor-pointer"
                      >
                        <FlipVertical2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex items-center gap-1 shrink-0">
                  {(['free', '16:9', '4:3', '1:1', '3:4'] as const).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => applyCropPreset(ratio)}
                      className="h-[26px] px-2 rounded-md bg-[#23232c] hover:bg-[#31313d] text-[#d4d6de] hover:text-white text-[10px] font-mono whitespace-nowrap cursor-pointer"
                    >
                      {ratio === 'free' ? 'Free' : ratio}
                    </button>
                  ))}
                </div>
              )}

              {transformSession.kind !== 'crop' && transformSession.srcCanvas && (
                <>
                  <button
                    type="button"
                    onClick={handleCopyShape}
                    title="Copy shape for Paste in Place (Ctrl+C)"
                    className="h-[28px] px-2 rounded-lg bg-[#26262f] hover:bg-[#32323e] text-[#d4d6de] inline-flex items-center gap-1 text-[10.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ClipboardCopy className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={stampCurrentTransform}
                    title="TVPaint Stamp in Place — paint copy onto layer & keep rotating/moving"
                    className="h-[28px] px-2.5 rounded-lg bg-[#c9812e] hover:bg-[#dc933d] text-white inline-flex items-center gap-1 text-[10.5px] font-semibold whitespace-nowrap shrink-0 cursor-pointer shadow-[0_2px_10px_rgba(201,129,46,0.35)]"
                  >
                    <Stamp className="w-3.5 h-3.5" />
                    <span>Stamp</span>
                    {(transformSession.stampCount ?? 0) > 0 && (
                      <span className="px-1 rounded bg-black/25 text-[9.5px] font-mono tabular-nums">
                        {transformSession.stampCount}
                      </span>
                    )}
                  </button>
                  {animationMode && !isPhotoshopHost && (
                    <button
                      type="button"
                      onClick={handleStampAndNextFrame}
                      title="Stamp onto current frame and carry shape into next frame (TVPaint anim-brush style)"
                      className="h-[28px] px-2.5 rounded-lg bg-[#0284c7] hover:bg-[#0ea5e9] text-white inline-flex items-center gap-1 text-[10.5px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Stamp+Next</span>
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={resetTransform}
                title="Reset Transform"
                className="h-[28px] px-2 rounded-lg bg-[#26262f] hover:bg-[#32323e] text-[#d4d6de] text-[10.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={cancelTransform}
                title="Cancel Transform (Esc)"
                aria-label="Cancel Transform"
                className="h-[28px] px-2 rounded-lg bg-[#26262f] hover:bg-[#32323e] text-[#d4d6de] inline-flex items-center gap-1 text-[10.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Cancel</span>
              </button>
            </div>
          )}

          {/* Floating Bezier & Angular Pen Tool Action Bar */}
          {!transformSession &&
            tool === 'penTool' &&
            !activeTuningPopover &&
            !(isPhoneLandscape && selection) && (
              <DraggablePanel
                panelId="penTool"
                gripClassName="-top-2 -mx-2.5 -mt-2 mb-0.5"
                className="max-w-[96%] flex flex-col gap-1.5 px-2.5 py-2 rounded-xl bg-[#19191e]/95 backdrop-blur-md border border-[#3a3a48] shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                <div data-drag-handle="true" className="flex flex-wrap items-center justify-between gap-1.5 cursor-grab active:cursor-grabbing touch-none">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <PenTool className="w-3.5 h-3.5 text-[#7ab8ff] shrink-0" />
                    <span className="text-[11px] font-semibold text-[#eceef2] whitespace-nowrap">
                      Pen Path
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-[#23232c] border border-[#31313d] text-[10px] font-mono tabular-nums text-[#a5b4fc] whitespace-nowrap">
                      {penPath.anchors.length} {penPath.anchors.length === 1 ? 'pt' : 'pts'}
                      {penPath.closed ? ' · Closed' : ''}
                    </span>
                    {penPath.anchors.length === 0 && (
                      <span className="hidden sm:inline text-[10px] text-[#8e919d] whitespace-nowrap">
                        {isPhotoshopHost
                          ? 'Draw points here (or in PS Pen) · Click Stroke PS'
                          : 'Click corner · Drag curve · Click edge inserts pt'}
                      </span>
                    )}
                  </div>

                  {isPhotoshopHost && (
                    <div className="flex items-center gap-1 bg-[#141720] border border-[#2f4569] rounded-md px-1.5 py-0.5 max-w-full">
                      <span className="text-[9.5px] font-semibold uppercase tracking-wider text-[#60a5fa] shrink-0">
                        PS Brush:
                      </span>
                      <span
                        className="text-[10px] font-medium text-[#dbeafe] truncate max-w-[140px] tabular-nums"
                        title={
                          psBrushInfo
                            ? `${psBrushInfo.brushName}${psBrushInfo.diameter !== null ? ` (${psBrushInfo.diameter}px` : ' ('}${psBrushInfo.hardness !== null ? `, ${psBrushInfo.hardness}% hard` : ''}${psBrushInfo.opacity !== null ? `, ${psBrushInfo.opacity}% op` : ''})`
                            : 'Read active brush preset from Photoshop'
                        }
                      >
                        {psBrushInfo
                          ? `${psBrushInfo.brushName}${psBrushInfo.diameter !== null ? ` · ${psBrushInfo.diameter}px` : ''}`
                          : 'Active Brush'}
                      </span>
                      <button
                        type="button"
                        onClick={() => postRequestPsBrushInfo()}
                        title="Sync active Photoshop brush preset"
                        aria-label="Refresh Photoshop active brush"
                        className="p-0.5 rounded text-[#93c5fd] hover:text-white hover:bg-[#23324c] cursor-pointer shrink-0"
                      >
                        <RefreshCw className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <div className="flex items-center bg-[#141419] border border-[#2b2b36] p-0.5 rounded-lg shrink-0">
                    {(
                      [
                        ...(isPhotoshopHost ? ([{ id: 'psBrush', label: 'PS Brush' }] as const) : []),
                        { id: 'brushTool', label: 'Gouache' },
                        { id: 'oilBrush', label: 'Oil' },
                        { id: 'fanBrush', label: 'Fan' },
                        { id: 'washBrush', label: 'Wash' },
                        { id: 'watercolorBrush', label: 'W.Color' },
                      ] as const
                    ).map((opt) => {
                      const effTarget = resolveEffectivePenTarget(penBrushTarget);
                      const active = effTarget === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setPenBrushTarget(opt.id)}
                          className={`h-[24px] px-2 rounded-md text-[10px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                            active
                              ? opt.id === 'psBrush'
                                ? 'bg-[#2563eb] text-white shadow-sm'
                                : 'bg-[#383a4a] text-white'
                              : 'text-[#989aa6] hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => setPenSimulatePressure((v) => !v)}
                    aria-pressed={penSimulatePressure}
                    title="Simulate natural brush entry/exit taper along path"
                    className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      penSimulatePressure
                        ? 'bg-[#1f3b4d] border-[#38bdf8]/55 text-[#bae6fd]'
                        : 'bg-[#23232c] border-[#31313d] text-[#989aa6] hover:text-white'
                    }`}
                  >
                    Taper
                  </button>

                  {isPhotoshopHost && resolveEffectivePenTarget(penBrushTarget) === 'psBrush' && (
                    <button
                      type="button"
                      onClick={() => setPenPsCaptureStudio((v) => !v)}
                      aria-pressed={penPsCaptureStudio}
                      title="On: Pipe Photoshop's chosen brush dab through Studio Oil / Gouache / Smudge engine"
                      className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                        penPsCaptureStudio
                          ? 'bg-[#4c1d95] border-[#a78bfa]/70 text-[#ede9fe]'
                          : 'bg-[#23232c] border-[#31313d] text-[#b8bac4] hover:text-white'
                      }`}
                    >
                      + Studio Mix
                    </button>
                  )}

                  {isPhotoshopHost &&
                    resolveEffectivePenTarget(penBrushTarget) !== 'psBrush' &&
                    psBrushInfo && (
                      <button
                        type="button"
                        onClick={() => setPenMatchPsBrush((v) => !v)}
                        aria-pressed={penMatchPsBrush}
                        title={`Map Photoshop brush${psBrushInfo.diameter !== null ? ` size (${psBrushInfo.diameter}px),` : ''} angle & hardness onto this Studio brush`}
                        className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                          penMatchPsBrush
                            ? 'bg-[#1e3a5f] border-[#60a5fa]/65 text-[#dbeafe]'
                            : 'bg-[#23232c] border-[#31313d] text-[#989aa6] hover:text-white'
                        }`}
                      >
                        Match PS Tip
                      </button>
                    )}

                  <div className="h-4 w-px bg-[#2d2d38] mx-0.5 hidden sm:block" />

                  <button
                    type="button"
                    disabled={penSelectedIdx === null}
                    onClick={handleToggleSelectedPenCorner}
                    title="Toggle selected anchor between sharp corner & smooth curve (or double-click node)"
                    className="h-[26px] px-2 rounded-md bg-[#23232c] hover:bg-[#31313d] disabled:opacity-35 text-[#d4d6de] text-[10px] font-medium whitespace-nowrap cursor-pointer"
                  >
                    Corner/Smooth
                  </button>
                  <button
                    type="button"
                    disabled={penPath.anchors.length < 3}
                    onClick={handleTogglePenClosed}
                    title="Close or reopen loop between last and first point"
                    className="h-[26px] px-2 rounded-md bg-[#23232c] hover:bg-[#31313d] disabled:opacity-35 text-[#d4d6de] text-[10px] font-medium whitespace-nowrap cursor-pointer"
                  >
                    {penPath.closed ? 'Open' : 'Close'}
                  </button>
                  <button
                    type="button"
                    disabled={penPath.anchors.length === 0}
                    onClick={handleDeleteSelectedPenAnchor}
                    title="Delete selected point (Backspace / Delete)"
                    aria-label="Delete selected anchor point"
                    className="h-[26px] px-2 rounded-md bg-[#23232c] hover:bg-[#3a252a] disabled:opacity-35 text-[#d4d6de] hover:text-[#fca5a5] inline-flex items-center gap-1 text-[10px] font-medium whitespace-nowrap cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Del Pt</span>
                  </button>
                  <button
                    type="button"
                    disabled={penPath.anchors.length === 0}
                    onClick={handleClearPenPath}
                    title="Clear entire path (Esc)"
                    className="h-[26px] px-2 rounded-md bg-[#23232c] hover:bg-[#31313d] disabled:opacity-35 text-[#d4d6de] text-[10px] font-medium whitespace-nowrap cursor-pointer"
                  >
                    Clear
                  </button>

                  {isPhotoshopHost && (
                    <button
                      type="button"
                      onClick={() => postPullWorkPathFromPhotoshopHost()}
                      title="Import Photoshop's active Work Path / Vector Path into Studio Pen"
                      className="h-[26px] px-2 rounded-md bg-[#232836] hover:bg-[#2f3649] border border-[#4b5a78]/60 text-[#cfe0ff] text-[10px] font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Pull PS
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={
                      isRendering ||
                      penPath.anchors.length === 1 ||
                      (penPath.anchors.length < 2 &&
                        !(isPhotoshopHost && resolveEffectivePenTarget(penBrushTarget) === 'psBrush'))
                    }
                    onClick={() => handleStrokePenPath()}
                    title={
                      penPath.anchors.length === 0 &&
                      isPhotoshopHost &&
                      resolveEffectivePenTarget(penBrushTarget) === 'psBrush'
                        ? 'Stroke active Photoshop Pen/Work Path with chosen PS brush'
                        : 'Stroke path with chosen brush (Enter)'
                    }
                    className={`h-[26px] px-3 rounded-md text-white inline-flex items-center gap-1 text-[10.5px] font-semibold whitespace-nowrap cursor-pointer shadow-sm disabled:opacity-40 ml-auto ${
                      settings.eraserMode
                        ? 'bg-[#d94848] hover:bg-[#e55a5a]'
                        : resolveEffectivePenTarget(penBrushTarget) === 'psBrush'
                        ? 'bg-[#2563eb] hover:bg-[#3b82f6]'
                        : 'bg-[#2da44e] hover:bg-[#38b85b]'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>
                      {isRendering
                        ? 'Stroking...'
                        : settings.eraserMode
                        ? 'Erase Path'
                        : resolveEffectivePenTarget(penBrushTarget) === 'psBrush'
                        ? penPath.anchors.length === 0
                          ? 'Stroke PS Path'
                          : 'Stroke PS'
                        : 'Stroke Path'}
                    </span>
                  </button>
                </div>

                {psPenStatus && (
                  <div className="text-[10px] font-medium text-[#93c5fd] px-0.5">
                    {psPenStatus}
                  </div>
                )}
              </DraggablePanel>
            )}

          {/* Floating Blue Masking Tape Action Bar */}
          {!transformSession &&
            tool === 'tapeTool' &&
            !activeTuningPopover &&
            !(isPhoneLandscape && selection) && (
              <DraggablePanel
                panelId="tapeTool"
                gripClassName="-top-2 -mx-2.5 -mt-2 mb-0.5"
                className="max-w-[96%] flex flex-col gap-1.5 px-2.5 py-2 rounded-xl bg-[#19191e]/95 backdrop-blur-md border border-[#32466e] shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                <div data-drag-handle="true" className="flex flex-wrap items-center justify-between gap-2 cursor-grab active:cursor-grabbing touch-none">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5 text-[#60a5fa] shrink-0">
                      <path d="M3 14.5l13.5-9.5 4.5 5L7.5 19.5l-1.3-1.7-2 .7-.2-2-1-2z" />
                    </svg>
                    <span className="text-[11px] font-semibold text-[#eceef2] whitespace-nowrap">
                      Masking Tape
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-[#142038] border border-[#2d4a80] text-[10px] font-mono tabular-nums text-[#93c5fd] whitespace-nowrap">
                      {tapeStrips.length} {tapeStrips.length === 1 ? 'strip' : 'strips'}
                    </span>
                    {tapeStrips.length === 0 && (
                      <span className="hidden sm:inline text-[10px] text-[#8e919d] whitespace-nowrap">
                        {tapeMode === 'strip'
                          ? 'Drag straight blue tape strip'
                          : tapeMode === 'curved'
                          ? 'Draw freehand tape ribbon'
                          : 'Draw border — masks outside so paint stays inside'}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[10px] text-[#9ca3af] font-medium whitespace-nowrap">
                      Width
                    </span>
                    <input
                      type="range"
                      min={20}
                      max={300}
                      step={2}
                      value={tapeWidth}
                      onChange={(e) => setTapeWidth(Number(e.target.value))}
                      aria-label="Masking tape width"
                      className="w-[74px] sm:w-[88px] accent-[#3b82f6] cursor-pointer"
                    />
                    <span className="text-[10px] font-mono tabular-nums text-[#cbd5e1] w-[36px] text-right">
                      {tapeWidth}px
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <div className="flex items-center bg-[#141419] border border-[#2b2b36] p-0.5 rounded-lg shrink-0">
                    {(
                      [
                        { id: 'strip', label: 'Strip', tip: 'Straight torn-end painter tape strip' },
                        { id: 'curved', label: 'Curved', tip: 'Freehand curved masking tape ribbon' },
                        { id: 'outside', label: 'Border Mask', tip: 'Mask outside drawn shape so paint stays strictly inside' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        title={m.tip}
                        onClick={() => {
                          setTapeMode(m.id);
                          setTapeSubAction('draw');
                        }}
                        className={`h-[24px] px-2 rounded-md text-[10px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                          tapeMode === m.id && tapeSubAction === 'draw'
                            ? 'bg-[#2563eb] text-white shadow-sm'
                            : 'text-[#989aa6] hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={tapeStrips.length === 0}
                    onClick={() => setTapeSubAction((v) => (v === 'peelOne' ? 'draw' : 'peelOne'))}
                    aria-pressed={tapeSubAction === 'peelOne'}
                    title="Click any single tape strip on canvas to peel it off (or right-click any strip)"
                    className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-35 transition-colors ${
                      tapeSubAction === 'peelOne'
                        ? 'bg-[#b45309] border-[#fbbf24]/80 text-white'
                        : 'bg-[#23232c] border-[#31313d] text-[#d4d6de] hover:text-white'
                    }`}
                  >
                    {tapeSubAction === 'peelOne' ? 'Peeling 1...' : 'Peel 1'}
                  </button>

                  <button
                    type="button"
                    disabled={tapeStrips.length === 0}
                    onClick={handleToggleTape}
                    aria-pressed={tapeEnabled && tapeStrips.length > 0}
                    title={`Peel off or re-stick all tape non-destructively (${formatShortcutLabel(shortcuts['mode:toggleTape'])})`}
                    className={`h-[26px] px-2.5 rounded-md border text-[10px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-35 transition-colors ${
                      !tapeEnabled && tapeStrips.length > 0
                        ? 'bg-[#1d4ed8] border-[#93c5fd]/80 text-white'
                        : 'bg-[#23232c] border-[#3b82f6]/55 text-[#93c5fd] hover:text-white'
                    }`}
                  >
                    {!tapeEnabled && tapeStrips.length > 0 ? 'Re-Stick' : 'Peel Off'}
                  </button>

                  <button
                    type="button"
                    disabled={tapeStrips.length === 0}
                    onClick={handleClearTape}
                    title="Remove all masking tape strips"
                    className="h-[26px] px-2 rounded-md bg-[#23232c] hover:bg-[#3a252a] disabled:opacity-35 text-[#d4d6de] hover:text-[#fca5a5] inline-flex items-center gap-1 text-[10px] font-medium whitespace-nowrap cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => selectTool(lastDrawToolBeforeTapeRef.current)}
                    title="Keep tape on canvas and switch back to your paint tool"
                    className="h-[26px] px-2.5 rounded-md bg-[#2da44e] hover:bg-[#38b85b] text-white inline-flex items-center gap-1 text-[10.5px] font-semibold whitespace-nowrap cursor-pointer shadow-sm ml-auto"
                  >
                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    <span>Paint</span>
                  </button>
                </div>
              </DraggablePanel>
            )}

          {/* Floating Shape Puppet Tool Bar (Click any Lasso shape, drag edge points, overlap, Enter to fix) */}
          {!transformSession &&
            (tool === 'puppetTool' || puppetSession) &&
            !activeTuningPopover &&
            !(isPhoneLandscape && selection) && (
              <div
                style={{ bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))' }}
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute left-1/2 -translate-x-1/2 z-20 max-w-[96%] overflow-x-auto studio-scroll flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#19191e]/95 backdrop-blur-md border border-[#0284c7]/55 shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                {puppetSession && (
                  <button
                    type="button"
                    onClick={() => commitPuppetSession()}
                    title={
                      puppetSession.psHostTarget
                        ? 'Apply warped shape onto Photoshop layer (Enter)'
                        : 'Fix Shape onto Canvas (Enter)'
                    }
                    aria-label="Fix Shape"
                    className="h-[28px] w-[32px] rounded-lg bg-[#2da44e] hover:bg-[#38b85b] text-white inline-flex items-center justify-center shrink-0 cursor-pointer shadow-[0_2px_10px_rgba(45,164,78,0.45)]"
                  >
                    <Check className="w-4 h-4 stroke-[2.8]" />
                  </button>
                )}
                <div className="flex items-center gap-1.5 shrink-0">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="w-3.5 h-3.5 text-[#38bdf8] shrink-0">
                    <path d="M6.5 6.5l10.5-1.8 2.3 9-8 5.8-6.3-4.7z" strokeDasharray="2.5 2" />
                    <circle cx="6.5" cy="6.5" r="2.2" fill="currentColor" />
                    <circle cx="17" cy="4.7" r="2.2" fill="currentColor" />
                    <circle cx="19.3" cy="13.7" r="2.2" fill="currentColor" />
                    <circle cx="11.3" cy="19.5" r="2.2" fill="currentColor" />
                    <circle cx="5" cy="14.8" r="2.2" fill="currentColor" />
                  </svg>
                  <span className="text-[11px] font-semibold text-[#eceef2] whitespace-nowrap">
                    {puppetSession?.psHostTarget
                      ? `PS Puppet: ${puppetSession.psHostTarget.layerName}`
                      : puppetSession?.isEnvelope || puppetEnvelopeMode
                      ? 'Envelope'
                      : 'Shape Puppet'}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded border text-[10px] font-mono tabular-nums whitespace-nowrap ${
                      puppetSession?.isEnvelope || puppetEnvelopeMode
                        ? 'bg-[#2a1f10] border-[#d97706]/60 text-[#fcd34d]'
                        : 'bg-[#0f2436] border-[#0284c7]/50 text-[#7dd3fc]'
                    }`}
                  >
                    {puppetSession
                      ? `${puppetSession.currPoints.length} edge pts`
                      : `${puppetShapes.length} ${puppetShapes.length === 1 ? 'shape' : 'shapes'}`}
                  </span>
                  {!puppetSession ? (
                    <span className="hidden sm:inline text-[10px] text-[#9ca3af] whitespace-nowrap">
                      {puppetEnvelopeMode
                        ? 'Click canvas to wrap all shapes together'
                        : isPhotoshopHost && puppetShapes.length === 0
                        ? 'Click a Lasso shape or pull active PS selection / layer'
                        : 'Click any individual shape or stroke to reshape'}
                    </span>
                  ) : (
                    <span className="hidden md:inline text-[10px] text-[#9ca3af] whitespace-nowrap">
                      {puppetSession.isEnvelope
                        ? 'Warp entire combined drawing · Click edge adds pt'
                        : 'Drag edge pts · Click edge adds pt · Drag inside moves'}
                    </span>
                  )}
                </div>

                {!puppetSession?.psHostTarget && (
                  <button
                    type="button"
                    onClick={handleTogglePuppetEnvelope}
                    aria-pressed={puppetEnvelopeMode || Boolean(puppetSession?.isEnvelope)}
                    title="Envelope mode: toggle to modify the whole combined drawing together"
                    className={`h-[26px] px-2 rounded-md border inline-flex items-center gap-1 text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      puppetEnvelopeMode || puppetSession?.isEnvelope
                        ? 'bg-[#b45309] hover:bg-[#d97706] border-[#fbbf24]/80 text-white shadow-[0_2px_10px_rgba(217,119,6,0.35)]'
                        : 'bg-[#26262f] hover:bg-[#32323e] border-[#343440] text-[#d4d6de] hover:text-white'
                    }`}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3 h-3 shrink-0">
                      <rect x="4" y="4" width="16" height="16" rx="1.5" strokeDasharray="3 2" />
                      <circle cx="4" cy="4" r="1.8" fill="currentColor" />
                      <circle cx="20" cy="4" r="1.8" fill="currentColor" />
                      <circle cx="20" cy="20" r="1.8" fill="currentColor" />
                      <circle cx="4" cy="20" r="1.8" fill="currentColor" />
                    </svg>
                    <span>Envelope</span>
                  </button>
                )}

                {!puppetSession && isPhotoshopHost && (
                  <button
                    type="button"
                    onClick={() => postRequestPsPuppetCapture()}
                    title="Pull active Photoshop selection or layer into Shape Puppet"
                    className="h-[26px] px-2.5 rounded-md bg-[#0284c7] hover:bg-[#0ea5e9] text-white inline-flex items-center gap-1 text-[10.5px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Pull PS Shape</span>
                  </button>
                )}

                {puppetSession && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPuppetRefGhost((v) => !v)}
                      aria-pressed={puppetRefGhost}
                      title="Show translucent ghost of previous un-warped shape for reference"
                      className={`h-[26px] px-2 rounded-md border inline-flex items-center gap-1 text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                        puppetRefGhost
                          ? 'bg-[#0f2b3f] border-[#38bdf8]/55 text-[#7dd3fc]'
                          : 'bg-[#26262f] border-[#343440] text-[#9ca3af] hover:text-white'
                      }`}
                    >
                      {puppetRefGhost ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                      <span>Ref</span>
                    </button>
                    {puppetSession.selectedPointIdx !== null &&
                      puppetSession.currPoints.length > 4 && (
                        <button
                          type="button"
                          onClick={deleteSelectedPuppetPoint}
                          title="Delete selected edge point (Backspace / Delete)"
                          className="h-[26px] px-2 rounded-md bg-[#2a2328] hover:bg-[#3e262b] border border-[#f87171]/35 text-[#fca5a5] text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Del Pt
                        </button>
                      )}
                    {puppetSession.dirty && (
                      <button
                        type="button"
                        onClick={resetPuppetSession}
                        title="Reset edge points back to original contour"
                        className="h-[26px] px-2 rounded-md bg-[#26262f] hover:bg-[#32323e] text-[#d4d6de] text-[10.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={cancelPuppetSession}
                      title="Cancel Puppet Edit (Esc)"
                      aria-label="Cancel Puppet Edit"
                      className="h-[26px] px-2 rounded-md bg-[#26262f] hover:bg-[#32323e] text-[#d4d6de] inline-flex items-center gap-1 text-[10.5px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Cancel</span>
                    </button>
                  </>
                )}
              </div>
            )}

          {/* Floating Live-Preview Sliders Popover (Canvas Wet Light / Fan Bristles / Smudge Physics / Wash Medium) */}
          {!transformSession &&
            !(isPhoneLandscape && selection) &&
            activeTuningPopover === 'canvasWet' &&
            settings.canvasWetLook && (
              <DraggablePanel
                panelId="tuning:canvasWet"
                className="w-[300px] max-w-[92%] max-h-[56dvh] overflow-y-auto studio-scroll-panel px-3 py-2 rounded-xl bg-[#19191e]/95 border border-[#3a3a48] shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                <div data-drag-handle="true" className="flex items-center justify-between gap-1.5 mb-1 cursor-grab active:cursor-grabbing touch-none">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Sun className="w-3.5 h-3.5 text-[#f3c95b] shrink-0" />
                    <span className="text-[11px] font-semibold text-[#eceef2] truncate">
                      3D Canvas Lighting
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {settings.canvasWetTilt && !isPhotoshopHost && (
                      <button
                        type="button"
                        onClick={() => void handleZeroTiltLighting()}
                        title="Recalibrate neutral tilt position"
                        className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors bg-[#2f3b28] text-[#b9f397] hover:bg-[#3b4b32]"
                      >
                        Zero
                      </button>
                    )}
                    {(
                      [
                        { label: 'TL', lx: 22, ly: 22, angle: -45 },
                        { label: 'Top', lx: 50, ly: 16, angle: 0 },
                        { label: 'TR', lx: 78, ly: 22, angle: 45 },
                      ] as const
                    ).map((preset) => {
                      const active =
                        Math.abs(settings.canvasWetLightX - preset.lx) <= 4 &&
                        Math.abs(settings.canvasWetLightY - preset.ly) <= 4;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            recalibrateTilt(preset.lx, preset.ly);
                            setSettings((prev) => ({
                              ...prev,
                              canvasWetLightX: preset.lx,
                              canvasWetLightY: preset.ly,
                              canvasWetAngle: preset.angle,
                            }));
                          }}
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                            active
                              ? 'bg-[#2b4f81] text-[#e0edff]'
                              : 'bg-[#24242c] text-[#989aa6] hover:text-white'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover(null)}
                      aria-label="Hide Canvas Wet Light sliders"
                      className="p-1 rounded-md bg-[#24242c] hover:bg-[#31313d] text-[#989aa6] hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {!isPhotoshopHost && (
                  <>
                    <SwitchControl
                      label="Tilt Lighting"
                      description={
                        settings.canvasWetTilt
                          ? tiltSensorActive
                            ? 'Live gyro active — tilt device'
                            : 'Tap Zero if motion prompt is needed'
                          : 'Tilt phone to move spotlight'
                      }
                      checked={settings.canvasWetTilt}
                      onChange={(v) => {
                        void handleToggleTiltLighting(v);
                      }}
                    />
                    {tiltStatusNote && (
                      <div className="text-[10px] text-[#f5b041] px-0.5 pb-1">{tiltStatusNote}</div>
                    )}
                  </>
                )}
                <LightPositionPad
                  compact
                  x={settings.canvasWetLightX}
                  y={settings.canvasWetLightY}
                  onChange={(lx, ly) => {
                    recalibrateTilt(lx, ly);
                    scheduleLampPosition(lx, ly, false);
                  }}
                />
                <SliderControl
                  label="Light Intensity"
                  value={settings.canvasWetIntensity}
                  min={10}
                  max={200}
                  step={5}
                  suffix="%"
                  onChange={(v) => updateSetting('canvasWetIntensity', v)}
                />
                <SliderControl
                  label="Specular Tightness"
                  value={settings.canvasWetSpecTightness}
                  min={5}
                  max={100}
                  step={1}
                  formatValue={(v) => (v / 100).toFixed(2)}
                  onChange={(v) => updateSetting('canvasWetSpecTightness', v)}
                />
                <SliderControl
                  label="Shadow Strength"
                  value={settings.canvasWetShadowStrength}
                  min={0}
                  max={100}
                  step={1}
                  formatValue={(v) => (v / 100).toFixed(2)}
                  onChange={(v) => updateSetting('canvasWetShadowStrength', v)}
                />
                <SliderControl
                  label="Light Size"
                  value={settings.canvasWetReach}
                  min={10}
                  max={100}
                  step={1}
                  formatValue={(v) => (v / 100).toFixed(2)}
                  onChange={(v) => updateSetting('canvasWetReach', v)}
                />
                <SliderControl
                  label="Height Strength"
                  value={settings.canvasWetHeightStrength}
                  min={0}
                  max={200}
                  step={5}
                  formatValue={(v) => (v / 100).toFixed(2)}
                  onChange={(v) => updateSetting('canvasWetHeightStrength', v)}
                />
              </DraggablePanel>
            )}

          {!transformSession &&
            !(isPhoneLandscape && selection) &&
            activeTuningPopover === 'smudge' && (
              <DraggablePanel
                panelId="tuning:smudge"
                className="w-[304px] max-w-[92%] max-h-[54dvh] overflow-y-auto studio-scroll-panel px-3 py-2 rounded-xl bg-[#19191e]/95 border border-[#e6b673]/35 shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                <div data-drag-handle="true" className="flex items-center justify-between gap-1.5 mb-1 cursor-grab active:cursor-grabbing touch-none">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Blend className="w-3.5 h-3.5 text-[#e6b673] shrink-0" />
                    <span className="text-[11px] font-semibold text-[#eceef2] truncate">
                      Smudge Physics
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <div className="grid grid-cols-4 gap-0.5 p-0.5 rounded-md bg-[#111216] border border-[#2b2d38]">
                      <button
                        type="button"
                        onClick={() =>
                          setSettings((prev) => ({
                            ...prev,
                            wetSmudge: false,
                            oilSmudge: false,
                            mixerLasso: false,
                            smudgeMode: true,
                          }))
                        }
                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                          !settings.wetSmudge && !settings.oilSmudge && !settings.mixerLasso
                            ? 'bg-[#c9812e] text-white'
                            : 'text-[#989aa6] hover:text-white'
                        }`}
                      >
                        Classic
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSettings((prev) => ({
                            ...prev,
                            wetSmudge: true,
                            oilSmudge: false,
                            mixerLasso: false,
                            smudgeMode: true,
                          }))
                        }
                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                          settings.wetSmudge && !settings.oilSmudge && !settings.mixerLasso
                            ? 'bg-[#0f766e] text-[#ccfbf1]'
                            : 'text-[#989aa6] hover:text-white'
                        }`}
                      >
                        Wet
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSettings((prev) => ({
                            ...prev,
                            oilSmudge: true,
                            wetSmudge: false,
                            mixerLasso: false,
                            smudgeMode: true,
                          }))
                        }
                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                          settings.oilSmudge && !settings.mixerLasso
                            ? 'bg-[#b45309] text-[#fef3c7]'
                            : 'text-[#989aa6] hover:text-white'
                        }`}
                      >
                        Oil
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSettings((prev) => ({
                            ...prev,
                            mixerLasso: true,
                            pureNoise: false,
                            hatchingCharcoal: false,
                            proMode: false,
                            washMode: false,
                            oilSmudge: false,
                            wetSmudge: false,
                            smudgeMode: false,
                            eraserMode: false,
                          }))
                        }
                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                          settings.mixerLasso
                            ? 'bg-[#9333ea] text-[#f3e8ff]'
                            : 'text-[#989aa6] hover:text-white'
                        }`}
                      >
                        Mix Noise
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover(null)}
                      aria-label="Hide Smudge Physics sliders"
                      className="p-1 rounded-md bg-[#24242c] hover:bg-[#31313d] text-[#989aa6] hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                {settings.mixerLasso ? (
                  <div className="space-y-0.5">
                    <SliderControl
                      label="Noise Spread / Reach"
                      value={settings.mixerSpread}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('mixerSpread', v)}
                    />
                    <SliderControl
                      label="Dab / Grain Size"
                      value={settings.mixerSize}
                      min={1}
                      max={100}
                      onChange={(v) => updateSetting('mixerSize', v)}
                    />
                    <SliderControl
                      label="Directional Pull"
                      value={settings.mixerBalance}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('mixerBalance', v)}
                    />
                    <SliderControl
                      label="Wet to Dry"
                      value={settings.dry}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('dry', v)}
                    />
                    <SliderControl
                      label="Dry Texture Scale"
                      value={settings.dryScale}
                      min={25}
                      max={300}
                      step={5}
                      suffix="%"
                      onChange={(v) => updateSetting('dryScale', v)}
                    />
                    <div className="pt-1 pb-0.5 flex items-center justify-between gap-2 border-t border-[#292931]">
                      <span className="text-[11px] font-medium text-[#d4d6de]">Pull Direction</span>
                      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#111216] border border-[#2b2d38]">
                        <button
                          type="button"
                          onClick={() => updateSetting('mixerInvert', false)}
                          className={`px-2 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer transition-colors ${
                            !settings.mixerInvert
                              ? 'bg-[#a855f7] text-white'
                              : 'text-[#989aa6] hover:text-white'
                          }`}
                        >
                          Created →
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSetting('mixerInvert', true)}
                          className={`px-2 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer transition-colors ${
                            settings.mixerInvert
                              ? 'bg-[#a855f7] text-white'
                              : 'text-[#989aa6] hover:text-white'
                          }`}
                        >
                          ← Closed
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <SwitchControl
                      label="Dilution"
                      description="Off: drag & mix two colors richly without thinning"
                      checked={settings.smudgeDilution}
                      onChange={(v) => updateSetting('smudgeDilution', v)}
                    />
                    {settings.oilSmudge && (
                      <div className="pt-1 pb-1.5 border-b border-[#2a2a34] mb-1">
                        <SwitchControl
                          label="Oil Mix (Mix Tray Physics)"
                          description="Replace smudge drag with exact Mix Tray brush & spring-steel knife mixing"
                          checked={settings.oilMix}
                          onChange={(v) => updateSetting('oilMix', v)}
                        />
                        <div className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#e6b673] mt-1 mb-1">
                          {settings.oilMix ? 'Mix Head (Brush / Knife)' : 'Oil Bristle Head'}
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                          {OIL_BRISTLE_PRESETS.map((preset) => {
                            const active = settings.oilBristleStyle === preset.id;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                title={
                                  settings.oilMix && preset.id === 'knife'
                                    ? 'Spring-steel Mix Tray palette knife (planes & mixes cleanly with edge beads)'
                                    : preset.hint
                                }
                                onClick={() => updateSetting('oilBristleStyle', preset.id)}
                                className={`px-1 py-1 rounded border text-[9px] font-semibold truncate cursor-pointer transition-colors ${
                                  active
                                    ? settings.oilMix
                                      ? 'bg-[#065f46]/70 border-[#34d399] text-[#d1fae5]'
                                      : 'bg-[#b45309]/55 border-[#fbbf24] text-[#fef3c7]'
                                    : 'bg-[#23232c] border-[#31313d] text-[#a6a9b6] hover:text-white'
                                }`}
                              >
                                {preset.label.replace('Impasto ', '').replace('Split ', '').replace('Soft ', '').replace('Dry ', '').replace('Chisel ', '').replace('Palette ', '')}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <SliderControl
                      label="Paint Pickup"
                      value={settings.smudgePickup}
                      min={5}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('smudgePickup', v)}
                    />
                    <SliderControl
                      label="Mixing Strength"
                      value={settings.smudgeMix}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('smudgeMix', v)}
                    />
                    <SliderControl
                      label="Blend Radius"
                      value={settings.smudgeRadius}
                      min={5}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('smudgeRadius', v)}
                    />
                    <SliderControl
                      label="Carry Distance"
                      value={settings.smudgeCarry}
                      min={5}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('smudgeCarry', v)}
                    />
                    <SliderControl
                      label="Wet to Dry"
                      value={settings.dry}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('dry', v)}
                    />
                    <SliderControl
                      label="Dry Texture Scale"
                      value={settings.dryScale}
                      min={25}
                      max={300}
                      step={5}
                      suffix="%"
                      onChange={(v) => updateSetting('dryScale', v)}
                    />
                    <SliderControl
                      label="Pressure -> Wet / Dry"
                      value={settings.pressureDry}
                      min={0}
                      max={100}
                      suffix="%"
                      onChange={(v) => updateSetting('pressureDry', v)}
                    />
                  </>
                )}
              </DraggablePanel>
            )}

          {!transformSession &&
            !(isPhoneLandscape && selection) &&
            activeTuningPopover === 'fan' && (
              <DraggablePanel
                panelId="tuning:fan"
                className="w-[304px] max-w-[92%] max-h-[54dvh] overflow-y-auto studio-scroll-panel px-3 py-2 rounded-xl bg-[#19191e]/95 border border-[#60a5fa]/35 shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                <div data-drag-handle="true" className="flex items-center justify-between gap-1.5 mb-1 cursor-grab active:cursor-grabbing touch-none">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#93c5fd] shrink-0" />
                    <span className="text-[11px] font-semibold text-[#eceef2] truncate">
                      Fan Bristle Tuning
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {settings.fanTipAngle !== 0 && (
                      <button
                        type="button"
                        onClick={() => updateSetting('fanTipAngle', 0)}
                        className="px-1.5 py-0.5 rounded bg-[#24242c] hover:bg-[#31313d] text-[9.5px] font-semibold text-[#7ab8ff] hover:text-white cursor-pointer whitespace-nowrap"
                      >
                        Reset 0°
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover(null)}
                      aria-label="Hide Fan Bristle sliders"
                      className="p-1 rounded-md bg-[#24242c] hover:bg-[#31313d] text-[#989aa6] hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <SliderControl
                  label="Fan Spread"
                  value={settings.fanSpread}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('fanSpread', v)}
                />
                <SliderControl
                  label="Bristle Separation"
                  value={settings.fanSeparation}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('fanSeparation', v)}
                />
                <SliderControl
                  label="Bristle Stiffness"
                  value={settings.fanStiffness}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('fanStiffness', v)}
                />
                <SliderControl
                  label="Paint Load"
                  value={settings.fanLoad}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('fanLoad', v)}
                />
                <SliderControl
                  label="Fan Tip Angle"
                  value={settings.fanTipAngle}
                  min={-180}
                  max={180}
                  step={5}
                  suffix="°"
                  onChange={(v) => updateSetting('fanTipAngle', v)}
                />
                <SwitchControl
                  label="Barrel Rotation (Pen Twist)"
                  checked={settings.fanBarrelRotation}
                  onChange={(v) => updateSetting('fanBarrelRotation', v)}
                />
                <SwitchControl
                  label="Tilt Azimuth Rotation"
                  checked={settings.fanTiltRotation}
                  onChange={(v) => updateSetting('fanTiltRotation', v)}
                />
                <SwitchControl
                  label="Tip Visualizer"
                  checked={settings.showTipVisualizer !== false}
                  onChange={(v) => updateSetting('showTipVisualizer', v)}
                />
              </DraggablePanel>
            )}

          {!transformSession &&
            !(isPhoneLandscape && selection) &&
            activeTuningPopover === 'wash' && (
              <DraggablePanel
                panelId="tuning:wash"
                className="w-[304px] max-w-[92%] max-h-[54dvh] overflow-y-auto studio-scroll-panel px-3 py-2 rounded-xl bg-[#19191e]/95 border border-[#38bdf8]/40 shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                <div data-drag-handle="true" className="flex items-center justify-between gap-1.5 mb-1 cursor-grab active:cursor-grabbing touch-none">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Droplets className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
                    <span className="text-[11px] font-semibold text-[#eceef2] truncate">
                      Wash Medium Tuning
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTuningPopover(null)}
                    aria-label="Hide Wash Medium sliders"
                    className="p-1 rounded-md bg-[#24242c] hover:bg-[#31313d] text-[#989aa6] hover:text-white cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
                <SwitchControl
                  label="Wash Lasso Mode"
                  description="Paint Lasso, Rect & Ellipse selections as washes"
                  checked={settings.washMode}
                    onChange={(v) => {
                    setSettings((prev) => ({
                      ...prev,
                      washMode: v,
                      proMode: v ? false : prev.proMode,
                      smudgeMode: v ? false : prev.smudgeMode,
                      oilSmudge: v ? false : prev.oilSmudge,
                      eraserMode: v ? false : prev.eraserMode,
                      pureNoise: v ? false : prev.pureNoise,
                      hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                      mixerLasso: v ? false : prev.mixerLasso,
                    }));
                    if (v && tool === 'smudgeLasso') setTool('lasso');
                  }}
                />
                <SliderControl
                  label="Wet to Dry"
                  value={settings.dry}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('dry', v)}
                />
                <SliderControl
                  label="Dry Texture Scale"
                  value={settings.dryScale}
                  min={25}
                  max={300}
                  step={5}
                  suffix="%"
                  onChange={(v) => updateSetting('dryScale', v)}
                />
                <SliderControl
                  label="Water Dilution"
                  value={settings.washDilution}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('washDilution', v)}
                />
                <SliderControl
                  label="Pigment Concentration"
                  value={settings.washConcentration}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('washConcentration', v)}
                />
                <SliderControl
                  label="Edge Pooling"
                  value={settings.washPooling}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('washPooling', v)}
                />
                <SliderControl
                  label="Paper Absorption"
                  value={settings.washAbsorption}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('washAbsorption', v)}
                />
              </DraggablePanel>
            )}

          {!transformSession &&
            !(isPhoneLandscape && selection) &&
            activeTuningPopover === 'watercolor' && (
              <DraggablePanel
                panelId="tuning:watercolor"
                className="w-[304px] max-w-[92%] max-h-[54dvh] overflow-y-auto studio-scroll-panel px-3 py-2 rounded-xl bg-[#19191e]/95 border border-[#38bdf8]/40 shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                <div data-drag-handle="true" className="flex items-center justify-between gap-1.5 mb-1 cursor-grab active:cursor-grabbing touch-none">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Droplets className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
                    <span className="text-[11px] font-semibold text-[#eceef2] truncate">
                      Watercolor Brush
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setWetPaper((v) => !v)}
                      aria-pressed={wetPaper}
                      title={`Toggle Wet Paper Surface (${formatShortcutLabel(shortcuts['mode:wetPaper'])})`}
                      className={`px-2 py-0.5 rounded-[5px] text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                        wetPaper
                          ? 'bg-[#0284c7] border-[#7dd3fc]/80 text-white'
                          : 'bg-[#24242c] border-[#343644] text-[#b8bac4] hover:text-white'
                      }`}
                    >
                      {wetPaper ? 'Wet: On' : 'Dry'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover(null)}
                      aria-label="Hide Watercolor sliders"
                      className="p-1 rounded-md bg-[#24242c] hover:bg-[#31313d] text-[#989aa6] hover:text-white cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <SliderControl
                  label="Wet to Dry"
                  value={settings.dry}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('dry', v)}
                />
                <SliderControl
                  label="Dry Texture Scale"
                  value={settings.dryScale}
                  min={25}
                  max={300}
                  step={5}
                  suffix="%"
                  onChange={(v) => updateSetting('dryScale', v)}
                />
                <SliderControl
                  label="Water Flow"
                  value={settings.wcDilution}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('wcDilution', v)}
                />
                <SliderControl
                  label="Pigment Load"
                  value={settings.wcPigment}
                  min={10}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('wcPigment', v)}
                />
                <SliderControl
                  label="Granulation"
                  value={settings.wcGranulation}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('wcGranulation', v)}
                />
                <SliderControl
                  label="Wet Bloom"
                  value={settings.wcBloom}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('wcBloom', v)}
                />
                <SliderControl
                  label="Backrun Edge"
                  value={settings.wcEdgeDark}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('wcEdgeDark', v)}
                />
              </DraggablePanel>
            )}

          {!transformSession &&
            !(isPhoneLandscape && selection) &&
            activeTuningPopover === 'oil' && (
              <DraggablePanel
                panelId="tuning:oil"
                className="w-[304px] max-w-[92%] max-h-[54dvh] overflow-y-auto studio-scroll-panel px-3 py-2 rounded-xl bg-[#19191e]/95 border border-[#60a5fa]/40 shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                <div data-drag-handle="true" className="flex items-center justify-between gap-1.5 mb-1 cursor-grab active:cursor-grabbing touch-none">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Paintbrush className="w-3.5 h-3.5 text-[#7ab8ff] shrink-0" />
                    <span className="text-[11px] font-semibold text-[#eceef2] truncate">
                      Oil Brush Tuning
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!settings.canvasWetLook && (
                      <button
                        type="button"
                        onClick={() => updateSetting('oilWetLook', !settings.oilWetLook)}
                        className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                          settings.oilWetLook
                            ? 'bg-[#1f6feb] text-white'
                            : 'bg-[#24242c] text-[#989aa6] hover:text-white'
                        }`}
                      >
                        {settings.oilWetLook ? 'Wet: On' : 'Wet: Off'}
                      </button>
                    )}
                    {settings.wetLightAngle !== 0 && !settings.canvasWetLook && (
                      <button
                        type="button"
                        onClick={() => updateSetting('wetLightAngle', 0)}
                        className="px-1.5 py-0.5 rounded bg-[#24242c] hover:bg-[#31313d] text-[9.5px] font-semibold text-[#7ab8ff] hover:text-white cursor-pointer whitespace-nowrap"
                      >
                        0° Top
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover(null)}
                      aria-label="Hide Oil Brush sliders"
                      className="p-1 rounded-md bg-[#24242c] hover:bg-[#31313d] text-[#989aa6] hover:text-white cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="pb-1.5 mb-1 border-b border-[#262a36]">
                  <div className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#7ab8ff] mb-1">
                    Bristle Brushes
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {OIL_BRISTLE_PRESETS.map((preset) => {
                      const active = settings.oilBristleStyle === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.hint}
                          onClick={() => {
                            setActiveBuiltIn(null);
                            setActiveSavedId(null);
                            setSettings((prev) => ({ ...prev, ...preset.patch }));
                          }}
                          className={`px-1 py-1 rounded border text-[9px] font-semibold truncate cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#1f6feb]/45 border-[#93c5fd] text-white'
                              : 'bg-[#23232c] border-[#31313d] text-[#a6a9b6] hover:text-white'
                          }`}
                        >
                          {preset.label.replace('Impasto ', '').replace('Split ', '').replace('Soft ', '').replace('Dry ', '').replace('Chisel ', '').replace('Palette ', '')}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <SliderControl
                  label="Brush Size"
                  value={settings.brush}
                  min={1}
                  max={25}
                  suffix="%"
                  onChange={(v) => updateSetting('brush', v)}
                />
                <SliderControl
                  label="Wet to Dry"
                  value={settings.dry}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('dry', v)}
                />
                <SliderControl
                  label="Dry Texture Scale"
                  value={settings.dryScale}
                  min={25}
                  max={300}
                  step={5}
                  suffix="%"
                  onChange={(v) => updateSetting('dryScale', v)}
                />
                <SliderControl
                  label="Stroke Light Direction"
                  value={settings.wetLightAngle}
                  min={-180}
                  max={180}
                  step={5}
                  suffix="°"
                  disabled={settings.canvasWetLook}
                  onChange={(v) => updateSetting('wetLightAngle', v)}
                />
                <SliderControl
                  label="Oil Highlight Intensity"
                  value={settings.wetLightIntensity}
                  min={0}
                  max={200}
                  step={5}
                  suffix="%"
                  disabled={settings.canvasWetLook}
                  onChange={(v) => updateSetting('wetLightIntensity', v)}
                />
                <SliderControl
                  label="Bristle Color Jitter"
                  value={settings.oilBristleColorVar}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('oilBristleColorVar', v)}
                />
                <SliderControl
                  label="Stroke Color Jitter"
                  value={settings.oilStrokeColorVar}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('oilStrokeColorVar', v)}
                />
                <SwitchControl
                  label="Accumulate Real"
                  description="Deplete oil load from thick impasto to scumble"
                  checked={settings.accumulateReal}
                  onChange={(v) => updateSetting('accumulateReal', v)}
                />
              </DraggablePanel>
            )}

          {!transformSession &&
            !(isPhoneLandscape && selection) &&
            activeTuningPopover === 'gouachePro' && (
              <DraggablePanel
                panelId="tuning:gouachePro"
                className="w-[310px] max-w-[92%] max-h-[56dvh] overflow-y-auto studio-scroll-panel px-3 py-2 rounded-xl bg-[#1a1513]/95 border border-[#b85d3b]/55 shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                <div data-drag-handle="true" className="flex items-center justify-between gap-1.5 mb-1 cursor-grab active:cursor-grabbing touch-none">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Paintbrush className="w-3.5 h-3.5 text-[#f2b594] shrink-0" />
                    <span className="text-[11px] font-semibold text-[#fff1e6] truncate">
                      Gouache Paint Pro
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateSetting('gouachePro', !settings.gouachePro)}
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                        settings.gouachePro
                          ? 'bg-[#b85d3b] text-white'
                          : 'bg-[#2a221f] text-[#b4a096] hover:text-white'
                      }`}
                    >
                      {settings.gouachePro ? 'Pro: On' : 'Pro: Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover(null)}
                      aria-label="Hide Gouache Paint Pro sliders"
                      className="p-1 rounded-md bg-[#2a221f] hover:bg-[#3a2d27] text-[#b4a096] hover:text-white cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="pb-1.5 mb-1 border-b border-[#3a2820]">
                  <div className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#f2b594] mb-1">
                    Still-Life Gouache Brushes
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {GOUACHE_PRO_PRESETS.map((preset) => {
                      const active = settings.gouacheProStyle === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.hint}
                          onClick={() => {
                            setActiveBuiltIn(null);
                            setActiveSavedId(null);
                            setSettings((prev) => ({ ...prev, ...preset.patch, gouachePro: true }));
                          }}
                          className={`px-1.5 py-1 rounded border text-[9.5px] font-semibold truncate cursor-pointer transition-colors ${
                            preset.id === 'heavyStroke' ? 'col-span-3' : ''
                          } ${
                            active
                              ? 'bg-[#b85d3b]/55 border-[#f2b594] text-[#fff5ee]'
                              : 'bg-[#261e1b] border-[#3d2d26] text-[#c7b3a8] hover:text-white'
                          }`}
                        >
                          {preset.id === 'heavyStroke' ? 'Heavy Stroke · Lasso & Brushes' : preset.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {settings.gouacheProStyle === 'heavyStroke' && (
                  <div className="space-y-1 pb-1 border-b border-[#3b261e]/80">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[9.5px] font-semibold text-[#f2b594] truncate">
                        Alpha: {HEAVY_STROKE_ALPHAS[clamp(settings.heavyStrokeAlpha, 0, HEAVY_STROKE_ALPHAS.length - 1)]?.name ?? 'Primary'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const max = HEAVY_STROKE_ALPHAS.length - 1;
                          const next = 1 + Math.floor(Math.random() * max);
                          updateSetting('heavyStrokeAlpha', next === settings.heavyStrokeAlpha ? (next % max) + 1 : next);
                        }}
                        className="px-1.5 py-0.5 rounded bg-[#b85d3b]/40 border border-[#f2b594]/50 text-[9px] font-semibold text-[#fff1e6] hover:bg-[#b85d3b]/60 cursor-pointer"
                      >
                        Random
                      </button>
                    </div>
                    <SliderControl
                      label="Alpha Randomize"
                      value={settings.heavyStrokeAlpha}
                      min={0}
                      max={HEAVY_STROKE_ALPHAS.length - 1}
                      step={1}
                      onChange={(v) => updateSetting('heavyStrokeAlpha', Math.round(v))}
                    />
                  </div>
                )}
                <SliderControl
                  label="Brush Size"
                  value={settings.brush}
                  min={1}
                  max={25}
                  suffix="%"
                  onChange={(v) => updateSetting('brush', v)}
                />
                <SliderControl
                  label="Water / Cream Flow"
                  value={settings.gouacheProFlow}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('gouacheProFlow', v)}
                />
                <SliderControl
                  label="Underlayer Reactivation"
                  value={settings.gouacheProReactivate}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('gouacheProReactivate', v)}
                />
                <SliderControl
                  label="Matte Chalk Opacity"
                  value={settings.gouacheProChalk}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('gouacheProChalk', v)}
                />
                <SliderControl
                  label="Paper Tooth Catch"
                  value={settings.gouacheProTooth}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('gouacheProTooth', v)}
                />
                <SliderControl
                  label="Bristle Color Jitter"
                  value={settings.oilBristleColorVar}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('oilBristleColorVar', v)}
                />
                <SliderControl
                  label="Stroke Color Jitter"
                  value={settings.oilStrokeColorVar}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('oilStrokeColorVar', v)}
                />
                <SliderControl
                  label="Wet to Dry"
                  value={settings.dry}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('dry', v)}
                />
                <SliderControl
                  label="Dry Texture Scale"
                  value={settings.dryScale}
                  min={25}
                  max={300}
                  step={5}
                  suffix="%"
                  onChange={(v) => updateSetting('dryScale', v)}
                />
                <SliderControl
                  label="Opacity"
                  value={settings.opacity}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('opacity', v)}
                />
              </DraggablePanel>
            )}

          {!transformSession &&
            !(isPhoneLandscape && selection) &&
            activeTuningPopover === 'oilPro' && (
              <DraggablePanel
                panelId="tuning:oilPro"
                className="w-[310px] max-w-[92%] max-h-[56dvh] overflow-y-auto studio-scroll-panel px-3 py-2 rounded-xl bg-[#1a150f]/95 border border-[#d97706]/55 shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                <div data-drag-handle="true" className="flex items-center justify-between gap-1.5 mb-1 cursor-grab active:cursor-grabbing touch-none">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Droplets className="w-3.5 h-3.5 text-[#fbbf24] shrink-0" />
                    <span className="text-[11px] font-semibold text-[#fef3c7] truncate">
                      Oil Pro
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateSetting('oilPro', !settings.oilPro)}
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                        settings.oilPro
                          ? 'bg-[#b45309] text-white'
                          : 'bg-[#2a2219] text-[#c7b093] hover:text-white'
                      }`}
                    >
                      {settings.oilPro ? 'Oil: On' : 'Oil: Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover(null)}
                      aria-label="Hide Oil Pro sliders"
                      className="p-1 rounded-md bg-[#2a2219] hover:bg-[#3a2d20] text-[#c7b093] hover:text-white cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="pb-1.5 mb-1 border-b border-[#402c16]">
                  <div className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#fbbf24] mb-1">
                    Oil Brush Tips
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {OIL_PRO_PRESETS.map((preset) => {
                      const active = settings.oilProStyle === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.hint}
                          onClick={() => {
                            setActiveBuiltIn(null);
                            setActiveSavedId(null);
                            setSettings((prev) => ({ ...prev, ...preset.patch, oilPro: true }));
                          }}
                          className={`px-1.5 py-1 rounded border text-[9.5px] font-semibold truncate cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#b45309]/55 border-[#fbbf24] text-[#fef3c7]'
                              : 'bg-[#251d14] border-[#42301c] text-[#d6be9c] hover:text-white'
                          }`}
                        >
                          {preset.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <SliderControl
                  label="Brush Size"
                  value={settings.brush}
                  min={1}
                  max={25}
                  suffix="%"
                  onChange={(v) => updateSetting('brush', v)}
                />
                <SliderControl
                  label="Tip Splay & Flex"
                  value={settings.oilProSplay}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('oilProSplay', v)}
                />
                <SliderControl
                  label="Impasto Body"
                  value={settings.oilProBody}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('oilProBody', v)}
                />
                <SliderControl
                  label="Wet Color Mix"
                  value={settings.oilProMix}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('oilProMix', v)}
                />
                <SliderControl
                  label="Paint Load"
                  value={settings.oilProLoad}
                  min={10}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('oilProLoad', v)}
                />
                <SliderControl
                  label="Bristle Color Jitter"
                  value={settings.oilBristleColorVar}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('oilBristleColorVar', v)}
                />
                <SliderControl
                  label="Stroke Color Jitter"
                  value={settings.oilStrokeColorVar}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('oilStrokeColorVar', v)}
                />
                <SliderControl
                  label="Wet to Dry"
                  value={settings.dry}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('dry', v)}
                />
                <SliderControl
                  label="Opacity"
                  value={settings.opacity}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('opacity', v)}
                />
                <SwitchControl
                  label="Tip Visualizer"
                  checked={settings.showTipVisualizer !== false}
                  onChange={(v) => updateSetting('showTipVisualizer', v)}
                />
              </DraggablePanel>
            )}

          {!transformSession &&
            !(isPhoneLandscape && selection) &&
            activeTuningPopover === 'proBrush' && (
              <DraggablePanel
                panelId="tuning:proBrush"
                className="w-[310px] max-w-[92%] max-h-[56dvh] overflow-y-auto studio-scroll-panel px-3 py-2 rounded-xl bg-[#0f171e]/95 border border-[#38bdf8]/55 shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                <div data-drag-handle="true" className="flex items-center justify-between gap-1.5 mb-1 cursor-grab active:cursor-grabbing touch-none">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Sparkles className="w-3.5 h-3.5 text-[#7dd3fc] shrink-0" />
                    <span className="text-[11px] font-semibold text-[#e0f2fe] truncate">
                      Pro Brush Mode
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateSetting('proBrush', !settings.proBrush)}
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                        settings.proBrush
                          ? 'bg-[#0284c7] text-white'
                          : 'bg-[#1a2630] text-[#9ec5de] hover:text-white'
                      }`}
                    >
                      {settings.proBrush ? 'On' : 'Off'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover(null)}
                      aria-label="Hide Pro Brush controls"
                      className="p-1 rounded-md bg-[#1a2630] hover:bg-[#243543] text-[#9ec5de] hover:text-white cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="pb-1.5 mb-1 border-b border-[#1d394f]">
                  <div className="grid grid-cols-3 gap-1">
                    {PRO_BRUSH_PRESETS.map((preset) => {
                      const active = settings.proBrushTip === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={preset.hint}
                          onClick={() => {
                            setActiveBuiltIn(null);
                            setActiveSavedId(null);
                            setSettings((prev) => ({ ...prev, ...preset.patch, proBrush: true }));
                          }}
                          className={`px-1.5 py-1.5 rounded border text-[9.5px] font-semibold truncate cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#0284c7]/55 border-[#7dd3fc] text-[#e0f2fe]'
                              : 'bg-[#16222c] border-[#253b4d] text-[#9ec5de] hover:text-white'
                          }`}
                        >
                          {preset.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                  {settings.showTipVisualizer !== false && (
                    <div className="mt-1.5">
                      <TipVisualizer settings={settings} telemetry={pointerTelemetry} compact />
                    </div>
                  )}
                </div>
                <SwitchControl
                  label="Tip Visualizer"
                  checked={settings.showTipVisualizer !== false}
                  onChange={(v) => updateSetting('showTipVisualizer', v)}
                />
                <SliderControl
                  label="Brush Size"
                  value={settings.brush}
                  min={1}
                  max={25}
                  suffix="%"
                  onChange={(v) => updateSetting('brush', v)}
                />
                {settings.proBrushTip !== 'thinDetail' && (
                  <>
                    <SliderControl
                      label="Barrel Rotation"
                      value={settings.proBrushTipAngle}
                      min={0}
                      max={360}
                      suffix="°"
                      onChange={(v) => updateSetting('proBrushTipAngle', v)}
                    />
                    <SwitchControl
                      label="Stylus Barrel Roll"
                      checked={settings.proBrushBarrelRoll}
                      onChange={(v) => updateSetting('proBrushBarrelRoll', v)}
                    />
                    <SwitchControl
                      label="Tilt Azimuth Follow"
                      checked={settings.proBrushTiltFollow}
                      onChange={(v) => updateSetting('proBrushTiltFollow', v)}
                    />
                  </>
                )}
                {settings.proBrushTip === 'fanBarrel' && (
                  <SliderControl
                    label="Fan Tuft Split"
                    value={settings.proBrushSeparation}
                    min={0}
                    max={100}
                    suffix="%"
                    onChange={(v) => updateSetting('proBrushSeparation', v)}
                  />
                )}
                <SliderControl
                  label="Matte Chalk"
                  value={settings.proBrushChalk}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('proBrushChalk', v)}
                />
                <SliderControl
                  label="Flow & Load"
                  value={settings.proBrushFlow}
                  min={10}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('proBrushFlow', v)}
                />
                <SliderControl
                  label="Underlayer Mix"
                  value={settings.proBrushMix}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('proBrushMix', v)}
                />
                <SliderControl
                  label="Wet to Dry"
                  value={settings.dry}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('dry', v)}
                />
                <SliderControl
                  label="Opacity"
                  value={settings.opacity}
                  min={5}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('opacity', v)}
                />
              </DraggablePanel>
            )}

          {!transformSession &&
            !(isPhoneLandscape && selection) &&
            activeTuningPopover === 'lasso' && (
              <DraggablePanel
                panelId="tuning:lasso"
                className="w-[308px] max-w-[92%] max-h-[54dvh] overflow-y-auto studio-scroll-panel px-3 py-2 rounded-xl bg-[#19191e]/95 border border-[#4584f3]/45 shadow-[0_12px_32px_rgba(0,0,0,0.72)]"
              >
                <div data-drag-handle="true" className="flex items-center justify-between gap-1.5 mb-1 cursor-grab active:cursor-grabbing touch-none">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Lasso className="w-3.5 h-3.5 text-[#7ab8ff] shrink-0" />
                    <span className="text-[11px] font-semibold text-[#eceef2] truncate">
                      Lasso &amp; Edge Tuning
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setSettings((prev) => ({
                          ...prev,
                          proMode: !prev.proMode,
                          smudgeMode: !prev.proMode ? false : prev.smudgeMode,
                          oilSmudge: !prev.proMode ? false : prev.oilSmudge,
                          eraserMode: !prev.proMode ? false : prev.eraserMode,
                          washMode: !prev.proMode ? false : prev.washMode,
                          pureNoise: !prev.proMode ? false : prev.pureNoise,
                          hatchingCharcoal: !prev.proMode ? false : prev.hatchingCharcoal,
                          mixerLasso: !prev.proMode ? false : prev.mixerLasso,
                        }))
                      }
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                        settings.proMode && !settings.eraserMode && !settings.smudgeMode && !settings.oilSmudge
                          ? 'bg-[#d97706] text-white'
                          : 'bg-[#24242c] text-[#989aa6] hover:text-white'
                      }`}
                    >
                      {settings.proMode ? 'Pro: On' : 'Pro'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTuningPopover(null)}
                      aria-label="Hide Lasso & Edge sliders"
                      className="p-1 rounded-md bg-[#24242c] hover:bg-[#31313d] text-[#989aa6] hover:text-white cursor-pointer shrink-0"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="my-1 rounded-lg border border-[#2f3545] bg-[#15161c] px-2 py-1">
                  <div className="text-[9px] font-bold uppercase tracking-[0.08em] text-[#5eead4] pb-0.5 mb-0.5 border-b border-[#262833]">
                    FX
                  </div>
                  <SwitchControl
                    label="Pure Noise"
                    checked={settings.pureNoise}
                    onChange={(v) =>
                      setSettings((prev) => ({
                        ...prev,
                        pureNoise: v,
                        hatchingCharcoal: v ? false : prev.hatchingCharcoal,
                        mixerLasso: v ? false : prev.mixerLasso,
                        proMode: v ? false : prev.proMode,
                        washMode: v ? false : prev.washMode,
                        smudgeMode: v ? false : prev.smudgeMode,
                        oilSmudge: v ? false : prev.oilSmudge,
                      }))
                    }
                  />
                  {settings.pureNoise && (
                    <div className="pt-1 border-t border-[#262833] space-y-0.5">
                      <div className="flex flex-wrap gap-1 py-0.5">
                        {PURE_NOISE_PRESETS.map((np) => (
                          <button
                            key={np.id}
                            type="button"
                            onClick={() => updateSetting('pureNoisePreset', np.id)}
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer border ${
                              settings.pureNoisePreset === np.id
                                ? 'bg-[#0d9488] border-[#5eead4]/75 text-white'
                                : 'bg-[#23242d] border-[#333544] text-[#a9acb8] hover:text-white'
                            }`}
                          >
                            {np.label}
                          </button>
                        ))}
                      </div>
                      <SliderControl
                        label="Noise / Grain Size"
                        value={settings.pureNoiseSize}
                        min={1}
                        max={100}
                        onChange={(v) => updateSetting('pureNoiseSize', v)}
                      />
                      <SliderControl
                        label="Noise Spread / Distance"
                        value={settings.pureNoiseSpread}
                        min={0}
                        max={100}
                        suffix="%"
                        onChange={(v) => updateSetting('pureNoiseSpread', v)}
                      />
                      <SliderControl
                        label="Noise / Grain Density"
                        value={settings.pureNoiseDensity}
                        min={1}
                        max={100}
                        suffix="%"
                        onChange={(v) => updateSetting('pureNoiseDensity', v)}
                      />
                      <div className="pt-1 pb-0.5 flex items-center justify-between gap-2 border-t border-[#292931]">
                        <span className="text-[11px] font-medium text-[#d4d6de]">Falloff</span>
                        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-[#111216] border border-[#2b2d38]">
                          <button
                            type="button"
                            onClick={() => updateSetting('pureNoiseInward', false)}
                            className={`px-2 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer transition-colors ${
                              !settings.pureNoiseInward
                                ? 'bg-[#0d9488] text-white'
                                : 'text-[#989aa6] hover:text-white'
                            }`}
                          >
                            Created →
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSetting('pureNoiseInward', true)}
                            className={`px-2 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer transition-colors ${
                              settings.pureNoiseInward
                                ? 'bg-[#0d9488] text-white'
                                : 'text-[#989aa6] hover:text-white'
                            }`}
                          >
                            ← Closed
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                <div className="my-1 rounded-lg border border-[#3a322b] bg-[#161514] px-2 py-1">
                  <SwitchControl
                    label="Hatching Charcoal"
                    checked={settings.hatchingCharcoal}
                    onChange={(v) =>
                      setSettings((prev) => ({
                        ...prev,
                        hatchingCharcoal: v,
                        pureNoise: v ? false : prev.pureNoise,
                        mixerLasso: v ? false : prev.mixerLasso,
                        proMode: v ? false : prev.proMode,
                        washMode: v ? false : prev.washMode,
                        smudgeMode: v ? false : prev.smudgeMode,
                        oilSmudge: v ? false : prev.oilSmudge,
                      }))
                    }
                  />
                  {settings.hatchingCharcoal && (
                    <div className="pt-1 border-t border-[#2b2722] space-y-0.5">
                      <SliderControl
                        label="Hatch Line Density"
                        value={settings.hatchDensity}
                        min={10}
                        max={100}
                        suffix="%"
                        onChange={(v) => updateSetting('hatchDensity', v)}
                      />
                      <SliderControl
                        label="Stroke Spacing"
                        value={settings.hatchSpacing}
                        min={10}
                        max={200}
                        suffix="%"
                        onChange={(v) => updateSetting('hatchSpacing', v)}
                      />
                      <SliderControl
                        label="Stroke Curve"
                        value={settings.hatchCurve}
                        min={-100}
                        max={100}
                        suffix="%"
                        centerZero
                        onResetCenter={() => updateSetting('hatchCurve', 0)}
                        onChange={(v) => updateSetting('hatchCurve', v)}
                      />
                      <SliderControl
                        label="Hatch Line Weight"
                        value={settings.hatchWeight}
                        min={10}
                        max={100}
                        suffix="%"
                        onChange={(v) => updateSetting('hatchWeight', v)}
                      />
                      <SliderControl
                        label="Spiky End Overhang"
                        value={settings.hatchExtend}
                        min={0}
                        max={100}
                        suffix="%"
                        onChange={(v) => updateSetting('hatchExtend', v)}
                      />
                      <SliderControl
                        label="Cross-Hatch Depth"
                        value={settings.hatchCross}
                        min={0}
                        max={100}
                        suffix="%"
                        onChange={(v) => updateSetting('hatchCross', v)}
                      />
                    </div>
                  )}
                </div>
                <SwitchControl
                  label="Instant Fill on Release"
                  checked={settings.instant}
                  onChange={(v) => updateSetting('instant', v)}
                />
                <SliderControl
                  label="Smooth Selection"
                  value={settings.smooth}
                  min={0}
                  max={40}
                  suffix="px"
                  onChange={(v) => updateSetting('smooth', v)}
                />
                <SliderControl
                  label="Edge Wobble"
                  value={settings.wobble}
                  min={0}
                  max={20}
                  onChange={(v) => updateSetting('wobble', v)}
                />
                <SliderControl
                  label="Dryness Edge"
                  value={settings.edge}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('edge', v)}
                />
                <SwitchControl
                  label="Organic Dryness Edge"
                  description="Off keeps classic blocky edges; On uses organic woven-canvas edges & heel moat"
                  checked={settings.organicDryEdge}
                  onChange={(v) => updateSetting('organicDryEdge', v)}
                />
                <SliderControl
                  label="Edge Jitter"
                  value={settings.edgeJitter}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('edgeJitter', v)}
                />
                <SliderControl
                  label="Edge Jitter Spacing"
                  value={settings.edgeJitterSpacing}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('edgeJitterSpacing', v)}
                />
                <SliderControl
                  label="Edge Fade (Pressure)"
                  value={settings.lassoEdgeFade}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('lassoEdgeFade', v)}
                />
                <SliderControl
                  label="Edge Fade Blur Distance"
                  value={settings.lassoEdgeFadeDist}
                  min={5}
                  max={220}
                  suffix="px"
                  onChange={(v) => updateSetting('lassoEdgeFadeDist', v)}
                />
                <SliderControl
                  label="Edge Blur"
                  value={settings.blur}
                  min={0}
                  max={100}
                  suffix="px"
                  onChange={(v) => updateSetting('blur', v)}
                />
                <SliderControl
                  label="Edge Blur Noise"
                  value={settings.edgeBlurNoise}
                  min={0}
                  max={100}
                  suffix="%"
                  onChange={(v) => updateSetting('edgeBlurNoise', v)}
                />
              </DraggablePanel>
            )}

          {/* Floating Selection Action Pill in narrow Photoshop Landscape when Instant Fill is Off */}
          {isPhoneLandscape && !isPhoneUi && selection && !transformSession && (
            <div
              style={{ bottom: 'calc(10px + env(safe-area-inset-bottom, 0px))' }}
              className="absolute left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-[#19191e]/95 border border-[#343442] shadow-xl"
            >
              <button
                type="button"
                disabled={isRendering}
                onClick={() => void applySelection(selection)}
                className={`h-[30px] px-3 rounded-lg disabled:opacity-50 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                  settings.eraserMode && selection.mode !== 'smudge'
                    ? 'bg-[#d94848] hover:bg-[#e55a5a]'
                    : selection.mode === 'smudge' || settings.smudgeMode || settings.oilSmudge
                    ? 'bg-[#c9812e] hover:bg-[#dc933d]'
                    : settings.mixerLasso && !settings.proMode
                    ? 'bg-[#9333ea] hover:bg-[#a855f7]'
                    : settings.washMode && !settings.proMode
                    ? 'bg-[#0284c7] hover:bg-[#0ea5e9]'
                    : 'bg-[#4584f3] hover:bg-[#5b96f8]'
                }`}
              >
                {isRendering
                  ? settings.eraserMode && selection.mode !== 'smudge'
                    ? 'Erasing...'
                    : selection.mode === 'smudge' || settings.smudgeMode || settings.oilSmudge
                    ? settings.oilSmudge
                      ? settings.oilMix
                        ? settings.oilBristleStyle === 'knife'
                          ? 'Mix Knife...'
                          : 'Oil Mixing...'
                        : 'Oil Smudging...'
                      : 'Smudging...'
                    : settings.mixerLasso && !settings.proMode
                    ? 'Mixing Noise...'
                    : 'Painting...'
                  : settings.eraserMode && selection.mode !== 'smudge'
                  ? 'Erase Selection'
                  : selection.mode === 'smudge' || settings.smudgeMode || settings.oilSmudge
                  ? settings.oilSmudge
                    ? settings.oilMix
                      ? settings.oilBristleStyle === 'knife'
                        ? 'Mix Knife'
                        : 'Oil Mix'
                      : 'Oil Smudge'
                    : 'Smudge Selection'
                  : settings.washMode && !settings.proMode
                  ? 'Wash Selection'
                  : settings.pureNoise && !settings.proMode
                  ? 'Noise Fill'
                  : settings.hatchingCharcoal && !settings.proMode
                  ? 'Hatch Fill'
                  : settings.mixerLasso && !settings.proMode
                  ? 'Mix Noise'
                  : 'Fill Selection'}
              </button>
              {!isPhotoshopHost && animationMode && (
                <button
                  type="button"
                  onClick={() => handleConvertSelectionToShape(selection, true, true)}
                  title="Convert Lasso / Selection into editable Liquid Shape"
                  className="h-[30px] px-2.5 rounded-lg bg-[#0d9488] hover:bg-[#14b8a6] text-white inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                >
                  <Droplets className="w-3.5 h-3.5" />
                  <span>Make Liquid</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleLiftSelectionToTransform(selection)}
                className="h-[30px] px-2.5 rounded-lg bg-[#2a2a33] hover:bg-[#353540] text-[#d4d6de] inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap cursor-pointer"
              >
                <Move className="w-3.5 h-3.5" />
                <span>Move</span>
              </button>
              <button
                type="button"
                onClick={handleCopyShape}
                className="h-[30px] px-2.5 rounded-lg bg-[#2a2a33] hover:bg-[#353540] text-[#d4d6de] inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap cursor-pointer"
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </button>
              <button
                type="button"
                onClick={() => setSelection(null)}
                className="h-[30px] px-2.5 rounded-lg bg-[#2a2a33] hover:bg-[#353540] text-[#d4d6de] text-[11px] font-medium whitespace-nowrap cursor-pointer"
              >
                Clear
              </button>
            </div>
          )}
        </main>

        {isTabletDesktop && !animationMode && !swapSides && desktopSettingsPanel}

        {/* Dedicated Right Layers + Dynamic Rig/Brush Inspector Dock in Animation Mode */}
        {!isPhotoshopHost && animationMode && isTabletDesktop && (
          <aside
            aria-label="Layers and Dynamic Selection Inspector"
            className="w-[278px] lg:w-[294px] shrink-0 bg-[#17171d] border-l border-[#292933] flex flex-col min-h-0 z-10"
          >
            <div className="px-2.5 py-1.5 border-b border-[#292933] flex items-center justify-between gap-1 shrink-0">
              <div className="grid grid-cols-2 gap-1 flex-1 bg-[#121217] p-0.5 rounded-lg border border-[#282934]">
                <button
                  type="button"
                  onClick={() => setAnimRightDockTab('rig')}
                  className={`h-[24px] rounded-md text-[10.5px] font-semibold cursor-pointer transition-colors ${
                    animRightDockTab === 'rig'
                      ? 'bg-[#4584f3] text-white'
                      : 'text-[#989aa6] hover:text-white'
                  }`}
                >
                  Rig &amp; Selection
                </button>
                <button
                  type="button"
                  onClick={() => setAnimRightDockTab('brush')}
                  className={`h-[24px] rounded-md text-[10.5px] font-semibold cursor-pointer transition-colors ${
                    animRightDockTab === 'brush'
                      ? 'bg-[#4584f3] text-white'
                      : 'text-[#989aa6] hover:text-white'
                  }`}
                >
                  Paint Tuning
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-2.5 space-y-2.5">
              {animRightDockTab === 'rig' ? (
                <>
                  {renderRigInspector()}
                  <LayersPanel
                    layers={layers}
                    activeLayerId={activeLayerId}
                    paperVisible={paperVisible}
                    canvasTextureEnabled={canvasTextureEnabled}
                    canvasTextureScale={canvasTextureScale}
                    wetPaper={wetPaper}
                    paperUnderpaint={paperUnderpaint}
                    paperUnderpaintColor={paperUnderpaintColor}
                    activeColorHex={rgbToHex(fgColor)}
                    layerBindings={rigState.layerBindings}
                    layerEffects={rigState.layerEffects}
                    bones={rigState.bones}
                    onSelectLayer={(id) => {
                      if (id !== activeLayerId) setTransformSession(null);
                      activeLayerIdRef.current = id;
                      setActiveLayerId(id);
                    }}
                    onAddLayer={handleAddLayer}
                    onDeleteLayer={handleDeleteLayer}
                    onToggleVisible={(id) =>
                      setLayers((prev) => {
                        const next = prev.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l));
                        layersRef.current = next;
                        return next;
                      })
                    }
                    onToggleClipped={(id) =>
                      setLayers((prev) => {
                        const next = prev.map((l, idx) =>
                          l.id === id && idx > 0 ? { ...l, clipped: !l.clipped } : l
                        );
                        layersRef.current = next;
                        return next;
                      })
                    }
                    onToggleLockAlpha={(id) =>
                      setLayers((prev) => {
                        const next = prev.map((l) =>
                          l.id === id ? { ...l, lockedAlpha: !l.lockedAlpha } : l
                        );
                        layersRef.current = next;
                        return next;
                      })
                    }
                    onChangeOpacity={(id, opacity) =>
                      setLayers((prev) => {
                        const next = prev.map((l) => (l.id === id ? { ...l, opacity } : l));
                        layersRef.current = next;
                        return next;
                      })
                    }
                    onMoveLayer={handleMoveLayer}
                    onMergeDown={handleMergeDown}
                    onTogglePaper={() => setPaperVisible((v) => !v)}
                    onToggleCanvasTexture={() => setCanvasTextureEnabled((v) => !v)}
                    onChangeCanvasTextureScale={(s) =>
                      setCanvasTextureScale(clamp(Math.round(s), 40, 300))
                    }
                    onToggleWetPaper={() => setWetPaper((v) => !v)}
                    onChangePaperUnderpaint={(v) => setPaperUnderpaint(clamp(Math.round(v), 0, 100))}
                    onChangePaperUnderpaintColor={(hex) => setPaperUnderpaintColor(hex)}
                  />
                </>
              ) : (
                <>
                  {renderTabBody('paint')}
                  {renderTabBody('brush')}
                  {renderTabBody('spen')}
                </>
              )}
            </div>
          </aside>
        )}

        {isPhoneLandscape && !swapSides && phoneLandscapeSidePanel}
      </div>

      {/* ANIMATION STUDIO TIMELINE & TRANSPORT (hidden on Photoshop host) */}
      {!isPhotoshopHost && animationMode && (
        <AnimationTimeline
          ref={animTimelineRef}
          frames={animFrames}
          activeFrameIndex={activeAnimFrameIdx}
          selectedFrameIndices={selectedAnimFrames}
          multiSelectMode={multiSelectFramesMode}
          onToggleMultiSelectMode={() => setMultiSelectFramesMode((v) => !v)}
          onSelectFrameCard={handleSelectAnimFrameCard}
          onMoveFramesBlock={handleMoveAnimFramesBlock}
          onCopyFrames={() => handleCopySelectedFrames()}
          onPasteFrames={(placement, targetIdx) => handlePasteFrames(placement, targetIdx)}
          canPasteFrames={canPasteFrames}
          onDeleteSelectedFrames={() => handleDeleteSelectedFrames()}
          playbackRange={animPlaybackRange}
          effectivePlaybackRange={effectiveAnimPlayRange}
          onClearPlaybackRange={() => {
            animPlaybackRangeRef.current = null;
            setAnimPlaybackRange(null);
            flashPenStatus('Playback returned to auto visible-frames range');
          }}
          docW={docSize.w}
          docH={docSize.h}
          fps={animFps}
          loop={animLoop}
          isPlaying={animIsPlaying}
          onionSkin={onionSkinSettings}
          isPhoneUi={isPhoneUi}
          isPhoneLandscape={isPhoneLandscape}
          canPasteShape={canPasteShape}
          exportBusy={animExportBusy}
          exportProgress={animExportProgress}
          rigState={rigState}
          autoKeyframe={autoKeyframe}
          onToggleAutoKeyframe={() => setAutoKeyframe((v) => !v)}
          onCreateKeySpan={handleCreateKeySpan}
          onHoldToFrame={handleHoldDrawingToCurrentFrame}
          onSetTimelineLength={handleSetTimelineLength}
          onMoveKeyframe={handleMoveKeyframe}
          tracks={animTracks}
          activeTrackId={activeAnimTrackId}
          onSelectTrack={handleSelectAnimTrack}
          onAddTrack={handleAddAnimTrack}
          onDeleteTrack={handleDeleteAnimTrack}
          onToggleTrackVisible={handleToggleAnimTrackVisible}
          onMoveTrack={handleMoveAnimTrack}
          onSelectFrame={handleSelectAnimFrame}
          onScrubFrame={handleSelectAnimFrame}
          onStepFrame={handleStepAnimFrame}
          onTogglePlay={handleToggleAnimPlay}
          onToggleLoop={() => setAnimLoop((v) => !v)}
          onChangeFps={(nextFps) => setAnimFps(clamp(Math.round(nextFps), 1, 30))}
          onChangeOnionSkin={handleChangeOnionSkin}
          onAddBlankFrame={handleAddBlankAnimFrame}
          onDuplicateFrame={handleDuplicateAnimFrame}
          onCopyShape={handleCopyShape}
          onPasteShapeInPlace={handlePasteShapeInPlace}
          onDeleteFrame={handleDeleteAnimFrame}
          onClearFrame={handleClearAnimFrame}
          onMoveFrame={handleMoveAnimFrame}
          onChangeHoldFrames={handleChangeAnimHoldFrames}
          onImportFromPaintStudio={handleImportPaintIntoFrame}
          onExportAnimation={(fmt) => void handleExportAnimation(fmt)}
          onAddBoneKeyframe={handleAddBoneKeyframe}
          onDeleteBoneKeyframe={handleDeleteBoneKeyframe}
          onCycleBoneInterpolation={handleCycleBoneInterpolation}
          onAddVectorKeyframe={handleAddVectorKeyframe}
          onDeleteVectorKeyframe={handleDeleteVectorKeyframe}
          onAddPuppetKeyframe={handleAddPuppetKeyframe}
          onDeletePuppetKeyframe={handleDeletePuppetKeyframe}
        />
      )}

      {/* NARROW PHOTOSHOP PORTRAIT ONLY: Bottom Dock Below Canvas (phones use PhoneStudioHud) */}
      {isPhonePortrait && !isPhoneUi && (
        <footer
          style={{
            paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            paddingLeft: 'env(safe-area-inset-left, 0px)',
            paddingRight: 'env(safe-area-inset-right, 0px)',
          }}
          className={`bg-[#19191e] border-t border-[#292931] z-20 ${
            isPsCanvasMinimized ? 'flex-1 min-h-0 flex flex-col justify-end' : 'shrink-0'
          }`}
        >
          {isPsCanvasMinimized && !mobileBottomTab && (
            <div className="flex-1 min-h-0 flex items-center justify-between px-3 py-1.5 bg-[#131317] border-b border-[#25252e]">
              <span className="text-[10.5px] text-[#989aa6]">
                Canvas minimized · Open a tab or restore
              </span>
              <button
                type="button"
                onClick={togglePsCanvasMinimized}
                className="h-[22px] px-2 rounded bg-[#4584f3] hover:bg-[#5b96f8] text-white text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Maximize2 className="w-3 h-3" />
                <span>Show Canvas</span>
              </button>
            </div>
          )}
          {mobileBottomTab && (
            <div
              className={`border-b border-[#292931] bg-[#16161b] ${
                isPsCanvasMinimized ? 'flex-1 min-h-0 flex flex-col' : ''
              }`}
            >
              <div className="px-2.5 py-1 border-b border-[#25252e] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-semibold text-[#eceef2] truncate">
                    {activeMobileMeta?.title}
                  </span>
                  {lastAutoDeg !== null && mobileBottomTab === 'brush' && (
                    <span className="px-1.5 py-0.5 rounded bg-[#2a2a33] text-[10px] font-mono tabular-nums text-[#989aa6]">
                      {lastAutoDeg}°
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleResetSettings}
                    title="Reset brush settings"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#26262e] hover:bg-[#31313c] text-[10px] text-[#d4d6de] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileBottomTab(null)}
                    aria-label="Collapse panel"
                    className="p-1 rounded-md bg-[#26262e] text-[#989aa6] hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>

              <div
                className={`${
                  isPsCanvasMinimized ? 'flex-1 min-h-0 flex' : 'max-h-[34dvh] flex'
                }`}
              >
                <StylusScrollArea
                  contentClassName="p-2"
                  railAriaLabel="Scroll mobile settings panel"
                >
                  {renderTabBody(mobileBottomTab)}
                </StylusScrollArea>
              </div>
            </div>
          )}

          <nav
            aria-label="Phone Studio Settings Tabs"
            className={`px-1.5 ${isPhoneUi ? 'h-[38px]' : 'h-[46px]'} grid grid-cols-5 gap-1 items-center`}
          >
            {mobileTabs.map((tab) => {
              const isOpen = mobileBottomTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMobileBottomTab((prev) => (prev === tab.id ? null : tab.id))}
                  title={tab.title}
                  aria-expanded={isOpen}
                  className={`${isPhoneUi ? 'h-[30px]' : 'h-[36px]'} rounded-lg flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                    isOpen
                      ? 'bg-[#4584f3] text-white'
                      : 'text-[#989aa6] hover:text-white hover:bg-[#24242d]'
                  }`}
                >
                  {tab.icon}
                  <span className={`${isPhoneUi ? 'text-[8.5px]' : 'text-[9.5px]'} font-medium leading-none`}>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        </footer>
      )}

      {/* New Canvas Size Modal */}
      {newCanvasOpen && (
        <div
          style={{
            paddingTop: 'max(16px, env(safe-area-inset-top, 0px))',
            paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))',
            paddingLeft: 'max(16px, env(safe-area-inset-left, 0px))',
            paddingRight: 'max(16px, env(safe-area-inset-right, 0px))',
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65"
        >
          <div className="w-full max-w-sm bg-[#1c1c22] border border-[#343440] rounded-xl p-4 shadow-2xl">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[14px] font-semibold text-white">New Canvas</h2>
              <button
                type="button"
                onClick={() => setNewCanvasOpen(false)}
                aria-label="Close modal"
                className="p-1 text-[#989aa6] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-[#989aa6] mb-3">
              Choose dimensions for a fresh cold-press gouache canvas.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {CANVAS_SIZES.map((sz) => (
                <button
                  key={sz.label}
                  type="button"
                  onClick={() => handleNewCanvas(sz.w, sz.h)}
                  className="p-2.5 rounded-lg bg-[#24242b] hover:bg-[#2e2e38] border border-[#343440] text-left cursor-pointer transition-colors"
                >
                  <div className="text-[12px] font-semibold text-white">{sz.label}</div>
                  <div className="text-[10px] font-mono tabular-nums text-[#989aa6] mt-0.5">
                    {sz.w} × {sz.h}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Resize Canvas Modal */}
      {resizeCanvasOpen && (
        <div
          style={{
            paddingTop: 'max(16px, env(safe-area-inset-top, 0px))',
            paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))',
            paddingLeft: 'max(16px, env(safe-area-inset-left, 0px))',
            paddingRight: 'max(16px, env(safe-area-inset-right, 0px))',
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65"
          onClick={(e) => {
            if (e.target === e.currentTarget) setResizeCanvasOpen(false);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsedW = parseInt(resizeW, 10);
              const parsedH = parseInt(resizeH, 10);
              if (Number.isFinite(parsedW) && Number.isFinite(parsedH)) {
                handleResizeCanvas(parsedW, parsedH, resizeMode, resizeAnchor);
              }
            }}
            className="w-full max-w-sm bg-[#1c1c22] border border-[#343440] rounded-xl p-4 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-2">
              <div>
                <h2 className="text-[14px] font-semibold text-white">Resize Canvas</h2>
                <p className="text-[10px] font-mono tabular-nums text-[#989aa6]">
                  Current: {docSize.w} × {docSize.h} px
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResizeCanvasOpen(false)}
                aria-label="Close modal"
                className="p-1 text-[#989aa6] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-end gap-2 mt-3">
              <label className="flex-1 min-w-0">
                <span className="block text-[10px] uppercase tracking-wider text-[#989aa6] mb-1">
                  Width (px)
                </span>
                <input
                  type="number"
                  min={64}
                  max={4096}
                  step={1}
                  value={resizeW}
                  onChange={(e) => {
                    const val = e.target.value;
                    setResizeW(val);
                    const n = parseInt(val, 10);
                    if (resizeKeepAspect && Number.isFinite(n) && n > 0) {
                      setResizeH(String(clamp(Math.round(n / Math.max(0.05, resizeRatioRef.current)), 64, 4096)));
                    }
                  }}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#24242b] border border-[#343440] focus:border-[#4584f3] focus:outline-none text-[13px] font-mono tabular-nums text-white"
                />
              </label>

              <button
                type="button"
                onClick={() => {
                  const next = !resizeKeepAspect;
                  if (next) {
                    const curW = parseInt(resizeW, 10);
                    const curH = parseInt(resizeH, 10);
                    if (Number.isFinite(curW) && Number.isFinite(curH) && curW > 0 && curH > 0) {
                      resizeRatioRef.current = curW / curH;
                    }
                  }
                  setResizeKeepAspect(next);
                }}
                title={resizeKeepAspect ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                aria-label={resizeKeepAspect ? 'Unlock aspect ratio' : 'Lock aspect ratio'}
                className={`h-9 w-9 shrink-0 rounded-lg border inline-flex items-center justify-center cursor-pointer transition-colors ${
                  resizeKeepAspect
                    ? 'bg-[#4584f3]/20 border-[#4584f3]/70 text-[#8ab4ff]'
                    : 'bg-[#24242b] border-[#343440] text-[#7c7f8c] hover:text-white'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
              </button>

              <label className="flex-1 min-w-0">
                <span className="block text-[10px] uppercase tracking-wider text-[#989aa6] mb-1">
                  Height (px)
                </span>
                <input
                  type="number"
                  min={64}
                  max={4096}
                  step={1}
                  value={resizeH}
                  onChange={(e) => {
                    const val = e.target.value;
                    setResizeH(val);
                    const n = parseInt(val, 10);
                    if (resizeKeepAspect && Number.isFinite(n) && n > 0) {
                      setResizeW(String(clamp(Math.round(n * resizeRatioRef.current), 64, 4096)));
                    }
                  }}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#24242b] border border-[#343440] focus:border-[#4584f3] focus:outline-none text-[13px] font-mono tabular-nums text-white"
                />
              </label>

              <button
                type="button"
                onClick={() => {
                  const prevW = resizeW;
                  const prevH = resizeH;
                  setResizeW(prevH);
                  setResizeH(prevW);
                  const nw = parseInt(prevH, 10);
                  const nh = parseInt(prevW, 10);
                  if (Number.isFinite(nw) && Number.isFinite(nh) && nw > 0 && nh > 0) {
                    resizeRatioRef.current = nw / nh;
                  }
                }}
                title="Swap width and height"
                aria-label="Swap width and height"
                className="h-9 w-9 shrink-0 rounded-lg bg-[#24242b] hover:bg-[#2e2e38] border border-[#343440] text-[#c7cad4] hover:text-white inline-flex items-center justify-center cursor-pointer transition-colors"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 mt-3">
              <button
                type="button"
                onClick={() => setResizeMode('scale')}
                className={`h-8 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                  resizeMode === 'scale'
                    ? 'bg-[#4584f3]/20 border-[#4584f3] text-white'
                    : 'bg-[#24242b] border-[#343440] text-[#989aa6] hover:text-white'
                }`}
              >
                Scale Artwork
              </button>
              <button
                type="button"
                onClick={() => setResizeMode('canvas')}
                className={`h-8 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                  resizeMode === 'canvas'
                    ? 'bg-[#4584f3]/20 border-[#4584f3] text-white'
                    : 'bg-[#24242b] border-[#343440] text-[#989aa6] hover:text-white'
                }`}
              >
                Resize Bounds
              </button>
            </div>

            {resizeMode === 'canvas' && (
              <div className="mt-2.5 flex items-center justify-between gap-3 rounded-lg bg-[#24242b] border border-[#343440] px-3 py-2">
                <div className="text-[11px] text-[#b4b9c8]">
                  <div className="font-medium text-white">Anchor Artwork</div>
                  <div className="text-[10px] text-[#8f93a0]">Keeps pixels at 1:1 scale</div>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'] as const).map((pos) => (
                    <button
                      key={pos}
                      type="button"
                      onClick={() => setResizeAnchor(pos)}
                      aria-label={`Anchor ${pos}`}
                      className={`w-5 h-5 rounded border flex items-center justify-center cursor-pointer transition-colors ${
                        resizeAnchor === pos
                          ? 'bg-[#4584f3] border-[#4584f3]'
                          : 'bg-[#1c1c22] border-[#3a3a48] hover:border-[#6a6f82]'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          resizeAnchor === pos ? 'bg-white' : 'bg-[#6c7080]'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-3">
              <div className="text-[10px] uppercase tracking-wider text-[#989aa6] mb-1.5">
                Quick Presets
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {CANVAS_SIZES.map((sz) => (
                  <button
                    key={sz.label}
                    type="button"
                    onClick={() => {
                      setResizeW(String(sz.w));
                      setResizeH(String(sz.h));
                      resizeRatioRef.current = sz.w / Math.max(1, sz.h);
                    }}
                    className={`px-2 py-1.5 rounded-lg border text-left cursor-pointer transition-colors ${
                      parseInt(resizeW, 10) === sz.w && parseInt(resizeH, 10) === sz.h
                        ? 'bg-[#4584f3]/20 border-[#4584f3]/80 text-white'
                        : 'bg-[#24242b] hover:bg-[#2e2e38] border-[#343440]'
                    }`}
                  >
                    <div className="text-[11px] font-medium text-white leading-tight">{sz.label}</div>
                    <div className="text-[9.5px] font-mono tabular-nums text-[#989aa6]">
                      {sz.w} × {sz.h}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 mt-4">
              <button
                type="button"
                onClick={() => setResizeCanvasOpen(false)}
                className="h-9 px-3.5 rounded-lg bg-[#24242b] hover:bg-[#2e2e38] border border-[#343440] text-[12px] font-medium text-[#c7cad4] hover:text-white cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-[#4584f3] hover:bg-[#5792fa] text-[12px] font-semibold text-white cursor-pointer transition-colors inline-flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                Resize
              </button>
            </div>
          </form>
        </div>
      )}

      {/* iOS Safari Install Guide Modal */}
      {showIOSGuide && (
        <div
          style={{
            paddingTop: 'max(16px, env(safe-area-inset-top, 0px))',
            paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))',
            paddingLeft: 'max(16px, env(safe-area-inset-left, 0px))',
            paddingRight: 'max(16px, env(safe-area-inset-right, 0px))',
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65"
        >
          <div className="w-full max-w-sm bg-[#1c1c22] border border-[#343440] rounded-xl p-4 shadow-2xl">
            <h3 className="text-[14px] font-semibold text-white mb-2">Install on iPhone / iPad</h3>
            <p className="text-[12px] text-[#c5c7d1] leading-relaxed">
              1. Tap the <strong>Share</strong> button in Safari toolbar.
              <br />
              2. Scroll down and tap <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full py-2 rounded-lg bg-[#2a2a34] hover:bg-[#353542] text-white text-[12px] font-medium cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Customizable Keyboard Shortcuts Modal */}
      {shortcutsOpen && (
        <div
          style={{
            paddingTop: 'max(16px, env(safe-area-inset-top, 0px))',
            paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))',
            paddingLeft: 'max(16px, env(safe-area-inset-left, 0px))',
            paddingRight: 'max(16px, env(safe-area-inset-right, 0px))',
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70"
          onClick={() => {
            setListeningShortcutId(null);
            setShortcutsOpen(false);
          }}
        >
          <div
            className="w-full max-w-lg max-h-[85dvh] flex flex-col bg-[#1b1b21] border border-[#343440] rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-[#2b2b35] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-[#7ab0ff]" />
                <div>
                  <h2 className="text-[13.5px] font-semibold text-white">Keyboard Shortcuts</h2>
                  <p className="text-[10.5px] text-[#989aa6]">
                    Click any key badge, then press a new key or combo (Backspace clears, Esc cancels)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setListeningShortcutId(null);
                  setShortcutsOpen(false);
                }}
                aria-label="Close shortcuts modal"
                className="p-1.5 rounded-md bg-[#24242c] hover:bg-[#30303b] text-[#989aa6] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-3 space-y-3">
              {(['Tools', 'Smudge & Blend', 'Noise & Hatch', 'Modes & Studio'] as const).map((group) => {
                const groupItems = SHORTCUT_ACTIONS.filter((a) => a.group === group);
                return (
                  <div key={group} className="bg-[#212128] border border-[#2c2c36] rounded-lg p-2.5">
                    <div className="text-[10px] uppercase tracking-wider font-semibold text-[#8c8f9c] mb-2">
                      {group}
                    </div>
                    <div className="space-y-1.5">
                      {groupItems.map((item) => {
                        const isListening = listeningShortcutId === item.id;
                        const curKey = shortcuts[item.id] || '';
                        return (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-md hover:bg-[#282831]"
                          >
                            <span className="text-[11.5px] text-[#e3e5ec]">{item.label}</span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setListeningShortcutId(isListening ? null : item.id)}
                                className={`min-w-[78px] h-[25px] px-2 rounded-md border text-[10.5px] font-mono font-semibold cursor-pointer transition-colors ${
                                  isListening
                                    ? 'bg-[#4584f3] border-[#93c5fd] text-white animate-pulse'
                                    : curKey
                                    ? 'bg-[#17171c] border-[#3a3a48] text-[#cfe0ff] hover:border-[#60a5fa]'
                                    : 'bg-[#17171c] border-[#2b2b34] text-[#6d707d] hover:border-[#4b4e5e]'
                                }`}
                              >
                                {isListening ? 'Press key...' : curKey ? formatShortcutLabel(curKey) : 'Unassigned'}
                              </button>
                              {curKey && !isListening && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setShortcuts((prev) => ({
                                      ...prev,
                                      [item.id]: '',
                                    }))
                                  }
                                  title="Clear shortcut"
                                  aria-label={`Clear ${item.label} shortcut`}
                                  className="w-[24px] h-[24px] rounded-md bg-[#1a1a20] hover:bg-[#322226] text-[#8c8f9c] hover:text-[#fca5a5] inline-flex items-center justify-center cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="px-4 py-2.5 border-t border-[#2b2b35] bg-[#18181d] flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setListeningShortcutId(null);
                  setShortcuts({ ...DEFAULT_SHORTCUTS });
                }}
                className="h-[28px] px-3 rounded-md bg-[#262630] hover:bg-[#32323f] text-[#d4d6de] hover:text-white text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Defaults</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setListeningShortcutId(null);
                  setShortcutsOpen(false);
                }}
                className="h-[28px] px-4 rounded-md bg-[#4584f3] hover:bg-[#5b96f8] text-white text-[11px] font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <SketchbookLibrary
        open={libraryOpen}
        albums={sketchAlbums}
        pages={sketchPages}
        activeAlbumId={activeAlbumId}
        currentDocId={currentDocId}
        savingState={librarySavingState}
        loadingPageId={loadingPageId}
        isPhonePortrait={isPhonePortrait}
        isPhoneLandscape={isPhoneLandscape}
        defaultDocSize={docSize}
        onClose={() => setLibraryOpen(false)}
        onSelectAlbum={(albumId) => {
          activeAlbumIdRef.current = albumId;
          setActiveAlbumId(albumId);
        }}
        onOpenPage={(pageId) => {
          void handleOpenSketchbookPage(pageId);
        }}
        onCreatePage={(albumId, w, h, title) => {
          handleNewCanvas(w, h, { albumId, title });
          setLibraryOpen(false);
        }}
        onSaveCurrentNow={() => {
          void saveCurrentDocToLibrary({ force: true });
        }}
        onRenamePage={(pageId, title) => {
          void handleRenameSketchbookPage(pageId, title);
        }}
        onDuplicatePage={(pageId) => {
          void handleDuplicateSketchbookPage(pageId);
        }}
        onMovePage={(pageId, targetAlbumId) => {
          void handleMoveSketchbookPage(pageId, targetAlbumId);
        }}
        onDeletePage={(pageId) => {
          void handleDeleteSketchbookPage(pageId);
        }}
        onCreateAlbum={(name, coverColor, accentColor) => {
          void handleCreateSketchbookAlbum(name, coverColor, accentColor);
        }}
        onUpdateAlbum={(alb) => {
          void handleUpdateSketchbookAlbum(alb);
        }}
        onDeleteAlbum={(albumId) => {
          void handleDeleteSketchbookAlbum(albumId);
        }}
      />
    </div>
  );
}

export default App;
