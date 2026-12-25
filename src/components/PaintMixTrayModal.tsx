import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brush,
  Check,
  Droplets,
  Eraser,
  Grip,
  Maximize2,
  Minimize2,
  Paintbrush,
  Pipette,
  RotateCcw,
  Slash,
  Trash2,
  X,
} from 'lucide-react';
import { clamp } from '../engine/gouacheEngine';
import {
  PaintMixTraySim,
  TUBE_PIGMENTS,
  TrayOilDynamics,
  TrayToolMode,
} from '../engine/paintMixTrayEngine';
import { rgbToHex } from '../utils/colorTemp';

interface PaintMixTrayModalProps {
  visible: boolean;
  simRef: React.MutableRefObject<PaintMixTraySim | null>;
  fgColor: [number, number, number];
  dirtyMode?: boolean;
  onToggleDirtyMode?: (next: boolean) => void;
  dirtyColors?: number[] | null;
  oilDynamics?: TrayOilDynamics;
  isPhoneUi?: boolean;
  isPhotoshopHost?: boolean;
  onClose: () => void;
  onPickColor: (rgb: [number, number, number], dirtyColors?: number[] | null) => void;
  onActivateOilBrush?: () => void;
}

const SIM_W = 620;
const SIM_H = 370;

function dirtyRibbonToGradient(ribbon: number[] | null | undefined): string {
  if (!ribbon || ribbon.length < 3) return 'transparent';
  const count = Math.floor(ribbon.length / 3);
  const stops: string[] = [];
  for (let i = 0; i < count; i++) {
    const pct = count === 1 ? 0 : Math.round((i / (count - 1)) * 100);
    stops.push(`rgb(${ribbon[i * 3]}, ${ribbon[i * 3 + 1]}, ${ribbon[i * 3 + 2]}) ${pct}%`);
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

export const PaintMixTrayModal: React.FC<PaintMixTrayModalProps> = ({
  visible,
  simRef,
  fgColor,
  dirtyMode: controlledDirtyMode,
  onToggleDirtyMode,
  dirtyColors = null,
  oilDynamics,
  isPhoneUi = false,
  isPhotoshopHost = false,
  onClose,
  onPickColor,
  onActivateOilBrush,
}) => {
  const [trayMode, setTrayMode] = useState<TrayToolMode>('brush');
  const [brushSize, setBrushSize] = useState<number>(20);
  const [fluidity, setFluidity] = useState<number>(68);
  const [autoSyncFg, setAutoSyncFg] = useState<boolean>(true);
  const [localDirtyMode, setLocalDirtyMode] = useState<boolean>(false);
  const dirtyMode = controlledDirtyMode ?? localDirtyMode;
  const setDirtyMode = useCallback(
    (next: boolean) => {
      if (onToggleDirtyMode) onToggleDirtyMode(next);
      else setLocalDirtyMode(next);
    },
    [onToggleDirtyMode]
  );
  const [selectedTubeId, setSelectedTubeId] = useState<string>('cad-yellow-light');
  const [useFgTube, setUseFgTube] = useState<boolean>(false);
  const [brushedColor, setBrushedColor] = useState<[number, number, number] | null>(null);
  const [dirtyRibbon, setDirtyRibbon] = useState<number[] | null>(null);
  const [brushLoadPct, setBrushLoadPct] = useState<number>(0);
  const [pickedHint, setPickedHint] = useState<[number, number, number] | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    cssX: number;
    cssY: number;
    simX: number;
    simY: number;
    sampleRgb: [number, number, number] | null;
    sampleRibbon: number[] | null;
  } | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const customGeomRef = useRef<boolean>(false);
  const [minimized, setMinimized] = useState(false);

  const getHostBounds = useCallback(() => {
    const parent = rootRef.current?.parentElement;
    if (parent && parent.clientWidth > 120 && parent.clientHeight > 120) {
      return { w: parent.clientWidth, h: parent.clientHeight };
    }
    return {
      w: Math.max(220, typeof window !== 'undefined' ? window.innerWidth : 800),
      h: Math.max(220, typeof window !== 'undefined' ? window.innerHeight : 600),
    };
  }, []);

  const computeBottomHalfLayout = useCallback((hostW: number, hostH: number, isMinimized = false) => {
    const padX = hostW < 520 ? 4 : 6;
    const padBottom = 4;
    const w = Math.max(220, hostW - padX * 2);
    const maxH = Math.max(120, hostH - 12);
    const h = isMinimized
      ? clamp(Math.round(hostH * 0.27), Math.min(136, maxH), Math.min(228, maxH))
      : clamp(Math.round(hostH * 0.49), Math.min(220, maxH), Math.max(220, Math.round(hostH * 0.52)));
    const x = Math.max(0, Math.round((hostW - w) * 0.5));
    const y = Math.max(4, hostH - h - padBottom);
    return { x, y, w, h };
  }, []);

  // Floating window geometry (defaults to bottom half of the canvas)
  const [winPos, setWinPos] = useState<{ x: number; y: number }>(() => {
    if (typeof window === 'undefined') return { x: 6, y: 300 };
    const layout = computeBottomHalfLayout(window.innerWidth, window.innerHeight);
    return { x: layout.x, y: layout.y };
  });
  const [winSize, setWinSize] = useState<{ w: number; h: number }>(() => {
    if (typeof window === 'undefined') return { w: 680, h: 300 };
    const layout = computeBottomHalfLayout(window.innerWidth, window.innerHeight);
    return { w: layout.w, h: layout.h };
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgDataRef = useRef<ImageData | null>(null);
  const paintingRef = useRef<{
    active: boolean;
    pointerId: number;
    mode: 'brush' | 'knife' | 'pick';
    lastX: number;
    lastY: number;
  }>({ active: false, pointerId: -1, mode: 'brush', lastX: 0, lastY: 0 });

  const dragWindowRef = useRef<{
    active: boolean;
    kind: 'move' | 'resize';
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    startW: number;
    startH: number;
  } | null>(null);

  const ensureSim = useCallback((): PaintMixTraySim => {
    if (!simRef.current) {
      simRef.current = new PaintMixTraySim(SIM_W, SIM_H);
    }
    return simRef.current;
  }, [simRef]);

  const flushCanvas = useCallback(
    (forceAll = false) => {
      const sim = ensureSim();
      if (sim.width <= 0 || sim.height <= 0) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (
        !imgDataRef.current ||
        imgDataRef.current.width !== sim.width ||
        imgDataRef.current.height !== sim.height
      ) {
        imgDataRef.current = new ImageData(sim.width, sim.height);
        forceAll = true;
      }

      const dirty = forceAll ? { x0: 0, y0: 0, x1: sim.width - 1, y1: sim.height - 1 } : sim.consumeDirtyRect();
      if (!dirty) return;
      if (forceAll) sim.consumeDirtyRect();

      const x0 = clamp(Math.floor(dirty.x0), 0, sim.width - 1);
      const y0 = clamp(Math.floor(dirty.y0), 0, sim.height - 1);
      const x1 = clamp(Math.ceil(dirty.x1), x0, sim.width - 1);
      const y1 = clamp(Math.ceil(dirty.y1), y0, sim.height - 1);
      const dw = Math.max(1, x1 - x0 + 1);
      const dh = Math.max(1, y1 - y0 + 1);

      imgDataRef.current.data.set(sim.rgba);
      ctx.putImageData(imgDataRef.current, 0, 0, x0, y0, dw, dh);
    },
    [ensureSim]
  );

  // Dock cleanly to bottom half of canvas container whenever opened & keep responsive on resize
  useEffect(() => {
    if (!visible) {
      customGeomRef.current = false;
      return;
    }
    const syncToHost = (forceDock: boolean) => {
      const { w: hostW, h: hostH } = getHostBounds();
      if (forceDock || !customGeomRef.current) {
        const layout = computeBottomHalfLayout(hostW, hostH, minimized);
        setWinSize({ w: layout.w, h: layout.h });
        setWinPos({ x: layout.x, y: layout.y });
        return;
      }
      setWinSize((prev) => {
        const minW = hostW < 460 ? Math.max(210, hostW - 12) : Math.min(320, hostW - 12);
        const maxW = Math.max(minW, hostW - 8);
        const minH = minimized ? 110 : Math.min(220, Math.max(180, hostH - 12));
        const maxH = Math.max(minH, hostH - 8);
        const w = clamp(prev.w, minW, maxW);
        const h = clamp(prev.h, minH, maxH);
        setWinPos((pos) => ({
          x: clamp(pos.x, 4, Math.max(4, hostW - w - 4)),
          y: clamp(pos.y, 4, Math.max(4, hostH - h - 4)),
        }));
        return { w, h };
      });
    };
    const raf = requestAnimationFrame(() => syncToHost(true));
    const onResize = () => syncToHost(false);
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, [visible, minimized, getHostBounds, computeBottomHalfLayout]);

  // Flush full tray buffer whenever modal opens
  useEffect(() => {
    if (!visible) return;
    const sim = ensureSim();
    setBrushedColor(sim.getBrushedColor());
    setBrushLoadPct(Math.round(sim.getBrushLoad() * 100));
    if (dirtyMode) {
      setDirtyRibbon((prev) => dirtyColors ?? prev ?? sim.getBrushedDirtyRibbon()?.ribbon ?? null);
    } else {
      setDirtyRibbon(null);
    }
    const raf = requestAnimationFrame(() => flushCanvas(true));
    return () => cancelAnimationFrame(raf);
  }, [visible, ensureSim, flushCanvas, dirtyMode, dirtyColors]);

  useEffect(() => {
    if (!dirtyMode) {
      setDirtyRibbon(null);
    } else if (dirtyColors && dirtyColors.length >= 6) {
      setDirtyRibbon(dirtyColors);
    }
  }, [dirtyMode, dirtyColors]);

  const activeSqueezeRgb: readonly [number, number, number] = useFgTube
    ? fgColor
    : TUBE_PIGMENTS.find((t) => t.id === selectedTubeId)?.rgb ?? TUBE_PIGMENTS[1].rgb;

  const clientToSim = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) return null;
    const cssX = clientX - rect.left;
    const cssY = clientY - rect.top;
    const simX = clamp((cssX / rect.width) * SIM_W, 0, SIM_W - 1);
    const simY = clamp((cssY / rect.height) * SIM_H, 0, SIM_H - 1);
    return { cssX, cssY, simX, simY, scaleX: rect.width / SIM_W };
  }, []);

  const syncBrushedState = useCallback(
    (pushFgIfAuto: boolean) => {
      const sim = ensureSim();
      const mix = sim.getBrushedColor();
      setBrushedColor(mix);
      setBrushLoadPct(Math.round(sim.getBrushLoad() * 100));
      if (dirtyMode) {
        const d = sim.getBrushedDirtyRibbon();
        const ribbon = d ? d.ribbon : null;
        setDirtyRibbon(ribbon);
        if (pushFgIfAuto && autoSyncFg && mix) {
          onPickColor(mix, ribbon);
        }
      } else {
        setDirtyRibbon(null);
        if (pushFgIfAuto && autoSyncFg && mix) {
          onPickColor(mix, null);
        }
      }
    },
    [ensureSim, dirtyMode, autoSyncFg, onPickColor]
  );

  const pickAtSimPoint = useCallback(
    (simX: number, simY: number) => {
      const sim = ensureSim();
      if (dirtyMode) {
        const patchR = clamp(brushSize * 1.15, 16, 40);
        const dirty = sim.sampleDirtyRibbonAt(simX, simY, patchR);
        if (dirty) {
          setPickedHint(dirty.primary);
          setDirtyRibbon(dirty.ribbon);
          onPickColor(dirty.primary, dirty.ribbon);
          return { rgb: dirty.primary, ribbon: dirty.ribbon };
        }
        return null;
      }

      const sampled = sim.samplePigmentAt(simX, simY);
      if (sampled) {
        setPickedHint(sampled);
        setDirtyRibbon(null);
        onPickColor(sampled, null);
        if (sim.getBrushLoad() < 0.08) {
          sim.loadBrushColor(sampled, 0.72);
          syncBrushedState(false);
        }
        return { rgb: sampled, ribbon: null };
      }
      return null;
    },
    [ensureSim, dirtyMode, brushSize, onPickColor, syncBrushedState]
  );

  const handleTrayPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const coords = clientToSim(e.clientX, e.clientY);
    if (!coords) return;
    const sim = ensureSim();

    // Right-click or Alt+Click ALWAYS acts as instant pigment/patch Eyedropper
    const forcePick = e.button === 2 || e.altKey || trayMode === 'pick';
    if (forcePick) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
      paintingRef.current = {
        active: true,
        pointerId: e.pointerId,
        mode: 'pick',
        lastX: coords.simX,
        lastY: coords.simY,
      };
      pickAtSimPoint(coords.simX, coords.simY);
      return;
    }

    if (trayMode === 'squeeze') {
      sim.squeezeTubeMound(coords.simX, coords.simY, clamp(brushSize * 0.9, 13, 30), activeSqueezeRgb, Math.random() * 100 + 1, -1);
      flushCanvas();
      return;
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const activeTool: 'brush' | 'knife' = trayMode === 'knife' ? 'knife' : 'brush';
    paintingRef.current = {
      active: true,
      pointerId: e.pointerId,
      mode: activeTool,
      lastX: coords.simX,
      lastY: coords.simY,
    };

    // Tapping/starting on an ever-fresh tube mound immediately dips the brush in pure fresh pigment
    const hitWell = sim.findTubeWellAt(coords.simX, coords.simY);
    if (hitWell) {
      sim.loadBrushColor(hitWell.tube.rgb, 0.98);
      setSelectedTubeId(hitWell.tube.id);
      setUseFgTube(false);
    }

    sim.beginStroke(coords.simX, coords.simY);
    const hasRealPressure = e.pointerType === 'pen' && e.pressure > 0;
    const pressure = hasRealPressure ? e.pressure : 1;
    sim.strokeStep(coords.simX, coords.simY, coords.simX + 0.1, coords.simY, {
      mode: activeTool,
      radius: brushSize,
      fluidity: fluidity / 100,
      pressure,
      hasRealPressure,
      oilDynamics,
    });
    flushCanvas();
    syncBrushedState(false);
  };

  const handleTrayPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const coords = clientToSim(e.clientX, e.clientY);
    if (!coords) return;
    const sim = ensureSim();

    const pState = paintingRef.current;
    if (pState.active && pState.pointerId === e.pointerId) {
      if (pState.mode === 'pick') {
        const picked = pickAtSimPoint(coords.simX, coords.simY);
        setHoverInfo({
          cssX: coords.cssX,
          cssY: coords.cssY,
          simX: coords.simX,
          simY: coords.simY,
          sampleRgb: picked?.rgb ?? null,
          sampleRibbon: picked?.ribbon ?? null,
        });
        return;
      }

      const hasRealPressure = e.pointerType === 'pen' && e.pressure > 0;
      const pressure = hasRealPressure ? e.pressure : 1;
      sim.strokeStep(pState.lastX, pState.lastY, coords.simX, coords.simY, {
        mode: pState.mode,
        radius: brushSize,
        fluidity: fluidity / 100,
        pressure,
        hasRealPressure,
        oilDynamics,
      });
      pState.lastX = coords.simX;
      pState.lastY = coords.simY;
      flushCanvas();
      syncBrushedState(false);
    }

    let hoverSample: [number, number, number] | null = null;
    let hoverRibbon: number[] | null = null;
    if (trayMode === 'pick' || e.altKey) {
      if (dirtyMode) {
        const dirtyHover = sim.sampleDirtyRibbonAt(
          coords.simX,
          coords.simY,
          clamp(brushSize * 1.15, 16, 40)
        );
        hoverSample = dirtyHover?.primary ?? null;
        hoverRibbon = dirtyHover?.ribbon ?? null;
      } else {
        hoverSample = sim.samplePigmentAt(coords.simX, coords.simY);
      }
    }
    setHoverInfo({
      cssX: coords.cssX,
      cssY: coords.cssY,
      simX: coords.simX,
      simY: coords.simY,
      sampleRgb: hoverSample,
      sampleRibbon: hoverRibbon,
    });
  };

  const handleTrayPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pState = paintingRef.current;
    if (!pState.active || pState.pointerId !== e.pointerId) return;
    const wasMixMode = pState.mode === 'brush' || pState.mode === 'knife';
    pState.active = false;
    pState.pointerId = -1;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore synthetic release errors
    }
    if (wasMixMode) {
      syncBrushedState(true);
    }
  };

  // Drag header to move & corner to resize
  const handleWindowDragStart = (
    kind: 'move' | 'resize',
    e: React.PointerEvent<HTMLElement>
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    dragWindowRef.current = {
      active: true,
      kind,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: winPos.x,
      startY: winPos.y,
      startW: winSize.w,
      startH: winSize.h,
    };
  };

  const handleWindowDragMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragWindowRef.current;
    if (!drag || !drag.active || drag.pointerId !== e.pointerId) return;
    customGeomRef.current = true;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    const { w: hostW, h: hostH } = getHostBounds();
    if (drag.kind === 'move') {
      setWinPos({
        x: clamp(drag.startX + dx, 4, Math.max(4, hostW - winSize.w - 4)),
        y: clamp(drag.startY + dy, 4, Math.max(4, hostH - winSize.h - 4)),
      });
    } else {
      const minW = Math.min(260, hostW - 12);
      const minH = Math.min(200, hostH - 12);
      const nextW = clamp(drag.startW + dx, minW, Math.max(minW, hostW - drag.startX - 4));
      const nextH = clamp(drag.startH + dy, minH, Math.max(minH, hostH - drag.startY - 4));
      setWinSize({ w: nextW, h: nextH });
    }
  };

  const handleWindowDragEnd = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragWindowRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragWindowRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const handleTubeClick = (tubeId: string, rgb: readonly [number, number, number]) => {
    setSelectedTubeId(tubeId);
    setUseFgTube(false);
    const sim = ensureSim();
    if (trayMode !== 'squeeze') {
      sim.loadBrushColor(rgb, 0.94);
      syncBrushedState(autoSyncFg);
    }
  };

  const handleDropFgOnTray = () => {
    const sim = ensureSim();
    setUseFgTube(true);
    // Drop current canvas foreground color right into upper-center/lower open area of tray
    const cx = clamp(SIM_W * 0.5 + (Math.random() - 0.5) * 80, 70, SIM_W - 70);
    const cy = clamp(128 + (Math.random() - 0.5) * 28, 70, SIM_H - 70);
    sim.squeezeTubeMound(cx, cy, 19, fgColor, Math.random() * 100 + 3);
    sim.loadBrushColor(fgColor, 0.92);
    flushCanvas();
    syncBrushedState(false);
  };

  const handleWipeBrush = () => {
    const sim = ensureSim();
    sim.wipeBrush();
    setBrushedColor(null);
    setDirtyRibbon(null);
    setBrushLoadPct(0);
  };

  const handleClearTray = () => {
    const sim = ensureSim();
    sim.clearTray(false);
    flushCanvas(true);
    setBrushedColor(null);
    setDirtyRibbon(null);
    setBrushLoadPct(0);
    setPickedHint(null);
  };

  const handleResetTubes = () => {
    const sim = ensureSim();
    sim.seedDefaultPalette();
    flushCanvas(true);
    setBrushedColor(null);
    setDirtyRibbon(null);
    setBrushLoadPct(0);
    setPickedHint(null);
  };

  const handleToggleDirty = () => {
    const next = !dirtyMode;
    setDirtyMode(next);
    const sim = ensureSim();
    if (next) {
      const d = sim.getBrushedDirtyRibbon();
      const nextRibbon = d?.ribbon ?? dirtyRibbon ?? null;
      setDirtyRibbon(nextRibbon);
      const target = d?.primary ?? brushedColor ?? pickedHint ?? fgColor;
      if (nextRibbon) {
        onPickColor(target, nextRibbon);
      }
    } else {
      setDirtyRibbon(null);
      const target = brushedColor ?? pickedHint ?? fgColor;
      onPickColor(target, null);
    }
  };

  const handleApplyMixNow = () => {
    const sim = ensureSim();
    const target = brushedColor ?? pickedHint;
    if (target) {
      const ribbon = dirtyMode ? (dirtyRibbon ?? sim.getBrushedDirtyRibbon()?.ribbon ?? null) : null;
      onPickColor(target, ribbon);
      onActivateOilBrush?.();
    }
  };

  if (!visible) return null;

  const compact = isPhoneUi || isPhotoshopHost || winSize.w < 500;
  const slimHeight = winSize.h < 340;
  const activeMixDisplay = brushedColor ?? pickedHint ?? fgColor;
  const scaleCss = canvasRef.current
    ? canvasRef.current.getBoundingClientRect().width / SIM_W
    : 1;
  const reticleDiameter = Math.max(8, brushSize * 2 * (scaleCss || 1));
  const pickPatchDiameter = Math.max(18, clamp(brushSize * 1.15, 16, 40) * 2 * (scaleCss || 1));

  return (
    <div
      ref={rootRef}
      className="absolute z-[60] select-none flex flex-col rounded-xl bg-[#18191f]/96 backdrop-blur-md border border-[#3a3d4e] shadow-[0_-10px_42px_rgba(0,0,0,0.72)] overflow-hidden text-[#eceef2]"
      style={{
        left: `${winPos.x}px`,
        top: `${winPos.y}px`,
        width: `${winSize.w}px`,
        height: `${winSize.h}px`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Draggable Studio Header (hidden when minimized so ONLY the mixing canvas shows) */}
      {!minimized && (
        <div
          className={`${slimHeight ? 'h-[30px] px-2' : 'h-[34px] px-3'} bg-[#1f2028] border-b border-[#2c2e3b] flex items-center justify-between gap-2 cursor-move shrink-0 touch-none`}
          onPointerDown={(e) => handleWindowDragStart('move', e)}
          onPointerMove={handleWindowDragMove}
          onPointerUp={handleWindowDragEnd}
          onPointerCancel={handleWindowDragEnd}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Grip className="w-3.5 h-3.5 text-[#7f8394] shrink-0" />
            <span className="text-[12px] font-semibold tracking-[-0.01em] text-[#f1f3f8] whitespace-nowrap">
              Oil Paint Mixing Tray
            </span>
            {!compact && (
              <span className="text-[10px] text-[#8d92a3] whitespace-nowrap">
                Tap fresh top tubes to load · Mix matte in center · Right-click to pick
              </span>
            )}
          </div>

          <div
            className="flex items-center gap-1 shrink-0"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={handleResetTubes}
              title="Squeeze Fresh Tube Shelf onto Clean White Tray"
              className="h-[24px] px-2 rounded-md bg-[#282a34] hover:bg-[#343746] border border-[#383a48] text-[10.5px] font-medium text-[#d8dce6] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Tubes</span>
            </button>
            <button
              type="button"
              onClick={handleClearTray}
              title="Wipe Center Mixing Area Clean (Fresh Tube Wells Stay Intact)"
              className="h-[24px] px-2 rounded-md bg-[#282a34] hover:bg-[#3a282c] border border-[#383a48] text-[10.5px] font-medium text-[#d8dce6] hover:text-[#ffb4b4] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3 h-3" />
              {!compact && <span>Wipe Center</span>}
            </button>
            <button
              type="button"
              onClick={() => {
                customGeomRef.current = false;
                setMinimized(true);
              }}
              aria-label="Minimize Paint Mixing Tray to canvas only"
              title="Minimize to Canvas Only"
              className="w-[24px] h-[24px] rounded-md bg-[#282a34] hover:bg-[#383a48] text-[#aeb3c2] hover:text-white inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <Minimize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Paint Mixing Tray"
              className="w-[24px] h-[24px] rounded-md bg-[#282a34] hover:bg-[#383a48] text-[#aeb3c2] hover:text-white inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Mode & Brush Tuning Toolbar */}
      {!minimized && (
      <div className={`${slimHeight ? 'px-2 py-1' : 'px-2.5 py-1.5'} bg-[#1b1c23] border-b border-[#282a36] flex items-center justify-between gap-2 flex-wrap shrink-0`}>
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'brush', label: 'Mix Brush', icon: Brush },
              { id: 'knife', label: 'Knife', icon: Slash },
              { id: 'pick', label: 'Pick', icon: Pipette },
              { id: 'squeeze', label: 'Squeeze', icon: Droplets },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = trayMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTrayMode(item.id)}
                className={`h-[26px] px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#4584f3] border-[#6ea2ff] text-white'
                    : 'bg-[#252630] border-[#333543] text-[#c7cbd6] hover:text-white hover:bg-[#2d2f3c]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={handleToggleDirty}
            aria-pressed={dirtyMode}
            title="Dirty Pick: samples a multi-color patch / unmixed bristles from the tray so the Oil Brush paints realistic multi-pigment streaks"
            className={`h-[26px] px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              dirtyMode
                ? 'bg-[#3c2d23] border-[#e08b4f] text-[#ffe1c6]'
                : 'bg-[#252630] border-[#333543] text-[#c7cbd6] hover:text-white hover:bg-[#2d2f3c]'
            }`}
          >
            <span
              className="w-3 h-3 rounded-[3px] border border-white/40 shrink-0"
              style={{
                background: dirtyRibbon
                  ? dirtyRibbonToGradient(dirtyRibbon)
                  : 'linear-gradient(90deg, #1b65cc 0%, #e68228 52%, #cf2c68 100%)',
              }}
            />
            <span>Dirty</span>
          </button>

          <button
            type="button"
            onClick={handleWipeBrush}
            title="Wipe Oil Bristles Clean on Rag"
            className="h-[26px] px-2 rounded-md border bg-[#252630] border-[#333543] hover:bg-[#313342] text-[#c7cbd6] hover:text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Eraser className="w-3.5 h-3.5 shrink-0" />
            <span>Wipe Brush</span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-[10.5px] text-[#b4b9c8] whitespace-nowrap">
            <span>Size</span>
            <input
              type="range"
              min={8}
              max={42}
              value={brushSize}
              onChange={(e) => setBrushSize(Number(e.target.value))}
              className="w-[68px] accent-[#4584f3] cursor-pointer"
            />
            <span className="w-[26px] text-right font-mono tabular-nums text-[#e6e8ef]">
              {brushSize}
            </span>
          </label>
          <label className="flex items-center gap-1.5 text-[10.5px] text-[#b4b9c8] whitespace-nowrap">
            <span>Creamy</span>
            <input
              type="range"
              min={10}
              max={100}
              value={fluidity}
              onChange={(e) => setFluidity(Number(e.target.value))}
              className="w-[64px] accent-[#4584f3] cursor-pointer"
            />
            <span className="w-[30px] text-right font-mono tabular-nums text-[#e6e8ef]">
              {fluidity}%
            </span>
          </label>
        </div>
      </div>
      )}

      {/* Real Artist Oil Tube Rack */}
      {!minimized && (
      <div className={`${slimHeight ? 'px-2 py-1' : 'px-2.5 py-1.5'} bg-[#16171d] border-b border-[#272935] flex items-center gap-1.5 overflow-x-auto studio-scroll shrink-0`}>
        {TUBE_PIGMENTS.map((tube) => {
          const isSelected = !useFgTube && selectedTubeId === tube.id;
          return (
            <button
              key={tube.id}
              type="button"
              onClick={() => handleTubeClick(tube.id, tube.rgb)}
              onDoubleClick={() => {
                const sim = ensureSim();
                sim.squeezeTubeIntoMixZone(tube.rgb);
                flushCanvas();
              }}
              title={`${tube.name} (${tube.code}) — Tap to load fresh pigment onto bristles · Double-click to drop mound in center`}
              className={`h-[26px] px-1.5 rounded-md border inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                isSelected
                  ? 'bg-[#2a2d3a] border-[#6ca0ff] text-white'
                  : 'bg-[#20222b] border-[#2e303e] hover:border-[#494c60] text-[#cfd3de]'
              }`}
            >
              <span
                className="w-3.5 h-3.5 rounded-sm border border-black/35 shadow-[inset_0_1px_2px_rgba(255,255,255,0.45)] shrink-0"
                style={{ backgroundColor: rgbToHex([tube.rgb[0], tube.rgb[1], tube.rgb[2]]) }}
              />
              <span className="text-[10.5px] font-medium">{tube.shortName}</span>
            </button>
          );
        })}

        <div className="w-px h-4 bg-[#2e303e] shrink-0 mx-0.5" />

        <button
          type="button"
          onClick={handleDropFgOnTray}
          title="Squeeze your current Canvas Foreground Color directly onto the white tray"
          className={`h-[26px] px-2 rounded-md border inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
            useFgTube
              ? 'bg-[#2a2d3a] border-[#6ca0ff] text-white'
              : 'bg-[#22242e] border-[#363949] hover:bg-[#2c2f3d] text-[#d9dde8]'
          }`}
        >
          <span
            className="w-3.5 h-3.5 rounded-sm border border-white/40 shrink-0"
            style={{ backgroundColor: rgbToHex(fgColor) }}
          />
          <span className="text-[10.5px] font-medium">+ Canvas FG</span>
        </button>
      </div>
      )}

      {/* White Matte Porcelain Mixing Tray Canvas */}
      <div className={`flex-1 min-h-0 ${minimized ? 'p-1' : slimHeight ? 'p-1.5' : 'p-2'} bg-[#14151a] flex items-center justify-center relative`}>
        {minimized && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-2 right-2 z-20 flex items-center gap-1 p-0.5 rounded-lg bg-[#16161b]/88 backdrop-blur-md border border-white/18 shadow-lg"
          >
            <button
              type="button"
              onClick={() => {
                customGeomRef.current = false;
                setMinimized(false);
              }}
              aria-label="Expand Paint Mixing Tray"
              title="Expand Mix Tray"
              className="w-[24px] h-[24px] rounded-md bg-white/8 hover:bg-white/18 text-[#e6e8ef] inline-flex items-center justify-center cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Paint Mixing Tray"
              title="Close Mix Tray"
              className="w-[24px] h-[24px] rounded-md bg-white/8 hover:bg-[#d94848]/45 text-[#e6e8ef] inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
        <div
          className="relative w-full h-full rounded-[14px] bg-[#eceef2] p-[5px] shadow-[inset_0_2px_6px_rgba(255,255,255,0.9),inset_0_-3px_8px_rgba(120,126,140,0.32),0_4px_18px_rgba(0,0,0,0.45)] border border-[#d6d9e2] flex items-center justify-center overflow-hidden"
        >
          <div className="relative w-full h-full rounded-[10px] overflow-hidden bg-[#f4f5f8] shadow-[inset_0_1px_5px_rgba(60,65,80,0.16)]">
            <canvas
              ref={canvasRef}
              width={SIM_W}
              height={SIM_H}
              onContextMenu={(e) => e.preventDefault()}
              onPointerDown={handleTrayPointerDown}
              onPointerMove={handleTrayPointerMove}
              onPointerUp={handleTrayPointerUp}
              onPointerCancel={handleTrayPointerUp}
              onPointerLeave={() => setHoverInfo(null)}
              className="block w-full h-full touch-none"
              style={{
                cursor: trayMode === 'pick' ? 'crosshair' : trayMode === 'squeeze' ? 'cell' : 'none',
              }}
            />

            {/* Live Brush / Knife / Pick Reticle Overlay */}
            {hoverInfo && trayMode !== 'squeeze' && (
              <div
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                style={{
                  left: `${hoverInfo.cssX}px`,
                  top: `${hoverInfo.cssY}px`,
                }}
              >
                {trayMode === 'pick' ? (
                  dirtyMode ? (
                    <div className="relative flex flex-col items-center">
                      <div
                        className="rounded-full border border-dashed border-[#242834]/85 shadow-[0_0_0_1px_rgba(255,255,255,0.75)]"
                        style={{
                          width: `${pickPatchDiameter}px`,
                          height: `${pickPatchDiameter}px`,
                        }}
                      />
                      {hoverInfo.sampleRibbon && (
                        <div
                          className="mt-1 w-10 h-2.5 rounded-sm border border-white shadow-[0_1px_4px_rgba(0,0,0,0.7)]"
                          style={{ background: dirtyRibbonToGradient(hoverInfo.sampleRibbon) }}
                        />
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <div
                        className="w-6 h-6 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.7)]"
                        style={{
                          backgroundColor: hoverInfo.sampleRgb
                            ? rgbToHex(hoverInfo.sampleRgb)
                            : 'transparent',
                        }}
                      />
                    </div>
                  )
                ) : (
                  <div
                    className={`border ${
                      trayMode === 'knife' ? 'rounded-sm border-[#2a2f3d]/80' : 'rounded-full border-[#2a2f3d]/75'
                    } shadow-[0_0_0_1px_rgba(255,255,255,0.65)]`}
                    style={{
                      width: `${reticleDiameter}px`,
                      height:
                        trayMode === 'knife'
                          ? `${Math.max(7, reticleDiameter * 0.34)}px`
                          : `${Math.max(8, reticleDiameter * 0.56)}px`,
                      backgroundColor: brushedColor
                        ? `rgba(${brushedColor[0]}, ${brushedColor[1]}, ${brushedColor[2]}, 0.22)`
                        : 'transparent',
                    }}
                  />
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer: Active Brush Mix + Dirty Streak Strip + Instant Oil Brush Sync */}
      {!minimized && (
      <div className="h-[42px] px-3 bg-[#1d1e26] border-t border-[#2c2e3b] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              const target = brushedColor ?? pickedHint;
              if (target) {
                const sim = ensureSim();
                const ribbon = dirtyMode ? (dirtyRibbon ?? sim.getBrushedDirtyRibbon()?.ribbon ?? null) : null;
                onPickColor(target, ribbon);
              }
            }}
            title="Click to send your current tray mix to the Canvas Oil Brush"
            className="flex items-center gap-2 cursor-pointer group shrink-0"
          >
            <span
              className="w-7 h-6 rounded-md border border-white/45 shadow-inner shrink-0"
              style={
                dirtyMode && dirtyRibbon
                  ? { background: dirtyRibbonToGradient(dirtyRibbon) }
                  : {
                      backgroundColor: brushedColor
                        ? rgbToHex(brushedColor)
                        : pickedHint
                        ? rgbToHex(pickedHint)
                        : '#2b2d37',
                    }
              }
            />
            <div className="flex flex-col text-left leading-tight">
              <span className="text-[10px] text-[#989dae] whitespace-nowrap">
                {dirtyMode && dirtyRibbon
                  ? 'Dirty Streaks'
                  : brushedColor
                  ? `Brush Mix (${brushLoadPct}%)`
                  : 'Brush Clean'}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#eef0f6] group-hover:text-white">
                {rgbToHex(activeMixDisplay).toUpperCase()}
              </span>
            </div>
          </button>

          <div className="w-px h-5 bg-[#2e303e] shrink-0" />

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className="w-4 h-4 rounded-sm border border-white/40 shrink-0"
              style={
                dirtyMode && dirtyRibbon
                  ? { background: dirtyRibbonToGradient(dirtyRibbon) }
                  : { backgroundColor: rgbToHex(fgColor) }
              }
            />
            <span className="text-[10.5px] text-[#b8bdcc] whitespace-nowrap">Canvas FG</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setAutoSyncFg((v) => !v)}
            aria-pressed={autoSyncFg}
            title="Automatically sync your mixed tray color into your active Oil Brush on stroke lift"
            className={`h-[26px] px-2 rounded-md border text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              autoSyncFg
                ? 'bg-[#2b4d82]/55 border-[#5a8ef0] text-[#dce8ff]'
                : 'bg-[#262832] border-[#353746] text-[#aeb3c4] hover:text-white'
            }`}
          >
            <Check className={`w-3 h-3 ${autoSyncFg ? 'opacity-100' : 'opacity-35'}`} />
            <span>Live Sync</span>
          </button>

          <button
            type="button"
            onClick={handleApplyMixNow}
            disabled={!brushedColor && !pickedHint}
            title="Apply mixed paint to your active brush or lasso on canvas"
            className="h-[26px] px-2.5 rounded-md bg-[#4584f3] hover:bg-[#5993f6] disabled:opacity-40 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Paintbrush className="w-3.5 h-3.5 shrink-0" />
            <span>Use Paint</span>
          </button>

          {/* Bottom-right corner resize grip */}
          <div
            onPointerDown={(e) => handleWindowDragStart('resize', e)}
            onPointerMove={handleWindowDragMove}
            onPointerUp={handleWindowDragEnd}
            onPointerCancel={handleWindowDragEnd}
            title="Drag to resize tray"
            className="w-4 h-6 flex items-end justify-end cursor-nwse-resize text-[#6d7285] hover:text-[#b4b9c8] touch-none shrink-0"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" className="opacity-80">
              <path d="M9 1L1 9M9 5L5 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </div>
        </div>
      </div>
      )}
    </div>
  );
};
