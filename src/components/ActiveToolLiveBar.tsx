import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Droplets,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { clamp } from '../engine/gouacheEngine';
import { BrushSettings, ToolId } from '../types/studio';
import { MaskingTapeMode } from '../utils/maskingTape';

export type TuningPopoverId =
  | null
  | 'canvasWet'
  | 'fan'
  | 'smudge'
  | 'wash'
  | 'watercolor'
  | 'oil'
  | 'gouachePro'
  | 'oilPro'
  | 'proBrush'
  | 'lasso';

interface LiveSliderChipProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  accent?: string;
  onChange: (value: number) => void;
}

/**
 * Compact pointer-captured inline live-preview slider chip for the tool strip.
 * Zero scroll hunting, instant stylus/mouse/touch scrub with live numeric feedback.
 */
const LiveSliderChip: React.FC<LiveSliderChipProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  accent = '#4584f3',
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const safeVal = clamp(Number.isFinite(value) ? value : min, min, max);
  const ratio = max > min ? (safeVal - min) / (max - min) : 0;

  const updateFromX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const r = clamp((clientX - rect.left) / (rect.width || 1), 0, 1);
    const raw = min + r * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(clamp(snapped, min, max));
  };

  return (
    <div
      className={`h-[26px] px-2 rounded-md bg-[#202028] border flex items-center gap-1.5 shrink-0 select-none ${
        dragging ? 'border-white/35 bg-[#262630]' : 'border-[#2f303c]'
      }`}
    >
      <span className="text-[10px] font-medium text-[#b8bcc9] whitespace-nowrap leading-none">
        {label}
      </span>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={safeVal}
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
        onPointerCancel={() => {
          pointerIdRef.current = null;
          setDragging(false);
        }}
        onKeyDown={(e) => {
          const delta = e.shiftKey ? step * 5 : step;
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(clamp(safeVal + delta, min, max));
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(clamp(safeVal - delta, min, max));
          }
        }}
        className="w-[62px] h-full flex items-center cursor-ew-resize touch-none"
      >
        <div
          ref={trackRef}
          className="relative w-full h-[5px] rounded-full bg-[#323340] overflow-visible"
        >
          <div
            style={{ width: `${(ratio * 100).toFixed(1)}%`, backgroundColor: accent }}
            className="absolute inset-y-0 left-0 rounded-full"
          />
          <span
            style={{ left: `${(ratio * 100).toFixed(1)}%` }}
            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-[10px] h-[10px] rounded-full border border-black/60 shadow transition-transform ${
              dragging ? 'bg-white scale-115' : 'bg-[#eceef5]'
            }`}
          />
        </div>
      </div>
      <span className="text-[9.5px] font-mono tabular-nums text-[#e6e8f0] min-w-[28px] text-right leading-none">
        {safeVal}
        {suffix}
      </span>
    </div>
  );
};

interface ActiveToolLiveBarProps {
  tool: ToolId;
  settings: BrushSettings;
  updateSetting: <K extends keyof BrushSettings>(key: K, value: BrushSettings[K]) => void;
  wetPaper: boolean;
  onToggleWetPaper: () => void;
  activeTuningPopover: TuningPopoverId;
  onToggleTuningPopover: (id: Exclude<TuningPopoverId, null>) => void;
  tapeWidth: number;
  onChangeTapeWidth: (w: number) => void;
  tapeMode: MaskingTapeMode;
  onChangeTapeMode: (m: MaskingTapeMode) => void;
  tapeSubAction: 'draw' | 'peelOne';
  onChangeTapeSubAction: (a: 'draw' | 'peelOne') => void;
  tapeStripsCount: number;
  tapeEnabled: boolean;
  onToggleTapeEnabled: () => void;
  onClearTape: () => void;
  penAnchorCount: number;
  onStrokePenPath: () => void;
  onClearPenPath: () => void;
  puppetActive: boolean;
  puppetEnvelopeMode: boolean;
  onTogglePuppetEnvelope: () => void;
  puppetRefGhost: boolean;
  onTogglePuppetRefGhost: () => void;
  compact?: boolean;
}

export const ActiveToolLiveBar: React.FC<ActiveToolLiveBarProps> = ({
  tool,
  settings,
  updateSetting,
  wetPaper,
  onToggleWetPaper,
  activeTuningPopover,
  onToggleTuningPopover,
  tapeWidth,
  onChangeTapeWidth,
  tapeMode,
  onChangeTapeMode,
  tapeSubAction,
  onChangeTapeSubAction,
  tapeStripsCount,
  tapeEnabled,
  onToggleTapeEnabled,
  onClearTape,
  penAnchorCount,
  onStrokePenPath,
  onClearPenPath,
  puppetEnvelopeMode,
  onTogglePuppetEnvelope,
  puppetRefGhost,
  onTogglePuppetRefGhost,
  compact = false,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  const isSmudgeActive =
    !settings.eraserMode &&
    (tool === 'smudgeLasso' || settings.smudgeMode || settings.oilSmudge);
  const isShapeTool = tool === 'lasso' || tool === 'rectMarquee' || tool === 'ellipseMarquee';

  let label = 'Lasso';
  let accent = '#4584f3';
  let popoverId: Exclude<TuningPopoverId, null> | null = 'lasso';

  if (settings.eraserMode && (isShapeTool || tool === 'brushTool' || tool === 'oilBrush' || tool === 'fanBrush' || tool === 'washBrush' || tool === 'watercolorBrush' || tool === 'eraser')) {
    label = 'Eraser';
    accent = '#d94848';
    popoverId = null;
  } else if (tool === 'eraser') {
    label = 'Eraser';
    accent = '#d94848';
    popoverId = null;
  } else if (tool === 'tapeTool') {
    label = 'Tape';
    accent = '#2563eb';
    popoverId = null;
  } else if (tool === 'penTool') {
    label = 'Pen';
    accent = '#6366f1';
    popoverId = null;
  } else if (tool === 'puppetTool') {
    label = 'Puppet';
    accent = '#0284c7';
    popoverId = null;
  } else if (tool === 'eyedropper') {
    label = 'Pick';
    accent = '#e6b673';
    popoverId = null;
  } else if (isSmudgeActive) {
    if (settings.oilSmudge) {
      label = 'Oil Smudge';
      accent = '#d97706';
    } else if (settings.wetSmudge) {
      label = 'Wet Smudge';
      accent = '#0d9488';
    } else {
      label = 'Smudge';
      accent = '#c9812e';
    }
    popoverId = 'smudge';
  } else if (settings.proBrush && (isShapeTool || tool === 'brushTool' || tool === 'oilBrush' || tool === 'fanBrush')) {
    label = settings.proBrushTip === 'fanBarrel' ? 'Pro Fan' : settings.proBrushTip === 'smallFlat' ? 'Pro Flat' : 'Pro Thin';
    accent = '#38bdf8';
    popoverId = 'proBrush';
  } else if (settings.oilPro && (isShapeTool || tool === 'brushTool' || tool === 'oilBrush' || tool === 'fanBrush')) {
    label = 'Oil Pro';
    accent = '#d97706';
    popoverId = 'oilPro';
  } else if (settings.gouachePro && (isShapeTool || tool === 'brushTool')) {
    label = 'Gouache Pro';
    accent = '#b85d3b';
    popoverId = 'gouachePro';
  } else if (settings.pureNoise && (isShapeTool || tool === 'brushTool')) {
    label = 'Pure Noise';
    accent = '#0d9488';
    popoverId = 'lasso';
  } else if (settings.hatchingCharcoal && (isShapeTool || tool === 'brushTool')) {
    label = 'Hatch';
    accent = '#b45309';
    popoverId = 'lasso';
  } else if (settings.mixerLasso && (isShapeTool || tool === 'brushTool')) {
    label = 'Mix Noise';
    accent = '#9333ea';
    popoverId = 'smudge';
  } else if (tool === 'watercolorBrush') {
    label = 'Watercolor';
    accent = '#0284c7';
    popoverId = 'watercolor';
  } else if (tool === 'washBrush' || (settings.washMode && isShapeTool)) {
    label = tool === 'washBrush' ? 'Wash Brush' : 'Wash Lasso';
    accent = '#0284c7';
    popoverId = 'wash';
  } else if (tool === 'fanBrush') {
    label = 'Fan Brush';
    accent = '#4584f3';
    popoverId = 'fan';
  } else if (tool === 'oilBrush') {
    label = 'Oil Brush';
    accent = '#2563eb';
    popoverId = 'oil';
  } else if (tool === 'brushTool') {
    label = 'Brush';
    accent = '#4584f3';
    popoverId = settings.oilWetLook ? 'oil' : null;
  } else if (tool === 'rectMarquee') {
    label = 'Rect';
    accent = '#4584f3';
    popoverId = 'lasso';
  } else if (tool === 'ellipseMarquee') {
    label = 'Ellipse';
    accent = '#4584f3';
    popoverId = 'lasso';
  }

  if (collapsed) {
    return (
      <div className="px-2 py-0.5 bg-[#15151a] border-t border-[#24242d] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="h-[22px] px-2 rounded bg-[#202028] hover:bg-[#2a2a35] border border-[#2f303c] text-[10px] font-semibold text-[#d8dce6] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: accent }} />
          <span>{label} Sliders</span>
          <ChevronDown className="w-3 h-3 text-[#989aa6]" />
        </button>
        {popoverId && (
          <button
            type="button"
            onClick={() => onToggleTuningPopover(popoverId!)}
            aria-pressed={activeTuningPopover === popoverId}
            className="h-[22px] px-2 rounded bg-[#202028] hover:bg-[#2a2a35] border border-[#2f303c] text-[10px] font-semibold text-[#bfdbfe] inline-flex items-center gap-1 cursor-pointer"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Panel</span>
          </button>
        )}
      </div>
    );
  }

  const renderToolSliders = () => {
    if (tool === 'eyedropper') {
      return (
        <>
          <LiveSliderChip
            label="Pick Delay"
            value={settings.colorPickDelayMs}
            min={350}
            max={1800}
            step={50}
            suffix="ms"
            accent={accent}
            onChange={(v) => updateSetting('colorPickDelayMs', v)}
          />
          <button
            type="button"
            onClick={() => updateSetting('touchColorPick', !settings.touchColorPick)}
            aria-pressed={settings.touchColorPick}
            className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              settings.touchColorPick
                ? 'bg-[#4584f3] border-[#8ab4ff] text-white'
                : 'bg-[#202028] border-[#2f303c] text-[#b8bcc9]'
            }`}
          >
            Touch Pick: {settings.touchColorPick ? 'On' : 'Off'}
          </button>
        </>
      );
    }

    if (tool === 'tapeTool') {
      return (
        <>
          <LiveSliderChip
            label="Width"
            value={tapeWidth}
            min={12}
            max={180}
            suffix="px"
            accent={accent}
            onChange={onChangeTapeWidth}
          />
          <button
            type="button"
            onClick={() =>
              onChangeTapeMode(
                tapeMode === 'strip' ? 'curved' : tapeMode === 'curved' ? 'outside' : 'strip'
              )
            }
            className="h-[26px] px-2 rounded-md bg-[#202028] border border-[#2f303c] text-[10px] font-semibold text-[#dce0ea] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {tapeMode === 'strip' ? 'Strip' : tapeMode === 'curved' ? 'Curved' : 'Outside'}
          </button>
          <button
            type="button"
            onClick={() => onChangeTapeSubAction(tapeSubAction === 'draw' ? 'peelOne' : 'draw')}
            className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              tapeSubAction === 'peelOne'
                ? 'bg-[#b45309] border-[#fbbf24]/70 text-white'
                : 'bg-[#202028] border-[#2f303c] text-[#dce0ea]'
            }`}
          >
            {tapeSubAction === 'draw' ? 'Draw' : 'Peel One'}
          </button>
          {tapeStripsCount > 0 && (
            <>
              <button
                type="button"
                onClick={onToggleTapeEnabled}
                className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                  tapeEnabled
                    ? 'bg-[#1d4ed8] border-[#60a5fa] text-white'
                    : 'bg-[#202028] border-[#2f303c] text-[#93c5fd]'
                }`}
              >
                {tapeEnabled ? 'Mask On' : 'Peeled'}
              </button>
              <button
                type="button"
                onClick={onClearTape}
                className="h-[26px] px-2 rounded-md bg-[#2a1d1f] border border-[#d94848]/50 text-[#fda4af] text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear</span>
              </button>
            </>
          )}
        </>
      );
    }

    if (tool === 'penTool') {
      return (
        <>
          <LiveSliderChip
            label="Width"
            value={settings.brush}
            min={1}
            max={120}
            suffix="px"
            accent={accent}
            onChange={(v) => updateSetting('brush', v)}
          />
          <LiveSliderChip
            label="Opacity"
            value={settings.opacity}
            min={5}
            max={100}
            suffix="%"
            accent={accent}
            onChange={(v) => updateSetting('opacity', v)}
          />
          <LiveSliderChip
            label="Wet/Dry"
            value={settings.dry}
            min={0}
            max={100}
            suffix="%"
            accent={accent}
            onChange={(v) => updateSetting('dry', v)}
          />
          <LiveSliderChip
            label="Edge"
            value={settings.edge}
            min={0}
            max={100}
            suffix="%"
            accent={accent}
            onChange={(v) => updateSetting('edge', v)}
          />
          <button
            type="button"
            disabled={penAnchorCount < 2}
            onClick={onStrokePenPath}
            className="h-[26px] px-2.5 rounded-md bg-[#4584f3] disabled:opacity-35 text-white text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Stroke Path
          </button>
          {penAnchorCount > 0 && (
            <button
              type="button"
              onClick={onClearPenPath}
              className="h-[26px] px-2 rounded-md bg-[#202028] border border-[#2f303c] text-[#fda4af] text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Clear
            </button>
          )}
        </>
      );
    }

    if (tool === 'puppetTool') {
      return (
        <>
          <button
            type="button"
            onClick={onTogglePuppetEnvelope}
            aria-pressed={puppetEnvelopeMode}
            className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              puppetEnvelopeMode
                ? 'bg-[#0284c7] border-[#7dd3fc] text-white'
                : 'bg-[#202028] border-[#2f303c] text-[#dce0ea]'
            }`}
          >
            Envelope: {puppetEnvelopeMode ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            onClick={onTogglePuppetRefGhost}
            aria-pressed={puppetRefGhost}
            className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
              puppetRefGhost
                ? 'bg-[#334155] border-[#94a3b8]/60 text-white'
                : 'bg-[#202028] border-[#2f303c] text-[#b8bcc9]'
            }`}
          >
            Ghost: {puppetRefGhost ? 'On' : 'Off'}
          </button>
        </>
      );
    }

    if (settings.eraserMode || tool === 'eraser') {
      return (
        <>
          <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          <LiveSliderChip label="Opacity" value={settings.opacity} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('opacity', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
          <LiveSliderChip label="Edge" value={settings.edge} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('edge', v)} />
          <LiveSliderChip label="Blur" value={settings.blur} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('blur', v)} />
        </>
      );
    }

    if (isSmudgeActive) {
      return (
        <>
          {!isShapeTool && (
            <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          )}
          <LiveSliderChip label="Pickup" value={settings.smudgePickup} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('smudgePickup', v)} />
          <LiveSliderChip label="Mix" value={settings.smudgeMix} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('smudgeMix', v)} />
          <LiveSliderChip label="Carry" value={settings.smudgeCarry} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('smudgeCarry', v)} />
          <LiveSliderChip label="Reach" value={settings.smudgeRadius} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('smudgeRadius', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
          {settings.oilSmudge && (
            <LiveSliderChip label="Bristle" value={settings.oilBristleColorVar} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('oilBristleColorVar', v)} />
          )}
        </>
      );
    }

    if (settings.proBrush && (isShapeTool || tool === 'brushTool' || tool === 'oilBrush' || tool === 'fanBrush')) {
      return (
        <>
          {!isShapeTool && (
            <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          )}
          {settings.proBrushTip !== 'thinDetail' && (
            <LiveSliderChip label="Barrel" value={settings.proBrushTipAngle} min={0} max={360} suffix="°" accent={accent} onChange={(v) => updateSetting('proBrushTipAngle', v)} />
          )}
          {settings.proBrushTip === 'fanBarrel' && (
            <LiveSliderChip label="Rake" value={settings.proBrushSeparation} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('proBrushSeparation', v)} />
          )}
          <LiveSliderChip label="Chalk" value={settings.proBrushChalk} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('proBrushChalk', v)} />
          <LiveSliderChip label="Flow" value={settings.proBrushFlow} min={10} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('proBrushFlow', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
        </>
      );
    }

    if (settings.oilPro && (isShapeTool || tool === 'brushTool' || tool === 'oilBrush' || tool === 'fanBrush')) {
      return (
        <>
          {!isShapeTool && (
            <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          )}
          <LiveSliderChip label="Splay" value={settings.oilProSplay} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('oilProSplay', v)} />
          <LiveSliderChip label="Body" value={settings.oilProBody} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('oilProBody', v)} />
          <LiveSliderChip label="Wet Mix" value={settings.oilProMix} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('oilProMix', v)} />
          <LiveSliderChip label="Load" value={settings.oilProLoad} min={10} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('oilProLoad', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
        </>
      );
    }

    if (settings.gouachePro && (isShapeTool || tool === 'brushTool')) {
      return (
        <>
          {!isShapeTool && (
            <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          )}
          <LiveSliderChip label="Flow" value={settings.gouacheProFlow} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('gouacheProFlow', v)} />
          <LiveSliderChip label="Reactivate" value={settings.gouacheProReactivate} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('gouacheProReactivate', v)} />
          <LiveSliderChip label="Chalk" value={settings.gouacheProChalk} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('gouacheProChalk', v)} />
          <LiveSliderChip label="Tooth" value={settings.gouacheProTooth} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('gouacheProTooth', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
          <LiveSliderChip label="Dry Scale" value={settings.dryScale} min={25} max={300} step={5} suffix="%" accent={accent} onChange={(v) => updateSetting('dryScale', v)} />
        </>
      );
    }

    if (settings.pureNoise && (isShapeTool || tool === 'brushTool')) {
      return (
        <>
          {!isShapeTool && (
            <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          )}
          <LiveSliderChip label="Grain" value={settings.pureNoiseSize} min={1} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('pureNoiseSize', v)} />
          <LiveSliderChip label="Spread" value={settings.pureNoiseSpread} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('pureNoiseSpread', v)} />
          <LiveSliderChip label="Density" value={settings.pureNoiseDensity} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('pureNoiseDensity', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
          <LiveSliderChip label="Opacity" value={settings.opacity} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('opacity', v)} />
        </>
      );
    }

    if (settings.hatchingCharcoal && (isShapeTool || tool === 'brushTool')) {
      return (
        <>
          {!isShapeTool && (
            <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          )}
          <LiveSliderChip label="Density" value={settings.hatchDensity} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('hatchDensity', v)} />
          <LiveSliderChip label="Weight" value={settings.hatchWeight} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('hatchWeight', v)} />
          <LiveSliderChip label="Cross" value={settings.hatchCross} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('hatchCross', v)} />
          <LiveSliderChip label="Curve" value={settings.hatchCurve} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('hatchCurve', v)} />
          <LiveSliderChip label="Spacing" value={settings.hatchSpacing} min={30} max={250} step={5} suffix="%" accent={accent} onChange={(v) => updateSetting('hatchSpacing', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
        </>
      );
    }

    if (settings.mixerLasso && (isShapeTool || tool === 'brushTool')) {
      return (
        <>
          {!isShapeTool && (
            <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          )}
          <LiveSliderChip label="Spread" value={settings.mixerSpread} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('mixerSpread', v)} />
          <LiveSliderChip label="Grain" value={settings.mixerSize} min={2} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('mixerSize', v)} />
          <LiveSliderChip label="Balance" value={settings.mixerBalance} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('mixerBalance', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
        </>
      );
    }

    if (tool === 'watercolorBrush') {
      return (
        <>
          <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          <LiveSliderChip label="Flow" value={settings.wcDilution} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('wcDilution', v)} />
          <LiveSliderChip label="Pigment" value={settings.wcPigment} min={10} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('wcPigment', v)} />
          <LiveSliderChip label="Granul." value={settings.wcGranulation} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('wcGranulation', v)} />
          <LiveSliderChip label="Bloom" value={settings.wcBloom} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('wcBloom', v)} />
          <LiveSliderChip label="Backrun" value={settings.wcEdgeDark} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('wcEdgeDark', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
          <button
            type="button"
            onClick={onToggleWetPaper}
            aria-pressed={wetPaper}
            className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
              wetPaper
                ? 'bg-[#0284c7] border-[#7dd3fc] text-white'
                : 'bg-[#202028] border-[#2f303c] text-[#b8bcc9]'
            }`}
          >
            <Droplets className="w-3 h-3" />
            <span>{wetPaper ? 'Wet Paper' : 'Dry Paper'}</span>
          </button>
        </>
      );
    }

    if (tool === 'washBrush' || (settings.washMode && isShapeTool)) {
      return (
        <>
          {!isShapeTool && (
            <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          )}
          <LiveSliderChip label="Dilution" value={settings.washDilution} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('washDilution', v)} />
          <LiveSliderChip label="Pigment" value={settings.washConcentration} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('washConcentration', v)} />
          <LiveSliderChip label="Pooling" value={settings.washPooling} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('washPooling', v)} />
          <LiveSliderChip label="Absorb" value={settings.washAbsorption} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('washAbsorption', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
          <LiveSliderChip label="Dry Scale" value={settings.dryScale} min={25} max={300} step={5} suffix="%" accent={accent} onChange={(v) => updateSetting('dryScale', v)} />
        </>
      );
    }

    if (tool === 'fanBrush') {
      return (
        <>
          <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          <LiveSliderChip label="Spread" value={settings.fanSpread} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('fanSpread', v)} />
          <LiveSliderChip label="Gap" value={settings.fanSeparation} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('fanSeparation', v)} />
          <LiveSliderChip label="Stiff" value={settings.fanStiffness} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('fanStiffness', v)} />
          <LiveSliderChip label="Load" value={settings.fanLoad} min={10} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('fanLoad', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
          <LiveSliderChip label="Bristle" value={settings.oilBristleColorVar} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('oilBristleColorVar', v)} />
        </>
      );
    }

    if (tool === 'oilBrush') {
      return (
        <>
          <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          <LiveSliderChip label="Opacity" value={settings.opacity} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('opacity', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
          <LiveSliderChip label="Dry Scale" value={settings.dryScale} min={25} max={300} step={5} suffix="%" accent={accent} onChange={(v) => updateSetting('dryScale', v)} />
          <LiveSliderChip label="Bristle" value={settings.oilBristleColorVar} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('oilBristleColorVar', v)} />
          <LiveSliderChip label="Stroke" value={settings.oilStrokeColorVar} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('oilStrokeColorVar', v)} />
          <LiveSliderChip label="Edge" value={settings.edge} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('edge', v)} />
          <button
            type="button"
            onClick={() => updateSetting('oilWetLook', !settings.oilWetLook)}
            aria-pressed={settings.oilWetLook}
            className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
              settings.oilWetLook && !settings.canvasWetLook
                ? 'bg-[#1f6feb] border-[#7ab8ff] text-white'
                : 'bg-[#202028] border-[#2f303c] text-[#b8bcc9]'
            }`}
          >
            <Droplets className="w-3 h-3" />
            <span>{settings.oilWetLook ? 'Wet On' : 'Wet'}</span>
          </button>
        </>
      );
    }

    if (tool === 'brushTool') {
      return (
        <>
          <LiveSliderChip label="Size" value={settings.brush} min={1} max={120} suffix="px" accent={accent} onChange={(v) => updateSetting('brush', v)} />
          <LiveSliderChip label="Opacity" value={settings.opacity} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('opacity', v)} />
          <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
          <LiveSliderChip label="Dry Scale" value={settings.dryScale} min={25} max={300} step={5} suffix="%" accent={accent} onChange={(v) => updateSetting('dryScale', v)} />
          <LiveSliderChip label="Edge" value={settings.edge} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('edge', v)} />
          <LiveSliderChip label="Spacing" value={settings.spacing} min={15} max={250} step={5} suffix="%" accent={accent} onChange={(v) => updateSetting('spacing', v)} />
          <LiveSliderChip label="Bristle" value={settings.oilBristleColorVar} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('oilBristleColorVar', v)} />
          <LiveSliderChip label="Stroke" value={settings.oilStrokeColorVar} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('oilStrokeColorVar', v)} />
        </>
      );
    }

    // Default: Lasso / Rect / Ellipse
    return (
      <>
        <LiveSliderChip label="Wet/Dry" value={settings.dry} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('dry', v)} />
        <LiveSliderChip label="Dry Scale" value={settings.dryScale} min={25} max={300} step={5} suffix="%" accent={accent} onChange={(v) => updateSetting('dryScale', v)} />
        <LiveSliderChip label="Edge" value={settings.edge} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('edge', v)} />
        <LiveSliderChip label="Wobble" value={settings.wobble} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('wobble', v)} />
        <LiveSliderChip label="Blur" value={settings.blur} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('blur', v)} />
        <LiveSliderChip label="Fade" value={settings.lassoEdgeFade} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('lassoEdgeFade', v)} />
        <LiveSliderChip label="Jitter" value={settings.edgeJitter} min={0} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('edgeJitter', v)} />
        <LiveSliderChip label="Opacity" value={settings.opacity} min={5} max={100} suffix="%" accent={accent} onChange={(v) => updateSetting('opacity', v)} />
      </>
    );
  };

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className={`px-2 ${compact ? 'py-1' : 'py-1.5'} bg-[#15151a] border-t border-[#24242d] flex items-center gap-1.5 overflow-x-auto overflow-y-hidden studio-scroll`}
    >
      <div
        className="h-[26px] px-2 rounded-md bg-[#1e1f27] border border-[#2f303c] flex items-center gap-1.5 shrink-0"
      >
        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: accent }} />
        <span className="text-[10.5px] font-semibold text-[#eceef2] whitespace-nowrap leading-none">
          {label}
        </span>
      </div>

      <div className="flex items-center gap-1 shrink-0">{renderToolSliders()}</div>

      <div className="ml-auto flex items-center gap-1 shrink-0 pl-1">
        {popoverId && (
          <button
            type="button"
            onClick={() => onToggleTuningPopover(popoverId!)}
            aria-pressed={activeTuningPopover === popoverId}
            title="Open full floating sliders panel"
            className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              activeTuningPopover === popoverId
                ? 'bg-[#4584f3] border-[#bfdbfe]/80 text-white'
                : 'bg-[#202028] border-[#2f303c] text-[#bfdbfe] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>All</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Hide live sliders bar"
          title="Collapse live sliders bar"
          className="w-[24px] h-[26px] rounded-md bg-[#202028] hover:bg-[#2a2a35] border border-[#2f303c] text-[#989aa6] hover:text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
        >
          <ChevronUp className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
