import React from 'react';
import {
  Bone,
  Check,
  Droplets,
  Layers,
  Link2,
  Pin,
  RotateCcw,
  Sparkles,
  Spline,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import {
  AnimationRigState,
  BoneNode,
  BonePoseTransform,
  LayerEffects,
  LayerRigBinding,
  LiquidFloorLine,
  LiquidPhysicsMode,
  LiquidShapeMode,
  SmartBoneRecordSession,
  VectorPainterlyStyle,
  VectorShapeItem,
} from '../types/rig';
import { LayerMeta, ToolId } from '../types/studio';
import { SliderControl, SwitchControl } from './BrushStudioControls';

interface RigInspectorPanelProps {
  tool: ToolId;
  rigState: AnimationRigState;
  activePoses: Record<string, BonePoseTransform>;
  selectedBoneId: string | null;
  selectedVectorShapeId: string | null;
  vectorDraftKind: 'oval' | 'pill' | 'rect' | 'freehand';
  smartRecordSession: SmartBoneRecordSession | null;
  showRigOverlay: boolean;
  activeLayer: LayerMeta | undefined;
  fgColorHex: string;
  onToggleShowRigOverlay: () => void;
  onChangeVectorDraftKind: (kind: 'oval' | 'pill' | 'rect' | 'freehand') => void;
  onSelectBone: (boneId: string | null) => void;
  onUpdateBone: (boneId: string, patch: Partial<BoneNode>) => void;
  onResetBonePose: (boneId: string) => void;
  onDeleteBone: (boneId: string) => void;
  onStartSmartBoneRecord: (boneId: string, targetAngleDeg: number) => void;
  onFinishSmartBoneRecord: () => void;
  onCancelSmartBoneRecord: () => void;
  onDeleteSmartStop: (boneId: string, stopId: string) => void;
  onSelectVectorShape: (shapeId: string | null) => void;
  onUpdateVectorShape: (shapeId: string, patch: Partial<VectorShapeItem>) => void;
  onKeyVectorShape: (shapeId: string) => void;
  onBakeVectorShapeToLayer: (shapeId: string) => void;
  onDeleteVectorShape: (shapeId: string) => void;
  onUpdateLayerBinding: (layerId: string, binding: LayerRigBinding) => void;
  onUpdateLayerEffects: (layerId: string, effects: LayerEffects) => void;
  lassoToLiquid?: boolean;
  onToggleLassoToLiquid?: (v: boolean) => void;
  onUpdateFloorLine?: (patch: Partial<LiquidFloorLine>) => void;
  onResetFloorLine?: () => void;
}

export const RigInspectorPanel: React.FC<RigInspectorPanelProps> = ({
  tool,
  rigState,
  activePoses,
  selectedBoneId,
  selectedVectorShapeId,
  vectorDraftKind,
  smartRecordSession,
  showRigOverlay,
  activeLayer,
  fgColorHex,
  onToggleShowRigOverlay,
  onChangeVectorDraftKind,
  onSelectBone,
  onUpdateBone,
  onResetBonePose,
  onDeleteBone,
  onStartSmartBoneRecord,
  onFinishSmartBoneRecord,
  onCancelSmartBoneRecord,
  onDeleteSmartStop,
  onSelectVectorShape,
  onUpdateVectorShape,
  onKeyVectorShape,
  onBakeVectorShapeToLayer,
  onDeleteVectorShape,
  onUpdateLayerBinding,
  onUpdateLayerEffects,
  lassoToLiquid = false,
  onToggleLassoToLiquid,
  onUpdateFloorLine,
  onResetFloorLine,
}) => {
  const selectedBone = selectedBoneId
    ? rigState.bones.find((b) => b.id === selectedBoneId) ?? null
    : null;
  const selectedVector = selectedVectorShapeId
    ? rigState.vectorShapes.find((s) => s.id === selectedVectorShapeId) ?? null
    : null;
  const activeBinding: LayerRigBinding =
    (activeLayer && rigState.layerBindings[activeLayer.id]) || {
      layerId: activeLayer?.id ?? '',
      mode: 'none',
      boneId: null,
    };
  const activeEffects: LayerEffects = (activeLayer && rigState.layerEffects[activeLayer.id]) || {};
  const dropShadow = activeEffects.dropShadow ?? {
    enabled: false,
    color: 'rgba(12, 16, 28, 0.48)',
    opacity: 65,
    blur: 12,
    offsetX: 6,
    offsetY: 8,
  };
  const rimGlow = activeEffects.glow ?? {
    enabled: false,
    color: 'rgba(125, 211, 252, 0.7)',
    opacity: 75,
    blur: 16,
  };

  const bonePose = selectedBone
    ? activePoses[selectedBone.id] ?? { rotationRad: 0, tx: 0, ty: 0, lengthScale: 1 }
    : null;
  const boneAngleDeg = bonePose ? Math.round((bonePose.rotationRad * 180) / Math.PI) : 0;

  return (
    <div className="space-y-2.5">
      {/* Smart Bone Live Recording Banner */}
      {smartRecordSession && (
        <div className="bg-[#2c1520] border border-[#f43f5e]/75 rounded-[10px] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#fda4af] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>Recording Smart Bone ({smartRecordSession.targetAngleDeg}°)</span>
            </span>
          </div>
          <p className="text-[10px] text-[#fecdd3] leading-snug">
            Tweak vector/liquid points, secondary bones, or layer visibility for this angle, then click Finish.
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onFinishSmartBoneRecord}
              className="h-[28px] rounded-md bg-[#e11d48] hover:bg-[#f43f5e] text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Finish Action</span>
            </button>
            <button
              type="button"
              onClick={onCancelSmartBoneRecord}
              className="h-[28px] rounded-md bg-[#262630] hover:bg-[#323240] text-[#d4d6de] text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancel</span>
            </button>
          </div>
        </div>
      )}

      {/* Rig & Vector Overview Bar */}
      <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[#989aa6]">
            Rig &amp; Vectors
          </span>
          <button
            type="button"
            onClick={onToggleShowRigOverlay}
            aria-pressed={showRigOverlay}
            className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold cursor-pointer transition-colors ${
              showRigOverlay
                ? 'bg-[#23324d] border-[#4584f3]/70 text-[#cfe0ff]'
                : 'bg-[#1a1a20] border-[#32333f] text-[#8d909c]'
            }`}
          >
            {showRigOverlay ? 'Overlay: On' : 'Overlay: Off'}
          </button>
        </div>

        {(tool === 'vectorShape' || tool === 'liquidShape') && (
          <div>
            <div className="text-[10px] text-[#989aa6] mb-1">Shape Draw Mode</div>
            <div className="grid grid-cols-4 gap-1">
              {(['oval', 'pill', 'rect', 'freehand'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => onChangeVectorDraftKind(k)}
                  className={`h-[26px] rounded-md text-[10px] font-semibold capitalize cursor-pointer border ${
                    vectorDraftKind === k
                      ? 'bg-[#4584f3] border-[#8ab4ff]/70 text-white'
                      : 'bg-[#1a1a20] border-[#2f303c] text-[#b8bac4] hover:text-white'
                  }`}
                >
                  {k === 'freehand' ? 'Lasso' : k}
                </button>
              ))}
            </div>
          </div>
        )}

        {onToggleLassoToLiquid &&
          (tool === 'lasso' || tool === 'smudgeLasso' || tool === 'liquidShape' || tool === 'vectorShape') && (
            <SwitchControl
              label="Lasso -> Liquid Auto"
              description="Lasso loops become editable Liquid shapes with points"
              checked={lassoToLiquid}
              onChange={onToggleLassoToLiquid}
            />
          )}

        <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono tabular-nums text-[#a6a9b6]">
          <div className="px-2 py-1 rounded bg-[#18181d] border border-[#2a2b34] flex items-center justify-between">
            <span>Bones</span>
            <strong className="text-white">{rigState.bones.length}</strong>
          </div>
          <div className="px-2 py-1 rounded bg-[#18181d] border border-[#2a2b34] flex items-center justify-between">
            <span>Shapes</span>
            <strong className="text-white">{rigState.vectorShapes.length}</strong>
          </div>
        </div>
      </div>

      {/* Liquid Gravity & Floor Line Physics Card */}
      {onUpdateFloorLine && (
        <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[#7dd3fc] flex items-center gap-1.5">
              <Droplets className="w-3.5 h-3.5 shrink-0" />
              <span>Liquid Gravity &amp; Floor</span>
            </span>
            {rigState.floorLine.enabled && onResetFloorLine && (
              <button
                type="button"
                onClick={onResetFloorLine}
                title="Reset floor line horizontally near bottom"
                className="px-2 py-0.5 rounded bg-[#1a1a22] hover:bg-[#252632] border border-[#323442] text-[9.5px] font-medium text-[#cbd5e1] cursor-pointer"
              >
                Reset Line
              </button>
            )}
          </div>

          <SwitchControl
            label="Enable Floor Line"
            description="Drag floor endpoints on canvas; Liquid shapes fall & react"
            checked={rigState.floorLine.enabled}
            onChange={(v) => onUpdateFloorLine({ enabled: v })}
          />

          {rigState.floorLine.enabled && (
            <div className="space-y-1.5 pt-1 border-t border-[#2c2d38]">
              <div>
                <div className="text-[10px] text-[#989aa6] mb-1">Floor Reaction Mode</div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => onUpdateFloorLine({ bodyMode: 'soft' })}
                    aria-pressed={rigState.floorLine.bodyMode === 'soft'}
                    className={`h-[26px] rounded-md text-[10.5px] font-semibold border cursor-pointer ${
                      rigState.floorLine.bodyMode === 'soft'
                        ? 'bg-[#0d9488] border-[#5eead4]/75 text-white'
                        : 'bg-[#1a1a20] border-[#30313d] text-[#b8bac4]'
                    }`}
                  >
                    Soft Body
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateFloorLine({ bodyMode: 'rigid' })}
                    aria-pressed={rigState.floorLine.bodyMode === 'rigid'}
                    className={`h-[26px] rounded-md text-[10.5px] font-semibold border cursor-pointer ${
                      rigState.floorLine.bodyMode === 'rigid'
                        ? 'bg-[#d97706] border-[#fcd34d]/75 text-white'
                        : 'bg-[#1a1a20] border-[#30313d] text-[#b8bac4]'
                    }`}
                  >
                    Rigid Body
                  </button>
                </div>
              </div>

              <SliderControl
                label="Gravity"
                value={Math.round(rigState.floorLine.gravity * 10)}
                min={1}
                max={30}
                step={1}
                onChange={(v) => onUpdateFloorLine({ gravity: v / 10 })}
              />
              {rigState.floorLine.bodyMode === 'soft' && (
                <SliderControl
                  label="Soft Squish"
                  value={Math.round(rigState.floorLine.squish * 100)}
                  min={0}
                  max={100}
                  step={5}
                  suffix="%"
                  onChange={(v) => onUpdateFloorLine({ squish: v / 100 })}
                />
              )}
              <SliderControl
                label="Bounce"
                value={Math.round(rigState.floorLine.bounce * 100)}
                min={0}
                max={95}
                step={5}
                suffix="%"
                onChange={(v) => onUpdateFloorLine({ bounce: v / 100 })}
              />
            </div>
          )}
        </div>
      )}

      {/* Selected Bone + Smart Bones Inspector */}
      {selectedBone && (
        <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Bone className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
              <span className="text-[11.5px] font-semibold text-white truncate">
                {selectedBone.name}
              </span>
            </div>
            <span className="text-[10px] font-mono tabular-nums text-[#93c5fd]">
              {boneAngleDeg}° · {Math.round(selectedBone.length)}px
            </span>
          </div>

          <input
            type="text"
            value={selectedBone.name}
            onChange={(e) => onUpdateBone(selectedBone.id, { name: e.target.value })}
            aria-label="Bone name"
            className="w-full h-[26px] px-2 rounded-md bg-[#16161b] border border-[#313240] text-[11px] text-white outline-none focus:border-[#4584f3]"
          />

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onUpdateBone(selectedBone.id, { ikEnabled: !selectedBone.ikEnabled })}
              aria-pressed={selectedBone.ikEnabled}
              className={`h-[27px] rounded-md border text-[10.5px] font-semibold cursor-pointer ${
                selectedBone.ikEnabled
                  ? 'bg-[#1d3454] border-[#38bdf8]/65 text-[#bae6fd]'
                  : 'bg-[#191920] border-[#313240] text-[#989aa6]'
              }`}
            >
              {selectedBone.ikEnabled ? 'IK Chain: On' : 'FK Only'}
            </button>
            <button
              type="button"
              onClick={() => onUpdateBone(selectedBone.id, { pinned: !selectedBone.pinned })}
              aria-pressed={selectedBone.pinned}
              className={`h-[27px] rounded-md border text-[10.5px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                selectedBone.pinned
                  ? 'bg-[#3b1c26] border-[#f43f5e]/70 text-[#fda4af]'
                  : 'bg-[#191920] border-[#313240] text-[#989aa6]'
              }`}
            >
              <Pin className="w-3 h-3" />
              <span>{selectedBone.pinned ? 'Pinned' : 'Pin Target'}</span>
            </button>
          </div>

          <SliderControl
            label="Min Angle Limit"
            value={Math.round(selectedBone.minAngleDeg ?? -180)}
            min={-180}
            max={0}
            step={5}
            suffix="°"
            onChange={(v) => onUpdateBone(selectedBone.id, { minAngleDeg: v })}
          />
          <SliderControl
            label="Max Angle Limit"
            value={Math.round(selectedBone.maxAngleDeg ?? 180)}
            min={0}
            max={180}
            step={5}
            suffix="°"
            onChange={(v) => onUpdateBone(selectedBone.id, { maxAngleDeg: v })}
          />

          {/* Smart Bone Action Dial */}
          <div className="pt-1.5 border-t border-[#2c2d38] space-y-1.5">
            <SwitchControl
              label="Smart Bone Driver"
              description="Drive shapes & expressions automatically when rotating this bone"
              checked={Boolean(selectedBone.smartAction?.enabled)}
              onChange={(v) =>
                onUpdateBone(selectedBone.id, {
                  smartAction: {
                    enabled: v,
                    minDeg: selectedBone.smartAction?.minDeg ?? -180,
                    maxDeg: selectedBone.smartAction?.maxDeg ?? 180,
                    stops: selectedBone.smartAction?.stops ?? [],
                  },
                })
              }
            />
            {selectedBone.smartAction?.enabled && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    disabled={Boolean(smartRecordSession)}
                    onClick={() => onStartSmartBoneRecord(selectedBone.id, -90)}
                    className="h-[26px] rounded-md bg-[#2b2116] hover:bg-[#3a2a19] border border-[#f59e0b]/55 text-[#fcd34d] text-[10px] font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    + Action -90°
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(smartRecordSession)}
                    onClick={() => onStartSmartBoneRecord(selectedBone.id, 90)}
                    className="h-[26px] rounded-md bg-[#2b2116] hover:bg-[#3a2a19] border border-[#f59e0b]/55 text-[#fcd34d] text-[10px] font-semibold disabled:opacity-40 cursor-pointer"
                  >
                    + Action +90°
                  </button>
                </div>
                {selectedBone.smartAction.stops.length > 0 && (
                  <div className="space-y-1">
                    {selectedBone.smartAction.stops.map((st) => (
                      <div
                        key={st.id}
                        className="flex items-center justify-between px-2 py-1 rounded bg-[#18181f] border border-[#2d2e3a] text-[10px]"
                      >
                        <span className="font-mono tabular-nums text-[#fcd34d]">
                          {st.angleDeg > 0 ? `+${st.angleDeg}°` : `${st.angleDeg}°`} ·{' '}
                          {st.vectorMorphs.length} shapes
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteSmartStop(selectedBone.id, st.id)}
                          aria-label="Remove smart bone stop"
                          className="text-[#989aa6] hover:text-[#fca5a5] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-[#2c2d38]">
            <button
              type="button"
              onClick={() => onResetBonePose(selectedBone.id)}
              className="h-[26px] rounded-md bg-[#262630] hover:bg-[#323240] text-[#d4d6de] text-[10.5px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset Pose</span>
            </button>
            <button
              type="button"
              onClick={() => onDeleteBone(selectedBone.id)}
              className="h-[26px] rounded-md bg-[#2c1d22] hover:bg-[#3e222a] text-[#fda4af] text-[10.5px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      )}

      {/* Selected Vector / Liquid Shape Inspector */}
      {selectedVector && (
        <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Spline className="w-3.5 h-3.5 text-[#f59e0b] shrink-0" />
              <span className="text-[11.5px] font-semibold text-white truncate">
                {selectedVector.name}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSelectVectorShape(null)}
              aria-label="Deselect vector shape"
              className="p-0.5 rounded text-[#989aa6] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1">
            {(['clean', 'gouache', 'watercolor'] as VectorPainterlyStyle[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => onUpdateVectorShape(selectedVector.id, { painterlyStyle: st })}
                className={`h-[26px] rounded-md text-[10px] font-semibold capitalize cursor-pointer border ${
                  selectedVector.painterlyStyle === st
                    ? 'bg-[#4584f3] border-[#8ab4ff]/70 text-white'
                    : 'bg-[#1a1a20] border-[#30313d] text-[#b8bac4] hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => onUpdateVectorShape(selectedVector.id, { fillColor: fgColorHex })}
              className="flex-1 h-[26px] px-2 rounded-md bg-[#1a1a20] hover:bg-[#252630] border border-[#313240] text-[10px] text-[#e2e4ec] flex items-center gap-1.5 cursor-pointer"
            >
              <span
                className="w-3 h-3 rounded-sm border border-white/40 shrink-0"
                style={{ backgroundColor: selectedVector.fillColor }}
              />
              <span className="truncate">Use Brush Color</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateVectorShape(selectedVector.id, { fillEnabled: !selectedVector.fillEnabled })
              }
              className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold cursor-pointer ${
                selectedVector.fillEnabled
                  ? 'bg-[#253654] border-[#4584f3]/60 text-[#cfe0ff]'
                  : 'bg-[#191920] border-[#313240] text-[#8d909c]'
              }`}
            >
              Fill
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateVectorShape(selectedVector.id, { strokeEnabled: !selectedVector.strokeEnabled })
              }
              className={`h-[26px] px-2 rounded-md border text-[10px] font-semibold cursor-pointer ${
                selectedVector.strokeEnabled
                  ? 'bg-[#253654] border-[#4584f3]/60 text-[#cfe0ff]'
                  : 'bg-[#191920] border-[#313240] text-[#8d909c]'
              }`}
            >
              Line
            </button>
          </div>

          {selectedVector.strokeEnabled && (
            <SliderControl
              label="Outline Width"
              value={selectedVector.strokeWidth}
              min={1}
              max={24}
              suffix="px"
              onChange={(v) => onUpdateVectorShape(selectedVector.id, { strokeWidth: v })}
            />
          )}

          <SliderControl
            label="Shape Opacity"
            value={selectedVector.opacity}
            min={5}
            max={100}
            suffix="%"
            onChange={(v) => onUpdateVectorShape(selectedVector.id, { opacity: v })}
          />

          {/* Liquid Shapes Fusion Controls */}
          <div className="pt-1.5 border-t border-[#2c2d38] space-y-1.5">
            <SwitchControl
              label="Liquid Shape Fusion"
              description="Blend & subtract overlapping vector blobs smoothly like Moho"
              checked={selectedVector.isLiquid}
              onChange={(v) => onUpdateVectorShape(selectedVector.id, { isLiquid: v })}
            />
            {selectedVector.isLiquid && (
              <>
                <div className="grid grid-cols-3 gap-1">
                  {(['add', 'subtract', 'blend'] as LiquidShapeMode[]).map((lm) => (
                    <button
                      key={lm}
                      type="button"
                      onClick={() => onUpdateVectorShape(selectedVector.id, { liquidMode: lm })}
                      className={`h-[25px] rounded-md text-[10px] font-semibold capitalize cursor-pointer border ${
                        selectedVector.liquidMode === lm
                          ? 'bg-[#0284c7] border-[#38bdf8]/75 text-white'
                          : 'bg-[#1a1a20] border-[#30313d] text-[#b8bac4]'
                      }`}
                    >
                      {lm}
                    </button>
                  ))}
                </div>
                <SliderControl
                  label="Liquid Blend Smoothness"
                  value={selectedVector.liquidSmoothness}
                  min={2}
                  max={48}
                  suffix="px"
                  onChange={(v) => onUpdateVectorShape(selectedVector.id, { liquidSmoothness: v })}
                />
                {rigState.floorLine.enabled && (
                  <div>
                    <div className="text-[10px] text-[#989aa6] mb-1">Gravity Override</div>
                    <div className="grid grid-cols-4 gap-1">
                      {(['auto', 'soft', 'rigid', 'none'] as const).map((pm) => {
                        const isActive =
                          pm === 'auto'
                            ? !selectedVector.physicsMode
                            : selectedVector.physicsMode === pm;
                        return (
                          <button
                            key={pm}
                            type="button"
                            onClick={() =>
                              onUpdateVectorShape(selectedVector.id, {
                                physicsMode: pm === 'auto' ? undefined : (pm as LiquidPhysicsMode),
                              })
                            }
                            className={`h-[24px] rounded-md text-[9.5px] font-semibold capitalize border cursor-pointer ${
                              isActive
                                ? 'bg-[#0d9488] border-[#5eead4]/75 text-white'
                                : 'bg-[#1a1a20] border-[#30313d] text-[#b8bac4]'
                            }`}
                          >
                            {pm}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Shape Bone Binding */}
          <div className="pt-1.5 border-t border-[#2c2d38] space-y-1">
            <label className="block text-[10px] text-[#989aa6]">
              Attached Bone
              <select
                value={selectedVector.boundBoneId ?? ''}
                onChange={(e) =>
                  onUpdateVectorShape(selectedVector.id, {
                    boundBoneId: e.target.value || null,
                  })
                }
                className="mt-1 w-full h-[27px] px-2 rounded-md bg-[#16161b] border border-[#313240] text-[11px] text-white"
              >
                <option value="">None (Use Layer Rigging)</option>
                {rigState.bones.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-1 pt-1 border-t border-[#2c2d38]">
            <button
              type="button"
              onClick={() => onKeyVectorShape(selectedVector.id)}
              className="h-[26px] rounded-md bg-[#26324a] hover:bg-[#314161] text-[#dbeafe] text-[10px] font-semibold cursor-pointer"
            >
              Key Shape
            </button>
            <button
              type="button"
              onClick={() => onBakeVectorShapeToLayer(selectedVector.id)}
              title="Rasterize onto paint layer so you can brush & smudge over it"
              className="h-[26px] rounded-md bg-[#262630] hover:bg-[#333442] text-[#e2e4ec] text-[10px] font-semibold cursor-pointer"
            >
              Bake Paint
            </button>
            <button
              type="button"
              onClick={() => onDeleteVectorShape(selectedVector.id)}
              className="h-[26px] rounded-md bg-[#2c1d22] hover:bg-[#3e222a] text-[#fda4af] text-[10px] font-semibold cursor-pointer"
            >
              Delete
            </button>
          </div>
        </div>
      )}

      {/* Active Layer Rig Binding & Layer Effects */}
      {activeLayer && (
        <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-[#989aa6] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#7dd3fc]" />
              <span className="truncate">{activeLayer.name} Rig</span>
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() =>
                onUpdateLayerBinding(activeLayer.id, {
                  layerId: activeLayer.id,
                  mode: 'none',
                  boneId: null,
                })
              }
              className={`h-[26px] rounded-md text-[10px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer border ${
                activeBinding.mode === 'none'
                  ? 'bg-[#2c2d38] border-[#4b4e63] text-white'
                  : 'bg-[#18181d] border-[#2c2d36] text-[#8d909c]'
              }`}
            >
              <Unlink className="w-3 h-3" />
              <span>Static</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateLayerBinding(activeLayer.id, {
                  layerId: activeLayer.id,
                  mode: 'layer',
                  boneId: selectedBoneId ?? activeBinding.boneId ?? rigState.bones[0]?.id ?? null,
                })
              }
              className={`h-[26px] rounded-md text-[10px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer border ${
                activeBinding.mode === 'layer'
                  ? 'bg-[#4584f3] border-[#8ab4ff]/70 text-white'
                  : 'bg-[#18181d] border-[#2c2d36] text-[#b8bac4]'
              }`}
            >
              <Link2 className="w-3 h-3" />
              <span>Layer</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateLayerBinding(activeLayer.id, {
                  layerId: activeLayer.id,
                  mode: 'flexi',
                  boneId: null,
                })
              }
              className={`h-[26px] rounded-md text-[10px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer border ${
                activeBinding.mode === 'flexi'
                  ? 'bg-[#0284c7] border-[#38bdf8]/75 text-white'
                  : 'bg-[#18181d] border-[#2c2d36] text-[#b8bac4]'
              }`}
            >
              <Droplets className="w-3 h-3" />
              <span>Flexi</span>
            </button>
          </div>

          {activeBinding.mode === 'layer' && (
            <select
              value={activeBinding.boneId ?? ''}
              onChange={(e) =>
                onUpdateLayerBinding(activeLayer.id, {
                  layerId: activeLayer.id,
                  mode: 'layer',
                  boneId: e.target.value || null,
                })
              }
              aria-label="Bind active layer to bone"
              className="w-full h-[27px] px-2 rounded-md bg-[#16161b] border border-[#313240] text-[11px] text-white"
            >
              <option value="">Pick target bone...</option>
              {rigState.bones.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}

          {/* Layer Effects (Drop Shadow + Rim Glow) */}
          <div className="pt-1.5 border-t border-[#2c2d38] space-y-1">
            <SwitchControl
              label="Layer Drop Shadow"
              checked={dropShadow.enabled}
              onChange={(v) =>
                onUpdateLayerEffects(activeLayer.id, {
                  ...activeEffects,
                  dropShadow: { ...dropShadow, enabled: v },
                })
              }
            />
            {dropShadow.enabled && (
              <SliderControl
                label="Shadow Blur"
                value={dropShadow.blur}
                min={2}
                max={40}
                suffix="px"
                onChange={(v) =>
                  onUpdateLayerEffects(activeLayer.id, {
                    ...activeEffects,
                    dropShadow: { ...dropShadow, blur: v },
                  })
                }
              />
            )}
            <SwitchControl
              label="Layer Rim Glow"
              checked={rimGlow.enabled}
              onChange={(v) =>
                onUpdateLayerEffects(activeLayer.id, {
                  ...activeEffects,
                  glow: { ...rimGlow, enabled: v },
                })
              }
            />
            {rimGlow.enabled && (
              <SliderControl
                label="Glow Blur"
                value={rimGlow.blur}
                min={4}
                max={48}
                suffix="px"
                onChange={(v) =>
                  onUpdateLayerEffects(activeLayer.id, {
                    ...activeEffects,
                    glow: { ...rimGlow, blur: v },
                  })
                }
              />
            )}
          </div>
        </div>
      )}

      {/* Bone Quick Selector List when bones exist and none selected */}
      {!selectedBone && rigState.bones.length > 0 && (
        <div className="bg-[#212126] border border-[#2c2c34] rounded-[10px] p-2.5 space-y-1.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#989aa6]">
            Skeleton Bones
          </div>
          <div className="max-h-[120px] overflow-y-auto studio-scroll space-y-1">
            {rigState.bones.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => onSelectBone(b.id)}
                className="w-full px-2 py-1 rounded-md bg-[#18181f] hover:bg-[#232533] border border-[#2c2d38] text-left text-[11px] text-[#e2e4ec] flex items-center justify-between cursor-pointer"
              >
                <span className="truncate">{b.name}</span>
                <span className="text-[9.5px] font-mono text-[#989aa6]">
                  {b.smartAction?.enabled ? 'Smart' : b.ikEnabled ? 'IK' : 'FK'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
