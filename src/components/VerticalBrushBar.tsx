import React, { useEffect, useRef, useState } from 'react';
import { Pipette } from 'lucide-react';
import { clamp } from '../engine/gouacheEngine';

interface VerticalTrackProps {
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  suffix?: string;
  heightClass: string;
  onChange: (v: number) => void;
}

const VerticalSliderTrack: React.FC<VerticalTrackProps> = ({
  ariaLabel,
  value,
  min,
  max,
  suffix = '%',
  heightClass,
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const ratio = max > min ? clamp((value - min) / (max - min), 0, 1) : 0;
  const topPct = (1 - ratio) * 100;

  useEffect(() => {
    if (!dragging) return;
    const onBlur = () => {
      pointerIdRef.current = null;
      setDragging(false);
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, [dragging]);

  const updateFromY = (clientY: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const r = 1 - clamp((clientY - rect.top) / (rect.height || 100), 0, 1);
    const next = clamp(Math.round(min + r * (max - min)), min, max);
    onChange(next);
  };

  return (
    <div className="relative flex items-center justify-center">
      {dragging && (
        <div className="pointer-events-none absolute left-full ml-2.5 px-2 py-1 rounded-md bg-[#18181d] border border-[#3a3a46] shadow-lg whitespace-nowrap z-30">
          <div className="text-[9px] uppercase tracking-wider text-[#989aa6]">{ariaLabel}</div>
          <div className="text-[12px] font-mono tabular-nums font-semibold text-white">
            {value}
            {suffix}
          </div>
        </div>
      )}

      <div
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-orientation="vertical"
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
          updateFromY(e.clientY);
        }}
        onPointerMove={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          if (e.pointerType === 'mouse' && e.buttons === 0) {
            pointerIdRef.current = null;
            setDragging(false);
            return;
          }
          updateFromY(e.clientY);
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
        onLostPointerCapture={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          pointerIdRef.current = null;
          setDragging(false);
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 5 : 1;
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(clamp(value + step, min, max));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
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
        className={`relative w-[34px] ${heightClass} py-2 flex items-center justify-center touch-none select-none cursor-ns-resize`}
      >
        <div
          ref={trackRef}
          className="relative w-[18px] h-full rounded-[6px] bg-[#2a2a32] border border-[#3a3a45] overflow-visible"
        >
          {/* Active lower fill */}
          <div
            className="absolute bottom-0 left-0 right-0 rounded-b-[5px] bg-[#4584f3]/25 pointer-events-none"
            style={{ height: `${(ratio * 100).toFixed(1)}%` }}
          />
          {/* Procreate-style horizontal thumb bar */}
          <div
            className={`absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-[24px] h-[11px] rounded-[3px] border shadow-[0_1px_4px_rgba(0,0,0,0.75)] pointer-events-none transition-colors ${
              dragging
                ? 'bg-[#eceef2] border-[#4584f3]'
                : 'bg-[#9497a4] border-[#1d1d24] hover:bg-[#b8bac5]'
            }`}
            style={{ top: `${topPct.toFixed(2)}%` }}
          />
        </div>
      </div>
    </div>
  );
};

interface VerticalBrushBarProps {
  visible: boolean;
  brushSize: number;
  opacity: number;
  eyedropperActive: boolean;
  compactPhone?: boolean;
  compactLandscape?: boolean;
  onChangeBrushSize: (size: number) => void;
  onChangeOpacity: (opacity: number) => void;
  onToggleEyedropper: () => void;
}

export const VerticalBrushBar: React.FC<VerticalBrushBarProps> = ({
  visible,
  brushSize,
  opacity,
  eyedropperActive,
  compactPhone = false,
  compactLandscape = false,
  onChangeBrushSize,
  onChangeOpacity,
  onToggleEyedropper,
}) => {
  if (!visible) return null;

  return (
    <aside
      aria-label="Vertical Brush Size and Opacity Controls"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      style={{
        left: compactPhone || compactLandscape ? 'max(6px, env(safe-area-inset-left, 0px))' : undefined,
      }}
      className={`absolute ${
        compactLandscape
          ? 'top-[68%] -translate-y-1/2 py-1 px-0.5 rounded-[10px] gap-0.5'
          : compactPhone
          ? 'top-[58%] -translate-y-1/2 py-1.5 px-0.5 rounded-[10px] gap-1'
          : 'left-2 top-1/2 -translate-y-1/2 py-2 px-1 rounded-[12px] gap-2'
      } z-20 bg-[#16161b]/80 backdrop-blur-md border border-white/12 shadow-[0_10px_28px_rgba(0,0,0,0.58)] flex flex-col items-center touch-none select-none`}
    >
      <div className="flex flex-col items-center gap-0.5">
        <VerticalSliderTrack
          ariaLabel="Brush Size"
          value={brushSize}
          min={1}
          max={25}
          suffix="%"
          heightClass={compactLandscape ? 'h-[52px]' : compactPhone ? 'h-[72px]' : 'h-[104px] sm:h-[124px]'}
          onChange={onChangeBrushSize}
        />
        <span className="text-[8.5px] font-mono tabular-nums text-[#a5a8b5] leading-none">
          {brushSize}%
        </span>
      </div>

      {/* Middle Modify / Quick Pick Square (inspired by Procreate left sidebar) */}
      <button
        type="button"
        onClick={onToggleEyedropper}
        title={eyedropperActive ? 'Return to Brush' : 'Quick Color Pick (Eyedropper)'}
        aria-label="Quick Color Pick"
        aria-pressed={eyedropperActive}
        className={`${compactLandscape ? 'w-[20px] h-[20px]' : compactPhone ? 'w-[22px] h-[22px]' : 'w-[24px] h-[24px]'} rounded-[6px] border flex items-center justify-center cursor-pointer transition-colors ${
          eyedropperActive
            ? 'bg-[#4584f3] border-[#7ab0ff] text-white'
            : 'bg-[#25252d] border-[#525464] text-[#cfd2dc] hover:text-white hover:border-[#8c8f9e]'
        }`}
      >
        <Pipette className="w-3 h-3" />
      </button>

      <div className="flex flex-col items-center gap-0.5">
        <VerticalSliderTrack
          ariaLabel="Brush Opacity"
          value={opacity}
          min={5}
          max={100}
          suffix="%"
          heightClass={compactLandscape ? 'h-[52px]' : compactPhone ? 'h-[72px]' : 'h-[104px] sm:h-[124px]'}
          onChange={onChangeOpacity}
        />
        <span className="text-[8.5px] font-mono tabular-nums text-[#a5a8b5] leading-none">
          {opacity}%
        </span>
      </div>
    </aside>
  );
};
