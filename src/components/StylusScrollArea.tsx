import React, { useCallback, useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

interface StylusScrollAreaProps {
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  railAriaLabel?: string;
}

/**
 * Scroll container with a dedicated always-visible, pointer-captured vertical
 * slider rail designed for effortless dragging with Apple Pencil, Samsung S Pen,
 * touch, and mouse. Imperatively syncs thumb position with zero React re-renders
 * during scroll, and automatically hides the rail when content fits.
 */
export const StylusScrollArea: React.FC<StylusScrollAreaProps> = ({
  children,
  className = '',
  contentClassName = '',
  railAriaLabel = 'Scroll settings',
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const railWrapRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    grabOffsetY: number;
    thumbH: number;
    trackH: number;
  } | null>(null);

  const syncThumb = useCallback(() => {
    const el = scrollRef.current;
    const railWrap = railWrapRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!el || !railWrap || !track || !thumb) return;

    const { scrollTop, scrollHeight, clientHeight } = el;
    const overflow = scrollHeight - clientHeight;

    if (overflow <= 3) {
      railWrap.dataset.scrollable = 'false';
      railWrap.style.display = 'none';
      return;
    }

    railWrap.dataset.scrollable = 'true';
    railWrap.style.display = 'flex';

    const trackH = track.clientHeight;
    if (trackH <= 0) return;

    const thumbH = Math.max(40, Math.min(trackH, Math.round((clientHeight / scrollHeight) * trackH)));
    const maxThumbTop = Math.max(0, trackH - thumbH);
    const ratio = Math.max(0, Math.min(1, scrollTop / overflow));
    const thumbTop = ratio * maxThumbTop;

    thumb.style.height = `${thumbH}px`;
    thumb.style.transform = `translateY(${thumbTop.toFixed(1)}px)`;
  }, []);

  useEffect(() => {
    syncThumb();
    const el = scrollRef.current;
    if (!el) return;

    let rafId = 0;
    const scheduleSync = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        syncThumb();
      });
    };

    const onScroll = () => scheduleSync();
    el.addEventListener('scroll', onScroll, { passive: true });

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleSync) : null;
    if (ro) {
      ro.observe(el);
      if (el.firstElementChild) ro.observe(el.firstElementChild);
    }

    const mo =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(scheduleSync)
        : null;
    if (mo) {
      mo.observe(el, { childList: true, subtree: true, attributes: true });
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      el.removeEventListener('scroll', onScroll);
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [syncThumb]);

  const applyThumbTop = (thumbTop: number, thumbH: number, trackH: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const overflow = Math.max(0, el.scrollHeight - el.clientHeight);
    const maxThumbTop = Math.max(1, trackH - thumbH);
    const ratio = Math.max(0, Math.min(1, thumbTop / maxThumbTop));
    el.scrollTop = ratio * overflow;
    syncThumb();
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const el = scrollRef.current;
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!el || !track || !thumb) return;

    e.preventDefault();
    e.stopPropagation();

    const trackRect = track.getBoundingClientRect();
    const thumbRect = thumb.getBoundingClientRect();
    const trackH = trackRect.height;
    const thumbH = thumbRect.height || 40;
    const hitThumb =
      e.clientY >= thumbRect.top - 10 && e.clientY <= thumbRect.bottom + 10;
    const grabOffsetY = hitThumb ? e.clientY - thumbRect.top : thumbH / 2;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    thumb.dataset.dragging = 'true';
    dragRef.current = {
      pointerId: e.pointerId,
      grabOffsetY,
      thumbH,
      trackH,
    };

    const nextTop = e.clientY - trackRect.top - grabOffsetY;
    applyThumbTop(nextTop, thumbH, trackH);
  };

  const handleTrackPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    const track = trackRef.current;
    if (!d || d.pointerId !== e.pointerId || !track) return;
    e.preventDefault();
    e.stopPropagation();
    const trackRect = track.getBoundingClientRect();
    const nextTop = e.clientY - trackRect.top - d.grabOffsetY;
    applyThumbTop(nextTop, d.thumbH, d.trackH);
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (thumbRef.current) {
      thumbRef.current.dataset.dragging = 'false';
    }
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {}
    dragRef.current = null;
  };

  const scrollByStep = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(88, Math.round(el.clientHeight * 0.42));
    el.scrollTo({ top: el.scrollTop + direction * step, behavior: 'smooth' });
  };

  return (
    <div className={`relative flex min-h-0 flex-1 overflow-hidden ${className}`}>
      <div
        ref={scrollRef}
        className={`flex-1 min-w-0 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain studio-scroll-hidden ${contentClassName}`}
      >
        {children}
      </div>

      {/* Dedicated wide stylus/touch vertical scrollbar rail */}
      <div
        ref={railWrapRef}
        aria-label={railAriaLabel}
        style={{ display: 'none' }}
        onPointerDown={(e) => e.stopPropagation()}
        className="w-[26px] shrink-0 flex flex-col items-center justify-between py-1 px-0.5 bg-[#121217]/80 border-l border-white/[0.08] select-none touch-none"
      >
        <button
          type="button"
          onClick={() => scrollByStep(-1)}
          aria-label="Scroll up"
          title="Scroll up"
          className="w-[22px] h-[22px] rounded-md bg-white/[0.06] hover:bg-white/[0.14] active:bg-[#4584f3]/45 text-[#9ca3b8] hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >
          <ChevronUp className="w-3.5 h-3.5" />
        </button>

        <div
          ref={trackRef}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          title="Drag to scroll"
          className="relative flex-1 w-full my-1 flex justify-center cursor-ns-resize touch-none"
        >
          {/* Visible track groove */}
          <div className="absolute inset-y-0 w-[8px] rounded-full bg-white/[0.08] pointer-events-none" />
          {/* Draggable thick pill thumb */}
          <div
            ref={thumbRef}
            data-dragging="false"
            className="absolute top-0 w-[12px] min-h-[40px] rounded-full bg-[#5b647a] hover:bg-[#7b86a1] data-[dragging=true]:bg-[#4584f3] data-[dragging=true]:w-[14px] border border-white/25 shadow-[0_1px_6px_rgba(0,0,0,0.6)] pointer-events-none transition-[background-color,width] duration-75"
          />
        </div>

        <button
          type="button"
          onClick={() => scrollByStep(1)}
          aria-label="Scroll down"
          title="Scroll down"
          className="w-[22px] h-[22px] rounded-md bg-white/[0.06] hover:bg-white/[0.14] active:bg-[#4584f3]/45 text-[#9ca3b8] hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
