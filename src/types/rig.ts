import { PenAnchor, Point2D } from './studio';

export type BoneInterpolation = 'linear' | 'smooth' | 'step';

export type SmartBoneTargetKind = 'vectorMorph' | 'boneOffset' | 'layerVisibility' | 'liquidBlend';

export interface SmartBoneVectorMorphTarget {
  shapeId: string;
  /** Offset deltas per anchor index at this Smart Bone angle stop */
  anchorDeltas: Array<{
    dx: number;
    dy: number;
    dInX: number;
    dInY: number;
    dOutX: number;
    dOutY: number;
  }>;
}

export interface SmartBoneOffsetTarget {
  boneId: string;
  dRotationRad: number;
  dTx?: number;
  dTy?: number;
}

export interface SmartBoneLayerVisTarget {
  layerId: string;
  visibleWhenInRange: boolean;
}

export interface SmartBoneStop {
  id: string;
  /** Bone delta angle in degrees from rest pose (e.g. -90 to +90) */
  angleDeg: number;
  vectorMorphs: SmartBoneVectorMorphTarget[];
  boneOffsets: SmartBoneOffsetTarget[];
  layerSwitches: SmartBoneLayerVisTarget[];
  liquidSmoothnessDelta?: number;
}

export interface SmartBoneAction {
  enabled: boolean;
  minDeg: number;
  maxDeg: number;
  stops: SmartBoneStop[];
}

export interface BoneNode {
  id: string;
  name: string;
  parentId: string | null;
  /** Rest head position in document coords (for root bone, or local offset from parent tail) */
  x: number;
  y: number;
  /** Rest length in document pixels */
  length: number;
  /** Rest local angle in radians relative to parent (or world if root) */
  restAngleRad: number;
  /** Rest local position offset from parent tail (usually 0,0 unless detached child bone) */
  localOffsetX: number;
  localOffsetY: number;
  color: string;
  /** Influence strength for automatic flexi-binding (0..200) */
  strength: number;
  /** Whether IK solver prefers bending this bone */
  ikEnabled: boolean;
  /** Optional angular limits around rest pose (degrees) */
  minAngleDeg?: number;
  maxAngleDeg?: number;
  /** Pin bone world position during IK */
  pinned?: boolean;
  /** Smart Bone configuration driving morphs/expressions/secondary motion */
  smartAction?: SmartBoneAction;
}

export interface BonePoseTransform {
  rotationRad: number;
  tx?: number;
  ty?: number;
  lengthScale?: number;
}

export interface BoneKeyframe {
  frame: number;
  easing: BoneInterpolation;
  poses: Record<string, BonePoseTransform>;
}

export interface EvaluatedBone {
  id: string;
  worldStart: Point2D;
  worldEnd: Point2D;
  worldAngleRad: number;
  restWorldStart: Point2D;
  restWorldEnd: Point2D;
  restWorldAngleRad: number;
  deltaRotationRad: number;
  length: number;
  parentId: string | null;
  color: string;
  isSmartBone: boolean;
  pinned: boolean;
}

export type LayerBindingMode = 'none' | 'layer' | 'flexi';

export interface LayerRigBinding {
  layerId: string;
  mode: LayerBindingMode;
  boneId: string | null;
  /** Optional multiple bones for flexi-bind; empty means all bones in skeleton */
  flexiBoneIds?: string[];
}

export interface LayerEffects {
  dropShadow?: {
    enabled: boolean;
    color: string;
    opacity: number; // 0..100
    blur: number; // px
    offsetX: number;
    offsetY: number;
  };
  outline?: {
    enabled: boolean;
    color: string;
    width: number; // px
  };
  glow?: {
    enabled: boolean;
    color: string;
    opacity: number; // 0..100
    blur: number; // px
  };
}

export type VectorPainterlyStyle = 'clean' | 'gouache' | 'watercolor';
export type LiquidShapeMode = 'add' | 'subtract' | 'blend';
export type LiquidPhysicsMode = 'none' | 'soft' | 'rigid';

export interface LiquidFloorLine {
  enabled: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  bodyMode: 'soft' | 'rigid';
  gravity: number;
  bounce: number;
  friction: number;
  squish: number;
}

export interface VectorShapeItem {
  id: string;
  name: string;
  layerId: string;
  anchors: PenAnchor[];
  closed: boolean;
  fillColor: string;
  fillEnabled: boolean;
  strokeColor: string;
  strokeWidth: number;
  strokeEnabled: boolean;
  opacity: number; // 0..100
  painterlyStyle: VectorPainterlyStyle;
  /** Optional bone binding for the entire shape or point-level */
  boundBoneId?: string | null;
  /** Per-anchor optional bone binding */
  anchorBoneIds?: Array<string | null>;
  /** Liquid Shape grouping & organic metaball fusion */
  isLiquid: boolean;
  liquidGroupId: string;
  liquidMode: LiquidShapeMode;
  liquidSmoothness: number; // 2..44 px
  /** Optional override for gravity/floor physics ('none' | 'soft' | 'rigid'); undefined follows floorLine.bodyMode for liquid shapes */
  physicsMode?: LiquidPhysicsMode;
  /** Optional frame where shape first appears; if keyed, stops after last keyframe unless another key is added */
  startFrame?: number;
  stoppedAfterKey?: boolean;
  /** Masking / clipping */
  clippedToPrev?: boolean;
  effects?: LayerEffects;
  order: number;
}

export interface VectorShapePoseSnapshot {
  anchors: PenAnchor[];
  fillColor?: string;
  strokeColor?: string;
  opacity?: number;
  liquidSmoothness?: number;
}

export interface VectorKeyframe {
  frame: number;
  easing: BoneInterpolation;
  shapes: Record<string, VectorShapePoseSnapshot>;
}

export interface SmartBoneRecordSession {
  boneId: string;
  stopId: string;
  targetAngleDeg: number;
  restSnapshot: Record<string, PenAnchor[]>;
  secondaryBoneOffsets?: SmartBoneOffsetTarget[];
}

export interface PuppetKeyframe {
  frame: number;
  easing: BoneInterpolation;
  shapes: Record<string, Point2D[]>;
}

export interface AnimationRigState {
  bones: BoneNode[];
  boneKeyframes: BoneKeyframe[];
  layerBindings: Record<string, LayerRigBinding>;
  layerEffects: Record<string, LayerEffects>;
  vectorShapes: VectorShapeItem[];
  vectorKeyframes: VectorKeyframe[];
  puppetKeyframes: PuppetKeyframe[];
  floorLine: LiquidFloorLine;
  boneStopFrame?: number | null;
}

export function createEmptyRigState(docW = 1400, docH = 980): AnimationRigState {
  return {
    bones: [],
    boneKeyframes: [],
    layerBindings: {},
    layerEffects: {},
    vectorShapes: [],
    vectorKeyframes: [],
    puppetKeyframes: [],
    boneStopFrame: null,
    floorLine: {
      enabled: false,
      x1: Math.round(docW * 0.08),
      y1: Math.round(docH * 0.8),
      x2: Math.round(docW * 0.92),
      y2: Math.round(docH * 0.8),
      bodyMode: 'soft',
      gravity: 1.15,
      bounce: 0.28,
      friction: 0.65,
      squish: 0.72,
    },
  };
}
