import { clamp, kmMixRgb, snoise, sstep } from './gouacheEngine';
import { computeBrushPressureSample } from '../utils/pressureCurve';

export interface TubePigment {
  id: string;
  name: string;
  shortName: string;
  code: string;
  rgb: readonly [number, number, number];
  /** Relative tinting strength (e.g. Phthalo / Ivory Black are stronger than Yellow) */
  tintStrength: number;
}

export const TUBE_PIGMENTS: readonly TubePigment[] = [
  {
    id: 'titanium-white',
    name: 'Titanium White',
    shortName: 'White',
    code: 'PW6',
    rgb: [251, 250, 245],
    tintStrength: 0.92,
  },
  {
    id: 'cad-yellow-light',
    name: 'Cadmium Yellow Light',
    shortName: 'Yellow',
    code: 'PY35',
    rgb: [248, 221, 24],
    tintStrength: 0.85,
  },
  {
    id: 'yellow-ochre',
    name: 'Yellow Ochre',
    shortName: 'Ochre',
    code: 'PY43',
    rgb: [215, 152, 42],
    tintStrength: 0.95,
  },
  {
    id: 'cad-red',
    name: 'Cadmium Red',
    shortName: 'Cad Red',
    code: 'PR108',
    rgb: [223, 44, 32],
    tintStrength: 1.05,
  },
  {
    id: 'alizarin-crimson',
    name: 'Alizarin Crimson',
    shortName: 'Crimson',
    code: 'PR83',
    rgb: [154, 22, 52],
    tintStrength: 1.15,
  },
  {
    id: 'ultramarine-blue',
    name: 'Ultramarine Blue',
    shortName: 'Ultra Blue',
    code: 'PB29',
    rgb: [28, 52, 168],
    tintStrength: 1.12,
  },
  {
    id: 'phthalo-blue',
    name: 'Phthalo Cyan',
    shortName: 'Cyan',
    code: 'PB15',
    rgb: [10, 118, 186],
    tintStrength: 1.28,
  },
  {
    id: 'burnt-umber',
    name: 'Burnt Umber',
    shortName: 'Umber',
    code: 'PBr7',
    rgb: [90, 48, 28],
    tintStrength: 1.15,
  },
  {
    id: 'ivory-black',
    name: 'Ivory Black',
    shortName: 'Black',
    code: 'PBk9',
    rgb: [24, 24, 23],
    tintStrength: 1.24,
  },
];

export type TrayToolMode = 'brush' | 'knife' | 'pick' | 'squeeze';

export interface TrayOilDynamics {
  dry: number; // 0..100
  edge: number; // 0..100
  pressureSize: number; // 0..100
  pressureOpacity: number; // 0..100
  pressureDry: number; // 0..100
  pressureSizeCurve: number; // 0..100
}

export interface TrayStrokeOptions {
  mode: 'brush' | 'knife';
  radius: number;
  /** 0 = stiff paste paint, 1 = creamy oily / high pickup-transfer fluidity */
  fluidity: number;
  pressure: number;
  hasRealPressure?: boolean;
  oilDynamics?: TrayOilDynamics;
}

export interface TrayTubeWell {
  index: number;
  tube: TubePigment;
  cx: number;
  cy: number;
  radius: number;
}

const NUM_BRISTLES = 32;
export const DIRTY_RIBBON_SLOTS = 24;
const SHELF_DIVIDER_Y = 76;

function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

/**
 * Physical 2D palette mixing tray simulation.
 * - Top shelf (`y < 76`) holds 9 permanently fresh, ever-abundant tube mounds that never muddy or deplete.
 * - Center/lower zone (`y >= 76`) is a matte white mixing area with exact Oil Brush hog-bristle dynamics
 *   (`snoise` clumped tufts, V-furrows, scalloped impasto side beads, and dry-bristle forked breakup) +
 *   Kubelka-Munk optical pigment blending.
 * - Separates unlit pigment color (`pigmentR/G/B`) from lighting so color picking reads 100% pure pigment.
 */
export class PaintMixTraySim {
  readonly width: number;
  readonly height: number;
  readonly len: number;

  readonly pigmentR: Float32Array;
  readonly pigmentG: Float32Array;
  readonly pigmentB: Float32Array;
  readonly paintMass: Float32Array;
  readonly paintHeight: Float32Array;

  /** -1 for free mixing pixels; 0..8 for immutable fresh squeezed tube wells along top shelf */
  readonly protectedWellMask: Int8Array;
  readonly tubeWells: TrayTubeWell[] = [];

  /** Multi-filament brush buffer: [r, g, b, load] * NUM_BRISTLES */
  readonly bristles: Float32Array;

  /** Offscreen RGBA display buffer written incrementally on dirty regions */
  readonly rgba: Uint8ClampedArray;
  readonly trayBaseR: Float32Array;
  readonly trayBaseG: Float32Array;
  readonly trayBaseB: Float32Array;

  /** Dirty bounding box awaiting canvas flush */
  dirtyX0 = 0;
  dirtyY0 = 0;
  dirtyX1 = 0;
  dirtyY1 = 0;
  hasDirty = false;

  private lastBrushDirX = 1;
  private lastBrushDirY = 0;
  private strokeDistance = 0;
  private strokeSeed = 1337;

  constructor(width = 620, height = 370) {
    this.width = width;
    this.height = height;
    this.len = width * height;

    this.pigmentR = new Float32Array(this.len);
    this.pigmentG = new Float32Array(this.len);
    this.pigmentB = new Float32Array(this.len);
    this.paintMass = new Float32Array(this.len);
    this.paintHeight = new Float32Array(this.len);
    this.protectedWellMask = new Int8Array(this.len).fill(-1);

    this.bristles = new Float32Array(NUM_BRISTLES * 4);
    this.rgba = new Uint8ClampedArray(this.len * 4);
    this.trayBaseR = new Float32Array(this.len);
    this.trayBaseG = new Float32Array(this.len);
    this.trayBaseB = new Float32Array(this.len);

    this.initPorcelainSurface();
    this.seedDefaultPalette();
  }

  private initPorcelainSurface(): void {
    const w = this.width;
    const h = this.height;
    for (let y = 0; y < h; y++) {
      const ny = y / (h - 1);
      // Subtle matte groove separating top fresh tube shelf from center mixing area
      const shelfDist = Math.abs(y - SHELF_DIVIDER_Y);
      const shelfGroove = shelfDist < 2.2 ? (1 - shelfDist / 2.2) * 8.5 : 0;
      const isShelfTint = y < SHELF_DIVIDER_Y ? 2.5 : 0;
      for (let x = 0; x < w; x++) {
        const nx = x / (w - 1);
        const idx = y * w + x;
        // Matte off-white ceramic palette surface (soft uniform studio bounce, zero glare hotspot)
        const cornerSoft = ((nx - 0.5) * (nx - 0.5) + (ny - 0.5) * (ny - 0.5)) * 7;
        const microTooth = (hash2(x * 0.7, y * 0.7) - 0.5) * 1.4;
        const base = clamp(246 - cornerSoft - isShelfTint - shelfGroove + microTooth, 224, 250);
        this.trayBaseR[idx] = base;
        this.trayBaseG[idx] = clamp(base + 0.4, 224, 250);
        this.trayBaseB[idx] = clamp(base + 1.5, 226, 252);
      }
    }
  }

  /**
   * Wipes ONLY the center/mixing area clean while preserving the 9 ever-fresh squeezed tube wells!
   */
  clearTray(preserveBrush = true): void {
    for (let i = 0; i < this.len; i++) {
      if (this.protectedWellMask[i] >= 0) continue;
      this.pigmentR[i] = 0;
      this.pigmentG[i] = 0;
      this.pigmentB[i] = 0;
      this.paintMass[i] = 0;
      this.paintHeight[i] = 0;
    }
    if (!preserveBrush) {
      this.wipeBrush();
    }
    this.renderRegion(0, 0, this.width - 1, this.height - 1);
    this.markDirty(0, 0, this.width - 1, this.height - 1);
  }

  wipeBrush(): void {
    this.bristles.fill(0);
  }

  loadBrushColor(rgb: readonly [number, number, number], load = 0.96): void {
    const clampedLoad = clamp(load, 0.1, 1);
    for (let i = 0; i < NUM_BRISTLES; i++) {
      const o = i * 4;
      this.bristles[o] = rgb[0];
      this.bristles[o + 1] = rgb[1];
      this.bristles[o + 2] = rgb[2];
      const u = (i / (NUM_BRISTLES - 1)) * 2 - 1;
      this.bristles[o + 3] = clampedLoad * (1 - 0.1 * u * u);
    }
  }

  getBrushLoad(): number {
    let sum = 0;
    for (let i = 0; i < NUM_BRISTLES; i++) {
      sum += this.bristles[i * 4 + 3];
    }
    return clamp(sum / NUM_BRISTLES, 0, 1);
  }

  /**
   * Computes current weighted pigment loaded on the brush bristles.
   */
  getBrushedColor(): [number, number, number] | null {
    let totalW = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    for (let i = 0; i < NUM_BRISTLES; i++) {
      const o = i * 4;
      const w = this.bristles[o + 3];
      if (w > 0.015) {
        r += this.bristles[o] * w;
        g += this.bristles[o + 1] * w;
        b += this.bristles[o + 2] * w;
        totalW += w;
      }
    }
    if (totalW <= 0.1) return null;
    return [
      clamp(Math.round(r / totalW), 0, 255),
      clamp(Math.round(g / totalW), 0, 255),
      clamp(Math.round(b / totalW), 0, 255),
    ];
  }

  /**
   * Extracts a 24-slot multi-color bristle ribbon directly from the 32 live filaments on the tray brush.
   * Preserves unblended contrasting pigments picked up on opposite sides or edges of the brush.
   */
  getBrushedDirtyRibbon(): { primary: [number, number, number]; ribbon: number[] } | null {
    const primary = this.getBrushedColor();
    if (!primary) return null;

    const loadedSlots: Array<[number, number, number] | null> = new Array(DIRTY_RIBBON_SLOTS).fill(null);
    for (let s = 0; s < DIRTY_RIBBON_SLOTS; s++) {
      const f = (s / (DIRTY_RIBBON_SLOTS - 1)) * (NUM_BRISTLES - 1);
      const b0 = Math.floor(f);
      const b1 = Math.min(NUM_BRISTLES - 1, b0 + 1);
      const frac = f - b0;
      const w0 = this.bristles[b0 * 4 + 3];
      const w1 = this.bristles[b1 * 4 + 3];
      if (w0 > 0.025 || w1 > 0.025) {
        const tw = w0 * (1 - frac) + w1 * frac;
        if (tw > 0.015) {
          loadedSlots[s] = [
            clamp(Math.round((this.bristles[b0 * 4] * w0 * (1 - frac) + this.bristles[b1 * 4] * w1 * frac) / tw), 0, 255),
            clamp(Math.round((this.bristles[b0 * 4 + 1] * w0 * (1 - frac) + this.bristles[b1 * 4 + 1] * w1 * frac) / tw), 0, 255),
            clamp(Math.round((this.bristles[b0 * 4 + 2] * w0 * (1 - frac) + this.bristles[b1 * 4 + 2] * w1 * frac) / tw), 0, 255),
          ];
        }
      }
    }

    const ribbon: number[] = [];
    for (let s = 0; s < DIRTY_RIBBON_SLOTS; s++) {
      let col = loadedSlots[s];
      if (!col) {
        // Fill dry filament gaps cleanly from nearest loaded neighbor
        for (let d = 1; d < DIRTY_RIBBON_SLOTS; d++) {
          if (s - d >= 0 && loadedSlots[s - d]) {
            col = loadedSlots[s - d];
            break;
          }
          if (s + d < DIRTY_RIBBON_SLOTS && loadedSlots[s + d]) {
            col = loadedSlots[s + d];
            break;
          }
        }
      }
      const c = col ?? primary;
      ribbon.push(c[0], c[1], c[2]);
    }
    return { primary, ribbon };
  }

  /**
   * Returns the protected tube well hit at `(simX, simY)` if any, or null.
   */
  findTubeWellAt(simX: number, simY: number): TrayTubeWell | null {
    const px = clamp(Math.round(simX), 0, this.width - 1);
    const py = clamp(Math.round(simY), 0, this.height - 1);
    const wellIdx = this.protectedWellMask[py * this.width + px];
    if (wellIdx >= 0 && wellIdx < this.tubeWells.length) {
      return this.tubeWells[wellIdx];
    }
    // Also allow generous hit-radius around center of well
    for (let i = 0; i < this.tubeWells.length; i++) {
      const well = this.tubeWells[i];
      if (Math.hypot(simX - well.cx, simY - well.cy) <= well.radius * 1.25) {
        return well;
      }
    }
    return null;
  }

  /**
   * Squeezes a generous 3D extruded paint blob directly onto the tray.
   * When `wellIndex >= 0`, locks those mound pixels as an ever-fresh, unmixable tube reservoir.
   */
  squeezeTubeMound(
    cx: number,
    cy: number,
    radius: number,
    rgb: readonly [number, number, number],
    seed = 1,
    wellIndex = -1
  ): void {
    const rOuter = Math.max(8, radius * 1.45);
    const x0 = clamp(Math.floor(cx - rOuter), 0, this.width - 1);
    const y0 = clamp(Math.floor(cy - rOuter), 0, this.height - 1);
    const x1 = clamp(Math.ceil(cx + rOuter), 0, this.width - 1);
    const y1 = clamp(Math.ceil(cy + rOuter), 0, this.height - 1);

    const coilAngle = (hash2(seed, 3.7) - 0.5) * 1.3 - 0.45;
    const cosA = Math.cos(coilAngle);
    const sinA = Math.sin(coilAngle);

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const rx = dx * cosA + dy * sinA;
        const ry = -dx * sinA + dy * cosA;
        const wobble =
          Math.sin(Math.atan2(ry, rx) * 3 + seed * 4.1) * 0.11 +
          (hash2(x * 0.25, y * 0.25) - 0.5) * 0.05;
        const ellip = Math.sqrt((rx * 0.86) ** 2 + (ry * 1.14) ** 2) / Math.max(1, radius);
        const tailDist =
          Math.hypot(dx - cosA * radius * 0.65, dy - sinA * radius * 0.65) /
          Math.max(1, radius * 0.42);

        const bodyFactor = Math.max(0, 1 - ellip * (1 + wobble));
        const tailFactor = Math.max(0, 1 - tailDist * 1.15) * 0.72;
        const strength = Math.max(bodyFactor, tailFactor);
        if (strength <= 0.01) continue;

        const idx = y * this.width + x;
        // Never overwrite an immutable tube well when squeezing into the mixing center
        if (wellIndex < 0 && this.protectedWellMask[idx] >= 0) continue;

        const smooth = strength * strength * (3 - 2 * strength);
        const ridge = Math.sin(ellip * 10.5 + ry * 0.28 + seed) * 0.16 * smooth;
        const addedHeight = clamp(smooth * 2.1 + ridge, 0, 2.7);
        const addedMass = clamp(smooth * 1.7, 0, 1.9);

        if (wellIndex >= 0) {
          this.protectedWellMask[idx] = wellIndex;
          this.pigmentR[idx] = rgb[0];
          this.pigmentG[idx] = rgb[1];
          this.pigmentB[idx] = rgb[2];
          this.paintMass[idx] = clamp(1.1 + addedMass * 0.6, 0.9, 2.25);
          this.paintHeight[idx] = clamp(addedHeight + 0.25, 0, 3.1);
        } else {
          const prevMass = this.paintMass[idx];
          if (prevMass <= 0.02) {
            this.pigmentR[idx] = rgb[0];
            this.pigmentG[idx] = rgb[1];
            this.pigmentB[idx] = rgb[2];
          } else {
            const blendT = clamp(addedMass / (prevMass + addedMass * 1.15), 0, 1);
            const mixed = kmMixRgb(
              this.pigmentR[idx],
              this.pigmentG[idx],
              this.pigmentB[idx],
              rgb[0],
              rgb[1],
              rgb[2],
              blendT
            );
            this.pigmentR[idx] = mixed[0];
            this.pigmentG[idx] = mixed[1];
            this.pigmentB[idx] = mixed[2];
          }
          this.paintMass[idx] = clamp(prevMass + addedMass * 0.75, 0, 2.25);
          this.paintHeight[idx] = clamp(Math.max(this.paintHeight[idx], addedHeight) + smooth * 0.3, 0, 3.2);
        }
      }
    }

    const pad = 6;
    const rx0 = clamp(x0 - pad, 0, this.width - 1);
    const ry0 = clamp(y0 - pad, 0, this.height - 1);
    const rx1 = clamp(x1 + pad, 0, this.width - 1);
    const ry1 = clamp(y1 + pad, 0, this.height - 1);
    this.renderRegion(rx0, ry0, rx1, ry1);
    this.markDirty(rx0, ry0, rx1, ry1);
  }

  /**
   * Builds the 9 ever-fresh, protected squeezed tube wells along the top shelf (`y < 76`),
   * leaving the entire center matte porcelain area open for clean live mixing.
   */
  seedDefaultPalette(): void {
    this.pigmentR.fill(0);
    this.pigmentG.fill(0);
    this.pigmentB.fill(0);
    this.paintMass.fill(0);
    this.paintHeight.fill(0);
    this.protectedWellMask.fill(-1);
    this.tubeWells.length = 0;
    this.wipeBrush();

    const marginX = 48;
    const usableW = this.width - marginX * 2;
    const count = TUBE_PIGMENTS.length;
    const rowY = 39;

    for (let i = 0; i < count; i++) {
      const tube = TUBE_PIGMENTS[i];
      const t = count > 1 ? i / (count - 1) : 0.5;
      const cx = marginX + t * usableW;
      const cy = rowY + (i % 2 === 0 ? -3 : 4);
      const radius = tube.id === 'titanium-white' ? 20.5 : 17.5;
      this.tubeWells.push({ index: i, tube, cx, cy, radius });
      this.squeezeTubeMound(cx, cy, radius, tube.rgb, i + 2.3, i);
    }

    this.renderRegion(0, 0, this.width - 1, this.height - 1);
    this.markDirty(0, 0, this.width - 1, this.height - 1);
  }

  /**
   * Drops a fresh squeeze dollop of pigment into the center/mixing zone so it can be blended freely.
   */
  squeezeTubeIntoMixZone(rgb: readonly [number, number, number]): void {
    const cx = clamp(this.width * 0.5 + (Math.random() - 0.5) * 140, 68, this.width - 68);
    const cy = clamp(150 + (Math.random() - 0.5) * 60, SHELF_DIVIDER_Y + 34, this.height - 48);
    this.squeezeTubeMound(cx, cy, 18.5, rgb, Math.random() * 50 + 1, -1);
  }

  beginStroke(x: number, y: number): void {
    this.strokeDistance = 0;
    this.strokeSeed = ((this.strokeSeed * 1664525 + 1013904223) >>> 0) || 4219;
    void x;
    void y;
  }

  strokeStep(x0: number, y0: number, x1: number, y1: number, opts: TrayStrokeOptions): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    const baseRadius = clamp(opts.radius, 5, 46);
    const stepSpacing =
      opts.mode === 'knife' ? Math.max(1.8, baseRadius * 0.14) : Math.max(1.8, baseRadius * 0.16);
    const steps = Math.max(1, Math.ceil(dist / stepSpacing));

    if (dist > 0.25) {
      this.lastBrushDirX = dx / dist;
      this.lastBrushDirY = dy / dist;
    }

    let minX = this.width;
    let minY = this.height;
    let maxX = -1;
    let maxY = -1;

    for (let s = 1; s <= steps; s++) {
      const t = dist < 0.01 ? 1 : s / steps;
      const sx = x0 + dx * t;
      const sy = y0 + dy * t;
      this.strokeDistance += dist / steps;

      const box =
        opts.mode === 'knife'
          ? this.applyKnifeDab(sx, sy, baseRadius, opts.fluidity, opts.pressure)
          : this.applyOilBrushDab(sx, sy, baseRadius, opts);

      if (box) {
        if (box[0] < minX) minX = box[0];
        if (box[1] < minY) minY = box[1];
        if (box[2] > maxX) maxX = box[2];
        if (box[3] > maxY) maxY = box[3];
      }
    }

    if (maxX >= minX && maxY >= minY) {
      const pad = 6;
      const rx0 = clamp(minX - pad, 0, this.width - 1);
      const ry0 = clamp(minY - pad, 0, this.height - 1);
      const rx1 = clamp(maxX + pad, 0, this.width - 1);
      const ry1 = clamp(maxY + pad, 0, this.height - 1);
      this.renderRegion(rx0, ry0, rx1, ry1);
      this.markDirty(rx0, ry0, rx1, ry1);
    }
  }

  /**
   * Exact Oil Brush bristle physics mirrored from `buildOilBrushMask` & `oilBrushPaint`:
   * - Pressure-curved elliptical footprint (`sScale = max(0.75, r * 0.56)`)
   * - Clumped hog-bristle bundles + sharp V-furrows + fold ripples (`snoise` along `bPos` & `sArc`)
   * - Scalloped impasto side lips (`rimCenter`, `rimBead`)
   * - Edge breakup & forked bristle splits driven by user's active Oil Brush `dry`/`edge`/pressure settings
   * - Dipping/dragging over any protected fresh tube well refills clean pure pigment without ever muddying the well!
   */
  private applyOilBrushDab(
    cx: number,
    cy: number,
    baseRadius: number,
    opts: TrayStrokeOptions
  ): [number, number, number, number] | null {
    const ux = this.lastBrushDirX;
    const uy = this.lastBrushDirY;
    const nx = -uy;
    const ny = ux;

    const dyn = opts.oilDynamics;
    const edgeN = dyn ? clamp(dyn.edge / 100, 0, 1) : 0.42;
    const rawP = clamp(Number.isFinite(opts.pressure) ? opts.pressure : 1, 0.004, 1);
    const hasPenP = Boolean(opts.hasRealPressure);
    const pSample = computeBrushPressureSample(
      rawP,
      baseRadius,
      {
        dry: dyn?.dry ?? 16,
        pressureSize: dyn?.pressureSize ?? 68,
        pressureOpacity: dyn?.pressureOpacity ?? 35,
        pressureDry: dyn?.pressureDry ?? 75,
        pressureSizeCurve: dyn?.pressureSizeCurve ?? 68,
      },
      hasPenP
    );
    const pFactor = pSample.pressure;
    const radius = clamp(pSample.radius, 3.5, 48);
    const pressOp = pSample.alpha;
    const pDry = pSample.dry;

    const sScale = Math.max(0.75, radius * 0.56);
    const aaNorm = clamp(2.2 / radius, 0.04, 0.42);
    const maxEllip = 1 + aaNorm;
    const innerEllip = 1 - aaNorm * 0.6;
    const invAaSpan = 1 / (aaNorm * 1.6);

    const bandW = clamp(radius * 2, 10, 260);
    const bristleW = clamp(bandW / 12, 1.8, 12);
    const bWidth = Math.max(1.5, bristleW * 0.58);
    const bFreq = clamp(bandW / bWidth, 6, 32);

    const rPad = radius * maxEllip + 3;
    const x0 = clamp(Math.floor(cx - rPad), 0, this.width - 1);
    const y0 = clamp(Math.floor(cy - rPad), 0, this.height - 1);
    const x1 = clamp(Math.ceil(cx + rPad), 0, this.width - 1);
    const y1 = clamp(Math.ceil(cy + rPad), 0, this.height - 1);
    if (x1 < x0 || y1 < y0) return null;

    const fluid = clamp(opts.fluidity, 0, 1);
    const seed = this.strokeSeed;
    const sArc = this.strokeDistance;

    // Cross-bleed neighboring filaments slightly so marbled streaks blend after several scrubbing passes
    const crossEmulsify = 0.032 + fluid * 0.068;
    for (let i = 1; i < NUM_BRISTLES - 1; i++) {
      const o = i * 4;
      const oL = (i - 1) * 4;
      const oR = (i + 1) * 4;
      const wSelf = this.bristles[o + 3];
      if (wSelf <= 0.02) continue;
      const wL = this.bristles[oL + 3] > 0.02 ? this.bristles[oL + 3] : 0;
      const wR = this.bristles[oR + 3] > 0.02 ? this.bristles[oR + 3] : 0;
      const wSum = wL + wR;
      if (wSum > 0.02) {
        const nR = (this.bristles[oL] * wL + this.bristles[oR] * wR) / wSum;
        const nG = (this.bristles[oL + 1] * wL + this.bristles[oR + 1] * wR) / wSum;
        const nB = (this.bristles[oL + 2] * wL + this.bristles[oR + 2] * wR) / wSum;
        const mixed = kmMixRgb(
          this.bristles[o],
          this.bristles[o + 1],
          this.bristles[o + 2],
          nR,
          nG,
          nB,
          crossEmulsify
        );
        this.bristles[o] = mixed[0];
        this.bristles[o + 1] = mixed[1];
        this.bristles[o + 2] = mixed[2];
      }
    }

    const absorbR = new Float32Array(NUM_BRISTLES);
    const absorbG = new Float32Array(NUM_BRISTLES);
    const absorbB = new Float32Array(NUM_BRISTLES);
    const absorbW = new Float32Array(NUM_BRISTLES);
    const absorbFreshW = new Float32Array(NUM_BRISTLES);
    const spreadOut = new Float32Array(NUM_BRISTLES);

    const w = this.width;
    const pickupRate = (0.28 + fluid * 0.24) * pFactor;
    const depositRate = (0.46 + fluid * 0.24) * Math.max(0.55, pressOp);
    const invR = 1 / radius;
    const invS = 1 / sScale;

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const uNorm = (dx * nx + dy * ny) * invR;
        const lNorm = (dx * ux + dy * uy) * invS;
        const ellipSq = uNorm * uNorm + lNorm * lNorm;
        if (ellipSq >= maxEllip * maxEllip) continue;

        const ellip = Math.sqrt(ellipSq);
        const rawA =
          ellip <= innerEllip ? 1 : clamp((maxEllip - ellip) * invAaSpan, 0, 1);
        if (rawA <= 0.015) continue;

        const absU = uNorm < 0 ? -uNorm : uNorm;
        const uLat = clamp(uNorm, -1, 1);
        const fIdx = clamp((uLat * 0.5 + 0.5) * (NUM_BRISTLES - 1), 0, NUM_BRISTLES - 1);
        const bIdx = Math.round(fIdx);
        const bo = bIdx * 4;

        // Exact Oil Brush clumped hog-bristle bundles + V-furrows + fold ripples
        const uJit =
          (snoise(uLat * 3.4, sArc * 0.014, seed + 17) - 0.5) * 0.12 +
          (snoise(x * 0.04, y * 0.04, seed + 23) - 0.5) * 0.045;
        const uWarp = uLat + uJit;
        const bPos = uWarp * bFreq * 0.54;

        const clumpRaw = snoise(bPos * 0.58, sArc * 0.006, seed + 41);
        const tuftRaw = snoise(bPos * 1.42 + clumpRaw * 0.72, sArc * 0.01, seed + 67);
        const microHair = snoise(bPos * 3.35 + tuftRaw * 0.88, sArc * 0.024, seed + 97);
        const foldRipple = snoise(sArc * 0.075 + tuftRaw * 1.35, bPos * 0.36, seed + 211);

        const tDiff = tuftRaw * 2 - 1;
        const rMainLin = 1 - (tDiff < 0 ? -tDiff : tDiff);
        const ridgeMain = sstep(0.12, 0.88, rMainLin * (1.65 - 0.65 * rMainLin));
        const mDiff = microHair * 2 - 1;
        const rFineLin = 1 - (mDiff < 0 ? -mDiff : mDiff);
        const ridgeFine = rFineLin * (1.42 - 0.42 * rFineLin);
        const hairPrimary = clamp(clumpRaw * 0.34 + ridgeMain * 0.48 + ridgeFine * 0.18, 0, 1);

        // Scalloped impasto lip pushed along brush edges
        const rimSide = uLat >= 0 ? 3.7 : 8.9;
        const rimCenter = 0.79 + (snoise(rimSide, sArc * 0.024, seed + 149) - 0.5) * 0.15;
        const rimBlob = sstep(0.22, 0.86, snoise(uLat * 4.2 + 1.7, sArc * 0.032, seed + 163));
        const rimDist = (absU - rimCenter) / 0.12;
        const rimBead =
          rimDist * rimDist < 6 ? Math.exp(-(rimDist * rimDist)) * (0.18 + 0.54 * rimBlob) : 0;
        const centerBody = Math.sqrt(Math.max(0, 1 - absU * absU * 0.55));

        const edgeTex = clumpRaw * 0.46 + tuftRaw * 0.36 + ridgeFine * 0.18;
        const edgeAlpha = sstep(0.08, 0.72, rawA - (1 - edgeTex) * (0.2 + 0.28 * edgeN));

        const brLoad = this.bristles[bo + 3];
        // Depletion creates authentic forked dry-bristle streaks just like main oilBrushPaint
        const depletionDry = clamp((1 - brLoad) * 0.55, 0, 0.62);
        const localDry = clamp(pDry * 0.75 + depletionDry, 0, 0.94);
        const sideRagged = sstep(0.55, 1.0, absU) * (0.22 + 0.34 * edgeN);
        const forkCut = clamp(localDry * 0.72 + sideRagged, 0, 0.92);
        const bristleMask = sstep(
          forkCut * 0.52 - 0.06,
          forkCut * 0.52 + 0.24,
          hairPrimary * 0.64 + tuftRaw * 0.36
        );

        const cov = clamp(edgeAlpha * bristleMask * pressOp, 0, 1);
        if (cov <= 0.015) continue;

        const idx = y * w + x;
        const wellIdx = this.protectedWellMask[idx];

        // A. Read & absorb from tray / fresh protected tube well
        if (wellIdx >= 0) {
          // Ever-fresh abundant tube reservoir: supplies 100% pure unpolluted pigment, NEVER modified!
          const freshTube = this.tubeWells[wellIdx].tube.rgb;
          const takeW = cov * (0.65 + fluid * 0.35);
          absorbR[bIdx] += freshTube[0] * takeW;
          absorbG[bIdx] += freshTube[1] * takeW;
          absorbB[bIdx] += freshTube[2] * takeW;
          absorbW[bIdx] += takeW;
          absorbFreshW[bIdx] += takeW;
          continue; // Protected well stays 100% untouched, fresh, and abundant
        }
        if (y < SHELF_DIVIDER_Y) continue; // Keep top fresh tube shelf clean around wells

        const trayMass = this.paintMass[idx];
        const trayR = this.pigmentR[idx];
        const trayG = this.pigmentG[idx];
        const trayB = this.pigmentB[idx];

        const brR = this.bristles[bo];
        const brG = this.bristles[bo + 1];
        const brB = this.bristles[bo + 2];

        if (trayMass > 0.025) {
          const takeW = clamp(trayMass * 0.58, 0, 1) * cov * pickupRate;
          absorbR[bIdx] += trayR * takeW;
          absorbG[bIdx] += trayG * takeW;
          absorbB[bIdx] += trayB * takeW;
          absorbW[bIdx] += takeW;
        }

        // B. Deposit & optically mix onto matte mixing region
        if (brLoad > 0.02) {
          const depAmt = brLoad * cov * depositRate * (0.6 + 0.4 * hairPrimary);
          if (trayMass <= 0.02) {
            this.pigmentR[idx] = brR;
            this.pigmentG[idx] = brG;
            this.pigmentB[idx] = brB;
            this.paintMass[idx] = clamp(depAmt * 1.45, 0, 2.25);
          } else {
            const mixT = clamp(depAmt / (trayMass * 0.8 + depAmt + 0.08), 0, 0.88);
            const mixed = kmMixRgb(trayR, trayG, trayB, brR, brG, brB, mixT);
            this.pigmentR[idx] = mixed[0];
            this.pigmentG[idx] = mixed[1];
            this.pigmentB[idx] = mixed[2];
            this.paintMass[idx] = clamp(trayMass + depAmt * 0.32 - cov * 0.035, 0, 2.25);
          }
          spreadOut[bIdx] += depAmt * 0.052;
        } else if (trayMass > 0.04) {
          this.paintMass[idx] = clamp(trayMass * (1 - 0.03 * cov), 0, 2.25);
        }

        // C. Sculpt exact Oil Brush impasto height profile (V-furrows + fold ripples + scalloped side beads)
        const totalMass = this.paintMass[idx];
        if (totalMass > 0.03) {
          const edgeBevel = sstep(0.04, 0.42, edgeAlpha) * sstep(1.0, 0.82, absU);
          const oilRidgeH =
            (centerBody * 0.34 +
              clumpRaw * 0.28 +
              ridgeMain * 0.44 +
              ridgeFine * 0.14 +
              (foldRipple - 0.5) * 0.14 +
              rimBead) *
            edgeBevel *
            (0.55 + 0.45 * bristleMask);
          const targetH = clamp(totalMass * (0.42 + oilRidgeH * 1.35), 0, 3.2);
          const sculptAlpha = clamp(cov * 0.72, 0, 0.88);
          this.paintHeight[idx] = this.paintHeight[idx] * (1 - sculptAlpha) + targetH * sculptAlpha;
        }
      }
    }

    // Commit absorbed paint into bristles & refresh full pure color if brushed through fresh tube well
    for (let i = 0; i < NUM_BRISTLES; i++) {
      const o = i * 4;
      const aw = absorbW[i];
      const freshW = absorbFreshW[i];
      const curLoad = this.bristles[o + 3];
      if (aw > 0.008) {
        const avgR = absorbR[i] / aw;
        const avgG = absorbG[i] / aw;
        const avgB = absorbB[i] / aw;
        if (curLoad <= 0.025 || freshW > aw * 0.45) {
          // Touching fresh tube well loads crisp pure pigment straight onto the filament
          const blendFresh = curLoad <= 0.025 ? 1 : clamp(0.45 + (freshW / (aw + 0.01)) * 0.5, 0.45, 0.95);
          const mixed =
            blendFresh >= 0.98
              ? [avgR, avgG, avgB]
              : kmMixRgb(this.bristles[o], this.bristles[o + 1], this.bristles[o + 2], avgR, avgG, avgB, blendFresh);
          this.bristles[o] = mixed[0];
          this.bristles[o + 1] = mixed[1];
          this.bristles[o + 2] = mixed[2];
          this.bristles[o + 3] = clamp(Math.max(curLoad, 0.94), 0, 1.0);
        } else {
          const transferT = clamp((aw * 0.24) / (curLoad + aw * 0.24 + 0.12), 0.03, 0.72);
          const mixed = kmMixRgb(
            this.bristles[o],
            this.bristles[o + 1],
            this.bristles[o + 2],
            avgR,
            avgG,
            avgB,
            transferT
          );
          this.bristles[o] = mixed[0];
          this.bristles[o + 1] = mixed[1];
          this.bristles[o + 2] = mixed[2];
          this.bristles[o + 3] = clamp(curLoad + aw * 0.16 - spreadOut[i] * 0.2, 0, 1.0);
        }
      } else if (curLoad > 0) {
        this.bristles[o + 3] = clamp(curLoad - spreadOut[i] * (0.26 + (1 - fluid) * 0.14), 0, 1.0);
      }
    }

    return [x0, y0, x1, y1];
  }

  /**
   * Spring-steel Palette Knife physics: planes paint smoothly with crisp edge beads
   * while keeping all protected tube wells untouched & ever-abundant.
   */
  private applyKnifeDab(
    cx: number,
    cy: number,
    radius: number,
    fluidity: number,
    pressure: number
  ): [number, number, number, number] | null {
    const ux = this.lastBrushDirX;
    const uy = this.lastBrushDirY;
    const nx = -uy;
    const ny = ux;

    const bladeWidth = radius * 1.12;
    const bladeThick = Math.max(4, radius * 0.34);
    const rBound = bladeWidth + 4;
    const x0 = clamp(Math.floor(cx - rBound), 0, this.width - 1);
    const y0 = clamp(Math.floor(cy - rBound), 0, this.height - 1);
    const x1 = clamp(Math.ceil(cx + rBound), 0, this.width - 1);
    const y1 = clamp(Math.ceil(cy + rBound), 0, this.height - 1);
    if (x1 < x0 || y1 < y0) return null;

    const press = clamp(pressure, 0.25, 1.0);
    const w = this.width;

    const absorbR = new Float32Array(NUM_BRISTLES);
    const absorbG = new Float32Array(NUM_BRISTLES);
    const absorbB = new Float32Array(NUM_BRISTLES);
    const absorbW = new Float32Array(NUM_BRISTLES);
    const absorbFreshW = new Float32Array(NUM_BRISTLES);
    const spreadOut = new Float32Array(NUM_BRISTLES);

    for (let y = y0; y <= y1; y++) {
      const dy = y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const along = dx * ux + dy * uy;
        const across = dx * nx + dy * ny;
        const uNorm = across / bladeWidth;
        const lNorm = along / bladeThick;
        if (Math.abs(uNorm) >= 1 || Math.abs(lNorm) >= 1) continue;

        const edgeSoft =
          clamp(1 - Math.pow(Math.abs(uNorm), 5), 0, 1) * clamp(1 - lNorm * lNorm, 0, 1);
        const fIdx = clamp((uNorm * 0.5 + 0.5) * (NUM_BRISTLES - 1), 0, NUM_BRISTLES - 1);
        const bIdx = Math.round(fIdx);
        const bo = bIdx * 4;

        const idx = y * w + x;
        const wellIdx = this.protectedWellMask[idx];
        if (wellIdx >= 0) {
          const freshTube = this.tubeWells[wellIdx].tube.rgb;
          const takeW = edgeSoft * 0.85;
          absorbR[bIdx] += freshTube[0] * takeW;
          absorbG[bIdx] += freshTube[1] * takeW;
          absorbB[bIdx] += freshTube[2] * takeW;
          absorbW[bIdx] += takeW;
          absorbFreshW[bIdx] += takeW;
          continue;
        }
        if (y < SHELF_DIVIDER_Y) continue;

        const trayMass = this.paintMass[idx];
        const brLoad = this.bristles[bo + 3];

        if (trayMass > 0.025) {
          const takeW = clamp(trayMass * 0.65, 0, 1) * edgeSoft * (0.42 + fluidity * 0.18) * press;
          absorbR[bIdx] += this.pigmentR[idx] * takeW;
          absorbG[bIdx] += this.pigmentG[idx] * takeW;
          absorbB[bIdx] += this.pigmentB[idx] * takeW;
          absorbW[bIdx] += takeW;
        }

        if (brLoad > 0.02) {
          const depAmt = brLoad * edgeSoft * (0.48 + fluidity * 0.18) * press;
          if (trayMass <= 0.02) {
            this.pigmentR[idx] = this.bristles[bo];
            this.pigmentG[idx] = this.bristles[bo + 1];
            this.pigmentB[idx] = this.bristles[bo + 2];
            this.paintMass[idx] = clamp(depAmt * 1.15, 0, 2.2);
          } else {
            const mixT = clamp(depAmt / (trayMass * 0.72 + depAmt + 0.06), 0, 0.92);
            const mixed = kmMixRgb(
              this.pigmentR[idx],
              this.pigmentG[idx],
              this.pigmentB[idx],
              this.bristles[bo],
              this.bristles[bo + 1],
              this.bristles[bo + 2],
              mixT
            );
            this.pigmentR[idx] = mixed[0];
            this.pigmentG[idx] = mixed[1];
            this.pigmentB[idx] = mixed[2];
            this.paintMass[idx] = clamp(trayMass + depAmt * 0.25, 0, 2.25);
          }
          spreadOut[bIdx] += depAmt * 0.05;
        }

        const massNow = this.paintMass[idx];
        if (massNow > 0.03) {
          const edgeBead = Math.abs(uNorm) > 0.78 ? 0.55 : 0;
          const flatH = clamp(massNow * 0.42 * (1.15 - press * 0.35) + edgeBead * massNow, 0, 3.0);
          this.paintHeight[idx] = this.paintHeight[idx] * 0.3 + flatH * 0.7;
        }
      }
    }

    for (let i = 0; i < NUM_BRISTLES; i++) {
      const o = i * 4;
      const aw = absorbW[i];
      const freshW = absorbFreshW[i];
      const curLoad = this.bristles[o + 3];
      if (aw > 0.008) {
        const avgR = absorbR[i] / aw;
        const avgG = absorbG[i] / aw;
        const avgB = absorbB[i] / aw;
        if (curLoad <= 0.025 || freshW > aw * 0.45) {
          const blendFresh = curLoad <= 0.025 ? 1 : clamp(0.48 + (freshW / (aw + 0.01)) * 0.5, 0.48, 0.96);
          const mixed =
            blendFresh >= 0.98
              ? [avgR, avgG, avgB]
              : kmMixRgb(this.bristles[o], this.bristles[o + 1], this.bristles[o + 2], avgR, avgG, avgB, blendFresh);
          this.bristles[o] = mixed[0];
          this.bristles[o + 1] = mixed[1];
          this.bristles[o + 2] = mixed[2];
          this.bristles[o + 3] = clamp(Math.max(curLoad, 0.94), 0, 1.0);
        } else {
          const transferT = clamp((aw * 0.3) / (curLoad + aw * 0.3 + 0.1), 0.05, 0.8);
          const mixed = kmMixRgb(
            this.bristles[o],
            this.bristles[o + 1],
            this.bristles[o + 2],
            avgR,
            avgG,
            avgB,
            transferT
          );
          this.bristles[o] = mixed[0];
          this.bristles[o + 1] = mixed[1];
          this.bristles[o + 2] = mixed[2];
          this.bristles[o + 3] = clamp(curLoad + aw * 0.14 - spreadOut[i] * 0.18, 0, 1.0);
        }
      } else if (curLoad > 0) {
        this.bristles[o + 3] = clamp(curLoad - spreadOut[i] * 0.25, 0, 1.0);
      }
    }

    return [x0, y0, x1, y1];
  }

  /**
   * True physical eyedropper reading UNLIT pigment (composited over porcelain tray only when paint glaze is thin).
   */
  samplePigmentAt(px: number, py: number): [number, number, number] | null {
    const cx = clamp(Math.round(px), 0, this.width - 1);
    const cy = clamp(Math.round(py), 0, this.height - 1);
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let wSum = 0;

    for (let dy = -2; dy <= 2; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= this.height) continue;
      for (let dx = -2; dx <= 2; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= this.width) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 > 5) continue;
        const kernel = d2 === 0 ? 1.8 : 1 / (1 + d2 * 0.45);
        const idx = y * this.width + x;
        const mass = this.paintMass[idx];
        if (mass > 0.025) {
          // Always pick pure unlit pigment (never dilute with porcelain white tray base)
          const w = kernel * clamp(mass * 2.8, 0.16, 1);
          rSum += this.pigmentR[idx] * w;
          gSum += this.pigmentG[idx] * w;
          bSum += this.pigmentB[idx] * w;
          wSum += w;
        }
      }
    }

    if (wSum <= 0.04) return null;
    return [
      clamp(Math.round(rSum / wSum), 0, 255),
      clamp(Math.round(gSum / wSum), 0, 255),
      clamp(Math.round(bSum / wSum), 0, 255),
    ];
  }

  /**
   * Samples a 24-filament multi-color patch from the tray around `(px, py)` along its axis of highest
   * color contrast so imperfectly blended swirls transfer directly into Oil Brush ribbons.
   */
  sampleDirtyRibbonAt(
    px: number,
    py: number,
    patchRadius = 26
  ): { primary: [number, number, number]; ribbon: number[] } | null {
    const r = clamp(patchRadius, 12, 46);
    const angles = [0, Math.PI * 0.25, Math.PI * 0.5, Math.PI * 0.75];
    let bestAngle = -0.35;
    let bestScore = -1;

    for (const ang of angles) {
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0;
      let count = 0;
      for (let k = -4; k <= 4; k++) {
        const t = (k / 4) * r;
        const sample = this.samplePigmentAt(px + ca * t, py + sa * t);
        if (sample) {
          count++;
          if (sample[0] < minR) minR = sample[0];
          if (sample[0] > maxR) maxR = sample[0];
          if (sample[1] < minG) minG = sample[1];
          if (sample[1] > maxG) maxG = sample[1];
          if (sample[2] < minB) minB = sample[2];
          if (sample[2] > maxB) maxB = sample[2];
        }
      }
      const spread = count >= 2 ? (maxR - minR) + (maxG - minG) + (maxB - minB) + count * 4 : count;
      if (spread > bestScore) {
        bestScore = spread;
        bestAngle = ang;
      }
    }

    const ux = Math.cos(bestAngle);
    const uy = Math.sin(bestAngle);
    const nx = -uy;
    const ny = ux;

    const rawSlots: Array<[number, number, number] | null> = new Array(DIRTY_RIBBON_SLOTS).fill(null);
    let anyHit = false;

    for (let s = 0; s < DIRTY_RIBBON_SLOTS; s++) {
      const u = (s / (DIRTY_RIBBON_SLOTS - 1)) * 2 - 1;
      const sx = px + ux * (u * r);
      const sy = py + uy * (u * r);
      // Sample direct station first; if thin/empty check subtle orthogonal offsets in the patch
      let col = this.samplePigmentAt(sx, sy);
      if (!col) {
        col =
          this.samplePigmentAt(sx + nx * (r * 0.28), sy + ny * (r * 0.28)) ??
          this.samplePigmentAt(sx - nx * (r * 0.28), sy - ny * (r * 0.28));
      }
      if (col) {
        rawSlots[s] = col;
        anyHit = true;
      }
    }

    if (!anyHit) return null;

    const centerSample = this.samplePigmentAt(px, py);
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let hitCount = 0;
    for (let s = 0; s < DIRTY_RIBBON_SLOTS; s++) {
      const c = rawSlots[s];
      if (c) {
        sumR += c[0];
        sumG += c[1];
        sumB += c[2];
        hitCount++;
      }
    }
    const primary: [number, number, number] = centerSample ?? [
      clamp(Math.round(sumR / Math.max(1, hitCount)), 0, 255),
      clamp(Math.round(sumG / Math.max(1, hitCount)), 0, 255),
      clamp(Math.round(sumB / Math.max(1, hitCount)), 0, 255),
    ];

    const ribbon: number[] = [];
    for (let s = 0; s < DIRTY_RIBBON_SLOTS; s++) {
      let c = rawSlots[s];
      if (!c) {
        for (let d = 1; d < DIRTY_RIBBON_SLOTS; d++) {
          if (s - d >= 0 && rawSlots[s - d]) {
            c = rawSlots[s - d];
            break;
          }
          if (s + d < DIRTY_RIBBON_SLOTS && rawSlots[s + d]) {
            c = rawSlots[s + d];
            break;
          }
        }
      }
      const resolved = c ?? primary;
      ribbon.push(resolved[0], resolved[1], resolved[2]);
    }

    return { primary, ribbon };
  }

  /**
   * Renders rich **matte velvety impasto relief** with soft studio directional volume,
   * deep V-furrow crevice shading, and gentle mound drop shadows onto the white tray (zero harsh shiny glare).
   */
  renderRegion(x0: number, y0: number, x1: number, y1: number): void {
    const w = this.width;
    const h = this.height;
    const minX = clamp(x0, 0, w - 1);
    const minY = clamp(y0, 0, h - 1);
    const maxX = clamp(x1, 0, w - 1);
    const maxY = clamp(y1, 0, h - 1);

    // Diffused soft studio key light angled upper-left (-0.42, -0.52, 0.74)
    const lx = -0.42;
    const ly = -0.52;
    const lz = 0.74;
    const hx = -0.22;
    const hy = -0.27;
    const hz = 0.937;

    for (let y = minY; y <= maxY; y++) {
      const yUp = y > 0 ? y - 1 : 0;
      const yDn = y < h - 1 ? y + 1 : h - 1;
      for (let x = minX; x <= maxX; x++) {
        const idx = y * w + x;
        const out = idx * 4;
        const mass = this.paintMass[idx];

        let baseR = this.trayBaseR[idx];
        let baseG = this.trayBaseG[idx];
        let baseB = this.trayBaseB[idx];

        // Soft ambient drop shadow cast from thick mounds onto surrounding porcelain tray
        if (mass < 0.75) {
          const sx1 = clamp(x - 3, 0, w - 1);
          const sy1 = clamp(y - 3, 0, h - 1);
          const sx2 = clamp(x - 1, 0, w - 1);
          const sy2 = clamp(y - 1, 0, h - 1);
          const casterH =
            this.paintHeight[sy1 * w + sx1] * 0.55 + this.paintHeight[sy2 * w + sx2] * 0.45;
          const selfH = this.paintHeight[idx];
          const shadowRelief = Math.max(0, casterH - selfH - 0.14);
          if (shadowRelief > 0) {
            const shadowDark = clamp(shadowRelief * 14, 0, 22);
            baseR -= shadowDark;
            baseG -= shadowDark;
            baseB -= shadowDark * 0.88;
          }
        }

        if (mass <= 0.012) {
          this.rgba[out] = clamp(Math.round(baseR), 0, 255);
          this.rgba[out + 1] = clamp(Math.round(baseG), 0, 255);
          this.rgba[out + 2] = clamp(Math.round(baseB), 0, 255);
          this.rgba[out + 3] = 255;
          continue;
        }

        const xLt = x > 0 ? x - 1 : 0;
        const xRt = x < w - 1 ? x + 1 : w - 1;
        const dhdx = (this.paintHeight[y * w + xRt] - this.paintHeight[y * w + xLt]) * 0.95;
        const dhdy = (this.paintHeight[yDn * w + x] - this.paintHeight[yUp * w + x]) * 0.95;

        const invN = 1 / Math.sqrt(dhdx * dhdx + dhdy * dhdy + 1);
        const nx = -dhdx * invN;
        const ny = -dhdy * invN;
        const nz = invN;

        const nDotL = clamp(nx * lx + ny * ly + nz * lz, 0.25, 1.0);
        // Sculpted matte diffuse response (preserves pigment richness + 3D relief with zero plastic shine)
        const shade = 0.85 + nDotL * 0.2;

        // Ultra-subtle velvety sheen only on fresh tube mounds (barely perceptible); completely matte in mixing area
        const isWell = this.protectedWellMask[idx] >= 0;
        const nDotH = Math.max(0, nx * hx + ny * hy + nz * hz);
        const matteVelvet = isWell
          ? Math.pow(nDotH, 16) * clamp(mass, 0, 0.9) * 14
          : Math.pow(nDotH, 10) * clamp(mass, 0, 0.8) * 5;

        const cov = clamp(mass * 1.55, 0, 1);
        const smoothCov = cov * cov * (3 - 2 * cov);

        let litR = this.pigmentR[idx] * shade + matteVelvet;
        let litG = this.pigmentG[idx] * shade + matteVelvet;
        let litB = this.pigmentB[idx] * shade + matteVelvet;

        // Crevice ambient occlusion inside deep hog-bristle V-furrows
        const slope = Math.abs(dhdx) + Math.abs(dhdy);
        if (slope > 0.3 && nDotL < 0.58) {
          const ao = clamp((slope - 0.3) * 16, 0, 18);
          litR -= ao;
          litG -= ao;
          litB -= ao * 0.92;
        }

        this.rgba[out] = clamp(Math.round(baseR * (1 - smoothCov) + litR * smoothCov), 0, 255);
        this.rgba[out + 1] = clamp(Math.round(baseG * (1 - smoothCov) + litG * smoothCov), 0, 255);
        this.rgba[out + 2] = clamp(Math.round(baseB * (1 - smoothCov) + litB * smoothCov), 0, 255);
        this.rgba[out + 3] = 255;
      }
    }
  }

  private markDirty(x0: number, y0: number, x1: number, y1: number): void {
    if (!this.hasDirty) {
      this.dirtyX0 = x0;
      this.dirtyY0 = y0;
      this.dirtyX1 = x1;
      this.dirtyY1 = y1;
      this.hasDirty = true;
    } else {
      if (x0 < this.dirtyX0) this.dirtyX0 = x0;
      if (y0 < this.dirtyY0) this.dirtyY0 = y0;
      if (x1 > this.dirtyX1) this.dirtyX1 = x1;
      if (y1 > this.dirtyY1) this.dirtyY1 = y1;
    }
  }

  consumeDirtyRect(): { x0: number; y0: number; x1: number; y1: number } | null {
    if (!this.hasDirty) return null;
    const rect = {
      x0: this.dirtyX0,
      y0: this.dirtyY0,
      x1: this.dirtyX1,
      y1: this.dirtyY1,
    };
    this.hasDirty = false;
    return rect;
  }
}
