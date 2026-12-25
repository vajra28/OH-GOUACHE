import { BrushSettings, ToolId } from '../types/studio';

export const SHAPE_TOOL_IDS: ReadonlyArray<ToolId> = [
  'lasso',
  'rectMarquee',
  'ellipseMarquee',
  'smudgeLasso',
];

export const BRUSH_TOOL_IDS: ReadonlyArray<ToolId> = [
  'brushTool',
  'oilBrush',
  'fanBrush',
  'washBrush',
  'watercolorBrush',
];

export const RIG_TOOL_IDS: ReadonlyArray<ToolId> = [
  'bonePose',
  'boneAdd',
  'boneReparent',
  'boneBind',
  'vectorShape',
  'liquidShape',
  'pointTweak',
];

export type ActiveToolContextId =
  | 'eraser'
  | 'oilPro'
  | 'proBrush'
  | 'gouachePro'
  | 'proMode'
  | 'pureNoise'
  | 'hatchingCharcoal'
  | 'mixerLasso'
  | 'smudge'
  | 'watercolorBrush'
  | 'wash'
  | 'fanBrush'
  | 'oilBrush'
  | 'brushTool'
  | 'lasso'
  | 'rectMarquee'
  | 'ellipseMarquee'
  | 'penTool'
  | 'tapeTool'
  | 'puppetTool'
  | 'eyedropper'
  | 'rig';

export interface ActiveToolContextMeta {
  id: ActiveToolContextId;
  label: string;
  shortLabel: string;
  accent: string;
  canTurnOffMode: boolean;
  isBrushLike: boolean;
  isShapeLike: boolean;
}

export function isShapeTool(tool: ToolId): boolean {
  return SHAPE_TOOL_IDS.includes(tool);
}

export function isBrushTool(tool: ToolId): boolean {
  return BRUSH_TOOL_IDS.includes(tool);
}

export function isRigTool(tool: ToolId): boolean {
  return RIG_TOOL_IDS.includes(tool);
}

/**
 * Resolves the single authoritative active tool/mode/FX context so settings panels
 * show ONLY the controls that actually affect the strokes the user is making right now.
 * Mirrors the exact precedence order used by PaintCanvas and ActiveToolLiveBar.
 */
export function resolveActiveToolContext(
  tool: ToolId,
  settings: BrushSettings,
  animationMode = false
): ActiveToolContextMeta {
  const shape = tool === 'lasso' || tool === 'rectMarquee' || tool === 'ellipseMarquee';
  const paintCapable = shape || isBrushTool(tool);

  if (animationMode && isRigTool(tool)) {
    return {
      id: 'rig',
      label: 'Rig Tool',
      shortLabel: 'Rig',
      accent: '#38bdf8',
      canTurnOffMode: false,
      isBrushLike: false,
      isShapeLike: false,
    };
  }

  if (tool === 'eyedropper') {
    return {
      id: 'eyedropper',
      label: 'Color Picker',
      shortLabel: 'Pick',
      accent: '#e6b673',
      canTurnOffMode: false,
      isBrushLike: false,
      isShapeLike: false,
    };
  }

  if (tool === 'tapeTool') {
    return {
      id: 'tapeTool',
      label: 'Masking Tape',
      shortLabel: 'Tape',
      accent: '#3b82f6',
      canTurnOffMode: false,
      isBrushLike: false,
      isShapeLike: false,
    };
  }

  if (tool === 'penTool') {
    return {
      id: 'penTool',
      label: 'Pen Path',
      shortLabel: 'Pen',
      accent: '#6366f1',
      canTurnOffMode: false,
      isBrushLike: true,
      isShapeLike: false,
    };
  }

  if (tool === 'puppetTool') {
    return {
      id: 'puppetTool',
      label: 'Puppet Warp',
      shortLabel: 'Puppet',
      accent: '#0284c7',
      canTurnOffMode: false,
      isBrushLike: false,
      isShapeLike: false,
    };
  }

  if (tool === 'eraser' || (settings.eraserMode && paintCapable)) {
    return {
      id: 'eraser',
      label: 'Eraser Mode',
      shortLabel: 'Eraser',
      accent: '#d94848',
      canTurnOffMode: settings.eraserMode && tool !== 'eraser',
      isBrushLike: isBrushTool(tool),
      isShapeLike: shape,
    };
  }

  const isSmudgeActive =
    tool === 'smudgeLasso' || settings.smudgeMode || settings.oilSmudge;

  if (isSmudgeActive) {
    const smudgeName = settings.oilSmudge
      ? settings.oilMix
        ? 'Oil Mix'
        : 'Oil Smudge'
      : settings.wetSmudge
      ? 'Wet Smudge'
      : 'Smudge';
    return {
      id: 'smudge',
      label: smudgeName,
      shortLabel: smudgeName,
      accent: settings.oilSmudge
        ? settings.oilMix
          ? '#10b981'
          : '#d97706'
        : settings.wetSmudge
        ? '#14b8a6'
        : '#c9812e',
      canTurnOffMode: Boolean(settings.smudgeMode || settings.oilSmudge),
      isBrushLike: isBrushTool(tool),
      isShapeLike: shape || tool === 'smudgeLasso',
    };
  }

  if (settings.proBrush && (shape || tool === 'brushTool' || tool === 'oilBrush' || tool === 'fanBrush')) {
    const tipName =
      settings.proBrushTip === 'fanBarrel'
        ? 'Pro Fan'
        : settings.proBrushTip === 'smallFlat'
        ? 'Pro Flat'
        : 'Pro Thin';
    return {
      id: 'proBrush',
      label: `Pro Brush · ${tipName.replace('Pro ', '')}`,
      shortLabel: tipName,
      accent: '#38bdf8',
      canTurnOffMode: true,
      isBrushLike: isBrushTool(tool),
      isShapeLike: shape,
    };
  }

  if (settings.oilPro && (shape || tool === 'brushTool' || tool === 'oilBrush' || tool === 'fanBrush')) {
    return {
      id: 'oilPro',
      label: 'Oil Pro',
      shortLabel: 'Oil Pro',
      accent: '#d97706',
      canTurnOffMode: true,
      isBrushLike: isBrushTool(tool),
      isShapeLike: shape,
    };
  }

  if (settings.gouachePro && (shape || tool === 'brushTool')) {
    return {
      id: 'gouachePro',
      label: 'Gouache Pro',
      shortLabel: 'Gouache Pro',
      accent: '#b85d3b',
      canTurnOffMode: true,
      isBrushLike: isBrushTool(tool),
      isShapeLike: shape,
    };
  }

  if (settings.proMode && shape) {
    return {
      id: 'proMode',
      label: 'Pro Mode (1 Stroke)',
      shortLabel: 'Pro Mode',
      accent: '#f59e0b',
      canTurnOffMode: true,
      isBrushLike: false,
      isShapeLike: true,
    };
  }

  if (settings.pureNoise && (shape || tool === 'brushTool')) {
    return {
      id: 'pureNoise',
      label: 'Pure Noise FX',
      shortLabel: 'Noise FX',
      accent: '#14b8a6',
      canTurnOffMode: true,
      isBrushLike: isBrushTool(tool),
      isShapeLike: shape,
    };
  }

  if (settings.hatchingCharcoal && (shape || tool === 'brushTool')) {
    return {
      id: 'hatchingCharcoal',
      label: 'Hatch Charcoal FX',
      shortLabel: 'Hatch FX',
      accent: '#d97706',
      canTurnOffMode: true,
      isBrushLike: isBrushTool(tool),
      isShapeLike: shape,
    };
  }

  if (settings.mixerLasso && (shape || tool === 'brushTool')) {
    return {
      id: 'mixerLasso',
      label: 'Mix Noise',
      shortLabel: 'Mix Noise',
      accent: '#a855f7',
      canTurnOffMode: true,
      isBrushLike: isBrushTool(tool),
      isShapeLike: shape,
    };
  }

  if (tool === 'watercolorBrush') {
    return {
      id: 'watercolorBrush',
      label: 'Watercolor',
      shortLabel: 'Water',
      accent: '#0ea5e9',
      canTurnOffMode: false,
      isBrushLike: true,
      isShapeLike: false,
    };
  }

  if (tool === 'washBrush' || (settings.washMode && shape)) {
    return {
      id: 'wash',
      label: tool === 'washBrush' ? 'Wash Brush' : 'Wash Lasso',
      shortLabel: 'Wash',
      accent: '#0284c7',
      canTurnOffMode: settings.washMode && tool !== 'washBrush',
      isBrushLike: tool === 'washBrush',
      isShapeLike: shape,
    };
  }

  if (tool === 'fanBrush') {
    return {
      id: 'fanBrush',
      label: 'Fan Brush',
      shortLabel: 'Fan',
      accent: '#4584f3',
      canTurnOffMode: false,
      isBrushLike: true,
      isShapeLike: false,
    };
  }

  if (tool === 'oilBrush') {
    return {
      id: 'oilBrush',
      label: 'Oil Brush',
      shortLabel: 'Oil',
      accent: '#3b82f6',
      canTurnOffMode: false,
      isBrushLike: true,
      isShapeLike: false,
    };
  }

  if (tool === 'brushTool') {
    return {
      id: 'brushTool',
      label: 'Gouache Brush',
      shortLabel: 'Brush',
      accent: '#4584f3',
      canTurnOffMode: false,
      isBrushLike: true,
      isShapeLike: false,
    };
  }

  if (tool === 'rectMarquee') {
    return {
      id: 'rectMarquee',
      label: 'Rectangle Fill',
      shortLabel: 'Rect',
      accent: '#4584f3',
      canTurnOffMode: false,
      isBrushLike: false,
      isShapeLike: true,
    };
  }

  if (tool === 'ellipseMarquee') {
    return {
      id: 'ellipseMarquee',
      label: 'Ellipse Fill',
      shortLabel: 'Ellipse',
      accent: '#4584f3',
      canTurnOffMode: false,
      isBrushLike: false,
      isShapeLike: true,
    };
  }

  return {
    id: 'lasso',
    label: 'Lasso Fill',
    shortLabel: 'Lasso',
    accent: '#4584f3',
    canTurnOffMode: false,
    isBrushLike: false,
    isShapeLike: true,
  };
}
