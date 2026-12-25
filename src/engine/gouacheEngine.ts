// Gouache texture engine: pure TypeScript, zero platform dependencies.
// Supports both selection fills and S Pen pressure-modulated strokes (alphaMask + dryMask).
import {
  getCanvasTextureProfile,
  sampleDryTooth,
  sampleDryToothInv,
  samplePaperTooth,
  samplePaperToothInv,
} from '../utils/paperTexture';
import { getHeavyStrokeAlpha, sampleHeavyAlphaBilinear } from './heavyStrokeAlphas';

export const clamp = (x: number, a: number, b: number): number =>
  x < a ? a : x > b ? b : x;

export const sstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function createRng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s >>>= 0;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

const hash = (a: number, b: number, c: number): number => {
  let x =
    Math.imul(a | 0, 374761393) ^
    Math.imul(b | 0, 668265263) ^
    Math.imul(c | 0, 1274126177);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
};

const vnoise = (x: number, y: number, s: number): number => {
  const xi = Math.floor(x) | 0;
  const yi = Math.floor(y) | 0;
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const sMul = Math.imul(s | 0, 1274126177);
  const x0 = Math.imul(xi, 374761393) ^ sMul;
  const x1 = Math.imul((xi + 1) | 0, 374761393) ^ sMul;
  const y0 = Math.imul(yi, 668265263);
  const y1 = Math.imul((yi + 1) | 0, 668265263);
  let h00 = Math.imul((x0 ^ y0) ^ ((x0 ^ y0) >>> 13), 1274126177);
  h00 ^= h00 >>> 16;
  let h10 = Math.imul((x1 ^ y0) ^ ((x1 ^ y0) >>> 13), 1274126177);
  h10 ^= h10 >>> 16;
  let h01 = Math.imul((x0 ^ y1) ^ ((x0 ^ y1) >>> 13), 1274126177);
  h01 ^= h01 >>> 16;
  let h11 = Math.imul((x1 ^ y1) ^ ((x1 ^ y1) >>> 13), 1274126177);
  h11 ^= h11 >>> 16;
  const a = (h00 >>> 0) * 2.3283064365386963e-10;
  const b = (h10 >>> 0) * 2.3283064365386963e-10;
  const c = (h01 >>> 0) * 2.3283064365386963e-10;
  const d = (h11 >>> 0) * 2.3283064365386963e-10;
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

const vnoiseWrap = (x: number, y: number, period: number, s: number): number => {
  const xi = Math.floor(x),
    yi = Math.floor(y),
    xf = x - xi,
    yf = y - yi;
  const u = xf * xf * (3 - 2 * xf),
    v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash(x0, y0, s),
    b = hash(x1, y0, s);
  const c = hash(x0, y1, s),
    d = hash(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};


function rgb2hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    d = mx - mn,
    l = (mx + mn) / 2;
  let h = 0,
    s = 0;
  if (d > 0) {
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h =
      mx === r
        ? (g - b) / d + (g < b ? 6 : 0)
        : mx === g
          ? (b - r) / d + 2
          : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}

function hsl2rgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s,
    x = c * (1 - Math.abs(((h / 60) % 2) - 1)),
    m = l - c / 2;
  let r = 0,
    g = 0,
    b = 0;
  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

let _hslR = 0;
let _hslG = 0;
let _hslB = 0;

function hsl2rgbFast(h: number, s: number, l: number): void {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c * 0.5;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  _hslR = (r + m) * 255;
  _hslG = (g + m) * 255;
  _hslB = (b + m) * 255;
}

// Precomputed LUT for Math.pow(t, 0.92) used inside brush dry-tooth ramps (eliminates per-pixel Math.pow).
const DRY_POW_LUT_N = 256;
const DRY_POW_LUT = new Float32Array(DRY_POW_LUT_N + 1);
for (let i = 0; i <= DRY_POW_LUT_N; i++) {
  DRY_POW_LUT[i] = Math.pow(i / DRY_POW_LUT_N, 0.92);
}

// Distance to nearest pixel where m === srcVal (chamfer, 2 passes)
// Optionally propagates per-pixel scalar maps outward from srcVal === 1 pixels.
// Uses zero-branch specialized loops for unseeded and 2-seed calls (the hot paths).
export function chamfer(
  m: Uint8Array,
  W: number,
  H: number,
  srcVal: number,
  seedAlpha?: Float32Array | null,
  seedDry?: Float32Array | null,
  seedFlowX?: Float32Array | null,
  seedFlowY?: Float32Array | null,
  seedAlong?: Float32Array | null,
  seedAcross?: Float32Array | null
): Float32Array {
  const N = W * H;
  const d = new Float32Array(N);
  const INF = 1e9;
  const a = 1;
  const b = 1.41421356;
  for (let i = 0; i < N; i++) d[i] = m[i] === srcVal ? 0 : INF;

  const hasExtra = Boolean(seedFlowX || seedFlowY || seedAlong || seedAcross);
  if (!seedAlpha && !seedDry && !hasExtra) {
    // Fast boundary-unrolled unseeded chamfer
    for (let x = 1; x < W; x++) {
      const t = d[x - 1] + a;
      if (t < d[x]) d[x] = t;
    }
    for (let y = 1; y < H; y++) {
      const row = y * W;
      const prev = row - W;
      const end = row + W - 1;
      let v0 = d[row];
      if (v0 !== 0) {
        let t = d[prev] + a;
        if (t < v0) v0 = t;
        if (W > 1) {
          t = d[prev + 1] + b;
          if (t < v0) v0 = t;
        }
        d[row] = v0;
      }
      for (let i = row + 1, p = prev + 1; i < end; i++, p++) {
        let v = d[i];
        if (v === 0) continue;
        let t = d[i - 1] + a;
        if (t < v) v = t;
        t = d[p - 1] + b;
        if (t < v) v = t;
        t = d[p] + a;
        if (t < v) v = t;
        t = d[p + 1] + b;
        if (t < v) v = t;
        d[i] = v;
      }
      if (W > 1 && d[end] !== 0) {
        let v = d[end];
        let t = d[end - 1] + a;
        if (t < v) v = t;
        t = d[prev + W - 2] + b;
        if (t < v) v = t;
        t = d[prev + W - 1] + a;
        if (t < v) v = t;
        d[end] = v;
      }
    }
    const lastRow = (H - 1) * W;
    for (let x = W - 2; x >= 0; x--) {
      const i = lastRow + x;
      const t = d[i + 1] + a;
      if (t < d[i]) d[i] = t;
    }
    for (let y = H - 2; y >= 0; y--) {
      const row = y * W;
      const next = row + W;
      const end = row + W - 1;
      if (d[end] !== 0) {
        let v = d[end];
        let t = d[next + W - 1] + a;
        if (t < v) v = t;
        if (W > 1) {
          t = d[next + W - 2] + b;
          if (t < v) v = t;
        }
        d[end] = v;
      }
      for (let i = end - 1, p = next + W - 2; i > row; i--, p--) {
        let v = d[i];
        if (v === 0) continue;
        let t = d[i + 1] + a;
        if (t < v) v = t;
        t = d[p + 1] + b;
        if (t < v) v = t;
        t = d[p] + a;
        if (t < v) v = t;
        t = d[p - 1] + b;
        if (t < v) v = t;
        d[i] = v;
      }
      if (d[row] !== 0) {
        let v = d[row];
        let t = d[next] + a;
        if (t < v) v = t;
        if (W > 1) {
          t = d[row + 1] + a;
          if (t < v) v = t;
          t = d[next + 1] + b;
          if (t < v) v = t;
        }
        d[row] = v;
      }
    }
    return d;
  }

  if (seedAlpha && !seedDry && !hasExtra) {
    // Fast 1-seed (alpha only) chamfer
    for (let y = 0; y < H; y++) {
      const row = y * W;
      const prev = row - W;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        let v = d[i];
        if (v === 0) continue;
        let bestSrc = -1;
        if (x > 0) {
          const t = d[i - 1] + a;
          if (t < v) { v = t; bestSrc = i - 1; }
          if (y > 0) {
            const t2 = d[prev + x - 1] + b;
            if (t2 < v) { v = t2; bestSrc = prev + x - 1; }
          }
        }
        if (y > 0) {
          const t = d[prev + x] + a;
          if (t < v) { v = t; bestSrc = prev + x; }
          if (x < W - 1) {
            const t2 = d[prev + x + 1] + b;
            if (t2 < v) { v = t2; bestSrc = prev + x + 1; }
          }
        }
        if (bestSrc >= 0) {
          d[i] = v;
          seedAlpha[i] = seedAlpha[bestSrc];
        }
      }
    }
    for (let y = H - 1; y >= 0; y--) {
      const row = y * W;
      const next = row + W;
      for (let x = W - 1; x >= 0; x--) {
        const i = row + x;
        let v = d[i];
        if (v === 0) continue;
        let bestSrc = -1;
        if (x < W - 1) {
          const t = d[i + 1] + a;
          if (t < v) { v = t; bestSrc = i + 1; }
          if (y < H - 1) {
            const t2 = d[next + x + 1] + b;
            if (t2 < v) { v = t2; bestSrc = next + x + 1; }
          }
        }
        if (y < H - 1) {
          const t = d[next + x] + a;
          if (t < v) { v = t; bestSrc = next + x; }
          if (x > 0) {
            const t2 = d[next + x - 1] + b;
            if (t2 < v) { v = t2; bestSrc = next + x - 1; }
          }
        }
        if (bestSrc >= 0) {
          d[i] = v;
          seedAlpha[i] = seedAlpha[bestSrc];
        }
      }
    }
    return d;
  }

  if (seedAlpha && seedDry && !hasExtra) {
    // Fast boundary-unrolled 2-seed (alpha + dry) chamfer
    for (let x = 1; x < W; x++) {
      const t = d[x - 1] + a;
      if (t < d[x]) {
        d[x] = t;
        seedAlpha[x] = seedAlpha[x - 1];
        seedDry[x] = seedDry[x - 1];
      }
    }
    for (let y = 1; y < H; y++) {
      const row = y * W;
      const prev = row - W;
      const end = row + W - 1;
      if (d[row] !== 0) {
        let v = d[row];
        let bestSrc = -1;
        let t = d[prev] + a;
        if (t < v) { v = t; bestSrc = prev; }
        if (W > 1) {
          t = d[prev + 1] + b;
          if (t < v) { v = t; bestSrc = prev + 1; }
        }
        if (bestSrc >= 0) {
          d[row] = v;
          seedAlpha[row] = seedAlpha[bestSrc];
          seedDry[row] = seedDry[bestSrc];
        }
      }
      for (let i = row + 1, p = prev + 1; i < end; i++, p++) {
        let v = d[i];
        if (v === 0) continue;
        let bestSrc = -1;
        let t = d[i - 1] + a;
        if (t < v) { v = t; bestSrc = i - 1; }
        t = d[p - 1] + b;
        if (t < v) { v = t; bestSrc = p - 1; }
        t = d[p] + a;
        if (t < v) { v = t; bestSrc = p; }
        t = d[p + 1] + b;
        if (t < v) { v = t; bestSrc = p + 1; }
        if (bestSrc >= 0) {
          d[i] = v;
          seedAlpha[i] = seedAlpha[bestSrc];
          seedDry[i] = seedDry[bestSrc];
        }
      }
      if (W > 1 && d[end] !== 0) {
        let v = d[end];
        let bestSrc = -1;
        let t = d[end - 1] + a;
        if (t < v) { v = t; bestSrc = end - 1; }
        t = d[prev + W - 2] + b;
        if (t < v) { v = t; bestSrc = prev + W - 2; }
        t = d[prev + W - 1] + a;
        if (t < v) { v = t; bestSrc = prev + W - 1; }
        if (bestSrc >= 0) {
          d[end] = v;
          seedAlpha[end] = seedAlpha[bestSrc];
          seedDry[end] = seedDry[bestSrc];
        }
      }
    }
    const lastRow = (H - 1) * W;
    for (let x = W - 2; x >= 0; x--) {
      const i = lastRow + x;
      const t = d[i + 1] + a;
      if (t < d[i]) {
        d[i] = t;
        seedAlpha[i] = seedAlpha[i + 1];
        seedDry[i] = seedDry[i + 1];
      }
    }
    for (let y = H - 2; y >= 0; y--) {
      const row = y * W;
      const next = row + W;
      const end = row + W - 1;
      if (d[end] !== 0) {
        let v = d[end];
        let bestSrc = -1;
        let t = d[next + W - 1] + a;
        if (t < v) { v = t; bestSrc = next + W - 1; }
        if (W > 1) {
          t = d[next + W - 2] + b;
          if (t < v) { v = t; bestSrc = next + W - 2; }
        }
        if (bestSrc >= 0) {
          d[end] = v;
          seedAlpha[end] = seedAlpha[bestSrc];
          seedDry[end] = seedDry[bestSrc];
        }
      }
      for (let i = end - 1, p = next + W - 2; i > row; i--, p--) {
        let v = d[i];
        if (v === 0) continue;
        let bestSrc = -1;
        let t = d[i + 1] + a;
        if (t < v) { v = t; bestSrc = i + 1; }
        t = d[p + 1] + b;
        if (t < v) { v = t; bestSrc = p + 1; }
        t = d[p] + a;
        if (t < v) { v = t; bestSrc = p; }
        t = d[p - 1] + b;
        if (t < v) { v = t; bestSrc = p - 1; }
        if (bestSrc >= 0) {
          d[i] = v;
          seedAlpha[i] = seedAlpha[bestSrc];
          seedDry[i] = seedDry[bestSrc];
        }
      }
      if (d[row] !== 0) {
        let v = d[row];
        let bestSrc = -1;
        let t = d[next] + a;
        if (t < v) { v = t; bestSrc = next; }
        if (W > 1) {
          t = d[row + 1] + a;
          if (t < v) { v = t; bestSrc = row + 1; }
          t = d[next + 1] + b;
          if (t < v) { v = t; bestSrc = next + 1; }
        }
        if (bestSrc >= 0) {
          d[row] = v;
          seedAlpha[row] = seedAlpha[bestSrc];
          seedDry[row] = seedDry[bestSrc];
        }
      }
    }
    return d;
  }

  for (let y = 0; y < H; y++) {
    const row = y * W,
      prev = row - W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      let v = d[i];
      if (v === 0) continue;
      let bestSrc = -1;
      if (x > 0) {
        const t = d[i - 1] + a;
        if (t < v) {
          v = t;
          bestSrc = i - 1;
        }
        if (y > 0) {
          const t2 = d[prev + x - 1] + b;
          if (t2 < v) {
            v = t2;
            bestSrc = prev + x - 1;
          }
        }
      }
      if (y > 0) {
        const t = d[prev + x] + a;
        if (t < v) {
          v = t;
          bestSrc = prev + x;
        }
        if (x < W - 1) {
          const t2 = d[prev + x + 1] + b;
          if (t2 < v) {
            v = t2;
            bestSrc = prev + x + 1;
          }
        }
      }
      if (bestSrc >= 0) {
        d[i] = v;
        if (seedAlpha) seedAlpha[i] = seedAlpha[bestSrc];
        if (seedDry) seedDry[i] = seedDry[bestSrc];
        if (seedFlowX) seedFlowX[i] = seedFlowX[bestSrc];
        if (seedFlowY) seedFlowY[i] = seedFlowY[bestSrc];
        if (seedAlong) seedAlong[i] = seedAlong[bestSrc];
        if (seedAcross) seedAcross[i] = seedAcross[bestSrc];
      }
    }
  }

  for (let y = H - 1; y >= 0; y--) {
    const row = y * W,
      next = row + W;
    for (let x = W - 1; x >= 0; x--) {
      const i = row + x;
      let v = d[i];
      if (v === 0) continue;
      let bestSrc = -1;
      if (x < W - 1) {
        const t = d[i + 1] + a;
        if (t < v) {
          v = t;
          bestSrc = i + 1;
        }
        if (y < H - 1) {
          const t2 = d[next + x + 1] + b;
          if (t2 < v) {
            v = t2;
            bestSrc = next + x + 1;
          }
        }
      }
      if (y < H - 1) {
        const t = d[next + x] + a;
        if (t < v) {
          v = t;
          bestSrc = next + x;
        }
        if (x > 0) {
          const t2 = d[next + x - 1] + b;
          if (t2 < v) {
            v = t2;
            bestSrc = next + x - 1;
          }
        }
      }
      if (bestSrc >= 0) {
        d[i] = v;
        if (seedAlpha) seedAlpha[i] = seedAlpha[bestSrc];
        if (seedDry) seedDry[i] = seedDry[bestSrc];
        if (seedFlowX) seedFlowX[i] = seedFlowX[bestSrc];
        if (seedFlowY) seedFlowY[i] = seedFlowY[bestSrc];
        if (seedAlong) seedAlong[i] = seedAlong[bestSrc];
        if (seedAcross) seedAcross[i] = seedAcross[bestSrc];
      }
    }
  }
  return d;
}

/**
 * Signed distance transform built on two branch-free boundary-unrolled chamfer() passes
 * (measured ~1.8x faster than a single signed pass with sign branches).
 */
export function signedChamfer(m: Uint8Array, W: number, H: number, offset = 0.5): Float32Array {
  const N = W * H;
  const sd = chamfer(m, W, H, 0);
  const dOut = chamfer(m, W, H, 1);
  if (offset === 0) {
    for (let i = 0; i < N; i++) {
      sd[i] -= dOut[i];
    }
  } else {
    for (let i = 0; i < N; i++) {
      sd[i] = m[i] ? sd[i] - offset : -(dOut[i] - offset);
    }
  }
  return sd;
}

// Replicates Photoshop Selection > Smooth (sampleRadius px) via separable 2-pass blur & threshold
export function smoothBinaryMask(mask: Uint8Array, W: number, H: number, radius: number): Uint8Array {
  const r = Math.round(clamp(radius, 0, 40));
  if (r <= 0) return mask;
  const N = W * H;
  const win = 2 * r + 1;
  const invWin = 1 / win;
  const tmp = new Float32Array(N);
  const res = new Uint8Array(N);
  const wMax = W - 1;
  const hMax = H - 1;
  const r1 = r + 1;
  const xEnd = W - r;
  const yEnd = H - r;

  for (let y = 0; y < H; y++) {
    const row = y * W;
    let sum = 0;
    for (let k = -r; k <= r; k++) {
      sum += mask[row + (k < 0 ? 0 : k > wMax ? wMax : k)];
    }
    tmp[row] = sum * invWin;
    if (xEnd > r1) {
      for (let x = 1; x < r1; x++) {
        const addX = x + r;
        sum += mask[row + (addX > wMax ? wMax : addX)] - mask[row];
        tmp[row + x] = sum * invWin;
      }
      for (let x = r1; x < xEnd; x++) {
        sum += mask[row + x + r] - mask[row + x - r1];
        tmp[row + x] = sum * invWin;
      }
      for (let x = xEnd; x < W; x++) {
        const subX = x - r1;
        sum += mask[row + wMax] - mask[row + (subX < 0 ? 0 : subX)];
        tmp[row + x] = sum * invWin;
      }
    } else {
      for (let x = 1; x < W; x++) {
        const addX = x + r;
        const subX = x - r1;
        sum += mask[row + (addX > wMax ? wMax : addX)] - mask[row + (subX < 0 ? 0 : subX)];
        tmp[row + x] = sum * invWin;
      }
    }
  }

  for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) {
      const cy = k < 0 ? 0 : k > hMax ? hMax : k;
      sum += tmp[cy * W + x];
    }
    res[x] = sum * invWin >= 0.5 ? 1 : 0;
    if (yEnd > r1) {
      const topVal = tmp[x];
      const botVal = tmp[hMax * W + x];
      for (let y = 1; y < r1; y++) {
        const addY = y + r;
        sum += tmp[(addY > hMax ? hMax : addY) * W + x] - topVal;
        res[y * W + x] = sum * invWin >= 0.5 ? 1 : 0;
      }
      for (let y = r1; y < yEnd; y++) {
        sum += tmp[(y + r) * W + x] - tmp[(y - r1) * W + x];
        res[y * W + x] = sum * invWin >= 0.5 ? 1 : 0;
      }
      for (let y = yEnd; y < H; y++) {
        const subY = y - r1;
        sum += botVal - tmp[(subY < 0 ? 0 : subY) * W + x];
        res[y * W + x] = sum * invWin >= 0.5 ? 1 : 0;
      }
    } else {
      for (let y = 1; y < H; y++) {
        const addY = y + r;
        const subY = y - r1;
        sum +=
          tmp[(addY > hMax ? hMax : addY) * W + x] -
          tmp[(subY < 0 ? 0 : subY) * W + x];
        res[y * W + x] = sum * invWin >= 0.5 ? 1 : 0;
      }
    }
  }

  return res;
}

// Long axis of the shape (radians), or null if roughly round
export function principalAngle(mask: Uint8Array, W: number, H: number, minRatio = 1.3): number | null {
  let n = 0,
    sx = 0,
    sy = 0,
    sxx = 0,
    syy = 0,
    sxy = 0;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      if (mask[row + x]) {
        n++;
        sx += x;
        sy += y;
        sxx += x * x;
        syy += y * y;
        sxy += x * y;
      }
    }
  }
  if (!n) return null;
  const mx = sx / n,
    my = sy / n;
  const cxx = sxx / n - mx * mx,
    cyy = syy / n - my * my,
    cxy = sxy / n - mx * my;
  const tr = cxx + cyy,
    det = cxx * cyy - cxy * cxy;
  const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l1 = tr / 2 + disc,
    l2 = tr / 2 - disc;
  return l1 / (l2 + 1e-6) > minRatio ? 0.5 * Math.atan2(2 * cxy, cxx - cyy) : null;
}

export interface PaintParams {
  mask: Uint8Array;
  alphaMask?: Float32Array | null;
  edgeFadeAlpha?: Float32Array | null;
  edgeFadeMix?: Float32Array | null;
  noiseGradMask?: Float32Array | null;
  opMask?: Float32Array | null;
  dryMask?: Float32Array | null;
  flowX?: Float32Array | null;
  flowY?: Float32Array | null;
  alongProg?: Float32Array | null;
  strokeLen?: number;
  W: number;
  H: number;
  ox: number;
  oy: number;
  fg: [number, number, number];
  bandW: number;
  bristleW: number;
  edge: number;
  dry: number;
  cv: number;
  wc?: number;
  blur?: number;
  edgeBlurNoise?: number;
  wobble?: number;
  spacing?: number;
  curve?: number;
  opacity?: number;
  phi: number;
  seed: number;
  oilWet?: boolean;
  wetLightAngle?: number;
  wetLightIntensity?: number;
  bristleVar?: number;
  strokeVar?: number;
  proMode?: boolean;
  accumulateReal?: boolean;
  pureNoise?: boolean;
  pureNoisePreset?: 'stipple' | 'charcoal' | 'spray' | 'diagonal' | 'spatter';
  pureNoiseSize?: number;
  pureNoiseSpread?: number;
  pureNoiseDensity?: number;
  pureNoiseInward?: boolean;
  noiseScale?: number;
  hatchingCharcoal?: boolean;
  hatchDensity?: number;
  hatchWeight?: number;
  hatchExtend?: number;
  hatchCross?: number;
  hatchCurve?: number;
  hatchSpacing?: number;
  edgeJitter?: number;
  edgeJitterSpacing?: number;
  dirtyColors?: number[] | null;
  dryScale?: number;
  canvasTextureScale?: number;
  canvasTextureEnabled?: boolean;
  wetPaper?: boolean;
  organicDryEdge?: boolean;
}

interface BrushEdgeJitterCtx {
  active: boolean;
  jitN: number;
  spN: number;
  reach: number;
  outerPad: number;
  invClusterV: number;
  invMidV: number;
  invFineV: number;
  invChunkU: number;
  invMidU: number;
  invFineU: number;
  seed: number;
}

let _jitShift = 0;
let _jitHole = 1;

function createBrushEdgeJitter(
  edgeJitter: number,
  edgeJitterSpacing: number,
  bandW: number,
  resScale: number,
  seed: number
): BrushEdgeJitterCtx {
  const jitN = clamp(edgeJitter, 0, 1);
  if (jitN <= 0.004) {
    return {
      active: false,
      jitN: 0,
      spN: 0,
      reach: 0,
      outerPad: 0,
      invClusterV: 1,
      invMidV: 1,
      invFineV: 1,
      invChunkU: 1,
      invMidU: 1,
      invFineU: 1,
      seed,
    };
  }
  const spN = clamp(edgeJitterSpacing, 0, 1);
  const baseSpan = clamp(Math.max(bandW * 0.42, 16), 14, 38);
  const reach = (4 + jitN * baseSpan) * resScale;
  const clusterPitch = (3.4 + spN * 15.5) * resScale;
  const midPitch = (1.5 + spN * 4.8) * resScale;
  const finePitch = (0.9 + spN * 1.75) * resScale;
  const chunkLenU = (10 + spN * 26 + jitN * 14) * resScale;
  const streakLenMidU = (24 + reach * 1.15) * (0.75 + spN * 0.55);
  const streakLenFineU = (36 + reach * 1.65) * (0.8 + spN * 0.45);
  return {
    active: true,
    jitN,
    spN,
    reach,
    outerPad: reach * 1.38 + 4,
    invClusterV: 1 / Math.max(2, clusterPitch),
    invMidV: 1 / Math.max(1.1, midPitch),
    invFineV: 1 / Math.max(0.75, finePitch),
    invChunkU: 1 / Math.max(6, chunkLenU),
    invMidU: 1 / Math.max(12, streakLenMidU),
    invFineU: 1 / Math.max(16, streakLenFineU),
    seed,
  };
}

function computeBrushEdgeJitter(
  ctx: BrushEdgeJitterCtx,
  gx: number,
  gy: number,
  s: number,
  ux: number,
  uy: number,
  endAlign: number,
  tooth: number
): void {
  const localReach = ctx.reach * (0.64 + 0.68 * endAlign);
  if (s > localReach * 1.25 || s < -localReach * 1.35) {
    _jitShift = 0;
    _jitHole = 1;
    return;
  }
  const u = gx * ux + gy * uy;
  const v = -gx * uy + gy * ux;

  // 1. Stepped angular brush blocks (flat bristle clumps stepping out & notching in)
  const vClusterCoord = v * ctx.invClusterV;
  const cRow = Math.floor(
    vClusterCoord + (vnoise(u * ctx.invMidU * 1.4, vClusterCoord * 0.45, ctx.seed + 1409) - 0.5) * 0.32
  );
  const uChunk = Math.floor(u * ctx.invChunkU + hash(cRow, 11, ctx.seed + 1417) * 0.72);
  const cStep = hash(cRow, uChunk, ctx.seed + 1423);
  const cTaper = vnoise(u * ctx.invMidU, cRow * 0.91, ctx.seed + 1429);
  const clusterVal = cStep * 0.62 + cTaper * 0.38;

  // 2. Medium ragged bristle tufts along stroke direction
  const mCoord = v * ctx.invMidV + (cTaper - 0.5) * 0.45;
  const mStep = hash(Math.floor(mCoord), (u * ctx.invChunkU * 1.5) | 0, ctx.seed + 1433);
  const mStreak = vnoise(mCoord, u * ctx.invMidU, ctx.seed + 1447);
  const midVal = mStreak * 0.68 + mStep * 0.32;

  // 3. Sharp fine split bristle hairlines shooting outward & carving dry tracks inward
  const fStreak = vnoise(v * ctx.invFineV + (mStreak - 0.5) * 0.55, u * ctx.invFineU, ctx.seed + 1453);
  const fRidge = 1 - Math.abs(fStreak * 2 - 1);
  const fSharp = fRidge * fRidge;

  const tuftWave =
    (clusterVal - 0.48) * 1.02 +
    (midVal - 0.48) * 0.84 +
    (fSharp - 0.34) * (0.52 + 0.58 * endAlign) +
    (tooth - 0.5) * 0.30;
  _jitShift = tuftWave * localReach;

  // 4. Dry negative-space bristle scratch cutouts inside the outer boundary margin
  const bandReach = localReach * 1.04;
  if (s >= bandReach) {
    _jitHole = 1;
  } else {
    const bandFade = clamp(1 - s / Math.max(2, bandReach), 0, 1);
    const scratchSig = midVal * 0.44 + fSharp * 0.38 + tooth * 0.18;
    const cutLo = clamp(bandFade * (0.46 + 0.24 * ctx.jitN) - 0.16, 0, 0.78);
    const cutRaw = sstep(cutLo, cutLo + 0.15, scratchSig);
    const holeBlend = clamp(bandFade * 1.45, 0, 1);
    _jitHole = 1 - holeBlend * (1 - cutRaw);
  }
}

export function computeUnifiedWetLight(wetLightAngleDeg = 0): {
  lx: number;
  ly: number;
  lz: number;
  hx: number;
  hy: number;
  hz: number;
} {
  const rad = ((Number.isFinite(wetLightAngleDeg) ? wetLightAngleDeg : 0) * Math.PI) / 180;
  const horiz = 0.72;
  const lx = Math.sin(rad) * horiz;
  const ly = -Math.cos(rad) * horiz;
  const lz = Math.sqrt(Math.max(0.05, 1 - horiz * horiz));
  const hx0 = lx;
  const hy0 = ly;
  const hz0 = lz + 1;
  const invH = 1 / Math.hypot(hx0, hy0, hz0);
  return {
    lx,
    ly,
    lz,
    hx: hx0 * invH,
    hy: hy0 * invH,
    hz: hz0 * invH,
  };
}

export function paint(p: PaintParams): Uint8Array {
  const {
    mask,
    alphaMask = null,
    edgeFadeAlpha = null,
    edgeFadeMix = null,
    opMask = null,
    dryMask = null,
    flowX = null,
    flowY = null,
    alongProg = null,
    strokeLen,
    W,
    H,
    ox,
    oy,
    fg,
    bandW,
    bristleW,
    edge,
    dry,
    cv,
    wc = 0,
    blur = 0,
    edgeBlurNoise = 0,
    wobble = 0,
    spacing = 1,
    curve = 0.25,
    opacity = 1,
    phi,
    seed,
    oilWet = false,
    wetLightAngle = 0,
    wetLightIntensity = 1,
    bristleVar = 0.38,
    strokeVar = 0.25,
    proMode = false,
    accumulateReal = false,
    pureNoise = false,
    hatchingCharcoal = false,
    noiseScale = 1,
    edgeJitter = 0,
    edgeJitterSpacing = 45,
    dirtyColors = null,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
    organicDryEdge = false,
  } = p;

  if (pureNoise) {
    return pureNoisePaint(p);
  }
  if (hatchingCharcoal) {
    return hatchingCharcoalPaint(p);
  }
  if (proMode) {
    return proLassoPaint(p);
  }

  const bVar = clamp(bristleVar, 0, 1);
  const sVar = clamp(strokeVar, 0, 1);
  const effectiveLen = Math.max(bandW * 2.0, strokeLen ?? bandW * 4);
  const accumScale = accumulateReal
    ? clamp(0.76 + (effectiveLen / (bandW * 6.5)) * 0.36, 0.78, 1.32)
    : 1;

  const rng = createRng(seed);
  const c0 = Math.cos(phi),
    s0 = Math.sin(phi);
  const sp = clamp(spacing, 0.25, 2.5);
  const crv = clamp(curve, 0, 1);
  const baseDryN = clamp(dry, 0, 1);
  const masterOp = clamp(opacity, 0, 1);

  const N = W * H;
  const seedA = alphaMask ? new Float32Array(alphaMask) : null;
  const seedD = dryMask ? new Float32Array(dryMask) : null;
  let sd: Float32Array;
  if (!seedA && !seedD) {
    sd = signedChamfer(mask, W, H, 0.5);
  } else {
    sd = chamfer(mask, W, H, 0);
    const dOut = chamfer(mask, W, H, 1, seedA, seedD);
    for (let i = 0; i < N; i++) {
      sd[i] = mask[i] ? sd[i] - 0.5 : -(dOut[i] - 0.5);
    }
  }

  const resScale = clamp(Number.isFinite(noiseScale) ? noiseScale : 1, 0.75, 3.0);
  const jitCtx = createBrushEdgeJitter(edgeJitter, edgeJitterSpacing, bandW, resScale, seed);

  const fingerMax = organicDryEdge ? bandW * 0.44 * edge : bandW * 0.58 * edge;
  const sideCrustMax = organicDryEdge
    ? Math.max(8, Math.min(24, bandW * 0.34)) * Math.max(edge, baseDryN * 0.65)
    : 0;
  const wobPad = wobble * 1.25;
  const blurPad = blur * 0.9;
  const nearD = Math.max(fingerMax + 18, sideCrustMax + 16, bandW * 0.62) + wobPad + blurPad + jitCtx.outerPad;
  const outer = Math.max(fingerMax + 6, sideCrustMax + 8, 12) + wobPad + blurPad + jitCtx.outerPad + 8;

  const covBuf = new Float32Array(N);
  const heightBuf = oilWet ? new Float32Array(N) : null;
  const out = new Uint8Array(N * 4);
  if (masterOp <= 0.002) return out;

  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const dryScaleN = clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300);
  const invPaperScale = 100 / texScale;
  const invDryScale = canvasTextureEnabled ? invPaperScale * (100 / dryScaleN) : 100 / dryScaleN;
  // Seamless macro sheets are O(1) byte lookups — skip allocating & filling multi-MB Float32 caches!
  const getDryTooth = (_idx: number, gx: number, gy: number): number =>
    sampleDryToothInv(gx, gy, invDryScale, canvasTextureEnabled);
  const getPaperTooth = (_idx: number, gx: number, gy: number): number =>
    samplePaperToothInv(gx, gy, invPaperScale, canvasTextureEnabled);
  const texProf = getCanvasTextureProfile(canvasTextureEnabled);
  const dirtySlotCount = dirtyColors && dirtyColors.length >= 6 ? Math.floor(dirtyColors.length / 3) : 0;
  const hasDirtyRibbon = dirtySlotCount >= 2;

  const hasBlur = blur > 0.5,
    blurSpan = blur * 0.75,
    blurNoiseN = clamp(edgeBlurNoise, 0, 1);
  const hasWobble = wobble > 0;
  const invBristleW = 1 / bristleW;
  let minAx = W,
    minAy = H,
    maxAx = -1,
    maxAy = -1;

  // Organic edge character strength scales cleanly with edge & dry sliders (zero grunge when both are 0)
  const edgeDryGain = clamp(Math.max(edge, baseDryN * 0.55) * 0.95, 0, 1);
  const hasOrganicEdge = organicDryEdge
    ? edgeDryGain > 0.02 || hasWobble || jitCtx.active || hasBlur
    : edge > 0 || hasWobble || jitCtx.active || hasBlur;

  for (let y = 0; y < H; y++) {
    const Y = oy + y,
      row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x,
        s = sd[i];
      const fAlpha = edgeFadeAlpha ? edgeFadeAlpha[i] : 0;
      const fMix = edgeFadeMix ? edgeFadeMix[i] : 0;
      if (s < -outer && !(fMix > 0.001 && fAlpha > 0.004)) continue;
      let cov = 1;
      if (s < nearD && hasOrganicEdge) {
        const X = ox + x,
          u = X * c0 + Y * s0,
          v = -X * s0 + Y * c0;
        const xm = x > 1 ? x - 2 : 0,
          xp = x < W - 2 ? x + 2 : W - 1;
        const ym = y > 1 ? y - 2 : 0,
          yp = y < H - 2 ? y + 2 : H - 1;
        const nx = sd[row + xp] - sd[row + xm],
          ny = sd[yp * W + x] - sd[ym * W + x];
        const dd = nx * c0 + ny * s0;
        const eRaw = (dd * dd) / (nx * nx + ny * ny + 1e-6);
        const e = sstep(0.18, 0.82, eRaw);

        let side = 0;
        let end = 0;
        let pocketSide = 0;
        let pocketEnd = 0;
        let tuftFine = 0;
        if (organicDryEdge) {
          // Smooth multi-scale anisotropic noise (eliminates blocky b >> 1 / b >> 2 stair-steps)
          const invBw = invBristleW;
          const uWave = vnoise(u * 0.017, v * 0.017, seed + 11) - 0.5;
          pocketSide = sstep(0.30, 0.72, vnoise(u * 0.026, v * 0.055, seed + 47));
          pocketEnd = sstep(0.28, 0.72, vnoise(v * 0.024, u * 0.018, seed + 83));

          const fineTeeth = (vnoise(u * 0.068, v * 0.62, seed + 31) - 0.5) * 0.65
            + (vnoise(u * 0.16, v * 1.45, seed + 37) - 0.5) * 0.35;
          const sideMicro = (vnoise(u * 0.34, v * 0.92, seed + 41) - 0.5);
          side = (uWave * 6.5 + fineTeeth * (4.8 + pocketSide * 8.5) + sideMicro * (2.6 + pocketSide * 3.8)) * edgeDryGain;

          const tuftCoarse = vnoise(v * invBw * 0.28, u * 0.012, seed + 21);
          const tuftMed = vnoise(v * invBw * 0.86, u * 0.022, seed + 22);
          tuftFine = vnoise(v * invBw * 2.15, u * 0.038, seed + 29);
          const endProfile = tuftCoarse * 0.44 + tuftMed * 0.36 + tuftFine * 0.20;
          const endFlare = (vnoise(v * 0.035, u * 0.014, seed + 61) - 0.5) * 8.0 * edgeDryGain;
          end = (endProfile - 0.48) * 1.65 * fingerMax + endFlare + fineTeeth * 3.2 * edge;
        } else {
          // Previous classic blocky Dryness Edge (preserved intact when Organic Dryness Edge is off)
          const b = Math.floor(v * invBristleW);
          const b2 = b >> 1;
          const b3 = b >> 2;
          side = (vnoise(u * 0.028, v * 0.028, seed + 11) - 0.5) * 6 * edge;
          const f1 = hash(b, 0, seed + 21);
          const f2 = hash(b2, 1, seed + 22);
          const f3 = hash(b3, 2, seed + 23);
          const finger = (f1 * 0.45 + f2 * 0.35 + f3 * 0.2) * fingerMax;
          end = finger - fingerMax * 0.42;
        }

        const wob = hasWobble
          ? wobble *
            (0.45 * Math.sin(u * 0.05 + v * 0.02 + seed) +
              0.75 * (vnoise(X * 0.045, Y * 0.045, seed + 17) - 0.5))
          : 0;
        const edgeSpan = seedA ? clamp(s / Math.max(2.5, bandW * 0.25), 0.18, 1) : 1;
        const needOrganicLace = organicDryEdge && !hasBlur && edgeDryGain > 0.06;
        let jitShift = 0;
        let jitHole = 1;
        const toothVal = (jitCtx.active || needOrganicLace) ? getDryTooth(i, X, Y) : 0.5;
        const effToothEdge = 0.5 + (toothVal - 0.5) * texProf.dryCatchGain;
        if (jitCtx.active) {
          computeBrushEdgeJitter(jitCtx, X, Y, s, c0, s0, Math.sqrt(eRaw), toothVal);
          jitShift = _jitShift;
          jitHole = _jitHole;
        }

        let sEdge = s + (wob + side * (1 - e) + end * e + jitShift) * edgeSpan;
        if (hasBlur && blurNoiseN > 0.005) {
          const bShift =
            (vnoise(X * 0.09, Y * 0.09, seed + 701) - 0.5) * blurSpan * 0.46 * blurNoiseN +
            (hash(X, Y, seed + 709) - 0.5) * Math.min(blurSpan * 0.35, 16) * blurNoiseN;
          sEdge += bShift;
        }
        cov = hasBlur ? sstep(-blurSpan, blurSpan, sEdge) : clamp(0.5 + sEdge, 0, 1);

        // Organic lacy canvas-tooth edge breakup (matches image_11e72118.png!):
        //  1) Side rim: crisp white canvas pinholes & horizontal paint-drag wisps in uneven pockets
        //  2) End heel rim: iconic thin jagged paint frame separated from solid body by a lacy skipped-canvas moat
        if (organicDryEdge && !hasBlur && edgeDryGain > 0.06 && sEdge > -sideCrustMax && sEdge < Math.max(20, sideCrustMax * 1.25)) {
          const dryBiasEdge = clamp(0.32 + baseDryN * 0.56 + edge * 0.24, 0.26, 1.0);
          const weaveH = vnoise(u * 0.11, v * 0.92, seed + 53);
          const weaveV = vnoise(u * 0.58, v * 0.30, seed + 59);
          const crispWeave = effToothEdge * 0.44 + weaveH * 0.40 + weaveV * 0.16;

          // Side lacy crust & dragged outer wisps (1 - e)
          if (e < 0.72) {
            const sideW = 1 - e;
            // Dramatic contrast between tight crisp stretches and lacy flared crust pockets (like top/bottom of ref!)
            const crustPocket = sstep(0.28, 0.76, pocketSide);
            const crustDepth = (2.4 + crustPocket * (7.5 + sideCrustMax * 0.62)) * dryBiasEdge;
            if (sEdge > -crustDepth && sEdge < crustDepth * 0.78) {
              const rimT = clamp((crustDepth * 0.60 - sEdge) / Math.max(2.0, crustDepth * 1.18), 0, 1);
              const cutThresh = clamp(rimT * (0.82 + 0.18 * dryBiasEdge) - 0.14, 0, 0.90);
              const lace = sstep(cutThresh, cutThresh + 0.11, crispWeave);
              if (sEdge >= -0.3) {
                cov *= 1 - sideW * (1 - lace) * sstep(-0.2, crustDepth * 0.44, crustDepth * 0.60 - sEdge);
              } else {
                // Detached lacy outer paint specks & crisp horizontal rim streaks catching on canvas peaks!
                const wispBand = sstep(-crustDepth, -0.7, sEdge);
                const wisp = sstep(0.55 - crustPocket * 0.16, 0.66 - crustPocket * 0.12, weaveH * 0.60 + effToothEdge * 0.40);
                const wispCov = wisp * wispBand * sideW * (0.88 + 0.12 * dryBiasEdge);
                if (wispCov > cov) cov = wispCov;
              }
            }
          }

          // Perpendicular end heel rim + crisp lacy skipped-canvas moat (left & right frames of ref!)
          if (e > 0.26 && edge > 0.12) {
            const mPocket = sstep(0.18, 0.66, pocketEnd);
            const moatDepth = (4.5 + mPocket * (7.5 + Math.min(16, bandW * 0.24))) * edgeDryGain;
            const rimThick = 1.4 + mPocket * 2.6;
            // Lacy white vertical moat strictly between [rimThick .. rimThick + moatDepth] inside outer edge
            if (sEdge > rimThick * 0.5 && sEdge < rimThick + moatDepth + 2.5 && mPocket > 0.08) {
              const mCenter = rimThick + moatDepth * 0.48;
              const mHalf = Math.max(2.2, moatDepth * 0.56);
              const mDist = Math.abs(sEdge - mCenter) / mHalf;
              if (mDist < 1.0) {
                const mShape = Math.pow(1 - mDist * mDist, 0.72) * e * mPocket;
                // Break moat with jagged crisp horizontal bristle scratches bridging solid body -> outer rail!
                const bridge = sstep(0.46, 0.58, weaveH * 0.64 + effToothEdge * 0.36);
                const moatCut = mShape * (1 - bridge) * clamp(0.72 + edgeDryGain * 0.28, 0, 0.99);
                cov *= 1 - moatCut;
              }
            }
            // Delicate perpendicular needle wisps jutting just past the outer paint rail
            if (sEdge <= 0.2 && sEdge > -Math.max(5, fingerMax * 0.65)) {
              const tipReach = (2.0 + mPocket * 8.5) * edgeDryGain * (0.35 + tuftFine * 0.65);
              const outDist = -sEdge;
              if (outDist < tipReach) {
                const needle = sstep(0.50, 0.62, tuftFine * 0.62 + effToothEdge * 0.38);
                const nCov = needle * (1 - outDist / Math.max(1.5, tipReach)) * e * 0.98;
                if (nCov > cov) cov = nCov;
              }
            }
          }
        }

        if (jitHole < 0.999) cov *= jitHole;
        if (hasBlur && blurNoiseN > 0.005 && cov > 0.005 && cov < 0.995) {
          const grain =
            (hash(X, Y, seed + 719) - 0.5) * 0.68 +
            (vnoise(X * 0.24, Y * 0.24, seed + 727) - 0.5) * 0.52;
          cov = clamp(cov + grain * blurNoiseN * 3.6 * cov * (1 - cov), 0, 1);
        }
      }
      if (seedA) cov *= seedA[i];
      if (fMix > 0.001) {
        cov = clamp(cov * (1 - fMix) + fAlpha * fMix, 0, 1);
      }
      if (cov > 0.002) {
        covBuf[i] = cov;
        if (x < minAx) minAx = x;
        if (x > maxAx) maxAx = x;
        if (y < minAy) minAy = y;
        if (y > maxAy) maxAy = y;
      }
    }
  }

  if (maxAx < minAx) return out;

  const [rawH0, rawS0, rawL0] = rgb2hsl(fg[0], fg[1], fg[2]);
  const batchHueDamp = clamp(rawS0 * 3.5 + 0.22, 0.22, 1);
  const H0 =
    rawH0 + (hash(seed, 101, 211) - 0.5) * 2 * sVar * 20 * batchHueDamp;
  const S0 = clamp(rawS0 + (hash(seed, 107, 223) - 0.5) * sVar * 0.16, 0, 1);
  const L0 = clamp(rawL0 + (hash(seed, 113, 239) - 0.5) * sVar * 0.11, 0.02, 0.98);
  const strokeJitterScale = 0.65 + 0.85 * sVar;
  const bristleSpreadScale = clamp(0.32 + 1.45 * bVar, 0.15, 1.55);

  const pickStrokeColors = (accentBoost: number) => {
    const t = rng() + rng() - 1;
    const hh = rng() * 2 - 1;
    const ss = rng() * 2 - 1;
    const hueSpan = (24 + 18 * accentBoost) * cv * strokeJitterScale;
    const strokeL = clamp(
      L0 + cv * strokeJitterScale * (0.14 + 0.06 * accentBoost) * t,
      0.02,
      0.98
    );
    let [r, g, b] = hsl2rgb(
      H0 + hueSpan * hh * batchHueDamp,
      clamp(S0 + cv * strokeJitterScale * 0.16 * ss, 0, 1),
      strokeL
    );

    const bHueSpan = (20 + 26 * bVar) * clamp(0.35 + cv * 0.65 + bVar * 0.45, 0.25, 1.4) * batchHueDamp;
    let [r2, g2, b2] = hsl2rgb(
      H0 + bHueSpan * (rng() * 2 - 1),
      clamp(S0 + (cv * 0.14 + bVar * 0.22) * (rng() * 2 - 1), 0, 1),
      clamp(strokeL + (cv * 0.1 + bVar * 0.14) * (rng() * 2 - 1), 0.02, 0.98)
    );

    const gapSign = rng() > 0.5 ? 1 : -1;
    const gapL = clamp(L0 + (rng() - 0.55) * 0.25, 0.02, 0.98);
    let [gr, gg, gb] = hsl2rgb(
      H0 + gapSign * (18 + 16 * rng()) * (0.4 + cv),
      clamp(S0 * 0.95, 0, 1),
      gapL
    );

    if (wc > 0) {
      const tempRand = rng() * 2 - 1;
      const strokeGreyHue = tempRand >= 0 ? 32 : 212;
      const [tr, tg, tb] = hsl2rgb(strokeGreyHue, 0.2, strokeL);
      const leanAmt = wc * Math.abs(tempRand) * 0.72;
      r += (tr - r) * leanAmt;
      g += (tg - g) * leanAmt;
      b += (tb - b) * leanAmt;
      r2 += (tr - r2) * leanAmt * 0.75;
      g2 += (tg - g2) * leanAmt * 0.75;
      b2 += (tb - b2) * leanAmt * 0.75;

      const gapGreyHue = tempRand >= 0 ? 212 : 32;
      const [ogr, ogg, ogb] = hsl2rgb(gapGreyHue, 0.22, gapL);
      const gapLean = wc * (0.35 + 0.45 * rng());
      gr += (ogr - gr) * gapLean;
      gg += (ogg - gg) * gapLean;
      gb += (ogb - gb) * gapLean;
    }
    return { r, g, b, r2, g2, b2, gr, gg, gb };
  };

  // Organic mode holds a richer solid interior up to pxDry ~0.58; classic mode preserves the previous threshold curve
  const washDryCap = organicDryEdge ? 0.90 : 0.64;
  if (seedD || baseDryN < washDryCap || hasDirtyRibbon) {
    const baseCol = pickStrokeColors(0);
    const spPenalty = Math.max(0, sp - 1) * 0.12;
    for (let y = minAy; y <= maxAy; y++) {
      const row = y * W;
      const gy = oy + y;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        if (covBuf[i] <= 0) continue;
        const gx = ox + x;
        const tooth = getDryTooth(i, gx, gy);
        const effTooth = 0.5 + (tooth - 0.5) * texProf.dryCatchGain;
        const accumFade =
          accumulateReal && alongProg
            ? sstep(0.24, 0.96, clamp(alongProg[i] * accumScale, 0, 1))
            : 0;
        const pxDry = clamp((seedD ? seedD[i] : baseDryN) + accumFade * 0.48, 0, 1);
        if (!hasDirtyRibbon && pxDry >= washDryCap) continue;
        const baseWet = organicDryEdge
          ? hasDirtyRibbon
            ? (pxDry <= 0.62 ? 1 : sstep(0.92, 0.62, pxDry))
            : (pxDry <= 0.56 ? 1 : sstep(0.90, 0.56, pxDry))
          : hasDirtyRibbon
          ? sstep(0.92, 0.22, pxDry)
          : sstep(0.64, 0.08, pxDry);
        if (baseWet <= 0.01) continue;
        const dryGateStart = organicDryEdge
          ? (hasDirtyRibbon ? 0.58 : 0.56)
          : (hasDirtyRibbon ? 0.34 : 0.16);
        const washLo = pxDry > dryGateStart
          ? sstep(dryGateStart, 0.96, pxDry) * (organicDryEdge ? (canvasTextureEnabled ? 0.52 : 0.46) : (canvasTextureEnabled ? 0.58 : 0.52))
          : 0;
        const washRampW = organicDryEdge ? (canvasTextureEnabled ? 0.18 : 0.24) : (canvasTextureEnabled ? 0.24 : 0.30);
        const washGate = washLo > 0 ? sstep(washLo, washLo + washRampW, effTooth) : 1;
        if (washGate <= 0.01) continue;
        const baseAlpha = hasDirtyRibbon
          ? clamp(baseWet * (1 - accumFade * 0.48), 0.08, 1)
          : clamp((1.0 - spPenalty * 0.4) * baseWet * (1 - accumFade * 0.64), 0.04, 1);
        const mix = effTooth * 0.55 * (0.35 + cv);
        const valleyPool = hasDirtyRibbon ? 1 : 1 - (0.5 - tooth) * 0.10 * texProf.washPoolGain * (1 - pxDry * 0.6);
        const o4 = i * 4;
        if (hasDirtyRibbon && dirtyColors) {
          const tWash = clamp(
            0.5 +
              (vnoise(gx * 0.018, gy * 0.018, seed + 513) - 0.5) * 1.15 +
              (tooth - 0.5) * 0.14 * texProf.toothContrast,
            0,
            1
          );
          const mixd = sampleDirtyRibbon(dirtyColors, dirtySlotCount, tWash);
          out[o4] = clamp(mixd[0] * valleyPool, 0, 255);
          out[o4 + 1] = clamp(mixd[1] * valleyPool, 0, 255);
          out[o4 + 2] = clamp(mixd[2] * valleyPool, 0, 255);
        } else {
          out[o4] = clamp((baseCol.gr + (baseCol.r - baseCol.gr) * mix) * valleyPool, 0, 255);
          out[o4 + 1] = clamp((baseCol.gg + (baseCol.g - baseCol.gg) * mix) * valleyPool, 0, 255);
          out[o4 + 2] = clamp((baseCol.gb + (baseCol.b - baseCol.gb) * mix) * valleyPool, 0, 255);
        }
        out[o4 + 3] = clamp(baseAlpha * washGate * (hasDirtyRibbon ? 1 : 0.86 + 0.14 * effTooth), 0, 1) * 255;
        if (heightBuf) {
          heightBuf[i] = 0.14 + tooth * 0.16 * texProf.reliefScale;
        }
      }
    }
  }

  const PROF_N = 64;
  const bristleProf = new Float32Array(PROF_N);
  const tipStartProf = new Float32Array(PROF_N);
  const tipEndProf = new Float32Array(PROF_N);
  const profR = new Float32Array(PROF_N);
  const profG = new Float32Array(PROF_N);
  const profB = new Float32Array(PROF_N);
  const hasWc = wc > 0;

  const stampStroke = (
    cx: number,
    cy: number,
    halfL: number,
    halfW: number,
    angle: number,
    bend: number,
    sOp: number,
    dryBias: number,
    accentBoost: number,
    localDry: number
  ) => {
    const cs = Math.cos(angle),
      sn = Math.sin(angle);
    const col = pickStrokeColors(accentBoost);
    const flipDir = rng() > 0.5 ? 1 : -1;
    const dirtyFlip = rng() > 0.5 ? 1 : -1;
    const dirtyBias = (rng() - 0.5) * 0.34;

    const wetFuse = localDry < 0.35 ? sstep(0.35, 0.0, localDry) : 0;
    const splitGate = localDry > 0.12 ? sstep(0.12, 0.85, localDry) : 0;
    const toothGain = (0.08 + 0.28 * localDry) * texProf.toothContrast;
    const hasDry = localDry > 0.02 || Boolean(seedD);

    let bundle = organicDryEdge ? 0.55 + 0.45 * rng() : 1;
    const edgeFactor = 0.32 + 0.68 * edge;
    for (let k = 0; k < PROF_N; k++) {
      const uNorm = k / (PROF_N - 1);
      const edgeDist = Math.min(uNorm, 1 - uNorm) * 2;
      const edgeSoft = sstep(0, 0.14, edgeDist);
      if (organicDryEdge) {
        // Correlated random walk creates silky organic bristle ridges without square-wave steps
        const targetB =
          splitGate > 0 && rng() < splitGate * 0.42
            ? rng() * 0.28
            : 0.36 + 0.64 * rng();
        bundle += (targetB - bundle) * (0.36 + 0.28 * splitGate);
      } else if (k % 3 === 0) {
        // Classic 3-pixel clustered bristle bundle steps
        bundle =
          splitGate > 0 && rng() < splitGate * 0.48
            ? rng() * 0.16
            : 0.35 + 0.65 * rng();
      }
      const hair = 0.48 + 0.52 * rng();
      const ridge = edgeDist < 0.14 ? 1.08 : 1.0;
      let rawBristle = bundle * hair;
      if (wetFuse > 0) {
        rawBristle = rawBristle + (1 - rawBristle) * wetFuse * 0.72;
      }
      let normB = clamp(
        (1 - edgeFactor * 0.42 + rawBristle * edgeFactor * 0.82) * edgeSoft * ridge,
        0,
        1
      );
      if (splitGate > 0) {
        const drySharp = Math.pow(normB, 1 + 0.48 * splitGate);
        normB = normB + (drySharp - normB) * splitGate;
      }
      if (hasDirtyRibbon) {
        normB = edgeSoft * clamp(normB + (1 - normB) * (0.82 - 0.45 * splitGate), 0, 1);
      }
      bristleProf[k] = normB;

      tipStartProf[k] =
        0.01 + (0.04 + 0.14 * edge) * (0.45 * bundle + 0.55 * rng()) + 0.08 * splitGate * rng();
      tipEndProf[k] =
        0.96 - (0.07 + 0.28 * edge) * (0.45 * (1 - bundle) + 0.55 * rng()) - 0.10 * splitGate * rng();

      if (hasDirtyRibbon && dirtyColors) {
        const ribbonPos = clamp(
          (dirtyFlip > 0 ? uNorm : 1 - uNorm) * 0.88 +
            0.06 +
            dirtyBias +
            (rng() - 0.5) * (0.20 + 0.16 * bVar),
          0,
          1
        );
        const mixd = sampleDirtyRibbon(dirtyColors, dirtySlotCount, ribbonPos);
        const td = hasWc ? (rng() * 2 - 1) * wc * 8 * (0.5 + 0.7 * bVar) : 0;
        profR[k] = clamp(mixd[0] + td, 0, 255);
        profG[k] = clamp(mixd[1] + td * 0.15, 0, 255);
        profB[k] = clamp(mixd[2] - td, 0, 255);
      } else {
        const pmix = clamp(
          (0.45 + (rng() - 0.5) * 0.88 + (edgeDist < 0.14 ? 0.18 : 0)) * bristleSpreadScale,
          0,
          1
        );
        const td = hasWc ? (rng() * 2 - 1) * wc * 14 * (0.5 + 0.7 * bVar) : 0;
        profR[k] = clamp(col.r + (col.r2 - col.r) * pmix + td, 0, 255);
        profG[k] = clamp(col.g + (col.g2 - col.g) * pmix + td * 0.15, 0, 255);
        profB[k] = clamp(col.b + (col.b2 - col.b) * pmix - td, 0, 255);
      }
    }

    const rHalfX = Math.abs(halfL * cs) + Math.abs(halfW * sn) + Math.abs(bend) + 2;
    const rHalfY = Math.abs(halfL * sn) + Math.abs(halfW * cs) + Math.abs(bend) + 2;
    const x0 = Math.max(minAx, Math.floor(cx - rHalfX));
    const x1 = Math.min(maxAx, Math.ceil(cx + rHalfX));
    const y0 = Math.max(minAy, Math.floor(cy - rHalfY));
    const y1 = Math.min(maxAy, Math.ceil(cy + rHalfY));
    if (x0 > x1 || y0 > y1) return;

    const invHalfL = 1 / halfL,
      invHalfW = 1 / (2 * halfW);
    const hasBend = bend !== 0;
    const vPad = halfW + Math.abs(bend) + 1;

    const staticDEff = clamp((localDry - 0.16) / 0.84, 0, 1);
    const staticThresh = Math.pow(staticDEff, 0.92) * dryBias;
    const staticRampLo = clamp(staticThresh * 0.96 - 0.16, -0.22, 0.92);
    const staticRampHi = staticRampLo + clamp(0.30 - 0.18 * localDry, 0.08, 0.30);

    let lastEffDry = -1;
    let cachedRLo = staticRampLo;
    let cachedRHi = staticRampHi;

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      let tLo = 0,
        tHi = x1 - x0;
      const uC = dy * sn,
        vC = dy * cs;

      if (Math.abs(cs) > 1e-5) {
        const t1 = (-halfL - uC) / cs,
          t2 = (halfL - uC) / cs;
        tLo = Math.max(tLo, Math.min(t1, t2) - x0 + cx);
        tHi = Math.min(tHi, Math.max(t1, t2) - x0 + cx);
      } else if (Math.abs(uC) >= halfL) {
        continue;
      }

      if (Math.abs(sn) > 1e-5) {
        const s1 = (vC - vPad) / sn,
          s2 = (vC + vPad) / sn;
        tLo = Math.max(tLo, Math.min(s1, s2) - x0 + cx);
        tHi = Math.min(tHi, Math.max(s1, s2) - x0 + cx);
      } else if (Math.abs(vC) >= vPad) {
        continue;
      }

      const xs = x0 + Math.max(0, Math.floor(tLo));
      const xe = x0 + Math.min(x1 - x0, Math.ceil(tHi));
      if (xs > xe) continue;

      const dxS = xs - cx;
      let u = dxS * cs + uC;
      let v = -dxS * sn + vC;
      const row = y * W;
      const gy = oy + y;

      for (let x = xs; x <= xe; x++, u += cs, v -= sn) {
        const i = row + x;
        if (covBuf[i] <= 0) continue;

        const uNorm = u * invHalfL;
        if (uNorm <= -1 || uNorm >= 1) continue;

        const vCurve = hasBend ? v + bend * (uNorm * uNorm - 0.35) : v;
        const vNorm = vCurve * invHalfW + 0.5;
        if (vNorm <= 0 || vNorm >= 1) continue;

        const pk = (vNorm * (PROF_N - 1)) | 0;
        const brist = bristleProf[pk];
        if (brist <= 0.04) continue;

        const uProg = flipDir > 0 ? (uNorm + 1) * 0.5 : (1 - uNorm) * 0.5;
        const tStart = tipStartProf[pk],
          tEnd = tipEndProf[pk];
        if (uProg <= tStart - 0.05 || uProg >= tEnd + 0.14) continue;

        let endMask = 1;
        if (uProg < tStart) endMask = (uProg - (tStart - 0.05)) / 0.05;
        else if (uProg > tEnd) endMask = (tEnd + 0.14 - uProg) / 0.14;

        const tooth = getDryTooth(i, ox + x, gy);
        const effTooth = 0.5 + (tooth - 0.5) * texProf.dryCatchGain;
        let sa = brist * endMask;

        const accumFade =
          accumulateReal && alongProg
            ? sstep(0.24, 0.96, clamp(alongProg[i] * accumScale, 0, 1))
            : 0;

        if (hasDry || accumFade > 0.01) {
          let effDry = clamp(localDry + accumFade * 0.56, 0, 1);
          let rLo = staticRampLo;
          let rHi = staticRampHi;
          if (seedD || accumFade > 0.01) {
            effDry = clamp((seedD ? seedD[i] : localDry) + accumFade * 0.56, 0, 1);
            if (effDry !== lastEffDry) {
              lastEffDry = effDry;
              const dEff = clamp((effDry - 0.16) / 0.84, 0, 1);
              const thr = DRY_POW_LUT[(dEff * DRY_POW_LUT_N + 0.5) | 0] * dryBias;
              cachedRLo = clamp(thr * 0.96 - 0.16, -0.22, 0.92);
              cachedRHi = cachedRLo + clamp(0.30 - 0.18 * effDry, 0.08, 0.30);
            }
            rLo = cachedRLo;
            rHi = cachedRHi;
          }
          if (organicDryEdge) {
            if (effDry > 0.58) {
              const toothW = canvasTextureEnabled ? 0.72 : 0.66;
              const toothVal = effTooth * toothW + brist * (1 - toothW) - 0.12 * uProg * (effDry - 0.4);
              const rLoInt = clamp((effDry - 0.58) * 1.15 * dryBias, 0, 0.62);
              const crispHi = rLoInt + 0.12;
              const toothMask = sstep(rLoInt, crispHi, toothVal);
              if (toothMask <= 0.01) continue;
              sa *= toothMask;
            }
          } else if (effDry > 0.18) {
            const toothW = canvasTextureEnabled ? 0.68 : 0.58;
            const toothVal = effTooth * toothW + brist * (1 - toothW) - 0.14 * uProg * effDry;
            const toothMask = sstep(rLo, rHi, toothVal);
            if (toothMask <= 0.01) continue;
            sa *= toothMask;
          }
        }

        if (accumFade > 0.01) {
          // Real brush paint drawdown: full opaque coverage at stroke start, progressively thinning to paper-tooth glaze
          const toothScumble = 0.22 + 0.24 * effTooth + 0.10 * brist;
          const loadAlpha = 1 - accumFade * (1 - toothScumble);
          sa *= loadAlpha;
        }

        sa *= sOp;
        if (sa <= 0.02) continue;

        const paleLift = accumFade > 0.01 ? accumFade * (0.06 + 0.08 * effTooth) : 0;
        const tShade = 1 + (tooth - 0.5) * (toothGain + accumFade * 0.14 * texProf.toothContrast);
        const sr = clamp(profR[pk] * tShade + (248 - profR[pk]) * paleLift, 0, 255);
        const sg = clamp(profG[pk] * tShade + (246 - profG[pk]) * paleLift, 0, 255);
        const sb = clamp(profB[pk] * tShade + (242 - profB[pk]) * paleLift, 0, 255);

        const o4 = i * 4;
        const da = out[o4 + 3] / 255;
        if (da >= 0.99 || sa >= 0.98) {
          out[o4] += (sr - out[o4]) * sa;
          out[o4 + 1] += (sg - out[o4 + 1]) * sa;
          out[o4 + 2] += (sb - out[o4 + 2]) * sa;
          if (da < 1) out[o4 + 3] = (sa + da * (1 - sa)) * 255;
        } else {
          const outA = sa + da * (1 - sa);
          const invOut = 1 / outA;
          const dRem = da * (1 - sa);
          out[o4] = (sr * sa + out[o4] * dRem) * invOut;
          out[o4 + 1] = (sg * sa + out[o4 + 1] * dRem) * invOut;
          out[o4 + 2] = (sb * sa + out[o4 + 2] * dRem) * invOut;
          out[o4 + 3] = outA * 255;
        }

        if (heightBuf) {
          const vIdx = vNorm * (PROF_N - 1);
          const k0 = vIdx | 0;
          const k1 = k0 < PROF_N - 1 ? k0 + 1 : k0;
          const kf = vIdx - k0;
          const smoothB = bristleProf[k0] + (bristleProf[k1] - bristleProf[k0]) * kf;
          const fineHair = vnoise(v * 0.85 + u * 0.025, u * 0.045, seed + 193);
          const hStroke =
            (0.26 + 0.44 * smoothB + 0.18 * fineHair + 0.12 * tooth * texProf.reliefScale) *
            endMask *
            (0.45 + 0.55 * sa);
          heightBuf[i] = Math.max(heightBuf[i] * 0.52 + hStroke * 0.72, hStroke);
        }
      }
    }
  };

  // Pre-filter valid grid cells inside active region
  const activeW = maxAx - minAx + 1,
    activeH = maxAy - minAy + 1;
  const cell = Math.max(8, bandW * 1.15 * sp);
  const cols = Math.max(1, Math.ceil(activeW / cell));
  const rows = Math.max(1, Math.ceil(activeH / cell));
  const maxGrid = seedA || opMask ? 540 : 400;
  const stepScale = cols * rows > maxGrid ? Math.sqrt((cols * rows) / maxGrid) : 1;
  const effCell =
    (seedA || opMask) && bandW < 22
      ? Math.min(cell * stepScale, Math.max(8, bandW * 0.65))
      : cell * stepScale;
  const eCols = Math.max(1, Math.ceil(activeW / effCell));
  const eRows = Math.max(1, Math.ceil(activeH / effCell));

  const valid: number[] = [];
  const scanStep = Math.max(1, Math.floor(effCell / 6));
  for (let gy = 0; gy < eRows; gy++) {
    const baseY = minAy + gy * effCell;
    const midY = clamp((baseY + 0.5 * effCell) | 0, 0, H - 1) * W;
    for (let gx = 0; gx < eCols; gx++) {
      const baseX = minAx + gx * effCell;
      const midX = clamp((baseX + 0.5 * effCell) | 0, 0, W - 1);
      const midI = midY + midX;
      let hit = sd[midI] >= -bandW * 0.65 || (edgeFadeMix !== null && covBuf[midI] > 0.002);
      if (!hit) {
        // Probe 3x3 sub-samples first, then scan inside cell so very thin pressure strokes never slip through
        outerProbe: for (let py = 0; py < 3; py++) {
          const sy = clamp((baseY + (0.2 + py * 0.3) * effCell) | 0, 0, H - 1) * W;
          for (let px = 0; px < 3; px++) {
            const sx = clamp((baseX + (0.2 + px * 0.3) * effCell) | 0, 0, W - 1);
            const si = sy + sx;
            if (covBuf[si] > 0.015 || sd[si] >= -bandW * 0.45) {
              hit = true;
              break outerProbe;
            }
          }
        }
        if (!hit && (seedA || opMask)) {
          const cy0 = clamp(Math.floor(baseY), minAy, maxAy);
          const cy1 = clamp(Math.ceil(baseY + effCell), minAy, maxAy);
          const cx0 = clamp(Math.floor(baseX), minAx, maxAx);
          const cx1 = clamp(Math.ceil(baseX + effCell), minAx, maxAx);
          scanProbe: for (let sy = cy0; sy <= cy1; sy += scanStep) {
            const sRow = sy * W;
            for (let sx = cx0; sx <= cx1; sx += scanStep) {
              const si = sRow + sx;
              if (covBuf[si] > 0.015 || sd[si] >= -bandW * 0.45) {
                hit = true;
                break scanProbe;
              }
            }
          }
        }
      }
      if (hit) {
        valid.push(gy * eCols + gx);
      }
    }
  }
  if (valid.length === 0 && maxAx >= minAx && maxAy >= minAy) {
    const cgx = clamp(Math.floor(((minAx + maxAx) * 0.5 - minAx) / effCell), 0, eCols - 1);
    const cgy = clamp(Math.floor(((minAy + maxAy) * 0.5 - minAy) / effCell), 0, eRows - 1);
    valid.push(cgy * eCols + cgx);
  }

  for (let i = valid.length - 1; i > 0; i--) {
    const j = (rng() * (i + 1)) | 0;
    const tmp = valid[i];
    valid[i] = valid[j];
    valid[j] = tmp;
  }

  // Pass 1: Primary strokes (respecting local dryness & pen tangent flow if present)
  for (let idx = 0; idx < valid.length; idx++) {
    const gIdx = valid[idx];
    const gy = (gIdx / eCols) | 0,
      gx = gIdx - gy * eCols;
    const cx = minAx + (gx + 0.15 + rng() * 0.7) * effCell;
    const cy = minAy + (gy + 0.15 + rng() * 0.7) * effCell;
    const ci = clamp(cy | 0, 0, H - 1) * W + clamp(cx | 0, 0, W - 1);
    const accumFade =
      accumulateReal && alongProg
        ? sstep(0.24, 0.96, clamp(alongProg[ci] * accumScale, 0, 1))
        : 0;
    const localDry = clamp((seedD ? seedD[ci] : baseDryN) + accumFade * 0.44, 0, 1);
    const passScale = organicDryEdge
      ? (localDry > 0.72 ? 1 - 0.36 * sstep(0.72, 1.0, localDry) : 1)
      : (localDry > 0.60 ? 1 - 0.48 * sstep(0.60, 1.0, localDry) : 1);
    if (idx > 0 && !seedA && rng() > passScale) continue;

    const fvx = flowX ? flowX[ci] : 0;
    const fvy = flowY ? flowY[ci] : 0;
    const basePhi = flowX && flowY && fvx * fvx + fvy * fvy > 0.04 ? Math.atan2(fvy, fvx) : phi;
    const halfW = Math.max(5, bandW * (0.88 + rng() * 0.7) * 0.5);
    const halfL = Math.max(12, bandW * (1.8 + rng() * 2.1) * 0.5);
    const ang = basePhi + (rng() * 2 - 1) * (0.28 * crv);
    const bend = (rng() * 2 - 1) * halfW * (1.25 * crv);
    const passOp = (hasDirtyRibbon ? 1 : 0.90 + rng() * 0.10) * (1 - accumFade * 0.48);
    stampStroke(cx, cy, halfL, halfW, ang, bend, passOp, 0.68, 0.2, localDry);
  }

  // Pass 2: Expressive secondary strokes
  if (valid.length > 0) {
    const baseAccentCount = clamp(Math.round((valid.length * 0.46) / Math.sqrt(sp)), 6, 175);
    for (let k = 0; k < baseAccentCount; k++) {
      const gIdx = valid[(rng() * valid.length) | 0];
      const gy = (gIdx / eCols) | 0,
        gx = gIdx - gy * eCols;
      const cx = minAx + (gx + rng()) * effCell;
      const cy = minAy + (gy + rng()) * effCell;
      const ci = clamp(cy | 0, 0, H - 1) * W + clamp(cx | 0, 0, W - 1);
      const accumFade =
        accumulateReal && alongProg
          ? sstep(0.24, 0.96, clamp(alongProg[ci] * accumScale, 0, 1))
          : 0;
      const localDry = clamp((seedD ? seedD[ci] : baseDryN) + accumFade * 0.44, 0, 1);
      const accentScale = localDry > 0.50 ? 1 - 0.60 * sstep(0.50, 1.0, localDry) : 1;
      if (rng() > accentScale) continue;

      const fvx = flowX ? flowX[ci] : 0;
      const fvy = flowY ? flowY[ci] : 0;
      const basePhi = flowX && flowY && fvx * fvx + fvy * fvy > 0.04 ? Math.atan2(fvy, fvx) : phi;
      const halfW = Math.max(4, bandW * (0.48 + rng() * 0.5) * 0.5);
      const halfL = Math.max(10, bandW * (1.05 + rng() * 1.55) * 0.5);
      const ang = basePhi + (rng() * 2 - 1) * (0.44 * crv);
      const bend = (rng() * 2 - 1) * halfW * (1.5 * crv);
      const passOp = (hasDirtyRibbon ? 1 : 0.90 + rng() * 0.10) * (1 - accumFade * 0.52);
      stampStroke(cx, cy, halfL, halfW, ang, bend, passOp, 0.94, 0.85, localDry);
    }
  }

  // Clip silhouette to SDF edge/wobble/blur coverage * soft brush alpha * pressure opacity * master opacity * accumulateReal drawdown
  const needOp = masterOp < 0.999;
  const needAccum = Boolean(accumulateReal && alongProg);
  const hasEdgeFade = Boolean(edgeFadeAlpha && edgeFadeMix);
  for (let y = minAy; y <= maxAy; y++) {
    const row = y * W;
    const gy = oy + y;
    for (let x = minAx; x <= maxAx; x++) {
      const i = row + x;
      const cov = covBuf[i];
      if (hasEdgeFade && cov > 0.002 && sd[i] < 4) {
        const fMix = edgeFadeMix![i];
        if (fMix > 0.01) {
          const o4 = i * 4;
          const curA = out[o4 + 3];
          const outerW = sstep(4, -2, sd[i]) * fMix;
          const targetPreA = Math.round(255 * outerW);
          if (curA < targetPreA) {
            let efR = fg[0];
            let efG = fg[1];
            let efB = fg[2];
            if (hasDirtyRibbon && dirtyColors) {
              const efc = sampleDirtyRibbon(
                dirtyColors,
                dirtySlotCount,
                clamp(vnoise((ox + x) * 0.022, (oy + y) * 0.022, seed + 613), 0, 1)
              );
              efR = efc[0];
              efG = efc[1];
              efB = efc[2];
            }
            if (curA <= 2) {
              out[o4] = efR;
              out[o4 + 1] = efG;
              out[o4 + 2] = efB;
            } else {
              const tFill = clamp((targetPreA - curA) / 255, 0, 1);
              out[o4] = Math.round(out[o4] + (efR - out[o4]) * tFill * 0.55);
              out[o4 + 1] = Math.round(out[o4 + 1] + (efG - out[o4 + 1]) * tFill * 0.55);
              out[o4 + 2] = Math.round(out[o4 + 2] + (efB - out[o4 + 2]) * tFill * 0.55);
            }
            out[o4 + 3] = targetPreA;
          }
        }
      }
      const pOp = opMask ? opMask[i] : 1;
      let accMul = 1;
      if (needAccum && alongProg) {
        const fade = sstep(0.24, 0.96, clamp(alongProg[i] * accumScale, 0, 1));
        if (fade > 0.01) {
          const tooth = getDryTooth(i, ox + x, gy);
          accMul = 1 - fade * (0.72 - 0.22 * (0.5 + (tooth - 0.5) * texProf.dryCatchGain));
        }
      }
      if (cov < 0.999 || pOp < 0.999 || needOp || accMul < 0.999) {
        out[i * 4 + 3] = Math.round(out[i * 4 + 3] * cov * pOp * masterOp * accMul);
      }
    }
  }

  // Organic Oil Wet Look: blotchy wet-binder sheen pools, subtle bristle tracks & canvas-tooth micro-sparkles
  const lightInt = clamp(Number.isFinite(wetLightIntensity) ? wetLightIntensity : 1, 0, 2.5);
  if (heightBuf && lightInt > 0.004) {
    const lipSpan = clamp(bandW * 0.065, 1.5, 3.2);
    for (let y = minAy; y <= maxAy; y++) {
      const row = y * W;
      const gy = oy + y;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        const a = out[i * 4 + 3];
        if (a <= 4) {
          heightBuf[i] = 0;
          continue;
        }
        const gx = ox + x;
        const bevel = sstep(-1.0, lipSpan, sd[i]);
        const tooth = getPaperTooth(i, gx, gy);
        const fineGrain = (snoise(gx * 0.46, gy * 0.46, seed + 401) - 0.5) * 0.18;
        heightBuf[i] = Math.max(
          0,
          (0.18 + heightBuf[i] * 0.64 + tooth * 0.24 * texProf.reliefScale + fineGrain) * bevel * (a / 255)
        );
      }
    }

    // Unified studio light controlled by wetLightAngle (0° = Top-Lit) and wetLightIntensity
    const { lx, ly, lz, hx, hy, hz } = computeUnifiedWetLight(wetLightAngle);
    const relief = clamp(2.1 + bandW * 0.018, 2.1, 3.6);
    const shadeScale = 0.25 + 0.75 * lightInt;
    const specCap = clamp(lightInt <= 1 ? 0.62 * lightInt : 0.62 + (lightInt - 1) * 0.26, 0, 0.88);

    for (let y = minAy; y <= maxAy; y++) {
      const row = y * W;
      const gy = oy + y;
      const yU = y > 0 ? (y - 1) * W : row;
      const yD = y < H - 1 ? (y + 1) * W : row;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        const o4 = i * 4;
        if (out[o4 + 3] <= 8) continue;

        const gx = ox + x;
        const hC = heightBuf[i];
        const hL = x > 0 ? heightBuf[i - 1] : hC * 0.5;
        const hR = x < W - 1 ? heightBuf[i + 1] : hC * 0.5;
        const hU = heightBuf[yU + x];
        const hD = heightBuf[yD + x];

        const nx = (hL - hR) * relief;
        const ny = (hU - hD) * relief;
        const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const nnx = nx * invLen;
        const nny = ny * invLen;
        const nnz = invLen;

        const nDotL = nnx * lx + nny * ly + nnz * lz;
        const nDotH = nnx * hx + nny * hy + nnz * hz;

        // Subtle organic depth scaled by light intensity
        const shade = clamp(1 + (-0.08 + 0.14 * nDotL) * shadeScale, 0.80, 1.12);

        // Organic dappled wet-medium pools (some patches freshly wet, adjacent areas softly satin)
        const rx = gx * 0.8 - gy * 0.6;
        const ry = gx * 0.6 + gy * 0.8;
        const pMacro = snoise(rx * 0.016, ry * 0.016, seed + 701);
        const pMeso = snoise(rx * 0.058, ry * 0.058, seed + 733);
        const tooth = getPaperTooth(i, gx, gy);
        const wetPool = sstep(0.3, 0.72, pMacro * 0.55 + pMeso * 0.3 + hC * 0.18);
        const microSparkle = sstep(0.3, 0.78, (0.5 + (tooth - 0.5) * texProf.reliefScale) * 0.62 + hC * 0.38);

        let spec = 0;
        if (nDotH > 0.38) {
          const p2 = nDotH * nDotH;
          const p4 = p2 * p2;
          const p8 = p4 * p4;
          const p24 = p8 * p8 * p8;
          const p64 = p24 * p24 * p4;
          const satinBloom = p8 * 0.12 * (0.35 + 0.65 * wetPool);
          const toothGlint = (p24 * 0.24 + p64 * 0.34) * (0.28 + 0.72 * wetPool) * microSparkle;
          spec = clamp((satinBloom + toothGlint) * lightInt, 0, specCap);
        }

        const r0 = clamp(out[o4] * shade, 0, 255);
        const g0 = clamp(out[o4 + 1] * shade, 0, 255);
        const b0 = clamp(out[o4 + 2] * shade, 0, 255);

        out[o4] = clamp(Math.round(r0 + (244 - r0) * spec), 0, 255);
        out[o4 + 1] = clamp(Math.round(g0 + (246 - g0) * spec), 0, 255);
        out[o4 + 2] = clamp(Math.round(b0 + (243 - b0) * spec), 0, 255);
      }
    }
  }

  return out;
}

// Quintic-interpolated value noise (zero derivative creases / zero square lattice artifacts)
export const snoise = (x: number, y: number, s: number): number => {
  const xi = Math.floor(x) | 0;
  const yi = Math.floor(y) | 0;
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
  const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
  const sMul = Math.imul(s | 0, 1274126177);
  const x0 = Math.imul(xi, 374761393) ^ sMul;
  const x1 = Math.imul((xi + 1) | 0, 374761393) ^ sMul;
  const y0 = Math.imul(yi, 668265263);
  const y1 = Math.imul((yi + 1) | 0, 668265263);
  let h00 = Math.imul((x0 ^ y0) ^ ((x0 ^ y0) >>> 13), 1274126177);
  h00 ^= h00 >>> 16;
  let h10 = Math.imul((x1 ^ y0) ^ ((x1 ^ y0) >>> 13), 1274126177);
  h10 ^= h10 >>> 16;
  let h01 = Math.imul((x0 ^ y1) ^ ((x0 ^ y1) >>> 13), 1274126177);
  h01 ^= h01 >>> 16;
  let h11 = Math.imul((x1 ^ y1) ^ ((x1 ^ y1) >>> 13), 1274126177);
  h11 ^= h11 >>> 16;
  const a = (h00 >>> 0) * 2.3283064365386963e-10;
  const b = (h10 >>> 0) * 2.3283064365386963e-10;
  const c = (h01 >>> 0) * 2.3283064365386963e-10;
  const d = (h11 >>> 0) * 2.3283064365386963e-10;
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

// Precomputed sRGB <-> Linear LUTs & 6-band Kubelka-Munk spectral matrices
// Ensures realistic pigment mixing (Blue + Yellow -> Green, Red + Yellow -> Orange, Red + Blue -> Violet)
const SRGB_TO_LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  SRGB_TO_LIN[i] = Math.pow(i / 255, 2.2);
}
const LIN_TO_SRGB = new Uint8Array(1025);
for (let i = 0; i <= 1024; i++) {
  LIN_TO_SRGB[i] = clamp(Math.round(Math.pow(i / 1024, 1 / 2.2) * 255), 0, 255);
}

const KM_M = [
  [0.92, 0.06, 0.02], // Red
  [0.48, 0.50, 0.02], // Orange / Yellow
  [0.10, 0.78, 0.12], // Yellow-Green
  [0.00, 0.70, 0.30], // Green-Cyan (Blue + Yellow crossover)
  [0.00, 0.16, 0.84], // Cyan-Blue
  [0.24, 0.00, 0.76], // Violet (Red + Blue crossover)
] as const;

const KM_MP = [
  [0.873039, 0.344059, -0.097005, -0.188819, -0.103591, 0.172317],
  [-0.169987, 0.316395, 0.625187, 0.535452, -0.06538, -0.241667],
  [-0.070445, -0.143074, -0.100303, 0.073083, 0.64276, 0.597979],
] as const;

const kmOf = (r: number): number => ((1 - r) * (1 - r)) / (2 * r);

export function sampleDirtyRibbon(
  dirtyColors: number[],
  dirtySlotCount: number,
  t01: number
): [number, number, number] {
  const slotPos = clamp(t01, 0, 1) * (dirtySlotCount - 1);
  const s0 = Math.floor(slotPos);
  const s1 = s0 + 1 < dirtySlotCount ? s0 + 1 : s0;
  const frac = slotPos - s0;
  const sharpFrac = frac * frac * (3 - 2 * frac);
  const o0 = s0 * 3;
  const o1 = s1 * 3;
  return kmMixRgb(
    dirtyColors[o0],
    dirtyColors[o0 + 1],
    dirtyColors[o0 + 2],
    dirtyColors[o1],
    dirtyColors[o1 + 1],
    dirtyColors[o1 + 2],
    sharpFrac
  );
}

export function kmMixRgb(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  t: number
): [number, number, number] {
  const w2 = clamp(t, 0, 1);
  if (w2 <= 0.002) return [r1, g1, b1];
  if (w2 >= 0.998) return [r2, g2, b2];
  if (Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2) <= 18) {
    const w1 = 1 - w2;
    return [r1 * w1 + r2 * w2, g1 * w1 + g2 * w2, b1 * w1 + b2 * w2];
  }
  const w1 = 1 - w2;
  const lr1 = SRGB_TO_LIN[clamp(Math.round(r1), 0, 255)];
  const lg1 = SRGB_TO_LIN[clamp(Math.round(g1), 0, 255)];
  const lb1 = SRGB_TO_LIN[clamp(Math.round(b1), 0, 255)];
  const lr2 = SRGB_TO_LIN[clamp(Math.round(r2), 0, 255)];
  const lg2 = SRGB_TO_LIN[clamp(Math.round(g2), 0, 255)];
  const lb2 = SRGB_TO_LIN[clamp(Math.round(b2), 0, 255)];

  const ar0 = clamp(KM_M[0][0] * lr1 + KM_M[0][1] * lg1 + KM_M[0][2] * lb1, 0.008, 0.996);
  const ar1 = clamp(KM_M[1][0] * lr1 + KM_M[1][1] * lg1 + KM_M[1][2] * lb1, 0.008, 0.996);
  const ar2 = clamp(KM_M[2][0] * lr1 + KM_M[2][1] * lg1 + KM_M[2][2] * lb1, 0.008, 0.996);
  const ar3 = clamp(KM_M[3][0] * lr1 + KM_M[3][1] * lg1 + KM_M[3][2] * lb1, 0.008, 0.996);
  const ar4 = clamp(KM_M[4][0] * lr1 + KM_M[4][1] * lg1 + KM_M[4][2] * lb1, 0.008, 0.996);
  const ar5 = clamp(KM_M[5][0] * lr1 + KM_M[5][1] * lg1 + KM_M[5][2] * lb1, 0.008, 0.996);

  const br0 = clamp(KM_M[0][0] * lr2 + KM_M[0][1] * lg2 + KM_M[0][2] * lb2, 0.008, 0.996);
  const br1 = clamp(KM_M[1][0] * lr2 + KM_M[1][1] * lg2 + KM_M[1][2] * lb2, 0.008, 0.996);
  const br2 = clamp(KM_M[2][0] * lr2 + KM_M[2][1] * lg2 + KM_M[2][2] * lb2, 0.008, 0.996);
  const br3 = clamp(KM_M[3][0] * lr2 + KM_M[3][1] * lg2 + KM_M[3][2] * lb2, 0.008, 0.996);
  const br4 = clamp(KM_M[4][0] * lr2 + KM_M[4][1] * lg2 + KM_M[4][2] * lb2, 0.008, 0.996);
  const br5 = clamp(KM_M[5][0] * lr2 + KM_M[5][1] * lg2 + KM_M[5][2] * lb2, 0.008, 0.996);

  const m0 = w1 * kmOf(ar0) + w2 * kmOf(br0);
  const m1 = w1 * kmOf(ar1) + w2 * kmOf(br1);
  const m2 = w1 * kmOf(ar2) + w2 * kmOf(br2);
  const m3 = w1 * kmOf(ar3) + w2 * kmOf(br3);
  const m4 = w1 * kmOf(ar4) + w2 * kmOf(br4);
  const m5 = w1 * kmOf(ar5) + w2 * kmOf(br5);

  const s0 = 1 + m0 - Math.sqrt(m0 * m0 + 2 * m0);
  const s1 = 1 + m1 - Math.sqrt(m1 * m1 + 2 * m1);
  const s2 = 1 + m2 - Math.sqrt(m2 * m2 + 2 * m2);
  const s3 = 1 + m3 - Math.sqrt(m3 * m3 + 2 * m3);
  const s4 = 1 + m4 - Math.sqrt(m4 * m4 + 2 * m4);
  const s5 = 1 + m5 - Math.sqrt(m5 * m5 + 2 * m5);

  const linR = clamp(
    KM_MP[0][0] * s0 + KM_MP[0][1] * s1 + KM_MP[0][2] * s2 + KM_MP[0][3] * s3 + KM_MP[0][4] * s4 + KM_MP[0][5] * s5,
    0,
    1
  );
  const linG = clamp(
    KM_MP[1][0] * s0 + KM_MP[1][1] * s1 + KM_MP[1][2] * s2 + KM_MP[1][3] * s3 + KM_MP[1][4] * s4 + KM_MP[1][5] * s5,
    0,
    1
  );
  const linB = clamp(
    KM_MP[2][0] * s0 + KM_MP[2][1] * s1 + KM_MP[2][2] * s2 + KM_MP[2][3] * s3 + KM_MP[2][4] * s4 + KM_MP[2][5] * s5,
    0,
    1
  );

  return [
    LIN_TO_SRGB[(linR * 1024 + 0.5) | 0],
    LIN_TO_SRGB[(linG * 1024 + 0.5) | 0],
    LIN_TO_SRGB[(linB * 1024 + 0.5) | 0],
  ];
}

let _kmR = 0;
let _kmG = 0;
let _kmB = 0;

function kmMixRgbInto(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  t: number
): void {
  const w2 = clamp(t, 0, 1);
  if (w2 <= 0.002) {
    _kmR = r1;
    _kmG = g1;
    _kmB = b1;
    return;
  }
  if (w2 >= 0.998) {
    _kmR = r2;
    _kmG = g2;
    _kmB = b2;
    return;
  }
  const w1 = 1 - w2;
  if (Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2) <= 16) {
    _kmR = r1 * w1 + r2 * w2;
    _kmG = g1 * w1 + g2 * w2;
    _kmB = b1 * w1 + b2 * w2;
    return;
  }

  const lr1 = SRGB_TO_LIN[clamp((r1 + 0.5) | 0, 0, 255)];
  const lg1 = SRGB_TO_LIN[clamp((g1 + 0.5) | 0, 0, 255)];
  const lb1 = SRGB_TO_LIN[clamp((b1 + 0.5) | 0, 0, 255)];
  const lr2 = SRGB_TO_LIN[clamp((r2 + 0.5) | 0, 0, 255)];
  const lg2 = SRGB_TO_LIN[clamp((g2 + 0.5) | 0, 0, 255)];
  const lb2 = SRGB_TO_LIN[clamp((b2 + 0.5) | 0, 0, 255)];

  const ar0 = clamp(KM_M[0][0] * lr1 + KM_M[0][1] * lg1 + KM_M[0][2] * lb1, 0.008, 0.996);
  const ar1 = clamp(KM_M[1][0] * lr1 + KM_M[1][1] * lg1 + KM_M[1][2] * lb1, 0.008, 0.996);
  const ar2 = clamp(KM_M[2][0] * lr1 + KM_M[2][1] * lg1 + KM_M[2][2] * lb1, 0.008, 0.996);
  const ar3 = clamp(KM_M[3][0] * lr1 + KM_M[3][1] * lg1 + KM_M[3][2] * lb1, 0.008, 0.996);
  const ar4 = clamp(KM_M[4][0] * lr1 + KM_M[4][1] * lg1 + KM_M[4][2] * lb1, 0.008, 0.996);
  const ar5 = clamp(KM_M[5][0] * lr1 + KM_M[5][1] * lg1 + KM_M[5][2] * lb1, 0.008, 0.996);

  const br0 = clamp(KM_M[0][0] * lr2 + KM_M[0][1] * lg2 + KM_M[0][2] * lb2, 0.008, 0.996);
  const br1 = clamp(KM_M[1][0] * lr2 + KM_M[1][1] * lg2 + KM_M[1][2] * lb2, 0.008, 0.996);
  const br2 = clamp(KM_M[2][0] * lr2 + KM_M[2][1] * lg2 + KM_M[2][2] * lb2, 0.008, 0.996);
  const br3 = clamp(KM_M[3][0] * lr2 + KM_M[3][1] * lg2 + KM_M[3][2] * lb2, 0.008, 0.996);
  const br4 = clamp(KM_M[4][0] * lr2 + KM_M[4][1] * lg2 + KM_M[4][2] * lb2, 0.008, 0.996);
  const br5 = clamp(KM_M[5][0] * lr2 + KM_M[5][1] * lg2 + KM_M[5][2] * lb2, 0.008, 0.996);

  const m0 = w1 * kmOf(ar0) + w2 * kmOf(br0);
  const m1 = w1 * kmOf(ar1) + w2 * kmOf(br1);
  const m2 = w1 * kmOf(ar2) + w2 * kmOf(br2);
  const m3 = w1 * kmOf(ar3) + w2 * kmOf(br3);
  const m4 = w1 * kmOf(ar4) + w2 * kmOf(br4);
  const m5 = w1 * kmOf(ar5) + w2 * kmOf(br5);

  const s0 = 1 + m0 - Math.sqrt(m0 * m0 + 2 * m0);
  const s1 = 1 + m1 - Math.sqrt(m1 * m1 + 2 * m1);
  const s2 = 1 + m2 - Math.sqrt(m2 * m2 + 2 * m2);
  const s3 = 1 + m3 - Math.sqrt(m3 * m3 + 2 * m3);
  const s4 = 1 + m4 - Math.sqrt(m4 * m4 + 2 * m4);
  const s5 = 1 + m5 - Math.sqrt(m5 * m5 + 2 * m5);

  const linR = clamp(
    KM_MP[0][0] * s0 + KM_MP[0][1] * s1 + KM_MP[0][2] * s2 + KM_MP[0][3] * s3 + KM_MP[0][4] * s4 + KM_MP[0][5] * s5,
    0,
    1
  );
  const linG = clamp(
    KM_MP[1][0] * s0 + KM_MP[1][1] * s1 + KM_MP[1][2] * s2 + KM_MP[1][3] * s3 + KM_MP[1][4] * s4 + KM_MP[1][5] * s5,
    0,
    1
  );
  const linB = clamp(
    KM_MP[2][0] * s0 + KM_MP[2][1] * s1 + KM_MP[2][2] * s2 + KM_MP[2][3] * s3 + KM_MP[2][4] * s4 + KM_MP[2][5] * s5,
    0,
    1
  );

  _kmR = LIN_TO_SRGB[(linR * 1024 + 0.5) | 0];
  _kmG = LIN_TO_SRGB[(linG * 1024 + 0.5) | 0];
  _kmB = LIN_TO_SRGB[(linB * 1024 + 0.5) | 0];
}

// Fast perceptual OKLab + subtractive pigment oil mixing (zero allocation):
// - Honest luminance & chroma across Dark+Light and White tints (never crushes to grey/black mud)
// - Subtractive Yellow+Blue -> clean oil Green, Red+Blue -> rich Violet, Red+Yellow -> warm Orange
// - Preserves natural complementary neutralization & exact self-mix RGB byte-for-byte
function oilMixRgbInto(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  t: number
): void {
  const w2 = clamp(t, 0, 1);
  if (w2 <= 0.002) {
    _kmR = r1;
    _kmG = g1;
    _kmB = b1;
    return;
  }
  if (w2 >= 0.998) {
    _kmR = r2;
    _kmG = g2;
    _kmB = b2;
    return;
  }
  const w1 = 1 - w2;
  if (Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2) <= 3) {
    _kmR = r1 * w1 + r2 * w2;
    _kmG = g1 * w1 + g2 * w2;
    _kmB = b1 * w1 + b2 * w2;
    return;
  }

  const lr1 = SRGB_TO_LIN[clamp((r1 + 0.5) | 0, 0, 255)];
  const lg1 = SRGB_TO_LIN[clamp((g1 + 0.5) | 0, 0, 255)];
  const lb1 = SRGB_TO_LIN[clamp((b1 + 0.5) | 0, 0, 255)];
  const l1 = Math.cbrt(0.4122214708 * lr1 + 0.5363325363 * lg1 + 0.0514459929 * lb1);
  const m1 = Math.cbrt(0.2119034982 * lr1 + 0.6806995451 * lg1 + 0.1073969566 * lb1);
  const s1 = Math.cbrt(0.0883024619 * lr1 + 0.2817188376 * lg1 + 0.6299787005 * lb1);
  const L1 = 0.2104542553 * l1 + 0.7936177850 * m1 - 0.0040720468 * s1;
  const a1 = 1.9779984951 * l1 - 2.4285922050 * m1 + 0.4505937099 * s1;
  const b1o = 0.0259040371 * l1 + 0.7827717662 * m1 - 0.8086757660 * s1;

  const lr2 = SRGB_TO_LIN[clamp((r2 + 0.5) | 0, 0, 255)];
  const lg2 = SRGB_TO_LIN[clamp((g2 + 0.5) | 0, 0, 255)];
  const lb2 = SRGB_TO_LIN[clamp((b2 + 0.5) | 0, 0, 255)];
  const l2 = Math.cbrt(0.4122214708 * lr2 + 0.5363325363 * lg2 + 0.0514459929 * lb2);
  const m2 = Math.cbrt(0.2119034982 * lr2 + 0.6806995451 * lg2 + 0.1073969566 * lb2);
  const s2 = Math.cbrt(0.0883024619 * lr2 + 0.2817188376 * lg2 + 0.6299787005 * lb2);
  const L2 = 0.2104542553 * l2 + 0.7936177850 * m2 - 0.0040720468 * s2;
  const a2 = 1.9779984951 * l2 - 2.4285922050 * m2 + 0.4505937099 * s2;
  const b2o = 0.0259040371 * l2 + 0.7827717662 * m2 - 0.8086757660 * s2;

  const Lm = L1 * w1 + L2 * w2;
  let am = a1 * w1 + a2 * w2;
  let bm = b1o * w1 + b2o * w2;

  const mixPeak = 4 * w1 * w2;
  // Chroma-gated pigment detection so warm white/neutral greys never trigger false green/violet bends
  const y1 = Math.max(0, b1o - 0.025 - Math.max(0, a1) * 1.15);
  const y2 = Math.max(0, b2o - 0.025 - Math.max(0, a2) * 1.15);
  const bl1 = Math.max(0, -b1o - 0.025 - Math.max(0, a1) * 0.45);
  const bl2 = Math.max(0, -b2o - 0.025 - Math.max(0, a2) * 0.45);
  const ybCross = Math.sqrt(y1 * bl2 + y2 * bl1);
  if (ybCross > 0.004) {
    const gPush = ybCross * mixPeak;
    am -= gPush * 0.62;
    bm += gPush * 0.44;
  }

  const rd1 = Math.max(0, a1 - 0.025 - Math.max(0, b1o) * 0.45);
  const rd2 = Math.max(0, a2 - 0.025 - Math.max(0, b2o) * 0.45);
  const rbCross = Math.sqrt(rd1 * bl2 + rd2 * bl1);
  if (rbCross > 0.004) {
    const vPush = rbCross * mixPeak;
    // Balanced red+blue subtractive violet (prevents neon magenta G=0 gamut clipping)
    am += vPush * 0.08;
    bm -= vPush * 0.14;
  }

  // Keep analogous mixes crisp and luminous while letting true complements neutralize authentically
  const ch1 = Math.hypot(a1, b1o);
  const ch2 = Math.hypot(a2, b2o);
  if (ch1 > 0.015 && ch2 > 0.015) {
    const dot = (a1 * a2 + b1o * b2o) / (ch1 * ch2);
    const keep = clamp((dot + 0.35) / 1.35, 0, 1);
    const minC = (ch1 * w1 + ch2 * w2) * keep * 0.80;
    const curC = Math.hypot(am, bm);
    if (curC > 0.004 && curC < minC) {
      const sc = minC / curC;
      am *= sc;
      bm *= sc;
    }
  }

  const Lf = clamp(Lm * (1 - ybCross * mixPeak * 0.05), 0, 1);
  const l_ = Lf + 0.3963377774 * am + 0.2158037573 * bm;
  const m_ = Lf - 0.1055613458 * am - 0.0638541728 * bm;
  const s_ = Lf - 0.0894841775 * am - 1.2914855480 * bm;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const linR = clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, 0, 1);
  const linG = clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, 0, 1);
  const linB = clamp(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s, 0, 1);
  _kmR = LIN_TO_SRGB[(linR * 1024 + 0.5) | 0];
  _kmG = LIN_TO_SRGB[(linG * 1024 + 0.5) | 0];
  _kmB = LIN_TO_SRGB[(linB * 1024 + 0.5) | 0];
}

function buildDirectionalOrderBins(
  covBuf: Float32Array,
  alongProg: Float32Array | null,
  W: number,
  ox: number,
  oy: number,
  minAx: number,
  maxAx: number,
  minAy: number,
  maxAy: number,
  cosP: number,
  sinP: number
): { order: Int32Array; minS: number; invSpan: number } {
  let activeCount = 0;
  let minS = Infinity;
  let maxS = -Infinity;

  for (let y = minAy; y <= maxAy; y++) {
    const gy = oy + y;
    const row = y * W;
    for (let x = minAx; x <= maxAx; x++) {
      const i = row + x;
      if (covBuf[i] <= 0.005) continue;
      activeCount++;
      if (!alongProg) {
        const s = (ox + x) * cosP + gy * sinP;
        if (s < minS) minS = s;
        if (s > maxS) maxS = s;
      }
    }
  }

  const order = new Int32Array(activeCount);
  if (activeCount === 0) return { order, minS: 0, invSpan: 1 };

  const BINS = 1024;
  const counts = new Int32Array(BINS);
  const invSpan = !alongProg && maxS > minS + 1e-4 ? 1 / (maxS - minS) : 1;
  const safeMinS = Number.isFinite(minS) ? minS : 0;

  for (let y = minAy; y <= maxAy; y++) {
    const gy = oy + y;
    const row = y * W;
    for (let x = minAx; x <= maxAx; x++) {
      const i = row + x;
      if (covBuf[i] <= 0.005) continue;
      const t = alongProg ? clamp(alongProg[i], 0, 1) : clamp(((ox + x) * cosP + gy * sinP - safeMinS) * invSpan, 0, 1);
      const b = Math.min(BINS - 1, (t * 1023.99) | 0);
      counts[b]++;
    }
  }

  const cursors = new Int32Array(BINS);
  let acc = 0;
  for (let b = 0; b < BINS; b++) {
    cursors[b] = acc;
    acc += counts[b];
  }

  for (let y = minAy; y <= maxAy; y++) {
    const gy = oy + y;
    const row = y * W;
    for (let x = minAx; x <= maxAx; x++) {
      const i = row + x;
      if (covBuf[i] <= 0.005) continue;
      const t = alongProg ? clamp(alongProg[i], 0, 1) : clamp(((ox + x) * cosP + gy * sinP - safeMinS) * invSpan, 0, 1);
      const b = Math.min(BINS - 1, (t * 1023.99) | 0);
      order[cursors[b]++] = i;
    }
  }

  return { order, minS: safeMinS, invSpan };
}

export interface SmudgeParams {
  srcRgba: Uint8ClampedArray;
  mask: Uint8Array;
  alphaMask?: Float32Array | null;
  edgeFadeAlpha?: Float32Array | null;
  edgeFadeMix?: Float32Array | null;
  noiseGradMask?: Float32Array | null;
  opMask?: Float32Array | null;
  dryMask?: Float32Array | null;
  flowX?: Float32Array | null;
  flowY?: Float32Array | null;
  acrossDist?: Float32Array | null;
  alongProg?: Float32Array | null;
  speedMask?: Float32Array | null;
  strokeLen?: number;
  W: number;
  H: number;
  ox: number;
  oy: number;
  bandW: number;
  bristleW: number;
  edge: number;
  dry: number;
  cv?: number;
  wc?: number;
  blur?: number;
  edgeBlurNoise?: number;
  wobble?: number;
  spacing?: number;
  curve?: number;
  opacity?: number;
  phi: number;
  seed: number;
  oilWet?: boolean;
  globalCanvasWet?: boolean;
  wetSmudge?: boolean;
  oilSmudge?: boolean;
  oilMix?: boolean;
  wetLightAngle?: number;
  wetLightIntensity?: number;
  bristleVar?: number;
  strokeVar?: number;
  oilBristleStyle?: 'hogFlat' | 'filbert' | 'bright' | 'rake' | 'sable' | 'scumble' | 'dagger' | 'knife';
  strokePoints?: Array<{ x: number; y: number; pressure?: number; hasPressure?: boolean }>;
  oilMixPressureSize?: number;
  oilMixPressureOpacity?: number;
  oilMixPressureDry?: number;
  oilMixPressureSizeCurve?: number;
  noiseScale?: number;
  smudgePickup?: number;
  smudgeMix?: number;
  smudgeRadius?: number;
  smudgeCarry?: number;
  smudgeDilution?: boolean;
  mixerLasso?: boolean;
  mixerSpread?: number;
  mixerSize?: number;
  mixerBalance?: number;
  mixerInvert?: boolean;
  edgeJitter?: number;
  edgeJitterSpacing?: number;
  dryScale?: number;
  canvasTextureScale?: number;
  canvasTextureEnabled?: boolean;
  wetPaper?: boolean;
}

export interface SmudgeResult {
  rgba: Uint8Array;
  smudgeMask: Float32Array;
}

function blurPremulRgba(
  src: Uint8ClampedArray,
  W: number,
  H: number,
  radius: number
): Uint8ClampedArray {
  const N = W * H;
  const dst = new Uint8ClampedArray(N * 4);
  if (radius < 1) {
    dst.set(src);
    return dst;
  }

  const r = clamp(radius | 0, 1, 18);
  const premulA = new Float32Array(N * 4);
  const premulB = new Float32Array(N * 4);
  const inv255 = 1 / 255;

  for (let i = 0; i < N; i++) {
    const o4 = i * 4;
    const a = src[o4 + 3] * inv255;
    premulA[o4] = src[o4] * a;
    premulA[o4 + 1] = src[o4 + 1] * a;
    premulA[o4 + 2] = src[o4 + 2] * a;
    premulA[o4 + 3] = src[o4 + 3];
  }

  const boxPass = (inp: Float32Array, outF: Float32Array, rad: number) => {
    const invD = 1 / (rad * 2 + 1);
    const tmp = new Float32Array(N * 4);
    for (let y = 0; y < H; y++) {
      const row = y * W;
      let s0 = 0,
        s1 = 0,
        s2 = 0,
        s3 = 0;
      for (let k = -rad; k <= rad; k++) {
        const kx = k < 0 ? 0 : k >= W ? W - 1 : k;
        const p4 = (row + kx) * 4;
        s0 += inp[p4];
        s1 += inp[p4 + 1];
        s2 += inp[p4 + 2];
        s3 += inp[p4 + 3];
      }
      for (let x = 0; x < W; x++) {
        const o4 = (row + x) * 4;
        tmp[o4] = s0 * invD;
        tmp[o4 + 1] = s1 * invD;
        tmp[o4 + 2] = s2 * invD;
        tmp[o4 + 3] = s3 * invD;
        const ox = x - rad;
        const ix = x + rad + 1;
        const pIn = (row + (ix >= W ? W - 1 : ix)) * 4;
        const pOut = (row + (ox < 0 ? 0 : ox)) * 4;
        s0 += inp[pIn] - inp[pOut];
        s1 += inp[pIn + 1] - inp[pOut + 1];
        s2 += inp[pIn + 2] - inp[pOut + 2];
        s3 += inp[pIn + 3] - inp[pOut + 3];
      }
    }
    for (let x = 0; x < W; x++) {
      let s0 = 0,
        s1 = 0,
        s2 = 0,
        s3 = 0;
      for (let k = -rad; k <= rad; k++) {
        const ky = k < 0 ? 0 : k >= H ? H - 1 : k;
        const p4 = (ky * W + x) * 4;
        s0 += tmp[p4];
        s1 += tmp[p4 + 1];
        s2 += tmp[p4 + 2];
        s3 += tmp[p4 + 3];
      }
      for (let y = 0; y < H; y++) {
        const o4 = (y * W + x) * 4;
        outF[o4] = s0 * invD;
        outF[o4 + 1] = s1 * invD;
        outF[o4 + 2] = s2 * invD;
        outF[o4 + 3] = s3 * invD;
        const oy = y - rad;
        const iy = y + rad + 1;
        const pIn = ((iy >= H ? H - 1 : iy) * W + x) * 4;
        const pOut = ((oy < 0 ? 0 : oy) * W + x) * 4;
        s0 += tmp[pIn] - tmp[pOut];
        s1 += tmp[pIn + 1] - tmp[pOut + 1];
        s2 += tmp[pIn + 2] - tmp[pOut + 2];
        s3 += tmp[pIn + 3] - tmp[pOut + 3];
      }
    }
  };

  boxPass(premulA, premulB, r);
  const r2 = Math.max(1, Math.round(r * 0.72));
  boxPass(premulB, premulA, r2);

  for (let i = 0; i < N; i++) {
    const o4 = i * 4;
    const a255 = premulA[o4 + 3];
    if (a255 <= 0.4) {
      dst[o4] = 0;
      dst[o4 + 1] = 0;
      dst[o4 + 2] = 0;
      dst[o4 + 3] = 0;
    } else {
      const a = a255 * inv255;
      dst[o4] = clamp(Math.round(premulA[o4] / a), 0, 255);
      dst[o4 + 1] = clamp(Math.round(premulA[o4 + 1] / a), 0, 255);
      dst[o4 + 2] = clamp(Math.round(premulA[o4 + 2] / a), 0, 255);
      dst[o4 + 3] = clamp(Math.round(a255), 0, 255);
    }
  }
  return dst;
}

function computePaintEdgeField(
  srcRgba: Uint8ClampedArray,
  W: number,
  H: number
): { paintDist: Float32Array; nearestIdx: Int32Array; hasPaint: boolean } {
  const N = W * H;
  const paintDist = new Float32Array(N);
  const nearestIdx = new Int32Array(N);
  const INF = 1e9;
  const a = 1;
  const b = 1.41421356;
  let hasPaint = false;

  for (let i = 0; i < N; i++) {
    if (srcRgba[i * 4 + 3] > 10) {
      paintDist[i] = 0;
      nearestIdx[i] = i;
      hasPaint = true;
    } else {
      paintDist[i] = INF;
      nearestIdx[i] = -1;
    }
  }

  if (!hasPaint) {
    return { paintDist, nearestIdx, hasPaint: false };
  }

  for (let y = 0; y < H; y++) {
    const row = y * W;
    const prev = row - W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      let v = paintDist[i];
      if (v === 0) continue;
      let best = nearestIdx[i];
      if (x > 0) {
        const t = paintDist[i - 1] + a;
        if (t < v) {
          v = t;
          best = nearestIdx[i - 1];
        }
        if (y > 0) {
          const t2 = paintDist[prev + x - 1] + b;
          if (t2 < v) {
            v = t2;
            best = nearestIdx[prev + x - 1];
          }
        }
      }
      if (y > 0) {
        const t = paintDist[prev + x] + a;
        if (t < v) {
          v = t;
          best = nearestIdx[prev + x];
        }
        if (x < W - 1) {
          const t2 = paintDist[prev + x + 1] + b;
          if (t2 < v) {
            v = t2;
            best = nearestIdx[prev + x + 1];
          }
        }
      }
      paintDist[i] = v;
      nearestIdx[i] = best;
    }
  }

  for (let y = H - 1; y >= 0; y--) {
    const row = y * W;
    const next = row + W;
    for (let x = W - 1; x >= 0; x--) {
      const i = row + x;
      let v = paintDist[i];
      if (v === 0) continue;
      let best = nearestIdx[i];
      if (x < W - 1) {
        const t = paintDist[i + 1] + a;
        if (t < v) {
          v = t;
          best = nearestIdx[i + 1];
        }
        if (y < H - 1) {
          const t2 = paintDist[next + x + 1] + b;
          if (t2 < v) {
            v = t2;
            best = nearestIdx[next + x + 1];
          }
        }
      }
      if (y < H - 1) {
        const t = paintDist[next + x] + a;
        if (t < v) {
          v = t;
          best = nearestIdx[next + x];
        }
        if (x > 0) {
          const t2 = paintDist[next + x - 1] + b;
          if (t2 < v) {
            v = t2;
            best = nearestIdx[next + x - 1];
          }
        }
      }
      paintDist[i] = v;
      nearestIdx[i] = best;
    }
  }

  return { paintDist, nearestIdx, hasPaint };
}

/**
 * Realistic Watercolor / Gouache Wet Smudge:
 * - Multi-step directional paint carry & gradual wash dilution along flow direction
 * - Kubelka-Munk spectral mixing across adjacent pigments
 * - Preserved GREAT CODE computePaintEdgeField cauliflower blooms & primary/secondary backrun rims
 * - Smooth empty-canvas carry reservoir tuned by smudgeCarry, smudgePickup, smudgeMix, smudgeRadius
 */
function wetSmudgePaint(p: SmudgeParams): SmudgeResult {
  const {
    srcRgba,
    mask,
    alphaMask = null,
    edgeFadeAlpha = null,
    edgeFadeMix = null,
    opMask = null,
    dryMask = null,
    flowX = null,
    flowY = null,
    alongProg = null,
    strokeLen,
    W,
    H,
    ox,
    oy,
    bandW,
    bristleW,
    edge,
    dry,
    blur = 0,
    edgeBlurNoise = 0,
    wobble = 0,
    spacing = 1,
    curve = 0.25,
    opacity = 1,
    phi,
    seed,
    oilWet = false,
    wetLightAngle = 0,
    wetLightIntensity = 1,
    smudgePickup = 0.70,
    smudgeMix = 0.60,
    smudgeRadius = 0.55,
    smudgeCarry = 0.72,
    smudgeDilution = false,
    noiseScale = 1,
    edgeJitter = 0,
    edgeJitterSpacing = 45,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
  } = p;

  const N = W * H;
  const out = new Uint8Array(srcRgba.length);
  out.set(srcRgba);

  const { paintDist, nearestIdx, hasPaint } = computePaintEdgeField(srcRgba, W, H);
  if (!hasPaint) {
    return { rgba: out, smudgeMask: new Float32Array(N) };
  }

  const seedA = alphaMask ? new Float32Array(alphaMask) : null;
  const seedD = dryMask ? new Float32Array(dryMask) : null;
  const seedFx = flowX ? new Float32Array(flowX) : null;
  const seedFY = flowY ? new Float32Array(flowY) : null;
  const seedAlong = alongProg ? new Float32Array(alongProg) : null;

  const sd = chamfer(mask, W, H, 0);
  {
    const dOut = chamfer(mask, W, H, 1, seedA, seedD, seedFx, seedFY, seedAlong);
    for (let i = 0; i < N; i++) {
      sd[i] -= dOut[i];
    }
  }

  const dryN = clamp(dry, 0, 1);
  const edgeN = clamp(edge, 0, 1);
  const sp = clamp(spacing, 0.25, 2.5);
  const crv = clamp(curve, 0, 1);
  const masterOp = clamp(opacity, 0.05, 1);
  const pickupN = clamp(smudgePickup, 0.04, 1);
  const mixN = clamp(smudgeMix, 0.04, 1);
  const radN = clamp(smudgeRadius, 0.04, 1);
  const carryN = clamp(smudgeCarry, 0.04, 1);
  // Full-range continuous Wet-to-Dry curve (dry=0 -> 1.0 watery wet; dry=0.5 -> 0.39 creamy; dry=1.0 -> 0.04 dry tooth drag)
  const wetness = clamp(Math.pow(1 - dryN, 1.35), 0.04, 1);

  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  const bWidth = Math.max(1.2, bristleW * 0.48);

  const softRadius = clamp(Math.round(bandW * (0.04 + radN * 0.14 * (0.25 + 0.75 * wetness) + wetness * 0.11) + blur * 0.24), 1, 24);
  const softRgba = blurPremulRgba(srcRgba, W, H, softRadius);

  const maxSpread = clamp(
    bandW * (0.30 + wetness * 2.55) * (0.60 + 0.65 * carryN) * (0.85 + 0.15 / Math.sqrt(sp)),
    14,
    275
  );
  const lobeMargin = clamp(bandW * (0.20 + 0.44 * edgeN + 0.36 * wetness), 9, 78);
  const wobAmp = wobble > 0 ? wobble * 1.15 : 0;
  const resScale = clamp(Number.isFinite(noiseScale) ? noiseScale : 1, 0.75, 3.0);
  const jitCtx = createBrushEdgeJitter(edgeJitter, edgeJitterSpacing, bandW, resScale, seed);
  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const dryScaleN = clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300);
  const invPaperScale = 100 / texScale;
  const invDryScale = canvasTextureEnabled ? invPaperScale * (100 / dryScaleN) : 100 / dryScaleN;
  const texProf = getCanvasTextureProfile(canvasTextureEnabled);
  const softAA = clamp(1.8 + blur * 0.78 + wetness * 2.2, 1.5, 110);
  const blurNoiseN = blur > 0.5 ? clamp(edgeBlurNoise, 0, 1) : 0;

  const covBuf = new Float32Array(N);
  const bloomSdBuf = new Float32Array(N);
  const macroBuf = new Float32Array(N);
  const mesoBuf = new Float32Array(N);
  const capBuf = new Float32Array(N);
  const poolBuf = new Float32Array(N);

  let minAx = W - 1;
  let minAy = H - 1;
  let maxAx = 0;
  let maxAy = 0;

  for (let y = 0; y < H; y++) {
    const gy = oy + y;
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      const pDist = paintDist[i];
      if (!alphaMask && pDist > maxSpread + lobeMargin + jitCtx.outerPad) continue;
      const dStroke = sd[i];
      if (dStroke < -(lobeMargin + wobAmp + softAA + jitCtx.outerPad + 12)) continue;

      const gx = ox + x;
      const rx = gx * 0.8 - gy * 0.6;
      const ry = gx * 0.6 + gy * 0.8;

      let outX = cosP;
      let outY = sinP;
      const nIdx = nearestIdx[i];
      if (pDist > 0.5 && nIdx >= 0) {
        const nx = nIdx % W;
        const ny = (nIdx / W) | 0;
        const dx = x - nx;
        const dy = y - ny;
        const dLen = Math.sqrt(dx * dx + dy * dy) || 1;
        outX = dx / dLen;
        outY = dy / dLen;
      }

      const fx = seedFx ? seedFx[i] : cosP;
      const fy = seedFY ? seedFY[i] : sinP;
      const dirAlign = outX * fx + outY * fy;
      const spreadLimit =
        seedFx && pDist > 0.5
          ? maxSpread * (0.64 + 0.52 * clamp(dirAlign, -0.3, 1))
          : maxSpread;

      // Multi-scale organic cauliflower warp (zero Voronoi/cellular artifacts)
      const wx = (snoise(rx * 0.02, ry * 0.02, seed + 811) - 0.5) * lobeMargin * 1.15;
      const wy = (snoise(rx * 0.02, ry * 0.02, seed + 823) - 0.5) * lobeMargin * 1.15;
      const ux = gx + wx;
      const uy = gy + wy;

      const macro = snoise(ux * 0.03, uy * 0.03, seed + 839);
      const meso = snoise(ux * 0.075, uy * 0.075, seed + 853);
      const capillary = snoise(
        ux * 0.22 + outX * 0.14,
        uy * 0.22 + outY * 0.14,
        seed + 863
      );

      const poolRaw = macro * 0.56 + meso * 0.28 + capillary * 0.16;
      const poolMask = sstep(0.32, 0.72, poolRaw);

      const lobeShift =
        (macro - 0.5) * lobeMargin * 1.24 +
        (meso - 0.5) * (lobeMargin * 0.54) +
        (capillary - 0.5) * clamp(bandW * (0.14 + 0.18 * edgeN), 4, 16) +
        (wobAmp > 0 ? (snoise(rx * 0.048, ry * 0.048, seed + 877) - 0.5) * wobAmp * 1.3 : 0);

      let bloomSd: number;
      if (alphaMask) {
        bloomSd = dStroke + lobeShift * 0.52;
      } else {
        const strokeReach = dStroke + lobeMargin * 0.48;
        const paintReach = spreadLimit - pDist;
        bloomSd = Math.min(strokeReach, paintReach) + lobeShift;
      }
      let jitHole = 1;
      if (jitCtx.active) {
        const toothVal = samplePaperToothInv(gx, gy, invPaperScale, canvasTextureEnabled);
        computeBrushEdgeJitter(jitCtx, gx, gy, dStroke, fx, fy, clamp(Math.abs(dirAlign), 0.35, 1), toothVal);
        bloomSd += _jitShift;
        jitHole = _jitHole;
      }

      const localSoft = softAA * (1.55 - 0.95 * poolMask);
      const fAlpha = edgeFadeAlpha ? edgeFadeAlpha[i] : 0;
      const fMix = edgeFadeMix ? edgeFadeMix[i] : 0;
      if (bloomSd <= -localSoft && !(fMix > 0.001 && fAlpha > 0.004)) continue;

      let cov: number;
      if (alphaMask) {
        const baseEnv = sstep(-localSoft, localSoft * 0.55, bloomSd);
        const brushCore = sstep(0.015, 0.68, alphaMask[i]);
        cov = clamp(baseEnv * Math.max(brushCore, sstep(-localSoft * 0.45, 1.5, bloomSd) * 0.85), 0, 1);
      } else {
        cov = bloomSd <= -localSoft ? 0 : sstep(-localSoft, localSoft * 0.55, bloomSd);
      }
      if (jitHole < 0.999) cov *= jitHole;
      if (fMix > 0.001) {
        cov = clamp(cov * (1 - fMix) + fAlpha * fMix, 0, 1);
      }
      if (blurNoiseN > 0.005 && cov > 0.005 && cov < 0.995) {
        const grain =
          (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
          (vnoise(gx * 0.22, gy * 0.22, seed + 727) - 0.5) * 0.52;
        cov = clamp(cov + grain * blurNoiseN * 3.5 * cov * (1 - cov), 0, 1);
      }
      if (cov <= 0.005) continue;

      covBuf[i] = cov;
      bloomSdBuf[i] = bloomSd;
      macroBuf[i] = macro;
      mesoBuf[i] = meso;
      capBuf[i] = capillary;
      poolBuf[i] = poolMask;

      if (x < minAx) minAx = x;
      if (x > maxAx) maxAx = x;
      if (y < minAy) minAy = y;
      if (y > maxAy) maxAy = y;
    }
  }

  if (minAx > maxAx || minAy > maxAy) {
    return { rgba: out, smudgeMask: covBuf };
  }

  // Brush reservoir buffer seeded from canvas + pre-melted watercolor medium scaled cleanly by Wet-to-Dry
  const resR = new Float32Array(N);
  const resG = new Float32Array(N);
  const resB = new Float32Array(N);
  const resA = new Float32Array(N);
  const inv255 = 1 / 255;
  const meltW = clamp((0.10 + radN * 0.30) * (0.20 + 0.80 * wetness) + wetness * 0.20, 0.04, 0.72);
  const origW = 1 - meltW;

  for (let i = 0; i < N; i++) {
    const o4 = i * 4;
    const sa = srcRgba[o4 + 3] * inv255;
    const fa = softRgba[o4 + 3] * inv255;
    if (smudgeDilution) {
      const ca = sa * origW + fa * meltW;
      resA[i] = ca;
      if (ca > 0.002) {
        resR[i] = (srcRgba[o4] * sa * origW + softRgba[o4] * fa * meltW) / ca;
        resG[i] = (srcRgba[o4 + 1] * sa * origW + softRgba[o4 + 1] * fa * meltW) / ca;
        resB[i] = (srcRgba[o4 + 2] * sa * origW + softRgba[o4 + 2] * fa * meltW) / ca;
      }
    } else {
      // Undiluted smudge preserves full pigment opacity without pre-thinning painted areas
      resA[i] = sa;
      if (sa > 0.002) {
        const colorMelt = clamp(radN * 0.24 * wetness, 0, 0.32);
        const cDen = sa * (1 - colorMelt) + fa * colorMelt;
        if (cDen > 0.002) {
          resR[i] = (srcRgba[o4] * sa * (1 - colorMelt) + softRgba[o4] * fa * colorMelt) / cDen;
          resG[i] = (srcRgba[o4 + 1] * sa * (1 - colorMelt) + softRgba[o4 + 1] * fa * colorMelt) / cDen;
          resB[i] = (srcRgba[o4 + 2] * sa * (1 - colorMelt) + softRgba[o4 + 2] * fa * colorMelt) / cDen;
        } else {
          resR[i] = srcRgba[o4];
          resG[i] = srcRgba[o4 + 1];
          resB[i] = srcRgba[o4 + 2];
        }
      }
    }
  }

  // Strict upstream -> downstream pass so picked-up colors travel & mix into downstream pigments
  const { order, minS: wetMinS, invSpan: wetInvSpan } = buildDirectionalOrderBins(
    covBuf,
    seedAlong,
    W,
    ox,
    oy,
    minAx,
    maxAx,
    minAy,
    maxAy,
    cosP,
    sinP
  );

  const hopBase = clamp(bandW * (0.14 + radN * 0.22) * (0.85 + 0.15 / Math.sqrt(sp)), 2.8, 22.0);
  const meanTapPx = 1.24 * hopBase;
  const wetDragScale = 0.28 + wetness * 0.96;
  const carryReach = clamp(bandW * (0.36 + carryN * 1.50) * wetDragScale, 8, 150);
  const carryHalfLifePx = clamp(bandW * (0.52 + carryN * 4.4) * (0.24 + wetness * 0.96), 10, 520);
  const stepDecay = Math.exp(-meanTapPx / carryHalfLifePx);
  const latSpread = clamp(bandW * (0.08 + radN * 0.30) * (0.42 + 0.68 * wetness), 1.6, 26.0);
  const effectiveLen = Math.max(bandW * 1.4, strokeLen ?? bandW * 3);

  const hopTaps = [0.55, 1.0, 1.8, 3.0] as const;
  const hopWeights = [0.36, 0.32, 0.20, 0.12] as const;

  for (let idxPos = 0; idxPos < order.length; idxPos++) {
    const i = order[idxPos];
    const cov = covBuf[i];
    const y = (i / W) | 0;
    const x = i - y * W;
    const gy = oy + y;
    const gx = ox + x;

    const rx = gx * 0.8 - gy * 0.6;
    const ry = gx * 0.6 + gy * 0.8;
    const pDist = paintDist[i];
    const bloomSd = bloomSdBuf[i];
    const macro = macroBuf[i];
    const meso = mesoBuf[i];
    const cap = capBuf[i];
    const poolMask = poolBuf[i];

    const fx = seedFx ? seedFx[i] : 0;
    const fy = seedFY ? seedFY[i] : 0;
    const hasFlow = seedFx !== null && seedFY !== null && fx * fx + fy * fy > 0.04;
    let pullX = -(hasFlow ? fx : cosP);
    let pullY = -(hasFlow ? fy : sinP);

    const nIdx = nearestIdx[i];
    if (!alphaMask && pDist > 0.5 && nIdx >= 0) {
      const nx = nIdx % W;
      const ny = (nIdx / W) | 0;
      const toSrcX = (nx - x) / pDist;
      const toSrcY = (ny - y) / pDist;
      const blendBack = seedFx ? 0.45 : 0.72;
      pullX = pullX * (1 - blendBack) + toSrcX * blendBack;
      pullY = pullY * (1 - blendBack) + toSrcY * blendBack;
      const plen = Math.sqrt(pullX * pullX + pullY * pullY) || 1;
      pullX /= plen;
      pullY /= plen;
    }

    const perpX = -pullY;
    const perpY = pullX;

    const localDry = seedD ? clamp(seedD[i], 0, 1) : dryN;
    const localWet = clamp(Math.pow(1 - localDry, 1.25), 0.03, 1);
    const localCarryReach = seedD
      ? clamp(bandW * (0.28 + carryN * 1.25) * (0.22 + localWet * 1.05), 5, 130)
      : carryReach;
    const localHalfLifePx = seedD
      ? clamp(bandW * (0.42 + carryN * 3.4) * (0.16 + localWet * 1.08), 6, 420)
      : carryHalfLifePx;
    const localStepDecay = seedD ? Math.exp(-meanTapPx / localHalfLifePx) : stepDecay;
    const localLatSpread = seedD
      ? clamp(bandW * (0.06 + radN * 0.30) * (0.35 + 0.75 * localWet), 1.4, 28.0)
      : latSpread;

    const tooth = sampleDryToothInv(gx, gy, invDryScale, canvasTextureEnabled);
    const swirlA = (snoise(rx * 0.022, ry * 0.022, seed + 107) - 0.5) * 2;
    const swirlB = (snoise(rx * 0.033, ry * 0.033, seed + 223) - 0.5) * 2;
    const latDrift = swirlB * localLatSpread * (0.45 + 0.55 * crv);

    let upR = 0;
    let upG = 0;
    let upB = 0;
    let upA = 0;
    let upW = 0;
    let pigmentW = 0;

    for (let t = 0; t < hopTaps.length; t++) {
      const dBack = Math.min(localCarryReach, hopTaps[t] * hopBase) + swirlA * hopBase * 0.14;
      const sx = clamp(Math.round(x + pullX * dBack + perpX * latDrift * (0.45 + t * 0.2)), 0, W - 1);
      const sy = clamp(Math.round(y + pullY * dBack + perpY * latDrift * (0.45 + t * 0.2)), 0, H - 1);
      const sIdx = sy * W + sx;
      const w = hopWeights[t];
      const sa = resA[sIdx];
      upW += w;
      if (sa > 0.002) {
        pigmentW += w;
        upR += resR[sIdx] * sa * w;
        upG += resG[sIdx] * sa * w;
        upB += resB[sIdx] * sa * w;
        upA += sa * w;
      }
    }

    // Lateral cross-bristle fusion + gentle forward-neighbor mix for Lasso selection boundary blending
    const crossCount = !alphaMask ? 2 : 1;
    for (let c = 1; c <= crossCount; c++) {
      const latScale = c === 1 ? localLatSpread : localLatSpread * 1.85;
      for (let sgn = -1; sgn <= 1; sgn += 2) {
        const sx = clamp(Math.round(x + perpX * sgn * latScale + pullX * hopBase * (c === 1 ? 0.35 : -0.45)), 0, W - 1);
        const sy = clamp(Math.round(y + perpY * sgn * latScale + pullY * hopBase * (c === 1 ? 0.35 : -0.45)), 0, H - 1);
        const sIdx = sy * W + sx;
        const sa = resA[sIdx];
        if (sa <= 0.002 && covBuf[sIdx] <= 0.005) continue;
        const w = (0.16 + 0.16 * radN) * (c === 1 ? 1.0 : 0.55 * localWet);
        upW += w;
        if (sa > 0.002) {
          pigmentW += w;
          upR += resR[sIdx] * sa * w;
          upG += resG[sIdx] * sa * w;
          upB += resB[sIdx] * sa * w;
          upA += sa * w;
        }
      }
    }

    if (!alphaMask && upA <= 0.05 && nIdx >= 0) {
      const na = resA[nIdx];
      if (na > 0.002) {
        const w = 0.9;
        upW += w;
        pigmentW += w;
        upR += resR[nIdx] * na * w;
        upG += resG[nIdx] * na * w;
        upB += resB[nIdx] * na * w;
        upA += na * w;
      }
    }

    const o4 = i * 4;
    const origA = srcRgba[o4 + 3] * inv255;
    const carriedA = upW > 0 ? upA / upW : 0;
    const solidCarriedA = pigmentW > 0 ? upA / pigmentW : origA;
    if (carriedA <= 0.002 && origA <= 0.002) continue;

    // Continuous Wet-to-Dry resistance coupled to paper tooth for tactile dry scumble
    const dryToothBreak =
      localDry > 0.22
        ? sstep(localDry * 0.56 - 0.16, localDry * 0.56 + 0.14, tooth * 0.66 + meso * 0.34)
        : 1;
    const dryResist = clamp((0.28 + 0.72 * Math.pow(1 - localDry, 0.85)) * (0.46 + 0.54 * dryToothBreak), 0.20, 1);
    const pickupRate = clamp((0.26 + pickupN * 0.70) * (0.30 + 0.70 * localWet) * dryResist, 0.14, 0.96);
    const mixRate = clamp((0.22 + mixN * 0.74) * dryResist, 0.12, 0.95);

    const cR = upA > 0.002 ? clamp(upR / upA, 0, 255) : srcRgba[o4];
    const cG = upA > 0.002 ? clamp(upG / upA, 0, 255) : srcRgba[o4 + 1];
    const cB = upA > 0.002 ? clamp(upB / upA, 0, 255) : srcRgba[o4 + 2];

    let mixR = cR;
    let mixG = cG;
    let mixB = cB;

    const progVal = seedAlong ? seedAlong[i] : clamp((gx * cosP + gy * sinP - wetMinS) * wetInvSpan, 0, 1);
    const tailZone = sstep(0.68, 1.0, progVal);
    const outerZone = sstep(0.55, 0.05, cov);
    const edgeBlend = Math.max(tailZone * 0.80, outerZone * 0.72);
    const tailDeplete = (1 - progVal * (1 - carryN * 0.86) * (0.14 + 0.20 * localDry)) * (1 - tailZone * 0.35);

    if (origA > 0.03 && upA > 0.002) {
      const ratioA = smudgeDilution ? carriedA : solidCarriedA;
      const optMixT = clamp(
        (0.14 + mixRate * 0.80) *
          clamp(ratioA / Math.max(0.12, origA), smudgeDilution ? 0.32 : 0.55, 1.15) *
          (1 - edgeBlend * 0.42),
        0.06,
        0.95
      );
      const [kmR, kmG, kmB] = kmMixRgb(srcRgba[o4], srcRgba[o4 + 1], srcRgba[o4 + 2], cR, cG, cB, optMixT);
      mixR = kmR;
      mixG = kmG;
      mixB = kmB;
    } else if (origA > 0.03) {
      mixR = srcRgba[o4];
      mixG = srcRgba[o4 + 1];
      mixB = srcRgba[o4 + 2];
    }

    let newResA: number;
    let targetA: number;

    if (origA > 0.03) {
      const loadRate = clamp(pickupRate * (0.42 + 0.50 * cov), 0.14, 0.94);
      const decCarried = (smudgeDilution ? carriedA : solidCarriedA) * localStepDecay;
      newResA = clamp(decCarried + (origA - decCarried) * loadRate, 0, 1);
      const smudgeReplace = clamp(pickupRate * (0.48 + 0.38 * localWet), 0.12, 0.90);
      if (smudgeDilution) {
        targetA = clamp(
          origA * (1 - smudgeReplace) + Math.max(origA * 0.48, decCarried) * smudgeReplace,
          0,
          1
        );
      } else {
        targetA = clamp(
          Math.max(origA * 0.96, origA * (1 - smudgeReplace) + Math.max(origA, decCarried) * smudgeReplace),
          0,
          1
        );
      }
      if (cov > 0.06) {
        const resAbsorb = clamp(
          (0.06 + (1 - carryN) * 0.28 + localDry * 0.32) * (0.45 + 0.55 * pickupN),
          0.04,
          0.62
        );
        resR[i] = cR + (srcRgba[o4] - cR) * resAbsorb;
        resG[i] = cG + (srcRgba[o4 + 1] - cG) * resAbsorb;
        resB[i] = cB + (srcRgba[o4 + 2] - cB) * resAbsorb;
        resA[i] = smudgeDilution ? newResA : Math.max(origA * 0.95, newResA);
      }
    } else {
      const toothGrab = smudgeDilution ? 0.975 + 0.025 * tooth : 0.985 + 0.015 * tooth;
      newResA = clamp(carriedA * localStepDecay * toothGrab, 0, 1);
      const depositEff = smudgeDilution
        ? clamp((0.56 + pickupN * 0.34 + carryN * 0.12) * tailDeplete, 0.20, 1.0)
        : clamp((0.76 + pickupN * 0.24 + carryN * 0.14) * tailDeplete, 0.35, 1.0);
      targetA = smudgeDilution
        ? clamp(origA + (newResA * depositEff - origA) * 0.94, 0, 1)
        : clamp(newResA * depositEff, 0, 1);
      if (cov > 0.06) {
        resR[i] = mixR;
        resG[i] = mixG;
        resB[i] = mixB;
        resA[i] = newResA;
      }
    }

    // Backrun rims + watercolor cauliflower shading when Dilution is ON; rich undiluted pigment edge when OFF
    const ringW = clamp(1.8 + localWet * 2.8 + (cap - 0.5) * 1.4, 1.4, 5.4);
    let ringPrimary = 0;
    if (bloomSd >= -0.6 && bloomSd <= ringW * 2.2) {
      const rp = (bloomSd - ringW * 0.36) / (ringW * 0.52);
      ringPrimary = Math.exp(-rp * rp);
    }
    let ringSecondary = 0;
    if (bloomSd >= ringW * 1.8 && bloomSd <= ringW * 5.4) {
      const rs = (bloomSd - ringW * 3.3) / (ringW * 0.85);
      ringSecondary = Math.exp(-rs * rs) * 0.38 * poolMask;
    }
    const ringBreak = sstep(0.18, 0.74, meso * 0.55 + tooth * 0.45);
    const washFrontRim =
      targetA > 0.05 && targetA < 0.72
        ? sstep(0.05, 0.26, targetA) * sstep(0.72, 0.26, targetA) * (0.48 + 0.52 * meso)
        : 0;
    const edgeGain = pDist > 0.5 ? 1.0 : 0.62;
    const rawRingStrength = clamp(
      ((ringPrimary * (0.28 + 0.72 * poolMask) + ringSecondary) * (0.42 + 0.58 * ringBreak) * edgeGain +
        washFrontRim * 0.52) *
        (0.42 + 0.58 * edgeN) *
        (0.12 + 0.88 * localWet),
      0,
      1
    );
    const ringStrength = smudgeDilution ? rawRingStrength : rawRingStrength * 0.35;

    const distNorm = clamp(pDist / maxSpread, 0, 1);
    const interiorWash =
      smudgeDilution && pDist > 1.2
        ? sstep(0, ringW * 1.4, bloomSd) * (1 - ringStrength) * localWet
        : 0;

    let outR = mixR;
    let outG = mixG;
    let outB = mixB;
    if (ringStrength > 0.015 || interiorWash > 0.015) {
      const [hC, sC, lC] = rgb2hsl(mixR, mixG, mixB);
      const satBoost = 1 + 0.36 * ringStrength - 0.05 * interiorWash * (1 - poolMask * 0.5);
      const lightShift =
        -0.22 * ringStrength * lC +
        0.09 * interiorWash * (1 - lC) * distNorm * (1.0 - 0.35 * poolMask);
      const [rr, gg, bb] = hsl2rgb(
        hC,
        clamp(sC * satBoost + 0.08 * ringStrength, 0, 1),
        clamp(lC + lightShift, 0.04, 0.96)
      );
      outR = rr;
      outG = gg;
      outB = bb;
    }

    const valleySettle = (tooth - 0.5) * (smudgeDilution ? 0.12 + 0.14 * distNorm : 0.05 + 0.05 * distNorm);
    const granShift = 1 + valleySettle + (macro - 0.5) * (smudgeDilution ? 0.06 : 0.03);
    const finalR = clamp(Math.round(outR * granShift), 0, 255);
    const finalG = clamp(Math.round(outG * granShift), 0, 255);
    const finalB = clamp(Math.round(outB * granShift), 0, 255);

    const toothAlpha =
      smudgeDilution && pDist > 0.5 ? clamp(0.84 + 0.22 * tooth, 0.72, 1.05) : 1.0;
    const ringAlpha = Math.max(targetA, Math.min(0.95, targetA * (0.86 + 0.18 * poolMask)));
    const bloomOutA = smudgeDilution
      ? clamp(
          (targetA + (ringAlpha - targetA) * ringStrength * 0.55) * toothAlpha * (1 - localDry * 0.06),
          0,
          1
        )
      : clamp(targetA + (ringAlpha - targetA) * ringStrength * 0.35, 0, 1);

    const dryCovScale = localDry > 0.22 ? 1 - localDry * 0.48 * (1 - dryToothBreak) : 1;
    const pOp = opMask ? opMask[i] : 1;
    const covEdge = clamp(Math.pow(cov, 0.68), 0, 1);
    const mixStr = clamp(
      (cov * 0.62 + covEdge * 0.38) *
        (1 - tailZone * 0.40) *
        dryCovScale *
        pOp *
        masterOp *
        (0.76 + 0.24 * Math.max(mixN, pickupN)) *
        dryResist,
      0,
      1
    );
    const outA = origA + (bloomOutA - origA) * mixStr;

    if (outA <= 0.002) {
      out[o4] = 0;
      out[o4 + 1] = 0;
      out[o4 + 2] = 0;
      out[o4 + 3] = 0;
      continue;
    }

    if (origA <= 0.002) {
      out[o4] = finalR;
      out[o4 + 1] = finalG;
      out[o4 + 2] = finalB;
      out[o4 + 3] = clamp(Math.round(outA * 255), 0, 255);
    } else {
      const origPreR = srcRgba[o4] * origA;
      const origPreG = srcRgba[o4 + 1] * origA;
      const origPreB = srcRgba[o4 + 2] * origA;
      const mixPreR = finalR * bloomOutA;
      const mixPreG = finalG * bloomOutA;
      const mixPreB = finalB * bloomOutA;

      out[o4] = clamp(Math.round((origPreR + (mixPreR - origPreR) * mixStr) / outA), 0, 255);
      out[o4 + 1] = clamp(Math.round((origPreG + (mixPreG - origPreG) * mixStr) / outA), 0, 255);
      out[o4 + 2] = clamp(Math.round((origPreB + (mixPreB - origPreB) * mixStr) / outA), 0, 255);
      out[o4 + 3] = clamp(Math.round(outA * 255), 0, 255);
    }
  }

  const lightInt = clamp(Number.isFinite(wetLightIntensity) ? wetLightIntensity : 1, 0, 2.5);
  if (oilWet && lightInt > 0.004) {
    const sHeight = new Float32Array(N);
    const lipSpan = clamp(bandW * 0.065, 1.5, 3.2);
    const hairScale = 1 / Math.max(1.4, bWidth * 0.85);
    for (let y = minAy; y <= maxAy; y++) {
      const gy = oy + y;
      const row = y * W;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        const cov = covBuf[i];
        const a = out[i * 4 + 3];
        if (cov <= 0.02 || a <= 8) continue;
        const gx = ox + x;
        const sCoord = gx * cosP + gy * sinP;
        const tCoord = -gx * sinP + gy * cosP;
        const hairPrimary = snoise(tCoord * hairScale, sCoord * 0.016, seed + 613);
        const tooth = samplePaperToothInv(gx, gy, invPaperScale, canvasTextureEnabled);
        const bevel = sstep(-1.0, lipSpan, bloomSdBuf[i]);
        sHeight[i] = (0.2 + hairPrimary * 0.45 + tooth * 0.25 * texProf.reliefScale) * bevel * cov * (a / 255);
      }
    }
    const { lx, ly, lz, hx, hy, hz } = computeUnifiedWetLight(wetLightAngle);
    const wetSheen = 0.28 + 0.72 * (1 - dryN);
    const relief = clamp(2.0 + bandW * 0.015, 2.0, 3.2);
    const shadeScale = (0.25 + 0.75 * lightInt) * (0.65 + 0.35 * (1 - dryN));
    const specCap = clamp((lightInt <= 1 ? 0.42 * lightInt : 0.42 + (lightInt - 1) * 0.22) * wetSheen, 0, 0.72);
    for (let y = minAy; y <= maxAy; y++) {
      const row = y * W;
      const yU = y > 0 ? (y - 1) * W : row;
      const yD = y < H - 1 ? (y + 1) * W : row;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        if (covBuf[i] <= 0.02 || out[i * 4 + 3] <= 8) continue;
        const hC = sHeight[i];
        const hL = x > 0 ? sHeight[i - 1] : hC * 0.5;
        const hR = x < W - 1 ? sHeight[i + 1] : hC * 0.5;
        const hU = sHeight[yU + x];
        const hD = sHeight[yD + x];
        const nx = (hL - hR) * relief;
        const ny = (hU - hD) * relief;
        const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const nDotL = (nx * lx + ny * ly + lz) * invLen;
        const nDotH = (nx * hx + ny * hy + hz) * invLen;
        const shade = clamp(1 + (-0.06 + 0.12 * nDotL) * shadeScale, 0.84, 1.10);
        let spec = 0;
        if (nDotH > 0.42) {
          const p2 = nDotH * nDotH;
          const p8 = p2 * p2 * p2 * p2;
          spec = clamp(p8 * 0.22 * lightInt, 0, specCap);
        }
        const o4 = i * 4;
        const r0 = clamp(out[o4] * shade, 0, 255);
        const g0 = clamp(out[o4 + 1] * shade, 0, 255);
        const b0 = clamp(out[o4 + 2] * shade, 0, 255);
        out[o4] = clamp(Math.round(r0 + (244 - r0) * spec), 0, 255);
        out[o4 + 1] = clamp(Math.round(g0 + (246 - g0) * spec), 0, 255);
        out[o4 + 2] = clamp(Math.round(b0 + (243 - b0) * spec), 0, 255);
      }
    }
  }

  return { rgba: out, smudgeMask: covBuf };
}

/**
 * Ultra-Realistic Impasto Oil Smudge Engine:
 * - Physical hog-bristle clumped furrows, raked/forked outer prongs, and pushed border paint lips
 * - Multi-ribbon differential bristle carry: bristle ridges streak pure carried oil pigment far while
 *   bristle valleys dig deep into underlying canvas paint for authentic streaky marbling
 * - Subtractive 6-band Kubelka-Munk optical pigment mixing across adjacent oil colors
 * - Dry canvas-weave scumble breakup when pulling across bare canvas
 * - Tactile 3D impasto relief shading & oil sheen / wet-light response
 */
function oilSmudgePaint(p: SmudgeParams): SmudgeResult {
  const {
    srcRgba,
    mask,
    alphaMask = null,
    opMask = null,
    edgeFadeAlpha = null,
    edgeFadeMix = null,
    dryMask = null,
    flowX = null,
    flowY = null,
    acrossDist = null,
    alongProg = null,
    strokeLen,
    W,
    H,
    ox,
    oy,
    bandW,
    bristleW,
    edge,
    dry,
    blur = 0,
    edgeBlurNoise = 0,
    wobble = 0,
    spacing = 1,
    curve = 0.25,
    opacity = 1,
    phi,
    seed,
    oilWet = false,
    globalCanvasWet = false,
    wetLightAngle = 0,
    wetLightIntensity = 1,
    bristleVar = 0.38,
    oilBristleStyle = 'hogFlat',
    smudgePickup = 0.70,
    smudgeMix = 0.60,
    smudgeRadius = 0.55,
    smudgeCarry = 0.72,
    smudgeDilution = false,
    noiseScale = 1,
    edgeJitter = 0,
    edgeJitterSpacing = 45,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
  } = p;

  const N = W * H;
  const seedA = alphaMask ? new Float32Array(alphaMask) : null;
  const seedD = dryMask ? new Float32Array(dryMask) : null;
  const seedFx = flowX ? new Float32Array(flowX) : null;
  const seedFy = flowY ? new Float32Array(flowY) : null;
  const seedAlong = alongProg ? new Float32Array(alongProg) : null;
  const seedAcross = acrossDist ? new Float32Array(acrossDist) : null;
  const sd = chamfer(mask, W, H, 0);
  {
    const dOut = chamfer(mask, W, H, 1, seedA, seedD, seedFx, seedFy, seedAlong, seedAcross);
    for (let i = 0; i < N; i++) {
      sd[i] -= dOut[i];
    }
  }

  const baseDryN = clamp(dry, 0, 1);
  const edgeN = clamp(edge, 0, 1);
  const sp = clamp(spacing, 0.25, 2.5);
  const crv = clamp(curve, 0, 1);
  const masterOp = clamp(opacity, 0.05, 1);
  const pickupN = clamp(smudgePickup, 0.04, 1);
  const mixN = clamp(smudgeMix, 0.02, 1);
  const radN = clamp(smudgeRadius, 0.04, 1);
  const carryN = clamp(smudgeCarry, 0.04, 1);
  const bVar = clamp(bristleVar, 0, 1);

  const isFilbert = oilBristleStyle === 'filbert';
  const isBright = oilBristleStyle === 'bright';
  const isRake = oilBristleStyle === 'rake';
  const isSable = oilBristleStyle === 'sable';
  const isScumble = oilBristleStyle === 'scumble';
  const isDagger = oilBristleStyle === 'dagger';
  const isKnife = oilBristleStyle === 'knife';

  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  const bWidthBase = Math.max(1.4, bristleW * 0.54);
  const bWidth = isSable
    ? Math.max(0.85, bWidthBase * 0.52)
    : isRake
    ? Math.max(2.0, bWidthBase * 1.45)
    : isKnife
    ? Math.max(3.2, bWidthBase * 2.15)
    : isBright
    ? Math.max(1.6, bWidthBase * 1.12)
    : bWidthBase;
  const bFreq = clamp(bandW / bWidth, isKnife ? 4 : 7, isSable ? 56 : 36);
  const effectiveLen = Math.max(bandW * 1.6, strokeLen ?? bandW * 3.2);

  const resScale = clamp(Number.isFinite(noiseScale) ? noiseScale : 1, 0.75, 3.0);
  const jitCtx = createBrushEdgeJitter(edgeJitter, edgeJitterSpacing, bandW, resScale, seed);
  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const dryScaleN = clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300);
  const invPaperScale = 100 / texScale;
  const invDryScale = canvasTextureEnabled ? invPaperScale * (100 / dryScaleN) : 100 / dryScaleN;
  const texProf = getCanvasTextureProfile(canvasTextureEnabled);

  const feather = isKnife
    ? Math.max(2.6, blur * 0.72 + bandW * 0.08)
    : Math.max(4.5, blur * 0.92 + bandW * 0.15);
  const blurSoftN = blur > 0.5 ? clamp(blur / 100, 0, 1) : 0;
  const blurNoiseN = blur > 0.5 ? clamp(edgeBlurNoise, 0, 1) : 0;
  const wobAmp = wobble > 0 ? wobble * (isKnife ? 0.55 : 1.05) : 0;
  const bristleFringe = isKnife
    ? Math.max(3, bandW * (0.06 + 0.14 * edgeN))
    : isSable
    ? Math.max(5, bandW * (0.14 + 0.22 * edgeN))
    : isRake || isScumble
    ? Math.max(10, bandW * (0.34 + 0.48 * edgeN))
    : Math.max(8, bandW * (0.24 + 0.42 * edgeN));

  const covBuf = new Float32Array(N);
  const hairPriBuf = new Float32Array(N);
  const sHeight = new Float32Array(N);
  const bPosBuf = new Float32Array(N);

  let minAx = W - 1;
  let minAy = H - 1;
  let maxAx = 0;
  let maxAy = 0;

  const hasAcross = acrossDist !== null;
  const hasAlong = alongProg !== null;

  for (let y = 0; y < H; y++) {
    const gy = oy + y;
    const row = y * W;
    const ym = y > 1 ? y - 2 : 0;
    const yp = y < H - 2 ? y + 2 : H - 1;

    for (let x = 0; x < W; x++) {
      const gx = ox + x;
      const i = row + x;
      const sBase = sd[i];
      const fAlpha = edgeFadeAlpha ? edgeFadeAlpha[i] : 0;
      const fMix = edgeFadeMix ? edgeFadeMix[i] : 0;

      let dVal = sBase;
      if (dVal < -feather - wobAmp - bristleFringe - jitCtx.outerPad - 4 && !(fMix > 0.001 && fAlpha > 0.004)) {
        continue;
      }

      const rx = gx * 0.8 - gy * 0.6;
      const ry = gx * 0.6 + gy * 0.8;

      if (wobAmp > 0) {
        const wn =
          (snoise(rx * 0.044, ry * 0.044, seed + 501) - 0.5) * 1.35 +
          (snoise(gx * 0.14, gy * 0.14, seed + 509) - 0.5) * 0.65;
        dVal += wn * wobAmp;
      }

      const fx = seedFx ? seedFx[i] : 0;
      const fy = seedFy ? seedFy[i] : 0;
      const hasFlow = seedFx !== null && seedFy !== null && fx * fx + fy * fy > 0.04;
      const ux = hasFlow ? fx : cosP;
      const uy = hasFlow ? fy : sinP;

      const sCoord = gx * ux + gy * uy;
      const tCoord = -gx * uy + gy * ux;
      const prog = seedAlong ? seedAlong[i] : clamp((gx * cosP + gy * sinP) / effectiveLen, 0, 1);
      const sArc = hasAcross && hasAlong ? prog * effectiveLen : sCoord;

      const uRaw = seedAcross
        ? seedAcross[i]
        : clamp(tCoord / Math.max(10, bandW * 0.62), -1, 1);
      const absU = uRaw < 0 ? -uRaw : uRaw;
      const uJit =
        (snoise(uRaw * 3.2, sArc * 0.012, seed + 17) - 0.5) * (isKnife ? 0.03 : isSable ? 0.06 : 0.10 + 0.08 * crv) +
        (snoise(gx * 0.025, gy * 0.025, seed + 23) - 0.5) * (isKnife ? 0.01 : 0.04);
      const bPos = (uRaw + uJit) * bFreq * 0.56 + (hasAcross ? 0 : (tCoord / (bWidth * 1.15)) * 0.35);

      const clumpRaw = snoise(bPos * 0.56, sArc * 0.0052, seed + 41);
      const tuftRaw = snoise(bPos * 1.48 + clumpRaw * 0.74, sArc * 0.0085, seed + 67);
      const microHair = snoise(bPos * 3.45 + tuftRaw * 0.90, sArc * 0.022, seed + 97);
      const foldRipple = snoise(sArc * 0.072 + tuftRaw * 1.40, bPos * 0.34, seed + 211);

      const tDiff = tuftRaw * 2 - 1;
      const rMainLin = 1 - (tDiff < 0 ? -tDiff : tDiff);
      const ridgeMain = sstep(0.10, 0.88, rMainLin * (1.66 - 0.66 * rMainLin));
      const mDiff = microHair * 2 - 1;
      const rFineLin = 1 - (mDiff < 0 ? -mDiff : mDiff);
      const ridgeFine = rFineLin * (1.44 - 0.44 * rFineLin);

      let hairPrimary = clamp(clumpRaw * 0.32 + ridgeMain * 0.50 + ridgeFine * 0.18, 0, 1);
      if (isKnife) {
        const bladeChatter = snoise(sArc * 0.13, uRaw * 2.2, seed + 271);
        hairPrimary = clamp(0.76 + (clumpRaw - 0.5) * 0.18 + (bladeChatter - 0.5) * 0.24, 0, 1);
      } else if (isSable) {
        hairPrimary = clamp(0.56 + ridgeFine * 0.24 + tuftRaw * 0.20, 0, 1);
      } else if (isRake) {
        const tineWave = Math.sin(bPos * 1.42 + clumpRaw * 0.65);
        hairPrimary = clamp(sstep(-0.22, 0.78, tineWave) * 0.84 + ridgeFine * 0.16, 0, 1);
      } else if (isDagger) {
        const edgeGrad = clamp((uRaw + 1) * 0.5, 0, 1);
        hairPrimary = clamp(hairPrimary * (0.68 + 0.42 * edgeGrad), 0, 1);
      }

      const tooth = sampleDryToothInv(gx, gy, invDryScale, canvasTextureEnabled);
      const effToothCov = clamp(0.5 + (tooth - 0.5) * texProf.dryCatchGain, 0, 1);
      const rawLocalDry = seedD ? clamp(seedD[i], 0, 1) : baseDryN;
      const localDry = rawLocalDry;

      // Smooth longitudinal bristle-aligned outer tracks & end prongs
      const xmN = x > 1 ? x - 2 : 0;
      const xpN = x < W - 2 ? x + 2 : W - 1;
      const nxSd = sd[row + xpN] - sd[row + xmN];
      const nySd = sd[yp * W + x] - sd[ym * W + x];
      const ddSd = nxSd * ux + nySd * uy;
      const endAlign = Math.sqrt((ddSd * ddSd) / (nxSd * nxSd + nySd * nySd + 1e-6));

      const bTrack = snoise(bPos * 0.95, sArc * 0.0032, seed + 521);
      const bStrand = snoise(bPos * 2.35, sArc * 0.0065, seed + 541);
      dVal += (bTrack * 0.50 + ridgeMain * 0.34 + bStrand * 0.16 - 0.35) * bristleFringe * (0.48 + 1.02 * endAlign);

      let jitHole = 1;
      if (jitCtx.active) {
        computeBrushEdgeJitter(jitCtx, gx, gy, sBase, ux, uy, endAlign, tooth);
        dVal += _jitShift;
        jitHole = _jitHole;
      }

      if (blurNoiseN > 0.005) {
        dVal +=
          (vnoise(gx * 0.09, gy * 0.09, seed + 701) - 0.5) * feather * 0.42 * blurNoiseN +
          (hash(gx, gy, seed + 709) - 0.5) * Math.min(feather * 0.32, 14) * blurNoiseN;
      }

      const rawCov = dVal < -feather - 4 ? 0 : sstep(-feather, 2.0, dVal);
      const pAlpha = opMask
        ? 1
        : alphaMask
        ? mask[i]
          ? clamp(alphaMask[i], 0, 1)
          : clamp((seedA ? seedA[i] : 0) * 3.0, 0.25, 1)
        : 1;

      const sideRagged = hasAcross
        ? sstep(isFilbert ? 0.54 : 0.68, 1.04, absU) * (isKnife ? 0.06 : isSable ? 0.14 : 0.14 + 0.26 * edgeN)
        : sstep(0.0, feather * 0.9, -sBase) * (isKnife ? 0.05 : 0.12 + 0.24 * edgeN);
      const tailBreak = hasAlong && prog > 0.78 ? ((prog - 0.78) / 0.22) * 0.34 * clamp(0.24 + localDry * 0.76, 0, 1) : 0;
      const scumbleBoost = isScumble ? 0.42 : isRake ? 0.14 : isKnife || isSable ? -0.18 : 0;
      const dryScumble =
        localDry + scumbleBoost > 0.22
          ? (1 - effToothCov) * clamp(localDry + scumbleBoost - 0.22, 0, 0.9) * (canvasTextureEnabled ? 0.82 : 0.66)
          : 0;
      const forkCut = clamp(
        localDry * 0.34 + tailBreak + sideRagged + dryScumble + (isRake ? 0.32 : isScumble ? 0.26 : isSable ? -0.16 : isKnife ? -0.24 : 0),
        0,
        0.90
      );
      let bristleMask = sstep(
        forkCut * 0.42 - 0.14,
        forkCut * 0.42 + 0.18,
        hairPrimary * 0.64 + tuftRaw * 0.36
      );
      if (isSable || isKnife) {
        bristleMask = Math.max(bristleMask, isKnife ? 0.92 : 0.86);
      }

      const crownMod = isFilbert && hasAcross
        ? sstep(1.0, 0.18, absU) * 0.22 + 0.78
        : isDagger && hasAcross
        ? 0.72 + 0.28 * clamp((uRaw + 1) * 0.5, 0, 1)
        : 1;
      let cov = rawCov * pAlpha * bristleMask * jitHole * crownMod;
      if (blurSoftN > 0.005) {
        cov = Math.pow(cov, 1 + blurSoftN * 0.95);
        if (blurNoiseN > 0.005 && cov > 0.005 && cov < 0.995) {
          const grain =
            (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
            (vnoise(gx * 0.22, gy * 0.22, seed + 727) - 0.5) * 0.52;
          cov = clamp(cov + grain * blurNoiseN * 3.5 * cov * (1 - cov), 0, 1);
        }
      }
      if (fMix > 0.001) {
        cov = clamp(cov * (1 - fMix) + fAlpha * fMix, 0, 1);
      }

      if (cov <= 0.005) continue;

      // Sculpted oil impasto ridge + pushed side/border paint lip height
      let rimBead = 0;
      const rimGain = isKnife ? 1.55 : isBright ? 1.38 : isSable ? 0.25 : isFilbert ? 0.55 : 1.0;
      if (hasAcross) {
        const rimSide = uRaw >= 0 ? 3.7 : 8.9;
        const rimCenter = (isDagger ? 0.84 : 0.80) + (snoise(rimSide, sArc * 0.024, seed + 149) - 0.5) * 0.14;
        const rimBlob = sstep(0.20, 0.86, snoise(uRaw * 4.2 + 1.7, sArc * 0.032, seed + 163));
        const rimDist = (absU - rimCenter) / 0.12;
        if (rimDist * rimDist < 6) {
          const daggerSide = isDagger ? (uRaw > 0 ? 1.35 : 0.35) : 1;
          rimBead = Math.exp(-(rimDist * rimDist)) * (0.20 + 0.55 * rimBlob) * rimGain * daggerSide;
        }
      } else {
        const lipZone = clamp(bandW * 0.10, 2.5, 11);
        const rimDist = (sBase - lipZone * 0.55) / (lipZone * 0.45);
        if (rimDist * rimDist < 5.5) {
          const rimBlob = sstep(0.20, 0.84, snoise(gx * 0.065, gy * 0.065, seed + 163));
          rimBead = Math.exp(-(rimDist * rimDist)) * (0.18 + 0.48 * rimBlob) * rimGain;
        }
      }

      const centerBody = hasAcross ? Math.sqrt(Math.max(0, 1 - absU * absU * 0.52)) : sstep(-1.0, clamp(bandW * 0.08, 2.0, 5.0), sBase);
      const edgeBevel = sstep(0.03, 0.40, rawCov * pAlpha);
      const ridgeH =
        (isKnife
          ? centerBody * 0.42 + hairPrimary * 0.24 + rimBead + tooth * 0.05
          : isSable
          ? centerBody * 0.28 + ridgeFine * 0.14 + rimBead * 0.5 + tooth * 0.04
          : centerBody * 0.30 +
            clumpRaw * 0.28 +
            ridgeMain * (isBright ? 0.58 : 0.48) +
            ridgeFine * 0.16 +
            (foldRipple - 0.5) * 0.18 +
            rimBead +
            tooth * 0.09) *
        edgeBevel *
        (0.55 + 0.45 * bristleMask);

      covBuf[i] = cov;
      hairPriBuf[i] = hairPrimary;
      sHeight[i] = Math.max(0, ridgeH);
      bPosBuf[i] = bPos;

      if (x < minAx) minAx = x;
      if (x > maxAx) maxAx = x;
      if (y < minAy) minAy = y;
      if (y > maxAy) maxAy = y;
    }
  }

  const out = new Uint8Array(srcRgba.length);
  out.set(srcRgba);
  if (minAx > maxAx || minAy > maxAy) {
    return { rgba: out, smudgeMask: covBuf };
  }

  // Working pigment reservoir seeded from existing canvas pixels
  const resR = new Float32Array(N);
  const resG = new Float32Array(N);
  const resB = new Float32Array(N);
  const resA = new Float32Array(N);
  const inv255 = 1 / 255;
  for (let i = 0; i < N; i++) {
    const o4 = i * 4;
    resR[i] = srcRgba[o4];
    resG[i] = srcRgba[o4 + 1];
    resB[i] = srcRgba[o4 + 2];
    resA[i] = srcRgba[o4 + 3] * inv255;
  }

  const { order, minS: oilMinS, invSpan: oilInvSpan } = buildDirectionalOrderBins(
    covBuf,
    seedAlong,
    W,
    ox,
    oy,
    minAx,
    maxAx,
    minAy,
    maxAy,
    cosP,
    sinP
  );

  // Authentic buttery oil carry & wet-on-wet displacement physics
  const effBaseDryN = baseDryN;
  const styleCarryMul = isKnife ? 1.45 : isBright ? 1.25 : isRake ? 1.15 : isSable ? 1.05 : isScumble ? 0.65 : 1.0;
  const hopBase = clamp(bandW * (0.12 + radN * 0.16) * (0.88 + 0.12 / Math.sqrt(sp)), 2.8, 17.0);
  const meanTapPx = 0.86 * hopBase;
  const wetDragScale = 0.34 + Math.pow(1 - effBaseDryN, 0.88) * 1.12;
  const reach = clamp(bandW * (0.50 + carryN * 1.45) * wetDragScale * styleCarryMul, 10, 190);
  const carryHalfLifePx = clamp(
    (72 + Math.pow(carryN, 1.72) * 3200) * (0.30 + Math.pow(1 - effBaseDryN, 0.88) * 1.10) * styleCarryMul,
    40,
    4800
  );
  const stepDecay = Math.exp(-meanTapPx / carryHalfLifePx);
  // Restrained lateral mixing across adjacent bristle tracks so blended hues stay vivid & clean
  const latMixRadius = clamp(
    bWidth * (0.30 + radN * (isSable || isFilbert ? 1.35 : isKnife ? 0.45 : 0.92)) * (0.50 + 0.58 * (1 - effBaseDryN)),
    0.8,
    10.5
  );

  const hopFracs = [0.42, 0.86, 1.40] as const;
  const hopWeights = [0.54, 0.31, 0.15] as const;
  const carryBaseHl = 72 + Math.pow(carryN, 1.72) * 3200;
  const baseDryResistFactor = 0.32 + 0.68 * Math.pow(1 - baseDryN, 0.76);

  for (let idxPos = 0; idxPos < order.length; idxPos++) {
    const i = order[idxPos];
    const cov = covBuf[i];
    const y = (i / W) | 0;
    const x = i - y * W;
    const gy = oy + y;
    const gx = ox + x;

    const fx = seedFx ? seedFx[i] : 0;
    const fy = seedFy ? seedFy[i] : 0;
    const hasFlow = seedFx !== null && seedFy !== null && fx * fx + fy * fy > 0.04;
    const ux = hasFlow ? fx : cosP;
    const uy = hasFlow ? fy : sinP;
    const vx = -uy;
    const vy = ux;

    const sCoord = gx * ux + gy * uy;
    const bPos = bPosBuf[i];
    const hairPri = hairPriBuf[i];

    // Per-bristle filament carry & mix identity (multi-ribbon oil streaks)
    const bristleCarrier = snoise(bPos * 1.18, sCoord * 0.0024, seed + 31);
    const bristleJitter = snoise(bPos * 2.65, sCoord * 0.014, seed + 71) - 0.5;
    const swirlS = snoise(gx * 0.022, gy * 0.022, seed + 101) - 0.5;
    const swirlT = snoise(gx * 0.026, gy * 0.026, seed + 211) - 0.5;

    const rawLocalDry = seedD ? clamp(seedD[i], 0, 1) : baseDryN;
    const localDry = rawLocalDry;
    const localWet = 1 - localDry;
    const localHalfLifePx = seedD
      ? clamp(carryBaseHl * (0.20 + Math.pow(localWet, 0.88) * 1.20) * styleCarryMul, 32, 4800)
      : carryHalfLifePx;
    const localStepDecay = seedD ? Math.exp(-meanTapPx / localHalfLifePx) : stepDecay;
    const localReach = seedD
      ? clamp(bandW * (0.50 + carryN * 1.45) * (0.24 + Math.pow(localWet, 0.88) * 1.16) * styleCarryMul, 8, 195)
      : reach;
    const localLatRadius = seedD
      ? clamp(bWidth * (0.30 + radN * (isSable || isFilbert ? 1.35 : isKnife ? 0.45 : 0.92)) * (0.40 + 0.68 * localWet), 0.7, 11.0)
      : latMixRadius;

    const tooth = sampleDryToothInv(gx, gy, invDryScale, canvasTextureEnabled);
    const effTooth = 0.5 + (tooth - 0.5) * texProf.dryCatchGain;
    const dryToothScumble =
      localDry > 0.22
        ? sstep(localDry * 0.56 - 0.16, localDry * 0.56 + 0.15, effTooth * 0.64 + hairPri * 0.36)
        : 1;
    const dryResistFactor = seedD
      ? 0.32 + 0.68 * Math.pow(localWet, 0.76)
      : baseDryResistFactor;
    const dryResist = clamp(
      dryResistFactor * (0.52 + 0.48 * dryToothScumble),
      0.22,
      1
    );

    let upR = 0;
    let upG = 0;
    let upB = 0;
    let upA = 0;
    let upW = 0;
    let pigmentW = 0;

    // Sample cleanly along streamline trajectory using bilinear advection so pixels physically move without mushy blur
    const reachMod = 0.82 + bristleCarrier * 0.42;
    for (let t = 0; t < hopFracs.length; t++) {
      const stepBack = clamp(
        (hopFracs[t] * hopBase + bristleJitter * hopBase * 0.28 + swirlS * hopBase * 0.16) * reachMod,
        1.2,
        localReach
      );
      const tOff =
        swirlT * localLatRadius * (isKnife ? 0.12 : isSable ? 0.42 : 0.26 + 0.38 * (1 - hairPri)) +
        bristleJitter * bWidth * (isKnife ? 0.06 : 0.16 + 0.24 * crv);
      const fxPos = clamp(x - ux * stepBack + vx * tOff, 0, W - 1.001);
      const fyPos = clamp(y - uy * stepBack + vy * tOff, 0, H - 1.001);
      const x0 = fxPos | 0;
      const y0 = fyPos | 0;
      const x1 = x0 + 1 < W ? x0 + 1 : x0;
      const y1 = y0 + 1 < H ? y0 + 1 : y0;
      const tx = fxPos - x0;
      const ty = fyPos - y0;
      const i00 = y0 * W + x0;
      const i10 = y0 * W + x1;
      const i01 = y1 * W + x0;
      const i11 = y1 * W + x1;
      const a00 = resA[i00];
      const a10 = resA[i10];
      const a01 = resA[i01];
      const a11 = resA[i11];
      const bw00 = (1 - tx) * (1 - ty);
      const bw10 = tx * (1 - ty);
      const bw01 = (1 - tx) * ty;
      const bw11 = tx * ty;
      const tapA = a00 * bw00 + a10 * bw10 + a01 * bw01 + a11 * bw11;
      const w = hopWeights[t];
      upW += w;
      const pigSum =
        (a00 > 0.02 ? a00 * bw00 : 0) +
        (a10 > 0.02 ? a10 * bw10 : 0) +
        (a01 > 0.02 ? a01 * bw01 : 0) +
        (a11 > 0.02 ? a11 * bw11 : 0);
      if (pigSum > 0.004) {
        const sr =
          ((a00 > 0.02 ? resR[i00] * a00 * bw00 : 0) +
            (a10 > 0.02 ? resR[i10] * a10 * bw10 : 0) +
            (a01 > 0.02 ? resR[i01] * a01 * bw01 : 0) +
            (a11 > 0.02 ? resR[i11] * a11 * bw11 : 0)) /
          pigSum;
        const sg =
          ((a00 > 0.02 ? resG[i00] * a00 * bw00 : 0) +
            (a10 > 0.02 ? resG[i10] * a10 * bw10 : 0) +
            (a01 > 0.02 ? resG[i01] * a01 * bw01 : 0) +
            (a11 > 0.02 ? resG[i11] * a11 * bw11 : 0)) /
          pigSum;
        const sb =
          ((a00 > 0.02 ? resB[i00] * a00 * bw00 : 0) +
            (a10 > 0.02 ? resB[i10] * a10 * bw10 : 0) +
            (a01 > 0.02 ? resB[i01] * a01 * bw01 : 0) +
            (a11 > 0.02 ? resB[i11] * a11 * bw11 : 0)) /
          pigSum;
        pigmentW += w;
        upR += sr * tapA * w;
        upG += sg * tapA * w;
        upB += sb * tapA * w;
        upA += tapA * w;
      }
    }

    // Restrained lateral blending across neighboring filaments (stronger for Filbert/Sable, minimal for Knife/Rake)
    const styleLatMul = isSable || isFilbert ? 1.5 : isKnife ? 0.3 : isRake ? 0.5 : 1.0;
    const crossWBase = (0.025 + 0.09 * radN * mixN) * styleLatMul * (1.08 - 0.65 * hairPri);
    if (crossWBase > 0.004) {
      for (let sgn = -1; sgn <= 1; sgn += 2) {
        const sx = clamp(Math.round(x + vx * sgn * localLatRadius - ux * hopBase * 0.38), 0, W - 1);
        const sy = clamp(Math.round(y + vy * sgn * localLatRadius - uy * hopBase * 0.38), 0, H - 1);
        const sIdx = sy * W + sx;
        const sa = resA[sIdx];
        if (sa <= 0.025) continue;
        upW += crossWBase;
        pigmentW += crossWBase;
        upR += resR[sIdx] * sa * crossWBase;
        upG += resG[sIdx] * sa * crossWBase;
        upB += resB[sIdx] * sa * crossWBase;
        upA += sa * crossWBase;
      }
    }

    const o4 = i * 4;
    const origA = srcRgba[o4 + 3] * inv255;
    const carriedA = upW > 0 ? upA / upW : 0;
    const solidCarriedA = pigmentW > 0 ? upA / pigmentW : origA;
    if (carriedA <= 0.004 && origA <= 0.004) continue;

    // Opacity-gated pickup: wispy transparent anti-aliased fringe pixels NEVER contaminate thick oil paint with black/white/grey!
    const origPigmentW = sstep(0.06, 0.45, origA);
    const hasCarried = upA > 0.006 && pigmentW > 0;

    // Bristle ridges carry upstream pure pigment further; valleys scrape & intermix underlying paint deeper
    const ridgeCarryBias = 0.78 + (1 - hairPri) * 0.48;
    const filamentMixMod = 0.74 + (1 - bristleCarrier) * 0.52 + bVar * 0.14 * bristleJitter;
    const pickupRate = clamp((0.36 + pickupN * 0.62) * dryResist * ridgeCarryBias, 0.16, 0.99);
    const mixRate = clamp((0.22 + mixN * 0.76) * dryResist * filamentMixMod, 0.08, 0.96);

    const cR = hasCarried ? clamp(upR / upA, 0, 255) : srcRgba[o4];
    const cG = hasCarried ? clamp(upG / upA, 0, 255) : srcRgba[o4 + 1];
    const cB = hasCarried ? clamp(upB / upA, 0, 255) : srcRgba[o4 + 2];

    let mixR = cR;
    let mixG = cG;
    let mixB = cB;
    const progVal = seedAlong ? seedAlong[i] : clamp((gx * cosP + gy * sinP - oilMinS) * oilInvSpan, 0, 1);
    const tailZone = sstep(0.72, 1.0, progVal);
    const outerZone = sstep(0.50, 0.06, cov);
    const edgeBlend = Math.max(tailZone * 0.80, outerZone * 0.70);
    const tailDeplete = (1 - progVal * (1 - carryN * 0.95) * (0.04 + 0.09 * localDry)) * (1 - tailZone * 0.34);

    if (origPigmentW > 0.004 && hasCarried) {
      const ratioA = smudgeDilution ? carriedA : solidCarriedA;
      const carryDominance = clamp(
        (0.38 + pickupN * 0.60) *
          (0.78 + 0.44 * bristleCarrier) *
          (isKnife ? 1.15 : 0.86 + 0.28 * hairPri) *
          (1 - tailZone * 0.42),
        0.16,
        0.98
      );
      // Scale toward carried pigment when canvas underneath is thin/transparent
      const massRatio = clamp(ratioA / Math.max(0.10, origA), smudgeDilution ? 0.38 : 0.68, 1.25);
      const oilT = clamp(
        (0.24 + mixRate * 0.74) * carryDominance * massRatio * (1 - outerZone * 0.30) + (1 - origPigmentW) * 0.65,
        0.06,
        0.985
      );
      oilMixRgbInto(srcRgba[o4], srcRgba[o4 + 1], srcRgba[o4 + 2], cR, cG, cB, oilT);
      mixR = _kmR;
      mixG = _kmG;
      mixB = _kmB;
    } else if (origPigmentW > 0.004) {
      mixR = srcRgba[o4];
      mixG = srcRgba[o4 + 1];
      mixB = srcRgba[o4 + 2];
    }

    let newResA: number;
    let targetA: number;

    if (origA > 0.03) {
      const loadRate = clamp(pickupRate * (0.48 + 0.48 * cov) * origPigmentW, 0.0, 0.96);
      const decCarried = (smudgeDilution ? carriedA : solidCarriedA) * localStepDecay;
      newResA = clamp(decCarried + (origA - decCarried) * loadRate, 0, 1);
      const smudgeReplace = clamp(pickupRate * (0.60 + 0.32 * localWet), 0.16, 0.95);
      if (smudgeDilution) {
        targetA = clamp(
          (origA * (1 - smudgeReplace) + Math.max(origA * 0.50, decCarried) * smudgeReplace) *
            (0.82 + 0.18 * (1 - localWet * 0.38)),
          0,
          1
        );
      } else {
        targetA = clamp(
          Math.max(origA * 0.985, origA * (1 - smudgeReplace) + Math.max(origA, decCarried) * smudgeReplace),
          0,
          1
        );
      }
      if (cov > 0.05) {
        const baseAbsorb = 1 - Math.exp(-meanTapPx / (localHalfLifePx * (0.55 + 1.05 * bristleCarrier)));
        const valleyMod = (1.35 - 0.65 * bristleCarrier) * (1.28 - 0.50 * hairPri);
        const resAbsorb = clamp(
          (baseAbsorb * (0.45 + 0.65 * pickupN) * valleyMod +
            (1 - pickupN) * 0.028 * (1 - carryN * 0.85) +
            edgeBlend * 0.07 * mixN) *
            origPigmentW,
          0,
          0.42
        );
        // Keep reservoir synced through the exact same calibrated oil pigment mixer (zero RGB/KM mismatch!)
        if (hasCarried && resAbsorb > 0.001) {
          oilMixRgbInto(cR, cG, cB, srcRgba[o4], srcRgba[o4 + 1], srcRgba[o4 + 2], resAbsorb);
          resR[i] = _kmR;
          resG[i] = _kmG;
          resB[i] = _kmB;
        } else if (hasCarried) {
          resR[i] = cR;
          resG[i] = cG;
          resB[i] = cB;
        } else {
          resR[i] = srcRgba[o4];
          resG[i] = srcRgba[o4 + 1];
          resB[i] = srcRgba[o4 + 2];
        }
        resA[i] = smudgeDilution ? newResA : Math.max(origA * 0.975, newResA);
      }
    } else {
      // Pull thick oil cleanly across bare canvas with combed bristle ribbons & vivid chroma
      const toothGrab = smudgeDilution ? 0.988 + 0.012 * tooth : 0.996 + 0.004 * tooth;
      const bristleGrab = 0.984 + 0.016 * hairPri;
      newResA = clamp(carriedA * localStepDecay * toothGrab * bristleGrab, 0, 1);
      const depositEff = smudgeDilution
        ? clamp((0.64 + pickupN * 0.28 + carryN * 0.10) * tailDeplete, 0.24, 0.96)
        : clamp((0.88 + pickupN * 0.12 + carryN * 0.10) * tailDeplete * (0.82 + 0.18 * dryToothScumble), 0.34, 1.0);
      targetA = smudgeDilution
        ? clamp(origA + (newResA * depositEff - origA) * 0.92, 0, 1)
        : clamp(newResA * depositEff, 0, 1);
      if (cov > 0.05 && hasCarried) {
        resR[i] = cR;
        resG[i] = cG;
        resB[i] = cB;
        resA[i] = newResA;
      }
    }

    const pOp = opMask ? opMask[i] : 1;
    const covEdge = clamp(Math.pow(cov, 0.66), 0, 1);
    const mixStr = clamp(
      (cov * 0.62 + covEdge * 0.38) *
        (1 - tailZone * 0.34) *
        pOp *
        masterOp *
        dryResist *
        (0.80 + 0.20 * Math.max(pickupN, mixN)),
      0,
      1
    );
    const outA = origA + (targetA - origA) * mixStr;
    if (outA <= 0.002) {
      out[o4] = 0;
      out[o4 + 1] = 0;
      out[o4 + 2] = 0;
      out[o4 + 3] = 0;
      sHeight[i] = 0;
      continue;
    }

    const finalR = clamp(Math.round(mixR), 0, 255);
    const finalG = clamp(Math.round(mixG), 0, 255);
    const finalB = clamp(Math.round(mixB), 0, 255);

    if (origA <= 0.004) {
      out[o4] = finalR;
      out[o4 + 1] = finalG;
      out[o4 + 2] = finalB;
      out[o4 + 3] = clamp(Math.round(outA * 255), 0, 255);
    } else if (origA >= 0.992 && targetA >= 0.992) {
      // Exact opaque oil-on-oil blend (zero premul rounding drift!)
      out[o4] = clamp(Math.round(srcRgba[o4] + (finalR - srcRgba[o4]) * mixStr), 0, 255);
      out[o4 + 1] = clamp(Math.round(srcRgba[o4 + 1] + (finalG - srcRgba[o4 + 1]) * mixStr), 0, 255);
      out[o4 + 2] = clamp(Math.round(srcRgba[o4 + 2] + (finalB - srcRgba[o4 + 2]) * mixStr), 0, 255);
      out[o4 + 3] = 255;
    } else {
      const origPreR = srcRgba[o4] * origA;
      const origPreG = srcRgba[o4 + 1] * origA;
      const origPreB = srcRgba[o4 + 2] * origA;
      const mixPreR = finalR * targetA;
      const mixPreG = finalG * targetA;
      const mixPreB = finalB * targetA;

      out[o4] = clamp(Math.round((origPreR + (mixPreR - origPreR) * mixStr) / outA), 0, 255);
      out[o4 + 1] = clamp(Math.round((origPreG + (mixPreG - origPreG) * mixStr) / outA), 0, 255);
      out[o4 + 2] = clamp(Math.round((origPreB + (mixPreB - origPreB) * mixStr) / outA), 0, 255);
      out[o4 + 3] = clamp(Math.round(outA * 255), 0, 255);
    }

    sHeight[i] *= outA;
  }

  // Zero-wash relief lighting:
  // - Flat regions always multiply by exact 1.000 (NEVER darken or bleach into grey over repeated smudge passes!)
  // - Specular catchlights only glint on steep sloped impasto ridge crests when Oil Wet is explicitly enabled
  if (globalCanvasWet) {
    for (let y = minAy; y <= maxAy; y++) {
      const row = y * W;
      const yU = y > 0 ? (y - 1) * W : row;
      const yD = y < H - 1 ? (y + 1) * W : row;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        const o4 = i * 4;
        if (covBuf[i] <= 0.04 || out[o4 + 3] <= 12) continue;
        const hC = sHeight[i];
        const hL = x > 0 ? sHeight[i - 1] : hC;
        const hR = x < W - 1 ? sHeight[i + 1] : hC;
        const hU = sHeight[yU + x];
        const hD = sHeight[yD + x];
        const lap = (hC * 4 - (hL + hR + hU + hD)) * 0.25;
        if (lap > -0.015 && lap < 0.015) continue;
        const micro = clamp(1 + lap * 0.14, 0.94, 1.06);
        out[o4] = clamp(Math.round(out[o4] * micro), 0, 255);
        out[o4 + 1] = clamp(Math.round(out[o4 + 1] * micro), 0, 255);
        out[o4 + 2] = clamp(Math.round(out[o4 + 2] * micro), 0, 255);
      }
    }
    return { rgba: out, smudgeMask: covBuf };
  }

  const rawInt = clamp(Number.isFinite(wetLightIntensity) ? wetLightIntensity : 1, 0, 2.5);
  if (!oilWet || rawInt <= 0.01) {
    // Oil Wet OFF: ultra-clean, zero-grey-haze smudge! Keep pigment chroma & value 100% pure
    return { rgba: out, smudgeMask: covBuf };
  }

  const { lx, ly, lz, hx, hy, hz } = computeUnifiedWetLight(wetLightAngle);
  const wetGlossFactor = 0.24 + 0.76 * (1 - baseDryN);
  const relief = clamp(2.4 + bandW * 0.02 + (isKnife ? 0.9 : isBright ? 0.55 : 0.25), 2.4, 4.8);
  const shadeScale = (0.22 + 0.44 * rawInt) * wetGlossFactor;
  const specCap = clamp(0.14 * Math.min(1.4, rawInt) * wetGlossFactor, 0, 0.20);

  for (let y = minAy; y <= maxAy; y++) {
    const row = y * W;
    const gy = oy + y;
    const yU = y > 0 ? (y - 1) * W : row;
    const yD = y < H - 1 ? (y + 1) * W : row;
    for (let x = minAx; x <= maxAx; x++) {
      const i = row + x;
      const o4 = i * 4;
      if (covBuf[i] <= 0.04 || out[o4 + 3] <= 12) continue;

      const hC = sHeight[i];
      const hL = x > 0 ? sHeight[i - 1] : hC;
      const hR = x < W - 1 ? sHeight[i + 1] : hC;
      const hU = sHeight[yU + x];
      const hD = sHeight[yD + x];

      const dxH = (hL - hR) * relief;
      const dyH = (hU - hD) * relief;
      const slope2 = dxH * dxH + dyH * dyH;
      if (slope2 < 0.05) continue;

      const invLen = 1 / Math.sqrt(slope2 + 1);
      const nnx = dxH * invLen;
      const nny = dyH * invLen;
      const nnz = invLen;
      const slopeMask = sstep(0.28, 0.72, Math.sqrt(slope2) * invLen);
      if (slopeMask <= 0.01) continue;

      // Zero-mean directional slope shading (centered on flat lz so repeated passes never darken or grey out)
      const nDotL = nnx * lx + nny * ly + nnz * lz;
      const shade = clamp(1 + (nDotL - lz) * 0.16 * shadeScale * slopeMask, 0.92, 1.08);

      let spec = 0;
      const nDotH = nnx * hx + nny * hy + nnz * hz;
      if (nDotH > 0.90) {
        const gx = ox + x;
        const p2 = nDotH * nDotH;
        const p4 = p2 * p2;
        const p8 = p4 * p4;
        const p24 = p8 * p8 * p8;
        const p64 = p24 * p24 * p4;
        const tooth = samplePaperToothInv(gx, gy, invPaperScale, canvasTextureEnabled);
        const microSparkle = sstep(0.55, 0.92, (0.5 + (tooth - 0.5) * texProf.reliefScale) * 0.42 + hC * 0.58);
        spec = clamp((p64 * 0.28) * microSparkle * slopeMask * rawInt * wetGlossFactor, 0, specCap);
      }

      const r0 = clamp(out[o4] * shade, 0, 255);
      const g0 = clamp(out[o4 + 1] * shade, 0, 255);
      const b0 = clamp(out[o4 + 2] * shade, 0, 255);
      if (spec > 0.002) {
        out[o4] = clamp(Math.round(r0 + (252 - r0) * spec), 0, 255);
        out[o4 + 1] = clamp(Math.round(g0 + (252 - g0) * spec), 0, 255);
        out[o4 + 2] = clamp(Math.round(b0 + (248 - b0) * spec), 0, 255);
      } else {
        out[o4] = Math.round(r0);
        out[o4 + 1] = Math.round(g0);
        out[o4 + 2] = Math.round(b0);
      }
    }
  }

  return { rgba: out, smudgeMask: covBuf };
}

/**
 * Thick Impasto Oil Mix engine (96-filament hog-bristle brush & razor-edged spring-steel knife).
 * Zero blurry smoothing: each of the 96 independent filaments carries thick contrasting paint ribbons
 * with per-tuft shear variation, crisp V-furrows, scalloped side squeeze beads, blade chatter steps,
 * and vibrant subtractive `oilMixRgbInto` pigment chemistry (Cerulean+Rose -> rich Violet,
 * Red+Ochre -> warm Terracotta, Blue+Yellow -> clean Green, Red+Yellow -> fiery Orange).
 */
function oilMixPaint(p: SmudgeParams): SmudgeResult {
  const {
    srcRgba,
    mask,
    edgeFadeAlpha = null,
    flowX = null,
    flowY = null,
    acrossDist = null,
    alongProg = null,
    W,
    H,
    bandW,
    edge,
    dry,
    opacity = 1,
    phi,
    seed,
    oilWet = false,
    wetLightAngle = 0,
    wetLightIntensity = 1,
    oilBristleStyle = 'hogFlat',
    strokePoints = null,
    oilMixPressureSize = 68,
    oilMixPressureOpacity = 35,
    oilMixPressureDry = 75,
    oilMixPressureSizeCurve = 68,
    smudgePickup = 0.7,
    smudgeMix = 0.6,
    smudgeCarry = 0.72,
  } = p;

  const N = W * H;
  const out = new Uint8Array(srcRgba.length);
  out.set(srcRgba);
  const touchedMask = new Float32Array(N);

  const NUM_BRISTLES = 96;
  const bristles = new Float32Array(NUM_BRISTLES * 4);
  // Deterministic per-filament stiffness/carry bias so thick unmixed ribbons shear past each other
  const filPickupBias = new Float32Array(NUM_BRISTLES);
  const filDepositBias = new Float32Array(NUM_BRISTLES);
  const filCarryBias = new Float32Array(NUM_BRISTLES);
  for (let i = 0; i < NUM_BRISTLES; i++) {
    const u = i / (NUM_BRISTLES - 1);
    const n1 = snoise(i * 0.42, 1.37, seed + 503);
    const n2 = snoise(i * 0.88, 7.91, seed + 619);
    const clumpBand = snoise(u * 9.5, 3.13, seed + 733);
    const fineBand = snoise(i * 0.31, 5.77, seed + 881);
    filPickupBias[i] = 0.28 + n1 * 0.95;
    filDepositBias[i] = 0.42 + n2 * 1.15;
    // Strong alternating carry inertia creates bold pure ribbons right beside freshly marbled folds!
    const bandRaw = clamp(clumpBand * 0.68 + fineBand * 0.32, 0, 1);
    filCarryBias[i] = 0.35 + bandRaw * bandRaw * 3.8;
  }

  const pigmentR = new Float32Array(N);
  const pigmentG = new Float32Array(N);
  const pigmentB = new Float32Array(N);
  const paintMass = new Float32Array(N);
  const paintHeight = new Float32Array(N);
  const origAlpha = new Float32Array(N);

  const inv255 = 1 / 255;
  for (let i = 0; i < N; i++) {
    const o4 = i * 4;
    const a = srcRgba[o4 + 3] * inv255;
    origAlpha[i] = a;
    if (a > 0.04) {
      pigmentR[i] = srcRgba[o4];
      pigmentG[i] = srcRgba[o4 + 1];
      pigmentB[i] = srcRgba[o4 + 2];
      paintMass[i] = a;
      // Flat seed height so untouched/flat paint never accumulates shading darkening or grey wash
      paintHeight[i] = a * 0.72;
    }
  }

  const isKnife = oilBristleStyle === 'knife';
  const isFilbert = oilBristleStyle === 'filbert';
  const isBright = oilBristleStyle === 'bright';
  const isRake = oilBristleStyle === 'rake';
  const isSable = oilBristleStyle === 'sable';
  const isScumble = oilBristleStyle === 'scumble';
  const isDagger = oilBristleStyle === 'dagger';

  const baseRadius = clamp(bandW * 0.5, 0.85, 240);
  const fluid = clamp(smudgeMix, 0, 1);
  const pickupBoost = clamp(0.62 + smudgePickup * 0.72, 0.35, 1.55);
  const carryKeep = clamp(smudgeCarry, 0.1, 1);
  const depleteScale = clamp(1.38 - carryKeep * 0.78, 0.32, 1.35);
  const edgeN = clamp(edge, 0, 1);
  const dryN = clamp(dry, 0, 1);
  const masterOp = clamp(opacity, 0.05, 1);

  const pSizeN = clamp(oilMixPressureSize / 100, 0, 1);
  const pOpN = clamp(oilMixPressureOpacity / 100, 0, 1);
  const pDryN = clamp(oilMixPressureDry / 100, 0, 1);
  // Match computeBrushPressureSample in src/utils/pressureCurve.ts identically so Oil Mix matches every other brush
  const curveAmt = clamp(oilMixPressureSizeCurve / 100, 0, 1);
  const sizeGamma = 1.0 + curveAmt * 1.45;
  const sizeMinScale = pSizeN <= 0.001 ? 1 : Math.max(0.016, Math.pow(1 - pSizeN, 2.1));
  const calcMixRadius = (rawP: number, hasPenP: boolean) => {
    if (!hasPenP) return Math.max(0.85, baseRadius);
    const pNorm = clamp(rawP, 0.004, 1);
    const sizeScale = sizeMinScale + (1 - sizeMinScale) * Math.pow(pNorm, sizeGamma);
    return Math.max(0.85, baseRadius * sizeScale);
  };

  // Build ordered dab path: prefer exact chronological strokePoints; fall back to mask spine for Lasso/Rect/Ellipse
  const hasRealStrokePts = Boolean(strokePoints && strokePoints.length > 0);
  type MixPt = { x: number; y: number; pressure: number; hasPressure: boolean };
  const pathPts: MixPt[] = [];

  if (strokePoints && strokePoints.length > 0) {
    for (let i = 0; i < strokePoints.length; i++) {
      const sp = strokePoints[i];
      if (!Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
      pathPts.push({
        x: sp.x,
        y: sp.y,
        pressure: clamp(typeof sp.pressure === 'number' && Number.isFinite(sp.pressure) ? sp.pressure : 1, 0.004, 1),
        hasPressure: Boolean(sp.hasPressure),
      });
    }
  } else {
    // Reconstruct ordered centerline sweep across shape mask using alongProg bins
    const bins = 40;
    const sumX = new Float64Array(bins);
    const sumY = new Float64Array(bins);
    const sumW = new Float64Array(bins);
    const hasAlong = Boolean(alongProg && alongProg.length === N);
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);
    let minProj = Infinity;
    let maxProj = -Infinity;

    if (!hasAlong) {
      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = 0; x < W; x++) {
          if (mask[row + x] === 0) continue;
          const proj = x * cosPhi + y * sinPhi;
          if (proj < minProj) minProj = proj;
          if (proj > maxProj) maxProj = proj;
        }
      }
    }
    const projSpan = Math.max(1, maxProj - minProj);

    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const idx = row + x;
        if (mask[idx] === 0) continue;
        const t = hasAlong && alongProg
          ? clamp(alongProg[idx], 0, 1)
          : clamp((x * cosPhi + y * sinPhi - minProj) / projSpan, 0, 1);
        const bi = Math.min(bins - 1, Math.max(0, Math.floor(t * bins)));
        const ac = acrossDist ? Math.abs(acrossDist[idx]) : 0;
        const w = ac < 0.35 ? 1.0 : 0.25;
        sumX[bi] += x * w;
        sumY[bi] += y * w;
        sumW[bi] += w;
      }
    }
    for (let bi = 0; bi < bins; bi++) {
      if (sumW[bi] > 0.1) {
        pathPts.push({
          x: sumX[bi] / sumW[bi],
          y: sumY[bi] / sumW[bi],
          pressure: 1,
          hasPressure: false,
        });
      }
    }
    if (pathPts.length === 0) {
      // Single-pixel / empty fallback
      let sx = 0, sy = 0, sc = 0;
      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = 0; x < W; x++) {
          if (mask[row + x] === 0) continue;
          sx += x; sy += y; sc++;
        }
      }
      if (sc > 0) {
        pathPts.push({ x: sx / sc, y: sy / sc, pressure: 1, hasPressure: false });
      }
    }
  }

  if (pathPts.length === 0) {
    return { rgba: out, smudgeMask: touchedMask };
  }

  // Determine initial stroke direction
  let ux = Math.cos(phi);
  let uy = Math.sin(phi);
  if (pathPts.length >= 2) {
    const dx0 = pathPts[1].x - pathPts[0].x;
    const dy0 = pathPts[1].y - pathPts[0].y;
    const d0 = Math.hypot(dx0, dy0);
    if (d0 > 0.25) {
      ux = dx0 / d0;
      uy = dy0 / d0;
    }
  } else if (flowX && flowY) {
    const px = clamp(Math.round(pathPts[0].x), 0, W - 1);
    const py = clamp(Math.round(pathPts[0].y), 0, H - 1);
    const fi = py * W + px;
    const fl = Math.hypot(flowX[fi], flowY[fi]);
    if (fl > 0.05) {
      ux = flowX[fi] / fl;
      uy = flowY[fi] / fl;
    }
  }

  const absorbR = new Float32Array(NUM_BRISTLES);
  const absorbG = new Float32Array(NUM_BRISTLES);
  const absorbB = new Float32Array(NUM_BRISTLES);
  const absorbW = new Float32Array(NUM_BRISTLES);
  const spreadOut = new Float32Array(NUM_BRISTLES);

  let sArc = 0;
  let minDirtyX = W;
  let minDirtyY = H;
  let maxDirtyX = -1;
  let maxDirtyY = -1;

  const markBox = (x0: number, y0: number, x1: number, y1: number) => {
    if (x0 < minDirtyX) minDirtyX = x0;
    if (y0 < minDirtyY) minDirtyY = y0;
    if (x1 > maxDirtyX) maxDirtyX = x1;
    if (y1 > maxDirtyY) maxDirtyY = y1;
  };

  // Thick impasto hog-bristle carry dab (96 sharp independent filaments, zero blur-fog)
  const applyMixBrushDab = (cx: number, cy: number, rawP: number, hasPenP: boolean) => {
    const nx = -uy;
    const ny = ux;

    let pFactor = 1;
    let radius = Math.max(0.85, baseRadius);
    let pressOp = masterOp;
    let pDry = dryN;
    if (hasPenP) {
      const pNorm = clamp(rawP, 0.004, 1);
      const sizeScale = sizeMinScale + (1 - sizeMinScale) * Math.pow(pNorm, sizeGamma);
      pFactor = pNorm;
      radius = Math.max(0.85, baseRadius * sizeScale);
      pressOp = clamp(masterOp * (1 - pOpN * (1 - Math.pow(pNorm, 0.72))), 0.12, 1);
      pDry = clamp(dryN + (1 - pNorm) * pDryN * 0.55, 0, 0.96);
    }

    // Tighter along-stroke footprint so paint reads as crisp forward ribbons, never overlapping fog
    const sScale = Math.max(0.65, radius * (isBright ? 0.30 : isFilbert ? 0.48 : 0.36));
    const aaNorm = clamp(1.1 / Math.max(0.85, radius), 0.03, 0.35);
    const maxEllip = 1 + aaNorm;
    const innerEllip = 1 - aaNorm * 0.5;
    const invAaSpan = 1 / (aaNorm * 1.5);

    const bFreqBase = isSable ? 54 : isRake ? 20 : isBright ? 28 : 42;
    const bWidth = Math.max(0.85, clamp((radius * 2) / 14, 0.85, 10) * 0.52);
    const bFreq = clamp((radius * 2) / bWidth, 2.5, bFreqBase);
    const smallEdgeScale = clamp((radius - 1.2) / 5.5, 0.25, 1);

    const rPad = Math.max(radius, sScale) * maxEllip + 2;
    const x0 = clamp(Math.floor(cx - rPad), 0, W - 1);
    const y0 = clamp(Math.floor(cy - rPad), 0, H - 1);
    const x1 = clamp(Math.ceil(cx + rPad), 0, W - 1);
    const y1 = clamp(Math.ceil(cy + rPad), 0, H - 1);
    if (x1 < x0 || y1 < y0) return;

    // Minimal sideways cross-bleed so separate unmixed impasto ribbons stay razor-sharp & marbled!
    const crossEmulsify = isSable
      ? 0.008 + fluid * 0.018
      : isRake
      ? 0.001 + fluid * 0.004
      : 0.002 + fluid * 0.010;
    for (let i = 1; i < NUM_BRISTLES - 1; i++) {
      const o = i * 4;
      const oL = (i - 1) * 4;
      const oR = (i + 1) * 4;
      const wSelf = bristles[o + 3];
      if (wSelf <= 0.02) continue;
      const wL = bristles[oL + 3] > 0.02 ? bristles[oL + 3] : 0;
      const wR = bristles[oR + 3] > 0.02 ? bristles[oR + 3] : 0;
      const wSum = wL + wR;
      if (wSum > 0.02) {
        const nR = (bristles[oL] * wL + bristles[oR] * wR) / wSum;
        const nG = (bristles[oL + 1] * wL + bristles[oR + 1] * wR) / wSum;
        const nB = (bristles[oL + 2] * wL + bristles[oR + 2] * wR) / wSum;
        oilMixRgbInto(bristles[o], bristles[o + 1], bristles[o + 2], nR, nG, nB, crossEmulsify);
        bristles[o] = _kmR;
        bristles[o + 1] = _kmG;
        bristles[o + 2] = _kmB;
      }
    }

    absorbR.fill(0);
    absorbG.fill(0);
    absorbB.fill(0);
    absorbW.fill(0);
    spreadOut.fill(0);

    // Lower instant overwrite + high carry retention so thick paint visibly travels & streaks across the canvas
    const pickupRate = (0.34 + fluid * 0.22) * pFactor * pickupBoost;
    const depositRate = (0.58 + fluid * 0.24) * Math.max(0.65, pressOp) * (isBright ? 1.18 : isSable ? 0.90 : 1);
    const invR = 1 / radius;
    const invS = 1 / sScale;

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const row = y * W;
      for (let x = x0; x <= x1; x++) {
        const idx = row + x;
        if (!hasRealStrokePts && mask[idx] === 0) continue;

        const dx = x - cx;
        const uNorm = (dx * nx + dy * ny) * invR;
        const lNorm = (dx * ux + dy * uy) * invS;

        if (isDagger) {
          const tipTaper = clamp(0.42 + (uNorm + 1) * 0.44, 0.20, 1.15);
          if (Math.abs(lNorm) > tipTaper * maxEllip) continue;
        }
        const ellipSq = isFilbert
          ? uNorm * uNorm * 1.12 + lNorm * lNorm * 0.88
          : uNorm * uNorm + lNorm * lNorm;
        if (ellipSq >= maxEllip * maxEllip) continue;

        const ellip = Math.sqrt(ellipSq);
        const rawA = ellip <= innerEllip ? 1 : clamp((maxEllip - ellip) * invAaSpan, 0, 1);
        if (rawA <= 0.02) continue;

        const absU = uNorm < 0 ? -uNorm : uNorm;
        const uLat = clamp(uNorm, -1, 1);
        const fIdx = clamp((uLat * 0.5 + 0.5) * (NUM_BRISTLES - 1), 0, NUM_BRISTLES - 1);
        const bIdx = Math.round(fIdx);
        const bo = bIdx * 4;

        // Sharp clumped hog-bristle bundles + deep V-furrows + thick buttercream fold ripples
        const uJit =
          (snoise(uLat * 3.8, sArc * 0.011, seed + 17) - 0.5) * 0.065 +
          (snoise(x * 0.05, y * 0.05, seed + 23) - 0.5) * 0.028;
        const uWarp = uLat + uJit;
        const bPos = uWarp * bFreq * 0.58;

        const clumpRaw = snoise(bPos * 0.62, sArc * 0.005, seed + 41);
        const tuftRaw = snoise(bPos * 1.55 + clumpRaw * 0.65, sArc * 0.008, seed + 67);
        const microHair = snoise(bPos * 3.85 + tuftRaw * 0.82, sArc * 0.018, seed + 97);
        const foldRipple = snoise(sArc * 0.11 + tuftRaw * 1.45, bPos * 0.42, seed + 211);

        const tDiff = tuftRaw * 2 - 1;
        const rMainLin = 1 - (tDiff < 0 ? -tDiff : tDiff);
        // Steep V-furrows & sharp crest ridges for authentic impasto bristle texture
        const ridgeMain = sstep(0.18, 0.82, rMainLin * (1.75 - 0.75 * rMainLin));
        const mDiff = microHair * 2 - 1;
        const rFineLin = 1 - (mDiff < 0 ? -mDiff : mDiff);
        const ridgeFine = sstep(0.2, 0.85, rFineLin * (1.5 - 0.5 * rFineLin));
        let hairPrimary = clamp(clumpRaw * 0.24 + ridgeMain * 0.54 + ridgeFine * 0.22, 0, 1);

        if (isSable) {
          hairPrimary = clamp(0.45 + hairPrimary * 0.55, 0, 1);
        } else if (isRake) {
          const tine = sstep(0.32, 0.72, 0.5 + 0.5 * Math.sin(bPos * 2.25 + clumpRaw * 0.42));
          hairPrimary *= tine;
        }

        // Bold scalloped impasto side lips squeezed out around the brush ferrule
        const rimSide = uLat >= 0 ? 3.7 : 8.9;
        const rimCenter = (isBright ? 0.76 : 0.80) + (snoise(rimSide, sArc * 0.022, seed + 149) - 0.5) * 0.13;
        const rimBlob = sstep(0.20, 0.84, snoise(uLat * 4.5 + 1.7, sArc * 0.028, seed + 163));
        const rimDist = (absU - rimCenter) / 0.11;
        const rimBead =
          rimDist * rimDist < 6 ? Math.exp(-(rimDist * rimDist)) * ((isBright ? 0.42 : 0.30) + (isBright ? 0.78 : 0.65) * rimBlob) : 0;
        const centerBody = Math.sqrt(Math.max(0, 1 - absU * absU * 0.5));

        const edgeTex = clumpRaw * 0.42 + tuftRaw * 0.40 + ridgeFine * 0.18;
        const edgeAlpha = sstep(0.14, 0.64, rawA - (1 - edgeTex) * (0.22 + 0.30 * edgeN) * smallEdgeScale);

        const brLoad = bristles[bo + 3];
        const depletionDry = clamp((1 - brLoad) * 0.58, 0, 0.66);
        const styleDryBias = isScumble ? 0.34 : isSable ? -0.14 : isBright ? -0.06 : 0;
        const localDry = clamp(pDry * 0.78 + depletionDry + styleDryBias, 0, 0.94);
        const sideRagged = sstep(isFilbert ? 0.48 : 0.56, 1.0, absU) * (0.24 + 0.36 * edgeN);
        const forkCut = clamp(localDry * 0.72 + sideRagged, 0, 0.92);

        // Crisp peak/valley gate: bristle peaks carry thick solid paint ribbons; valleys expose raw underlying color!
        const rawBristleMask = sstep(
          forkCut * 0.50 + 0.06,
          forkCut * 0.50 + 0.34,
          hairPrimary * 0.72 + tuftRaw * 0.28
        );
        let bristleMask = smallEdgeScale < 1
          ? rawBristleMask * smallEdgeScale + (1 - smallEdgeScale) * 0.88
          : rawBristleMask;
        if (isRake) {
          bristleMask *= sstep(0.24, 0.62, hairPrimary);
        }

        const cov = clamp(edgeAlpha * bristleMask * pressOp, 0, 1);
        if (cov <= 0.02) continue;

        const trayMass = paintMass[idx];
        const trayR = pigmentR[idx];
        const trayG = pigmentG[idx];
        const trayB = pigmentB[idx];

        const brR = bristles[bo];
        const brG = bristles[bo + 1];
        const brB = bristles[bo + 2];

        // A. Scrape/load crisp local pigment into this exact filament track (weighted by per-tuft stiffness)
        if (trayMass > 0.025) {
          const takeW = clamp(trayMass * 0.72, 0, 1) * cov * pickupRate * filPickupBias[bIdx];
          absorbR[bIdx] += trayR * takeW;
          absorbG[bIdx] += trayG * takeW;
          absorbB[bIdx] += trayB * takeW;
          absorbW[bIdx] += takeW;
        }

        // B. Thick unblurred impasto ribbon deposit!
        //    High `depAmt` on peaks deposits bold pure/marbled carried paint instead of mushily averaging.
        if (brLoad > 0.02) {
          const peakThick = sstep(0.18, 0.78, hairPrimary);
          const chatterWave = 0.72 + 0.28 * foldRipple;
          const depAmt = brLoad * cov * depositRate * filDepositBias[bIdx] * (0.45 + 0.85 * peakThick) * chatterWave;
          if (trayMass <= 0.02) {
            pigmentR[idx] = brR;
            pigmentG[idx] = brG;
            pigmentB[idx] = brB;
            paintMass[idx] = clamp(depAmt * 1.55, 0, 2.5);
          } else {
            // Mix strength (fluid) controls pure-ribbon vs marbled-fold ratio:
            // Even at high mix, bristle crests carry bold unmixed streaks right beside vibrant mixed folds!
            const marbleGate = clamp((0.55 + (1 - fluid) * 0.35) * peakThick + 0.22 * fluid, 0.14, 0.96);
            const mixT = clamp(
              (depAmt / (trayMass * 0.55 + depAmt + 0.04)) * marbleGate,
              0,
              0.94
            );
            oilMixRgbInto(trayR, trayG, trayB, brR, brG, brB, mixT);
            pigmentR[idx] = _kmR;
            pigmentG[idx] = _kmG;
            pigmentB[idx] = _kmB;
            paintMass[idx] = clamp(trayMass + depAmt * 0.38 - cov * 0.02, 0, 2.5);
          }
          spreadOut[bIdx] += depAmt * 0.036;
          if (cov > touchedMask[idx]) touchedMask[idx] = cov;
        } else if (trayMass > 0.04) {
          paintMass[idx] = clamp(trayMass * (1 - 0.012 * cov), 0, 2.5);
        }

        // C. Sculpt deep thick impasto ridge & furrow relief (bold crests, scalloped side lips, fold steps)
        const totalMass = paintMass[idx];
        if (totalMass > 0.03 && touchedMask[idx] > 0.015) {
          const edgeBevel = sstep(0.05, 0.38, edgeAlpha) * sstep(1.0, 0.80, absU);
          const oilRidgeH =
            (centerBody * 0.26 +
              clumpRaw * 0.32 +
              ridgeMain * 0.62 +
              ridgeFine * 0.22 +
              (foldRipple - 0.5) * 0.34 +
              rimBead) *
            edgeBevel *
            (0.45 + 0.55 * bristleMask) *
            (isSable ? 0.52 : isBright ? 1.28 : 1.08);
          const targetH = clamp(totalMass * (0.35 + oilRidgeH * 1.65), 0, 3.8);
          const sculptAlpha = clamp(cov * 0.78, 0, 0.92);
          paintHeight[idx] = paintHeight[idx] * (1 - sculptAlpha) + targetH * sculptAlpha;
        }
      }
    }

    // Commit absorbed paint into each of the 96 filaments with sharp long-carry inertia!
    for (let i = 0; i < NUM_BRISTLES; i++) {
      const o = i * 4;
      const aw = absorbW[i];
      const curLoad = bristles[o + 3];
      if (aw > 0.005) {
        const avgR = absorbR[i] / aw;
        const avgG = absorbG[i] / aw;
        const avgB = absorbB[i] / aw;
        if (curLoad <= 0.025) {
          bristles[o] = avgR;
          bristles[o + 1] = avgG;
          bristles[o + 2] = avgB;
          bristles[o + 3] = 0.96;
        } else {
          // Slow washout preserves bold pure ribbons deep across the second color;
          // strong per-filament carryBias creates rich unblended marbling streaks side-by-side!
          const mixSpeed = 0.018 + fluid * 0.045;
          const transferT = clamp(
            (aw * mixSpeed) / (curLoad * filCarryBias[i] + aw * mixSpeed + 0.14),
            0.008,
            0.38
          );
          oilMixRgbInto(bristles[o], bristles[o + 1], bristles[o + 2], avgR, avgG, avgB, transferT);
          bristles[o] = _kmR;
          bristles[o + 1] = _kmG;
          bristles[o + 2] = _kmB;
          bristles[o + 3] = clamp(curLoad + aw * 0.18 - spreadOut[i] * 0.09 * depleteScale, 0, 1.0);
        }
      } else if (curLoad > 0) {
        bristles[o + 3] = clamp(curLoad - spreadOut[i] * (0.12 + (1 - fluid) * 0.09) * depleteScale, 0, 1.0);
      }
    }

    markBox(x0, y0, x1, y1);
  };

  // Razor-sharp spring-steel Palette Knife (96 blade tracks, crisp geometric oil slabs, chatter ridges & thick edge beads)
  const applyMixKnifeDab = (cx: number, cy: number, rawP: number, hasPenP: boolean) => {
    const nx = -uy;
    const ny = ux;

    let press = 0.92;
    let radius = Math.max(0.85, baseRadius);
    let pressOp = masterOp;
    let pDry = dryN;
    if (hasPenP) {
      const pNorm = clamp(rawP, 0.004, 1);
      const sizeScale = sizeMinScale + (1 - sizeMinScale) * Math.pow(pNorm, sizeGamma);
      press = clamp(pNorm, 0.18, 1.0);
      radius = Math.max(0.85, baseRadius * sizeScale);
      pressOp = clamp(masterOp * (1 - pOpN * (1 - Math.pow(pNorm, 0.72))), 0.12, 1);
      pDry = clamp(dryN + (1 - pNorm) * pDryN * 0.55, 0, 0.96);
    }
    const bladeWidth = Math.max(1.2, radius * 1.08);
    const bladeThick = Math.max(0.9, radius * 0.28);
    const rBound = bladeWidth + 2;
    const x0 = clamp(Math.floor(cx - rBound), 0, W - 1);
    const y0 = clamp(Math.floor(cy - rBound), 0, H - 1);
    const x1 = clamp(Math.ceil(cx + rBound), 0, W - 1);
    const y1 = clamp(Math.ceil(cy + rBound), 0, H - 1);
    if (x1 < x0 || y1 < y0) return;

    absorbR.fill(0);
    absorbG.fill(0);
    absorbB.fill(0);
    absorbW.fill(0);
    spreadOut.fill(0);

    // Subtle periodic blade flex chatter wave along stroke direction (signature palette knife ridges!)
    const bladeChatter = snoise(sArc * 0.22, 2.71, seed + 317);
    const bladeSkipGate = pDry * 0.42;

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const row = y * W;
      for (let x = x0; x <= x1; x++) {
        const idx = row + x;
        if (!hasRealStrokePts && mask[idx] === 0) continue;

        const dx = x - cx;
        const along = dx * ux + dy * uy;
        const across = dx * nx + dy * ny;
        const uNorm = across / bladeWidth;
        const lNorm = along / bladeThick;
        if (Math.abs(uNorm) >= 1 || Math.abs(lNorm) >= 1) continue;

        const absU = Math.abs(uNorm);
        // Razor-crisp steel blade edges (zero mushy fade!)
        const uEdge = clamp(1 - Math.pow(absU, 10), 0, 1);
        const lEdge = clamp(1 - lNorm * lNorm * lNorm * lNorm, 0, 1);
        const bladeCov = uEdge * lEdge * pressOp;
        if (bladeCov <= 0.02) continue;

        const fIdx = clamp((uNorm * 0.5 + 0.5) * (NUM_BRISTLES - 1), 0, NUM_BRISTLES - 1);
        const bIdx = Math.round(fIdx);
        const bo = bIdx * 4;

        // Crisp steel striations + thick oil skipping across dry canvas
        const steelLine = snoise(bIdx * 0.55, sArc * 0.015, seed + 389);
        const skipWave = snoise(sArc * 0.16 + steelLine * 0.8, uNorm * 3.8, seed + 419);
        if (bladeSkipGate > 0.02 && skipWave < bladeSkipGate * (0.4 + 0.6 * absU)) {
          continue;
        }
        const chatterMod = 0.68 + 0.32 * bladeChatter * (0.5 + 0.5 * steelLine);

        const trayMass = paintMass[idx];
        const brLoad = bristles[bo + 3];

        // A. Scrape paint sharply onto the leading steel blade edge
        if (trayMass > 0.025) {
          const leadWeight = lNorm > -0.15 ? 1.0 : 0.45;
          const takeW =
            clamp(trayMass * 0.82, 0, 1) * bladeCov * leadWeight * (0.42 + fluid * 0.20) * press * pickupBoost * filPickupBias[bIdx];
          absorbR[bIdx] += pigmentR[idx] * takeW;
          absorbG[bIdx] += pigmentG[idx] * takeW;
          absorbB[bIdx] += pigmentB[idx] * takeW;
          absorbW[bIdx] += takeW;
        }

        // B. Lay down crisp marbled slabs of thick paint off the steel blade!
        if (brLoad > 0.02) {
          const depAmt = brLoad * bladeCov * (0.68 + fluid * 0.18) * press * filDepositBias[bIdx] * chatterMod;
          if (trayMass <= 0.02) {
            pigmentR[idx] = bristles[bo];
            pigmentG[idx] = bristles[bo + 1];
            pigmentB[idx] = bristles[bo + 2];
            paintMass[idx] = clamp(depAmt * 1.45, 0, 2.5);
          } else {
            // Bold marbled streak bands: some blade segments carry thick solid color right on top,
            // adjacent segments fold sharply into rich mixed violet/terracotta/orange!
            const bandGate = sstep(0.18, 0.78, steelLine * 0.65 + (filCarryBias[bIdx] / 4.0) * 0.35);
            const bandMix = clamp((0.18 + (1 - fluid) * 0.25) + bandGate * 0.76, 0.14, 0.96);
            const mixT = clamp((depAmt / (trayMass * 0.45 + depAmt + 0.04)) * bandMix, 0, 0.95);
            oilMixRgbInto(
              pigmentR[idx],
              pigmentG[idx],
              pigmentB[idx],
              bristles[bo],
              bristles[bo + 1],
              bristles[bo + 2],
              mixT
            );
            pigmentR[idx] = _kmR;
            pigmentG[idx] = _kmG;
            pigmentB[idx] = _kmB;
            paintMass[idx] = clamp(trayMass + depAmt * 0.36, 0, 2.55);
          }
          spreadOut[bIdx] += depAmt * 0.024;
          if (bladeCov > touchedMask[idx]) touchedMask[idx] = bladeCov;
        }

        // C. Sculpt iconic Palette Knife geometry: flat troweled face + chatter steps + thick side squeeze beads + pushed front berm!
        const massNow = paintMass[idx];
        if (massNow > 0.03 && touchedMask[idx] > 0.015) {
          const sideBead = absU > 0.78 ? sstep(0.78, 0.94, absU) * 1.15 : 0;
          const frontBerm = lNorm > 0.48 ? sstep(0.48, 0.92, lNorm) * 0.65 : 0;
          const microStep = (steelLine - 0.5) * 0.28 + (bladeChatter - 0.5) * 0.32;
          const flatH = clamp(
            massNow * (0.44 * (1.12 - press * 0.25) + sideBead + frontBerm + microStep),
            0,
            3.8
          );
          paintHeight[idx] = paintHeight[idx] * 0.22 + flatH * 0.78;
        }
      }
    }

    // Commit blade load with sharp unblurred marble carry
    for (let i = 0; i < NUM_BRISTLES; i++) {
      const o = i * 4;
      const aw = absorbW[i];
      const curLoad = bristles[o + 3];
      if (aw > 0.005) {
        const avgR = absorbR[i] / aw;
        const avgG = absorbG[i] / aw;
        const avgB = absorbB[i] / aw;
        if (curLoad <= 0.025) {
          bristles[o] = avgR;
          bristles[o + 1] = avgG;
          bristles[o + 2] = avgB;
          bristles[o + 3] = 0.96;
        } else {
          // Long buttery knife carry: thick unmixed slabs stay visible well past the color seam!
          const mixSpeed = 0.015 + fluid * 0.038;
          const transferT = clamp(
            (aw * mixSpeed) / (curLoad * filCarryBias[i] + aw * mixSpeed + 0.16),
            0.006,
            0.34
          );
          oilMixRgbInto(bristles[o], bristles[o + 1], bristles[o + 2], avgR, avgG, avgB, transferT);
          bristles[o] = _kmR;
          bristles[o + 1] = _kmG;
          bristles[o + 2] = _kmB;
          bristles[o + 3] = clamp(curLoad + aw * 0.16 - spreadOut[i] * 0.09 * depleteScale, 0, 1.0);
        }
      } else if (curLoad > 0) {
        bristles[o + 3] = clamp(curLoad - spreadOut[i] * 0.12 * depleteScale, 0, 1.0);
      }
    }

    markBox(x0, y0, x1, y1);
  };

  // Crisper dab spacing scales dynamically with pressure radius so thin strokes stay continuous and thick strokes stay crisp
  if (pathPts.length === 1) {
    const pt = pathPts[0];
    if (isKnife) applyMixKnifeDab(pt.x, pt.y, pt.pressure, pt.hasPressure);
    else applyMixBrushDab(pt.x, pt.y, pt.pressure, pt.hasPressure);
  } else {
    for (let i = 0; i < pathPts.length - 1; i++) {
      const p0 = pathPts[i];
      const p1 = pathPts[i + 1];
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.25) {
        ux = dx / dist;
        uy = dy / dist;
      }
      const segR = Math.min(
        calcMixRadius(p0.pressure, p0.hasPressure),
        calcMixRadius(p1.pressure, p1.hasPressure)
      );
      const stepSpacing = Math.max(0.75, segR * (isKnife ? 0.22 : 0.24));
      const steps = Math.max(1, Math.ceil(dist / stepSpacing));
      const startS = i === 0 ? 0 : 1;
      for (let s = startS; s <= steps; s++) {
        const t = dist < 0.01 ? 1 : s / steps;
        const sx = p0.x + dx * t;
        const sy = p0.y + dy * t;
        const sp = p0.pressure + (p1.pressure - p0.pressure) * t;
        const hp = p0.hasPressure || p1.hasPressure;
        sArc += dist / steps;
        if (isKnife) applyMixKnifeDab(sx, sy, sp, hp);
        else applyMixBrushDab(sx, sy, sp, hp);
      }
    }
  }

  if (minDirtyX > maxDirtyX || minDirtyY > maxDirtyY) {
    return { rgba: out, smudgeMask: touchedMask };
  }

  // Tactile thick-impasto directional bevel relief (strictly zero-mean on flat paint -> zero grey wash!)
  // Pops crisp hog-bristle V-furrows, side squeeze beads, and knife chatter ridges even with oilWet off.
  const radL = wetLightAngle - 0.785;
  const lx = oilWet ? Math.cos(radL) * 0.67 : -0.45;
  const ly = oilWet ? Math.sin(radL) * 0.67 : -0.55;
  const lz = 0.70;
  const hLen = Math.hypot(lx, ly, lz + 1) || 1;
  const hx = lx / hLen;
  const hy = ly / hLen;
  const hz = (lz + 1) / hLen;
  const rawInt = clamp(wetLightIntensity, 0, 1);
  const reliefGain = oilWet ? 0.16 * (0.4 + 0.6 * rawInt) : 0.11;

  const rx0 = clamp(minDirtyX, 0, W - 1);
  const ry0 = clamp(minDirtyY, 0, H - 1);
  const rx1 = clamp(maxDirtyX, 0, W - 1);
  const ry1 = clamp(maxDirtyY, 0, H - 1);

  for (let y = ry0; y <= ry1; y++) {
    const yUp = y > 0 ? y - 1 : 0;
    const yDn = y < H - 1 ? y + 1 : H - 1;
    const row = y * W;
    for (let x = rx0; x <= rx1; x++) {
      const idx = row + x;
      let covW = touchedMask[idx];
      if (covW <= 0.005) continue;

      if (edgeFadeAlpha) {
        covW *= clamp(edgeFadeAlpha[idx], 0, 1);
        if (covW <= 0.005) {
          touchedMask[idx] = 0;
          continue;
        }
      }

      const mass = paintMass[idx];
      if (mass <= 0.012) {
        touchedMask[idx] = 0;
        continue;
      }

      const xLt = x > 0 ? x - 1 : 0;
      const xRt = x < W - 1 ? x + 1 : W - 1;
      const dhdx = (paintHeight[row + xRt] - paintHeight[row + xLt]) * 1.15;
      const dhdy = (paintHeight[yDn * W + x] - paintHeight[yUp * W + x]) * 1.15;
      const slope2 = dhdx * dhdx + dhdy * dhdy;

      let litR = pigmentR[idx];
      let litG = pigmentG[idx];
      let litB = pigmentB[idx];

      // Strictly symmetric zero-mean bevel on actual thick ridges (flat paint stays 100% exact RGB!)
      if (slope2 > 0.018) {
        const slope = Math.sqrt(slope2);
        const invN = 1 / Math.sqrt(slope2 + 1);
        const nx = -dhdx * invN;
        const ny = -dhdy * invN;
        const nz = invN;

        const bevelDot = clamp(nx * lx + ny * ly, -0.85, 0.85);
        const relief = clamp(bevelDot * reliefGain, -0.095, 0.095);
        // Zero-mean symmetric highlight/shadow preserves vibrant pigment chroma without darkening or mud
        if (relief > 0) {
          litR += (255 - litR) * (relief * 0.42);
          litG += (255 - litG) * (relief * 0.42);
          litB += (252 - litB) * (relief * 0.42);
        } else {
          const dk = 1 + relief;
          litR *= dk;
          litG *= dk;
          litB *= dk;
        }

        // Extra crisp specular catchlight on steep ridges when oilWet is enabled
        if (oilWet && rawInt > 0.01 && slope2 > 0.06) {
          const nDotH = nx * hx + ny * hy + nz * hz;
          if (nDotH > 0.90) {
            const slopeMask = sstep(0.26, 0.72, slope);
            const p2 = nDotH * nDotH;
            const p4 = p2 * p2;
            const p8 = p4 * p4;
            const p16 = p8 * p8;
            const p32 = p16 * p16;
            const p64 = p32 * p32;
            const specCap = isKnife ? 0.16 : 0.14;
            const spec = Math.min(specCap, p64 * 0.28 * slopeMask * rawInt);
            litR += (250 - litR) * spec;
            litG += (250 - litG) * spec;
            litB += (248 - litB) * spec;
          }
        }
      }

      // Compute final opacity matching PaintMixTraySim smoothCov (never drops existing opaque alpha!)
      const mCov = clamp(mass * 1.65, 0, 1);
      const smoothCov = mCov * mCov * (3 - 2 * mCov);
      const outA = Math.max(origAlpha[idx], smoothCov);

      const o4 = idx * 4;
      out[o4] = clamp(Math.round(litR), 0, 255);
      out[o4 + 1] = clamp(Math.round(litG), 0, 255);
      out[o4 + 2] = clamp(Math.round(litB), 0, 255);
      out[o4 + 3] = clamp(Math.round(outA * 255), 0, 255);
      touchedMask[idx] = clamp(covW, 0, 1);
    }
  }

  return { rgba: out, smudgeMask: touchedMask };
}

export function smudgePaint(p: SmudgeParams): SmudgeResult {
  if (p.mixerLasso) {
    return noiseSmudgePaint(p);
  }
  if (p.oilSmudge && p.oilMix) {
    return oilMixPaint(p);
  }
  if (p.oilSmudge) {
    return oilSmudgePaint(p);
  }
  if (p.wetSmudge) {
    return wetSmudgePaint(p);
  }
  const {
    srcRgba,
    mask,
    alphaMask = null,
    edgeFadeAlpha = null,
    edgeFadeMix = null,
    opMask = null,
    dryMask = null,
    flowX = null,
    flowY = null,
    alongProg = null,
    strokeLen,
    W,
    H,
    ox,
    oy,
    bandW,
    bristleW,
    edge,
    dry,
    blur = 0,
    edgeBlurNoise = 0,
    wobble = 0,
    spacing = 1,
    curve = 0.25,
    opacity = 1,
    phi,
    seed,
    oilWet = false,
    wetLightAngle = 0,
    wetLightIntensity = 1,
    smudgePickup = 0.70,
    smudgeMix = 0.60,
    smudgeRadius = 0.55,
    smudgeCarry = 0.72,
    smudgeDilution = false,
    noiseScale = 1,
    edgeJitter = 0,
    edgeJitterSpacing = 45,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
  } = p;

  const N = W * H;
  const seedA = alphaMask ? new Float32Array(alphaMask) : null;
  const seedD = dryMask ? new Float32Array(dryMask) : null;
  const seedFx = flowX ? new Float32Array(flowX) : null;
  const seedFy = flowY ? new Float32Array(flowY) : null;
  const seedAlong = alongProg ? new Float32Array(alongProg) : null;
  const sd = chamfer(mask, W, H, 0);
  {
    const dOut = chamfer(mask, W, H, 1, seedA, seedD, seedFx, seedFy, seedAlong);
    for (let i = 0; i < N; i++) {
      sd[i] -= dOut[i];
    }
  }

  const dryN = clamp(dry, 0, 1);
  const edgeN = clamp(edge, 0, 1);
  const sp = clamp(spacing, 0.25, 2.5);
  const crv = clamp(curve, 0, 1);
  const masterOp = clamp(opacity, 0.05, 1);
  const pickupN = clamp(smudgePickup, 0.04, 1);
  const mixN = clamp(smudgeMix, 0.04, 1);
  const radN = clamp(smudgeRadius, 0.04, 1);
  const carryN = clamp(smudgeCarry, 0.04, 1);

  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  const bWidth = Math.max(1.2, bristleW * 0.48);

  const resScale = clamp(Number.isFinite(noiseScale) ? noiseScale : 1, 0.75, 3.0);
  const jitCtx = createBrushEdgeJitter(edgeJitter, edgeJitterSpacing, bandW, resScale, seed);
  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const dryScaleN = clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300);
  const invPaperScale = 100 / texScale;
  const invDryScale = canvasTextureEnabled ? invPaperScale * (100 / dryScaleN) : 100 / dryScaleN;
  const texProf = getCanvasTextureProfile(canvasTextureEnabled);

  const feather = Math.max(5.5, blur * 1.0 + bandW * 0.20);
  const blurNoiseN = blur > 0.5 ? clamp(edgeBlurNoise, 0, 1) : 0;
  const wobAmp = wobble > 0 ? wobble * 1.15 : 0;
  const bristleFringe = Math.max(7, bandW * (0.24 + 0.38 * edgeN));

  const covBuf = new Float32Array(N);
  let minAx = W - 1;
  let minAy = H - 1;
  let maxAx = 0;
  let maxAy = 0;

  for (let y = 0; y < H; y++) {
    const gy = oy + y;
    const row = y * W;
    const ym = y > 1 ? y - 2 : 0;
    const yp = y < H - 2 ? y + 2 : H - 1;
    for (let x = 0; x < W; x++) {
      const gx = ox + x;
      const i = row + x;
      const sBase = sd[i];
      let dVal = sBase;
      const fAlpha = edgeFadeAlpha ? edgeFadeAlpha[i] : 0;
      const fMix = edgeFadeMix ? edgeFadeMix[i] : 0;
      if (dVal < -feather - wobAmp - bristleFringe - jitCtx.outerPad - 4 && !(fMix > 0.001 && fAlpha > 0.004)) continue;

      const rx = gx * 0.8 - gy * 0.6;
      const ry = gx * 0.6 + gy * 0.8;

      if (wobAmp > 0) {
        const wn =
          (snoise(rx * 0.042, ry * 0.042, seed + 501) - 0.5) * 1.35 +
          (snoise(gx * 0.13, gy * 0.13, seed + 509) - 0.5) * 0.65;
        dVal += wn * wobAmp;
      }

      const fx = seedFx ? seedFx[i] : 0;
      const fy = seedFy ? seedFy[i] : 0;
      const hasFlow = seedFx !== null && seedFy !== null && fx * fx + fy * fy > 0.04;
      const ux = hasFlow ? fx : cosP;
      const uy = hasFlow ? fy : sinP;
      const sCoord = gx * ux + gy * uy;
      const tCoord = -gx * uy + gy * ux;
      const xm = x > 1 ? x - 2 : 0;
      const xp = x < W - 2 ? x + 2 : W - 1;
      const nx = sd[row + xp] - sd[row + xm];
      const ny = sd[yp * W + x] - sd[ym * W + x];
      const dd = nx * ux + ny * uy;
      const endAlign = Math.sqrt((dd * dd) / (nx * nx + ny * ny + 1e-6));
      const bTooth = snoise(tCoord / (bWidth * 1.25), sCoord * 0.022, seed + 521);
      const bBreak = snoise(rx * 0.085, ry * 0.085, seed + 541);
      dVal += (bTooth * 0.65 + bBreak * 0.35 - 0.36) * bristleFringe * (0.48 + 0.96 * endAlign);
      let jitHole = 1;
      if (jitCtx.active) {
        const toothVal = samplePaperToothInv(gx, gy, invPaperScale, canvasTextureEnabled);
        computeBrushEdgeJitter(jitCtx, gx, gy, sBase, ux, uy, endAlign, toothVal);
        dVal += _jitShift;
        jitHole = _jitHole;
      }
      if (blurNoiseN > 0.005) {
        dVal +=
          (vnoise(gx * 0.09, gy * 0.09, seed + 701) - 0.5) * feather * 0.42 * blurNoiseN +
          (hash(gx, gy, seed + 709) - 0.5) * Math.min(feather * 0.32, 14) * blurNoiseN;
      }

      const rawCov = dVal < -feather - 4 ? 0 : sstep(-feather, 3.0, dVal);
      const pAlpha = alphaMask
        ? mask[i]
          ? clamp(alphaMask[i], 0, 1)
          : clamp((seedA ? seedA[i] : 0) * 3.0, 0.25, 1)
        : 1;
      let cov = rawCov * pAlpha * jitHole;
      if (blurNoiseN > 0.005 && cov > 0.005 && cov < 0.995) {
        const grain =
          (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
          (vnoise(gx * 0.22, gy * 0.22, seed + 727) - 0.5) * 0.52;
        cov = clamp(cov + grain * blurNoiseN * 3.5 * cov * (1 - cov), 0, 1);
      }
      if (fMix > 0.001) {
        cov = clamp(cov * (1 - fMix) + fAlpha * fMix, 0, 1);
      }
      if (cov > 0.005) {
        covBuf[i] = cov;
        if (x < minAx) minAx = x;
        if (x > maxAx) maxAx = x;
        if (y < minAy) minAy = y;
        if (y > maxAy) maxAy = y;
      }
    }
  }

  const out = new Uint8Array(srcRgba.length);
  out.set(srcRgba);
  if (minAx > maxAx || minAy > maxAy) {
    return { rgba: out, smudgeMask: covBuf };
  }

  // Build working brush-reservoir buffer seeded cleanly from canvas pixels
  const resR = new Float32Array(N);
  const resG = new Float32Array(N);
  const resB = new Float32Array(N);
  const resA = new Float32Array(N);
  const inv255 = 1 / 255;
  for (let i = 0; i < N; i++) {
    const o4 = i * 4;
    resR[i] = srcRgba[o4];
    resG[i] = srcRgba[o4 + 1];
    resB[i] = srcRgba[o4 + 2];
    resA[i] = srcRgba[o4 + 3] * inv255;
  }

  const { order, minS: stdMinS, invSpan: stdInvSpan } = buildDirectionalOrderBins(
    covBuf,
    seedAlong,
    W,
    ox,
    oy,
    minAx,
    maxAx,
    minAy,
    maxAy,
    cosP,
    sinP
  );

  const fCoarse = 1 / Math.max(12, bandW * 0.68);
  const fFine = 1 / Math.max(3, bristleW * 0.9);
  const hopBase = clamp(bandW * (0.14 + radN * 0.22) * (0.85 + 0.15 / Math.sqrt(sp)), 2.5, 22.0);
  const meanTapPx = 1.21 * hopBase;
  const wetDragScale = 0.24 + Math.pow(1 - dryN, 1.10) * 1.18;
  const reach = clamp(bandW * (0.36 + carryN * 1.45) * wetDragScale, 8, 175);
  const carryHalfLifePx = clamp(bandW * (0.55 + carryN * 4.2) * (0.26 + Math.pow(1 - dryN, 1.10) * 1.18), 12, 540);
  const stepDecay = Math.exp(-meanTapPx / carryHalfLifePx);
  const latMixRadius = clamp(bandW * (0.06 + radN * 0.26) * (0.45 + 0.65 * (1 - dryN)), 1.5, 22.0);
  const effectiveLen = Math.max(bandW * 1.4, strokeLen ?? bandW * 3);

  const hopFracs = [0.55, 1.0, 1.75, 2.7] as const;
  const hopWeights = [0.36, 0.30, 0.21, 0.13] as const;
  const baseDryResistFactor = 0.28 + 0.72 * Math.pow(1 - dryN, 0.88);

  for (let idxPos = 0; idxPos < order.length; idxPos++) {
    const i = order[idxPos];
    const cov = covBuf[i];
    const y = (i / W) | 0;
    const x = i - y * W;
    const gy = oy + y;
    const gx = ox + x;

    const rx = gx * 0.8 - gy * 0.6;
    const ry = gx * 0.6 + gy * 0.8;

    const fx = seedFx ? seedFx[i] : 0;
    const fy = seedFy ? seedFy[i] : 0;
    const hasFlow = seedFx !== null && seedFy !== null && fx * fx + fy * fy > 0.04;
    const ux = hasFlow ? fx : cosP;
    const uy = hasFlow ? fy : sinP;
    const vx = -uy;
    const vy = ux;

    const sCoord = gx * ux + gy * uy;
    const tCoord = -gx * uy + gy * ux;

    const tWave = (snoise(sCoord * 0.016, tCoord * 0.016, seed + 17) - 0.5) * bandW * 0.32 * crv;
    const bristleId = (tCoord + tWave) / bWidth;
    const bCarry =
      (snoise(bristleId * 1.15, sCoord * 0.011, seed + 31) - 0.5) * 1.15 +
      (snoise(bristleId * 2.55, sCoord * 0.026, seed + 71) - 0.5) * 0.45;
    const bRidge = snoise(bristleId * 2.1, sCoord * 0.032, seed + 89);

    const swirlS = snoise(rx * fCoarse, ry * fCoarse, seed + 101) - 0.5;
    const swirlT = snoise(rx * fCoarse, ry * fCoarse, seed + 211) - 0.5;
    const grainJit = snoise(rx * fFine, ry * fFine, seed + 307) - 0.5;

    const localDry = seedD ? clamp(seedD[i], 0, 1) : dryN;
    const localWet = 1 - localDry;
    const lwPow = localWet * (0.94 + 0.06 * localWet);
    const localWetScale = 0.18 + lwPow * 1.24;
    const localReach = seedD
      ? clamp(bandW * (0.34 + carryN * 1.45) * localWetScale, 7, 180)
      : reach;
    const localHalfLifePx = seedD
      ? clamp(bandW * (0.52 + carryN * 4.2) * (0.18 + lwPow * 1.22), 10, 560)
      : carryHalfLifePx;
    const localStepDecay = seedD ? Math.exp(-meanTapPx / localHalfLifePx) : stepDecay;
    const localLatRadius = seedD
      ? clamp(bandW * (0.05 + radN * 0.26) * (0.35 + 0.72 * localWet), 1.4, 24.0)
      : latMixRadius;

    const tooth = sampleDryToothInv(gx, gy, invDryScale, canvasTextureEnabled);
    const effTooth = 0.5 + (tooth - 0.5) * texProf.dryCatchGain;
    const dryToothScumble =
      localDry > 0.22
        ? sstep(localDry * 0.56 - 0.16, localDry * 0.56 + 0.14, effTooth * 0.64 + bRidge * 0.36)
        : 1;
    const dryResistFactor = seedD
      ? 0.28 + 0.72 * Math.pow(localWet, 0.88)
      : baseDryResistFactor;
    const dryResist = clamp(
      dryResistFactor * (0.44 + 0.56 * dryToothScumble),
      0.20,
      1
    );

    let upR = 0;
    let upG = 0;
    let upB = 0;
    let upA = 0;
    let upW = 0;
    let pigmentW = 0;

    for (let t = 0; t < hopFracs.length; t++) {
      const stepBack = clamp(
        hopFracs[t] * hopBase + bCarry * hopBase * 0.55 + swirlS * hopBase * 0.40,
        1.5,
        localReach
      );
      const tOff = swirlT * localLatRadius + grainJit * bWidth * 1.1 + (bRidge - 0.5) * localLatRadius * 0.45 * crv;
      const sx = clamp(Math.round(x - ux * stepBack + vx * tOff), 0, W - 1);
      const sy = clamp(Math.round(y - uy * stepBack + vy * tOff), 0, H - 1);
      const sIdx = sy * W + sx;
      const w = hopWeights[t];
      const sa = resA[sIdx];
      upW += w;
      if (sa > 0.002) {
        pigmentW += w;
        upR += resR[sIdx] * sa * w;
        upG += resG[sIdx] * sa * w;
        upB += resB[sIdx] * sa * w;
        upA += sa * w;
      }
    }

    const crossCount = !alphaMask ? 2 : 1;
    for (let c = 1; c <= crossCount; c++) {
      const latScale = c === 1 ? localLatRadius : localLatRadius * 1.85;
      for (let sgn = -1; sgn <= 1; sgn += 2) {
        const sx = clamp(Math.round(x + vx * sgn * latScale - ux * hopBase * (c === 1 ? 0.30 : -0.40)), 0, W - 1);
        const sy = clamp(Math.round(y + vy * sgn * latScale - uy * hopBase * (c === 1 ? 0.30 : -0.40)), 0, H - 1);
        const sIdx = sy * W + sx;
        const sa = resA[sIdx];
        if (sa <= 0.002 && covBuf[sIdx] <= 0.005) continue;
        const w = (0.16 + 0.14 * radN) * (c === 1 ? 1.0 : 0.50 * localWet);
        upW += w;
        if (sa > 0.002) {
          pigmentW += w;
          upR += resR[sIdx] * sa * w;
          upG += resG[sIdx] * sa * w;
          upB += resB[sIdx] * sa * w;
          upA += sa * w;
        }
      }
    }

    const o4 = i * 4;
    const origA = srcRgba[o4 + 3] * inv255;
    const carriedA = upW > 0 ? upA / upW : 0;
    const solidCarriedA = pigmentW > 0 ? upA / pigmentW : origA;
    if (carriedA <= 0.002 && origA <= 0.002) continue;

    const pickupRate = clamp((0.20 + pickupN * 0.74) * dryResist, 0.10, 0.96);
    const mixRate = clamp((0.18 + mixN * 0.78) * dryResist, 0.08, 0.95);

    const cR = upA > 0.002 ? clamp(upR / upA, 0, 255) : srcRgba[o4];
    const cG = upA > 0.002 ? clamp(upG / upA, 0, 255) : srcRgba[o4 + 1];
    const cB = upA > 0.002 ? clamp(upB / upA, 0, 255) : srcRgba[o4 + 2];

    const progVal = seedAlong ? seedAlong[i] : clamp((gx * cosP + gy * sinP - stdMinS) * stdInvSpan, 0, 1);
    const tailZone = sstep(0.68, 1.0, progVal);
    const outerZone = sstep(0.55, 0.05, cov);
    const edgeBlend = Math.max(tailZone * 0.80, outerZone * 0.72);
    const tailDeplete = (1 - progVal * (1 - carryN * 0.84) * (0.16 + 0.20 * localDry)) * (1 - tailZone * 0.36);

    let mixR = cR;
    let mixG = cG;
    let mixB = cB;
    if (origA > 0.03 && upA > 0.002) {
      const ratioA = smudgeDilution ? carriedA : solidCarriedA;
      const optMixT = clamp(
        (0.14 + mixRate * 0.80) *
          clamp(ratioA / Math.max(0.12, origA), smudgeDilution ? 0.32 : 0.55, 1.15) *
          (1 - edgeBlend * 0.42),
        0.06,
        0.95
      );
      const [kmR, kmG, kmB] = kmMixRgb(srcRgba[o4], srcRgba[o4 + 1], srcRgba[o4 + 2], cR, cG, cB, optMixT);
      mixR = kmR;
      mixG = kmG;
      mixB = kmB;
    } else if (origA > 0.03) {
      mixR = srcRgba[o4];
      mixG = srcRgba[o4 + 1];
      mixB = srcRgba[o4 + 2];
    }

    let newResA: number;
    let targetA: number;

    if (origA > 0.03) {
      const loadRate = clamp(pickupRate * (0.42 + 0.50 * cov), 0.14, 0.94);
      const decCarried = (smudgeDilution ? carriedA : solidCarriedA) * localStepDecay;
      newResA = clamp(decCarried + (origA - decCarried) * loadRate, 0, 1);
      const smudgeReplace = clamp(pickupRate * (0.50 + 0.32 * localWet), 0.12, 0.88);
      if (smudgeDilution) {
        targetA = clamp(
          (origA * (1 - smudgeReplace) + Math.max(origA * 0.48, decCarried) * smudgeReplace) *
            (0.76 + 0.24 * (1 - localWet * 0.5)),
          0,
          1
        );
      } else {
        targetA = clamp(
          Math.max(origA * 0.96, origA * (1 - smudgeReplace) + Math.max(origA, decCarried) * smudgeReplace),
          0,
          1
        );
      }
      if (cov > 0.06) {
        const resAbsorb = clamp(
          (0.06 + (1 - carryN) * 0.28 + localDry * 0.34) * (0.45 + 0.55 * pickupN),
          0.04,
          0.62
        );
        resR[i] = cR + (srcRgba[o4] - cR) * resAbsorb;
        resG[i] = cG + (srcRgba[o4 + 1] - cG) * resAbsorb;
        resB[i] = cB + (srcRgba[o4 + 2] - cB) * resAbsorb;
        resA[i] = smudgeDilution ? newResA : Math.max(origA * 0.95, newResA);
      }
    } else {
      const toothGrab = smudgeDilution ? 0.97 + 0.03 * tooth : 0.985 + 0.015 * tooth;
      newResA = clamp(carriedA * localStepDecay * toothGrab, 0, 1);
      const dryToothGrab = 0.62 + 0.38 * dryToothScumble;
      const depositEff = smudgeDilution
        ? clamp((0.50 + pickupN * 0.34 + carryN * 0.12) * tailDeplete * dryToothGrab, 0.18, 0.94)
        : clamp((0.76 + pickupN * 0.24 + carryN * 0.14) * tailDeplete * dryToothGrab, 0.32, 1.0);
      targetA = smudgeDilution
        ? clamp(origA + (newResA * depositEff - origA) * 0.90, 0, 1)
        : clamp(newResA * depositEff, 0, 1);
      if (cov > 0.06) {
        resR[i] = mixR;
        resG[i] = mixG;
        resB[i] = mixB;
        resA[i] = newResA;
      }
    }

    const ridgeShade = 1 + (bRidge - 0.5) * (0.04 + 0.10 * localDry);
    const finalR = clamp(Math.round(mixR * ridgeShade), 0, 255);
    const finalG = clamp(Math.round(mixG * ridgeShade), 0, 255);
    const finalB = clamp(Math.round(mixB * ridgeShade), 0, 255);

    const dryCovScale = localDry > 0.22 ? 1 - localDry * 0.48 * (1 - dryToothScumble) : 1;
    const pOp = opMask ? opMask[i] : 1;
    const covEdge = clamp(Math.pow(cov, 0.68), 0, 1);
    const mixStr = clamp(
      (cov * 0.60 + covEdge * 0.40) *
        (1 - tailZone * 0.40) *
        dryCovScale *
        pOp *
        masterOp *
        dryResist *
        (0.74 + 0.26 * Math.max(pickupN, mixN)),
      0,
      1
    );
    const outA = origA + (targetA - origA) * mixStr;
    if (outA <= 0.002) {
      out[o4] = 0;
      out[o4 + 1] = 0;
      out[o4 + 2] = 0;
      out[o4 + 3] = 0;
      continue;
    }

    if (origA <= 0.002) {
      out[o4] = finalR;
      out[o4 + 1] = finalG;
      out[o4 + 2] = finalB;
      out[o4 + 3] = clamp(Math.round(outA * 255), 0, 255);
    } else {
      const origPreR = srcRgba[o4] * origA;
      const origPreG = srcRgba[o4 + 1] * origA;
      const origPreB = srcRgba[o4 + 2] * origA;
      const mixPreR = finalR * targetA;
      const mixPreG = finalG * targetA;
      const mixPreB = finalB * targetA;

      out[o4] = clamp(Math.round((origPreR + (mixPreR - origPreR) * mixStr) / outA), 0, 255);
      out[o4 + 1] = clamp(Math.round((origPreG + (mixPreG - origPreG) * mixStr) / outA), 0, 255);
      out[o4 + 2] = clamp(Math.round((origPreB + (mixPreB - origPreB) * mixStr) / outA), 0, 255);
      out[o4 + 3] = clamp(Math.round(outA * 255), 0, 255);
    }
  }

  const lightInt = clamp(Number.isFinite(wetLightIntensity) ? wetLightIntensity : 1, 0, 2.5);
  if (oilWet && lightInt > 0.004) {
    const sHeight = new Float32Array(N);
    const lipSpan = clamp(bandW * 0.065, 1.5, 3.2);
    const hairScale = 1 / Math.max(1.4, bWidth * 0.85);
    for (let y = minAy; y <= maxAy; y++) {
      const gy = oy + y;
      const row = y * W;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        const cov = covBuf[i];
        const a = out[i * 4 + 3];
        if (cov <= 0.02 || a <= 8) continue;
        const gx = ox + x;
        const sCoord = gx * cosP + gy * sinP;
        const tCoord = -gx * sinP + gy * cosP;
        const hairPrimary = snoise(tCoord * hairScale, sCoord * 0.016, seed + 613);
        const hairFine = snoise(tCoord * hairScale * 2.2, sCoord * 0.038, seed + 623);
        const tooth = samplePaperToothInv(gx, gy, invPaperScale, canvasTextureEnabled);
        const micro = snoise(gx * 0.42, gy * 0.42, seed + 631) * 0.16;
        const bevel = sstep(-1.0, lipSpan, sd[i]);
        sHeight[i] =
          (0.18 + hairPrimary * 0.4 + hairFine * 0.22 + tooth * 0.2 * texProf.reliefScale + micro) *
          bevel *
          cov *
          (a / 255);
      }
    }

    const { lx, ly, lz, hx, hy, hz } = computeUnifiedWetLight(wetLightAngle);
    const wetSheen = 0.28 + 0.72 * (1 - dryN);
    const relief = clamp(2.1 + bandW * 0.018, 2.1, 3.5);
    const shadeScale = (0.25 + 0.75 * lightInt) * (0.65 + 0.35 * (1 - dryN));
    const specCap = clamp((lightInt <= 1 ? 0.58 * lightInt : 0.58 + (lightInt - 1) * 0.25) * wetSheen, 0, 0.86);

    for (let y = minAy; y <= maxAy; y++) {
      const row = y * W;
      const gy = oy + y;
      const yU = y > 0 ? (y - 1) * W : row;
      const yD = y < H - 1 ? (y + 1) * W : row;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        if (covBuf[i] <= 0.02 || out[i * 4 + 3] <= 8) continue;
        const gx = ox + x;
        const hC = sHeight[i];
        const hL = x > 0 ? sHeight[i - 1] : hC * 0.5;
        const hR = x < W - 1 ? sHeight[i + 1] : hC * 0.5;
        const hU = sHeight[yU + x];
        const hD = sHeight[yD + x];
        const nx = (hL - hR) * relief;
        const ny = (hU - hD) * relief;
        const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const nnx = nx * invLen;
        const nny = ny * invLen;
        const nnz = invLen;
        const nDotL = nnx * lx + nny * ly + nnz * lz;
        const nDotH = nnx * hx + nny * hy + nnz * hz;
        const shade = clamp(1 + (-0.08 + 0.14 * nDotL) * shadeScale, 0.80, 1.11);

        const rx = gx * 0.8 - gy * 0.6;
        const ry = gx * 0.6 + gy * 0.8;
        const pMacro = snoise(rx * 0.016, ry * 0.016, seed + 709);
        const pMeso = snoise(rx * 0.058, ry * 0.058, seed + 741);
        const tooth = samplePaperToothInv(gx, gy, invPaperScale, canvasTextureEnabled);
        const wetPool = sstep(0.3, 0.72, pMacro * 0.55 + pMeso * 0.3 + hC * 0.18);
        const microSparkle = sstep(0.3, 0.78, (0.5 + (tooth - 0.5) * texProf.reliefScale) * 0.62 + hC * 0.38);

        let spec = 0;
        if (nDotH > 0.38) {
          const p2 = nDotH * nDotH;
          const p4 = p2 * p2;
          const p8 = p4 * p4;
          const p24 = p8 * p8 * p8;
          const p64 = p24 * p24 * p4;
          const satinBloom = p8 * 0.11 * (0.35 + 0.65 * wetPool);
          const toothGlint = (p24 * 0.22 + p64 * 0.32) * (0.28 + 0.72 * wetPool) * microSparkle;
          spec = clamp((satinBloom + toothGlint) * lightInt, 0, specCap);
        }

        const o4 = i * 4;
        const r0 = clamp(out[o4] * shade, 0, 255);
        const g0 = clamp(out[o4 + 1] * shade, 0, 255);
        const b0 = clamp(out[o4 + 2] * shade, 0, 255);
        out[o4] = clamp(Math.round(r0 + (244 - r0) * spec), 0, 255);
        out[o4 + 1] = clamp(Math.round(g0 + (246 - g0) * spec), 0, 255);
        out[o4 + 2] = clamp(Math.round(b0 + (243 - b0) * spec), 0, 255);
      }
    }
  }

  return { rgba: out, smudgeMask: covBuf };
}

export interface OilBrushParams {
  mask: Uint8Array;
  alphaMask: Float32Array | null;
  edgeFadeAlpha?: Float32Array | null;
  edgeFadeMix?: Float32Array | null;
  opMask?: Float32Array | null;
  dryMask: Float32Array | null;
  pressureMask?: Float32Array | null;
  speedMask?: Float32Array | null;
  bendMask?: Float32Array | null;
  flowX: Float32Array | null;
  flowY: Float32Array | null;
  acrossDist: Float32Array | null;
  alongProg: Float32Array | null;
  strokeLen?: number;
  srcRgba?: Uint8ClampedArray | null;
  W: number;
  H: number;
  ox: number;
  oy: number;
  fg: [number, number, number];
  bandW: number;
  bristleW: number;
  edge: number;
  dry: number;
  cv: number;
  wc?: number;
  blur?: number;
  edgeBlurNoise?: number;
  wobble?: number;
  opacity?: number;
  phi: number;
  seed: number;
  oilWet?: boolean;
  globalCanvasWet?: boolean;
  wetLightAngle?: number;
  wetLightIntensity?: number;
  bristleVar?: number;
  strokeVar?: number;
  oilBristleStyle?: 'hogFlat' | 'filbert' | 'bright' | 'rake' | 'sable' | 'scumble' | 'dagger' | 'knife';
  accumulateReal?: boolean;
  // Fan brush specifics
  fanSpread?: number;
  fanSeparation?: number;
  fanStiffness?: number;
  fanLoad?: number;
  // Wash brush specifics
  washDilution?: number;
  washConcentration?: number;
  washPooling?: number;
  washAbsorption?: number;
  // Watercolor brush specifics
  wcDilution?: number;
  wcPigment?: number;
  wcGranulation?: number;
  wcBloom?: number;
  wcEdgeDark?: number;
  edgeJitter?: number;
  edgeJitterSpacing?: number;
  dirtyColors?: number[] | null;
  dryScale?: number;
  canvasTextureScale?: number;
  canvasTextureEnabled?: boolean;
  wetPaper?: boolean;
  strokePoints?: Array<{ x: number; y: number; pressure?: number; hasPressure?: boolean }>;
  oilMixPressureSize?: number;
  oilMixPressureOpacity?: number;
  oilMixPressureDry?: number;
  oilMixPressureSizeCurve?: number;
  // Gouache Paint Pro specifics
  gouacheProStyle?: 'flatBlock' | 'filbertCream' | 'roundDetail' | 'wetReactivate' | 'dryTooth' | 'washUnderpaint' | 'heavyStroke';
  gouacheProFlow?: number;
  gouacheProReactivate?: number;
  gouacheProChalk?: number;
  gouacheProTooth?: number;
  lassoArchSign?: number | null;
  lassoSpeed?: number | null;
  heavyStrokeAlpha?: number;
}

export function oilBrushPaint(p: OilBrushParams): Uint8Array {
  const {
    mask,
    alphaMask,
    opMask = null,
    dryMask,
    flowX,
    flowY,
    acrossDist,
    alongProg,
    strokeLen,
    srcRgba = null,
    W,
    H,
    ox,
    oy,
    fg,
    bandW,
    bristleW,
    edge,
    dry,
    cv,
    wc = 0,
    blur = 0,
    edgeBlurNoise = 0,
    opacity = 1,
    phi,
    seed,
    oilWet = false,
    globalCanvasWet = false,
    wetLightAngle = 0,
    wetLightIntensity = 1,
    bristleVar = 0.38,
    strokeVar = 0.25,
    oilBristleStyle = 'hogFlat',
    accumulateReal = false,
    edgeJitter = 0,
    edgeJitterSpacing = 45,
    dirtyColors = null,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
  } = p;

  const isFilbert = oilBristleStyle === 'filbert';
  const isBright = oilBristleStyle === 'bright';
  const isRake = oilBristleStyle === 'rake';
  const isSable = oilBristleStyle === 'sable';
  const isScumble = oilBristleStyle === 'scumble';
  const isDagger = oilBristleStyle === 'dagger';
  const isKnife = oilBristleStyle === 'knife';

  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const dryScaleN = clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300);
  const invPaperScale = 100 / texScale;
  const invDryScale = canvasTextureEnabled ? invPaperScale * (100 / dryScaleN) : 100 / dryScaleN;
  const texProf = getCanvasTextureProfile(canvasTextureEnabled);
  const dirtySlotCount = dirtyColors && dirtyColors.length >= 6 ? Math.floor(dirtyColors.length / 3) : 0;
  const hasDirtyRibbon = dirtySlotCount >= 2;

  const N = W * H;
  const out = new Uint8Array(N * 4);
  const heightBuf = new Float32Array(N);
  const covBuf = new Float32Array(N);

  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  const jitCtx = createBrushEdgeJitter(edgeJitter, edgeJitterSpacing, bandW, 1, seed);
  const masterOp = clamp(opacity, 0.05, 1);
  const baseDryN = clamp(dry, 0, 1);
  const edgeN = clamp(edge, 0, 1);
  const blurSoftN = blur > 0.5 ? clamp(blur / 100, 0, 1) : 0;
  const blurNoiseN = blur > 0.5 ? clamp(edgeBlurNoise, 0, 1) : 0;
  const bWidthBase = Math.max(1.5, bristleW * 0.58);
  const bWidth = isSable
    ? Math.max(0.85, bWidthBase * 0.50)
    : isRake
    ? Math.max(2.1, bWidthBase * 1.48)
    : isKnife
    ? Math.max(3.4, bWidthBase * 2.25)
    : isBright
    ? Math.max(1.6, bWidthBase * 1.15)
    : bWidthBase;
  const bFreq = clamp(bandW / bWidth, isKnife ? 4 : 6, isSable ? 58 : 34);
  const effectiveLen = Math.max(bandW * 2.5, strokeLen ?? bandW * 4);
  const accumScale = accumulateReal
    ? clamp(0.76 + (effectiveLen / (bandW * 6.5)) * 0.36, 0.78, 1.32)
    : 1;
  const bVar = clamp(bristleVar, 0, 1);
  const sVar = clamp(strokeVar, 0, 1);
  const [rawH, rawS, rawL] = rgb2hsl(fg[0], fg[1], fg[2]);

  // Per-stroke pigment batch variation (hue, saturation, lightness + gentle longitudinal drift)
  const strokeRng = createRng((seed ^ 0x9e3779b9) >>> 0);
  strokeRng();
  strokeRng();
  strokeRng();
  const rHue = (strokeRng() - 0.5) * 2;
  const rSat = (strokeRng() - 0.5) * 2;
  const rVal = (strokeRng() - 0.5) * 2;
  const rDrift = (strokeRng() - 0.5) * 2;
  const hueDamp = clamp(rawS * 3.5 + 0.22, 0.22, 1);

  const fH = ((rawH + rHue * sVar * 24 * hueDamp) % 360 + 360) % 360;
  const fS = clamp(rawS + rSat * sVar * 0.18, 0, 1);
  const fL = clamp(rawL + rVal * sVar * 0.12, 0.03, 0.97);
  const [sBaseR, sBaseG, sBaseB] = hsl2rgb(fH, fS, fL);

  // Precompute stroke-varied loaded fg Kubelka-Munk K/S
  const fgLinR = SRGB_TO_LIN[clamp(Math.round(sBaseR), 0, 255)];
  const fgLinG = SRGB_TO_LIN[clamp(Math.round(sBaseG), 0, 255)];
  const fgLinB = SRGB_TO_LIN[clamp(Math.round(sBaseB), 0, 255)];
  const fr0 = clamp(KM_M[0][0] * fgLinR + KM_M[0][1] * fgLinG + KM_M[0][2] * fgLinB, 0.008, 0.996);
  const fr1 = clamp(KM_M[1][0] * fgLinR + KM_M[1][1] * fgLinG + KM_M[1][2] * fgLinB, 0.008, 0.996);
  const fr2 = clamp(KM_M[2][0] * fgLinR + KM_M[2][1] * fgLinG + KM_M[2][2] * fgLinB, 0.008, 0.996);
  const fr3 = clamp(KM_M[3][0] * fgLinR + KM_M[3][1] * fgLinG + KM_M[3][2] * fgLinB, 0.008, 0.996);
  const fr4 = clamp(KM_M[4][0] * fgLinR + KM_M[4][1] * fgLinG + KM_M[4][2] * fgLinB, 0.008, 0.996);
  const fr5 = clamp(KM_M[5][0] * fgLinR + KM_M[5][1] * fgLinG + KM_M[5][2] * fgLinB, 0.008, 0.996);
  const fkm0 = ((1 - fr0) * (1 - fr0)) / (2 * fr0);
  const fkm1 = ((1 - fr1) * (1 - fr1)) / (2 * fr1);
  const fkm2 = ((1 - fr2) * (1 - fr2)) / (2 * fr2);
  const fkm3 = ((1 - fr3) * (1 - fr3)) / (2 * fr3);
  const fkm4 = ((1 - fr4) * (1 - fr4)) / (2 * fr4);
  const fkm5 = ((1 - fr5) * (1 - fr5)) / (2 * fr5);

  let minAx = W - 1;
  let minAy = H - 1;
  let maxAx = 0;
  let maxAy = 0;

  for (let y = 0; y < H; y++) {
    const gy = oy + y;
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      const rawA = alphaMask ? alphaMask[i] : mask[i] ? 1 : 0;
      if (rawA <= 0.015) continue;

      const gx = ox + x;
      const ux = flowX ? flowX[i] : cosP;
      const uy = flowY ? flowY[i] : sinP;
      const u = acrossDist ? acrossDist[i] : 0;
      const absU = u < 0 ? -u : u;
      const prog = alongProg ? alongProg[i] : 0.5;
      const accumFade = accumulateReal
        ? sstep(0.24, 0.96, clamp(prog * accumScale, 0, 1))
        : 0;
      const localDry = clamp((dryMask ? dryMask[i] : baseDryN) + accumFade * 0.48, 0, 1);

      // Smooth arc-length coordinate along the curved spine (zero tangent-rotation moire)
      const sArc = prog * effectiveLen;
      const uJit =
        (snoise(u * 3.4, sArc * 0.012, seed + 17) - 0.5) * (isKnife ? 0.025 : isSable ? 0.055 : 0.12) +
        (snoise(gx * 0.026, gy * 0.026, seed + 23) - 0.5) * (isKnife ? 0.01 : 0.045);
      const uWarp = u + uJit;
      const bPos = uWarp * bFreq * 0.54;

      // Non-periodic clumped hog-bristle bundles + sharp V-furrows + creamy split plateaus
      const clumpRaw = snoise(bPos * 0.58, sArc * 0.0055, seed + 41);
      const tuftRaw = snoise(bPos * 1.42 + clumpRaw * 0.72, sArc * 0.009, seed + 67);
      const microHair = snoise(bPos * 3.35 + tuftRaw * 0.88, sArc * 0.022, seed + 97);
      const foldRipple = snoise(sArc * 0.075 + tuftRaw * 1.35, bPos * 0.36, seed + 211);

      const tDiff = tuftRaw * 2 - 1;
      const rMainLin = 1 - (tDiff < 0 ? -tDiff : tDiff);
      const ridgeMain = sstep(0.12, 0.88, rMainLin * (1.65 - 0.65 * rMainLin));
      const mDiff = microHair * 2 - 1;
      const rFineLin = 1 - (mDiff < 0 ? -mDiff : mDiff);
      const ridgeFine = rFineLin * (1.42 - 0.42 * rFineLin);

      let hairPrimary = clamp(clumpRaw * 0.34 + ridgeMain * 0.48 + ridgeFine * 0.18, 0, 1);
      let bladeChatter = 0.5;
      if (isKnife) {
        // Palette knife: smooth scraped trowel face with horizontal chatter ridges & sharp lip
        bladeChatter = snoise(sArc * 0.14 + u * 0.8, u * 1.8, seed + 271);
        hairPrimary = clamp(0.80 + (clumpRaw - 0.5) * 0.16 + (bladeChatter - 0.5) * 0.24, 0, 1);
      } else if (isSable) {
        // Soft sable: ultra-fine silky continuous hairs
        hairPrimary = clamp(0.60 + ridgeFine * 0.24 + tuftRaw * 0.16, 0, 1);
      } else if (isRake) {
        // Split rake: crisp parallel comb-separated tuft fingers
        const tineWave = Math.sin(bPos * 1.48 + clumpRaw * 0.72);
        const tineBody = sstep(-0.26, 0.76, tineWave);
        hairPrimary = clamp(tineBody * 0.84 + ridgeFine * 0.16, 0, 1);
      } else if (isScumble) {
        // Worn dry scumble: splayed erratic clumps skipping aggressively over canvas weave
        hairPrimary = clamp(ridgeMain * 0.52 + tuftRaw * 0.28 + ridgeFine * 0.20, 0, 1);
      } else if (isDagger) {
        // Chisel dagger: asymmetric dense heel transitioning to sharp flicked edge
        const sideGrad = clamp((u + 1) * 0.5, 0, 1);
        hairPrimary = clamp((clumpRaw * 0.34 + ridgeMain * 0.48 + ridgeFine * 0.18) * (0.64 + 0.48 * sideGrad), 0, 1);
      }
      const hairFine = ridgeFine;
      const hairStream = foldRipple;

      // Sculpted impasto paint lip tuned per bristle head
      const rimSide = u >= 0 ? 3.7 : 8.9;
      const rimCenter = (isDagger ? 0.85 : isKnife ? 0.86 : 0.79) + (snoise(rimSide, sArc * 0.024, seed + 149) - 0.5) * (isKnife ? 0.07 : 0.15);
      const rimBlob = sstep(0.22, 0.86, snoise(u * 4.2 + 1.7, sArc * 0.032, seed + 163));
      const rimDist = (absU - rimCenter) / (isKnife ? 0.09 : 0.12);
      const rimGain = isKnife ? 1.85 : isBright ? 1.50 : isSable ? 0.22 : isFilbert ? 0.48 : isScumble ? 0.35 : 1.0;
      const daggerSide = isDagger ? (u >= 0 ? 1.45 : 0.25) : 1;
      const rimBead =
        rimDist * rimDist < 6 ? Math.exp(-(rimDist * rimDist)) * (0.18 + 0.54 * rimBlob) * rimGain * daggerSide : 0;
      const centerBody = isFilbert
        ? Math.sqrt(Math.max(0, 1 - absU * absU * 0.86))
        : isDagger
        ? clamp(0.45 + 0.55 * (u * 0.5 + 0.5), 0.2, 1.0)
        : Math.sqrt(Math.max(0, 1 - absU * absU * 0.55));

      // Ragged bristle-tipped silhouette breaking on sides, entry, and forked lift-off tail
      const edgeTex = isKnife ? 0.84 + (bladeChatter - 0.5) * 0.24 : clumpRaw * 0.46 + tuftRaw * 0.36 + ridgeFine * 0.18;
      const sideRagged = sstep(isFilbert ? 0.44 : 0.55, 1.0, absU) * (isKnife ? 0.06 : isSable ? 0.14 : 0.24 + 0.34 * edgeN);
      const entryRagged = prog < 0.12 ? (1 - prog / 0.12) * (isKnife ? 0.08 : isBright ? 0.18 : 0.32) : 0;
      const tailBreak = prog > 0.66 ? ((prog - 0.66) / 0.34) * (isBright ? 0.38 : isKnife ? 0.42 : 0.56) * clamp(0.32 + localDry * 0.68, 0, 1) : 0;
      const tooth = sampleDryToothInv(gx, gy, invDryScale, canvasTextureEnabled);
      const effTooth = clamp(0.5 + (tooth - 0.5) * texProf.dryCatchGain, 0, 1);
      const dryBoost = isScumble ? 0.28 : isKnife ? -0.18 : isSable ? -0.12 : 0;
      const effLocalDry = clamp(localDry + dryBoost, 0, 1);
      const valleyBreak =
        effLocalDry > 0.24
          ? sstep(
              effLocalDry * (isScumble ? 0.72 : 0.64) - 0.16,
              effLocalDry * (isScumble ? 0.72 : 0.64) + 0.14,
              effTooth * (canvasTextureEnabled ? 0.82 : 0.68) + hairPrimary * (canvasTextureEnabled ? 0.18 : 0.32)
            )
          : 1;
      const dryScumble = effLocalDry > 0.24 ? (1 - effTooth) * (effLocalDry - 0.24) * (isScumble ? 0.96 : 0.78) : 0;
      const forkCut = clamp(
        effLocalDry * 0.72 + tailBreak + sideRagged + entryRagged + dryScumble + (isRake ? 0.36 : isScumble ? 0.24 : isKnife ? -0.35 : isSable ? -0.22 : 0),
        0,
        0.94
      );

      const edgeLo = Math.max(0.01, (hasDirtyRibbon ? 0.04 : isKnife ? 0.04 : 0.08) - blurSoftN * 0.06);
      const edgeHi = clamp((hasDirtyRibbon ? 0.44 : isFilbert || isSable ? 0.82 : isKnife ? 0.28 : 0.72) + blurSoftN * 0.26, 0.22, 0.99);
      let jitShiftNorm = 0;
      let jitHole = 1;
      if (jitCtx.active) {
        const edgeSpanPx = Math.max(8, bandW * 0.26);
        const sApprox = (rawA - 0.38) * edgeSpanPx;
        const endAlign = clamp(1 - absU * 0.65, 0.25, 1);
        computeBrushEdgeJitter(jitCtx, gx, gy, sApprox, ux, uy, endAlign, tooth);
        jitShiftNorm = _jitShift / edgeSpanPx;
        jitHole = _jitHole;
      }
      let edgeAlpha = sstep(
        edgeLo,
        edgeHi,
        rawA + jitShiftNorm - (1 - edgeTex) * (hasDirtyRibbon ? 0.10 + 0.16 * edgeN : isKnife ? 0.06 : 0.22 + 0.28 * edgeN)
      );
      if (jitHole < 0.999) edgeAlpha *= jitHole;
      if (blurSoftN > 0.005) {
        edgeAlpha = Math.pow(edgeAlpha, 1 + blurSoftN * 1.1);
        if (blurNoiseN > 0.005 && edgeAlpha > 0.005 && edgeAlpha < 0.995) {
          const grain =
            (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
            (vnoise(gx * 0.22, gy * 0.22, seed + 727) - 0.5) * 0.52;
          edgeAlpha = clamp(edgeAlpha + grain * blurNoiseN * 3.4 * edgeAlpha * (1 - edgeAlpha), 0, 1);
        }
      }
      const effForkCut = hasDirtyRibbon
        ? clamp((effLocalDry > 0.58 ? (effLocalDry - 0.58) * 1.5 : 0) + tailBreak * 0.65 + sideRagged * 0.72 + dryScumble * 0.52 + (isRake ? 0.34 : 0), 0, 0.92)
        : forkCut;
      let bristleMask = sstep(
        effForkCut * 0.52 - 0.06,
        effForkCut * 0.52 + 0.24,
        hairPrimary * 0.64 + tuftRaw * 0.36
      );
      if (isKnife && rawA > 0.28) {
        bristleMask = Math.max(bristleMask, sstep(0.92, 0.52, effLocalDry) * 0.95);
      } else if (isSable && rawA > 0.22) {
        bristleMask = Math.max(bristleMask, 0.88);
      } else if (hasDirtyRibbon && !isRake && rawA > 0.38 && effLocalDry <= 0.68) {
        bristleMask = Math.max(bristleMask, sstep(0.68, 0.28, effLocalDry) * sstep(0.32, 0.64, rawA));
      }

      const crownAlpha = isFilbert ? sstep(1.0, 0.24, absU) * 0.32 + 0.68 : isDagger ? clamp(0.62 + 0.38 * (u * 0.5 + 0.5), 0.35, 1) : 1;
      const pOp = opMask ? opMask[i] : 1;
      const accumOpMul = accumFade > 0.01 ? 1 - accumFade * (0.74 - 0.24 * effTooth) : 1;
      const cov = clamp(edgeAlpha * bristleMask * valleyBreak * pOp * masterOp * accumOpMul * crownAlpha, 0, 1);
      if (cov <= 0.01) continue;

      const edgeBevel = sstep(0.04, 0.42, edgeAlpha) * sstep(1.0, 0.82, absU);
      const ridgeH =
        (isKnife
          ? centerBody * 0.42 + (bladeChatter - 0.5) * 0.34 + rimBead + tooth * 0.05 * texProf.reliefScale
          : isSable
          ? centerBody * 0.28 + ridgeFine * 0.14 + rimBead * 0.6 + tooth * 0.04 * texProf.reliefScale
          : isBright
          ? centerBody * 0.44 + clumpRaw * 0.32 + ridgeMain * 0.58 + ridgeFine * 0.16 + (foldRipple - 0.5) * 0.18 + rimBead + tooth * 0.11 * texProf.reliefScale
          : centerBody * 0.34 +
            clumpRaw * 0.28 +
            ridgeMain * 0.44 +
            ridgeFine * 0.14 +
            (foldRipple - 0.5) * 0.14 +
            rimBead +
            tooth * 0.11 * texProf.reliefScale) *
        edgeBevel *
        (0.52 + 0.48 * bristleMask);

      covBuf[i] = cov;
      heightBuf[i] = Math.max(0, ridgeH);

      if (x < minAx) minAx = x;
      if (x > maxAx) maxAx = x;
      if (y < minAy) minAy = y;
      if (y > maxAy) maxAy = y;

      // Pigment variation per stroke, per clumped bristle ribbon & warm-cool shift (or multi-color Dirty Ribbon load)
      let pR = clamp(Math.round(sBaseR), 0, 255);
      let pG = clamp(Math.round(sBaseG), 0, 255);
      let pB = clamp(Math.round(sBaseB), 0, 255);
      if (hasDirtyRibbon && dirtyColors) {
        // Multi-pigment unmixed bristle ribbon sampled from mixing tray patch or dirty brush filaments
        const swirl =
          (clumpRaw - 0.5) * 0.14 +
          (tuftRaw - 0.5) * 0.08 +
          (foldRipple - 0.5) * 0.065 +
          (prog - 0.25) * (clumpRaw - 0.5) * 0.18;
        const slotPos = clamp((uWarp * 0.5 + 0.5 + swirl) * (dirtySlotCount - 1), 0, dirtySlotCount - 1);
        const s0 = Math.floor(slotPos);
        const s1 = s0 + 1 < dirtySlotCount ? s0 + 1 : s0;
        const frac = slotPos - s0;
        // Sharper transition along clumped bristle walls so contrasting ribbons read crisply like real unmixed paint
        const sharpFrac = frac * frac * (3 - 2 * frac);
        const o0 = s0 * 3;
        const o1 = s1 * 3;
        const mixd = kmMixRgb(
          dirtyColors[o0],
          dirtyColors[o0 + 1],
          dirtyColors[o0 + 2],
          dirtyColors[o1],
          dirtyColors[o1 + 1],
          dirtyColors[o1 + 2],
          sharpFrac
        );
        // Subtle natural value depth across ridges/valleys while preserving exact dirty pigment hues
        const ridgeTone = (ridgeH - 0.65) * (0.04 + 0.06 * cv) + (hairStream - 0.5) * 0.04;
        const gain = 1 + ridgeTone;
        pR = clamp(Math.round(mixd[0] * gain), 0, 255);
        pG = clamp(Math.round(mixd[1] * gain), 0, 255);
        pB = clamp(Math.round(mixd[2] * gain), 0, 255);
      } else if (cv > 0.01 || wc > 0.01 || bVar > 0.01 || sVar > 0.01) {
        const vNoise = snoise(gx * 0.025, gy * 0.025, seed + 131) - 0.5;
        const wcNoise = snoise(bPos * 0.45, sArc * 0.012, seed + 173) - 0.5;
        const bristleH = (snoise(bPos * 1.1, sArc * 0.0045, seed + 311) - 0.5) * 2;
        const bristleS = (snoise(bPos * 1.4, sArc * 0.0055, seed + 347) - 0.5) * 2;
        const bristleL = (snoise(bPos * 1.7, sArc * 0.0065, seed + 383) - 0.5) * 2;

        const hShift =
          wc * 16 * wcNoise +
          cv * 10 * vNoise +
          bVar * (26 * bristleH + 7 * (hairFine - 0.5)) * hueDamp +
          sVar * 13 * rDrift * (prog - 0.5) * hueDamp;
        const sShift =
          cv * 0.14 * (hairPrimary - 0.5) +
          bVar * 0.24 * bristleS;
        const lShift =
          cv * 0.08 * (ridgeH - 0.65) +
          bVar * (0.15 * bristleL + 0.055 * (hairStream - 0.5)) -
          sVar * 0.05 * (prog - 0.35);
        hsl2rgbFast(
          fH + hShift,
          clamp(fS + sShift, 0, 1),
          clamp(fL + lShift, 0.03, 0.97)
        );
        pR = clamp(Math.round(_hslR), 0, 255);
        pG = clamp(Math.round(_hslG), 0, 255);
        pB = clamp(Math.round(_hslB), 0, 255);
      }

      // Wet-on-wet pigment pickup & Kubelka-Munk streaking from existing canvas paint (disabled in Dirty mode so unmixed tray pigment lays cleanly over existing strokes)
      if (srcRgba && !hasDirtyRibbon) {
        const lag = clamp(bandW * 0.34, 4, 28);
        const sx0 = x;
        const sy0 = y;
        const sx1 = clamp(Math.round(x - ux * lag), 0, W - 1);
        const sy1 = clamp(Math.round(y - uy * lag), 0, H - 1);
        const sIdx0 = (sy0 * W + sx0) * 4;
        const sIdx1 = (sy1 * W + sx1) * 4;
        const a0 = srcRgba[sIdx0 + 3] / 255;
        const a1 = srcRgba[sIdx1 + 3] / 255;

        if (a0 > 0.04 || a1 > 0.04) {
          // Grooves between bristles pick up more underlying wet paint; thick ridges carry loaded pigment
          const groovePickup = clamp(0.14 + (1 - hairPrimary) * 0.34 + (1 - centerBody) * 0.12, 0.08, 0.52);
          const pickW = groovePickup * clamp(a0 * 0.55 + a1 * 0.45, 0, 1) * (1 - localDry * 0.45);
          if (pickW > 0.015) {
            const uR = (srcRgba[sIdx0] * a0 * 0.55 + srcRgba[sIdx1] * a1 * 0.45) / Math.max(0.01, a0 * 0.55 + a1 * 0.45);
            const uG = (srcRgba[sIdx0 + 1] * a0 * 0.55 + srcRgba[sIdx1 + 1] * a1 * 0.45) / Math.max(0.01, a0 * 0.55 + a1 * 0.45);
            const uB = (srcRgba[sIdx0 + 2] * a0 * 0.55 + srcRgba[sIdx1 + 2] * a1 * 0.45) / Math.max(0.01, a0 * 0.55 + a1 * 0.45);

            if (hasDirtyRibbon) {
              const kmDirty = kmMixRgb(pR, pG, pB, uR, uG, uB, pickW);
              pR = clamp(Math.round(kmDirty[0]), 0, 255);
              pG = clamp(Math.round(kmDirty[1]), 0, 255);
              pB = clamp(Math.round(kmDirty[2]), 0, 255);
            } else {
              const ulr = SRGB_TO_LIN[clamp(Math.round(uR), 0, 255)];
              const ulg = SRGB_TO_LIN[clamp(Math.round(uG), 0, 255)];
              const ulb = SRGB_TO_LIN[clamp(Math.round(uB), 0, 255)];
              const ur0 = clamp(KM_M[0][0] * ulr + KM_M[0][1] * ulg + KM_M[0][2] * ulb, 0.008, 0.996);
              const ur1 = clamp(KM_M[1][0] * ulr + KM_M[1][1] * ulg + KM_M[1][2] * ulb, 0.008, 0.996);
              const ur2 = clamp(KM_M[2][0] * ulr + KM_M[2][1] * ulg + KM_M[2][2] * ulb, 0.008, 0.996);
              const ur3 = clamp(KM_M[3][0] * ulr + KM_M[3][1] * ulg + KM_M[3][2] * ulb, 0.008, 0.996);
              const ur4 = clamp(KM_M[4][0] * ulr + KM_M[4][1] * ulg + KM_M[4][2] * ulb, 0.008, 0.996);
              const ur5 = clamp(KM_M[5][0] * ulr + KM_M[5][1] * ulg + KM_M[5][2] * ulb, 0.008, 0.996);

              const wF = 1 - pickW;
              const m0 = fkm0 * wF + (((1 - ur0) * (1 - ur0)) / (2 * ur0)) * pickW;
              const m1 = fkm1 * wF + (((1 - ur1) * (1 - ur1)) / (2 * ur1)) * pickW;
              const m2 = fkm2 * wF + (((1 - ur2) * (1 - ur2)) / (2 * ur2)) * pickW;
              const m3 = fkm3 * wF + (((1 - ur3) * (1 - ur3)) / (2 * ur3)) * pickW;
              const m4 = fkm4 * wF + (((1 - ur4) * (1 - ur4)) / (2 * ur4)) * pickW;
              const m5 = fkm5 * wF + (((1 - ur5) * (1 - ur5)) / (2 * ur5)) * pickW;

              const s0 = 1 + m0 - Math.sqrt(m0 * m0 + 2 * m0);
              const s1 = 1 + m1 - Math.sqrt(m1 * m1 + 2 * m1);
              const s2 = 1 + m2 - Math.sqrt(m2 * m2 + 2 * m2);
              const s3 = 1 + m3 - Math.sqrt(m3 * m3 + 2 * m3);
              const s4 = 1 + m4 - Math.sqrt(m4 * m4 + 2 * m4);
              const s5 = 1 + m5 - Math.sqrt(m5 * m5 + 2 * m5);

              const linR = clamp(KM_MP[0][0] * s0 + KM_MP[0][1] * s1 + KM_MP[0][2] * s2 + KM_MP[0][3] * s3 + KM_MP[0][4] * s4 + KM_MP[0][5] * s5, 0, 1);
              const linG = clamp(KM_MP[1][0] * s0 + KM_MP[1][1] * s1 + KM_MP[1][2] * s2 + KM_MP[1][3] * s3 + KM_MP[1][4] * s4 + KM_MP[1][5] * s5, 0, 1);
              const linB = clamp(KM_MP[2][0] * s0 + KM_MP[2][1] * s1 + KM_MP[2][2] * s2 + KM_MP[2][3] * s3 + KM_MP[2][4] * s4 + KM_MP[2][5] * s5, 0, 1);

              const kmR = LIN_TO_SRGB[(linR * 1024 + 0.5) | 0];
              const kmG = LIN_TO_SRGB[(linG * 1024 + 0.5) | 0];
              const kmB = LIN_TO_SRGB[(linB * 1024 + 0.5) | 0];
              pR = clamp(Math.round(pR * wF + kmR * pickW), 0, 255);
              pG = clamp(Math.round(pG * wF + kmG * pickW), 0, 255);
              pB = clamp(Math.round(pB * wF + kmB * pickW), 0, 255);
            }
          }
        }
      }

      const tToothShade = 1 + (tooth - 0.5) * (0.035 + 0.12 * localDry) * texProf.toothContrast;
      const o4 = i * 4;
      out[o4] = clamp(Math.round(pR * tToothShade), 0, 255);
      out[o4 + 1] = clamp(Math.round(pG * tToothShade), 0, 255);
      out[o4 + 2] = clamp(Math.round(pB * tToothShade), 0, 255);
      out[o4 + 3] = clamp(Math.round(cov * 255), 0, 255);
    }
  }

  if (minAx > maxAx || minAy > maxAy) {
    return out;
  }

  if (globalCanvasWet) {
    // Global Canvas Wet mode: Oil Brush loses its personal light direction (wetLightAngle)
    // and applies only neutral (non-directional) ambient furrow micro-contrast so global
    // Canvas Wet lighting illuminates every bristle ridge purely from the global canvas light.
    for (let y = minAy; y <= maxAy; y++) {
      const row = y * W;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        const o4 = i * 4;
        if (out[o4 + 3] <= 6) continue;
        const hC = heightBuf[i];
        const ambient = clamp(0.93 + 0.13 * (hC - 0.55), 0.86, 1.07);
        out[o4] = clamp(Math.round(out[o4] * ambient), 0, 255);
        out[o4 + 1] = clamp(Math.round(out[o4 + 1] * ambient), 0, 255);
        out[o4 + 2] = clamp(Math.round(out[o4 + 2] * ambient), 0, 255);
      }
    }
    return out;
  }

  const lightInt = clamp(Number.isFinite(wetLightIntensity) ? wetLightIntensity : 1, 0, 2.5);
  if (lightInt <= 0.004) {
    return out;
  }

  // Unified Top-Lit / User-Directed Impasto 3D Shading & Wet Specular Ridges
  const { lx, ly, lz, hx, hy, hz } = computeUnifiedWetLight(wetLightAngle);
  const relief = clamp(2.8 + bandW * 0.028 + (oilWet ? 0.65 : 0), 2.8, 5.4);
  const glossGain = oilWet ? 1.18 : 1.0;
  const shadeScale = 0.25 + 0.75 * lightInt;
  const specCap = clamp(lightInt <= 1 ? 0.72 * lightInt : 0.72 + (lightInt - 1) * 0.20, 0, 0.93);

  for (let y = minAy; y <= maxAy; y++) {
    const row = y * W;
    const gy = oy + y;
    const yU = y > 0 ? (y - 1) * W : row;
    const yD = y < H - 1 ? (y + 1) * W : row;
    for (let x = minAx; x <= maxAx; x++) {
      const i = row + x;
      const o4 = i * 4;
      if (out[o4 + 3] <= 6) continue;

      const gx = ox + x;
      const hC = heightBuf[i];
      const hL = x > 0 ? heightBuf[i - 1] : hC * 0.45;
      const hR = x < W - 1 ? heightBuf[i + 1] : hC * 0.45;
      const hU = heightBuf[yU + x];
      const hD = heightBuf[yD + x];

      const nx = (hL - hR) * relief;
      const ny = (hU - hD) * relief;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const nnx = nx * invLen;
      const nny = ny * invLen;
      const nnz = invLen;

      const nDotL = nnx * lx + nny * ly + nnz * lz;
      const nDotH = nnx * hx + nny * hy + nnz * hz;

      // Sculptural groove shadows & ridge diffuse illumination scaled by light intensity
      const shade = clamp(1 + (-0.14 + 0.22 * nDotL) * shadeScale, 0.68, 1.18);

      const rx = gx * 0.8 - gy * 0.6;
      const ry = gx * 0.6 + gy * 0.8;
      const pMacro = snoise(rx * 0.018, ry * 0.018, seed + 701);
      const pMeso = snoise(rx * 0.06, ry * 0.06, seed + 733);
      const tooth = samplePaperToothInv(gx, gy, invPaperScale, canvasTextureEnabled);
      const wetPool = sstep(0.24, 0.74, pMacro * 0.5 + pMeso * 0.28 + hC * 0.26);
      const microSparkle = sstep(0.26, 0.78, (0.5 + (tooth - 0.5) * texProf.reliefScale) * 0.45 + hC * 0.55);

      let spec = 0;
      if (nDotH > 0.34) {
        const p2 = nDotH * nDotH;
        const p4 = p2 * p2;
        const p8 = p4 * p4;
        const p24 = p8 * p8 * p8;
        const p64 = p24 * p24 * p4;
        const satinBloom = p8 * 0.15 * (0.4 + 0.6 * wetPool);
        const ridgeGlint = (p24 * 0.3 + p64 * 0.45) * (0.32 + 0.68 * wetPool) * microSparkle;
        spec = clamp((satinBloom + ridgeGlint) * glossGain * lightInt, 0, specCap);
      }

      const r0 = clamp(out[o4] * shade, 0, 255);
      const g0 = clamp(out[o4 + 1] * shade, 0, 255);
      const b0 = clamp(out[o4 + 2] * shade, 0, 255);

      out[o4] = clamp(Math.round(r0 + (248 - r0) * spec), 0, 255);
      out[o4 + 1] = clamp(Math.round(g0 + (250 - g0) * spec), 0, 255);
      out[o4 + 2] = clamp(Math.round(b0 + (247 - b0) * spec), 0, 255);
    }
  }

  return out;
}

/**
 * Pro Mode: Each lasso silhouette is painted as ONE continuous, unified flat-chisel brush sweep
 * inspired by alla-prima plein-air gouache/oil brushwork — coherent curved hog-bristle bundles
 * spanning the entire shape, crisp graphic sides, notched comb-rake entry & lift-off tail,
 * longitudinal dry-brush skips, and palette-loaded streaky pigment variation.
 */
export function proLassoPaint(p: PaintParams): Uint8Array {
  const {
    mask,
    alphaMask = null,
    edgeFadeAlpha = null,
    edgeFadeMix = null,
    opMask = null,
    dryMask = null,
    W,
    H,
    ox,
    oy,
    fg,
    bandW,
    bristleW,
    edge,
    dry,
    cv,
    wc = 0,
    blur = 0,
    edgeBlurNoise = 0,
    wobble = 0,
    curve = 0.25,
    opacity = 1,
    phi,
    seed,
    oilWet = false,
    wetLightAngle = 0,
    wetLightIntensity = 1,
    bristleVar = 0.38,
    strokeVar = 0.25,
    noiseScale = 1,
    edgeJitter = 0,
    edgeJitterSpacing = 45,
    dirtyColors = null,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
  } = p;

  const N = W * H;
  const out = new Uint8Array(N * 4);
  const masterOp = clamp(opacity, 0, 1);
  if (masterOp <= 0.002) return out;
  const bVar = clamp(bristleVar, 0, 1);
  const sVar = clamp(strokeVar, 0, 1);
  const resScale = clamp(Number.isFinite(noiseScale) ? noiseScale : 1, 0.75, 3.0);
  const jitCtx = createBrushEdgeJitter(edgeJitter, edgeJitterSpacing, bandW, resScale, seed);

  const dirX = Math.cos(phi);
  const dirY = Math.sin(phi);
  const perpX = -dirY;
  const perpY = dirX;

  const edgeN = clamp(edge, 0, 1);
  const dryN = clamp(dry, 0, 1);
  const crv = clamp(curve, 0, 1);
  const hasBlur = blur > 0.5;
  const blurSpan = blur * 0.75;
  const blurNoiseN = hasBlur ? clamp(edgeBlurNoise, 0, 1) : 0;

  // Compute SDF of the lasso shape
  const seedA = alphaMask ? new Float32Array(alphaMask) : null;
  const seedD = dryMask ? new Float32Array(dryMask) : null;
  const sd = chamfer(mask, W, H, 0);
  {
    const dOut = chamfer(mask, W, H, 1, seedA, seedD);
    for (let i = 0; i < N; i++) {
      sd[i] = mask[i] ? sd[i] - 0.5 : -(dOut[i] - 0.5);
    }
  }

  // Measure shape projected bounds along stroke direction (dirX, dirY) and width (perpX, perpY)
  let uMin = Infinity;
  let uMax = -Infinity;
  let vMin = Infinity;
  let vMax = -Infinity;
  let hasMask = false;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      if (!mask[row + x]) continue;
      hasMask = true;
      const gx = ox + x;
      const gy = oy + y;
      const u = gx * dirX + gy * dirY;
      const v = gx * perpX + gy * perpY;
      if (u < uMin) uMin = u;
      if (u > uMax) uMax = u;
      if (v < vMin) vMin = v;
      if (v > vMax) vMax = v;
    }
  }
  if (!hasMask) return out;

  const uLen = Math.max(12, uMax - uMin);
  const vLen = Math.max(8, vMax - vMin);
  const uMid = (uMin + uMax) * 0.5;
  const vMid = (vMin + vMax) * 0.5;

  // Scale bristle width organically to work cleanly on both narrow palm trunks and wide sky washes
  const shapeScale = clamp(Math.min(bandW * 0.85, vLen * 0.45), 10, 140);
  const strandW = clamp(bristleW * 0.72 + Math.min(shapeScale, vLen) * 0.022, 1.9, 12.5);
  const rakeReach = clamp(Math.min(shapeScale * 0.78, uLen * 0.24) * (0.28 + 0.72 * edgeN), 5, 36);
  const sideJitterAmp = clamp(strandW * (0.45 + 0.9 * edgeN), 1.5, 9);
  const wobAmp = wobble > 0 ? wobble * 1.15 : 0;
  const outer = rakeReach + wobAmp + blurSpan + jitCtx.outerPad + 10;

  const curveSign = hash(seed, 31, 47) < 0.5 ? 1 : -1;
  const bendAmt = crv * curveSign * Math.min(vLen * 0.26, uLen * 0.13);
  const strandPhase = hash(seed, 59, 83) * 24;

  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const dryScaleN = clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300);
  const invPaperScale = 100 / texScale;
  const invDryScale = canvasTextureEnabled ? invPaperScale * (100 / dryScaleN) : 100 / dryScaleN;
  const texProf = getCanvasTextureProfile(canvasTextureEnabled);
  const dirtySlotCount = dirtyColors && dirtyColors.length >= 6 ? Math.floor(dirtyColors.length / 3) : 0;
  const hasDirtyRibbon = dirtySlotCount >= 2;
  const vRibbonSpan = Math.max(4, vLen / Math.max(2, strandW));

  // Loaded brush color base + unified per-stroke batch shift & warm/cool variation
  const [H0, S0, L0] = rgb2hsl(fg[0], fg[1], fg[2]);
  const hueDamp = clamp(S0 * 3.5 + 0.22, 0.22, 1);
  const batchHue = (hash(seed, 101, 211) - 0.5) * 2 * (cv * 6 + sVar * 22) * hueDamp;
  const baseH = ((H0 + batchHue) % 360 + 360) % 360;
  const baseS = clamp(S0 + (hash(seed, 107, 223) - 0.5) * (cv * 0.06 + sVar * 0.16), 0, 1);
  const baseL = clamp(L0 + (hash(seed, 113, 239) - 0.5) * (cv * 0.05 + sVar * 0.12), 0.03, 0.97);

  const heightBuf = oilWet ? new Float32Array(N) : null;
  let minAx = W - 1;
  let minAy = H - 1;
  let maxAx = 0;
  let maxAy = 0;

  for (let y = 0; y < H; y++) {
    const row = y * W;
    const gy = oy + y;
    const ym = y > 1 ? y - 2 : 0;
    const yp = y < H - 2 ? y + 2 : H - 1;

    for (let x = 0; x < W; x++) {
      const i = row + x;
      const s = sd[i];
      const fAlpha = edgeFadeAlpha ? edgeFadeAlpha[i] : 0;
      const fMix = edgeFadeMix ? edgeFadeMix[i] : 0;
      if (s < -outer && !(fMix > 0.001 && fAlpha > 0.004)) continue;

      const gx = ox + x;
      const uRel = gx * dirX + gy * dirY - uMid;
      const vRel = gx * perpX + gy * perpY - vMid;
      const uNorm = clamp(uRel / (uLen * 0.5), -1.35, 1.35);
      const uProg = clamp((uRel + uLen * 0.5) / uLen, 0, 1);

      // Single continuous curved flat-brush sweep across the entire lasso shape
      const vCurved = vRel + bendAmt * (uNorm * uNorm - 0.33);
      const vNormCoord = vCurved / strandW + strandPhase;
      const vCoord =
        vNormCoord + (snoise(vNormCoord * 0.22, uProg * 1.35, seed + 53) - 0.5) * 0.65;

      // Coherent multi-scale hog-bristle tracks spanning the whole lasso uninterrupted
      const tuftBand = snoise(vCoord * 0.24, uProg * 0.45, seed + 101);
      const coarseRib = snoise(vCoord * 0.78 + tuftBand * 0.62, uProg * 0.65, seed + 149);
      const fineRib = snoise(vCoord * 2.15 + coarseRib * 0.85, uProg * 1.15, seed + 197);

      // Fast algebraic ridge curves replacing slow Math.pow inside hot loop
      const cDiff = coarseRib * 2 - 1;
      const rCoarseLin = 1 - (cDiff < 0 ? -cDiff : cDiff);
      const ridgeCoarse = sstep(0.12, 0.88, rCoarseLin * (1.65 - 0.65 * rCoarseLin));
      const fDiff = fineRib * 2 - 1;
      const rFineLin = 1 - (fDiff < 0 ? -fDiff : fDiff);
      const ridgeFine = rFineLin * (1.42 - 0.42 * rFineLin);
      const hairStrength = clamp(tuftBand * 0.34 + ridgeCoarse * 0.46 + ridgeFine * 0.2, 0, 1);

      // Determine whether pixel boundary is entry edge, exit lift-off tail, or graphic lateral side
      const xm = x > 1 ? x - 2 : 0;
      const xp = x < W - 2 ? x + 2 : W - 1;
      const nx = sd[row + xp] - sd[row + xm];
      const ny = sd[yp * W + x] - sd[ym * W + x];
      const nLen = Math.sqrt(nx * nx + ny * ny) || 1;
      const inDotDir = (nx * dirX + ny * dirY) / nLen; // +1 at entry end, -1 at exit tail
      const endAlign = Math.abs(inDotDir);
      const endAlignSq = endAlign * endAlign;

      // Comb-rake bristles at entry & exit ends, sharper chiseled edge on sides
      const tailBias = inDotDir < 0 ? 1.0 : 0.58;
      const bristleRakeNoise =
        (tuftBand - 0.46) * 0.95 + (ridgeCoarse - 0.45) * 0.72 + (ridgeFine - 0.48) * 0.48;
      const endShift = bristleRakeNoise * rakeReach * tailBias;
      const sideShift = ((coarseRib - 0.5) * 0.7 + (fineRib - 0.5) * 0.45) * sideJitterAmp;
      const wob =
        wobAmp > 0
          ? wobAmp *
            (0.45 * Math.sin(uRel * 0.045 + vCurved * 0.02 + seed) +
              0.75 * (snoise(gx * 0.04, gy * 0.04, seed + 17) - 0.5))
          : 0;

      const tooth = sampleDryToothInv(gx, gy, invDryScale, canvasTextureEnabled);
      const effTooth = clamp(0.5 + (tooth - 0.5) * texProf.dryCatchGain, 0, 1);
      let jitHole = 1;
      let sEdge = s + wob + sideShift * (1 - endAlignSq) + endShift * endAlignSq;
      if (jitCtx.active) {
        computeBrushEdgeJitter(jitCtx, gx, gy, s, dirX, dirY, endAlign, tooth);
        sEdge += _jitShift;
        jitHole = _jitHole;
      }
      if (hasBlur && blurNoiseN > 0.005) {
        sEdge +=
          (vnoise(gx * 0.09, gy * 0.09, seed + 701) - 0.5) * blurSpan * 0.46 * blurNoiseN +
          (hash(gx, gy, seed + 709) - 0.5) * Math.min(blurSpan * 0.35, 16) * blurNoiseN;
      }
      let edgeCov = hasBlur ? sstep(-blurSpan, blurSpan, sEdge) : sstep(-1.15, 0.95, sEdge);
      if (jitHole < 0.999) edgeCov *= jitHole;
      if (hasBlur && blurNoiseN > 0.005 && edgeCov > 0.005 && edgeCov < 0.995) {
        const grain =
          (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
          (vnoise(gx * 0.24, gy * 0.24, seed + 727) - 0.5) * 0.52;
        edgeCov = clamp(edgeCov + grain * blurNoiseN * 3.6 * edgeCov * (1 - edgeCov), 0, 1);
      }
      if (edgeCov <= 0.01) continue;

      // Forked bristle separation right in the extended comb-rake tail/entry margin
      let cov = edgeCov;
      if (sEdge < rakeReach * 0.65 && edgeN > 0.08) {
        const outerProximity = clamp(1 - sEdge / Math.max(2, rakeReach * 0.65), 0, 1);
        const forkGate = outerProximity * (0.28 + 0.55 * endAlignSq) * (0.45 + 0.55 * edgeN);
        const hairSplit = sstep(forkGate * 0.68 - 0.08, forkGate * 0.68 + 0.24, hairStrength * 0.72 + ridgeFine * 0.28);
        cov *= 1 - outerProximity * (1 - hairSplit) * (0.55 + 0.35 * endAlignSq);
      }

      // Directional dry-brush splits along continuous bristle grooves + paper hill/valley break
      const pxDry = seedD ? clamp(seedD[i], 0, 1) : dryN;
      if (pxDry > 0.04) {
        const tailDeplete = uProg > 0.48 ? ((uProg - 0.48) / 0.52) * 0.22 * pxDry : 0;
        const rimDry = s < shapeScale * 0.32 ? (1 - clamp(s / Math.max(2, shapeScale * 0.32), 0, 1)) * 0.14 * pxDry : 0;
        const dryLo = clamp(Math.pow(pxDry, 0.92) * 0.78 - 0.16, -0.15, 0.88);
        const dryHi = dryLo + clamp(0.32 - 0.16 * pxDry, 0.1, 0.32);
        const toothW = canvasTextureEnabled ? 0.58 : 0.48;
        const drySig = effTooth * toothW + hairStrength * (1 - toothW) - tailDeplete - rimDry;
        const dryGate = sstep(dryLo, dryHi, drySig);
        cov *= dryGate;
      }

      if (seedA) cov *= seedA[i];
      if (opMask) cov *= opMask[i];
      if (fMix > 0.001) {
        cov = clamp(cov * (1 - fMix) + fAlpha * fMix, 0, 1);
      }
      cov = clamp(cov * masterOp, 0, 1);
      if (cov <= 0.01) continue;

      if (x < minAx) minAx = x;
      if (x > maxAx) maxAx = x;
      if (y < minAy) minAy = y;
      if (y > maxAy) maxAy = y;

      let pr: number;
      let pg: number;
      let pb: number;
      if (hasDirtyRibbon && dirtyColors) {
        const vAcross = clamp((vCurved - (vMid - vLen * 0.5)) / Math.max(1, vLen), 0, 1);
        const swirl =
          (tuftBand - 0.5) * 0.26 +
          (coarseRib - 0.5) * 0.16 +
          (ridgeCoarse - 0.5) * 0.10 +
          (uProg - 0.35) * (tuftBand - 0.5) * 0.22;
        const triArg = ((vAcross * (1 + vRibbonSpan * 0.04) + swirl) % 2 + 2) % 2;
        const tDirty = clamp(triArg <= 1 ? triArg : 2 - triArg, 0, 1);
        const mixd = sampleDirtyRibbon(dirtyColors, dirtySlotCount, tDirty);
        const ribTone = 1 + (hairStrength - 0.5) * (0.04 + 0.05 * cv);
        pr = mixd[0] * ribTone;
        pg = mixd[1] * ribTone;
        pb = mixd[2] * ribTone;
      } else {
        // Unified per-bristle pigment variation + warm/cool + colour variance along chisel stroke
        const hueNoise = (snoise(vCoord * 0.34, uProg * 0.42, seed + 251) - 0.5) * 2;
        const valNoise = (snoise(vCoord * 0.48, uProg * 0.48, seed + 283) - 0.5) * 2;
        const satNoise = (snoise(vCoord * 0.42, uProg * 0.38, seed + 317) - 0.5) * 2;

        const hShift =
          (wc * 18 * hueNoise + cv * 8 * valNoise + bVar * 24 * hueNoise + sVar * 10 * (uProg - 0.5)) *
          hueDamp;
        const sShift = cv * 0.14 * satNoise + wc * 0.07 * hueNoise + bVar * 0.22 * satNoise;
        const lShift =
          cv * (0.12 * valNoise + 0.06 * (hairStrength - 0.5)) +
          bVar * 0.14 * valNoise -
          sVar * 0.045 * (uProg - 0.35) -
          pxDry * 0.035 * uProg;

        hsl2rgbFast(
          baseH + hShift,
          clamp(baseS + sShift, 0, 1),
          clamp(baseL + lShift, 0.03, 0.97)
        );
        pr = _hslR;
        pg = _hslG;
        pb = _hslB;
      }

      // Subtle paper tooth & loaded paint rim along graphic chisel perimeter
      const edgeD = (sEdge - 2.2) / 2.2;
      const edgeBead = Math.exp(-(edgeD * edgeD)) * (1 - endAlignSq * 0.65);
      const toothShade = 1 + (tooth - 0.5) * (0.055 + 0.12 * pxDry) * texProf.toothContrast + edgeBead * 0.045;
      pr = clamp(Math.round(pr * toothShade), 0, 255);
      pg = clamp(Math.round(pg * toothShade), 0, 255);
      pb = clamp(Math.round(pb * toothShade), 0, 255);

      const o4 = i * 4;
      out[o4] = pr;
      out[o4 + 1] = pg;
      out[o4 + 2] = pb;
      out[o4 + 3] = clamp(Math.round(cov * 255), 0, 255);

      if (heightBuf) {
        const bevel = sstep(-0.8, 3.2, sEdge);
        heightBuf[i] = Math.max(
          0,
          (0.24 + hairStrength * 0.54 + ridgeFine * 0.14 + edgeBead * 0.22 + tooth * 0.12 * texProf.reliefScale) * bevel * cov
        );
      }
    }
  }

  if (maxAx < minAx || maxAy < minAy) return out;

  // Unified Studio-Lit Oil Wet Impasto Sheen when Oil Wet is enabled on Pro Mode Lasso
  const lightInt = clamp(Number.isFinite(wetLightIntensity) ? wetLightIntensity : 1, 0, 2.5);
  if (heightBuf && lightInt > 0.004) {
    const { lx, ly, lz, hx, hy, hz } = computeUnifiedWetLight(wetLightAngle);
    const relief = clamp(2.4 + bandW * 0.02, 2.4, 4.2);
    const shadeScale = 0.25 + 0.75 * lightInt;
    const specCap = clamp(lightInt <= 1 ? 0.65 * lightInt : 0.65 + (lightInt - 1) * 0.24, 0, 0.9);

    for (let y = minAy; y <= maxAy; y++) {
      const row = y * W;
      const gy = oy + y;
      const yU = y > 0 ? (y - 1) * W : row;
      const yD = y < H - 1 ? (y + 1) * W : row;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        const o4 = i * 4;
        if (out[o4 + 3] <= 8) continue;

        const gx = ox + x;
        const hC = heightBuf[i];
        const hL = x > 0 ? heightBuf[i - 1] : hC * 0.5;
        const hR = x < W - 1 ? heightBuf[i + 1] : hC * 0.5;
        const hU = heightBuf[yU + x];
        const hD = heightBuf[yD + x];

        const nx = (hL - hR) * relief;
        const ny = (hU - hD) * relief;
        const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const nnx = nx * invLen;
        const nny = ny * invLen;
        const nnz = invLen;

        const nDotL = nnx * lx + nny * ly + nnz * lz;
        const nDotH = nnx * hx + nny * hy + nnz * hz;
        const shade = clamp(1 + (-0.1 + 0.17 * nDotL) * shadeScale, 0.76, 1.14);

        const rx = gx * 0.8 - gy * 0.6;
        const ry = gx * 0.6 + gy * 0.8;
        const pMacro = snoise(rx * 0.016, ry * 0.016, seed + 701);
        const pMeso = snoise(rx * 0.058, ry * 0.058, seed + 733);
        const tooth = samplePaperToothInv(gx, gy, invPaperScale, canvasTextureEnabled);
        const wetPool = sstep(0.28, 0.72, pMacro * 0.54 + pMeso * 0.28 + hC * 0.22);
        const microSparkle = sstep(0.28, 0.78, (0.5 + (tooth - 0.5) * texProf.reliefScale) * 0.55 + hC * 0.45);

        let spec = 0;
        if (nDotH > 0.36) {
          const p2 = nDotH * nDotH;
          const p4 = p2 * p2;
          const p8 = p4 * p4;
          const p24 = p8 * p8 * p8;
          const p64 = p24 * p24 * p4;
          const satinBloom = p8 * 0.13 * (0.35 + 0.65 * wetPool);
          const toothGlint = (p24 * 0.26 + p64 * 0.36) * (0.3 + 0.7 * wetPool) * microSparkle;
          spec = clamp((satinBloom + toothGlint) * lightInt, 0, specCap);
        }

        const r0 = clamp(out[o4] * shade, 0, 255);
        const g0 = clamp(out[o4 + 1] * shade, 0, 255);
        const b0 = clamp(out[o4 + 2] * shade, 0, 255);

        out[o4] = clamp(Math.round(r0 + (245 - r0) * spec), 0, 255);
        out[o4 + 1] = clamp(Math.round(g0 + (247 - g0) * spec), 0, 255);
        out[o4 + 2] = clamp(Math.round(b0 + (244 - b0) * spec), 0, 255);
      }
    }
  }

  return out;
}

/**
 * Fan Brush Renderer (Flat Splayed Chiseled Rake / Comb Bristle Clusters):
 * - Matches parallel coarse separated bristle rake tracks with clean underpaint air gaps
 *   and uneven ragged pointed ends
 * - Heavily driven by Pen Pressure (prong width & spread), Accumulate Real (thick -> dry broken strands),
 *   Wet-to-Dry, Bristle & Stroke Color Jitter, KM Wet-on-Wet Pickup, and Oil Wet Highlights.
 */
export function fanBrushPaint(p: OilBrushParams): Uint8Array {
  const {
    mask,
    alphaMask,
    opMask = null,
    dryMask,
    pressureMask = null,
    speedMask = null,
    bendMask = null,
    flowX,
    flowY,
    acrossDist,
    alongProg,
    strokeLen,
    srcRgba = null,
    W,
    H,
    ox,
    oy,
    fg,
    bandW,
    edge,
    dry,
    cv,
    wc = 0,
    blur = 0,
    edgeBlurNoise = 0,
    opacity = 1,
    phi,
    seed,
    oilWet = false,
    globalCanvasWet = false,
    wetLightAngle = 0,
    wetLightIntensity = 1,
    bristleVar = 0.38,
    strokeVar = 0.25,
    accumulateReal = false,
    fanSpread = 0.65,
    fanSeparation = 0.62,
    fanStiffness = 0.55,
    fanLoad = 0.72,
    edgeJitter = 0,
    edgeJitterSpacing = 45,
    dirtyColors = null,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
  } = p;

  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const dryScaleN = clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300);
  const texProf = getCanvasTextureProfile(canvasTextureEnabled);
  const dirtySlotCount = dirtyColors && dirtyColors.length >= 6 ? Math.floor(dirtyColors.length / 3) : 0;
  const hasDirtyRibbon = dirtySlotCount >= 2;

  const N = W * H;
  const out = new Uint8Array(N * 4);
  const heightBuf = oilWet ? new Float32Array(N) : null;

  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  const jitCtx = createBrushEdgeJitter(edgeJitter, edgeJitterSpacing, bandW, 1, seed);
  const masterOp = clamp(opacity, 0.05, 1);
  const baseDryN = clamp(dry, 0, 1);
  const edgeN = clamp(edge, 0, 1);
  const blurSoftN = blur > 0.5 ? clamp(blur / 100, 0, 1) : 0;
  const blurNoiseN = blur > 0.5 ? clamp(edgeBlurNoise, 0, 1) : 0;
  const spreadN = clamp(fanSpread, 0.05, 1);
  const sepN = clamp(fanSeparation, 0.05, 1);
  const stiffN = clamp(fanStiffness, 0.05, 1);
  const loadN = clamp(fanLoad, 0.05, 1);
  const effectiveLen = Math.max(bandW * 1.1, strokeLen ?? bandW * 2.5);
  const accumScale = accumulateReal
    ? clamp(0.72 + (effectiveLen / (bandW * 6.5)) * 0.28, 0.72, 1.12)
    : clamp(0.42 + (effectiveLen / (bandW * 5.5)) * 0.25, 0.42, 0.85);
  const bVar = clamp(bristleVar, 0, 1);
  const sVar = clamp(strokeVar, 0, 1);

  const [rawH, rawS, rawL] = rgb2hsl(fg[0], fg[1], fg[2]);
  const strokeRng = createRng((seed ^ 0x85ebca6b) >>> 0);
  strokeRng();
  strokeRng();
  const rHue = (strokeRng() - 0.5) * 2;
  const rSat = (strokeRng() - 0.5) * 2;
  const rVal = (strokeRng() - 0.5) * 2;
  const rDrift = (strokeRng() - 0.5) * 2;
  const hueDamp = clamp(rawS * 3.5 + 0.22, 0.22, 1);

  const fH = ((rawH + rHue * sVar * 22 * hueDamp) % 360 + 360) % 360;
  const fS = clamp(rawS + rSat * sVar * 0.18, 0, 1);
  const fL = clamp(rawL + rVal * sVar * 0.12, 0.03, 0.97);
  const [sBaseR, sBaseG, sBaseB] = hsl2rgb(fH, fS, fL);

  const fgLinR = SRGB_TO_LIN[clamp(Math.round(sBaseR), 0, 255)];
  const fgLinG = SRGB_TO_LIN[clamp(Math.round(sBaseG), 0, 255)];
  const fgLinB = SRGB_TO_LIN[clamp(Math.round(sBaseB), 0, 255)];
  const fr0 = clamp(KM_M[0][0] * fgLinR + KM_M[0][1] * fgLinG + KM_M[0][2] * fgLinB, 0.008, 0.996);
  const fr1 = clamp(KM_M[1][0] * fgLinR + KM_M[1][1] * fgLinG + KM_M[1][2] * fgLinB, 0.008, 0.996);
  const fr2 = clamp(KM_M[2][0] * fgLinR + KM_M[2][1] * fgLinG + KM_M[2][2] * fgLinB, 0.008, 0.996);
  const fr3 = clamp(KM_M[3][0] * fgLinR + KM_M[3][1] * fgLinG + KM_M[3][2] * fgLinB, 0.008, 0.996);
  const fr4 = clamp(KM_M[4][0] * fgLinR + KM_M[4][1] * fgLinG + KM_M[4][2] * fgLinB, 0.008, 0.996);
  const fr5 = clamp(KM_M[5][0] * fgLinR + KM_M[5][1] * fgLinG + KM_M[5][2] * fgLinB, 0.008, 0.996);
  const fkm0 = ((1 - fr0) * (1 - fr0)) / (2 * fr0);
  const fkm1 = ((1 - fr1) * (1 - fr1)) / (2 * fr1);
  const fkm2 = ((1 - fr2) * (1 - fr2)) / (2 * fr2);
  const fkm3 = ((1 - fr3) * (1 - fr3)) / (2 * fr3);
  const fkm4 = ((1 - fr4) * (1 - fr4)) / (2 * fr4);
  const fkm5 = ((1 - fr5) * (1 - fr5)) / (2 * fr5);

  // 16 organic primary bristle clusters partitioned irregularly across [-1, 1],
  // shifting dynamically along the stroke so strokes lay painterly clumps & feathery tufts instead of parallel rake bars
  const tuftCount = 16;
  const tuftCenters = new Float32Array(tuftCount);
  const tuftHalfW = new Float32Array(tuftCount);
  const tuftStiff = new Float32Array(tuftCount);
  const tuftStarts = new Float32Array(tuftCount);
  const tuftInitLoad = new Float32Array(tuftCount);
  const tuftDepleteRate = new Float32Array(tuftCount);

  const rawSlots = new Float32Array(tuftCount);
  let totalSlot = 0;
  for (let k = 0; k < tuftCount; k++) {
    const uApprox = (k / (tuftCount - 1)) * 2 - 1;
    const rawGap = 0.45 + 1.12 * hash(k, 31, seed) + 0.28 * (1 - Math.abs(uApprox));
    rawSlots[k] = rawGap;
    totalSlot += rawGap;
  }

  let accU = 0;
  for (let k = 0; k < tuftCount; k++) {
    const slotW = (rawSlots[k] / totalSlot) * 2.0;
    const center = -1 + accU + slotW * (0.34 + 0.32 * hash(k, 89, seed));
    accU += slotW;
    const uAbs = Math.abs(center);
    tuftCenters[k] = clamp(center, -0.97, 0.97);
    const clumpGain = 0.55 + 0.72 * hash(k, 53, seed);
    const wingThin = 1 - uAbs * (0.26 + 0.18 * sepN);
    tuftHalfW[k] = clamp(slotW * 0.62 * clumpGain * wingThin * (1.35 - sepN * 0.62), 0.018, 0.17);
    tuftStiff[k] = clamp(stiffN * 0.75 + 0.25 * hash(k, 113, seed) - uAbs * 0.14, 0.12, 0.98);
    tuftStarts[k] = uAbs * 0.18 + (hash(k, 127, seed) - 0.5) * 0.34;
    const initVar = 0.58 + 0.54 * hash(k, 149, seed);
    tuftInitLoad[k] = clamp(loadN * initVar * (1.08 - uAbs * 0.24), 0.18, 1.28);
    const depBase = 0.54 + 0.72 * hash(k, 167, seed) + uAbs * 0.30;
    tuftDepleteRate[k] = depBase * (1.22 - loadN * 0.48);
  }

  let minAx = W - 1;
  let minAy = H - 1;
  let maxAx = 0;
  let maxAy = 0;
  const needColorJit = cv > 0.01 || wc > 0.01 || bVar > 0.01 || sVar > 0.01;
  const arcScaleClump = 1 / Math.max(12, bandW * 0.28);
  const arcScaleBridge = 1 / Math.max(16, bandW * 0.42);

  for (let y = 0; y < H; y++) {
    const gy = oy + y;
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      const rawA = alphaMask ? alphaMask[i] : mask[i] ? 1 : 0;
      if (rawA <= 0.015) continue;

      const gx = ox + x;
      const ux = flowX ? flowX[i] : cosP;
      const uy = flowY ? flowY[i] : sinP;
      const u = acrossDist ? acrossDist[i] : 0;
      const prog = alongProg ? alongProg[i] : 0.5;
      const localP = pressureMask ? pressureMask[i] : 0.82;
      const localSpeed = speedMask ? speedMask[i] : 0.45;
      const localBend = bendMask ? bendMask[i] : 0;

      const sArc = prog * effectiveLen;
      const tooth = sampleDryTooth(gx, gy, texScale, canvasTextureEnabled, dryScaleN);
      const effTooth = clamp(0.5 + (tooth - 0.5) * texProf.dryCatchGain, 0, 1);

      // Medium-scale organic gouache patch warp breaks rigid parallel comb stripes into painterly foliage/rock clumps
      const swayFreq = 0.014 + 0.010 * (1 - stiffN);
      const patchWarp = snoise(u * 2.6, sArc * arcScaleBridge, seed + 313);
      const clumpCadence = snoise(u * 4.4 + (patchWarp - 0.5) * 1.4, sArc * arcScaleClump, seed + 347);
      const uSway =
        (snoise(u * 3.8, sArc * swayFreq, seed + 41) - 0.5) * (0.075 + (1 - stiffN) * 0.075) +
        (patchWarp - 0.5) * 0.065 -
        localBend * (1 - stiffN * 0.62) * 0.11;
      const uPos = clamp(u + uSway, -1, 1);

      let estIdx = clamp(Math.floor(((uPos + 1) * 0.5) * (tuftCount - 1)), 0, tuftCount - 1);
      while (estIdx > 0 && tuftCenters[estIdx] > uPos) estIdx--;
      while (estIdx < tuftCount - 1 && tuftCenters[estIdx + 1] <= uPos) estIdx++;

      let bestK = estIdx;
      let bestDist = Math.abs(uPos - tuftCenters[estIdx]);
      if (estIdx + 1 < tuftCount) {
        const dNext = Math.abs(uPos - tuftCenters[estIdx + 1]);
        if (dNext < bestDist) {
          bestDist = dNext;
          bestK = estIdx + 1;
        }
      }
      if (estIdx > 0) {
        const dPrev = Math.abs(uPos - tuftCenters[estIdx - 1]);
        if (dPrev < bestDist) {
          bestDist = dPrev;
          bestK = estIdx - 1;
        }
      }

      const tStiff = tuftStiff[bestK];
      const tLoad = tuftInitLoad[bestK];
      const tDeplete = tuftDepleteRate[bestK];

      const normProg = clamp(prog * accumScale * tDeplete * (0.85 + localSpeed * 0.30), 0, 1.35);
      const accumFade = accumulateReal
        ? sstep(0.18, 0.98, normProg)
        : sstep(0.36, 1.18, normProg) * clamp(1.08 - loadN * 0.80, 0.08, 0.60);

      const pDuty = 0.40 + 0.68 * Math.pow(clamp(localP, 0.04, 1), 0.72) * (0.86 + spreadN * 0.28);
      const localDry = clamp(
        (dryMask ? dryMask[i] : baseDryN) + accumFade * (0.42 - tLoad * 0.14) + localSpeed * 0.10,
        0,
        1
      );
      const dryNarrow = clamp(1 - localDry * (0.34 - tStiff * 0.10) - accumFade * 0.28, 0.24, 1.05);
      const tipTaper = 0.68 + 0.32 * sstep(0.05, 0.55, rawA);

      // Belly coalescence: in loaded middle zones, adjacent bristle tufts merge organically into ragged gouache shapes
      const bellyCoalesce =
        (1 - Math.abs(u) * 0.72) *
        (1 - sepN * 0.68) *
        clamp(tLoad * 0.85, 0.1, 1) *
        sstep(0.28, 0.78, clumpCadence) *
        (1 - accumFade * 0.85);
      const widthWave = 0.56 + 0.82 * clumpCadence + bellyCoalesce * 0.95;
      const halfW = clamp(
        tuftHalfW[bestK] * pDuty * dryNarrow * tipTaper * widthWave * (0.72 + tLoad * 0.32),
        0.010,
        0.24
      );

      // Longitudinal breakup gate stops clusters from running as endless parallel wires
      const clusterBreak = snoise(bestK * 1.9 + u * 2.5, sArc * arcScaleClump * 1.15, seed + 409);
      const breakFloor = clamp(
        sepN * 0.34 + Math.abs(u) * 0.20 + localDry * 0.18 + accumFade * 0.24 - bellyCoalesce * 0.28,
        0.04,
        0.72
      );
      const gapFade = sstep(breakFloor - 0.14, breakFloor + 0.18, clusterBreak);
      if (gapFade <= 0.02) continue;

      if (bestDist > halfW) continue;

      const dNorm = bestDist / halfW;
      const wallSoft = clamp(0.18 + edgeN * 0.18 + bellyCoalesce * 0.12, 0.14, 0.42);
      const prongWall = sstep(1.0, Math.max(0.05, 1.0 - wallSoft), dNorm);
      if (prongWall <= 0.02) continue;

      // Subtle organic bristle grain inside clusters without parallel comb lines
      const subHair = snoise(uPos * 34 + patchWarp * 3.2, sArc * 0.022, seed + 137 + bestK * 7);
      const subSplit =
        dNorm > 0.48
          ? sstep(0.16 + localDry * 0.22 - bellyCoalesce * 0.16, 0.48 + localDry * 0.22, subHair)
          : 0.78 + 0.22 * subHair;

      // Feathered irregular outer tips & staggered edge clusters (like foliage/rock dab edges)
      let jitShiftNorm = 0;
      let jitHole = 1;
      if (jitCtx.active) {
        const edgeSpanPx = Math.max(8, bandW * 0.22);
        computeBrushEdgeJitter(jitCtx, gx, gy, (rawA - 0.35) * edgeSpanPx, ux, uy, 0.65, tooth);
        jitShiftNorm = _jitShift / edgeSpanPx;
        jitHole = _jitHole;
      }
      const tipCut = clamp(
        0.14 + tuftStarts[bestK] + (patchWarp - 0.5) * 0.30 + (subHair - 0.5) * 0.24,
        0.02,
        0.64
      );
      const tipCov = sstep(tipCut - 0.15, tipCut + 0.26, rawA + jitShiftNorm) * jitHole;
      if (tipCov <= 0.02) continue;

      let dryMaskVal = 1;
      if (localDry > 0.08 || accumFade > 0.14) {
        const dryLo = clamp(localDry * 0.58 - 0.14 + accumFade * 0.18, 0, 0.72);
        const dryHi = dryLo + clamp(0.28 - localDry * 0.08, 0.10, 0.28);
        const ridgeContinuity = snoise(uPos * 18, sArc * 0.011, seed + 271 + bestK * 5);
        const toothW = canvasTextureEnabled ? 0.62 : 0.50;
        dryMaskVal = sstep(dryLo, dryHi, effTooth * toothW + rawA * (0.24 - toothW * 0.14) + ridgeContinuity * (1 - toothW - (0.24 - toothW * 0.14)));
        if (dryMaskVal <= 0.015) continue;
      }

      const pOp = opMask ? opMask[i] : 1;
      const accumOpMul = accumFade > 0.01 ? clamp(1 - accumFade * (0.72 - 0.18 * effTooth), 0.14, 1) : 1;
      const bodyFill = hasDirtyRibbon ? 1 : 0.80 + 0.20 * subSplit;
      const dirtyTip = hasDirtyRibbon ? clamp(tipCov * 1.24, 0, 1) : tipCov;
      let cov = clamp(
        dirtyTip * prongWall * gapFade * bodyFill * dryMaskVal * pOp * masterOp * accumOpMul,
        0,
        1
      );
      if (hasDirtyRibbon && cov > 0.14) {
        cov = clamp(cov * 1.18, 0, masterOp * accumOpMul);
      }
      if (blurSoftN > 0.005) {
        cov = Math.pow(cov, 1 + blurSoftN * 0.9);
        if (blurNoiseN > 0.005 && cov > 0.005 && cov < 0.995) {
          const grain =
            (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
            (vnoise(gx * 0.22, gy * 0.22, seed + 727) - 0.5) * 0.52;
          cov = clamp(cov + grain * blurNoiseN * 3.4 * cov * (1 - cov), 0, 1);
        }
      }
      if (cov <= 0.015) continue;

      if (x < minAx) minAx = x;
      if (x > maxAx) maxAx = x;
      if (y < minAy) minAy = y;
      if (y > maxAy) maxAy = y;

      let pR = clamp(Math.round(sBaseR), 0, 255);
      let pG = clamp(Math.round(sBaseG), 0, 255);
      let pB = clamp(Math.round(sBaseB), 0, 255);
      if (hasDirtyRibbon && dirtyColors) {
        const tuftSlotJitter = (hash(bestK, 97, seed) - 0.5) * 0.22;
        const swirl =
          (patchWarp - 0.5) * 0.24 +
          (subHair - 0.5) * 0.12 +
          tuftSlotJitter +
          (prog - 0.3) * (clumpCadence - 0.5) * 0.14;
        const tDirty = clamp(uPos * 0.5 + 0.5 + swirl, 0, 1);
        const mixd = sampleDirtyRibbon(dirtyColors, dirtySlotCount, tDirty);
        const tuftTone = 1 + (subHair - 0.5) * 0.05 + accumFade * 0.05;
        pR = clamp(Math.round(mixd[0] * tuftTone), 0, 255);
        pG = clamp(Math.round(mixd[1] * tuftTone), 0, 255);
        pB = clamp(Math.round(mixd[2] * tuftTone), 0, 255);
      } else if (needColorJit) {
        const bH = (hash(bestK, 131, seed) - 0.5) * 2;
        const bS = (hash(bestK, 173, seed) - 0.5) * 2;
        const bL = (hash(bestK, 211, seed) - 0.5) * 2;
        const wcN = snoise(uPos * 9, sArc * 0.012, seed + 257) - 0.5;
        const hShift =
          (wc * 15 * wcN + bVar * 22 * bH + sVar * 12 * rDrift * (prog - 0.5)) * hueDamp;
        const sShift = cv * 0.12 * (subHair - 0.5) + bVar * 0.18 * bS;
        const lShift =
          cv * 0.08 * (rawA - 0.5) + bVar * 0.13 * bL - sVar * 0.05 * (prog - 0.4) + accumFade * 0.09;
        hsl2rgbFast(
          fH + hShift,
          clamp(fS + sShift, 0, 1),
          clamp(fL + lShift, 0.03, 0.97)
        );
        pR = clamp(Math.round(_hslR), 0, 255);
        pG = clamp(Math.round(_hslG), 0, 255);
        pB = clamp(Math.round(_hslB), 0, 255);
      }

      if (srcRgba && !hasDirtyRibbon) {
        const lag = clamp(bandW * 0.18, 2, 16);
        const sx1 = clamp(Math.round(x - ux * lag), 0, W - 1);
        const sy1 = clamp(Math.round(y - uy * lag), 0, H - 1);
        const sIdx0 = i * 4;
        const sIdx1 = (sy1 * W + sx1) * 4;
        const a0 = srcRgba[sIdx0 + 3] / 255;
        const a1 = srcRgba[sIdx1 + 3] / 255;
        if (a0 > 0.05 || a1 > 0.05) {
          const pickW =
            clamp(0.18 + (1 - rawA) * 0.22 + (1 - localP) * 0.12, 0.08, 0.48) *
            clamp(a0 * 0.55 + a1 * 0.45, 0, 1) *
            (1 - localDry * 0.42);
          if (pickW > 0.015) {
            const denom = Math.max(0.01, a0 * 0.55 + a1 * 0.45);
            const uR = (srcRgba[sIdx0] * a0 * 0.55 + srcRgba[sIdx1] * a1 * 0.45) / denom;
            const uG = (srcRgba[sIdx0 + 1] * a0 * 0.55 + srcRgba[sIdx1 + 1] * a1 * 0.45) / denom;
            const uB = (srcRgba[sIdx0 + 2] * a0 * 0.55 + srcRgba[sIdx1 + 2] * a1 * 0.45) / denom;

            if (hasDirtyRibbon) {
              const kmDirty = kmMixRgb(pR, pG, pB, uR, uG, uB, pickW);
              pR = clamp(Math.round(kmDirty[0]), 0, 255);
              pG = clamp(Math.round(kmDirty[1]), 0, 255);
              pB = clamp(Math.round(kmDirty[2]), 0, 255);
            } else {
              const ulr = SRGB_TO_LIN[clamp(Math.round(uR), 0, 255)];
              const ulg = SRGB_TO_LIN[clamp(Math.round(uG), 0, 255)];
              const ulb = SRGB_TO_LIN[clamp(Math.round(uB), 0, 255)];
              const ur0 = clamp(KM_M[0][0] * ulr + KM_M[0][1] * ulg + KM_M[0][2] * ulb, 0.008, 0.996);
              const ur1 = clamp(KM_M[1][0] * ulr + KM_M[1][1] * ulg + KM_M[1][2] * ulb, 0.008, 0.996);
              const ur2 = clamp(KM_M[2][0] * ulr + KM_M[2][1] * ulg + KM_M[2][2] * ulb, 0.008, 0.996);
              const ur3 = clamp(KM_M[3][0] * ulr + KM_M[3][1] * ulg + KM_M[3][2] * ulb, 0.008, 0.996);
              const ur4 = clamp(KM_M[4][0] * ulr + KM_M[4][1] * ulg + KM_M[4][2] * ulb, 0.008, 0.996);
              const ur5 = clamp(KM_M[5][0] * ulr + KM_M[5][1] * ulg + KM_M[5][2] * ulb, 0.008, 0.996);

              const wF = 1 - pickW;
              const m0 = fkm0 * wF + (((1 - ur0) * (1 - ur0)) / (2 * ur0)) * pickW;
              const m1 = fkm1 * wF + (((1 - ur1) * (1 - ur1)) / (2 * ur1)) * pickW;
              const m2 = fkm2 * wF + (((1 - ur2) * (1 - ur2)) / (2 * ur2)) * pickW;
              const m3 = fkm3 * wF + (((1 - ur3) * (1 - ur3)) / (2 * ur3)) * pickW;
              const m4 = fkm4 * wF + (((1 - ur4) * (1 - ur4)) / (2 * ur4)) * pickW;
              const m5 = fkm5 * wF + (((1 - ur5) * (1 - ur5)) / (2 * ur5)) * pickW;

              const s0 = 1 + m0 - Math.sqrt(m0 * m0 + 2 * m0);
              const s1 = 1 + m1 - Math.sqrt(m1 * m1 + 2 * m1);
              const s2 = 1 + m2 - Math.sqrt(m2 * m2 + 2 * m2);
              const s3 = 1 + m3 - Math.sqrt(m3 * m3 + 2 * m3);
              const s4 = 1 + m4 - Math.sqrt(m4 * m4 + 2 * m4);
              const s5 = 1 + m5 - Math.sqrt(m5 * m5 + 2 * m5);

              const linR = clamp(KM_MP[0][0] * s0 + KM_MP[0][1] * s1 + KM_MP[0][2] * s2 + KM_MP[0][3] * s3 + KM_MP[0][4] * s4 + KM_MP[0][5] * s5, 0, 1);
              const linG = clamp(KM_MP[1][0] * s0 + KM_MP[1][1] * s1 + KM_MP[1][2] * s2 + KM_MP[1][3] * s3 + KM_MP[1][4] * s4 + KM_MP[1][5] * s5, 0, 1);
              const linB = clamp(KM_MP[2][0] * s0 + KM_MP[2][1] * s1 + KM_MP[2][2] * s2 + KM_MP[2][3] * s3 + KM_MP[2][4] * s4 + KM_MP[2][5] * s5, 0, 1);

              const kmR = LIN_TO_SRGB[(linR * 1024 + 0.5) | 0];
              const kmG = LIN_TO_SRGB[(linG * 1024 + 0.5) | 0];
              const kmB = LIN_TO_SRGB[(linB * 1024 + 0.5) | 0];
              pR = clamp(Math.round(pR * wF + kmR * pickW), 0, 255);
              pG = clamp(Math.round(pG * wF + kmG * pickW), 0, 255);
              pB = clamp(Math.round(pB * wF + kmB * pickW), 0, 255);
            }
          }
        }
      }

      const tShade = 1 + (tooth - 0.5) * (0.055 + 0.16 * localDry) * texProf.toothContrast;
      const o4 = i * 4;
      out[o4] = clamp(Math.round(pR * tShade), 0, 255);
      out[o4 + 1] = clamp(Math.round(pG * tShade), 0, 255);
      out[o4 + 2] = clamp(Math.round(pB * tShade), 0, 255);
      out[o4 + 3] = clamp(Math.round(cov * 255), 0, 255);

      if (heightBuf) {
        heightBuf[i] = prongWall * (0.52 + 0.28 * tooth * texProf.reliefScale + 0.20 * subHair) * (0.45 + 0.55 * cov);
      }
    }
  }

  const lightInt = clamp(Number.isFinite(wetLightIntensity) ? wetLightIntensity : 1, 0, 2.5);
  if (heightBuf && !globalCanvasWet && lightInt > 0.004 && maxAx >= minAx && maxAy >= minAy) {
    const { lx, ly, lz, hx, hy, hz } = computeUnifiedWetLight(wetLightAngle);
    const relief = clamp(2.4 + bandW * 0.02, 2.4, 4.0);
    const shadeScale = 0.25 + 0.75 * lightInt;
    const specCap = clamp(lightInt <= 1 ? 0.55 * lightInt : 0.55 + (lightInt - 1) * 0.24, 0, 0.85);
    for (let y = minAy; y <= maxAy; y++) {
      const row = y * W;
      const yU = y > 0 ? (y - 1) * W : row;
      const yD = y < H - 1 ? (y + 1) * W : row;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        const o4 = i * 4;
        if (out[o4 + 3] <= 8) continue;
        const hC = heightBuf[i];
        const hL = x > 0 ? heightBuf[i - 1] : hC * 0.5;
        const hR = x < W - 1 ? heightBuf[i + 1] : hC * 0.5;
        const hU = heightBuf[yU + x];
        const hD = heightBuf[yD + x];
        const nx = (hL - hR) * relief;
        const ny = (hU - hD) * relief;
        const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const nDotL = (nx * lx + ny * ly + lz) * invLen;
        const nDotH = (nx * hx + ny * hy + hz) * invLen;
        const shade = clamp(1 + (-0.1 + 0.16 * nDotL) * shadeScale, 0.78, 1.12);
        let spec = 0;
        if (nDotH > 0.38) {
          const p2 = nDotH * nDotH;
          const p8 = p2 * p2 * p2 * p2;
          const p24 = p8 * p8 * p8;
          spec = clamp((p8 * 0.14 + p24 * 0.32) * lightInt, 0, specCap);
        }
        const r0 = clamp(out[o4] * shade, 0, 255);
        const g0 = clamp(out[o4 + 1] * shade, 0, 255);
        const b0 = clamp(out[o4 + 2] * shade, 0, 255);
        out[o4] = clamp(Math.round(r0 + (245 - r0) * spec), 0, 255);
        out[o4 + 1] = clamp(Math.round(g0 + (247 - g0) * spec), 0, 255);
        out[o4 + 2] = clamp(Math.round(b0 + (244 - b0) * spec), 0, 255);
      }
    }
  }

  return out;
}

/**
 * Wash Brush Renderer (Translucent Fluid Pigment, Pooling Boundaries & Paper Absorption):
 * - Driven by washDilution, washConcentration, washPooling, washAbsorption + Wet-to-Dry + Pressure + Speed
 * - Uneven fluid pigment density across stroke width & puddles (not flat opacity)
 * - Radial pigment migration toward drying borders & internal tide lines (backrun pooling)
 * - Soft paper absorption diffusion & valley-settling granulation without speckling
 * - Progressive translucent glaze buildup on overlapping passes
 */
export function washBrushPaint(p: OilBrushParams): Uint8Array {
  const {
    mask,
    alphaMask,
    edgeFadeAlpha = null,
    edgeFadeMix = null,
    opMask = null,
    dryMask,
    pressureMask = null,
    speedMask = null,
    flowX,
    flowY,
    acrossDist,
    alongProg,
    strokeLen,
    srcRgba = null,
    W,
    H,
    ox,
    oy,
    fg,
    bandW,
    edge,
    dry,
    cv,
    wc = 0,
    blur = 0,
    edgeBlurNoise = 0,
    wobble = 0,
    opacity = 1,
    phi,
    seed,
    oilWet = false,
    globalCanvasWet = false,
    wetLightAngle = 0,
    wetLightIntensity = 1,
    bristleVar = 0.38,
    strokeVar = 0.25,
    accumulateReal = false,
    washDilution = 0.48,
    washConcentration = 0.60,
    washPooling = 0.55,
    washAbsorption = 0.50,
    edgeJitter = 0,
    edgeJitterSpacing = 45,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
  } = p;

  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const dryScaleN = clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300);
  const texProf = getCanvasTextureProfile(canvasTextureEnabled);

  const N = W * H;
  const out = new Uint8Array(N * 4);
  const heightBuf = oilWet ? new Float32Array(N) : null;

  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  const perpX = -sinP;
  const perpY = cosP;
  const jitCtx = createBrushEdgeJitter(edgeJitter, edgeJitterSpacing, bandW, 1, seed);
  const masterOp = clamp(opacity, 0.05, 1);
  const baseDryN = clamp(dry, 0, 1);
  const edgeN = clamp(edge, 0, 1);
  const dilutionN = clamp(washDilution, 0, 1);
  const concN = clamp(washConcentration, 0.05, 1);
  const poolN = clamp(washPooling, 0, 1);
  const absorbN = clamp(washAbsorption, 0, 1);

  // Lasso / Marquee selection support when alphaMask is absent
  let sd: Float32Array | null = null;
  let projSMin = 0;
  let projSRange = 1;
  let projTMax = Math.max(1, bandW * 0.5);
  const feather = clamp(2.0 + blur * 0.85 + absorbN * 3.5 + (1 - baseDryN) * 2.5, 1.5, 110);
  const blurSoftN = blur > 0.5 ? clamp(blur / 100, 0, 1) : 0;
  const blurNoiseN = blur > 0.5 ? clamp(edgeBlurNoise, 0, 1) : 0;
  const wobAmp = wobble > 0 ? wobble * 1.15 : 0;

  if (!alphaMask) {
    sd = signedChamfer(mask, W, H, 0);
    let sMin = Infinity;
    let sMax = -Infinity;
    let tMin = Infinity;
    let tMax = -Infinity;
    for (let y = 0; y < H; y++) {
      const gy = oy + y;
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        if (mask[i]) {
          const gx = ox + x;
          const s = gx * cosP + gy * sinP;
          const t = gx * perpX + gy * perpY;
          if (s < sMin) sMin = s;
          if (s > sMax) sMax = s;
          if (t < tMin) tMin = t;
          if (t > tMax) tMax = t;
        }
      }
    }
    if (sMax > sMin) {
      projSMin = sMin;
      projSRange = sMax - sMin;
    }
    if (tMax > tMin) {
      projTMax = Math.max(1, (tMax - tMin) * 0.5);
    }
  }

  let hasSrcPaint = false;
  if (srcRgba) {
    for (let i = 3; i < srcRgba.length; i += 4) {
      if (srcRgba[i] > 10) {
        hasSrcPaint = true;
        break;
      }
    }
  }

  const effectiveLen = Math.max(bandW * 1.4, strokeLen ?? (sd ? projSRange : bandW * 3));
  const accumScale = accumulateReal
    ? clamp(0.82 + (effectiveLen / (bandW * 5.2)) * 0.34, 0.84, 1.35)
    : 1;
  const bVar = clamp(bristleVar, 0, 1);
  const sVar = clamp(strokeVar, 0, 1);

  const [rawH, rawS, rawL] = rgb2hsl(fg[0], fg[1], fg[2]);
  const strokeRng = createRng((seed ^ 0x517cc1b7) >>> 0);
  strokeRng();
  strokeRng();
  const rHue = (strokeRng() - 0.5) * 2;
  const rSat = (strokeRng() - 0.5) * 2;
  const rVal = (strokeRng() - 0.5) * 2;
  const rDrift = (strokeRng() - 0.5) * 2;
  const hueDamp = clamp(rawS * 3.5 + 0.22, 0.22, 1);

  const fH = ((rawH + rHue * sVar * 18 * hueDamp) % 360 + 360) % 360;
  const fS = clamp(rawS + rSat * sVar * 0.16, 0, 1);
  const fL = clamp(rawL + rVal * sVar * 0.10, 0.03, 0.97);
  const [sBaseR, sBaseG, sBaseB] = hsl2rgb(fH, fS, fL);

  const fgLinR = SRGB_TO_LIN[clamp(Math.round(sBaseR), 0, 255)];
  const fgLinG = SRGB_TO_LIN[clamp(Math.round(sBaseG), 0, 255)];
  const fgLinB = SRGB_TO_LIN[clamp(Math.round(sBaseB), 0, 255)];
  const fr0 = clamp(KM_M[0][0] * fgLinR + KM_M[0][1] * fgLinG + KM_M[0][2] * fgLinB, 0.008, 0.996);
  const fr1 = clamp(KM_M[1][0] * fgLinR + KM_M[1][1] * fgLinG + KM_M[1][2] * fgLinB, 0.008, 0.996);
  const fr2 = clamp(KM_M[2][0] * fgLinR + KM_M[2][1] * fgLinG + KM_M[2][2] * fgLinB, 0.008, 0.996);
  const fr3 = clamp(KM_M[3][0] * fgLinR + KM_M[3][1] * fgLinG + KM_M[3][2] * fgLinB, 0.008, 0.996);
  const fr4 = clamp(KM_M[4][0] * fgLinR + KM_M[4][1] * fgLinG + KM_M[4][2] * fgLinB, 0.008, 0.996);
  const fr5 = clamp(KM_M[5][0] * fgLinR + KM_M[5][1] * fgLinG + KM_M[5][2] * fgLinB, 0.008, 0.996);
  const fkm0 = ((1 - fr0) * (1 - fr0)) / (2 * fr0);
  const fkm1 = ((1 - fr1) * (1 - fr1)) / (2 * fr1);
  const fkm2 = ((1 - fr2) * (1 - fr2)) / (2 * fr2);
  const fkm3 = ((1 - fr3) * (1 - fr3)) / (2 * fr3);
  const fkm4 = ((1 - fr4) * (1 - fr4)) / (2 * fr4);
  const fkm5 = ((1 - fr5) * (1 - fr5)) / (2 * fr5);

  let minAx = W - 1;
  let minAy = H - 1;
  let maxAx = 0;
  let maxAy = 0;
  const needColorJit = cv > 0.01 || wc > 0.01 || bVar > 0.01 || sVar > 0.01;

  for (let y = 0; y < H; y++) {
    const gy = oy + y;
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      const gx = ox + x;
      const rx = gx * 0.8 - gy * 0.6;
      const ry = gx * 0.6 + gy * 0.8;
      const fAlpha = edgeFadeAlpha ? edgeFadeAlpha[i] : 0;
      const fMix = edgeFadeMix ? edgeFadeMix[i] : 0;
      const localDry = clamp(dryMask ? dryMask[i] : baseDryN, 0, 1);
      const localSpeed = speedMask ? speedMask[i] : 0.45;
      // Full-range Wet-to-Dry water reaction: watery at dry=0 -> granulated/dry-wash at dry=1
      const waterAmt = clamp(
        Math.pow(1 - localDry, 1.15) * 0.78 + dilutionN * 0.42 - localSpeed * 0.12,
        0.03,
        1
      );
      const edgeBlooms =
        (snoise(rx * 0.024, ry * 0.024, seed + 19) - 0.5) * 0.24 +
        (snoise(rx * 0.068, ry * 0.068, seed + 53) - 0.5) * 0.12;

      let rawA = 0;
      let softEnv = 0;
      const toothEdge = jitCtx.active ? samplePaperTooth(gx, gy, texScale, canvasTextureEnabled) : 0.5;
      if (alphaMask) {
        rawA = alphaMask[i];
        if (rawA <= 0.01) continue;
        const edgeWickLo = clamp(0.01 + absorbN * 0.02, 0.01, 0.06);
        const edgeWickHi = clamp(0.48 + absorbN * 0.28 + waterAmt * 0.12 + blurSoftN * 0.36, 0.42, 0.99);
        let jitShiftNorm = 0;
        let jitHole = 1;
        if (jitCtx.active) {
          const edgeSpanPx = Math.max(8, bandW * 0.22);
          computeBrushEdgeJitter(
            jitCtx,
            gx,
            gy,
            (rawA - 0.35) * edgeSpanPx,
            flowX ? flowX[i] : cosP,
            flowY ? flowY[i] : sinP,
            0.55,
            toothEdge
          );
          jitShiftNorm = _jitShift / edgeSpanPx;
          jitHole = _jitHole;
        }
        softEnv = sstep(edgeWickLo, edgeWickHi, rawA + jitShiftNorm + edgeBlooms * (0.38 + 0.62 * waterAmt)) * jitHole;
        if (blurSoftN > 0.005) {
          softEnv = Math.pow(softEnv, 1 + blurSoftN * 0.85);
          if (blurNoiseN > 0.005 && softEnv > 0.005 && softEnv < 0.995) {
            const grain =
              (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
              (vnoise(gx * 0.22, gy * 0.22, seed + 727) - 0.5) * 0.52;
            softEnv = clamp(softEnv + grain * blurNoiseN * 3.5 * softEnv * (1 - softEnv), 0, 1);
          }
        }
      } else if (sd) {
        const dBase = sd[i];
        const bloomSpan = clamp(3.5 + waterAmt * 9.0 + edgeN * 4.5, 3, 18);
        if (dBase < -(feather + wobAmp + bloomSpan + jitCtx.outerPad + 4) && !(fMix > 0.001 && fAlpha > 0.004)) continue;
        let dVal = dBase + edgeBlooms * bloomSpan * (0.45 + 0.55 * waterAmt);
        let jitHole = 1;
        if (jitCtx.active) {
          computeBrushEdgeJitter(jitCtx, gx, gy, dBase, cosP, sinP, 0.55, toothEdge);
          dVal += _jitShift;
          jitHole = _jitHole;
        }
        if (wobAmp > 0) {
          const wn =
            (snoise(rx * 0.042, ry * 0.042, seed + 501) - 0.5) * 1.35 +
            (snoise(gx * 0.13, gy * 0.13, seed + 509) - 0.5) * 0.65;
          dVal += wn * wobAmp;
        }
        if (blurNoiseN > 0.005) {
          dVal +=
            (vnoise(gx * 0.09, gy * 0.09, seed + 701) - 0.5) * feather * 0.42 * blurNoiseN +
            (hash(gx, gy, seed + 709) - 0.5) * Math.min(feather * 0.32, 14) * blurNoiseN;
        }
        rawA = dVal < -feather - 2 ? 0 : sstep(-feather, 2.5, dVal) * jitHole;
        if (blurNoiseN > 0.005 && rawA > 0.005 && rawA < 0.995) {
          const grain =
            (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
            (vnoise(gx * 0.22, gy * 0.22, seed + 727) - 0.5) * 0.52;
          rawA = clamp(rawA + grain * blurNoiseN * 3.5 * rawA * (1 - rawA), 0, 1);
        }
        if (fMix > 0.001) {
          rawA = clamp(rawA * (1 - fMix) + fAlpha * fMix, 0, 1);
        }
        softEnv = rawA;
      }

      if (softEnv <= 0.008) continue;

      const ux = flowX ? flowX[i] : cosP;
      const uy = flowY ? flowY[i] : sinP;
      const u = acrossDist
        ? acrossDist[i]
        : sd
        ? clamp(((gx * perpX + gy * perpY) - 0) / projTMax, -1, 1) * 0.5
        : 0;
      const prog = alongProg
        ? alongProg[i]
        : sd
        ? clamp(((gx * cosP + gy * sinP) - projSMin) / Math.max(1, projSRange), 0, 1)
        : 0.5;
      const localP = pressureMask ? pressureMask[i] : 0.75;

      const accumFade = accumulateReal
        ? sstep(0.18, 0.95, clamp(prog * accumScale, 0, 1))
        : 0;
      const sArc = prog * effectiveLen;
      const tooth = sampleDryTooth(gx, gy, texScale, canvasTextureEnabled, dryScaleN);
      const effTooth = clamp(0.5 + (tooth - 0.5) * texProf.dryCatchGain, 0, 1);
      const valley = 1 - tooth;

      // Multi-scale smooth pigment dispersion field
      const washMacro = snoise(rx * 0.015, ry * 0.015, seed + 109);
      const washMeso = snoise(rx * 0.036, ry * 0.036, seed + 131);
      const softBand = snoise(u * 3.8, sArc * 0.008, seed + 157);
      const puddleField = washMacro * 0.56 + washMeso * 0.30 + softBand * 0.14;

      // Translucency vs Concentration + Wet-to-Dry continuum:
      const baseDensity = clamp(
        (0.22 + concN * 0.44 + localDry * 0.30) * (1 - dilutionN * 0.46) * (0.82 + 0.18 * localP) * (1 - localSpeed * 0.16),
        0.10,
        0.95
      );

      // Edge pigment migration & water pooling (stronger when wet; attenuated when dry)
      const asymBias = 0.72 + 0.28 * u;
      const rimBand =
        softEnv > 0.05 && softEnv < 0.88
          ? sstep(0.05, 0.32, softEnv) * sstep(0.88, 0.32, softEnv)
          : 0;
      const puddleRim = Math.exp(-Math.pow((puddleField - 0.38) / 0.10, 2)) * 0.48;
      const speedPoolBoost = 1.15 - localSpeed * 0.42;
      const backrunStrength = clamp(
        (rimBand * asymBias * 0.90 + puddleRim * 0.50) *
          (0.28 + 0.72 * edgeN) *
          (0.18 + 0.82 * poolN) *
          (0.22 + 0.78 * waterAmt) *
          (1 - localDry * 0.58) *
          speedPoolBoost,
        0,
        1
      );

      const coreShift = (1 - rimBand) * poolN * waterAmt * (puddleField - 0.48) * 0.26;
      const valleySettle = 1 + (valley - 0.5) * (0.09 + absorbN * 0.28 + waterAmt * 0.12) * texProf.washPoolGain;
      const densityVar = clamp(0.68 + puddleField * 0.54 + coreShift, 0.36, 1.38);

      // Dry-wash paper-tooth break when Wet-to-Dry is pulled toward Dry
      const dryBreakGate =
        localDry > 0.26
          ? sstep(localDry * 0.64 - 0.24, localDry * 0.64 + 0.14, effTooth * 0.66 + washMeso * 0.34)
          : 1;

      // Fast sweeps slightly break over paper peaks
      const speedBreak =
        localSpeed > 0.58
          ? sstep(0.05, 0.38, rawA * 0.55 + effTooth * 0.45 - (localSpeed - 0.58) * 0.35)
          : 1;

      const pOp = opMask ? opMask[i] : 1;
      const accumOpMul = accumFade > 0.01 ? clamp(1 - accumFade * (0.72 - 0.18 * effTooth), 0.14, 1) : 1;

      const cov = clamp(
        softEnv *
          (baseDensity * densityVar * valleySettle + backrunStrength * (0.10 + concN * 0.12)) *
          dryBreakGate *
          speedBreak *
          pOp *
          masterOp *
          accumOpMul,
        0,
        0.96
      );
      if (cov <= 0.008) continue;

      if (x < minAx) minAx = x;
      if (x > maxAx) maxAx = x;
      if (y < minAy) minAy = y;
      if (y > maxAy) maxAy = y;

      let pR = sBaseR;
      let pG = sBaseG;
      let pB = sBaseB;
      if (needColorJit) {
        const wcN = snoise(u * 2.5, sArc * 0.012, seed + 257) - 0.5;
        const bN = (snoise(u * 5.2, sArc * 0.008, seed + 293) - 0.5) * 2;
        const hShift =
          (wc * 13 * wcN + bVar * 14 * bN + sVar * 10 * rDrift * (prog - 0.5)) * hueDamp;
        const sShift = cv * 0.10 * (softBand - 0.5) + bVar * 0.14 * bN;
        const lShift =
          cv * 0.07 * (puddleField - 0.5) + bVar * 0.08 * bN - sVar * 0.04 * (prog - 0.4);
        hsl2rgbFast(
          fH + hShift,
          clamp(fS + sShift, 0, 1),
          clamp(fL + lShift, 0.03, 0.97)
        );
        pR = _hslR;
        pG = _hslG;
        pB = _hslB;
      }

      // Water dilution makes translucent watered washes luminous; high dry stays denser and richer
      const diluteLift = clamp(
        (dilutionN * 0.34 + Math.pow(1 - localDry, 1.2) * 0.24) * (1 - concN * 0.45) * (1 - backrunStrength * 0.72),
        0,
        0.48
      );
      const rimDark = 1 - backrunStrength * (0.16 + edgeN * 0.09 + poolN * 0.06) + (puddleField - 0.5) * 0.07;
      pR = clamp(pR * rimDark + (246 - pR) * diluteLift, 0, 255);
      pG = clamp(pG * rimDark + (247 - pG) * diluteLift, 0, 255);
      pB = clamp(pB * rimDark + (245 - pB) * diluteLift, 0, 255);

      if (backrunStrength > 0.05) {
        const luma = pR * 0.299 + pG * 0.587 + pB * 0.114;
        const satBoost = 1 + backrunStrength * (0.12 + 0.14 * poolN);
        pR = clamp(luma + (pR - luma) * satBoost, 0, 255);
        pG = clamp(luma + (pG - luma) * satBoost, 0, 255);
        pB = clamp(luma + (pB - luma) * satBoost, 0, 255);
      }

      // Subtle wet-in-wet optical KM kiss when overlapping previous wash layers while preserving glaze depth
      if (hasSrcPaint && srcRgba) {
        const lag = clamp(bandW * 0.20, 3, 18);
        const sx1 = clamp(Math.round(x - ux * lag), 0, W - 1);
        const sy1 = clamp(Math.round(y - uy * lag), 0, H - 1);
        const sIdx0 = i * 4;
        const sIdx1 = (sy1 * W + sx1) * 4;
        const a0 = srcRgba[sIdx0 + 3] / 255;
        const a1 = srcRgba[sIdx1 + 3] / 255;
        if (a0 > 0.04 || a1 > 0.04) {
          const pickW =
            clamp((0.10 + waterAmt * 0.22) * (0.55 + dilutionN * 0.45), 0.06, 0.34) *
            clamp(a0 * 0.55 + a1 * 0.45, 0, 1);
          if (pickW > 0.015) {
            const denom = Math.max(0.01, a0 * 0.55 + a1 * 0.45);
            const uR = (srcRgba[sIdx0] * a0 * 0.55 + srcRgba[sIdx1] * a1 * 0.45) / denom;
            const uG = (srcRgba[sIdx0 + 1] * a0 * 0.55 + srcRgba[sIdx1 + 1] * a1 * 0.45) / denom;
            const uB = (srcRgba[sIdx0 + 2] * a0 * 0.55 + srcRgba[sIdx1 + 2] * a1 * 0.45) / denom;

            const ulr = SRGB_TO_LIN[clamp(Math.round(uR), 0, 255)];
            const ulg = SRGB_TO_LIN[clamp(Math.round(uG), 0, 255)];
            const ulb = SRGB_TO_LIN[clamp(Math.round(uB), 0, 255)];
            const ur0 = clamp(KM_M[0][0] * ulr + KM_M[0][1] * ulg + KM_M[0][2] * ulb, 0.008, 0.996);
            const ur1 = clamp(KM_M[1][0] * ulr + KM_M[1][1] * ulg + KM_M[1][2] * ulb, 0.008, 0.996);
            const ur2 = clamp(KM_M[2][0] * ulr + KM_M[2][1] * ulg + KM_M[2][2] * ulb, 0.008, 0.996);
            const ur3 = clamp(KM_M[3][0] * ulr + KM_M[3][1] * ulg + KM_M[3][2] * ulb, 0.008, 0.996);
            const ur4 = clamp(KM_M[4][0] * ulr + KM_M[4][1] * ulg + KM_M[4][2] * ulb, 0.008, 0.996);
            const ur5 = clamp(KM_M[5][0] * ulr + KM_M[5][1] * ulg + KM_M[5][2] * ulb, 0.008, 0.996);

            const wF = 1 - pickW;
            const m0 = fkm0 * wF + (((1 - ur0) * (1 - ur0)) / (2 * ur0)) * pickW;
            const m1 = fkm1 * wF + (((1 - ur1) * (1 - ur1)) / (2 * ur1)) * pickW;
            const m2 = fkm2 * wF + (((1 - ur2) * (1 - ur2)) / (2 * ur2)) * pickW;
            const m3 = fkm3 * wF + (((1 - ur3) * (1 - ur3)) / (2 * ur3)) * pickW;
            const m4 = fkm4 * wF + (((1 - ur4) * (1 - ur4)) / (2 * ur4)) * pickW;
            const m5 = fkm5 * wF + (((1 - ur5) * (1 - ur5)) / (2 * ur5)) * pickW;

            const s0 = 1 + m0 - Math.sqrt(m0 * m0 + 2 * m0);
            const s1 = 1 + m1 - Math.sqrt(m1 * m1 + 2 * m1);
            const s2 = 1 + m2 - Math.sqrt(m2 * m2 + 2 * m2);
            const s3 = 1 + m3 - Math.sqrt(m3 * m3 + 2 * m3);
            const s4 = 1 + m4 - Math.sqrt(m4 * m4 + 2 * m4);
            const s5 = 1 + m5 - Math.sqrt(m5 * m5 + 2 * m5);

            const linR = clamp(KM_MP[0][0] * s0 + KM_MP[0][1] * s1 + KM_MP[0][2] * s2 + KM_MP[0][3] * s3 + KM_MP[0][4] * s4 + KM_MP[0][5] * s5, 0, 1);
            const linG = clamp(KM_MP[1][0] * s0 + KM_MP[1][1] * s1 + KM_MP[1][2] * s2 + KM_MP[1][3] * s3 + KM_MP[1][4] * s4 + KM_MP[1][5] * s5, 0, 1);
            const linB = clamp(KM_MP[2][0] * s0 + KM_MP[2][1] * s1 + KM_MP[2][2] * s2 + KM_MP[2][3] * s3 + KM_MP[2][4] * s4 + KM_MP[2][5] * s5, 0, 1);

            const kmR = LIN_TO_SRGB[(linR * 1024 + 0.5) | 0];
            const kmG = LIN_TO_SRGB[(linG * 1024 + 0.5) | 0];
            const kmB = LIN_TO_SRGB[(linB * 1024 + 0.5) | 0];
            pR = clamp(kmR * rimDark + (246 - kmR * rimDark) * diluteLift * 0.65 + (pR - sBaseR) * 0.45, 0, 255);
            pG = clamp(kmG * rimDark + (247 - kmG * rimDark) * diluteLift * 0.65 + (pG - sBaseG) * 0.45, 0, 255);
            pB = clamp(kmB * rimDark + (245 - kmB * rimDark) * diluteLift * 0.65 + (pB - sBaseB) * 0.45, 0, 255);
          }
        }
      }

      // Smooth valley pigment granulation shading
      const granShade = 1 + (valley - 0.5) * (0.04 + absorbN * 0.10 + waterAmt * 0.04);
      const o4 = i * 4;
      out[o4] = clamp(Math.round(pR * granShade), 0, 255);
      out[o4 + 1] = clamp(Math.round(pG * granShade), 0, 255);
      out[o4 + 2] = clamp(Math.round(pB * granShade), 0, 255);
      out[o4 + 3] = clamp(Math.round(cov * 255), 0, 255);

      if (heightBuf) {
        heightBuf[i] = (0.35 + puddleField * 0.40 + tooth * 0.15 + backrunStrength * 0.10) * softEnv * cov;
      }
    }
  }

  const lightInt = clamp(Number.isFinite(wetLightIntensity) ? wetLightIntensity : 1, 0, 2.5);
  if (heightBuf && !globalCanvasWet && lightInt > 0.004 && maxAx >= minAx && maxAy >= minAy) {
    const { lx, ly, lz, hx, hy, hz } = computeUnifiedWetLight(wetLightAngle);
    const relief = clamp(1.8 + bandW * 0.012, 1.8, 2.8);
    const shadeScale = 0.25 + 0.75 * lightInt;
    const specCap = clamp(lightInt <= 1 ? 0.36 * lightInt : 0.36 + (lightInt - 1) * 0.20, 0, 0.65);
    for (let y = minAy; y <= maxAy; y++) {
      const row = y * W;
      const yU = y > 0 ? (y - 1) * W : row;
      const yD = y < H - 1 ? (y + 1) * W : row;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        const o4 = i * 4;
        if (out[o4 + 3] <= 8) continue;
        const hC = heightBuf[i];
        const hL = x > 0 ? heightBuf[i - 1] : hC * 0.5;
        const hR = x < W - 1 ? heightBuf[i + 1] : hC * 0.5;
        const hU = heightBuf[yU + x];
        const hD = heightBuf[yD + x];
        const nx = (hL - hR) * relief;
        const ny = (hU - hD) * relief;
        const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const nDotL = (nx * lx + ny * ly + lz) * invLen;
        const nDotH = (nx * hx + ny * hy + hz) * invLen;
        const shade = clamp(1 + (-0.05 + 0.1 * nDotL) * shadeScale, 0.85, 1.09);
        let spec = 0;
        if (nDotH > 0.45) {
          const p2 = nDotH * nDotH;
          const p8 = p2 * p2 * p2 * p2;
          spec = clamp(p8 * 0.18 * lightInt, 0, specCap);
        }
        const r0 = clamp(out[o4] * shade, 0, 255);
        const g0 = clamp(out[o4 + 1] * shade, 0, 255);
        const b0 = clamp(out[o4 + 2] * shade, 0, 255);
        out[o4] = clamp(Math.round(r0 + (246 - r0) * spec), 0, 255);
        out[o4 + 1] = clamp(Math.round(g0 + (248 - g0) * spec), 0, 255);
        out[o4 + 2] = clamp(Math.round(b0 + (246 - b0) * spec), 0, 255);
      }
    }
  }

  return out;
}

/**
 * Dedicated Watercolor Brush Renderer (Dry Cold-Press Tooth & Wet-on-Wet Capillary Blooms):
 * - Dry Paper (`wetPaper = false`):
 *   - Crisp organic tooth-modulated edges with concentrated perimeter drying meniscus (backrun ring)
 *   - Heavy mineral granulation & pigment flocculation settling deeply into recessed cotton valleys
 *   - Pronounced dry-brush hill-crest skimming when Wet-to-Dry is pulled dry (valleys remain paper-white)
 * - Wet Paper (`wetPaper = true`):
 *   - Outward capillary water diffusion & billowing rounded pigment clouds flowing beyond brushed edges
 *   - Starburst cauliflower backrun rings pushing saturated pigment to wet puddle borders
 *   - Rich wet-in-wet Kubelka-Munk optical pigment blending with existing layer water/paint
 */
export function watercolorBrushPaint(p: OilBrushParams): Uint8Array {
  const {
    mask,
    alphaMask,
    edgeFadeAlpha = null,
    edgeFadeMix = null,
    opMask = null,
    dryMask,
    pressureMask = null,
    speedMask = null,
    flowX,
    flowY,
    acrossDist,
    alongProg,
    strokeLen,
    srcRgba = null,
    W,
    H,
    ox,
    oy,
    fg,
    bandW,
    edge,
    dry,
    cv,
    wc = 0,
    blur = 0,
    edgeBlurNoise = 0,
    wobble = 0,
    opacity = 1,
    phi,
    seed,
    oilWet = false,
    globalCanvasWet = false,
    wetLightAngle = 0,
    wetLightIntensity = 1,
    bristleVar = 0.38,
    strokeVar = 0.25,
    accumulateReal = false,
    wcDilution = 0.55,
    wcPigment = 0.62,
    wcGranulation = 0.68,
    wcBloom = 0.64,
    wcEdgeDark = 0.65,
    edgeJitter = 0,
    edgeJitterSpacing = 45,
    dirtyColors = null,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
    wetPaper = false,
  } = p;

  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const dryScaleN = clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300);
  const texProf = getCanvasTextureProfile(canvasTextureEnabled);
  const dirtySlotCount = dirtyColors && dirtyColors.length >= 6 ? Math.floor(dirtyColors.length / 3) : 0;
  const hasDirtyRibbon = dirtySlotCount >= 2;

  const N = W * H;
  const out = new Uint8Array(N * 4);
  const heightBuf = oilWet ? new Float32Array(N) : null;

  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  const perpX = -sinP;
  const perpY = cosP;
  const jitCtx = createBrushEdgeJitter(edgeJitter, edgeJitterSpacing, bandW, 1, seed);
  const masterOp = clamp(opacity, 0.05, 1);
  const baseDryN = clamp(dry, 0, 1);
  const edgeN = clamp(edge, 0, 1);
  const dilutionN = clamp(wcDilution, 0, 1);
  const pigmentN = clamp(wcPigment, 0.05, 1);
  const granN = clamp(wcGranulation, 0, 1);
  const bloomN = clamp(wcBloom, 0, 1);
  const edgeDarkN = clamp(wcEdgeDark, 0, 1);

  let sd: Float32Array | null = null;
  let projSMin = 0;
  let projSRange = 1;
  let projTMax = Math.max(1, bandW * 0.5);
  const feather = wetPaper
    ? clamp(6.0 + blur * 0.85 + bloomN * 14.0 + dilutionN * 8.0, 4.0, 140)
    : clamp(1.4 + blur * 0.75 + (1 - baseDryN) * 1.8, 1.1, 110);
  const blurSoftN = blur > 0.5 ? clamp(blur / 100, 0, 1) : 0;
  const blurNoiseN = blur > 0.5 ? clamp(edgeBlurNoise, 0, 1) : 0;
  const wobAmp = wobble > 0 ? wobble * 1.15 : 0;

  if (!alphaMask) {
    sd = signedChamfer(mask, W, H, 0);
    let sMin = Infinity;
    let sMax = -Infinity;
    let tMin = Infinity;
    let tMax = -Infinity;
    for (let y = 0; y < H; y++) {
      const gy = oy + y;
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        if (mask[i]) {
          const gx = ox + x;
          const s = gx * cosP + gy * sinP;
          const t = gx * perpX + gy * perpY;
          if (s < sMin) sMin = s;
          if (s > sMax) sMax = s;
          if (t < tMin) tMin = t;
          if (t > tMax) tMax = t;
        }
      }
    }
    if (sMax > sMin) {
      projSMin = sMin;
      projSRange = sMax - sMin;
    }
    if (tMax > tMin) {
      projTMax = Math.max(1, (tMax - tMin) * 0.5);
    }
  }

  let hasSrcPaint = false;
  if (srcRgba) {
    for (let i = 3; i < srcRgba.length; i += 4) {
      if (srcRgba[i] > 10) {
        hasSrcPaint = true;
        break;
      }
    }
  }

  const effectiveLen = Math.max(bandW * 1.4, strokeLen ?? (sd ? projSRange : bandW * 3));
  const accumScale = accumulateReal
    ? clamp(0.82 + (effectiveLen / (bandW * 5.2)) * 0.34, 0.84, 1.35)
    : 1;
  const bVar = clamp(bristleVar, 0, 1);
  const sVar = clamp(strokeVar, 0, 1);

  const [rawH, rawS, rawL] = rgb2hsl(fg[0], fg[1], fg[2]);
  const strokeRng = createRng((seed ^ 0x4f1bbcdc) >>> 0);
  strokeRng();
  strokeRng();
  const rHue = (strokeRng() - 0.5) * 2;
  const rSat = (strokeRng() - 0.5) * 2;
  const rVal = (strokeRng() - 0.5) * 2;
  const rDrift = (strokeRng() - 0.5) * 2;
  const hueDamp = clamp(rawS * 3.5 + 0.22, 0.22, 1);

  const fH = ((rawH + rHue * sVar * 16 * hueDamp) % 360 + 360) % 360;
  const fS = clamp(rawS + rSat * sVar * 0.14, 0, 1);
  const fL = clamp(rawL + rVal * sVar * 0.09, 0.03, 0.97);
  const [sBaseR, sBaseG, sBaseB] = hsl2rgb(fH, fS, fL);

  const fgLinR = SRGB_TO_LIN[clamp(Math.round(sBaseR), 0, 255)];
  const fgLinG = SRGB_TO_LIN[clamp(Math.round(sBaseG), 0, 255)];
  const fgLinB = SRGB_TO_LIN[clamp(Math.round(sBaseB), 0, 255)];
  const fr0 = clamp(KM_M[0][0] * fgLinR + KM_M[0][1] * fgLinG + KM_M[0][2] * fgLinB, 0.008, 0.996);
  const fr1 = clamp(KM_M[1][0] * fgLinR + KM_M[1][1] * fgLinG + KM_M[1][2] * fgLinB, 0.008, 0.996);
  const fr2 = clamp(KM_M[2][0] * fgLinR + KM_M[2][1] * fgLinG + KM_M[2][2] * fgLinB, 0.008, 0.996);
  const fr3 = clamp(KM_M[3][0] * fgLinR + KM_M[3][1] * fgLinG + KM_M[3][2] * fgLinB, 0.008, 0.996);
  const fr4 = clamp(KM_M[4][0] * fgLinR + KM_M[4][1] * fgLinG + KM_M[4][2] * fgLinB, 0.008, 0.996);
  const fr5 = clamp(KM_M[5][0] * fgLinR + KM_M[5][1] * fgLinG + KM_M[5][2] * fgLinB, 0.008, 0.996);
  const fkm0 = ((1 - fr0) * (1 - fr0)) / (2 * fr0);
  const fkm1 = ((1 - fr1) * (1 - fr1)) / (2 * fr1);
  const fkm2 = ((1 - fr2) * (1 - fr2)) / (2 * fr2);
  const fkm3 = ((1 - fr3) * (1 - fr3)) / (2 * fr3);
  const fkm4 = ((1 - fr4) * (1 - fr4)) / (2 * fr4);
  const fkm5 = ((1 - fr5) * (1 - fr5)) / (2 * fr5);

  let minAx = W - 1;
  let minAy = H - 1;
  let maxAx = 0;
  let maxAy = 0;
  const needColorJit = cv > 0.01 || wc > 0.01 || bVar > 0.01 || sVar > 0.01;
  const granScale = (100 / texScale) * (100 / dryScaleN);

  for (let y = 0; y < H; y++) {
    const gy = oy + y;
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      const gx = ox + x;
      const rx = gx * 0.8 - gy * 0.6;
      const ry = gx * 0.6 + gy * 0.8;
      const fAlpha = edgeFadeAlpha ? edgeFadeAlpha[i] : 0;
      const fMix = edgeFadeMix ? edgeFadeMix[i] : 0;
      const localDry = clamp(dryMask ? dryMask[i] : baseDryN, 0, 1);
      const localSpeed = speedMask ? speedMask[i] : 0.45;
      const waterAmt = clamp(
        (wetPaper ? 0.52 + bloomN * 0.25 : 0.16) + Math.pow(1 - localDry, 1.1) * 0.56 + dilutionN * 0.34 - localSpeed * 0.10,
        0.04,
        1.15
      );

      const tooth = sampleDryTooth(gx, gy, texScale, canvasTextureEnabled, dryScaleN);
      const effTooth = clamp(0.5 + (tooth - 0.5) * texProf.dryCatchGain, 0, 1);
      const valley = 1 - tooth;

      // Wet-paper macro cloud billows vs Dry-paper fuzzy cotton-tooth perimeter
      const macroCloud = snoise(rx * 0.014, ry * 0.014, seed + 19);
      const mesoCloud = snoise(rx * 0.042, ry * 0.042, seed + 53);
      const fineToothEdge = (tooth - 0.5) * (canvasTextureEnabled ? 0.16 : 0.09);
      const cloudWarp = wetPaper
        ? (macroCloud - 0.5) * (0.34 + bloomN * 0.26) +
          (mesoCloud - 0.5) * (0.18 + bloomN * 0.14) +
          (valley - 0.5) * 0.20 * texProf.washPoolGain
        : (macroCloud - 0.5) * 0.10 + (mesoCloud - 0.5) * 0.09 + fineToothEdge;

      let rawA = 0;
      let softEnv = 0;
      if (alphaMask) {
        rawA = alphaMask[i];
        if (rawA <= 0.01) continue;
        let jitShiftNorm = 0;
        let jitHole = 1;
        if (jitCtx.active) {
          const edgeSpanPx = Math.max(8, bandW * 0.22);
          computeBrushEdgeJitter(
            jitCtx,
            gx,
            gy,
            (rawA - 0.35) * edgeSpanPx,
            flowX ? flowX[i] : cosP,
            flowY ? flowY[i] : sinP,
            0.55,
            tooth
          );
          jitShiftNorm = _jitShift / edgeSpanPx;
          jitHole = _jitHole;
        }
        const edgeLo = wetPaper ? 0.02 : 0.16;
        const edgeHi = wetPaper
          ? clamp(0.46 + bloomN * 0.24 + dilutionN * 0.14 + blurSoftN * 0.26, 0.36, 0.98)
          : clamp(0.48 + (1 - edgeN) * 0.12 + blurSoftN * 0.34, 0.34, 0.96);
        softEnv = sstep(edgeLo, edgeHi, rawA + jitShiftNorm + cloudWarp) * jitHole;
        if (blurSoftN > 0.005) {
          softEnv = Math.pow(softEnv, 1 + blurSoftN * 0.85);
          if (blurNoiseN > 0.005 && softEnv > 0.005 && softEnv < 0.995) {
            const grain =
              (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
              (vnoise(gx * 0.22, gy * 0.22, seed + 727) - 0.5) * 0.52;
            softEnv = clamp(softEnv + grain * blurNoiseN * 3.5 * softEnv * (1 - softEnv), 0, 1);
          }
        }
      } else if (sd) {
        const dBase = sd[i];
        const bloomSpan = wetPaper
          ? clamp(6.0 + waterAmt * 18.0 * (0.45 + 0.55 * bloomN), 5, 36)
          : clamp(2.0 + edgeN * 3.5, 1.5, 8);
        if (dBase < -(feather + wobAmp + bloomSpan + jitCtx.outerPad + 4) && !(fMix > 0.001 && fAlpha > 0.004)) continue;
        let dVal = dBase + cloudWarp * bloomSpan * (wetPaper ? 1.45 : 1.0);
        let jitHole = 1;
        if (jitCtx.active) {
          computeBrushEdgeJitter(jitCtx, gx, gy, dBase, cosP, sinP, 0.55, tooth);
          dVal += _jitShift;
          jitHole = _jitHole;
        }
        if (wobAmp > 0) {
          const wn =
            (snoise(rx * 0.042, ry * 0.042, seed + 501) - 0.5) * 1.35 +
            (snoise(gx * 0.13, gy * 0.13, seed + 509) - 0.5) * 0.65;
          dVal += wn * wobAmp;
        }
        if (blurNoiseN > 0.005) {
          dVal +=
            (vnoise(gx * 0.09, gy * 0.09, seed + 701) - 0.5) * feather * 0.42 * blurNoiseN +
            (hash(gx, gy, seed + 709) - 0.5) * Math.min(feather * 0.32, 14) * blurNoiseN;
        }
        rawA = dVal < -feather - 2 ? 0 : sstep(-feather, wetPaper ? 4.5 : 1.5, dVal) * jitHole;
        if (blurNoiseN > 0.005 && rawA > 0.005 && rawA < 0.995) {
          const grain =
            (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
            (vnoise(gx * 0.22, gy * 0.22, seed + 727) - 0.5) * 0.52;
          rawA = clamp(rawA + grain * blurNoiseN * 3.5 * rawA * (1 - rawA), 0, 1);
        }
        if (fMix > 0.001) {
          rawA = clamp(rawA * (1 - fMix) + fAlpha * fMix, 0, 1);
        }
        softEnv = rawA;
      }

      if (softEnv <= 0.008) continue;

      const ux = flowX ? flowX[i] : cosP;
      const uy = flowY ? flowY[i] : sinP;
      const u = acrossDist
        ? acrossDist[i]
        : sd
        ? clamp(((gx * perpX + gy * perpY) - 0) / projTMax, -1, 1) * 0.5
        : 0;
      const prog = alongProg
        ? alongProg[i]
        : sd
        ? clamp(((gx * cosP + gy * sinP) - projSMin) / Math.max(1, projSRange), 0, 1)
        : 0.5;
      const localP = pressureMask ? pressureMask[i] : 0.75;

      const accumFade = accumulateReal
        ? sstep(0.18, 0.95, clamp(prog * accumScale, 0, 1))
        : 0;
      const sArc = prog * effectiveLen;

      // Fluid water pooling + internal starburst cauliflower backrun blooms (strong when wetPaper is ON)
      const puddleMacro = snoise(rx * 0.011, ry * 0.011, seed + 109);
      const puddleMeso = snoise(rx * 0.032, ry * 0.032, seed + 131);
      const bristleStreak = snoise(u * 4.4, sArc * 0.009, seed + 157);
      const puddleField = puddleMacro * 0.54 + puddleMeso * 0.30 + bristleStreak * 0.16;

      // Mineral pigment granulation & cotton-valley flocculation
      const flocNoise = snoise(gx * 0.19 * granScale, gy * 0.19 * granScale, seed + 193);
      const granSpeck = snoise(gx * 0.44 * granScale, gy * 0.44 * granScale, seed + 229);
      const valleyFocus = sstep(
        0.32,
        0.76,
        valley * (canvasTextureEnabled ? 0.72 : 0.50) +
          flocNoise * (canvasTextureEnabled ? 0.18 : 0.34) +
          granSpeck * (canvasTextureEnabled ? 0.10 : 0.16)
      );

      const baseDensity = hasDirtyRibbon
        ? clamp(0.84 + pigmentN * 0.16, 0.72, 1)
        : clamp(
            (0.24 + pigmentN * 0.48 + localDry * 0.22) *
              (1 - dilutionN * (wetPaper ? 0.44 : 0.36)) *
              (0.84 + 0.16 * localP) *
              (1 - localSpeed * 0.14),
            0.10,
            0.95
          );

      // Perimeter meniscus drying ring (crisp on dry paper; billowing & feathered on wet paper)
      const rimLo = wetPaper ? 0.06 : 0.08;
      const rimHi = wetPaper ? 0.72 : 0.58;
      const rimBand =
        softEnv > rimLo && softEnv < rimHi
          ? sstep(rimLo, (rimLo + rimHi) * 0.42, softEnv) * sstep(rimHi, (rimLo + rimHi) * 0.42, softEnv)
          : 0;

      // Starburst radial cauliflower backrun blooms (like Phthalo Blue & Vandyke Brown in ref)
      let cauliRing = 0;
      let cauliBleach = 0;
      if (wetPaper || bloomN > 0.25) {
        const starRays =
          snoise(Math.atan2(puddleMeso - 0.5, puddleMacro - 0.5) * 4.5, puddleField * 12, seed + 307) * 0.6 +
          snoise(rx * 0.085, ry * 0.085, seed + 331) * 0.4;
        const ringCenter = 0.42 + (starRays - 0.5) * 0.15;
        const ringD = (puddleField - ringCenter) / (wetPaper ? 0.072 : 0.055);
        const cauliWeight = (wetPaper ? 0.85 : 0.24) * bloomN * (0.35 + 0.65 * waterAmt);
        cauliRing = ringD * ringD < 6 ? Math.exp(-(ringD * ringD)) * cauliWeight : 0;
        cauliBleach = puddleField < ringCenter ? sstep(ringCenter, ringCenter - 0.16, puddleField) * cauliWeight * 0.46 : 0;
      }

      const backrunStrength = clamp(
        (rimBand * (0.45 + 0.55 * edgeDarkN) * (wetPaper ? 0.82 : 1.05) + cauliRing * (0.60 + 0.40 * edgeDarkN)) *
          (0.28 + 0.72 * edgeN) *
          (1 - localDry * 0.52),
        0,
        1
      );

      // Cotton valley settling vs hill crest lift
      const valleyFactor =
        1 +
        (valleyFocus - 0.45) *
          granN *
          (canvasTextureEnabled ? 0.44 * texProf.washPoolGain : 0.26) *
          (wetPaper ? 1.15 : 0.92);

      // Dry-brush hill-crest skimming (on Dry Paper, high dry or fast sweeps catch hills and leave valleys paper-white)
      let dryBreakGate = 1;
      const dryBreakThresh = wetPaper ? 0.48 : 0.16;
      if (localDry > dryBreakThresh) {
        const dryNorm = (localDry - dryBreakThresh) / (1 - dryBreakThresh);
        const dryLo = clamp(dryNorm * 0.68 - 0.12, -0.05, 0.82);
        const dryHi = dryLo + clamp(0.24 - dryNorm * 0.08, 0.08, 0.24);
        const toothW = canvasTextureEnabled ? 0.78 : 0.54;
        const hillSig = effTooth * toothW + bristleStreak * (1 - toothW);
        dryBreakGate = sstep(dryLo, dryHi, hillSig);
      }

      const speedBreak =
        localSpeed > 0.56
          ? sstep(0.05, 0.36, rawA * 0.46 + effTooth * 0.54 - (localSpeed - 0.56) * 0.38)
          : 1;

      const pOp = opMask ? opMask[i] : 1;
      const accumOpMul = accumFade > 0.01 ? clamp(1 - accumFade * (0.70 - 0.20 * effTooth), 0.14, 1) : 1;
      const cloudMod = clamp(0.72 + puddleField * 0.48 - cauliBleach * 0.45, 0.22, 1.32);

      const cov = clamp(
        softEnv *
          (hasDirtyRibbon
            ? clamp(baseDensity * (0.85 + puddleField * 0.30), 0.75, 1)
            : baseDensity * cloudMod * valleyFactor + backrunStrength * (0.14 + pigmentN * 0.16)) *
          dryBreakGate *
          speedBreak *
          pOp *
          masterOp *
          accumOpMul,
        0,
        hasDirtyRibbon ? 1 : 0.96
      );
      if (cov <= 0.008) continue;

      if (x < minAx) minAx = x;
      if (x > maxAx) maxAx = x;
      if (y < minAy) minAy = y;
      if (y > maxAy) maxAy = y;

      let pR = sBaseR;
      let pG = sBaseG;
      let pB = sBaseB;
      if (hasDirtyRibbon && dirtyColors) {
        const swirl =
          (puddleMacro - 0.5) * (wetPaper ? 0.36 : 0.18) +
          (bristleStreak - 0.5) * 0.18 +
          (prog - 0.3) * 0.12;
        const tDirty = clamp(u * 0.5 + 0.5 + swirl, 0, 1);
        const mixd = sampleDirtyRibbon(dirtyColors, dirtySlotCount, tDirty);
        pR = mixd[0];
        pG = mixd[1];
        pB = mixd[2];
      } else if (needColorJit) {
        const wcN = snoise(u * 2.5, sArc * 0.012, seed + 257) - 0.5;
        const bN = (snoise(u * 5.2, sArc * 0.008, seed + 293) - 0.5) * 2;
        const hShift =
          (wc * 13 * wcN + bVar * 14 * bN + sVar * 9 * rDrift * (prog - 0.5)) * hueDamp;
        const sShift = cv * 0.10 * (bristleStreak - 0.5) + bVar * 0.12 * bN;
        const lShift =
          cv * 0.07 * (puddleField - 0.5) + bVar * 0.08 * bN - sVar * 0.04 * (prog - 0.4);
        hsl2rgbFast(
          fH + hShift,
          clamp(fS + sShift, 0, 1),
          clamp(fL + lShift, 0.03, 0.97)
        );
        pR = _hslR;
        pG = _hslG;
        pB = _hslB;
      }

      // Translucent water lift vs dark saturated backrun & granulated valley settling
      const diluteLift = hasDirtyRibbon
        ? 0
        : clamp(
            (dilutionN * 0.32 + (wetPaper ? 0.18 : 0.06) + cauliBleach * 0.36) *
              (1 - pigmentN * 0.42) *
              (1 - backrunStrength * 0.78),
            0,
            0.58
          );
      const rimDark =
        1 -
        backrunStrength * (0.18 + edgeDarkN * 0.16) -
        (valleyFocus - 0.45) * granN * (canvasTextureEnabled ? 0.15 : 0.09) +
        (puddleField - 0.5) * 0.06;
      pR = clamp(pR * rimDark + (246 - pR) * diluteLift, 0, 255);
      pG = clamp(pG * rimDark + (247 - pG) * diluteLift, 0, 255);
      pB = clamp(pB * rimDark + (244 - pB) * diluteLift, 0, 255);

      if (backrunStrength > 0.04) {
        const luma = pR * 0.299 + pG * 0.587 + pB * 0.114;
        const satBoost = 1 + backrunStrength * (0.14 + 0.18 * edgeDarkN);
        pR = clamp(luma + (pR - luma) * satBoost, 0, 255);
        pG = clamp(luma + (pG - luma) * satBoost, 0, 255);
        pB = clamp(luma + (pB - luma) * satBoost, 0, 255);
      }

      // Wet-in-wet Kubelka-Munk fluid bleed with existing paint (stronger on Wet Paper; disabled in Dirty mode)
      if (hasSrcPaint && srcRgba && !hasDirtyRibbon) {
        const lag = clamp(bandW * (wetPaper ? 0.32 : 0.18), 3, 24);
        const sx1 = clamp(Math.round(x - ux * lag), 0, W - 1);
        const sy1 = clamp(Math.round(y - uy * lag), 0, H - 1);
        const sIdx0 = i * 4;
        const sIdx1 = (sy1 * W + sx1) * 4;
        const a0 = srcRgba[sIdx0 + 3] / 255;
        const a1 = srcRgba[sIdx1 + 3] / 255;
        if (a0 > 0.04 || a1 > 0.04) {
          const wetBlendGain = wetPaper ? 0.38 + bloomN * 0.22 : 0.18;
          const pickW =
            clamp((wetBlendGain + waterAmt * 0.16) * (0.52 + dilutionN * 0.48), 0.06, wetPaper ? 0.58 : 0.32) *
            clamp(a0 * 0.55 + a1 * 0.45, 0, 1);
          if (pickW > 0.015) {
            const denom = Math.max(0.01, a0 * 0.55 + a1 * 0.45);
            const uR = (srcRgba[sIdx0] * a0 * 0.55 + srcRgba[sIdx1] * a1 * 0.45) / denom;
            const uG = (srcRgba[sIdx0 + 1] * a0 * 0.55 + srcRgba[sIdx1 + 1] * a1 * 0.45) / denom;
            const uB = (srcRgba[sIdx0 + 2] * a0 * 0.55 + srcRgba[sIdx1 + 2] * a1 * 0.45) / denom;

            if (hasDirtyRibbon) {
              const kmDirty = kmMixRgb(pR, pG, pB, uR, uG, uB, pickW);
              pR = clamp(kmDirty[0], 0, 255);
              pG = clamp(kmDirty[1], 0, 255);
              pB = clamp(kmDirty[2], 0, 255);
            } else {
              const ulr = SRGB_TO_LIN[clamp(Math.round(uR), 0, 255)];
              const ulg = SRGB_TO_LIN[clamp(Math.round(uG), 0, 255)];
              const ulb = SRGB_TO_LIN[clamp(Math.round(uB), 0, 255)];
              const ur0 = clamp(KM_M[0][0] * ulr + KM_M[0][1] * ulg + KM_M[0][2] * ulb, 0.008, 0.996);
              const ur1 = clamp(KM_M[1][0] * ulr + KM_M[1][1] * ulg + KM_M[1][2] * ulb, 0.008, 0.996);
              const ur2 = clamp(KM_M[2][0] * ulr + KM_M[2][1] * ulg + KM_M[2][2] * ulb, 0.008, 0.996);
              const ur3 = clamp(KM_M[3][0] * ulr + KM_M[3][1] * ulg + KM_M[3][2] * ulb, 0.008, 0.996);
              const ur4 = clamp(KM_M[4][0] * ulr + KM_M[4][1] * ulg + KM_M[4][2] * ulb, 0.008, 0.996);
              const ur5 = clamp(KM_M[5][0] * ulr + KM_M[5][1] * ulg + KM_M[5][2] * ulb, 0.008, 0.996);

              const wF = 1 - pickW;
              const m0 = fkm0 * wF + (((1 - ur0) * (1 - ur0)) / (2 * ur0)) * pickW;
              const m1 = fkm1 * wF + (((1 - ur1) * (1 - ur1)) / (2 * ur1)) * pickW;
              const m2 = fkm2 * wF + (((1 - ur2) * (1 - ur2)) / (2 * ur2)) * pickW;
              const m3 = fkm3 * wF + (((1 - ur3) * (1 - ur3)) / (2 * ur3)) * pickW;
              const m4 = fkm4 * wF + (((1 - ur4) * (1 - ur4)) / (2 * ur4)) * pickW;
              const m5 = fkm5 * wF + (((1 - ur5) * (1 - ur5)) / (2 * ur5)) * pickW;

              const s0 = 1 + m0 - Math.sqrt(m0 * m0 + 2 * m0);
              const s1 = 1 + m1 - Math.sqrt(m1 * m1 + 2 * m1);
              const s2 = 1 + m2 - Math.sqrt(m2 * m2 + 2 * m2);
              const s3 = 1 + m3 - Math.sqrt(m3 * m3 + 2 * m3);
              const s4 = 1 + m4 - Math.sqrt(m4 * m4 + 2 * m4);
              const s5 = 1 + m5 - Math.sqrt(m5 * m5 + 2 * m5);

              const linR = clamp(KM_MP[0][0] * s0 + KM_MP[0][1] * s1 + KM_MP[0][2] * s2 + KM_MP[0][3] * s3 + KM_MP[0][4] * s4 + KM_MP[0][5] * s5, 0, 1);
              const linG = clamp(KM_MP[1][0] * s0 + KM_MP[1][1] * s1 + KM_MP[1][2] * s2 + KM_MP[1][3] * s3 + KM_MP[1][4] * s4 + KM_MP[1][5] * s5, 0, 1);
              const linB = clamp(KM_MP[2][0] * s0 + KM_MP[2][1] * s1 + KM_MP[2][2] * s2 + KM_MP[2][3] * s3 + KM_MP[2][4] * s4 + KM_MP[2][5] * s5, 0, 1);

              const kmR = LIN_TO_SRGB[(linR * 1024 + 0.5) | 0];
              const kmG = LIN_TO_SRGB[(linG * 1024 + 0.5) | 0];
              const kmB = LIN_TO_SRGB[(linB * 1024 + 0.5) | 0];
              pR = clamp(kmR * rimDark + (246 - kmR * rimDark) * diluteLift * 0.58 + (pR - sBaseR) * 0.40, 0, 255);
              pG = clamp(kmG * rimDark + (247 - kmG * rimDark) * diluteLift * 0.58 + (pG - sBaseG) * 0.40, 0, 255);
              pB = clamp(kmB * rimDark + (244 - kmB * rimDark) * diluteLift * 0.58 + (pB - sBaseB) * 0.40, 0, 255);
            }
          }
        }
      }

      const granShade = 1 + (valley - 0.5) * (0.04 + granN * 0.14) * texProf.toothContrast;
      const o4 = i * 4;
      out[o4] = clamp(Math.round(pR * granShade), 0, 255);
      out[o4 + 1] = clamp(Math.round(pG * granShade), 0, 255);
      out[o4 + 2] = clamp(Math.round(pB * granShade), 0, 255);
      out[o4 + 3] = clamp(Math.round(cov * 255), 0, 255);

      if (heightBuf) {
        heightBuf[i] = (0.30 + puddleField * 0.42 + tooth * 0.16 * texProf.reliefScale + backrunStrength * 0.12) * softEnv * cov;
      }
    }
  }

  const lightInt = clamp(Number.isFinite(wetLightIntensity) ? wetLightIntensity : 1, 0, 2.5);
  if (heightBuf && !globalCanvasWet && lightInt > 0.004 && maxAx >= minAx && maxAy >= minAy) {
    const { lx, ly, lz, hx, hy, hz } = computeUnifiedWetLight(wetLightAngle);
    const relief = clamp((wetPaper ? 2.1 : 1.5) + bandW * 0.012, 1.5, 3.0);
    const shadeScale = 0.25 + 0.75 * lightInt;
    const specCap = clamp((wetPaper ? 0.50 : 0.34) * (lightInt <= 1 ? lightInt : 1 + (lightInt - 1) * 0.4), 0, 0.74);
    for (let y = minAy; y <= maxAy; y++) {
      const row = y * W;
      const yU = y > 0 ? (y - 1) * W : row;
      const yD = y < H - 1 ? (y + 1) * W : row;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        const o4 = i * 4;
        if (out[o4 + 3] <= 8) continue;
        const hC = heightBuf[i];
        const hL = x > 0 ? heightBuf[i - 1] : hC * 0.5;
        const hR = x < W - 1 ? heightBuf[i + 1] : hC * 0.5;
        const hU = heightBuf[yU + x];
        const hD = heightBuf[yD + x];
        const nx = (hL - hR) * relief;
        const ny = (hU - hD) * relief;
        const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const nDotL = (nx * lx + ny * ly + lz) * invLen;
        const nDotH = (nx * hx + ny * hy + hz) * invLen;
        const shade = clamp(1 + (-0.04 + 0.09 * nDotL) * shadeScale, 0.86, 1.09);
        let spec = 0;
        if (nDotH > (wetPaper ? 0.42 : 0.48)) {
          const p2 = nDotH * nDotH;
          const p8 = p2 * p2 * p2 * p2;
          spec = clamp(p8 * (wetPaper ? 0.26 : 0.16) * lightInt, 0, specCap);
        }
        const r0 = clamp(out[o4] * shade, 0, 255);
        const g0 = clamp(out[o4 + 1] * shade, 0, 255);
        const b0 = clamp(out[o4 + 2] * shade, 0, 255);
        out[o4] = clamp(Math.round(r0 + (248 - r0) * spec), 0, 255);
        out[o4 + 1] = clamp(Math.round(g0 + (250 - g0) * spec), 0, 255);
        out[o4 + 2] = clamp(Math.round(b0 + (248 - b0) * spec), 0, 255);
      }
    }
  }

  return out;
}

function buildLassoEdgeGradFromMask(
  mask: Uint8Array,
  W: number,
  H: number,
  phi: number
): Float32Array {
  const N = W * H;
  const grad = new Float32Array(N);
  const bX: number[] = [];
  const bY: number[] = [];
  const bIdx: number[] = [];

  const minXRow = new Int32Array(H).fill(W);
  const maxXRow = new Int32Array(H).fill(-1);
  const minYCol = new Int32Array(W).fill(H);
  const maxYCol = new Int32Array(W).fill(-1);

  let sumX = 0;
  let sumY = 0;
  let cnt = 0;

  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const idx = row + x;
      if (!mask[idx]) continue;
      sumX += x;
      sumY += y;
      cnt++;
      if (x < minXRow[y]) minXRow[y] = x;
      if (x > maxXRow[y]) maxXRow[y] = x;
      if (y < minYCol[x]) minYCol[x] = y;
      if (y > maxYCol[x]) maxYCol[x] = y;

      const isEdge =
        x === 0 ||
        x === W - 1 ||
        y === 0 ||
        y === H - 1 ||
        !mask[idx - 1] ||
        !mask[idx + 1] ||
        !mask[idx - W] ||
        !mask[idx + W];
      if (isEdge) {
        bX.push(x);
        bY.push(y);
        bIdx.push(idx);
      }
    }
  }

  if (cnt < 4 || bIdx.length < 4) return grad;

  const cx = sumX / cnt;
  const cy = sumY / cnt;
  const perpX = -Math.sin(phi);
  const perpY = Math.cos(phi);

  // Build unique extreme-point list for O((W+H) log (W+H)) convex hull
  const extPts: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < H; y++) {
    if (maxXRow[y] >= minXRow[y]) {
      extPts.push({ x: minXRow[y], y });
      if (maxXRow[y] !== minXRow[y]) extPts.push({ x: maxXRow[y], y });
    }
  }
  for (let x = 0; x < W; x++) {
    if (maxYCol[x] >= minYCol[x]) {
      extPts.push({ x, y: minYCol[x] });
      if (maxYCol[x] !== minYCol[x]) extPts.push({ x, y: maxYCol[x] });
    }
  }

  extPts.sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < extPts.length; i++) {
    const p = extPts[i];
    if (i === 0 || p.x !== extPts[i - 1].x || p.y !== extPts[i - 1].y) {
      pts.push(p);
    }
  }

  const cross = (
    o: { x: number; y: number },
    a: { x: number; y: number },
    b: { x: number; y: number }
  ) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  let bestA: { x: number; y: number } | null = null;
  let bestB: { x: number; y: number } | null = null;
  let bestScore = 0;

  if (pts.length >= 3) {
    const lower: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < pts.length; i++) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pts[i]) <= 0) {
        lower.pop();
      }
      lower.push(pts[i]);
    }
    const upper: Array<{ x: number; y: number }> = [];
    for (let i = pts.length - 1; i >= 0; i--) {
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pts[i]) <= 0) {
        upper.pop();
      }
      upper.push(pts[i]);
    }
    lower.pop();
    upper.pop();
    const hull = lower.concat(upper);
    const hn = hull.length;

    if (hn >= 3) {
      const hasBoundaryNear = (px: number, py: number): boolean => {
        const ix = Math.round(px);
        const iy = Math.round(py);
        const x0 = Math.max(0, ix - 2);
        const x1 = Math.min(W - 1, ix + 2);
        const y0 = Math.max(0, iy - 2);
        const y1 = Math.min(H - 1, iy + 2);
        let hasIn = false;
        let hasOut = ix < 1 || ix >= W - 1 || iy < 1 || iy >= H - 1;
        for (let yy = y0; yy <= y1; yy++) {
          const r = yy * W;
          for (let xx = x0; xx <= x1; xx++) {
            if (mask[r + xx]) hasIn = true;
            else hasOut = true;
            if (hasIn && hasOut) return true;
          }
        }
        return false;
      };

      // Check collinear merged hull spans for straight closing chords
      for (let i = 0; i < hn; i++) {
        const a = hull[i];
        let j = (i + 1) % hn;
        let endPt = hull[j];
        let dx0 = endPt.x - a.x;
        let dy0 = endPt.y - a.y;
        let len0 = Math.hypot(dx0, dy0);
        if (len0 < 2) continue;

        let spanCount = 1;
        while (spanCount < hn - 1) {
          const nextIdx = (j + 1) % hn;
          const cand = hull[nextIdx];
          const ndx = cand.x - a.x;
          const ndy = cand.y - a.y;
          const nlen = Math.hypot(ndx, ndy);
          if (nlen <= len0) break;
          const dot = (dx0 * ndx + dy0 * ndy) / (len0 * nlen);
          if (dot < 0.992) break;
          // Ensure intermediate hull vertex stays within 2.5px of merged chord
          const perpD = Math.abs((endPt.x - a.x) * ndy - (endPt.y - a.y) * ndx) / nlen;
          if (perpD > 2.5) break;
          j = nextIdx;
          endPt = cand;
          dx0 = ndx;
          dy0 = ndy;
          len0 = nlen;
          spanCount++;
        }

        if (len0 < 10) continue;
        const M = clamp(Math.floor(len0 / 4), 8, 28);
        let hits = 0;
        for (let m = 1; m <= M; m++) {
          const t = 0.06 + (0.88 * (m - 1)) / Math.max(1, M - 1);
          if (hasBoundaryNear(a.x + dx0 * t, a.y + dy0 * t)) {
            hits++;
          }
        }
        const hitFrac = hits / M;
        if (hitFrac >= 0.72) {
          const midX = (a.x + endPt.x) * 0.5;
          const midY = (a.y + endPt.y) * 0.5;
          const tieSide = (midX - cx) * perpX + (midY - cy) * perpY < 0 ? 1.02 : 1.0;
          const score = len0 * hitFrac * tieSide;
          if (score > bestScore) {
            bestScore = score;
            bestA = a;
            bestB = endPt;
          }
        }
      }
    }
  }

  const createdSeed = new Uint8Array(N);
  const closedSeed = new Uint8Array(N);
  let createdCnt = 0;
  let closedCnt = 0;

  if (bestA && bestB && bestScore >= 10) {
    const abX = bestB.x - bestA.x;
    const abY = bestB.y - bestA.y;
    const abLen2 = abX * abX + abY * abY;
    const invAbLen = 1 / Math.sqrt(abLen2);
    for (let k = 0; k < bIdx.length; k++) {
      const px = bX[k];
      const py = bY[k];
      const idx = bIdx[k];
      const vx = px - bestA.x;
      const vy = py - bestA.y;
      const tProj = (vx * abX + vy * abY) / abLen2;
      const perpD = Math.abs(vx * abY - vy * abX) * invAbLen;
      if (tProj >= 0.02 && tProj <= 0.98 && perpD <= 3.0) {
        closedSeed[idx] = 1;
        closedCnt++;
      } else {
        createdSeed[idx] = 1;
        createdCnt++;
      }
    }
  }

  // Fallback for smooth ellipses / hand-closed loops: split perimeter across phi
  if (createdCnt < 2 || closedCnt < 2) {
    createdSeed.fill(0);
    closedSeed.fill(0);
    for (let k = 0; k < bIdx.length; k++) {
      const idx = bIdx[k];
      const side = (bX[k] - cx) * perpX + (bY[k] - cy) * perpY;
      if (side >= 0) {
        createdSeed[idx] = 1;
      } else {
        closedSeed[idx] = 1;
      }
    }
  }

  const dCreated = chamfer(createdSeed, W, H, 1);
  const dClosed = chamfer(closedSeed, W, H, 1);
  for (let i = 0; i < N; i++) {
    grad[i] = dClosed[i] / (dCreated[i] + dClosed[i] + 0.35);
  }
  return grad;
}

// Propagate core interior pressure opacity & dry values outward so brush overhangs/blur/fade don't choke on perimeter AA
function extractCorePressureFields(
  mask: Uint8Array,
  sd: Float32Array,
  N: number,
  W: number,
  H: number,
  alphaMask: Float32Array | null,
  opMask: Float32Array | null,
  dryMask: Float32Array | null
): { maxInS: number; pressA: Float32Array | null; seedD: Float32Array | null } {
  let maxInS = 0;
  for (let i = 0; i < N; i++) {
    if (mask[i] && sd[i] > maxInS) maxInS = sd[i];
  }

  const srcA = opMask ?? alphaMask;
  const pressA = srcA ? new Float32Array(srcA) : null;
  const seedD = dryMask ? new Float32Array(dryMask) : null;

  if (pressA || seedD) {
    const coreThreshold = Math.min(1.5, maxInS * 0.45);
    const coreMask = new Uint8Array(N);
    let coreCount = 0;
    for (let i = 0; i < N; i++) {
      if (mask[i] && sd[i] >= coreThreshold) {
        coreMask[i] = 1;
        coreCount++;
      }
    }
    if (coreCount === 0) {
      coreMask.set(mask);
    }
    chamfer(coreMask, W, H, 1, pressA, seedD);
  }

  return { maxInS, pressA, seedD };
}

// Fast O(W*H) single-pass continuous organic stipple/grunge/grain gradient engine for Lasso, Marquee & Brush strokes
export function pureNoisePaint(p: PaintParams): Uint8Array {
  const {
    mask,
    alphaMask = null,
    edgeFadeAlpha = null,
    edgeFadeMix = null,
    noiseGradMask = null,
    opMask = null,
    dryMask = null,
    flowX = null,
    flowY = null,
    W,
    H,
    ox,
    oy,
    fg,
    dry = 0.5,
    cv = 0,
    wc = 0,
    blur = 0,
    edgeBlurNoise = 0,
    wobble = 0,
    opacity = 1,
    phi = 0,
    seed,
    bristleVar = 0.38,
    strokeVar = 0.25,
    pureNoisePreset = 'stipple',
    pureNoiseSize = 22,
    pureNoiseSpread = 48,
    pureNoiseDensity = 38,
    pureNoiseInward = false,
    noiseScale = 1,
    edgeJitter = 0,
    edgeJitterSpacing = 45,
    dirtyColors = null,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
  } = p;

  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const dryScaleN = clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300);
  const texProf = getCanvasTextureProfile(canvasTextureEnabled);
  const dirtySlotCount = dirtyColors && dirtyColors.length >= 6 ? Math.floor(dirtyColors.length / 3) : 0;
  const hasDirtyRibbon = dirtySlotCount >= 2;

  const N = W * H;
  const out = new Uint8Array(N * 4);
  const masterOp = clamp(opacity, 0, 1);
  if (masterOp <= 0.002) return out;

  const resScale = clamp(Number.isFinite(noiseScale) ? noiseScale : 1, 0.75, 3.0);
  const jitCtx = createBrushEdgeJitter(edgeJitter, edgeJitterSpacing, 36, resScale, seed);
  const sizeNorm = clamp(pureNoiseSize, 1, 100) / 100;
  const gPx = (0.85 + Math.pow(sizeNorm, 1.35) * 10.5) * resScale;
  const spreadNorm = clamp(pureNoiseSpread, 0, 100) / 100;
  const densN = clamp(pureNoiseDensity, 1, 100) / 100;
  const dryN = clamp(dry, 0, 1);
  const wetFuse = dryN < 0.38 ? sstep(0.38, 0.0, dryN) : 0;
  const drySplit = dryN > 0.32 ? sstep(0.32, 1.0, dryN) : 0;
  const bVar = clamp(bristleVar, 0, 1);
  const sVar = clamp(strokeVar, 0, 1);
  const wcN = clamp(wc, 0, 1);
  const cvN = clamp(cv, 0, 1);
  const wobAmp = wobble > 0 ? wobble * 0.9 * resScale : 0;
  const hasBlur = blur > 0.5;
  const blurSpan = blur * 0.75;
  const blurNoiseN = clamp(edgeBlurNoise, 0, 1);
  const blurSoft = hasBlur ? clamp(blur / 40, 0, 1) : 0;

  const sd = signedChamfer(mask, W, H, 0.5);

  const { maxInS, pressA, seedD } = extractCorePressureFields(
    mask,
    sd,
    N,
    W,
    H,
    alphaMask,
    opMask,
    dryMask
  );

  const isBrushStroke =
    !noiseGradMask && (alphaMask !== null || opMask !== null || (flowX !== null && flowY !== null));
  const innerSpan = Math.max(3, maxInS);
  const brushScatter =
    isBrushStroke && !pureNoiseInward && spreadNorm > 0.04
      ? Math.min(24 * resScale, innerSpan * 0.42 * spreadNorm + 3 * resScale)
      : 0;
  const gradField = isBrushStroke
    ? null
    : noiseGradMask ?? buildLassoEdgeGradFromMask(mask, W, H, phi);

  const maxOuterBound = brushScatter + jitCtx.outerPad + (hasBlur ? blurSpan + 2 : 0.75);

  const [rawH0, rawS0, rawL0] = rgb2hsl(fg[0], fg[1], fg[2]);
  const hueDamp = clamp(rawS0 * 3.5 + 0.22, 0.22, 1);
  const H0 = rawH0 + (hash(seed, 101, 211) - 0.5) * 2 * sVar * 22 * hueDamp;
  const S0 = clamp(rawS0 + (hash(seed, 107, 223) - 0.5) * sVar * 0.16, 0, 1);
  const L0 = clamp(rawL0 + (hash(seed, 113, 239) - 0.5) * sVar * 0.12, 0.02, 0.98);
  const hasColorVar = cvN > 0.005 || bVar > 0.005 || sVar > 0.005 || wcN > 0.005;
  const fgR = fg[0];
  const fgG = fg[1];
  const fgB = fg[2];

  const dirX = Math.cos(phi);
  const dirY = Math.sin(phi);
  const perpX = -dirY;
  const perpY = dirX;
  const hasFlow = flowX !== null && flowY !== null;

  const isStipple = pureNoisePreset === 'stipple';
  const isCharcoal = pureNoisePreset === 'charcoal';
  const isSpray = pureNoisePreset === 'spray';
  const isDiagonal = pureNoisePreset === 'diagonal';
  const isSpatter = pureNoisePreset === 'spatter';

  // Subtle density scaling & Wet/Dry pigment flow modulation
  const densCurve = Math.pow(densN, 0.80);
  const baseDensScale = (isSpray ? 0.88 : 0.94) * densCurve;
  const dryCoverageMod = 1.14 - dryN * 0.44;
  const baseCoreProb = clamp(baseDensScale * dryCoverageMod, 0.025, 0.98);
  const spreadReach = (isBrushStroke ? 0.18 : 0.10) + spreadNorm * (isBrushStroke ? 0.84 : 0.92);
  const invSpreadReach = 1 / spreadReach;

  // Continuous domain-warped frequencies (non-commensurate + 33deg rotation avoids any grid lattice)
  const invWarp = 1 / Math.max(3.2, gPx * 2.75);
  const warpAmp = gPx * 2.15;
  const invCluster = 1 / Math.max(14 * resScale, gPx * 7.2);

  const invStip1 = 1 / Math.max(0.95, gPx * 0.66);
  const invStip2 = 1 / Math.max(0.68, gPx * 0.33);

  const invChar1 = 1 / Math.max(1.35, gPx * 1.22);
  const invChar2 = 1 / Math.max(0.82, gPx * 0.46);

  const invSpray = 1 / Math.max(0.70, (0.65 + sizeNorm * 1.95) * resScale);

  const invDiagU = 1 / Math.max(2.5, gPx * 4.4);
  const invDiagV = 1 / Math.max(1.0, gPx * 0.76);

  const invSpatClump = 1 / Math.max(4.8, gPx * 4.1);
  const invSpat1 = 1 / Math.max(1.15, gPx * 1.02);
  const invSpat2 = invSpat1 * 2.12;

  const baseDrySkipLo = drySplit > 0 ? clamp(drySplit * 0.42 - 0.10, -0.1, 0.55) : -1;
  const baseStipEdge = clamp(0.052 + wetFuse * 0.055 - drySplit * 0.018, 0.025, 0.12);
  const baseCharEdgeLo = clamp(0.072 + wetFuse * 0.058 - drySplit * 0.022, 0.03, 0.14);

  const radialLut = new Float32Array(257);
  const falloffExp = isSpray ? 2.15 : 1.78;
  for (let k = 0; k <= 256; k++) {
    const t = k * (1 / 256);
    radialLut[k] = (Math.pow(t, falloffExp) * (0.65 + 0.35 * t)) / (1 + (1 - t) * 0.45);
  }
  const needWarpCoords = !isDiagonal || hasColorVar;
  const needRotCoords = isStipple || isCharcoal || isSpatter;
  const needFilament = bVar > 0.02 || (hasColorVar && (bVar > 0.005 || cvN > 0.005 || wcN > 0.005));
  const needClusterN = hasColorVar && (sVar > 0.005 || cvN > 0.005);
  const needClusterWC = hasColorVar && wcN > 0.005;
  const invInnerBrushSpan = 1 / Math.max(2, innerSpan * 0.85);
  const invOuterBrushSpan = 1 / (innerSpan * 0.78 + brushScatter);

  for (let y = 0; y < H; y++) {
    const row = y * W;
    const gy = oy + y;
    const ym = y > 1 ? y - 2 : 0;
    const yp = y < H - 2 ? y + 2 : H - 1;

    for (let x = 0; x < W; x++) {
      const i = row + x;
      const sRaw = sd[i];
      const fAlpha = edgeFadeAlpha ? edgeFadeAlpha[i] : 0;
      const fMix = edgeFadeMix ? edgeFadeMix[i] : 0;
      if (sRaw < -maxOuterBound && !(fMix > 0.002 && fAlpha > 0.004)) continue;

      const gx = ox + x;
      let sEdge = sRaw + brushScatter;
      let jitHole = 1;
      if (jitCtx.active) {
        const xm = x > 1 ? x - 2 : 0;
        const xp = x < W - 2 ? x + 2 : W - 1;
        const nx = sd[row + xp] - sd[row + xm];
        const ny = sd[yp * W + x] - sd[ym * W + x];
        const jux = hasFlow ? flowX![i] : dirX;
        const juy = hasFlow ? flowY![i] : dirY;
        const dd = nx * jux + ny * juy;
        const endAlign = Math.sqrt((dd * dd) / (nx * nx + ny * ny + 1e-6));
        const toothVal = samplePaperTooth(gx, gy, texScale, canvasTextureEnabled);
        computeBrushEdgeJitter(jitCtx, gx, gy, sRaw, jux, juy, endAlign, toothVal);
        sEdge += _jitShift;
        jitHole = _jitHole;
      }
      if (hasBlur && blurNoiseN > 0.005) {
        const bShift =
          (vnoise(gx * 0.09, gy * 0.09, seed + 701) - 0.5) * blurSpan * 0.46 * blurNoiseN +
          (hash(gx, gy, seed + 709) - 0.5) * Math.min(blurSpan * 0.35, 16) * blurNoiseN;
        sEdge += bShift;
      }

      let cov = hasBlur ? sstep(-blurSpan, blurSpan, sEdge) : clamp(sEdge + 0.65, 0, 1);
      if (jitHole < 0.999) cov *= jitHole;
      if (hasBlur && blurNoiseN > 0.005 && cov > 0.005 && cov < 0.995) {
        const grain =
          (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
          (vnoise(gx * 0.24, gy * 0.24, seed + 727) - 0.5) * 0.52;
        cov = clamp(cov + grain * blurNoiseN * 3.6 * cov * (1 - cov), 0, 1);
      }
      if (fMix > 0.001) {
        cov = clamp(cov * (1 - fMix) + fAlpha * fMix, 0, 1);
      }
      if (cov <= 0.004) continue;

      let frac: number;
      if (isBrushStroke) {
        if (pureNoiseInward) {
          frac = clamp(1 - clamp(sRaw * invInnerBrushSpan, 0, 1), 0, 1);
        } else {
          frac = clamp((sRaw + brushScatter) * invOuterBrushSpan, 0, 1);
        }
      } else {
        frac = gradField ? gradField[i] : 0.5;
        if (pureNoiseInward) {
          frac = 1 - frac;
        }
      }

      if (wobAmp > 0) {
        const wobScale = clamp(wobAmp / 12, 0, 0.24) * (1 - Math.abs(frac * 2 - 1) * 0.65);
        if (wobScale > 0.001) {
          frac = clamp(frac + (vnoise(gx * 0.036, gy * 0.036, seed + 17) - 0.5) * wobScale, 0, 1);
        }
      }

      const edgeT = clamp((frac - (1 - spreadReach)) * invSpreadReach, 0, 1);
      if (edgeT <= 0.004) continue;

      const lDry = seedD ? clamp(seedD[i], 0, 1) : dryN;
      const lWetFuse = seedD ? (lDry < 0.38 ? sstep(0.38, 0.0, lDry) : 0) : wetFuse;
      const lDrySplit = seedD ? (lDry > 0.32 ? sstep(0.32, 1.0, lDry) : 0) : drySplit;
      const lCoreProb = seedD ? clamp(baseDensScale * (1.14 - lDry * 0.44), 0.025, 0.98) : baseCoreProb;

      // Smooth inverse-light-falloff curve via precomputed LUT
      const fIdx = edgeT * 256;
      const i0 = fIdx | 0;
      const baseRadial =
        i0 >= 256 ? radialLut[256] : radialLut[i0] + (radialLut[i0 + 1] - radialLut[i0]) * (fIdx - i0);
      const originHug =
        edgeT > 0.82 ? sstep(0.82, 0.99, edgeT) * (0.22 * densCurve * (1 - lDry * 0.55)) : 0;
      let rho = clamp(lCoreProb * baseRadial + originHug * (1 - lCoreProb * baseRadial), 0, 1);
      rho *= cov;

      if (pressA) {
        const opSrc = opMask ?? alphaMask;
        const pW = sRaw >= 1.5 && opSrc ? opSrc[i] : pressA[i];
        rho *= pW;
      }
      if (rho <= 0.004) continue;

      const rawTooth = sampleDryTooth(gx, gy, texScale, canvasTextureEnabled, dryScaleN);
      const tooth = clamp(0.5 + (rawTooth - 0.5) * texProf.dryCatchGain, 0, 1);
      const wx = needWarpCoords
        ? gx + (vnoise(gx * invWarp, gy * invWarp, seed + 41) - 0.5) * warpAmp
        : gx;
      const wy = needWarpCoords
        ? gy + (vnoise(gx * invWarp + 19.7, gy * invWarp - 13.3, seed + 79) - 0.5) * warpAmp
        : gy;
      const rx = needRotCoords ? wx * 0.83867 - wy * 0.54464 : 0;
      const ry = needRotCoords ? wx * 0.54464 + wy * 0.83867 : 0;

      let lx = dirX;
      let ly = dirY;
      if (hasFlow) {
        const fx = flowX![i];
        const fy = flowY![i];
        if (fx * fx + fy * fy > 0.01) {
          lx = fx;
          ly = fy;
        }
      }
      const u = gx * lx + gy * ly;
      const v = -gx * ly + gy * lx;
      // Directional bristle micro-filament modulation reacts to Bristle slider
      const rawFilament = needFilament ? vnoise(u * 0.032, v * 0.26, seed + 953) - 0.5 : 0;
      const bristleFilament = bVar > 0.02 ? rawFilament * bVar * 0.22 : 0;

      const featherSoft = blurSoft * (1 - cov) * 0.14 + fMix * (1 - fAlpha) * 0.10;
      const stipEdge = clamp(
        (seedD ? clamp(0.052 + lWetFuse * 0.055 - lDrySplit * 0.018, 0.025, 0.12) : baseStipEdge) + featherSoft,
        0.025,
        0.28
      );
      const charEdgeLo = clamp(
        (seedD ? clamp(0.072 + lWetFuse * 0.058 - lDrySplit * 0.022, 0.03, 0.14) : baseCharEdgeLo) + featherSoft,
        0.03,
        0.30
      );

      let grainAlpha = 0;

      if (isStipple) {
        const n1 = vnoise(wx * invStip1, wy * invStip1, seed + 101);
        const n2 = vnoise(rx * invStip2, ry * invStip2, seed + 307);
        const micro = hash(gx, gy, seed + 509);
        const raw = n1 * 0.46 + n2 * 0.34 + tooth * (0.12 + lDry * 0.12) + micro * 0.06 + bristleFilament * 0.45;
        const field = clamp(0.5 + (raw - 0.5) * (3.05 + lDrySplit * 0.35), 0, 1);
        const thresh = 1 - rho;
        grainAlpha = sstep(thresh - stipEdge, thresh + stipEdge, field);
        if (rho < 0.42 && micro > 1 - rho * (0.08 + 0.14 * densN)) {
          const speck = 0.72 + 0.28 * tooth;
          if (speck > grainAlpha) grainAlpha = speck;
        }
      } else if (isCharcoal) {
        const n1 = vnoise(wx * invChar1, wy * invChar1, seed + 131);
        const n2 = vnoise(rx * invChar2, ry * invChar2, seed + 257);
        const micro = hash(gx, gy, seed + 389);
        const raw = n1 * 0.38 + n2 * 0.28 + tooth * (0.20 + lDry * 0.14) + micro * 0.08 + bristleFilament * 0.55;
        const field = clamp(0.5 + (raw - 0.5) * (2.8 + lDrySplit * 0.3), 0, 1);
        const thresh = 1 - rho;
        grainAlpha = sstep(thresh - charEdgeLo, thresh + charEdgeLo * 0.86, field);
      } else if (isSpray) {
        const n1 = vnoise(wx * invSpray, wy * invSpray, seed + 601);
        const mistH = hash(gx, gy, seed + 613);
        const raw = n1 * 0.36 + tooth * (0.12 + lDry * 0.10) + mistH * 0.48 + bristleFilament * 0.35;
        const field = clamp(0.5 + (raw - 0.5) * 2.45, 0, 1);
        const thresh = 1 - rho;
        grainAlpha = sstep(thresh - (0.06 + lWetFuse * 0.05 + featherSoft), thresh + 0.05 + featherSoft, field);
      } else if (isDiagonal) {
        const vWarp = v + (vnoise(u * 0.035, gx * 0.03, seed + 691) - 0.5) * gPx * 1.15;
        const s1 = vnoise(u * invDiagU, vWarp * invDiagV, seed + 701);
        const s2 = vnoise(u * invDiagU * 2.1, vWarp * invDiagV * 1.85, seed + 733);
        const raw = s1 * 0.50 + s2 * 0.26 + tooth * (0.14 + lDry * 0.12) + hash(gx, gy, seed + 751) * 0.06 + bristleFilament * 0.65;
        const field = clamp(0.5 + (raw - 0.5) * 2.95, 0, 1);
        const thresh = 1 - rho;
        grainAlpha = sstep(thresh - (0.08 + lWetFuse * 0.05 + featherSoft), thresh + 0.06 + featherSoft, field);
      } else if (isSpatter) {
        const clump = sstep(0.20, 0.80, vnoise(wx * invSpatClump, wy * invSpatClump, seed + 811));
        const rhoSpat = clamp(rho * (0.28 + 1.42 * clump), 0, 1);
        const n1 = vnoise(wx * invSpat1, wy * invSpat1, seed + 829);
        const n2 = vnoise(rx * invSpat2, ry * invSpat2, seed + 857);
        const raw = n1 * 0.52 + n2 * 0.26 + tooth * (0.12 + lDry * 0.10) + hash(gx, gy, seed + 881) * 0.08 + bristleFilament * 0.45;
        const field = clamp(0.5 + (raw - 0.5) * 3.1, 0, 1);
        const thresh = 1 - rhoSpat;
        grainAlpha = sstep(thresh - (0.055 + lWetFuse * 0.045 + featherSoft), thresh + 0.05 + featherSoft, field);
      }

      if (lDrySplit > 0 && grainAlpha > 0.01) {
        const dLo = seedD ? clamp(lDrySplit * 0.42 - 0.10, -0.1, 0.55) : baseDrySkipLo;
        const toothSkip = sstep(dLo, dLo + 0.34, tooth + baseRadial * 0.22);
        grainAlpha *= 1 - lDrySplit * 0.42 * (1 - toothSkip);
        const dryPow = 0.28 * lDrySplit;
        grainAlpha = grainAlpha * (1 - dryPow * (1 - grainAlpha) * (1.15 - 0.35 * grainAlpha));
      } else if (lWetFuse > 0 && grainAlpha > 0.01) {
        grainAlpha = grainAlpha + (1 - grainAlpha) * lWetFuse * 0.16 * rho;
      }

      const softEdgeMul = (hasBlur || fMix > 0.001 || jitCtx.active) ? clamp(0.45 + 0.55 * cov, 0, 1) : 1;
      const finalA = grainAlpha * softEdgeMul * masterOp;
      if (finalA <= 0.015) continue;

      const o4 = i * 4;
      if (hasDirtyRibbon && dirtyColors) {
        const clN = vnoise(wx * invCluster, wy * invCluster, seed + 907) - 0.5;
        const grH = hash(gx >> 1, gy >> 1, seed + 911) - 0.5;
        const tDirty = clamp(0.5 + clN * 0.92 + rawFilament * 0.42 + grH * 0.18, 0, 1);
        const mixd = sampleDirtyRibbon(dirtyColors, dirtySlotCount, tDirty);
        const shade = 1 + (rawTooth - 0.5) * (0.04 + 0.08 * lDry) * texProf.toothContrast;
        const cr = mixd[0] * shade;
        const cg = mixd[1] * shade;
        const cb = mixd[2] * shade;
        out[o4] = cr <= 0 ? 0 : cr >= 255 ? 255 : (cr + 0.5) | 0;
        out[o4 + 1] = cg <= 0 ? 0 : cg >= 255 ? 255 : (cg + 0.5) | 0;
        out[o4 + 2] = cb <= 0 ? 0 : cb >= 255 ? 255 : (cb + 0.5) | 0;
      } else if (hasColorVar) {
        const clusterN = needClusterN ? vnoise(wx * invCluster, wy * invCluster, seed + 907) - 0.5 : 0;
        const clusterWC = needClusterWC ? vnoise(wx * invCluster + 7.1, wy * invCluster - 5.3, seed + 913) * 2 - 1 : 0;
        const brFilament = rawFilament;
        const grainRandH = hash(gx >> 1, gy >> 1, seed + 911) - 0.5;
        const grainRandL = hash(gx >> 1, gy >> 1, seed + 929) - 0.5;
        const grainRandS = hash(gx, gy, seed + 941) - 0.5;

        const jH =
          (clusterN * (sVar * 34 + cvN * 18) +
            (brFilament * 0.55 + grainRandH * 0.45) * (bVar * 36 + cvN * 32)) *
          hueDamp;
        const jS =
          clusterN * (sVar * 0.18 + cvN * 0.10) +
          (brFilament * 0.45 + grainRandS * 0.55) * (bVar * 0.24 + cvN * 0.18);
        const jL =
          clusterN * (sVar * 0.22 + cvN * 0.12) +
          (brFilament * 0.45 + grainRandL * 0.55) * (bVar * 0.22 + cvN * 0.20) +
          (rawTooth - 0.5) * (0.04 + 0.08 * lDry) * texProf.toothContrast;

        const lumHere = clamp(L0 + jL, 0.02, 0.98);
        hsl2rgbFast(H0 + jH, clamp(S0 + jS, 0, 1), lumHere);
        let cr = _hslR;
        let cg = _hslG;
        let cb = _hslB;

        if (wcN > 0.005) {
          const brTemp = brFilament * 1.15 + grainRandH * 0.85;
          const tempMix = clamp(
            clusterWC * (0.45 + 0.65 * sVar) + brTemp * (0.35 + 0.75 * bVar),
            -1,
            1
          );
          const wcHue = tempMix >= 0 ? 32 : 212;
          hsl2rgbFast(wcHue, 0.24, lumHere);
          const leanAmt = wcN * Math.abs(tempMix) * (0.34 + 0.34 * bVar + 0.26 * sVar);
          cr += (_hslR - cr) * leanAmt;
          cg += (_hslG - cg) * leanAmt;
          cb += (_hslB - cb) * leanAmt;
        }

        out[o4] = cr <= 0 ? 0 : cr >= 255 ? 255 : (cr + 0.5) | 0;
        out[o4 + 1] = cg <= 0 ? 0 : cg >= 255 ? 255 : (cg + 0.5) | 0;
        out[o4 + 2] = cb <= 0 ? 0 : cb >= 255 ? 255 : (cb + 0.5) | 0;
      } else {
        const shade = lDry > 0.05 ? 1 + (rawTooth - 0.5) * 0.08 * lDry * texProf.toothContrast : 1;
        const r = fgR * shade;
        const g = fgG * shade;
        const b = fgB * shade;
        out[o4] = r <= 0 ? 0 : r >= 255 ? 255 : (r + 0.5) | 0;
        out[o4 + 1] = g <= 0 ? 0 : g >= 255 ? 255 : (g + 0.5) | 0;
        out[o4 + 2] = b <= 0 ? 0 : b >= 255 ? 255 : (b + 0.5) | 0;
      }
      const aByte = finalA * 255;
      out[o4 + 3] = aByte <= 0 ? 0 : aByte >= 255 ? 255 : (aByte + 0.5) | 0;
    }
  }

  return out;
}

// Fast O(W*H) directional charcoal/pen hatching following lasso/brush direction phi
export function hatchingCharcoalPaint(p: PaintParams): Uint8Array {
  const {
    mask,
    alphaMask = null,
    edgeFadeAlpha = null,
    edgeFadeMix = null,
    opMask = null,
    dryMask = null,
    W,
    H,
    ox,
    oy,
    fg,
    dry = 0.5,
    cv = 0,
    wc = 0,
    blur = 0,
    edgeBlurNoise = 0,
    wobble = 5,
    opacity = 1,
    phi = 0,
    seed,
    bristleVar = 0.38,
    strokeVar = 0.25,
    hatchDensity = 65,
    hatchWeight = 38,
    hatchExtend = 52,
    hatchCross = 0,
    hatchCurve = 0,
    hatchSpacing = 100,
    noiseScale = 1,
    edgeJitter = 0,
    edgeJitterSpacing = 45,
    dirtyColors = null,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
  } = p;

  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const dryScaleN = clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300);
  const texProf = getCanvasTextureProfile(canvasTextureEnabled);
  const dirtySlotCount = dirtyColors && dirtyColors.length >= 6 ? Math.floor(dirtyColors.length / 3) : 0;
  const hasDirtyRibbon = dirtySlotCount >= 2;

  const N = W * H;
  const out = new Uint8Array(N * 4);
  const masterOp = clamp(opacity, 0, 1);
  if (masterOp <= 0.002) return out;

  const resScale = clamp(Number.isFinite(noiseScale) ? noiseScale : 1, 0.75, 3.0);
  const jitCtx = createBrushEdgeJitter(edgeJitter, edgeJitterSpacing, 36, resScale, seed);
  const densN = clamp(hatchDensity, 10, 100) / 100;
  const weightN = clamp(hatchWeight, 10, 100) / 100;
  const extN = clamp(hatchExtend, 0, 100) / 100;
  const crossN = clamp(hatchCross, 0, 100) / 100;
  const spScale = clamp(hatchSpacing, 10, 200) / 100;
  const curveNorm = clamp(hatchCurve, -100, 100) / 100;
  const dryN = clamp(dry, 0, 1);
  const wetFuse = dryN < 0.36 ? sstep(0.36, 0.0, dryN) : 0;
  const drySplit = dryN > 0.28 ? sstep(0.28, 1.0, dryN) : 0;
  const bVar = clamp(bristleVar, 0, 1);
  const sVar = clamp(strokeVar, 0, 1);
  const wcN = clamp(wc, 0, 1);
  const cvN = clamp(cv, 0, 1);
  const hasBlur = blur > 0.5;
  const blurSpan = blur * 0.75;
  const blurNoiseN = clamp(edgeBlurNoise, 0, 1);
  const blurSoft = hasBlur ? clamp(blur / 40, 0, 1) : 0;

  const pitch = clamp((15.5 - densN * 12.0) * spScale * resScale, 2.0, 56);
  const baseHalfW = clamp((0.46 + weightN * 2.15) * (1 + wetFuse * 0.28 - drySplit * 0.08) * resScale, 0.5, 5.2);
  const extMax = clamp(extN * 76 * resScale, 0, 195);
  const wobAmp = Math.max(0.35, wobble * 0.36) * resScale;

  const sd = signedChamfer(mask, W, H, 0.5);

  const { pressA, seedD } = extractCorePressureFields(
    mask,
    sd,
    N,
    W,
    H,
    alphaMask,
    opMask,
    dryMask
  );

  const maxOuter = Math.max(extMax + 6, hasBlur ? blurSpan + 8 : 6) + jitCtx.outerPad;

  const [rawH0, rawS0, rawL0] = rgb2hsl(fg[0], fg[1], fg[2]);
  const hueDamp = clamp(rawS0 * 3.5 + 0.22, 0.22, 1);
  const H0 = rawH0 + (hash(seed, 101, 211) - 0.5) * 2 * sVar * 22 * hueDamp;
  const S0 = clamp(rawS0 + (hash(seed, 107, 223) - 0.5) * sVar * 0.16, 0, 1);
  const L0 = clamp(rawL0 + (hash(seed, 113, 239) - 0.5) * sVar * 0.12, 0.02, 0.98);
  const hasColorVar = cvN > 0.005 || bVar > 0.005 || sVar > 0.005 || wcN > 0.005;
  const fgR = fg[0];
  const fgG = fg[1];
  const fgB = fg[2];

  const dirX = Math.cos(phi);
  const dirY = Math.sin(phi);
  const perpX = -dirY;
  const perpY = dirX;

  let uMid = 0;
  let uHalf = 64;
  let bendAmt = 0;
  let cxAvg = ox + W * 0.5;
  let cyAvg = oy + H * 0.5;
  if (Math.abs(curveNorm) > 0.005) {
    let uMin = Infinity;
    let uMax = -Infinity;
    let vMin = Infinity;
    let vMax = -Infinity;
    let sx = 0;
    let sy = 0;
    let cnt = 0;
    for (let y = 0; y < H; y++) {
      const row = y * W;
      const gy = oy + y;
      for (let x = 0; x < W; x++) {
        if (!mask[row + x]) continue;
        const gx = ox + x;
        sx += gx;
        sy += gy;
        cnt++;
        const u = gx * dirX + gy * dirY;
        const v = gx * perpX + gy * perpY;
        if (u < uMin) uMin = u;
        if (u > uMax) uMax = u;
        if (v < vMin) vMin = v;
        if (v > vMax) vMax = v;
      }
    }
    if (cnt > 0) {
      cxAvg = sx / cnt;
      cyAvg = sy / cnt;
    }
    uMid = uMax >= uMin ? (uMin + uMax) * 0.5 : cxAvg * dirX + cyAvg * dirY;
    uHalf = Math.max(14 * resScale, uMax >= uMin ? (uMax - uMin) * 0.5 : Math.max(W, H) * 0.45);
    const vLen = Math.max(14 * resScale, vMax >= vMin ? vMax - vMin : Math.max(W, H) * 0.5);
    bendAmt = curveNorm * Math.min(vLen * 0.48, uHalf * 0.62);
  }

  const hasCross = crossN > 0.02;
  const phi2 = phi + 0.62; // classic ~35.5° secondary charcoal cross-hatch angle
  const dir2X = Math.cos(phi2);
  const dir2Y = Math.sin(phi2);
  const perp2X = -dir2Y;
  const perp2Y = dir2X;
  const crossPitch = pitch * 1.18;
  const crossHalfW = baseHalfW * 0.88;
  const crossExtMax = extMax * 0.52;
  const crossOuter = Math.max(crossExtMax + 4, hasBlur ? blurSpan + 4 : 4);
  const uMid2 = cxAvg * dir2X + cyAvg * dir2Y;
  const bendAmt2 = bendAmt * 0.55;

  const baseDryThrLo = dryN > 0.04 ? clamp(dryN * 0.62 - 0.14, -0.15, 0.72) : -1;
  const baseDryThrHi = baseDryThrLo + clamp(0.38 - 0.18 * dryN, 0.11, 0.38);

  const probeEndReach = (
    x: number,
    y: number,
    s: number,
    dX: number,
    dY: number,
    reachPos: number,
    reachNeg: number
  ): number => {
    let best = 0;
    if (reachPos > 1.5 && -s <= reachPos + 2) {
      const steps = reachPos > 22 ? 6 : 4;
      const invSteps = 1 / steps;
      for (let k = 1; k <= steps; k++) {
        const dProbe = k * invSteps * reachPos;
        const px = Math.round(x - dX * dProbe);
        const py = Math.round(y - dY * dProbe);
        if (px >= 0 && px < W && py >= 0 && py < H) {
          const ps = sd[py * W + px];
          if (ps >= -1.0) {
            const outDist = Math.max(0, dProbe - ps - 0.6);
            if (outDist < reachPos) {
              const t = 1 - outDist / reachPos;
              if (t > best) best = t;
            }
            break;
          }
        }
      }
    }
    if (reachNeg > 1.5 && -s <= reachNeg + 2) {
      const steps = reachNeg > 22 ? 6 : 4;
      const invSteps = 1 / steps;
      for (let k = 1; k <= steps; k++) {
        const dProbe = k * invSteps * reachNeg;
        const px = Math.round(x + dX * dProbe);
        const py = Math.round(y + dY * dProbe);
        if (px >= 0 && px < W && py >= 0 && py < H) {
          const ps = sd[py * W + px];
          if (ps >= -1.0) {
            const outDist = Math.max(0, dProbe - ps - 0.6);
            if (outDist < reachNeg) {
              const t = 1 - outDist / reachNeg;
              if (t > best) best = t;
            }
            break;
          }
        }
      }
    }
    return best;
  };

  let _hpAlpha = 0;
  let _hpTid = 0;
  let _hpU = 0;
  let _hpDvSigned = 0;
  let _hpReach = 0;

  const evalHatchPass = (
    x: number,
    y: number,
    gx: number,
    gy: number,
    s: number,
    dX: number,
    dY: number,
    pX: number,
    pY: number,
    passPitch: number,
    passHalfW: number,
    passExtMax: number,
    passSeed: number,
    tooth: number,
    passBendAmt: number,
    passUMid: number,
    passUHalf: number,
    applyEnv: boolean,
    shapeEnv: number,
    fMix: number,
    fAlpha: number,
    lDry: number,
    lWetFuse: number,
    lDrySplit: number,
    lDryThrLo: number,
    lDryThrHi: number
  ): void => {
    const u = gx * dX + gy * dY;
    const vRaw = gx * pX + gy * pY;
    let v = vRaw;
    let tanX = dX;
    let tanY = dY;
    if (passBendAmt !== 0) {
      const uNorm = clamp((u - passUMid) / passUHalf, -1.6, 1.6);
      v = vRaw - passBendAmt * (uNorm * uNorm - 0.33);
      const slope = (2 * passBendAmt * uNorm) / passUHalf;
      const invT = 1 / Math.sqrt(1 + slope * slope);
      tanX = (dX + slope * pX) * invT;
      tanY = (dY + slope * pY) * invT;
    }

    const invPassPitch = 1 / passPitch;
    const tid0 = Math.round(v * invPassPitch);
    const nearCenter = Math.abs(v * invPassPitch - tid0) < 0.24;

    const edgeBlurZone = applyEnv ? clamp(1 - shapeEnv, 0, 1) : 0;
    const blurWiden = blurSoft * edgeBlurZone * 1.8 * resScale;
    const edgeSoft =
      0.55 + lWetFuse * 0.65 - lDrySplit * 0.14 + (blurSoft * 2.4 + fMix * 1.1) * edgeBlurZone;

    let bestAlpha = 0;
    let bestTid = tid0;
    let bestDvSigned = 0;
    let bestReach = 0;
    const startOff = nearCenter ? 0 : -1;
    const endOff = nearCenter ? 0 : 1;
    const invLineDenom = 1 / (0.65 + lWetFuse * 0.75 + edgeSoft * 0.75);
    const recMax = Math.min(passExtMax * 0.20, 9 * resScale);
    const hasBristleSplit = bVar > 0.06 || lDrySplit > 0.2;

    for (let off = startOff; off <= endOff; off++) {
      const tid = tid0 + off;
      const trackShift = (hash(tid, 7, passSeed) - 0.5) * passPitch * 0.34;
      const phase = hash(tid, 13, passSeed) * 6.283185;
      const wave =
        wobAmp *
        ((vnoise(u * 0.016, tid * 3.17, passSeed + 19) - 0.5) * 1.45 +
          Math.sin(u * 0.008 + phase) * 0.35);
      const dvSigned = v - (tid * passPitch + trackShift + wave);
      const dv = dvSigned < 0 ? -dvSigned : dvSigned;

      const thickJit =
        0.74 +
        0.50 * hash(tid, 29, passSeed) +
        0.22 * (vnoise(u * 0.04, tid * 5.1, passSeed + 41) - 0.5);
      let localHalfW = Math.max(0.42, passHalfW * thickJit);
      if (dv > localHalfW + 1.35 + lWetFuse * 0.7 + blurWiden + edgeSoft) continue;

      const hPos = hash(tid, 53, passSeed);
      const hNeg = hash(tid, 71, passSeed);
      const extPos = hPos * hPos * passExtMax;
      const extNeg = hNeg * hNeg * passExtMax;
      const inRecede = hash(tid, 89, passSeed) * recMax;

      let endFactor = 1;
      let reachF = 0;
      if (s < inRecede) {
        if (s >= 0) {
          const recMask = sstep(-0.6, Math.max(0.6, inRecede), s);
          const keepBase = 0.55 + 0.45 * hash(tid, 93, passSeed);
          endFactor = keepBase + (1 - keepBase) * recMask;
          if (applyEnv) endFactor *= 0.35 + 0.65 * shapeEnv;
        } else {
          reachF = probeEndReach(x, y, s, tanX, tanY, extPos, extNeg);
          endFactor = applyEnv
            ? Math.max(reachF * (1 - blurSoft * 0.5) * (1 - fMix * (1 - fAlpha)), shapeEnv)
            : reachF;
        }
      } else if (applyEnv && shapeEnv < 0.995) {
        endFactor = 0.35 + 0.65 * shapeEnv;
      }
      if (endFactor <= 0.015) continue;

      const sqrtEnd = endFactor >= 0.999 ? 1 : Math.sqrt(endFactor);
      localHalfW = localHalfW * (0.20 + 0.80 * sqrtEnd) + blurWiden;
      let lineCov =
        clamp((localHalfW + edgeSoft - dv) * invLineDenom, 0, 1) *
        clamp(endFactor * 1.2, 0, 1);
      if (hasBlur && blurNoiseN > 0.005 && edgeBlurZone > 0.02 && lineCov > 0.01) {
        const bGrain =
          (hash(gx, gy, passSeed + 719) - 0.5) * 0.65 +
          (vnoise(gx * 0.22, gy * 0.22, passSeed + 727) - 0.5) * 0.55;
        lineCov = clamp(lineCov + bGrain * blurNoiseN * edgeBlurZone * 1.6 * lineCov, 0, 1);
      }
      if (lineCov <= 0.015) continue;

      let dryCov = 1;
      if (lDry > 0.04) {
        const strokeNoise = vnoise(u * 0.08, tid * 2.3, passSeed + 121);
        dryCov = sstep(
          lDryThrLo,
          lDryThrHi,
          tooth * (0.62 + 0.16 * lDrySplit) + strokeNoise * (0.38 - 0.16 * lDrySplit)
        );
        if (dryCov <= 0.015) continue;
      }

      // Subtle bristle-hair track texture along stroke width when Bristle or Dry is high
      const bristleSplit = hasBristleSplit
        ? 1 -
          (0.08 * bVar + 0.14 * lDrySplit) *
            (1 - vnoise(u * 0.035, dvSigned * 1.35 + tid * 3.7, passSeed + 233))
        : 1;

      const penLift = sstep(
        0.10,
        0.25,
        vnoise(u * 0.015, tid * 6.7, passSeed + 157) + 0.22 * (1 - lDry)
      );
      const trackWeight = (0.72 + 0.28 * hash(tid, 97, passSeed)) * (1 + lWetFuse * 0.12);
      const candAlpha = clamp(lineCov * dryCov * penLift * trackWeight * bristleSplit, 0, 1);
      if (candAlpha > bestAlpha) {
        bestAlpha = candAlpha;
        bestTid = tid;
        bestDvSigned = dvSigned;
        bestReach = reachF;
      }
    }

    _hpAlpha = bestAlpha;
    _hpTid = bestTid;
    _hpU = u;
    _hpDvSigned = bestDvSigned;
    _hpReach = bestReach;
  };

  for (let y = 0; y < H; y++) {
    const row = y * W;
    const gy = oy + y;
    const ym = y > 1 ? y - 2 : 0;
    const yp = y < H - 2 ? y + 2 : H - 1;

    for (let x = 0; x < W; x++) {
      const i = row + x;
      const s = sd[i];
      const fAlpha = edgeFadeAlpha ? edgeFadeAlpha[i] : 0;
      const fMix = edgeFadeMix ? edgeFadeMix[i] : 0;
      if (s < -maxOuter && !(fMix > 0.002 && fAlpha > 0.004)) continue;

      const gx = ox + x;
      const rawTooth = sampleDryTooth(gx, gy, texScale, canvasTextureEnabled, dryScaleN);
      const tooth = clamp(0.5 + (rawTooth - 0.5) * texProf.dryCatchGain, 0, 1);
      let sJit = s;
      let jitHole = 1;
      if (jitCtx.active) {
        const xm = x > 1 ? x - 2 : 0;
        const xp = x < W - 2 ? x + 2 : W - 1;
        const nx = sd[row + xp] - sd[row + xm];
        const ny = sd[yp * W + x] - sd[ym * W + x];
        const dd = nx * dirX + ny * dirY;
        const endAlign = Math.sqrt((dd * dd) / (nx * nx + ny * ny + 1e-6));
        computeBrushEdgeJitter(jitCtx, gx, gy, s, dirX, dirY, endAlign, tooth);
        sJit = s + _jitShift;
        jitHole = _jitHole;
      }

      const hasFade = fMix > 0.001;
      const applyEnv = hasBlur || hasFade;
      let blurCov = sJit >= 0 ? 1 : 0;
      if (hasBlur) {
        if (sJit >= blurSpan * 1.35 + 4) {
          blurCov = 1;
        } else {
          let sBlur = sJit;
          if (blurNoiseN > 0.005) {
            const bShift =
              (vnoise(gx * 0.09, gy * 0.09, seed + 701) - 0.5) * blurSpan * 0.46 * blurNoiseN +
              (hash(gx, gy, seed + 709) - 0.5) * Math.min(blurSpan * 0.35, 16) * blurNoiseN;
            sBlur += bShift;
          }
          blurCov = sstep(-blurSpan, blurSpan, sBlur);
          if (blurNoiseN > 0.005 && blurCov > 0.005 && blurCov < 0.995) {
            const grain =
              (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
              (vnoise(gx * 0.24, gy * 0.24, seed + 727) - 0.5) * 0.52;
            blurCov = clamp(blurCov + grain * blurNoiseN * 3.6 * blurCov * (1 - blurCov), 0, 1);
          }
        }
      }
      let shapeEnv = hasBlur ? blurCov : (sJit >= 0 ? 1 : 0);
      if (hasFade) {
        shapeEnv = clamp(shapeEnv * (1 - fMix) + fAlpha * fMix, 0, 1);
      }
      if (applyEnv && shapeEnv <= 0.004 && extMax <= 1.5) continue;

      const lDry = seedD ? clamp(seedD[i], 0, 1) : dryN;
      const lWetFuse = seedD ? (lDry < 0.36 ? sstep(0.36, 0.0, lDry) : 0) : wetFuse;
      const lDrySplit = seedD ? (lDry > 0.28 ? sstep(0.28, 1.0, lDry) : 0) : drySplit;
      const lDryThrLo = seedD ? (lDry > 0.04 ? clamp(lDry * 0.62 - 0.14, -0.15, 0.72) : -1) : baseDryThrLo;
      const lDryThrHi = seedD ? lDryThrLo + clamp(0.38 - 0.18 * lDry, 0.11, 0.38) : baseDryThrHi;

      evalHatchPass(
        x,
        y,
        gx,
        gy,
        sJit,
        dirX,
        dirY,
        perpX,
        perpY,
        pitch,
        baseHalfW,
        extMax,
        seed,
        tooth,
        bendAmt,
        uMid,
        uHalf,
        applyEnv,
        shapeEnv,
        fMix,
        fAlpha,
        lDry,
        lWetFuse,
        lDrySplit,
        lDryThrLo,
        lDryThrHi
      );
      const p1Alpha = _hpAlpha * jitHole;
      let aTotal = p1Alpha;
      let winTid = _hpTid;
      let winU = _hpU;
      let winDv = _hpDvSigned;
      let winSeed = seed;
      let maxReach = _hpReach;

      if (hasCross && (sJit >= -crossOuter || (fMix > 0.002 && fAlpha > 0.004))) {
        evalHatchPass(
          x,
          y,
          gx,
          gy,
          sJit,
          dir2X,
          dir2Y,
          perp2X,
          perp2Y,
          crossPitch,
          crossHalfW,
          crossExtMax,
          seed + 409,
          tooth,
          bendAmt2,
          uMid2,
          uHalf,
          applyEnv,
          shapeEnv,
          fMix,
          fAlpha,
          lDry,
          lWetFuse,
          lDrySplit,
          lDryThrLo,
          lDryThrHi
        );
        const crossExtFade =
          s >= 0
            ? 1
            : Math.max(clamp(1 + s / Math.max(4, crossExtMax), 0, 1), hasBlur ? blurCov : 0, hasFade ? fAlpha * fMix : 0);
        const a2 = _hpAlpha * crossN * crossExtFade;
        if (a2 > 0.01) {
          aTotal = aTotal + a2 * (1 - aTotal);
          if (a2 > p1Alpha) {
            winTid = _hpTid;
            winU = _hpU;
            winDv = _hpDvSigned;
            winSeed = seed + 409;
          }
          if (_hpReach > maxReach) maxReach = _hpReach;
        }
      }

      if (aTotal <= 0.015) continue;

      if (applyEnv) {
        const envAtten =
          s >= 0
            ? shapeEnv
            : Math.max(
                shapeEnv,
                maxReach > 0.01 ? (1 - blurSoft * 0.65) * (1 - fMix * (1 - fAlpha)) : 0
              );
        aTotal *= envAtten;
      }
      if (pressA) {
        const opSrc = opMask ?? alphaMask;
        const pW = s >= 1.5 && opSrc ? opSrc[i] : pressA[i];
        aTotal *= pW;
      }
      aTotal *= masterOp;
      if (aTotal <= 0.015) continue;

      const o4 = i * 4;
      if (hasDirtyRibbon && dirtyColors) {
        const brFilament = vnoise(winU * 0.025, winDv * 1.4 + winTid * 4.3, winSeed + 263) - 0.5;
        const brGrain = hash(Math.round(winDv * 1.5), winTid, winSeed + 277) - 0.5;
        const brComb = brFilament * 0.65 + brGrain * 0.35;
        const trackSlot = hash(winTid, 181, winSeed);
        const tDirty = clamp(trackSlot * 0.72 + brComb * 0.36 + 0.14, 0, 1);
        const mixd = sampleDirtyRibbon(dirtyColors, dirtySlotCount, tDirty);
        const shade = 1 + (rawTooth - 0.5) * (0.04 + 0.09 * lDry) * texProf.toothContrast;
        const cr = mixd[0] * shade;
        const cg = mixd[1] * shade;
        const cb = mixd[2] * shade;
        out[o4] = cr <= 0 ? 0 : cr >= 255 ? 255 : (cr + 0.5) | 0;
        out[o4 + 1] = cg <= 0 ? 0 : cg >= 255 ? 255 : (cg + 0.5) | 0;
        out[o4 + 2] = cb <= 0 ? 0 : cb >= 255 ? 255 : (cb + 0.5) | 0;
      } else if (hasColorVar) {
        // Per-Stroke track color variation (reacts to Stroke slider & Colour Variation)
        const strokeRandH = hash(winTid, 181, winSeed) - 0.5;
        const strokeRandL = hash(winTid, 191, winSeed) - 0.5;
        const strokeRandS = hash(winTid, 199, winSeed) - 0.5;
        const strokeTemp = hash(winTid, 211, winSeed) * 2 - 1;

        // Intra-stroke Per-Bristle filament shimmer (reacts to Bristle slider)
        const brFilament = vnoise(winU * 0.025, winDv * 1.4 + winTid * 4.3, winSeed + 263) - 0.5;
        const brGrain = hash(Math.round(winDv * 1.5), winTid, winSeed + 277) - 0.5;
        const brComb = brFilament * 0.65 + brGrain * 0.35;

        const jH =
          (strokeRandH * (sVar * 32 + cvN * 26) + brComb * (bVar * 34 + cvN * 18)) * hueDamp;
        const jS =
          strokeRandS * (sVar * 0.22 + cvN * 0.14) + brComb * (bVar * 0.24 + cvN * 0.12);
        const jL =
          strokeRandL * (sVar * 0.24 + cvN * 0.18) +
          brComb * (bVar * 0.20 + cvN * 0.12) +
          (rawTooth - 0.5) * (0.04 + 0.09 * lDry) * texProf.toothContrast;

        const lumHere = clamp(L0 + jL, 0.02, 0.98);
        hsl2rgbFast(H0 + jH, clamp(S0 + jS, 0, 1), lumHere);
        let cr = _hslR;
        let cg = _hslG;
        let cb = _hslB;

        if (wcN > 0.005) {
          const tempMix = clamp(
            strokeTemp * (0.4 + 0.7 * sVar) + brComb * 1.45 * (0.25 + 0.8 * bVar),
            -1,
            1
          );
          const wcHue = tempMix >= 0 ? 32 : 212;
          hsl2rgbFast(wcHue, 0.24, lumHere);
          const leanAmt = wcN * Math.abs(tempMix) * (0.32 + 0.35 * bVar + 0.28 * sVar);
          cr += (_hslR - cr) * leanAmt;
          cg += (_hslG - cg) * leanAmt;
          cb += (_hslB - cb) * leanAmt;
        }

        out[o4] = cr <= 0 ? 0 : cr >= 255 ? 255 : (cr + 0.5) | 0;
        out[o4 + 1] = cg <= 0 ? 0 : cg >= 255 ? 255 : (cg + 0.5) | 0;
        out[o4 + 2] = cb <= 0 ? 0 : cb >= 255 ? 255 : (cb + 0.5) | 0;
      } else {
        const shade = lDry > 0.05 ? 1 + (rawTooth - 0.5) * 0.09 * lDry * texProf.toothContrast : 1;
        const r = fgR * shade;
        const g = fgG * shade;
        const b = fgB * shade;
        out[o4] = r <= 0 ? 0 : r >= 255 ? 255 : (r + 0.5) | 0;
        out[o4 + 1] = g <= 0 ? 0 : g >= 255 ? 255 : (g + 0.5) | 0;
        out[o4 + 2] = b <= 0 ? 0 : b >= 255 ? 255 : (b + 0.5) | 0;
      }
      const aByte = aTotal * 255;
      out[o4 + 3] = aByte <= 0 ? 0 : aByte >= 255 ? 255 : (aByte + 0.5) | 0;
    }
  }

  return out;
}

// Fast O(W*H) Canvas Noise Smudge Blend for Lasso, Marquee & Brush strokes
export function noiseSmudgePaint(p: SmudgeParams): SmudgeResult {
  const {
    srcRgba,
    mask,
    alphaMask = null,
    edgeFadeAlpha = null,
    edgeFadeMix = null,
    noiseGradMask = null,
    opMask = null,
    dryMask = null,
    flowX = null,
    flowY = null,
    W,
    H,
    ox,
    oy,
    bandW,
    bristleW,
    edge,
    dry,
    cv = 0,
    blur = 0,
    edgeBlurNoise = 0,
    wobble = 0,
    opacity = 1,
    phi = 0,
    seed,
    oilWet = false,
    wetLightAngle = 0,
    wetLightIntensity = 1,
    bristleVar = 0.38,
    mixerSpread = 58,
    mixerSize = 32,
    mixerBalance = 50,
    mixerInvert = false,
    noiseScale = 1,
    edgeJitter = 0,
    edgeJitterSpacing = 45,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
  } = p;

  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const dryScaleN = clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300);
  const texProf = getCanvasTextureProfile(canvasTextureEnabled);

  const N = W * H;
  const seedA = alphaMask ? new Float32Array(alphaMask) : null;
  const seedD = dryMask ? new Float32Array(dryMask) : null;
  const seedFx = flowX ? new Float32Array(flowX) : null;
  const seedFy = flowY ? new Float32Array(flowY) : null;
  const sd = chamfer(mask, W, H, 0);
  {
    const dOut = chamfer(mask, W, H, 1, seedA, seedD, seedFx, seedFy);
    for (let i = 0; i < N; i++) {
      sd[i] -= dOut[i];
    }
  }

  const dryN = clamp(dry, 0, 1);
  const edgeN = clamp(edge, 0, 1);
  const masterOp = clamp(opacity, 0.05, 1);
  const resScale = clamp(Number.isFinite(noiseScale) ? noiseScale : 1, 0.75, 3.0);
  const jitCtx = createBrushEdgeJitter(edgeJitter, edgeJitterSpacing, bandW, resScale, seed);

  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  const bWidth = Math.max(1.2, bristleW * 0.48);

  const feather = Math.max(3.5, blur * 0.85 + bandW * 0.10);
  const blurNoiseN = blur > 0.5 ? clamp(edgeBlurNoise, 0, 1) : 0;
  const wobAmp = wobble > 0 ? wobble * 1.1 * resScale : 0;
  const bristleFringe = Math.max(2, bandW * (0.08 + 0.16 * edgeN));

  const covBuf = new Float32Array(N);
  let minAx = W - 1;
  let minAy = H - 1;
  let maxAx = 0;
  let maxAy = 0;

  for (let y = 0; y < H; y++) {
    const gy = oy + y;
    const row = y * W;
    const ym = y > 1 ? y - 2 : 0;
    const yp = y < H - 2 ? y + 2 : H - 1;
    for (let x = 0; x < W; x++) {
      const gx = ox + x;
      const i = row + x;
      const sBase = sd[i];
      let dVal = sBase;
      const fAlpha = edgeFadeAlpha ? edgeFadeAlpha[i] : 0;
      const fMix = edgeFadeMix ? edgeFadeMix[i] : 0;
      if (dVal < -feather - wobAmp - bristleFringe - jitCtx.outerPad - 4 && !(fMix > 0.001 && fAlpha > 0.004)) continue;

      const rx = gx * 0.8 - gy * 0.6;
      const ry = gx * 0.6 + gy * 0.8;

      if (wobAmp > 0) {
        const wn =
          (snoise(rx * 0.042, ry * 0.042, seed + 501) - 0.5) * 1.35 +
          (snoise(gx * 0.13, gy * 0.13, seed + 509) - 0.5) * 0.65;
        dVal += wn * wobAmp;
      }

      const fx = seedFx ? seedFx[i] : 0;
      const fy = seedFy ? seedFy[i] : 0;
      const hasFlow = seedFx !== null && seedFy !== null && fx * fx + fy * fy > 0.04;
      const ux = hasFlow ? fx : cosP;
      const uy = hasFlow ? fy : sinP;
      const sCoord = gx * ux + gy * uy;
      const tCoord = -gx * uy + gy * ux;
      const bTooth = snoise(tCoord / (bWidth * 1.25), sCoord * 0.022, seed + 521);
      const bBreak = snoise(rx * 0.085, ry * 0.085, seed + 541);
      dVal += (bTooth * 0.65 + bBreak * 0.35 - 0.48) * bristleFringe;
      let jitHole = 1;
      if (jitCtx.active) {
        const xm = x > 1 ? x - 2 : 0;
        const xp = x < W - 2 ? x + 2 : W - 1;
        const nx = sd[row + xp] - sd[row + xm];
        const ny = sd[yp * W + x] - sd[ym * W + x];
        const dd = nx * ux + ny * uy;
        const endAlign = Math.sqrt((dd * dd) / (nx * nx + ny * ny + 1e-6));
        const toothVal = samplePaperTooth(gx, gy, texScale, canvasTextureEnabled);
        computeBrushEdgeJitter(jitCtx, gx, gy, sBase, ux, uy, endAlign, toothVal);
        dVal += _jitShift;
        jitHole = _jitHole;
      }
      if (blurNoiseN > 0.005) {
        dVal +=
          (vnoise(gx * 0.09, gy * 0.09, seed + 701) - 0.5) * feather * 0.42 * blurNoiseN +
          (hash(gx, gy, seed + 709) - 0.5) * Math.min(feather * 0.32, 14) * blurNoiseN;
      }

      const rawCov = dVal < -feather - 4 ? 0 : sstep(-feather, 3.0, dVal);
      const pAlpha = alphaMask
        ? mask[i]
          ? clamp(alphaMask[i], 0, 1)
          : clamp((seedA ? seedA[i] : 0) * 3.0, 0.25, 1)
        : 1;
      const pOp = opMask ? opMask[i] : 1;
      let cov = clamp(rawCov * pAlpha * pOp * jitHole * masterOp, 0, 1);
      if (blurNoiseN > 0.005 && cov > 0.005 && cov < 0.995) {
        const grain =
          (hash(gx, gy, seed + 719) - 0.5) * 0.68 +
          (vnoise(gx * 0.22, gy * 0.22, seed + 727) - 0.5) * 0.52;
        cov = clamp(cov + grain * blurNoiseN * 3.5 * cov * (1 - cov), 0, 1);
      }
      if (fMix > 0.001) {
        cov = clamp(cov * (1 - fMix) + fAlpha * masterOp * fMix, 0, 1);
      }
      if (cov > 0.004) {
        covBuf[i] = cov;
        if (x < minAx) minAx = x;
        if (x > maxAx) maxAx = x;
        if (y < minAy) minAy = y;
        if (y > maxAy) maxAy = y;
      }
    }
  }

  const out = new Uint8Array(srcRgba.length);
  out.set(srcRgba);
  if (minAx > maxAx || minAy > maxAy) {
    return { rgba: out, smudgeMask: covBuf };
  }

  const sizeNorm = clamp(mixerSize, 1, 100) / 100;
  const gPx = (1.05 + Math.pow(sizeNorm, 1.25) * 14.0) * resScale;
  const spreadNorm = clamp(mixerSpread, 0, 100) / 100;
  const carryNorm = clamp(mixerBalance, 0, 100) / 100;
  const baseReach = clamp(Math.max(bandW * 0.45, 22), 20, 72) * resScale;
  const spreadPx = (3.5 + Math.pow(spreadNorm, 1.15) * baseReach) * (0.34 + Math.pow(1 - dryN, 1.05) * 0.96);

  const invWarp = 1 / Math.max(3.6, gPx * 3.1);
  const warpAmp = gPx * 2.4;
  const invBig = 1 / Math.max(2.2, gPx * 1.95);
  const invMed = 1 / Math.max(1.25, gPx * 0.88);
  const invFine = 1 / Math.max(0.78, gPx * 0.42);
  const invCell = 1 / Math.max(1.6, gPx);
  const invCluster = 1 / Math.max(14 * resScale, gPx * 6.5);

  const bVar = clamp(bristleVar, 0, 1);
  const cvN = clamp(cv, 0, 1);
  const hasLocalVar = cvN > 0.005 || bVar > 0.005;
  const inv255 = 1 / 255;
  const pullSign = mixerInvert ? 1 : -1;
  const maxPullPx = carryNorm * spreadPx * 0.78;
  const wm1 = W - 1;
  const hm1 = H - 1;

  for (let y = minAy; y <= maxAy; y++) {
    const row = y * W;
    const gy = oy + y;
    const yU = y > 0 ? y - 1 : y;
    const yD = y < hm1 ? y + 1 : y;

    for (let x = minAx; x <= maxAx; x++) {
      const i = row + x;
      const cov = covBuf[i];
      if (cov <= 0.004) continue;

      const gx = ox + x;
      const lDry = seedD ? clamp(seedD[i], 0, 1) : dryN;
      const wetMix = 1 - lDry;
      const rawTooth = sampleDryTooth(gx, gy, texScale, canvasTextureEnabled, dryScaleN);
      const tooth = clamp(0.5 + (rawTooth - 0.5) * texProf.dryCatchGain, 0, 1);

      // Resolve stroke / lasso direction vector (ux, uy)
      const fx = seedFx ? seedFx[i] : 0;
      const fy = seedFy ? seedFy[i] : 0;
      let ux = cosP;
      let uy = sinP;
      if (seedFx !== null && seedFy !== null && fx * fx + fy * fy > 0.04) {
        ux = fx;
        uy = fy;
      } else if (noiseGradMask) {
        const xL = x > 0 ? x - 1 : x;
        const xR = x < wm1 ? x + 1 : x;
        const gxD = noiseGradMask[row + xR] - noiseGradMask[row + xL];
        const gyD = noiseGradMask[yD * W + x] - noiseGradMask[yU * W + x];
        const gLen2 = gxD * gxD + gyD * gyD;
        if (gLen2 > 1e-6) {
          const invGLen = 1 / Math.sqrt(gLen2);
          ux = gxD * invGLen;
          uy = gyD * invGLen;
        }
      }

      // Multi-scale domain-warped organic noise field
      const wx = gx + (vnoise(gx * invWarp, gy * invWarp, seed + 41) - 0.5) * warpAmp;
      const wy = gy + (vnoise(gx * invWarp + 17.3, gy * invWarp - 11.7, seed + 79) - 0.5) * warpAmp;
      const rx = wx * 0.83867 - wy * 0.54464;
      const ry = wx * 0.54464 + wy * 0.83867;

      const nBig = vnoise(wx * invBig, wy * invBig, seed + 109);
      const nMed = vnoise(rx * invMed, ry * invMed, seed + 257);
      const nFine = vnoise(gx * invFine, gy * invFine, seed + 419);
      const micro = hash(gx, gy, seed + 593);
      const cellHash = hash((wx * invCell) | 0, (wy * invCell) | 0, seed + 641);

      const organicNoise = nBig * 0.44 + nMed * 0.32 + nFine * 0.14 + tooth * 0.06 + micro * 0.04;
      const centeredMag = clamp(Math.abs(organicNoise - 0.5) * 2.15, 0, 1);

      const lSpreadPx = seedD
        ? (3.5 + Math.pow(spreadNorm, 1.15) * baseReach) * (0.28 + Math.pow(wetMix, 1.05) * 1.02)
        : spreadPx;
      const lMaxPullPx = carryNorm * lSpreadPx * 0.78;
      // Coherent cluster-level angle + jump distance across surrounding canvas pixels
      const ang = (nBig * 0.62 + nMed * 0.38) * Math.PI * 4.0 + cellHash * 1.45;
      const r1 = lSpreadPx * (0.16 + 0.84 * Math.pow(centeredMag, 0.72));
      const pullShift = lMaxPullPx * (0.55 + 0.45 * nBig);
      const sx1 = clamp(Math.round(x + Math.cos(ang) * r1 + ux * pullSign * pullShift), 0, wm1);
      const sy1 = clamp(Math.round(y + Math.sin(ang) * r1 + uy * pullSign * pullShift), 0, hm1);

      // Opposing neighborhood tap (~golden angle) to smoothly blend multiple nearby canvas colors
      const ang2 = ang + 2.39996;
      const r2 = lSpreadPx * (0.12 + 0.54 * nMed);
      const sx2 = clamp(Math.round(x + Math.cos(ang2) * r2 + ux * pullSign * pullShift * 0.45), 0, wm1);
      const sy2 = clamp(Math.round(y + Math.sin(ang2) * r2 + uy * pullSign * pullShift * 0.45), 0, hm1);

      const o4 = i * 4;
      const s4_1 = (sy1 * W + sx1) * 4;
      const s4_2 = (sy2 * W + sx2) * 4;

      const a0 = srcRgba[o4 + 3] * inv255;
      const a1 = srcRgba[s4_1 + 3] * inv255;
      const a2 = srcRgba[s4_2 + 3] * inv255;
      if (a0 <= 0.002 && a1 <= 0.002 && a2 <= 0.002) continue;

      let w1 = sstep(0.24 - wetMix * 0.12, 0.76 + wetMix * 0.12, organicNoise * 0.72 + nMed * 0.28);
      if (micro > 0.88 && nMed > 0.52) {
        w1 = Math.max(w1, 0.90);
      } else if (micro < 0.12 && nMed < 0.48) {
        w1 = Math.min(w1, 0.10);
      }

      const dryToothBreak =
        lDry > 0.24
          ? sstep(lDry * 0.54 - 0.20, lDry * 0.54 + 0.16, tooth * 0.66 + nMed * 0.34)
          : 1;
      const dryMixMod = clamp(
        (0.36 + 0.64 * Math.pow(wetMix, 0.80)) * (0.52 + 0.48 * dryToothBreak),
        0.24,
        1
      );
      const wetBlend = wetMix * 0.42;
      const k1 = w1 * (0.68 + 0.22 * (1 - wetBlend)) * dryMixMod;
      const k2 = (1 - w1) * (0.28 + 0.34 * wetBlend) * dryMixMod;
      const k0 = Math.max(0.04, 1 - k1 - k2);

      // Alpha-weighted blend so transparent empty pixels never leave dark halos
      const wa0 = k0 * a0;
      const wa1 = k1 * a1;
      const wa2 = k2 * a2;
      const sumWA = wa0 + wa1 + wa2;
      if (sumWA <= 0.002) continue;

      const mixA = clamp(k0 * a0 + k1 * a1 + k2 * a2, 0, 1);
      const invWA = 1 / sumWA;
      const r0 = srcRgba[o4];
      const g0 = srcRgba[o4 + 1];
      const b0 = srcRgba[o4 + 2];
      const r1c = srcRgba[s4_1];
      const g1c = srcRgba[s4_1 + 1];
      const b1c = srcRgba[s4_1 + 2];
      const r2c = srcRgba[s4_2];
      const g2c = srcRgba[s4_2 + 1];
      const b2c = srcRgba[s4_2 + 2];

      let mr = Math.sqrt((r0 * r0 * wa0 + r1c * r1c * wa1 + r2c * r2c * wa2) * invWA);
      let mg = Math.sqrt((g0 * g0 * wa0 + g1c * g1c * wa1 + g2c * g2c * wa2) * invWA);
      let mb = Math.sqrt((b0 * b0 * wa0 + b1c * b1c * wa1 + b2c * b2c * wa2) * invWA);

      if (hasLocalVar) {
        const diffC = Math.abs(r1c - r0) + Math.abs(g1c - g0) + Math.abs(b1c - b0);
        const modScale = clamp(diffC / 45 + 0.2, 0.2, 1);
        const u = gx * ux + gy * uy;
        const v = -gx * uy + gy * ux;
        const brFil = bVar > 0.005 ? vnoise(u * 0.032, v * 0.24, seed + 953) - 0.5 : 0;
        const clus = cvN > 0.005 ? vnoise(wx * invCluster, wy * invCluster, seed + 907) - 0.5 : 0;
        const shadeDelta =
          (brFil * bVar * 16 + clus * cvN * 14 + (tooth - 0.5) * (4 + 8 * lDry)) * modScale;
        mr += shadeDelta;
        mg += shadeDelta * 0.96;
        mb += shadeDelta * 0.92;
      }

      const finalR = mr <= 0 ? 0 : mr >= 255 ? 255 : (mr + 0.5) | 0;
      const finalG = mg <= 0 ? 0 : mg >= 255 ? 255 : (mg + 0.5) | 0;
      const finalB = mb <= 0 ? 0 : mb >= 255 ? 255 : (mb + 0.5) | 0;

      // Blend final noise smudge result over original pixel inside out[] proportionally to cov
      const outA = a0 + (mixA - a0) * cov;
      if (outA <= 0.002) {
        out[o4] = 0;
        out[o4 + 1] = 0;
        out[o4 + 2] = 0;
        out[o4 + 3] = 0;
      } else if (a0 <= 0.002) {
        out[o4] = finalR;
        out[o4 + 1] = finalG;
        out[o4 + 2] = finalB;
        const aByte = outA * 255;
        out[o4 + 3] = aByte <= 0 ? 0 : aByte >= 255 ? 255 : (aByte + 0.5) | 0;
      } else {
        const pre0R = r0 * a0;
        const pre0G = g0 * a0;
        const pre0B = b0 * a0;
        const pre1R = finalR * mixA;
        const pre1G = finalG * mixA;
        const pre1B = finalB * mixA;
        const invOutA = 1 / outA;
        out[o4] = clamp(Math.round((pre0R + (pre1R - pre0R) * cov) * invOutA), 0, 255);
        out[o4 + 1] = clamp(Math.round((pre0G + (pre1G - pre0G) * cov) * invOutA), 0, 255);
        out[o4 + 2] = clamp(Math.round((pre0B + (pre1B - pre0B) * cov) * invOutA), 0, 255);
        out[o4 + 3] = clamp(Math.round(outA * 255), 0, 255);
      }
    }
  }

  const lightInt = clamp(Number.isFinite(wetLightIntensity) ? wetLightIntensity : 1, 0, 2.5);
  if (oilWet && lightInt > 0.004) {
    const sHeight = new Float32Array(N);
    const hairScale = 1 / Math.max(1.4, bWidth * 0.85);
    for (let y = minAy; y <= maxAy; y++) {
      const gy = oy + y;
      const row = y * W;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        const cov = covBuf[i];
        const a = out[i * 4 + 3];
        if (cov <= 0.02 || a <= 8) continue;
        const gx = ox + x;
        const sCoord = gx * cosP + gy * sinP;
        const tCoord = -gx * sinP + gy * cosP;
        const hairPrimary = snoise(tCoord * hairScale, sCoord * 0.016, seed + 613);
        const tooth = samplePaperTooth(gx, gy, texScale, canvasTextureEnabled);
        const bevel = sstep(-1.0, 2.5, sd[i]);
        sHeight[i] = (0.2 + hairPrimary * 0.45 + tooth * 0.25 * texProf.reliefScale) * bevel * cov * (a / 255);
      }
    }
    const { lx, ly, lz, hx, hy, hz } = computeUnifiedWetLight(wetLightAngle);
    const wetSheen = 0.28 + 0.72 * (1 - dryN);
    const relief = clamp(2.0 + bandW * 0.015, 2.0, 3.2);
    const shadeScale = (0.25 + 0.75 * lightInt) * (0.65 + 0.35 * (1 - dryN));
    const specCap = clamp((lightInt <= 1 ? 0.42 * lightInt : 0.42 + (lightInt - 1) * 0.22) * wetSheen, 0, 0.72);
    for (let y = minAy; y <= maxAy; y++) {
      const row = y * W;
      const yU = y > 0 ? (y - 1) * W : row;
      const yD = y < H - 1 ? (y + 1) * W : row;
      for (let x = minAx; x <= maxAx; x++) {
        const i = row + x;
        if (covBuf[i] <= 0.02 || out[i * 4 + 3] <= 8) continue;
        const hC = sHeight[i];
        const hL = x > 0 ? sHeight[i - 1] : hC * 0.5;
        const hR = x < W - 1 ? sHeight[i + 1] : hC * 0.5;
        const hU = sHeight[yU + x];
        const hD = sHeight[yD + x];
        const nx = (hL - hR) * relief;
        const ny = (hU - hD) * relief;
        const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
        const nDotL = (nx * lx + ny * ly + lz) * invLen;
        const nDotH = (nx * hx + ny * hy + hz) * invLen;
        const shade = clamp(1 + (-0.06 + 0.12 * nDotL) * shadeScale, 0.84, 1.10);
        let spec = 0;
        if (nDotH > 0.42) {
          const p2 = nDotH * nDotH;
          const p8 = p2 * p2 * p2 * p2;
          spec = clamp(p8 * 0.22 * lightInt, 0, specCap);
        }
        const o4 = i * 4;
        const r0 = clamp(out[o4] * shade, 0, 255);
        const g0 = clamp(out[o4 + 1] * shade, 0, 255);
        const b0 = clamp(out[o4 + 2] * shade, 0, 255);
        out[o4] = clamp(Math.round(r0 + (244 - r0) * spec), 0, 255);
        out[o4 + 1] = clamp(Math.round(g0 + (246 - g0) * spec), 0, 255);
        out[o4 + 2] = clamp(Math.round(b0 + (243 - b0) * spec), 0, 255);
      }
    }
  }

  return { rgba: out, smudgeMask: covBuf };
}

/**
 * Gouache Paint Pro System:
 * Authentic still-life designer's gouache engine featuring:
 *  - Matte velvet chalky finish (zero plastic oil specular shine)
 *  - 48-filament brush reservoir with live Kubelka-Munk underlayer reactivation & mixing
 *  - Water-to-cream flow curve (heavy dry cream -> melted ice cream -> translucent wash with pooling)
 *  - Coherent world-space 300gsm cold-press paper tooth catching & valley granulation
 *  - 6 still-life brush heads: flatBlock, filbertCream, roundDetail, wetReactivate, dryTooth, washUnderpaint
 *  - Exact 1:1 cursor diameter and Wacom pen pressure sizing
 */
export function gouacheProPaint(p: OilBrushParams): Uint8Array {
  const {
    mask,
    alphaMask = null,
    edgeFadeAlpha = null,
    opMask = null,
    srcRgba = null,
    W,
    H,
    ox = 0,
    oy = 0,
    fg,
    bandW,
    edge = 0.35,
    dry = 0.3,
    cv = 0.12,
    wc = 0.25,
    opacity = 1,
    phi = 0,
    seed = 1,
    accumulateReal = false,
    dirtyColors = null,
    dryScale = 100,
    canvasTextureScale = 100,
    canvasTextureEnabled = true,
    wetPaper = false,
    strokePoints,
    oilMixPressureSize = 80,
    oilMixPressureOpacity = 50,
    oilMixPressureDry = 65,
    oilMixPressureSizeCurve = 68,
    gouacheProStyle = 'flatBlock',
    gouacheProFlow = 0.5,
    gouacheProReactivate = 0.38,
    gouacheProChalk = 0.6,
    gouacheProTooth = 0.48,
    lassoArchSign = null,
    lassoSpeed = null,
    heavyStrokeAlpha = 0,
    bristleVar = 0.38,
    strokeVar = 0.25,
    strokeLen,
    flowX = null,
    flowY = null,
    acrossDist = null,
    alongProg = null,
  } = p;

  const N = W * H;
  const out = new Uint8Array(N * 4);
  if (W <= 0 || H <= 0) return out;

  const isFlat = gouacheProStyle === 'flatBlock';
  const isFilbert = gouacheProStyle === 'filbertCream';
  const isRound = gouacheProStyle === 'roundDetail';
  const isWetBlend = gouacheProStyle === 'wetReactivate';
  const isDryTooth = gouacheProStyle === 'dryTooth';
  const isWash = gouacheProStyle === 'washUnderpaint';
  const isHeavyStroke = gouacheProStyle === 'heavyStroke';

  const baseRadius = clamp(bandW * 0.5, 0.85, 240);
  const flowN = clamp(gouacheProFlow > 1 ? gouacheProFlow / 100 : gouacheProFlow, 0, 1);
  const effFlow = wetPaper ? clamp(flowN + 0.18, 0, 1) : flowN;
  const reactN = clamp(gouacheProReactivate > 1 ? gouacheProReactivate / 100 : gouacheProReactivate, 0, 1);
  const chalkN = clamp(gouacheProChalk > 1 ? gouacheProChalk / 100 : gouacheProChalk, 0, 1);
  const toothN = clamp(gouacheProTooth > 1 ? gouacheProTooth / 100 : gouacheProTooth, 0, 1);
  const dryN = clamp(dry, 0, 1);
  const edgeN = clamp(edge, 0, 1);
  const masterOp = clamp(opacity, 0.04, 1);
  const texEnabled = canvasTextureEnabled !== false;
  const tScale = clamp(((dryScale || 100) * (canvasTextureScale || 100)) / 10000, 0.25, 3.0);
  const toothFreq = 0.21 / tScale;

  // Match computeBrushPressureSample identically so cursor & stroke stay 1:1
  const pSizeN = clamp(oilMixPressureSize / 100, 0, 1);
  const pOpN = clamp(oilMixPressureOpacity / 100, 0, 1);
  const pDryN = clamp(oilMixPressureDry / 100, 0, 1);
  const curveAmt = clamp(oilMixPressureSizeCurve / 100, 0, 1);
  const sizeGamma = 1.0 + curveAmt * (isRound ? 1.65 : 1.45);
  const sizeMinScale = pSizeN <= 0.001 ? 1 : Math.max(0.016, Math.pow(1 - pSizeN, isRound ? 2.3 : 2.1));

  const calcRadius = (rawP: number, hasPenP: boolean) => {
    if (!hasPenP) return Math.max(0.85, baseRadius);
    const pNorm = clamp(rawP, 0.004, 1);
    const scale = sizeMinScale + (1 - sizeMinScale) * Math.pow(pNorm, sizeGamma);
    return Math.max(0.85, baseRadius * scale);
  };

  // Coherent world-space 300gsm cold-press paper tooth (cached per pixel, zero-tiling photographic texture)
  const invGouacheToothScale = texEnabled
    ? (100 / clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300)) *
      (100 / clamp(Number.isFinite(dryScale) ? dryScale : 100, 25, 300))
    : 1;
  const toothCache = texEnabled ? new Float32Array(N).fill(-1) : null;
  const samplePaperTooth = (x: number, y: number): number => {
    if (!toothCache) return 0.55;
    const idx = y * W + x;
    if (idx < 0 || idx >= N) {
      return sampleDryToothInv(ox + x, oy + y, invGouacheToothScale, true);
    }
    let v = toothCache[idx];
    if (v < 0) {
      v = sampleDryToothInv(ox + x, oy + y, invGouacheToothScale, true);
      toothCache[idx] = v;
    }
    return v;
  };
  void toothFreq;

  // Decode existing painted pixels underneath for live reactivation & Kubelka-Munk wet mixing
  const hasSrc = Boolean(srcRgba && srcRgba.length >= N * 4);
  const strokeR = new Float32Array(N);
  const strokeG = new Float32Array(N);
  const strokeB = new Float32Array(N);
  const strokeCov = new Float32Array(N);
  const strokeWater = new Float32Array(N);
  const strokeDryMask = new Float32Array(N);
  const underAlpha = new Float32Array(N);
  if (hasSrc && srcRgba) {
    for (let i = 0; i < N; i++) {
      underAlpha[i] = srcRgba[i * 4 + 3] / 255;
    }
  }

  // 48-filament gouache brush reservoir (carries loaded pigment + reactivated underlayer color)
  const NUM_FIL = 48;
  const filR = new Float32Array(NUM_FIL);
  const filG = new Float32Array(NUM_FIL);
  const filB = new Float32Array(NUM_FIL);
  const filLoad = new Float32Array(NUM_FIL);
  const absR = new Float32Array(NUM_FIL);
  const absG = new Float32Array(NUM_FIL);
  const absB = new Float32Array(NUM_FIL);
  const absW = new Float32Array(NUM_FIL);

  const hasDirty = Boolean(dirtyColors && dirtyColors.length >= 6);
  const warmAmt = clamp(wc, 0, 1);
  const varAmt = clamp(cv, 0, 1);
  const bVarRaw = clamp(bristleVar, 0, 1);
  const sVarRaw = clamp(strokeVar, 0, 1);

  // Per-brush color-dynamics responsiveness (harmonious matte gouache across all 6 brush heads)
  const styleBVarMul = isFlat
    ? 1.0
    : isFilbert
    ? 0.94
    : isDryTooth || isHeavyStroke
    ? 1.0
    : isRound
    ? 0.80
    : isWetBlend
    ? 0.68
    : 0.58; // washUnderpaint stays gently tonal & unified
  const styleSVarMul = isWetBlend
    ? 0.86
    : isWash
    ? 0.90
    : 1.0;

  const bVar = bVarRaw * styleBVarMul;
  const sVar = sVarRaw * styleSVarMul;

  // Per-stroke pigment batch shift (Hue, Saturation, Value + longitudinal along-stroke evolution)
  // Matches oilBrushPaint conventions while keeping neutrals safe via hueDamp!
  const [rawH, rawS, rawL] = rgb2hsl(fg[0], fg[1], fg[2]);
  const strokeRng = createRng((seed ^ 0x9e3779b9) >>> 0);
  strokeRng();
  strokeRng();
  strokeRng();
  const rHue = (strokeRng() - 0.5) * 2;
  const rSat = (strokeRng() - 0.5) * 2;
  const rVal = (strokeRng() - 0.5) * 2;
  const rDriftH = (strokeRng() - 0.5) * 2;
  const rDriftS = (strokeRng() - 0.5) * 2;
  const hueDamp = clamp(rawS * 3.5 + 0.22, 0.22, 1);

  const sBaseH = ((rawH + rHue * sVar * 28 * hueDamp) % 360 + 360) % 360;
  const sBaseS = clamp(rawS + rSat * sVar * 0.22, 0, 1);
  const sBaseL = clamp(rawL + rVal * sVar * 0.14, 0.03, 0.97);
  const [sBaseR, sBaseG, sBaseB] = hsl2rgb(sBaseH, sBaseS, sBaseL);

  // Coherent clumped bristle-ribbon frequency (authentic painted streaks, never harsh RGB static!)
  const clumpFreq = isFlat
    ? 7.5
    : isDryTooth || isHeavyStroke
    ? 8.5
    : isFilbert
    ? 6.5
    : isRound
    ? 10.0
    : 5.5;
  const hasColorDyn = bVar > 0.005 || varAmt > 0.005 || warmAmt > 0.005;

  for (let i = 0; i < NUM_FIL; i++) {
    const u = i / (NUM_FIL - 1);
    if (hasDirty && dirtyColors) {
      const s = sampleDirtyRibbon(dirtyColors, u, 0);
      let r = s[0];
      let g = s[1];
      let b = s[2];
      // Preserve exact picked dirty ribbon hues while letting Bristle Color Jitter add gentle living depth
      if (bVar > 0.005 || varAmt > 0.005) {
        const bLum = (snoise(u * clumpFreq, seed * 0.017, seed + 383) - 0.5) * 2;
        const fLum = (snoise(i * 1.19 + 5.7, seed * 0.019, seed + 53) - 0.5) * 2;
        const gain = 1 + bLum * (0.09 * bVar + 0.05 * varAmt) + fLum * (0.035 * bVar);
        r = clamp(r * gain, 0, 255);
        g = clamp(g * gain, 0, 255);
        b = clamp(b * gain, 0, 255);
      }
      filR[i] = r;
      filG[i] = g;
      filB[i] = b;
    } else if (!hasColorDyn) {
      // Exact pure stroke color (silky flat-matte when all variation sliders are 0%)
      filR[i] = sBaseR;
      filG[i] = sBaseG;
      filB[i] = sBaseB;
    } else {
      const wcNoise = (snoise(u * (clumpFreq * 0.65) + 1.9, seed * 0.013, seed + 173) - 0.5) * 2;
      const vNoise = (snoise(u * clumpFreq * 0.9, seed * 0.015, seed + 131) - 0.5) * 2;
      const bristleH = (snoise(u * clumpFreq, seed * 0.017, seed + 311) - 0.5) * 2;
      const bristleS = (snoise(u * (clumpFreq * 1.25) + 4.3, seed * 0.021, seed + 347) - 0.5) * 2;
      const bristleL = (snoise(u * (clumpFreq * 1.5) - 2.9, seed * 0.025, seed + 383) - 0.5) * 2;
      const fineH = (snoise(i * 1.73, seed * 0.013, seed + 19) - 0.5) * 2;
      const fineL = (snoise(i * 1.19 + 5.7, seed * 0.019, seed + 53) - 0.5) * 2;

      const hShift =
        warmAmt * 18 * wcNoise +
        varAmt * 12 * vNoise +
        bVar * (32 * bristleH + 8 * fineH) * hueDamp;
      const sShift =
        varAmt * 0.14 * bristleS +
        bVar * 0.26 * bristleS;
      const lShift =
        varAmt * 0.08 * bristleL +
        bVar * (0.17 * bristleL + 0.055 * fineL);

      const [fr, fg2, fb] = hsl2rgb(
        ((sBaseH + hShift) % 360 + 360) % 360,
        clamp(sBaseS + sShift, 0, 1),
        clamp(sBaseL + lShift, 0.03, 0.97)
      );
      filR[i] = fr;
      filG[i] = fg2;
      filB[i] = fb;
    }
    // Wet Blend carries less fresh paint so it primarily reactivates & feathers existing gouache!
    filLoad[i] = isWetBlend ? 0.32 : isDryTooth ? 0.96 : 1.0;
  }

  // Reusable per-dab filament buffer for exact non-compounding Stroke Color drift along the stroke
  const dabFilR = new Float32Array(NUM_FIL);
  const dabFilG = new Float32Array(NUM_FIL);
  const dabFilB = new Float32Array(NUM_FIL);

  // Deterministic flat split-bristle comb tables for Dry Brush (locked to ferrule across stroke
  // so overlapping dabs preserve razor-crisp parallel white paper slits instead of smearing shut!)
  const dryHash = (n: number, salt: number): number => {
    const h = Math.sin((n * 127.1 + salt * 311.7 + seed * 74.7) * 1.0) * 43758.5453123;
    return h - Math.floor(h);
  };
  const dryClumpCount = clamp(Math.round(baseRadius * 0.72), 4, 28);
  const dryFineCount = clamp(Math.round(dryClumpCount * 2.1), 8, 56);
  const dryClumpPos = new Float32Array(dryClumpCount);
  const dryClumpWidth = new Float32Array(dryClumpCount);
  const dryClumpLong = new Float32Array(dryClumpCount);
  const dryClumpDense = new Float32Array(dryClumpCount);
  const dryClumpSplay = new Float32Array(dryClumpCount);
  const dryClumpTip = new Float32Array(dryClumpCount);

  if (isDryTooth || isHeavyStroke) {
    const slotW = 2.0 / dryClumpCount;
    for (let k = 0; k < dryClumpCount; k++) {
      const basePos = -1.0 + (k + 0.5) * slotW;
      const jitter = (dryHash(k, 11) - 0.5) * slotW * 0.62;
      const uPos = clamp(basePos + jitter, -0.99, 0.99);
      const edgeT = Math.abs(uPos);
      dryClumpPos[k] = uPos;
      // Organic clumping: mix of bold wide flat ribbons & thin razor-fine needles with stark white gaps!
      const clumpRoll = dryHash(k, 23);
      const wBase = clumpRoll > 0.72
        ? 0.82 + dryHash(k, 29) * 0.44   // bold grouped bristle finger
        : clumpRoll > 0.30
        ? 0.44 + dryHash(k, 31) * 0.36   // medium ribbon
        : 0.22 + dryHash(k, 33) * 0.20;  // thin needle hair
      dryClumpWidth[k] = slotW * wBase * (1.0 - edgeT * 0.16);
      // Wide varied dropout lengths -> feathered irregular comb/rake tip (hairs drop out organically over length!)
      const isStrayEdge = edgeT > 0.72 && dryHash(k, 37) > 0.52;
      const coreBonus = (1.0 - sstep(0.40, 0.96, edgeT)) * 0.22;
      dryClumpLong[k] = isStrayEdge
        ? 0.58 + dryHash(k, 43) * 0.42
        : clamp(0.16 + coreBonus + Math.pow(dryHash(k, 53), 1.35) * 0.82, 0.14, 1.08);
      // Crisp opaque matte density (dark anchor tracks + occasional lighter wispy hair)
      dryClumpDense[k] = dryHash(k, 67) > 0.18 ? 0.95 + dryHash(k, 71) * 0.05 : 0.76 + dryHash(k, 73) * 0.20;
      // Natural outward splay along left/right flanks so edges fan organically
      dryClumpSplay[k] = Math.sign(uPos) * Math.pow(edgeT, 1.35) * (0.04 + dryHash(k, 79) * 0.11);
      // Strong per-clump tip offset so even short strokes end in a ragged bristle silhouette
      dryClumpTip[k] = (dryHash(k, 91) - 0.5) * 0.88;
    }
  }

  const dryFinePos = new Float32Array(dryFineCount);
  const dryFineWidth = new Float32Array(dryFineCount);
  const dryFineLong = new Float32Array(dryFineCount);
  const dryFineDense = new Float32Array(dryFineCount);
  const dryFineSplay = new Float32Array(dryFineCount);

  if (isDryTooth || isHeavyStroke) {
    const fSlotW = 2.0 / dryFineCount;
    for (let k = 0; k < dryFineCount; k++) {
      const basePos = -1.0 + (k + 0.5) * fSlotW;
      const uPos = clamp(basePos + (dryHash(k, 131) - 0.5) * fSlotW * 0.68, -1.0, 1.0);
      const edgeT = Math.abs(uPos);
      dryFinePos[k] = uPos;
      dryFineWidth[k] = fSlotW * (0.28 + dryHash(k, 149) * 0.42);
      // Fine wisps live especially along outer flanks & bridging dry comb gaps
      const flankBoost = sstep(0.54, 0.98, edgeT) * 0.34;
      dryFineLong[k] = clamp(0.18 + flankBoost + dryHash(k, 163) * 0.86, 0.16, 1.24);
      dryFineDense[k] = 0.72 + dryHash(k, 179) * 0.28;
      dryFineSplay[k] = Math.sign(uPos) * Math.pow(edgeT, 1.25) * (0.04 + dryHash(k, 193) * 0.13);
    }
  }

  // Build ordered dab path (prefer exact chronological strokePoints; fall back to mask spine for Lasso/Rect/Ellipse)
  const hasRealStrokePts = Boolean(strokePoints && strokePoints.length > 0);
  type Gpt = { x: number; y: number; pressure: number; hasPressure: boolean };
  const pathPts: Gpt[] = [];

  if (strokePoints && strokePoints.length > 0) {
    for (let i = 0; i < strokePoints.length; i++) {
      const sp = strokePoints[i];
      if (!Number.isFinite(sp.x) || !Number.isFinite(sp.y)) continue;
      pathPts.push({
        x: sp.x,
        y: sp.y,
        pressure: clamp(typeof sp.pressure === 'number' && Number.isFinite(sp.pressure) ? sp.pressure : 1, 0.004, 1),
        hasPressure: Boolean(sp.hasPressure),
      });
    }
  } else if (!isHeavyStroke) {
    // Shape fill sweep (Lasso / Rect / Ellipse) — authentic multi-pass flat gouache block-in!
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);
    const nxPhi = -sinPhi;
    const nyPhi = cosPhi;
    let minA = Infinity, maxA = -Infinity, minC = Infinity, maxC = -Infinity;
    const hasAlong = Boolean(alongProg && alongProg.length === N);
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        if (mask[row + x] === 0) continue;
        const aProj = x * cosPhi + y * sinPhi;
        const cProj = x * nxPhi + y * nyPhi;
        if (aProj < minA) minA = aProj;
        if (aProj > maxA) maxA = aProj;
        if (cProj < minC) minC = cProj;
        if (cProj > maxC) maxC = cProj;
      }
    }
    if (Number.isFinite(minA)) {
      const cSpan = Math.max(1, maxC - minC);
      const aSpan = Math.max(1, maxA - minA);
      // Paint clean parallel flat gouache passes across the shape mask
      const laneStep = Math.max(4, baseRadius * (isFlat ? 1.05 : 1.1));
      const lanes = Math.max(1, Math.min(26, Math.ceil(cSpan / laneStep)));
      const samples = Math.max(2, Math.min(36, Math.ceil(aSpan / Math.max(4, baseRadius * 0.72))));
      const margin = Math.ceil(baseRadius * 1.15);
      for (let li = 0; li < lanes; li++) {
        const cPos = minC + ((li + 0.5) / lanes) * cSpan;
        const rev = li % 2 === 1;
        for (let si = 0; si <= samples; si++) {
          const t = rev ? 1 - si / samples : si / samples;
          const aPos = minA + t * aSpan;
          const px = aPos * cosPhi + cPos * nxPhi;
          const py = aPos * sinPhi + cPos * nyPhi;
          const ix = clamp(Math.round(px), 0, W - 1);
          const iy = clamp(Math.round(py), 0, H - 1);
          // Skip interior points strictly outside mask bounds by margin when not on endpoints
          if (si > 0 && si < samples && mask[iy * W + ix] === 0) {
            const xL = Math.max(0, ix - margin);
            const xR = Math.min(W - 1, ix + margin);
            const yU = Math.max(0, iy - margin);
            const yD = Math.min(H - 1, iy + margin);
            if (
              mask[iy * W + xL] === 0 &&
              mask[iy * W + xR] === 0 &&
              mask[yU * W + ix] === 0 &&
              mask[yD * W + ix] === 0
            ) {
              continue;
            }
          }
          pathPts.push({ x: px, y: py, pressure: 0.92, hasPressure: false });
        }
      }
    }
    void hasAlong;
    void acrossDist;
  }

  // ===== HEAVY STROKE — REAL ALPHA-CONFORMING LASSO / SHAPE RENDERER =====
  // Uses the user's real extracted alpha masks (heavyStrokeAlphas.ts):
  //  - Alpha 0: primary chalky impasto edge alpha (image_2db9e004.png)
  //  - Alphas 1..16: 16 dry/heavy brush stroke alphas (image_fecfd92b.png cols 0-3)
  //  - Alphas 17..20: 4 round dry-edge dab alphas (image_fecfd92b.png col 4)
  // Strictly conforms to the lasso's exact shape edges, signed drawing direction (phi),
  // and drawing speed (slow = rich velvety loaded body, fast = streaky dry whip & flecks).
  if (isHeavyStroke && !hasRealStrokePts) {
    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);
    const nxPhi = -sinPhi;
    const nyPhi = cosPhi;

    let minA = Infinity, maxA = -Infinity, minC = Infinity, maxC = -Infinity;
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) {
        if (mask[row + x] === 0) continue;
        const aProj = x * cosPhi + y * sinPhi;
        const cProj = x * nxPhi + y * nyPhi;
        if (aProj < minA) minA = aProj;
        if (aProj > maxA) maxA = aProj;
        if (cProj < minC) minC = cProj;
        if (cProj > maxC) maxC = cProj;
      }
    }

    if (Number.isFinite(minA)) {
      const aSpan = Math.max(8, maxA - minA);
      const cSpan = Math.max(8, maxC - minC);
      const BINS = 64;
      const uMinC = new Float32Array(BINS).fill(Infinity);
      const uMaxC = new Float32Array(BINS).fill(-Infinity);
      const cMinA = new Float32Array(BINS).fill(Infinity);
      const cMaxA = new Float32Array(BINS).fill(-Infinity);

      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = 0; x < W; x++) {
          if (mask[row + x] === 0) continue;
          const aProj = x * cosPhi + y * sinPhi;
          const cProj = x * nxPhi + y * nyPhi;
          const ai = clamp(Math.floor(((aProj - minA) / aSpan) * (BINS - 1)), 0, BINS - 1);
          const ci = clamp(Math.floor(((cProj - minC) / cSpan) * (BINS - 1)), 0, BINS - 1);
          if (cProj < uMinC[ai]) uMinC[ai] = cProj;
          if (cProj > uMaxC[ai]) uMaxC[ai] = cProj;
          if (aProj < cMinA[ci]) cMinA[ci] = aProj;
          if (aProj > cMaxA[ci]) cMaxA[ci] = aProj;
        }
      }

      const fillAndSmooth = (lo: Float32Array, hi: Float32Array, fallbackLo: number, fallbackHi: number) => {
        let lastValid = -1;
        for (let i = 0; i < BINS; i++) {
          if (Number.isFinite(lo[i]) && hi[i] >= lo[i]) {
            lastValid = i;
          } else if (lastValid >= 0) {
            lo[i] = lo[lastValid];
            hi[i] = hi[lastValid];
          }
        }
        let nextValid = -1;
        for (let i = BINS - 1; i >= 0; i--) {
          if (Number.isFinite(lo[i]) && hi[i] >= lo[i]) {
            nextValid = i;
          } else if (nextValid >= 0) {
            lo[i] = lo[nextValid];
            hi[i] = hi[nextValid];
          } else {
            lo[i] = fallbackLo;
            hi[i] = fallbackHi;
          }
        }
        const tLo = new Float32Array(BINS);
        const tHi = new Float32Array(BINS);
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 0; i < BINS; i++) {
            const im = i > 0 ? i - 1 : i;
            const ip = i < BINS - 1 ? i + 1 : i;
            tLo[i] = lo[im] * 0.25 + lo[i] * 0.5 + lo[ip] * 0.25;
            tHi[i] = hi[im] * 0.25 + hi[i] * 0.5 + hi[ip] * 0.25;
          }
          lo.set(tLo);
          hi.set(tHi);
        }
      };

      fillAndSmooth(uMinC, uMaxC, minC, maxC);
      fillAndSmooth(cMinA, cMaxA, minA, maxA);

      // Select user's real extracted alpha (0 = primary image_2db9e004, 1..20 = sheet image_fecfd92b)
      const alpha = getHeavyStrokeAlpha(heavyStrokeAlpha);
      const isRoundAlpha = alpha.kind === 'round';
      const speedN = clamp(typeof lassoSpeed === 'number' && Number.isFinite(lassoSpeed) ? lassoSpeed : 0.42, 0, 1);

      // Signed distance inside/outside mask so edges always conform tightly to lasso contour
      const sdMask = signedChamfer(mask, W, H, 0.5);

      // Edge reach outside/inside lasso responds to Dryness Edge & lasso drawing speed
      const minDim = Math.min(aSpan, cSpan);
      const outReachPx = clamp(minDim * (0.06 + edgeN * 0.08 + speedN * 0.08), 4, 42);
      const inEdgeBandPx = clamp(minDim * (0.18 + edgeN * 0.24 + speedN * 0.14), 8, Math.max(22, minDim * 0.5));
      const padMarginU = (isRoundAlpha ? 0.025 : 0.032) + edgeN * 0.025 + speedN * 0.04;
      const padMarginV = (isRoundAlpha ? 0.025 : 0.028) + edgeN * 0.02;
      const invA = 1 / aSpan;
      const invC = 1 / cSpan;
      const effFadePct = edgeFadeAlpha ? 1 : 0;

      // Deterministic vertical orientation tied to lasso arch sign (never random)
      const flipV = typeof lassoArchSign === 'number' && lassoArchSign > 0;
      const sDriftRng = createRng(((seed ^ 0x85ebca6b) + alpha.id * 977) >>> 0);
      const slDriftH = (sDriftRng() - 0.5) * 2;
      const slDriftS = (sDriftRng() - 0.5) * 2;
      const chalkLift = chalkN * 0.022;
      const dryStretch = speedN * 0.36;
      // Interior solid core factor: slow deliberate strokes stay rich/opaque; fast whips open dry bristle grain
      const coreSolidGain = clamp(0.95 - dryN * 0.34 - speedN * 0.48, 0.06, 0.98);
      // Contrast sharpen threshold so edges match the crisp high-contrast ink/chalk reference alphas
      const alphaLo = clamp(0.05 + dryN * 0.10 + speedN * 0.14, 0.04, 0.38);
      const alphaHi = clamp(0.72 - edgeN * 0.12 - speedN * 0.06, 0.42, 0.86);

      for (let y = 0; y < H; y++) {
        const row = y * W;
        for (let x = 0; x < W; x++) {
          const idx = row + x;
          const sd = sdMask[idx];
          if (sd < -outReachPx) continue;

          const aProj = x * cosPhi + y * sinPhi;
          const cProj = x * nxPhi + y * nyPhi;

          const uGlob = clamp((aProj - minA) * invA, -0.2, 1.2);
          const vGlob = clamp((cProj - minC) * invC, -0.2, 1.2);

          // Interpolated local cross-section [uMinC, uMaxC] at uGlob -> conforms tightly to curved/tapered shapes
          const af = clamp(uGlob, 0, 1) * (BINS - 1);
          const ai0 = af | 0;
          const ai1 = ai0 < BINS - 1 ? ai0 + 1 : ai0;
          const at = af - ai0;
          const locVMin = uMinC[ai0] + (uMinC[ai1] - uMinC[ai0]) * at;
          const locVMax = uMaxC[ai0] + (uMaxC[ai1] - uMaxC[ai0]) * at;
          const locVSpan = Math.max(6, locVMax - locVMin);

          // Interpolated local longitudinal bounds [cMinA, cMaxA] at vGlob -> conforms to angled/curved ends
          const cf = clamp(vGlob, 0, 1) * (BINS - 1);
          const ci0 = cf | 0;
          const ci1 = ci0 < BINS - 1 ? ci0 + 1 : ci0;
          const ct = cf - ci0;
          const locUMin = cMinA[ci0] + (cMinA[ci1] - cMinA[ci0]) * ct;
          const locUMax = cMaxA[ci0] + (cMaxA[ci1] - cMaxA[ci0]) * ct;
          const locUSpan = Math.max(6, locUMax - locUMin);

          const vLoc = (cProj - locVMin) / locVSpan;
          const uLoc = (aProj - locUMin) / locUSpan;
          // Preserve true circularity on round-dab alphas (uGlob/vGlob avoids squaring a circle into a diamond!)
          const uFit = isRoundAlpha ? uGlob : uLoc * 0.72 + uGlob * 0.28;
          const vFit = isRoundAlpha ? vGlob : vLoc;
          const vRaw = flipV ? 1 - vFit : vFit;

          // Map tightly to the alpha image with subtle breathing pad so rough teeth break naturally across the lasso border
          const uSample = uFit * (1 + padMarginU * 2) - padMarginU;
          const vSample = vRaw * (1 + padMarginV * 2) - padMarginV;

          let aVal = sampleHeavyAlphaBilinear(alpha, uSample, vSample);
          if (!isRoundAlpha && speedN > 0.08) {
            // Fast lasso whips stretch dry grain streaks longitudinally and break open the exit half
            const uStr = 0.5 + (uSample - 0.5) * (1 - dryStretch);
            const aStr = sampleHeavyAlphaBilinear(alpha, uStr, vSample);
            const exitDrag = sstep(0.38, 0.98, uFit);
            const streakCut = exitDrag * speedN * 0.62;
            aVal = aVal * (1 - streakCut) + Math.min(aVal, aStr) * streakCut;
            // Subtle longitudinal comb gap opening along fast strokes
            const grainLine = sampleHeavyAlphaBilinear(alpha, (((uSample * 0.55) % 1) + 1) % 1, vSample);
            const speedBreak = speedN * sstep(0.28, 0.96, uFit) * 0.48;
            aVal = clamp(aVal * (1 - speedBreak * (1 - grainLine)), 0, 1);
          }

          // Keep interior rich/opaque strictly inside the real alpha silhouette (zero rectangular ghost halo in empty notches!)
          const edgeBlend = 1 - sstep(inEdgeBandPx * (isRoundAlpha ? 0.28 : 0.38), inEdgeBandPx, sd);
          if (sd > 0 && edgeBlend < 0.99) {
            const grainTex = isRoundAlpha
              ? aVal
              : sampleHeavyAlphaBilinear(alpha, (((uSample * 1.15) % 1) + 1) % 1, clamp(0.18 + vRaw * 0.64, 0, 1));
            const innerMask = sstep(0.06, 0.34, aVal);
            const coreFill = clamp(coreSolidGain + grainTex * (1 - coreSolidGain * 0.62), 0, 1) * innerMask;
            const innerVal = Math.max(aVal, coreFill);
            aVal = aVal * edgeBlend + innerVal * (1 - edgeBlend);
          }

          // Conforming outer falloff so only authentic rough teeth & flecks break just outside the lasso edge
          if (sd < 0) {
            const outKeep = 1 - sstep(-outReachPx * 0.14, -outReachPx, sd);
            const outerCrisp = sstep(0.18, 0.52, aVal);
            aVal = outerCrisp * outKeep * clamp(0.45 + edgeN * 0.55, 0.35, 1);
          } else {
            const shaped = sstep(alphaLo, alphaHi, aVal);
            aVal = aVal * (1 - edgeBlend) + shaped * edgeBlend;
          }

          // Speed-driven dry tail fade right near the exit edge of fast whip lassos
          if (!isRoundAlpha && speedN > 0.30 && uFit > 0.62) {
            const tailT = sstep(0.62, 1.03, uFit);
            const tooth = texEnabled ? samplePaperTooth(x, y) : 0.5;
            const tailGate = tailT * speedN * 0.68;
            aVal *= sstep(tailGate - 0.18, tailGate + 0.22, aVal * 0.68 + tooth * 0.38);
          }

          // Paper tooth bite along rough edges
          if (texEnabled && toothN > 0.04 && aVal > 0.02 && aVal < 0.96) {
            const tooth = samplePaperTooth(x, y);
            const bite = (1 - tooth) * 0.28 * toothN * (0.4 + 0.6 * edgeBlend);
            aVal = clamp(aVal - bite * (1 - aVal * 0.7), 0, 1);
          }

          if (aVal <= 0.015) continue;

          const eFade = effFadePct && mask[idx] > 0 && edgeFadeAlpha ? clamp(edgeFadeAlpha[idx], 0, 1) : 1;
          const cov = clamp(aVal * masterOp * eFade, 0, 1);
          if (cov <= 0.012) continue;

          // Smoothly interpolated Bristle Color Jitter across stroke width + Stroke Color Jitter along length
          const bPos = clamp(vFit, 0, 1) * (NUM_FIL - 1);
          const b0 = bPos | 0;
          const b1 = b0 < NUM_FIL - 1 ? b0 + 1 : b0;
          const bt = bPos - b0;
          let r = filR[b0] + (filR[b1] - filR[b0]) * bt;
          let g = filG[b0] + (filG[b1] - filG[b0]) * bt;
          let b = filB[b0] + (filB[b1] - filB[b0]) * bt;
          if (sVar > 0.005) {
            const pAlong = clamp(uFit, 0, 1);
            const dp = pAlong - 0.5;
            // Fast linear RGB hue/sat/lum drift approximation along stroke length (avoids per-pixel rgb2hsl/hsl2rgb)
            const lumShift = -sVar * 0.065 * (pAlong - 0.35) * 255;
            const satShift = slDriftS * sVar * 0.12 * dp;
            const warmShift = slDriftH * sVar * 14 * hueDamp * dp;
            const avg = (r + g + b) * 0.33333333;
            r = clamp(avg + (r - avg) * (1 + satShift) + lumShift + warmShift, 0, 255);
            g = clamp(avg + (g - avg) * (1 + satShift) + lumShift + warmShift * 0.18, 0, 255);
            b = clamp(avg + (b - avg) * (1 + satShift) + lumShift - warmShift, 0, 255);
          }

          // Optional Kubelka-Munk underlayer reactivation
          const baseA = underAlpha[idx];
          if (hasSrc && srcRgba && baseA > 0.06 && reactN > 0.01) {
            const o4 = idx * 4;
            const reactAmt = clamp(reactN * 0.14 * (0.4 + effFlow * 0.6) * baseA, 0, 0.35);
            if (reactAmt > 0.01) {
              kmMixRgbInto(r, g, b, srcRgba[o4], srcRgba[o4 + 1], srcRgba[o4 + 2], reactAmt * (1 - chalkN * 0.4));
              r = _kmR; g = _kmG; b = _kmB;
            }
          }

          // Subtle matte paper scatter & velvet chalk lift
          if (texEnabled && toothN > 0.04) {
            const tooth = samplePaperTooth(x, y);
            const microMatte = (tooth - 0.5) * (0.03 + 0.04 * toothN);
            if (microMatte >= 0) {
              r += (248 - r) * microMatte * 0.45;
              g += (246 - g) * microMatte * 0.45;
              b += (242 - b) * microMatte * 0.45;
            } else {
              const dk = 1 + microMatte * 0.55;
              r *= dk; g *= dk; b *= dk;
            }
          }
          if (chalkLift > 0.001) {
            const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
            const lift = chalkLift * (0.28 + (1 - lum) * 0.40);
            r += (Math.min(230, r + 26) - r) * lift;
            g += (Math.min(228, g + 26) - g) * lift;
            b += (Math.min(224, b + 26) - b) * lift;
          }

          const o4 = idx * 4;
          out[o4] = clamp(Math.round(r), 0, 255);
          out[o4 + 1] = clamp(Math.round(g), 0, 255);
          out[o4 + 2] = clamp(Math.round(b), 0, 255);
          out[o4 + 3] = clamp(Math.round(cov * 255), 0, 255);
        }
      }
    }
    return out;
  }

  if (pathPts.length === 0) {
    // Fallback single dab if mask had a tiny cluster
    if (alphaMask) {
      for (let i = 0; i < N; i++) {
        const a = clamp(alphaMask[i] * masterOp, 0, 1);
        if (a <= 0.01) continue;
        const o4 = i * 4;
        out[o4] = Math.round(fg[0]);
        out[o4 + 1] = Math.round(fg[1]);
        out[o4 + 2] = Math.round(fg[2]);
        out[o4 + 3] = Math.round(a * 255);
      }
    }
    return out;
  }

  let ux = Math.cos(phi);
  let uy = Math.sin(phi);
  if (pathPts.length >= 2) {
    const dx0 = pathPts[1].x - pathPts[0].x;
    const dy0 = pathPts[1].y - pathPts[0].y;
    const d0 = Math.hypot(dx0, dy0);
    if (d0 > 0.25) {
      ux = dx0 / d0;
      uy = dy0 / d0;
    }
  } else if (flowX && flowY) {
    const px = clamp(Math.round(pathPts[0].x), 0, W - 1);
    const py = clamp(Math.round(pathPts[0].y), 0, H - 1);
    const fi = py * W + px;
    const fl = Math.hypot(flowX[fi], flowY[fi]);
    if (fl > 0.05) {
      ux = flowX[fi] / fl;
      uy = flowY[fi] / fl;
    }
  }

  let sArc = 0;
  let minDirtyX = W;
  let minDirtyY = H;
  let maxDirtyX = -1;
  let maxDirtyY = -1;

  // Per-brush opacity & cross-blend profiles matching classical still-life gouache
  const baseBodyOpacity = isWash
    ? 0.42 + effFlow * 0.14
    : isWetBlend
    ? 0.46 + (1 - effFlow) * 0.24
    : isRound
    ? 0.94 + chalkN * 0.05
    : isFlat
    ? 0.88 + chalkN * 0.10 - effFlow * 0.14
    : isDryTooth
    ? 0.94 + chalkN * 0.05
    : 0.82 + chalkN * 0.12 - effFlow * 0.12;

  const styleReactMul = isWetBlend
    ? 1.35
    : isWash
    ? 0.72
    : isFilbert
    ? 0.62
    : isFlat
    ? 0.34
    : isRound
    ? 0.08
    : 0.03; // dryTooth lifts almost nothing — pure crisp matte stroke over dry layer!

  let totalStrokeLen = typeof strokeLen === 'number' && strokeLen > 1 ? strokeLen : 0;
  if (pathPts.length > 1) {
    let accLen = 0;
    for (let i = 0; i < pathPts.length - 1; i++) {
      accLen += Math.hypot(pathPts[i + 1].x - pathPts[i].x, pathPts[i + 1].y - pathPts[i].y);
    }
    if (accLen > 1) totalStrokeLen = accLen;
  }
  const effTotalLen = Math.max(18, totalStrokeLen || baseRadius * 6);

  // Preserve crisp distinct bristle color ribbons when Bristle Color Jitter is raised!
  const crossBlendRate =
    (isWetBlend
      ? 0.085
      : isWash
      ? 0.055
      : isFilbert
      ? 0.032
      : isRound
      ? 0.018
      : isFlat
      ? 0.016
      : 0.002) * clamp(1 - bVarRaw * 0.72, 0.22, 1);

  const depleteRate = isDryTooth
    ? 0.0018
    : isWash
    ? 0.0005
    : isWetBlend
    ? 0.0006
    : accumulateReal
    ? 0.0022
    : 0.00045;

  const useSplitFlat = isDryTooth || isHeavyStroke;
  const dabHairProf = new Float32Array(NUM_FIL);
  const applyDab = (cx: number, cy: number, rawP: number, hasPenP: boolean) => {
    const nx = -uy;
    const ny = ux;

    let pNorm = 0.92;
    let radius = Math.max(0.85, baseRadius);
    let pressOp = masterOp;
    let pDry = dryN;
    if (hasPenP) {
      pNorm = clamp(rawP, 0.004, 1);
      const scale = sizeMinScale + (1 - sizeMinScale) * Math.pow(pNorm, sizeGamma);
      radius = Math.max(0.85, baseRadius * scale);
      pressOp = useSplitFlat
        ? clamp(masterOp * (1 - pOpN * (1 - Math.pow(pNorm, 0.45)) * 0.55), 0.38, 1)
        : clamp(masterOp * (1 - pOpN * (1 - Math.pow(pNorm, 0.72))), 0.12, 1);
      // Light pressure opens dry split bristles sooner; firmer press keeps the center solid matte!
      pDry = clamp(dryN + (0.58 - pNorm) * pDryN * 0.85, 0, 0.98);
    }

    // Brush head geometry (crisp narrow chisel ferrule on dryTooth/heavyStroke for sharp flat entry stamp)
    const sScale = Math.max(
      0.65,
      radius * (isFlat ? 0.34 : useSplitFlat ? 0.24 : isRound ? 0.88 : isWash ? 0.82 : isWetBlend ? 0.78 : 0.62)
    );
    const rPad = Math.max(radius, sScale) * (useSplitFlat ? 1.28 : 1.18) + 2;
    const x0 = clamp(Math.floor(cx - rPad), 0, W - 1);
    const y0 = clamp(Math.floor(cy - rPad), 0, H - 1);
    const x1 = clamp(Math.ceil(cx + rPad), 0, W - 1);
    const y1 = clamp(Math.ceil(cy + rPad), 0, H - 1);
    if (x1 < x0 || y1 < y0) return;

    if (x0 < minDirtyX) minDirtyX = x0;
    if (y0 < minDirtyY) minDirtyY = y0;
    if (x1 > maxDirtyX) maxDirtyX = x1;
    if (y1 > maxDirtyY) maxDirtyY = y1;

    // Gentle cross-filament water diffusion (soft wet-on-wet transition without blurry oil mud)
    if (crossBlendRate > 0.001) {
      for (let i = 1; i < NUM_FIL - 1; i++) {
        const wL = filLoad[i - 1];
        const wR = filLoad[i + 1];
        const wSum = wL + wR;
        if (wSum > 0.05) {
          const nR = (filR[i - 1] * wL + filR[i + 1] * wR) / wSum;
          const nG = (filG[i - 1] * wL + filG[i + 1] * wR) / wSum;
          const nB = (filB[i - 1] * wL + filB[i + 1] * wR) / wSum;
          kmMixRgbInto(filR[i], filG[i], filB[i], nR, nG, nB, crossBlendRate);
          filR[i] = _kmR;
          filG[i] = _kmG;
          filB[i] = _kmB;
        }
      }
    }

    // Compute exact non-compounding per-dab along-stroke color evolution (Stroke Color Jitter)
    const useStrokeDrift = sVar > 0.005;
    if (useStrokeDrift) {
      const dabProg = clamp(sArc / effTotalLen, 0, 1);
      const dH = rDriftH * sVar * 20 * hueDamp * (dabProg - 0.5);
      const dS = rDriftS * sVar * 0.14 * (dabProg - 0.5);
      const dL = -sVar * 0.075 * (dabProg - 0.35);
      for (let i = 0; i < NUM_FIL; i++) {
        const [fh, fs, fl] = rgb2hsl(filR[i], filG[i], filB[i]);
        hsl2rgbFast(
          ((fh + dH) % 360 + 360) % 360,
          clamp(fs + dS, 0, 1),
          clamp(fl + dL, 0.03, 0.97)
        );
        dabFilR[i] = _hslR;
        dabFilG[i] = _hslG;
        dabFilB[i] = _hslB;
      }
    }

    absR.fill(0);
    absG.fill(0);
    absB.fill(0);
    absW.fill(0);

    const invR = 1 / radius;
    const invS = 1 / sScale;
    const smallEdgeRelax = clamp((radius - 1.2) / 5.0, 0.22, 1);
    const effectiveDry = clamp(
      pDry * (useSplitFlat ? 0.96 : isWash ? 0.28 : isWetBlend ? 0.22 : 0.72) +
        (useSplitFlat ? 0.08 : 0) -
        effFlow * (useSplitFlat ? 0.34 : 0.28),
      0,
      0.98
    );
    const effectiveTooth = clamp(
      toothN * (useSplitFlat ? 0.85 : isWash ? 0.72 : 0.85) * (0.45 + 0.75 * effectiveDry),
      0,
      1.2
    );

    // Dry/Heavy Brush depletion state normalized to FIXED ferrule width (baseRadius, never shrinking pen radius!)
    const normWidthDenom = isHeavyStroke ? Math.max(76, baseRadius * 3.8) : Math.max(44, baseRadius * 2.5);
    const strokeLenUnits = hasRealStrokePts
      ? sArc / normWidthDenom
      : (sArc % Math.max(90, normWidthDenom * 2.2)) / normWidthDenom;
    const dryRate = isHeavyStroke ? 0.065 + effectiveDry * 0.155 : 0.09 + effectiveDry * 0.44;
    const pressureSplit = hasPenP ? clamp((0.76 - pNorm) * (0.42 + pDryN * 0.52), -0.26, 0.44) : 0;
    const baseDryOffset = isHeavyStroke
      ? Math.max(0, (effectiveDry - 0.66) * 0.35)
      : Math.max(0, (effectiveDry - 0.44) * 0.56);
    const splitProgress = useSplitFlat
      ? clamp(
          baseDryOffset +
            clamp(strokeLenUnits * dryRate, 0, 0.98) +
            pressureSplit,
          0,
          1.12
        )
      : 0;
    // Loaded core shrinks cleanly from the outer flanks inward as the brush runs dry
    const solidHalfW = useSplitFlat
      ? clamp((isHeavyStroke ? 0.94 : 0.88) - Math.max(0, splitProgress - (isHeavyStroke ? 0.28 : 0.08)) * 1.48, 0, 0.94)
      : 0;
    const edgeFringeGain = useSplitFlat ? 0.62 + edgeN * 0.65 : 0;
    const tinyBrushSolidBoost =
      useSplitFlat && splitProgress < 0.72
        ? clamp((4.2 - radius) / 3.0, 0, 0.52) * clamp(1 - splitProgress * 0.85, 0, 1)
        : 0;
    // Ultra-slow lateral sway keeps parallel bristle channels crisp & un-smeared across overlapping dabs
    const drySwayPhase = sArc * 0.0028;

    const bFreq = clamp(radius * 0.95, 3, isWetBlend || isWash ? 18 : 26);
    if (!useSplitFlat) {
      const sA1 = sArc * 0.014;
      const sA2 = sArc * 0.025;
      const invNm1 = 2 / (NUM_FIL - 1);
      for (let i = 0; i < NUM_FIL; i++) {
        const bc = (i * invNm1 - 1) * bFreq;
        const hn = snoise(bc, sA1, seed + 109);
        dabHairProf[i] =
          isWash || isWetBlend
            ? 0.72 + hn * 0.28
            : 0.48 + hn * 0.34 + snoise(bc * 2.1, sA2, seed + 149) * 0.18;
      }
    }

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      const row = y * W;
      for (let x = x0; x <= x1; x++) {
        const idx = row + x;
        if (!hasRealStrokePts && mask[idx] === 0) continue;

        const dx = x - cx;
        const uNorm = (dx * nx + dy * ny) * invR;
        const lNorm = (dx * ux + dy * uy) * invS;

        // Distinct brush head silhouettes
        let shapeA = 0;
        let dryHairCov = 1.0;
        let dryToothSkip = 1.0;
        if (useSplitFlat) {
          const absU = Math.abs(uNorm);
          const absL = Math.abs(lNorm);
          // Allow slight outer splay so stray edge hairs break past the rectangle silhouette
          if (absU >= 1.24 || absL >= 1.24) continue;

          const microTooth = texEnabled ? samplePaperTooth(x, y) : 0.55;
          // Crisp anti-aliased edge (~0.85px across typical brush sizes, ink-like matte gouache!)
          const crispAA = clamp(0.85 / Math.max(4, radius), 0.008, 0.045);

          if (isHeavyStroke) {
            // Signature Heavy Stroke freehand physics (matches image_b7608e87.png across ALL brush tools!):
            //  - Chunky scalloped notched entry teeth at stroke start (never a flat rectangle guillotine!)
            //  - Dense velvety opaque body through the loaded core
            //  - Bold stark white negative-space wedge slashes opening along the tail
            //  - Tapered split exit prongs, flying needle hairs & tiny cold-press dry flecks
            const strokeProg = hasRealStrokePts
              ? clamp(sArc / Math.max(24, effTotalLen), 0, 1)
              : clamp((sArc % Math.max(80, baseRadius * 6)) / Math.max(80, baseRadius * 6), 0, 1);
            const hDry = clamp(pDry * 0.90 + 0.08 - effFlow * 0.22, 0.08, 0.98);
            const uWob =
              uNorm +
              (snoise(sArc * 0.032, uNorm * 2.2, seed + 19) - 0.5) * 0.048 +
              (absU > 0.62 ? (snoise(x * 0.09, y * 0.09, seed + 83) - 0.5) * 0.075 * sstep(0.62, 0.98, absU) : 0);

            // Chunky entry heel scallops (only affects the very beginning of the stroke)
            const entryDist = strokeProg * Math.max(6, effTotalLen / Math.max(12, baseRadius * 1.4));
            const hClumpN = clamp(Math.round(baseRadius * 0.26), 4, 10);
            const hSlot = 2.0 / hClumpN;
            const cIdx = clamp(Math.floor(((uWob + 1.0) * 0.5) * hClumpN), 0, hClumpN - 1);
            const hRand = (idx: number, salt: number) => dryHash(idx, salt);

            let heelMask = 1.0;
            if (entryDist < 1.45) {
              const toothOff = 0.16 + hRand(cIdx, 307) * 0.48 + Math.pow(Math.abs(uWob), 2.0) * 0.28;
              const lEdge = entryDist + lNorm * 0.22;
              heelMask = sstep(toothOff - 0.035, toothOff + 0.035, lEdge);
            }

            // Solid loaded velvet core holds deep (~50–64%) before breaking cleanly into wedge prongs
            const coreL = absL <= 0.88 ? 1.0 : sstep(1.08, 0.84, absL);
            const coreEndP = clamp(0.74 - hDry * 0.24 + (snoise(uWob * 3.8, 0.5, seed + 41) - 0.5) * 0.20, 0.30, 0.86);
            const coreAlive = strokeProg < coreEndP ? 1.0 - sstep(coreEndP - 0.14, coreEndP + 0.04, strokeProg) : 0;
            let bestHair = absU < 0.96 ? (1.0 - sstep(0.78, 0.96, absU)) * coreL * coreAlive : 0;

            // Bold chunky bristle prongs extending to varied dry exit lengths
            const cStart = Math.max(0, cIdx - 2);
            const cEnd = Math.min(hClumpN - 1, cIdx + 2);
            for (let k = cStart; k <= cEnd; k++) {
              const cP = -1.0 + (k + 0.5) * hSlot + (hRand(k, 311) - 0.5) * hSlot * 0.34;
              const spP = clamp(0.68 - hDry * 0.22 + (hRand(k, 313) - 0.5) * 0.22, 0.28, 0.86);
              const exP = hRand(k, 317) > 0.58
                ? 0.94 + hRand(k, 319) * 0.16
                : 0.54 + (0.28 + (1 - hDry) * 0.20) * hRand(k, 323);
              if (strokeProg > exP + 0.06) continue;
              const tailT = strokeProg > spP ? clamp((strokeProg - spP) / Math.max(0.08, exP - spP), 0, 1) : 0;
              const wFac = strokeProg <= spP ? 1.24 : clamp(1.24 * Math.pow(1 - tailT, 0.72), 0.06, 1.24);
              const hw = hSlot * 0.5 * (0.72 + hRand(k, 331) * 0.58) * wFac;
              const dv = Math.abs(uWob - cP);
              if (dv >= hw + crispAA) continue;
              const latM = 1.0 - sstep(Math.max(0, hw - crispAA), hw + crispAA, dv);
              let exM = 1.0 - sstep(exP - 0.04, exP + 0.02, strokeProg);
              if (tailT > 0.54 && toothN > 0.02) {
                const tg = clamp((tailT - 0.54) * 1.18 * (0.36 + toothN * 0.65), 0, 0.64);
                exM *= sstep(tg, tg + 0.14, microTooth);
              }
              const cand = latM * coreL * exM;
              if (cand > bestHair) bestHair = cand;
            }

            // 2–3 bold white negative-space wedge slashes carving along the back half of the stroke
            const slashN = clamp(1 + Math.round(hDry * 1.6), 1, 3);
            let slashCut = 0;
            for (let q = 0; q < slashN; q++) {
              const sStart = clamp(0.36 - hDry * 0.14 + hRand(q, 353) * 0.28, 0.18, 0.64);
              const sU = strokeProg - sStart;
              if (sU <= 0) continue;
              const sc = -0.62 + hRand(q, 359) * 1.24 + (hRand(q, 367) - 0.5) * 0.18 * sU;
              const sW = (0.095 + hRand(q, 373) * 0.115) * (0.75 + hDry * 0.45) * (0.06 + clamp(sU * 1.8, 0, 1.25));
              const dw = Math.abs(uWob - sc + (snoise(sArc * 0.06, q * 3.7, seed + 401) - 0.5) * 0.032);
              if (dw < sW + crispAA) {
                const sm = 1.0 - sstep(Math.max(0, sW - crispAA), sW + crispAA, dw);
                if (sm > slashCut) slashCut = sm;
              }
            }
            if (slashCut > 0.01 && bestHair > 0.01) {
              bestHair *= 1.0 - slashCut * clamp(0.94 + hDry * 0.06, 0.88, 1.0);
            }

            // Sparse razor-fine flying needle hairs & tiny crisp dry flecks along flanks and tail
            const fStart = Math.max(0, Math.floor(((uWob + 1.0) * 0.5) * dryFineCount) - 2);
            const fEnd = Math.min(dryFineCount - 1, fStart + 4);
            for (let k = fStart; k <= fEnd; k++) {
              const isFlank = Math.abs(uWob) > 0.78;
              const fTStart = 0.54;
              if (!isFlank && strokeProg < fTStart - 0.04) continue;
              const fEx = 0.78 + hRand(k, 383) * 0.34;
              if (strokeProg > fEx + 0.04) continue;
              const dv = Math.abs(uWob - dryFinePos[k]);
              const hw = dryFineWidth[k] * 0.42 * clamp(1.0 - Math.max(0, strokeProg - fTStart) * 0.9, 0.28, 1.0);
              if (dv >= hw + crispAA) continue;
              const latM = 1.0 - sstep(Math.max(0, hw - crispAA), hw + crispAA, dv);
              const enM = isFlank ? 1.0 : sstep(fTStart - 0.04, fTStart + 0.06, strokeProg);
              let exM = 1.0 - sstep(fEx - 0.04, fEx + 0.02, strokeProg);
              if (strokeProg > 0.62 && toothN > 0.02) {
                const fg = clamp((strokeProg - 0.62) * 1.45 * (0.42 + toothN * 0.65), 0, 0.76);
                exM *= sstep(fg, fg + 0.12, microTooth);
              }
              const cand = latM * coreL * enM * exM * dryFineDense[k];
              if (cand > bestHair) bestHair = cand;
            }

            // Cold-press underbelly scumble along outer flanks
            if (texEnabled && toothN > 0.06 && bestHair > 0.04 && absU > 0.64) {
              const bNoise = snoise(x * 0.21, y * 0.21, seed + 313);
              const scum = sstep(0.64, 0.98, absU) * (1.0 - microTooth * 0.78) * (0.45 + bNoise * 0.75);
              bestHair = clamp(bestHair * (1.0 - scum * 0.48 * toothN), 0, 1);
            }

            bestHair *= heelMask;
            if (tinyBrushSolidBoost > 0.01 && absU < 0.95 && absL < 0.98) {
              const miniCore = (1.0 - sstep(0.65, 0.96, absU)) * coreL * heelMask * tinyBrushSolidBoost;
              if (miniCore > bestHair) bestHair = miniCore;
            }
            if (bestHair <= 0.02) continue;
            shapeA = bestHair;
            dryHairCov = 1.0;
            dryToothSkip = 1.0;
          } else {
            // 1) Crisp square flat-brush core silhouette (silky solid matte inside core, zero washboard banding!)
            const coreL = absL <= 0.86 ? 1.0 : sstep(1.06, 0.84, absL);
            // Organic asymmetrical boundary so core unzips irregularly into white bristle channels!
            const coreWobble = (snoise(uNorm * 2.8, drySwayPhase * 0.9, seed + 331) - 0.5) * 0.28 * clamp(splitProgress * 1.4, 0.15, 1);
            const localSolidHalfW = solidHalfW + coreWobble;
            const uCoreEdge = 1.0 - sstep(localSolidHalfW - 0.12, localSolidHalfW + 0.08, absU);
            const solidCore =
              localSolidHalfW > 0.04 && absU < 0.98
                ? uCoreEdge * coreL
                : 0;

            // 2) Parallel primary bristle-clump tracks (locked to ferrule uNorm so white slits stay wide open!)
            let bestHair = solidCore;

            const cStart = Math.max(
              0,
              Math.floor(((uNorm + 1.0) * 0.5) * dryClumpCount) - 2
            );
            const cEnd = Math.min(
              dryClumpCount - 1,
              cStart + 4
            );
            for (let k = cStart; k <= cEnd; k++) {
              const lon = dryClumpLong[k];
              // Per-hair local dryness drives progressive narrowing -> needle tip -> clean dropout!
              const localDry = splitProgress / Math.max(0.16, lon);
              if (localDry >= 1.12) continue;

              // Slight outward splay + gentle hand curve as bristles fan & glide
              const sway = (snoise(k * 1.73, drySwayPhase, seed + 211) - 0.5) * 0.022;
              const cPos = dryClumpPos[k] + dryClumpSplay[k] * (0.45 + 0.55 * clamp(splitProgress, 0, 1)) + sway;
              const distU = Math.abs(uNorm - cPos);

              // Clump narrows smoothly from bold flat ribbon -> crisp needle hair before disappearing
              const narrowFactor = localDry < 0.30
                ? 1.08
                : clamp(1.08 - (localDry - 0.30) * 0.92, 0.14, 1.08);
              const halfW = dryClumpWidth[k] * 0.5 * narrowFactor * (0.86 + (1 - edgeN) * 0.24);
              if (distU >= halfW + crispAA) continue;

              // Sharp chisel-to-notched longitudinal profile (ragged comb exit, crisp square start)
              const tipShift = dryClumpTip[k] * clamp(splitProgress * 0.95, 0.10, 1.0);
              const lAdj = Math.abs(lNorm - tipShift);
              if (lAdj >= 1.08) continue;
              const lMask = lAdj <= 0.78 ? 1.0 : sstep(1.08, 0.76, lAdj);

              const hEdge = 1.0 - sstep(Math.max(0, halfW - crispAA), halfW + crispAA, distU);
              // Keep painted hairs crisply dark & opaque right down to their needle tips
              const tailOp = localDry < 0.78 ? 1.0 : clamp(1.0 - (localDry - 0.78) / 0.34, 0, 1);
              // Subtle world-space cold-press paper tooth catches only dying bristle tips (never polka-dot core!)
              let tipTooth = 1.0;
              if (localDry > 0.64 && toothN > 0.02) {
                const tThresh = clamp((localDry - 0.64) * 0.85 * (0.42 + effectiveTooth * 0.72), 0, 0.60);
                tipTooth = sstep(tThresh, tThresh + 0.18, microTooth);
              }
              const cand = hEdge * lMask * dryClumpDense[k] * tailOp * tipTooth;
              if (cand > bestHair) bestHair = cand;
            }

            // 3) Razor-fine secondary satellite hairs (delicate wispy fringes hugging flanks & dry gaps!)
            if (edgeFringeGain > 0.1 || splitProgress > 0.22) {
              const fStart = Math.max(
                0,
                Math.floor(((uNorm + 1.0) * 0.5) * dryFineCount) - 2
              );
              const fEnd = Math.min(dryFineCount - 1, fStart + 4);
              for (let k = fStart; k <= fEnd; k++) {
                const lon = dryFineLong[k];
                const localDry = splitProgress / Math.max(0.16, lon);
                if (localDry >= 1.08) continue;

                const fPos = dryFinePos[k] + dryFineSplay[k] * (0.55 + 0.65 * clamp(splitProgress, 0, 1));
                const distU = Math.abs(uNorm - fPos);
                const narrow = localDry < 0.38 ? 1.0 : clamp(1.0 - (localDry - 0.38) * 0.84, 0.20, 1.0);
                const halfW = dryFineWidth[k] * 0.5 * narrow;
                if (distU >= halfW + crispAA) continue;

                // Concentrate wisps along outer flanks (|u| > 0.58) & open dry comb zone
                const isFlank = sstep(0.54, 0.86, Math.abs(uNorm));
                const visWeight = Math.max(isFlank * edgeFringeGain, sstep(0.24, 0.62, splitProgress) * 0.86);
                if (visWeight <= 0.05) continue;

                const lMask = absL <= 0.78 ? 1.0 : sstep(1.08, 0.76, absL);
                const hEdge = 1.0 - sstep(Math.max(0, halfW - crispAA), halfW + crispAA, distU);
                const tailOp = localDry < 0.74 ? 1.0 : clamp(1.0 - (localDry - 0.74) / 0.36, 0, 1);
                let tipTooth = 1.0;
                if (localDry > 0.58 && toothN > 0.02) {
                  const tThresh = clamp((localDry - 0.58) * 0.85 * (0.4 + effectiveTooth * 0.7), 0, 0.60);
                  tipTooth = sstep(tThresh, tThresh + 0.20, microTooth);
                }
                const cand = hEdge * lMask * dryFineDense[k] * tailOp * tipTooth * clamp(visWeight, 0, 1);
                if (cand > bestHair) bestHair = cand;
              }
            }

            // Micro brush widths (<4px radius) stay crisp & readable while still carrying paint
            if (tinyBrushSolidBoost > 0.01 && absU < 0.95 && absL < 0.98) {
              const miniCore = (1.0 - sstep(0.65, 0.96, absU)) * coreL * tinyBrushSolidBoost;
              if (miniCore > bestHair) bestHair = miniCore;
            }

            if (bestHair <= 0.02) continue;
            shapeA = bestHair;
            dryHairCov = 1.0;
            dryToothSkip = 1.0;
          }
        } else if (isFlat) {
          // Crisp rectangular synthetic flat (squared corners for geometric still-life blocking!)
          const absU = Math.abs(uNorm);
          const absL = Math.abs(lNorm);
          if (absU >= 1.06 || absL >= 1.08) continue;
          if (!hasRealStrokePts) {
            // Smooth feather on lasso fill lanes prevents hard vertical seam stripes
            shapeA = sstep(1.06, 0.72, absU) * sstep(1.08, 0.65, absL);
          } else {
            const u2 = absU * absU;
            const u4 = u2 * u2;
            const l2 = absL * absL;
            const uE = clamp(1 - u4 * u4, 0, 1);
            const lE = clamp(1 - l2 * l2, 0, 1);
            shapeA = uE * lE;
          }
        } else if (isFilbert) {
          // Rounded elliptical dome crown for organic modeling
          const d2 = uNorm * uNorm * 1.04 + lNorm * lNorm * 0.96;
          if (d2 >= 1.08 * 1.08) continue;
          shapeA = sstep(1.06, 0.56, Math.sqrt(d2));
        } else if (isWetBlend || isWash) {
          // Soft plush circular mop for smooth wet transitions & washes
          const d2 = uNorm * uNorm + lNorm * lNorm;
          if (d2 >= 1.08 * 1.08) continue;
          shapeA = sstep(1.06, 0.24, Math.sqrt(d2));
        } else {
          // Pointed round detail brush — crisp tight opaque silhouette
          const d2 = uNorm * uNorm + lNorm * lNorm;
          if (d2 >= 1.08 * 1.08) continue;
          shapeA = sstep(1.06, 0.68, Math.sqrt(d2));
        }
        if (shapeA <= 0.015) continue;

        const uLat = clamp(uNorm, -1, 1);
        const fIdx = clamp((uLat * 0.5 + 0.5) * (NUM_FIL - 1), 0, NUM_FIL - 1);
        const bIdx = Math.round(fIdx);
        const loadNow = filLoad[bIdx];

        let cov = 0;
        const opFade = opMask ? clamp(opMask[idx], 0, 1) : 1;
        const eFade = edgeFadeAlpha ? clamp(edgeFadeAlpha[idx], 0, 1) : 1;
        if (useSplitFlat) {
          // Razor-crisp opaque matte bristle ribbons — zero hazy airbrush softening!
          cov = clamp(shapeA * dryHairCov * dryToothSkip * pressOp * opFade * eFade, 0, 1);
        } else {
          // Fine synthetic bristle micro-tracks (precomputed per dab for zero-lag phone rendering)
          const bristleVal = dabHairProf[bIdx];

          // Cold-press 300gsm paper tooth interaction
          const tooth = samplePaperTooth(x, y);
          let toothGate = 1.0;
          if (effectiveDry > 0.35) {
            const skipField = tooth * 0.64 + bristleVal * 0.36;
            const gateLow = clamp(effectiveDry * 0.36 * (0.45 + 0.55 * effectiveTooth), 0, 0.46) * smallEdgeRelax;
            toothGate = sstep(gateLow, gateLow + 0.24, skipField);
          } else if (isWash) {
            // Thinned gouache wash settles slightly richer in paper valleys (granulation!)
            toothGate = 0.80 + (1 - tooth) * 0.30 * toothN;
          } else {
            // Creamy melted-ice-cream gouache glides smoothly with a faint paper-tooth edge
            toothGate = 0.88 + tooth * 0.16 * toothN;
          }

          // Subtle bristle edge separation at brush sides
          const sideFactor = sstep(isRound ? 0.72 : 0.54, 1.0, Math.abs(uLat));
          const edgeBreak = sideFactor * (1 - bristleVal) * (0.28 + 0.42 * edgeN) * smallEdgeRelax;
          const loadGate = isWetBlend ? 1.0 : clamp(0.32 + loadNow * 0.82, 0.15, 1.0);
          cov = clamp(
            (shapeA - edgeBreak) * toothGate * loadGate * pressOp * opFade * eFade,
            0,
            1
          );
        }
        if (cov <= 0.015) continue;

        // Current color on brush filament (with exact non-compounding along-stroke evolution)
        let paintR = useStrokeDrift ? dabFilR[bIdx] : filR[bIdx];
        let paintG = useStrokeDrift ? dabFilG[bIdx] : filG[bIdx];
        let paintB = useStrokeDrift ? dabFilB[bIdx] : filB[bIdx];

        const curC = strokeCov[idx];

        // Live underlayer reactivation & Kubelka-Munk wet-on-wet mixing!
        // Dampened by (1 - curC * 0.88) so overlapping dabs inside ONE stroke don't keep pulling up old dark underpaint!
        const baseA = underAlpha[idx];
        const canReactivate = hasSrc && srcRgba && baseA > 0.06 && reactN > 0.01;
        if (canReactivate && srcRgba) {
          const o4 = idx * 4;
          const uR = srcRgba[o4];
          const uG = srcRgba[o4 + 1];
          const uB = srcRgba[o4 + 2];

          const layerFreshness = isWetBlend ? clamp(1 - curC * 0.55, 0.25, 1) : clamp(1 - curC * 0.88, 0.08, 1);
          const reactAmt = clamp(
            reactN * styleReactMul * (0.40 + effFlow * 0.65) * (0.48 + pNorm * 0.62) * baseA * layerFreshness,
            0,
            isWetBlend ? 0.62 : 0.44
          );

          if (reactAmt > 0.01) {
            // Feed reactivated underlayer pigment back into the brush filament reservoir
            const takeW = cov * reactAmt * (isWetBlend ? 0.52 : 0.26);
            absR[bIdx] += uR * takeW;
            absG[bIdx] += uG * takeW;
            absB[bIdx] += uB * takeW;
            absW[bIdx] += takeW;

            // Blend directly on the canvas using Kubelka-Munk pigment mixing (true olive/sage/halftone, zero grey wash!)
            const onCanvasT = isWetBlend
              ? clamp(0.28 + reactAmt * 0.55, 0.18, 0.64)
              : clamp(reactAmt * (1 - chalkN * 0.40), 0, 0.46);
            kmMixRgbInto(paintR, paintG, paintB, uR, uG, uB, onCanvasT);
            paintR = _kmR;
            paintG = _kmG;
            paintB = _kmB;
          }
        }

        // Accumulate onto this stroke's buffer cleanly (without darkening or opaque-clipping!)
        const dabAlpha = clamp(cov * baseBodyOpacity, 0, 1);
        if (curC <= 0.004) {
          strokeR[idx] = paintR;
          strokeG[idx] = paintG;
          strokeB[idx] = paintB;
          strokeCov[idx] = dabAlpha;
        } else {
          // Within the same stroke, creamy gouache unifies cleanly while wet washes build subtle layering
          const blendT = isWash
            ? clamp(dabAlpha * 0.34, 0.04, 0.42)
            : isWetBlend
            ? clamp(dabAlpha * 0.48, 0.08, 0.58)
            : useSplitFlat
            ? clamp(dabAlpha * 0.64, 0.18, 0.85)
            : clamp(dabAlpha * 0.58, 0.12, 0.72);
          kmMixRgbInto(strokeR[idx], strokeG[idx], strokeB[idx], paintR, paintG, paintB, blendT);
          strokeR[idx] = _kmR;
          strokeG[idx] = _kmG;
          strokeB[idx] = _kmB;
          // Smooth over-accumulation matching opaque gouache (crisp matte hairs reach solid density cleanly)
          strokeCov[idx] = isWash
            ? clamp(curC + (1 - curC) * dabAlpha * 0.48, 0, 0.94)
            : useSplitFlat
            ? Math.max(curC, clamp(curC + (1 - curC) * dabAlpha * 0.94, 0, 1))
            : Math.max(curC, clamp(curC + (1 - curC) * dabAlpha * 0.72, 0, 1));
        }
        const waterAdd = cov * (0.25 + effFlow * 0.75);
        if (waterAdd > strokeWater[idx]) strokeWater[idx] = waterAdd;
        if (effectiveDry > strokeDryMask[idx]) strokeDryMask[idx] = effectiveDry;
      }
    }

    // Commit reactivated underlayer pigment into each brush filament with natural carry!
    for (let i = 0; i < NUM_FIL; i++) {
      const aw = absW[i];
      if (aw > 0.004) {
        const avgR = absR[i] / aw;
        const avgG = absG[i] / aw;
        const avgB = absB[i] / aw;
        const carryInertia = isWetBlend ? 0.85 : 1.4;
        const maxFilMix = isWetBlend ? 0.16 : isWash ? 0.08 : isFilbert ? 0.065 : isFlat ? 0.04 : 0.012;
        const mixT = clamp(
          (aw * (0.04 + reactN * 0.14)) / (filLoad[i] * carryInertia + aw + 0.35),
          0.005,
          maxFilMix
        );
        kmMixRgbInto(filR[i], filG[i], filB[i], avgR, avgG, avgB, mixT);
        filR[i] = _kmR;
        filG[i] = _kmG;
        filB[i] = _kmB;
        if (isWetBlend) {
          filLoad[i] = clamp(filLoad[i] + aw * 0.12, 0.25, 0.95);
        }
      }
      // Subtle realistic paint depletion as the stroke travels across paper
      const dep = depleteRate * (isDryTooth ? 0.95 : 0.65 + (1 - effFlow) * 0.7);
      filLoad[i] = clamp(filLoad[i] - dep, isWetBlend ? 0.28 : 0.14, 1.0);
    }
  };

  // Run ordered dabs with dynamic pressure-matched spacing
  if (pathPts.length === 1) {
    const pt = pathPts[0];
    applyDab(pt.x, pt.y, pt.pressure, pt.hasPressure);
  } else {
    for (let i = 0; i < pathPts.length - 1; i++) {
      const p0 = pathPts[i];
      const p1 = pathPts[i + 1];
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.25) {
        ux = dx / dist;
        uy = dy / dist;
      }
      const segR = Math.min(
        calcRadius(p0.pressure, p0.hasPressure),
        calcRadius(p1.pressure, p1.hasPressure)
      );
      const stepSpacing = Math.max(
        useSplitFlat ? 0.38 : !hasRealStrokePts ? 2.5 : 0.75,
        segR * (useSplitFlat ? 0.16 : isFlat ? (!hasRealStrokePts ? 0.42 : 0.24) : !hasRealStrokePts ? 0.54 : 0.32)
      );
      const steps = Math.max(1, Math.ceil(dist / stepSpacing));
      const startS = i === 0 ? 0 : 1;
      for (let s = startS; s <= steps; s++) {
        const t = dist < 0.01 ? 1 : s / steps;
        const sx = p0.x + dx * t;
        const sy = p0.y + dy * t;
        const sp = p0.pressure + (p1.pressure - p0.pressure) * t;
        const hp = p0.hasPressure || p1.hasPressure;
        sArc += dist / steps;
        applyDab(sx, sy, sp, hp);
      }
    }
  }

  if (minDirtyX > maxDirtyX || minDirtyY > maxDirtyY) return out;

  // Matte velvet chalk finish + delicate capillary backrun drying edge (for fluid washes & wet blends!)
  const poolStrength = isWash ? 0.20 * (0.45 + effFlow * 0.55) : isWetBlend ? 0.11 * effFlow : effFlow > 0.65 ? (effFlow - 0.65) * 0.24 : 0;
  const chalkLift = chalkN * 0.032; // Subtle velvety matte gouache drying whisper (never grey!)

  for (let y = minDirtyY; y <= maxDirtyY; y++) {
    const row = y * W;
    const yUp = y > 0 ? y - 1 : 0;
    const yDn = y < H - 1 ? y + 1 : H - 1;
    for (let x = minDirtyX; x <= maxDirtyX; x++) {
      const idx = row + x;
      const cov = strokeCov[idx];
      if (cov <= 0.012) continue;

      let r = strokeR[idx];
      let g = strokeG[idx];
      let b = strokeB[idx];

      // Subtle cold-press matte paper scattering (velvety non-glossy gouache surface!)
      if (texEnabled && toothN > 0.02) {
        const tooth = samplePaperTooth(x, y);
        const microMatte = (tooth - 0.5) * (0.045 + 0.055 * toothN);
        if (microMatte >= 0) {
          r += (252 - r) * microMatte * 0.6;
          g += (250 - g) * microMatte * 0.6;
          b += (245 - b) * microMatte * 0.6;
        } else {
          const dk = 1 + microMatte * 0.72;
          r *= dk;
          g *= dk;
          b *= dk;
        }
      }

      // Delicate capillary backrun drying edge ring on wet/wash strokes
      if (poolStrength > 0.005) {
        const xLt = x > 0 ? x - 1 : 0;
        const xRt = x < W - 1 ? x + 1 : W - 1;
        const avgNeighbor =
          (strokeWater[row + xLt] +
            strokeWater[row + xRt] +
            strokeWater[yUp * W + x] +
            strokeWater[yDn * W + x]) *
          0.25;
        const edgeRing = clamp((strokeWater[idx] - avgNeighbor) * 2.4, 0, 1);
        if (edgeRing > 0.04) {
          const pDk = 1 - edgeRing * poolStrength;
          r *= pDk;
          g *= pDk;
          b *= pDk;
        }
      }

      // Classic designer's gouache velvet-matte drying shift (opaque chalky body, zero washed-out grey)
      if (chalkLift > 0.001 && strokeDryMask[idx] < 0.85) {
        const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
        // Gently lifts deep shadows a whisper while keeping lights crisp & creamy
        const lift = chalkLift * (1 - lum * 0.65);
        r += (242 - r) * lift;
        g += (240 - g) * lift;
        b += (236 - b) * lift;
      }

      const o4 = idx * 4;
      out[o4] = clamp(Math.round(r), 0, 255);
      out[o4 + 1] = clamp(Math.round(g), 0, 255);
      out[o4 + 2] = clamp(Math.round(b), 0, 255);
      out[o4 + 3] = clamp(Math.round(cov * 255), 0, 255);
    }
  }

  return out;
}






