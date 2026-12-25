import {
  fanBrushPaint,
  gouacheProPaint,
  oilBrushPaint,
  paint,
  principalAngle,
  smoothBinaryMask,
  smudgePaint,
  washBrushPaint,
  watercolorBrushPaint,
} from './gouacheEngine';
import type { WorkerRequest, WorkerResponse } from './gouacheWorker';
import { detectPhotoshopHost } from '../utils/psPluginBridge';
import { prewarmPaperSheets } from '../utils/paperTexture';
import { oilProPaint, OilProStyle } from './oilProEngine';
import { proBrushPaint, ProBrushTip } from './proBrushEngine';

export interface RenderTaskInput {
  kind: 'selection' | 'brush' | 'smudge' | 'oilBrush' | 'washBrush' | 'watercolorBrush' | 'fanBrush' | 'gouachePro' | 'oilPro' | 'proBrush';
  smoothRadius: number;
  mask: Uint8Array;
  alphaMask: Float32Array | null;
  edgeFadeAlpha?: Float32Array | null;
  edgeFadeMix?: Float32Array | null;
  noiseGradMask?: Float32Array | null;
  opMask?: Float32Array | null;
  dryMask: Float32Array | null;
  pressureMask?: Float32Array | null;
  flowX?: Float32Array | null;
  flowY?: Float32Array | null;
  acrossDist?: Float32Array | null;
  alongProg?: Float32Array | null;
  speedMask?: Float32Array | null;
  bendMask?: Float32Array | null;
  srcRgba?: Uint8ClampedArray | null;
  W: number;
  H: number;
  ox: number;
  oy: number;
  fg: [number, number, number];
  bandW: number;
  bristleW: number;
  edge: number;
  dry: number;
  cv: number;
  wc: number;
  blur: number;
  edgeBlurNoise?: number;
  wobble: number;
  spacing: number;
  curve: number;
  opacity: number;
  angleDeg: number;
  autoAngle: boolean;
  seed?: number;
  oilWet?: boolean;
  globalCanvasWet?: boolean;
  wetSmudge?: boolean;
  oilSmudge?: boolean;
  oilMix?: boolean;
  wetLightAngle?: number;
  wetLightIntensity?: number;
  bristleVar?: number;
  strokeVar?: number;
  oilBristleStyle?: 'hogFlat' | 'filbert' | 'bright' | 'rake' | 'sable' | 'scumble' | 'dagger' | 'knife';
  strokePoints?: Array<{ x: number; y: number; pressure?: number; hasPressure?: boolean; tiltX?: number; tiltY?: number; twist?: number; altitudeAngle?: number; azimuthAngle?: number }>;
  oilMixPressureSize?: number;
  oilMixPressureOpacity?: number;
  oilMixPressureDry?: number;
  oilMixPressureSizeCurve?: number;
  strokeLen?: number;
  proMode?: boolean;
  accumulateReal?: boolean;
  pureNoise?: boolean;
  pureNoisePreset?: 'stipple' | 'charcoal' | 'spray' | 'diagonal' | 'spatter';
  pureNoiseSize?: number;
  pureNoiseSpread?: number;
  pureNoiseDensity?: number;
  pureNoiseInward?: boolean;
  noiseScale?: number;
  hatchingCharcoal?: boolean;
  hatchDensity?: number;
  hatchWeight?: number;
  hatchExtend?: number;
  hatchCross?: number;
  hatchCurve?: number;
  hatchSpacing?: number;
  mixerLasso?: boolean;
  mixerSpread?: number;
  mixerSize?: number;
  mixerBalance?: number;
  mixerInvert?: boolean;
  fanSpread?: number;
  fanSeparation?: number;
  fanStiffness?: number;
  fanLoad?: number;
  washDilution?: number;
  washConcentration?: number;
  washPooling?: number;
  washAbsorption?: number;
  wcDilution?: number;
  wcPigment?: number;
  wcGranulation?: number;
  wcBloom?: number;
  wcEdgeDark?: number;
  smudgePickup?: number;
  smudgeMix?: number;
  smudgeRadius?: number;
  smudgeCarry?: number;
  smudgeDilution?: boolean;
  edgeJitter?: number;
  edgeJitterSpacing?: number;
  dirtyColors?: number[] | null;
  dryScale?: number;
  canvasTextureScale?: number;
  canvasTextureEnabled?: boolean;
  wetPaper?: boolean;
  gouacheProStyle?: 'flatBlock' | 'filbertCream' | 'roundDetail' | 'wetReactivate' | 'dryTooth' | 'washUnderpaint' | 'heavyStroke';
  gouacheProFlow?: number;
  gouacheProReactivate?: number;
  gouacheProChalk?: number;
  gouacheProTooth?: number;
  organicDryEdge?: boolean;
  lassoAngleDeg?: number | null;
  lassoArchSign?: number | null;
  lassoSpeed?: number | null;
  heavyStrokeAlpha?: number;
  oilProStyle?: OilProStyle;
  oilProSplay?: number;
  oilProBody?: number;
  oilProMix?: number;
  oilProLoad?: number;
  proBrushTip?: ProBrushTip;
  proBrushTipAngle?: number;
  proBrushBarrelRoll?: boolean;
  proBrushTiltFollow?: boolean;
  proBrushSeparation?: number;
  proBrushChalk?: number;
  proBrushFlow?: number;
  proBrushMix?: number;
  pencilTiltBrushEdges?: boolean;
  pencilTiltStrength?: number;
}

export interface RenderResult {
  rgba: Uint8ClampedArray;
  smudgeMask?: Float32Array;
  W: number;
  H: number;
  ox: number;
  oy: number;
  deg: number;
}

let worker: Worker | null = null;
let workerFailed = false;
let workerWarmed = false;
let nextReqId = 1;
const pending = new Map<
  number,
  { resolve: (r: RenderResult) => void; reject: (e: Error) => void }
>();

function getWorker(): Worker | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./gouacheWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      if (msg.warmed || msg.id === 0) return;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);
      if (msg.error || !msg.rgba) {
        entry.reject(new Error(msg.error || 'Empty worker result'));
      } else {
        entry.resolve({
          rgba: new Uint8ClampedArray(msg.rgba),
          smudgeMask: msg.smudgeMask ? new Float32Array(msg.smudgeMask) : undefined,
          W: msg.W!,
          H: msg.H!,
          ox: msg.ox!,
          oy: msg.oy!,
          deg: msg.deg || 0,
        });
      }
    };
    worker.onerror = () => {
      workerFailed = true;
      worker?.terminate();
      worker = null;
      for (const [, entry] of pending) {
        entry.reject(new Error('Worker fallback'));
      }
      pending.clear();
    };
    return worker;
  } catch {
    workerFailed = true;
    return null;
  }
}

export function prewarmGouacheWorker(): void {
  const w = getWorker();
  const runWarmup = () => {
    prewarmPaperSheets();
    if (w && !workerWarmed) {
      workerWarmed = true;
      const warmupReq: WorkerRequest = {
        id: 0,
        kind: 'warmup',
        smoothRadius: 0,
        mask: new ArrayBuffer(0),
        alphaMask: null,
        dryMask: null,
        W: 0,
        H: 0,
        ox: 0,
        oy: 0,
        fg: [0, 0, 0],
        bandW: 16,
        bristleW: 4,
        edge: 0,
        dry: 0,
        cv: 0,
        wc: 0,
        blur: 0,
        wobble: 0,
        spacing: 1,
        curve: 0,
        opacity: 1,
        angleDeg: 0,
        autoAngle: false,
        seed: 0,
      };
      try {
        w.postMessage(warmupReq);
      } catch {
        workerWarmed = false;
      }
    }
  };
  if (typeof window !== 'undefined') {
    const win = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
    if (typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(runWarmup, { timeout: 600 });
    } else {
      window.setTimeout(runWarmup, 60);
    }
  }
}

function toTransferableBuffer(view: ArrayBufferView): ArrayBuffer {
  if (
    view.byteOffset === 0 &&
    view.byteLength === view.buffer.byteLength &&
    view.buffer instanceof ArrayBuffer
  ) {
    return view.buffer;
  }
  return view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
}

function runSync(input: RenderTaskInput): RenderResult {
  let mask: Uint8Array = input.mask;
  if (
    (input.kind === 'selection' ||
      input.kind === 'smudge' ||
      ((input.kind === 'washBrush' || input.kind === 'watercolorBrush') && !input.alphaMask)) &&
    input.smoothRadius > 0
  ) {
    mask = smoothBinaryMask(mask, input.W, input.H, input.smoothRadius);
  }
  let phi = (input.angleDeg * Math.PI) / 180;
  if (input.autoAngle) {
    if (input.kind === 'gouachePro' && input.gouacheProStyle === 'heavyStroke') {
      const hasDir = typeof input.lassoAngleDeg === 'number' && Number.isFinite(input.lassoAngleDeg);
      const pa = principalAngle(mask, input.W, input.H, 1.28);
      if (hasDir) {
        const dirRad = (input.lassoAngleDeg! * Math.PI) / 180;
        if (pa != null) {
          const dot = Math.cos(pa) * Math.cos(dirRad) + Math.sin(pa) * Math.sin(dirRad);
          phi = dot < 0 ? pa + Math.PI : pa;
        } else {
          phi = dirRad;
        }
      } else {
        phi = pa == null ? (input.angleDeg * Math.PI) / 180 : pa;
      }
    } else {
      const ratioThresh =
        input.hatchingCharcoal ||
        input.mixerLasso ||
        (input.pureNoise && input.pureNoisePreset === 'diagonal')
          ? 1.12
          : 1.3;
      const pa = principalAngle(mask, input.W, input.H, ratioThresh);
      if (input.hatchingCharcoal) {
        phi = pa == null ? (input.angleDeg * Math.PI) / 180 : pa;
      } else {
        phi = (pa == null ? 0 : pa) + (Math.random() - 0.5) * 0.12;
      }
    }
  }
  const seed = input.seed ?? Math.floor(Math.random() * 1e9);
  const deg = Math.round((((phi * 180) / Math.PI) % 360 + 360) % 360);

  if (input.kind === 'smudge' && input.srcRgba) {
    const res = smudgePaint({
      srcRgba: input.srcRgba,
      mask,
      alphaMask: input.alphaMask,
      edgeFadeAlpha: input.edgeFadeAlpha ?? null,
      edgeFadeMix: input.edgeFadeMix ?? null,
      noiseGradMask: input.noiseGradMask ?? null,
      opMask: input.opMask ?? null,
      dryMask: input.dryMask,
      flowX: input.flowX ?? null,
      flowY: input.flowY ?? null,
      acrossDist: input.acrossDist ?? null,
      alongProg: input.alongProg ?? null,
      speedMask: input.speedMask ?? null,
      strokeLen: input.strokeLen,
      W: input.W,
      H: input.H,
      ox: input.ox,
      oy: input.oy,
      bandW: input.bandW,
      bristleW: input.bristleW,
      edge: input.edge,
      dry: input.dry,
      cv: input.cv,
      wc: input.wc,
      blur: input.blur,
      edgeBlurNoise: input.edgeBlurNoise,
      wobble: input.wobble,
      spacing: input.spacing,
      curve: input.curve,
      opacity: input.opacity,
      phi,
      seed,
      oilWet: input.oilWet,
      globalCanvasWet: input.globalCanvasWet,
      wetSmudge: input.wetSmudge,
      oilSmudge: input.oilSmudge,
      oilMix: input.oilMix,
      wetLightAngle: input.wetLightAngle,
      wetLightIntensity: input.wetLightIntensity,
      bristleVar: input.bristleVar,
      strokeVar: input.strokeVar,
      oilBristleStyle: input.oilBristleStyle,
      strokePoints: input.strokePoints,
      oilMixPressureSize: input.oilMixPressureSize,
      oilMixPressureOpacity: input.oilMixPressureOpacity,
      oilMixPressureDry: input.oilMixPressureDry,
      oilMixPressureSizeCurve: input.oilMixPressureSizeCurve,
      noiseScale: input.noiseScale,
      smudgePickup: input.smudgePickup,
      smudgeMix: input.smudgeMix,
      smudgeRadius: input.smudgeRadius,
      smudgeCarry: input.smudgeCarry,
      smudgeDilution: input.smudgeDilution,
      mixerLasso: input.mixerLasso,
      mixerSpread: input.mixerSpread,
      mixerSize: input.mixerSize,
      mixerBalance: input.mixerBalance,
      mixerInvert: input.mixerInvert,
      edgeJitter: input.edgeJitter,
      edgeJitterSpacing: input.edgeJitterSpacing,
      dryScale: input.dryScale,
      canvasTextureScale: input.canvasTextureScale,
      canvasTextureEnabled: input.canvasTextureEnabled,
    });
    return {
      rgba: new Uint8ClampedArray(res.rgba.buffer),
      smudgeMask: res.smudgeMask,
      W: input.W,
      H: input.H,
      ox: input.ox,
      oy: input.oy,
      deg,
    };
  }

  if (input.kind === 'oilPro') {
    const out = oilProPaint({
      mask,
      alphaMask: input.alphaMask,
      edgeFadeAlpha: input.edgeFadeAlpha ?? null,
      opMask: input.opMask ?? null,
      dryMask: input.dryMask,
      srcRgba: input.srcRgba ?? null,
      W: input.W,
      H: input.H,
      ox: input.ox,
      oy: input.oy,
      fg: input.fg,
      dirtyColors: input.dirtyColors ?? null,
      bandW: input.bandW,
      edge: input.edge,
      dry: input.dry,
      cv: input.cv,
      wc: input.wc,
      opacity: input.opacity,
      phi,
      seed,
      dryScale: input.dryScale,
      canvasTextureScale: input.canvasTextureScale,
      canvasTextureEnabled: input.canvasTextureEnabled,
      wetPaper: input.wetPaper,
      strokePoints: input.strokePoints,
      oilMixPressureSize: input.oilMixPressureSize,
      oilMixPressureOpacity: input.oilMixPressureOpacity,
      oilMixPressureDry: input.oilMixPressureDry,
      oilMixPressureSizeCurve: input.oilMixPressureSizeCurve,
      oilWet: input.oilWet,
      globalCanvasWet: input.globalCanvasWet,
      wetLightAngle: input.wetLightAngle,
      wetLightIntensity: input.wetLightIntensity,
      bristleVar: input.bristleVar,
      strokeVar: input.strokeVar,
      oilProStyle: input.oilProStyle,
      oilProSplay: input.oilProSplay,
      oilProBody: input.oilProBody,
      oilProMix: input.oilProMix,
      oilProLoad: input.oilProLoad,
      lassoArchSign: input.lassoArchSign ?? null,
      lassoSpeed: input.lassoSpeed ?? null,
      pencilTiltBrushEdges: input.pencilTiltBrushEdges,
      pencilTiltStrength: input.pencilTiltStrength,
    });
    return {
      rgba: new Uint8ClampedArray(out.buffer),
      W: input.W,
      H: input.H,
      ox: input.ox,
      oy: input.oy,
      deg,
    };
  }

  if (input.kind === 'proBrush') {
    const out = proBrushPaint({
      mask,
      alphaMask: input.alphaMask,
      edgeFadeAlpha: input.edgeFadeAlpha ?? null,
      opMask: input.opMask ?? null,
      dryMask: input.dryMask,
      srcRgba: input.srcRgba ?? null,
      W: input.W,
      H: input.H,
      ox: input.ox,
      oy: input.oy,
      fg: input.fg,
      dirtyColors: input.dirtyColors ?? null,
      bandW: input.bandW,
      edge: input.edge,
      dry: input.dry,
      cv: input.cv,
      wc: input.wc,
      opacity: input.opacity,
      phi,
      seed,
      dryScale: input.dryScale,
      canvasTextureScale: input.canvasTextureScale,
      canvasTextureEnabled: input.canvasTextureEnabled,
      wetPaper: input.wetPaper,
      strokePoints: input.strokePoints,
      autoAngle: input.autoAngle,
      oilMixPressureSize: input.oilMixPressureSize,
      oilMixPressureOpacity: input.oilMixPressureOpacity,
      oilMixPressureDry: input.oilMixPressureDry,
      oilMixPressureSizeCurve: input.oilMixPressureSizeCurve,
      bristleVar: input.bristleVar,
      strokeVar: input.strokeVar,
      proBrushTip: input.proBrushTip,
      proBrushTipAngle: input.proBrushTipAngle,
      proBrushBarrelRoll: input.proBrushBarrelRoll,
      proBrushTiltFollow: input.proBrushTiltFollow,
      proBrushSeparation: input.proBrushSeparation,
      proBrushChalk: input.proBrushChalk,
      proBrushFlow: input.proBrushFlow,
      proBrushMix: input.proBrushMix,
      lassoArchSign: input.lassoArchSign ?? null,
    });
    return {
      rgba: new Uint8ClampedArray(out.buffer),
      W: input.W,
      H: input.H,
      ox: input.ox,
      oy: input.oy,
      deg,
    };
  }

  if (
    input.kind === 'oilBrush' ||
    input.kind === 'washBrush' ||
    input.kind === 'watercolorBrush' ||
    input.kind === 'fanBrush' ||
    input.kind === 'gouachePro'
  ) {
    const fn =
      input.kind === 'gouachePro'
        ? gouacheProPaint
        : input.kind === 'fanBrush'
        ? fanBrushPaint
        : input.kind === 'washBrush'
        ? washBrushPaint
        : input.kind === 'watercolorBrush'
        ? watercolorBrushPaint
        : oilBrushPaint;
    const out = fn({
      mask,
      alphaMask: input.alphaMask,
      edgeFadeAlpha: input.edgeFadeAlpha ?? null,
      edgeFadeMix: input.edgeFadeMix ?? null,
      opMask: input.opMask ?? null,
      dryMask: input.dryMask,
      pressureMask: input.pressureMask ?? null,
      speedMask: input.speedMask ?? null,
      bendMask: input.bendMask ?? null,
      flowX: input.flowX ?? null,
      flowY: input.flowY ?? null,
      acrossDist: input.acrossDist ?? null,
      alongProg: input.alongProg ?? null,
      srcRgba: input.srcRgba ?? null,
      W: input.W,
      H: input.H,
      ox: input.ox,
      oy: input.oy,
      fg: input.fg,
      bandW: input.bandW,
      bristleW: input.bristleW,
      edge: input.edge,
      dry: input.dry,
      cv: input.cv,
      wc: input.wc,
      blur: input.blur,
      edgeBlurNoise: input.edgeBlurNoise,
      wobble: input.wobble,
      opacity: input.opacity,
      phi,
      seed,
      oilWet: input.oilWet,
      globalCanvasWet: input.globalCanvasWet,
      wetLightAngle: input.wetLightAngle,
      wetLightIntensity: input.wetLightIntensity,
      bristleVar: input.bristleVar,
      strokeVar: input.strokeVar,
      oilBristleStyle: input.oilBristleStyle,
      strokeLen: input.strokeLen,
      accumulateReal: input.accumulateReal,
      fanSpread: input.fanSpread,
      fanSeparation: input.fanSeparation,
      fanStiffness: input.fanStiffness,
      fanLoad: input.fanLoad,
      washDilution: input.washDilution,
      washConcentration: input.washConcentration,
      washPooling: input.washPooling,
      washAbsorption: input.washAbsorption,
      wcDilution: input.wcDilution,
      wcPigment: input.wcPigment,
      wcGranulation: input.wcGranulation,
      wcBloom: input.wcBloom,
      wcEdgeDark: input.wcEdgeDark,
      edgeJitter: input.edgeJitter,
      edgeJitterSpacing: input.edgeJitterSpacing,
      dirtyColors: input.dirtyColors ?? null,
      dryScale: input.dryScale,
      canvasTextureScale: input.canvasTextureScale,
      canvasTextureEnabled: input.canvasTextureEnabled,
      wetPaper: input.wetPaper,
      strokePoints: input.strokePoints,
      oilMixPressureSize: input.oilMixPressureSize,
      oilMixPressureOpacity: input.oilMixPressureOpacity,
      oilMixPressureDry: input.oilMixPressureDry,
      oilMixPressureSizeCurve: input.oilMixPressureSizeCurve,
      gouacheProStyle: input.gouacheProStyle,
      gouacheProFlow: input.gouacheProFlow,
      gouacheProReactivate: input.gouacheProReactivate,
      gouacheProChalk: input.gouacheProChalk,
      gouacheProTooth: input.gouacheProTooth,
      lassoArchSign: input.lassoArchSign ?? null,
      lassoSpeed: input.lassoSpeed ?? null,
      heavyStrokeAlpha: input.heavyStrokeAlpha ?? 0,
    });
    return {
      rgba: new Uint8ClampedArray(out.buffer),
      W: input.W,
      H: input.H,
      ox: input.ox,
      oy: input.oy,
      deg,
    };
  }

  const out = paint({
    mask,
    alphaMask: input.alphaMask,
    edgeFadeAlpha: input.edgeFadeAlpha ?? null,
    edgeFadeMix: input.edgeFadeMix ?? null,
    noiseGradMask: input.noiseGradMask ?? null,
    opMask: input.opMask ?? null,
    dryMask: input.dryMask,
    flowX: input.flowX ?? null,
    flowY: input.flowY ?? null,
    alongProg: input.alongProg ?? null,
    strokeLen: input.strokeLen,
    W: input.W,
    H: input.H,
    ox: input.ox,
    oy: input.oy,
    fg: input.fg,
    bandW: input.bandW,
    bristleW: input.bristleW,
    edge: input.edge,
    dry: input.dry,
    cv: input.cv,
    wc: input.wc,
    blur: input.blur,
    edgeBlurNoise: input.edgeBlurNoise,
    wobble: input.wobble,
    spacing: input.spacing,
    curve: input.curve,
    opacity: input.opacity,
    phi,
    seed,
    oilWet: input.oilWet,
    wetLightAngle: input.wetLightAngle,
    wetLightIntensity: input.wetLightIntensity,
    bristleVar: input.bristleVar,
    strokeVar: input.strokeVar,
    proMode: input.proMode,
    accumulateReal: input.accumulateReal,
    pureNoise: input.pureNoise,
    pureNoisePreset: input.pureNoisePreset,
    pureNoiseSize: input.pureNoiseSize,
    pureNoiseSpread: input.pureNoiseSpread,
    pureNoiseDensity: input.pureNoiseDensity,
    pureNoiseInward: input.pureNoiseInward,
    noiseScale: input.noiseScale,
    hatchingCharcoal: input.hatchingCharcoal,
    hatchDensity: input.hatchDensity,
    hatchWeight: input.hatchWeight,
    hatchExtend: input.hatchExtend,
    hatchCross: input.hatchCross,
    hatchCurve: input.hatchCurve,
    hatchSpacing: input.hatchSpacing,
    edgeJitter: input.edgeJitter,
    edgeJitterSpacing: input.edgeJitterSpacing,
    dirtyColors: input.dirtyColors ?? null,
    dryScale: input.dryScale,
    canvasTextureScale: input.canvasTextureScale,
    canvasTextureEnabled: input.canvasTextureEnabled,
    organicDryEdge: input.organicDryEdge,
  });
  return {
    rgba: new Uint8ClampedArray(out.buffer),
    W: input.W,
    H: input.H,
    ox: input.ox,
    oy: input.oy,
    deg,
  };
}

export async function runGouacheRender(input: RenderTaskInput): Promise<RenderResult> {
  if (detectPhotoshopHost() !== null) {
    return runSync(input);
  }
  const pxCount = input.W * input.H;
  const syncLimit =
    input.kind === 'smudge' ||
    input.kind === 'washBrush' ||
    input.kind === 'watercolorBrush' ||
    input.kind === 'gouachePro' ||
    input.pureNoise ||
    input.hatchingCharcoal ||
    input.mixerLasso
      ? 65_000
      : 165_000;
  if (pxCount <= syncLimit) {
    return runSync(input);
  }
  const w = getWorker();
  if (!w) return runSync(input);

  const id = nextReqId++;
  const maskBuf = toTransferableBuffer(input.mask);
  const alphaBuf = input.alphaMask ? toTransferableBuffer(input.alphaMask) : null;
  const edgeFadeAlphaBuf = input.edgeFadeAlpha ? toTransferableBuffer(input.edgeFadeAlpha) : null;
  const edgeFadeMixBuf = input.edgeFadeMix ? toTransferableBuffer(input.edgeFadeMix) : null;
  const noiseGradBuf = input.noiseGradMask ? toTransferableBuffer(input.noiseGradMask) : null;
  const opBuf = input.opMask ? toTransferableBuffer(input.opMask) : null;
  const dryBuf = input.dryMask ? toTransferableBuffer(input.dryMask) : null;
  const pressureBuf = input.pressureMask ? toTransferableBuffer(input.pressureMask) : null;
  const flowXBuf = input.flowX ? toTransferableBuffer(input.flowX) : null;
  const flowYBuf = input.flowY ? toTransferableBuffer(input.flowY) : null;
  const acrossBuf = input.acrossDist ? toTransferableBuffer(input.acrossDist) : null;
  const alongBuf = input.alongProg ? toTransferableBuffer(input.alongProg) : null;
  const speedBuf = input.speedMask ? toTransferableBuffer(input.speedMask) : null;
  const bendBuf = input.bendMask ? toTransferableBuffer(input.bendMask) : null;
  const srcBuf = input.srcRgba ? toTransferableBuffer(input.srcRgba) : null;

  const transfer: ArrayBuffer[] = [maskBuf];
  if (alphaBuf) transfer.push(alphaBuf);
  if (edgeFadeAlphaBuf) transfer.push(edgeFadeAlphaBuf);
  if (edgeFadeMixBuf) transfer.push(edgeFadeMixBuf);
  if (noiseGradBuf) transfer.push(noiseGradBuf);
  if (opBuf) transfer.push(opBuf);
  if (dryBuf) transfer.push(dryBuf);
  if (pressureBuf) transfer.push(pressureBuf);
  if (flowXBuf) transfer.push(flowXBuf);
  if (flowYBuf) transfer.push(flowYBuf);
  if (acrossBuf) transfer.push(acrossBuf);
  if (alongBuf) transfer.push(alongBuf);
  if (speedBuf) transfer.push(speedBuf);
  if (bendBuf) transfer.push(bendBuf);
  if (srcBuf) transfer.push(srcBuf);

  const req: WorkerRequest = {
    id,
    kind: input.kind,
    smoothRadius: input.smoothRadius,
    mask: maskBuf,
    alphaMask: alphaBuf,
    edgeFadeAlpha: edgeFadeAlphaBuf,
    edgeFadeMix: edgeFadeMixBuf,
    noiseGradMask: noiseGradBuf,
    opMask: opBuf,
    dryMask: dryBuf,
    pressureMask: pressureBuf,
    flowX: flowXBuf,
    flowY: flowYBuf,
    acrossDist: acrossBuf,
    alongProg: alongBuf,
    speedMask: speedBuf,
    bendMask: bendBuf,
    srcRgba: srcBuf,
    W: input.W,
    H: input.H,
    ox: input.ox,
    oy: input.oy,
    fg: input.fg,
    bandW: input.bandW,
    bristleW: input.bristleW,
    edge: input.edge,
    dry: input.dry,
    cv: input.cv,
    wc: input.wc,
    blur: input.blur,
    edgeBlurNoise: input.edgeBlurNoise,
    wobble: input.wobble,
    spacing: input.spacing,
    curve: input.curve,
    opacity: input.opacity,
    angleDeg: input.angleDeg,
    autoAngle: input.autoAngle,
    seed: input.seed ?? Math.floor(Math.random() * 1e9),
    oilWet: input.oilWet,
    globalCanvasWet: input.globalCanvasWet,
    wetSmudge: input.wetSmudge,
    oilSmudge: input.oilSmudge,
    oilMix: input.oilMix,
    wetLightAngle: input.wetLightAngle,
    wetLightIntensity: input.wetLightIntensity,
    bristleVar: input.bristleVar,
    strokeVar: input.strokeVar,
    oilBristleStyle: input.oilBristleStyle,
    strokePoints: input.strokePoints,
    oilMixPressureSize: input.oilMixPressureSize,
    oilMixPressureOpacity: input.oilMixPressureOpacity,
    oilMixPressureDry: input.oilMixPressureDry,
    oilMixPressureSizeCurve: input.oilMixPressureSizeCurve,
    strokeLen: input.strokeLen,
    proMode: input.proMode,
    accumulateReal: input.accumulateReal,
    pureNoise: input.pureNoise,
    pureNoisePreset: input.pureNoisePreset,
    pureNoiseSize: input.pureNoiseSize,
    pureNoiseSpread: input.pureNoiseSpread,
    pureNoiseDensity: input.pureNoiseDensity,
    pureNoiseInward: input.pureNoiseInward,
    noiseScale: input.noiseScale,
    hatchingCharcoal: input.hatchingCharcoal,
    hatchDensity: input.hatchDensity,
    hatchWeight: input.hatchWeight,
    hatchExtend: input.hatchExtend,
    hatchCross: input.hatchCross,
    hatchCurve: input.hatchCurve,
    hatchSpacing: input.hatchSpacing,
    mixerLasso: input.mixerLasso,
    mixerSpread: input.mixerSpread,
    mixerSize: input.mixerSize,
    mixerBalance: input.mixerBalance,
    mixerInvert: input.mixerInvert,
    fanSpread: input.fanSpread,
    fanSeparation: input.fanSeparation,
    fanStiffness: input.fanStiffness,
    fanLoad: input.fanLoad,
    washDilution: input.washDilution,
    washConcentration: input.washConcentration,
    washPooling: input.washPooling,
    washAbsorption: input.washAbsorption,
    wcDilution: input.wcDilution,
    wcPigment: input.wcPigment,
    wcGranulation: input.wcGranulation,
    wcBloom: input.wcBloom,
    wcEdgeDark: input.wcEdgeDark,
    smudgePickup: input.smudgePickup,
    smudgeMix: input.smudgeMix,
    smudgeRadius: input.smudgeRadius,
    smudgeCarry: input.smudgeCarry,
    smudgeDilution: input.smudgeDilution,
    edgeJitter: input.edgeJitter,
    edgeJitterSpacing: input.edgeJitterSpacing,
    dirtyColors: input.dirtyColors ?? null,
    dryScale: input.dryScale,
    canvasTextureScale: input.canvasTextureScale,
    canvasTextureEnabled: input.canvasTextureEnabled,
    wetPaper: input.wetPaper,
    gouacheProStyle: input.gouacheProStyle,
    gouacheProFlow: input.gouacheProFlow,
    gouacheProReactivate: input.gouacheProReactivate,
    gouacheProChalk: input.gouacheProChalk,
    gouacheProTooth: input.gouacheProTooth,
    organicDryEdge: input.organicDryEdge,
    lassoAngleDeg: input.lassoAngleDeg ?? null,
    lassoArchSign: input.lassoArchSign ?? null,
    lassoSpeed: input.lassoSpeed ?? null,
    heavyStrokeAlpha: input.heavyStrokeAlpha ?? 0,
    oilProStyle: input.oilProStyle,
    oilProSplay: input.oilProSplay,
    oilProBody: input.oilProBody,
    oilProMix: input.oilProMix,
    oilProLoad: input.oilProLoad,
    proBrushTip: input.proBrushTip,
    proBrushTipAngle: input.proBrushTipAngle,
    proBrushBarrelRoll: input.proBrushBarrelRoll,
    proBrushTiltFollow: input.proBrushTiltFollow,
    proBrushSeparation: input.proBrushSeparation,
    proBrushChalk: input.proBrushChalk,
    proBrushFlow: input.proBrushFlow,
    proBrushMix: input.proBrushMix,
    pencilTiltBrushEdges: input.pencilTiltBrushEdges,
    pencilTiltStrength: input.pencilTiltStrength,
  };

  try {
    return await new Promise<RenderResult>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      w.postMessage(req, { transfer });
    });
  } catch {
    return runSync(input);
  }
}
