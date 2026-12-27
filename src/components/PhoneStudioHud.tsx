import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Contrast,
  Crop,
  Download,
  Droplets,
  Eraser,
  EyeOff,
  Feather,
  FilePlus2,
  Film,
  Grip,
  Hash,
  Keyboard,
  Layers as LayersIcon,
  Lightbulb,
  Lock,
  Magnet,
  Maximize2,
  Menu,
  Minimize2,
  Move,
  Paintbrush,
  Pin,
  PinOff,
  Pipette,
  Redo2,
  RotateCcw,
  Save,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
  Waves,
  Blend,
  X,
} from 'lucide-react';
import { clamp } from '../engine/gouacheEngine';
import { BrushSettings, ToolId } from '../types/studio';
import {
  applyTemperatureShift,
  hsvToRgb,
  labToRgb,
  lockColorToLabL,
  rgbToHsv,
  rgbToLab,
} from '../utils/colorTemp';
import {
  ColorPanelMode,
  InlineColorWheel,
  readStoredColorPanelMode,
  writeStoredColorPanelMode,
} from './BrushStudioControls';
import { StylusScrollArea } from './StylusScrollArea';
import {
  isBrushTool,
  isShapeTool,
  resolveActiveToolContext,
} from '../utils/activeToolContext';

type Rgb = [number, number, number];
type StudioTabId = 'rig' | 'paint' | 'presets' | 'brush' | 'edge' | 'spen';

function rgbToHex(rgb: Rgb): string {
  return (
    '#' +
    rgb
      .map((c) => clamp(Math.round(c), 0, 255).toString(16).padStart(2, '0'))
      .join('')
  );
}

function rgbCss(rgb: Rgb): string {
  return `rgb(${clamp(Math.round(rgb[0]), 0, 255)}, ${clamp(Math.round(rgb[1]), 0, 255)}, ${clamp(Math.round(rgb[2]), 0, 255)})`;
}

function parseHexToRgb(hex: string): Rgb | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

const QUICK_SWATCHES: Rgb[] = [
  [244, 240, 232],
  [217, 179, 130],
  [214, 104, 83],
  [168, 56, 59],
  [230, 182, 115],
  [92, 138, 96],
  [48, 112, 140],
  [38, 94, 168],
  [34, 48, 84],
  [104, 78, 128],
  [92, 68, 54],
  [26, 26, 32],
];

type PanelId = 'color' | 'dynamics' | 'tools';
type PanelRect = { x: number; y: number; w: number; h: number };
type PanelSeams = { top: boolean; bottom: boolean; left: boolean; right: boolean };
type ToolsLayout = 'horizontal' | 'vertical';

const EMPTY_SEAMS: PanelSeams = { top: false, bottom: false, left: false, right: false };
const PANEL_MARGIN = 6;
const PANEL_GAP = 2;
const SNAP_THRESHOLD = 18;
const ALIGN_THRESHOLD = 14;
const COLOR_PANEL_MAX_SCALE = 2.0;
const DYNAMICS_PANEL_MAX_SCALE = 2.0;
const TOOLS_PANEL_MAX_SCALE = 1.4;

function createEmptyAllSeams(): Record<PanelId, PanelSeams> {
  return {
    color: { ...EMPTY_SEAMS },
    dynamics: { ...EMPTY_SEAMS },
    tools: { ...EMPTY_SEAMS },
  };
}

function seamsEqual(a: Record<PanelId, PanelSeams>, b: Record<PanelId, PanelSeams>): boolean {
  const ids: PanelId[] = ['color', 'dynamics', 'tools'];
  for (const id of ids) {
    if (
      a[id].top !== b[id].top ||
      a[id].bottom !== b[id].bottom ||
      a[id].left !== b[id].left ||
      a[id].right !== b[id].right
    ) {
      return false;
    }
  }
  return true;
}

function rectsOverlap(a: PanelRect, b: PanelRect, gap = 0): boolean {
  return (
    a.x < b.x + b.w + gap &&
    a.x + a.w + gap > b.x &&
    a.y < b.y + b.h + gap &&
    a.y + a.h + gap > b.y
  );
}

function overlapArea(a: PanelRect, b: PanelRect, gap = 0): number {
  const ox = Math.max(0, Math.min(a.x + a.w + gap, b.x + b.w) - Math.max(a.x, b.x - gap));
  const oy = Math.max(0, Math.min(a.y + a.h + gap, b.y + b.h) - Math.max(a.y, b.y - gap));
  return ox * oy;
}

function computeAllPanelSeams(
  rects: Partial<Record<PanelId, PanelRect>>,
  tol = 6
): Record<PanelId, PanelSeams> {
  const out = createEmptyAllSeams();
  const ids = (Object.keys(rects) as PanelId[]).filter((id) => {
    const r = rects[id];
    return Boolean(r && r.w > 0 && r.h > 0);
  });
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const idA = ids[i];
      const idB = ids[j];
      const a = rects[idA]!;
      const b = rects[idB]!;
      const horizOverlap = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 4;
      const vertOverlap = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 4;
      if (horizOverlap && Math.abs(a.y + a.h - b.y) <= tol) {
        out[idA].bottom = true;
        out[idB].top = true;
      } else if (horizOverlap && Math.abs(a.y - (b.y + b.h)) <= tol) {
        out[idA].top = true;
        out[idB].bottom = true;
      }
      if (vertOverlap && Math.abs(a.x + a.w - b.x) <= tol) {
        out[idA].right = true;
        out[idB].left = true;
      } else if (vertOverlap && Math.abs(a.x - (b.x + b.w)) <= tol) {
        out[idA].left = true;
        out[idB].right = true;
      }
    }
  }
  return out;
}

type PairSide = 'right' | 'left' | 'bottom' | 'top';
type PairAlign = 'start' | 'center' | 'end';
type CoupledScaleSnapshot = {
  partnerId: 'color' | 'dynamics';
  side: PairSide;
  align: PairAlign;
  startPartnerScale: number;
  startSelfNatW: number;
  startSelfNatH: number;
  startPartnerNatW: number;
  startPartnerNatH: number;
  groupLeft: number;
  groupTop: number;
  selfFloating: boolean;
  partnerFloating: boolean;
};

function detectAttachedPairSide(
  self: PanelRect,
  partner: PanelRect,
  tol = 8
): { side: PairSide; align: PairAlign } | null {
  const horizOverlap = Math.min(self.x + self.w, partner.x + partner.w) - Math.max(self.x, partner.x) > 4;
  const vertOverlap = Math.min(self.y + self.h, partner.y + partner.h) - Math.max(self.y, partner.y) > 4;

  const pickAlign = (s0: number, sLen: number, p0: number, pLen: number): PairAlign => {
    const dStart = Math.abs(p0 - s0);
    const dCenter = Math.abs(p0 + pLen * 0.5 - (s0 + sLen * 0.5));
    const dEnd = Math.abs(p0 + pLen - (s0 + sLen));
    if (dStart <= dCenter && dStart <= dEnd) return 'start';
    if (dEnd <= dCenter) return 'end';
    return 'center';
  };

  let bestSide: PairSide | null = null;
  let bestGap = tol + 1;

  if (vertOverlap) {
    const gRight = Math.abs(self.x + self.w - partner.x);
    if (gRight <= tol && gRight < bestGap) {
      bestGap = gRight;
      bestSide = 'right';
    }
    const gLeft = Math.abs(partner.x + partner.w - self.x);
    if (gLeft <= tol && gLeft < bestGap) {
      bestGap = gLeft;
      bestSide = 'left';
    }
  }
  if (horizOverlap) {
    const gBot = Math.abs(self.y + self.h - partner.y);
    if (gBot <= tol && gBot < bestGap) {
      bestGap = gBot;
      bestSide = 'bottom';
    }
    const gTop = Math.abs(partner.y + partner.h - self.y);
    if (gTop <= tol && gTop < bestGap) {
      bestGap = gTop;
      bestSide = 'top';
    }
  }

  if (!bestSide) return null;
  const align =
    bestSide === 'right' || bestSide === 'left'
      ? pickAlign(self.y, self.h, partner.y, partner.h)
      : pickAlign(self.x, self.w, partner.x, partner.w);
  return { side: bestSide, align };
}

function resolveMultiPanelSnapAndAvoidOverlap(
  rawX: number,
  rawY: number,
  w: number,
  h: number,
  obstacles: PanelRect[],
  vpW: number,
  vpH: number,
  allowCrossAlign = true,
  snapTargets?: PanelRect[],
  prevPos?: { x: number; y: number }
): { x: number; y: number } {
  const maxX = Math.max(PANEL_MARGIN, vpW - w - PANEL_MARGIN);
  const maxY = Math.max(PANEL_MARGIN, vpH - h - PANEL_MARGIN);
  let x = clamp(rawX, PANEL_MARGIN, maxX);
  let y = clamp(rawY, PANEL_MARGIN, maxY);

  const validOthers = obstacles.filter((o) => o.w > 0 && o.h > 0);
  if (validOthers.length === 0) {
    return { x: Math.round(x), y: Math.round(y) };
  }

  const gap = PANEL_GAP;
  const anyOverlap = (cx: number, cy: number) =>
    validOthers.some((o) => rectsOverlap({ x: cx, y: cy, w, h }, o, gap - 0.5));
  const totalOverlap = (cx: number, cy: number) =>
    validOthers.reduce((acc, o) => acc + overlapArea({ x: cx, y: cy, w, h }, o, gap - 0.5), 0);

  if (anyOverlap(x, y)) {
    // 1. Try smooth axis-separated slides from the previous valid position first
    //    so panels glide along obstacle edges instead of teleporting across corners.
    if (prevPos) {
      const px = clamp(prevPos.x, PANEL_MARGIN, maxX);
      const py = clamp(prevPos.y, PANEL_MARGIN, maxY);
      const slideXClean = !anyOverlap(x, py);
      const slideYClean = !anyOverlap(px, y);
      if (slideXClean && slideYClean) {
        const dSlideX = Math.hypot(x - rawX, py - rawY);
        const dSlideY = Math.hypot(px - rawX, y - rawY);
        return dSlideX <= dSlideY
          ? { x: Math.round(x), y: Math.round(py) }
          : { x: Math.round(px), y: Math.round(y) };
      }
      if (slideXClean) return { x: Math.round(x), y: Math.round(py) };
      if (slideYClean) return { x: Math.round(px), y: Math.round(y) };
    }

    const candidates: Array<{ x: number; y: number; dist: number; prevDist: number; overlap: number }> = [];
    const pushCandidate = (tx: number, ty: number) => {
      const cx = clamp(tx, PANEL_MARGIN, maxX);
      const cy = clamp(ty, PANEL_MARGIN, maxY);
      candidates.push({
        x: cx,
        y: cy,
        dist: Math.hypot(cx - x, cy - y),
        prevDist: prevPos ? Math.hypot(cx - prevPos.x, cy - prevPos.y) : 0,
        overlap: totalOverlap(cx, cy),
      });
    };

    for (const o of validOthers) {
      pushCandidate(x, o.y - h - gap);
      pushCandidate(x, o.y + o.h + gap);
      pushCandidate(o.x - w - gap, y);
      pushCandidate(o.x + o.w + gap, y);
    }
    if (validOthers.length > 1) {
      const minX = Math.min(...validOthers.map((o) => o.x));
      const maxOX = Math.max(...validOthers.map((o) => o.x + o.w));
      const minY = Math.min(...validOthers.map((o) => o.y));
      const maxOY = Math.max(...validOthers.map((o) => o.y + o.h));
      pushCandidate(x, minY - h - gap);
      pushCandidate(x, maxOY + gap);
      pushCandidate(minX - w - gap, y);
      pushCandidate(maxOX + gap, y);
      for (const o of validOthers) {
        pushCandidate(PANEL_MARGIN, o.y + o.h + gap);
        pushCandidate(maxX, o.y + o.h + gap);
        pushCandidate((vpW - w) * 0.5, o.y + o.h + gap);
      }
    }
    // Also include previous valid position as a safe anti-flicker fallback
    if (prevPos) {
      pushCandidate(prevPos.x, prevPos.y);
    }
    const clean = candidates.filter((c) => c.overlap <= 0.1);
    if (clean.length > 0) {
      clean.sort((a, b) => a.dist + 0.35 * a.prevDist - (b.dist + 0.35 * b.prevDist));
      x = clean[0].x;
      y = clean[0].y;
    } else {
      candidates.sort((a, b) => a.overlap - b.overlap || a.prevDist - b.prevDist || a.dist - b.dist);
      x = candidates[0].x;
      y = candidates[0].y;
    }
  } else {
    const validSnapTargets = (snapTargets ?? validOthers).filter((o) => o.w > 0 && o.h > 0);
    if (validSnapTargets.length > 0) {
      let bestXDist = SNAP_THRESHOLD + 1;
      let bestXVal: number | null = null;
      let snappedXOther: PanelRect | null = null;
      let bestYDist = SNAP_THRESHOLD + 1;
      let bestYVal: number | null = null;
      let snappedYOther: PanelRect | null = null;

      for (const o of validSnapTargets) {
        const horizOverlap = x + w > o.x - SNAP_THRESHOLD && x < o.x + o.w + SNAP_THRESHOLD;
        const vertOverlap = y + h > o.y - SNAP_THRESHOLD && y < o.y + o.h + SNAP_THRESHOLD;

        if (horizOverlap) {
          const targetTop = o.y - h - gap;
          const dTop = Math.abs(y - targetTop);
          if (targetTop >= PANEL_MARGIN && dTop <= SNAP_THRESHOLD && dTop < bestYDist) {
            bestYDist = dTop;
            bestYVal = targetTop;
            snappedYOther = o;
          }
          const targetBot = o.y + o.h + gap;
          const dBot = Math.abs(y - targetBot);
          if (targetBot <= maxY && dBot <= SNAP_THRESHOLD && dBot < bestYDist) {
            bestYDist = dBot;
            bestYVal = targetBot;
            snappedYOther = o;
          }
        }

        if (vertOverlap) {
          const targetLeft = o.x - w - gap;
          const dLeft = Math.abs(x - targetLeft);
          if (targetLeft >= PANEL_MARGIN && dLeft <= SNAP_THRESHOLD && dLeft < bestXDist) {
            bestXDist = dLeft;
            bestXVal = targetLeft;
            snappedXOther = o;
          }
          const targetRight = o.x + o.w + gap;
          const dRight = Math.abs(x - targetRight);
          if (targetRight <= maxX && dRight <= SNAP_THRESHOLD && dRight < bestXDist) {
            bestXDist = dRight;
            bestXVal = targetRight;
            snappedXOther = o;
          }
        }
      }

      if (bestYVal !== null && !anyOverlap(x, bestYVal)) {
        y = bestYVal;
      } else {
        snappedYOther = null;
      }
      if (bestXVal !== null && !anyOverlap(bestXVal, y)) {
        x = bestXVal;
      } else {
        snappedXOther = null;
      }

      if (allowCrossAlign) {
        if (snappedYOther && !snappedXOther) {
          const o = snappedYOther;
          const alignX = [
            { val: o.x, dist: Math.abs(x - o.x) },
            { val: o.x + (o.w - w) * 0.5, dist: Math.abs(x - (o.x + (o.w - w) * 0.5)) },
            { val: o.x + o.w - w, dist: Math.abs(x - (o.x + o.w - w)) },
          ].sort((a, b) => a.dist - b.dist);
          if (alignX[0].dist <= ALIGN_THRESHOLD) {
            const cx = clamp(Math.round(alignX[0].val), PANEL_MARGIN, maxX);
            if (!anyOverlap(cx, y)) x = cx;
          }
        } else if (snappedXOther && !snappedYOther) {
          const o = snappedXOther;
          const alignY = [
            { val: o.y, dist: Math.abs(y - o.y) },
            { val: o.y + (o.h - h) * 0.5, dist: Math.abs(y - (o.y + (o.h - h) * 0.5)) },
            { val: o.y + o.h - h, dist: Math.abs(y - (o.y + o.h - h)) },
          ].sort((a, b) => a.dist - b.dist);
          if (alignY[0].dist <= ALIGN_THRESHOLD) {
            const cy = clamp(Math.round(alignY[0].val), PANEL_MARGIN, maxY);
            if (!anyOverlap(x, cy)) y = cy;
          }
        }
      }
    }
  }

  return { x: Math.round(x), y: Math.round(y) };
}

function renderPanelSeams(seams: PanelSeams, activeGlow: boolean) {
  const cls = activeGlow
    ? 'bg-[#60a5fa] shadow-[0_0_8px_rgba(96,165,250,0.95)]'
    : 'bg-[#4584f3]/65 shadow-[0_0_6px_rgba(69,132,243,0.55)]';
  return (
    <>
      {seams.top && (
        <span aria-hidden="true" className={`pointer-events-none absolute inset-x-2 -top-[1px] h-[2px] rounded-full z-20 ${cls}`} />
      )}
      {seams.bottom && (
        <span aria-hidden="true" className={`pointer-events-none absolute inset-x-2 -bottom-[1px] h-[2px] rounded-full z-20 ${cls}`} />
      )}
      {seams.left && (
        <span aria-hidden="true" className={`pointer-events-none absolute inset-y-2 -left-[1px] w-[2px] rounded-full z-20 ${cls}`} />
      )}
      {seams.right && (
        <span aria-hidden="true" className={`pointer-events-none absolute inset-y-2 -right-[1px] w-[2px] rounded-full z-20 ${cls}`} />
      )}
    </>
  );
}

interface MiniGradientSliderProps {
  ariaLabel: string;
  shortLabel?: string;
  value: number;
  min: number;
  max: number;
  background: string;
  trackHeight?: number;
  thumbSize?: number;
  valueSuffix?: string;
  signed?: boolean;
  onChange: (value: number) => void;
}

/** Custom pointer-captured gradient slider with generous hitbox and sleek slim track */
const MiniGradientSlider: React.FC<MiniGradientSliderProps> = ({
  ariaLabel,
  shortLabel,
  value,
  min,
  max,
  background,
  trackHeight = 5,
  thumbSize = 11,
  valueSuffix = '%',
  signed = false,
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const ratio = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;

  const updateFromX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const r = clamp((clientX - rect.left) / (rect.width || 1), 0, 1);
    onChange(clamp(Math.round(min + r * (max - min)), min, max));
  };

  const formattedVal =
    signed && value > 0 ? `+${value}${valueSuffix}` : `${value}${valueSuffix}`;

  return (
    <div className={`flex items-center gap-1.5 min-w-0 ${shortLabel ? 'h-[17px]' : 'h-[15px]'}`}>
      {shortLabel && (
        <span className="text-[8.5px] font-medium text-[#b5bac8] whitespace-nowrap shrink-0 w-[34px] leading-none truncate">
          {shortLabel}
        </span>
      )}
      <div
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          pointerIdRef.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          setDragging(true);
          updateFromX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          e.preventDefault();
          e.stopPropagation();
          updateFromX(e.clientX);
        }}
        onPointerUp={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          pointerIdRef.current = null;
          setDragging(false);
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {}
        }}
        onPointerCancel={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          pointerIdRef.current = null;
          setDragging(false);
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 5 : 1;
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(clamp(value + step, min, max));
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(clamp(value - step, min, max));
          }
        }}
        className="relative flex-1 min-w-[44px] h-full flex items-center touch-none select-none cursor-ew-resize"
      >
        <div
          ref={trackRef}
          style={{ height: trackHeight, background }}
          className="relative w-full rounded-full border border-white/15"
        >
          <span
            style={{
              left: `${(ratio * 100).toFixed(2)}%`,
              width: thumbSize,
              height: thumbSize,
            }}
            className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black/50 shadow-[0_1px_4px_rgba(0,0,0,0.8)] transition-transform ${
              dragging ? 'bg-white scale-115 ring-2 ring-[#4584f3]/70' : 'bg-[#f4f6fa]'
            }`}
          />
        </div>

        {dragging && (
          <div
            style={{ left: `${clamp(ratio * 100, 12, 88)}%` }}
            className="pointer-events-none absolute -top-5 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#101015]/95 border border-white/20 text-[9px] font-mono tabular-nums text-white whitespace-nowrap shadow-md z-20"
          >
            {formattedVal}
          </div>
        )}
      </div>
    </div>
  );
};

export interface PhoneToolItem {
  id: ToolId;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
}

export interface PhoneRigToolItem {
  id: ToolId;
  label: string;
  group: 'bone' | 'vector';
  icon: React.ReactNode;
}

export interface PhoneTabItem {
  id: StudioTabId;
  label: string;
  title: string;
  icon: React.ReactNode;
}

export interface PhoneStudioHudProps {
  isLandscape: boolean;
  hudHidden: boolean;
  onToggleHudHidden: () => void;
  tool: ToolId;
  selectTool: (id: ToolId) => void;
  toolItems: PhoneToolItem[];
  rigToolItems: PhoneRigToolItem[];
  sideTabs: PhoneTabItem[];
  renderTabBody: (tabId: StudioTabId) => React.ReactNode;
  settings: BrushSettings;
  updateSetting: <K extends keyof BrushSettings>(key: K, value: BrushSettings[K]) => void;
  setSettings: React.Dispatch<React.SetStateAction<BrushSettings>>;
  onResetSettings: () => void;
  lastAutoDeg: number | null;
  fgColor: Rgb;
  onChangeColor: (rgb: Rgb) => void;
  dirtyMode: boolean;
  onToggleDirtyMode: () => void;
  dirtyColors: number[] | null;
  eyedropperActive: boolean;
  onToggleEyedropper: () => void;
  grayscalePreview?: boolean;
  onToggleGrayscalePreview?: () => void;
  historyCounts: { undo: number; redo: number };
  onUndo: () => void;
  onRedo: () => void;
  zoomPct: number;
  onFitToScreen: () => void;
  layersCount: number;
  layersDockVisible: boolean;
  onToggleLayersDock: () => void;
  mixTrayVisible: boolean;
  onToggleMixTray: () => void;
  animationMode: boolean;
  onToggleAnimationMode: () => void;
  onOpenLibrary: () => void;
  onSaveToLibrary: () => void;
  savingState: 'idle' | 'saving' | 'saved';
  onOpenNewCanvas: () => void;
  onOpenResizeCanvas?: () => void;
  liveResizeActive?: boolean;
  onClearCanvas: () => void;
  onExportPng: () => void;
  onOpenShortcuts: () => void;
  showInstallBtn: boolean;
  onInstallApp: () => void;
  showIosGuideBtn: boolean;
  onOpenIosGuide: () => void;
  tapeStripsCount: number;
  tapeEnabled: boolean;
  onToggleTape: () => void;
  onToggleCanvasWet: () => void;
  transformActive: boolean;
  onToggleTransform: () => void;
  hasSelection: boolean;
  selectionIsSmudge: boolean;
  isRendering: boolean;
  onApplySelection: () => void;
  onConvertSelectionToLiquid: () => void;
  onLiftSelectionToTransform: () => void;
  onCopySelection: () => void;
  onClearSelection: () => void;
  isOnline: boolean;
  onTopChromeInsetChange?: (heightPx: number) => void;
}

type OpenDropdown =
  | null
  | 'menu'
  | 'studio'
  | 'colorExtra'
  | 'colorMode'
  | 'toolSettings'
  | 'catPaint'
  | 'catSmudge'
  | 'catHelpers'
  | 'catPro'
  | 'catFx';

const PAINT_TOOL_IDS: ToolId[] = ['lasso', 'brushTool', 'oilBrush', 'fanBrush', 'washBrush', 'watercolorBrush'];
const EXTRA_SHAPE_TOOL_IDS: ToolId[] = ['rectMarquee', 'ellipseMarquee'];
const SHAPE_TOOL_IDS: ToolId[] = ['lasso', 'smudgeLasso', 'rectMarquee', 'ellipseMarquee'];
const BRUSH_TOOL_IDS: ToolId[] = ['brushTool', 'oilBrush', 'fanBrush', 'washBrush', 'watercolorBrush'];
const HELPER_TOOL_IDS: ToolId[] = ['penTool', 'tapeTool', 'puppetTool', 'eyedropper'];

const SHORT_LABELS: Partial<Record<ToolId, string>> = {
  smudgeLasso: 'Smudge',
  rectMarquee: 'Rect',
  ellipseMarquee: 'Ellipse',
  brushTool: 'Brush',
  oilBrush: 'Oil',
  fanBrush: 'Fan',
  washBrush: 'Wash',
  watercolorBrush: 'Water',
  penTool: 'Pen',
  tapeTool: 'Tape',
  puppetTool: 'Puppet',
  eyedropper: 'Pick',
  boneAdd: 'Bone+',
  boneReparent: 'Parent',
};

function defaultTabForTool(tool: ToolId, settings: BrushSettings, animationMode: boolean): StudioTabId {
  if (
    animationMode &&
    (tool === 'bonePose' ||
      tool === 'boneAdd' ||
      tool === 'boneReparent' ||
      tool === 'boneBind' ||
      tool === 'vectorShape' ||
      tool === 'liquidShape' ||
      tool === 'pointTweak')
  ) {
    return 'rig';
  }
  // Always open the focused, context-aware active tool/mode/FX settings panel
  void settings;
  return 'brush';
}

function categoryNameForTool(tool: ToolId, settings: BrushSettings, animationMode: boolean): string {
  return resolveActiveToolContext(tool, settings, animationMode).shortLabel;
}

export const PhoneStudioHud: React.FC<PhoneStudioHudProps> = ({
  isLandscape,
  hudHidden,
  onToggleHudHidden,
  tool,
  selectTool,
  toolItems,
  rigToolItems,
  sideTabs,
  renderTabBody,
  settings,
  updateSetting,
  setSettings,
  onResetSettings,
  lastAutoDeg,
  fgColor,
  onChangeColor,
  dirtyMode,
  onToggleDirtyMode,
  dirtyColors,
  eyedropperActive,
  onToggleEyedropper,
  grayscalePreview = false,
  onToggleGrayscalePreview,
  historyCounts,
  onUndo,
  onRedo,
  zoomPct,
  onFitToScreen,
  layersCount,
  layersDockVisible,
  onToggleLayersDock,
  mixTrayVisible,
  onToggleMixTray,
  animationMode,
  onToggleAnimationMode,
  onOpenLibrary,
  onSaveToLibrary,
  savingState,
  onOpenNewCanvas,
  onOpenResizeCanvas,
  liveResizeActive = false,
  onClearCanvas,
  onExportPng,
  onOpenShortcuts,
  showInstallBtn,
  onInstallApp,
  showIosGuideBtn,
  onOpenIosGuide,
  tapeStripsCount,
  tapeEnabled,
  onToggleTape,
  onToggleCanvasWet,
  transformActive,
  onToggleTransform,
  hasSelection,
  selectionIsSmudge,
  isRendering,
  onApplySelection,
  onConvertSelectionToLiquid,
  onLiftSelectionToTransform,
  onCopySelection,
  onClearSelection,
  isOnline,
  onTopChromeInsetChange,
}) => {
  const hudRootRef = useRef<HTMLDivElement>(null);
  const lastShapeToolRef = useRef<ToolId>('lasso');
  const lastBrushToolRef = useRef<ToolId>('brushTool');
  const [openDropdown, setOpenDropdown] = useState<OpenDropdown>(null);
  const [studioTab, setStudioTab] = useState<StudioTabId>(() =>
    defaultTabForTool(tool, settings, animationMode)
  );
  const [colorCollapsed, setColorCollapsed] = useState(false);

  // Movable, scalable & pinnable Color Panel state (persisted locally)
  const [colorPinnedTop, setColorPinnedTop] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const raw = window.localStorage.getItem('gouache_color_panel_pinned_top_v1');
      if (raw === '0' || raw === 'false') return false;
      if (raw === '1' || raw === 'true') return true;
    } catch {}
    return true;
  });
  const [colorScale, setColorScale] = useState<number>(() => {
    if (typeof window === 'undefined') return 1;
    try {
      const raw = parseFloat(window.localStorage.getItem('gouache_color_panel_scale_v1') || '1');
      if (Number.isFinite(raw)) return clamp(raw, 0.65, COLOR_PANEL_MAX_SCALE);
    } catch {}
    return 1;
  });
  const [colorPos, setColorPos] = useState<{ x: number; y: number } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem('gouache_color_panel_pos_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
      if (
        typeof parsed.x === 'number' &&
        typeof parsed.y === 'number' &&
        Number.isFinite(parsed.x) &&
        Number.isFinite(parsed.y)
      ) {
        return { x: parsed.x, y: parsed.y };
      }
    } catch {}
    return null;
  });
  const [colorDragging, setColorDragging] = useState(false);
  const [colorScaling, setColorScaling] = useState(false);
  const [colorNaturalSize, setColorNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [hudSize, setHudSize] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));
  const [magneticEnabled, setMagneticEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const raw = window.localStorage.getItem('gouache_magnetic_panels_v1');
      if (raw === '0' || raw === 'false') return false;
      if (raw === '1' || raw === 'true') return true;
    } catch {}
    return true;
  });
  const magneticEnabledRef = useRef(magneticEnabled);
  magneticEnabledRef.current = magneticEnabled;
  const [groupScaling, setGroupScaling] = useState(false);
  const [panelSeams, setPanelSeams] = useState<Record<PanelId, PanelSeams>>(() => createEmptyAllSeams());
  const panelSeamsRef = useRef(panelSeams);
  panelSeamsRef.current = panelSeams;
  const colorPinnedTopRef = useRef(colorPinnedTop);
  colorPinnedTopRef.current = colorPinnedTop;
  const colorScaleRef = useRef(colorScale);
  colorScaleRef.current = colorScale;
  const colorPosRef = useRef(colorPos);
  colorPosRef.current = colorPos;
  const pinnedTopStackRef = useRef<HTMLDivElement>(null);
  const leftCornerBarRef = useRef<HTMLDivElement>(null);
  const rightCornerBarRef = useRef<HTMLDivElement>(null);
  const collapseChipsRef = useRef<HTMLDivElement>(null);
  const selectionBarRef = useRef<HTMLDivElement>(null);
  const openDropdownSlotRef = useRef<HTMLDivElement>(null);
  const colorOuterRef = useRef<HTMLDivElement>(null);
  const colorInnerRef = useRef<HTMLDivElement>(null);
  const colorDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
    detachedFromPin: boolean;
    curX: number;
    curY: number;
    pw: number;
    ph: number;
    ew: number;
    eh: number;
  } | null>(null);
  const colorResizeRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startScale: number;
    curScale: number;
    baseDiag: number;
    coupled: CoupledScaleSnapshot | null;
  } | null>(null);
  const colorRafRef = useRef<number>(0);
  const colorPendingPosRef = useRef<{ x: number; y: number } | null>(null);

  // Movable, scalable & pinnable Tools Panel state (persisted locally)
  const [toolsPinnedTop, setToolsPinnedTop] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const raw = window.localStorage.getItem('gouache_tools_panel_pinned_top_v1');
      if (raw === '0' || raw === 'false') return false;
      if (raw === '1' || raw === 'true') return true;
    } catch {}
    return true;
  });
  const [toolsScale, setToolsScale] = useState<number>(() => {
    if (typeof window === 'undefined') return 1;
    try {
      const raw = parseFloat(window.localStorage.getItem('gouache_tools_panel_scale_v1') || '1');
      if (Number.isFinite(raw)) return clamp(raw, 0.65, 1.4);
    } catch {}
    return 1;
  });
  const [toolsPos, setToolsPos] = useState<{ x: number; y: number } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem('gouache_tools_panel_pos_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
      if (
        typeof parsed.x === 'number' &&
        typeof parsed.y === 'number' &&
        Number.isFinite(parsed.x) &&
        Number.isFinite(parsed.y)
      ) {
        return { x: parsed.x, y: parsed.y };
      }
    } catch {}
    return null;
  });
  const [toolsDragging, setToolsDragging] = useState(false);
  const [toolsScaling, setToolsScaling] = useState(false);
  const [toolsNaturalSize, setToolsNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const toolsPinnedTopRef = useRef(toolsPinnedTop);
  toolsPinnedTopRef.current = toolsPinnedTop;
  const toolsScaleRef = useRef(toolsScale);
  toolsScaleRef.current = toolsScale;
  const toolsPosRef = useRef(toolsPos);
  toolsPosRef.current = toolsPos;
  const toolsOuterRef = useRef<HTMLDivElement>(null);
  const toolsInnerRef = useRef<HTMLDivElement>(null);
  const toolsDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
    detachedFromPin: boolean;
    curX: number;
    curY: number;
    pw: number;
    ph: number;
    ew: number;
    eh: number;
  } | null>(null);
  // Movable, scalable & pinnable Wet/Dry · Temp · Bristle · Stroke Dynamics Panel (separate magnetic section!)
  const [dynamicsCollapsed, setDynamicsCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('gouache_dynamics_panel_collapsed_v1') === '1';
    } catch {}
    return false;
  });
  const [dynamicsPinnedTop, setDynamicsPinnedTop] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const raw = window.localStorage.getItem('gouache_dynamics_panel_pinned_top_v1');
      if (raw === '0' || raw === 'false') return false;
      if (raw === '1' || raw === 'true') return true;
    } catch {}
    return true;
  });
  const [dynamicsScale, setDynamicsScale] = useState<number>(() => {
    if (typeof window === 'undefined') return 1;
    try {
      const raw = parseFloat(window.localStorage.getItem('gouache_dynamics_panel_scale_v1') || '1');
      if (Number.isFinite(raw)) return clamp(raw, 0.65, DYNAMICS_PANEL_MAX_SCALE);
    } catch {}
    return 1;
  });
  const [dynamicsPos, setDynamicsPos] = useState<{ x: number; y: number } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem('gouache_dynamics_panel_pos_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
      if (
        typeof parsed.x === 'number' &&
        typeof parsed.y === 'number' &&
        Number.isFinite(parsed.x) &&
        Number.isFinite(parsed.y)
      ) {
        return { x: parsed.x, y: parsed.y };
      }
    } catch {}
    return null;
  });
  const [dynamicsDragging, setDynamicsDragging] = useState(false);
  const [dynamicsScaling, setDynamicsScaling] = useState(false);
  const [dynamicsNaturalSize, setDynamicsNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const dynamicsPinnedTopRef = useRef(dynamicsPinnedTop);
  dynamicsPinnedTopRef.current = dynamicsPinnedTop;
  const dynamicsScaleRef = useRef(dynamicsScale);
  dynamicsScaleRef.current = dynamicsScale;
  const dynamicsPosRef = useRef(dynamicsPos);
  dynamicsPosRef.current = dynamicsPos;
  const dynamicsOuterRef = useRef<HTMLDivElement>(null);
  const dynamicsInnerRef = useRef<HTMLDivElement>(null);
  const dynamicsDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
    detachedFromPin: boolean;
    curX: number;
    curY: number;
    pw: number;
    ph: number;
    ew: number;
    eh: number;
  } | null>(null);
  const dynamicsResizeRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startScale: number;
    curScale: number;
    baseDiag: number;
    coupled: CoupledScaleSnapshot | null;
  } | null>(null);
  const dynamicsRafRef = useRef<number>(0);
  const dynamicsPendingPosRef = useRef<{ x: number; y: number } | null>(null);

  const [toolsLayout, setToolsLayout] = useState<ToolsLayout>(() => {
    if (typeof window === 'undefined') return 'horizontal';
    try {
      const raw = window.localStorage.getItem('gouache_tools_panel_layout_v1');
      if (raw === 'vertical') return 'vertical';
    } catch {}
    return 'horizontal';
  });
  const toolsLayoutRef = useRef<ToolsLayout>(toolsLayout);
  toolsLayoutRef.current = toolsLayout;
  const [toolsFlipHint, setToolsFlipHint] = useState<string | null>(null);

  const toolsResizeRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startScale: number;
    curScale: number;
    baseDiag: number;
    lastFlipAt: number;
  } | null>(null);
  const toolsRafRef = useRef<number>(0);
  const toolsPendingPosRef = useRef<{ x: number; y: number } | null>(null);
  const [colorPanelMode, setColorPanelMode] = useState<ColorPanelMode>(() => readStoredColorPanelMode());
  const [valueLock, setValueLock] = useState(false);
  const [lockedL, setLockedL] = useState<number>(() => rgbToLab(...fgColor)[0]);

  useEffect(() => {
    if (tool === 'lasso' || tool === 'rectMarquee' || tool === 'ellipseMarquee') {
      lastShapeToolRef.current = tool;
    } else if (isBrushTool(tool)) {
      lastBrushToolRef.current = tool;
    }
  }, [tool]);

  const sideTabsKey = sideTabs.map((t) => t.id).join(',');
  const prevToolRef = useRef<{ tool: ToolId; animationMode: boolean }>({ tool, animationMode });

  // Sync active tab ONLY when the tool or animation mode actually changes (never on sideTabs array identity churn)
  useEffect(() => {
    const prev = prevToolRef.current;
    if (prev.tool !== tool || prev.animationMode !== animationMode) {
      prevToolRef.current = { tool, animationMode };
      const next = defaultTabForTool(tool, settings, animationMode);
      if (sideTabs.some((t) => t.id === next)) {
        setStudioTab(next);
      } else if (sideTabs.length > 0) {
        setStudioTab(sideTabs[0].id);
      }
    }
  }, [tool, settings, animationMode, sideTabs]);

  // Only fall back if the currently open tab is no longer available (e.g. exiting Animation Mode while on Rig)
  useEffect(() => {
    const validIds = sideTabsKey ? sideTabsKey.split(',') : [];
    if (validIds.length > 0 && !validIds.includes(studioTab)) {
      setStudioTab(validIds[0] as StudioTabId);
    }
  }, [sideTabsKey, studioTab]);

  // Close dropdowns when entering Zen or Transform mode
  useEffect(() => {
    if (hudHidden || transformActive) {
      setOpenDropdown(null);
    }
  }, [hudHidden, transformActive]);

  // Auto-dismiss dropdown when tapping/painting on canvas outside HUD
  useEffect(() => {
    if (!openDropdown) return;
    const onOutsidePointerDown = (e: PointerEvent) => {
      if (hudRootRef.current && e.target instanceof Node && !hudRootRef.current.contains(e.target)) {
        setOpenDropdown(null);
      }
    };
    window.addEventListener('pointerdown', onOutsidePointerDown, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onOutsidePointerDown, { capture: true });
    };
  }, [openDropdown]);

  // --- Color state ---
  const [hsv, setHsv] = useState<[number, number, number]>(() => rgbToHsv(...fgColor));
  const [lab, setLab] = useState<[number, number, number]>(() => rgbToLab(...fgColor));
  const [tempShift, setTempShift] = useState(0);
  const [hexDraft, setHexDraft] = useState(() => rgbToHex(fgColor));
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;
  const labRef = useRef(lab);
  labRef.current = lab;
  const valueLockRef = useRef(valueLock);
  valueLockRef.current = valueLock;
  const lockedLRef = useRef(lockedL);
  lockedLRef.current = lockedL;
  const lastOutRgbRef = useRef<Rgb>(fgColor);

  useEffect(() => {
    setHexDraft(rgbToHex(fgColor));
    const prev = lastOutRgbRef.current;
    if (
      Math.abs(prev[0] - fgColor[0]) > 2 ||
      Math.abs(prev[1] - fgColor[1]) > 2 ||
      Math.abs(prev[2] - fgColor[2]) > 2
    ) {
      setHsv(rgbToHsv(...fgColor));
      const nextLab = rgbToLab(...fgColor);
      setLab(nextLab);
      if (valueLockRef.current) {
        setLockedL(nextLab[0]);
      }
      setTempShift(0);
      lastOutRgbRef.current = fgColor;
    }
  }, [fgColor]);

  const selectColorPanelMode = (next: ColorPanelMode) => {
    setColorPanelMode(next);
    writeStoredColorPanelMode(next);
    setOpenDropdown(null);
  };

  const toggleValueLock = () => {
    setValueLock((prev) => {
      const next = !prev;
      if (next) {
        setLockedL(rgbToLab(...fgColor)[0]);
      }
      return next;
    });
  };

  const commitRgb = (raw: Rgb, allowValueChange = false) => {
    const out = valueLockRef.current && !allowValueChange
      ? lockColorToLabL(raw, lockedLRef.current)
      : raw;
    const nextLab = rgbToLab(...out);
    if (valueLockRef.current && allowValueChange) {
      setLockedL(nextLab[0]);
    }
    setLab(nextLab);
    setHsv(rgbToHsv(...out));
    setTempShift(0);
    lastOutRgbRef.current = out;
    onChangeColor(out);
  };

  const commitHsv = (next: [number, number, number], allowValueChange = false) => {
    const raw = hsvToRgb(...next);
    if (valueLockRef.current && !allowValueChange) {
      const out = lockColorToLabL(raw, lockedLRef.current);
      setHsv([next[0], next[1], rgbToHsv(...out)[2]]);
      setLab(rgbToLab(...out));
      setTempShift(0);
      lastOutRgbRef.current = out;
      onChangeColor(out);
      return;
    }
    setHsv(next);
    const nextLab = rgbToLab(...raw);
    if (valueLockRef.current && allowValueChange) {
      setLockedL(nextLab[0]);
    }
    setLab(nextLab);
    setTempShift(0);
    lastOutRgbRef.current = raw;
    onChangeColor(raw);
  };

  const commitLab = (nextLab: [number, number, number], allowLChange = false) => {
    const effL = valueLockRef.current && !allowLChange ? lockedLRef.current : nextLab[0];
    const clampedLab: [number, number, number] = [
      clamp(effL, 0, 100),
      clamp(nextLab[1], -128, 127),
      clamp(nextLab[2], -128, 127),
    ];
    if (valueLockRef.current && allowLChange) {
      setLockedL(clampedLab[0]);
    }
    setLab(clampedLab);
    const out = labToRgb(...clampedLab);
    setHsv(rgbToHsv(...out));
    setTempShift(0);
    lastOutRgbRef.current = out;
    onChangeColor(out);
  };

  const commitTempShift = (shift: number) => {
    setTempShift(shift);
    const shifted = applyTemperatureShift(hsvToRgb(...hsvRef.current), shift);
    const out = valueLockRef.current ? lockColorToLabL(shifted, lockedLRef.current) : shifted;
    setLab(rgbToLab(...out));
    lastOutRgbRef.current = out;
    onChangeColor(out);
  };

  const baseRgb = hsvToRgb(...hsv);
  const activeHex = rgbToHex(fgColor);
  const labLBg = `linear-gradient(to right, #000000, ${rgbToHex(labToRgb(50, lab[1], lab[2]))}, #ffffff)`;
  const labABg = `linear-gradient(to right, ${rgbToHex(labToRgb(lab[0], -100, lab[2]))}, ${rgbToHex(labToRgb(lab[0], 0, lab[2]))}, ${rgbToHex(labToRgb(lab[0], 100, lab[2]))})`;
  const labBBg = `linear-gradient(to right, ${rgbToHex(labToRgb(lab[0], lab[1], -100))}, ${rgbToHex(labToRgb(lab[0], lab[1], 0))}, ${rgbToHex(labToRgb(lab[0], lab[1], 100))})`;
  const colorModeLabel = colorPanelMode === 'wheel' ? 'Wheel' : colorPanelMode === 'lab' ? 'LAB' : 'HSB';
  const pureSatStart = rgbToHex(hsvToRgb(hsv[0], 0, Math.max(0.2, hsv[2])));
  const pureSatEnd = rgbToHex(hsvToRgb(hsv[0], 1, Math.max(0.2, hsv[2])));
  const briEnd = rgbToHex(hsvToRgb(hsv[0], hsv[1], 1));
  const coolHex = rgbToHex(applyTemperatureShift(baseRgb, -100));
  const warmHex = rgbToHex(applyTemperatureShift(baseRgb, 100));
  const strokeHueLoHex = rgbToHex(
    hsvToRgb((hsv[0] + 342) % 360, clamp(hsv[1] * 0.9, 0, 1), clamp(hsv[2] * 0.88, 0.08, 1))
  );
  const strokeHueHiHex = rgbToHex(
    hsvToRgb((hsv[0] + 18) % 360, clamp(hsv[1] * 1.12, 0, 1), clamp(hsv[2] * 1.06, 0.08, 1))
  );

  const hueBg = 'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)';
  const satBg = `linear-gradient(to right, ${pureSatStart}, ${pureSatEnd})`;
  const briBg = `linear-gradient(to right, #08080a, ${briEnd})`;
  const wetDryBg = 'linear-gradient(to right, #38bdf8, #8faec4 48%, #d4b98c 80%, #9a7445)';
  const tempBg = `linear-gradient(to right, ${coolHex}, ${rgbToHex(baseRgb)}, ${warmHex})`;
  const bristleBg = `linear-gradient(to right, ${activeHex}, ${coolHex} 45%, ${warmHex} 75%, ${strokeHueHiHex})`;
  const strokeBg = `linear-gradient(to right, ${activeHex}, ${strokeHueLoHex} 50%, ${strokeHueHiHex})`;

  // Categorized separate tool icon arrays
  const paintPrimaryTools = PAINT_TOOL_IDS.map((id) => toolItems.find((t) => t.id === id)).filter(
    (t): t is PhoneToolItem => Boolean(t)
  );
  const extraShapeTools = EXTRA_SHAPE_TOOL_IDS.map((id) => toolItems.find((t) => t.id === id)).filter(
    (t): t is PhoneToolItem => Boolean(t)
  );
  const helperTools = HELPER_TOOL_IDS.map((id) => toolItems.find((t) => t.id === id)).filter(
    (t): t is PhoneToolItem => Boolean(t)
  );
  const lassoItem = toolItems.find((t) => t.id === 'lasso');
  const brushItem = toolItems.find((t) => t.id === 'brushTool');

  const isSmudgeCatActive =
    !settings.eraserMode &&
    (tool === 'smudgeLasso' || settings.smudgeMode || settings.oilSmudge || settings.mixerLasso);
  const isProCatActive = !settings.eraserMode && (settings.proBrush || settings.oilPro || settings.gouachePro || settings.proMode);
  const isFxCatActive = !settings.eraserMode && (settings.pureNoise || settings.hatchingCharcoal);
  const isHelperCatActive =
    tool === 'penTool' || tool === 'tapeTool' || tool === 'puppetTool' || tool === 'eyedropper' || transformActive;

  const selectionLabel = isRendering
    ? settings.eraserMode && !selectionIsSmudge
      ? 'Erasing...'
      : selectionIsSmudge || settings.smudgeMode || settings.oilSmudge
      ? 'Smudging...'
      : 'Painting...'
    : settings.eraserMode && !selectionIsSmudge
    ? 'Erase'
    : selectionIsSmudge || settings.smudgeMode || settings.oilSmudge
    ? settings.oilSmudge
      ? 'Oil Smudge'
      : 'Smudge'
    : settings.washMode && !settings.proMode
    ? 'Wash'
    : settings.pureNoise && !settings.proMode
    ? 'Noise'
    : settings.hatchingCharcoal && !settings.proMode
    ? 'Hatch'
    : settings.mixerLasso && !settings.proMode
    ? 'Mix Noise'
    : 'Fill';

  const safeTop = 'max(6px, env(safe-area-inset-top, 0px))';
  const safeLeft = 'max(6px, env(safe-area-inset-left, 0px))';
  const safeRight = 'max(6px, env(safe-area-inset-right, 0px))';

  const activeCtx = resolveActiveToolContext(tool, settings, animationMode);
  const activeCategoryLabel = categoryNameForTool(tool, settings, animationMode);
  const currentlyShapeLike = isShapeTool(tool);
  const currentlyBrushLike = isBrushTool(tool);
  const nextToggleTarget: ToolId = currentlyShapeLike
    ? lastBrushToolRef.current
    : currentlyBrushLike
    ? lastShapeToolRef.current
    : 'lasso';
  const displayToggleToolId: ToolId =
    currentlyShapeLike || currentlyBrushLike ? tool : lastShapeToolRef.current;
  const displayToggleItem =
    toolItems.find((t) => t.id === displayToggleToolId) ??
    (currentlyBrushLike ? brushItem : lassoItem);
  const displayToggleLabel = displayToggleItem
    ? SHORT_LABELS[displayToggleItem.id] ?? displayToggleItem.label
    : currentlyBrushLike
    ? 'Brush'
    : 'Lasso';
  const nextToggleItem =
    toolItems.find((t) => t.id === nextToggleTarget) ??
    (currentlyShapeLike ? brushItem : lassoItem);
  const nextToggleLabel =
    nextToggleItem ? SHORT_LABELS[nextToggleItem.id] ?? nextToggleItem.label : currentlyShapeLike ? 'Brush' : 'Lasso';

  const colorVisible = !transformActive && !colorCollapsed;
  const dynamicsVisible = !transformActive && !dynamicsCollapsed;
  const bothPinnedInRow2 = colorVisible && colorPinnedTop && dynamicsVisible && dynamicsPinnedTop;
  const row2SideBySide = isLandscape && bothPinnedInRow2 && hudSize.w >= 476;
  const row2InnerAvailW = Math.max(220, hudSize.w - 16 - PANEL_GAP);
  const colorRow2BaseW = row2SideBySide
    ? Math.min(
        340,
        Math.max(222, Math.min(row2InnerAvailW - 216, Math.floor(row2InnerAvailW * 0.54)))
      )
    : isLandscape
    ? Math.min(340, Math.max(222, hudSize.w - 16))
    : Math.min(368, Math.max(222, hudSize.w - 16));
  const dynamicsRow2BaseW = row2SideBySide
    ? Math.min(284, Math.max(216, row2InnerAvailW - colorRow2BaseW))
    : isLandscape
    ? Math.min(284, Math.max(216, hudSize.w - 16))
    : Math.min(368, Math.max(216, hudSize.w - 16));

  const getPanelRect = (id: PanelId): PanelRect | null => {
    if (transformActive) return null;
    if (id === 'color' && colorCollapsed) return null;
    if (id === 'dynamics' && dynamicsCollapsed) return null;
    const root = hudRootRef.current;
    const el =
      id === 'color'
        ? colorOuterRef.current
        : id === 'dynamics'
        ? dynamicsOuterRef.current
        : toolsOuterRef.current;
    if (!root || !el) return null;
    const pr = root.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    if (er.width <= 0 || er.height <= 0) return null;
    return {
      x: er.left - pr.left,
      y: er.top - pr.top,
      w: er.width,
      h: er.height,
    };
  };

  const getSiblingRects = (self: PanelId, pinnedOnly = false): PanelRect[] => {
    const out: PanelRect[] = [];
    const ids: PanelId[] = ['color', 'dynamics', 'tools'];
    for (const id of ids) {
      if (id === self) continue;
      if (pinnedOnly) {
        if (id === 'color' && !colorPinnedTopRef.current) continue;
        if (id === 'dynamics' && !dynamicsPinnedTopRef.current) continue;
        if (id === 'tools' && !toolsPinnedTopRef.current) continue;
      }
      const r = getPanelRect(id);
      if (r) out.push(r);
    }
    return out;
  };

  const getElementRect = (el: Element | null): PanelRect | null => {
    const root = hudRootRef.current;
    if (!root || !el) return null;
    const pr = root.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    if (er.width <= 0 || er.height <= 0) return null;
    return {
      x: er.left - pr.left,
      y: er.top - pr.top,
      w: er.width,
      h: er.height,
    };
  };

  const getHudObstacleRects = (): PanelRect[] => {
    const out: PanelRect[] = [];
    const bars: Array<Element | null> = [
      leftCornerBarRef.current,
      rightCornerBarRef.current,
      collapseChipsRef.current,
      selectionBarRef.current,
      openDropdownSlotRef.current?.firstElementChild ?? null,
    ];
    for (const el of bars) {
      const r = getElementRect(el);
      if (r) out.push(r);
    }
    return out;
  };

  const getObstacleRects = (self: PanelId, pinnedOnly = false): PanelRect[] => [
    ...getSiblingRects(self, pinnedOnly),
    ...getHudObstacleRects(),
  ];

  const refreshMagneticSeams = (override?: { id: PanelId; rect: PanelRect }) => {
    if (transformActive || !magneticEnabledRef.current) {
      const empty = createEmptyAllSeams();
      if (!seamsEqual(panelSeamsRef.current, empty)) {
        panelSeamsRef.current = empty;
        setPanelSeams(empty);
      }
      return;
    }
    const rects: Partial<Record<PanelId, PanelRect>> = {};
    const ids: PanelId[] = ['color', 'dynamics', 'tools'];
    for (const id of ids) {
      const r = override && override.id === id ? override.rect : getPanelRect(id);
      if (r) rects[id] = r;
    }
    const next = computeAllPanelSeams(rects, 6);
    if (!seamsEqual(panelSeamsRef.current, next)) {
      panelSeamsRef.current = next;
      setPanelSeams(next);
    }
  };

  const anyPanelDragging = colorDragging || dynamicsDragging || toolsDragging;

  // Persist magnetic / pin / scale / layout preferences
  useEffect(() => {
    try {
      window.localStorage.setItem('gouache_magnetic_panels_v1', magneticEnabled ? '1' : '0');
    } catch {}
    if (!magneticEnabled) {
      const empty = createEmptyAllSeams();
      panelSeamsRef.current = empty;
      setPanelSeams(empty);
      setGroupScaling(false);
    } else {
      requestAnimationFrame(() => refreshMagneticSeams());
    }
  }, [magneticEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem('gouache_color_panel_pinned_top_v1', colorPinnedTop ? '1' : '0');
    } catch {}
  }, [colorPinnedTop]);

  useEffect(() => {
    try {
      window.localStorage.setItem('gouache_color_panel_scale_v1', String(Math.round(colorScale * 100) / 100));
    } catch {}
  }, [colorScale]);

  useEffect(() => {
    try {
      window.localStorage.setItem('gouache_dynamics_panel_collapsed_v1', dynamicsCollapsed ? '1' : '0');
    } catch {}
  }, [dynamicsCollapsed]);

  useEffect(() => {
    try {
      window.localStorage.setItem('gouache_dynamics_panel_pinned_top_v1', dynamicsPinnedTop ? '1' : '0');
    } catch {}
  }, [dynamicsPinnedTop]);

  useEffect(() => {
    try {
      window.localStorage.setItem('gouache_dynamics_panel_scale_v1', String(Math.round(dynamicsScale * 100) / 100));
    } catch {}
  }, [dynamicsScale]);

  useEffect(() => {
    try {
      window.localStorage.setItem('gouache_tools_panel_layout_v1', toolsLayout);
    } catch {}
  }, [toolsLayout]);

  // Measure unscaled natural dimensions of the Color Panel
  useEffect(() => {
    const inner = colorInnerRef.current;
    if (!inner || colorCollapsed || transformActive) return;
    const measure = () => {
      const w = Math.ceil(inner.offsetWidth);
      const h = Math.ceil(inner.offsetHeight);
      if (w > 0 && h > 0) {
        setColorNaturalSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [colorCollapsed, transformActive, isLandscape, colorPanelMode, colorPinnedTop, row2SideBySide, hudSize.w]);

  // Measure unscaled natural dimensions of the Dynamics Panel
  useEffect(() => {
    const inner = dynamicsInnerRef.current;
    if (!inner || dynamicsCollapsed || transformActive) return;
    const measure = () => {
      const w = Math.ceil(inner.offsetWidth);
      const h = Math.ceil(inner.offsetHeight);
      if (w > 0 && h > 0) {
        setDynamicsNaturalSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [dynamicsCollapsed, transformActive, isLandscape, dynamicsPinnedTop, row2SideBySide, hudSize.w]);

  // Measure pinned top chrome stack so the canvas starts strictly below it (zero obstruction!)
  useEffect(() => {
    if (!onTopChromeInsetChange) return;
    if (hudHidden) {
      onTopChromeInsetChange(0);
      return;
    }
    const stackEl = pinnedTopStackRef.current;
    const rootEl = hudRootRef.current;
    if (!stackEl || !rootEl) {
      onTopChromeInsetChange(0);
      return;
    }
    const report = () => {
      if (!pinnedTopStackRef.current || !hudRootRef.current) return;
      const rootRect = hudRootRef.current.getBoundingClientRect();
      const stackRect = pinnedTopStackRef.current.getBoundingClientRect();
      const inset = Math.max(0, Math.ceil(stackRect.bottom - rootRect.top) + 4);
      onTopChromeInsetChange(inset);
    };
    report();
    const rafId = requestAnimationFrame(report);
    if (typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(rafId);
    }
    const ro = new ResizeObserver(report);
    ro.observe(stackEl);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [
    onTopChromeInsetChange,
    hudHidden,
    colorPinnedTop,
    colorCollapsed,
    colorScale,
    dynamicsPinnedTop,
    dynamicsCollapsed,
    dynamicsScale,
    row2SideBySide,
    toolsPinnedTop,
    toolsScale,
    toolsLayout,
    transformActive,
    isLandscape,
    colorPanelMode,
    colorNaturalSize.h,
    dynamicsNaturalSize.h,
    toolsNaturalSize.h,
  ]);

  // Keep magnetic seams synced when any panel settles or changes layout
  useEffect(() => {
    const id = requestAnimationFrame(() => refreshMagneticSeams());
    return () => cancelAnimationFrame(id);
  }, [
    colorPinnedTop,
    dynamicsPinnedTop,
    toolsPinnedTop,
    row2SideBySide,
    colorCollapsed,
    dynamicsCollapsed,
    colorPos,
    dynamicsPos,
    toolsPos,
    colorScale,
    dynamicsScale,
    toolsScale,
    toolsLayout,
    colorNaturalSize.w,
    colorNaturalSize.h,
    dynamicsNaturalSize.w,
    dynamicsNaturalSize.h,
    toolsNaturalSize.w,
    toolsNaturalSize.h,
    hudSize.w,
    hudSize.h,
    transformActive,
    hudHidden,
  ]);

  const computeSafePanelScale = (
    desired: number,
    natW: number,
    natH: number,
    vpW: number,
    vpH: number,
    isPinned: boolean,
    maxAvailW?: number,
    maxScale = COLOR_PANEL_MAX_SCALE
  ) => {
    const padX = 12;
    const padY = 12;
    const availW = maxAvailW !== undefined && maxAvailW > 0 ? maxAvailW : vpW - padX;
    const maxW = natW > 0 && availW > 0 ? availW / natW : maxScale;
    const maxH = natH > 0 && vpH > 0 ? (isPinned ? vpH * 0.5 : vpH - padY) / natH : maxScale;
    const hardMax = clamp(Math.floor(Math.min(maxScale, maxW, maxH) * 100) / 100, 0.45, maxScale);
    const minScale = Math.min(0.65, hardMax);
    return {
      max: hardMax,
      effective: clamp(desired, minScale, hardMax),
    };
  };

  useEffect(() => {
    const updateHudSize = () => {
      const root = hudRootRef.current;
      const w = root ? Math.floor(root.clientWidth) : window.innerWidth;
      const h = root ? Math.floor(root.clientHeight) : window.innerHeight;
      if (w > 0 && h > 0) {
        setHudSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    updateHudSize();
    const ro =
      typeof ResizeObserver !== 'undefined' && hudRootRef.current
        ? new ResizeObserver(updateHudSize)
        : null;
    if (ro && hudRootRef.current) ro.observe(hudRootRef.current);
    window.addEventListener('resize', updateHudSize);
    window.addEventListener('orientationchange', updateHudSize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateHudSize);
      window.removeEventListener('orientationchange', updateHudSize);
    };
  }, [hudHidden]);

  // Strict DAG clamp order on viewport resize: Color yields only to pinned siblings; Dynamics yields to Color + pinned Tools; Tools yields to Color + Dynamics.
  const anyPanelActive = colorDragging || dynamicsDragging || toolsDragging || colorScaling || dynamicsScaling || toolsScaling;

  useEffect(() => {
    if (colorPinnedTop || !colorPos || colorCollapsed || transformActive || anyPanelActive) return;
    const clampCurrent = () => {
      const root = hudRootRef.current;
      const outer = colorOuterRef.current;
      if (!root || !outer) return;
      const pr = root.getBoundingClientRect();
      const er = outer.getBoundingClientRect();
      const obstacles = getObstacleRects('color', true);
      setColorPos((prev) => {
        if (!prev) return prev;
        const maxX = Math.max(PANEL_MARGIN, pr.width - er.width - PANEL_MARGIN);
        const maxY = Math.max(PANEL_MARGIN, pr.height - er.height - PANEL_MARGIN);
        let nx = clamp(prev.x, PANEL_MARGIN, maxX);
        let ny = clamp(prev.y, PANEL_MARGIN, maxY);
        if (obstacles.some((s) => rectsOverlap({ x: nx, y: ny, w: er.width, h: er.height }, s, PANEL_GAP - 0.5))) {
          const res = resolveMultiPanelSnapAndAvoidOverlap(prev.x, prev.y, er.width, er.height, obstacles, pr.width, pr.height, false, [], prev);
          nx = res.x;
          ny = res.y;
        }
        return nx === prev.x && ny === prev.y ? prev : { x: nx, y: ny };
      });
    };
    const raf = requestAnimationFrame(clampCurrent);
    window.addEventListener('resize', clampCurrent);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', clampCurrent);
    };
  }, [colorPinnedTop, colorCollapsed, transformActive, anyPanelActive, colorScale, colorNaturalSize.w, colorNaturalSize.h, hudSize.w, hudSize.h, colorPos === null, dynamicsPinnedTop, toolsPinnedTop, dynamicsScale, toolsScale, openDropdown, hasSelection, dynamicsCollapsed]);

  useEffect(() => {
    if (dynamicsPinnedTop || !dynamicsPos || dynamicsCollapsed || transformActive || anyPanelActive) return;
    const clampCurrent = () => {
      const root = hudRootRef.current;
      const outer = dynamicsOuterRef.current;
      if (!root || !outer) return;
      const pr = root.getBoundingClientRect();
      const er = outer.getBoundingClientRect();
      const obstacles: PanelRect[] = [...getHudObstacleRects()];
      const cRect = getPanelRect('color');
      if (cRect) obstacles.push(cRect);
      if (toolsPinnedTop) {
        const tRect = getPanelRect('tools');
        if (tRect) obstacles.push(tRect);
      }
      setDynamicsPos((prev) => {
        if (!prev) return prev;
        const maxX = Math.max(PANEL_MARGIN, pr.width - er.width - PANEL_MARGIN);
        const maxY = Math.max(PANEL_MARGIN, pr.height - er.height - PANEL_MARGIN);
        let nx = clamp(prev.x, PANEL_MARGIN, maxX);
        let ny = clamp(prev.y, PANEL_MARGIN, maxY);
        if (obstacles.some((s) => rectsOverlap({ x: nx, y: ny, w: er.width, h: er.height }, s, PANEL_GAP - 0.5))) {
          const res = resolveMultiPanelSnapAndAvoidOverlap(prev.x, prev.y, er.width, er.height, obstacles, pr.width, pr.height, false, [], prev);
          nx = res.x;
          ny = res.y;
        }
        return nx === prev.x && ny === prev.y ? prev : { x: nx, y: ny };
      });
    };
    const raf = requestAnimationFrame(clampCurrent);
    window.addEventListener('resize', clampCurrent);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', clampCurrent);
    };
  }, [dynamicsPinnedTop, dynamicsCollapsed, transformActive, anyPanelActive, dynamicsScale, dynamicsNaturalSize.w, dynamicsNaturalSize.h, hudSize.w, hudSize.h, dynamicsPos === null, colorPinnedTop, colorCollapsed, colorPos, colorScale, toolsPinnedTop, toolsScale, openDropdown, hasSelection]);

  const startColorPanelDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const root = hudRootRef.current;
    const outer = colorOuterRef.current;
    if (!root || !outer) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const pr = root.getBoundingClientRect();
    const er = outer.getBoundingClientRect();
    const curX = er.left - pr.left;
    const curY = er.top - pr.top;
    colorDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: curX,
      origY: curY,
      moved: false,
      detachedFromPin: colorPinnedTopRef.current,
      curX,
      curY,
      pw: pr.width,
      ph: pr.height,
      ew: er.width,
      eh: er.height,
    };
    setColorDragging(true);
  };

  const moveColorPanelDrag = (e: PointerEvent | React.PointerEvent<HTMLElement>) => {
    const d = colorDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const dx = e.clientX - d.startClientX;
    const dy = e.clientY - d.startClientY;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    const root = hudRootRef.current;
    const outer = colorOuterRef.current;
    const livePw = root ? root.clientWidth : d.pw;
    const livePh = root ? root.clientHeight : d.ph;
    const liveEr = outer ? outer.getBoundingClientRect() : null;
    const ew = liveEr && liveEr.width > 0 ? liveEr.width : d.ew;
    const eh = liveEr && liveEr.height > 0 ? liveEr.height : d.eh;
    const siblings = getSiblingRects('color');
    const obstacles = [...siblings, ...getHudObstacleRects()];
    const resolved = resolveMultiPanelSnapAndAvoidOverlap(
      d.origX + dx,
      d.origY + dy,
      ew,
      eh,
      obstacles,
      livePw,
      livePh,
      magneticEnabledRef.current,
      magneticEnabledRef.current ? siblings : [],
      { x: d.curX, y: d.curY }
    );
    d.curX = resolved.x;
    d.curY = resolved.y;
    colorPosRef.current = { x: resolved.x, y: resolved.y };
    refreshMagneticSeams({ id: 'color', rect: { x: resolved.x, y: resolved.y, w: ew, h: eh } });
    if (d.detachedFromPin && colorPinnedTopRef.current) {
      d.detachedFromPin = false;
      setColorPos({ x: resolved.x, y: resolved.y });
      setColorPinnedTop(false);
    }
    colorPendingPosRef.current = { x: resolved.x, y: resolved.y };
    if (!colorRafRef.current) {
      colorRafRef.current = requestAnimationFrame(() => {
        colorRafRef.current = 0;
        const next = colorPendingPosRef.current;
        if (next && colorOuterRef.current && !colorPinnedTopRef.current) {
          colorOuterRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
        }
      });
    }
  };

  const endColorPanelDrag = (e: PointerEvent | React.PointerEvent<HTMLElement>) => {
    const d = colorDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    if (colorRafRef.current) {
      cancelAnimationFrame(colorRafRef.current);
      colorRafRef.current = 0;
    }
    const finalPos = { x: d.curX, y: d.curY };
    const didMove = d.moved;
    colorDragRef.current = null;
    setColorDragging(false);
    if (didMove) {
      setColorPos(finalPos);
      colorPosRef.current = finalPos;
      try {
        window.localStorage.setItem('gouache_color_panel_pos_v1', JSON.stringify(finalPos));
      } catch {}
      requestAnimationFrame(() => refreshMagneticSeams());
    }
  };

  const captureCoupledScale = (selfId: 'color' | 'dynamics'): CoupledScaleSnapshot | null => {
    if (!magneticEnabledRef.current) return null;
    const partnerId: 'color' | 'dynamics' = selfId === 'color' ? 'dynamics' : 'color';
    const selfRect = getPanelRect(selfId);
    const partnerRect = getPanelRect(partnerId);
    if (!selfRect || !partnerRect) return null;
    const attached = detectAttachedPairSide(selfRect, partnerRect, 8);
    if (!attached) return null;
    const selfInner = selfId === 'color' ? colorInnerRef.current : dynamicsInnerRef.current;
    const partnerInner = partnerId === 'color' ? colorInnerRef.current : dynamicsInnerRef.current;
    const selfNatFallback = selfId === 'color' ? colorNaturalSize : dynamicsNaturalSize;
    const partnerNatFallback = partnerId === 'color' ? colorNaturalSize : dynamicsNaturalSize;
    return {
      partnerId,
      side: attached.side,
      align: attached.align,
      startPartnerScale: partnerId === 'color' ? colorScaleRef.current : dynamicsScaleRef.current,
      startSelfNatW: (selfInner ? selfInner.offsetWidth : 0) || selfNatFallback.w,
      startSelfNatH: (selfInner ? selfInner.offsetHeight : 0) || selfNatFallback.h,
      startPartnerNatW: (partnerInner ? partnerInner.offsetWidth : 0) || partnerNatFallback.w,
      startPartnerNatH: (partnerInner ? partnerInner.offsetHeight : 0) || partnerNatFallback.h,
      groupLeft: Math.min(selfRect.x, partnerRect.x),
      groupTop: Math.min(selfRect.y, partnerRect.y),
      selfFloating: selfId === 'color' ? !colorPinnedTopRef.current : !dynamicsPinnedTopRef.current,
      partnerFloating: partnerId === 'color' ? !colorPinnedTopRef.current : !dynamicsPinnedTopRef.current,
    };
  };

  const applyCoupledScale = (
    selfId: 'color' | 'dynamics',
    startSelfScale: number,
    coupled: CoupledScaleSnapshot,
    rawSelfScale: number
  ): number | null => {
    const root = hudRootRef.current;
    const vpW = root ? root.clientWidth : hudSize.w;
    const vpH = root ? root.clientHeight : hudSize.h;
    const {
      partnerId,
      side,
      align,
      startPartnerScale,
      startSelfNatW,
      startSelfNatH,
      startPartnerNatW,
      startPartnerNatH,
      groupLeft,
      groupTop,
      selfFloating,
      partnerFloating,
    } = coupled;
    if (startSelfNatW <= 0 || startSelfNatH <= 0 || startPartnerNatW <= 0 || startPartnerNatH <= 0) {
      return null;
    }
    const isHoriz = side === 'left' || side === 'right';
    const anyPinned = !selfFloating || !partnerFloating;
    const availW = Math.max(200, vpW - PANEL_MARGIN * 2);
    const selfMaxScale = selfId === 'color' ? COLOR_PANEL_MAX_SCALE : DYNAMICS_PANEL_MAX_SCALE;
    const partMaxScale = partnerId === 'color' ? COLOR_PANEL_MAX_SCALE : DYNAMICS_PANEL_MAX_SCALE;
    const availH = Math.max(120, anyPinned ? vpH * 0.5 : vpH - PANEL_MARGIN * 2);

    const selfW0 = startSelfNatW * startSelfScale;
    const selfH0 = startSelfNatH * startSelfScale;
    const partW0 = startPartnerNatW * startPartnerScale;
    const partH0 = startPartnerNatH * startPartnerScale;

    let maxK = Math.min(selfMaxScale / Math.max(0.45, startSelfScale), partMaxScale / Math.max(0.45, startPartnerScale));
    if (isHoriz) {
      maxK = Math.min(
        maxK,
        (availW - PANEL_GAP) / Math.max(1, selfW0 + partW0),
        availH / Math.max(1, Math.max(selfH0, partH0))
      );
    } else {
      maxK = Math.min(
        maxK,
        availW / Math.max(1, Math.max(selfW0, partW0)),
        (availH - PANEL_GAP) / Math.max(1, selfH0 + partH0)
      );
    }
    const hardMinK = Math.max(0.45 / Math.max(0.45, startSelfScale), 0.45 / Math.max(0.45, startPartnerScale));
    const softMinK = Math.max(0.65 / Math.max(0.45, startSelfScale), 0.65 / Math.max(0.45, startPartnerScale));
    const minK = Math.min(softMinK, Math.max(hardMinK, maxK));
    const safeMaxK = Math.max(minK, maxK);
    const desiredK = rawSelfScale / Math.max(0.45, startSelfScale);
    const k = clamp(desiredK, minK, safeMaxK);

    const nextSelfScale = clamp(Math.round(startSelfScale * k * 100) / 100, 0.45, selfMaxScale);
    const nextPartScale = clamp(Math.round(startPartnerScale * k * 100) / 100, 0.45, partMaxScale);
    const sw = Math.round(startSelfNatW * nextSelfScale);
    const sh = Math.round(startSelfNatH * nextSelfScale);
    const pw = Math.round(startPartnerNatW * nextPartScale);
    const ph = Math.round(startPartnerNatH * nextPartScale);

    const setScaleById = (id: 'color' | 'dynamics', val: number) => {
      if (id === 'color') {
        colorScaleRef.current = val;
        setColorScale(val);
      } else {
        dynamicsScaleRef.current = val;
        setDynamicsScale(val);
      }
    };
    const setPosById = (id: 'color' | 'dynamics', pos: { x: number; y: number }) => {
      if (id === 'color') {
        colorPosRef.current = pos;
        setColorPos(pos);
        if (colorOuterRef.current) {
          colorOuterRef.current.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
        }
      } else {
        dynamicsPosRef.current = pos;
        setDynamicsPos(pos);
        if (dynamicsOuterRef.current) {
          dynamicsOuterRef.current.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
        }
      }
    };

    const alignOffset = (outerLen: number, innerLen: number): number => {
      if (align === 'end') return Math.max(0, outerLen - innerLen);
      if (align === 'center') return Math.round(Math.max(0, outerLen - innerLen) * 0.5);
      return 0;
    };

    if (selfFloating && partnerFloating) {
      const groupW = isHoriz ? sw + PANEL_GAP + pw : Math.max(sw, pw);
      const groupH = isHoriz ? Math.max(sh, ph) : sh + PANEL_GAP + ph;
      let gLeft = clamp(groupLeft, PANEL_MARGIN, Math.max(PANEL_MARGIN, vpW - groupW - PANEL_MARGIN));
      let gTop = clamp(groupTop, PANEL_MARGIN, Math.max(PANEL_MARGIN, vpH - groupH - PANEL_MARGIN));

      // Keep clear of Tools panel and all HUD bars/open dropdowns when scaling up
      const toolsRect = getPanelRect('tools');
      const groupObstacles: PanelRect[] = [...getHudObstacleRects()];
      if (toolsRect) groupObstacles.push(toolsRect);
      if (groupObstacles.length > 0) {
        const groupRect = { x: gLeft, y: gTop, w: groupW, h: groupH };
        if (groupObstacles.some((o) => rectsOverlap(groupRect, o, PANEL_GAP - 0.5))) {
          const moved = resolveMultiPanelSnapAndAvoidOverlap(gLeft, gTop, groupW, groupH, groupObstacles, vpW, vpH, false, []);
          if (groupObstacles.some((o) => rectsOverlap({ x: moved.x, y: moved.y, w: groupW, h: groupH }, o, PANEL_GAP - 0.5))) {
            const curSelf = selfId === 'color' ? colorScaleRef.current : dynamicsScaleRef.current;
            if (nextSelfScale > curSelf) return curSelf;
          } else {
            gLeft = moved.x;
            gTop = moved.y;
          }
        }
      }

      let sx = gLeft;
      let sy = gTop;
      let px = gLeft;
      let py = gTop;
      if (side === 'right') {
        sx = gLeft;
        px = gLeft + sw + PANEL_GAP;
        sy = gTop + alignOffset(groupH, sh);
        py = gTop + alignOffset(groupH, ph);
      } else if (side === 'left') {
        px = gLeft;
        sx = gLeft + pw + PANEL_GAP;
        sy = gTop + alignOffset(groupH, sh);
        py = gTop + alignOffset(groupH, ph);
      } else if (side === 'bottom') {
        sy = gTop;
        py = gTop + sh + PANEL_GAP;
        sx = gLeft + alignOffset(groupW, sw);
        px = gLeft + alignOffset(groupW, pw);
      } else {
        py = gTop;
        sy = gTop + ph + PANEL_GAP;
        sx = gLeft + alignOffset(groupW, sw);
        px = gLeft + alignOffset(groupW, pw);
      }

      setScaleById(selfId, nextSelfScale);
      setScaleById(partnerId, nextPartScale);
      setPosById(selfId, { x: Math.round(sx), y: Math.round(sy) });
      setPosById(partnerId, { x: Math.round(px), y: Math.round(py) });
      const nextRects: Partial<Record<PanelId, PanelRect>> = {
        [selfId]: { x: Math.round(sx), y: Math.round(sy), w: sw, h: sh },
        [partnerId]: { x: Math.round(px), y: Math.round(py), w: pw, h: ph },
      };
      if (toolsRect) nextRects.tools = toolsRect;
      const nextSeams = computeAllPanelSeams(nextRects, 6);
      if (!seamsEqual(panelSeamsRef.current, nextSeams)) {
        panelSeamsRef.current = nextSeams;
        setPanelSeams(nextSeams);
      }
      return nextSelfScale;
    }

    // Both pinned on Row 2 OR one pinned + one floating: scale both proportionally
    setScaleById(selfId, nextSelfScale);
    setScaleById(partnerId, nextPartScale);
    if (selfFloating !== partnerFloating) {
      const floatingId = selfFloating ? selfId : partnerId;
      const pinnedId = selfFloating ? partnerId : selfId;
      const pinnedRect = getPanelRect(pinnedId);
      const fw = selfFloating ? sw : pw;
      const fh = selfFloating ? sh : ph;
      const floatPos = floatingId === 'color' ? colorPosRef.current : dynamicsPosRef.current;
      if (pinnedRect && floatPos) {
        const mixedObstacles: PanelRect[] = [pinnedRect, ...getHudObstacleRects()];
        const tRect = getPanelRect('tools');
        if (tRect) mixedObstacles.push(tRect);
        const res = resolveMultiPanelSnapAndAvoidOverlap(
          floatPos.x,
          floatPos.y,
          fw,
          fh,
          mixedObstacles,
          vpW,
          vpH,
          false,
          []
        );
        setPosById(floatingId, { x: res.x, y: res.y });
      }
    }
    requestAnimationFrame(() => refreshMagneticSeams());
    return nextSelfScale;
  };

  const resetColorOrCoupledScale = (selfId: 'color' | 'dynamics') => {
    const coupled = captureCoupledScale(selfId);
    if (!coupled) {
      if (selfId === 'color') setColorScale(1);
      else setDynamicsScale(1);
      return;
    }
    const startScale = selfId === 'color' ? colorScaleRef.current : dynamicsScaleRef.current;
    applyCoupledScale(selfId, startScale, { ...coupled, startPartnerScale: startScale }, 1);
    requestAnimationFrame(() => refreshMagneticSeams());
  };

  const startColorPanelScale = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const outer = colorOuterRef.current;
    if (!outer) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const rect = outer.getBoundingClientRect();
    const baseDiag = Math.max(140, Math.hypot(rect.width, rect.height) / Math.max(0.5, colorScaleRef.current));
    const coupled = captureCoupledScale('color');
    colorResizeRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startScale: colorScaleRef.current,
      curScale: colorScaleRef.current,
      baseDiag,
      coupled,
    };
    setColorScaling(true);
    if (coupled) setGroupScaling(true);
  };

  const moveColorPanelScale = (e: React.PointerEvent<HTMLElement>) => {
    const r = colorResizeRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const delta = (e.clientX - r.startClientX) * 0.72 + (e.clientY - r.startClientY) * 0.72;
    const rawScale = r.startScale + delta / r.baseDiag;
    if (r.coupled) {
      const next = applyCoupledScale('color', r.startScale, r.coupled, rawScale);
      if (next !== null) r.curScale = next;
      return;
    }
    const root = hudRootRef.current;
    const inner = colorInnerRef.current;
    const vpW = root ? root.clientWidth : hudSize.w;
    const vpH = root ? root.clientHeight : hudSize.h;
    const natW = inner ? inner.offsetWidth : colorNaturalSize.w;
    const natH = inner ? inner.offsetHeight : colorNaturalSize.h;
    const nextScale = computeSafePanelScale(
      Math.round(rawScale * 100) / 100,
      natW,
      natH,
      vpW,
      vpH,
      colorPinnedTopRef.current
    ).effective;
    if (nextScale !== r.curScale) {
      if (!colorPinnedTopRef.current && colorPosRef.current && natW > 0 && natH > 0) {
        const sw = Math.round(natW * nextScale);
        const sh = Math.round(natH * nextScale);
        const obstacles = getObstacleRects('color');
        const resolved = resolveMultiPanelSnapAndAvoidOverlap(
          colorPosRef.current.x,
          colorPosRef.current.y,
          sw,
          sh,
          obstacles,
          vpW,
          vpH,
          false,
          [],
          colorPosRef.current
        );
        if (
          nextScale > r.curScale &&
          obstacles.some((s) => rectsOverlap({ x: resolved.x, y: resolved.y, w: sw, h: sh }, s, PANEL_GAP - 0.5))
        ) {
          return;
        }
        r.curScale = nextScale;
        colorScaleRef.current = nextScale;
        setColorScale(nextScale);
        if (resolved.x !== colorPosRef.current.x || resolved.y !== colorPosRef.current.y) {
          const nextPos = { x: resolved.x, y: resolved.y };
          colorPosRef.current = nextPos;
          setColorPos(nextPos);
          if (colorOuterRef.current) {
            colorOuterRef.current.style.transform = `translate3d(${nextPos.x}px, ${nextPos.y}px, 0)`;
          }
        }
        refreshMagneticSeams({ id: 'color', rect: { x: resolved.x, y: resolved.y, w: sw, h: sh } });
        return;
      }
      r.curScale = nextScale;
      colorScaleRef.current = nextScale;
      setColorScale(nextScale);
    }
  };

  const endColorPanelScale = (e: React.PointerEvent<HTMLElement>) => {
    const r = colorResizeRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    const wasCoupled = Boolean(r.coupled);
    colorResizeRef.current = null;
    setColorScaling(false);
    setGroupScaling(false);
    if (wasCoupled) {
      try {
        if (colorPosRef.current) {
          window.localStorage.setItem('gouache_color_panel_pos_v1', JSON.stringify(colorPosRef.current));
        }
        if (dynamicsPosRef.current) {
          window.localStorage.setItem('gouache_dynamics_panel_pos_v1', JSON.stringify(dynamicsPosRef.current));
        }
      } catch {}
    }
    requestAnimationFrame(() => refreshMagneticSeams());
  };

  const toggleColorPinTop = () => {
    setColorPinnedTop((prev) => {
      const next = !prev;
      if (!next && hudRootRef.current && colorOuterRef.current) {
        const pr = hudRootRef.current.getBoundingClientRect();
        const er = colorOuterRef.current.getBoundingClientRect();
        const obstacles = getObstacleRects('color');
        const basePos = colorPosRef.current ?? {
          x: Math.round((pr.width - er.width) * 0.5),
          y: Math.round(er.top - pr.top + 8),
        };
        const resolved = resolveMultiPanelSnapAndAvoidOverlap(
          basePos.x,
          Math.max(PANEL_MARGIN, basePos.y),
          er.width,
          er.height,
          obstacles,
          pr.width,
          pr.height,
          false,
          []
        );
        const seeded = { x: resolved.x, y: resolved.y };
        setColorPos(seeded);
        colorPosRef.current = seeded;
      }
      return next;
    });
  };

  // --- Separate Dynamics Panel (Wet/Dry · Temp · Bristle · Stroke) handlers ---
  const startDynamicsPanelDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const root = hudRootRef.current;
    const outer = dynamicsOuterRef.current;
    if (!root || !outer) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const pr = root.getBoundingClientRect();
    const er = outer.getBoundingClientRect();
    const curX = er.left - pr.left;
    const curY = er.top - pr.top;
    dynamicsDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: curX,
      origY: curY,
      moved: false,
      detachedFromPin: dynamicsPinnedTopRef.current,
      curX,
      curY,
      pw: pr.width,
      ph: pr.height,
      ew: er.width,
      eh: er.height,
    };
    setDynamicsDragging(true);
  };

  const moveDynamicsPanelDrag = (e: PointerEvent | React.PointerEvent<HTMLElement>) => {
    const d = dynamicsDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const dx = e.clientX - d.startClientX;
    const dy = e.clientY - d.startClientY;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    const root = hudRootRef.current;
    const outer = dynamicsOuterRef.current;
    const livePw = root ? root.clientWidth : d.pw;
    const livePh = root ? root.clientHeight : d.ph;
    const liveEr = outer ? outer.getBoundingClientRect() : null;
    const ew = liveEr && liveEr.width > 0 ? liveEr.width : d.ew;
    const eh = liveEr && liveEr.height > 0 ? liveEr.height : d.eh;
    const siblings = getSiblingRects('dynamics');
    const obstacles = [...siblings, ...getHudObstacleRects()];
    const resolved = resolveMultiPanelSnapAndAvoidOverlap(
      d.origX + dx,
      d.origY + dy,
      ew,
      eh,
      obstacles,
      livePw,
      livePh,
      magneticEnabledRef.current,
      magneticEnabledRef.current ? siblings : [],
      { x: d.curX, y: d.curY }
    );
    d.curX = resolved.x;
    d.curY = resolved.y;
    dynamicsPosRef.current = { x: resolved.x, y: resolved.y };
    refreshMagneticSeams({ id: 'dynamics', rect: { x: resolved.x, y: resolved.y, w: ew, h: eh } });
    if (d.detachedFromPin && dynamicsPinnedTopRef.current) {
      d.detachedFromPin = false;
      setDynamicsPos({ x: resolved.x, y: resolved.y });
      setDynamicsPinnedTop(false);
    }
    dynamicsPendingPosRef.current = { x: resolved.x, y: resolved.y };
    if (!dynamicsRafRef.current) {
      dynamicsRafRef.current = requestAnimationFrame(() => {
        dynamicsRafRef.current = 0;
        const next = dynamicsPendingPosRef.current;
        if (next && dynamicsOuterRef.current && !dynamicsPinnedTopRef.current) {
          dynamicsOuterRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
        }
      });
    }
  };

  const endDynamicsPanelDrag = (e: PointerEvent | React.PointerEvent<HTMLElement>) => {
    const d = dynamicsDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    if (dynamicsRafRef.current) {
      cancelAnimationFrame(dynamicsRafRef.current);
      dynamicsRafRef.current = 0;
    }
    const finalPos = { x: d.curX, y: d.curY };
    const didMove = d.moved;
    dynamicsDragRef.current = null;
    setDynamicsDragging(false);
    if (didMove) {
      setDynamicsPos(finalPos);
      dynamicsPosRef.current = finalPos;
      try {
        window.localStorage.setItem('gouache_dynamics_panel_pos_v1', JSON.stringify(finalPos));
      } catch {}
      requestAnimationFrame(() => refreshMagneticSeams());
    }
  };

  const startDynamicsPanelScale = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const outer = dynamicsOuterRef.current;
    if (!outer) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const rect = outer.getBoundingClientRect();
    const baseDiag = Math.max(120, Math.hypot(rect.width, rect.height) / Math.max(0.5, dynamicsScaleRef.current));
    const coupled = captureCoupledScale('dynamics');
    dynamicsResizeRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startScale: dynamicsScaleRef.current,
      curScale: dynamicsScaleRef.current,
      baseDiag,
      coupled,
    };
    setDynamicsScaling(true);
    if (coupled) setGroupScaling(true);
  };

  const moveDynamicsPanelScale = (e: React.PointerEvent<HTMLElement>) => {
    const r = dynamicsResizeRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const delta = (e.clientX - r.startClientX) * 0.72 + (e.clientY - r.startClientY) * 0.72;
    const rawScale = r.startScale + delta / r.baseDiag;
    if (r.coupled) {
      const next = applyCoupledScale('dynamics', r.startScale, r.coupled, rawScale);
      if (next !== null) r.curScale = next;
      return;
    }
    const root = hudRootRef.current;
    const inner = dynamicsInnerRef.current;
    const vpW = root ? root.clientWidth : hudSize.w;
    const vpH = root ? root.clientHeight : hudSize.h;
    const natW = inner ? inner.offsetWidth : dynamicsNaturalSize.w;
    const natH = inner ? inner.offsetHeight : dynamicsNaturalSize.h;
    const nextScale = computeSafePanelScale(
      Math.round(rawScale * 100) / 100,
      natW,
      natH,
      vpW,
      vpH,
      dynamicsPinnedTopRef.current
    ).effective;
    if (nextScale !== r.curScale) {
      if (!dynamicsPinnedTopRef.current && dynamicsPosRef.current && natW > 0 && natH > 0) {
        const sw = Math.round(natW * nextScale);
        const sh = Math.round(natH * nextScale);
        const obstacles = getObstacleRects('dynamics');
        const resolved = resolveMultiPanelSnapAndAvoidOverlap(
          dynamicsPosRef.current.x,
          dynamicsPosRef.current.y,
          sw,
          sh,
          obstacles,
          vpW,
          vpH,
          false,
          [],
          dynamicsPosRef.current
        );
        if (
          nextScale > r.curScale &&
          obstacles.some((s) => rectsOverlap({ x: resolved.x, y: resolved.y, w: sw, h: sh }, s, PANEL_GAP - 0.5))
        ) {
          return;
        }
        r.curScale = nextScale;
        dynamicsScaleRef.current = nextScale;
        setDynamicsScale(nextScale);
        if (resolved.x !== dynamicsPosRef.current.x || resolved.y !== dynamicsPosRef.current.y) {
          const nextPos = { x: resolved.x, y: resolved.y };
          dynamicsPosRef.current = nextPos;
          setDynamicsPos(nextPos);
          if (dynamicsOuterRef.current) {
            dynamicsOuterRef.current.style.transform = `translate3d(${nextPos.x}px, ${nextPos.y}px, 0)`;
          }
        }
        refreshMagneticSeams({ id: 'dynamics', rect: { x: resolved.x, y: resolved.y, w: sw, h: sh } });
        return;
      }
      r.curScale = nextScale;
      dynamicsScaleRef.current = nextScale;
      setDynamicsScale(nextScale);
    }
  };

  const endDynamicsPanelScale = (e: React.PointerEvent<HTMLElement>) => {
    const r = dynamicsResizeRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    const wasCoupled = Boolean(r.coupled);
    dynamicsResizeRef.current = null;
    setDynamicsScaling(false);
    setGroupScaling(false);
    if (wasCoupled) {
      try {
        if (colorPosRef.current) {
          window.localStorage.setItem('gouache_color_panel_pos_v1', JSON.stringify(colorPosRef.current));
        }
        if (dynamicsPosRef.current) {
          window.localStorage.setItem('gouache_dynamics_panel_pos_v1', JSON.stringify(dynamicsPosRef.current));
        }
      } catch {}
    }
    requestAnimationFrame(() => refreshMagneticSeams());
  };

  const toggleDynamicsPinTop = () => {
    setDynamicsPinnedTop((prev) => {
      const next = !prev;
      if (!next && hudRootRef.current && dynamicsOuterRef.current) {
        const pr = hudRootRef.current.getBoundingClientRect();
        const er = dynamicsOuterRef.current.getBoundingClientRect();
        const obstacles = getObstacleRects('dynamics');
        const basePos = dynamicsPosRef.current ?? {
          x: Math.round((pr.width - er.width) * 0.5),
          y: Math.round(er.top - pr.top + 10),
        };
        const resolved = resolveMultiPanelSnapAndAvoidOverlap(
          basePos.x,
          Math.max(PANEL_MARGIN, basePos.y),
          er.width,
          er.height,
          obstacles,
          pr.width,
          pr.height,
          false,
          []
        );
        const seeded = { x: resolved.x, y: resolved.y };
        setDynamicsPos(seeded);
        dynamicsPosRef.current = seeded;
      }
      return next;
    });
  };

  // Persist Tools Panel pin/scale preferences
  useEffect(() => {
    try {
      window.localStorage.setItem('gouache_tools_panel_pinned_top_v1', toolsPinnedTop ? '1' : '0');
    } catch {}
  }, [toolsPinnedTop]);

  useEffect(() => {
    try {
      window.localStorage.setItem('gouache_tools_panel_scale_v1', String(Math.round(toolsScale * 100) / 100));
    } catch {}
  }, [toolsScale]);

  // Measure unscaled natural dimensions of the Tools Panel so scaling reserves exact height cleanly
  useEffect(() => {
    const inner = toolsInnerRef.current;
    if (!inner || transformActive) return;
    const measure = () => {
      const w = Math.ceil(inner.offsetWidth);
      const h = Math.ceil(inner.offsetHeight);
      if (w > 0 && h > 0) {
        setToolsNaturalSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [transformActive, isLandscape, toolsPinnedTop, toolsLayout, animationMode, activeCategoryLabel]);

  // Clamp floating tools panel position inside viewport bounds & prevent overlap with Color & Dynamics on rotate/resize
  useEffect(() => {
    if (toolsPinnedTop || !toolsPos || transformActive || anyPanelActive) return;
    const clampCurrent = () => {
      const root = hudRootRef.current;
      const outer = toolsOuterRef.current;
      if (!root || !outer) return;
      const pr = root.getBoundingClientRect();
      const er = outer.getBoundingClientRect();
      const obstacles = getObstacleRects('tools');
      setToolsPos((prev) => {
        if (!prev) return prev;
        const maxX = Math.max(PANEL_MARGIN, pr.width - er.width - PANEL_MARGIN);
        const maxY = Math.max(PANEL_MARGIN, pr.height - er.height - PANEL_MARGIN);
        let nx = clamp(prev.x, PANEL_MARGIN, maxX);
        let ny = clamp(prev.y, PANEL_MARGIN, maxY);
        if (obstacles.some((s) => rectsOverlap({ x: nx, y: ny, w: er.width, h: er.height }, s, PANEL_GAP - 0.5))) {
          const res = resolveMultiPanelSnapAndAvoidOverlap(prev.x, prev.y, er.width, er.height, obstacles, pr.width, pr.height, false, [], prev);
          nx = res.x;
          ny = res.y;
        }
        return nx === prev.x && ny === prev.y ? prev : { x: nx, y: ny };
      });
    };
    const raf = requestAnimationFrame(clampCurrent);
    window.addEventListener('resize', clampCurrent);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', clampCurrent);
    };
  }, [toolsPinnedTop, toolsLayout, transformActive, anyPanelActive, toolsScale, toolsNaturalSize.w, toolsNaturalSize.h, hudSize.w, hudSize.h, toolsPos === null, colorPinnedTop, colorCollapsed, colorPos, colorScale, dynamicsPinnedTop, dynamicsCollapsed, dynamicsPos, dynamicsScale, openDropdown, hasSelection]);

  const startToolsPanelDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const root = hudRootRef.current;
    const outer = toolsOuterRef.current;
    if (!root || !outer) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const pr = root.getBoundingClientRect();
    const er = outer.getBoundingClientRect();
    const curX = er.left - pr.left;
    const curY = er.top - pr.top;
    toolsDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: curX,
      origY: curY,
      moved: false,
      detachedFromPin: toolsPinnedTopRef.current,
      curX,
      curY,
      pw: pr.width,
      ph: pr.height,
      ew: er.width,
      eh: er.height,
    };
    setToolsDragging(true);
  };

  const moveToolsPanelDrag = (e: PointerEvent | React.PointerEvent<HTMLElement>) => {
    const d = toolsDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const dx = e.clientX - d.startClientX;
    const dy = e.clientY - d.startClientY;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    const root = hudRootRef.current;
    const outer = toolsOuterRef.current;
    const livePw = root ? root.clientWidth : d.pw;
    const livePh = root ? root.clientHeight : d.ph;
    const liveEr = outer ? outer.getBoundingClientRect() : null;
    const ew = liveEr && liveEr.width > 0 ? liveEr.width : d.ew;
    const eh = liveEr && liveEr.height > 0 ? liveEr.height : d.eh;
    const siblings = getSiblingRects('tools');
    const obstacles = [...siblings, ...getHudObstacleRects()];
    const resolved = resolveMultiPanelSnapAndAvoidOverlap(
      d.origX + dx,
      d.origY + dy,
      ew,
      eh,
      obstacles,
      livePw,
      livePh,
      magneticEnabledRef.current,
      magneticEnabledRef.current ? siblings : [],
      { x: d.curX, y: d.curY }
    );
    d.curX = resolved.x;
    d.curY = resolved.y;
    toolsPosRef.current = { x: resolved.x, y: resolved.y };
    refreshMagneticSeams({ id: 'tools', rect: { x: resolved.x, y: resolved.y, w: ew, h: eh } });
    if (d.detachedFromPin && toolsPinnedTopRef.current) {
      d.detachedFromPin = false;
      setToolsPos({ x: resolved.x, y: resolved.y });
      setToolsPinnedTop(false);
    }
    toolsPendingPosRef.current = { x: resolved.x, y: resolved.y };
    if (!toolsRafRef.current) {
      toolsRafRef.current = requestAnimationFrame(() => {
        toolsRafRef.current = 0;
        const next = toolsPendingPosRef.current;
        if (next && toolsOuterRef.current && !toolsPinnedTopRef.current) {
          toolsOuterRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0)`;
        }
      });
    }
  };

  const endToolsPanelDrag = (e: PointerEvent | React.PointerEvent<HTMLElement>) => {
    const d = toolsDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    if (toolsRafRef.current) {
      cancelAnimationFrame(toolsRafRef.current);
      toolsRafRef.current = 0;
    }
    const finalPos = { x: d.curX, y: d.curY };
    const didMove = d.moved;
    toolsDragRef.current = null;
    setToolsDragging(false);
    if (didMove) {
      setToolsPos(finalPos);
      toolsPosRef.current = finalPos;
      try {
        window.localStorage.setItem('gouache_tools_panel_pos_v1', JSON.stringify(finalPos));
      } catch {}
      requestAnimationFrame(() => refreshMagneticSeams());
    }
  };

  const dragWindowHandlersRef = useRef({
    moveColor: moveColorPanelDrag,
    endColor: endColorPanelDrag,
    moveDynamics: moveDynamicsPanelDrag,
    endDynamics: endDynamicsPanelDrag,
    moveTools: moveToolsPanelDrag,
    endTools: endToolsPanelDrag,
  });
  dragWindowHandlersRef.current = {
    moveColor: moveColorPanelDrag,
    endColor: endColorPanelDrag,
    moveDynamics: moveDynamicsPanelDrag,
    endDynamics: endDynamicsPanelDrag,
    moveTools: moveToolsPanelDrag,
    endTools: endToolsPanelDrag,
  };

  // Drive active drags from window listeners so dragging a pinned panel off Row 2/3 never drops pointer capture on remount
  useEffect(() => {
    if (!anyPanelDragging) return;
    const onMove = (e: PointerEvent) => {
      const h = dragWindowHandlersRef.current;
      if (colorDragRef.current?.pointerId === e.pointerId) h.moveColor(e);
      else if (dynamicsDragRef.current?.pointerId === e.pointerId) h.moveDynamics(e);
      else if (toolsDragRef.current?.pointerId === e.pointerId) h.moveTools(e);
    };
    const onUp = (e: PointerEvent) => {
      const h = dragWindowHandlersRef.current;
      if (colorDragRef.current?.pointerId === e.pointerId) h.endColor(e);
      else if (dynamicsDragRef.current?.pointerId === e.pointerId) h.endDynamics(e);
      else if (toolsDragRef.current?.pointerId === e.pointerId) h.endTools(e);
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp, { passive: false });
    window.addEventListener('pointercancel', onUp, { passive: false });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [anyPanelDragging]);

  const startToolsPanelScale = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const outer = toolsOuterRef.current;
    if (!outer) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const rect = outer.getBoundingClientRect();
    const baseDiag = Math.max(120, Math.hypot(rect.width, rect.height) / Math.max(0.5, toolsScaleRef.current));
    toolsResizeRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startScale: toolsScaleRef.current,
      curScale: toolsScaleRef.current,
      baseDiag,
      lastFlipAt: 0,
    };
    setToolsFlipHint(null);
    setToolsScaling(true);
  };

  const moveToolsPanelScale = (e: React.PointerEvent<HTMLElement>) => {
    const r = toolsResizeRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const root = hudRootRef.current;
    const outer = toolsOuterRef.current;
    const inner = toolsInnerRef.current;
    const vpW = root ? root.clientWidth : hudSize.w;
    const vpH = root ? root.clientHeight : hudSize.h;
    const natW = inner ? inner.offsetWidth : toolsNaturalSize.w;
    const natH = inner ? inner.offsetHeight : toolsNaturalSize.h;
    const dx = e.clientX - r.startClientX;
    const dy = e.clientY - r.startClientY;
    const now = Date.now();
    const curLayout = toolsLayoutRef.current;
    const delta =
      curLayout === 'vertical' ? dy * 0.75 + dx * 0.35 : dx * 0.72 + dy * 0.72;
    const rawScale = r.startScale + delta / r.baseDiag;

    // Morph Horizontal <-> Vertical when scaling inward/outward beyond threshold
    if (now - r.lastFlipAt > 240) {
      if (curLayout === 'horizontal' && (dx <= -52 || (rawScale <= 0.72 && dx <= -24))) {
        const nextScale = clamp(Math.round(Math.max(0.8, toolsScaleRef.current) * 100) / 100, 0.75, 1.05);
        toolsLayoutRef.current = 'vertical';
        setToolsLayout('vertical');
        if (toolsPinnedTopRef.current && root && outer) {
          const pr = root.getBoundingClientRect();
          const er = outer.getBoundingClientRect();
          const obstacles = getObstacleRects('tools');
          const resolved = resolveMultiPanelSnapAndAvoidOverlap(
            er.left - pr.left,
            er.top - pr.top,
            52,
            Math.min(vpH - 24, 340),
            obstacles,
            vpW,
            vpH,
            false,
            []
          );
          const seeded = { x: resolved.x, y: resolved.y };
          toolsPosRef.current = seeded;
          setToolsPos(seeded);
          setToolsPinnedTop(false);
        }
        r.startClientX = e.clientX;
        r.startClientY = e.clientY;
        r.startScale = nextScale;
        r.curScale = nextScale;
        r.lastFlipAt = now;
        toolsScaleRef.current = nextScale;
        setToolsScale(nextScale);
        setToolsFlipHint('Vertical');
        return;
      }
      if (curLayout === 'vertical' && dx >= 52) {
        const nextScale = clamp(Math.round(Math.max(0.8, toolsScaleRef.current) * 100) / 100, 0.75, 1.05);
        toolsLayoutRef.current = 'horizontal';
        setToolsLayout('horizontal');
        r.startClientX = e.clientX;
        r.startClientY = e.clientY;
        r.startScale = nextScale;
        r.curScale = nextScale;
        r.lastFlipAt = now;
        toolsScaleRef.current = nextScale;
        setToolsScale(nextScale);
        setToolsFlipHint('Horizontal');
        return;
      }
    }

    const nextScale = computeSafePanelScale(
      Math.round(rawScale * 100) / 100,
      natW,
      natH,
      vpW,
      vpH,
      toolsPinnedTopRef.current,
      undefined,
      TOOLS_PANEL_MAX_SCALE
    ).effective;
    if (nextScale !== r.curScale) {
      if (!toolsPinnedTopRef.current && toolsPosRef.current && natW > 0 && natH > 0) {
        const sw = Math.round(natW * nextScale);
        const sh = Math.round(natH * nextScale);
        const obstacles = getObstacleRects('tools');
        const resolved = resolveMultiPanelSnapAndAvoidOverlap(
          toolsPosRef.current.x,
          toolsPosRef.current.y,
          sw,
          sh,
          obstacles,
          vpW,
          vpH,
          false,
          []
        );
        if (
          nextScale > r.curScale &&
          obstacles.some((s) => rectsOverlap({ x: resolved.x, y: resolved.y, w: sw, h: sh }, s, PANEL_GAP - 0.5))
        ) {
          return;
        }
        r.curScale = nextScale;
        toolsScaleRef.current = nextScale;
        setToolsScale(nextScale);
        if (resolved.x !== toolsPosRef.current.x || resolved.y !== toolsPosRef.current.y) {
          const nextPos = { x: resolved.x, y: resolved.y };
          toolsPosRef.current = nextPos;
          setToolsPos(nextPos);
          if (toolsOuterRef.current) {
            toolsOuterRef.current.style.transform = `translate3d(${nextPos.x}px, ${nextPos.y}px, 0)`;
          }
        }
        refreshMagneticSeams({ id: 'tools', rect: { x: resolved.x, y: resolved.y, w: sw, h: sh } });
        return;
      }
      r.curScale = nextScale;
      toolsScaleRef.current = nextScale;
      setToolsScale(nextScale);
    }
  };

  const endToolsPanelScale = (e: React.PointerEvent<HTMLElement>) => {
    const r = toolsResizeRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    toolsResizeRef.current = null;
    setToolsScaling(false);
    setToolsFlipHint(null);
    requestAnimationFrame(() => refreshMagneticSeams());
  };

  const toggleToolsPinTop = () => {
    setToolsPinnedTop((prev) => {
      const next = !prev;
      if (next && toolsLayoutRef.current === 'vertical') {
        toolsLayoutRef.current = 'horizontal';
        setToolsLayout('horizontal');
      }
      if (!next && hudRootRef.current && toolsOuterRef.current) {
        const pr = hudRootRef.current.getBoundingClientRect();
        const er = toolsOuterRef.current.getBoundingClientRect();
        const obstacles = getObstacleRects('tools');
        const basePos = toolsPosRef.current ?? {
          x: Math.round((pr.width - er.width) * 0.5),
          y: Math.round(pr.height - er.height - 18),
        };
        const resolved = resolveMultiPanelSnapAndAvoidOverlap(
          basePos.x,
          Math.max(PANEL_MARGIN, basePos.y),
          er.width,
          er.height,
          obstacles,
          pr.width,
          pr.height,
          false,
          []
        );
        const seeded = { x: resolved.x, y: resolved.y };
        setToolsPos(seeded);
        toolsPosRef.current = seeded;
      }
      return next;
    });
  };

  const renderColorPanelCard = (isFloating: boolean) => {
    const naturalW = colorNaturalSize.w;
    const naturalH = colorNaturalSize.h;
    const hasMeasure = naturalW > 0 && naturalH > 0;
    const basePanelWidth = !isFloating
      ? colorRow2BaseW
      : isLandscape
      ? Math.min(340, Math.max(222, hudSize.w - 16))
      : Math.min(368, Math.max(222, hudSize.w - 16));
    const row2ColorNatW = naturalW || colorRow2BaseW;
    const row2DynNatW = dynamicsNaturalSize.w || dynamicsRow2BaseW;
    const totalRow2W = Math.max(320, hudSize.w - 12 - PANEL_GAP);
    const desiredColorW = row2ColorNatW * clamp(colorScale, 0.45, COLOR_PANEL_MAX_SCALE);
    const desiredDynW = row2DynNatW * clamp(dynamicsScale, 0.45, DYNAMICS_PANEL_MAX_SCALE);
    const maxAvailW =
      !isFloating && row2SideBySide && desiredColorW + desiredDynW > totalRow2W
        ? Math.max(140, Math.floor((totalRow2W * desiredColorW) / Math.max(1, desiredColorW + desiredDynW)))
        : undefined;
    const { effective: effectiveScale } = computeSafePanelScale(
      colorScale,
      naturalW,
      naturalH,
      hudSize.w,
      hudSize.h,
      !isFloating,
      maxAvailW,
      COLOR_PANEL_MAX_SCALE
    );
    const scaledW = hasMeasure ? Math.round(naturalW * effectiveScale) : undefined;
    const scaledH = hasMeasure ? Math.round(naturalH * effectiveScale) : undefined;
    const rawPos = colorPos ?? { x: 16, y: 88 };
    const pos = isFloating
      ? {
          x: clamp(rawPos.x, PANEL_MARGIN, Math.max(PANEL_MARGIN, hudSize.w - (scaledW ?? 0) - PANEL_MARGIN)),
          y: clamp(rawPos.y, PANEL_MARGIN, Math.max(PANEL_MARGIN, hudSize.h - (scaledH ?? 0) - PANEL_MARGIN)),
        }
      : rawPos;

    return (
      <div
        ref={colorOuterRef}
        onPointerDown={(e) => e.stopPropagation()}
        style={
          isFloating
            ? {
                position: 'absolute',
                left: 0,
                top: 0,
                transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
                width: scaledW ? `${scaledW}px` : undefined,
                height: scaledH ? `${scaledH}px` : undefined,
                maxWidth: 'calc(100% - 12px)',
                maxHeight: 'calc(100% - 12px)',
                zIndex: 35,
              }
            : {
                position: 'relative',
                width: scaledW ? `${scaledW}px` : undefined,
                height: scaledH ? `${scaledH}px` : undefined,
                maxWidth: '100%',
              }
        }
        className={`pointer-events-auto select-none shrink-0 ${
          isFloating ? 'touch-none' : ''
        } ${colorDragging ? 'opacity-95' : ''}`}
      >
        <div
          ref={colorInnerRef}
          style={{
            transform: `scale(${effectiveScale})`,
            transformOrigin: 'top left',
            width: `${basePanelWidth}px`,
          }}
          className={`relative rounded-xl ${
            isFloating
              ? 'bg-[#191920]/94 shadow-[0_14px_34px_rgba(0,0,0,0.72)] ring-1 ring-white/15'
              : 'bg-[#191920]/90 shadow-[0_6px_18px_rgba(0,0,0,0.45)]'
          } backdrop-blur-md border ${
            colorPinnedTop && !isFloating ? 'border-[#4584f3]/35' : 'border-white/12'
          } px-1.5 py-1`}
        >
          {magneticEnabled && renderPanelSeams(panelSeams.color, anyPanelDragging || groupScaling)}
          <div className="flex flex-row items-center gap-1.5 w-full">
            {/* Drag Handle */}
            <div
              onPointerDown={startColorPanelDrag}
              title={colorPinnedTop ? 'Drag to unpin and move Color Panel' : 'Drag to move Color Panel'}
              aria-label="Drag Color Panel"
              style={{ touchAction: 'none' }}
              className="shrink-0 w-[18px] h-[46px] rounded-lg bg-white/5 hover:bg-white/12 active:bg-[#4584f3]/35 border border-white/10 flex items-center justify-center text-[#8e93a4] hover:text-white cursor-grab active:cursor-grabbing transition-colors"
            >
              <Grip className="w-3 h-3" />
            </div>

            {/* Swatch + Eyedropper + Mode Dropdown + B&W stacked compactly */}
            <div className="flex flex-col items-center gap-0.5 shrink-0">
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setOpenDropdown((p) => (p === 'colorExtra' ? null : 'colorExtra'))}
                  aria-expanded={openDropdown === 'colorExtra'}
                  title="Swatches, Hex & Dirty Mix"
                  className={`w-[24px] h-[20px] rounded-md border cursor-pointer transition-transform active:scale-95 ${
                    openDropdown === 'colorExtra'
                      ? 'border-[#8ab4ff] ring-1 ring-[#4584f3]'
                      : 'border-white/35'
                  }`}
                  style={{ backgroundColor: rgbCss(fgColor) }}
                />
                <button
                  type="button"
                  onClick={onToggleEyedropper}
                  aria-pressed={eyedropperActive}
                  title="Pick Color"
                  aria-label="Pick Color"
                  className={`w-[20px] h-[20px] rounded-md border inline-flex items-center justify-center cursor-pointer ${
                    eyedropperActive
                      ? 'bg-[#4584f3] border-[#8ab4ff] text-white'
                      : 'bg-white/6 border-white/12 text-[#c8ccd8]'
                  }`}
                >
                  <Pipette className="w-2.5 h-2.5" />
                </button>
              </div>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setOpenDropdown((p) => (p === 'colorMode' ? null : 'colorMode'))}
                  aria-expanded={openDropdown === 'colorMode'}
                  title="Color mode & Value Lock"
                  className={`w-[42px] h-[17px] px-0.5 rounded-md border text-[7.5px] font-semibold uppercase tracking-wide inline-flex items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                    valueLock
                      ? 'bg-[#b45309]/35 border-[#fbbf24]/70 text-[#fde68a]'
                      : openDropdown === 'colorMode'
                      ? 'bg-[#4584f3] border-[#8ab4ff] text-white'
                      : 'bg-white/6 border-white/14 text-[#cfd3df]'
                  }`}
                >
                  {valueLock && <Lock className="w-2 h-2 shrink-0" />}
                  <span>{colorModeLabel}</span>
                  <ChevronDown className={`w-2 h-2 shrink-0 transition-transform ${openDropdown === 'colorMode' ? 'rotate-180' : ''}`} />
                </button>
                {onToggleGrayscalePreview && (
                  <button
                    type="button"
                    onClick={onToggleGrayscalePreview}
                    aria-pressed={grayscalePreview}
                    title={grayscalePreview ? 'B&W Value Check: On (tap to restore color)' : 'B&W Value Check (view artwork in grayscale)'}
                    aria-label="Toggle B&W grayscale value check"
                    className={`w-[24px] h-[17px] rounded-md border text-[7px] font-bold uppercase inline-flex items-center justify-center cursor-pointer transition-colors ${
                      grayscalePreview
                        ? 'bg-[#e8eaef] border-white text-[#121216] shadow-[0_0_8px_rgba(255,255,255,0.4)]'
                        : 'bg-white/6 border-white/14 text-[#cfd3df]'
                    }`}
                  >
                    B&amp;W
                  </button>
                )}
              </div>
            </div>

            {/* Mode-Switched Color Controls: HSB Sliders | Color Wheel | LAB Sliders */}
            {colorPanelMode === 'wheel' ? (
              <div className="flex-1 min-w-0 flex items-center justify-center gap-1.5 py-0.5">
                <InlineColorWheel
                  hsv={hsv}
                  size={!isFloating && row2SideBySide ? 74 : isLandscape ? 82 : 96}
                  onChangeHsv={(next) => commitHsv(next)}
                />
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="text-[9px] font-mono text-[#c9cdd9]">{activeHex.toUpperCase()}</span>
                  <span className={`text-[8.5px] font-mono tabular-nums ${valueLock ? 'text-[#fde68a]' : 'text-[#8e93a4]'}`}>
                    L* {Math.round(lab[0])}{valueLock ? ' Lock' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={toggleValueLock}
                    aria-pressed={valueLock}
                    className={`h-[19px] px-1.5 rounded-md border text-[8px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                      valueLock
                        ? 'bg-[#b45309]/35 border-[#fbbf24]/70 text-[#fde68a]'
                        : 'bg-white/6 border-white/12 text-[#b8bcc9]'
                    }`}
                  >
                    {valueLock ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                    <span>{valueLock ? 'Locked' : 'Lock L*'}</span>
                  </button>
                </div>
              </div>
            ) : colorPanelMode === 'lab' ? (
              <div className="flex-1 min-w-0 flex flex-col justify-center">
                <MiniGradientSlider
                  ariaLabel="CIE Lightness"
                  shortLabel="L*"
                  value={Math.round(lab[0])}
                  min={0}
                  max={100}
                  valueSuffix=""
                  background={labLBg}
                  trackHeight={5}
                  thumbSize={11}
                  onChange={(L) => commitLab([L, labRef.current[1], labRef.current[2]], true)}
                />
                <MiniGradientSlider
                  ariaLabel="CIE Green to Red"
                  shortLabel="a*"
                  value={Math.round(lab[1])}
                  min={-128}
                  max={127}
                  valueSuffix=""
                  signed
                  background={labABg}
                  trackHeight={5}
                  thumbSize={11}
                  onChange={(a) => commitLab([labRef.current[0], a, labRef.current[2]])}
                />
                <MiniGradientSlider
                  ariaLabel="CIE Blue to Yellow"
                  shortLabel="b*"
                  value={Math.round(lab[2])}
                  min={-128}
                  max={127}
                  valueSuffix=""
                  signed
                  background={labBBg}
                  trackHeight={5}
                  thumbSize={11}
                  onChange={(b) => commitLab([labRef.current[0], labRef.current[1], b])}
                />
              </div>
            ) : (
              <div className="flex-1 min-w-0 flex flex-col justify-center">
                <MiniGradientSlider
                  ariaLabel="Hue"
                  value={hsv[0]}
                  min={0}
                  max={359}
                  valueSuffix="°"
                  background={hueBg}
                  trackHeight={5}
                  thumbSize={11}
                  onChange={(h) => commitHsv([h, hsvRef.current[1], hsvRef.current[2]])}
                />
                <MiniGradientSlider
                  ariaLabel="Saturation"
                  value={Math.round(hsv[1] * 100)}
                  min={0}
                  max={100}
                  background={satBg}
                  trackHeight={5}
                  thumbSize={11}
                  onChange={(s) => commitHsv([hsvRef.current[0], s / 100, hsvRef.current[2]])}
                />
                <MiniGradientSlider
                  ariaLabel="Brightness"
                  value={Math.round(hsv[2] * 100)}
                  min={0}
                  max={100}
                  background={briBg}
                  trackHeight={5}
                  thumbSize={11}
                  onChange={(v) => commitHsv([hsvRef.current[0], hsvRef.current[1], v / 100], true)}
                />
              </div>
            )}

            <div className="flex flex-col gap-0.5 shrink-0">
              <button
                type="button"
                onClick={toggleColorPinTop}
                aria-pressed={colorPinnedTop}
                aria-label={colorPinnedTop ? 'Unpin Color Panel to float freely' : 'Pin Color Panel to top edge'}
                title={colorPinnedTop ? 'Pinned to top edge (tap to float freely)' : 'Pin to top edge above canvas'}
                className={`w-[20px] h-[22px] rounded-md inline-flex items-center justify-center cursor-pointer transition-colors ${
                  colorPinnedTop
                    ? 'bg-[#4584f3]/28 text-[#93c5fd] hover:bg-[#4584f3]/40'
                    : 'text-[#8e93a4] hover:text-white hover:bg-white/10'
                }`}
              >
                {colorPinnedTop ? <Pin className="w-2.5 h-2.5" /> : <PinOff className="w-2.5 h-2.5" />}
              </button>
              <button
                type="button"
                onClick={() => setColorCollapsed(true)}
                aria-label="Collapse Color Panel"
                title="Collapse Color Panel"
                className="w-[20px] h-[22px] rounded-md text-[#8e93a4] hover:text-white hover:bg-white/10 inline-flex items-center justify-center cursor-pointer"
              >
                <ChevronUp className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Bottom-right diagonal resize/scale grip (double-tap resets to 100%) */}
          <div
            onPointerDown={startColorPanelScale}
            onPointerMove={moveColorPanelScale}
            onPointerUp={endColorPanelScale}
            onPointerCancel={endColorPanelScale}
            onDoubleClick={() => resetColorOrCoupledScale('color')}
            title={`Scale Color Panel (${Math.round(effectiveScale * 100)}%${magneticEnabled ? ' — scales together when attached to Wet/Temp' : ''} · double-tap to reset)`}
            aria-label="Scale Color Panel"
            style={{ touchAction: 'none' }}
            className="absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-br-xl cursor-nwse-resize flex items-end justify-end p-0.5 text-[#8e93a4] hover:text-white"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M9 3L3 9M9 6.5L6.5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </div>

          {(colorScaling || groupScaling) && (
            <div className="pointer-events-none absolute top-1 right-1 px-1.5 py-0.5 rounded bg-[#141418]/95 border border-[#4584f3] text-[9.5px] font-mono tabular-nums text-white shadow-lg whitespace-nowrap">
              {groupScaling ? 'Group · ' : ''}{Math.round(effectiveScale * 100)}%
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderDynamicsPanelCard = (isFloating: boolean) => {
    const naturalW = dynamicsNaturalSize.w;
    const naturalH = dynamicsNaturalSize.h;
    const hasMeasure = naturalW > 0 && naturalH > 0;
    const basePanelWidth = !isFloating
      ? dynamicsRow2BaseW
      : isLandscape
      ? Math.min(284, Math.max(216, hudSize.w - 16))
      : Math.min(368, Math.max(216, hudSize.w - 16));
    const row2ColorNatW = colorNaturalSize.w || colorRow2BaseW;
    const row2DynNatW = naturalW || dynamicsRow2BaseW;
    const totalRow2W = Math.max(320, hudSize.w - 12 - PANEL_GAP);
    const desiredColorW = row2ColorNatW * clamp(colorScale, 0.45, COLOR_PANEL_MAX_SCALE);
    const desiredDynW = row2DynNatW * clamp(dynamicsScale, 0.45, DYNAMICS_PANEL_MAX_SCALE);
    const maxAvailW =
      !isFloating && row2SideBySide && desiredColorW + desiredDynW > totalRow2W
        ? Math.max(140, Math.floor((totalRow2W * desiredDynW) / Math.max(1, desiredColorW + desiredDynW)))
        : undefined;
    const { effective: effectiveDynScale } = computeSafePanelScale(
      dynamicsScale,
      naturalW,
      naturalH,
      hudSize.w,
      hudSize.h,
      !isFloating,
      maxAvailW,
      DYNAMICS_PANEL_MAX_SCALE
    );
    const scaledW = hasMeasure ? Math.round(naturalW * effectiveDynScale) : undefined;
    const scaledH = hasMeasure ? Math.round(naturalH * effectiveDynScale) : undefined;
    const rawPos = dynamicsPos ?? { x: 16, y: 156 };
    const pos = isFloating
      ? {
          x: clamp(rawPos.x, PANEL_MARGIN, Math.max(PANEL_MARGIN, hudSize.w - (scaledW ?? 0) - PANEL_MARGIN)),
          y: clamp(rawPos.y, PANEL_MARGIN, Math.max(PANEL_MARGIN, hudSize.h - (scaledH ?? 0) - PANEL_MARGIN)),
        }
      : rawPos;

    return (
      <div
        ref={dynamicsOuterRef}
        onPointerDown={(e) => e.stopPropagation()}
        style={
          isFloating
            ? {
                position: 'absolute',
                left: 0,
                top: 0,
                transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
                width: scaledW ? `${scaledW}px` : undefined,
                height: scaledH ? `${scaledH}px` : undefined,
                maxWidth: 'calc(100% - 12px)',
                maxHeight: 'calc(100% - 12px)',
                zIndex: 35,
              }
            : {
                position: 'relative',
                width: scaledW ? `${scaledW}px` : undefined,
                height: scaledH ? `${scaledH}px` : undefined,
                maxWidth: '100%',
              }
        }
        className={`pointer-events-auto select-none shrink-0 ${
          isFloating ? 'touch-none' : ''
        } ${dynamicsDragging ? 'opacity-95' : ''}`}
      >
        <div
          ref={dynamicsInnerRef}
          style={{
            transform: `scale(${effectiveDynScale})`,
            transformOrigin: 'top left',
            width: `${basePanelWidth}px`,
          }}
          className={`relative rounded-xl ${
            isFloating
              ? 'bg-[#191920]/94 shadow-[0_14px_34px_rgba(0,0,0,0.72)] ring-1 ring-white/15'
              : 'bg-[#191920]/90 shadow-[0_6px_18px_rgba(0,0,0,0.45)]'
          } backdrop-blur-md border ${
            dynamicsPinnedTop && !isFloating ? 'border-[#4584f3]/35' : 'border-white/12'
          } px-1.5 py-1`}
        >
          {magneticEnabled && renderPanelSeams(panelSeams.dynamics, anyPanelDragging || groupScaling)}
          <div className="flex flex-row items-center gap-1 w-full">
            {/* Drag Handle */}
            <div
              onPointerDown={startDynamicsPanelDrag}
              title={dynamicsPinnedTop ? 'Drag to unpin and move Wet/Temp Panel' : 'Drag to move Wet/Temp Panel'}
              aria-label="Drag Wet/Temp Panel"
              style={{ touchAction: 'none' }}
              className="shrink-0 w-[16px] h-[46px] rounded-lg bg-white/5 hover:bg-white/12 active:bg-[#4584f3]/35 border border-white/10 flex items-center justify-center text-[#8e93a4] hover:text-white cursor-grab active:cursor-grabbing transition-colors"
            >
              <Grip className="w-3 h-3" />
            </div>

            {/* 2×2 Sliders Grid: Wet/Dry · Temp · Bristle · Stroke */}
            <div className="flex-1 min-w-0 grid grid-cols-2 gap-x-2 gap-y-0.5">
              <MiniGradientSlider
                ariaLabel="Wet to Dry"
                shortLabel="Wet/Dry"
                value={settings.dry}
                min={0}
                max={100}
                background={wetDryBg}
                trackHeight={4}
                thumbSize={9.5}
                onChange={(v) => updateSetting('dry', v)}
              />
              <MiniGradientSlider
                ariaLabel="Warm to Cool Temperature"
                shortLabel="Temp"
                value={tempShift}
                min={-100}
                max={100}
                valueSuffix=""
                signed
                background={tempBg}
                trackHeight={4}
                thumbSize={9.5}
                onChange={commitTempShift}
              />
              <MiniGradientSlider
                ariaLabel="Bristle Color Jitter"
                shortLabel="Bristle"
                value={settings.oilBristleColorVar}
                min={0}
                max={100}
                background={bristleBg}
                trackHeight={4}
                thumbSize={9.5}
                onChange={(v) => updateSetting('oilBristleColorVar', v)}
              />
              <MiniGradientSlider
                ariaLabel="Stroke Color Jitter"
                shortLabel="Stroke"
                value={settings.oilStrokeColorVar}
                min={0}
                max={100}
                background={strokeBg}
                trackHeight={4}
                thumbSize={9.5}
                onChange={(v) => updateSetting('oilStrokeColorVar', v)}
              />
            </div>

            <div className="flex flex-col gap-0.5 shrink-0">
              <button
                type="button"
                onClick={toggleDynamicsPinTop}
                aria-pressed={dynamicsPinnedTop}
                aria-label={dynamicsPinnedTop ? 'Unpin Wet/Temp Panel to float freely' : 'Pin Wet/Temp Panel to top edge'}
                title={dynamicsPinnedTop ? 'Pinned to top edge (tap to float freely)' : 'Pin to top edge above canvas'}
                className={`w-[18px] h-[22px] rounded-md inline-flex items-center justify-center cursor-pointer transition-colors ${
                  dynamicsPinnedTop
                    ? 'bg-[#4584f3]/28 text-[#93c5fd] hover:bg-[#4584f3]/40'
                    : 'text-[#8e93a4] hover:text-white hover:bg-white/10'
                }`}
              >
                {dynamicsPinnedTop ? <Pin className="w-2.5 h-2.5" /> : <PinOff className="w-2.5 h-2.5" />}
              </button>
              <button
                type="button"
                onClick={() => setDynamicsCollapsed(true)}
                aria-label="Collapse Wet/Temp Panel"
                title="Collapse Wet/Temp Panel"
                className="w-[18px] h-[22px] rounded-md text-[#8e93a4] hover:text-white hover:bg-white/10 inline-flex items-center justify-center cursor-pointer"
              >
                <ChevronUp className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Bottom-right diagonal resize/scale grip (double-tap resets to 100%) */}
          <div
            onPointerDown={startDynamicsPanelScale}
            onPointerMove={moveDynamicsPanelScale}
            onPointerUp={endDynamicsPanelScale}
            onPointerCancel={endDynamicsPanelScale}
            onDoubleClick={() => resetColorOrCoupledScale('dynamics')}
            title={`Scale Wet/Temp Panel (${Math.round(effectiveDynScale * 100)}%${magneticEnabled ? ' — scales together when attached to Color' : ''} · double-tap to reset)`}
            aria-label="Scale Wet/Temp Panel"
            style={{ touchAction: 'none' }}
            className="absolute -bottom-0.5 -right-0.5 w-[16px] h-[16px] rounded-br-xl cursor-nwse-resize flex items-end justify-end p-0.5 text-[#8e93a4] hover:text-white"
          >
            <svg width="9" height="9" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M9 3L3 9M9 6.5L6.5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </div>

          {(dynamicsScaling || groupScaling) && (
            <div className="pointer-events-none absolute top-1 right-1 px-1.5 py-0.5 rounded bg-[#141418]/95 border border-[#4584f3] text-[9.5px] font-mono tabular-nums text-white shadow-lg whitespace-nowrap">
              {groupScaling ? 'Group · ' : ''}{Math.round(effectiveDynScale * 100)}%
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderToolsPanelCard = (isFloating: boolean) => {
    const isVert = toolsLayout === 'vertical';
    const naturalW = toolsNaturalSize.w;
    const naturalH = toolsNaturalSize.h;
    const hasMeasure = naturalW > 0 && naturalH > 0;
    const { effective: effectiveToolsScale } = computeSafePanelScale(
      toolsScale,
      naturalW,
      naturalH,
      hudSize.w,
      hudSize.h,
      !isFloating,
      undefined,
      TOOLS_PANEL_MAX_SCALE
    );
    const scaledW = hasMeasure ? Math.round(naturalW * effectiveToolsScale) : undefined;
    const scaledH = hasMeasure ? Math.round(naturalH * effectiveToolsScale) : undefined;
    const rawPos = toolsPos ?? { x: 16, y: 152 };
    const pos = isFloating
      ? {
          x: clamp(rawPos.x, PANEL_MARGIN, Math.max(PANEL_MARGIN, hudSize.w - (scaledW ?? 0) - PANEL_MARGIN)),
          y: clamp(rawPos.y, PANEL_MARGIN, Math.max(PANEL_MARGIN, hudSize.h - (scaledH ?? 0) - PANEL_MARGIN)),
        }
      : rawPos;
    const maxVertListH = Math.max(120, Math.floor((hudSize.h - 160) / effectiveToolsScale));

    return (
      <div
        ref={toolsOuterRef}
        onPointerDown={(e) => e.stopPropagation()}
        style={
          isFloating
            ? {
                position: 'absolute',
                left: 0,
                top: 0,
                transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
                width: scaledW ? `${scaledW}px` : undefined,
                height: scaledH ? `${scaledH}px` : undefined,
                maxWidth: 'calc(100% - 12px)',
                maxHeight: 'calc(100% - 12px)',
                zIndex: 34,
              }
            : {
                position: 'relative',
                width: scaledW ? `${scaledW}px` : undefined,
                height: scaledH ? `${scaledH}px` : undefined,
                maxWidth: '100%',
              }
        }
        className={`pointer-events-auto select-none shrink-0 ${isFloating ? 'touch-none' : ''} ${
          toolsDragging ? 'opacity-95' : ''
        }`}
      >
        <div
          ref={toolsInnerRef}
          style={{
            transform: `scale(${effectiveToolsScale})`,
            transformOrigin: 'top left',
            maxWidth: isVert
              ? undefined
              : `${Math.max(220, Math.floor((hudSize.w - 16) / effectiveToolsScale))}px`,
          }}
          className={`relative flex ${
            isVert
              ? 'flex-col items-center gap-0.5 p-0.5 pb-2.5 w-[52px]'
              : 'flex-row items-center gap-0.5 p-0.5 pr-1 w-max'
          } rounded-xl ${
            isFloating
              ? 'bg-[#16161b]/94 ring-1 ring-white/15 shadow-[0_14px_34px_rgba(0,0,0,0.72)]'
              : 'bg-[#16161b]/90 shadow-[0_6px_18px_rgba(0,0,0,0.45)]'
          } backdrop-blur-md border ${
            toolsPinnedTop && !isFloating ? 'border-[#4584f3]/35' : 'border-white/12'
          }`}
        >
          {magneticEnabled && renderPanelSeams(panelSeams.tools, anyPanelDragging)}
          {/* Drag Handle */}
          <div
            onPointerDown={startToolsPanelDrag}
            title={toolsPinnedTop ? 'Drag to unpin and move Tools Panel' : 'Drag to move Tools Panel'}
            aria-label="Drag Tools Panel"
            style={{ touchAction: 'none' }}
            className={`shrink-0 ${
              isVert ? 'w-[42px] h-[16px]' : 'w-[18px] h-[36px]'
            } rounded-lg bg-white/5 hover:bg-white/12 active:bg-[#4584f3]/35 border border-white/10 flex items-center justify-center text-[#8e93a4] hover:text-white cursor-grab active:cursor-grabbing transition-colors`}
          >
            <Grip className="w-3 h-3" />
          </div>

          <div
            style={isVert ? { maxHeight: `${maxVertListH}px` } : undefined}
            className={`flex ${
              isVert
                ? 'flex-col items-center gap-0.5 overflow-y-auto overflow-x-hidden studio-scroll min-h-0'
                : 'flex-row items-center gap-0.5 overflow-x-auto overflow-y-hidden studio-scroll min-w-0 pr-0.5'
            }`}
          >
            <button
              type="button"
              onClick={() => selectTool(nextToggleTarget)}
              title={`${displayToggleLabel} — tap to switch to ${nextToggleLabel}`}
              aria-label={`${displayToggleLabel} — tap to switch to ${nextToggleLabel}`}
              className={`relative h-[36px] ${
                isVert ? 'w-[44px]' : 'min-w-[44px]'
              } px-1 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
                settings.eraserMode && (currentlyShapeLike || currentlyBrushLike)
                  ? 'bg-[#d94848] text-white shadow-[0_1px_8px_rgba(217,72,72,0.5)]'
                  : tool === 'smudgeLasso'
                  ? 'bg-[#c9812e] text-white shadow-[0_1px_8px_rgba(201,129,46,0.5)]'
                  : currentlyShapeLike || currentlyBrushLike
                  ? 'bg-[#4584f3] text-white shadow-[0_1px_8px_rgba(69,132,243,0.5)]'
                  : 'bg-white/8 text-[#dce0ea] hover:text-white hover:bg-white/14'
              }`}
            >
              <span className="scale-[0.86] flex items-center justify-center leading-none">
                {displayToggleItem?.icon}
              </span>
              <span className="text-[7.5px] font-semibold leading-none tracking-tight whitespace-nowrap truncate max-w-full">
                {displayToggleLabel}
              </span>
            </button>

            <div className={`${isVert ? 'w-6 h-px my-0.5' : 'w-px h-6 mx-0.5'} bg-white/14 shrink-0`} aria-hidden="true" />

            <button
              type="button"
              onClick={() => setOpenDropdown((p) => (p === 'catPaint' ? null : 'catPaint'))}
              aria-expanded={openDropdown === 'catPaint'}
              className={`h-[36px] ${isVert ? 'w-[44px]' : ''} px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
                openDropdown === 'catPaint'
                  ? 'bg-[#4584f3] text-white'
                  : (PAINT_TOOL_IDS.includes(tool) || EXTRA_SHAPE_TOOL_IDS.includes(tool)) && !isSmudgeCatActive && !isProCatActive && !isFxCatActive && !settings.eraserMode
                  ? 'bg-[#4584f3]/22 text-[#cfe0ff]'
                  : 'text-[#c9cdd9] hover:text-white hover:bg-white/10'
              }`}
            >
              <Paintbrush className="w-3.5 h-3.5" />
              <span className="text-[7.5px] font-semibold leading-none whitespace-nowrap">
                {isVert ? 'Paint' : 'Paint Tools'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setOpenDropdown((p) => (p === 'catSmudge' ? null : 'catSmudge'))}
              aria-expanded={openDropdown === 'catSmudge'}
              className={`h-[36px] ${isVert ? 'w-[44px]' : ''} px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
                openDropdown === 'catSmudge'
                  ? 'bg-[#c9812e] text-white'
                  : isSmudgeCatActive
                  ? 'bg-[#c9812e]/28 text-[#fde68a]'
                  : 'text-[#c9cdd9] hover:text-white hover:bg-white/10'
              }`}
            >
              <Blend className="w-3.5 h-3.5" />
              <span className="text-[7.5px] font-semibold leading-none whitespace-nowrap">Smudge</span>
            </button>

            <button
              type="button"
              onClick={() => setOpenDropdown((p) => (p === 'catHelpers' ? null : 'catHelpers'))}
              aria-expanded={openDropdown === 'catHelpers'}
              className={`h-[36px] ${isVert ? 'w-[44px]' : ''} px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
                openDropdown === 'catHelpers'
                  ? 'bg-[#0284c7] text-white'
                  : isHelperCatActive
                  ? 'bg-[#0284c7]/28 text-[#bae6fd]'
                  : 'text-[#c9cdd9] hover:text-white hover:bg-white/10'
              }`}
            >
              <Move className="w-3.5 h-3.5" />
              <span className="text-[7.5px] font-semibold leading-none whitespace-nowrap">Helpers</span>
            </button>

            <button
              type="button"
              onClick={() => setOpenDropdown((p) => (p === 'catPro' ? null : 'catPro'))}
              aria-expanded={openDropdown === 'catPro'}
              className={`h-[36px] ${isVert ? 'w-[44px]' : ''} px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
                openDropdown === 'catPro'
                  ? 'bg-[#b85d3b] text-white'
                  : isProCatActive
                  ? 'bg-[#b85d3b]/28 text-[#fed7aa]'
                  : 'text-[#c9cdd9] hover:text-white hover:bg-white/10'
              }`}
            >
              <Feather className="w-3.5 h-3.5" />
              <span className="text-[7.5px] font-semibold leading-none whitespace-nowrap">Pro</span>
            </button>

            <button
              type="button"
              onClick={() => setOpenDropdown((p) => (p === 'catFx' ? null : 'catFx'))}
              aria-expanded={openDropdown === 'catFx'}
              className={`h-[36px] ${isVert ? 'w-[44px]' : ''} px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
                openDropdown === 'catFx'
                  ? 'bg-[#0d9488] text-white'
                  : isFxCatActive
                  ? 'bg-[#0d9488]/28 text-[#99f6e4]'
                  : 'text-[#c9cdd9] hover:text-white hover:bg-white/10'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="text-[7.5px] font-semibold leading-none whitespace-nowrap">FX</span>
            </button>

            <div className={`${isVert ? 'w-6 h-px my-0.5' : 'w-px h-6 mx-0.5'} bg-white/14 shrink-0`} aria-hidden="true" />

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
                if (next && tool === 'smudgeLasso') selectTool('lasso');
              }}
              aria-pressed={settings.eraserMode}
              title="Global Eraser Mode"
              className={`h-[36px] ${isVert ? 'w-[44px]' : 'min-w-[36px]'} px-1 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
                settings.eraserMode
                  ? 'bg-[#d94848] text-white shadow-[0_1px_8px_rgba(217,72,72,0.5)]'
                  : 'text-[#c9cdd9] hover:text-white hover:bg-white/10'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" />
              <span className="text-[7.5px] font-medium leading-none">Erase</span>
            </button>

            {animationMode && rigToolItems.length > 0 && (
              <>
                <div className={`${isVert ? 'w-6 h-px my-0.5' : 'w-px h-6 mx-0.5'} bg-[#38bdf8]/30 shrink-0`} aria-hidden="true" />
                {rigToolItems.map((rt) => {
                  const active = tool === rt.id;
                  return (
                    <button
                      key={rt.id}
                      type="button"
                      onClick={() => selectTool(rt.id)}
                      title={rt.label}
                      aria-pressed={active}
                      className={`h-[36px] ${isVert ? 'w-[44px]' : 'min-w-[38px]'} px-1 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
                        active
                          ? rt.group === 'bone'
                            ? 'bg-[#0284c7] text-white'
                            : 'bg-[#d97706] text-white'
                          : 'text-[#9bd5ff] hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <span className="scale-[0.86] flex items-center justify-center leading-none">
                        {rt.icon}
                      </span>
                      <span className="text-[7.5px] font-medium leading-none whitespace-nowrap">
                        {SHORT_LABELS[rt.id] ?? rt.label}
                      </span>
                    </button>
                  );
                })}
              </>
            )}
          </div>

          <div className={`${isVert ? 'w-6 h-px my-0.5' : 'w-px h-6 mx-0.5'} bg-white/18 shrink-0`} aria-hidden="true" />

          <button
            type="button"
            onClick={() => {
              if (openDropdown === 'toolSettings') {
                setOpenDropdown(null);
              } else {
                setStudioTab(defaultTabForTool(tool, settings, animationMode));
                setOpenDropdown('toolSettings');
              }
            }}
            aria-expanded={openDropdown === 'toolSettings'}
            aria-label="Current Tool Settings"
            title="Current Tool Settings"
            className={`h-[36px] ${isVert ? 'w-[44px] px-1' : 'px-2'} rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
              openDropdown === 'toolSettings'
                ? 'bg-[#4584f3] text-white'
                : 'bg-white/8 text-[#e5e8f2] hover:bg-white/14'
            }`}
          >
            <span className="flex items-center gap-1 leading-none">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: openDropdown === 'toolSettings' ? '#ffffff' : activeCtx.accent }}
              />
              <ChevronDown
                className={`w-3 h-3 transition-transform ${openDropdown === 'toolSettings' ? 'rotate-180' : ''}`}
              />
            </span>
            <span className={`text-[7.5px] font-semibold leading-none whitespace-nowrap truncate ${isVert ? 'max-w-[40px]' : 'max-w-[66px]'}`}>
              {activeCategoryLabel}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleToolsPinTop}
            aria-pressed={toolsPinnedTop}
            aria-label={toolsPinnedTop ? 'Unpin Tools Panel to float freely' : 'Pin Tools Panel to top edge'}
            title={toolsPinnedTop ? 'Pinned to top edge (tap to float freely)' : 'Pin to top edge above canvas'}
            className={`shrink-0 ${
              isVert ? 'w-[36px] h-[20px]' : 'w-[20px] h-[34px]'
            } rounded-md inline-flex items-center justify-center cursor-pointer transition-colors ${
              toolsPinnedTop
                ? 'bg-[#4584f3]/28 text-[#93c5fd] hover:bg-[#4584f3]/40'
                : 'text-[#8e93a4] hover:text-white hover:bg-white/10'
            }`}
          >
            {toolsPinnedTop ? <Pin className="w-2.5 h-2.5" /> : <PinOff className="w-2.5 h-2.5" />}
          </button>

          {/* Bottom-right scale grip: pull inward for Vertical, outward for Horizontal, double-tap to reset */}
          <div
            onPointerDown={startToolsPanelScale}
            onPointerMove={moveToolsPanelScale}
            onPointerUp={endToolsPanelScale}
            onPointerCancel={endToolsPanelScale}
            onDoubleClick={() => {
              setToolsScale(1);
              toolsLayoutRef.current = 'horizontal';
              setToolsLayout('horizontal');
            }}
            title={`Scale Tools Panel (${Math.round(effectiveToolsScale * 100)}% — drag inward for Vertical / outward for Horizontal · double-tap to reset)`}
            aria-label="Scale Tools Panel"
            style={{ touchAction: 'none' }}
            className="absolute -bottom-0.5 -right-0.5 w-[16px] h-[16px] rounded-br-xl cursor-nwse-resize flex items-end justify-end p-0.5 text-[#8e93a4] hover:text-white"
          >
            <svg width="9" height="9" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M9 3L3 9M9 6.5L6.5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </div>

          {toolsScaling && (
            <div className="pointer-events-none absolute top-1 right-1 px-1.5 py-0.5 rounded bg-[#141418]/95 border border-[#4584f3] text-[9.5px] font-mono tabular-nums text-white shadow-lg whitespace-nowrap z-30">
              {toolsFlipHint ? `${toolsFlipHint} · ` : ''}{Math.round(effectiveToolsScale * 100)}%
            </div>
          )}
        </div>
      </div>
    );
  };

  // Pure Zen Mode
  if (hudHidden) {
    return (
      <div
        ref={hudRootRef}
        style={{ top: safeTop, left: safeLeft }}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute z-40 flex items-center gap-1"
      >
        <button
          type="button"
          onClick={onToggleHudHidden}
          aria-label="Show Controls"
          className="h-[30px] px-2.5 rounded-full bg-[#16161b]/82 backdrop-blur-md border border-white/15 text-[#eceef2] text-[10.5px] font-semibold inline-flex items-center gap-1 shadow-lg cursor-pointer"
        >
          <Minimize2 className="w-3 h-3 text-[#8ab4ff]" />
          <span>Controls</span>
        </button>
        {hasSelection && !transformActive && (
          <button
            type="button"
            disabled={isRendering}
            onClick={onApplySelection}
            className="h-[30px] px-2.5 rounded-full bg-[#4584f3] text-white text-[10.5px] font-semibold shadow-lg cursor-pointer disabled:opacity-45"
          >
            {selectionLabel}
          </button>
        )}
      </div>
    );
  }

  return (
    <div ref={hudRootRef} className="pointer-events-none absolute inset-0 z-30">
      {/* TOP COMPACT STACK: Row 1–4 + unified non-overlapping dropdown slot */}
      <div
        style={{
          top: safeTop,
          left: safeLeft,
          right: safeRight,
          bottom: 'max(8px, env(safe-area-inset-bottom, 0px))',
        }}
        className="absolute pointer-events-none flex flex-col items-center gap-1"
      >
        <div
          ref={pinnedTopStackRef}
          className="relative z-40 w-full flex flex-col items-center gap-0.5 shrink-0"
        >
        {/* ROW 1: Slim Top Corner Micro-Clusters (Save bar left, Studio bar right) */}
        <div className="w-full flex items-start justify-between gap-1.5">
          {/* Left: Menu + Undo + Redo + Save */}
          <div
            ref={leftCornerBarRef}
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto relative shrink-0 flex items-center gap-0.5 p-0.5 rounded-xl bg-[#16161b]/84 backdrop-blur-md border border-white/12 shadow-[0_6px_18px_rgba(0,0,0,0.48)]"
          >
            <button
              type="button"
              onClick={() => setOpenDropdown((p) => (p === 'menu' ? null : 'menu'))}
              aria-expanded={openDropdown === 'menu'}
              aria-label="Studio Menu"
              className={`h-[28px] px-2 rounded-lg inline-flex items-center gap-0.5 text-[10.5px] font-semibold cursor-pointer transition-colors ${
                openDropdown === 'menu' ? 'bg-[#4584f3] text-white' : 'text-[#eceef2] hover:bg-white/10'
              }`}
            >
              <Menu className="w-3.5 h-3.5" />
              <ChevronDown className={`w-2.5 h-2.5 opacity-80 transition-transform ${openDropdown === 'menu' ? 'rotate-180' : ''}`} />
            </button>
            <div className="w-px h-3.5 bg-white/12" />
            <button
              type="button"
              onClick={onUndo}
              disabled={historyCounts.undo === 0}
              aria-label="Undo"
              className="w-[28px] h-[28px] rounded-lg inline-flex items-center justify-center text-[#dce0ea] hover:bg-white/10 disabled:opacity-30 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={historyCounts.redo === 0}
              aria-label="Redo"
              className="w-[28px] h-[28px] rounded-lg inline-flex items-center justify-center text-[#dce0ea] hover:bg-white/10 disabled:opacity-30 cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <div className="w-px h-3.5 bg-white/12" />
            <button
              type="button"
              onClick={onSaveToLibrary}
              disabled={savingState === 'saving'}
              title={
                savingState === 'saved'
                  ? 'Saved to Library (autosave on)'
                  : savingState === 'saving'
                  ? 'Saving to Library...'
                  : 'Save Project to Library (autosave on)'
              }
              aria-label="Save Project to Library"
              className={`w-[28px] h-[28px] rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors ${
                savingState === 'saved'
                  ? 'bg-[#15803d]/35 text-[#86efac]'
                  : savingState === 'saving'
                  ? 'bg-[#4584f3]/25 text-[#93c5fd] opacity-80'
                  : 'text-[#dce0ea] hover:bg-white/10'
              }`}
            >
              {savingState === 'saved' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Save className={`w-3.5 h-3.5 ${savingState === 'saving' ? 'animate-pulse' : ''}`} />
              )}
            </button>
          </div>

          {/* Center slot: collapsed restore chips only (Color & Wet/Temp never get stuck between Save & Studio) */}
          <div className="flex-1 min-w-0 flex items-center justify-center">
            {(colorCollapsed || dynamicsCollapsed) && (
              <div ref={collapseChipsRef} className="w-fit flex items-center justify-center gap-1">
                {colorCollapsed && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setColorCollapsed(false)}
                    className="pointer-events-auto shrink-0 h-[28px] px-2 rounded-xl bg-[#16161b]/84 backdrop-blur-md border border-white/12 inline-flex items-center gap-1.5 text-[10px] font-medium text-[#eceef2] shadow-md cursor-pointer"
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-white/45"
                      style={{ backgroundColor: rgbCss(fgColor) }}
                    />
                    <span>Color</span>
                    <ChevronDown className="w-3 h-3 opacity-80" />
                  </button>
                )}
                {dynamicsCollapsed && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setDynamicsCollapsed(false)}
                    className="pointer-events-auto shrink-0 h-[28px] px-2 rounded-xl bg-[#16161b]/84 backdrop-blur-md border border-white/12 inline-flex items-center gap-1 text-[10px] font-medium text-[#eceef2] shadow-md cursor-pointer"
                  >
                    <Droplets className="w-3 h-3 text-[#7dd3fc]" />
                    <span>Wet/Temp</span>
                    <ChevronDown className="w-3 h-3 opacity-80" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Right: Studio + Wet Lighting Bulb (icon-only) + Layers */}
          <div
            ref={rightCornerBarRef}
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto shrink-0 flex items-center gap-0.5 p-0.5 rounded-xl bg-[#16161b]/84 backdrop-blur-md border border-white/12 shadow-[0_6px_18px_rgba(0,0,0,0.48)]"
          >
            <button
              type="button"
              onClick={() => setOpenDropdown((p) => (p === 'studio' ? null : 'studio'))}
              aria-expanded={openDropdown === 'studio'}
              aria-label="Studio Settings"
              className={`h-[28px] px-2 rounded-lg inline-flex items-center gap-1 text-[10.5px] font-semibold cursor-pointer transition-colors ${
                openDropdown === 'studio' ? 'bg-[#4584f3] text-white' : 'text-[#eceef2] hover:bg-white/10'
              }`}
            >
              <Sliders className="w-3 h-3" />
              <span>Studio</span>
              <ChevronDown className={`w-2.5 h-2.5 opacity-80 transition-transform ${openDropdown === 'studio' ? 'rotate-180' : ''}`} />
            </button>
            <div className="w-px h-3.5 bg-white/12" />
            <button
              type="button"
              onClick={onToggleCanvasWet}
              aria-pressed={settings.canvasWetLook}
              aria-label="Canvas Wet Lighting"
              title="Canvas Wet Lighting"
              className={`w-[28px] h-[28px] rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors ${
                settings.canvasWetLook
                  ? 'bg-[#f59e0b]/28 text-[#fde047] shadow-[0_0_10px_rgba(250,204,21,0.35)]'
                  : 'text-[#d4d6de] hover:text-white hover:bg-white/10'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5" />
            </button>
            <div className="w-px h-3.5 bg-white/12" />
            <button
              type="button"
              onClick={onToggleLayersDock}
              aria-pressed={layersDockVisible}
              aria-label="Toggle Layers"
              className={`h-[28px] px-2 rounded-lg inline-flex items-center gap-1 text-[10.5px] font-semibold cursor-pointer transition-colors ${
                layersDockVisible ? 'bg-[#e6b673]/25 text-[#ffd996]' : 'text-[#eceef2] hover:bg-white/10'
              }`}
            >
              <LayersIcon className="w-3.5 h-3.5" />
              <span className="font-mono tabular-nums text-[9.5px]">{layersCount}</span>
            </button>
          </div>
        </div>

        {/* ROW 2: FULL-WIDTH PINNED COLOR & WET/TEMP PANELS (below Save & Studio bars) */}
        {!transformActive && (
          ((!colorCollapsed && colorPinnedTop) || (!dynamicsCollapsed && dynamicsPinnedTop)) && (
            <div
              className={`w-full flex items-center justify-center gap-0.5 ${
                row2SideBySide ? 'flex-row items-start' : 'flex-col'
              }`}
            >
              {!colorCollapsed && colorPinnedTop && renderColorPanelCard(false)}
              {!dynamicsCollapsed && dynamicsPinnedTop && renderDynamicsPanelCard(false)}
            </div>
          )
        )}

        {/* ROW 3: ULTRA-COMPACT CATEGORIZED TOOL ICONS STRIP */}
        {!transformActive && toolsPinnedTop && renderToolsPanelCard(false)}

        {/* ROW 4: Active Selection Confirm Bar */}
        {hasSelection && !transformActive && (
          <div
            ref={selectionBarRef}
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto flex items-center gap-1 p-1 rounded-xl bg-[#16161b]/92 backdrop-blur-md border border-white/15 shadow-[0_8px_24px_rgba(0,0,0,0.65)] max-w-full overflow-x-auto studio-scroll"
          >
            <button
              type="button"
              disabled={isRendering}
              onClick={onApplySelection}
              className={`h-[28px] px-3 rounded-lg text-[10.5px] font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${
                settings.eraserMode && !selectionIsSmudge
                  ? 'bg-[#d94848]'
                  : selectionIsSmudge || settings.smudgeMode || settings.oilSmudge
                  ? 'bg-[#c9812e]'
                  : settings.washMode && !settings.proMode
                  ? 'bg-[#0284c7]'
                  : 'bg-[#4584f3]'
              }`}
            >
              {selectionLabel}
            </button>
            {animationMode && (
              <button
                type="button"
                onClick={onConvertSelectionToLiquid}
                className="h-[28px] px-2 rounded-lg bg-[#0d9488] text-white text-[10.5px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
              >
                Liquid
              </button>
            )}
            <button
              type="button"
              onClick={onLiftSelectionToTransform}
              aria-label="Move selection"
              className="w-[28px] h-[28px] rounded-lg bg-white/8 text-[#e2e5ee] inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Move className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onCopySelection}
              aria-label="Copy selection"
              className="w-[28px] h-[28px] rounded-lg bg-white/8 text-[#e2e5ee] inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <ClipboardCopy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClearSelection}
              aria-label="Clear selection"
              className="w-[28px] h-[28px] rounded-lg bg-white/8 text-[#e2e5ee] inline-flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        </div>
        {/* UNIFIED DROPDOWN SLOT: Strictly below Rows 1–4, zero overlap with bars & phone system UI */}
        {openDropdown && (
          <div
            ref={openDropdownSlotRef}
            className={`pointer-events-none relative z-50 w-full flex-1 min-h-0 flex flex-col pt-0.5 ${
              openDropdown === 'menu'
                ? 'items-start'
                : openDropdown === 'studio'
                ? `items-end ${isLandscape && layersDockVisible ? 'pr-[64px]' : ''}`
                : 'items-center'
            }`}
          >
            {openDropdown === 'catPaint' && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="pointer-events-auto max-w-full p-1.5 rounded-2xl bg-[#16161b]/95 backdrop-blur-md border border-white/15 shadow-[0_14px_34px_rgba(0,0,0,0.78)] flex flex-wrap items-center justify-center gap-1"
              >
                {paintPrimaryTools.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      selectTool(item.id);
                      setOpenDropdown(null);
                    }}
                    className={`h-[40px] min-w-[52px] px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border transition-colors ${
                      tool === item.id
                        ? 'bg-[#4584f3] border-[#93c5fd]/70 text-white'
                        : 'bg-white/6 border-white/10 text-[#dce0ea] hover:bg-white/12'
                    }`}
                  >
                    <span className="scale-[0.9] flex items-center">{item.icon}</span>
                    <span className="text-[8.5px] font-semibold leading-none">{SHORT_LABELS[item.id] ?? item.label}</span>
                  </button>
                ))}
                <div className="w-px h-7 bg-white/14 mx-0.5" />
                {extraShapeTools.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      selectTool(item.id);
                      setOpenDropdown(null);
                    }}
                    className={`h-[40px] min-w-[46px] px-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border transition-colors ${
                      tool === item.id
                        ? 'bg-[#4584f3] border-[#93c5fd]/70 text-white'
                        : 'bg-white/6 border-white/10 text-[#dce0ea] hover:bg-white/12'
                    }`}
                  >
                    <span className="scale-[0.88] flex items-center">{item.icon}</span>
                    <span className="text-[8.5px] font-medium leading-none">{SHORT_LABELS[item.id] ?? item.label}</span>
                  </button>
                ))}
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
                    if (next && tool === 'smudgeLasso') selectTool('lasso');
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border transition-colors ${
                    settings.washMode
                      ? 'bg-[#0284c7] border-[#7dd3fc] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea] hover:bg-white/12'
                  }`}
                >
                  <Droplets className="w-3.5 h-3.5" />
                  <span className="text-[8px] font-semibold leading-none whitespace-nowrap">Wash Lasso</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateSetting('oilWetLook', !settings.oilWetLook);
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border transition-colors ${
                    settings.oilWetLook && !settings.canvasWetLook
                      ? 'bg-[#1f6feb] border-[#7ab8ff] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea] hover:bg-white/12'
                  }`}
                >
                  <Droplets className="w-3.5 h-3.5" />
                  <span className="text-[8px] font-semibold leading-none whitespace-nowrap">Oil Wet</span>
                </button>
              </div>
            )}

            {openDropdown === 'catSmudge' && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="pointer-events-auto max-w-full p-1.5 rounded-2xl bg-[#16161b]/95 backdrop-blur-md border border-[#e6b673]/30 shadow-[0_14px_34px_rgba(0,0,0,0.78)] flex flex-wrap items-center justify-center gap-1"
              >
                <button
                  type="button"
                  onClick={() => {
                    const anyOn =
                      !settings.eraserMode &&
                      (settings.smudgeMode || settings.oilSmudge || tool === 'smudgeLasso');
                    if (anyOn) {
                      setSettings((prev) => ({
                        ...prev,
                        smudgeMode: false,
                        wetSmudge: false,
                        oilSmudge: false,
                        oilMix: false,
                      }));
                      if (tool === 'smudgeLasso') selectTool(lastShapeToolRef.current || 'lasso');
                    } else {
                      setSettings((prev) => ({
                        ...prev,
                        smudgeMode: true,
                        wetSmudge: false,
                        oilSmudge: false,
                        oilMix: false,
                        eraserMode: false,
                        washMode: false,
                        pureNoise: false,
                        hatchingCharcoal: false,
                        mixerLasso: false,
                      }));
                    }
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-2.5 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    !settings.eraserMode && (settings.smudgeMode || settings.oilSmudge || tool === 'smudgeLasso')
                      ? 'bg-[#c9812e] border-[#fde68a] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Blend className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">
                    {!settings.eraserMode && (settings.smudgeMode || settings.oilSmudge || tool === 'smudgeLasso')
                      ? 'Turn Off'
                      : 'Smudge'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSettings((prev) => {
                      const turningOff = prev.smudgeMode && prev.wetSmudge && !prev.oilSmudge;
                      return turningOff
                        ? { ...prev, smudgeMode: false, wetSmudge: false, oilSmudge: false, oilMix: false }
                        : {
                            ...prev,
                            wetSmudge: true,
                            oilSmudge: false,
                            oilMix: false,
                            smudgeMode: true,
                            eraserMode: false,
                            washMode: false,
                            pureNoise: false,
                            hatchingCharcoal: false,
                            mixerLasso: false,
                          };
                    });
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-2.5 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    settings.smudgeMode && settings.wetSmudge && !settings.oilSmudge
                      ? 'bg-[#0f766e] border-[#2dd4bf] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Waves className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">Wet Smudge</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSettings((prev) => {
                      const turningOff = prev.oilSmudge && !prev.oilMix;
                      return turningOff
                        ? { ...prev, smudgeMode: false, wetSmudge: false, oilSmudge: false, oilMix: false }
                        : {
                            ...prev,
                            oilSmudge: true,
                            oilMix: false,
                            wetSmudge: false,
                            smudgeMode: true,
                            eraserMode: false,
                            washMode: false,
                            proMode: false,
                            pureNoise: false,
                            hatchingCharcoal: false,
                            mixerLasso: false,
                          };
                    });
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-2.5 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    settings.oilSmudge && !settings.oilMix
                      ? 'bg-[#b45309] border-[#fbbf24] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Paintbrush className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">Oil Smudge</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSettings((prev) => {
                      const turningOff = prev.oilSmudge && prev.oilMix;
                      return turningOff
                        ? { ...prev, smudgeMode: false, wetSmudge: false, oilSmudge: false, oilMix: false }
                        : {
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
                    });
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-2.5 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    settings.oilSmudge && settings.oilMix
                      ? 'bg-[#059669] border-[#6ee7b7] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Blend className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">Oil Mix</span>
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
                      selectTool('lasso');
                    }
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-2.5 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    settings.mixerLasso
                      ? 'bg-[#9333ea] border-[#e879f9] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">Mix Noise</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    selectTool(tool === 'smudgeLasso' ? 'lasso' : 'smudgeLasso');
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    tool === 'smudgeLasso'
                      ? 'bg-[#c9812e] border-[#fde68a] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Blend className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">Smudge Lasso</span>
                </button>
              </div>
            )}

            {openDropdown === 'catHelpers' && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="pointer-events-auto max-w-full p-1.5 rounded-2xl bg-[#16161b]/95 backdrop-blur-md border border-[#38bdf8]/30 shadow-[0_14px_34px_rgba(0,0,0,0.78)] flex flex-wrap items-center justify-center gap-1"
              >
                {helperTools.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      selectTool(item.id);
                      setOpenDropdown(null);
                    }}
                    className={`h-[40px] min-w-[50px] px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                      tool === item.id
                        ? item.id === 'puppetTool'
                          ? 'bg-[#0284c7] border-[#7dd3fc] text-white'
                          : 'bg-[#4584f3] border-[#93c5fd] text-white'
                        : 'bg-white/6 border-white/10 text-[#dce0ea]'
                    }`}
                  >
                    <span className="scale-[0.9] flex items-center">{item.icon}</span>
                    <span className="text-[8.5px] font-semibold leading-none">{SHORT_LABELS[item.id] ?? item.label}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    onToggleTransform();
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] min-w-[54px] px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    transformActive
                      ? 'bg-[#4584f3] border-[#93c5fd] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">Transform</span>
                </button>
              </div>
            )}

            {openDropdown === 'catPro' && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="pointer-events-auto max-w-full p-1.5 rounded-2xl bg-[#16161b]/95 backdrop-blur-md border border-[#f2b594]/35 shadow-[0_14px_34px_rgba(0,0,0,0.78)] flex items-center justify-center gap-1.5"
              >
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
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-3 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    settings.proBrush
                      ? 'bg-[#0284c7] border-[#7dd3fc] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">Pro Brush</span>
                </button>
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
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-3 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    settings.oilPro
                      ? 'bg-[#b45309] border-[#fbbf24] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Droplets className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">Oil Pro</span>
                </button>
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
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-3 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    settings.gouachePro
                      ? 'bg-[#b85d3b] border-[#f2b594] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Paintbrush className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">Gouache Pro</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !settings.proMode;
                    setSettings((prev) => ({
                      ...prev,
                      proMode: next,
                      proBrush: next ? false : prev.proBrush,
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
                      selectTool('lasso');
                    }
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-3 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    settings.proMode
                      ? 'bg-[#d97706] border-[#fbbf24] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Feather className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">Pro Mode</span>
                </button>
              </div>
            )}

            {openDropdown === 'catFx' && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="pointer-events-auto max-w-full p-1.5 rounded-2xl bg-[#16161b]/95 backdrop-blur-md border border-[#5eead4]/30 shadow-[0_14px_34px_rgba(0,0,0,0.78)] flex items-center justify-center gap-1.5"
              >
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
                      selectTool('lasso');
                    }
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-3 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    settings.pureNoise
                      ? 'bg-[#0d9488] border-[#5eead4] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Grip className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">Pure Noise</span>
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
                      selectTool('lasso');
                    }
                    setOpenDropdown(null);
                  }}
                  className={`h-[40px] px-3 rounded-xl flex flex-col items-center justify-center gap-0.5 cursor-pointer border ${
                    settings.hatchingCharcoal
                      ? 'bg-[#b45309] border-[#fcd34d] text-white'
                      : 'bg-white/6 border-white/10 text-[#dce0ea]'
                  }`}
                >
                  <Hash className="w-3.5 h-3.5" />
                  <span className="text-[8.5px] font-semibold leading-none">Hatch Charcoal</span>
                </button>
              </div>
            )}

            {openDropdown === 'menu' && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className={`pointer-events-auto ${
                  isLandscape ? 'ml-[46px]' : ''
                } w-[184px] max-w-full max-h-full overflow-y-auto studio-scroll p-1.5 rounded-2xl bg-[#16161b]/95 backdrop-blur-md border border-white/14 shadow-[0_14px_34px_rgba(0,0,0,0.75)] space-y-0.5`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSaveToLibrary();
                  }}
                  disabled={savingState === 'saving'}
                  className="w-full h-[34px] px-2.5 rounded-xl flex items-center justify-between text-[11px] font-semibold text-[#d9f99d] bg-[#15803d]/20 hover:bg-[#15803d]/32 cursor-pointer text-left"
                >
                  <span className="inline-flex items-center gap-2">
                    {savingState === 'saved' ? (
                      <Check className="w-3.5 h-3.5 text-[#86efac]" />
                    ) : (
                      <Save className={`w-3.5 h-3.5 text-[#86efac] ${savingState === 'saving' ? 'animate-pulse' : ''}`} />
                    )}
                    <span>{savingState === 'saving' ? 'Saving...' : savingState === 'saved' ? 'Saved' : 'Save to Library'}</span>
                  </span>
                  <span className="text-[8.5px] font-medium text-[#a7f3d0]/80">Auto</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown(null);
                    onOpenLibrary();
                  }}
                  className="w-full h-[34px] px-2.5 rounded-xl flex items-center gap-2 text-[11px] font-medium text-[#eceef2] hover:bg-white/10 cursor-pointer text-left"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[#e6b673]" />
                  <span>Sketchbook</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown(null);
                    onOpenNewCanvas();
                  }}
                  className="w-full h-[34px] px-2.5 rounded-xl flex items-center gap-2 text-[11px] font-medium text-[#eceef2] hover:bg-white/10 cursor-pointer text-left"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-[#b4b9c8]" />
                  <span>New</span>
                </button>
                {onOpenResizeCanvas && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenDropdown(null);
                      onOpenResizeCanvas();
                    }}
                    className={`w-full h-[34px] px-2.5 rounded-xl flex items-center justify-between gap-2 text-[11px] font-medium cursor-pointer text-left ${
                      liveResizeActive
                        ? 'bg-[#4584f3]/20 text-white'
                        : 'text-[#eceef2] hover:bg-white/10'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Maximize2 className={`w-3.5 h-3.5 ${liveResizeActive ? 'text-[#8ab4ff]' : 'text-[#b4b9c8]'}`} />
                      <span>Resize Canvas</span>
                    </span>
                    {liveResizeActive && <Check className="w-3.5 h-3.5 text-[#8ab4ff]" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown(null);
                    onClearCanvas();
                  }}
                  className="w-full h-[34px] px-2.5 rounded-xl flex items-center gap-2 text-[11px] font-medium text-[#fca5a5] hover:bg-[#d94848]/20 cursor-pointer text-left"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear Canvas</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown(null);
                    onExportPng();
                  }}
                  className="w-full h-[34px] px-2.5 rounded-xl flex items-center gap-2 text-[11px] font-semibold text-[#93c5fd] hover:bg-[#4584f3]/20 cursor-pointer text-left"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export</span>
                </button>
                <div className="my-1 h-px bg-white/10" />
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown(null);
                    onToggleAnimationMode();
                  }}
                  className="w-full h-[34px] px-2.5 rounded-xl flex items-center justify-between text-[11px] font-medium text-[#eceef2] hover:bg-white/10 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Film className={`w-3.5 h-3.5 ${animationMode ? 'text-[#60a5fa]' : 'text-[#b4b9c8]'}`} />
                    <span>{animationMode ? 'Paint' : 'Animate'}</span>
                  </span>
                  {animationMode && <span className="text-[9px] font-semibold text-[#60a5fa]">On</span>}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown(null);
                    onToggleMixTray();
                  }}
                  className="w-full h-[34px] px-2.5 rounded-xl flex items-center justify-between text-[11px] font-medium text-[#eceef2] hover:bg-white/10 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Paintbrush className="w-3.5 h-3.5 text-[#b4b9c8]" />
                    <span>Mix Tray</span>
                  </span>
                  {mixTrayVisible && <span className="text-[9px] font-semibold text-[#e6b673]">On</span>}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown(null);
                    onToggleTransform();
                  }}
                  className="w-full h-[34px] px-2.5 rounded-xl flex items-center gap-2 text-[11px] font-medium text-[#eceef2] hover:bg-white/10 cursor-pointer text-left"
                >
                  <Crop className="w-3.5 h-3.5 text-[#b4b9c8]" />
                  <span>Transform</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown(null);
                    onFitToScreen();
                  }}
                  className="w-full h-[34px] px-2.5 rounded-xl flex items-center justify-between text-[11px] font-medium text-[#eceef2] hover:bg-white/10 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Maximize2 className="w-3.5 h-3.5 text-[#b4b9c8]" />
                    <span>Fit</span>
                  </span>
                  <span className="text-[10px] font-mono tabular-nums text-[#8d92a2]">{zoomPct}%</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown(null);
                    onToggleHudHidden();
                  }}
                  className="w-full h-[34px] px-2.5 rounded-xl flex items-center gap-2 text-[11px] font-medium text-[#eceef2] hover:bg-white/10 cursor-pointer text-left"
                >
                  <EyeOff className="w-3.5 h-3.5 text-[#b4b9c8]" />
                  <span>Hide UI</span>
                </button>
                <div className="my-1 h-px bg-white/10" />
                <div className="px-2.5 pt-0.5 pb-1 text-[9px] font-semibold uppercase tracking-wider text-[#8e93a4]">
                  UI Settings
                </div>
                <button
                  type="button"
                  onClick={() => setMagneticEnabled((prev) => !prev)}
                  aria-pressed={magneticEnabled}
                  className={`w-full h-[34px] px-2.5 rounded-xl flex items-center justify-between text-[11px] font-medium cursor-pointer transition-colors ${
                    magneticEnabled
                      ? 'bg-[#4584f3]/20 text-[#dbeafe] hover:bg-[#4584f3]/30'
                      : 'text-[#eceef2] hover:bg-white/10'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Magnet className={`w-3.5 h-3.5 ${magneticEnabled ? 'text-[#60a5fa]' : 'text-[#8e93a4]'}`} />
                    <span>Magnetic Panels</span>
                  </span>
                  <span
                    className={`text-[9.5px] font-semibold ${
                      magneticEnabled ? 'text-[#93c5fd]' : 'text-[#8e93a4]'
                    }`}
                  >
                    {magneticEnabled ? 'On' : 'Off'}
                  </span>
                </button>
                <div className="my-1 h-px bg-white/10" />
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown(null);
                    onOpenShortcuts();
                  }}
                  className="w-full h-[32px] px-2.5 rounded-xl flex items-center gap-2 text-[10.5px] font-medium text-[#b8bcc9] hover:bg-white/10 cursor-pointer text-left"
                >
                  <Keyboard className="w-3.5 h-3.5" />
                  <span>Keys</span>
                </button>
                {showInstallBtn && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenDropdown(null);
                      onInstallApp();
                    }}
                    className="w-full h-[32px] px-2.5 rounded-xl flex items-center gap-2 text-[10.5px] font-semibold text-[#cfe0ff] bg-[#263859]/75 cursor-pointer text-left"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Install</span>
                  </button>
                )}
                {!showInstallBtn && showIosGuideBtn && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenDropdown(null);
                      onOpenIosGuide();
                    }}
                    className="w-full h-[32px] px-2.5 rounded-xl flex items-center gap-2 text-[10.5px] font-medium text-[#cfe0ff] hover:bg-white/10 cursor-pointer text-left"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Home</span>
                  </button>
                )}
              </div>
            )}

            {openDropdown === 'colorExtra' && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="pointer-events-auto w-[min(264px,100%)] max-h-full overflow-y-auto studio-scroll p-2 rounded-2xl bg-[#16161b]/95 backdrop-blur-md border border-white/14 shadow-[0_14px_34px_rgba(0,0,0,0.75)] space-y-2"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-5 h-5 rounded border border-white/30"
                      style={{ backgroundColor: rgbCss(fgColor) }}
                    />
                    <input
                      type="text"
                      value={hexDraft}
                      aria-label="Hex Color"
                      onChange={(e) => {
                        const val = e.target.value;
                        setHexDraft(val);
                        const parsed = parseHexToRgb(val);
                        if (parsed) {
                          commitRgb(parsed);
                        }
                      }}
                      className="w-[66px] h-[26px] px-1.5 rounded bg-white/8 border border-white/12 text-[10.5px] font-mono text-white outline-none focus:border-[#4584f3]"
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={onToggleDirtyMode}
                      aria-pressed={dirtyMode}
                      className={`h-[26px] px-1.5 rounded-lg border text-[9.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        dirtyMode
                          ? 'bg-[#b45309]/30 border-[#fbbf24]/70 text-[#fde68a]'
                          : 'bg-white/6 border-white/10 text-[#c8ccd8]'
                      }`}
                    >
                      <Sparkles className="w-2.5 h-2.5" />
                      <span>Dirty</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSetting('touchColorPick', !settings.touchColorPick)}
                      aria-pressed={settings.touchColorPick}
                      className={`h-[26px] px-1.5 rounded-lg border text-[9.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        settings.touchColorPick
                          ? 'bg-[#4584f3]/30 border-[#8ab4ff]/70 text-[#dbeafe]'
                          : 'bg-white/6 border-white/10 text-[#c8ccd8]'
                      }`}
                    >
                      <Pipette className="w-2.5 h-2.5" />
                      <span>Touch</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenDropdown(null)}
                      aria-label="Close"
                      className="w-[24px] h-[24px] rounded-md text-[#9ea3b2] hover:text-white inline-flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {dirtyMode && dirtyColors && dirtyColors.length >= 6 && (
                  <div className="flex items-center gap-1">
                    {Array.from({ length: Math.min(8, Math.floor(dirtyColors.length / 3)) }).map((_, i) => (
                      <span
                        key={i}
                        className="w-4 h-4 rounded-sm border border-white/25"
                        style={{
                          backgroundColor: rgbCss([
                            dirtyColors[i * 3],
                            dirtyColors[i * 3 + 1],
                            dirtyColors[i * 3 + 2],
                          ]),
                        }}
                      />
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-6 gap-1">
                  {QUICK_SWATCHES.map((sw, idx) => (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`Swatch ${idx + 1}`}
                      onClick={() => {
                        commitRgb(sw);
                      }}
                      className="h-[22px] rounded-md border border-white/20 cursor-pointer active:scale-95 transition-transform"
                      style={{ backgroundColor: rgbToHex(sw) }}
                    />
                  ))}
                </div>
              </div>
            )}

            {openDropdown === 'colorMode' && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="pointer-events-auto w-[176px] p-1.5 rounded-2xl bg-[#16161b]/96 backdrop-blur-md border border-white/15 shadow-[0_14px_34px_rgba(0,0,0,0.82)] space-y-0.5"
              >
                {(
                  [
                    { id: 'hsb', label: 'HSB Sliders' },
                    { id: 'wheel', label: 'Color Wheel' },
                    { id: 'lab', label: 'LAB Sliders' },
                  ] as const
                ).map((opt) => {
                  const active = colorPanelMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => selectColorPanelMode(opt.id)}
                      className={`w-full h-[30px] px-2.5 rounded-xl text-[11px] font-medium flex items-center justify-between cursor-pointer transition-colors ${
                        active ? 'bg-[#4584f3] text-white' : 'text-[#dce0ea] hover:bg-white/10'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <Check className="w-3.5 h-3.5" />}
                    </button>
                  );
                })}
                <div className="my-1 h-px bg-white/10" />
                <button
                  type="button"
                  onClick={toggleValueLock}
                  aria-pressed={valueLock}
                  className={`w-full h-[30px] px-2.5 rounded-xl text-[11px] font-semibold flex items-center justify-between cursor-pointer border transition-colors ${
                    valueLock
                      ? 'bg-[#b45309]/35 border-[#fbbf24]/65 text-[#fde68a]'
                      : 'border-transparent text-[#dce0ea] hover:bg-white/10'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {valueLock ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5 opacity-80" />}
                    <span>Value Lock</span>
                  </span>
                  <span className="text-[9.5px] font-mono tabular-nums">
                    {valueLock ? `L${Math.round(lockedL)}` : 'Off'}
                  </span>
                </button>
                {onToggleGrayscalePreview && (
                  <button
                    type="button"
                    onClick={onToggleGrayscalePreview}
                    aria-pressed={grayscalePreview}
                    className={`w-full h-[30px] px-2.5 rounded-xl text-[11px] font-semibold flex items-center justify-between cursor-pointer border transition-colors ${
                      grayscalePreview
                        ? 'bg-[#e8eaef] border-white text-[#121216]'
                        : 'border-transparent text-[#dce0ea] hover:bg-white/10'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Contrast className="w-3.5 h-3.5" />
                      <span>B&amp;W Value Check</span>
                    </span>
                    <span className="text-[9.5px] font-mono">{grayscalePreview ? 'On' : 'Off'}</span>
                  </button>
                )}
              </div>
            )}

            {(openDropdown === 'toolSettings' || openDropdown === 'studio') && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className={`pointer-events-auto ${
                  openDropdown === 'toolSettings'
                    ? isLandscape
                      ? 'w-[min(344px,calc(100%-116px))]'
                      : 'w-[min(344px,100%)]'
                    : isLandscape
                    ? 'w-[min(336px,calc(100%-48px))]'
                    : 'w-[min(336px,100%)]'
                } max-h-full flex flex-col rounded-2xl bg-[#16161b]/95 backdrop-blur-md border border-white/15 shadow-[0_18px_44px_rgba(0,0,0,0.8)] overflow-hidden`}
              >
                <div className="px-2 pt-1.5 pb-1.5 border-b border-white/10 flex items-center justify-between gap-1 shrink-0">
                  <div className="flex items-center gap-0.5 overflow-x-auto studio-scroll min-w-0">
                    {sideTabs.map((tab) => {
                      const active = studioTab === tab.id;
                      const tabText = tab.id === 'brush' ? 'Tool' : tab.label;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setStudioTab(tab.id)}
                          className={`h-[26px] px-2 rounded-md text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#4584f3] text-white'
                              : 'text-[#9ea3b2] hover:text-white hover:bg-white/8'
                          }`}
                        >
                          {tabText}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {openDropdown === 'toolSettings' && tapeStripsCount > 0 && (
                      <button
                        type="button"
                        onClick={onToggleTape}
                        className={`h-[24px] px-1.5 rounded-md text-[9.5px] font-semibold border cursor-pointer mr-0.5 ${
                          tapeEnabled
                            ? 'bg-[#1d4ed8] border-[#60a5fa]/85 text-white'
                            : 'bg-white/6 border-white/10 text-[#93c5fd]'
                        }`}
                      >
                        {tapeEnabled ? 'Tape' : 'Peeled'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onResetSettings}
                      title="Reset"
                      aria-label="Reset"
                      className="w-[24px] h-[24px] rounded-md text-[#9ea3b2] hover:text-white hover:bg-white/10 inline-flex items-center justify-center cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenDropdown(null)}
                      aria-label="Close"
                      className="w-[24px] h-[24px] rounded-md text-[#9ea3b2] hover:text-white hover:bg-white/10 inline-flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <StylusScrollArea
                  contentClassName="p-2 space-y-2"
                  railAriaLabel="Scroll tool settings"
                >
                  {studioTab === 'brush' && lastAutoDeg !== null && (
                    <div className="text-[9.5px] font-mono tabular-nums text-[#8f94a3]">
                      Auto angle: {lastAutoDeg}°
                    </div>
                  )}
                  {renderTabBody(studioTab)}
                </StylusScrollArea>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Subtle rendering badge */}
      {isRendering && !hasSelection && (
        <div
          style={{ bottom: 'max(14px, env(safe-area-inset-bottom, 0px))' }}
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-[#16161b]/84 border border-white/12 text-[10px] font-medium text-[#93c5fd] shadow-lg"
        >
          {settings.eraserMode ? 'Erasing...' : 'Painting...'}
        </div>
      )}

      {/* Floating Color Panel */}
      {!transformActive && !colorCollapsed && !colorPinnedTop && renderColorPanelCard(true)}

      {/* Floating Wet/Temp Dynamics Panel */}
      {!transformActive && !dynamicsCollapsed && !dynamicsPinnedTop && renderDynamicsPanelCard(true)}

      {/* Floating Tools Panel (morphs Horizontal <-> Vertical when scaled inward/outward) */}
      {!transformActive && !toolsPinnedTop && renderToolsPanelCard(true)}
    </div>
  );
};
