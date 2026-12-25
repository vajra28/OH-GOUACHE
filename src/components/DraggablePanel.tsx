import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { GripHorizontal } from 'lucide-react';

interface SavedPos {
  left: number;
  top: number;
}

// Remember where the user dragged each settings popup during their session
const rememberedPositions = new Map<string, SavedPos>();

function clampToViewport(left: number, top: number, w: number, h: number): SavedPos {
  if (typeof window === 'undefined') return { left, top };
  const pad = 6;
  const maxLeft = Math.max(pad, window.innerWidth - Math.min(w, window.innerWidth - pad * 2) - pad);
  // Keep at least the top drag bar accessible even if a panel is taller than the viewport
  const visibleH = Math.min(h, Math.max(64, window.innerHeight - pad * 2));
  const maxTop = Math.max(pad, window.innerHeight - Math.min(visibleH, h) - pad);
  return {
    left: Math.min(maxLeft, Math.max(pad, Math.round(left))),
    top: Math.min(maxTop, Math.max(pad, Math.round(top))),
  };
}

export interface DraggablePanelProps {
  panelId: string;
  className?: string;
  gripClassName?: string;
  defaultBottom?: string;
  handleTitle?: string;
  children: React.ReactNode;
}

/**
 * Floating settings panel that opens centered at the bottom of the canvas and can be
 * dragged anywhere across the entire viewport (escaping overflow-hidden containers).
 * Double-click the drag handle (or header bar) to snap back to default position.
 */
export const DraggablePanel: React.FC<DraggablePanelProps> = ({
  panelId,
  className = '',
  gripClassName = '-top-2 -mx-3 -mt-2 mb-1',
  defaultBottom = 'calc(12px + env(safe-area-inset-bottom, 0px))',
  handleTitle = 'Drag to move panel anywhere · Double-click to reset',
  children,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startLeft: number;
    startTop: number;
    width: number;
    height: number;
  } | null>(null);

  const [pos, setPos] = useState<SavedPos | null>(() => rememberedPositions.get(panelId) ?? null);
  const [dragging, setDragging] = useState(false);

  // Sync position when switching between panels reusing the same component mount
  useEffect(() => {
    setPos(rememberedPositions.get(panelId) ?? null);
  }, [panelId]);

  // Keep dragged panels inside viewport on window resize / rotation
  const isFloating = pos !== null;
  useEffect(() => {
    if (!isFloating) return;
    const onResize = () => {
      const el = panelRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setPos((prev) => {
        if (!prev) return prev;
        const clamped = clampToViewport(prev.left, prev.top, rect.width, rect.height);
        rememberedPositions.set(panelId, clamped);
        return clamped;
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [panelId, isFloating]);

  const beginDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    // Never let clicks/drags inside a floating settings panel leak onto the canvas below
    e.stopPropagation();

    const target = e.target as HTMLElement | null;
    if (!target) return;
    // Allow dragging from the explicit drag handle strip OR the panel header row,
    // while keeping every button, input, slider, select, and label 100% interactive.
    if (!target.closest('[data-drag-handle]')) return;
    if (target.closest('button, input, select, textarea, a, [role="slider"]')) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const el = panelRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    e.preventDefault();

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer
    }

    const startLeft = rect.left;
    const startTop = rect.top;
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startLeft,
      startTop,
      width: rect.width,
      height: rect.height,
    };
    const nextPos = clampToViewport(startLeft, startTop, rect.width, rect.height);
    rememberedPositions.set(panelId, nextPos);
    setPos(nextPos);
    setDragging(true);
  }, [panelId]);

  const onMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragStateRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = e.clientX - d.startClientX;
    const dy = e.clientY - d.startClientY;
    const next = clampToViewport(d.startLeft + dx, d.startTop + dy, d.width, d.height);
    rememberedPositions.set(panelId, next);
    setPos(next);
  }, [panelId]);

  const endDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragStateRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if already released
    }
    dragStateRef.current = null;
    setDragging(false);
  }, []);

  const resetPosition = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target || !target.closest('[data-drag-handle]')) return;
    if (target.closest('button, input, select, textarea, a, [role="slider"]')) return;
    e.stopPropagation();
    rememberedPositions.delete(panelId);
    setPos(null);
  }, [panelId]);

  const panelNode = (
    <div
      ref={panelRef}
      style={
        isFloating
          ? { left: `${pos.left}px`, top: `${pos.top}px` }
          : { bottom: defaultBottom }
      }
      onPointerDown={beginDrag}
      onPointerMove={onMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={resetPosition}
      className={`${
        isFloating ? 'fixed z-50' : 'absolute left-1/2 -translate-x-1/2 z-30'
      } ${dragging ? 'select-none' : ''} ${className}`}
    >
      <div
        data-drag-handle="true"
        title={handleTitle}
        className={`sticky flex items-center justify-center pt-1 pb-0.5 cursor-grab active:cursor-grabbing touch-none bg-inherit rounded-t-xl select-none text-[#787b88] hover:text-[#cbd0dc] transition-colors ${gripClassName}`}
      >
        <GripHorizontal className="w-4 h-3 opacity-80" />
      </div>
      {children}
    </div>
  );

  // When dragged, portal to document.body so it can be moved freely outside the canvas area without clipping
  if (isFloating && typeof document !== 'undefined') {
    return createPortal(panelNode, document.body);
  }
  return panelNode;
};
