import { useCallback, useEffect, useRef, useState } from 'react';

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngleDiff(targetDeg: number, baseDeg: number): number {
  let d = (targetDeg - baseDeg) % 360;
  if (d > 180) d -= 360;
  else if (d < -180) d += 360;
  return d;
}

function getScreenOrientationAngle(): number {
  if (typeof window === 'undefined') return 0;
  const sAngle =
    typeof screen !== 'undefined' &&
    screen.orientation &&
    typeof screen.orientation.angle === 'number'
      ? screen.orientation.angle
      : undefined;
  if (sAngle !== undefined) return ((sAngle % 360) + 360) % 360;
  const wAngle = (window as unknown as { orientation?: number }).orientation;
  if (typeof wAngle === 'number') return ((wAngle % 360) + 360) % 360;
  return 0;
}

export async function requestDeviceTiltPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
    return 'unsupported';
  }
  const doe = DeviceOrientationEvent as unknown as {
    requestPermission?: () => Promise<'granted' | 'denied'>;
  };
  if (typeof doe.requestPermission === 'function') {
    try {
      const res = await doe.requestPermission();
      return res === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }
  return 'granted';
}

interface UseGyroTiltLightingOptions {
  enabled: boolean;
  lightX: number;
  lightY: number;
  onLightChange: (lx: number, ly: number, angleDeg: number) => void;
}

export interface GyroTiltLightingState {
  sensorActive: boolean;
  recalibrate: (nextAnchorX?: number, nextAnchorY?: number) => void;
}

export function useGyroTiltLighting({
  enabled,
  lightX,
  lightY,
  onLightChange,
}: UseGyroTiltLightingOptions): GyroTiltLightingState {
  const [sensorActive, setSensorActive] = useState(false);

  const onLightChangeRef = useRef(onLightChange);
  onLightChangeRef.current = onLightChange;

  const anchorRef = useRef<{ lx: number; ly: number }>({ lx: lightX, ly: lightY });
  const baselineRef = useRef<{ beta: number; gamma: number } | null>(null);
  const latestRawRef = useRef<{ beta: number; gamma: number } | null>(null);
  const smoothRef = useRef<{ lx: number; ly: number }>({ lx: lightX, ly: lightY });
  const lastEmittedRef = useRef<{ lx: number; ly: number }>({ lx: lightX, ly: lightY });
  const rafRef = useRef<number | null>(null);
  const sensorActiveRef = useRef(false);

  const recalibrate = useCallback(
    (nextAnchorX?: number, nextAnchorY?: number) => {
      const ax = clamp(
        Number.isFinite(nextAnchorX) ? nextAnchorX! : lastEmittedRef.current.lx,
        4,
        96
      );
      const ay = clamp(
        Number.isFinite(nextAnchorY) ? nextAnchorY! : lastEmittedRef.current.ly,
        4,
        96
      );
      anchorRef.current = { lx: ax, ly: ay };
      smoothRef.current = { lx: ax, ly: ay };
      lastEmittedRef.current = { lx: ax, ly: ay };
      baselineRef.current = latestRawRef.current
        ? { beta: latestRawRef.current.beta, gamma: latestRawRef.current.gamma }
        : null;
    },
    []
  );

  useEffect(() => {
    if (!enabled) {
      baselineRef.current = null;
      latestRawRef.current = null;
      if (sensorActiveRef.current) {
        sensorActiveRef.current = false;
        setSensorActive(false);
      }
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
      return;
    }

    // Seed neutral anchor from current light position when Tilt Lighting turns on
    const startX = clamp(Number.isFinite(lightX) ? lightX : 50, 4, 96);
    const startY = clamp(Number.isFinite(lightY) ? lightY : 32, 4, 96);
    anchorRef.current = { lx: startX, ly: startY };
    smoothRef.current = { lx: startX, ly: startY };
    lastEmittedRef.current = { lx: startX, ly: startY };
    baselineRef.current = null;
    latestRawRef.current = null;

    let active = true;

    const tick = () => {
      rafRef.current = null;
      if (!active) return;
      const raw = latestRawRef.current;
      if (!raw) return;

      if (!baselineRef.current) {
        baselineRef.current = { beta: raw.beta, gamma: raw.gamma };
      }
      const base = baselineRef.current;
      const dBeta = wrapAngleDiff(raw.beta, base.beta);
      const dGamma = wrapAngleDiff(raw.gamma, base.gamma);

      const orient = getScreenOrientationAngle();
      let dxDeg = dGamma;
      let dyDeg = dBeta;
      if (orient === 90) {
        dxDeg = dBeta;
        dyDeg = -dGamma;
      } else if (orient === 270) {
        dxDeg = -dBeta;
        dyDeg = dGamma;
      } else if (orient === 180) {
        dxDeg = -dGamma;
        dyDeg = -dBeta;
      }

      const sensitivity = 1.65;
      const targetX = clamp(anchorRef.current.lx + dxDeg * sensitivity, 2, 98);
      const targetY = clamp(anchorRef.current.ly + dyDeg * sensitivity, 2, 98);

      const cur = smoothRef.current;
      cur.lx += (targetX - cur.lx) * 0.28;
      cur.ly += (targetY - cur.ly) * 0.28;

      const outX = Math.round(cur.lx * 2) / 2;
      const outY = Math.round(cur.ly * 2) / 2;
      const prevOut = lastEmittedRef.current;

      if (Math.abs(outX - prevOut.lx) >= 0.45 || Math.abs(outY - prevOut.ly) >= 0.45) {
        lastEmittedRef.current = { lx: outX, ly: outY };
        const angleDeg = clamp(
          Math.round((Math.atan2(outX - 50, 50 - outY) * 180) / Math.PI),
          -90,
          90
        );
        onLightChangeRef.current(outX, outY, angleDeg);
      }

      // Keep settling smoothly if still converging toward target
      if (Math.abs(targetX - cur.lx) > 0.35 || Math.abs(targetY - cur.ly) > 0.35) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (!active) return;
      if (typeof e.beta !== 'number' || typeof e.gamma !== 'number') return;
      if (!Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;

      latestRawRef.current = { beta: e.beta, gamma: e.gamma };
      if (!sensorActiveRef.current) {
        sensorActiveRef.current = true;
        setSensorActive(true);
      }
      if (rafRef.current === null) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };

    window.addEventListener('deviceorientation', handleOrientation, true);
    return () => {
      active = false;
      window.removeEventListener('deviceorientation', handleOrientation, true);
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
    // Only re-arm sensor listener when enabled toggles; anchor/calibration handled via refs/recalibrate
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return { sensorActive, recalibrate };
}
