import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  CornerDownRight,
  Droplets,
  Eye,
  EyeOff,
  Layers,
  Lock,
  Plus,
  Trash2,
  Unlock,
} from 'lucide-react';
import { LayerMeta } from '../types/studio';
import { SliderControl } from './BrushStudioControls';

import { BoneNode, LayerEffects, LayerRigBinding } from '../types/rig';

interface LayersPanelProps {
  layers: LayerMeta[];
  activeLayerId: string;
  paperVisible: boolean;
  canvasTextureEnabled?: boolean;
  canvasTextureScale?: number;
  wetPaper?: boolean;
  paperUnderpaint?: number;
  paperUnderpaintColor?: string;
  activeColorHex?: string;
  layerBindings?: Record<string, LayerRigBinding>;
  layerEffects?: Record<string, LayerEffects>;
  bones?: BoneNode[];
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

export const LayersPanel: React.FC<LayersPanelProps> = ({
  layers,
  activeLayerId,
  paperVisible,
  canvasTextureEnabled = true,
  canvasTextureScale = 100,
  wetPaper = false,
  paperUnderpaint = 0,
  paperUnderpaintColor = '#d9a441',
  activeColorHex,
  layerBindings,
  layerEffects,
  bones,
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
  const activeLayer = layers.find((l) => l.id === activeLayerId) ?? layers[layers.length - 1];
  const displayLayers = [...layers].reverse(); // Topmost layer first (Photoshop / Procreate convention)

  return (
    <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5 mb-2.5">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[#989aa6]">
          Layers ({layers.length})
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onAddLayer}
            title="New Layer"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-[#4584f3] hover:bg-[#5b96f8] text-white text-[11px] font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
          {activeLayer && (
            <button
              type="button"
              onClick={() => onMergeDown(activeLayer.id)}
              disabled={layers.findIndex((l) => l.id === activeLayer.id) === 0}
              title="Merge Down"
              className="px-2 py-1 rounded-[6px] bg-[#2d2d35] border border-[#3a3a45] text-[#eceef2] disabled:opacity-35 text-[11px] font-medium cursor-pointer"
            >
              Merge
            </button>
          )}
        </div>
      </div>

      {activeLayer && (
        <div className="mb-2">
          <SliderControl
            label="Layer Opacity"
            value={activeLayer.opacity}
            min={0}
            max={100}
            suffix="%"
            onChange={(v) => onChangeOpacity(activeLayer.id, v)}
          />
        </div>
      )}

      <div className="space-y-1 max-h-[240px] overflow-y-auto studio-scroll pr-0.5">
        {displayLayers.map((layer) => {
          const isActive = layer.id === activeLayerId;
          const idx = layers.findIndex((l) => l.id === layer.id);
          const canMerge = idx > 0;
          const binding = layerBindings?.[layer.id];
          const boundBone =
            binding?.mode === 'layer' && binding.boneId
              ? bones?.find((b) => b.id === binding.boneId)
              : null;
          const fx = layerEffects?.[layer.id];
          const hasFx = Boolean(fx && (fx.dropShadow || fx.glow));
          return (
            <div
              key={layer.id}
              onClick={() => onSelectLayer(layer.id)}
              className={`flex items-center gap-1.5 px-2 py-1.5 rounded-[7px] border cursor-pointer transition-colors ${
                isActive
                  ? 'bg-[#4584f3]/20 border-[#4584f3] text-white'
                  : 'bg-[#1a1a1f] border-[#2c2c34] text-[#d4d6de] hover:border-[#3e3e4a]'
              }`}
            >
              {layer.clipped && (
                <CornerDownRight className="w-3.5 h-3.5 text-[#5b96f8] shrink-0" />
              )}

              <button
                type="button"
                aria-label={layer.visible ? 'Hide layer' : 'Show layer'}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleVisible(layer.id);
                }}
                className="p-1 text-[#989aa6] hover:text-white shrink-0"
              >
                {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 opacity-50" />}
              </button>

              <div className="flex-1 min-w-0">
                <div className="text-[11px] font-medium truncate">{layer.name}</div>
                <div className="text-[9px] text-[#8d909c] font-mono tabular-nums truncate">
                  {layer.opacity}%
                  {layer.clipped ? ' · Clip' : ''}
                  {layer.lockedAlpha ? ' · Alpha' : ''}
                  {binding?.mode === 'flexi'
                    ? ' · Flexi'
                    : boundBone
                    ? ` · ${boundBone.name}`
                    : ''}
                  {hasFx ? ' · FX' : ''}
                </div>
              </div>

              <button
                type="button"
                title="Toggle Clipping Mask"
                disabled={!canMerge}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleClipped(layer.id);
                }}
                className={`p-1 rounded text-[10px] shrink-0 disabled:opacity-25 ${
                  layer.clipped ? 'text-[#5b96f8] bg-[#4584f3]/15' : 'text-[#989aa6] hover:text-white'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                title="Toggle Lock Transparency"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleLockAlpha(layer.id);
                }}
                className={`p-1 rounded shrink-0 ${
                  layer.lockedAlpha ? 'text-[#e6b673] bg-[#e6b673]/15' : 'text-[#989aa6] hover:text-white'
                }`}
              >
                {layer.lockedAlpha ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              </button>

              {isActive && (
                <>
                  <button
                    type="button"
                    aria-label="Move layer up"
                    disabled={idx >= layers.length - 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveLayer(layer.id, 'up');
                    }}
                    className="p-1 text-[#989aa6] hover:text-white disabled:opacity-25 shrink-0"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move layer down"
                    disabled={idx <= 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMoveLayer(layer.id, 'down');
                    }}
                    className="p-1 text-[#989aa6] hover:text-white disabled:opacity-25 shrink-0"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Delete layer"
                    disabled={layers.length <= 1}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteLayer(layer.id);
                    }}
                    className="p-1 text-[#989aa6] hover:text-[#ff8585] disabled:opacity-25 shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          );
        })}

        {/* Paper Canvas Base Row */}
        <div
          onClick={onTogglePaper}
          className="flex items-center gap-1.5 px-2 py-1.5 rounded-[7px] border border-[#2c2c34] bg-[#16161b] text-[#989aa6] cursor-pointer hover:border-[#3e3e4a]"
        >
          <span className="p-1">{paperVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 opacity-50" />}</span>
          <span className="text-[11px] font-medium flex-1">Paper Canvas</span>
          <span className="w-4 h-4 rounded border border-[#3c3c46] bg-[#f7f4ec]" />
        </div>

        {/* Single Cold-Press Paper Texture Toggle, Grain Scale & Wet Paper Mode */}
        <div className="px-2 py-2 rounded-[7px] border border-[#2c2c34] bg-[#16161b] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10.5px] font-medium text-[#d4d6de] whitespace-nowrap">
                Paper Texture
              </div>
              <div className="text-[9px] text-[#8d909c] truncate">
                {canvasTextureEnabled ? 'Cold-Press Cotton' : 'Off (Smooth)'}
              </div>
            </div>
            {onToggleCanvasTexture && (
              <button
                type="button"
                onClick={onToggleCanvasTexture}
                aria-pressed={canvasTextureEnabled}
                className={`px-2 py-0.5 rounded border text-[9.5px] font-bold cursor-pointer whitespace-nowrap shrink-0 ${
                  canvasTextureEnabled
                    ? 'bg-[#e6b673] border-[#ffd996] text-[#141418]'
                    : 'bg-[#24242d] border-[#383846] text-[#8d909c]'
                }`}
              >
                {canvasTextureEnabled ? 'ON' : 'OFF'}
              </button>
            )}
          </div>

          <div className={!canvasTextureEnabled ? 'opacity-40 pointer-events-none' : ''}>
            <SliderControl
              label="Paper Scale"
              value={canvasTextureScale}
              min={40}
              max={300}
              suffix="%"
              onChange={(v) => onChangeCanvasTextureScale?.(v)}
            />
          </div>

          {onToggleWetPaper && (
            <div className="pt-1.5 border-t border-[#262630] flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-medium text-[#d4d6de] flex items-center gap-1 whitespace-nowrap">
                <Droplets className={`w-3.5 h-3.5 shrink-0 ${wetPaper ? 'text-[#6ab8ff]' : 'text-[#8d909c]'}`} />
                <span>Wet Paper</span>
              </span>
              <button
                type="button"
                onClick={onToggleWetPaper}
                aria-pressed={wetPaper}
                className={`px-2 py-0.5 rounded border text-[9.5px] font-bold cursor-pointer whitespace-nowrap shrink-0 ${
                  wetPaper
                    ? 'bg-[#4584f3] border-[#7db0ff] text-white'
                    : 'bg-[#24242d] border-[#383846] text-[#8d909c]'
                }`}
              >
                {wetPaper ? 'WET' : 'DRY'}
              </button>
            </div>
          )}

          {onChangePaperUnderpaint && (
            <div className="pt-1.5 border-t border-[#262630] space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10.5px] font-medium text-[#d4d6de] whitespace-nowrap">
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
                      className="h-[19px] px-1.5 rounded bg-[#24242d] hover:bg-[#31313d] border border-[#383846] text-[9px] font-semibold text-[#d4d6de] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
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
                    className="w-[20px] h-[19px] rounded border border-white/30 overflow-hidden cursor-pointer relative shrink-0 block"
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
      </div>
    </div>
  );
};
