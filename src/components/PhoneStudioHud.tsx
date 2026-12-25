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
  Maximize2,
  Menu,
  Minimize2,
  Move,
  Paintbrush,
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
}) => {
  const hudRootRef = useRef<HTMLDivElement>(null);
  const lastShapeToolRef = useRef<ToolId>('lasso');
  const lastBrushToolRef = useRef<ToolId>('brushTool');
  const [openDropdown, setOpenDropdown] = useState<OpenDropdown>(null);
  const [studioTab, setStudioTab] = useState<StudioTabId>(() =>
    defaultTabForTool(tool, settings, animationMode)
  );
  const [colorCollapsed, setColorCollapsed] = useState(false);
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
        {/* ROW 1: Slim Top Corner Micro-Clusters */}
        <div className="w-full flex items-center justify-between gap-1.5">
          {/* Left: Menu + Undo + Redo */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto relative flex items-center gap-0.5 p-0.5 rounded-xl bg-[#16161b]/84 backdrop-blur-md border border-white/12 shadow-[0_6px_18px_rgba(0,0,0,0.48)]"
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

          {/* Center mini swatch chip when Color Panel is collapsed */}
          {colorCollapsed && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setColorCollapsed(false)}
              className="pointer-events-auto h-[30px] px-2 rounded-xl bg-[#16161b]/84 backdrop-blur-md border border-white/12 inline-flex items-center gap-1.5 text-[10px] font-medium text-[#eceef2] shadow-md cursor-pointer"
            >
              <span
                className="w-3.5 h-3.5 rounded-full border border-white/45"
                style={{ backgroundColor: rgbCss(fgColor) }}
              />
              <span>Color</span>
              <ChevronDown className="w-3 h-3 opacity-80" />
            </button>
          )}

          {/* Right: Studio + Wet Lighting Bulb (icon-only) + Layers */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto flex items-center gap-0.5 p-0.5 rounded-xl bg-[#16161b]/84 backdrop-blur-md border border-white/12 shadow-[0_6px_18px_rgba(0,0,0,0.48)]"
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

        {/* ROW 2: COMPACT COLOR PANEL (H/S/B + ALWAYS-VISIBLE Wet/Dry, Warm/Cool, Bristle, Stroke) */}
        {!transformActive && !colorCollapsed && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className={`pointer-events-auto relative ${
              isLandscape ? 'w-[min(560px,calc(100%-8px))]' : 'w-[min(368px,100%)]'
            } rounded-xl bg-[#191920]/88 backdrop-blur-md border border-white/12 shadow-[0_8px_22px_rgba(0,0,0,0.52)] px-1.5 py-1`}
          >
            <div className={`flex ${isLandscape ? 'flex-row items-center gap-2' : 'flex-col gap-1'}`}>
              {/* H / S / B Section + Swatch/Pick/Collapse */}
              <div className={`flex items-center gap-1.5 ${isLandscape ? 'flex-1 min-w-0' : 'w-full'}`}>
                {/* Swatch + Eyedropper + Mode Dropdown trigger stacked compactly */}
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
                  <div className="flex-1 min-w-0 flex items-center justify-center gap-2 py-0.5">
                    <InlineColorWheel
                      hsv={hsv}
                      size={isLandscape ? 88 : 104}
                      onChangeHsv={(next) => commitHsv(next)}
                    />
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="text-[9.5px] font-mono text-[#c9cdd9]">{activeHex.toUpperCase()}</span>
                      <span className={`text-[9px] font-mono tabular-nums ${valueLock ? 'text-[#fde68a]' : 'text-[#8e93a4]'}`}>
                        L* {Math.round(lab[0])}{valueLock ? ' Lock' : ''}
                      </span>
                      <button
                        type="button"
                        onClick={toggleValueLock}
                        aria-pressed={valueLock}
                        className={`h-[20px] px-1.5 rounded-md border text-[8.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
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

                {!isLandscape && (
                  <button
                    type="button"
                    onClick={() => setColorCollapsed(true)}
                    aria-label="Collapse Color Panel"
                    title="Collapse Color Panel"
                    className="w-[18px] h-[38px] rounded-md text-[#8e93a4] hover:text-white hover:bg-white/10 inline-flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <ChevronUp className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* ALWAYS-VISIBLE: Wet/Dry · Warm/Cool · Bristle Jitter · Stroke Jitter */}
              <div
                className={`grid grid-cols-2 gap-x-2 gap-y-0 ${
                  isLandscape
                    ? 'w-[244px] shrink-0 pl-2 border-l border-white/10'
                    : 'w-full pt-0.5 border-t border-white/10'
                }`}
              >
                <MiniGradientSlider
                  ariaLabel="Wet to Dry"
                  shortLabel="Wet/Dry"
                  value={settings.dry}
                  min={0}
                  max={100}
                  background={wetDryBg}
                  trackHeight={3.5}
                  thumbSize={9}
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
                  trackHeight={3.5}
                  thumbSize={9}
                  onChange={commitTempShift}
                />
                <MiniGradientSlider
                  ariaLabel="Bristle Color Jitter"
                  shortLabel="Bristle"
                  value={settings.oilBristleColorVar}
                  min={0}
                  max={100}
                  background={bristleBg}
                  trackHeight={3.5}
                  thumbSize={9}
                  onChange={(v) => updateSetting('oilBristleColorVar', v)}
                />
                <MiniGradientSlider
                  ariaLabel="Stroke Color Jitter"
                  shortLabel="Stroke"
                  value={settings.oilStrokeColorVar}
                  min={0}
                  max={100}
                  background={strokeBg}
                  trackHeight={3.5}
                  thumbSize={9}
                  onChange={(v) => updateSetting('oilStrokeColorVar', v)}
                />
              </div>

              {isLandscape && (
                <button
                  type="button"
                  onClick={() => setColorCollapsed(true)}
                  aria-label="Collapse Color Panel"
                  title="Collapse Color Panel"
                  className="w-[18px] h-[34px] rounded-md text-[#8e93a4] hover:text-white hover:bg-white/10 inline-flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <ChevronUp className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* ROW 3: ULTRA-COMPACT CATEGORIZED TOOL ICONS STRIP + ACTIVE TOOL SETTINGS DROPDOWN */}
        {!transformActive && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className={`pointer-events-auto relative ${
              isLandscape ? 'max-w-[calc(100%-8px)]' : 'max-w-full'
            } flex items-center gap-0.5 p-0.5 rounded-xl bg-[#16161b]/88 backdrop-blur-md border border-white/12 shadow-[0_8px_22px_rgba(0,0,0,0.52)]`}
          >
            {/* Horizontally scrollable single smart Lasso/Brush toggle + 5 categories */}
            <div className="flex items-center gap-0.5 overflow-x-auto overflow-y-hidden studio-scroll min-w-0 pr-0.5">
              <button
                type="button"
                onClick={() => selectTool(nextToggleTarget)}
                title={`${displayToggleLabel} — tap to switch to ${nextToggleLabel}`}
                aria-label={`${displayToggleLabel} — tap to switch to ${nextToggleLabel}`}
                className={`relative h-[36px] min-w-[44px] px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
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
                <span className="text-[7.5px] font-semibold leading-none tracking-tight whitespace-nowrap">
                  {displayToggleLabel}
                </span>
              </button>

              <div className="w-px h-6 bg-white/14 mx-0.5 shrink-0" aria-hidden="true" />

              {/* Paint Tools Category */}
              <button
                type="button"
                onClick={() => setOpenDropdown((p) => (p === 'catPaint' ? null : 'catPaint'))}
                aria-expanded={openDropdown === 'catPaint'}
                className={`h-[36px] px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
                  openDropdown === 'catPaint'
                    ? 'bg-[#4584f3] text-white'
                    : (PAINT_TOOL_IDS.includes(tool) || EXTRA_SHAPE_TOOL_IDS.includes(tool)) && !isSmudgeCatActive && !isProCatActive && !isFxCatActive && !settings.eraserMode
                    ? 'bg-[#4584f3]/22 text-[#cfe0ff]'
                    : 'text-[#c9cdd9] hover:text-white hover:bg-white/10'
                }`}
              >
                <Paintbrush className="w-3.5 h-3.5" />
                <span className="text-[7.5px] font-semibold leading-none whitespace-nowrap">Paint Tools</span>
              </button>

              {/* Smudge Category (Wet Smudge, Oil Smudge, Oil Mix, Mix Noise) */}
              <button
                type="button"
                onClick={() => setOpenDropdown((p) => (p === 'catSmudge' ? null : 'catSmudge'))}
                aria-expanded={openDropdown === 'catSmudge'}
                className={`h-[36px] px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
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

              {/* Helpers Category (Pen, Tape, Puppet, Pick, Transform) */}
              <button
                type="button"
                onClick={() => setOpenDropdown((p) => (p === 'catHelpers' ? null : 'catHelpers'))}
                aria-expanded={openDropdown === 'catHelpers'}
                className={`h-[36px] px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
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

              {/* Pro Category (Gouache Pro, Pro Mode) */}
              <button
                type="button"
                onClick={() => setOpenDropdown((p) => (p === 'catPro' ? null : 'catPro'))}
                aria-expanded={openDropdown === 'catPro'}
                className={`h-[36px] px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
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

              {/* FX Category (Pure Noise, Hatch Charcoal) */}
              <button
                type="button"
                onClick={() => setOpenDropdown((p) => (p === 'catFx' ? null : 'catFx'))}
                aria-expanded={openDropdown === 'catFx'}
                className={`h-[36px] px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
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

              <div className="w-px h-6 bg-white/14 mx-0.5 shrink-0" aria-hidden="true" />

              {/* Quick Global Eraser Toggle */}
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
                className={`h-[36px] min-w-[36px] px-1 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
                  settings.eraserMode
                    ? 'bg-[#d94848] text-white shadow-[0_1px_8px_rgba(217,72,72,0.5)]'
                    : 'text-[#c9cdd9] hover:text-white hover:bg-white/10'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
                <span className="text-[7.5px] font-medium leading-none">Erase</span>
              </button>

              {/* Animation Rig Tools when in Animation Mode */}
              {animationMode && rigToolItems.length > 0 && (
                <>
                  <div className="w-px h-6 bg-[#38bdf8]/30 mx-0.5 shrink-0" aria-hidden="true" />
                  {rigToolItems.map((rt) => {
                    const active = tool === rt.id;
                    return (
                      <button
                        key={rt.id}
                        type="button"
                        onClick={() => selectTool(rt.id)}
                        title={rt.label}
                        aria-pressed={active}
                        className={`h-[36px] min-w-[38px] px-1 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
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

            {/* Pinned Right: Active Tool Settings Dropdown Button */}
            <div className="w-px h-6 bg-white/18 mx-0.5 shrink-0" aria-hidden="true" />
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
              className={`h-[36px] px-2 rounded-lg flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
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
              <span className="text-[7.5px] font-semibold leading-none whitespace-nowrap max-w-[66px] truncate">
                {activeCategoryLabel}
              </span>
            </button>
          </div>
        )}

        {/* ROW 4: Active Selection Confirm Bar */}
        {hasSelection && !transformActive && (
          <div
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
        {/* UNIFIED DROPDOWN SLOT: Strictly below Rows 1–4, zero overlap with bars & phone system UI */}
        {openDropdown && (
          <div
            className={`pointer-events-none w-full flex-1 min-h-0 flex flex-col pt-0.5 ${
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
    </div>
  );
};
