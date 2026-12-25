import React, { useEffect, useRef, useState } from 'react';
import {
  BUILT_IN_PRESETS,
  BrushSettings,
  MAX_SAVED_PRESETS,
  SavedPreset,
} from '../types/studio';
import { clamp } from '../engine/gouacheEngine';
import {
  applyTemperatureShift,
  hexToRgb,
  hsvToRgb,
  labToRgb,
  lockColorToLabL,
  rgbToHex,
  rgbToHsv,
  rgbToLab,
} from '../utils/colorTemp';
import { dirtyRibbonToGradient } from '../utils/dirtyPatchSampler';
import { ChevronDown, ChevronUp, Contrast, GripHorizontal, Lock, Palette, SlidersHorizontal, Unlock, X } from 'lucide-react';

export type ColorPanelMode = 'hsb' | 'wheel' | 'lab';

const COLOR_PANEL_MODE_STORAGE_KEY = 'gouache_color_panel_mode';

export function readStoredColorPanelMode(): ColorPanelMode {
  try {
    const v = window.localStorage.getItem(COLOR_PANEL_MODE_STORAGE_KEY);
    if (v === 'hsb' || v === 'wheel' || v === 'lab') return v;
  } catch {}
  return 'hsb';
}

export function writeStoredColorPanelMode(mode: ColorPanelMode): void {
  try {
    window.localStorage.setItem(COLOR_PANEL_MODE_STORAGE_KEY, mode);
  } catch {}
}

interface InlineColorWheelProps {
  hsv: [number, number, number];
  size?: number;
  onChangeHsv: (next: [number, number, number]) => void;
}

/** Compact touch-friendly circular Hue ring + center SV box rendered inline inside color panels. */
export const InlineColorWheel: React.FC<InlineColorWheelProps> = ({
  hsv,
  size = 128,
  onChangeHsv,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dragTarget, setDragTarget] = useState<'wheelHue' | 'wheelSv' | null>(null);
  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;

  const center = size / 2;
  const outerR = Math.floor(size / 2) - 2;
  const ringThickness = size < 110 ? 11 : 13;
  const innerR = outerR - ringThickness;
  const boxHalf = Math.floor((innerR - 4) * Math.SQRT1_2);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, size, size);
    const midR = (outerR + innerR) / 2;
    for (let deg = 0; deg < 360; deg++) {
      const a0 = ((deg - 1) * Math.PI) / 180;
      const a1 = ((deg + 1.5) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(center, center, midR, a0, a1);
      ctx.strokeStyle = `hsl(${deg}, 100%, 50%)`;
      ctx.lineWidth = ringThickness;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(center, center, outerR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(center, center, innerR, 0, Math.PI * 2);
    ctx.stroke();
  }, [size, center, outerR, innerR, ringThickness]);

  const updateFromPoint = (clientX: number, clientY: number, kind: 'wheelHue' | 'wheelSv') => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) / (rect.width || size)) * size;
    const py = ((clientY - rect.top) / (rect.height || size)) * size;
    if (kind === 'wheelHue') {
      const rad = Math.atan2(py - center, px - center);
      const deg = ((Math.round((rad * 180) / Math.PI) % 360) + 360) % 360;
      onChangeHsv([deg, hsvRef.current[1], hsvRef.current[2]]);
    } else {
      const boxMin = center - boxHalf;
      const boxSpan = boxHalf * 2;
      const s = clamp((px - boxMin) / boxSpan, 0, 1);
      const v = 1 - clamp((py - boxMin) / boxSpan, 0, 1);
      onChangeHsv([hsvRef.current[0], s, v]);
    }
  };

  const latestRef = useRef(updateFromPoint);
  latestRef.current = updateFromPoint;

  useEffect(() => {
    if (!dragTarget) return;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        setDragTarget(null);
        return;
      }
      latestRef.current(e.clientX, e.clientY, dragTarget);
    };
    const onUp = () => setDragTarget(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onUp);
    };
  }, [dragTarget]);

  const pureHueHex = rgbToHex(hsvToRgb(hsv[0], 1, 1));
  const hueRad = (hsv[0] * Math.PI) / 180;
  const hueMidR = (outerR + innerR) / 2;
  const hueDotX = center + Math.cos(hueRad) * hueMidR;
  const hueDotY = center + Math.sin(hueRad) * hueMidR;

  return (
    <div
      className="relative shrink-0 touch-none select-none"
      style={{ width: size, height: size }}
    >
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - rect.left) / (rect.width || size)) * size;
          const py = ((e.clientY - rect.top) / (rect.height || size)) * size;
          const dist = Math.hypot(px - center, py - center);
          const kind = dist >= innerR - 4 ? 'wheelHue' : 'wheelSv';
          setDragTarget(kind);
          updateFromPoint(e.clientX, e.clientY, kind);
        }}
        className="block w-full h-full cursor-crosshair"
      />
      <div
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragTarget('wheelSv');
          updateFromPoint(e.clientX, e.clientY, 'wheelSv');
        }}
        className="absolute rounded-[3px] overflow-hidden border border-white/25 cursor-crosshair"
        style={{
          left: center - boxHalf,
          top: center - boxHalf,
          width: boxHalf * 2,
          height: boxHalf * 2,
          backgroundColor: pureHueHex,
        }}
      >
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(to right, #ffffff, transparent)' }}
        />
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(to top, #000000, transparent)' }}
        />
        <div
          className="absolute w-2.5 h-2.5 -ml-[5px] -mt-[5px] rounded-full border-2 border-white shadow-[0_0_2px_rgba(0,0,0,0.95)] pointer-events-none"
          style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%` }}
        />
      </div>
      <div
        className="absolute w-3 h-3 -ml-[6px] -mt-[6px] rounded-full border-2 border-white shadow-[0_0_2px_rgba(0,0,0,0.95)] pointer-events-none"
        style={{ left: hueDotX, top: hueDotY, backgroundColor: pureHueHex }}
      />
    </div>
  );
};

interface SliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
  centerZero?: boolean;
  formatValue?: (v: number) => string;
  onResetCenter?: () => void;
  onChange: (v: number) => void;
}

export const SliderControl: React.FC<SliderControlProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  suffix = '',
  disabled = false,
  centerZero = false,
  formatValue,
  onResetCenter,
  onChange,
}) => {
  const railRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const pct = max > min ? clamp(((value - min) / (max - min)) * 100, 0, 100) : 0;

  const updateFromClientX = (clientX: number) => {
    if (disabled || !railRef.current) return;
    const rect = railRef.current.getBoundingClientRect();
    const width = rect.width || 100;
    const ratio = clamp((clientX - rect.left) / width, 0, 1);
    let next = min + ratio * (max - min);
    next = Math.round((next - min) / step) * step + min;
    if (centerZero && Math.abs(next) <= 4) next = 0;
    next = clamp(next, min, max);
    onChange(next);
  };

  const latestUpdateRef = useRef(updateFromClientX);
  latestUpdateRef.current = updateFromClientX;

  const endDrag = (pointerId?: number) => {
    if (pointerId !== undefined && activePointerIdRef.current !== null && activePointerIdRef.current !== pointerId) {
      return;
    }
    const pid = activePointerIdRef.current;
    activePointerIdRef.current = null;
    if (pid !== null && sliderRef.current) {
      try {
        if (sliderRef.current.hasPointerCapture?.(pid)) {
          sliderRef.current.releasePointerCapture(pid);
        }
      } catch {}
    }
    setDragging(false);
  };

  useEffect(() => {
    if (!dragging) return;
    const onWinMove = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        endDrag(e.pointerId);
        return;
      }
      latestUpdateRef.current(e.clientX);
    };
    const onWinUp = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      endDrag(e.pointerId);
    };
    const onBlur = () => endDrag();
    window.addEventListener('pointermove', onWinMove);
    window.addEventListener('pointerup', onWinUp);
    window.addEventListener('pointercancel', onWinUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp);
      window.removeEventListener('pointercancel', onWinUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [dragging]);

  return (
    <div className="py-1.5 border-t border-[#292931] first:border-t-0">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[12px] text-[#eceef2] font-medium">{label}</span>
        {onResetCenter ? (
          <button
            type="button"
            onClick={onResetCenter}
            title="Tap to center (0)"
            className="min-w-[46px] px-2 py-0.5 rounded-[5px] bg-[#2d2d35] hover:bg-[#3a3a46] text-[#eceef2] text-[11px] font-mono tabular-nums text-center cursor-pointer"
          >
            {formatValue ? formatValue(value) : `${centerZero && value > 0 ? `+${value}` : value}${suffix}`}
          </button>
        ) : (
          <span className="min-w-[46px] px-2 py-0.5 rounded-[5px] bg-[#2d2d35] text-[#eceef2] text-[11px] font-mono tabular-nums text-center">
            {formatValue ? formatValue(value) : `${centerZero && value > 0 ? `+${value}` : value}${suffix}`}
          </span>
        )}
      </div>
      <div
        ref={sliderRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={(e) => {
          if (disabled) return;
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          activePointerIdRef.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          setDragging(true);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          if (e.pointerType === 'mouse' && e.buttons === 0) {
            endDrag(e.pointerId);
            return;
          }
          updateFromClientX(e.clientX);
        }}
        onPointerUp={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          endDrag(e.pointerId);
        }}
        onPointerCancel={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          endDrag(e.pointerId);
        }}
        onLostPointerCapture={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          endDrag(e.pointerId);
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(clamp(value + step, min, max));
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(clamp(value - step, min, max));
          }
        }}
        onDoubleClick={onResetCenter}
        className={`relative h-[32px] flex items-center touch-none select-none ${
          disabled ? 'opacity-40 cursor-default' : 'cursor-pointer'
        }`}
      >
        <div ref={railRef} className="relative w-full mx-[10px] h-[4px] rounded-full bg-[#353540]">
          {centerZero ? (
            <>
              <div
                className="absolute top-0 h-[4px] rounded-full bg-[#4584f3]"
                style={{
                  left: `${Math.min(50, pct).toFixed(2)}%`,
                  width: `${Math.abs(pct - 50).toFixed(2)}%`,
                }}
              />
              <div className="absolute left-1/2 -top-[3px] w-[2px] h-[10px] -ml-[1px] bg-white/75 rounded-full pointer-events-none" />
            </>
          ) : (
            <div
              className="absolute top-0 left-0 h-[4px] rounded-full bg-[#4584f3]"
              style={{ width: `${pct.toFixed(2)}%` }}
            />
          )}
          <div
            className={`absolute -top-[8px] w-[20px] h-[20px] -ml-[10px] rounded-full bg-white border-[3px] border-[#4584f3] shadow-[0_2px_6px_rgba(0,0,0,0.65)] pointer-events-none transition-transform duration-75 ${
              dragging ? 'scale-115 border-[#5b96f8]' : 'hover:scale-110'
            }`}
            style={{ left: `${pct.toFixed(2)}%` }}
          />
        </div>
      </div>
    </div>
  );
};

interface SwitchControlProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export const SwitchControl: React.FC<SwitchControlProps> = ({
  label,
  checked,
  onChange,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="w-full min-h-[34px] py-1 flex items-center justify-between gap-2.5 text-left border-t border-[#292931] first:border-t-0 cursor-pointer"
  >
    <span className="text-[11.5px] font-medium text-[#eceef2] leading-tight truncate">{label}</span>
    <span
      className={`relative inline-block w-[34px] h-[18px] rounded-full shrink-0 transition-colors ${
        checked ? 'bg-[#4584f3]' : 'bg-[#3a3a45]'
      }`}
    >
      <span
        className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white transition-all duration-150 ${
          checked ? 'left-[18px]' : 'left-[2px]'
        }`}
      />
    </span>
  </button>
);

interface AngleDialProps {
  angle: number;
  auto: boolean;
  onChange: (angle: number) => void;
}

export const AngleDial: React.FC<AngleDialProps> = ({ angle, auto, onChange }) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const deg = ((Math.round(angle) % 360) + 360) % 360;

  const setFromPoint = (clientX: number, clientY: number, snap15: boolean) => {
    if (!wrapRef.current) return;
    const r = wrapRef.current.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let next = Math.round((Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI);
    next = ((next % 360) + 360) % 360;
    if (snap15) next = (Math.round(next / 15) * 15) % 360;
    onChange(next);
  };

  const latestSetRef = useRef(setFromPoint);
  latestSetRef.current = setFromPoint;

  const endDialDrag = (pointerId?: number) => {
    if (pointerId !== undefined && activePointerIdRef.current !== null && activePointerIdRef.current !== pointerId) {
      return;
    }
    const pid = activePointerIdRef.current;
    activePointerIdRef.current = null;
    if (pid !== null && wrapRef.current) {
      try {
        if (wrapRef.current.hasPointerCapture?.(pid)) {
          wrapRef.current.releasePointerCapture(pid);
        }
      } catch {}
    }
    setDragging(false);
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        endDialDrag(e.pointerId);
        return;
      }
      latestSetRef.current(e.clientX, e.clientY, e.shiftKey);
    };
    const onUp = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      endDialDrag(e.pointerId);
    };
    const onBlur = () => endDialDrag();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [dragging]);

  return (
    <div className="flex items-center justify-between pt-2.5 mt-1 border-t border-[#292931]">
      <div>
        <div className="text-[12px] font-medium text-[#eceef2]">Stroke angle</div>
        <div className="text-[10px] text-[#8d909c] mt-0.5">Drag dial · Shift 15° · Dbl-click 0°</div>
      </div>
      <div className="flex items-center gap-2">
        <div
          ref={wrapRef}
          onPointerDown={(e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            activePointerIdRef.current = e.pointerId;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {}
            setDragging(true);
            setFromPoint(e.clientX, e.clientY, e.shiftKey);
          }}
          onPointerMove={(e) => {
            if (activePointerIdRef.current !== e.pointerId) return;
            e.stopPropagation();
            if (e.pointerType === 'mouse' && e.buttons === 0) {
              endDialDrag(e.pointerId);
              return;
            }
            setFromPoint(e.clientX, e.clientY, e.shiftKey);
          }}
          onPointerUp={(e) => {
            if (activePointerIdRef.current !== e.pointerId) return;
            e.stopPropagation();
            endDialDrag(e.pointerId);
          }}
          onPointerCancel={(e) => {
            if (activePointerIdRef.current !== e.pointerId) return;
            e.stopPropagation();
            endDialDrag(e.pointerId);
          }}
          onLostPointerCapture={(e) => {
            if (activePointerIdRef.current !== e.pointerId) return;
            endDialDrag(e.pointerId);
          }}
          onDoubleClick={() => onChange(0)}
          title="Drag to set exact angle (Shift snaps 15°)"
          className={`w-[58px] h-[58px] rounded-full flex items-center justify-center touch-none select-none ${
            dragging ? 'cursor-grabbing' : 'cursor-grab'
          } ${auto ? 'opacity-45' : 'opacity-100'}`}
        >
          <svg viewBox="0 0 60 60" className="w-[58px] h-[58px] block">
            <circle cx="30" cy="30" r="25" fill="#18181c" stroke="#363642" strokeWidth="2" />
            <line x1="30" y1="7" x2="30" y2="11" stroke="#626472" strokeWidth="1.5" />
            <line x1="53" y1="30" x2="49" y2="30" stroke="#626472" strokeWidth="1.5" />
            <line x1="30" y1="53" x2="30" y2="49" stroke="#626472" strokeWidth="1.5" />
            <line x1="7" y1="30" x2="11" y2="30" stroke="#626472" strokeWidth="1.5" />
            <g transform={`rotate(${deg} 30 30)`}>
              <line
                x1="30"
                y1="30"
                x2="50"
                y2="30"
                stroke="#4584f3"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <circle cx="49" cy="30" r="3.4" fill="#ffffff" stroke="#4584f3" strokeWidth="1.5" />
            </g>
            <circle cx="30" cy="30" r="2.6" fill="#eceef2" />
          </svg>
        </div>
        <span className="min-w-[44px] px-2 py-0.5 rounded-[5px] bg-[#2d2d35] text-[#eceef2] text-[11px] font-mono tabular-nums text-center">
          {deg}°
        </span>
      </div>
    </div>
  );
};

interface StrokePreviewCardProps {
  settings: BrushSettings;
  fgColor: string;
  activeBuiltIn: string | null;
  savedPresets: SavedPreset[];
  activeSavedId: string | null;
  onApplyBuiltIn: (key: 'wet' | 'gouache' | 'dry' | 'scratchy') => void;
  onStorePreset: () => void;
  onLoadSaved: (preset: SavedPreset) => void;
  onDeleteSaved: (id: string) => void;
}

export const StrokePreviewCard: React.FC<StrokePreviewCardProps> = ({
  settings,
  fgColor,
  activeBuiltIn,
  savedPresets,
  activeSavedId,
  onApplyBuiltIn,
  onStorePreset,
  onLoadSaved,
  onDeleteSaved,
}) => {
  const sw = clamp(8 + settings.brush * 0.72, 8, 26);
  const curveV = settings.curve / 100;
  const dryV = settings.dry / 100;
  const edgeV = settings.edge / 100;
  const opV = settings.opacity / 100;
  const spV = settings.spacing / 100;
  const cy = 22 - Math.round(curveV * 11);

  const baseAlpha = clamp(
    dryV < 0.32 ? opV * (1 - dryV * 1.4) : opV * Math.max(0.14, 1 - dryV * 0.86),
    0.08,
    1
  );
  const baseDash =
    dryV > 0.32
      ? `${Math.max(3, Math.round(18 * (1 - dryV * 0.65)))} ${Math.max(2, Math.round(dryV * 12 * spV))}`
      : undefined;

  const tracks = [
    { dy: -sw * 0.25, alpha: 0.28 + edgeV * 0.35, w: Math.max(1.2, sw * 0.14), stroke: '#ffffff' },
    { dy: 0, alpha: 0.18 + dryV * 0.45, w: Math.max(1.4, sw * 0.16), stroke: '#141418' },
    { dy: sw * 0.25, alpha: 0.25 + edgeV * 0.35, w: Math.max(1.1, sw * 0.12), stroke: '#ffffff' },
  ];

  const isFull = savedPresets.length >= MAX_SAVED_PRESETS;

  return (
    <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5 mb-2.5">
      <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
        <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[#989aa6]">
          Stroke Preview
        </span>
        <div className="flex items-center gap-1 flex-wrap">
          {(Object.keys(BUILT_IN_PRESETS) as Array<keyof typeof BUILT_IN_PRESETS>).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => onApplyBuiltIn(key)}
              className={`px-2 py-0.5 rounded-[5px] border text-[10px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeBuiltIn === key
                  ? 'bg-[#4584f3]/25 border-[#4584f3] text-white'
                  : 'bg-[#2d2d35] border-[#353540] text-[#989aa6] hover:text-white'
              }`}
            >
              {BUILT_IN_PRESETS[key].label}
            </button>
          ))}
        </div>
      </div>

      <svg
        viewBox="0 0 260 44"
        className="block w-full h-[44px] rounded-[6px] bg-[#141418] border border-[#26262f]"
      >
        {settings.accumulateReal && (
          <defs>
            <linearGradient id="accum-fade-mask-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="white" stopOpacity="1" />
              <stop offset="32%" stopColor="white" stopOpacity="1" />
              <stop offset="72%" stopColor="white" stopOpacity="0.45" />
              <stop offset="100%" stopColor="white" stopOpacity="0.22" />
            </linearGradient>
            <mask id="accum-fade-mask">
              <rect x="0" y="0" width="260" height="44" fill="url(#accum-fade-mask-grad)" />
            </mask>
          </defs>
        )}
        <g mask={settings.accumulateReal ? 'url(#accum-fade-mask)' : undefined}>
          <path
            d={`M 18 23 Q 130 ${cy} 242 23`}
            fill="none"
            stroke={fgColor}
            strokeWidth={sw.toFixed(1)}
            strokeOpacity={baseAlpha.toFixed(2)}
            strokeDasharray={baseDash}
            strokeLinecap="round"
          />
          {tracks.map((tr, idx) => {
            const yEnd = Math.round(23 + tr.dy);
            const yMid = Math.round(cy + tr.dy * (1 - curveV * 0.25));
            const streak = Math.max(4, Math.round((24 - dryV * 16) * (idx === 1 ? 0.85 : 1)));
            const gap = Math.max(2, Math.round((3 + dryV * 14) * spV));
            return (
              <path
                key={idx}
                d={`M 20 ${yEnd} Q 130 ${yMid} 240 ${yEnd}`}
                fill="none"
                stroke={tr.stroke}
                strokeWidth={tr.w.toFixed(1)}
                strokeOpacity={clamp(tr.alpha * opV, 0.06, 0.85).toFixed(2)}
                strokeDasharray={`${streak} ${gap}`}
                strokeLinecap="round"
              />
            );
          })}
          {(settings.canvasWetLook || settings.oilWetLook) && (
            <path
              d={`M 24 ${Math.round(23 - sw * 0.26)} Q 130 ${Math.round(cy - sw * 0.26)} 236 ${Math.round(
                23 - sw * 0.26
              )}`}
              fill="none"
              stroke="#ffffff"
              strokeWidth={Math.max(1.4, sw * 0.14).toFixed(1)}
              strokeOpacity="0.88"
              strokeDasharray="18 10 8 14"
              strokeLinecap="round"
            />
          )}
        </g>
      </svg>

      {/* Saved User Presets (max 5) */}
      <div className="mt-2 pt-2 border-t border-[#2b2b34]">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#989aa6]">
            <span>My Presets</span>
            <span className="text-[#eceef2] font-mono tabular-nums">
              {savedPresets.length}/{MAX_SAVED_PRESETS}
            </span>
          </div>
          <button
            type="button"
            onClick={onStorePreset}
            className={`px-2.5 py-1 rounded-[6px] border text-[10px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              isFull
                ? 'border-[#3a3a45] bg-[#2d2d35] text-[#989aa6]'
                : 'border-[#4584f3]/60 bg-[#4584f3]/20 text-[#cfe0ff] hover:bg-[#4584f3] hover:text-white'
            }`}
          >
            {isFull ? 'Max 5/5' : '+ Store Preset'}
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {savedPresets.length === 0 ? (
            <span className="text-[10px] text-[#717380]">No saved presets yet (max 5).</span>
          ) : (
            savedPresets.map((preset) => (
              <div
                key={preset.id}
                className={`inline-flex items-center rounded-[6px] border overflow-hidden ${
                  preset.id === activeSavedId
                    ? 'border-[#4584f3] bg-[#4584f3]/20'
                    : 'border-[#353542] bg-[#1b1b21]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onLoadSaved(preset)}
                  className="px-2 py-1 text-[10px] font-medium text-[#eceef2] hover:text-white cursor-pointer"
                >
                  {preset.name}
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${preset.name}`}
                  onClick={() => onDeleteSaved(preset.id)}
                  className="px-1.5 py-1 border-l border-[#2e2e39] text-[#989aa6] hover:text-[#ff8585] hover:bg-[#ff5a5a]/10 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

interface ColorPickerPopoverProps {
  color: [number, number, number];
  onChange: (rgb: [number, number, number]) => void;
  onClose: () => void;
  embedded?: boolean;
}

export const QUICK_SWATCHES: Array<[number, number, number]> = [
  [28, 78, 138],
  [184, 59, 46],
  [217, 138, 43],
  [54, 118, 72],
  [78, 62, 130],
  [36, 36, 44],
  [236, 228, 212],
  [245, 247, 250],
];

interface HsbTrackSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  background: string;
  centerZero?: boolean;
  onResetCenter?: () => void;
  onChange: (v: number) => void;
}

const HsbTrackSlider: React.FC<HsbTrackSliderProps> = ({
  label,
  value,
  min,
  max,
  suffix = '',
  background,
  centerZero = false,
  onResetCenter,
  onChange,
}) => {
  const railRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const pct = max > min ? clamp(((value - min) / (max - min)) * 100, 0, 100) : 0;

  const updateFromX = (clientX: number) => {
    if (!railRef.current) return;
    const rect = railRef.current.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / (rect.width || 100), 0, 1);
    let next = clamp(Math.round(min + ratio * (max - min)), min, max);
    if (centerZero && Math.abs(next) <= 4) next = 0;
    onChange(next);
  };

  const latestUpdateRef = useRef(updateFromX);
  latestUpdateRef.current = updateFromX;

  const endDrag = (pointerId?: number) => {
    if (pointerId !== undefined && activePointerIdRef.current !== null && activePointerIdRef.current !== pointerId) {
      return;
    }
    const pid = activePointerIdRef.current;
    activePointerIdRef.current = null;
    if (pid !== null && sliderRef.current) {
      try {
        if (sliderRef.current.hasPointerCapture?.(pid)) {
          sliderRef.current.releasePointerCapture(pid);
        }
      } catch {}
    }
    setDragging(false);
  };

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        endDrag(e.pointerId);
        return;
      }
      latestUpdateRef.current(e.clientX);
    };
    const onUp = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      endDrag(e.pointerId);
    };
    const onBlur = () => endDrag();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [dragging]);

  const displayVal = centerZero && value > 0 ? `+${value}` : `${value}`;

  return (
    <div className="py-1">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] font-medium text-[#d4d6de]">{label}</span>
        <button
          type="button"
          onClick={onResetCenter}
          title={centerZero ? 'Tap to center (0)' : undefined}
          className={`min-w-[44px] px-1.5 py-0.5 rounded-[5px] bg-[#2d2d35] text-[#eceef2] text-[10px] font-mono tabular-nums text-center ${
            onResetCenter ? 'cursor-pointer hover:bg-[#3a3a46]' : 'cursor-default'
          }`}
        >
          {displayVal}
          {suffix}
        </button>
      </div>
      <div
        ref={sliderRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          activePointerIdRef.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          setDragging(true);
          updateFromX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          if (e.pointerType === 'mouse' && e.buttons === 0) {
            endDrag(e.pointerId);
            return;
          }
          updateFromX(e.clientX);
        }}
        onPointerUp={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          endDrag(e.pointerId);
        }}
        onPointerCancel={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          endDrag(e.pointerId);
        }}
        onLostPointerCapture={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          endDrag(e.pointerId);
        }}
        onDoubleClick={onResetCenter}
        className="relative h-[28px] flex items-center touch-none select-none cursor-pointer"
      >
        <div
          ref={railRef}
          className="relative w-full mx-[10px] h-[8px] rounded-full border border-[#3a3a46]"
          style={{ background }}
        >
          {centerZero && (
            <div className="absolute left-1/2 -top-[3px] w-[2px] h-[12px] -ml-[1px] bg-white/85 rounded-full pointer-events-none" />
          )}
          <div
            className={`absolute -top-[7px] w-[20px] h-[20px] -ml-[10px] rounded-full bg-white border-[3px] border-[#4584f3] shadow-[0_2px_6px_rgba(0,0,0,0.75)] pointer-events-none transition-transform duration-75 ${
              dragging ? 'scale-115' : ''
            }`}
            style={{ left: `${pct.toFixed(2)}%` }}
          />
        </div>
      </div>
    </div>
  );
};

type ColorPickerMode = 'wheel' | 'box';

export const ColorPickerPopover: React.FC<ColorPickerPopoverProps> = ({
  color,
  onChange,
  onClose,
  embedded = false,
}) => {
  const [wheelOpen, setWheelOpen] = useState(false);
  const [mode, setMode] = useState<ColorPickerMode>('wheel');
  const [hsv, setHsv] = useState<[number, number, number]>(() => rgbToHsv(...color));
  const [tempShift, setTempShift] = useState<number>(0);
  const [hexInput, setHexInput] = useState(() => rgbToHex(color));
  const svRef = useRef<HTMLDivElement>(null);
  const wheelCanvasRef = useRef<HTMLCanvasElement>(null);
  const [dragTarget, setDragTarget] = useState<'sv' | 'wheelHue' | 'wheelSv' | null>(null);

  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;
  const lastOutRgbRef = useRef<[number, number, number]>(color);

  // Sync when external eyedropper or another dock changes color
  useEffect(() => {
    setHexInput(rgbToHex(color));
    const prev = lastOutRgbRef.current;
    if (
      Math.abs(prev[0] - color[0]) > 2 ||
      Math.abs(prev[1] - color[1]) > 2 ||
      Math.abs(prev[2] - color[2]) > 2
    ) {
      setHsv(rgbToHsv(...color));
      setTempShift(0);
      lastOutRgbRef.current = color;
    }
  }, [color]);

  const commitHsv = (next: [number, number, number]) => {
    setHsv(next);
    setTempShift(0);
    const out = hsvToRgb(...next);
    lastOutRgbRef.current = out;
    onChange(out);
  };

  const commitTempShift = (nextShift: number) => {
    setTempShift(nextShift);
    const baseRgb = hsvToRgb(...hsvRef.current);
    const out = applyTemperatureShift(baseRgb, nextShift);
    lastOutRgbRef.current = out;
    onChange(out);
  };

  // Wheel geometry constants
  const WHEEL_SIZE = 192;
  const WHEEL_CENTER = WHEEL_SIZE / 2;
  const OUTER_R = 92;
  const INNER_R = 72;
  const BOX_HALF = 47;

  useEffect(() => {
    if (!wheelOpen || mode !== 'wheel') return;
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, WHEEL_SIZE, WHEEL_SIZE);
    for (let deg = 0; deg < 360; deg++) {
      const a0 = ((deg - 1) * Math.PI) / 180;
      const a1 = ((deg + 1.5) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(WHEEL_CENTER, WHEEL_CENTER, (OUTER_R + INNER_R) / 2, a0, a1);
      ctx.strokeStyle = `hsl(${deg}, 100%, 50%)`;
      ctx.lineWidth = OUTER_R - INNER_R;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(WHEEL_CENTER, WHEEL_CENTER, OUTER_R, 0, Math.PI * 2);
    ctx.strokeStyle = '#343440';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(WHEEL_CENTER, WHEEL_CENTER, INNER_R, 0, Math.PI * 2);
    ctx.stroke();
  }, [wheelOpen, mode]);

  const updateBoxSV = (clientX: number, clientY: number) => {
    if (!svRef.current) return;
    const rect = svRef.current.getBoundingClientRect();
    const s = clamp((clientX - rect.left) / (rect.width || 1), 0, 1);
    const v = 1 - clamp((clientY - rect.top) / (rect.height || 1), 0, 1);
    commitHsv([hsvRef.current[0], s, v]);
  };

  const updateWheelFromPoint = (clientX: number, clientY: number, kind: 'wheelHue' | 'wheelSv') => {
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) / (rect.width || WHEEL_SIZE)) * WHEEL_SIZE;
    const py = ((clientY - rect.top) / (rect.height || WHEEL_SIZE)) * WHEEL_SIZE;
    if (kind === 'wheelHue') {
      const rad = Math.atan2(py - WHEEL_CENTER, px - WHEEL_CENTER);
      const deg = ((Math.round((rad * 180) / Math.PI) % 360) + 360) % 360;
      commitHsv([deg, hsvRef.current[1], hsvRef.current[2]]);
    } else {
      const boxMin = WHEEL_CENTER - BOX_HALF;
      const boxSpan = BOX_HALF * 2;
      const s = clamp((px - boxMin) / boxSpan, 0, 1);
      const v = 1 - clamp((py - boxMin) / boxSpan, 0, 1);
      commitHsv([hsvRef.current[0], s, v]);
    }
  };

  const latestBoxSvRef = useRef(updateBoxSV);
  latestBoxSvRef.current = updateBoxSV;
  const latestWheelRef = useRef(updateWheelFromPoint);
  latestWheelRef.current = updateWheelFromPoint;

  useEffect(() => {
    if (!dragTarget) return;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        setDragTarget(null);
        return;
      }
      if (dragTarget === 'sv') latestBoxSvRef.current(e.clientX, e.clientY);
      else latestWheelRef.current(e.clientX, e.clientY, dragTarget);
    };
    const onUp = () => setDragTarget(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onUp);
    };
  }, [dragTarget]);

  const baseRgb = hsvToRgb(...hsv);
  const baseHex = rgbToHex(baseRgb);
  const coolEndHex = rgbToHex(applyTemperatureShift(baseRgb, -100));
  const warmEndHex = rgbToHex(applyTemperatureShift(baseRgb, 100));

  const pureHueHex = rgbToHex(hsvToRgb(hsv[0], 1, 1));
  const satEndHex = rgbToHex(hsvToRgb(hsv[0], 1, Math.max(0.2, hsv[2])));
  const satStartHex = rgbToHex(hsvToRgb(hsv[0], 0, Math.max(0.2, hsv[2])));
  const briEndHex = rgbToHex(hsvToRgb(hsv[0], hsv[1], 1));

  const hueRad = (hsv[0] * Math.PI) / 180;
  const hueMidR = (OUTER_R + INNER_R) / 2;
  const hueDotX = WHEEL_CENTER + Math.cos(hueRad) * hueMidR;
  const hueDotY = WHEEL_CENTER + Math.sin(hueRad) * hueMidR;

  return (
    <div
      className={
        embedded
          ? 'p-2.5 w-full'
          : 'bg-[#1c1c22] border border-[#343440] rounded-xl p-3 shadow-2xl w-[256px]'
      }
    >
      {!embedded && (
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#989aa6]">
            Pigment Color
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close color picker"
            className="p-1 text-[#989aa6] hover:text-white rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact Color Swatch + Collapsible Wheel/Box Toggle Row */}
      <div className="flex items-center gap-2 mb-2">
        <button
          type="button"
          onClick={() => setWheelOpen((o) => !o)}
          aria-expanded={wheelOpen}
          title="Expand / Collapse Color Wheel & Box"
          className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-[#17171c] hover:bg-[#1e1e25] border border-[#2f2f39] flex items-center justify-between gap-2 cursor-pointer transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-6 h-6 rounded-md border border-[#eceef2]/70 shrink-0 shadow-inner"
              style={{ backgroundColor: rgbToHex(color) }}
            />
            <div className="text-left min-w-0">
              <div className="text-[11px] font-semibold text-[#eceef2] leading-tight">
                {wheelOpen ? 'Hide Wheel / Box' : 'Wheel / Box'}
              </div>
              <div className="text-[9.5px] font-mono text-[#8d909c] truncate">
                {rgbToHex(color).toUpperCase()}
              </div>
            </div>
          </div>
          {wheelOpen ? (
            <ChevronUp className="w-3.5 h-3.5 text-[#989aa6] shrink-0" />
          ) : (
            <Palette className="w-3.5 h-3.5 text-[#7ab0ff] shrink-0" />
          )}
        </button>
      </div>

      {/* Collapsible Wheel / Classic Box */}
      {wheelOpen && (
        <div className="mb-2.5 p-2 rounded-lg bg-[#15151a] border border-[#2b2b34]">
          <div className="grid grid-cols-2 gap-1 p-0.5 mb-2 rounded-md bg-[#111115] border border-[#2a2a33]">
            {(['wheel', 'box'] as ColorPickerMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`py-1 rounded text-[10.5px] font-medium uppercase tracking-wide cursor-pointer transition-colors ${
                  mode === m ? 'bg-[#4584f3] text-white' : 'text-[#989aa6] hover:text-white'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          {mode === 'wheel' && (
            <div className="relative w-[192px] h-[192px] mx-auto touch-none select-none">
              <canvas
                ref={wheelCanvasRef}
                width={WHEEL_SIZE}
                height={WHEEL_SIZE}
                onPointerDown={(e) => {
                  e.preventDefault();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const px = ((e.clientX - rect.left) / (rect.width || WHEEL_SIZE)) * WHEEL_SIZE;
                  const py = ((e.clientY - rect.top) / (rect.height || WHEEL_SIZE)) * WHEEL_SIZE;
                  const dist = Math.hypot(px - WHEEL_CENTER, py - WHEEL_CENTER);
                  if (dist >= INNER_R - 4) {
                    setDragTarget('wheelHue');
                    updateWheelFromPoint(e.clientX, e.clientY, 'wheelHue');
                  } else {
                    setDragTarget('wheelSv');
                    updateWheelFromPoint(e.clientX, e.clientY, 'wheelSv');
                  }
                }}
                className="block w-full h-full cursor-crosshair"
              />
              <div
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setDragTarget('wheelSv');
                  updateWheelFromPoint(e.clientX, e.clientY, 'wheelSv');
                }}
                className="absolute rounded-[4px] overflow-hidden border border-[#3a3a46] cursor-crosshair"
                style={{
                  left: WHEEL_CENTER - BOX_HALF,
                  top: WHEEL_CENTER - BOX_HALF,
                  width: BOX_HALF * 2,
                  height: BOX_HALF * 2,
                  backgroundColor: pureHueHex,
                }}
              >
                <div
                  className="absolute inset-0"
                  style={{ background: 'linear-gradient(to right, #ffffff, transparent)' }}
                />
                <div
                  className="absolute inset-0"
                  style={{ background: 'linear-gradient(to top, #000000, transparent)' }}
                />
                <div
                  className="absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow-[0_0_2px_rgba(0,0,0,0.95)] pointer-events-none"
                  style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%` }}
                />
              </div>
              <div
                className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full border-2 border-white shadow-[0_0_3px_rgba(0,0,0,0.9)] pointer-events-none"
                style={{ left: hueDotX, top: hueDotY, backgroundColor: pureHueHex }}
              />
            </div>
          )}

          {mode === 'box' && (
            <div
              ref={svRef}
              onPointerDown={(e) => {
                e.preventDefault();
                setDragTarget('sv');
                updateBoxSV(e.clientX, e.clientY);
              }}
              className="relative w-full h-[156px] rounded-lg overflow-hidden cursor-crosshair touch-none"
              style={{ backgroundColor: pureHueHex }}
            >
              <div
                className="absolute inset-0"
                style={{ background: 'linear-gradient(to right, #ffffff, transparent)' }}
              />
              <div
                className="absolute inset-0"
                style={{ background: 'linear-gradient(to top, #000000, transparent)' }}
              />
              <div
                className="absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow-[0_0_2px_rgba(0,0,0,0.9)] pointer-events-none"
                style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* HSB + Cool-to-Warm Sliders (always visible even when Wheel/Box is collapsed) */}
      <div className="space-y-0.5">
        <HsbTrackSlider
          label="Hue"
          value={Math.round(hsv[0])}
          min={0}
          max={359}
          suffix="°"
          background="linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)"
          onChange={(h) => commitHsv([h, hsv[1], hsv[2]])}
        />
        <HsbTrackSlider
          label="Saturation"
          value={Math.round(hsv[1] * 100)}
          min={0}
          max={100}
          suffix="%"
          background={`linear-gradient(to right, ${satStartHex}, ${satEndHex})`}
          onChange={(s) => commitHsv([hsv[0], s / 100, hsv[2]])}
        />
        <HsbTrackSlider
          label="Brightness"
          value={Math.round(hsv[2] * 100)}
          min={0}
          max={100}
          suffix="%"
          background={`linear-gradient(to right, #000000, ${briEndHex})`}
          onChange={(b) => commitHsv([hsv[0], hsv[1], b / 100])}
        />
        <HsbTrackSlider
          label="Cool ↔ Warm"
          value={tempShift}
          min={-100}
          max={100}
          centerZero
          onResetCenter={() => commitTempShift(0)}
          background={`linear-gradient(to right, ${coolEndHex}, ${baseHex} 50%, ${warmEndHex})`}
          onChange={commitTempShift}
        />
      </div>

      {/* Hex Input + Swatches */}
      <div className="flex items-center gap-2 mt-2">
        <div
          className="w-6 h-6 rounded-md border border-[#454552] shrink-0"
          style={{ backgroundColor: rgbToHex(color) }}
        />
        <input
          type="text"
          value={hexInput}
          onChange={(e) => {
            setHexInput(e.target.value);
            const parsed = hexToRgb(e.target.value);
            if (parsed) {
              setHsv(rgbToHsv(...parsed));
              setTempShift(0);
              lastOutRgbRef.current = parsed;
              onChange(parsed);
            }
          }}
          className="flex-1 min-w-0 px-2 py-1 rounded bg-[#141418] border border-[#2c2c34] text-xs font-mono text-[#eceef2] focus:outline-none focus:border-[#4584f3]"
        />
      </div>

      <div className="grid grid-cols-8 gap-1.5 mt-2">
        {QUICK_SWATCHES.map((sw, idx) => (
          <button
            key={idx}
            type="button"
            aria-label={`Select swatch ${idx + 1}`}
            onClick={() => {
              setHsv(rgbToHsv(...sw));
              setTempShift(0);
              lastOutRgbRef.current = sw;
              onChange(sw);
            }}
            className="w-5 h-5 rounded border border-[#444452] hover:scale-110 transition-transform cursor-pointer"
            style={{ backgroundColor: rgbToHex(sw) }}
          />
        ))}
      </div>
    </div>
  );
};

interface InlineHsbSliderProps {
  shortLabel: string;
  labelWidthClass?: string;
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  background: string;
  centerZero?: boolean;
  compact?: boolean;
  dense?: boolean;
  onResetCenter?: () => void;
  onChange: (v: number) => void;
}

export const InlineHsbSlider: React.FC<InlineHsbSliderProps> = ({
  shortLabel,
  labelWidthClass = 'w-6',
  ariaLabel,
  value,
  min,
  max,
  suffix = '',
  background,
  centerZero = false,
  compact = false,
  dense = false,
  onResetCenter,
  onChange,
}) => {
  const railRef = useRef<HTMLDivElement>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const pct = max > min ? clamp(((value - min) / (max - min)) * 100, 0, 100) : 0;

  useEffect(() => {
    if (!dragging) return;
    const onBlur = () => {
      activePointerIdRef.current = null;
      setDragging(false);
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [dragging]);

  const updateFromX = (clientX: number) => {
    if (!railRef.current) return;
    const rect = railRef.current.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / (rect.width || 80), 0, 1);
    let next = clamp(Math.round(min + ratio * (max - min)), min, max);
    if (centerZero && Math.abs(next) <= 3) next = 0;
    onChange(next);
  };

  const displayVal = centerZero && value > 0 ? `+${value}` : `${value}`;
  const rowHeight = dense ? 'h-[15px]' : compact ? 'h-[18px]' : 'h-[22px]';
  const trackHeight = dense ? 'h-[5px]' : compact ? 'h-[6px]' : 'h-[7px]';
  const thumbSize = dense
    ? '-top-[4px] w-[11px] h-[11px] -ml-[5.5px] border-2'
    : compact
    ? '-top-[4.5px] w-[13px] h-[13px] -ml-[6.5px] border-[2.5px]'
    : '-top-[5px] w-[15px] h-[15px] -ml-[7.5px] border-[2.5px]';

  return (
    <div className={`flex items-center ${dense ? 'gap-1' : 'gap-1.5'} ${rowHeight}`}>
      <span className={`${labelWidthClass} ${dense ? 'text-[8.5px]' : 'text-[9.5px]'} font-semibold text-[#989aa6] shrink-0`}>
        {shortLabel}
      </span>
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
          activePointerIdRef.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          setDragging(true);
          updateFromX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          if (e.pointerType === 'mouse' && e.buttons === 0) {
            activePointerIdRef.current = null;
            setDragging(false);
            return;
          }
          updateFromX(e.clientX);
        }}
        onPointerUp={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          activePointerIdRef.current = null;
          setDragging(false);
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {}
        }}
        onPointerCancel={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          activePointerIdRef.current = null;
          setDragging(false);
        }}
        onLostPointerCapture={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          activePointerIdRef.current = null;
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
          } else if (e.key === 'Home') {
            e.preventDefault();
            onChange(min);
          } else if (e.key === 'End') {
            e.preventDefault();
            onChange(max);
          }
        }}
        onDoubleClick={onResetCenter}
        className={`relative flex-1 ${rowHeight} flex items-center touch-none select-none cursor-pointer`}
      >
        <div
          ref={railRef}
          className={`relative w-full ${dense ? 'mx-[6px]' : 'mx-[8px]'} ${trackHeight} rounded-full border border-[#3a3a46]`}
          style={{ background }}
        >
          {centerZero && (
            <div className="absolute left-1/2 -top-[2.5px] w-[2px] h-[10px] -ml-[1px] bg-white/85 rounded-full pointer-events-none" />
          )}
          <div
            className={`absolute ${thumbSize} rounded-full bg-white border-[#4584f3] shadow-[0_1px_4px_rgba(0,0,0,0.8)] pointer-events-none transition-transform duration-75 ${
              dragging ? 'scale-115' : ''
            }`}
            style={{ left: `${pct.toFixed(2)}%` }}
          />
        </div>
      </div>
      <button
        type="button"
        onClick={onResetCenter}
        title={centerZero ? 'Tap to center (0)' : undefined}
        className={`${dense ? 'w-[30px] text-[9px]' : 'w-[36px] text-[10px]'} text-right font-mono tabular-nums text-[#d4d6de] shrink-0 ${
          onResetCenter ? 'cursor-pointer hover:text-white' : 'cursor-default'
        }`}
      >
        {displayVal}
        {suffix}
      </button>
    </div>
  );
};

interface PigmentColorDockProps {
  color: [number, number, number];
  onChange: (rgb: [number, number, number]) => void;
  dry: number;
  onChangeDry: (v: number) => void;
  bristleColorVar: number;
  strokeColorVar: number;
  onChangeBristleColorVar: (v: number) => void;
  onChangeStrokeColorVar: (v: number) => void;
  dirtyMode?: boolean;
  onToggleDirtyMode?: () => void;
  dirtyColors?: number[] | null;
  colorToolsActive?: boolean;
  oilBrushActive?: boolean;
  compact?: boolean;
  phoneMode?: 'none' | 'portrait' | 'landscape';
  onClose?: () => void;
  grayscalePreview?: boolean;
  onToggleGrayscalePreview?: () => void;
}

export const PigmentColorDock: React.FC<PigmentColorDockProps> = ({
  color,
  onChange,
  dry,
  onChangeDry,
  bristleColorVar,
  strokeColorVar,
  onChangeBristleColorVar,
  onChangeStrokeColorVar,
  dirtyMode = false,
  onToggleDirtyMode,
  dirtyColors = null,
  colorToolsActive = false,
  oilBrushActive = false,
  compact = false,
  phoneMode = 'none',
  onClose,
  grayscalePreview = false,
  onToggleGrayscalePreview,
}) => {
  const isPhoneFloating = phoneMode !== 'none';
  const [wheelOpen, setWheelOpen] = useState(false);
  const [mode, setMode] = useState<ColorPickerMode>('wheel');
  const [panelMode, setPanelMode] = useState<ColorPanelMode>(() => readStoredColorPanelMode());
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [valueLock, setValueLock] = useState(false);
  const [lockedL, setLockedL] = useState<number>(() => rgbToLab(...color)[0]);
  const [phoneMixExpanded, setPhoneMixExpanded] = useState(false);
  const modeMenuRef = useRef<HTMLDivElement>(null);

  const cardRef = useRef<HTMLDivElement>(null);
  const [phonePos, setPhonePos] = useState<{ x: number; y: number } | null>(null);
  const dragOriginRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origLeft: number;
    origTop: number;
  } | null>(null);
  const [draggingCard, setDraggingCard] = useState(false);

  const [hsv, setHsv] = useState<[number, number, number]>(() => rgbToHsv(...color));
  const [lab, setLab] = useState<[number, number, number]>(() => rgbToLab(...color));
  const [tempShift, setTempShift] = useState<number>(0);
  const [hexInput, setHexInput] = useState(() => rgbToHex(color));
  const svRef = useRef<HTMLDivElement>(null);
  const wheelCanvasRef = useRef<HTMLCanvasElement>(null);
  const [dragTarget, setDragTarget] = useState<'sv' | 'wheelHue' | 'wheelSv' | null>(null);

  const hsvRef = useRef(hsv);
  hsvRef.current = hsv;
  const labRef = useRef(lab);
  labRef.current = lab;
  const valueLockRef = useRef(valueLock);
  valueLockRef.current = valueLock;
  const lockedLRef = useRef(lockedL);
  lockedLRef.current = lockedL;
  const lastOutRgbRef = useRef<[number, number, number]>(color);

  useEffect(() => {
    setHexInput(rgbToHex(color));
    const prev = lastOutRgbRef.current;
    if (
      Math.abs(prev[0] - color[0]) > 2 ||
      Math.abs(prev[1] - color[1]) > 2 ||
      Math.abs(prev[2] - color[2]) > 2
    ) {
      setHsv(rgbToHsv(...color));
      const nextLab = rgbToLab(...color);
      setLab(nextLab);
      if (valueLockRef.current) {
        setLockedL(nextLab[0]);
      }
      setTempShift(0);
      lastOutRgbRef.current = color;
    }
  }, [color]);

  useEffect(() => {
    if (!modeMenuOpen) return;
    const onOutside = (e: PointerEvent) => {
      if (modeMenuRef.current && e.target instanceof Node && !modeMenuRef.current.contains(e.target)) {
        setModeMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutside, { capture: true, passive: true });
    return () => window.removeEventListener('pointerdown', onOutside, { capture: true });
  }, [modeMenuOpen]);

  // Reset floating offset when switching phone orientation so the panel stays in a clean corner
  useEffect(() => {
    setPhonePos(null);
  }, [phoneMode]);

  useEffect(() => {
    if (!draggingCard) return;
    const onMove = (e: PointerEvent) => {
      const orig = dragOriginRef.current;
      const card = cardRef.current;
      const parent = card?.parentElement;
      if (!orig || orig.pointerId !== e.pointerId || !card || !parent) return;
      const dx = e.clientX - orig.startX;
      const dy = e.clientY - orig.startY;
      const maxLeft = Math.max(4, parent.clientWidth - card.offsetWidth - 4);
      const maxTop = Math.max(4, parent.clientHeight - card.offsetHeight - 4);
      setPhonePos({
        x: clamp(orig.origLeft + dx, 4, maxLeft),
        y: clamp(orig.origTop + dy, 4, maxTop),
      });
    };
    const onUp = (e: PointerEvent) => {
      if (dragOriginRef.current && dragOriginRef.current.pointerId !== e.pointerId) return;
      dragOriginRef.current = null;
      setDraggingCard(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', () => {
      dragOriginRef.current = null;
      setDraggingCard(false);
    });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [draggingCard]);

  const startCardDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const card = cardRef.current;
    const parent = card?.parentElement;
    if (!card || !parent) return;
    e.preventDefault();
    e.stopPropagation();
    const cr = card.getBoundingClientRect();
    const pr = parent.getBoundingClientRect();
    dragOriginRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origLeft: cr.left - pr.left,
      origTop: cr.top - pr.top,
    };
    setDraggingCard(true);
  };

  const selectPanelMode = (next: ColorPanelMode) => {
    setPanelMode(next);
    writeStoredColorPanelMode(next);
    setModeMenuOpen(false);
  };

  const toggleValueLock = () => {
    setValueLock((prev) => {
      const next = !prev;
      if (next) {
        setLockedL(rgbToLab(...color)[0]);
      }
      return next;
    });
  };

  const commitRgbWithLock = (raw: [number, number, number], updateLockedTarget = false) => {
    const out = valueLockRef.current && !updateLockedTarget
      ? lockColorToLabL(raw, lockedLRef.current)
      : raw;
    const nextLab = rgbToLab(...out);
    if (valueLockRef.current && updateLockedTarget) {
      setLockedL(nextLab[0]);
    }
    setLab(nextLab);
    setHsv(rgbToHsv(...out));
    setTempShift(0);
    lastOutRgbRef.current = out;
    onChange(out);
  };

  const commitHsv = (next: [number, number, number], allowValueChange = false) => {
    const raw = hsvToRgb(...next);
    if (valueLockRef.current && !allowValueChange) {
      const out = lockColorToLabL(raw, lockedLRef.current);
      setHsv([next[0], next[1], rgbToHsv(...out)[2]]);
      setLab(rgbToLab(...out));
      setTempShift(0);
      lastOutRgbRef.current = out;
      onChange(out);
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
    onChange(raw);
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
    onChange(out);
  };

  const commitTempShift = (nextShift: number) => {
    setTempShift(nextShift);
    const baseRgb = hsvToRgb(...hsvRef.current);
    const shifted = applyTemperatureShift(baseRgb, nextShift);
    const out = valueLockRef.current ? lockColorToLabL(shifted, lockedLRef.current) : shifted;
    setLab(rgbToLab(...out));
    lastOutRgbRef.current = out;
    onChange(out);
  };

  const WHEEL_SIZE = isPhoneFloating ? 128 : 152;
  const WHEEL_CENTER = WHEEL_SIZE / 2;
  const OUTER_R = isPhoneFloating ? 61 : 73;
  const INNER_R = isPhoneFloating ? 46 : 56;
  const BOX_HALF = isPhoneFloating ? 29 : 36;

  useEffect(() => {
    if (!wheelOpen || mode !== 'wheel') return;
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, WHEEL_SIZE, WHEEL_SIZE);
    for (let deg = 0; deg < 360; deg++) {
      const a0 = ((deg - 1) * Math.PI) / 180;
      const a1 = ((deg + 1.5) * Math.PI) / 180;
      ctx.beginPath();
      ctx.arc(WHEEL_CENTER, WHEEL_CENTER, (OUTER_R + INNER_R) / 2, a0, a1);
      ctx.strokeStyle = `hsl(${deg}, 100%, 50%)`;
      ctx.lineWidth = OUTER_R - INNER_R;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(WHEEL_CENTER, WHEEL_CENTER, OUTER_R, 0, Math.PI * 2);
    ctx.strokeStyle = '#343440';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(WHEEL_CENTER, WHEEL_CENTER, INNER_R, 0, Math.PI * 2);
    ctx.stroke();
  }, [wheelOpen, mode, WHEEL_SIZE, WHEEL_CENTER, OUTER_R, INNER_R]);

  const updateBoxSV = (clientX: number, clientY: number) => {
    if (!svRef.current) return;
    const rect = svRef.current.getBoundingClientRect();
    const s = clamp((clientX - rect.left) / (rect.width || 1), 0, 1);
    const v = 1 - clamp((clientY - rect.top) / (rect.height || 1), 0, 1);
    commitHsv([hsvRef.current[0], s, v]);
  };

  const updateWheelFromPoint = (clientX: number, clientY: number, kind: 'wheelHue' | 'wheelSv') => {
    const canvas = wheelCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const px = ((clientX - rect.left) / (rect.width || WHEEL_SIZE)) * WHEEL_SIZE;
    const py = ((clientY - rect.top) / (rect.height || WHEEL_SIZE)) * WHEEL_SIZE;
    if (kind === 'wheelHue') {
      const rad = Math.atan2(py - WHEEL_CENTER, px - WHEEL_CENTER);
      const deg = ((Math.round((rad * 180) / Math.PI) % 360) + 360) % 360;
      commitHsv([deg, hsvRef.current[1], hsvRef.current[2]]);
    } else {
      const boxMin = WHEEL_CENTER - BOX_HALF;
      const boxSpan = BOX_HALF * 2;
      const s = clamp((px - boxMin) / boxSpan, 0, 1);
      const v = 1 - clamp((py - boxMin) / boxSpan, 0, 1);
      commitHsv([hsvRef.current[0], s, v]);
    }
  };

  const latestBoxSvRef = useRef(updateBoxSV);
  latestBoxSvRef.current = updateBoxSV;
  const latestWheelRef = useRef(updateWheelFromPoint);
  latestWheelRef.current = updateWheelFromPoint;

  useEffect(() => {
    if (!dragTarget) return;
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        setDragTarget(null);
        return;
      }
      if (dragTarget === 'sv') latestBoxSvRef.current(e.clientX, e.clientY);
      else latestWheelRef.current(e.clientX, e.clientY, dragTarget);
    };
    const onUp = () => setDragTarget(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onUp);
    };
  }, [dragTarget]);

  const baseRgb = hsvToRgb(...hsv);
  const baseHex = rgbToHex(baseRgb);
  const coolEndHex = rgbToHex(applyTemperatureShift(baseRgb, -100));
  const warmEndHex = rgbToHex(applyTemperatureShift(baseRgb, 100));
  const activeHex = rgbToHex(color);
  const strokeHueLoHex = rgbToHex(hsvToRgb((hsv[0] + 342) % 360, clamp(hsv[1] * 0.9, 0, 1), clamp(hsv[2] * 0.88, 0.08, 1)));
  const strokeHueHiHex = rgbToHex(hsvToRgb((hsv[0] + 18) % 360, clamp(hsv[1] * 1.12, 0, 1), clamp(hsv[2] * 1.06, 0.08, 1)));
  const bristleVarBg = `linear-gradient(to right, ${activeHex}, ${coolEndHex} 45%, ${warmEndHex} 75%, ${strokeHueHiHex})`;
  const strokeVarBg = `linear-gradient(to right, ${activeHex}, ${strokeHueLoHex} 50%, ${strokeHueHiHex})`;
  const wetDryBg = 'linear-gradient(to right, #38bdf8, #8faec4 48%, #d4b98c 80%, #9a7445)';
  const stripHighlighted = colorToolsActive || oilBrushActive;

  const pureHueHex = rgbToHex(hsvToRgb(hsv[0], 1, 1));
  const satEndHex = rgbToHex(hsvToRgb(hsv[0], 1, Math.max(0.2, hsv[2])));
  const satStartHex = rgbToHex(hsvToRgb(hsv[0], 0, Math.max(0.2, hsv[2])));
  const briEndHex = rgbToHex(hsvToRgb(hsv[0], hsv[1], 1));

  const labLBg = `linear-gradient(to right, #000000, ${rgbToHex(labToRgb(50, lab[1], lab[2]))}, #ffffff)`;
  const labABg = `linear-gradient(to right, ${rgbToHex(labToRgb(lab[0], -100, lab[2]))}, ${rgbToHex(labToRgb(lab[0], 0, lab[2]))}, ${rgbToHex(labToRgb(lab[0], 100, lab[2]))})`;
  const labBBg = `linear-gradient(to right, ${rgbToHex(labToRgb(lab[0], lab[1], -100))}, ${rgbToHex(labToRgb(lab[0], lab[1], 0))}, ${rgbToHex(labToRgb(lab[0], lab[1], 100))})`;
  const modeLabel = panelMode === 'wheel' ? 'Wheel' : panelMode === 'lab' ? 'LAB' : 'HSB';

  const modeDropdownEl = (
    <div ref={modeMenuRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setModeMenuOpen((o) => !o)}
        aria-expanded={modeMenuOpen}
        title="Color picker mode & Value Lock"
        className={`h-[18px] px-1.5 rounded-md border text-[8.5px] font-semibold uppercase tracking-wide inline-flex items-center gap-0.5 cursor-pointer transition-colors ${
          valueLock
            ? 'bg-[#b45309]/30 border-[#fbbf24]/70 text-[#fde68a]'
            : modeMenuOpen
            ? 'bg-[#4584f3] border-[#8ab4ff] text-white'
            : 'bg-[#1e1e25] border-[#31313d] text-[#cfd2dc] hover:text-white hover:border-[#444454]'
        }`}
      >
        {valueLock && <Lock className="w-2.5 h-2.5 shrink-0" />}
        <span>{modeLabel}</span>
        <ChevronDown className={`w-2.5 h-2.5 shrink-0 transition-transform ${modeMenuOpen ? 'rotate-180' : ''}`} />
      </button>
      {modeMenuOpen && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute left-0 top-full mt-1 z-50 w-[142px] p-1 rounded-xl bg-[#1a1a22]/98 border border-[#363646] shadow-[0_12px_28px_rgba(0,0,0,0.82)] space-y-0.5"
        >
          {(
            [
              { id: 'hsb', label: 'HSB Sliders' },
              { id: 'wheel', label: 'Color Wheel' },
              { id: 'lab', label: 'LAB Sliders' },
            ] as const
          ).map((opt) => {
            const active = panelMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => selectPanelMode(opt.id)}
                className={`w-full h-[26px] px-2 rounded-lg text-[10.5px] font-medium flex items-center justify-between cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#4584f3] text-white'
                    : 'text-[#d8dce6] hover:bg-white/10'
                }`}
              >
                <span>{opt.label}</span>
                {active && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
              </button>
            );
          })}
          <div className="my-1 h-px bg-white/10" />
          <button
            type="button"
            onClick={() => {
              toggleValueLock();
            }}
            aria-pressed={valueLock}
            className={`w-full h-[26px] px-2 rounded-lg text-[10.5px] font-semibold flex items-center justify-between cursor-pointer transition-colors ${
              valueLock
                ? 'bg-[#b45309]/35 border border-[#fbbf24]/60 text-[#fde68a]'
                : 'text-[#d8dce6] hover:bg-white/10 border border-transparent'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              {valueLock ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3 opacity-75" />}
              <span>Value Lock</span>
            </span>
            <span className="text-[9px] font-mono tabular-nums">
              {valueLock ? `L${Math.round(lockedL)}` : 'Off'}
            </span>
          </button>
        </div>
      )}
    </div>
  );

  const hueRad = (hsv[0] * Math.PI) / 180;
  const hueMidR = (OUTER_R + INNER_R) / 2;
  const hueDotX = WHEEL_CENTER + Math.cos(hueRad) * hueMidR;
  const hueDotY = WHEEL_CENTER + Math.sin(hueRad) * hueMidR;

  const wheelPopover = wheelOpen ? (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className={`absolute left-0 top-full mt-1 z-40 ${
        isPhoneFloating ? 'w-[224px] p-2' : compact ? 'w-[244px] p-2' : 'w-[264px] p-2.5'
      } max-w-[calc(100vw-24px)] max-h-[calc(100dvh-96px)] overflow-y-auto studio-scroll bg-[#1c1c22]/96 border border-[#343440] rounded-xl shadow-[0_14px_36px_rgba(0,0,0,0.75)]`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="inline-grid grid-cols-2 gap-0.5 p-0.5 rounded-md bg-[#111115] border border-[#2a2a33]">
          {(['wheel', 'box'] as ColorPickerMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`px-2 py-0.5 rounded text-[9.5px] font-semibold uppercase tracking-wide cursor-pointer transition-colors ${
                mode === m ? 'bg-[#4584f3] text-white' : 'text-[#989aa6] hover:text-white'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <input
            type="text"
            aria-label="Pigment Hex"
            value={hexInput}
            onChange={(e) => {
              setHexInput(e.target.value);
              const parsed = hexToRgb(e.target.value);
              if (parsed) {
                setHsv(rgbToHsv(...parsed));
                setTempShift(0);
                lastOutRgbRef.current = parsed;
                onChange(parsed);
              }
            }}
            className="w-[62px] px-1.5 py-0.5 rounded bg-[#111115] border border-[#2c2c34] text-[9.5px] font-mono text-[#eceef2] focus:outline-none focus:border-[#4584f3]"
          />
          <button
            type="button"
            onClick={() => setWheelOpen(false)}
            aria-label="Close wheel"
            className="p-1 rounded bg-[#26262f] text-[#989aa6] hover:text-white cursor-pointer"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {mode === 'wheel' && (
          <div
            className="relative mx-auto shrink-0 touch-none select-none"
            style={{ width: WHEEL_SIZE, height: WHEEL_SIZE }}
          >
            <canvas
              ref={wheelCanvasRef}
              width={WHEEL_SIZE}
              height={WHEEL_SIZE}
              onPointerDown={(e) => {
                e.preventDefault();
                const rect = e.currentTarget.getBoundingClientRect();
                const px = ((e.clientX - rect.left) / (rect.width || WHEEL_SIZE)) * WHEEL_SIZE;
                const py = ((e.clientY - rect.top) / (rect.height || WHEEL_SIZE)) * WHEEL_SIZE;
                const dist = Math.hypot(px - WHEEL_CENTER, py - WHEEL_CENTER);
                if (dist >= INNER_R - 4) {
                  setDragTarget('wheelHue');
                  updateWheelFromPoint(e.clientX, e.clientY, 'wheelHue');
                } else {
                  setDragTarget('wheelSv');
                  updateWheelFromPoint(e.clientX, e.clientY, 'wheelSv');
                }
              }}
              className="block w-full h-full cursor-crosshair"
            />
            <div
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDragTarget('wheelSv');
                updateWheelFromPoint(e.clientX, e.clientY, 'wheelSv');
              }}
              className="absolute rounded-[3px] overflow-hidden border border-[#3a3a46] cursor-crosshair"
              style={{
                left: WHEEL_CENTER - BOX_HALF,
                top: WHEEL_CENTER - BOX_HALF,
                width: BOX_HALF * 2,
                height: BOX_HALF * 2,
                backgroundColor: pureHueHex,
              }}
            >
              <div
                className="absolute inset-0"
                style={{ background: 'linear-gradient(to right, #ffffff, transparent)' }}
              />
              <div
                className="absolute inset-0"
                style={{ background: 'linear-gradient(to top, #000000, transparent)' }}
              />
              <div
                className="absolute w-3 h-3 -ml-[6px] -mt-[6px] rounded-full border-2 border-white shadow-[0_0_2px_rgba(0,0,0,0.95)] pointer-events-none"
                style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%` }}
              />
            </div>
            <div
              className="absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow-[0_0_2px_rgba(0,0,0,0.95)] pointer-events-none"
              style={{ left: hueDotX, top: hueDotY, backgroundColor: pureHueHex }}
            />
          </div>
        )}

        {mode === 'box' && (
          <div
            ref={svRef}
            onPointerDown={(e) => {
              e.preventDefault();
              setDragTarget('sv');
              updateBoxSV(e.clientX, e.clientY);
            }}
            style={{ backgroundColor: pureHueHex, height: WHEEL_SIZE }}
            className="relative w-full rounded-lg overflow-hidden border border-[#343440] cursor-crosshair touch-none"
          >
            <div
              className="absolute inset-0"
              style={{ background: 'linear-gradient(to right, #ffffff, transparent)' }}
            />
            <div
              className="absolute inset-0"
              style={{ background: 'linear-gradient(to top, #000000, transparent)' }}
            />
            <div
              className="absolute w-3.5 h-3.5 -ml-[7px] -mt-[7px] rounded-full border-2 border-white shadow-[0_0_2px_rgba(0,0,0,0.9)] pointer-events-none"
              style={{ left: `${hsv[1] * 100}%`, top: `${(1 - hsv[2]) * 100}%` }}
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-8 gap-1 mt-2">
        {QUICK_SWATCHES.map((sw, idx) => (
          <button
            key={idx}
            type="button"
            aria-label={`Select swatch ${idx + 1}`}
            onClick={() => {
              commitRgbWithLock(sw);
            }}
            className="w-5 h-4 rounded border border-[#444452] hover:scale-110 transition-transform cursor-pointer"
            style={{ backgroundColor: rgbToHex(sw) }}
          />
        ))}
      </div>
    </div>
  ) : null;

  /* PHONE FLOATING FLEXIBLE COMPACT HSB CARD (Portrait & Landscape) */
  if (isPhoneFloating) {
    const isLandscapePhone = phoneMode === 'landscape';
    const defaultPosClass = isLandscapePhone ? 'top-1.5 left-[44px]' : 'top-1.5 left-1/2 -translate-x-1/2';
    const cardWidthClass = isLandscapePhone
      ? 'w-[min(352px,calc(100%-96px))]'
      : 'w-[min(276px,calc(100%-16px))]';

    return (
      <div
        ref={cardRef}
        onPointerDown={(e) => e.stopPropagation()}
        style={
          phonePos
            ? { left: phonePos.x, top: phonePos.y }
            : undefined
        }
        className={`absolute ${!phonePos ? defaultPosClass : ''} ${cardWidthClass} z-30 bg-[#16161b]/92 backdrop-blur-md border border-[#343442] rounded-xl px-2 py-1 shadow-[0_10px_28px_rgba(0,0,0,0.72)]`}
      >
        {/* Slim Drag Handle & Flexible Collapse Controls */}
        <div
          onPointerDown={startCardDrag}
          title="Drag HSB panel anywhere over canvas"
          className={`flex items-center justify-between gap-1.5 pb-1 mb-0.5 border-b border-[#252530] touch-none select-none ${
            draggingCard ? 'cursor-grabbing' : 'cursor-grab'
          }`}
        >
          <div className="flex items-center gap-1 min-w-0">
            <GripHorizontal className="w-3.5 h-3.5 text-[#7a7e8f] shrink-0" />
            <div onPointerDown={(e) => e.stopPropagation()} className="flex items-center gap-1">
              {modeDropdownEl}
              {onToggleGrayscalePreview && (
                <button
                  type="button"
                  onClick={onToggleGrayscalePreview}
                  aria-pressed={grayscalePreview}
                  title={grayscalePreview ? 'B&W Value Check: On (click to restore color)' : 'B&W Value Check (view artwork in grayscale)'}
                  className={`h-[18px] px-1.5 rounded-md border text-[8.5px] font-semibold uppercase tracking-wide inline-flex items-center gap-0.5 cursor-pointer transition-colors ${
                    grayscalePreview
                      ? 'bg-[#e8eaef] border-white text-[#121216] shadow-[0_0_8px_rgba(255,255,255,0.35)]'
                      : 'bg-[#1e1e25] border-[#31313d] text-[#cfd2dc] hover:text-white hover:border-[#444454]'
                  }`}
                >
                  <Contrast className="w-2.5 h-2.5 shrink-0" />
                  <span>B&amp;W</span>
                </button>
              )}
            </div>
            <span className="text-[9px] font-mono text-[#7c8090] truncate">
              {activeHex}
            </span>
          </div>
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="flex items-center gap-1 shrink-0"
          >
            {onToggleDirtyMode && (
              <button
                type="button"
                onClick={onToggleDirtyMode}
                aria-pressed={dirtyMode}
                title="Dirty Pick: sample multi-color paint patches from canvas or tray"
                className={`h-[17px] px-1.5 rounded text-[8.5px] font-semibold inline-flex items-center gap-1 cursor-pointer border transition-colors ${
                  dirtyMode
                    ? 'bg-[#3c2d23] border-[#e08b4f] text-[#ffe1c6]'
                    : 'bg-[#21212a] border-[#31313e] text-[#a5a9b8] hover:text-white'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-[2px] border border-white/40 shrink-0"
                  style={{
                    background:
                      dirtyMode && dirtyColors && dirtyColors.length >= 6
                        ? dirtyRibbonToGradient(dirtyColors)
                        : 'linear-gradient(90deg, #1b65cc 0%, #e68228 52%, #cf2c68 100%)',
                  }}
                />
                <span>Dirty</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setPhoneMixExpanded((v) => !v)}
              aria-expanded={phoneMixExpanded}
              title="Toggle Wet/Dry & Bristle/Stroke Color Jitter sliders"
              className={`h-[17px] px-1.5 rounded text-[8.5px] font-semibold inline-flex items-center gap-0.5 cursor-pointer border transition-colors ${
                phoneMixExpanded
                  ? 'bg-[#4584f3]/25 border-[#4584f3]/70 text-[#cfe0ff]'
                  : 'bg-[#21212a] border-[#31313e] text-[#a5a9b8] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-2.5 h-2.5" />
              <span>{phoneMixExpanded ? 'Less' : '+Mix'}</span>
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Collapse floating HSB panel"
                title="Hide HSB panel for full canvas view"
                className="w-[17px] h-[17px] rounded bg-[#21212a] hover:bg-[#2d2d39] border border-[#31313e] text-[#a5a9b8] hover:text-white inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Tiny Live Swatch + Wheel/Box Popover Trigger */}
          <button
            type="button"
            onClick={() => setWheelOpen((o) => !o)}
            aria-expanded={wheelOpen}
            title="Open / Close Color Wheel & Box"
            className={`w-[34px] py-1 px-0.5 rounded-lg border flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer transition-colors ${
              wheelOpen
                ? 'bg-[#252836] border-[#4584f3]'
                : 'bg-[#1e1e25] border-[#31313d] hover:border-[#444454]'
            }`}
          >
            <span
              className="w-5 h-5 rounded-full border border-[#eceef2]/85 shadow-inner"
              style={
                dirtyColors && dirtyColors.length >= 6
                  ? { background: dirtyRibbonToGradient(dirtyColors) }
                  : { backgroundColor: rgbToHex(color) }
              }
            />
            <span className="inline-flex items-center text-[7.5px] font-semibold text-[#cfd2dc] leading-none">
              {wheelOpen ? <ChevronUp className="w-2.5 h-2.5" /> : <ChevronDown className="w-2.5 h-2.5" />}
            </span>
          </button>

          {/* Mode-Switched Controls: HSB Sliders | Color Wheel | LAB Sliders + always-visible W/C */}
          <div className="flex-1 min-w-0">
            {panelMode === 'wheel' ? (
              <div className="flex items-center gap-2">
                <InlineColorWheel
                  hsv={hsv}
                  size={isLandscapePhone ? 96 : 112}
                  onChangeHsv={(next) => commitHsv(next)}
                />
                <div className="flex-1 min-w-0 space-y-1">
                  <InlineHsbSlider
                    shortLabel="W/C"
                    labelWidthClass="w-5"
                    ariaLabel="Cool to Warm Temperature Shift"
                    value={tempShift}
                    min={-100}
                    max={100}
                    centerZero
                    dense
                    onResetCenter={() => commitTempShift(0)}
                    background={`linear-gradient(to right, ${coolEndHex}, ${baseHex} 50%, ${warmEndHex})`}
                    onChange={commitTempShift}
                  />
                  <div className="text-[9px] font-mono tabular-nums text-[#8e93a4] px-0.5">
                    L* {Math.round(lab[0])} · {valueLock ? 'Locked' : 'Free'}
                  </div>
                </div>
              </div>
            ) : panelMode === 'lab' ? (
              <div
                className={`${
                  isLandscapePhone ? 'grid grid-cols-2 gap-x-2 gap-y-0.5' : 'space-y-0'
                }`}
              >
                <InlineHsbSlider
                  shortLabel="L*"
                  labelWidthClass="w-4"
                  ariaLabel="CIE Lightness"
                  value={Math.round(lab[0])}
                  min={0}
                  max={100}
                  dense
                  background={labLBg}
                  onChange={(L) => commitLab([L, labRef.current[1], labRef.current[2]], true)}
                />
                <InlineHsbSlider
                  shortLabel="a*"
                  labelWidthClass="w-4"
                  ariaLabel="CIE Green to Red"
                  value={Math.round(lab[1])}
                  min={-128}
                  max={127}
                  centerZero
                  dense
                  onResetCenter={() => commitLab([labRef.current[0], 0, labRef.current[2]])}
                  background={labABg}
                  onChange={(a) => commitLab([labRef.current[0], a, labRef.current[2]])}
                />
                <InlineHsbSlider
                  shortLabel="b*"
                  labelWidthClass="w-4"
                  ariaLabel="CIE Blue to Yellow"
                  value={Math.round(lab[2])}
                  min={-128}
                  max={127}
                  centerZero
                  dense
                  onResetCenter={() => commitLab([labRef.current[0], labRef.current[1], 0])}
                  background={labBBg}
                  onChange={(b) => commitLab([labRef.current[0], labRef.current[1], b])}
                />
                <InlineHsbSlider
                  shortLabel="W/C"
                  labelWidthClass="w-5"
                  ariaLabel="Cool to Warm Temperature Shift"
                  value={tempShift}
                  min={-100}
                  max={100}
                  centerZero
                  dense
                  onResetCenter={() => commitTempShift(0)}
                  background={`linear-gradient(to right, ${coolEndHex}, ${baseHex} 50%, ${warmEndHex})`}
                  onChange={commitTempShift}
                />
              </div>
            ) : (
              <div
                className={`${
                  isLandscapePhone ? 'grid grid-cols-2 gap-x-2 gap-y-0.5' : 'space-y-0'
                }`}
              >
                <InlineHsbSlider
                  shortLabel="H"
                  labelWidthClass="w-3.5"
                  ariaLabel="Hue"
                  value={Math.round(hsv[0])}
                  min={0}
                  max={359}
                  suffix="°"
                  dense
                  background="linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)"
                  onChange={(h) => commitHsv([h, hsv[1], hsv[2]])}
                />
                <InlineHsbSlider
                  shortLabel="S"
                  labelWidthClass="w-3.5"
                  ariaLabel="Saturation"
                  value={Math.round(hsv[1] * 100)}
                  min={0}
                  max={100}
                  suffix="%"
                  dense
                  background={`linear-gradient(to right, ${satStartHex}, ${satEndHex})`}
                  onChange={(s) => commitHsv([hsv[0], s / 100, hsv[2]])}
                />
                <InlineHsbSlider
                  shortLabel="B"
                  labelWidthClass="w-3.5"
                  ariaLabel="Brightness"
                  value={Math.round(hsv[2] * 100)}
                  min={0}
                  max={100}
                  suffix="%"
                  dense
                  background={`linear-gradient(to right, #000000, ${briEndHex})`}
                  onChange={(b) => commitHsv([hsv[0], hsv[1], b / 100], true)}
                />
                <InlineHsbSlider
                  shortLabel="W/C"
                  labelWidthClass="w-5"
                  ariaLabel="Cool to Warm Temperature Shift"
                  value={tempShift}
                  min={-100}
                  max={100}
                  centerZero
                  dense
                  onResetCenter={() => commitTempShift(0)}
                  background={`linear-gradient(to right, ${coolEndHex}, ${baseHex} 50%, ${warmEndHex})`}
                  onChange={commitTempShift}
                />
              </div>
            )}
          </div>
        </div>

        {/* Optional Collapsible Wet/Dry & Color Variation Micro-Strip */}
        {phoneMixExpanded && (
          <div
            className={`mt-1 pt-1 border-t grid grid-cols-2 gap-x-2 transition-colors ${
              stripHighlighted ? 'border-[#4584f3]/45' : 'border-[#25252e]'
            }`}
          >
            <div className="col-span-2">
              <InlineHsbSlider
                shortLabel="Wet/Dry"
                labelWidthClass="w-9"
                ariaLabel="Wet to Dry Paint Consistency"
                value={dry}
                min={0}
                max={100}
                suffix="%"
                dense
                background={wetDryBg}
                onChange={onChangeDry}
              />
            </div>
            <InlineHsbSlider
              shortLabel="Bristle"
              labelWidthClass="w-8"
              ariaLabel="Per-Bristle Color Variation (All Brushes & Lasso)"
              value={bristleColorVar}
              min={0}
              max={100}
              suffix="%"
              dense
              background={bristleVarBg}
              onChange={onChangeBristleColorVar}
            />
            <InlineHsbSlider
              shortLabel="Stroke"
              labelWidthClass="w-8"
              ariaLabel="Per-Stroke Color Variation (All Brushes & Lasso)"
              value={strokeColorVar}
              min={0}
              max={100}
              suffix="%"
              dense
              background={strokeVarBg}
              onChange={onChangeStrokeColorVar}
            />
          </div>
        )}

        {wheelPopover}
      </div>
    );
  }

  return (
    <div className={`bg-[#16161b] border-b border-[#292931] shrink-0 z-30 ${compact ? 'px-2 py-1' : 'px-2.5 py-1.5'}`}>
      <div className="relative max-w-3xl mx-auto">
        <div className={`flex items-center ${compact ? 'gap-2' : 'gap-2.5'}`}>
          {/* Collapsed Trigger: Live Color Swatch + Wheel/Box Popover + Optional Dirty Pick Toggle */}
          <div className="flex flex-col items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setWheelOpen((o) => !o)}
              aria-expanded={wheelOpen}
              title="Open / Close Color Wheel & Box (stays open while painting)"
              className={`${compact ? 'w-[44px] py-1 px-1 rounded-lg gap-0.5' : 'w-[54px] py-1.5 px-1 rounded-xl gap-1'} border flex flex-col items-center justify-center shrink-0 cursor-pointer transition-colors ${
                wheelOpen
                  ? 'bg-[#252836] border-[#4584f3]'
                  : 'bg-[#1e1e25] border-[#31313d] hover:border-[#444454]'
              }`}
            >
              <span
                className={`${compact ? 'w-6 h-6 border' : 'w-8 h-8 border-2'} rounded-full border-[#eceef2]/85 shadow-inner`}
                style={
                  dirtyColors && dirtyColors.length >= 6
                    ? { background: dirtyRibbonToGradient(dirtyColors) }
                    : { backgroundColor: rgbToHex(color) }
                }
              />
              <span className={`inline-flex items-center gap-0.5 ${compact ? 'text-[8.5px]' : 'text-[9px]'} font-semibold text-[#cfd2dc] leading-none`}>
                <span>Wheel</span>
                {wheelOpen ? <ChevronUp className="w-2.5 h-2.5" /> : <ChevronDown className="w-2.5 h-2.5" />}
              </span>
            </button>
            {onToggleDirtyMode && (
              <button
                type="button"
                onClick={onToggleDirtyMode}
                aria-pressed={dirtyMode}
                title="Dirty Pick: sample multi-color paint patches from the canvas or Mix Tray onto your bristles"
                className={`${compact ? 'w-[44px] h-[18px] text-[8.5px]' : 'w-[54px] h-[20px] text-[9px]'} rounded-md border font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                  dirtyMode
                    ? 'bg-[#3c2d23] border-[#e08b4f] text-[#ffe1c6]'
                    : 'bg-[#1e1e25] border-[#31313d] text-[#a6aab8] hover:text-white'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-[2px] border border-white/40 shrink-0"
                  style={{
                    background:
                      dirtyMode && dirtyColors && dirtyColors.length >= 6
                        ? dirtyRibbonToGradient(dirtyColors)
                        : 'linear-gradient(90deg, #1b65cc 0%, #e68228 52%, #cf2c68 100%)',
                  }}
                />
                <span>Dirty</span>
              </button>
            )}
            {modeDropdownEl}
            {onToggleGrayscalePreview && (
              <button
                type="button"
                onClick={onToggleGrayscalePreview}
                aria-pressed={grayscalePreview}
                title={grayscalePreview ? 'B&W Value Check: On (click to restore color)' : 'B&W Value Check (view artwork in grayscale)'}
                className={`${compact ? 'w-[44px] h-[18px] text-[8.5px]' : 'w-[54px] h-[20px] text-[9px]'} rounded-md border font-semibold uppercase tracking-wide inline-flex items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                  grayscalePreview
                    ? 'bg-[#e8eaef] border-white text-[#121216] shadow-[0_0_10px_rgba(255,255,255,0.38)]'
                    : 'bg-[#1e1e25] border-[#31313d] text-[#cfd2dc] hover:text-white hover:border-[#444454]'
                }`}
              >
                <Contrast className="w-2.5 h-2.5 shrink-0" />
                <span>B&amp;W</span>
              </button>
            )}
          </div>

          {/* Mode-Switched Controls: HSB Sliders | Color Wheel | LAB Sliders + Cool <-> Warm */}
          <div className="flex-1 min-w-0">
            {panelMode === 'wheel' ? (
              <div className="flex items-center gap-3">
                <InlineColorWheel
                  hsv={hsv}
                  size={compact ? 104 : 118}
                  onChangeHsv={(next) => commitHsv(next)}
                />
                <div className="flex-1 min-w-0 space-y-1">
                  <InlineHsbSlider
                    shortLabel="W/C"
                    ariaLabel="Cool to Warm Temperature Shift"
                    value={tempShift}
                    min={-100}
                    max={100}
                    centerZero
                    compact={compact}
                    onResetCenter={() => commitTempShift(0)}
                    background={`linear-gradient(to right, ${coolEndHex}, ${baseHex} 50%, ${warmEndHex})`}
                    onChange={commitTempShift}
                  />
                  <div className="flex items-center justify-between gap-2 px-0.5 text-[9.5px] font-mono tabular-nums text-[#989ca9]">
                    <span>{activeHex.toUpperCase()}</span>
                    <span className={valueLock ? 'text-[#fde68a]' : ''}>
                      L* {Math.round(lab[0])}{valueLock ? ' Locked' : ''}
                    </span>
                  </div>
                </div>
              </div>
            ) : panelMode === 'lab' ? (
              <div className="space-y-0">
                <InlineHsbSlider
                  shortLabel="L*"
                  ariaLabel="CIE Lightness"
                  value={Math.round(lab[0])}
                  min={0}
                  max={100}
                  compact={compact}
                  background={labLBg}
                  onChange={(L) => commitLab([L, labRef.current[1], labRef.current[2]], true)}
                />
                <InlineHsbSlider
                  shortLabel="a*"
                  ariaLabel="CIE Green to Red"
                  value={Math.round(lab[1])}
                  min={-128}
                  max={127}
                  centerZero
                  compact={compact}
                  onResetCenter={() => commitLab([labRef.current[0], 0, labRef.current[2]])}
                  background={labABg}
                  onChange={(a) => commitLab([labRef.current[0], a, labRef.current[2]])}
                />
                <InlineHsbSlider
                  shortLabel="b*"
                  ariaLabel="CIE Blue to Yellow"
                  value={Math.round(lab[2])}
                  min={-128}
                  max={127}
                  centerZero
                  compact={compact}
                  onResetCenter={() => commitLab([labRef.current[0], labRef.current[1], 0])}
                  background={labBBg}
                  onChange={(b) => commitLab([labRef.current[0], labRef.current[1], b])}
                />
                <InlineHsbSlider
                  shortLabel="W/C"
                  ariaLabel="Cool to Warm Temperature Shift"
                  value={tempShift}
                  min={-100}
                  max={100}
                  centerZero
                  compact={compact}
                  onResetCenter={() => commitTempShift(0)}
                  background={`linear-gradient(to right, ${coolEndHex}, ${baseHex} 50%, ${warmEndHex})`}
                  onChange={commitTempShift}
                />
              </div>
            ) : (
              <div className="space-y-0">
                <InlineHsbSlider
                  shortLabel="H"
                  ariaLabel="Hue"
                  value={Math.round(hsv[0])}
                  min={0}
                  max={359}
                  suffix="°"
                  compact={compact}
                  background="linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)"
                  onChange={(h) => commitHsv([h, hsv[1], hsv[2]])}
                />
                <InlineHsbSlider
                  shortLabel="S"
                  ariaLabel="Saturation"
                  value={Math.round(hsv[1] * 100)}
                  min={0}
                  max={100}
                  suffix="%"
                  compact={compact}
                  background={`linear-gradient(to right, ${satStartHex}, ${satEndHex})`}
                  onChange={(s) => commitHsv([hsv[0], s / 100, hsv[2]])}
                />
                <InlineHsbSlider
                  shortLabel="B"
                  ariaLabel="Brightness"
                  value={Math.round(hsv[2] * 100)}
                  min={0}
                  max={100}
                  suffix="%"
                  compact={compact}
                  background={`linear-gradient(to right, #000000, ${briEndHex})`}
                  onChange={(b) => commitHsv([hsv[0], hsv[1], b / 100], true)}
                />
                <InlineHsbSlider
                  shortLabel="W/C"
                  ariaLabel="Cool to Warm Temperature Shift"
                  value={tempShift}
                  min={-100}
                  max={100}
                  centerZero
                  compact={compact}
                  onResetCenter={() => commitTempShift(0)}
                  background={`linear-gradient(to right, ${coolEndHex}, ${baseHex} 50%, ${warmEndHex})`}
                  onChange={commitTempShift}
                />
              </div>
            )}
          </div>
        </div>

        {/* Unified Cross-Tool Pigment & Wet-to-Dry Quick Strip */}
        <div
          className={`${compact ? 'mt-0.5 pt-0.5' : 'mt-1 pt-0.5'} border-t grid grid-cols-2 sm:grid-cols-3 gap-x-2 transition-colors ${
            stripHighlighted ? 'border-[#4584f3]/45' : 'border-[#25252e]'
          }`}
        >
          <div className="col-span-2 sm:col-span-1">
            <InlineHsbSlider
              shortLabel="Wet/Dry"
              labelWidthClass="w-11"
              ariaLabel="Wet to Dry Paint Consistency"
              value={dry}
              min={0}
              max={100}
              suffix="%"
              compact={compact}
              background={wetDryBg}
              onChange={onChangeDry}
            />
          </div>
          <InlineHsbSlider
            shortLabel="Bristle"
            labelWidthClass="w-10"
            ariaLabel="Per-Bristle Color Variation (All Brushes & Lasso)"
            value={bristleColorVar}
            min={0}
            max={100}
            suffix="%"
            compact={compact}
            background={bristleVarBg}
            onChange={onChangeBristleColorVar}
          />
          <InlineHsbSlider
            shortLabel="Stroke"
            labelWidthClass="w-10"
            ariaLabel="Per-Stroke Color Variation (All Brushes & Lasso)"
            value={strokeColorVar}
            min={0}
            max={100}
            suffix="%"
            compact={compact}
            background={strokeVarBg}
            onChange={onChangeStrokeColorVar}
          />
        </div>

        {/* Non-blocking Floating Wheel / Box Popover: stays open so users can select color AND paint at the same time */}
        {wheelPopover}
      </div>
    </div>
  );
};

interface LightPositionPadProps {
  x: number;
  y: number;
  compact?: boolean;
  onChange: (x: number, y: number) => void;
}

export const LightPositionPad: React.FC<LightPositionPadProps> = ({
  x,
  y,
  compact = false,
  onChange,
}) => {
  const padRef = useRef<HTMLDivElement>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const clampedX = clamp(Math.round(Number.isFinite(x) ? x : 24), 0, 100);
  const clampedY = clamp(Math.round(Number.isFinite(y) ? y : 24), 0, 100);

  const updateFromClient = (clientX: number, clientY: number) => {
    if (!padRef.current) return;
    const rect = padRef.current.getBoundingClientRect();
    const nx = clamp(Math.round(((clientX - rect.left) / (rect.width || 100)) * 100), 0, 100);
    const ny = clamp(Math.round(((clientY - rect.top) / (rect.height || 100)) * 100), 0, 100);
    onChange(nx, ny);
  };

  const latestUpdateRef = useRef(updateFromClient);
  latestUpdateRef.current = updateFromClient;

  const endDrag = (pointerId?: number) => {
    if (
      pointerId !== undefined &&
      activePointerIdRef.current !== null &&
      activePointerIdRef.current !== pointerId
    ) {
      return;
    }
    const pid = activePointerIdRef.current;
    activePointerIdRef.current = null;
    if (pid !== null && padRef.current) {
      try {
        if (padRef.current.hasPointerCapture?.(pid)) {
          padRef.current.releasePointerCapture(pid);
        }
      } catch {}
    }
    setDragging(false);
  };

  useEffect(() => {
    if (!dragging) return;
    const onWinMove = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        endDrag(e.pointerId);
        return;
      }
      latestUpdateRef.current(e.clientX, e.clientY);
    };
    const onWinUp = (e: PointerEvent) => {
      if (activePointerIdRef.current !== e.pointerId) return;
      endDrag(e.pointerId);
    };
    const onBlur = () => endDrag();
    window.addEventListener('pointermove', onWinMove);
    window.addEventListener('pointerup', onWinUp);
    window.addEventListener('pointercancel', onWinUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointermove', onWinMove);
      window.removeEventListener('pointerup', onWinUp);
      window.removeEventListener('pointercancel', onWinUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [dragging]);

  return (
    <div className="py-1.5">
      <div
        ref={padRef}
        role="group"
        aria-label="Studio Lamp Light Position"
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          activePointerIdRef.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          setDragging(true);
          updateFromClient(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          if (e.pointerType === 'mouse' && e.buttons === 0) {
            endDrag(e.pointerId);
            return;
          }
          updateFromClient(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          endDrag(e.pointerId);
        }}
        onPointerCancel={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          e.stopPropagation();
          endDrag(e.pointerId);
        }}
        onLostPointerCapture={(e) => {
          if (activePointerIdRef.current !== e.pointerId) return;
          endDrag(e.pointerId);
        }}
        onDoubleClick={() => onChange(24, 24)}
        title="Drag to move studio spotlight over canvas · Double-click to reset Top-Left"
        className={`relative w-full ${
          compact ? 'h-[104px]' : 'h-[118px]'
        } rounded-lg bg-[#1b1b21] border border-[#32323d] overflow-hidden touch-none select-none ${
          dragging ? 'cursor-grabbing border-[#f3c95b]/70' : 'cursor-crosshair hover:border-[#444454]'
        }`}
      >
        {/* Warm studio spotlight beam preview */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(circle at ${clampedX}% ${clampedY}%, rgba(243, 201, 91, 0.24) 0%, rgba(243, 201, 91, 0.06) 36%, rgba(16, 16, 20, 0.2) 78%)`,
          }}
        />
        {/* Crosshair guides */}
        <div className="absolute inset-y-0 left-1/2 w-px bg-[#343440] pointer-events-none" />
        <div className="absolute inset-x-0 top-1/2 h-px bg-[#343440] pointer-events-none" />
        {/* Header labels inside pad matching reference */}
        <div className="absolute top-1.5 left-2 right-2 flex items-center justify-between pointer-events-none">
          <span className="text-[11px] font-medium text-[#b8bac4]">Light Position</span>
          <span className="text-[9.5px] font-mono tabular-nums text-[#8d909c]">
            {clampedX}%, {clampedY}%
          </span>
        </div>
        {/* Draggable gold lamp handle */}
        <div
          className={`absolute w-[16px] h-[16px] -ml-[8px] -mt-[8px] rounded-full bg-[#f3c95b] border-2 border-[#fff4cf] shadow-[0_0_10px_rgba(243,201,91,0.75)] pointer-events-none transition-transform duration-75 ${
            dragging ? 'scale-120' : ''
          }`}
          style={{ left: `${clampedX}%`, top: `${clampedY}%` }}
        />
      </div>
    </div>
  );
};

