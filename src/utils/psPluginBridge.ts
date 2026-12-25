// Zero-dependency bridge for running Gouache Studio inside Adobe Photoshop (UXP WebView or CEP HTML5 panel)
// When running in a standard mobile/desktop browser or PWA, calls no-op cleanly.

import type { PenAnchor, PenPathData, PsActiveBrushInfo } from '../types/studio';

declare global {
  interface Window {
    uxpHost?: {
      postMessage?: (msg: unknown) => void;
    };
    __adobe_cep__?: {
      evalScript?: (script: string, cb?: (res: string) => void) => void;
    };
    AndroidExportBridge?: {
      savePng?: (dataUrl: string, filename: string) => boolean;
    };
  }
}

export function trySavePngToAndroidBridge(dataUrl: string, filename: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.AndroidExportBridge && typeof window.AndroidExportBridge.savePng === 'function') {
      return Boolean(window.AndroidExportBridge.savePng(dataUrl, filename));
    }
  } catch {}
  return false;
}

export type PsHostKind = 'uxp' | 'cep' | 'webview' | null;

export type PsExportMode =
  | 'flattened'
  | 'active-layer'
  | 'ps-selection-fill'
  | 'ps-selection-erase'
  | 'ps-selection-smudge'
  | 'ps-brush-fill'
  | 'ps-brush-erase'
  | 'ps-brush-smudge';

export type PsHostInboundMessage =
  | { source: 'gouache-ps-host'; type: 'request-export'; mode?: PsExportMode; maxWidth?: number; maxHeight?: number }
  | { source: 'gouache-ps-host'; type: 'request-studio-state' }
  | { source: 'gouache-ps-host'; type: 'match-doc-size'; width: number; height: number }
  | {
      source: 'gouache-ps-host';
      type: 'sync-fg-color';
      r: number;
      g: number;
      b: number;
      dirtyColors?: number[] | null;
      fromPsPicker?: boolean;
      keepDirty?: boolean;
    }
  | {
      source: 'gouache-ps-host';
      type: 'ps-bin-start';
      transferId: string;
      totalBytes: number;
      totalChunks: number;
    }
  | {
      source: 'gouache-ps-host';
      type: 'ps-bin-chunk';
      transferId: string;
      index: number;
      dataBase64: string;
    }
  | {
      source: 'gouache-ps-host';
      type: 'render-ps-selection';
      ox: number;
      oy: number;
      width: number;
      height: number;
      docWidth?: number;
      docHeight?: number;
      maskBase64?: string;
      maskTransferId?: string;
      maskRleBase64?: string;
      maskRleTransferId?: string;
      srcOx?: number;
      srcOy?: number;
      srcWidth?: number;
      srcHeight?: number;
      srcBase64?: string;
      srcTransferId?: string;
      srcRleBase64?: string;
      srcRleTransferId?: string;
      fgRgb?: [number, number, number];
    }
  | {
      source: 'gouache-ps-host';
      type: 'render-ps-brush';
      ox: number;
      oy: number;
      width: number;
      height: number;
      docWidth?: number;
      docHeight?: number;
      maskBase64?: string;
      maskTransferId?: string;
      maskRleBase64?: string;
      maskRleTransferId?: string;
      srcOx?: number;
      srcOy?: number;
      srcWidth?: number;
      srcHeight?: number;
      srcBase64?: string;
      srcTransferId?: string;
      srcRleBase64?: string;
      srcRleTransferId?: string;
      fgRgb?: [number, number, number];
      isEraser?: boolean;
    }
  | {
      source: 'gouache-ps-host';
      type: 'import-pixels';
      width: number;
      height: number;
      components: 3 | 4;
      rgbaBase64: string;
      layerName?: string;
      matchDocSize?: boolean;
    }
  | {
      source: 'gouache-ps-host';
      type: 'import-data-url';
      width: number;
      height: number;
      dataUrl: string;
      layerName?: string;
      matchDocSize?: boolean;
    }
  | {
      source: 'gouache-ps-host';
      type: 'ps-brush-info';
      info: PsActiveBrushInfo;
    }
  | {
      source: 'gouache-ps-host';
      type: 'ps-pen-path-imported';
      path: PenPathData;
      docWidth: number;
      docHeight: number;
    }
  | {
      source: 'gouache-ps-host';
      type: 'ps-pen-stroke-done';
      ok: boolean;
      reason?: string;
    }
  | {
      source: 'gouache-ps-host';
      type: 'start-ps-puppet';
      docId: number;
      layerId: number;
      layerName: string;
      docWidth: number;
      docHeight: number;
      origOx: number;
      origOy: number;
      origW: number;
      origH: number;
      hadSelection: boolean;
      cutoutRleBase64?: string;
      cutoutRleTransferId?: string;
      cutoutBase64?: string;
      cutoutTransferId?: string;
      backdropWidth: number;
      backdropHeight: number;
      backdropRleBase64?: string;
      backdropRleTransferId?: string;
      backdropBase64?: string;
      backdropTransferId?: string;
    }
  | {
      source: 'gouache-ps-host';
      type: 'ps-puppet-done';
      ok: boolean;
      reason?: string;
    };

export function detectPhotoshopHost(): PsHostKind {
  if (typeof window === 'undefined') return null;
  if (window.uxpHost && typeof window.uxpHost.postMessage === 'function') return 'uxp';
  if (window.__adobe_cep__ && typeof window.__adobe_cep__.evalScript === 'function') return 'cep';
  try {
    if (window.parent !== window && typeof window.parent.postMessage === 'function') {
      const ua = (window.navigator?.userAgent || '').toLowerCase();
      if (ua.includes('photoshop') || ua.includes('uxp') || ua.includes('cep')) {
        return 'webview';
      }
    }
  } catch {}
  return null;
}

export function notifyPhotoshopHostReady(): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.uxpHost?.postMessage) {
      window.uxpHost.postMessage({ source: 'gouache-studio', type: 'ready' });
    }
  } catch {}
}

export type PsToolId =
  | 'lassoTool'
  | 'marqueeRectTool'
  | 'marqueeEllipTool'
  | 'paintbrushTool'
  | 'penTool'
  | 'eraserTool'
  | 'eyedropperTool';

export function postSyncToolToPhotoshopHost(psTool: PsToolId): boolean {
  if (typeof window === 'undefined' || !window.uxpHost?.postMessage) return false;
  try {
    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'sync-ps-tool',
      psTool,
    });
    return true;
  } catch {}
  return false;
}

export function postRequestPsBrushInfo(): boolean {
  if (typeof window === 'undefined' || !window.uxpHost?.postMessage) return false;
  try {
    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'request-ps-brush-info',
    });
    return true;
  } catch {}
  return false;
}

export function postStrokePenPathToPhotoshopHost(params: {
  anchors: PenAnchor[];
  closed: boolean;
  studioDocW: number;
  studioDocH: number;
  simulatePressure: boolean;
  isEraser: boolean;
  captureToStudioEngine?: boolean;
  keepWorkPath?: boolean;
}): boolean {
  if (typeof window === 'undefined' || !window.uxpHost?.postMessage) return false;
  try {
    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'stroke-pen-path-ps',
      anchors: params.anchors,
      closed: Boolean(params.closed),
      studioDocW: Math.max(1, Math.round(params.studioDocW)),
      studioDocH: Math.max(1, Math.round(params.studioDocH)),
      simulatePressure: Boolean(params.simulatePressure),
      isEraser: Boolean(params.isEraser),
      captureToStudioEngine: Boolean(params.captureToStudioEngine),
      keepWorkPath: Boolean(params.keepWorkPath),
    });
    return true;
  } catch {}
  return false;
}

export function postPullWorkPathFromPhotoshopHost(): boolean {
  if (typeof window === 'undefined' || !window.uxpHost?.postMessage) return false;
  try {
    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'pull-ps-work-path',
    });
    return true;
  } catch {}
  return false;
}

export function postStudioStateToPhotoshopHost(state: {
  smudgeActive: boolean;
  washActive: boolean;
  eraserActive?: boolean;
  dirtyMode?: boolean;
  padNeeded: number;
  brushEngine?: string;
}): boolean {
  if (typeof window === 'undefined' || !window.uxpHost?.postMessage) return false;
  try {
    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'sync-studio-state',
      smudgeActive: Boolean(state.smudgeActive),
      washActive: Boolean(state.washActive),
      eraserActive: Boolean(state.eraserActive),
      dirtyMode: Boolean(state.dirtyMode),
      padNeeded: Math.max(24, Math.min(340, Math.round(state.padNeeded))),
      brushEngine: state.brushEngine || 'Gouache Brush',
    });
    return true;
  } catch {}
  return false;
}

export function postFgColorToPhotoshopHost(r: number, g: number, b: number): boolean {
  if (typeof window === 'undefined' || !window.uxpHost?.postMessage) return false;
  try {
    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'fg-color-changed',
      r: Math.max(0, Math.min(255, Math.round(r))),
      g: Math.max(0, Math.min(255, Math.round(g))),
      b: Math.max(0, Math.min(255, Math.round(b))),
    });
    return true;
  } catch {}
  return false;
}

export function postSelectionNoopToPhotoshopHost(reason?: string): boolean {
  if (typeof window === 'undefined' || !window.uxpHost?.postMessage) return false;
  try {
    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'ps-selection-noop',
      reason: reason || 'Nothing to apply',
    });
    return true;
  } catch {}
  return false;
}

export function postBrushNoopToPhotoshopHost(reason?: string): boolean {
  if (typeof window === 'undefined' || !window.uxpHost?.postMessage) return false;
  try {
    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'ps-brush-noop',
      reason: reason || 'Nothing to apply',
    });
    return true;
  } catch {}
  return false;
}

export function subscribePhotoshopHostMessages(
  onMessage: (msg: PsHostInboundMessage) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: MessageEvent) => {
    const data = event?.data;
    if (!data || typeof data !== 'object' || data.source !== 'gouache-ps-host') return;
    onMessage(data as PsHostInboundMessage);
  };
  window.addEventListener('message', handler);
  return () => window.removeEventListener('message', handler);
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function encodeUint8ToBase64(bytes: Uint8Array): string {
  const len = bytes.length;
  if (len === 0) return '';
  const parts: string[] = [];
  const flushLimit = 12288;
  let chunk = '';
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    chunk +=
      B64_CHARS[(triplet >> 18) & 63] +
      B64_CHARS[(triplet >> 12) & 63] +
      (has1 ? B64_CHARS[(triplet >> 6) & 63] : '=') +
      (has2 ? B64_CHARS[triplet & 63] : '=');
    if (chunk.length >= flushLimit) {
      parts.push(chunk);
      chunk = '';
    }
  }
  if (chunk.length > 0) parts.push(chunk);
  return parts.join('');
}

// Fast lossless 32-bit RGBA RLE:
// 1..127   -> literal run of N pixels (4*N bytes)
// 128..191 -> zero-transparent (0,0,0,0) run of N = h - 127 pixels (0 bytes)
// 192..255 -> repeated non-zero pixel run of N = h - 191 pixels (4 bytes)
function encodeRgbaRle(bytes: Uint8Array): Uint8Array | null {
  const nPx = bytes.length >>> 2;
  if (nPx < 64) return null;
  const maxOut = bytes.length + Math.ceil(nPx / 127) + 8;
  const out = new Uint8Array(maxOut);
  const limit = Math.floor(bytes.length * 0.92);
  let op = 0;
  let i = 0;

  while (i < nPx) {
    const o = i << 2;
    const r = bytes[o];
    const g = bytes[o + 1];
    const b = bytes[o + 2];
    const a = bytes[o + 3];

    if (r === 0 && g === 0 && b === 0 && a === 0) {
      let run = 1;
      while (i + run < nPx && run < 64) {
        const no = (i + run) << 2;
        if (bytes[no] !== 0 || bytes[no + 1] !== 0 || bytes[no + 2] !== 0 || bytes[no + 3] !== 0) break;
        run++;
      }
      out[op++] = 127 + run;
      if (op >= limit) return null;
      i += run;
      continue;
    }

    let rep = 1;
    while (i + rep < nPx && rep < 64) {
      const no = (i + rep) << 2;
      if (bytes[no] !== r || bytes[no + 1] !== g || bytes[no + 2] !== b || bytes[no + 3] !== a) break;
      rep++;
    }
    if (rep >= 2) {
      out[op++] = 191 + rep;
      out[op++] = r;
      out[op++] = g;
      out[op++] = b;
      out[op++] = a;
      if (op >= limit) return null;
      i += rep;
      continue;
    }

    const litStartByte = i << 2;
    let litCount = 1;
    i++;
    while (i < nPx && litCount < 127) {
      const co = i << 2;
      const cr = bytes[co];
      const cg = bytes[co + 1];
      const cb = bytes[co + 2];
      const ca = bytes[co + 3];
      if (cr === 0 && cg === 0 && cb === 0 && ca === 0) break;
      if (i + 1 < nPx) {
        const no = co + 4;
        if (bytes[no] === cr && bytes[no + 1] === cg && bytes[no + 2] === cb && bytes[no + 3] === ca) {
          break;
        }
      }
      i++;
      litCount++;
    }
    out[op++] = litCount;
    const byteLen = litCount << 2;
    if (op + byteLen >= limit) return null;
    out.set(bytes.subarray(litStartByte, litStartByte + byteLen), op);
    op += byteLen;
  }

  return op < limit ? out.subarray(0, op) : null;
}

export function postRgbaChunksToPhotoshopHost(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  layerName: string,
  mode: PsExportMode = 'flattened',
  coords?: { ox?: number; oy?: number }
): boolean {
  if (typeof window === 'undefined' || !window.uxpHost?.postMessage) return false;
  try {
    const chunkBytes = 512 * 1024;
    const rawView = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
    const rle = encodeRgbaRle(rawView);
    const sendView = rle ?? rawView;
    const isRle = Boolean(rle);
    const ox = typeof coords?.ox === 'number' ? Math.round(coords.ox) : 0;
    const oy = typeof coords?.oy === 'number' ? Math.round(coords.oy) : 0;

    if (sendView.byteLength <= chunkBytes) {
      window.uxpHost.postMessage({
        source: 'gouache-studio',
        type: 'export-rgba-direct',
        width,
        height,
        ox,
        oy,
        layerName,
        mode,
        isRle,
        totalBytes: rawView.byteLength,
        dataBase64: encodeUint8ToBase64(sendView),
      });
      return true;
    }

    const transferId = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const totalChunks = Math.max(1, Math.ceil(sendView.byteLength / chunkBytes));

    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'export-rgba-start',
      transferId,
      width,
      height,
      ox,
      oy,
      layerName,
      mode,
      isRle,
      encodedBytes: sendView.byteLength,
      totalBytes: rawView.byteLength,
      totalChunks,
    });

    for (let i = 0; i < totalChunks; i++) {
      const start = i * chunkBytes;
      const end = Math.min(sendView.byteLength, start + chunkBytes);
      const slice = sendView.subarray(start, end);
      window.uxpHost.postMessage({
        source: 'gouache-studio',
        type: 'export-rgba-chunk',
        transferId,
        index: i,
        dataBase64: encodeUint8ToBase64(slice),
      });
    }

    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'export-rgba-end',
      transferId,
    });
    return true;
  } catch (err) {
    console.error('postRgbaChunksToPhotoshopHost failed:', err);
    return false;
  }
}

export function postRequestPsPuppetCapture(): boolean {
  if (typeof window === 'undefined' || !window.uxpHost?.postMessage) return false;
  try {
    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'capture-ps-puppet',
    });
    return true;
  } catch {}
  return false;
}

export function postPsPuppetApplyToPhotoshopHost(params: {
  docId: number;
  layerId: number;
  hadSelection: boolean;
  origOx: number;
  origOy: number;
  origW: number;
  origH: number;
  origMaskAlpha: Uint8Array;
  warpedOx: number;
  warpedOy: number;
  warpedW: number;
  warpedH: number;
  warpedRgba: Uint8ClampedArray;
}): boolean {
  if (typeof window === 'undefined' || !window.uxpHost?.postMessage) return false;
  try {
    const chunkBytes = 512 * 1024;
    const rawView = new Uint8Array(
      params.warpedRgba.buffer,
      params.warpedRgba.byteOffset,
      params.warpedRgba.byteLength
    );
    const rle = encodeRgbaRle(rawView);
    const sendView = rle ?? rawView;
    const isRle = Boolean(rle);

    if (sendView.byteLength <= chunkBytes && params.origMaskAlpha.byteLength <= chunkBytes) {
      window.uxpHost.postMessage({
        source: 'gouache-studio',
        type: 'apply-ps-puppet',
        docId: params.docId,
        layerId: params.layerId,
        hadSelection: params.hadSelection,
        origOx: Math.round(params.origOx),
        origOy: Math.round(params.origOy),
        origW: Math.max(1, Math.round(params.origW)),
        origH: Math.max(1, Math.round(params.origH)),
        origMaskBase64: encodeUint8ToBase64(params.origMaskAlpha),
        warpedOx: Math.round(params.warpedOx),
        warpedOy: Math.round(params.warpedOy),
        warpedW: Math.max(1, Math.round(params.warpedW)),
        warpedH: Math.max(1, Math.round(params.warpedH)),
        isRle,
        totalBytes: rawView.byteLength,
        dataBase64: encodeUint8ToBase64(sendView),
      });
      return true;
    }

    const maskTid = `pm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const maskChunks = Math.max(1, Math.ceil(params.origMaskAlpha.byteLength / chunkBytes));
    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'studio-bin-start',
      transferId: maskTid,
      totalBytes: params.origMaskAlpha.byteLength,
      totalChunks: maskChunks,
    });
    for (let i = 0; i < maskChunks; i++) {
      const start = i * chunkBytes;
      const end = Math.min(params.origMaskAlpha.byteLength, start + chunkBytes);
      window.uxpHost.postMessage({
        source: 'gouache-studio',
        type: 'studio-bin-chunk',
        transferId: maskTid,
        index: i,
        dataBase64: encodeUint8ToBase64(params.origMaskAlpha.subarray(start, end)),
      });
    }

    const rgbaTid = `pr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const rgbaChunks = Math.max(1, Math.ceil(sendView.byteLength / chunkBytes));
    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'studio-bin-start',
      transferId: rgbaTid,
      totalBytes: sendView.byteLength,
      totalChunks: rgbaChunks,
    });
    for (let i = 0; i < rgbaChunks; i++) {
      const start = i * chunkBytes;
      const end = Math.min(sendView.byteLength, start + chunkBytes);
      window.uxpHost.postMessage({
        source: 'gouache-studio',
        type: 'studio-bin-chunk',
        transferId: rgbaTid,
        index: i,
        dataBase64: encodeUint8ToBase64(sendView.subarray(start, end)),
      });
    }

    window.uxpHost.postMessage({
      source: 'gouache-studio',
      type: 'apply-ps-puppet',
      docId: params.docId,
      layerId: params.layerId,
      hadSelection: params.hadSelection,
      origOx: Math.round(params.origOx),
      origOy: Math.round(params.origOy),
      origW: Math.max(1, Math.round(params.origW)),
      origH: Math.max(1, Math.round(params.origH)),
      origMaskTransferId: maskTid,
      warpedOx: Math.round(params.warpedOx),
      warpedOy: Math.round(params.warpedOy),
      warpedW: Math.max(1, Math.round(params.warpedW)),
      warpedH: Math.max(1, Math.round(params.warpedH)),
      isRle,
      totalBytes: rawView.byteLength,
      dataTransferId: rgbaTid,
    });
    return true;
  } catch (err) {
    console.error('postPsPuppetApplyToPhotoshopHost failed:', err);
    return false;
  }
}

export function postExportToPhotoshopHost(
  dataUrl: string,
  width: number,
  height: number,
  layerName: string,
  mode: PsExportMode = 'flattened'
): boolean {
  if (typeof window === 'undefined') return false;

  const payload = {
    source: 'gouache-studio',
    type: 'export-png',
    mode,
    dataUrl,
    width,
    height,
    layerName,
  };

  try {
    if (window.uxpHost?.postMessage) {
      window.uxpHost.postMessage(payload);
      return true;
    }
  } catch {}

  const host = detectPhotoshopHost();
  if (host === 'webview' && window.parent && window.parent !== window) {
    try {
      window.parent.postMessage(payload, '*');
      return true;
    } catch {}
  }

  return false;
}
