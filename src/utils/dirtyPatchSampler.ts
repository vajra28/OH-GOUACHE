export const DIRTY_RIBBON_SLOTS = 24;

export interface DirtySampleResult {
  primary: [number, number, number];
  ribbon: number[];
  spread: number;
}

export function dirtyRibbonToGradient(ribbon: number[] | null | undefined): string {
  if (!ribbon || ribbon.length < 3) return 'transparent';
  const count = Math.floor(ribbon.length / 3);
  const stops: string[] = [];
  for (let i = 0; i < count; i++) {
    const pct = count === 1 ? 0 : Math.round((i / (count - 1)) * 100);
    stops.push(`rgb(${ribbon[i * 3]}, ${ribbon[i * 3 + 1]}, ${ribbon[i * 3 + 2]}) ${pct}%`);
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

/**
 * Samples a 24-slot bristle pigment ribbon along the richest color axis inside a
 * circular canvas patch centered at (cx, cy), matching the Mix Tray Dirty mode ribbon format.
 */
export function sampleDirtyRibbonFromRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  minAlpha = 20
): DirtySampleResult | null {
  if (!rgba || width <= 0 || height <= 0 || rgba.length < width * height * 4) return null;
  const R = Math.max(8, radius);
  const N = 72;
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [0.70710678, 0.70710678],
    [0, 1],
    [-0.70710678, 0.70710678],
  ];

  // Primary color anchored tightly around the eyedropper center
  const ix0 = Math.max(0, Math.min(width - 1, Math.round(cx)));
  const iy0 = Math.max(0, Math.min(height - 1, Math.round(cy)));
  let centerPrimary: [number, number, number] | null = null;
  let nearestDistSq = Infinity;
  const cRad = Math.min(8, Math.max(2, Math.round(R * 0.25)));
  for (let dy = -cRad; dy <= cRad; dy++) {
    const py = iy0 + dy;
    if (py < 0 || py >= height) continue;
    for (let dx = -cRad; dx <= cRad; dx++) {
      const px = ix0 + dx;
      if (px < 0 || px >= width) continue;
      const o = (py * width + px) * 4;
      if (rgba[o + 3] < minAlpha) continue;
      const d2 = dx * dx + dy * dy;
      if (d2 < nearestDistSq) {
        nearestDistSq = d2;
        centerPrimary = [rgba[o], rgba[o + 1], rgba[o + 2]];
      }
    }
  }

  let bestScore = -1;
  let bestAxis: Array<[number, number, number] | null> | null = null;
  let bestSpread = 0;

  for (let d = 0; d < dirs.length; d++) {
    const dx = dirs[d][0];
    const dy = dirs[d][1];
    const samples: Array<[number, number, number] | null> = new Array(N).fill(null);
    let minR = 255;
    let maxR = 0;
    let minG = 255;
    let maxG = 0;
    let minB = 255;
    let maxB = 0;
    let validCount = 0;

    for (let s = 0; s < N; s++) {
      const t = (s / (N - 1)) * 2 - 1;
      const px = Math.round(cx + dx * R * t);
      const py = Math.round(cy + dy * R * t);
      if (px < 0 || px >= width || py < 0 || py >= height) continue;
      const o = (py * width + px) * 4;
      if (rgba[o + 3] < minAlpha) continue;
      const r = rgba[o];
      const g = rgba[o + 1];
      const b = rgba[o + 2];
      samples[s] = [r, g, b];
      validCount++;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (g < minG) minG = g;
      if (g > maxG) maxG = g;
      if (b < minB) minB = b;
      if (b > maxB) maxB = b;
    }

    if (validCount === 0) continue;
    const spread = maxR - minR + (maxG - minG) + (maxB - minB);
    const score = spread + validCount * 3.5;
    if (score > bestScore) {
      bestScore = score;
      bestAxis = samples;
      bestSpread = spread;
    }
  }

  if (!bestAxis) return null;

  const ribbon = new Array<number>(DIRTY_RIBBON_SLOTS * 3);
  const rawSlots: Array<[number, number, number] | null> = new Array(DIRTY_RIBBON_SLOTS).fill(null);

  for (let slot = 0; slot < DIRTY_RIBBON_SLOTS; slot++) {
    const centerIdx = Math.round((slot / (DIRTY_RIBBON_SLOTS - 1)) * (N - 1));
    let picked = bestAxis[centerIdx];
    if (!picked) {
      for (let off = 1; off < N; off++) {
        if (centerIdx - off >= 0 && bestAxis[centerIdx - off]) {
          picked = bestAxis[centerIdx - off];
          break;
        }
        if (centerIdx + off < N && bestAxis[centerIdx + off]) {
          picked = bestAxis[centerIdx + off];
          break;
        }
      }
    }
    rawSlots[slot] = picked;
  }

  // Smooth gently between adjacent valid slots so streaks feel painterly without muddying contrast
  for (let slot = 0; slot < DIRTY_RIBBON_SLOTS; slot++) {
    const c = rawSlots[slot] ?? centerPrimary ?? [0, 0, 0];
    const prev = rawSlots[Math.max(0, slot - 1)] ?? c;
    const next = rawSlots[Math.min(DIRTY_RIBBON_SLOTS - 1, slot + 1)] ?? c;
    ribbon[slot * 3] = Math.max(0, Math.min(255, Math.round(prev[0] * 0.14 + c[0] * 0.72 + next[0] * 0.14)));
    ribbon[slot * 3 + 1] = Math.max(0, Math.min(255, Math.round(prev[1] * 0.14 + c[1] * 0.72 + next[1] * 0.14)));
    ribbon[slot * 3 + 2] = Math.max(0, Math.min(255, Math.round(prev[2] * 0.14 + c[2] * 0.72 + next[2] * 0.14)));
  }

  const midSlot = Math.floor(DIRTY_RIBBON_SLOTS / 2) * 3;
  const primary: [number, number, number] = centerPrimary ?? [
    ribbon[midSlot],
    ribbon[midSlot + 1],
    ribbon[midSlot + 2],
  ];

  return { primary, ribbon, spread: bestSpread };
}
