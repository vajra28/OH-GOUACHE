import { MaskingTapeStrip } from '../utils/maskingTape';

export type ToolId =
  | 'lasso'
  | 'smudgeLasso'
  | 'rectMarquee'
  | 'ellipseMarquee'
  | 'brushTool'
  | 'oilBrush'
  | 'washBrush'
  | 'watercolorBrush'
  | 'fanBrush'
  | 'penTool'
  | 'tapeTool'
  | 'puppetTool'
  | 'bonePose'
  | 'boneAdd'
  | 'boneReparent'
  | 'boneBind'
  | 'vectorShape'
  | 'liquidShape'
  | 'pointTweak'
  | 'eraser'
  | 'eyedropper';

export type StudioCategory = 'all' | 'edge' | 'brush' | 'paint' | 'spen' | 'layers';

export type PencilDoubleTapAction =
  | 'smudge'
  | 'lassoBrush'
  | 'cyclePaint'
  | 'eraser'
  | 'oilBrush'
  | 'fanBrush'
  | 'washBrush'
  | 'watercolorBrush'
  | 'eyedropper';

export const PENCIL_DOUBLE_TAP_ACTIONS: Array<{ id: PencilDoubleTapAction; label: string }> = [
  { id: 'smudge', label: 'Smudge' },
  { id: 'lassoBrush', label: 'Lasso / Brush' },
  { id: 'cyclePaint', label: 'Cycle Paint' },
  { id: 'eraser', label: 'Eraser' },
  { id: 'oilBrush', label: 'Oil' },
  { id: 'fanBrush', label: 'Fan' },
  { id: 'washBrush', label: 'Wash' },
  { id: 'watercolorBrush', label: 'Water' },
  { id: 'eyedropper', label: 'Eyedropper' },
];

export type PureNoisePreset = 'stipple' | 'charcoal' | 'spray' | 'diagonal' | 'spatter';

export const PURE_NOISE_PRESETS: Array<{ id: PureNoisePreset; label: string }> = [
  { id: 'stipple', label: 'Stipple' },
  { id: 'charcoal', label: 'Charcoal' },
  { id: 'spray', label: 'Mist' },
  { id: 'diagonal', label: 'Diagonal' },
  { id: 'spatter', label: 'Spatter' },
];

export type CanvasTextureId = 'coldPress';

export type OilBristleStyle =
  | 'hogFlat'
  | 'filbert'
  | 'bright'
  | 'rake'
  | 'sable'
  | 'scumble'
  | 'dagger'
  | 'knife';

export interface OilBristlePreset {
  id: OilBristleStyle;
  label: string;
  hint: string;
  patch: Partial<BrushSettings>;
}

export const OIL_BRISTLE_PRESETS: OilBristlePreset[] = [
  {
    id: 'hogFlat',
    label: 'Hog Flat',
    hint: 'Classic interlocking stiff hog bristle with crisp pushed rim beads',
    patch: {
      oilBristleStyle: 'hogFlat',
      dry: 34,
      edge: 48,
      spacing: 100,
      curve: 22,
      oilBristleColorVar: 38,
      oilStrokeColorVar: 25,
      smudgePickup: 72,
      smudgeMix: 58,
      smudgeCarry: 76,
    },
  },
  {
    id: 'filbert',
    label: 'Filbert',
    hint: 'Rounded dome crown for buttery flesh transitions and smooth modeling',
    patch: {
      oilBristleStyle: 'filbert',
      dry: 20,
      edge: 28,
      spacing: 82,
      curve: 34,
      oilBristleColorVar: 22,
      oilStrokeColorVar: 16,
      smudgePickup: 68,
      smudgeMix: 74,
      smudgeCarry: 78,
    },
  },
  {
    id: 'bright',
    label: 'Impasto Bright',
    hint: 'Short loaded heavy-body block with bold sculpted side lips',
    patch: {
      oilBristleStyle: 'bright',
      dry: 16,
      edge: 36,
      spacing: 95,
      curve: 12,
      oilBristleColorVar: 42,
      oilStrokeColorVar: 28,
      oilWetLook: true,
      smudgePickup: 84,
      smudgeMix: 46,
      smudgeCarry: 88,
    },
  },
  {
    id: 'rake',
    label: 'Split Rake',
    hint: 'Forked comb bristle fingers for hair, grass, bark, and streaky blends',
    patch: {
      oilBristleStyle: 'rake',
      dry: 56,
      edge: 82,
      spacing: 108,
      curve: 28,
      oilBristleColorVar: 54,
      oilStrokeColorVar: 22,
      smudgePickup: 76,
      smudgeMix: 42,
      smudgeCarry: 82,
    },
  },
  {
    id: 'sable',
    label: 'Soft Sable',
    hint: 'Ultra-fine silky hairs for smooth glazing and clean tonal transitions',
    patch: {
      oilBristleStyle: 'sable',
      dry: 6,
      edge: 14,
      spacing: 68,
      curve: 38,
      oilBristleColorVar: 12,
      oilStrokeColorVar: 10,
      smudgePickup: 58,
      smudgeMix: 86,
      smudgeCarry: 80,
    },
  },
  {
    id: 'scumble',
    label: 'Dry Scumble',
    hint: 'Worn splayed bristles that skip across canvas weave for airy highlights',
    patch: {
      oilBristleStyle: 'scumble',
      dry: 76,
      edge: 86,
      spacing: 118,
      curve: 24,
      oilBristleColorVar: 44,
      oilStrokeColorVar: 30,
      smudgePickup: 50,
      smudgeMix: 62,
      smudgeCarry: 46,
    },
  },
  {
    id: 'dagger',
    label: 'Chisel Dagger',
    hint: 'Asymmetric bevel edge from loaded heel to razor flicked point',
    patch: {
      oilBristleStyle: 'dagger',
      dry: 28,
      edge: 54,
      spacing: 88,
      curve: 30,
      oilBristleColorVar: 34,
      oilStrokeColorVar: 20,
      smudgePickup: 78,
      smudgeMix: 52,
      smudgeCarry: 84,
    },
  },
  {
    id: 'knife',
    label: 'Palette Knife',
    hint: 'Flat buttery blade with chatter striations and sharp pushed paint lip',
    patch: {
      oilBristleStyle: 'knife',
      dry: 14,
      edge: 24,
      spacing: 90,
      curve: 8,
      oilBristleColorVar: 48,
      oilStrokeColorVar: 32,
      oilWetLook: true,
      smudgePickup: 92,
      smudgeMix: 34,
      smudgeCarry: 94,
    },
  },
];

export type GouacheProStyle =
  | 'flatBlock'
  | 'filbertCream'
  | 'roundDetail'
  | 'wetReactivate'
  | 'dryTooth'
  | 'washUnderpaint'
  | 'heavyStroke';

export interface GouacheProPreset {
  id: GouacheProStyle;
  label: string;
  shortLabel: string;
  hint: string;
  patch: Partial<BrushSettings>;
}

export const GOUACHE_PRO_PRESETS: GouacheProPreset[] = [
  {
    id: 'flatBlock',
    label: 'Flat Block-In',
    shortLabel: 'Flat Block',
    hint: 'Crisp synthetic flat — melted-ice-cream opaque plane blocking for backgrounds & shadows',
    patch: {
      gouacheProStyle: 'flatBlock',
      gouacheProFlow: 50,
      gouacheProReactivate: 26,
      gouacheProChalk: 64,
      gouacheProTooth: 40,
      dry: 30,
      edge: 42,
      opacity: 100,
    },
  },
  {
    id: 'filbertCream',
    label: 'Creamy Filbert',
    shortLabel: 'Filbert',
    hint: 'Rounded dome filbert for smooth velvety modeling of fruit, cloth, and ceramics',
    patch: {
      gouacheProStyle: 'filbertCream',
      gouacheProFlow: 56,
      gouacheProReactivate: 46,
      gouacheProChalk: 58,
      gouacheProTooth: 36,
      dry: 22,
      edge: 26,
      opacity: 100,
    },
  },
  {
    id: 'roundDetail',
    label: 'Pointed Round',
    shortLabel: 'Round',
    hint: 'Springy pointed tip for crisp light-over-dark highlights, stems, and fine rims',
    patch: {
      gouacheProStyle: 'roundDetail',
      gouacheProFlow: 46,
      gouacheProReactivate: 16,
      gouacheProChalk: 78,
      gouacheProTooth: 26,
      dry: 16,
      edge: 22,
      opacity: 100,
    },
  },
  {
    id: 'wetReactivate',
    label: 'Wet Blender',
    shortLabel: 'Wet Blend',
    hint: 'Damp soft mop — reactivates dried gouache underneath for soft wet-on-wet transitions',
    patch: {
      gouacheProStyle: 'wetReactivate',
      gouacheProFlow: 82,
      gouacheProReactivate: 84,
      gouacheProChalk: 34,
      gouacheProTooth: 28,
      dry: 8,
      edge: 18,
      opacity: 92,
    },
  },
  {
    id: 'dryTooth',
    label: 'Dry Brush',
    shortLabel: 'Dry Brush',
    hint: 'Flat split-bristle dry gouache — opaque loaded center with splayed parallel hairs and feathered rake tail',
    patch: {
      gouacheProStyle: 'dryTooth',
      gouacheProFlow: 18,
      gouacheProReactivate: 6,
      gouacheProChalk: 74,
      gouacheProTooth: 36,
      dry: 72,
      edge: 82,
      opacity: 100,
    },
  },
  {
    id: 'washUnderpaint',
    label: 'Tonal Wash',
    shortLabel: 'Wash',
    hint: 'Thinned matte gouache underpainting with granulation & delicate dried backrun edges',
    patch: {
      gouacheProStyle: 'washUnderpaint',
      gouacheProFlow: 94,
      gouacheProReactivate: 60,
      gouacheProChalk: 26,
      gouacheProTooth: 58,
      dry: 4,
      edge: 34,
      opacity: 76,
    },
  },
  {
    id: 'heavyStroke',
    label: 'Heavy Stroke',
    shortLabel: 'Heavy Stroke',
    hint: 'Bold expressive flat bristle slabs for Lasso & all brush tools — thick opaque body, white bristle slashes, ragged entry teeth & flying dry tails',
    patch: {
      gouacheProStyle: 'heavyStroke',
      gouacheProFlow: 26,
      gouacheProReactivate: 8,
      gouacheProChalk: 82,
      gouacheProTooth: 64,
      dry: 66,
      edge: 88,
      opacity: 100,
      auto: true,
    },
  },
];

export type OilProStyle =
  | 'hogBlock'
  | 'filbertBlend'
  | 'impastoLoad'
  | 'allaPrimaMix'
  | 'splitRake'
  | 'softGlaze';

export interface OilProPreset {
  id: OilProStyle;
  label: string;
  shortLabel: string;
  hint: string;
  patch: Partial<BrushSettings>;
}

export const OIL_PRO_PRESETS: OilProPreset[] = [
  {
    id: 'hogBlock',
    label: 'Etude Flat (Block)',
    shortLabel: 'Etude Flat',
    hint: 'Crisp square chisel landing, comb-teeth lift-off & slight edge smear over wet darks (00:53–01:10)',
    patch: {
      oilProStyle: 'hogBlock',
      oilProSplay: 48,
      oilProBody: 74,
      oilProMix: 54,
      oilProLoad: 78,
      dry: 26,
      edge: 48,
      oilBristleColorVar: 42,
      oilStrokeColorVar: 28,
      opacity: 100,
    },
  },
  {
    id: 'filbertBlend',
    label: 'Form Filbert',
    shortLabel: 'Filbert',
    hint: 'Rounded dome bright for curved orange & apple shadow modeling (01:13–01:24)',
    patch: {
      oilProStyle: 'filbertBlend',
      oilProSplay: 60,
      oilProBody: 58,
      oilProMix: 70,
      oilProLoad: 82,
      dry: 18,
      edge: 30,
      oilBristleColorVar: 30,
      oilStrokeColorVar: 20,
      opacity: 100,
    },
  },
  {
    id: 'impastoLoad',
    label: 'Loaded Slab',
    shortLabel: 'Loaded',
    hint: 'Thick dual-corner loaded bright that floats opaque over wet black with heel/side beads (01:25–01:35)',
    patch: {
      oilProStyle: 'impastoLoad',
      oilProSplay: 42,
      oilProBody: 96,
      oilProMix: 46,
      oilProLoad: 94,
      dry: 14,
      edge: 40,
      oilWetLook: true,
      oilBristleColorVar: 58,
      oilStrokeColorVar: 26,
      opacity: 100,
    },
  },
  {
    id: 'allaPrimaMix',
    label: 'Dirty Corner Mix',
    shortLabel: 'Wet Mix',
    hint: 'Un-homogenized palette ribbons pulling creamy streaks along flanks over wet underpaint (00:59–01:10)',
    patch: {
      oilProStyle: 'allaPrimaMix',
      oilProSplay: 64,
      oilProBody: 66,
      oilProMix: 88,
      oilProLoad: 84,
      dry: 12,
      edge: 34,
      oilBristleColorVar: 52,
      oilStrokeColorVar: 24,
      opacity: 96,
    },
  },
  {
    id: 'splitRake',
    label: 'Imprimatura Rake',
    shortLabel: 'Scrub Rake',
    hint: 'Spaced stiff hog bristles for energetic dry-weave imprimatura scrubs & combed drag (00:17–00:26)',
    patch: {
      oilProStyle: 'splitRake',
      oilProSplay: 70,
      oilProBody: 46,
      oilProMix: 38,
      oilProLoad: 46,
      dry: 66,
      edge: 82,
      oilBristleColorVar: 54,
      oilStrokeColorVar: 26,
      opacity: 92,
    },
  },
  {
    id: 'softGlaze',
    label: 'Solvent Wash',
    shortLabel: 'Solvent',
    hint: 'Fluid solvent-thinned glaze for transparent warm toning & loose chisel lines (00:17–00:41)',
    patch: {
      oilProStyle: 'softGlaze',
      oilProSplay: 44,
      oilProBody: 18,
      oilProMix: 52,
      oilProLoad: 92,
      dry: 16,
      edge: 20,
      oilBristleColorVar: 20,
      oilStrokeColorVar: 14,
      opacity: 68,
    },
  },
];

export type ProBrushTip = 'fanBarrel' | 'smallFlat' | 'thinDetail';

export interface ProBrushPreset {
  id: ProBrushTip;
  label: string;
  shortLabel: string;
  hint: string;
  patch: Partial<BrushSettings>;
}

export const PRO_BRUSH_PRESETS: ProBrushPreset[] = [
  {
    id: 'fanBarrel',
    label: 'Fan (Barrel Rotate)',
    shortLabel: 'Fan',
    hint: 'Tufted radial fan brush — rotate barrel/twist for wide rake sweeps (0°), wedge foliage (45°), or razor eaves (90°)',
    patch: {
      proBrushTip: 'fanBarrel',
      proBrushBarrelRoll: true,
      proBrushSeparation: 64,
      proBrushChalk: 84,
      proBrushFlow: 76,
      proBrushMix: 16,
      dry: 34,
      edge: 44,
      oilBristleColorVar: 28,
      oilStrokeColorVar: 16,
      opacity: 100,
    },
  },
  {
    id: 'smallFlat',
    label: 'Small Flat (Chisel)',
    shortLabel: 'Small Flat',
    hint: 'Crisp short rectangular chisel for opaque architectural blocks, cars, awnings & windows',
    patch: {
      proBrushTip: 'smallFlat',
      proBrushBarrelRoll: true,
      proBrushSeparation: 14,
      proBrushChalk: 92,
      proBrushFlow: 84,
      proBrushMix: 10,
      dry: 18,
      edge: 26,
      oilBristleColorVar: 16,
      oilStrokeColorVar: 10,
      opacity: 100,
    },
  },
  {
    id: 'thinDetail',
    label: 'Thin Detail (Liner)',
    shortLabel: 'Thin Brush',
    hint: 'Pointed sable liner for crisp cream-opaque spire highlights, mullions, taillights & wires',
    patch: {
      proBrushTip: 'thinDetail',
      proBrushBarrelRoll: false,
      proBrushSeparation: 0,
      proBrushChalk: 96,
      proBrushFlow: 94,
      proBrushMix: 6,
      dry: 8,
      edge: 12,
      oilBristleColorVar: 8,
      oilStrokeColorVar: 6,
      opacity: 100,
    },
  },
];

export interface BrushSettings {
  smooth: number;
  wobble: number;
  edge: number;
  organicDryEdge: boolean;
  blur: number;
  edgeBlurNoise: number;
  brush: number;
  spacing: number;
  curve: number;
  angle: number;
  auto: boolean;
  dry: number;
  dryScale: number;
  colour: number;
  warmcool: number;
  opacity: number;
  instant: boolean;
  newLayer: boolean;
  brushMode: boolean;
  accumulateReal: boolean;
  smudgeMode: boolean;
  wetSmudge: boolean;
  oilSmudge: boolean;
  oilMix: boolean;
  eraserMode: boolean;
  oilWetLook: boolean;
  wetLightAngle: number;
  wetLightIntensity: number;
  canvasWetLook: boolean;
  canvasWetTilt: boolean;
  canvasWetAngle: number;
  canvasWetReach: number;
  canvasWetIntensity: number;
  canvasWetLightX: number;
  canvasWetLightY: number;
  canvasWetSpecTightness: number;
  canvasWetShadowStrength: number;
  canvasWetHeightStrength: number;
  oilBristleColorVar: number;
  oilStrokeColorVar: number;
  oilBristleStyle: OilBristleStyle;
  proMode: boolean;
  pureNoise: boolean;
  pureNoisePreset: PureNoisePreset;
  pureNoiseSize: number;
  pureNoiseSpread: number;
  pureNoiseDensity: number;
  pureNoiseInward: boolean;
  hatchingCharcoal: boolean;
  hatchDensity: number;
  hatchWeight: number;
  hatchExtend: number;
  hatchCross: number;
  hatchCurve: number;
  hatchSpacing: number;
  mixerLasso: boolean;
  mixerSpread: number;
  mixerSize: number;
  mixerBalance: number;
  mixerInvert: boolean;
  lassoEdgeFade: number;
  lassoEdgeFadeDist: number;
  edgeJitter: number;
  edgeJitterSpacing: number;
  sPenOnly: boolean;
  wacomEraserTip: boolean;
  pencilDoubleTapEnabled: boolean;
  pencilDoubleTapAction: PencilDoubleTapAction;
  pencilTipDoubleTap: boolean;
  pencilTiltBrushEdges: boolean;
  pencilTiltStrength: number;
  touchColorPick: boolean;
  colorPickDelayMs: number;
  pressureSize: number;
  pressureSizeCurve: number;
  pressureDry: number;
  pressureOpacity: number;
  // Fan Brush specifics
  fanSpread: number;
  fanSeparation: number;
  fanStiffness: number;
  fanLoad: number;
  fanBarrelRotation: boolean;
  fanTiltRotation: boolean;
  fanTipAngle: number;
  // Wash Brush specifics
  washMode: boolean;
  washDilution: number;
  washConcentration: number;
  washPooling: number;
  washAbsorption: number;
  // Watercolor Brush specifics (reacts strongly to Wet Paper mode)
  wcDilution: number;
  wcPigment: number;
  wcGranulation: number;
  wcBloom: number;
  wcEdgeDark: number;
  // Smudge Brush specifics
  smudgeDilution: boolean;
  smudgePickup: number;
  smudgeMix: number;
  smudgeRadius: number;
  smudgeCarry: number;
  // Gouache Paint Pro system (still-life opaque matte gouache with live underlayer reactivation)
  gouachePro: boolean;
  gouacheProStyle: GouacheProStyle;
  gouacheProFlow: number;
  gouacheProReactivate: number;
  gouacheProChalk: number;
  gouacheProTooth: number;
  heavyStrokeAlpha: number;
  // Oil Pro system (physical multi-filament bristle tips & live wet-on-wet subtractive mixing)
  oilPro: boolean;
  oilProStyle: OilProStyle;
  oilProSplay: number;
  oilProBody: number;
  oilProMix: number;
  oilProLoad: number;
  // Pro Brush Mode (dedicated 3-brush gouache system: Fan Barrel, Small Flat, Thin Detail)
  proBrush: boolean;
  proBrushTip: ProBrushTip;
  proBrushTipAngle: number;
  proBrushBarrelRoll: boolean;
  proBrushTiltFollow: boolean;
  proBrushSeparation: number;
  proBrushChalk: number;
  proBrushFlow: number;
  proBrushMix: number;
  showTipVisualizer: boolean;
}

export const DEFAULT_SETTINGS: BrushSettings = {
  smooth: 0,
  wobble: 5,
  edge: 6,
  organicDryEdge: false,
  blur: 0,
  edgeBlurNoise: 0,
  brush: 5,
  spacing: 100,
  curve: 25,
  angle: 0,
  auto: true,
  dry: 50,
  dryScale: 100,
  colour: 0,
  warmcool: 35,
  opacity: 100,
  instant: true,
  newLayer: false,
  brushMode: true,
  accumulateReal: false,
  smudgeMode: false,
  wetSmudge: true,
  oilSmudge: false,
  oilMix: false,
  eraserMode: false,
  oilWetLook: false,
  wetLightAngle: 0,
  wetLightIntensity: 100,
  canvasWetLook: false,
  canvasWetTilt: false,
  canvasWetAngle: -45,
  canvasWetReach: 54,
  canvasWetIntensity: 100,
  canvasWetLightX: 24,
  canvasWetLightY: 24,
  canvasWetSpecTightness: 38,
  canvasWetShadowStrength: 75,
  canvasWetHeightStrength: 100,
  oilBristleColorVar: 38,
  oilStrokeColorVar: 25,
  oilBristleStyle: 'hogFlat',
  proMode: false,
  pureNoise: false,
  pureNoisePreset: 'stipple',
  pureNoiseSize: 22,
  pureNoiseSpread: 48,
  pureNoiseDensity: 38,
  pureNoiseInward: false,
  hatchingCharcoal: false,
  hatchDensity: 65,
  hatchWeight: 38,
  hatchExtend: 52,
  hatchCross: 0,
  hatchCurve: 0,
  hatchSpacing: 100,
  mixerLasso: false,
  mixerSpread: 58,
  mixerSize: 32,
  mixerBalance: 50,
  mixerInvert: false,
  lassoEdgeFade: 0,
  lassoEdgeFadeDist: 80,
  edgeJitter: 0,
  edgeJitterSpacing: 45,
  sPenOnly: false,
  wacomEraserTip: false,
  pencilDoubleTapEnabled: false,
  pencilDoubleTapAction: 'smudge',
  pencilTipDoubleTap: false,
  pencilTiltBrushEdges: true,
  pencilTiltStrength: 75,
  touchColorPick: false,
  colorPickDelayMs: 850,
  pressureSize: 80,
  pressureSizeCurve: 68,
  pressureDry: 65,
  pressureOpacity: 50,
  fanSpread: 65,
  fanSeparation: 62,
  fanStiffness: 55,
  fanLoad: 72,
  fanBarrelRotation: true,
  fanTiltRotation: false,
  fanTipAngle: 0,
  washMode: false,
  washDilution: 48,
  washConcentration: 60,
  washPooling: 55,
  washAbsorption: 50,
  wcDilution: 55,
  wcPigment: 62,
  wcGranulation: 68,
  wcBloom: 64,
  wcEdgeDark: 65,
  smudgeDilution: false,
  smudgePickup: 70,
  smudgeMix: 60,
  smudgeRadius: 55,
  smudgeCarry: 72,
  gouachePro: false,
  gouacheProStyle: 'flatBlock',
  gouacheProFlow: 50,
  gouacheProReactivate: 38,
  gouacheProChalk: 60,
  gouacheProTooth: 48,
  heavyStrokeAlpha: 0,
  oilPro: false,
  oilProStyle: 'hogBlock',
  oilProSplay: 58,
  oilProBody: 68,
  oilProMix: 62,
  oilProLoad: 74,
  proBrush: false,
  proBrushTip: 'fanBarrel',
  proBrushTipAngle: 0,
  proBrushBarrelRoll: true,
  proBrushTiltFollow: false,
  proBrushSeparation: 64,
  proBrushChalk: 84,
  proBrushFlow: 76,
  proBrushMix: 16,
  showTipVisualizer: true,
};

export const BUILT_IN_PRESETS: Record<
  'wet' | 'gouache' | 'dry' | 'scratchy',
  { label: string; patch: Partial<BrushSettings> }
> = {
  wet: {
    label: 'Wet',
    patch: { dry: 0, edge: 38, wobble: 5, curve: 18, colour: 35, warmcool: 25, opacity: 100 },
  },
  gouache: {
    label: 'Gouache',
    patch: { dry: 42, edge: 60, wobble: 8, curve: 25, colour: 50, warmcool: 35, opacity: 100 },
  },
  dry: {
    label: 'Dry',
    patch: { dry: 68, edge: 76, wobble: 10, curve: 12, colour: 45, warmcool: 30, opacity: 100 },
  },
  scratchy: {
    label: 'Scratchy',
    patch: { dry: 90, edge: 90, wobble: 12, curve: 8, colour: 55, warmcool: 40, opacity: 95 },
  },
};

export interface SavedPreset {
  id: string;
  name: string;
  settings: BrushSettings;
}

export const MAX_SAVED_PRESETS = 5;

export interface LayerMeta {
  id: string;
  name: string;
  visible: boolean;
  opacity: number; // 0..100
  clipped: boolean;
  lockedAlpha: boolean;
}

export interface StrokePoint {
  x: number;
  y: number;
  pressure: number; // 0..1
  hasPressure?: boolean;
  tiltX?: number;
  tiltY?: number;
  twist?: number;
  altitudeAngle?: number;
  azimuthAngle?: number;
  t?: number;
}

export type ActiveSelection =
  | {
      type: 'lasso';
      points: Array<{ x: number; y: number; pressure?: number; hasPressure?: boolean; t?: number }>;
      mode?: 'fill' | 'smudge';
    }
  | { type: 'rect'; x: number; y: number; w: number; h: number; mode?: 'fill' | 'smudge' }
  | { type: 'ellipse'; x: number; y: number; w: number; h: number; mode?: 'fill' | 'smudge' };

export interface PenAnchor {
  id: string;
  x: number;
  y: number;
  inX: number;
  inY: number;
  outX: number;
  outY: number;
  corner: boolean;
}

export interface PenPathData {
  anchors: PenAnchor[];
  closed: boolean;
}

export type PenBrushTarget =
  | 'auto'
  | 'psBrush'
  | 'brushTool'
  | 'oilBrush'
  | 'fanBrush'
  | 'washBrush'
  | 'watercolorBrush';

export interface PsActiveBrushInfo {
  toolId: string;
  brushName: string;
  diameter: number | null;
  hardness: number | null;
  angle: number | null;
  spacing: number | null;
  roundness: number | null;
  opacity: number | null;
  flow: number | null;
}

export interface PointerTelemetry {
  pointerType: string;
  pressure: number;
  tiltX: number;
  tiltY: number;
  twist?: number;
  altitudeAngle?: number;
  azimuthAngle?: number;
  active: boolean;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface TransformQuad {
  tl: Point2D;
  tr: Point2D;
  br: Point2D;
  bl: Point2D;
}

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type TransformKind = 'layer' | 'crop' | 'shape';
export type LayerTransformSubMode = 'scale' | 'warp';

export interface TransformSession {
  kind: TransformKind;
  layerSubMode: LayerTransformSubMode;
  layerId: string;
  srcCanvas: HTMLCanvasElement | null;
  srcBounds: { x: number; y: number; w: number; h: number } | null;
  quad: TransformQuad;
  crop: CropRect;
  baseLayerCanvas?: HTMLCanvasElement | null;
  keepSourceOnLayer?: boolean;
  stampCount?: number;
  dirtySinceBake?: boolean;
}

export interface PuppetShape {
  id: string;
  layerId: string;
  ox: number;
  oy: number;
  w: number;
  h: number;
  srcCanvas: HTMLCanvasElement;
  underCanvas: HTMLCanvasElement;
  controlPoints: Point2D[];
  order: number;
  /** Optional non-destructive rest pose data for timeline keyframing & tweening */
  restOx?: number;
  restOy?: number;
  restSrcCanvas?: HTMLCanvasElement;
  restBaseLayerCanvas?: HTMLCanvasElement;
  restControlPoints?: Point2D[];
}

export interface PsPuppetTargetMeta {
  docId: number;
  layerId: number;
  layerName: string;
  docWidth: number;
  docHeight: number;
  origOx: number;
  origOy: number;
  origW: number;
  origH: number;
  scaleX: number;
  scaleY: number;
  hadSelection: boolean;
  fullCutoutCanvas: HTMLCanvasElement;
}

export interface PuppetSession {
  shapeId: string;
  layerId: string;
  ox: number;
  oy: number;
  w: number;
  h: number;
  srcCanvas: HTMLCanvasElement;
  baseLayerCanvas: HTMLCanvasElement;
  origPoints: Point2D[];
  currPoints: Point2D[];
  selectedPointIdx: number | null;
  dirty: boolean;
  isEnvelope?: boolean;
  psHostTarget?: PsPuppetTargetMeta;
}

export type ShortcutActionId =
  | 'tool:lasso'
  | 'tool:smudgeLasso'
  | 'tool:rectMarquee'
  | 'tool:ellipseMarquee'
  | 'tool:brushTool'
  | 'tool:oilBrush'
  | 'tool:fanBrush'
  | 'tool:washBrush'
  | 'tool:watercolorBrush'
  | 'tool:penTool'
  | 'tool:tapeTool'
  | 'tool:puppetTool'
  | 'tool:eyedropper'
  | 'mode:eraser'
  | 'mode:toggleTape'
  | 'mode:wetPaper'
  | 'mode:smudge'
  | 'mode:wetSmudge'
  | 'mode:oilSmudge'
  | 'mode:oilMix'
  | 'mode:gouachePro'
  | 'mode:wash'
  | 'mode:pro'
  | 'mode:oilWet'
  | 'mode:canvasWet'
  | 'mode:pureNoise'
  | 'mode:hatchCharcoal'
  | 'mode:mixNoise'
  | 'noise:stipple'
  | 'noise:charcoal'
  | 'noise:spray'
  | 'noise:diagonal'
  | 'noise:spatter'
  | 'action:transform'
  | 'action:lassoPopover';

export type ShortcutMap = Record<ShortcutActionId, string>;

export interface ShortcutActionMeta {
  id: ShortcutActionId;
  label: string;
  group: 'Tools' | 'Smudge & Blend' | 'Noise & Hatch' | 'Modes & Studio';
  defaultKey: string;
}

export const SHORTCUT_ACTIONS: ShortcutActionMeta[] = [
  { id: 'tool:lasso', label: 'Lasso Tool', group: 'Tools', defaultKey: 'l' },
  { id: 'tool:smudgeLasso', label: 'Smudge Lasso Tool', group: 'Tools', defaultKey: 's' },
  { id: 'tool:rectMarquee', label: 'Rect Marquee Tool', group: 'Tools', defaultKey: 'm' },
  { id: 'tool:ellipseMarquee', label: 'Ellipse Marquee Tool', group: 'Tools', defaultKey: 'o' },
  { id: 'tool:brushTool', label: 'Brush Tool', group: 'Tools', defaultKey: 'b' },
  { id: 'tool:oilBrush', label: 'Oil Brush Tool', group: 'Tools', defaultKey: 'p' },
  { id: 'tool:fanBrush', label: 'Fan Brush Tool', group: 'Tools', defaultKey: 'f' },
  { id: 'tool:washBrush', label: 'Wash Brush Tool', group: 'Tools', defaultKey: 'w' },
  { id: 'tool:watercolorBrush', label: 'Watercolor Brush Tool', group: 'Tools', defaultKey: 'y' },
  { id: 'tool:penTool', label: 'Pen Tool (Curves & Paths)', group: 'Tools', defaultKey: 'd' },
  { id: 'tool:tapeTool', label: 'Masking Tape Tool', group: 'Tools', defaultKey: 'j' },
  { id: 'tool:puppetTool', label: 'Shape Puppet Tool', group: 'Tools', defaultKey: 'shift+p' },
  { id: 'tool:eyedropper', label: 'Pick Color (Eyedropper)', group: 'Tools', defaultKey: 'i' },

  { id: 'mode:smudge', label: 'Smudge Mode Toggle', group: 'Smudge & Blend', defaultKey: 'x' },
  { id: 'mode:wetSmudge', label: 'Wet Smudge Toggle', group: 'Smudge & Blend', defaultKey: 'q' },
  { id: 'mode:oilSmudge', label: 'Oil Smudge Toggle', group: 'Smudge & Blend', defaultKey: 'u' },
  { id: 'mode:oilMix', label: 'Oil Mix (Mix Tray Mode)', group: 'Smudge & Blend', defaultKey: '' },
  { id: 'mode:mixNoise', label: 'Mix Noise (Canvas Blend)', group: 'Smudge & Blend', defaultKey: 'v' },

  { id: 'mode:pureNoise', label: 'Pure Noise Toggle', group: 'Noise & Hatch', defaultKey: 'n' },
  { id: 'mode:hatchCharcoal', label: 'Hatching Charcoal Toggle', group: 'Noise & Hatch', defaultKey: 'h' },
  { id: 'noise:stipple', label: 'Noise Preset: Stipple', group: 'Noise & Hatch', defaultKey: '1' },
  { id: 'noise:charcoal', label: 'Noise Preset: Charcoal', group: 'Noise & Hatch', defaultKey: '2' },
  { id: 'noise:spray', label: 'Noise Preset: Mist', group: 'Noise & Hatch', defaultKey: '3' },
  { id: 'noise:diagonal', label: 'Noise Preset: Diagonal', group: 'Noise & Hatch', defaultKey: '4' },
  { id: 'noise:spatter', label: 'Noise Preset: Spatter', group: 'Noise & Hatch', defaultKey: '5' },

  { id: 'mode:eraser', label: 'Eraser Mode Toggle', group: 'Modes & Studio', defaultKey: 'e' },
  { id: 'mode:toggleTape', label: 'Masking Tape (Peel / Stick)', group: 'Modes & Studio', defaultKey: '\\' },
  { id: 'mode:wetPaper', label: 'Wet Paper Mode Toggle', group: 'Modes & Studio', defaultKey: 'shift+w' },
  { id: 'mode:wash', label: 'Wash Lasso Toggle', group: 'Modes & Studio', defaultKey: 'a' },
  { id: 'mode:gouachePro', label: 'Gouache Paint Pro Toggle', group: 'Modes & Studio', defaultKey: '' },
  { id: 'mode:pro', label: 'Pro Mode Toggle', group: 'Modes & Studio', defaultKey: 'g' },
  { id: 'mode:oilWet', label: 'Oil Wet Look Toggle', group: 'Modes & Studio', defaultKey: 'k' },
  { id: 'mode:canvasWet', label: 'Canvas Wet Look Toggle', group: 'Modes & Studio', defaultKey: 'c' },
  { id: 'action:transform', label: 'Transform / Crop Toggle', group: 'Modes & Studio', defaultKey: 't' },
  { id: 'action:lassoPopover', label: 'Quick Lasso & Edge Sliders', group: 'Modes & Studio', defaultKey: '/' },
];

export const DEFAULT_SHORTCUTS: ShortcutMap = SHORTCUT_ACTIONS.reduce((acc, item) => {
  acc[item.id] = item.defaultKey;
  return acc;
}, {} as ShortcutMap);

export type HistoryEntry =
  | {
      kind: 'patch';
      layerId: string;
      ox: number;
      oy: number;
      imageData: ImageData;
      prevActiveLayerId: string;
      createdLayerMeta?: LayerMeta;
      createdInsertIdx?: number;
      puppetShapes?: PuppetShape[];
    }
  | {
      kind: 'full';
      layers: LayerMeta[];
      activeLayerId: string;
      canvases: Array<{ id: string; imageData: ImageData }>;
      docSize?: { w: number; h: number };
      puppetShapes?: PuppetShape[];
    }
  | {
      kind: 'tape';
      strips: MaskingTapeStrip[];
    };

