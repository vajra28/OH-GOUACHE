import { LayerMeta } from '../types/studio';
import { MaskingTapeStrip } from './maskingTape';
import {
  PAPER_TILE_SIZE,
  UNDERPAINT_WASH_H,
  UNDERPAINT_WASH_W,
  drawUnderpaintWashCover,
  renderPaperBackgroundTile,
  renderUnderpaintWashRgba,
} from './paperTexture';

export interface SketchbookAlbum {
  id: string;
  name: string;
  coverColor: string;
  accentColor: string;
  createdAt: number;
  updatedAt: number;
}

export interface SketchbookPageMeta {
  id: string;
  albumId: string;
  title: string;
  pageNumber: number;
  width: number;
  height: number;
  layerCount: number;
  hasContent: boolean;
  hasAnimation: boolean;
  thumbDataUrl: string;
  paperVisible: boolean;
  canvasTextureEnabled: boolean;
  canvasTextureScale: number;
  wetPaper: boolean;
  paperUnderpaint?: number;
  paperUnderpaintColor?: string;
  createdAt: number;
  updatedAt: number;
}

export interface StoredLayerPayload {
  meta: LayerMeta;
  pngBlob: Blob;
}

export interface SketchbookPageData {
  id: string;
  layers: StoredLayerPayload[];
  activeLayerId: string;
  tapeStrips: MaskingTapeStrip[];
  tapeEnabled: boolean;
  animationMode?: boolean;
  animFps?: number;
  animFrames?: Array<{
    id: string;
    name?: string;
    holdCount: number;
    layers: StoredLayerPayload[];
    activeLayerId: string;
    isBlankCel?: boolean;
  }>;
  activeAnimFrameIdx?: number;
}

export interface SketchbookCoverSwatch {
  id: string;
  label: string;
  coverColor: string;
  accentColor: string;
}

export const SKETCHBOOK_COVER_SWATCHES: SketchbookCoverSwatch[] = [
  { id: 'linen', label: 'Raw Linen', coverColor: '#3a3630', accentColor: '#d9c5a0' },
  { id: 'indigo', label: 'Indigo Cloth', coverColor: '#23314a', accentColor: '#c9d7ee' },
  { id: 'forest', label: 'Moss Buckram', coverColor: '#25382e', accentColor: '#bfd2c4' },
  { id: 'umber', label: 'Burnt Umber', coverColor: '#442c24', accentColor: '#e2c1ab' },
  { id: 'slate', label: 'Slate Blue', coverColor: '#2c3742', accentColor: '#cad6e2' },
  { id: 'claret', label: 'Claret Cloth', coverColor: '#472530', accentColor: '#e6c2cd' },
];

export const DEFAULT_ALBUM_ID = 'album-studio-sketchbook';

const DB_NAME = 'gouache-studio-sketchbook-v1';
const DB_VERSION = 1;
const STORE_ALBUMS = 'albums';
const STORE_PAGES = 'pages';
const STORE_PAGE_DATA = 'pageData';

let dbPromise: Promise<IDBDatabase | null> | null = null;

// In-memory fallback if IndexedDB is unavailable (e.g., restricted private iframe)
const memAlbums = new Map<string, SketchbookAlbum>();
const memPages = new Map<string, SketchbookPageMeta>();
const memPageData = new Map<string, SketchbookPageData>();

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_ALBUMS)) {
          db.createObjectStore(STORE_ALBUMS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_PAGES)) {
          const pagesStore = db.createObjectStore(STORE_PAGES, { keyPath: 'id' });
          pagesStore.createIndex('by_album', 'albumId', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_PAGE_DATA)) {
          db.createObjectStore(STORE_PAGE_DATA, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function idbTxDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export function createDefaultAlbum(): SketchbookAlbum {
  const now = Date.now();
  return {
    id: DEFAULT_ALBUM_ID,
    name: 'Studio Sketchbook',
    coverColor: SKETCHBOOK_COVER_SWATCHES[0].coverColor,
    accentColor: SKETCHBOOK_COVER_SWATCHES[0].accentColor,
    createdAt: now,
    updatedAt: now,
  };
}

export async function listAlbums(): Promise<SketchbookAlbum[]> {
  const db = await openDb();
  if (!db) {
    if (memAlbums.size === 0) {
      const def = createDefaultAlbum();
      memAlbums.set(def.id, def);
    }
    return Array.from(memAlbums.values()).sort((a, b) => a.createdAt - b.createdAt);
  }
  const tx = db.transaction(STORE_ALBUMS, 'readwrite');
  const store = tx.objectStore(STORE_ALBUMS);
  const albums = (await idbReq(store.getAll())) as SketchbookAlbum[];
  if (albums.length === 0) {
    const def = createDefaultAlbum();
    store.put(def);
    await idbTxDone(tx);
    return [def];
  }
  await idbTxDone(tx);
  return albums.sort((a, b) => a.createdAt - b.createdAt);
}

export async function saveAlbum(album: SketchbookAlbum): Promise<void> {
  const next = { ...album, updatedAt: Date.now() };
  const db = await openDb();
  if (!db) {
    memAlbums.set(next.id, next);
    return;
  }
  const tx = db.transaction(STORE_ALBUMS, 'readwrite');
  tx.objectStore(STORE_ALBUMS).put(next);
  await idbTxDone(tx);
}

export async function deleteAlbum(albumId: string, fallbackAlbumId = DEFAULT_ALBUM_ID): Promise<void> {
  if (albumId === DEFAULT_ALBUM_ID) return;
  const db = await openDb();
  if (!db) {
    memAlbums.delete(albumId);
    for (const [pid, meta] of memPages.entries()) {
      if (meta.albumId === albumId) {
        memPages.set(pid, { ...meta, albumId: fallbackAlbumId, updatedAt: Date.now() });
      }
    }
    return;
  }
  const tx = db.transaction([STORE_ALBUMS, STORE_PAGES], 'readwrite');
  const albumStore = tx.objectStore(STORE_ALBUMS);
  const pageStore = tx.objectStore(STORE_PAGES);
  const allPages = (await idbReq(pageStore.getAll())) as SketchbookPageMeta[];
  for (const p of allPages) {
    if (p.albumId === albumId) {
      pageStore.put({ ...p, albumId: fallbackAlbumId, updatedAt: Date.now() });
    }
  }
  albumStore.delete(albumId);
  await idbTxDone(tx);
}

function normalizePageNumbers(pages: SketchbookPageMeta[]): SketchbookPageMeta[] {
  const byAlbum = new Map<string, SketchbookPageMeta[]>();
  for (const p of pages) {
    const arr = byAlbum.get(p.albumId) ?? [];
    arr.push(p);
    byAlbum.set(p.albumId, arr);
  }
  const out: SketchbookPageMeta[] = [];
  for (const arr of byAlbum.values()) {
    arr.sort((a, b) => {
      if (a.pageNumber !== b.pageNumber) return a.pageNumber - b.pageNumber;
      return a.createdAt - b.createdAt;
    });
    for (let i = 0; i < arr.length; i++) {
      out.push({ ...arr[i], pageNumber: i + 1 });
    }
  }
  return out;
}

export async function listPageMetas(albumId?: string): Promise<SketchbookPageMeta[]> {
  const db = await openDb();
  let all: SketchbookPageMeta[];
  if (!db) {
    all = Array.from(memPages.values());
  } else {
    const tx = db.transaction(STORE_PAGES, 'readonly');
    all = (await idbReq(tx.objectStore(STORE_PAGES).getAll())) as SketchbookPageMeta[];
    await idbTxDone(tx);
  }
  const normalized = normalizePageNumbers(all);
  const filtered = albumId ? normalized.filter((p) => p.albumId === albumId) : normalized;
  return filtered.sort((a, b) => {
    if (a.albumId !== b.albumId) return a.albumId.localeCompare(b.albumId);
    if (a.pageNumber !== b.pageNumber) return a.pageNumber - b.pageNumber;
    return a.createdAt - b.createdAt;
  });
}

export async function savePageDocument(
  meta: SketchbookPageMeta,
  data: SketchbookPageData
): Promise<void> {
  const attemptWrite = async (db: IDBDatabase): Promise<void> => {
    const tx = db.transaction([STORE_PAGES, STORE_PAGE_DATA, STORE_ALBUMS], 'readwrite');
    tx.objectStore(STORE_PAGES).put(meta);
    tx.objectStore(STORE_PAGE_DATA).put(data);
    const albStore = tx.objectStore(STORE_ALBUMS);
    const existingAlb = (await idbReq(albStore.get(meta.albumId))) as SketchbookAlbum | undefined;
    if (existingAlb) {
      albStore.put({ ...existingAlb, updatedAt: Date.now() });
    }
    await idbTxDone(tx);
  };

  let db = await openDb();
  if (!db) {
    memPages.set(meta.id, meta);
    memPageData.set(meta.id, data);
    const alb = memAlbums.get(meta.albumId);
    if (alb) memAlbums.set(alb.id, { ...alb, updatedAt: Date.now() });
    return;
  }
  try {
    await attemptWrite(db);
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'InvalidStateError' || name === 'TransactionInactiveError') {
      dbPromise = null;
      db = await openDb();
      if (db) {
        await attemptWrite(db);
        return;
      }
    }
    throw err;
  }
}

export async function loadPageData(pageId: string): Promise<SketchbookPageData | null> {
  const db = await openDb();
  if (!db) {
    return memPageData.get(pageId) ?? null;
  }
  const tx = db.transaction(STORE_PAGE_DATA, 'readonly');
  const res = (await idbReq(tx.objectStore(STORE_PAGE_DATA).get(pageId))) as
    | SketchbookPageData
    | undefined;
  await idbTxDone(tx);
  return res ?? null;
}

export async function loadPageMeta(pageId: string): Promise<SketchbookPageMeta | null> {
  const db = await openDb();
  if (!db) {
    return memPages.get(pageId) ?? null;
  }
  const tx = db.transaction(STORE_PAGES, 'readonly');
  const res = (await idbReq(tx.objectStore(STORE_PAGES).get(pageId))) as
    | SketchbookPageMeta
    | undefined;
  await idbTxDone(tx);
  return res ?? null;
}

export async function updatePageMeta(
  pageId: string,
  patch: Partial<Pick<SketchbookPageMeta, 'title' | 'albumId' | 'pageNumber'>>
): Promise<SketchbookPageMeta | null> {
  const db = await openDb();
  if (!db) {
    const cur = memPages.get(pageId);
    if (!cur) return null;
    const next = { ...cur, ...patch, updatedAt: Date.now() };
    memPages.set(pageId, next);
    return next;
  }
  const tx = db.transaction(STORE_PAGES, 'readwrite');
  const store = tx.objectStore(STORE_PAGES);
  const cur = (await idbReq(store.get(pageId))) as SketchbookPageMeta | undefined;
  if (!cur) {
    await idbTxDone(tx);
    return null;
  }
  let nextPageNumber = patch.pageNumber ?? cur.pageNumber;
  if (patch.albumId && patch.albumId !== cur.albumId && patch.pageNumber === undefined) {
    const all = (await idbReq(store.getAll())) as SketchbookPageMeta[];
    const targetCount = all.filter((p) => p.albumId === patch.albumId).length;
    nextPageNumber = targetCount + 1;
  }
  const next: SketchbookPageMeta = {
    ...cur,
    ...patch,
    pageNumber: nextPageNumber,
    updatedAt: Date.now(),
  };
  store.put(next);
  await idbTxDone(tx);
  return next;
}

export async function duplicatePageDocument(pageId: string): Promise<SketchbookPageMeta | null> {
  const meta = await loadPageMeta(pageId);
  const data = await loadPageData(pageId);
  if (!meta || !data) return null;
  const siblingPages = await listPageMetas(meta.albumId);
  const now = Date.now();
  const newId = `page-${now}-${Math.random().toString(36).slice(2, 7)}`;
  const nextMeta: SketchbookPageMeta = {
    ...meta,
    id: newId,
    title: `${meta.title} Copy`,
    pageNumber: siblingPages.length + 1,
    createdAt: now,
    updatedAt: now,
  };
  const nextData: SketchbookPageData = {
    ...data,
    id: newId,
  };
  await savePageDocument(nextMeta, nextData);
  return nextMeta;
}

export async function deletePageDocument(pageId: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memPages.delete(pageId);
    memPageData.delete(pageId);
    return;
  }
  const tx = db.transaction([STORE_PAGES, STORE_PAGE_DATA], 'readwrite');
  tx.objectStore(STORE_PAGES).delete(pageId);
  tx.objectStore(STORE_PAGE_DATA).delete(pageId);
  await idbTxDone(tx);
}

/**
 * Converts an offscreen canvas into a lossless PNG Blob (zero base64 overhead).
 */
export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) {
      reject(new Error('Cannot encode empty canvas'));
      return;
    }
    try {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Failed to encode layer PNG'));
        },
        'image/png'
      );
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Failed to encode layer PNG'));
    }
  });
}

/**
 * Decodes a PNG Blob back into a fresh offscreen canvas of exact (w, h) dimensions.
 * Uses createImageBitmap when available for off-main-thread decoding on S24 Ultra / iPad.
 */
export async function pngBlobToCanvas(
  blob: Blob,
  w: number,
  h: number
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob);
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    return canvas;
  }

  const url = URL.createObjectURL(blob);
  try {
    await new Promise<void>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, w, h);
        resolve();
      };
      img.onerror = () => reject(new Error('Failed to decode saved layer image'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
  return canvas;
}

let cachedPaperTileUrl: string | null = null;

/**
 * Generates a single 100% offline photographic 300gsm cold-press cotton paper tile URL
 * so the Sketchbook Library matches the real paper grain users paint on (zero network calls).
 */
export function getSketchbookPaperTileUrl(): string {
  if (cachedPaperTileUrl) return cachedPaperTileUrl;
  if (typeof document === 'undefined') return '';
  const c = document.createElement('canvas');
  c.width = PAPER_TILE_SIZE;
  c.height = PAPER_TILE_SIZE;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(PAPER_TILE_SIZE, PAPER_TILE_SIZE);
  renderPaperBackgroundTile(img.data, false, -45, true, false);
  ctx.putImageData(img, 0, 0);
  cachedPaperTileUrl = c.toDataURL('image/jpeg', 0.86);
  return cachedPaperTileUrl;
}

/**
 * Quickly checks whether a canvas has any non-transparent painted pixels.
 */
export function canvasHasVisiblePaint(canvas: HTMLCanvasElement | undefined): boolean {
  if (!canvas || canvas.width <= 0 || canvas.height <= 0) return false;
  const sampleW = Math.min(64, canvas.width);
  const sampleH = Math.min(64, canvas.height);
  const tmp = document.createElement('canvas');
  tmp.width = sampleW;
  tmp.height = sampleH;
  const ctx = tmp.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(canvas, 0, 0, sampleW, sampleH);
  const data = ctx.getImageData(0, 0, sampleW, sampleH).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 4) return true;
  }
  return false;
}

/**
 * Renders a crisp lightweight thumbnail preview (max 640px edge) composited onto
 * the document's exact paper setting so sketchbook pages flip at a locked 60fps.
 */
export function renderSketchbookThumbnail(
  layers: LayerMeta[],
  canvases: Map<string, HTMLCanvasElement>,
  docW: number,
  docH: number,
  paperVisible: boolean,
  canvasTextureEnabled: boolean,
  wetPaper: boolean,
  maxEdge = 640,
  paperUnderpaint = 0,
  paperUnderpaintColor = '#d9a441'
): string {
  if (typeof document === 'undefined' || docW <= 0 || docH <= 0) return '';
  const scale = Math.min(1, maxEdge / Math.max(docW, docH));
  const tw = Math.max(64, Math.round(docW * scale));
  const th = Math.max(64, Math.round(docH * scale));
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  if (paperVisible) {
    if (canvasTextureEnabled) {
      const tile = document.createElement('canvas');
      tile.width = PAPER_TILE_SIZE;
      tile.height = PAPER_TILE_SIZE;
      const tctx = tile.getContext('2d');
      if (tctx) {
        const img = tctx.createImageData(PAPER_TILE_SIZE, PAPER_TILE_SIZE);
        renderPaperBackgroundTile(img.data, false, -45, true, wetPaper);
        tctx.putImageData(img, 0, 0);
        const pat = ctx.createPattern(tile, 'repeat');
        if (pat) {
          ctx.fillStyle = pat;
          ctx.fillRect(0, 0, tw, th);
        } else {
          ctx.fillStyle = wetPaper ? '#ececea' : '#f8f5ed';
          ctx.fillRect(0, 0, tw, th);
        }
      }
    } else {
      ctx.fillStyle = wetPaper ? '#ececea' : '#f8f5ed';
      ctx.fillRect(0, 0, tw, th);
    }
    if (paperUnderpaint > 0) {
      const wc = document.createElement('canvas');
      wc.width = UNDERPAINT_WASH_W;
      wc.height = UNDERPAINT_WASH_H;
      const wctx = wc.getContext('2d');
      if (wctx) {
        const wimg = wctx.createImageData(UNDERPAINT_WASH_W, UNDERPAINT_WASH_H);
        renderUnderpaintWashRgba(wimg.data, paperUnderpaintColor, wetPaper);
        wctx.putImageData(wimg, 0, 0);
        drawUnderpaintWashCover(ctx, wc, tw, th, paperUnderpaint, 0, 0, tw, th);
      }
    }
  } else {
    ctx.fillStyle = '#24242b';
    ctx.fillRect(0, 0, tw, th);
  }

  // Respect clipping mask grouping cleanly
  let baseLayer: LayerMeta | null = null;
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (!l.visible) {
      if (!l.clipped) baseLayer = null;
      continue;
    }
    const lc = canvases.get(l.id);
    if (!lc) {
      if (!l.clipped) baseLayer = l;
      continue;
    }
    if (!l.clipped) {
      baseLayer = l;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, l.opacity / 100));
      ctx.drawImage(lc, 0, 0, tw, th);
      ctx.restore();
    } else if (baseLayer && baseLayer.visible) {
      const bc = canvases.get(baseLayer.id);
      if (bc) {
        const clipTmp = document.createElement('canvas');
        clipTmp.width = tw;
        clipTmp.height = th;
        const cctx = clipTmp.getContext('2d');
        if (cctx) {
          cctx.drawImage(lc, 0, 0, tw, th);
          cctx.globalCompositeOperation = 'source-in';
          cctx.drawImage(bc, 0, 0, tw, th);
          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, l.opacity / 100));
          ctx.drawImage(clipTmp, 0, 0);
          ctx.restore();
        }
      }
    }
  }

  return c.toDataURL('image/jpeg', 0.84);
}

export function formatRelativeDate(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
