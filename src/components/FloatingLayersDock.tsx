import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CornerDownRight,
  Droplets,
  Eye,
  EyeOff,
  Grid2x2,
  GripHorizontal,
  Layers,
  Lock,
  Pin,
  PinOff,
  Plus,
  Trash2,
  Unlock,
} from 'lucide-react';
import { LayerMeta } from '../types/studio';
import { clamp } from '../engine/gouacheEngine';
import { SliderControl } from './BrushStudioControls';

const LAYERS_DOCK_POS_KEY = 'gouache_layers_dock_pos_v1';

function readStoredDockPos(): { x: number; y: number } | null {
  try {
    const raw = window.localStorage.getItem(LAYERS_DOCK_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
    if (typeof parsed.x === 'number' && Number.isFinite(parsed.x) && typeof parsed.y === 'number' && Number.isFinite(parsed.y)) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {}
  return null;
}

function writeStoredDockPos(pos: { x: number; y: number } | null): void {
  try {
    if (!pos) {
      window.localStorage.removeItem(LAYERS_DOCK_POS_KEY);
    } else {
      window.localStorage.setItem(LAYERS_DOCK_POS_KEY, JSON.stringify({ x: Math.round(pos.x), y: Math.round(pos.y) }));
    }
  } catch {}
}

interface FloatingLayersDockProps {
  layers: LayerMeta[];
  activeLayerId: string;
  paperVisible: boolean;
  canvasTextureEnabled?: boolean;
  canvasTextureScale?: number;
  wetPaper?: boolean;
  paperUnderpaint?: number;
  paperUnderpaintColor?: string;
  activeColorHex?: string;
  layerCanvasesRef: React.MutableRefObject<Map<string, HTMLCanvasElement>>;
  thumbVersion: number;
  docW: number;
  docH: number;
  visible: boolean;
  defaultTopOffset?: number;
  anchorBottom?: boolean;
  compactLandscape?: boolean;
  onHideDock: () => void;
  onSelectLayer: (id: string) => void;
  onAddLayer: () => void;
  onDeleteLayer: (id: string) => void;
  onToggleVisible: (id: string) => void;
  onToggleClipped: (id: string) => void;
  onToggleLockAlpha: (id: string) => void;
  onChangeOpacity: (id: string, opacity: number) => void;
  onMoveLayer: (id: string, dir: 'up' | 'down') => void;
  onMergeDown: (id: string) => void;
  onTogglePaper: () => void;
  onToggleCanvasTexture?: () => void;
  onChangeCanvasTextureScale?: (scale: number) => void;
  onToggleWetPaper?: () => void;
  onChangePaperUnderpaint?: (strength: number) => void;
  onChangePaperUnderpaintColor?: (hex: string) => void;
}

interface LayerThumbCanvasProps {
  layerId: string;
  layerCanvasesRef: React.MutableRefObject<Map<string, HTMLCanvasElement>>;
  thumbVersion: number;
  docW: number;
  docH: number;
  visible: boolean;
  isActive: boolean;
  layerIndex: number;
}

const LayerThumbCanvas: React.FC<LayerThumbCanvasProps> = React.memo(
  ({ layerId, layerCanvasesRef, thumbVersion, docW, docH, visible, isActive, layerIndex }) => {
    const thumbRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
      if (!visible) return;
      let rafId: number | null = null;
      const delayMs = isActive ? 45 : 220 + Math.min(layerIndex, 8) * 45;
      const timerId = window.setTimeout(() => {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          const out = thumbRef.current;
          if (!out) return;
          const ctx = out.getContext('2d');
          if (!ctx) return;

          const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);
          const S = Math.round(44 * dpr);
          if (out.width !== S) out.width = S;
          if (out.height !== S) out.height = S;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'low';
          ctx.clearRect(0, 0, S, S);

          const src = layerCanvasesRef.current.get(layerId);
          if (!src || docW <= 0 || docH <= 0) return;

          const scale = Math.min(S / docW, S / docH);
          const dw = docW * scale;
          const dh = docH * scale;
          const dx = (S - dw) / 2;
          const dy = (S - dh) / 2;
          ctx.drawImage(src, 0, 0, docW, docH, dx, dy, dw, dh);
        });
      }, delayMs);
      return () => {
        window.clearTimeout(timerId);
        if (rafId !== null) cancelAnimationFrame(rafId);
      };
    }, [layerId, layerCanvasesRef, thumbVersion, docW, docH, visible, isActive, layerIndex]);

    return (
      <canvas ref={thumbRef} width={88} height={88} className="block w-full h-full pointer-events-none" />
    );
  }
);
LayerThumbCanvas.displayName = 'LayerThumbCanvas';

export const FloatingLayersDock: React.FC<FloatingLayersDockProps> = ({
  layers,
  activeLayerId,
  paperVisible,
  canvasTextureEnabled = true,
  canvasTextureScale = 100,
  wetPaper = false,
  paperUnderpaint = 0,
  paperUnderpaintColor = '#d9a441',
  activeColorHex,
  layerCanvasesRef,
  thumbVersion,
  docW,
  docH,
  visible,
  defaultTopOffset = 12,
  anchorBottom = false,
  compactLandscape = false,
  onHideDock,
  onSelectLayer,
  onAddLayer,
  onDeleteLayer,
  onToggleVisible,
  onToggleClipped,
  onToggleLockAlpha,
  onChangeOpacity,
  onMoveLayer,
  onMergeDown,
  onTogglePaper,
  onToggleCanvasTexture,
  onChangeCanvasTextureScale,
  onToggleWetPaper,
  onChangePaperUnderpaint,
  onChangePaperUnderpaintColor,
}) => {
  const dockRef = useRef<HTMLDivElement>(null);
  const gripRef = useRef<HTMLDivElement>(null);
  const [pinned, setPinned] = useState(false);
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  const [isDragging, setIsDragging] = useState(false);

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [textureOpen, setTextureOpen] = useState(false);
  const [popoverAlign, setPopoverAlign] = useState<{ side: 'left' | 'right'; shiftX: number; shiftY: number }>({
    side: 'left',
    shiftX: 0,
    shiftY: 0,
  });
  const posRef = useRef<{ x: number; y: number } | null>(readStoredDockPos());
  const dragStateRef = useRef<{
    pointerId: number;
    captureEl: HTMLElement | null;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
    fromGrip: boolean;
    pw: number;
    ph: number;
    ew: number;
    eh: number;
  } | null>(null);
  const rafMoveRef = useRef<number>(0);
  const pendingCoordsRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);

  const safeInsetsRef = useRef<{ top: number; right: number; bottom: number; left: number }>({
    top: 8,
    right: 8,
    bottom: 10,
    left: 8,
  });
  const insetsMeasuredRef = useRef(false);

  const measureSafeInsets = useCallback((force = false) => {
    if (typeof document === 'undefined') return safeInsetsRef.current;
    if (insetsMeasuredRef.current && !force) return safeInsetsRef.current;
    const probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;visibility:hidden;pointer-events:none;top:0;left:0;width:0;height:0;' +
      'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';
    document.body.appendChild(probe);
    const cs = window.getComputedStyle(probe);
    const next = {
      top: Math.max(8, Math.ceil(parseFloat(cs.paddingTop) || 0) + 6),
      right: Math.max(8, Math.ceil(parseFloat(cs.paddingRight) || 0) + 6),
      bottom: Math.max(10, Math.ceil(parseFloat(cs.paddingBottom) || 0) + 8),
      left: Math.max(8, Math.ceil(parseFloat(cs.paddingLeft) || 0) + 6),
    };
    probe.remove();
    safeInsetsRef.current = next;
    insetsMeasuredRef.current = true;
    return next;
  }, []);

  const computePopoverAlign = useCallback((x: number, y: number, pw: number, ph: number, ew: number) => {
    const ins = safeInsetsRef.current;
    const POP_W = 228;
    const POP_H = 264;
    const GAP = 8;
    const preferLeft = x >= (pw - ew) * 0.5;
    let side: 'left' | 'right' = preferLeft ? 'left' : 'right';
    if (side === 'left' && x - GAP - POP_W < ins.left && pw - (x + ew + GAP) >= POP_W + ins.right) {
      side = 'right';
    } else if (side === 'right' && x + ew + GAP + POP_W > pw - ins.right && x - GAP >= POP_W + ins.left) {
      side = 'left';
    }

    let shiftX = 0;
    if (side === 'left') {
      const popLeft = x - GAP - POP_W;
      if (popLeft < ins.left) shiftX = ins.left - popLeft;
    } else {
      const popRight = x + ew + GAP + POP_W;
      if (popRight > pw - ins.right) shiftX = pw - ins.right - popRight;
    }

    let shiftY = 0;
    if (ph > POP_H + ins.top + ins.bottom && y + POP_H > ph - ins.bottom) {
      shiftY = ph - ins.bottom - (y + POP_H);
    }

    setPopoverAlign((prev) =>
      prev.side === side && prev.shiftX === Math.round(shiftX) && prev.shiftY === Math.round(shiftY)
        ? prev
        : { side, shiftX: Math.round(shiftX), shiftY: Math.round(shiftY) }
    );
  }, []);

  const applyTransform = useCallback(
    (x: number, y: number, pw?: number, ph?: number, ew?: number) => {
      const el = dockRef.current;
      if (!el) return;
      el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      if (typeof pw === 'number' && pw > 0 && typeof ph === 'number' && ph > 0) {
        computePopoverAlign(x, y, pw, ph, ew ?? (el.offsetWidth || 62));
      }
    },
    [computePopoverAlign]
  );

  // Cancel any non-grip drag immediately whenever pinned becomes true
  useEffect(() => {
    if (pinned) {
      const ds = dragStateRef.current;
      if (ds && !ds.fromGrip) {
        dragStateRef.current = null;
        setIsDragging(false);
        try {
          if (ds.captureEl?.hasPointerCapture?.(ds.pointerId)) {
            ds.captureEl.releasePointerCapture(ds.pointerId);
          }
        } catch {}
      }
    }
  }, [pinned]);

  // Auto-close Layer Options / Canvas Texture popovers as soon as the user touches/clicks outside the dock
  useEffect(() => {
    if (!optionsOpen && !textureOpen) return;
    const onOutsidePointerDown = (e: PointerEvent) => {
      if (dockRef.current && e.target instanceof Node && !dockRef.current.contains(e.target)) {
        setOptionsOpen(false);
        setTextureOpen(false);
      }
    };
    window.addEventListener('pointerdown', onOutsidePointerDown, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onOutsidePointerDown, { capture: true });
    };
  }, [optionsOpen, textureOpen]);

  // Initialize & keep clamped cleanly inside parent <main> bounds on resize/rotation
  useEffect(() => {
    if (!visible) return;
    const el = dockRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;

    const syncBounds = (forceInsets = false) => {
      if (dragStateRef.current?.moved) return;
      const pw = parent.clientWidth;
      const ph = parent.clientHeight;
      const ew = el.offsetWidth || 62;
      const eh = el.offsetHeight || 226;
      if (pw <= 0 || ph <= 0) return;

      const ins = measureSafeInsets(forceInsets);
      const maxX = Math.max(ins.left, pw - ew - ins.right);
      const maxY = Math.max(ins.top, ph - eh - ins.bottom);
      const cur = posRef.current;
      const defaultY = anchorBottom ? maxY : clamp(defaultTopOffset, ins.top, maxY);
      const next = cur
        ? { x: clamp(cur.x, ins.left, maxX), y: clamp(cur.y, ins.top, maxY) }
        : { x: maxX, y: defaultY };

      posRef.current = next;
      applyTransform(next.x, next.y, pw, ph, ew);
    };

    const onResize = () => syncBounds(true);

    syncBounds(true);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => syncBounds(false)) : null;
    ro?.observe(parent);
    ro?.observe(el);
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, [visible, layers.length, defaultTopOffset, anchorBottom, applyTransform, measureSafeInsets]);

  const flushPendingTransform = useCallback(() => {
    rafMoveRef.current = 0;
    const pt = pendingCoordsRef.current;
    if (!pt || !dockRef.current) return;
    pendingCoordsRef.current = null;
    dockRef.current.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0)`;
  }, []);

  const endActiveDrag = useCallback(
    (pointerId?: number) => {
      const ds = dragStateRef.current;
      if (!ds) return;
      if (pointerId !== undefined && ds.pointerId !== pointerId) return;

      if (rafMoveRef.current) {
        cancelAnimationFrame(rafMoveRef.current);
        flushPendingTransform();
      }

      try {
        if (ds.captureEl?.hasPointerCapture?.(ds.pointerId)) {
          ds.captureEl.releasePointerCapture(ds.pointerId);
        }
      } catch {}

      if (ds.moved) {
        if (posRef.current) {
          writeStoredDockPos(posRef.current);
          computePopoverAlign(posRef.current.x, posRef.current.y, ds.pw, ds.ph, ds.ew);
        }
        suppressNextClickRef.current = true;
        if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = window.setTimeout(() => {
          suppressNextClickRef.current = false;
          suppressTimerRef.current = null;
        }, 140);
      }

      dragStateRef.current = null;
      setIsDragging(false);
    },
    [computePopoverAlign, flushPendingTransform]
  );

  const handleDragMove = useCallback(
    (e: PointerEvent | React.PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds || ds.pointerId !== e.pointerId) return;
      if (!ds.fromGrip && pinnedRef.current) {
        endActiveDrag(e.pointerId);
        return;
      }
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        endActiveDrag(e.pointerId);
        return;
      }

      const dx = e.clientX - ds.startClientX;
      const dy = e.clientY - ds.startClientY;
      if (!ds.moved) {
        // Grip starts dragging immediately with almost zero deadzone; body uses tiny 4px slop so taps stay crisp
        const threshold = ds.fromGrip ? 1.5 : 4;
        if (Math.hypot(dx, dy) < threshold) return;
        ds.moved = true;
        setIsDragging(true);
        if (!ds.fromGrip && dockRef.current && !ds.captureEl) {
          try {
            dockRef.current.setPointerCapture(e.pointerId);
            ds.captureEl = dockRef.current;
          } catch {}
        }
      }

      e.preventDefault();
      const ins = safeInsetsRef.current;
      const maxX = Math.max(ins.left, ds.pw - ds.ew - ins.right);
      const maxY = Math.max(ins.top, ds.ph - ds.eh - ins.bottom);
      const nx = clamp(ds.origX + dx, ins.left, maxX);
      const ny = clamp(ds.origY + dy, ins.top, maxY);
      posRef.current = { x: nx, y: ny };
      pendingCoordsRef.current = { x: nx, y: ny };
      if (!rafMoveRef.current) {
        rafMoveRef.current = requestAnimationFrame(flushPendingTransform);
      }
    },
    [endActiveDrag, flushPendingTransform]
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => handleDragMove(e);
    const onUp = (e: PointerEvent) => endActiveDrag(e.pointerId);
    const onBlur = () => endActiveDrag();

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      if (rafMoveRef.current) cancelAnimationFrame(rafMoveRef.current);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onBlur);
      if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
    };
  }, [handleDragMove, endActiveDrag]);

  if (!visible) return null;

  const activeLayer = layers.find((l) => l.id === activeLayerId) ?? layers[layers.length - 1];
  const activeIdx = activeLayer ? layers.findIndex((l) => l.id === activeLayer.id) : -1;
  const displayLayers = [...layers].reverse();

  const beginDrag = (e: React.PointerEvent<HTMLElement>, fromGrip: boolean) => {
    e.stopPropagation();
    suppressNextClickRef.current = false;
    if (!fromGrip && pinnedRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.button !== 0 && e.pointerType !== 'pen' && e.pointerType !== 'touch') return;
    const el = dockRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;

    const pw = parent.clientWidth;
    const ph = parent.clientHeight;
    const ew = el.offsetWidth || 62;
    const eh = el.offsetHeight || 226;
    const cur = posRef.current ?? { x: Math.max(8, pw - ew - 8), y: 12 };

    let captureEl: HTMLElement | null = null;
    if (fromGrip) {
      e.preventDefault();
      // Immediate pointer capture on the grip bar prevents Safari/Android from ever stealing the drag
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
        captureEl = e.currentTarget;
      } catch {}
    }

    dragStateRef.current = {
      pointerId: e.pointerId,
      captureEl,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: cur.x,
      origY: cur.y,
      moved: fromGrip,
      fromGrip,
      pw,
      ph,
      ew,
      eh,
    };
    if (fromGrip) {
      setIsDragging(true);
    }
  };

  const resetDockPosition = () => {
    const el = dockRef.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const pw = parent.clientWidth;
    const ph = parent.clientHeight;
    const ew = el.offsetWidth || 62;
    const eh = el.offsetHeight || 226;
    const ins = measureSafeInsets(false);
    const maxX = Math.max(ins.left, pw - ew - ins.right);
    const maxY = Math.max(ins.top, ph - eh - ins.bottom);
    const next = { x: maxX, y: anchorBottom ? maxY : clamp(defaultTopOffset, ins.top, maxY) };
    posRef.current = next;
    writeStoredDockPos(null);
    applyTransform(next.x, next.y, pw, ph, ew);
  };

  return (
    <div
      ref={dockRef}
      style={{ left: 0, top: 0, willChange: 'transform' }}
      onPointerDown={(e) => beginDrag(e, false)}
      onPointerMove={(e) => {
        e.stopPropagation();
        handleDragMove(e);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        endActiveDrag(e.pointerId);
      }}
      onPointerCancel={(e) => {
        e.stopPropagation();
        endActiveDrag(e.pointerId);
      }}
      className={`absolute z-30 flex items-start touch-none select-none ${
        isDragging ? 'cursor-grabbing' : pinned ? 'cursor-default' : 'cursor-grab'
      }`}
    >
      {/* Side Layer Options Popover */}
      {optionsOpen && activeLayer && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onPointerMove={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onPointerCancel={(e) => e.stopPropagation()}
          style={{
            transform:
              popoverAlign.shiftX !== 0 || popoverAlign.shiftY !== 0
                ? `translate(${popoverAlign.shiftX}px, ${popoverAlign.shiftY}px)`
                : undefined,
          }}
          className={`absolute top-0 w-[224px] bg-[#1e1e25] border border-[#3a3a46] rounded-xl p-2.5 shadow-[0_12px_32px_rgba(0,0,0,0.75)] cursor-default touch-none ${
            popoverAlign.side === 'left' ? 'right-[70px]' : 'left-[70px]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-[#2e2e38]">
            <div className="min-w-0">
              <div className="text-[11.5px] font-semibold text-[#eceef2] truncate">
                {activeLayer.name}
              </div>
              <div className="text-[9.5px] font-mono text-[#8d909c]">
                {activeIdx + 1}/{layers.length}
                {activeLayer.clipped ? ' · C' : ''}
                {activeLayer.lockedAlpha ? ' · L' : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOptionsOpen(false)}
              className="px-1.5 py-0.5 rounded bg-[#2a2a33] text-[10px] text-[#b8bac4] hover:text-white cursor-pointer"
            >
              Done
            </button>
          </div>

          <SliderControl
            label="Opacity"
            value={activeLayer.opacity}
            min={0}
            max={100}
            suffix="%"
            onChange={(v) => onChangeOpacity(activeLayer.id, v)}
          />

          <div className="grid grid-cols-3 gap-1 mt-1.5 pt-2 border-t border-[#2e2e38]">
            <button
              type="button"
              onClick={() => onToggleVisible(activeLayer.id)}
              title={activeLayer.visible ? 'Hide Layer' : 'Show Layer'}
              className={`h-[30px] rounded-md border text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                activeLayer.visible
                  ? 'bg-[#2a2a33] border-[#3d3d4a] text-[#eceef2]'
                  : 'bg-[#17171c] border-[#2c2c35] text-[#7c7e8c]'
              }`}
            >
              {activeLayer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{activeLayer.visible ? 'Shown' : 'Hidden'}</span>
            </button>

            <button
              type="button"
              disabled={activeIdx <= 0}
              onClick={() => onToggleClipped(activeLayer.id)}
              title="Toggle Clipping Mask"
              className={`h-[30px] rounded-md border text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer disabled:opacity-30 ${
                activeLayer.clipped
                  ? 'bg-[#4584f3]/25 border-[#4584f3] text-[#cfe0ff]'
                  : 'bg-[#2a2a33] border-[#3d3d4a] text-[#b8bac4]'
              }`}
            >
              <CornerDownRight className="w-3.5 h-3.5" />
              <span>Clip</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleLockAlpha(activeLayer.id)}
              title="Lock Alpha Transparency"
              className={`h-[30px] rounded-md border text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                activeLayer.lockedAlpha
                  ? 'bg-[#e6b673]/20 border-[#e6b673] text-[#ffd996]'
                  : 'bg-[#2a2a33] border-[#3d3d4a] text-[#b8bac4]'
              }`}
            >
              {activeLayer.lockedAlpha ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>Alpha</span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1 mt-1.5">
            <button
              type="button"
              disabled={activeIdx >= layers.length - 1}
              onClick={() => onMoveLayer(activeLayer.id, 'up')}
              title="Move Layer Up"
              className="h-[28px] rounded-md bg-[#2a2a33] hover:bg-[#343440] text-[#eceef2] disabled:opacity-30 flex items-center justify-center cursor-pointer"
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={activeIdx <= 0}
              onClick={() => onMoveLayer(activeLayer.id, 'down')}
              title="Move Layer Down"
              className="h-[28px] rounded-md bg-[#2a2a33] hover:bg-[#343440] text-[#eceef2] disabled:opacity-30 flex items-center justify-center cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={activeIdx <= 0}
              onClick={() => onMergeDown(activeLayer.id)}
              title="Merge Down"
              className="h-[28px] rounded-md bg-[#2a2a33] hover:bg-[#343440] text-[#eceef2] disabled:opacity-30 text-[10px] font-medium flex items-center justify-center cursor-pointer"
            >
              Merge
            </button>
            <button
              type="button"
              disabled={layers.length <= 1}
              onClick={() => onDeleteLayer(activeLayer.id)}
              title="Delete Layer"
              className="h-[28px] rounded-md bg-[#2a2a33] hover:bg-[#ff5a5a]/20 text-[#b8bac4] hover:text-[#ff8585] disabled:opacity-30 flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setOptionsOpen(false);
              onHideDock();
            }}
            className="mt-2 w-full h-[26px] rounded-md bg-[#16161b] hover:bg-[#23232b] border border-[#2c2c35] text-[10px] text-[#989aa6] hover:text-white flex items-center justify-center gap-1 cursor-pointer"
          >
            <Layers className="w-3 h-3" />
            <span>Hide</span>
          </button>
        </div>
      )}

      {/* Cold-Press Paper Surface, Grain Scale & Wet Paper Popover */}
      {textureOpen && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onPointerMove={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onPointerCancel={(e) => e.stopPropagation()}
          style={{
            transform:
              popoverAlign.shiftX !== 0 || popoverAlign.shiftY !== 0
                ? `translate(${popoverAlign.shiftX}px, ${popoverAlign.shiftY}px)`
                : undefined,
          }}
          className={`absolute bottom-0 w-[232px] bg-[#1e1e25] border border-[#3a3a46] rounded-xl p-2.5 shadow-[0_12px_32px_rgba(0,0,0,0.75)] cursor-default touch-none ${
            popoverAlign.side === 'left' ? 'right-[70px]' : 'left-[70px]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#2e2e38]">
            <div className="text-[11.5px] font-semibold text-[#eceef2] whitespace-nowrap">
              Paper
            </div>
            {onToggleCanvasTexture && (
              <button
                type="button"
                onClick={onToggleCanvasTexture}
                aria-pressed={canvasTextureEnabled}
                title={
                  canvasTextureEnabled
                    ? 'Turn off cotton paper texture completely'
                    : 'Enable cotton paper hills & valleys texture'
                }
                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold tracking-wide cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  canvasTextureEnabled
                    ? 'bg-[#e6b673] border-[#ffd996] text-[#141418]'
                    : 'bg-[#2a2a33] border-[#3d3d4a] text-[#989aa6] hover:text-white'
                }`}
              >
                {canvasTextureEnabled ? 'ON' : 'OFF'}
              </button>
            )}
          </div>

          <div className={!canvasTextureEnabled ? 'opacity-40 pointer-events-none' : ''}>
            <div className="flex items-center justify-end gap-2 mb-0.5">
              <button
                type="button"
                onClick={() => onChangeCanvasTextureScale?.(100)}
                className="px-1.5 py-0.5 rounded bg-[#272731] hover:bg-[#323240] border border-[#383846] text-[9px] font-mono tabular-nums text-[#c7cad6] cursor-pointer whitespace-nowrap shrink-0"
              >
                100%
              </button>
            </div>
            <SliderControl
              label="Scale"
              value={canvasTextureScale}
              min={40}
              max={300}
              suffix="%"
              onChange={(v) => onChangeCanvasTextureScale?.(v)}
            />
          </div>

          {onToggleWetPaper && (
            <div className="mt-2 pt-2 border-t border-[#2e2e38] flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold text-[#eceef2] flex items-center gap-1 whitespace-nowrap">
                <Droplets className={`w-3.5 h-3.5 shrink-0 ${wetPaper ? 'text-[#6ab8ff]' : 'text-[#8d909c]'}`} />
                <span>Wet Paper</span>
              </div>
              <button
                type="button"
                onClick={onToggleWetPaper}
                aria-pressed={wetPaper}
                title={wetPaper ? 'Switch to Dry Paper' : 'Switch to Wet Paper for wet-in-wet blooms'}
                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold tracking-wide cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  wetPaper
                    ? 'bg-[#4584f3] border-[#7db0ff] text-white'
                    : 'bg-[#2a2a33] border-[#3d3d4a] text-[#989aa6] hover:text-white'
                }`}
              >
                {wetPaper ? 'WET' : 'DRY'}
              </button>
            </div>
          )}

          {onChangePaperUnderpaint && (
            <div className="mt-2 pt-2 border-t border-[#2e2e38] space-y-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-semibold text-[#eceef2] whitespace-nowrap">
                  Underpaint
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {onChangePaperUnderpaintColor && activeColorHex && (
                    <button
                      type="button"
                      onClick={() => {
                        onChangePaperUnderpaintColor(activeColorHex);
                        if (paperUnderpaint === 0) onChangePaperUnderpaint(70);
                      }}
                      title="Use current brush color"
                      className="h-[20px] px-1.5 rounded bg-[#272731] hover:bg-[#333340] border border-[#3d3d4a] text-[9px] font-semibold text-[#d8dce6] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-sm border border-white/30"
                        style={{ backgroundColor: activeColorHex }}
                      />
                      <span>Brush</span>
                    </button>
                  )}
                  <label
                    title="Pick Underpaint Wash Color"
                    className="w-[22px] h-[20px] rounded border border-white/30 overflow-hidden cursor-pointer relative shrink-0 block"
                    style={{ backgroundColor: paperUnderpaintColor }}
                  >
                    <input
                      type="color"
                      aria-label="Underpaint Wash Color"
                      value={paperUnderpaintColor}
                      onChange={(e) => {
                        onChangePaperUnderpaintColor?.(e.target.value);
                        if (paperUnderpaint === 0) onChangePaperUnderpaint(70);
                      }}
                      className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                    />
                  </label>
                </div>
              </div>
              <SliderControl
                label="Wash"
                value={paperUnderpaint}
                min={0}
                max={100}
                suffix="%"
                onChange={(v) => onChangePaperUnderpaint(v)}
              />
            </div>
          )}
        </div>
      )}

      {/* Compact Square Floating Dock */}
      <div
        className={`w-[62px] bg-[#2a2a31] border rounded-[13px] overflow-hidden flex flex-col items-center transition-shadow duration-100 ${
          isDragging
            ? 'border-[#6da1ff] shadow-[0_16px_38px_rgba(0,0,0,0.85),0_0_0_1px_rgba(69,132,243,0.45)]'
            : 'border-[#42424d] shadow-[0_8px_22px_rgba(0,0,0,0.6)]'
        }`}
      >
        {/* Dedicated generous top drag grip bar — ALWAYS draggable even when pinned; double-tap to reset corner */}
        <div
          ref={gripRef}
          role="slider"
          aria-label="Drag layers panel"
          aria-valuetext={isDragging ? 'Dragging' : 'Ready to drag'}
          tabIndex={0}
          onPointerDown={(e) => beginDrag(e, true)}
          onPointerMove={(e) => {
            e.stopPropagation();
            handleDragMove(e);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            endActiveDrag(e.pointerId);
          }}
          onPointerCancel={(e) => {
            e.stopPropagation();
            endActiveDrag(e.pointerId);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            resetDockPosition();
          }}
          title="Grab & drag to move Layers panel (double-tap to reset)"
          className={`w-full h-[24px] flex items-center justify-center border-b touch-none select-none shrink-0 transition-colors ${
            isDragging
              ? 'bg-[#4584f3] border-[#7fb0ff] text-white cursor-grabbing'
              : 'bg-[#35353f] hover:bg-[#40404d] border-white/10 text-[#b4b9c8] hover:text-white cursor-grab'
          }`}
        >
          <GripHorizontal className="w-4 h-4 pointer-events-none" />
        </div>

        <div className="w-full p-1.5 flex flex-col items-center gap-1.5">
        {/* Top Control Row: Pin + Circle Options */}
        <div className="w-full flex items-center justify-between px-0.5">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              dragStateRef.current = null;
              setIsDragging(false);
              setPinned((p) => !p);
            }}
            title={pinned ? 'Pinned (thumbnails locked) — Drag top grip bar or tap to unpin' : 'Unpinned — Drag anywhere or tap to lock thumbnails'}
            aria-label={pinned ? 'Unpin Layers Dock' : 'Pin Layers Dock'}
            aria-pressed={pinned}
            className={`w-6 h-6 rounded-md flex items-center justify-center cursor-pointer transition-colors ${
              pinned
                ? 'text-[#e6b673] bg-[#e6b673]/25 ring-1 ring-[#e6b673]/50'
                : 'text-[#989aa6] hover:text-white hover:bg-[#383842]'
            }`}
          >
            {pinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5 opacity-80" />}
          </button>

          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setTextureOpen(false);
              setOptionsOpen((o) => !o);
            }}
            title="Layer Options (Opacity, Clip, Alpha Lock, Merge)"
            aria-label="Layer Options"
            aria-expanded={optionsOpen}
            className={`w-4 h-4 rounded-full cursor-pointer transition-colors ${
              optionsOpen
                ? 'bg-[#e6b673] ring-2 ring-[#e6b673]/35'
                : 'bg-[#7d808c] hover:bg-[#b2b5c2]'
            }`}
          />
        </div>

        {/* + Add Layer Square */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (suppressNextClickRef.current) return;
            onAddLayer();
          }}
          title="New Layer"
          aria-label="Add Layer"
          className="w-[42px] h-[42px] rounded-[7px] bg-[#383842] hover:bg-[#464652] border border-[#4a4a56] text-[#eceef2] flex items-center justify-center cursor-pointer transition-colors shrink-0"
        >
          <Plus className="w-5 h-5" />
        </button>

        {/* Live Square Layer Thumbnails */}
        <div
          className={`w-full flex flex-col items-center gap-1.5 overflow-y-auto studio-scroll ${
            compactLandscape ? 'max-h-[92px]' : 'max-h-[212px]'
          }`}
        >
          {displayLayers.map((layer, idx) => {
            const isActive = layer.id === activeLayerId;
            return (
              <button
                key={layer.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressNextClickRef.current) return;
                  if (isActive) {
                    setTextureOpen(false);
                    setOptionsOpen((o) => !o);
                  } else {
                    onSelectLayer(layer.id);
                  }
                }}
                title={`${layer.name} (${layer.opacity}%)${isActive ? ' · Tap again for options' : ''}`}
                className={`relative w-[42px] h-[42px] rounded-[7px] overflow-hidden shrink-0 cursor-pointer studio-checker ${
                  isActive
                    ? 'border-2 border-[#e6b673] shadow-[0_0_0_1px_rgba(230,182,115,0.4)]'
                    : 'border border-[#43434f] hover:border-[#6a6a7b]'
                } ${!layer.visible ? 'opacity-40' : 'opacity-100'}`}
              >
                <LayerThumbCanvas
                  layerId={layer.id}
                  layerCanvasesRef={layerCanvasesRef}
                  thumbVersion={thumbVersion}
                  docW={docW}
                  docH={docH}
                  visible={visible}
                  isActive={isActive}
                  layerIndex={idx}
                />

                {layer.clipped && (
                  <span className="absolute top-0.5 left-0.5 w-3 h-3 rounded bg-[#4584f3]/90 text-white flex items-center justify-center">
                    <CornerDownRight className="w-2 h-2" />
                  </span>
                )}
                {layer.lockedAlpha && (
                  <span className="absolute bottom-0.5 right-0.5 w-3 h-3 rounded bg-[#e6b673]/90 text-[#141418] flex items-center justify-center">
                    <Lock className="w-2 h-2" />
                  </span>
                )}
                {!layer.visible && (
                  <span className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-[#ff7a7a]" />
                )}
              </button>
            );
          })}
        </div>

        {/* BG Paper Visibility + Canvas Surface Texture Controls */}
        <div className="w-[42px] flex flex-col gap-1 shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (suppressNextClickRef.current) return;
              onTogglePaper();
            }}
            title={paperVisible ? 'Hide Paper Background (BG)' : 'Show Paper Background (BG)'}
            aria-pressed={paperVisible}
            className={`w-[42px] h-[26px] rounded-[6px] border text-[10.5px] font-bold tracking-wide flex items-center justify-center cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              paperVisible
                ? 'bg-[#36363f] border-[#4b4b58] text-[#eceef2] hover:bg-[#42424d]'
                : 'bg-[#202026] border-[#33333d] text-[#6d707d] hover:text-[#989aa6]'
            }`}
          >
            BG
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (suppressNextClickRef.current) return;
              setOptionsOpen(false);
              setTextureOpen((o) => !o);
            }}
            title={`Paper Surface: ${canvasTextureEnabled ? `Cold-Press (${canvasTextureScale}%)` : 'Off'} · ${wetPaper ? 'Wet Paper' : 'Dry Paper'}`}
            aria-label="Paper Surface Options"
            aria-expanded={textureOpen}
            className={`w-[42px] h-[26px] rounded-[6px] border text-[9px] font-bold tracking-wide flex items-center justify-center gap-0.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              textureOpen
                ? 'bg-[#e6b673] border-[#ffd996] text-[#141418]'
                : wetPaper
                ? 'bg-[#1c2b45] border-[#4584f3] text-[#a9ccff] hover:border-[#7db0ff]'
                : canvasTextureEnabled
                ? 'bg-[#2e2a23] border-[#8c7045] text-[#f3cf98] hover:border-[#e6b673]'
                : 'bg-[#202026] border-[#33333d] text-[#6d707d] hover:text-[#989aa6]'
            }`}
          >
            {wetPaper ? <Droplets className="w-2.5 h-2.5 shrink-0" /> : <Grid2x2 className="w-2.5 h-2.5 shrink-0" />}
            <span>Paper</span>
          </button>
        </div>
        </div>
      </div>
    </div>
  );
};
