import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Download,
  Eraser,
  Eye,
  EyeOff,
  Film,
  ImagePlus,
  Layers,
  MoveHorizontal,
  Pause,
  Pin,
  Play,
  Plus,
  Repeat,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  StepBack,
  StepForward,
  Trash2,
  X,
} from 'lucide-react';
import {
  ANIMATION_FPS_PRESETS,
  AnimationExportFormat,
  AnimationFrame,
  AnimationTimelineTrack,
  OnionSkinSettings,
} from '../types/animation';

import { AnimationRigState, BoneInterpolation } from '../types/rig';

interface AnimationTimelineProps {
  frames: AnimationFrame[];
  activeFrameIndex: number;
  selectedFrameIndices?: number[];
  multiSelectMode?: boolean;
  onToggleMultiSelectMode?: () => void;
  onSelectFrameCard?: (
    index: number,
    opts?: { shiftKey?: boolean; metaOrCtrlKey?: boolean }
  ) => void;
  onMoveFramesBlock?: (
    sourceIndices: number[],
    targetIndex: number,
    placement: 'before' | 'after'
  ) => void;
  onCopyFrames?: () => void;
  onPasteFrames?: (placement?: 'before' | 'after', targetIndex?: number) => void;
  canPasteFrames?: boolean;
  onDeleteSelectedFrames?: () => void;
  playbackRange?: { start: number; end: number } | null;
  effectivePlaybackRange?: { start: number; end: number };
  onClearPlaybackRange?: () => void;
  docW: number;
  docH: number;
  fps: number;
  loop: boolean;
  isPlaying: boolean;
  onionSkin: OnionSkinSettings;
  isPhoneUi: boolean;
  isPhoneLandscape: boolean;
  exportBusy: boolean;
  exportProgress: number | null;
  rigState?: AnimationRigState;
  autoKeyframe?: boolean;
  onToggleAutoKeyframe?: () => void;
  onCreateKeySpan?: () => void;
  onHoldToFrame?: () => void;
  onSetTimelineLength?: (nextCount: number) => void;
  onMoveKeyframe?: (
    channel: 'bones' | 'vectors' | 'puppet',
    fromFrame: number,
    toFrame: number
  ) => void;
  tracks?: AnimationTimelineTrack[];
  activeTrackId?: string;
  onSelectTrack?: (trackId: string) => void;
  onAddTrack?: (placement?: 'below' | 'above') => void;
  onDeleteTrack?: (trackId: string) => void;
  onToggleTrackVisible?: (trackId: string) => void;
  onMoveTrack?: (trackId: string, delta: -1 | 1) => void;
  onSelectFrame: (index: number) => void;
  onScrubFrame?: (index: number) => void;
  onStepFrame: (delta: number) => void;
  onTogglePlay: () => void;
  onToggleLoop: () => void;
  onChangeFps: (fps: number) => void;
  onChangeOnionSkin: (next: OnionSkinSettings) => void;
  onAddBlankFrame: () => void;
  onDuplicateFrame: () => void;
  onDeleteFrame: (index: number) => void;
  onClearFrame: () => void;
  onMoveFrame: (index: number, delta: -1 | 1) => void;
  onChangeHoldFrames: (index: number, hold: number) => void;
  onImportFromPaintStudio: () => void;
  onExportAnimation: (format: AnimationExportFormat) => void;
  onAddBoneKeyframe?: (frameIndex: number) => void;
  onDeleteBoneKeyframe?: (frameIndex: number) => void;
  onCycleBoneInterpolation?: (frameIndex: number) => void;
  onAddVectorKeyframe?: (frameIndex: number) => void;
  onDeleteVectorKeyframe?: (frameIndex: number) => void;
  onAddPuppetKeyframe?: (frameIndex: number) => void;
  onDeletePuppetKeyframe?: (frameIndex: number) => void;
  canPasteShape?: boolean;
  onCopyShape?: () => void;
  onPasteShapeInPlace?: () => void;
}

export interface AnimationTimelineHandle {
  setPlayingFrameIndex: (index: number) => void;
}

function formatTimecode(frames: AnimationFrame[], activeIndex: number, fps: number): string {
  const safeFps = Math.max(1, fps);
  let startTick = 0;
  for (let i = 0; i < activeIndex && i < frames.length; i++) {
    startTick += Math.max(1, frames[i].holdFrames);
  }
  const sec = startTick / safeFps;
  const mins = Math.floor(sec / 60);
  const remSec = sec - mins * 60;
  return `${String(mins).padStart(2, '0')}:${remSec.toFixed(2).padStart(5, '0')}`;
}

export const AnimationTimeline = React.forwardRef<AnimationTimelineHandle, AnimationTimelineProps>(
  (
    {
      frames,
      activeFrameIndex,
      selectedFrameIndices,
      multiSelectMode = false,
      onToggleMultiSelectMode,
      onSelectFrameCard,
      onMoveFramesBlock,
      onCopyFrames,
      onPasteFrames,
      canPasteFrames = false,
      onDeleteSelectedFrames,
      playbackRange,
      effectivePlaybackRange,
      onClearPlaybackRange,
      docW,
      docH,
      fps,
      loop,
      isPlaying,
      onionSkin,
      isPhoneUi,
      isPhoneLandscape,
      exportBusy,
      exportProgress,
      rigState,
      autoKeyframe = true,
      onToggleAutoKeyframe,
      onCreateKeySpan,
      onHoldToFrame,
      onSetTimelineLength,
      onMoveKeyframe,
      tracks,
      activeTrackId,
      onSelectTrack,
      onAddTrack,
      onDeleteTrack,
      onToggleTrackVisible,
      onMoveTrack,
      onSelectFrame,
      onScrubFrame,
      onStepFrame,
      onTogglePlay,
      onToggleLoop,
      onChangeFps,
      onChangeOnionSkin,
      onAddBlankFrame,
      onDuplicateFrame,
      onDeleteFrame,
      onClearFrame,
      onMoveFrame,
      onChangeHoldFrames,
      onImportFromPaintStudio,
      onExportAnimation,
      onAddBoneKeyframe,
      onDeleteBoneKeyframe,
      onCycleBoneInterpolation,
      onAddVectorKeyframe,
      onDeleteVectorKeyframe,
      onAddPuppetKeyframe,
      onDeletePuppetKeyframe,
      canPasteShape = false,
      onCopyShape,
      onPasteShapeInPlace,
    },
    ref
  ) => {
  const [stripCollapsed, setStripCollapsed] = useState<boolean>(isPhoneLandscape);
  const [openPopover, setOpenPopover] = useState<'fps' | 'onion' | 'export' | 'length' | null>(null);
  const [customLengthInput, setCustomLengthInput] = useState<string>(() => String(frames.length));
  const [pendingMovePlacement, setPendingMovePlacement] = useState<'before' | 'after' | null>(null);
  const [dragFrameState, setDragFrameState] = useState<{
    sources: number[];
    target: number;
    placement: 'before' | 'after';
  } | null>(null);
  const [draggingKey, setDraggingKey] = useState<{
    channel: 'bones' | 'vectors' | 'puppet';
    origFrame: number;
    currentFrame: number;
  } | null>(null);
  const stripScrollRef = useRef<HTMLDivElement>(null);
  const activeCardRef = useRef<HTMLDivElement>(null);
  const frameCardRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const playingIdxRef = useRef<number>(activeFrameIndex);
  const frameNumDisplayRef = useRef<HTMLElement>(null);
  const timecodeDisplayRef = useRef<HTMLSpanElement>(null);
  const scrubberTrackRef = useRef<HTMLDivElement>(null);
  const scrubberHeadRef = useRef<HTMLDivElement>(null);
  const scrubberDragRef = useRef<number | null>(null);
  const dragSourcesRef = useRef<number[]>([]);
  const keyDragRef = useRef<{
    pointerId: number;
    channel: 'bones' | 'vectors' | 'puppet';
    origFrame: number;
    currentFrame: number;
    startX: number;
    moved: boolean;
    trackEl: HTMLDivElement;
  } | null>(null);

  const selectedList =
    selectedFrameIndices && selectedFrameIndices.length > 0
      ? selectedFrameIndices
      : [activeFrameIndex];
  const selectedSet = new Set(selectedList);
  const selectedCount = selectedSet.size;
  const playRange = effectivePlaybackRange ?? { start: 0, end: Math.max(0, frames.length - 1) };

  useEffect(() => {
    setCustomLengthInput(String(frames.length));
  }, [frames.length]);

  useEffect(() => {
    playingIdxRef.current = activeFrameIndex;
  }, [activeFrameIndex]);

  useImperativeHandle(
    ref,
    () => ({
      setPlayingFrameIndex: (nextIdx: number) => {
        const prevIdx = playingIdxRef.current;
        playingIdxRef.current = nextIdx;
        if (prevIdx !== nextIdx) {
          const prevEl = frameCardRefs.current.get(prevIdx);
          if (prevEl) {
            prevEl.classList.remove('border-[#4584f3]', 'ring-2', 'ring-[#4584f3]/35', 'scale-[1.02]');
            prevEl.classList.add('border-[#2c2d39]', 'opacity-85');
          }
          const nextEl = frameCardRefs.current.get(nextIdx);
          if (nextEl) {
            nextEl.classList.remove('border-[#2c2d39]', 'opacity-85');
            nextEl.classList.add('border-[#4584f3]', 'ring-2', 'ring-[#4584f3]/35', 'scale-[1.02]');
            nextEl.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
          }
        }
        if (scrubberHeadRef.current) {
          const count = Math.max(1, frames.length);
          const pct = count === 1 ? 50 : ((nextIdx + 0.5) / count) * 100;
          scrubberHeadRef.current.style.left = `${pct}%`;
        }
        if (frameNumDisplayRef.current) {
          frameNumDisplayRef.current.textContent = String(nextIdx + 1);
        }
        if (timecodeDisplayRef.current) {
          timecodeDisplayRef.current.textContent = `${formatTimecode(frames, nextIdx, fps)}s`;
        }
      },
    }),
    [frames, fps]
  );

  useEffect(() => {
    if (isPhoneLandscape) {
      setStripCollapsed(true);
    }
  }, [isPhoneLandscape]);

  useEffect(() => {
    if (stripCollapsed) return;
    const el = activeCardRef.current;
    if (el) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: isPlaying ? 'auto' : 'smooth' });
    }
  }, [activeFrameIndex, stripCollapsed, isPlaying]);

  const activeFrame = frames[activeFrameIndex];
  const totalHoldTicks = frames.reduce((sum, f) => sum + Math.max(1, f.holdFrames), 0);
  const durationSec = (totalHoldTicks / Math.max(1, fps)).toFixed(1);
  const thumbAspect = Math.max(0.55, Math.min(1.75, docW / Math.max(1, docH)));
  const cardHeight = isPhoneUi ? 46 : 62;
  const cardWidth = Math.round(cardHeight * thumbAspect);

  return (
    <section
      aria-label="Animation Timeline"
      onPointerDown={(e) => e.stopPropagation()}
      className="relative bg-[#15151a] border-t border-[#292933] shrink-0 z-30 select-none"
      style={{
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
      }}
    >
      {/* Popovers (FPS / Onion Skin / Export) */}
      {openPopover === 'fps' && (
        <div
          className="absolute bottom-full left-2 sm:left-4 mb-2 z-40 w-[264px] max-w-[calc(100vw-16px)] max-h-[48dvh] overflow-y-auto studio-scroll p-3 rounded-xl bg-[#1a1a21]/95 backdrop-blur-md border border-[#343646] shadow-[0_14px_34px_rgba(0,0,0,0.75)]"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11.5px] font-semibold text-[#eceef2]">Frame Rate (FPS)</span>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              aria-label="Close FPS settings"
              className="p-1 rounded-md bg-[#252530] text-[#989aa6] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5 mb-2.5">
            {ANIMATION_FPS_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onChangeFps(p)}
                className={`h-[30px] rounded-lg text-[11px] font-mono tabular-nums font-semibold cursor-pointer border transition-colors ${
                  fps === p
                    ? 'bg-[#4584f3] border-[#8ab4ff]/70 text-white'
                    : 'bg-[#22222c] border-[#313240] text-[#c7c9d4] hover:text-white'
                }`}
              >
                {p} fps
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={1}
              max={30}
              step={1}
              value={fps}
              onChange={(e) => onChangeFps(Number(e.target.value))}
              aria-label="Frames per second"
              className="flex-1 accent-[#4584f3] cursor-pointer"
            />
            <span className="w-[46px] text-right text-[11px] font-mono tabular-nums text-[#dce0ea]">
              {fps} fps
            </span>
          </div>
          <p className="mt-2 text-[10px] text-[#8d90a0]">
            12 fps is classic hand-drawn animation on 2s. 24 fps is cinema standard.
          </p>
        </div>
      )}

      {openPopover === 'onion' && (
        <div
          className="absolute bottom-full left-2 sm:left-28 mb-2 z-40 w-[288px] max-w-[calc(100vw-16px)] max-h-[48dvh] overflow-y-auto studio-scroll p-3 rounded-xl bg-[#1a1a21]/95 backdrop-blur-md border border-[#343646] shadow-[0_14px_34px_rgba(0,0,0,0.75)] space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#7dd3fc]" />
              <span className="text-[11.5px] font-semibold text-[#eceef2]">Onion Skin</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChangeOnionSkin({ ...onionSkin, enabled: !onionSkin.enabled })}
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold cursor-pointer ${
                  onionSkin.enabled
                    ? 'bg-[#4584f3] text-white'
                    : 'bg-[#262632] text-[#9ca3af]'
                }`}
              >
                {onionSkin.enabled ? 'On' : 'Off'}
              </button>
              <button
                type="button"
                onClick={() => setOpenPopover(null)}
                aria-label="Close onion skin settings"
                className="p-1 rounded-md bg-[#252530] text-[#989aa6] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="flex items-center justify-between text-[10px] text-[#f87171] font-medium mb-1">
                <span>Before Frames</span>
                <span className="font-mono tabular-nums">{onionSkin.prevCount}</span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {[0, 1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => onChangeOnionSkin({ ...onionSkin, prevCount: n })}
                    className={`h-[28px] rounded-md text-[10.5px] font-mono font-semibold cursor-pointer ${
                      onionSkin.prevCount === n
                        ? 'bg-[#ef4444] text-white'
                        : 'bg-[#24242e] text-[#b4b7c4] hover:text-white'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between text-[10px] text-[#2dd4bf] font-medium mb-1">
                <span>After Frames</span>
                <span className="font-mono tabular-nums">{onionSkin.nextCount}</span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {[0, 1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => onChangeOnionSkin({ ...onionSkin, nextCount: n })}
                    className={`h-[28px] rounded-md text-[10.5px] font-mono font-semibold cursor-pointer ${
                      onionSkin.nextCount === n
                        ? 'bg-[#0d9488] text-white'
                        : 'bg-[#24242e] text-[#b4b7c4] hover:text-white'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[10.5px] text-[#cbd5e1] mb-1">
              <span>Ghost Opacity</span>
              <span className="font-mono tabular-nums">{onionSkin.opacity}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={80}
              step={2}
              value={onionSkin.opacity}
              onChange={(e) => onChangeOnionSkin({ ...onionSkin, opacity: Number(e.target.value) })}
              aria-label="Onion skin opacity"
              className="w-full accent-[#4584f3] cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#282936]">
            <button
              type="button"
              onClick={() => onChangeOnionSkin({ ...onionSkin, tinted: !onionSkin.tinted })}
              className={`flex-1 h-[30px] rounded-lg text-[10.5px] font-semibold cursor-pointer border ${
                onionSkin.tinted
                  ? 'bg-[#23293a] border-[#4584f3]/60 text-[#cfe0ff]'
                  : 'bg-[#23232c] border-[#31313d] text-[#9ca3af]'
              }`}
            >
              {onionSkin.tinted ? 'Color Tint: Red / Teal' : 'Original Colors'}
            </button>
            <button
              type="button"
              onClick={() => onChangeOnionSkin({ ...onionSkin, loopWrap: !onionSkin.loopWrap })}
              className={`h-[30px] px-2.5 rounded-lg text-[10.5px] font-semibold cursor-pointer border ${
                onionSkin.loopWrap
                  ? 'bg-[#23293a] border-[#4584f3]/60 text-[#cfe0ff]'
                  : 'bg-[#23232c] border-[#31313d] text-[#9ca3af]'
              }`}
            >
              Loop Ghost
            </button>
          </div>
        </div>
      )}

      {openPopover === 'export' && (
        <div
          className="absolute bottom-full right-2 sm:right-4 mb-2 z-40 w-[290px] max-w-[calc(100vw-16px)] max-h-[48dvh] overflow-y-auto studio-scroll p-3 rounded-xl bg-[#1a1a21]/95 backdrop-blur-md border border-[#343646] shadow-[0_14px_34px_rgba(0,0,0,0.75)] space-y-2"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Film className="w-3.5 h-3.5 text-[#7ab8ff]" />
              <span className="text-[11.5px] font-semibold text-[#eceef2]">Export Animation</span>
            </div>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              aria-label="Close export menu"
              className="p-1 rounded-md bg-[#252530] text-[#989aa6] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="text-[10.5px] text-[#9ca3af] font-mono tabular-nums">
            {frames.length} {frames.length === 1 ? 'frame' : 'frames'} · {fps} fps · {durationSec}s
          </div>

          {exportBusy && exportProgress !== null ? (
            <div className="py-2 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#cfe0ff]">
                <span>Rendering frames...</span>
                <span className="font-mono tabular-nums">{exportProgress}%</span>
              </div>
              <div className="h-2 rounded-full bg-[#242530] overflow-hidden">
                <div
                  className="h-full bg-[#4584f3] transition-all duration-150"
                  style={{ width: `${Math.max(4, exportProgress)}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  onExportAnimation('webm');
                }}
                className="w-full p-2 rounded-lg bg-[#2563eb] hover:bg-[#3b82f6] text-white text-left cursor-pointer transition-colors"
              >
                <div className="text-[11.5px] font-semibold">Movie Video (WebM / MP4)</div>
                <div className="text-[10px] text-[#dbeafe]">
                  Full-res playback with paper, holds &amp; lighting
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  onExportAnimation('zip');
                }}
                className="w-full p-2 rounded-lg bg-[#23242e] hover:bg-[#2d2f3c] border border-[#343646] text-left cursor-pointer transition-colors"
              >
                <div className="text-[11.5px] font-semibold text-[#eceef2]">PNG Frame Sequence (.zip)</div>
                <div className="text-[10px] text-[#9ca3af]">
                  Lossless frame-0001..N files for editing apps
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  onExportAnimation('spritesheet');
                }}
                className="w-full p-2 rounded-lg bg-[#23242e] hover:bg-[#2d2f3c] border border-[#343646] text-left cursor-pointer transition-colors"
              >
                <div className="text-[11.5px] font-semibold text-[#eceef2]">Sprite Sheet (.png)</div>
                <div className="text-[10px] text-[#9ca3af]">
                  All frames arranged in a single grid image
                </div>
              </button>
            </div>
          )}
        </div>
      )}

      {openPopover === 'length' && onSetTimelineLength && (
        <div
          className="absolute bottom-full right-4 sm:right-40 mb-2 z-40 w-[264px] max-w-[calc(100vw-16px)] max-h-[48dvh] overflow-y-auto studio-scroll p-3 rounded-xl bg-[#1a1a21]/95 backdrop-blur-md border border-[#343646] shadow-[0_14px_34px_rgba(0,0,0,0.75)] space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] font-semibold text-[#eceef2]">Timeline Length</span>
            <button
              type="button"
              onClick={() => setOpenPopover(null)}
              aria-label="Close timeline length settings"
              className="p-1 rounded-md bg-[#252530] text-[#989aa6] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1">
            {[25, 50, 100, 250].map((addN) => (
              <button
                key={addN}
                type="button"
                onClick={() => onSetTimelineLength(frames.length + addN)}
                className="h-[28px] rounded-md bg-[#22222c] hover:bg-[#2d3242] border border-[#313240] text-[10.5px] font-mono font-semibold text-[#cfe0ff] cursor-pointer"
              >
                +{addN}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = parseInt(customLengthInput, 10);
              if (Number.isFinite(parsed) && parsed >= 1) {
                onSetTimelineLength(parsed);
                setOpenPopover(null);
              }
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="number"
              min={1}
              max={2000}
              value={customLengthInput}
              onChange={(e) => setCustomLengthInput(e.target.value)}
              aria-label="Custom total frame count"
              className="flex-1 h-[28px] px-2 rounded-md bg-[#131318] border border-[#313240] text-[11px] font-mono text-white outline-none focus:border-[#4584f3]"
            />
            <button
              type="submit"
              className="h-[28px] px-3 rounded-md bg-[#4584f3] hover:bg-[#5b96f8] text-white text-[11px] font-semibold cursor-pointer"
            >
              Apply
            </button>
          </form>
          <p className="text-[10px] text-[#8d90a0]">
            Extend to any number of frames (up to 2,000). New frames start blank; scrub and press H to hold any drawing up to that frame.
          </p>
        </div>
      )}

      {/* Transport & Quick Frame Controls Bar */}
      <div
        className={`px-2 sm:px-3 ${
          isPhoneUi ? 'py-1 gap-1' : 'py-1.5 gap-1.5'
        } flex items-center justify-between overflow-x-auto studio-scroll border-b border-[#24242d]`}
      >
        {/* Left: Playback Transport & FPS & Onion */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onSelectFrame(0)}
            disabled={activeFrameIndex === 0}
            title="Jump to First Frame"
            aria-label="Jump to First Frame"
            className={`${
              isPhoneUi ? 'w-[34px] h-[34px]' : 'w-[30px] h-[30px]'
            } rounded-lg bg-[#22222c] hover:bg-[#2d2e3a] text-[#d4d6de] disabled:opacity-35 inline-flex items-center justify-center cursor-pointer`}
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onStepFrame(-1)}
            disabled={frames.length <= 1}
            title="Previous Frame (,)"
            aria-label="Previous Frame"
            className={`${
              isPhoneUi ? 'w-[34px] h-[34px]' : 'w-[30px] h-[30px]'
            } rounded-lg bg-[#22222c] hover:bg-[#2d2e3a] text-[#d4d6de] disabled:opacity-35 inline-flex items-center justify-center cursor-pointer`}
          >
            <StepBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            title={isPlaying ? 'Pause Animation (Shift+Space)' : 'Play Animation (Shift+Space)'}
            aria-label={isPlaying ? 'Pause Animation' : 'Play Animation'}
            className={`${
              isPhoneUi ? 'h-[34px] px-3' : 'h-[32px] px-3.5'
            } rounded-lg inline-flex items-center gap-1.5 text-[11.5px] font-semibold cursor-pointer shadow-sm transition-colors ${
              isPlaying
                ? 'bg-[#e11d48] hover:bg-[#f43f5e] text-white'
                : 'bg-[#4584f3] hover:bg-[#5b96f8] text-white'
            }`}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            onClick={() => onStepFrame(1)}
            disabled={frames.length <= 1}
            title="Next Frame (.)"
            aria-label="Next Frame"
            className={`${
              isPhoneUi ? 'w-[34px] h-[34px]' : 'w-[30px] h-[30px]'
            } rounded-lg bg-[#22222c] hover:bg-[#2d2e3a] text-[#d4d6de] disabled:opacity-35 inline-flex items-center justify-center cursor-pointer`}
          >
            <StepForward className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSelectFrame(frames.length - 1)}
            disabled={activeFrameIndex === frames.length - 1}
            title="Jump to Last Frame"
            aria-label="Jump to Last Frame"
            className={`${
              isPhoneUi ? 'w-[34px] h-[34px]' : 'w-[30px] h-[30px]'
            } rounded-lg bg-[#22222c] hover:bg-[#2d2e3a] text-[#d4d6de] disabled:opacity-35 inline-flex items-center justify-center cursor-pointer`}
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleLoop}
            aria-pressed={loop}
            title={loop ? 'Loop Playback: On' : 'Loop Playback: Off'}
            aria-label="Toggle Loop Playback"
            className={`${
              isPhoneUi ? 'w-[34px] h-[34px]' : 'w-[30px] h-[30px]'
            } rounded-lg border inline-flex items-center justify-center cursor-pointer transition-colors ${
              loop
                ? 'bg-[#23324d] border-[#4584f3]/70 text-[#93c5fd]'
                : 'bg-[#22222c] border-[#313240] text-[#8d90a0] hover:text-white'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          <div className="w-px h-5 bg-[#2a2b36] mx-0.5 shrink-0" />

          <button
            type="button"
            onClick={() => setOpenPopover((p) => (p === 'fps' ? null : 'fps'))}
            aria-expanded={openPopover === 'fps'}
            title="Animation Frame Rate (FPS)"
            className={`${
              isPhoneUi ? 'h-[34px] px-2' : 'h-[30px] px-2.5'
            } rounded-lg border border-[#313240] bg-[#21212a] hover:bg-[#2b2c38] text-[#eceef2] inline-flex items-center gap-1 text-[11px] font-mono tabular-nums font-semibold cursor-pointer`}
          >
            <span>{fps}</span>
            <span className="text-[9.5px] font-sans text-[#9497a6]">fps</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeOnionSkin({ ...onionSkin, enabled: !onionSkin.enabled })}
            aria-pressed={onionSkin.enabled}
            title="Toggle Onion Skin Ghost Frames"
            className={`${
              isPhoneUi ? 'h-[34px] px-2' : 'h-[30px] px-2.5'
            } rounded-lg border inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer transition-colors ${
              onionSkin.enabled
                ? 'bg-[#1c2f34] border-[#2dd4bf]/65 text-[#99f6e4]'
                : 'bg-[#21212a] border-[#313240] text-[#989aa6] hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Onion</span>
          </button>

          <button
            type="button"
            onClick={() => setOpenPopover((p) => (p === 'onion' ? null : 'onion'))}
            aria-expanded={openPopover === 'onion'}
            title="Configure Onion Skin Before/After Frames & Opacity"
            aria-label="Onion Skin Settings"
            className={`${
              isPhoneUi ? 'w-[34px] h-[34px]' : 'w-[30px] h-[30px]'
            } rounded-lg border inline-flex items-center justify-center cursor-pointer transition-colors ${
              openPopover === 'onion'
                ? 'bg-[#0d9488] border-[#5eead4]/75 text-white'
                : 'bg-[#21212a] border-[#313240] text-[#a5a8b6] hover:text-white'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Center/Right: Frame Timing Readout + Key Span + Frame Actions + Export */}
        <div className="flex items-center gap-1 shrink-0">
          <div className="hidden md:flex items-center gap-1.5 px-1.5 text-[11px] font-mono tabular-nums text-[#a6a9b6]">
            <button
              type="button"
              onClick={() => onSetTimelineLength && setOpenPopover((p) => (p === 'length' ? null : 'length'))}
              title="Click to extend or set exact timeline frame count"
              className="px-1.5 py-0.5 rounded bg-[#21212a] hover:bg-[#2b2c38] border border-[#313240] cursor-pointer"
            >
              F<strong ref={frameNumDisplayRef} className="text-white">{activeFrameIndex + 1}</strong>/{frames.length}
            </button>
            {onSetTimelineLength && (
              <button
                type="button"
                onClick={() => onSetTimelineLength(frames.length + 25)}
                title="Extend timeline by +25 frames"
                className="px-1.5 py-0.5 rounded bg-[#21212a] hover:bg-[#2b2c38] border border-[#313240] text-[10px] font-semibold text-[#93c5fd] cursor-pointer"
              >
                +25
              </button>
            )}
            <span className="text-[#565968]">·</span>
            <span ref={timecodeDisplayRef}>{formatTimecode(frames, activeFrameIndex, fps)}s</span>
          </div>

          {onHoldToFrame && (
            <button
              type="button"
              onClick={onHoldToFrame}
              title="Hold Drawing Here (H): Extends the latest drawing strictly up to the current slider frame without filling later frames"
              className={`${
                isPhoneUi ? 'h-[34px] px-2' : 'h-[30px] px-2.5'
              } rounded-lg bg-[#1d2e3d] hover:bg-[#263f54] border border-[#38bdf8]/55 text-[#bae6fd] inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer`}
            >
              <Pin className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>{isPhoneUi ? 'Hold' : 'Hold (H)'}</span>
            </button>
          )}

          {onCreateKeySpan && (
            <button
              type="button"
              onClick={onCreateKeySpan}
              title="Key / Stop Here (K): Defines start & end frame visibility + active playback range for drawings, liquid shapes, vectors, bones, and puppets"
              className={`${
                isPhoneUi ? 'h-[34px] px-2' : 'h-[30px] px-2.5'
              } rounded-lg bg-[#253654] hover:bg-[#314870] border border-[#60a5fa]/65 text-[#dbeafe] inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer`}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#7dd3fc]" />
              <span>{isPhoneUi ? 'Key (K)' : 'Key / Stop (K)'}</span>
            </button>
          )}

          {onToggleAutoKeyframe && (
            <button
              type="button"
              onClick={onToggleAutoKeyframe}
              aria-pressed={autoKeyframe}
              title="Auto-Keyframe: automatically adds timeline keyframes when transforming bones, vectors, liquid shapes, or puppets"
              className={`${
                isPhoneUi ? 'h-[34px] px-2' : 'h-[30px] px-2'
              } rounded-lg border inline-flex items-center gap-1 text-[10.5px] font-semibold cursor-pointer transition-colors ${
                autoKeyframe
                  ? 'bg-[#2a1d14] border-[#f59e0b]/70 text-[#fcd34d]'
                  : 'bg-[#21212a] border-[#313240] text-[#8d90a0] hover:text-white'
              }`}
            >
              <span
                className={`w-2 h-2 rotate-45 ${
                  autoKeyframe ? 'bg-[#f59e0b]' : 'bg-[#6b7280]'
                }`}
              />
              <span className="hidden sm:inline">Auto</span>
            </button>
          )}

          <button
            type="button"
            onClick={onAddBlankFrame}
            title="Add Blank Frame After Current"
            className={`${
              isPhoneUi ? 'h-[34px] px-2' : 'h-[30px] px-2.5'
            } rounded-lg bg-[#23242e] hover:bg-[#2f313e] border border-[#343646] text-[#eceef2] inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer`}
          >
            <Plus className="w-3.5 h-3.5 text-[#7ab8ff]" />
            <span>Frame</span>
          </button>

          <button
            type="button"
            onClick={onDuplicateFrame}
            title="Duplicate Frame After Current"
            className={`${
              isPhoneUi ? 'h-[34px] px-2' : 'h-[30px] px-2.5'
            } rounded-lg bg-[#23242e] hover:bg-[#2f313e] border border-[#343646] text-[#eceef2] inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer transition-colors`}
          >
            <Copy className="w-3.5 h-3.5 text-[#a7f3d0]" />
            <span className="hidden sm:inline">Duplicate</span>
          </button>

          {onCopyShape && (
            <button
              type="button"
              onClick={onCopyShape}
              title="Copy selected shape, puppet, or active layer drawing (Ctrl+C)"
              className={`${
                isPhoneUi ? 'h-[34px] px-2' : 'h-[30px] px-2'
              } rounded-lg bg-[#23242e] hover:bg-[#2f313e] border border-[#343646] text-[#eceef2] inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer`}
            >
              <ClipboardCopy className="w-3.5 h-3.5 text-[#a5b4fc]" />
              <span className="hidden lg:inline">Copy</span>
            </button>
          )}
          {onPasteShapeInPlace && (
            <button
              type="button"
              disabled={!canPasteShape}
              onClick={onPasteShapeInPlace}
              title="Paste copied shape/drawing in exact same place (Ctrl+V)"
              className={`${
                isPhoneUi ? 'h-[34px] px-2' : 'h-[30px] px-2'
              } rounded-lg border inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer disabled:opacity-35 ${
                canPasteShape
                  ? 'bg-[#24304a] hover:bg-[#2f4166] border-[#4584f3]/65 text-[#dbeafe]'
                  : 'bg-[#21212a] border-[#313240] text-[#8d90a0]'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Paste</span>
            </button>
          )}

          {activeFrame && (
            <button
              type="button"
              onClick={() => {
                const nextHold = activeFrame.holdFrames >= 6 ? 1 : activeFrame.holdFrames + 1;
                onChangeHoldFrames(activeFrameIndex, nextHold);
              }}
              title="Frame Hold Duration (tap to cycle 1x..6x exposure frames)"
              className={`${
                isPhoneUi ? 'h-[34px] px-2' : 'h-[30px] px-2'
              } rounded-lg border border-[#343646] bg-[#21212a] hover:bg-[#2b2c38] text-[11px] font-mono tabular-nums font-semibold cursor-pointer ${
                activeFrame.holdFrames > 1 ? 'text-[#fcd34d] border-[#f59e0b]/55' : 'text-[#b5b8c5]'
              }`}
            >
              Hold {activeFrame.holdFrames}x
            </button>
          )}

          <button
            type="button"
            onClick={() => onMoveFrame(activeFrameIndex, -1)}
            disabled={activeFrameIndex === 0}
            title="Move Frame Left"
            aria-label="Move Frame Left"
            className={`${
              isPhoneUi ? 'w-[34px] h-[34px]' : 'w-[28px] h-[30px]'
            } rounded-lg bg-[#21212a] hover:bg-[#2c2d39] text-[#b8bac6] disabled:opacity-30 inline-flex items-center justify-center cursor-pointer`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onMoveFrame(activeFrameIndex, 1)}
            disabled={activeFrameIndex >= frames.length - 1}
            title="Move Frame Right"
            aria-label="Move Frame Right"
            className={`${
              isPhoneUi ? 'w-[34px] h-[34px]' : 'w-[28px] h-[30px]'
            } rounded-lg bg-[#21212a] hover:bg-[#2c2d39] text-[#b8bac6] disabled:opacity-30 inline-flex items-center justify-center cursor-pointer`}
          >
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onImportFromPaintStudio}
            title="Copy your Paint Studio canvas & puppet shapes into this frame"
            className={`${
              isPhoneUi ? 'h-[34px] px-2' : 'h-[30px] px-2'
            } rounded-lg bg-[#21212a] hover:bg-[#2c2d39] border border-[#313240] text-[#c7c9d4] hover:text-white inline-flex items-center gap-1 text-[10.5px] font-medium cursor-pointer`}
          >
            <ImagePlus className="w-3.5 h-3.5 text-[#a78bfa]" />
            <span className="hidden lg:inline">From Paint</span>
          </button>

          <button
            type="button"
            onClick={onClearFrame}
            title="Clear Current Frame"
            aria-label="Clear Current Frame"
            className={`${
              isPhoneUi ? 'w-[34px] h-[34px]' : 'w-[28px] h-[30px]'
            } rounded-lg bg-[#21212a] hover:bg-[#2e262b] text-[#b8bac6] hover:text-[#fda4af] inline-flex items-center justify-center cursor-pointer`}
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (onDeleteSelectedFrames) {
                onDeleteSelectedFrames();
              } else {
                onDeleteFrame(activeFrameIndex);
              }
            }}
            disabled={!onDeleteSelectedFrames && frames.length <= 1}
            title={
              selectedCount > 1
                ? `Delete ${selectedCount} Selected Frames (Delete / Backspace)`
                : 'Delete Frame (Delete / Backspace)'
            }
            aria-label="Delete Frame"
            className={`${
              isPhoneUi ? 'w-[34px] h-[34px]' : 'w-[28px] h-[30px]'
            } rounded-lg bg-[#21212a] hover:bg-[#3a2228] text-[#b8bac6] hover:text-[#fca5a5] disabled:opacity-30 inline-flex items-center justify-center cursor-pointer`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setOpenPopover((p) => (p === 'export' ? null : 'export'))}
            aria-expanded={openPopover === 'export'}
            title="Export Animation Video / PNG ZIP / Sprite Sheet"
            className={`${
              isPhoneUi ? 'h-[34px] px-2' : 'h-[30px] px-2.5'
            } rounded-lg bg-[#4584f3] hover:bg-[#5b96f8] text-white inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer`}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export</span>
          </button>

          <button
            type="button"
            onClick={() => setStripCollapsed((v) => !v)}
            title={stripCollapsed ? 'Expand Frame Filmstrip' : 'Collapse Frame Filmstrip'}
            aria-label={stripCollapsed ? 'Expand Frame Filmstrip' : 'Collapse Frame Filmstrip'}
            className={`${
              isPhoneUi ? 'w-[34px] h-[34px]' : 'w-[28px] h-[30px]'
            } rounded-lg bg-[#21212a] hover:bg-[#2d2e3a] text-[#b8bac6] inline-flex items-center justify-center cursor-pointer`}
          >
            {stripCollapsed ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Interactive Scrubber Ruler & Rig/Vector/Puppet Keyframe Tracks */}
      {(() => {
        const frameCount = Math.max(1, frames.length);
        const scrubberPct = frameCount === 1 ? 50 : ((activeFrameIndex + 0.5) / frameCount) * 100;
        const activeBoneKey = rigState?.boneKeyframes.find((k) => k.frame === activeFrameIndex);
        const activeVectorKey = rigState?.vectorKeyframes.find((k) => k.frame === activeFrameIndex);
        const activePuppetKey = rigState?.puppetKeyframes.find((k) => k.frame === activeFrameIndex);
        const boneInterpLabel: Record<BoneInterpolation, string> = {
          linear: 'Linear',
          smooth: 'Smooth',
          step: 'Step',
        };
        const resolveFrameFromTrackEl = (el: HTMLElement | null, clientX: number) => {
          if (!el) return activeFrameIndex;
          const r = el.getBoundingClientRect();
          if (r.width <= 1) return activeFrameIndex;
          const norm = Math.max(0, Math.min(0.9999, (clientX - r.left) / r.width));
          return Math.min(frames.length - 1, Math.floor(norm * frames.length));
        };
        const resolveFrameFromClientX = (clientX: number) =>
          resolveFrameFromTrackEl(scrubberTrackRef.current, clientX);
        const triggerScrub = (idx: number) => {
          if (onScrubFrame) onScrubFrame(idx);
          else onSelectFrame(idx);
        };
        const hasAnyPuppets =
          frames.some((f) => f.puppetShapes.length > 0) ||
          (rigState?.puppetKeyframes.length ?? 0) > 0;
        const showKeyTracks =
          !isPhoneUi &&
          Boolean(
            rigState &&
              (rigState.bones.length > 0 || rigState.vectorShapes.length > 0 || hasAnyPuppets)
          );

        const tickStep =
          frameCount <= 20
            ? 1
            : frameCount <= 60
            ? 5
            : frameCount <= 160
            ? 10
            : frameCount <= 400
            ? 25
            : 50;
        const rulerTicks: number[] = [];
        for (let i = 0; i < frameCount; i += tickStep) {
          rulerTicks.push(i);
        }

        const startKeyDrag = (
          e: React.PointerEvent<HTMLButtonElement>,
          channel: 'bones' | 'vectors' | 'puppet',
          origFrame: number
        ) => {
          e.stopPropagation();
          const trackEl = e.currentTarget.parentElement as HTMLDivElement | null;
          if (!trackEl) return;
          keyDragRef.current = {
            pointerId: e.pointerId,
            channel,
            origFrame,
            currentFrame: origFrame,
            startX: e.clientX,
            moved: false,
            trackEl,
          };
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
          setDraggingKey({ channel, origFrame, currentFrame: origFrame });
        };

        const moveKeyDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
          const kd = keyDragRef.current;
          if (!kd || kd.pointerId !== e.pointerId) return;
          e.stopPropagation();
          if (!kd.moved && Math.abs(e.clientX - kd.startX) >= 4) {
            kd.moved = true;
          }
          const nextFrame = resolveFrameFromTrackEl(kd.trackEl, e.clientX);
          if (nextFrame !== kd.currentFrame) {
            kd.currentFrame = nextFrame;
            setDraggingKey({ channel: kd.channel, origFrame: kd.origFrame, currentFrame: nextFrame });
          }
        };

        const endKeyDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
          const kd = keyDragRef.current;
          if (!kd || kd.pointerId !== e.pointerId) return;
          e.stopPropagation();
          keyDragRef.current = null;
          setDraggingKey(null);
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {}
          if (kd.moved && kd.currentFrame !== kd.origFrame) {
            onMoveKeyframe?.(kd.channel, kd.origFrame, kd.currentFrame);
          } else {
            triggerScrub(kd.origFrame);
          }
        };

        const renderKeyframeTrackRow = (
          channel: 'bones' | 'vectors' | 'puppet',
          label: string,
          colorHex: string,
          labelClass: string,
          framesList: number[],
          activeKeyExists: boolean,
          onAddKey?: (f: number) => void,
          onDeleteKey?: (f: number) => void,
          extraBtn?: React.ReactNode
        ) => {
          const minKey = framesList.length > 0 ? Math.min(...framesList) : -1;
          const maxKey = framesList.length > 0 ? Math.max(...framesList) : -1;
          const spanLeftPct = frameCount === 1 ? 50 : ((minKey + 0.5) / frameCount) * 100;
          const spanRightPct = frameCount === 1 ? 50 : ((maxKey + 0.5) / frameCount) * 100;
          return (
          <div className="flex items-center gap-2">
            <div className="w-[104px] sm:w-[138px] shrink-0 flex items-center justify-between gap-1">
              <span className={`text-[9.5px] font-semibold truncate ${labelClass}`}>{label}</span>
              <div className="flex items-center gap-0.5">
                {extraBtn}
                {activeKeyExists ? (
                  <button
                    type="button"
                    onClick={() => onDeleteKey?.(activeFrameIndex)}
                    title={`Delete ${label} Keyframe at Frame ${activeFrameIndex + 1}`}
                    className="px-1 h-[16px] rounded bg-[#361c24] text-[9px] text-[#fda4af] cursor-pointer"
                  >
                    -Key
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAddKey?.(activeFrameIndex)}
                    title={`Add ${label} Keyframe at Frame ${activeFrameIndex + 1}`}
                    className="px-1.5 h-[16px] rounded bg-[#23293a] hover:bg-[#314161] text-[9px] font-semibold text-[#cbd5e1] cursor-pointer"
                  >
                    +Key
                  </button>
                )}
              </div>
            </div>
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                triggerScrub(resolveFrameFromTrackEl(e.currentTarget, e.clientX));
              }}
              className="relative flex-1 h-[18px] rounded bg-[#181920] border border-[#262834] cursor-pointer overflow-visible"
            >
              {/* Active keyframe span bar (stops at maxKey) */}
              {minKey >= 0 && maxKey > minKey && (
                <div
                  style={{
                    left: `${spanLeftPct}%`,
                    width: `${Math.max(0.5, spanRightPct - spanLeftPct)}%`,
                    backgroundColor: `${colorHex}26`,
                    borderColor: `${colorHex}70`,
                  }}
                  className="pointer-events-none absolute top-1 bottom-1 border-y"
                />
              )}
              {maxKey >= 0 && (
                <div
                  title={`Stops after F${maxKey + 1} (press K or +Key later to extend)`}
                  style={{ left: `${spanRightPct}%`, backgroundColor: colorHex }}
                  className="pointer-events-none absolute top-0.5 bottom-0.5 w-[2px] opacity-75"
                />
              )}
              {/* Playhead marker shadow line */}
              <div
                style={{ left: `${scrubberPct}%` }}
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#f43f5e]/45"
              />
              {framesList.map((fIdx) => {
                const isDraggingThis =
                  draggingKey?.channel === channel && draggingKey.origFrame === fIdx;
                const displayFrame = isDraggingThis ? draggingKey.currentFrame : fIdx;
                const leftPct =
                  frameCount === 1 ? 50 : ((displayFrame + 0.5) / frameCount) * 100;
                const isCurrent = fIdx === activeFrameIndex;
                return (
                  <button
                    key={`${channel}-kf-${fIdx}`}
                    type="button"
                    onPointerDown={(e) => startKeyDrag(e, channel, fIdx)}
                    onPointerMove={moveKeyDrag}
                    onPointerUp={endKeyDrag}
                    onPointerCancel={endKeyDrag}
                    title={`${label} Keyframe @ F${fIdx + 1} (drag left/right to move timing)`}
                    style={{ left: `${leftPct}%` }}
                    className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 flex items-center justify-center cursor-grab active:cursor-grabbing z-10 touch-none"
                  >
                    <span
                      style={{ backgroundColor: colorHex }}
                      className={`w-2.5 h-2.5 rotate-45 border transition-transform ${
                        isDraggingThis
                          ? 'scale-125 border-white shadow-[0_0_8px_rgba(255,255,255,0.85)]'
                          : isCurrent
                          ? 'scale-110 border-white'
                          : 'border-[#0f172a]'
                      }`}
                    />
                    {isDraggingThis && (
                      <span className="pointer-events-none absolute -top-5 px-1 py-0.2 rounded bg-[#0f172a] border border-white/40 text-[9px] font-mono text-white whitespace-nowrap">
                        F{displayFrame + 1}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          );
        };

        return (
          <div className="border-b border-[#24242d] bg-[#131318]">
            {/* Draggable Scrubber Ruler + Timeline Layer Add Buttons */}
            <div className="flex items-center px-2 sm:px-3 py-1 gap-2">
              <div className="w-[104px] sm:w-[138px] shrink-0 flex items-center justify-between gap-1 text-[9.5px] font-mono tabular-nums text-[#8d90a0]">
                <span className="text-[#dce0ea]">
                  F{activeFrameIndex + 1}/{frames.length}
                </span>
                {onAddTrack && (
                  <div className="flex items-center gap-0.5 font-sans">
                    <button
                      type="button"
                      onClick={() => onAddTrack('below')}
                      title="Add Background Animation Layer (placed below active track)"
                      className="px-1.5 h-[17px] rounded bg-[#1f2432] hover:bg-[#2a3347] border border-[#32394e] text-[9px] font-semibold text-[#a5b4fc] cursor-pointer"
                    >
                      +BG
                    </button>
                    <button
                      type="button"
                      onClick={() => onAddTrack('above')}
                      title="Add Foreground Animation Layer"
                      className="px-1.5 h-[17px] rounded bg-[#1f2432] hover:bg-[#2a3347] border border-[#32394e] text-[9px] font-semibold text-[#7dd3fc] cursor-pointer"
                    >
                      +Layer
                    </button>
                  </div>
                )}
              </div>
              <div
                ref={scrubberTrackRef}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  scrubberDragRef.current = e.pointerId;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {}
                  triggerScrub(resolveFrameFromClientX(e.clientX));
                }}
                onPointerMove={(e) => {
                  if (scrubberDragRef.current !== e.pointerId) return;
                  triggerScrub(resolveFrameFromClientX(e.clientX));
                }}
                onPointerUp={(e) => {
                  if (scrubberDragRef.current !== e.pointerId) return;
                  scrubberDragRef.current = null;
                  try {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  } catch {}
                }}
                onPointerCancel={(e) => {
                  if (scrubberDragRef.current === e.pointerId) scrubberDragRef.current = null;
                }}
                className="relative flex-1 h-[22px] rounded-md bg-[#1b1c24] border border-[#2c2e3c] cursor-ew-resize touch-none overflow-hidden"
              >
                {/* Visible / Keyed Active Playback Span Highlight */}
                <div
                  title={`Playback & export range: F${playRange.start + 1}–F${playRange.end + 1}`}
                  style={{
                    left: `${(playRange.start / frameCount) * 100}%`,
                    width: `${Math.max(1.2, ((playRange.end - playRange.start + 1) / frameCount) * 100)}%`,
                  }}
                  className={`pointer-events-none absolute top-0 bottom-0 ${
                    playbackRange
                      ? 'bg-[#38bdf8]/20 border-x-2 border-[#38bdf8]'
                      : 'bg-[#10b981]/16 border-x border-[#10b981]/65'
                  }`}
                />
                {/* Active frame band */}
                <div
                  style={{
                    left: `${(activeFrameIndex / frameCount) * 100}%`,
                    width: `${Math.max(0.8, 100 / frameCount)}%`,
                  }}
                  className="pointer-events-none absolute top-0 bottom-0 bg-[#4584f3]/30"
                />
                {/* Sparse tick labels */}
                {rulerTicks.map((tickIdx) => (
                  <div
                    key={`rtick-${tickIdx}`}
                    style={{ left: `${((tickIdx + 0.5) / frameCount) * 100}%` }}
                    className="pointer-events-none absolute top-0 bottom-0 -translate-x-1/2 flex flex-col items-center justify-center"
                  >
                    <span className="text-[9px] font-mono tabular-nums text-[#767a8a]">
                      {tickIdx + 1}
                    </span>
                  </div>
                ))}
                {/* Playhead */}
                <div
                  ref={scrubberHeadRef}
                  style={{ left: `${scrubberPct}%` }}
                  className="pointer-events-none absolute top-0 bottom-0 -translate-x-1/2 w-[3px] bg-[#f43f5e] shadow-[0_0_8px_rgba(244,63,94,0.85)]"
                >
                  <div className="w-2.5 h-2.5 -ml-[3.5px] bg-[#f43f5e] rotate-45 rounded-[1px]" />
                </div>
              </div>
            </div>

            {/* Multi-Frame Selection, Reordering, Clipboard & Active Playback Range Strip */}
            <div className="px-2 sm:px-3 py-1 border-t border-[#20212b] bg-[#14151c] flex items-center justify-between gap-2 overflow-x-auto studio-scroll">
              <div className="flex items-center gap-1 shrink-0">
                {onToggleMultiSelectMode && (
                  <button
                    type="button"
                    onClick={() => {
                      setPendingMovePlacement(null);
                      onToggleMultiSelectMode();
                    }}
                    aria-pressed={multiSelectMode}
                    title="Multi-Select Frames (or Shift+Click / Ctrl+Click frame thumbnails)"
                    className={`h-[24px] px-2 rounded-md border inline-flex items-center gap-1 text-[10px] font-semibold cursor-pointer transition-colors ${
                      multiSelectMode
                        ? 'bg-[#1e3a5f] border-[#38bdf8] text-[#bae6fd]'
                        : 'bg-[#1f202a] border-[#303240] text-[#b4b7c5] hover:text-white'
                    }`}
                  >
                    <CheckSquare className="w-3 h-3" />
                    <span>Multi-Select</span>
                  </button>
                )}

                <span className="px-1.5 py-0.5 rounded bg-[#1b1d26] border border-[#2c2e3c] text-[10px] font-mono tabular-nums text-[#93c5fd]">
                  {selectedCount === 1
                    ? `F${activeFrameIndex + 1} sel`
                    : `${selectedCount} frames sel`}
                </span>

                {onCopyFrames && (
                  <button
                    type="button"
                    onClick={onCopyFrames}
                    title="Copy selected frame(s) (Ctrl+C when multiple frames selected)"
                    className="h-[24px] px-2 rounded-md bg-[#1f202a] hover:bg-[#2b2d3b] border border-[#303240] text-[10px] font-medium text-[#e2e4ec] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ClipboardCopy className="w-3 h-3 text-[#7dd3fc]" />
                    <span>Copy Frames</span>
                  </button>
                )}

                {onPasteFrames && (
                  <>
                    <button
                      type="button"
                      disabled={!canPasteFrames}
                      onClick={() => onPasteFrames('before')}
                      title="Paste copied frame(s) BEFORE current frame"
                      className="h-[24px] px-2 rounded-md bg-[#1f202a] hover:bg-[#2b2d3b] border border-[#303240] text-[10px] font-medium text-[#dbeafe] disabled:opacity-35 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ClipboardPaste className="w-3 h-3 text-[#93c5fd]" />
                      <span>Paste Before</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canPasteFrames}
                      onClick={() => onPasteFrames('after')}
                      title="Paste copied frame(s) AFTER current frame"
                      className="h-[24px] px-2 rounded-md bg-[#1f202a] hover:bg-[#2b2d3b] border border-[#303240] text-[10px] font-medium text-[#dbeafe] disabled:opacity-35 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ClipboardPaste className="w-3 h-3 text-[#38bdf8]" />
                      <span>Paste After</span>
                    </button>
                  </>
                )}

                {onMoveFramesBlock && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingMovePlacement((prev) => (prev === 'before' ? null : 'before'))
                      }
                      title="Tap this, then click any frame to move selected frame(s) BEFORE it (or drag frames directly)"
                      className={`h-[24px] px-2 rounded-md border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                        pendingMovePlacement === 'before'
                          ? 'bg-[#0369a1] border-[#38bdf8] text-white'
                          : 'bg-[#1f202a] hover:bg-[#2b2d3b] border-[#303240] text-[#cbd5e1]'
                      }`}
                    >
                      <MoveHorizontal className="w-3 h-3" />
                      <span>Move Before...</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingMovePlacement((prev) => (prev === 'after' ? null : 'after'))
                      }
                      title="Tap this, then click any frame to move selected frame(s) AFTER it (or drag frames directly)"
                      className={`h-[24px] px-2 rounded-md border text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                        pendingMovePlacement === 'after'
                          ? 'bg-[#0369a1] border-[#38bdf8] text-white'
                          : 'bg-[#1f202a] hover:bg-[#2b2d3b] border-[#303240] text-[#cbd5e1]'
                      }`}
                    >
                      <MoveHorizontal className="w-3 h-3" />
                      <span>Move After...</span>
                    </button>
                  </>
                )}

                {pendingMovePlacement && (
                  <span className="px-2 py-0.5 rounded bg-[#0c4a6e] border border-[#38bdf8]/70 text-[10px] font-semibold text-[#e0f2fe] animate-pulse">
                    Click destination frame to drop {pendingMovePlacement.toUpperCase()}
                  </span>
                )}

                {onDeleteSelectedFrames && (
                  <button
                    type="button"
                    onClick={() => {
                      setPendingMovePlacement(null);
                      onDeleteSelectedFrames();
                    }}
                    title="Delete selected frame(s) (Delete / Backspace)"
                    className="h-[24px] px-2 rounded-md bg-[#2a1c22] hover:bg-[#3f232c] border border-[#7f1d1d]/60 text-[10px] font-semibold text-[#fca5a5] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{selectedCount > 1 ? `Delete (${selectedCount})` : 'Delete'}</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  title={
                    playbackRange
                      ? 'Explicit In/Out Playback Range locked with K (press X to auto-fit all visible drawings)'
                      : 'Playback automatically runs only across frames with visible drawings/shapes'
                  }
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono tabular-nums inline-flex items-center gap-1.5 ${
                    playbackRange
                      ? 'bg-[#172c42] border-[#38bdf8]/70 text-[#bae6fd]'
                      : 'bg-[#162724] border-[#10b981]/50 text-[#a7f3d0]'
                  }`}
                >
                  <span>
                    {playbackRange ? 'K Range:' : 'Visible:'} F{playRange.start + 1}–F
                    {playRange.end + 1}
                  </span>
                  {playbackRange && onClearPlaybackRange && (
                    <button
                      type="button"
                      onClick={onClearPlaybackRange}
                      title="Clear locked K range & return to auto visible-frame playback"
                      aria-label="Clear playback range"
                      className="text-[#bae6fd] hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              </div>
            </div>

            {/* Stacked Timeline Animation Layers (Background & Foreground Tracks) */}
            {tracks && tracks.length > 0 && (tracks.length > 1 || !isPhoneUi) && (
              <div className="px-2 sm:px-3 pb-1 space-y-1 max-h-[82px] overflow-y-auto studio-scroll">
                {[...tracks].reverse().map((track, revIdx) => {
                  const realIdx = tracks.length - 1 - revIdx;
                  const isActiveTrack = track.id === activeTrackId;
                  // Compute contiguous drawn/held exposure segments for ultra-fast SVG/div rendering
                  const segments: Array<{ start: number; end: number; held: boolean }> = [];
                  let segStart = -1;
                  let segHeld = false;
                  for (let fi = 0; fi < track.frames.length; fi++) {
                    const fr = track.frames[fi];
                    const active = fr && (!fr.isBlankCel || fr.isHeldExposure || fr.canvases.size > 0);
                    if (active) {
                      if (segStart < 0 || Boolean(fr.isHeldExposure) !== segHeld) {
                        if (segStart >= 0) {
                          segments.push({ start: segStart, end: fi - 1, held: segHeld });
                        }
                        segStart = fi;
                        segHeld = Boolean(fr.isHeldExposure);
                      }
                    } else if (segStart >= 0) {
                      segments.push({ start: segStart, end: fi - 1, held: segHeld });
                      segStart = -1;
                    }
                  }
                  if (segStart >= 0) {
                    segments.push({ start: segStart, end: track.frames.length - 1, held: segHeld });
                  }

                  return (
                    <div key={track.id} className="flex items-center gap-2">
                      <div className="w-[104px] sm:w-[138px] shrink-0 flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <button
                            type="button"
                            onClick={() => onToggleTrackVisible?.(track.id)}
                            title={track.visible ? `Hide ${track.name}` : `Show ${track.name}`}
                            className={`p-0.5 rounded cursor-pointer ${
                              track.visible ? 'text-[#cbd5e1] hover:text-white' : 'text-[#525566]'
                            }`}
                          >
                            {track.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectTrack?.(track.id)}
                            className={`truncate text-left text-[10px] font-semibold px-1 py-0.2 rounded cursor-pointer ${
                              isActiveTrack
                                ? 'bg-[#253654] text-[#93c5fd]'
                                : 'text-[#9ca3af] hover:text-white'
                            }`}
                          >
                            {track.name}
                          </button>
                        </div>
                        {tracks.length > 1 && (
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={realIdx >= tracks.length - 1}
                              onClick={() => onMoveTrack?.(track.id, 1)}
                              title="Move layer up (foreground)"
                              className="p-0.5 rounded text-[#8d90a0] hover:text-white disabled:opacity-25 cursor-pointer"
                            >
                              <ArrowUp className="w-2.5 h-2.5" />
                            </button>
                            <button
                              type="button"
                              disabled={realIdx <= 0}
                              onClick={() => onMoveTrack?.(track.id, -1)}
                              title="Move layer down (background)"
                              className="p-0.5 rounded text-[#8d90a0] hover:text-white disabled:opacity-25 cursor-pointer"
                            >
                              <ArrowDown className="w-2.5 h-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteTrack?.(track.id)}
                              title={`Delete ${track.name}`}
                              className="p-0.5 rounded text-[#9ca3af] hover:text-[#fda4af] cursor-pointer"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onSelectTrack?.(track.id);
                          triggerScrub(resolveFrameFromTrackEl(e.currentTarget, e.clientX));
                        }}
                        className={`relative flex-1 h-[16px] rounded border cursor-pointer overflow-hidden ${
                          isActiveTrack
                            ? 'bg-[#1a1e2a] border-[#3b527a]'
                            : 'bg-[#17181f] border-[#242632] opacity-80'
                        }`}
                      >
                        {segments.map((seg, sIdx) => {
                          const leftPct = (seg.start / frameCount) * 100;
                          const widthPct = Math.max(0.6, ((seg.end - seg.start + 1) / frameCount) * 100);
                          return (
                            <div
                              key={`${track.id}-seg-${sIdx}`}
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                              className={`pointer-events-none absolute top-0.5 bottom-0.5 rounded-[2px] ${
                                seg.held
                                  ? 'bg-[#38bdf8]/28 border-y border-r border-[#38bdf8]/55'
                                  : isActiveTrack
                                  ? 'bg-[#4584f3]/70 border border-[#93c5fd]/75'
                                  : 'bg-[#64748b]/55 border border-[#94a3b8]/60'
                              }`}
                            />
                          );
                        })}
                        <div
                          style={{ left: `${scrubberPct}%` }}
                          className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#f43f5e]/60"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Rig Bones, Vectors & Puppet Keyframe Channels */}
            {showKeyTracks && rigState && (
              <div className="px-2 sm:px-3 pb-1.5 space-y-1">
                {rigState.bones.length > 0 &&
                  renderKeyframeTrackRow(
                    'bones',
                    'Bones',
                    '#38bdf8',
                    'text-[#7dd3fc]',
                    rigState.boneKeyframes.map((k) => k.frame),
                    Boolean(activeBoneKey),
                    onAddBoneKeyframe,
                    onDeleteBoneKeyframe,
                    activeBoneKey ? (
                      <button
                        type="button"
                        onClick={() => onCycleBoneInterpolation?.(activeFrameIndex)}
                        title="Cycle Bone Interpolation: Linear / Smooth / Step"
                        className="px-1 h-[16px] rounded bg-[#1d2d44] text-[8.5px] font-mono text-[#bae6fd] cursor-pointer"
                      >
                        {boneInterpLabel[activeBoneKey.easing]}
                      </button>
                    ) : null
                  )}

                {rigState.vectorShapes.length > 0 &&
                  renderKeyframeTrackRow(
                    'vectors',
                    'Vectors',
                    '#f59e0b',
                    'text-[#fcd34d]',
                    rigState.vectorKeyframes.map((k) => k.frame),
                    Boolean(activeVectorKey),
                    onAddVectorKeyframe,
                    onDeleteVectorKeyframe
                  )}

                {hasAnyPuppets &&
                  renderKeyframeTrackRow(
                    'puppet',
                    'Puppet',
                    '#10b981',
                    'text-[#6ee7b7]',
                    rigState.puppetKeyframes.map((k) => k.frame),
                    Boolean(activePuppetKey),
                    onAddPuppetKeyframe,
                    onDeletePuppetKeyframe
                  )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Windowed Horizontal FlipaClip-Inspired Frame Filmstrip */}
      {!stripCollapsed && (() => {
        const total = frames.length;
        const maxWindow = 42;
        let winStart = 0;
        let winEnd = total;
        if (total > maxWindow) {
          winStart = Math.max(0, Math.min(total - maxWindow, activeFrameIndex - Math.floor(maxWindow / 2)));
          winEnd = Math.min(total, winStart + maxWindow);
        }
        const visibleFrames = frames.slice(winStart, winEnd);

        return (
          <div
            ref={stripScrollRef}
            className={`px-2 sm:px-3 ${
              isPhoneUi ? 'py-1.5 gap-1.5' : 'py-2 gap-2'
            } flex items-center overflow-x-auto studio-scroll bg-[#121217]`}
          >
            {winStart > 0 && (
              <button
                type="button"
                onClick={() => onSelectFrame(Math.max(0, winStart - 1))}
                style={{ height: cardHeight }}
                className="px-2 rounded-lg border border-[#313242] bg-[#191a22] hover:bg-[#232533] text-[10px] font-mono text-[#93c5fd] shrink-0 cursor-pointer"
                title="Jump to earlier frames"
              >
                &laquo; F1..{winStart}
              </button>
            )}
            {visibleFrames.map((frame, offset) => {
              const idx = winStart + offset;
              const isActive = idx === activeFrameIndex;
              const isSelected = selectedSet.has(idx);
              const hasPuppet = frame.puppetShapes.length > 0;
              const dropHere = dragFrameState?.target === idx ? dragFrameState.placement : null;
              return (
                <div
                  key={frame.id}
                  ref={(el) => {
                    if (el) frameCardRefs.current.set(idx, el);
                    else frameCardRefs.current.delete(idx);
                    if (isActive) activeCardRef.current = el;
                  }}
                  draggable={!pendingMovePlacement && !isPlaying && Boolean(onMoveFramesBlock)}
                  onDragStart={(e) => {
                    if (!onMoveFramesBlock) return;
                    const sources = selectedSet.has(idx)
                      ? Array.from(selectedSet).sort((a, b) => a - b)
                      : [idx];
                    dragSourcesRef.current = sources;
                    setDragFrameState({ sources, target: idx, placement: 'before' });
                    try {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', JSON.stringify(sources));
                    } catch {}
                  }}
                  onDragOver={(e) => {
                    if (!onMoveFramesBlock || dragSourcesRef.current.length === 0) return;
                    e.preventDefault();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const placement: 'before' | 'after' =
                      e.clientX < rect.left + rect.width * 0.5 ? 'before' : 'after';
                    setDragFrameState((prev) =>
                      prev && prev.target === idx && prev.placement === placement
                        ? prev
                        : { sources: dragSourcesRef.current, target: idx, placement }
                    );
                  }}
                  onDrop={(e) => {
                    if (!onMoveFramesBlock) return;
                    e.preventDefault();
                    const rect = e.currentTarget.getBoundingClientRect();
                    const placement: 'before' | 'after' =
                      e.clientX < rect.left + rect.width * 0.5 ? 'before' : 'after';
                    const sources = dragSourcesRef.current;
                    dragSourcesRef.current = [];
                    setDragFrameState(null);
                    if (sources.length > 0) {
                      onMoveFramesBlock(sources, idx, placement);
                    }
                  }}
                  onDragEnd={() => {
                    dragSourcesRef.current = [];
                    setDragFrameState(null);
                  }}
                  onClick={(e) => {
                    if (pendingMovePlacement && onMoveFramesBlock) {
                      const sources = Array.from(selectedSet).sort((a, b) => a - b);
                      const place = pendingMovePlacement;
                      setPendingMovePlacement(null);
                      onMoveFramesBlock(sources, idx, place);
                      return;
                    }
                    if (onSelectFrameCard) {
                      onSelectFrameCard(idx, {
                        shiftKey: e.shiftKey,
                        metaOrCtrlKey: e.ctrlKey || e.metaKey,
                      });
                    } else {
                      onSelectFrame(idx);
                    }
                  }}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (onSelectFrameCard) {
                        onSelectFrameCard(idx, {
                          shiftKey: e.shiftKey,
                          metaOrCtrlKey: e.ctrlKey || e.metaKey,
                        });
                      } else {
                        onSelectFrame(idx);
                      }
                    }
                  }}
                  aria-label={`Frame ${idx + 1}${isSelected ? ' (selected)' : ''}`}
                  aria-current={isActive ? 'step' : undefined}
                  style={{ width: cardWidth, height: cardHeight }}
                  className={`relative shrink-0 rounded-lg overflow-visible cursor-pointer transition-all border-2 ${
                    isActive
                      ? 'border-[#4584f3] ring-2 ring-[#4584f3]/35 shadow-[0_4px_14px_rgba(69,132,243,0.35)] scale-[1.02]'
                      : isSelected
                      ? 'border-[#38bdf8] ring-2 ring-[#38bdf8]/40 opacity-100'
                      : 'border-[#2c2d39] hover:border-[#4b4e63] opacity-85 hover:opacity-100'
                  }`}
                >
                  {dropHere === 'before' && (
                    <span className="pointer-events-none absolute -left-[5px] top-0 bottom-0 w-[3px] rounded-full bg-[#38bdf8] shadow-[0_0_8px_#38bdf8] z-20" />
                  )}
                  {dropHere === 'after' && (
                    <span className="pointer-events-none absolute -right-[5px] top-0 bottom-0 w-[3px] rounded-full bg-[#38bdf8] shadow-[0_0_8px_#38bdf8] z-20" />
                  )}
                  <div className="w-full h-full rounded-[6px] overflow-hidden">
                    {frame.thumbUrl ? (
                      <img
                        src={frame.thumbUrl}
                        alt={`Frame ${idx + 1}`}
                        draggable={false}
                        className="w-full h-full object-cover bg-[#f8f5ed]"
                      />
                    ) : (
                      <div className="w-full h-full bg-[#f8f5ed]" />
                    )}
                  </div>

                  {/* Frame Number Label */}
                  <div
                    className={`absolute top-0.5 left-0.5 px-1 py-0.2 rounded text-[9px] font-mono tabular-nums font-bold leading-tight ${
                      isActive
                        ? 'bg-[#4584f3] text-white'
                        : isSelected
                        ? 'bg-[#0284c7] text-white'
                        : 'bg-[#111217]/80 text-[#e2e4ec]'
                    }`}
                  >
                    {idx + 1}
                  </div>

                  {isSelected && selectedCount > 1 && (
                    <span className="absolute bottom-0.5 left-0.5 w-3.5 h-3.5 rounded bg-[#0284c7] border border-white/80 text-white flex items-center justify-center">
                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                    </span>
                  )}

                  {frame.isHeldExposure ? (
                    <span
                      title="Drawing held from earlier frame (H)"
                      className="absolute top-0.5 right-0.5 px-1 rounded bg-[#111217]/80 text-[#38bdf8] text-[7.5px] font-mono font-semibold leading-tight"
                    >
                      HOLD
                    </span>
                  ) : frame.isBlankCel ? (
                    <span
                      title="Blank frame — draw directly for frame-by-frame animation or press H/K"
                      className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[#64748b]/55"
                    />
                  ) : null}

                  {/* Hold & Puppet Indicators */}
                  <div className="absolute bottom-0.5 right-0.5 flex items-center gap-0.5">
                    {hasPuppet && (
                      <span
                        title={`${frame.puppetShapes.length} puppet ${
                          frame.puppetShapes.length === 1 ? 'shape' : 'shapes'
                        }`}
                        className="w-2 h-2 rounded-full bg-[#38bdf8] border border-[#0c1a26]"
                      />
                    )}
                    {frame.holdFrames > 1 && (
                      <span className="px-1 rounded bg-[#111217]/85 text-[#fcd34d] text-[8.5px] font-mono tabular-nums font-bold leading-tight">
                        ×{frame.holdFrames}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
            {winEnd < total && (
              <button
                type="button"
                onClick={() => onSelectFrame(Math.min(total - 1, winEnd))}
                style={{ height: cardHeight }}
                className="px-2 rounded-lg border border-[#313242] bg-[#191a22] hover:bg-[#232533] text-[10px] font-mono text-[#93c5fd] shrink-0 cursor-pointer"
                title="Jump to later frames"
              >
                F{winEnd + 1}..{total} &raquo;
              </button>
            )}

            <button
              type="button"
              onClick={onAddBlankFrame}
              title="Add New Frame"
              aria-label="Add New Frame"
              style={{ width: Math.max(40, Math.round(cardWidth * 0.62)), height: cardHeight }}
              className="shrink-0 rounded-lg border-2 border-dashed border-[#343647] hover:border-[#4584f3] bg-[#191922] hover:bg-[#1f2433] text-[#8f94a6] hover:text-[#7ab8ff] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span className="text-[9px] font-semibold">Add</span>
            </button>
          </div>
        );
      })()}
    </section>
  );
});
AnimationTimeline.displayName = 'AnimationTimeline';
