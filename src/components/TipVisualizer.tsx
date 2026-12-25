import React from 'react';
import { clamp } from '../engine/gouacheEngine';
import { BrushSettings, PointerTelemetry } from '../types/studio';

interface TipVisualizerProps {
  settings: BrushSettings;
  telemetry: PointerTelemetry;
  compact?: boolean;
}

/**
 * Minimal, low-opacity rotated tip preview matching Pro Brush geometry,
 * true brush size proportion, and real-time Apple Pencil / stylus barrel roll, tilt & altitude.
 */
export const TipVisualizer: React.FC<TipVisualizerProps> = ({
  settings,
  telemetry,
  compact = false,
}) => {
  const tip = settings.proBrushTip;
  const isFan = tip === 'fanBarrel';
  const isFlat = tip === 'smallFlat';

  const hasTwist =
    settings.proBrushBarrelRoll &&
    typeof telemetry.twist === 'number' &&
    Number.isFinite(telemetry.twist) &&
    Math.abs(telemetry.twist) > 0.01;
  const hasAz =
    typeof telemetry.azimuthAngle === 'number' && Number.isFinite(telemetry.azimuthAngle);
  const hasAlt =
    typeof telemetry.altitudeAngle === 'number' && Number.isFinite(telemetry.altitudeAngle);
  const tiltMagDeg = Math.hypot(telemetry.tiltX || 0, telemetry.tiltY || 0);
  const flatness = hasAlt
    ? clamp((Math.PI * 0.5 - (telemetry.altitudeAngle as number) - 0.14) / (Math.PI * 0.36), 0, 1)
    : clamp((tiltMagDeg - 8) / 52, 0, 1);
  const hasTilt = settings.proBrushTiltFollow && (tiltMagDeg > 6 || flatness > 0.05);

  const baseDeg = hasTwist
    ? telemetry.twist ?? 0
    : hasTilt
    ? ((hasAz && flatness > 0.05
        ? (telemetry.azimuthAngle as number)
        : Math.atan2(telemetry.tiltY, telemetry.tiltX)) *
        180) /
      Math.PI
    : 0;
  const totalDeg = Math.round((((baseDeg + (settings.proBrushTipAngle || 0)) % 360) + 360) % 360);

  // Match engine tipWidthMul (fanBarrel: 1.55, smallFlat: 0.88, thinDetail: 0.26)
  // and subtle Apple Pencil flat-side widening when tilted.
  const box = compact ? 52 : 64;
  const cx = box / 2;
  const cy = box / 2;
  const brushFrac = clamp(settings.brush / 25, 0.06, 1);
  const tiltMul = 1 + flatness * (isFan ? 0.36 : isFlat ? 0.28 : 0.34);
  const baseR = (compact ? 13 : 16) * (0.28 + brushFrac * 0.72) * tiltMul;

  const fanHalfW = clamp(baseR * 1.55, 5, box * 0.44);
  const fanBow = fanHalfW * 0.34;
  const flatHalfW = clamp(baseR * 0.88, 4, box * 0.4);
  const flatHalfH = clamp(flatHalfW * 0.26, 2, 7);
  const thinR = clamp(baseR * 0.26, 2, 9);

  const fanPoints: string[] = [];
  for (let i = 0; i <= 14; i++) {
    const u = (i / 14) * 2 - 1;
    const x = cx + u * fanHalfW;
    const y = cy + (1 - Math.cos(u * 0.72)) * fanBow * 2.1 - fanBow * 0.4;
    fanPoints.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }

  return (
    <div
      className={`flex items-center gap-2 rounded-lg bg-[#0b1117]/65 border border-[#1d394f]/60 opacity-75 ${
        compact ? 'px-1.5 py-1' : 'px-2 py-1.5'
      }`}
    >
      <div className="relative shrink-0 flex items-center justify-center rounded-md bg-[#111b24]/60">
        <svg
          width={box}
          height={box}
          viewBox={`0 0 ${box} ${box}`}
          aria-label={`Live ${tip} tip preview at ${totalDeg} degrees`}
          className="opacity-70"
        >
          <circle cx={cx} cy={cy} r={1} fill="rgba(186,230,253,0.28)" />

          <g transform={`rotate(${totalDeg} ${cx} ${cy})`}>
            {isFan && (
              <>
                <polyline
                  points={fanPoints.join(' ')}
                  fill="none"
                  stroke="rgba(125,211,252,0.75)"
                  strokeWidth={1.6}
                  strokeLinecap="round"
                />
                <circle cx={cx} cy={cy - fanBow * 0.4 - 2.6} r={1.4} fill="rgba(251,191,36,0.75)" />
              </>
            )}

            {isFlat && (
              <>
                <rect
                  x={cx - flatHalfW}
                  y={cy - flatHalfH}
                  width={flatHalfW * 2}
                  height={flatHalfH * 2}
                  rx={1.5}
                  fill="none"
                  stroke="rgba(125,211,252,0.72)"
                  strokeWidth={1.3}
                />
                <circle cx={cx} cy={cy - flatHalfH - 2.4} r={1.3} fill="rgba(251,191,36,0.72)" />
              </>
            )}

            {!isFan && !isFlat && (
              <circle
                cx={cx}
                cy={cy}
                r={thinR}
                fill="none"
                stroke="rgba(186,230,253,0.7)"
                strokeWidth={1.3}
              />
            )}
          </g>
        </svg>
      </div>
      <div className="min-w-0 flex-1 flex items-center justify-between gap-1.5 text-[10px]">
        <span className="text-[#c5e2f5]/80 truncate">
          {isFan ? 'Fan' : isFlat ? 'Flat' : 'Thin'}
        </span>
        <span className="font-mono text-[#7dd3fc]/85 shrink-0">
          {isFan || isFlat ? `${totalDeg}°` : `${settings.brush}%`}
        </span>
      </div>
    </div>
  );
};
