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
  PaintParams,
} from './gouacheEngine';

import { prewarmPaperSheets } from '../utils/paperTexture';
import { oilProPaint, OilProStyle } from './oilProEngine';
import { proBrushPaint, ProBrushTip } from './proBrushEngine';

// Prewarm the seamless cold-press paper macro sheet off the main thread.
prewarmPaperSheets();

export interface WorkerRequest {
  id: number;
  kind: 'warmup' | 'selection' | 'brush' | 'smudge' | 'oilBrush' | 'washBrush' | 'watercolorBrush' | 'fanBrush' | 'gouachePro' | 'oilPro' | 'proBrush';
  smoothRadius: number;
  mask: ArrayBuffer;
  alphaMask: ArrayBuffer | null;
  edgeFadeAlpha?: ArrayBuffer | null;
  edgeFadeMix?: ArrayBuffer | null;
  noiseGradMask?: ArrayBuffer | null;
  opMask?: ArrayBuffer | null;
  dryMask: ArrayBuffer | null;
  pressureMask?: ArrayBuffer | null;
  flowX?: ArrayBuffer | null;
  flowY?: ArrayBuffer | null;
  acrossDist?: ArrayBuffer | null;
  alongProg?: ArrayBuffer | null;
  speedMask?: ArrayBuffer | null;
  bendMask?: ArrayBuffer | null;
  srcRgba?: ArrayBuffer | null;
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
  seed: number;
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
  pencilTiltBrushEdges?: boolean;
  pencilTiltStrength?: number;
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
}

export interface WorkerResponse {
  id: number;
  rgba?: ArrayBuffer;
  smudgeMask?: ArrayBuffer;
  W?: number;
  H?: number;
  ox?: number;
  oy?: number;
  deg?: number;
  warmed?: boolean;
  error?: string;
}

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  try {
    if (req.kind === 'warmup') {
      prewarmPaperSheets();
      const W = 24;
      const H = 24;
      const N = W * H;
      const wMask = new Uint8Array(N);
      for (let y = 4; y < 20; y++) {
        for (let x = 4; x < 20; x++) {
          wMask[y * W + x] = 1;
        }
      }
      const wSrc = new Uint8ClampedArray(N * 4);
      for (let i = 0; i < N * 4; i += 4) {
        wSrc[i] = 120;
        wSrc[i + 1] = 140;
        wSrc[i + 2] = 160;
        wSrc[i + 3] = 255;
      }
      const wFg: [number, number, number] = [92, 128, 168];
      const wPts = [
        { x: 6, y: 12, pressure: 0.5, hasPressure: true, tiltX: 0, tiltY: 0, twist: 0 },
        { x: 18, y: 12, pressure: 0.6, hasPressure: true, tiltX: 0, tiltY: 0, twist: 0 },
      ];
      try {
        smoothBinaryMask(wMask, W, H, 2);
        principalAngle(wMask, W, H, 1.3);
        paint({
          mask: wMask,
          alphaMask: null,
          dryMask: null,
          W,
          H,
          ox: 0,
          oy: 0,
          fg: wFg,
          bandW: 16,
          bristleW: 4,
          edge: 0.3,
          dry: 0.25,
          cv: 0.2,
          wc: 0.15,
          blur: 0,
          wobble: 0.5,
          spacing: 1,
          curve: 0.1,
          opacity: 0.9,
          phi: 0,
          seed: 42,
        });
        smudgePaint({
          srcRgba: wSrc,
          mask: wMask,
          alphaMask: null,
          dryMask: null,
          W,
          H,
          ox: 0,
          oy: 0,
          bandW: 16,
          bristleW: 4,
          edge: 0.3,
          dry: 0.25,
          cv: 0.2,
          wc: 0.15,
          blur: 0,
          wobble: 0.5,
          spacing: 1,
          curve: 0.1,
          opacity: 0.9,
          phi: 0,
          seed: 43,
        });
        oilBrushPaint({
          mask: wMask,
          alphaMask: null,
          dryMask: null,
          flowX: null,
          flowY: null,
          acrossDist: null,
          alongProg: null,
          srcRgba: wSrc,
          W,
          H,
          ox: 0,
          oy: 0,
          fg: wFg,
          bandW: 16,
          bristleW: 4,
          edge: 0.3,
          dry: 0.25,
          cv: 0.2,
          wc: 0.15,
          blur: 0,
          wobble: 0.5,
          opacity: 0.9,
          phi: 0,
          seed: 44,
          strokePoints: wPts,
        });
        fanBrushPaint({
          mask: wMask,
          alphaMask: null,
          dryMask: null,
          flowX: null,
          flowY: null,
          acrossDist: null,
          alongProg: null,
          srcRgba: wSrc,
          W,
          H,
          ox: 0,
          oy: 0,
          fg: wFg,
          bandW: 16,
          bristleW: 4,
          edge: 0.3,
          dry: 0.25,
          cv: 0.2,
          wc: 0.15,
          blur: 0,
          wobble: 0.5,
          opacity: 0.9,
          phi: 0,
          seed: 45,
          strokePoints: wPts,
        });
        gouacheProPaint({
          mask: wMask,
          alphaMask: null,
          dryMask: null,
          flowX: null,
          flowY: null,
          acrossDist: null,
          alongProg: null,
          srcRgba: wSrc,
          W,
          H,
          ox: 0,
          oy: 0,
          fg: wFg,
          bandW: 16,
          bristleW: 4,
          edge: 0.3,
          dry: 0.25,
          cv: 0.2,
          wc: 0.15,
          blur: 0,
          wobble: 0.5,
          opacity: 0.9,
          phi: 0,
          seed: 46,
          strokePoints: wPts,
          gouacheProStyle: 'flatBlock',
        });
        oilProPaint({
          mask: wMask,
          alphaMask: null,
          dryMask: null,
          srcRgba: wSrc,
          W,
          H,
          ox: 0,
          oy: 0,
          fg: wFg,
          bandW: 16,
          edge: 0.3,
          dry: 0.25,
          cv: 0.2,
          wc: 0.15,
          opacity: 0.9,
          phi: 0,
          seed: 47,
          strokePoints: wPts,
        });
        proBrushPaint({
          mask: wMask,
          alphaMask: null,
          dryMask: null,
          srcRgba: wSrc,
          W,
          H,
          ox: 0,
          oy: 0,
          fg: wFg,
          bandW: 16,
          edge: 0.3,
          dry: 0.25,
          cv: 0.2,
          wc: 0.15,
          opacity: 0.9,
          phi: 0,
          seed: 48,
          strokePoints: wPts,
          proBrushTip: 'fanBarrel',
        });
      } catch {
        // Warmup is best-effort; ignore any edge-case errors.
      }
      self.postMessage({ id: req.id, warmed: true });
      return;
    }

    let mask: Uint8Array = new Uint8Array(req.mask);
    if (
      (req.kind === 'selection' ||
        req.kind === 'smudge' ||
        ((req.kind === 'washBrush' || req.kind === 'watercolorBrush') && !req.alphaMask)) &&
      req.smoothRadius > 0
    ) {
      mask = smoothBinaryMask(mask, req.W, req.H, req.smoothRadius);
    }

    let phi = (req.angleDeg * Math.PI) / 180;
    if (req.autoAngle) {
      if (req.kind === 'gouachePro' && req.gouacheProStyle === 'heavyStroke') {
        const hasDir = typeof req.lassoAngleDeg === 'number' && Number.isFinite(req.lassoAngleDeg);
        const pa = principalAngle(mask, req.W, req.H, 1.28);
        if (hasDir) {
          const dirRad = (req.lassoAngleDeg! * Math.PI) / 180;
          if (pa != null) {
            const dot = Math.cos(pa) * Math.cos(dirRad) + Math.sin(pa) * Math.sin(dirRad);
            phi = dot < 0 ? pa + Math.PI : pa;
          } else {
            phi = dirRad;
          }
        } else {
          phi = pa == null ? (req.angleDeg * Math.PI) / 180 : pa;
        }
      } else {
        const ratioThresh =
          req.hatchingCharcoal ||
          req.mixerLasso ||
          (req.pureNoise && req.pureNoisePreset === 'diagonal')
            ? 1.12
            : 1.3;
        const pa = principalAngle(mask, req.W, req.H, ratioThresh);
        if (req.hatchingCharcoal) {
          phi = pa == null ? (req.angleDeg * Math.PI) / 180 : pa;
        } else {
          phi = (pa == null ? 0 : pa) + (Math.random() - 0.5) * 0.12;
        }
      }
    }

    const deg = Math.round((((phi * 180) / Math.PI) % 360 + 360) % 360);

    if (req.kind === 'smudge' && req.srcRgba) {
      const res = smudgePaint({
        srcRgba: new Uint8ClampedArray(req.srcRgba),
        mask,
        alphaMask: req.alphaMask ? new Float32Array(req.alphaMask) : null,
        edgeFadeAlpha: req.edgeFadeAlpha ? new Float32Array(req.edgeFadeAlpha) : null,
        edgeFadeMix: req.edgeFadeMix ? new Float32Array(req.edgeFadeMix) : null,
        noiseGradMask: req.noiseGradMask ? new Float32Array(req.noiseGradMask) : null,
        opMask: req.opMask ? new Float32Array(req.opMask) : null,
        dryMask: req.dryMask ? new Float32Array(req.dryMask) : null,
        flowX: req.flowX ? new Float32Array(req.flowX) : null,
        flowY: req.flowY ? new Float32Array(req.flowY) : null,
        acrossDist: req.acrossDist ? new Float32Array(req.acrossDist) : null,
        alongProg: req.alongProg ? new Float32Array(req.alongProg) : null,
        speedMask: req.speedMask ? new Float32Array(req.speedMask) : null,
        strokeLen: req.strokeLen,
        W: req.W,
        H: req.H,
        ox: req.ox,
        oy: req.oy,
        bandW: req.bandW,
        bristleW: req.bristleW,
        edge: req.edge,
        dry: req.dry,
        cv: req.cv,
        wc: req.wc,
        blur: req.blur,
        edgeBlurNoise: req.edgeBlurNoise,
        wobble: req.wobble,
        spacing: req.spacing,
        curve: req.curve,
        opacity: req.opacity,
        phi,
        seed: req.seed,
        oilWet: req.oilWet,
        globalCanvasWet: req.globalCanvasWet,
        wetSmudge: req.wetSmudge,
        oilSmudge: req.oilSmudge,
        oilMix: req.oilMix,
        wetLightAngle: req.wetLightAngle,
        wetLightIntensity: req.wetLightIntensity,
        bristleVar: req.bristleVar,
        strokeVar: req.strokeVar,
        oilBristleStyle: req.oilBristleStyle,
        strokePoints: req.strokePoints,
        oilMixPressureSize: req.oilMixPressureSize,
        oilMixPressureOpacity: req.oilMixPressureOpacity,
        oilMixPressureDry: req.oilMixPressureDry,
        oilMixPressureSizeCurve: req.oilMixPressureSizeCurve,
        noiseScale: req.noiseScale,
        smudgePickup: req.smudgePickup,
        smudgeMix: req.smudgeMix,
        smudgeRadius: req.smudgeRadius,
        smudgeCarry: req.smudgeCarry,
        smudgeDilution: req.smudgeDilution,
        mixerLasso: req.mixerLasso,
        mixerSpread: req.mixerSpread,
        mixerSize: req.mixerSize,
        mixerBalance: req.mixerBalance,
        mixerInvert: req.mixerInvert,
        edgeJitter: req.edgeJitter,
        edgeJitterSpacing: req.edgeJitterSpacing,
        dryScale: req.dryScale,
        canvasTextureScale: req.canvasTextureScale,
        canvasTextureEnabled: req.canvasTextureEnabled,
      });
      const resp: WorkerResponse = {
        id: req.id,
        rgba: res.rgba.buffer as ArrayBuffer,
        smudgeMask: res.smudgeMask.buffer as ArrayBuffer,
        W: req.W,
        H: req.H,
        ox: req.ox,
        oy: req.oy,
        deg,
      };
      self.postMessage(resp, {
        transfer: [res.rgba.buffer as ArrayBuffer, res.smudgeMask.buffer as ArrayBuffer],
      });
      return;
    }

    if (req.kind === 'proBrush') {
      const out = proBrushPaint({
        mask,
        alphaMask: req.alphaMask ? new Float32Array(req.alphaMask) : null,
        edgeFadeAlpha: req.edgeFadeAlpha ? new Float32Array(req.edgeFadeAlpha) : null,
        opMask: req.opMask ? new Float32Array(req.opMask) : null,
        dryMask: req.dryMask ? new Float32Array(req.dryMask) : null,
        srcRgba: req.srcRgba ? new Uint8ClampedArray(req.srcRgba) : null,
        W: req.W,
        H: req.H,
        ox: req.ox,
        oy: req.oy,
        fg: req.fg,
        dirtyColors: req.dirtyColors ?? null,
        bandW: req.bandW,
        edge: req.edge,
        dry: req.dry,
        cv: req.cv,
        wc: req.wc,
        opacity: req.opacity,
        phi,
        seed: req.seed,
        dryScale: req.dryScale,
        canvasTextureScale: req.canvasTextureScale,
        canvasTextureEnabled: req.canvasTextureEnabled,
        wetPaper: req.wetPaper,
        strokePoints: req.strokePoints,
        autoAngle: req.autoAngle,
        oilMixPressureSize: req.oilMixPressureSize,
        oilMixPressureOpacity: req.oilMixPressureOpacity,
        oilMixPressureDry: req.oilMixPressureDry,
        oilMixPressureSizeCurve: req.oilMixPressureSizeCurve,
        bristleVar: req.bristleVar,
        strokeVar: req.strokeVar,
        proBrushTip: req.proBrushTip,
        proBrushTipAngle: req.proBrushTipAngle,
        proBrushBarrelRoll: req.proBrushBarrelRoll,
        proBrushTiltFollow: req.proBrushTiltFollow,
        proBrushSeparation: req.proBrushSeparation,
        proBrushChalk: req.proBrushChalk,
        proBrushFlow: req.proBrushFlow,
        proBrushMix: req.proBrushMix,
        lassoArchSign: req.lassoArchSign ?? null,
      });
      const resp: WorkerResponse = {
        id: req.id,
        rgba: out.buffer as ArrayBuffer,
        W: req.W,
        H: req.H,
        ox: req.ox,
        oy: req.oy,
        deg,
      };
      self.postMessage(resp, { transfer: [out.buffer as ArrayBuffer] });
      return;
    }

    if (req.kind === 'oilPro') {
      const out = oilProPaint({
        mask,
        alphaMask: req.alphaMask ? new Float32Array(req.alphaMask) : null,
        edgeFadeAlpha: req.edgeFadeAlpha ? new Float32Array(req.edgeFadeAlpha) : null,
        opMask: req.opMask ? new Float32Array(req.opMask) : null,
        dryMask: req.dryMask ? new Float32Array(req.dryMask) : null,
        srcRgba: req.srcRgba ? new Uint8ClampedArray(req.srcRgba) : null,
        W: req.W,
        H: req.H,
        ox: req.ox,
        oy: req.oy,
        fg: req.fg,
        dirtyColors: req.dirtyColors ?? null,
        bandW: req.bandW,
        edge: req.edge,
        dry: req.dry,
        cv: req.cv,
        wc: req.wc,
        opacity: req.opacity,
        phi,
        seed: req.seed,
        dryScale: req.dryScale,
        canvasTextureScale: req.canvasTextureScale,
        canvasTextureEnabled: req.canvasTextureEnabled,
        wetPaper: req.wetPaper,
        strokePoints: req.strokePoints,
        oilMixPressureSize: req.oilMixPressureSize,
        oilMixPressureOpacity: req.oilMixPressureOpacity,
        oilMixPressureDry: req.oilMixPressureDry,
        oilMixPressureSizeCurve: req.oilMixPressureSizeCurve,
        oilWet: req.oilWet,
        globalCanvasWet: req.globalCanvasWet,
        wetLightAngle: req.wetLightAngle,
        wetLightIntensity: req.wetLightIntensity,
        bristleVar: req.bristleVar,
        strokeVar: req.strokeVar,
        oilProStyle: req.oilProStyle,
        oilProSplay: req.oilProSplay,
        oilProBody: req.oilProBody,
        oilProMix: req.oilProMix,
        oilProLoad: req.oilProLoad,
        lassoArchSign: req.lassoArchSign ?? null,
        lassoSpeed: req.lassoSpeed ?? null,
        pencilTiltBrushEdges: req.pencilTiltBrushEdges,
        pencilTiltStrength: req.pencilTiltStrength,
      });
      const resp: WorkerResponse = {
        id: req.id,
        rgba: out.buffer as ArrayBuffer,
        W: req.W,
        H: req.H,
        ox: req.ox,
        oy: req.oy,
        deg,
      };
      self.postMessage(resp, { transfer: [out.buffer as ArrayBuffer] });
      return;
    }

    if (
      req.kind === 'oilBrush' ||
      req.kind === 'washBrush' ||
      req.kind === 'watercolorBrush' ||
      req.kind === 'fanBrush' ||
      req.kind === 'gouachePro'
    ) {
      const fn =
        req.kind === 'gouachePro'
          ? gouacheProPaint
          : req.kind === 'fanBrush'
          ? fanBrushPaint
          : req.kind === 'washBrush'
          ? washBrushPaint
          : req.kind === 'watercolorBrush'
          ? watercolorBrushPaint
          : oilBrushPaint;
      const out = fn({
        mask,
        alphaMask: req.alphaMask ? new Float32Array(req.alphaMask) : null,
        edgeFadeAlpha: req.edgeFadeAlpha ? new Float32Array(req.edgeFadeAlpha) : null,
        edgeFadeMix: req.edgeFadeMix ? new Float32Array(req.edgeFadeMix) : null,
        opMask: req.opMask ? new Float32Array(req.opMask) : null,
        dryMask: req.dryMask ? new Float32Array(req.dryMask) : null,
        pressureMask: req.pressureMask ? new Float32Array(req.pressureMask) : null,
        speedMask: req.speedMask ? new Float32Array(req.speedMask) : null,
        bendMask: req.bendMask ? new Float32Array(req.bendMask) : null,
        flowX: req.flowX ? new Float32Array(req.flowX) : null,
        flowY: req.flowY ? new Float32Array(req.flowY) : null,
        acrossDist: req.acrossDist ? new Float32Array(req.acrossDist) : null,
        alongProg: req.alongProg ? new Float32Array(req.alongProg) : null,
        srcRgba: req.srcRgba ? new Uint8ClampedArray(req.srcRgba) : null,
        W: req.W,
        H: req.H,
        ox: req.ox,
        oy: req.oy,
        fg: req.fg,
        bandW: req.bandW,
        bristleW: req.bristleW,
        edge: req.edge,
        dry: req.dry,
        cv: req.cv,
        wc: req.wc,
        blur: req.blur,
        edgeBlurNoise: req.edgeBlurNoise,
        wobble: req.wobble,
        opacity: req.opacity,
        phi,
        seed: req.seed,
        oilWet: req.oilWet,
        globalCanvasWet: req.globalCanvasWet,
        wetLightAngle: req.wetLightAngle,
        wetLightIntensity: req.wetLightIntensity,
        bristleVar: req.bristleVar,
        strokeVar: req.strokeVar,
        oilBristleStyle: req.oilBristleStyle,
        strokeLen: req.strokeLen,
        accumulateReal: req.accumulateReal,
        fanSpread: req.fanSpread,
        fanSeparation: req.fanSeparation,
        fanStiffness: req.fanStiffness,
        fanLoad: req.fanLoad,
        washDilution: req.washDilution,
        washConcentration: req.washConcentration,
        washPooling: req.washPooling,
        washAbsorption: req.washAbsorption,
        wcDilution: req.wcDilution,
        wcPigment: req.wcPigment,
        wcGranulation: req.wcGranulation,
        wcBloom: req.wcBloom,
        wcEdgeDark: req.wcEdgeDark,
        edgeJitter: req.edgeJitter,
        edgeJitterSpacing: req.edgeJitterSpacing,
        dirtyColors: req.dirtyColors ?? null,
        dryScale: req.dryScale,
        canvasTextureScale: req.canvasTextureScale,
        canvasTextureEnabled: req.canvasTextureEnabled,
        wetPaper: req.wetPaper,
        strokePoints: req.strokePoints,
        oilMixPressureSize: req.oilMixPressureSize,
        oilMixPressureOpacity: req.oilMixPressureOpacity,
        oilMixPressureDry: req.oilMixPressureDry,
        oilMixPressureSizeCurve: req.oilMixPressureSizeCurve,
        gouacheProStyle: req.gouacheProStyle,
        gouacheProFlow: req.gouacheProFlow,
        gouacheProReactivate: req.gouacheProReactivate,
        gouacheProChalk: req.gouacheProChalk,
        gouacheProTooth: req.gouacheProTooth,
        lassoArchSign: req.lassoArchSign ?? null,
        lassoSpeed: req.lassoSpeed ?? null,
        heavyStrokeAlpha: req.heavyStrokeAlpha ?? 0,
      });
      const resp: WorkerResponse = {
        id: req.id,
        rgba: out.buffer as ArrayBuffer,
        W: req.W,
        H: req.H,
        ox: req.ox,
        oy: req.oy,
        deg,
      };
      self.postMessage(resp, { transfer: [out.buffer as ArrayBuffer] });
      return;
    }

    const params: PaintParams = {
      mask,
      alphaMask: req.alphaMask ? new Float32Array(req.alphaMask) : null,
      edgeFadeAlpha: req.edgeFadeAlpha ? new Float32Array(req.edgeFadeAlpha) : null,
      edgeFadeMix: req.edgeFadeMix ? new Float32Array(req.edgeFadeMix) : null,
      noiseGradMask: req.noiseGradMask ? new Float32Array(req.noiseGradMask) : null,
      opMask: req.opMask ? new Float32Array(req.opMask) : null,
      dryMask: req.dryMask ? new Float32Array(req.dryMask) : null,
      flowX: req.flowX ? new Float32Array(req.flowX) : null,
      flowY: req.flowY ? new Float32Array(req.flowY) : null,
      alongProg: req.alongProg ? new Float32Array(req.alongProg) : null,
      strokeLen: req.strokeLen,
      W: req.W,
      H: req.H,
      ox: req.ox,
      oy: req.oy,
      fg: req.fg,
      bandW: req.bandW,
      bristleW: req.bristleW,
      edge: req.edge,
      dry: req.dry,
      cv: req.cv,
      wc: req.wc,
      blur: req.blur,
      edgeBlurNoise: req.edgeBlurNoise,
      wobble: req.wobble,
      spacing: req.spacing,
      curve: req.curve,
      opacity: req.opacity,
      phi,
      seed: req.seed,
      oilWet: req.oilWet,
      wetLightAngle: req.wetLightAngle,
      wetLightIntensity: req.wetLightIntensity,
      bristleVar: req.bristleVar,
      strokeVar: req.strokeVar,
      proMode: req.proMode,
      accumulateReal: req.accumulateReal,
      pureNoise: req.pureNoise,
      pureNoisePreset: req.pureNoisePreset,
      pureNoiseSize: req.pureNoiseSize,
      pureNoiseSpread: req.pureNoiseSpread,
      pureNoiseDensity: req.pureNoiseDensity,
      pureNoiseInward: req.pureNoiseInward,
      noiseScale: req.noiseScale,
      hatchingCharcoal: req.hatchingCharcoal,
      hatchDensity: req.hatchDensity,
      hatchWeight: req.hatchWeight,
      hatchExtend: req.hatchExtend,
      hatchCross: req.hatchCross,
      hatchCurve: req.hatchCurve,
      hatchSpacing: req.hatchSpacing,
      edgeJitter: req.edgeJitter,
      edgeJitterSpacing: req.edgeJitterSpacing,
      dirtyColors: req.dirtyColors ?? null,
      dryScale: req.dryScale,
      canvasTextureScale: req.canvasTextureScale,
      canvasTextureEnabled: req.canvasTextureEnabled,
      organicDryEdge: req.organicDryEdge,
    };

    const out = paint(params);
    const resp: WorkerResponse = {
      id: req.id,
      rgba: out.buffer as ArrayBuffer,
      W: req.W,
      H: req.H,
      ox: req.ox,
      oy: req.oy,
      deg,
    };
    self.postMessage(resp, { transfer: [out.buffer as ArrayBuffer] });
  } catch (err) {
    const resp: WorkerResponse = {
      id: req.id,
      error: err instanceof Error ? err.message : 'Engine render failed',
    };
    self.postMessage(resp);
  }
};
