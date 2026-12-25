import { HistoryEntry, LayerMeta, PuppetShape } from './studio';
import { MaskingTapeStrip } from '../utils/maskingTape';

export const DEFAULT_TIMELINE_FRAMES = 100;

export interface AnimationFrame {
  id: string;
  layers: LayerMeta[];
  activeLayerId: string;
  canvases: Map<string, HTMLCanvasElement>;
  puppetShapes: PuppetShape[];
  tapeStrips: MaskingTapeStrip[];
  holdFrames: number; // 1..12 exposure multiplier
  /** When true, this frame inherits/holds the drawing from the previous non-held frame with zero duplicate canvas overhead */
  isHeldExposure?: boolean;
  /** When true, this frame is an unallocated blank frame-by-frame cel until painted/selected */
  isBlankCel?: boolean;
  flatCanvas: HTMLCanvasElement | null;
  thumbUrl: string | null;
  dirtyFlat: boolean;
  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
}

export interface AnimationTimelineTrack {
  id: string;
  name: string;
  visible: boolean;
  opacity: number; // 0..100
  locked: boolean;
  frames: AnimationFrame[];
}

export interface OnionSkinSettings {
  enabled: boolean;
  prevCount: number; // 0..3
  nextCount: number; // 0..3
  opacity: number; // 10..80 (%)
  tinted: boolean;
  loopWrap: boolean;
}

export interface OnionSkinOverlay {
  canvas: HTMLCanvasElement;
  tintColor: string | null;
  opacity: number; // 0..1
}

export const DEFAULT_ONION_SKIN: OnionSkinSettings = {
  enabled: true,
  prevCount: 1,
  nextCount: 1,
  opacity: 44,
  tinted: true,
  loopWrap: false,
};

export const ANIMATION_FPS_PRESETS = [6, 8, 12, 15, 24, 30] as const;

export type AnimationExportFormat = 'webm' | 'zip' | 'spritesheet';
