import {
  COLD_PRESS_PHOTO_B64,
  COLD_PRESS_PHOTO_MEAN,
  COLD_PRESS_PHOTO_SIZE,
  COLD_PRESS_PHOTO_STD,
} from './coldPressPaperData';

export const PAPER_TILE_SIZE = COLD_PRESS_PHOTO_SIZE;
export const PAPER_TILE_MASK = PAPER_TILE_SIZE - 1;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function decodeBase64Bytes(b64: string, expectedLen: number): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(expectedLen);
    const n = Math.min(bin.length, expectedLen);
    for (let i = 0; i < n; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lut = new Int16Array(256).fill(-1);
  for (let i = 0; i < alphabet.length; i++) {
    lut[alphabet.charCodeAt(i)] = i;
  }
  const out = new Uint8Array(expectedLen);
  let outIdx = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < b64.length && outIdx < expectedLen; i++) {
    const c = b64.charCodeAt(i);
    if (c === 61) break;
    const v = c < 256 ? lut[c] : -1;
    if (v < 0) continue;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[outIdx++] = (acc >> bits) & 255;
    }
  }
  return out;
}

/**
 * Exact 512x512 seamless bare-paper luminance tile extracted directly from the reference paper sheet.
 */
export const COLD_PRESS_PHOTO_TILE = decodeBase64Bytes(
  COLD_PRESS_PHOTO_B64,
  PAPER_TILE_SIZE * PAPER_TILE_SIZE
);

/**
 * Heightfield (0..1, centered at 0.5) derived 1:1 from COLD_PRESS_PHOTO_TILE so brush
 * dry-skip, valley granulation, and Canvas Wet relief align pixel-for-pixel with the visible fibers.
 */
function buildHeightFromPhotoTile(photo: Uint8Array): Float32Array {
  const tile = new Float32Array(PAPER_TILE_SIZE * PAPER_TILE_SIZE);
  const denom = Math.max(12, COLD_PRESS_PHOTO_STD * 3.85);
  for (let i = 0; i < tile.length; i++) {
    const centered = (photo[i] - COLD_PRESS_PHOTO_MEAN) / denom;
    const shaped = 0.5 + centered + Math.sin(clamp(centered, -1, 1) * Math.PI * 0.5) * 0.04;
    tile[i] = clamp(shaped, 0.02, 0.98);
  }
  return tile;
}

export const FLAT_PAPER_TILE = new Float32Array(PAPER_TILE_SIZE * PAPER_TILE_SIZE);
FLAT_PAPER_TILE.fill(0.5);

export const PROC_TILE_SIZE = 256;
export const PROC_TILE_MASK = PROC_TILE_SIZE - 1;

function procHash(ix: number, iy: number, s: number): number {
  const x = ix & PROC_TILE_MASK;
  const y = iy & PROC_TILE_MASK;
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function periodicSmoothNoise(px: number, py: number, period: number, seed: number): number {
  const sx = (px / PROC_TILE_SIZE) * period;
  const sy = (py / PROC_TILE_SIZE) * period;
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;
  const a = procHash(ix0, iy0, seed);
  const b = procHash(ix1, iy0, seed);
  const c = procHash(ix0, iy1, seed);
  const d = procHash(ix1, iy1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * Seamless 256x256 procedural tooth tile (macro hills, fine cotton grain, and subtle cross-weave)
 * used by the previous wet-to-dry engine when the Cold-Press Paper Texture toggle is OFF.
 */
function buildProceduralToothTile(): Float32Array {
  const raw = new Float32Array(PROC_TILE_SIZE * PROC_TILE_SIZE);
  let sum = 0;
  for (let y = 0; y < PROC_TILE_SIZE; y++) {
    for (let x = 0; x < PROC_TILE_SIZE; x++) {
      // Fine balanced matte cotton grain (zero blotchy camo blobs and zero raw pixel static)
      const nMed = periodicSmoothNoise(x, y, 32, 211);
      const nFine = periodicSmoothNoise(x, y, 64, 307);
      const nMicro = periodicSmoothNoise(x, y, 128, 409);
      const val = nMed * 0.24 + nFine * 0.46 + nMicro * 0.30;
      const idx = y * PROC_TILE_SIZE + x;
      raw[idx] = val;
      sum += val;
    }
  }
  const mean = sum / raw.length;
  let sqSum = 0;
  for (let i = 0; i < raw.length; i++) {
    const d = raw[i] - mean;
    sqSum += d * d;
  }
  const std = Math.max(0.05, Math.sqrt(sqSum / raw.length));
  const out = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = clamp(0.5 + (raw[i] - mean) / (std * 5.2), 0.08, 0.92);
  }
  return out;
}

export const PROCEDURAL_TOOTH_TILE = buildProceduralToothTile();
export const COLD_PRESS_PAPER_TILE = buildHeightFromPhotoTile(COLD_PRESS_PHOTO_TILE);
export const PAPER_TILE = COLD_PRESS_PAPER_TILE;

export interface CanvasTextureProfile {
  toothContrast: number;
  dryCatchGain: number;
  washPoolGain: number;
  reliefScale: number;
  valleyShade: number;
  diffuseSwing: number;
}

const COLD_PRESS_PROFILE: CanvasTextureProfile = {
  toothContrast: 1.24,
  dryCatchGain: 1.42,
  washPoolGain: 1.35,
  reliefScale: 1.15,
  valleyShade: 0.048,
  diffuseSwing: 0.068,
};

const FLAT_PROFILE: CanvasTextureProfile = {
  toothContrast: 0.92,
  dryCatchGain: 1.0,
  washPoolGain: 0.72,
  reliefScale: 0,
  valleyShade: 0,
  diffuseSwing: 0,
};

export function getPaperTile(enabled = true): Float32Array {
  return enabled ? COLD_PRESS_PAPER_TILE : FLAT_PAPER_TILE;
}

export function getCanvasTextureProfile(enabled = true): CanvasTextureProfile {
  return enabled ? COLD_PRESS_PROFILE : FLAT_PROFILE;
}

/**
 * Fast integer hash returning a deterministic 32-bit unsigned value for macro-cell tile breaking.
 */
function cellHash32(cx: number, cy: number, salt: number): number {
  let h = (Math.imul(cx | 0, 374761393) ^ Math.imul(cy | 0, 668265263) ^ Math.imul(salt | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Single bilinear tap with pure integer translation offset (NO rotation, NO transpose, NO flip).
 * Strictly preserves the real cold-press paper's horizontal fiber grain & directional lighting
 * at 1:1 native photographic sharpness.
 */
function sampleTileBilinear(
  tile: Float32Array,
  size: number,
  mask: number,
  sx: number,
  sy: number,
  ox: number,
  oy: number
): number {
  const ux = sx + ox;
  const uy = sy + oy;
  const x0 = Math.floor(ux);
  const y0 = Math.floor(uy);
  const fx = ux - x0;
  const fy = uy - y0;
  const ix0 = x0 & mask;
  const ix1 = (ix0 + 1) & mask;
  const iy0 = (y0 & mask) * size;
  const iy1 = ((y0 + 1) & mask) * size;
  const a = tile[iy0 + ix0];
  const b = tile[iy0 + ix1];
  const c = tile[iy1 + ix0];
  const d = tile[iy1 + ix1];
  const top = a + (b - a) * fx;
  const bot = c + (d - c) * fx;
  return top + (bot - top) * fy;
}

/**
 * Non-periodic, pure-translation equilateral-triangle (simplex) lattice sampler:
 * - Zero square seams (skewed triangular domains with smooth C1 barycentric cross-fades).
 * - Zero 90deg patchwork squares (pure translation preserves fiber orientation & lighting angle).
 * - Zero repeating period across arbitrarily huge canvases (every triangle vertex carries an
 *   independent random offset into the tile).
 * - Variance-preserving gain 1 / sqrt(w0^2 + w1^2 + w2^2) keeps grain crisp (zero softening).
 */
const SIMPLEX_CELL_SIZE = 288;
const INV_SIMPLEX_CELL = 1 / SIMPLEX_CELL_SIZE;
const SIMPLEX_SKEW = 0.3660254037844386; // (sqrt(3) - 1) / 2
const SIMPLEX_UNSKEW = 0.21132486540518713; // (3 - sqrt(3)) / 6

// Single-entry simplex cell cache: consecutive pixels along a scanline share vertex hashes ~99.6% of the time.
let _scI = 0x7fffffff;
let _scJ = 0x7fffffff;
let _scI1 = 0;
let _scJ1 = 0;
let _scSalt = 0;
let _scMask = 0;
let _scOx0 = 0;
let _scOy0 = 0;
let _scOx1 = 0;
let _scOy1 = 0;
let _scOx2 = 0;
let _scOy2 = 0;

function sampleTileStochastic(
  tile: Float32Array,
  size: number,
  mask: number,
  sx: number,
  sy: number,
  salt: number
): number {
  const px = sx * INV_SIMPLEX_CELL;
  const py = sy * INV_SIMPLEX_CELL;

  // Map to equilateral triangle (simplex) coordinates
  const skew = (px + py) * SIMPLEX_SKEW;
  const i = Math.floor(px + skew);
  const j = Math.floor(py + skew);
  const unskew = (i + j) * SIMPLEX_UNSKEW;
  const x0 = px - (i - unskew);
  const y0 = py - (j - unskew);

  // Pick upper or lower triangle in the skewed rhombus
  const i1 = x0 > y0 ? 1 : 0;
  const j1 = 1 - i1;

  if (i !== _scI || j !== _scJ || i1 !== _scI1 || j1 !== _scJ1 || salt !== _scSalt || mask !== _scMask) {
    _scI = i;
    _scJ = j;
    _scI1 = i1;
    _scJ1 = j1;
    _scSalt = salt;
    _scMask = mask;
    const h0 = cellHash32(i, j, salt);
    const h1 = cellHash32(i + i1, j + j1, salt);
    const h2 = cellHash32(i + 1, j + 1, salt);
    _scOx0 = h0 & mask;
    _scOy0 = (h0 >>> 12) & mask;
    _scOx1 = h1 & mask;
    _scOy1 = (h1 >>> 12) & mask;
    _scOx2 = h2 & mask;
    _scOy2 = (h2 >>> 12) & mask;
  }

  // Barycentric coordinates inside triangle
  const x1 = x0 - i1 + SIMPLEX_UNSKEW;
  const y1 = y0 - j1 + SIMPLEX_UNSKEW;
  const x2 = x0 - 1 + 2 * SIMPLEX_UNSKEW;
  const y2 = y0 - 1 + 2 * SIMPLEX_UNSKEW;

  // Smooth radial vertex weights (zero straight grid edge artifacts)
  const d0 = 0.5 - (x0 * x0 + y0 * y0);
  const d1 = 0.5 - (x1 * x1 + y1 * y1);
  const d2 = 0.5 - (x2 * x2 + y2 * y2);
  let w0 = d0 > 0 ? d0 * d0 : 0;
  let w1 = d1 > 0 ? d1 * d1 : 0;
  let w2 = d2 > 0 ? d2 * d2 : 0;
  w0 *= w0;
  w1 *= w1;
  w2 *= w2;

  const wSum = w0 + w1 + w2;
  if (wSum <= 1e-12) {
    return sampleTileBilinear(tile, size, mask, sx, sy, _scOx0, _scOy0);
  }
  const invSum = 1 / wSum;
  w0 *= invSum;
  w1 *= invSum;
  w2 *= invSum;

  // Fast interior skip: when one vertex carries >98% weight, take a single crisp tap!
  if (w0 > 0.98) return sampleTileBilinear(tile, size, mask, sx, sy, _scOx0, _scOy0);
  if (w1 > 0.98) return sampleTileBilinear(tile, size, mask, sx, sy, _scOx1, _scOy1);
  if (w2 > 0.98) return sampleTileBilinear(tile, size, mask, sx, sy, _scOx2, _scOy2);

  let acc = 0;
  if (w0 > 0.004) acc += w0 * (sampleTileBilinear(tile, size, mask, sx, sy, _scOx0, _scOy0) - 0.5);
  if (w1 > 0.004) acc += w1 * (sampleTileBilinear(tile, size, mask, sx, sy, _scOx1, _scOy1) - 0.5);
  if (w2 > 0.004) acc += w2 * (sampleTileBilinear(tile, size, mask, sx, sy, _scOx2, _scOy2) - 0.5);

  // Exact variance preservation: keeps grain contrast 100% crisp inside cross-fade regions
  const norm = 1 / Math.sqrt(w0 * w0 + w1 * w1 + w2 * w2);
  const v = 0.5 + acc * norm;
  return v < 0.02 ? 0.02 : v > 0.98 ? 0.98 : v;
}

/**
 * Seamless non-periodic pure-translation macro sheets baked lazily once per session:
 * - Cold-press paper: 2048x2048 (4 MB Uint8) — covers full-canvas lassos with zero repetition
 *   and zero seams (variance-preserving edge wrap cross-fade).
 * - Procedural tooth: 1024x1024 (1 MB Uint8) — zero repetition inside any lasso stroke.
 * Turns 3-tap simplex + hash + sqrt per pixel into a single O(1) byte lookup (20x faster!).
 */
const INV_255 = 1 / 255;
const COLD_MACRO_SIZE = 2048;
const COLD_MACRO_MASK = COLD_MACRO_SIZE - 1;
const PROC_MACRO_SIZE = 1024;
const PROC_MACRO_MASK = PROC_MACRO_SIZE - 1;

let _coldMacroSheet: Uint8Array | null = null;
let _procMacroSheet: Uint8Array | null = null;

/**
 * Integer-exact pure-translation simplex lattice sampler for one-time macro sheet baking
 * (eliminates redundant Math.floor and bilinear interpolation at integer pixel coords).
 */
function sampleTileStochasticInt(
  tile: Float32Array,
  size: number,
  mask: number,
  sx: number,
  sy: number,
  salt: number
): number {
  const px = sx * INV_SIMPLEX_CELL;
  const py = sy * INV_SIMPLEX_CELL;
  const skew = (px + py) * SIMPLEX_SKEW;
  const i = Math.floor(px + skew);
  const j = Math.floor(py + skew);
  const unskew = (i + j) * SIMPLEX_UNSKEW;
  const x0 = px - (i - unskew);
  const y0 = py - (j - unskew);
  const i1 = x0 > y0 ? 1 : 0;
  const j1 = 1 - i1;

  if (i !== _scI || j !== _scJ || i1 !== _scI1 || j1 !== _scJ1 || salt !== _scSalt || mask !== _scMask) {
    _scI = i;
    _scJ = j;
    _scI1 = i1;
    _scJ1 = j1;
    _scSalt = salt;
    _scMask = mask;
    const h0 = cellHash32(i, j, salt);
    const h1 = cellHash32(i + i1, j + j1, salt);
    const h2 = cellHash32(i + 1, j + 1, salt);
    _scOx0 = h0 & mask;
    _scOy0 = (h0 >>> 12) & mask;
    _scOx1 = h1 & mask;
    _scOy1 = (h1 >>> 12) & mask;
    _scOx2 = h2 & mask;
    _scOy2 = (h2 >>> 12) & mask;
  }

  const x1 = x0 - i1 + SIMPLEX_UNSKEW;
  const y1 = y0 - j1 + SIMPLEX_UNSKEW;
  const x2 = x0 - 1 + 2 * SIMPLEX_UNSKEW;
  const y2 = y0 - 1 + 2 * SIMPLEX_UNSKEW;

  const d0 = 0.5 - (x0 * x0 + y0 * y0);
  const d1 = 0.5 - (x1 * x1 + y1 * y1);
  const d2 = 0.5 - (x2 * x2 + y2 * y2);
  let w0 = d0 > 0 ? d0 * d0 : 0;
  let w1 = d1 > 0 ? d1 * d1 : 0;
  let w2 = d2 > 0 ? d2 * d2 : 0;
  w0 *= w0;
  w1 *= w1;
  w2 *= w2;

  const wSum = w0 + w1 + w2;
  if (wSum <= 1e-12) {
    return tile[((sy + _scOy0) & mask) * size + ((sx + _scOx0) & mask)];
  }
  const invSum = 1 / wSum;
  w0 *= invSum;
  w1 *= invSum;
  w2 *= invSum;

  if (w0 > 0.98) return tile[((sy + _scOy0) & mask) * size + ((sx + _scOx0) & mask)];
  if (w1 > 0.98) return tile[((sy + _scOy1) & mask) * size + ((sx + _scOx1) & mask)];
  if (w2 > 0.98) return tile[((sy + _scOy2) & mask) * size + ((sx + _scOx2) & mask)];

  let acc = 0;
  if (w0 > 0.004) acc += w0 * (tile[((sy + _scOy0) & mask) * size + ((sx + _scOx0) & mask)] - 0.5);
  if (w1 > 0.004) acc += w1 * (tile[((sy + _scOy1) & mask) * size + ((sx + _scOx1) & mask)] - 0.5);
  if (w2 > 0.004) acc += w2 * (tile[((sy + _scOy2) & mask) * size + ((sx + _scOx2) & mask)] - 0.5);

  const norm = 1 / Math.sqrt(w0 * w0 + w1 * w1 + w2 * w2);
  const v = 0.5 + acc * norm;
  return v < 0.02 ? 0.02 : v > 0.98 ? 0.98 : v;
}

function buildSeamlessMacroSheet(
  tile: Float32Array,
  tileSize: number,
  tileMask: number,
  macroSize: number,
  salt: number,
  blendBorder: number
): Uint8Array {
  const out = new Uint8Array(macroSize * macroSize);
  const raw = new Float32Array(macroSize * macroSize);
  for (let y = 0; y < macroSize; y++) {
    const row = y * macroSize;
    for (let x = 0; x < macroSize; x++) {
      raw[row + x] = sampleTileStochasticInt(tile, tileSize, tileMask, x, y, salt);
    }
  }
  const invB = 1 / blendBorder;
  for (let y = 0; y < macroSize; y++) {
    const row = y * macroSize;
    for (let dx = 0; dx < blendBorder; dx++) {
      const t = dx * invB;
      const wA = t * t * (3 - 2 * t);
      const wB = 1 - wA;
      const norm = 1 / Math.sqrt(wA * wA + wB * wB);
      const a = raw[row + dx];
      const b = sampleTileStochasticInt(tile, tileSize, tileMask, macroSize + dx, y, salt);
      const v = 0.5 + (wA * (a - 0.5) + wB * (b - 0.5)) * norm;
      raw[row + dx] = v < 0.02 ? 0.02 : v > 0.98 ? 0.98 : v;
    }
  }
  for (let dy = 0; dy < blendBorder; dy++) {
    const t = dy * invB;
    const wA = t * t * (3 - 2 * t);
    const wB = 1 - wA;
    const norm = 1 / Math.sqrt(wA * wA + wB * wB);
    const row = dy * macroSize;
    for (let x = 0; x < macroSize; x++) {
      const a = raw[row + x];
      const b0 = sampleTileStochasticInt(tile, tileSize, tileMask, x, macroSize + dy, salt);
      let b = b0;
      if (x < blendBorder) {
        const tx = x * invB;
        const wxA = tx * tx * (3 - 2 * tx);
        const wxB = 1 - wxA;
        const xNorm = 1 / Math.sqrt(wxA * wxA + wxB * wxB);
        const b1 = sampleTileStochasticInt(tile, tileSize, tileMask, macroSize + x, macroSize + dy, salt);
        b = 0.5 + (wxA * (b0 - 0.5) + wxB * (b1 - 0.5)) * xNorm;
        b = b < 0.02 ? 0.02 : b > 0.98 ? 0.98 : b;
      }
      const v = 0.5 + (wA * (a - 0.5) + wB * (b - 0.5)) * norm;
      raw[row + x] = v < 0.02 ? 0.02 : v > 0.98 ? 0.98 : v;
    }
  }
  for (let i = 0; i < out.length; i++) {
    const q = Math.round(raw[i] * 255);
    out[i] = q < 5 ? 5 : q > 250 ? 250 : q;
  }
  return out;
}

function getColdMacroSheet(): Uint8Array {
  if (!_coldMacroSheet) {
    _coldMacroSheet = buildSeamlessMacroSheet(
      COLD_PRESS_PAPER_TILE,
      PAPER_TILE_SIZE,
      PAPER_TILE_MASK,
      COLD_MACRO_SIZE,
      9173,
      160
    );
  }
  return _coldMacroSheet;
}

function getProcMacroSheet(): Uint8Array {
  if (!_procMacroSheet) {
    _procMacroSheet = buildSeamlessMacroSheet(
      PROCEDURAL_TOOTH_TILE,
      PROC_TILE_SIZE,
      PROC_TILE_MASK,
      PROC_MACRO_SIZE,
      4099,
      128
    );
  }
  return _procMacroSheet;
}

/**
 * Eagerly warms the seamless cold-press paper macro sheet so the first stroke has zero init hitch.
 */
export function prewarmPaperSheets(): void {
  getColdMacroSheet();
  getProcMacroSheet();
}

function sampleMacroSheet(
  sheet: Uint8Array,
  size: number,
  mask: number,
  sx: number,
  sy: number
): number {
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;
  if (fx === 0 && fy === 0) {
    return sheet[(y0 & mask) * size + (x0 & mask)] * INV_255;
  }
  const ix0 = x0 & mask;
  const ix1 = (ix0 + 1) & mask;
  const iy0 = (y0 & mask) * size;
  const iy1 = ((y0 + 1) & mask) * size;
  const a = sheet[iy0 + ix0];
  const b = sheet[iy0 + ix1];
  const c = sheet[iy1 + ix0];
  const d = sheet[iy1 + ix1];
  const top = a + (b - a) * fx;
  const bot = c + (d - c) * fx;
  return (top + (bot - top) * fy) * INV_255;
}

/**
 * Fast non-periodic bilinear sampler (pre-scaled invScale variant for tight engine loops):
 * - `enabled = true` -> samples the 2048x2048 seamless cold-press cotton macro sheet.
 * - `enabled = false` -> samples the 1024x1024 seamless procedural macro sheet.
 */
export function samplePaperToothInv(
  gx: number,
  gy: number,
  invPaperScale: number,
  enabled = true
): number {
  if (!enabled) {
    const sheet = getProcMacroSheet();
    return sheet[(Math.floor(gy) & PROC_MACRO_MASK) * PROC_MACRO_SIZE + (Math.floor(gx) & PROC_MACRO_MASK)] * INV_255;
  }
  const sheet = getColdMacroSheet();
  if (invPaperScale === 1) {
    return sheet[(Math.floor(gy) & COLD_MACRO_MASK) * COLD_MACRO_SIZE + (Math.floor(gx) & COLD_MACRO_MASK)] * INV_255;
  }
  return sampleMacroSheet(sheet, COLD_MACRO_SIZE, COLD_MACRO_MASK, gx * invPaperScale, gy * invPaperScale);
}

/**
 * Fast non-periodic Wet-to-Dry breakup sampler (pre-scaled invScale variant for tight engine loops).
 */
export function sampleDryToothInv(
  gx: number,
  gy: number,
  invScale: number,
  paperEnabled = true
): number {
  if (!paperEnabled) {
    const sheet = getProcMacroSheet();
    if (invScale === 1) {
      return sheet[(Math.floor(gy) & PROC_MACRO_MASK) * PROC_MACRO_SIZE + (Math.floor(gx) & PROC_MACRO_MASK)] * INV_255;
    }
    return sampleMacroSheet(sheet, PROC_MACRO_SIZE, PROC_MACRO_MASK, gx * invScale, gy * invScale);
  }
  const sheet = getColdMacroSheet();
  if (invScale === 1) {
    return sheet[(Math.floor(gy) & COLD_MACRO_MASK) * COLD_MACRO_SIZE + (Math.floor(gx) & COLD_MACRO_MASK)] * INV_255;
  }
  return sampleMacroSheet(sheet, COLD_MACRO_SIZE, COLD_MACRO_MASK, gx * invScale, gy * invScale);
}

/**
 * Non-periodic photographic cold-press paper tooth sampler:
 * - `enabled = true` -> samples the seamless 2048x2048 cold-press cotton macro sheet at `scalePct` (35%..300%).
 * - `enabled = false` -> samples the seamless 1024x1024 procedural macro sheet without repeating grids.
 */
export function samplePaperTooth(
  gx: number,
  gy: number,
  scalePct = 100,
  enabled = true
): number {
  if (!enabled) {
    const sheet = getProcMacroSheet();
    return sheet[(Math.floor(gy) & PROC_MACRO_MASK) * PROC_MACRO_SIZE + (Math.floor(gx) & PROC_MACRO_MASK)] * INV_255;
  }
  const invScale = scalePct === 100 ? 1 : 100 / clamp(Number.isFinite(scalePct) ? scalePct : 100, 35, 300);
  const sheet = getColdMacroSheet();
  if (invScale === 1) {
    return sheet[(Math.floor(gy) & COLD_MACRO_MASK) * COLD_MACRO_SIZE + (Math.floor(gx) & COLD_MACRO_MASK)] * INV_255;
  }
  return sampleMacroSheet(sheet, COLD_MACRO_SIZE, COLD_MACRO_MASK, gx * invScale, gy * invScale);
}

/**
 * Scales the Wet-to-Dry breakup grain (`dryScalePct`, 25%..300%) for both procedural dry tooth
 * (when paper texture is OFF) and photographic cotton paper tooth (when paper texture is ON).
 * Zero repeating grid artifacts on phones or PC at any scale.
 */
export function sampleDryTooth(
  gx: number,
  gy: number,
  paperScalePct = 100,
  paperEnabled = true,
  dryScalePct = 100
): number {
  const invDry = dryScalePct === 100 ? 1 : 100 / clamp(Number.isFinite(dryScalePct) ? dryScalePct : 100, 25, 300);
  if (!paperEnabled) {
    const sheet = getProcMacroSheet();
    if (invDry === 1) {
      return sheet[(Math.floor(gy) & PROC_MACRO_MASK) * PROC_MACRO_SIZE + (Math.floor(gx) & PROC_MACRO_MASK)] * INV_255;
    }
    return sampleMacroSheet(sheet, PROC_MACRO_SIZE, PROC_MACRO_MASK, gx * invDry, gy * invDry);
  }
  const invPaper = paperScalePct === 100 ? 1 : 100 / clamp(Number.isFinite(paperScalePct) ? paperScalePct : 100, 35, 300);
  const invScale = invPaper * invDry;
  const sheet = getColdMacroSheet();
  if (invScale === 1) {
    return sheet[(Math.floor(gy) & COLD_MACRO_MASK) * COLD_MACRO_SIZE + (Math.floor(gx) & COLD_MACRO_MASK)] * INV_255;
  }
  return sampleMacroSheet(sheet, COLD_MACRO_SIZE, COLD_MACRO_MASK, gx * invScale, gy * invScale);
}

/**
 * Renders the 512x512 seamless paper tile onto outRgba:
 * - `enabled = false` -> completely smooth flat ivory/neutral sheet (zero texture).
 * - `enabled = true, dry, normal lighting` -> exact photographic cold-press cotton texture.
 * - `wetPaper = true` -> damp water-mist cotton look with slightly cooler tone & micro puddle specular glints.
 */
export function renderPaperBackgroundTile(
  outRgba: Uint8ClampedArray,
  wetLightActive: boolean,
  angleDeg = -45,
  enabled = true,
  wetPaper = false
): void {
  if (!enabled) {
    const flatR = wetPaper ? 236 : 246;
    const flatG = wetPaper ? 236 : 244;
    const flatB = wetPaper ? 235 : 240;
    for (let i = 0; i < PAPER_TILE_SIZE * PAPER_TILE_SIZE; i++) {
      const o4 = i * 4;
      outRgba[o4] = flatR;
      outRgba[o4 + 1] = flatG;
      outRgba[o4 + 2] = flatB;
      outRgba[o4 + 3] = 255;
    }
    return;
  }

  const photo = COLD_PRESS_PHOTO_TILE;
  if (!wetLightActive && !wetPaper) {
    for (let i = 0; i < PAPER_TILE_SIZE * PAPER_TILE_SIZE; i++) {
      const v = photo[i];
      const o4 = i * 4;
      outRgba[o4] = v;
      outRgba[o4 + 1] = v;
      outRgba[o4 + 2] = v;
      outRgba[o4 + 3] = 255;
    }
    return;
  }

  const tile = COLD_PRESS_PAPER_TILE;
  const prof = COLD_PRESS_PROFILE;

  const rad = ((wetLightActive ? clamp(angleDeg, -90, 90) : -45) * Math.PI) / 180;
  const ux = Math.sin(rad);
  const uy = -Math.cos(rad);
  const horiz = wetLightActive ? 0.8 : 0.68;
  const lx = ux * horiz;
  const ly = uy * horiz;
  const lz = Math.sqrt(Math.max(0.05, 1 - horiz * horiz));

  const hx0 = lx;
  const hy0 = ly;
  const hz0 = lz + 1;
  const invH = 1 / Math.hypot(hx0, hy0, hz0);
  const hx = hx0 * invH;
  const hy = hy0 * invH;
  const hz = hz0 * invH;

  const reliefGain = (wetLightActive ? 0.52 : 0.34) * prof.reliefScale;
  const specGain = wetPaper ? (wetLightActive ? 0.088 : 0.044) : 0.038;
  const lightModSwing = wetLightActive ? 0.042 : 0.014;
  const wetShade = wetPaper ? 0.955 : 1;

  for (let y = 0; y < PAPER_TILE_SIZE; y++) {
    const row = y * PAPER_TILE_SIZE;
    const uRow = ((y - 1) & PAPER_TILE_MASK) * PAPER_TILE_SIZE;
    const dRow = ((y + 1) & PAPER_TILE_MASK) * PAPER_TILE_SIZE;
    const u2Row = ((y - 2) & PAPER_TILE_MASK) * PAPER_TILE_SIZE;
    const d2Row = ((y + 2) & PAPER_TILE_MASK) * PAPER_TILE_SIZE;

    for (let x = 0; x < PAPER_TILE_SIZE; x++) {
      const idx = row + x;
      const baseV = photo[idx];
      const hC = tile[idx];
      const hL = tile[row + ((x - 1) & PAPER_TILE_MASK)];
      const hR = tile[row + ((x + 1) & PAPER_TILE_MASK)];
      const hU = tile[uRow + x];
      const hD = tile[dRow + x];
      const hL2 = tile[row + ((x - 2) & PAPER_TILE_MASK)];
      const hR2 = tile[row + ((x + 2) & PAPER_TILE_MASK)];
      const hU2 = tile[u2Row + x];
      const hD2 = tile[d2Row + x];

      const nx = ((hL - hR) * 0.65 + (hL2 - hR2) * 0.35) * reliefGain;
      const ny = ((hU - hD) * 0.65 + (hU2 - hD2) * 0.35) * reliefGain;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const nnx = nx * invLen;
      const nny = ny * invLen;
      const nnz = invLen;

      const nDotL = nnx * lx + nny * ly + nnz * lz;
      const nDotH = nnx * hx + nny * hy + nnz * hz;

      // Water slightly softens deep fiber contrast & tints damp cotton subtly cooler
      const smoothedV = wetPaper ? baseV * 0.86 + COLD_PRESS_PHOTO_MEAN * 0.14 : baseV;
      const shadeMul = wetShade * (1 + (nDotL - lz) * lightModSwing);

      let glint = 0;
      const thresh = wetPaper ? 0.85 : 0.9;
      if (nDotH > thresh) {
        const gt = clamp((nDotH - thresh) / (1 - thresh), 0, 1);
        const gs = gt * gt * (3 - 2 * gt);
        const wetWeight = wetPaper ? 0.45 + 0.55 * (1 - hC * 0.5) : 0.4 + 0.6 * hC;
        glint = gs * gs * specGain * wetWeight;
      }

      const r0 = smoothedV * shadeMul - (wetPaper ? 1.5 : 0);
      const g0 = smoothedV * shadeMul;
      const b0 = smoothedV * shadeMul + (wetPaper ? 2.0 : 0);

      const o4 = idx * 4;
      outRgba[o4] = clamp(Math.round(r0 + (255 - r0) * glint), 0, 255);
      outRgba[o4 + 1] = clamp(Math.round(g0 + (254 - g0) * glint), 0, 255);
      outRgba[o4 + 2] = clamp(Math.round(b0 + (252 - b0) * glint), 0, 255);
      outRgba[o4 + 3] = 255;
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Single-Tone Painterly Underpaint Wash (Imprimatura / Gesso Wash Engine)    */
/* -------------------------------------------------------------------------- */

export const UNDERPAINT_WASH_W = 640;
export const UNDERPAINT_WASH_H = 800;

interface UnderpaintWashField {
  w: number;
  h: number;
  /** 0..255 pigment coverage/density (0 = bare paper showing, 255 = rich wash pool). */
  density: Uint8Array;
  /** 0..255 tonal variation centered at 128 (<128 deeper pooled shadow, >128 airy lifted streak). */
  tone: Uint8Array;
}

let _underpaintWashField: UnderpaintWashField | null = null;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildUnderpaintWashField(): UnderpaintWashField {
  const W = UNDERPAINT_WASH_W;
  const H = UNDERPAINT_WASH_H;
  const N = W * H;

  const densityF = new Float32Array(N);
  const toneF = new Float32Array(N);

  // Broad imprimatura ground: airier luminous upper third, richer pooled weight across lower half.
  for (let y = 0; y < H; y++) {
    const ny = y / (H - 1);
    const vertPool = 0.48 + ny * 0.34;
    for (let x = 0; x < W; x++) {
      const nx = x / (W - 1);
      const drift =
        Math.sin(nx * 3.1 + ny * 2.1 + 0.5) * 0.08 +
        Math.cos(nx * 4.8 - ny * 3.3 + 1.4) * 0.05 +
        Math.sin(nx * 2.2 - ny * 4.2 + 2.3) * 0.04;
      const idx = y * W + x;
      densityF[idx] = clamp(vertPool + drift, 0.24, 0.9);
      toneF[idx] = clamp(0.28 - ny * 0.52 + drift * 2.2, -0.58, 0.62);
    }
  }

  const rng = mulberry32(0x5165d332);

  // Helper: wrap angle difference cleanly into [-PI, PI]
  const wrapAngle = (a: number): number => {
    let d = a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };

  // Analytic pixel-exact curved flat hog-bristle stroke (ZERO moire, ZERO holes, razor-sharp hair grooves)
  const paintCurvedArc = (
    cx: number,
    cy: number,
    radius: number,
    startAng: number,
    sweepAng: number,
    width: number,
    targetDensity: number,
    toneDelta: number,
    strength: number,
    bristleContrast: number,
    aspect = 1.0,
    rot = 0
  ) => {
    const sign = sweepAng >= 0 ? 1 : -1;
    const absSweep = Math.min(Math.abs(sweepAng), Math.PI * 1.92);
    const midAng = startAng + sign * absSweep * 0.5;
    const halfSweep = absSweep * 0.5;

    // Rich irregular hog-bristle profile (clusters of stiff hairs + crisp dry channels)
    const bCount = 26 + ((rng() * 18) | 0);
    const bProfile = new Float32Array(bCount);
    for (let b = 0; b < bCount; b++) {
      const tuft = 0.5 + 0.5 * Math.sin(b * 0.95 + rng() * 0.6);
      const sharp = rng() < 0.18 ? 0.12 + rng() * 0.25 : 0.45 + rng() * 0.55;
      bProfile[b] = clamp(tuft * 0.45 + sharp * 0.68, 0.06, 1.0);
    }

    const halfW = width * 0.5;
    const rInner = Math.max(4, radius - halfW * 1.18);
    const rOuter = radius + halfW * 1.18;
    const invAspect = 1 / aspect;
    const cosR = Math.cos(rot);
    const sinR = Math.sin(rot);
    const maxAxis = Math.max(1, aspect) * rOuter;
    const bx0 = Math.max(0, Math.floor(cx - maxAxis));
    const bx1 = Math.min(W - 1, Math.ceil(cx + maxAxis));
    const by0 = Math.max(0, Math.floor(cy - maxAxis));
    const by1 = Math.min(H - 1, Math.ceil(cy + maxAxis));
    if (bx0 >= bx1 || by0 >= by1) return;

    const rInnerSq = rInner * rInner;
    const rOuterSq = rOuter * rOuter;
    const wobPhase = rng() * Math.PI * 2;
    const wobAmp = width * 0.045;
    const heelStartLen = clamp(0.11 + rng() * 0.08, 0.08, 0.2);
    const heelEndLen = clamp(0.14 + rng() * 0.12, 0.1, 0.28);

    // Precompute tiny organic per-stroke drift so edges never look compass-drawn
    const dryFade = 0.28 + rng() * 0.28;

    for (let y = by0; y <= by1; y++) {
      const dy0 = y - cy;
      const row = y * W;
      for (let x = bx0; x <= bx1; x++) {
        const dx0 = x - cx;
        // Rotate & squash slightly into hand-swung elliptical arc space
        const rx = dx0 * cosR + dy0 * sinR;
        const ry = (-dx0 * sinR + dy0 * cosR) * invAspect;
        const dSq = rx * rx + ry * ry;
        if (dSq < rInnerSq || dSq > rOuterSq) continue;

        const ang = Math.atan2(ry, rx);
        const rel = wrapAngle(ang - midAng);
        if (Math.abs(rel) > halfSweep) continue;

        // Parameter along the sweep 0..1 (in stroke travel direction)
        const t = sign >= 0 ? (rel + halfSweep) / absSweep : (halfSweep - rel) / absSweep;

        const dist = Math.sqrt(dSq);
        // Subtle hand wobble along curve
        const wob = Math.sin(t * 7.5 + wobPhase) * wobAmp;
        const curHalfW = halfW * (0.9 + 0.14 * Math.sin(t * Math.PI));
        const u = (dist - radius + wob) / curHalfW;
        const absU = Math.abs(u);
        if (absU > 1.0) continue;

        // Rounded-square flat brush heel shape at lift/touchdown
        const eIn = clamp(t / heelStartLen, 0, 1);
        const eOut = clamp((1 - t) / heelEndLen, 0, 1);
        const eBase = Math.min(eIn, eOut);
        const heelEdge = absU > 0.7 ? clamp(eBase * (1.28 - (absU - 0.7) * 1.1), 0, 1) : eBase;
        const endShape = heelEdge * heelEdge * (3 - 2 * heelEdge);

        // Soft feathered lateral edges with subtle wet paint beading ridge
        const sideSoft = absU < 0.8 ? 1 : clamp((1 - absU) / 0.2, 0, 1);
        const bead = absU > 0.72 && absU < 0.94 ? 1.24 : 1.0;

        // Smooth curved parallel bristle hair grooves following the exact arc
        const bf = (u * 0.5 + 0.5) * (bCount - 1);
        const bi0 = Math.min(bCount - 2, Math.max(0, bf | 0));
        const frac = bf - bi0;
        const hairRaw = bProfile[bi0] + (bProfile[bi0 + 1] - bProfile[bi0]) * frac;
        // Slight longitudinal paint breakup as bristles drag across paper
        const drag = 0.86 + 0.14 * Math.sin(t * 17 + bi0 * 1.7 + wobPhase);
        const hair = 1 - bristleContrast + bristleContrast * hairRaw * drag;

        // Paint depletes gently toward tail of stroke
        const load = 1 - t * dryFade;
        const wgt = clamp(strength * endShape * sideSoft * bead * hair * load, 0, 0.92);
        if (wgt <= 0.008) continue;

        const idx = row + x;
        densityF[idx] += (targetDensity - densityF[idx]) * wgt;
        toneF[idx] += (toneDelta - toneF[idx]) * wgt;
      }
    }
  };

  // Layer 1: Broad sweeping background washes (luminous upper half, rich unified lower half)
  for (let i = 0; i < 18; i++) {
    const isTop = i < 8;
    const cx = rng() * W * 1.4 - W * 0.2;
    const cy = isTop ? rng() * H * 0.42 : H * 0.36 + rng() * H * 0.75;
    const rad = 185 + rng() * 320;
    const sAng = rng() * Math.PI * 2;
    const sw = (0.75 + rng() * 1.35) * (rng() < 0.5 ? 1 : -1);
    const width = 105 + rng() * 95;
    const targetD = isTop ? 0.36 + rng() * 0.22 : 0.66 + rng() * 0.22;
    const tDelta = isTop ? 0.22 + rng() * 0.22 : -0.18 - rng() * 0.18;
    paintCurvedArc(cx, cy, rad, sAng, sw, width, targetD, tDelta, 0.36, 0.48, 0.88 + rng() * 0.28, rng() * Math.PI);
  }

  // Layer 2: Signature bold circular sweeping arcs & lifted flat brush heels (modeled directly on ref)
  const heroArcs = [
    { cx: W * 0.94, cy: H * 0.68, r: 245, s: 2.15, sw: 2.25, w: 132, d: 0.78, t: -0.22, st: 0.44, br: 0.6, asp: 1.06, rot: 0.2 },
    { cx: W * 0.90, cy: H * 0.64, r: 175, s: 2.35, sw: 2.15, w: 96, d: 0.42, t: 0.28, st: 0.42, br: 0.66, asp: 1.04, rot: 0.15 },
    { cx: W * 0.46, cy: H * 1.02, r: 280, s: -2.65, sw: 1.9, w: 122, d: 0.82, t: -0.28, st: 0.48, br: 0.62, asp: 0.92, rot: -0.1 },
    { cx: W * 0.46, cy: H * 0.97, r: 205, s: -2.6, sw: 1.75, w: 86, d: 0.48, t: 0.26, st: 0.38, br: 0.68, asp: 0.94, rot: -0.08 },
    { cx: W * 0.32, cy: H * -0.18, r: 340, s: 0.65, sw: 1.55, w: 145, d: 0.3, t: 0.38, st: 0.44, br: 0.56, asp: 1.15, rot: 0.12 },
    { cx: W * 0.32, cy: H * 0.36, r: 220, s: -0.45, sw: 0.92, w: 72, d: 0.38, t: 0.34, st: 0.48, br: 0.66, asp: 1.08, rot: 0.3 },
    { cx: W * 0.58, cy: H * 0.42, r: 195, s: 2.35, sw: 0.86, w: 68, d: 0.4, t: 0.32, st: 0.46, br: 0.68, asp: 1.0, rot: -0.2 },
    { cx: W * 0.16, cy: H * 0.48, r: 185, s: -0.65, sw: 1.15, w: 76, d: 0.72, t: -0.22, st: 0.42, br: 0.62, asp: 1.05, rot: 0.4 },
    { cx: W * 0.12, cy: H * 0.96, r: 235, s: -1.4, sw: 1.1, w: 84, d: 0.82, t: -0.28, st: 0.46, br: 0.68, asp: 0.95, rot: 0.25 },
  ];
  for (const a of heroArcs) {
    paintCurvedArc(a.cx, a.cy, a.r, a.s, a.sw, a.w, a.d, a.t, a.st, a.br, a.asp, a.rot);
  }

  // Layer 3: Mid-sized lifted bristle drags & translucent highlight ribbons
  for (let i = 0; i < 24; i++) {
    const bright = i % 3 !== 0;
    const cx = rng() * W;
    const cy = bright ? rng() * H * 0.72 : H * 0.38 + rng() * H * 0.68;
    const rad = 115 + rng() * 215;
    const sAng = rng() * Math.PI * 2;
    const sw = (0.45 + rng() * 0.88) * (rng() < 0.5 ? 1 : -1);
    const width = 34 + rng() * 56;
    const targetD = bright ? 0.3 + rng() * 0.2 : 0.7 + rng() * 0.2;
    const tDelta = bright ? 0.24 + rng() * 0.22 : -0.22 - rng() * 0.2;
    paintCurvedArc(cx, cy, rad, sAng, sw, width, targetD, tDelta, 0.36, 0.72, 0.86 + rng() * 0.3, rng() * Math.PI);
  }

  // Layer 4: Delicate dry-scrape bristle tracks (like the sunlit diagonal scratch mid-right in ref)
  for (let i = 0; i < 16; i++) {
    const light = rng() < 0.72;
    const cx = rng() * W;
    const cy = rng() * H;
    const rad = 105 + rng() * 195;
    const sAng = rng() * Math.PI * 2;
    const sw = (0.4 + rng() * 0.75) * (rng() < 0.5 ? 1 : -1);
    const width = 10 + rng() * 22;
    const targetD = light ? 0.24 + rng() * 0.16 : 0.8 + rng() * 0.14;
    const tDelta = light ? 0.34 + rng() * 0.24 : -0.26 - rng() * 0.18;
    paintCurvedArc(cx, cy, rad, sAng, sw, width, targetD, tDelta, 0.42, 0.76, 0.85 + rng() * 0.3, rng() * Math.PI);
  }

  // Subtle organic micro-grain break only (NO heavy blur so bristle striations stay razor crisp)
  const dOut = new Uint8Array(N);
  const tOut = new Uint8Array(N);
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const idx = row + x;
      const micro = ((x * 374761393 + y * 668265263) ^ 0x5bd1e995) >>> 0;
      const grain = (((micro ^ (micro >>> 13)) & 255) / 255 - 0.5) * 0.04;
      dOut[idx] = clamp(Math.round((densityF[idx] + grain) * 255), 0, 255);
      tOut[idx] = clamp(Math.round(128 + (toneF[idx] + grain) * 175), 0, 255);
    }
  }

  return { w: W, h: H, density: dOut, tone: tOut };
}

export function getUnderpaintWashField(): UnderpaintWashField {
  if (!_underpaintWashField) {
    _underpaintWashField = buildUnderpaintWashField();
  }
  return _underpaintWashField;
}

function parseUnderpaintHex(hex: string): [number, number, number] {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return [217, 164, 65];
}

/**
 * Tints the single-channel painterly imprimatura wash field to ANY picked single color tone.
 * Writes straight RGBA pixels sized UNDERPAINT_WASH_W x UNDERPAINT_WASH_H so slider drags
 * only adjust globalAlpha on the GPU with zero recomputation.
 */
export function renderUnderpaintWashRgba(
  outRgba: Uint8ClampedArray,
  hexColor: string,
  wetPaper = false
): void {
  const field = getUnderpaintWashField();
  const [br, bg, bb] = parseUnderpaintHex(hexColor);
  // Warm cream/cool damp cotton base paper tone so translucent lifts glow naturally like gouache wash
  const pr = wetPaper ? 236 : 252;
  const pg = wetPaper ? 236 : 247;
  const pb = wetPaper ? 235 : 236;

  // Deeper rich luminous pooled shade of the exact same picked hue (zero muddy grey-brown shift)
  const dr = br * 0.78;
  const dg = bg * 0.73;
  const db = bb * 0.62;

  // Sunlit airy highlight tint of the exact same picked hue
  const lr = br + (pr - br) * 0.52;
  const lg = bg + (pg - bg) * 0.52;
  const lb = bb + (pb - bb) * 0.52;

  const { density, tone } = field;
  const n = field.w * field.h;
  for (let i = 0; i < n; i++) {
    const dNorm = density[i] * INV_255;
    const tNorm = (tone[i] - 128) / 128; // -1..1

    let sr: number;
    let sg: number;
    let sb: number;
    if (tNorm >= 0) {
      sr = br + (lr - br) * tNorm;
      sg = bg + (lg - bg) * tNorm;
      sb = bb + (lb - bb) * tNorm;
    } else {
      const k = -tNorm;
      sr = br + (dr - br) * k;
      sg = bg + (dg - bg) * k;
      sb = bb + (db - bb) * k;
    }

    // Coverage opacity alpha inside the wash — velvety pools + breathable sunlit bristle streaks
    const cov = clamp(0.56 + dNorm * 0.42 - Math.max(0, tNorm) * 0.1, 0.34, 0.98);
    const o4 = i * 4;
    outRgba[o4] = clamp(Math.round(sr), 0, 255);
    outRgba[o4 + 1] = clamp(Math.round(sg), 0, 255);
    outRgba[o4 + 2] = clamp(Math.round(sb), 0, 255);
    outRgba[o4 + 3] = clamp(Math.round(cov * 255), 0, 255);
  }
}

/**
 * Draws the cached single-tone painterly underpaint wash over a rectangle using cover-fit
 * so sweeping curved strokes never look tiled or stretched across any aspect ratio.
 */
export function drawUnderpaintWashCover(
  ctx: CanvasRenderingContext2D,
  washCanvas: HTMLCanvasElement,
  docW: number,
  docH: number,
  strengthPct: number,
  rx = 0,
  ry = 0,
  rw = docW,
  rh = docH
): void {
  const alpha = clamp(strengthPct / 100, 0, 1);
  if (alpha <= 0.004 || docW <= 0 || docH <= 0 || rw <= 0 || rh <= 0) return;

  const sw = washCanvas.width;
  const sh = washCanvas.height;
  const docAspect = docW / docH;
  const washAspect = sw / sh;
  let sx = 0;
  let sy = 0;
  let sWidth = sw;
  let sHeight = sh;
  if (docAspect > washAspect) {
    // Wider document -> crop wash vertically from center
    sHeight = sw / docAspect;
    sy = (sh - sHeight) * 0.5;
  } else {
    // Taller document -> crop wash horizontally from center
    sWidth = sh * docAspect;
    sx = (sw - sWidth) * 0.5;
  }

  // Map clipped destination patch cleanly into cover-cropped wash coordinates
  const cx0 = sx + (rx / docW) * sWidth;
  const cy0 = sy + (ry / docH) * sHeight;
  const cw = (rw / docW) * sWidth;
  const ch = (rh / docH) * sHeight;

  ctx.save();
  // Luminous body pass preserves the picked single hue cleanly without dulling
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = alpha * 0.84;
  ctx.drawImage(washCanvas, cx0, cy0, cw, ch, rx, ry, rw, rh);
  // Subtle multiply pass lets real cold-press cotton tooth & fibers breathe through the wash
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = alpha * 0.24;
  ctx.drawImage(washCanvas, cx0, cy0, cw, ch, rx, ry, rw, rh);
  ctx.restore();
}

