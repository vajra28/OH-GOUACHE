import {
  getCanvasTextureProfile,
  samplePaperToothInv,
} from './paperTexture';

export interface CanvasDirtyRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CanvasReliefField {
  W: number;
  H: number;
  empty: boolean;
  bx0: number;
  by0: number;
  bw: number;
  bh: number;
  baseRgba: Uint8ClampedArray;
  height: Float32Array;
  dhdx: Float32Array;
  dhdy: Float32Array;
  gloss: Uint8Array;
  relief: Uint8Array;
}

export interface CanvasWetLightOptions {
  angleDeg?: number;
  reachPct?: number;
  intensityPct?: number;
  lightX?: number;
  lightY?: number;
  specTightness?: number;
  shadowStrength?: number;
  heightStrength?: number;
  outRgba?: Uint8ClampedArray;
  dirtyRect?: CanvasDirtyRect;
  baseInitialized?: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function sstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2(x: number, y: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177) | 0;
  n = (n ^ (n >>> 16)) >>> 0;
  return n / 2147483647.5 - 1;
}

function periodicSmoothNoise(x: number, y: number, period: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((iy % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const sx = seed * 37;
  const sy = seed * 73;
  const a = hash2(x0 + sx, y0 + sy) * 0.5 + 0.5;
  const b = hash2(x1 + sx, y0 + sy) * 0.5 + 0.5;
  const c = hash2(x0 + sx, y1 + sy) * 0.5 + 0.5;
  const d = hash2(x1 + sx, y1 + sy) * 0.5 + 0.5;
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// Seamless 256x256 fine woven linen canvas tooth (purely micro-scale thread texture, no medium lumps)
const WEAVE_TILE = 256;
const WEAVE_MASK = WEAVE_TILE - 1;
const CANVAS_WEAVE = new Float32Array(WEAVE_TILE * WEAVE_TILE);

// Two coprime seamless multi-octave varnish sheen tiles (256 & 251 -> repeats only every 64,256px)
const GLOSS_TILE_A = 256;
const GLOSS_MASK_A = GLOSS_TILE_A - 1;
const GLOSS_FIELD_A = new Float32Array(GLOSS_TILE_A * GLOSS_TILE_A);

const GLOSS_TILE_B = 251;
const GLOSS_FIELD_B = new Float32Array(GLOSS_TILE_B * GLOSS_TILE_B);

// Precomputed e^(-u) LUT over [0, 12] for fast studio spot falloff
const EXP_LUT_MAX = 12;
const EXP_LUT_STEPS = 2048;
const EXP_LUT_SCALE = (EXP_LUT_STEPS - 1) / EXP_LUT_MAX;
const EXP_NEG_LUT = new Float32Array(EXP_LUT_STEPS);

// Cached specular power LUT for Math.pow(nDotH, specExp)
const SPEC_LUT_STEPS = 2048;
const SPEC_LUT_LAST = SPEC_LUT_STEPS - 1;
let cachedSpecExp = -1;
const cachedSpecLut = new Float32Array(SPEC_LUT_STEPS);

function getSpecPowerLut(specExp: number): Float32Array {
  if (Math.abs(specExp - cachedSpecExp) > 1e-4) {
    cachedSpecExp = specExp;
    const invLast = 1 / SPEC_LUT_LAST;
    for (let i = 0; i < SPEC_LUT_STEPS; i++) {
      cachedSpecLut[i] = Math.pow(i * invLast, specExp);
    }
  }
  return cachedSpecLut;
}

{
  const twoPi = Math.PI * 2;
  for (let y = 0; y < WEAVE_TILE; y++) {
    for (let x = 0; x < WEAVE_TILE; x++) {
      const threadJitter =
        (periodicSmoothNoise((x / WEAVE_TILE) * 16, (y / WEAVE_TILE) * 16, 16, 11) - 0.5) * 0.9;
      const slubX = periodicSmoothNoise((x / WEAVE_TILE) * 64, (y / WEAVE_TILE) * 16, 64, 23);
      const slubY = periodicSmoothNoise((x / WEAVE_TILE) * 16, (y / WEAVE_TILE) * 64, 64, 31);
      const warp = Math.cos((x / WEAVE_TILE) * twoPi * 56 + threadJitter);
      const weft = Math.cos((y / WEAVE_TILE) * twoPi * 56 - threadJitter * 0.85);
      const tooth = (warp * 0.52 + weft * 0.48) * (0.65 + 0.35 * slubX) + warp * weft * 0.25 * slubY;
      const micro = hash2(x, y) * 0.12;
      CANVAS_WEAVE[y * WEAVE_TILE + x] = tooth * 0.55 + micro;

      const fA1 = periodicSmoothNoise((x / GLOSS_TILE_A) * 4, (y / GLOSS_TILE_A) * 4, 4, 41);
      const fA2 = periodicSmoothNoise((x / GLOSS_TILE_A) * 8, (y / GLOSS_TILE_A) * 8, 8, 53);
      const fA3 = periodicSmoothNoise((x / GLOSS_TILE_A) * 16, (y / GLOSS_TILE_A) * 16, 16, 67);
      GLOSS_FIELD_A[y * GLOSS_TILE_A + x] = fA1 * 0.52 + fA2 * 0.32 + fA3 * 0.16;
    }
  }

  for (let y = 0; y < GLOSS_TILE_B; y++) {
    for (let x = 0; x < GLOSS_TILE_B; x++) {
      const fB1 = periodicSmoothNoise((x / GLOSS_TILE_B) * 5, (y / GLOSS_TILE_B) * 5, 5, 79);
      const fB2 = periodicSmoothNoise((x / GLOSS_TILE_B) * 11, (y / GLOSS_TILE_B) * 11, 11, 97);
      const fB3 = periodicSmoothNoise((x / GLOSS_TILE_B) * 23, (y / GLOSS_TILE_B) * 23, 23, 113);
      GLOSS_FIELD_B[y * GLOSS_TILE_B + x] = fB1 * 0.54 + fB2 * 0.3 + fB3 * 0.16;
    }
  }

  for (let i = 0; i < EXP_LUT_STEPS; i++) {
    EXP_NEG_LUT[i] = Math.exp(-i / EXP_LUT_SCALE);
  }
}

interface ReliefScratchPool {
  capacity: number;
  widthCap: number;
  alphaBuf: Float32Array;
  lumBuf: Float32Array;
  rBuf: Float32Array;
  gBuf: Float32Array;
  bBuf: Float32Array;
  blurA2: Float32Array;
  blurA14: Float32Array;
  blurLum2: Float32Array;
  blurLum10: Float32Array;
  blurR4: Float32Array;
  blurG4: Float32Array;
  blurB4: Float32Array;
  tmpBuf: Float32Array;
  colSum: Float32Array;
}

let reliefPool: ReliefScratchPool | null = null;

function getReliefScratch(count: number, w: number): ReliefScratchPool {
  if (!reliefPool || reliefPool.capacity < count || reliefPool.widthCap < w) {
    const cap = Math.max(count, reliefPool ? reliefPool.capacity * 2 : 0);
    const wCap = Math.max(w, reliefPool ? reliefPool.widthCap * 2 : 0);
    if (!reliefPool || reliefPool.capacity < count) {
      reliefPool = {
        capacity: cap,
        widthCap: wCap,
        alphaBuf: new Float32Array(cap),
        lumBuf: new Float32Array(cap),
        rBuf: new Float32Array(cap),
        gBuf: new Float32Array(cap),
        bBuf: new Float32Array(cap),
        blurA2: new Float32Array(cap),
        blurA14: new Float32Array(cap),
        blurLum2: new Float32Array(cap),
        blurLum10: new Float32Array(cap),
        blurR4: new Float32Array(cap),
        blurG4: new Float32Array(cap),
        blurB4: new Float32Array(cap),
        tmpBuf: new Float32Array(cap),
        colSum: new Float32Array(wCap),
      };
    } else {
      reliefPool.widthCap = wCap;
      reliefPool.colSum = new Float32Array(wCap);
    }
  }
  return reliefPool;
}

function boxBlur2D(
  src: Float32Array,
  dst: Float32Array,
  tmp: Float32Array,
  colSum: Float32Array,
  w: number,
  h: number,
  r: number
): void {
  const invDenom = 1 / (r * 2 + 1);
  // Horizontal sliding pass (sequential row-major access)
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let k = -r; k <= r; k++) {
      const kx = k < 0 ? 0 : k >= w ? w - 1 : k;
      sum += src[row + kx];
    }
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum * invDenom;
      const outX = x - r;
      const inX = x + r + 1;
      sum += src[row + (inX >= w ? w - 1 : inX)] - src[row + (outX < 0 ? 0 : outX)];
    }
  }

  // Vertical sliding pass in row-major order via colSum (eliminates cache thrashing on wide canvases)
  colSum.fill(0, 0, w);
  for (let k = -r; k <= r; k++) {
    const ky = k < 0 ? 0 : k >= h ? h - 1 : k;
    const tRow = ky * w;
    for (let x = 0; x < w; x++) {
      colSum[x] += tmp[tRow + x];
    }
  }
  const hM1 = h - 1;
  for (let y = 0; y < h; y++) {
    const dRow = y * w;
    const outY = y - r;
    const inY = y + r + 1;
    const outRow = (outY < 0 ? 0 : outY) * w;
    const inRow = (inY >= h ? hM1 : inY) * w;
    for (let x = 0; x < w; x++) {
      const s = colSum[x];
      dst[dRow + x] = s * invDenom;
      colSum[x] = s + tmp[inRow + x] - tmp[outRow + x];
    }
  }
}

const BLUR_MAX_R = 14;
const GRAD_R = 3;
const SHADE_PAD = 24;
const READ_PAD = SHADE_PAD + GRAD_R + BLUR_MAX_R + 4; // 45px

export function getCanvasReliefPatchReadRect(
  dirty: CanvasDirtyRect,
  W: number,
  H: number
): CanvasDirtyRect {
  const dx0 = clamp(Math.floor(dirty.x), 0, Math.max(0, W - 1));
  const dy0 = clamp(Math.floor(dirty.y), 0, Math.max(0, H - 1));
  const dx1 = clamp(Math.ceil(dirty.x + dirty.w) - 1, dx0, Math.max(0, W - 1));
  const dy1 = clamp(Math.ceil(dirty.y + dirty.h) - 1, dy0, Math.max(0, H - 1));
  const rx0 = Math.max(0, dx0 - READ_PAD);
  const ry0 = Math.max(0, dy0 - READ_PAD);
  const rx1 = Math.min(W - 1, dx1 + READ_PAD);
  const ry1 = Math.min(H - 1, dy1 + READ_PAD);
  return {
    x: rx0,
    y: ry0,
    w: rx1 - rx0 + 1,
    h: ry1 - ry0 + 1,
  };
}

/**
 * Evaluates volumetric relief scalar fields (height, gloss, relief) for `[ux0..ux1] x [uy0..uy1]`
 * inside local blur buffers spanning `[rx0..rx0+rw-1] x [ry0..ry0+rh-1]` and writes directly
 * into global `(W x H)` field arrays, then updates `dhdx` / `dhdy` over `[gx0..gx1] x [gy0..gy1]`.
 */
function populateReliefFromBlurredRegion(
  pool: ReliefScratchPool,
  rx0: number,
  ry0: number,
  rw: number,
  ux0: number,
  uy0: number,
  ux1: number,
  uy1: number,
  gx0: number,
  gy0: number,
  gx1: number,
  gy1: number,
  W: number,
  H: number,
  height: Float32Array,
  dhdx: Float32Array,
  dhdy: Float32Array,
  gloss: Uint8Array,
  relief: Uint8Array,
  canvasTextureScale: number,
  canvasTextureEnabled: boolean,
  wetPaper: boolean
): void {
  const {
    alphaBuf,
    lumBuf,
    rBuf,
    gBuf,
    bBuf,
    blurA2,
    blurA14,
    blurLum2,
    blurLum10,
    blurR4,
    blurG4,
    blurB4,
  } = pool;

  const texProf = getCanvasTextureProfile(canvasTextureEnabled);
  const texScale = clamp(Number.isFinite(canvasTextureScale) ? canvasTextureScale : 100, 35, 300);
  const paperReliefGain = canvasTextureEnabled ? 0.056 * texProf.reliefScale : 0;
  // Disable periodic 256px cosine weave grid so thick oil strokes never show tiled cross-hatch shadows on Retina iPads.
  const weaveGain = 0;
  const wetMod = wetPaper ? 0.6 : 1;
  const paperCrestGain = canvasTextureEnabled ? 0.095 * texProf.reliefScale : 0;

  // Hoist paper sampler parameters cleanly outside per-pixel loops
  const useColdPress = canvasTextureEnabled;
  const invPaperScale = useColdPress ? 100 / texScale : 1;

  const gxBStart = ux0 % GLOSS_TILE_B;
  const lxStart = ux0 - rx0;
  const lxEnd = ux1 - rx0;

  for (let gy = uy0; gy <= uy1; gy++) {
    const ly = gy - ry0;
    const lRow = ly * rw;
    const gRow = gy * W;
    const wy = (gy & WEAVE_MASK) * WEAVE_TILE;
    const gyA = (gy & GLOSS_MASK_A) * GLOSS_TILE_A;
    const gyB = (gy % GLOSS_TILE_B) * GLOSS_TILE_B;
    let gxB = gxBStart;

    for (let lx = lxStart; lx <= lxEnd; lx++) {
      const li = lRow + lx;
      const gx = rx0 + lx;
      const gi = gRow + gx;
      const a = alphaBuf[li];

      if (a <= 0.016) {
        height[gi] = 0;
        gloss[gi] = 0;
        relief[gi] = 0;
        if (++gxB === GLOSS_TILE_B) gxB = 0;
        continue;
      }

      const ba2 = blurA2[li];
      const ba14 = blurA14[li];
      const lum = lumBuf[li];
      const bl2 = blurLum2[li];
      const bl10 = blurLum10[li];

      const dR = rBuf[li] - blurR4[li];
      const dG = gBuf[li] - blurG4[li];
      const dB = bBuf[li] - blurB4[li];
      const chromaStep = Math.sqrt(dR * dR + dG * dG + dB * dB);

      const weave = weaveGain !== 0 ? CANVAS_WEAVE[wy + (gx & WEAVE_MASK)] : 0;
      const paperSample = samplePaperToothInv(gx, gy, invPaperScale, useColdPress);
      const paperH = paperSample - 0.5;

      const nPool =
        GLOSS_FIELD_A[gyA + (gx & GLOSS_MASK_A)] * 0.56 + GLOSS_FIELD_B[gyB + gxB] * 0.44;
      if (++gxB === GLOSS_TILE_B) gxB = 0;

      const broadDome = sstep(0.04, 0.94, ba14);
      const rimStep =
        Math.max(0, ba2 - ba14 * 0.72) * 0.54 + Math.max(0, a - ba2 * 0.78) * 0.44;
      const strokeSlab = clamp(broadDome * 0.8 + rimStep, 0, 1.32);

      let lumRidge = (lum - bl2) * 3.0;
      if (lumRidge < -0.68) lumRidge = -0.68;
      else if (lumRidge > 0.68) lumRidge = 0.68;

      let broadWave = (bl2 - bl10) * 1.65;
      if (broadWave < -0.44) broadWave = -0.44;
      else if (broadWave > 0.44) broadWave = 0.44;

      const hueRidge = Math.min(0.72, chromaStep * 1.12);
      const borderLip = Math.max(0, a - ba14 * 0.8);

      const body = sstep(0.04, 0.86, a) * (0.64 + bl10 * 0.16);
      const valleyDamp = 1 - broadDome * 0.62 * sstep(0.62, 0.98, a);
      const paperMod = paperH * paperReliefGain * valleyDamp * wetMod;
      const hRaw =
        (strokeSlab * (body + lumRidge * 0.86 + broadWave * 0.66 + hueRidge * 0.6 + rimStep * 0.28) +
          weave * weaveGain * (0.45 + 0.55 * broadDome) +
          paperMod) *
        sstep(0.02, 0.3, a);
      height[gi] = hRaw < 0 ? 0 : hRaw > 2.2 ? 2.2 : hRaw;

      const absLum = lumRidge < 0 ? -lumRidge : lumRidge;
      const absBroad = broadWave < 0 ? -broadWave : broadWave;
      const crestStrength = clamp(
        absLum * 1.2 +
          absBroad * 0.75 +
          hueRidge * 1.05 +
          borderLip * 1.25 +
          (paperCrestGain > 0 && paperH > 0 ? paperH * paperCrestGain * valleyDamp : 0),
        0,
        1
      );
      const rel01 =
        sstep(0.05, 0.82, a) *
        clamp(0.38 + crestStrength * 0.46 + broadDome * 0.16, 0, 1);
      relief[gi] = rel01 * 255;

      const wetBoost = wetPaper ? 0.12 * (1 - clamp(a * 0.45, 0, 0.45)) : 0;
      const gVal =
        sstep(0.08, 0.66, a) *
        clamp(0.58 + 0.18 * nPool + 0.24 * crestStrength + wetBoost, 0, 1);
      gloss[gi] = gVal * 255;
    }
  }

  const reliefScale = 3.55;
  const wm1 = W - 1;
  const hm1 = H - 1;
  const wm3 = W - 3;
  const hm3 = H - 3;

  for (let gy = gy0; gy <= gy1; gy++) {
    const gRow = gy * W;
    const lRow = (gy - ry0) * rw;
    const u1 = (gy > 0 ? gy - 1 : 0) * W;
    const d1 = (gy < hm1 ? gy + 1 : hm1) * W;
    const u3 = (gy > 2 ? gy - 3 : 0) * W;
    const d3 = (gy <= hm3 ? gy + 3 : hm1) * W;

    for (let gx = gx0; gx <= gx1; gx++) {
      const gi = gRow + gx;
      if (alphaBuf[lRow + (gx - rx0)] <= 0.016) {
        dhdx[gi] = 0;
        dhdy[gi] = 0;
        continue;
      }
      const hC = height[gi];
      const hL1 = gx > 0 ? height[gi - 1] : hC * 0.35;
      const hR1 = gx < wm1 ? height[gi + 1] : hC * 0.35;
      const hU1 = height[u1 + gx];
      const hD1 = height[d1 + gx];

      const hL3 = gx > 2 ? height[gi - 3] : hC * 0.25;
      const hR3 = gx <= wm3 ? height[gi + 3] : hC * 0.25;
      const hU3 = height[u3 + gx];
      const hD3 = height[d3 + gx];

      dhdx[gi] = ((hL1 - hR1) * 0.58 + (hL3 - hR3) * 0.42) * reliefScale;
      dhdy[gi] = ((hU1 - hD1) * 0.58 + (hU3 - hD3) * 0.42) * reliefScale;
    }
  }
}

/**
 * Builds a volumetric 3D painterly impasto height field, horizontal height gradients, gloss, and
 * relief mask from ANY painted canvas composite so 3D studio spot lighting, directional cast shadows,
 * specular tightness, and height strength can update interactively at 60fps.
 */
export function buildCanvasReliefField(
  srcRgba: Uint8ClampedArray,
  W: number,
  H: number,
  canvasTextureScale = 100,
  canvasTextureEnabled = true,
  wetPaper = false,
  reuseField?: CanvasReliefField | null
): CanvasReliefField {
  const totalPx = W * H;
  const canReuse =
    Boolean(reuseField) &&
    reuseField!.W === W &&
    reuseField!.H === H &&
    reuseField!.height.length === totalPx;

  const baseRgba = canReuse ? reuseField!.baseRgba : new Uint8ClampedArray(totalPx * 4);
  baseRgba.set(srcRgba);

  const height = canReuse ? reuseField!.height : new Float32Array(totalPx);
  const dhdx = canReuse ? reuseField!.dhdx : new Float32Array(totalPx);
  const dhdy = canReuse ? reuseField!.dhdy : new Float32Array(totalPx);
  const gloss = canReuse ? reuseField!.gloss : new Uint8Array(totalPx);
  const relief = canReuse ? reuseField!.relief : new Uint8Array(totalPx);

  if (canReuse && !reuseField!.empty) {
    const obx0 = clamp(reuseField!.bx0, 0, W - 1);
    const oby0 = clamp(reuseField!.by0, 0, H - 1);
    const obx1 = clamp(reuseField!.bx0 + reuseField!.bw, obx0, W);
    const oby1 = clamp(reuseField!.by0 + reuseField!.bh, oby0, H);
    if (obx0 === 0 && oby0 === 0 && obx1 === W && oby1 === H) {
      height.fill(0);
      dhdx.fill(0);
      dhdy.fill(0);
      gloss.fill(0);
      relief.fill(0);
    } else {
      for (let gy = oby0; gy < oby1; gy++) {
        const start = gy * W + obx0;
        const end = gy * W + obx1;
        height.fill(0, start, end);
        dhdx.fill(0, start, end);
        dhdy.fill(0, start, end);
        gloss.fill(0, start, end);
        relief.fill(0, start, end);
      }
    }
  }

  let minX = W;
  let minY = H;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < H; y++) {
    const row4 = y * W * 4;
    for (let x = 0; x < W; x++) {
      if (srcRgba[row4 + x * 4 + 3] > 4) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return {
      W,
      H,
      empty: true,
      bx0: 0,
      by0: 0,
      bw: 0,
      bh: 0,
      baseRgba,
      height,
      dhdx,
      dhdy,
      gloss,
      relief,
    };
  }

  const bx0 = Math.max(0, minX - 18);
  const by0 = Math.max(0, minY - 18);
  const bx1 = Math.min(W - 1, maxX + 18);
  const by1 = Math.min(H - 1, maxY + 18);
  const bw = bx1 - bx0 + 1;
  const bh = by1 - by0 + 1;
  const count = bw * bh;

  const pool = getReliefScratch(count, bw);
  const {
    alphaBuf,
    lumBuf,
    rBuf,
    gBuf,
    bBuf,
    blurA2,
    blurA14,
    blurLum2,
    blurLum10,
    blurR4,
    blurG4,
    blurB4,
    tmpBuf,
    colSum,
  } = pool;

  const inv255 = 1 / 255;
  for (let ly = 0; ly < bh; ly++) {
    const gy = by0 + ly;
    const gRow4 = gy * W * 4;
    const lRow = ly * bw;
    for (let lx = 0; lx < bw; lx++) {
      const o4 = gRow4 + (bx0 + lx) * 4;
      const idx = lRow + lx;
      const a = srcRgba[o4 + 3] * inv255;
      alphaBuf[idx] = a;
      if (a > 0.015) {
        const r = srcRgba[o4] * inv255;
        const g = srcRgba[o4 + 1] * inv255;
        const b = srcRgba[o4 + 2] * inv255;
        rBuf[idx] = r;
        gBuf[idx] = g;
        bBuf[idx] = b;
        lumBuf[idx] = 0.299 * r + 0.587 * g + 0.114 * b;
      } else {
        rBuf[idx] = 0;
        gBuf[idx] = 0;
        bBuf[idx] = 0;
        lumBuf[idx] = 0;
      }
    }
  }

  boxBlur2D(alphaBuf, blurA2, tmpBuf, colSum, bw, bh, 2);
  boxBlur2D(alphaBuf, blurA14, tmpBuf, colSum, bw, bh, 14);
  boxBlur2D(lumBuf, blurLum2, tmpBuf, colSum, bw, bh, 2);
  boxBlur2D(lumBuf, blurLum10, tmpBuf, colSum, bw, bh, 10);
  boxBlur2D(rBuf, blurR4, tmpBuf, colSum, bw, bh, 4);
  boxBlur2D(gBuf, blurG4, tmpBuf, colSum, bw, bh, 4);
  boxBlur2D(bBuf, blurB4, tmpBuf, colSum, bw, bh, 4);

  populateReliefFromBlurredRegion(
    pool,
    bx0,
    by0,
    bw,
    bx0,
    by0,
    bx1,
    by1,
    bx0,
    by0,
    bx1,
    by1,
    W,
    H,
    height,
    dhdx,
    dhdy,
    gloss,
    relief,
    canvasTextureScale,
    canvasTextureEnabled,
    wetPaper
  );

  return {
    W,
    H,
    empty: false,
    bx0,
    by0,
    bw,
    bh,
    baseRgba,
    height,
    dhdx,
    dhdy,
    gloss,
    relief,
  };
}

/**
 * Incrementally updates `field` in place from a small composited `patchRgba` spanning `[rx0..rx0+rw-1, ry0..ry0+rh-1]`
 * around the modified stroke bounds `[dx0..dx0+dw-1, dy0..dy0+dh-1]`, returning the padded shading dirty rect.
 */
export function updateCanvasReliefPatch(
  field: CanvasReliefField,
  patchRgba: Uint8ClampedArray,
  rx0: number,
  ry0: number,
  rw: number,
  rh: number,
  dx0: number,
  dy0: number,
  dw: number,
  dh: number,
  canvasTextureScale = 100,
  canvasTextureEnabled = true,
  wetPaper = false
): CanvasDirtyRect | null {
  if (rw <= 0 || rh <= 0 || dw <= 0 || dh <= 0) return null;
  const { W, H, baseRgba, height, dhdx, dhdy, gloss, relief } = field;
  const rx1 = rx0 + rw - 1;
  const ry1 = ry0 + rh - 1;
  const cdx0 = clamp(Math.floor(dx0), 0, W - 1);
  const cdy0 = clamp(Math.floor(dy0), 0, H - 1);
  const cdx1 = clamp(Math.ceil(dx0 + dw) - 1, cdx0, W - 1);
  const cdy1 = clamp(Math.ceil(dy0 + dh) - 1, cdy0, H - 1);

  // Sync updated RGBA inside the dirty bounds into baseRgba and track local painted bounds
  let pMinX = W;
  let pMinY = H;
  let pMaxX = -1;
  let pMaxY = -1;
  const rowCopyLen = (cdx1 - cdx0 + 1) * 4;
  for (let gy = cdy0; gy <= cdy1; gy++) {
    const pRow4 = ((gy - ry0) * rw + (cdx0 - rx0)) * 4;
    const gRow4 = (gy * W + cdx0) * 4;
    baseRgba.set(patchRgba.subarray(pRow4, pRow4 + rowCopyLen), gRow4);
    for (let gx = cdx0; gx <= cdx1; gx++) {
      if (patchRgba[pRow4 + (gx - cdx0) * 4 + 3] > 4) {
        if (gx < pMinX) pMinX = gx;
        if (gx > pMaxX) pMaxX = gx;
        if (gy < pMinY) pMinY = gy;
        if (gy > pMaxY) pMaxY = gy;
      }
    }
  }

  const ux0 = rx0 === 0 ? 0 : rx0 + BLUR_MAX_R;
  const uy0 = ry0 === 0 ? 0 : ry0 + BLUR_MAX_R;
  const ux1 = rx1 === W - 1 ? W - 1 : rx1 - BLUR_MAX_R;
  const uy1 = ry1 === H - 1 ? H - 1 : ry1 - BLUR_MAX_R;

  const gx0 = ux0 === 0 ? 0 : ux0 + GRAD_R;
  const gy0 = uy0 === 0 ? 0 : uy0 + GRAD_R;
  const gx1 = ux1 === W - 1 ? W - 1 : ux1 - GRAD_R;
  const gy1 = uy1 === H - 1 ? H - 1 : uy1 - GRAD_R;

  const sx0 = clamp(Math.max(gx0, cdx0 - SHADE_PAD), 0, W - 1);
  const sy0 = clamp(Math.max(gy0, cdy0 - SHADE_PAD), 0, H - 1);
  const sx1 = clamp(Math.min(gx1, cdx1 + SHADE_PAD), sx0, W - 1);
  const sy1 = clamp(Math.min(gy1, cdy1 + SHADE_PAD), sy0, H - 1);

  if (pMaxX < pMinX) {
    // Check if the dirty patch wiped out the entire existing painted bounding box (e.g. Clear / big Erase)
    if (
      !field.empty &&
      cdx0 <= field.bx0 &&
      cdy0 <= field.by0 &&
      cdx1 >= field.bx0 + field.bw - 1 &&
      cdy1 >= field.by0 + field.bh - 1
    ) {
      field.empty = true;
      field.bx0 = 0;
      field.by0 = 0;
      field.bw = 0;
      field.bh = 0;
      for (let gy = sy0; gy <= sy1; gy++) {
        const start = gy * W + sx0;
        const end = gy * W + sx1 + 1;
        height.fill(0, start, end);
        dhdx.fill(0, start, end);
        dhdy.fill(0, start, end);
        gloss.fill(0, start, end);
        relief.fill(0, start, end);
      }
      return { x: sx0, y: sy0, w: sx1 - sx0 + 1, h: sy1 - sy0 + 1 };
    }
    if (field.empty) {
      return null;
    }
  } else {
    const nbx0 = Math.max(0, pMinX - 18);
    const nby0 = Math.max(0, pMinY - 18);
    const nbx1 = Math.min(W - 1, pMaxX + 18);
    const nby1 = Math.min(H - 1, pMaxY + 18);
    if (field.empty) {
      field.empty = false;
      field.bx0 = nbx0;
      field.by0 = nby0;
      field.bw = nbx1 - nbx0 + 1;
      field.bh = nby1 - nby0 + 1;
    } else {
      const obx1 = field.bx0 + field.bw - 1;
      const oby1 = field.by0 + field.bh - 1;
      const ubx0 = Math.min(field.bx0, nbx0);
      const uby0 = Math.min(field.by0, nby0);
      const ubx1 = Math.max(obx1, nbx1);
      const uby1 = Math.max(oby1, nby1);
      field.bx0 = ubx0;
      field.by0 = uby0;
      field.bw = ubx1 - ubx0 + 1;
      field.bh = uby1 - uby0 + 1;
    }
  }

  const count = rw * rh;
  const pool = getReliefScratch(count, rw);
  const {
    alphaBuf,
    lumBuf,
    rBuf,
    gBuf,
    bBuf,
    blurA2,
    blurA14,
    blurLum2,
    blurLum10,
    blurR4,
    blurG4,
    blurB4,
    tmpBuf,
    colSum,
  } = pool;

  const inv255 = 1 / 255;
  for (let ly = 0; ly < rh; ly++) {
    const pRow4 = ly * rw * 4;
    const lRow = ly * rw;
    for (let lx = 0; lx < rw; lx++) {
      const o4 = pRow4 + lx * 4;
      const idx = lRow + lx;
      const a = patchRgba[o4 + 3] * inv255;
      alphaBuf[idx] = a;
      if (a > 0.015) {
        const r = patchRgba[o4] * inv255;
        const g = patchRgba[o4 + 1] * inv255;
        const b = patchRgba[o4 + 2] * inv255;
        rBuf[idx] = r;
        gBuf[idx] = g;
        bBuf[idx] = b;
        lumBuf[idx] = 0.299 * r + 0.587 * g + 0.114 * b;
      } else {
        rBuf[idx] = 0;
        gBuf[idx] = 0;
        bBuf[idx] = 0;
        lumBuf[idx] = 0;
      }
    }
  }

  boxBlur2D(alphaBuf, blurA2, tmpBuf, colSum, rw, rh, 2);
  boxBlur2D(alphaBuf, blurA14, tmpBuf, colSum, rw, rh, 14);
  boxBlur2D(lumBuf, blurLum2, tmpBuf, colSum, rw, rh, 2);
  boxBlur2D(lumBuf, blurLum10, tmpBuf, colSum, rw, rh, 10);
  boxBlur2D(rBuf, blurR4, tmpBuf, colSum, rw, rh, 4);
  boxBlur2D(gBuf, blurG4, tmpBuf, colSum, rw, rh, 4);
  boxBlur2D(bBuf, blurB4, tmpBuf, colSum, rw, rh, 4);

  populateReliefFromBlurredRegion(
    pool,
    rx0,
    ry0,
    rw,
    ux0,
    uy0,
    ux1,
    uy1,
    gx0,
    gy0,
    gx1,
    gy1,
    W,
    H,
    height,
    dhdx,
    dhdy,
    gloss,
    relief,
    canvasTextureScale,
    canvasTextureEnabled,
    wetPaper
  );

  return {
    x: sx0,
    y: sy0,
    w: sx1 - sx0 + 1,
    h: sy1 - sy0 + 1,
  };
}

/**
 * Applies a 3D volumetric studio lamp spotlight (positioned at `(lightX%, lightY%)`) over sculpted
 * paint relief: concentrated beam hotspot + soft diffused falloff, height-aware directional & cast
 * shadows (`shadowStrength`), configurable `specTightness`, `reachPct` (`Light Size`), `heightStrength`,
 * and `intensityPct` (`Light Intensity`). Supports optional `dirtyRect` to shade only a local region.
 */
export function applyCanvasWetLight(
  field: CanvasReliefField,
  optionsOrAngle: CanvasWetLightOptions | number = -45,
  reachPctArg = 54,
  outRgbaArg?: Uint8ClampedArray,
  intensityPctArg = 100
): Uint8ClampedArray {
  const opts: CanvasWetLightOptions =
    typeof optionsOrAngle === 'number'
      ? {
          angleDeg: optionsOrAngle,
          reachPct: reachPctArg,
          outRgba: outRgbaArg,
          intensityPct: intensityPctArg,
        }
      : optionsOrAngle;

  const base = field.baseRgba;
  const canReuseOut = Boolean(opts.outRgba && opts.outRgba.length === base.length);
  const out = canReuseOut ? opts.outRgba! : new Uint8ClampedArray(base.length);

  const { W, H, bx0, by0, bw, bh, height, dhdx, dhdy, gloss, relief } = field;
  const dr = canReuseOut ? opts.dirtyRect : undefined;

  if (dr) {
    const sx0 = clamp(Math.floor(dr.x), 0, W - 1);
    const sy0 = clamp(Math.floor(dr.y), 0, H - 1);
    const sx1 = clamp(Math.ceil(dr.x + dr.w) - 1, sx0, W - 1);
    const sy1 = clamp(Math.ceil(dr.y + dr.h) - 1, sy0, H - 1);
    const rowLen = (sx1 - sx0 + 1) * 4;
    for (let gy = sy0; gy <= sy1; gy++) {
      const off = (gy * W + sx0) * 4;
      out.set(base.subarray(off, off + rowLen), off);
    }
    if (field.empty) return out;
  } else {
    if (!opts.baseInitialized || !canReuseOut) {
      out.set(base);
    }
    if (field.empty) return out;
  }

  const intensityPct = Number.isFinite(opts.intensityPct) ? opts.intensityPct! : 100;
  const intMul = clamp(intensityPct / 100, 0, 2.5);
  const heightStrength = Number.isFinite(opts.heightStrength) ? opts.heightStrength! : 100;
  const heightMul = clamp(heightStrength / 100, 0, 2.25);
  const shadowStrength = Number.isFinite(opts.shadowStrength) ? opts.shadowStrength! : 75;
  const shadowK = clamp(shadowStrength / 100, 0, 1);
  const specTightness = Number.isFinite(opts.specTightness) ? opts.specTightness! : 38;
  const tightNorm = clamp((specTightness - 5) / 95, 0, 1);
  const reachPct = clamp(Number.isFinite(opts.reachPct) ? opts.reachPct! : 54, 10, 100);
  const sizeNorm = (reachPct - 10) / 90;

  if (intMul <= 0.004 && shadowK <= 0.004) {
    if (!dr && opts.baseInitialized && canReuseOut) {
      const rowLen = bw * 4;
      for (let gy = by0; gy < by0 + bh; gy++) {
        const off = (gy * W + bx0) * 4;
        out.set(base.subarray(off, off + rowLen), off);
      }
    }
    return out;
  }

  const rawAngle = Number.isFinite(opts.angleDeg) ? opts.angleDeg! : -45;
  const angleRad = (clamp(rawAngle, -90, 90) * Math.PI) / 180;
  const lightX = clamp(
    Number.isFinite(opts.lightX) ? opts.lightX! : 50 + Math.sin(angleRad) * 28,
    0,
    100
  );
  const lightY = clamp(
    Number.isFinite(opts.lightY) ? opts.lightY! : 50 - Math.cos(angleRad) * 28,
    0,
    100
  );

  const LPx = (lightX / 100) * Math.max(1, W - 1);
  const LPy = (lightY / 100) * Math.max(1, H - 1);
  const maxDim = Math.max(W, H, 64);

  // Lamp altitude and beam radii controlled by Light Size (`reachPct`)
  const LPz = maxDim * (0.2 + sizeNorm * 0.34);
  const spotRadius = maxDim * (0.13 + sizeNorm * 0.33);
  const diffRadius = maxDim * (0.42 + sizeNorm * 1.12);
  const spotExpK = (1.65 / (spotRadius * spotRadius)) * EXP_LUT_SCALE;
  const invDiffR2 = 2.15 / (diffRadius * diffRadius);

  // Specular exponent maps 5..100 -> broad wet satin (12) to pin-sharp studio lamp glint (220)
  const specExp = 12 + tightNorm * tightNorm * 208;
  const specLut = getSpecPowerLut(specExp);
  const specCap = clamp(intMul <= 1 ? 0.91 * intMul : 0.91 + (intMul - 1) * 0.06, 0, 0.98);
  const heightZScale = 28 * heightMul;
  const inv255 = 1 / 255;

  const doCastShadow = shadowK > 0.01 && heightMul > 0.02;
  const bx1 = bx0 + bw - 1;
  const by1 = by0 + bh - 1;
  const baseShadowSlope = 0.032 * (0.85 + sizeNorm * 0.35);
  const slope1Bias = 2.5 * baseShadowSlope;
  const slope2Bias = 6 * baseShadowSlope;
  const slope3Bias = 11 * baseShadowSlope;
  const slope4Bias = 17 * baseShadowSlope;
  const spotK0 = 1 - tightNorm * 0.68;

  const loopX0 = dr ? Math.max(bx0, clamp(Math.floor(dr.x), 0, W - 1)) : bx0;
  const loopY0 = dr ? Math.max(by0, clamp(Math.floor(dr.y), 0, H - 1)) : by0;
  const loopX1 = dr ? Math.min(bx1, clamp(Math.ceil(dr.x + dr.w) - 1, 0, W - 1)) : bx1;
  const loopY1 = dr ? Math.min(by1, clamp(Math.ceil(dr.y + dr.h) - 1, 0, H - 1)) : by1;

  for (let gy = loopY0; gy <= loopY1; gy++) {
    const gRow = gy * W;
    const gRow4 = gRow * 4;
    const dyL = LPy - gy;
    const dyL2 = dyL * dyL;

    for (let gx = loopX0; gx <= loopX1; gx++) {
      const gx4 = gRow4 + gx * 4;
      const alpha = base[gx4 + 3];
      if (alpha <= 4) continue;

      const i = gRow + gx;
      const dxL = LPx - gx;
      const d2Sq = dxL * dxL + dyL2;

      const hC = height[i];
      const dzL = LPz - hC * heightZScale;
      const invD3 = 1 / Math.sqrt(d2Sq + dzL * dzL);
      const lVecX = dxL * invD3;
      const lVecY = dyL * invD3;
      const lVecZ = dzL * invD3;

      // Focused studio spot beam + soft surrounding diffused light falloff (LUT accelerated)
      const expIdxF = d2Sq * spotExpK;
      const expIdx = expIdxF | 0;
      const spot = expIdx >= EXP_LUT_STEPS ? 0 : EXP_NEG_LUT[expIdx];
      const diff = 1 / (1 + d2Sq * invDiffR2);
      const beamEnergy = (spot * 0.78 + diff * 0.42) * intMul;

      // Dynamic normal scaled by Height Strength
      const sx = dhdx[i] * heightMul;
      const sy = dhdy[i] * heightMul;
      const invN = 1 / Math.sqrt(sx * sx + sy * sy + 1);
      const nxi = sx * invN;
      const nyi = sy * invN;
      const nzi = invN;

      const nDotL = nxi * lVecX + nyi * lVecY + nzi * lVecZ;

      // Blinn-Phong half-vector H = normalize(L + (0,0,1)) using exact identity |L + Z|^2 = 2 + 2*lVecZ
      const hZ0 = lVecZ + 1;
      const invHalf = 1 / Math.sqrt(2 + 2 * lVecZ);
      const hVecX = lVecX * invHalf;
      const hVecY = lVecY * invHalf;
      const hVecZ = hZ0 * invHalf;
      const nDotH = clamp(nxi * hVecX + nyi * hVecY + nzi * hVecZ, 0, 1);

      const rel = relief[i] * inv255;
      const g = gloss[i] * inv255;

      // Directional 3D relief cast shadows along the ray toward the lamp
      let castShadow = 0;
      if (doCastShadow) {
        const invD2 = d2Sq > 1 ? 1 / Math.sqrt(d2Sq) : 0;
        const ux2 = dxL * invD2;
        const uy2 = dyL * invD2;

        let sx1 = (gx + ux2 * 2.5) | 0;
        let sy1 = (gy + uy2 * 2.5) | 0;
        if (sx1 < bx0) sx1 = bx0;
        else if (sx1 > bx1) sx1 = bx1;
        if (sy1 < by0) sy1 = by0;
        else if (sy1 > by1) sy1 = by1;
        const occ1 = ((height[sy1 * W + sx1] - hC) * heightMul - slope1Bias) * 1.75;

        let sx2 = (gx + ux2 * 6) | 0;
        let sy2 = (gy + uy2 * 6) | 0;
        if (sx2 < bx0) sx2 = bx0;
        else if (sx2 > bx1) sx2 = bx1;
        if (sy2 < by0) sy2 = by0;
        else if (sy2 > by1) sy2 = by1;
        const occ2 = ((height[sy2 * W + sx2] - hC) * heightMul - slope2Bias) * 1.5;

        let sx3 = (gx + ux2 * 11) | 0;
        let sy3 = (gy + uy2 * 11) | 0;
        if (sx3 < bx0) sx3 = bx0;
        else if (sx3 > bx1) sx3 = bx1;
        if (sy3 < by0) sy3 = by0;
        else if (sy3 > by1) sy3 = by1;
        const occ3 = ((height[sy3 * W + sx3] - hC) * heightMul - slope3Bias) * 1.25;

        let sx4 = (gx + ux2 * 17) | 0;
        let sy4 = (gy + uy2 * 17) | 0;
        if (sx4 < bx0) sx4 = bx0;
        else if (sx4 > bx1) sx4 = bx1;
        if (sy4 < by0) sy4 = by0;
        else if (sy4 > by1) sy4 = by1;
        const occ4 = ((height[sy4 * W + sx4] - hC) * heightMul - slope4Bias) * 1.05;

        const maxOcc = Math.max(0, occ1, occ2 * 0.9, occ3 * 0.78, occ4 * 0.64);
        castShadow = clamp(maxOcc * (0.45 + 0.55 * diff) * shadowK, 0, 0.85);
      }

      const slopeDelta = nDotL - lVecZ;
      const litSlope =
        slopeDelta >= 0
          ? Math.min(0.28, slopeDelta * (0.58 + 0.35 * spot)) * (0.35 + 0.65 * intMul)
          : Math.max(-0.34, slopeDelta * 0.78 * (0.35 + 0.65 * shadowK));

      const spotPoolFactor = 1 - shadowK * 0.2 * (1 - clamp(diff * 0.85 + spot * 0.5, 0, 1));
      const beamLift = beamEnergy * 0.085 * (0.36 + 0.64 * rel);
      const shadowMul = 1 - castShadow * 0.44;
      const shade = clamp(
        (spotPoolFactor + beamEnergy * litSlope * (0.45 + 0.55 * rel) + beamLift) * shadowMul,
        0.32,
        1.38
      );

      // Wet studio specular: exact integer power for 9 + smooth LUT for specExp
      const lutF = nDotH * SPEC_LUT_LAST;
      const lutI = lutF | 0;
      const nDotHPow =
        lutI >= SPEC_LUT_LAST
          ? 1
          : specLut[lutI] + (specLut[lutI + 1] - specLut[lutI]) * (lutF - lutI);

      const n2 = nDotH * nDotH;
      const n4 = n2 * n2;
      const nDotHBroad = n4 * n4 * nDotH;

      const unoccluded = 1 - castShadow * 0.78;
      const broadSheen =
        (0.03 + 0.145 * spot) * diff * nDotHBroad * spotK0 * (0.45 + 0.55 * g);
      const ridgeSpec =
        nDotHPow * (0.32 + 0.88 * rel) * (0.35 + 0.65 * g) * (0.28 + 0.98 * spot + 0.44 * diff);

      let spec = (broadSheen + ridgeSpec) * intMul * unoccluded;
      if (spec > specCap) spec = specCap;

      const r0 = base[gx4] * shade;
      const g0 = base[gx4 + 1] * shade;
      const b0 = base[gx4 + 2] * shade;

      out[gx4] = r0 + (255 - r0) * spec;
      out[gx4 + 1] = g0 + (251 - g0) * spec;
      out[gx4 + 2] = b0 + (243 - b0) * spec;
      out[gx4 + 3] = alpha;
    }
  }

  return out;
}
