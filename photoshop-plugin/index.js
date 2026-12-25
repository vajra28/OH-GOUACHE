const { app, core, action, imaging, constants } = require("photoshop");
const { localFileSystem: fs, formats } = require("uxp").storage;

const webview = document.getElementById("studioWebview");
const btnFillSelection = document.getElementById("btnFillSelection");
const btnAutoLasso = document.getElementById("btnAutoLasso");
const btnPickLasso = document.getElementById("btnPickLasso");
const btnApplyBrush = document.getElementById("btnApplyBrush");
const btnAutoBrush = document.getElementById("btnAutoBrush");
const btnSendLayer = document.getElementById("btnSendLayer");
const btnSendFlat = document.getElementById("btnSendFlat");
const btnPullLayer = document.getElementById("btnPullLayer");
const btnMatchSize = document.getElementById("btnMatchSize");
const btnStrokePsPath = document.getElementById("btnStrokePsPath");
const btnPullPsPath = document.getElementById("btnPullPsPath");
const btnPuppetPs = document.getElementById("btnPuppetPs");
const btnReload = document.getElementById("btnReload");
const feedbackEl = document.getElementById("psFeedback");
const psBar = document.getElementById("psBar");
const psMiniBar = document.getElementById("psMiniBar");
const psMoreTray = document.getElementById("psMoreTray");
const btnToggleMore = document.getElementById("btnToggleMore");
const btnCollapseBar = document.getElementById("btnCollapseBar");
const btnExpandBar = document.getElementById("btnExpandBar");
const btnMiniFill = document.getElementById("btnMiniFill");
const btnMiniAutoLasso = document.getElementById("btnMiniAutoLasso");
const btnMiniPick = document.getElementById("btnMiniPick");
const btnMiniBrush = document.getElementById("btnMiniBrush");
const btnMiniAutoBrush = document.getElementById("btnMiniAutoBrush");
const miniFeedbackEl = document.getElementById("psMiniFeedback");

let autoLassoEnabled = false;
let autoBrushEnabled = false;
let antsHiddenByPlugin = false;
let edgesHiddenDocId = null;
let edgesHiddenMode = "edges"; // "edges" | "extras"
let suppressSelectionAutoFill = false;
let isFillingSelection = false;
let queuedAutoLasso = false;
let isApplyingBrush = false;
let queuedAutoBrush = false;
let isApplyingPuppet = false;
let autoLassoTimer = null;
let autoBrushTimer = null;
let autoBrushPollTimer = null;
let autoLassoColorPollTimer = null;
let fillWatchdogTimer = null;
let brushWatchdogTimer = null;
let ignoreBrushHistoryUntil = 0;
let suppressPsColorUntil = 0;
let suppressWebviewColorUntil = 0;
let lastSyncedPsRgb = "";
let pendingWebviewColor = null;
let webviewColorTimer = null;
let isApplyingWebviewColor = false;
let lastKnownPsTool = "";
let pendingReturnToolAfterPick = "";
let pendingReturnTimer = null;
let studioState = {
  smudgeActive: false,
  washActive: false,
  eraserActive: false,
  dirtyMode: false,
  padNeeded: 96,
  brushEngine: "Gouache Brush",
};
const pendingTransfers = new Map();
const studioInboundBins = new Map();
const processedBrushHistoryIds = new Set();
const processedBrushOrder = [];
let pendingBrushBaseline = null;
const ALLOWED_PS_TOOLS = new Set([
  "lassoTool",
  "polygonalLassoTool",
  "magneticLassoTool",
  "marqueeRectTool",
  "marqueeEllipTool",
  "paintbrushTool",
  "penTool",
  "freeformPenTool",
  "curvaturePenTool",
  "eraserTool",
  "eyedropperTool",
]);
const PEN_PS_TOOLS = new Set([
  "penTool",
  "freeformPenTool",
  "curvaturePenTool",
]);
let lastKnownPsBrushInfo = null;
let psBrushInfoTimer = null;
const SELECTION_PS_TOOLS = new Set([
  "lassoTool",
  "polygonalLassoTool",
  "magneticLassoTool",
  "marqueeRectTool",
  "marqueeEllipTool",
]);

function findMenuItemInTree(items, matcher) {
  if (!Array.isArray(items)) return null;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || typeof item !== "object") continue;
    if (matcher(item)) return item;
    const sub =
      (Array.isArray(item.submenu) && item.submenu) ||
      (Array.isArray(item.menuItems) && item.menuItems) ||
      (Array.isArray(item.menu) && item.menu);
    if (Array.isArray(sub)) {
      const hit = findMenuItemInTree(sub, matcher);
      if (hit) return hit;
    }
  }
  return null;
}

const edgesHideFailedDocs = new Set();

async function queryEdgesAndExtrasModal() {
  try {
    const res = await action.batchPlay(
      [
        {
          _obj: "get",
          _target: [
            { _ref: "property", _property: "menuBarInfo" },
            { _ref: "application", _enum: "ordinal", _value: "targetEnum" },
          ],
        },
      ],
      { synchronousExecution: false, dialogOptions: "silent" }
    );
    const info = res && res[0] && (res[0].menuBarInfo || res[0]);
    const rootItems = Array.isArray(info)
      ? info
      : info && (info.submenu || info.menuItems || info.menu || info.menuBar);
    if (!Array.isArray(rootItems)) return { edgesItem: null };

    const edgesItem = findMenuItemInTree(rootItems, (item) => {
      const t = String(item.title || item.name || "").replace(/&/g, "").trim().toLowerCase();
      return t === "selection edges" || t.includes("selection edges");
    });
    return { edgesItem };
  } catch {
    return { edgesItem: null };
  }
}

function getMenuCommandId(item) {
  if (!item || typeof item !== "object") return null;
  if (typeof item.command === "number") return item.command;
  if (typeof item.commandID === "number") return item.commandID;
  if (typeof item.menuID === "number") return item.menuID;
  return null;
}

function isMenuChecked(item) {
  return Boolean(item && item.checked === true);
}

async function setPhotoshopSelectionEdgesVisible(wantVisible) {
  const doc = app.activeDocument;
  if (!doc) return false;
  if (!wantVisible && edgesHideFailedDocs.has(doc.id)) return false;

  try {
    let success = false;
    suppressSelectionAutoFill = true;
    try {
      await executeAsModalWhenReady(
        async () => {
          const { edgesItem: beforeEdges } = await queryEdgesAndExtrasModal();
          let hasSelection = false;
          try {
            hasSelection = Boolean(doc.selection && doc.selection.bounds);
          } catch {}

          // Already in the requested visibility state?
          if (!wantVisible) {
            if (beforeEdges && !isMenuChecked(beforeEdges)) {
              antsHiddenByPlugin = true;
              edgesHiddenDocId = doc.id;
              edgesHiddenMode = "edges";
              success = true;
              return;
            }
          } else {
            if (beforeEdges && isMenuChecked(beforeEdges)) {
              antsHiddenByPlugin = false;
              edgesHiddenDocId = null;
              success = true;
              return;
            }
          }

          // Do NOT blindly force Selection Edges or Extras when disabled or when no selection exists unless we can safely test an enabled menu item
          if (!beforeEdges) {
            return;
          }

          let createdTempSelection = false;
          if (!hasSelection && beforeEdges.enabled === false) {
            try {
              await action.batchPlay(
                [
                  {
                    _obj: "set",
                    _target: [{ _ref: "channel", _property: "selection" }],
                    to: {
                      _obj: "rectangle",
                      top: { _unit: "pixelsUnit", _value: 0 },
                      left: { _unit: "pixelsUnit", _value: 0 },
                      bottom: { _unit: "pixelsUnit", _value: 1 },
                      right: { _unit: "pixelsUnit", _value: 1 },
                    },
                    dontRecord: true,
                    _options: { dialogOptions: "dontDisplay" },
                  },
                ],
                { synchronousExecution: false, dialogOptions: "silent" }
              );
              createdTempSelection = Boolean(doc.selection && doc.selection.bounds);
            } catch {}
          }

          try {
            const { edgesItem: curEdges } = await queryEdgesAndExtrasModal();
            const edgesCmdId = getMenuCommandId(curEdges);
            if (
              curEdges &&
              curEdges.enabled !== false &&
              edgesCmdId !== null &&
              core.performMenuCommand
            ) {
              try {
                await core.performMenuCommand({ commandID: edgesCmdId });
                const after = await queryEdgesAndExtrasModal();
                if (after.edgesItem && isMenuChecked(after.edgesItem) === Boolean(wantVisible)) {
                  antsHiddenByPlugin = !wantVisible;
                  edgesHiddenMode = "edges";
                  success = true;
                  return;
                }
              } catch {}
            }
          } finally {
            if (createdTempSelection) {
              try {
                await action.batchPlay(
                  [
                    {
                      _obj: "set",
                      _target: [{ _ref: "channel", _property: "selection" }],
                      to: { _enum: "ordinal", _value: "none" },
                      dontRecord: true,
                      _options: { dialogOptions: "dontDisplay" },
                    },
                  ],
                  { synchronousExecution: false, dialogOptions: "silent" }
                );
              } catch {}
            }
          }
        },
        { commandName: wantVisible ? "Show Selection Edges" : "Hide Selection Edges" }
      );
    } finally {
      setTimeout(() => {
        suppressSelectionAutoFill = false;
      }, 120);
    }
    if (success) {
      antsHiddenByPlugin = !wantVisible;
      edgesHiddenDocId = wantVisible ? null : doc.id;
      edgesHideFailedDocs.delete(doc.id);
    } else if (!wantVisible) {
      edgesHideFailedDocs.add(doc.id);
    }
    return success;
  } catch (err) {
    console.warn("setPhotoshopSelectionEdgesVisible failed:", err);
    if (!wantVisible && doc) edgesHideFailedDocs.add(doc.id);
    return false;
  }
}

function getCurrentPsToolId() {
  try {
    const t = app.currentTool;
    if (typeof t === "string") return t;
    if (t && typeof t.id === "string") return t.id;
  } catch {}
  return "";
}

try {
  lastKnownPsTool = getCurrentPsToolId();
} catch {}

async function selectPhotoshopTool(psTool) {
  if (!ALLOWED_PS_TOOLS.has(psTool)) return;
  try {
    await executeAsModalWhenReady(
      async () => {
        await action.batchPlay(
          [
            {
              _obj: "select",
              _target: [{ _ref: psTool }],
              dontRecord: true,
              forceNotify: true,
            },
          ],
          { synchronousExecution: false, dialogOptions: "dontDisplay" }
        );
      },
      { commandName: "Select Photoshop Tool" }
    );
    lastKnownPsTool = psTool;
  } catch (err) {
    console.warn("selectPhotoshopTool failed:", psTool, err);
  }
}

async function triggerLassoEyedropperPick() {
  const cur = getCurrentPsToolId() || lastKnownPsTool;
  if (cur === "eyedropperTool" && pendingReturnToolAfterPick) {
    const ret = pendingReturnToolAfterPick;
    pendingReturnToolAfterPick = "";
    syncPickButtons();
    await selectPhotoshopTool(ret);
    setFeedback("Returned to Lasso");
    return;
  }
  const returnTo = SELECTION_PS_TOOLS.has(cur) ? cur : "lassoTool";
  pendingReturnToolAfterPick = returnTo;
  syncPickButtons();
  await selectPhotoshopTool("eyedropperTool");
  setFeedback("Click PS canvas to pick → Lasso");
}

function scheduleReturnToLassoAfterPick() {
  if (!pendingReturnToolAfterPick) return;
  const returnTo = pendingReturnToolAfterPick;
  if (pendingReturnTimer) clearTimeout(pendingReturnTimer);
  pendingReturnTimer = setTimeout(async () => {
    pendingReturnTimer = null;
    const cur = getCurrentPsToolId();
    pendingReturnToolAfterPick = "";
    syncPickButtons();
    if (!cur || cur === "eyedropperTool") {
      await selectPhotoshopTool(ALLOWED_PS_TOOLS.has(returnTo) ? returnTo : "lassoTool");
    }
    const rgb = getPsForegroundRgb();
    if (rgb) {
      setFeedback(`Picked (${rgb[0]},${rgb[1]},${rgb[2]}) → Lasso`);
    } else {
      setFeedback("Returned to Lasso");
    }
  }, 35);
}

function makeHistoryKey(docId, historyId) {
  return `${docId}:${historyId}`;
}

function hasProcessedHistory(docId, historyId) {
  if (docId === undefined || docId === null || historyId === undefined || historyId === null) {
    return false;
  }
  return processedBrushHistoryIds.has(makeHistoryKey(docId, historyId));
}

function markHistoryProcessed(docId, historyId) {
  if (docId === undefined || docId === null || historyId === undefined || historyId === null) {
    return;
  }
  const key = makeHistoryKey(docId, historyId);
  if (processedBrushHistoryIds.has(key)) return;
  processedBrushHistoryIds.add(key);
  processedBrushOrder.push(key);
  while (processedBrushOrder.length > 300) {
    const oldest = processedBrushOrder.shift();
    processedBrushHistoryIds.delete(oldest);
  }
}

function findPendingBrushHistoryEntry(doc) {
  if (!doc) return null;
  const currState = doc.activeHistoryState;
  const states = doc.historyStates || [];
  if (!currState || states.length < 2) return null;
  const currIdx = states.findIndex((s) => s.id === currState.id);
  if (currIdx < 1) return null;
  const startIdx = Math.max(1, currIdx - 12);
  const allowEraser = Boolean(studioState.eraserActive);
  for (let i = startIdx; i <= currIdx; i++) {
    const st = states[i];
    if (!st) continue;
    if (!hasProcessedHistory(doc.id, st.id) && isBrushHistoryName(st.name, allowEraser)) {
      return {
        state: st,
        prevState: states[i - 1],
        idx: i,
        currIdx,
        isHistorical: i < currIdx,
      };
    }
  }
  return null;
}

function isModalBusyError(err) {
  const msg = String((err && err.message) || err || "").toLowerCase();
  return (
    msg.includes("modal") ||
    msg.includes("busy") ||
    msg.includes("already") ||
    msg.includes("suspend")
  );
}

async function executeAsModalWhenReady(fn, opts, maxWaitMs = 9000) {
  const start = Date.now();
  while (Date.now() - start < maxWaitMs) {
    if (core.isModal && core.isModal()) {
      await new Promise((r) => setTimeout(r, 45));
      continue;
    }
    try {
      return await core.executeAsModal(fn, opts);
    } catch (err) {
      if (isModalBusyError(err) && Date.now() - start < maxWaitMs - 80) {
        await new Promise((r) => setTimeout(r, 60));
        continue;
      }
      throw err;
    }
  }
  return await core.executeAsModal(fn, opts);
}

function setFeedback(text) {
  const safeText = text || "";
  if (feedbackEl) feedbackEl.textContent = safeText;
  if (miniFeedbackEl) miniFeedbackEl.textContent = safeText;
}

function clearFillWatchdog() {
  if (fillWatchdogTimer) {
    clearTimeout(fillWatchdogTimer);
    fillWatchdogTimer = null;
  }
}

function finishSelectionCycle() {
  clearFillWatchdog();
  isFillingSelection = false;
  if (queuedAutoLasso) {
    queuedAutoLasso = false;
    if (autoLassoEnabled) {
      if (autoLassoTimer) clearTimeout(autoLassoTimer);
      autoLassoTimer = setTimeout(() => {
        autoLassoTimer = null;
        const doc = app.activeDocument;
        if (!isFillingSelection && !isApplyingBrush && autoLassoEnabled && doc && doc.selection && doc.selection.bounds) {
          fillPhotoshopSelection();
        }
      }, 2);
    }
  }
}

function clearBrushWatchdog() {
  if (brushWatchdogTimer) {
    clearTimeout(brushWatchdogTimer);
    brushWatchdogTimer = null;
  }
}

function finishBrushCycle() {
  clearBrushWatchdog();
  isApplyingBrush = false;
  pendingBrushBaseline = null;
  const doc = app.activeDocument;
  const hasQueued = queuedAutoBrush || (autoBrushEnabled && Boolean(findPendingBrushHistoryEntry(doc)));
  queuedAutoBrush = false;
  if (hasQueued && autoBrushEnabled) {
    if (autoBrushTimer) clearTimeout(autoBrushTimer);
    autoBrushTimer = setTimeout(() => {
      autoBrushTimer = null;
      if (!isApplyingBrush && !isFillingSelection && autoBrushEnabled) {
        if (core.isModal && core.isModal()) {
          scheduleAutoBrushCheck(14);
          return;
        }
        applyPhotoshopBrushStroke(false);
      }
    }, 4);
  }
}

function isGroupLayer(layer) {
  if (!layer) return false;
  if (constants && constants.LayerKind && layer.kind === constants.LayerKind.GROUP) {
    return true;
  }
  const kindStr = layer.kind !== undefined ? String(layer.kind).toLowerCase() : "";
  return (
    kindStr === "group" ||
    kindStr.includes("group") ||
    kindStr.includes("layersection") ||
    Array.isArray(layer.layers)
  );
}

function isReadableRasterLayer(layer) {
  if (!layer || isGroupLayer(layer)) return false;
  if (layer.isBackgroundLayer) return true;
  if (constants && constants.LayerKind) {
    if (layer.kind === constants.LayerKind.NORMAL || layer.kind === constants.LayerKind.PIXEL) {
      return true;
    }
  }
  const kindStr = layer.kind !== undefined ? String(layer.kind).toLowerCase() : "";
  return kindStr === "normal" || kindStr === "pixel" || kindStr.includes("pixel") || layer.kind === 1;
}

function isEditablePixelLayer(layer, isErasePatch = false) {
  if (!layer || layer.allLocked || layer.pixelsLocked) return false;
  if (layer.isBackgroundLayer && isErasePatch) return false;
  return isReadableRasterLayer(layer);
}

function isBrushEditableLayer(layer) {
  if (!layer || layer.allLocked || layer.pixelsLocked) return false;
  return isReadableRasterLayer(layer);
}

function doesLayerOverlapBounds(layer, left, top, right, bottom) {
  if (!layer) return false;
  if (layer.isBackgroundLayer) return true;
  try {
    const b = layer.boundsNoEffects || layer.bounds;
    if (!b || typeof b.left !== "number" || typeof b.right !== "number" || typeof b.top !== "number" || typeof b.bottom !== "number") {
      return true;
    }
    if (b.right <= b.left || b.bottom <= b.top) return false;
    if (b.right <= left || b.left >= right || b.bottom <= top || b.top >= bottom) return false;
  } catch {
    return true;
  }
  return true;
}

async function selectSingleLayer(docId, layer) {
  if (!layer) return;
  try {
    await action.batchPlay(
      [
        {
          _obj: "select",
          _target: [
            { _ref: "layer", _id: layer.id },
            { _ref: "document", _id: docId },
          ],
          makeVisible: false,
          dontRecord: true,
          _options: { dialogOptions: "dontDisplay" },
        },
      ],
      { synchronousExecution: false, dialogOptions: "dontDisplay" }
    );
  } catch {}
}

async function placeCreatedLayerRespectingHierarchy(doc, created, refLayer) {
  if (!doc || !created || !refLayer || refLayer.id === created.id) return;
  const placeInside = constants && constants.ElementPlacement ? constants.ElementPlacement.PLACEINSIDE : "placeInside";
  const placeBefore = constants && constants.ElementPlacement ? constants.ElementPlacement.PLACEBEFORE : "placeBefore";
  try {
    if (isGroupLayer(refLayer)) {
      const children = Array.isArray(refLayer.layers) ? refLayer.layers : [];
      if (children.length > 0 && children[0] && children[0].id !== created.id) {
        await created.move(children[0], placeBefore);
      } else {
        try {
          await created.move(refLayer, placeInside);
        } catch {
          try {
            await action.batchPlay(
              [
                {
                  _obj: "move",
                  _target: [{ _ref: "layer", _id: created.id }],
                  to: { _ref: "layer", _id: refLayer.id },
                  adjustment: false,
                  dontRecord: true,
                  _options: { dialogOptions: "dontDisplay" },
                },
              ],
              { synchronousExecution: false, dialogOptions: "dontDisplay" }
            );
          } catch {}
        }
      }
    } else {
      await created.move(refLayer, placeBefore);
      if (refLayer.grouped && !created.grouped) {
        try { created.grouped = true; } catch {}
      }
    }
  } catch (err) {
    console.warn("placeCreatedLayerRespectingHierarchy warning:", err);
  }
  await selectSingleLayer(doc.id, created);
}

async function createLayerRespectingHierarchy(doc, safeName, refLayer) {
  const ref = refLayer || (doc.activeLayers && doc.activeLayers[0]) || null;
  if (ref && isGroupLayer(ref)) {
    const children = Array.isArray(ref.layers) ? ref.layers : [];
    if (children.length === 0) {
      // Create directly inside empty group via make-layer while group is active if possible
      try {
        await selectSingleLayer(doc.id, ref);
        await action.batchPlay(
          [
            {
              _obj: "make",
              _target: [{ _ref: "layer" }],
              using: { _obj: "layer", name: safeName },
              _options: { dialogOptions: "dontDisplay" },
            },
          ],
          { synchronousExecution: false, dialogOptions: "dontDisplay" }
        );
        const made = doc.activeLayers && doc.activeLayers[0];
        if (made && made.id !== ref.id) {
          if (made.parent && made.parent.id === ref.id) {
            return made;
          }
          await placeCreatedLayerRespectingHierarchy(doc, made, ref);
          return made;
        }
      } catch {}
    }
  }

  const created = await doc.createLayer({
    name: safeName,
    opacity: 100,
    blendMode: "normal",
  });
  if (ref) {
    await placeCreatedLayerRespectingHierarchy(doc, created, ref);
  } else {
    await selectSingleLayer(doc.id, created);
  }
  return created;
}

async function putLayerImageData(docId, targetLayer, outBytesRGBA, ww, wh, targetBounds, replace, commandName) {
  let uploadBuf = outBytesRGBA;
  let components = 4;
  if (targetLayer && targetLayer.isBackgroundLayer) {
    const pxCount = ww * wh;
    const rgb = new Uint8Array(pxCount * 3);
    for (let p = 0, s = 0, d = 0; p < pxCount; p++, s += 4, d += 3) {
      rgb[d] = outBytesRGBA[s];
      rgb[d + 1] = outBytesRGBA[s + 1];
      rgb[d + 2] = outBytesRGBA[s + 2];
    }
    uploadBuf = rgb;
    components = 3;
  }

  const imageData = await imaging.createImageDataFromBuffer(uploadBuf, {
    width: ww,
    height: wh,
    components,
    colorSpace: "RGB",
    colorProfile: "sRGB IEC61966-2.1",
  });
  try {
    await imaging.putPixels({
      documentID: docId,
      layerID: targetLayer.id,
      imageData,
      replace: Boolean(replace),
      targetBounds,
      commandName,
    });
  } finally {
    imageData.dispose();
  }
}

async function deselectPhotoshopSelection(doc) {
  if (!doc) return;
  try {
    if (!doc.selection || !doc.selection.bounds) return;
  } catch {
    return;
  }
  suppressSelectionAutoFill = true;
  try {
    try {
      await action.batchPlay(
        [
          {
            _obj: "set",
            _target: [{ _ref: "channel", _property: "selection" }],
            to: { _enum: "ordinal", _value: "none" },
            dontRecord: true,
            _options: { dialogOptions: "dontDisplay" },
          },
        ],
        { synchronousExecution: false, dialogOptions: "dontDisplay" }
      );
    } catch {
      try {
        await action.batchPlay(
          [
            {
              _obj: "set",
              _target: [{ _ref: "channel", _property: "selection" }],
              to: { _enum: "ordinal", _value: "none" },
              _options: { dialogOptions: "dontDisplay" },
            },
          ],
          { synchronousExecution: false, dialogOptions: "dontDisplay" }
        );
      } catch {
        if (doc.selection && typeof doc.selection.deselect === "function") {
          await doc.selection.deselect();
        }
      }
    }
  } catch (err) {
    console.warn("deselectPhotoshopSelection warning:", err);
  } finally {
    setTimeout(() => {
      suppressSelectionAutoFill = false;
    }, 150);
  }
}

async function getLayerTransparencyLocked(docId, layer) {
  if (!layer || layer.isBackgroundLayer) return false;
  if (typeof layer.transparentPixelsLocked === "boolean") {
    return layer.transparentPixelsLocked;
  }
  try {
    const res = await action.batchPlay(
      [
        {
          _obj: "get",
          _target: [
            { _ref: "property", _property: "layerLocking" },
            { _ref: "layer", _id: layer.id },
            { _ref: "document", _id: docId },
          ],
          _options: { dialogOptions: "silent" },
        },
      ],
      { synchronousExecution: false, dialogOptions: "silent" }
    );
    const locking = res && res[0] && (res[0].layerLocking || res[0]);
    return Boolean(locking && (locking.protectTransparency || locking.protectAll));
  } catch {
    return false;
  }
}

async function setLayerTransparencyLock(docId, layer, locked) {
  if (!layer || layer.isBackgroundLayer) return false;
  try {
    if (typeof layer.transparentPixelsLocked === "boolean") {
      layer.transparentPixelsLocked = Boolean(locked);
      return true;
    }
  } catch {}
  try {
    await action.batchPlay(
      [
        {
          _obj: "applyLocking",
          _target: [
            { _ref: "layer", _id: layer.id },
            { _ref: "document", _id: docId },
          ],
          layerLocking: {
            _obj: "layerLocking",
            protectTransparency: Boolean(locked),
          },
          dontRecord: true,
          _options: { dialogOptions: "dontDisplay" },
        },
      ],
      { synchronousExecution: false, dialogOptions: "dontDisplay" }
    );
    return true;
  } catch (err) {
    console.warn("setLayerTransparencyLock failed:", err);
    return false;
  }
}

function isBrushHistoryName(name, allowEraser = false) {
  const n = String(name || "").toLowerCase();
  if (!n) return false;
  if (
    n.includes("gouache") ||
    n.includes("oil brush") ||
    n.includes("fan brush") ||
    n.includes("wash brush") ||
    n.includes("lasso") ||
    n.includes("smudge") ||
    n.includes("blur") ||
    n.includes("sharpen") ||
    n.includes("dodge") ||
    n.includes("burn") ||
    n.includes("sponge") ||
    n.includes("undo") ||
    n.includes("redo") ||
    n.includes("select") ||
    n.includes("fill") ||
    n.includes("transform") ||
    n.includes("move") ||
    n.includes("crop") ||
    n.includes("layer") ||
    n.includes("open") ||
    n.includes("new")
  ) {
    return false;
  }
  if (n.includes("eraser") || n.includes("erase")) {
    return Boolean(allowEraser);
  }
  return (
    n.includes("brush") ||
    n.includes("pencil") ||
    n.includes("airbrush") ||
    n.includes("mixer") ||
    n.includes("paint") ||
    n.includes("stroke") ||
    n.includes("stamp")
  );
}

const IPC_CHUNK_BYTES = 512 * 1024;

function postBinaryChunksToWebview(transferId, bytes) {
  if (!webview) return;
  const chunkBytes = IPC_CHUNK_BYTES;
  const totalChunks = Math.max(1, Math.ceil(bytes.length / chunkBytes));
  webview.postMessage({
    source: "gouache-ps-host",
    type: "ps-bin-start",
    transferId,
    totalBytes: bytes.length,
    totalChunks,
  });
  for (let i = 0; i < totalChunks; i++) {
    const start = i * chunkBytes;
    const end = Math.min(bytes.length, start + chunkBytes);
    webview.postMessage({
      source: "gouache-ps-host",
      type: "ps-bin-chunk",
      transferId,
      index: i,
      dataBase64: uint8ArrayToBase64(bytes.subarray(start, end)),
    });
  }
}

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP = (() => {
  const arr = new Uint8Array(256);
  arr.fill(255);
  for (let i = 0; i < B64_CHARS.length; i++) {
    arr[B64_CHARS.charCodeAt(i)] = i;
  }
  return arr;
})();

function base64ToUint8Array(base64) {
  if (!base64 || typeof base64 !== "string") return new Uint8Array(0);
  const src =
    base64.indexOf("\n") >= 0 || base64.indexOf("\r") >= 0 || base64.indexOf(" ") >= 0
      ? base64.replace(/[^A-Za-z0-9+/=]/g, "")
      : base64;
  const len = src.length;
  if (len === 0) return new Uint8Array(0);
  let pad = 0;
  if (src.charCodeAt(len - 1) === 61) pad++;
  if (len > 1 && src.charCodeAt(len - 2) === 61) pad++;
  const outLen = Math.max(0, ((len * 3) >> 2) - pad);
  const out = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const c1 = B64_LOOKUP[src.charCodeAt(i)];
    const c2 = B64_LOOKUP[src.charCodeAt(i + 1)];
    const c3 = B64_LOOKUP[src.charCodeAt(i + 2)];
    const c4 = B64_LOOKUP[src.charCodeAt(i + 3)];
    out[p++] = (c1 << 2) | (c2 >> 4);
    if (p < outLen && c3 !== 255) out[p++] = ((c2 & 15) << 4) | (c3 >> 2);
    if (p < outLen && c4 !== 255) out[p++] = ((c3 & 3) << 6) | c4;
  }
  return out;
}

const B64_CHAR_CODES = (() => {
  const codes = new Uint8Array(64);
  for (let i = 0; i < B64_CHARS.length; i++) codes[i] = B64_CHARS.charCodeAt(i);
  return codes;
})();

function uint8ArrayToBase64(bytes) {
  const len = bytes.length;
  if (len === 0) return "";
  const blockIn = 12288; // multiple of 3 -> 16384 output chars
  const ascii = new Uint8Array(16384);
  const parts = [];
  for (let start = 0; start < len; start += blockIn) {
    const end = Math.min(len, start + blockIn);
    let p = 0;
    for (let i = start; i < end; i += 3) {
      const b0 = bytes[i];
      const has1 = i + 1 < len;
      const has2 = i + 2 < len;
      const b1 = has1 ? bytes[i + 1] : 0;
      const b2 = has2 ? bytes[i + 2] : 0;
      const triplet = (b0 << 16) | (b1 << 8) | b2;
      ascii[p++] = B64_CHAR_CODES[(triplet >> 18) & 63];
      ascii[p++] = B64_CHAR_CODES[(triplet >> 12) & 63];
      ascii[p++] = has1 ? B64_CHAR_CODES[(triplet >> 6) & 63] : 61;
      ascii[p++] = has2 ? B64_CHAR_CODES[triplet & 63] : 61;
    }
    parts.push(String.fromCharCode.apply(null, p === ascii.length ? ascii : ascii.subarray(0, p)));
  }
  return parts.join("");
}

function packBitsEncode(bytes) {
  const n = bytes.length;
  if (n === 0) return new Uint8Array(0);
  const out = new Uint8Array(n + Math.ceil(n / 128) + 4);
  let op = 0;
  let i = 0;
  while (i < n) {
    let run = 1;
    const val = bytes[i];
    while (i + run < n && run < 128 && bytes[i + run] === val) {
      run++;
    }
    if (run >= 3) {
      out[op++] = 257 - run;
      out[op++] = val;
      i += run;
    } else {
      const litStart = i;
      let litLen = 0;
      while (i < n && litLen < 128) {
        if (i + 2 < n && bytes[i] === bytes[i + 1] && bytes[i] === bytes[i + 2]) {
          break;
        }
        i++;
        litLen++;
      }
      out[op++] = litLen - 1;
      out.set(bytes.subarray(litStart, litStart + litLen), op);
      op += litLen;
    }
  }
  return out.subarray(0, op);
}

function encodeRgbaRle(bytes) {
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
        if (bytes[no] === cr && bytes[no + 1] === cg && bytes[no + 2] === cb && bytes[no + 3] === ca) break;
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

function decodeRgbaRle(src, expectedBytes) {
  const out = new Uint8Array(expectedBytes);
  const len = src.length;
  let sp = 0;
  let dp = 0;
  while (sp < len && dp < expectedBytes) {
    const h = src[sp++];
    if (h >= 1 && h <= 127) {
      const byteLen = Math.min(h << 2, len - sp, expectedBytes - dp);
      if (byteLen > 0) {
        out.set(src.subarray(sp, sp + byteLen), dp);
        sp += byteLen;
        dp += byteLen;
      }
    } else if (h >= 128 && h <= 191) {
      const byteLen = Math.min((h - 127) << 2, expectedBytes - dp);
      dp += byteLen; // output Uint8Array is already zero-initialized
    } else if (h >= 192) {
      if (sp + 3 >= len) break;
      const r = src[sp++];
      const g = src[sp++];
      const b = src[sp++];
      const a = src[sp++];
      const runPx = Math.min(h - 191, (expectedBytes - dp) >>> 2);
      for (let k = 0; k < runPx; k++) {
        out[dp++] = r;
        out[dp++] = g;
        out[dp++] = b;
        out[dp++] = a;
      }
    } else {
      break;
    }
  }
  return out;
}

function getPsForegroundRgb() {
  try {
    const rgb = app.foregroundColor && app.foregroundColor.rgb;
    if (!rgb) return null;
    return [
      Math.max(0, Math.min(255, Math.round(rgb.red))),
      Math.max(0, Math.min(255, Math.round(rgb.green))),
      Math.max(0, Math.min(255, Math.round(rgb.blue))),
    ];
  } catch {
    return null;
  }
}

function getPsBackgroundRgb() {
  try {
    const rgb = app.backgroundColor && app.backgroundColor.rgb;
    if (!rgb) return null;
    return [
      Math.max(0, Math.min(255, Math.round(rgb.red))),
      Math.max(0, Math.min(255, Math.round(rgb.green))),
      Math.max(0, Math.min(255, Math.round(rgb.blue))),
    ];
  } catch {
    return null;
  }
}

function syncPsForegroundColorToWebview(force = false) {
  if (!webview || Date.now() < suppressPsColorUntil) return;
  const rgb = getPsForegroundRgb();
  if (!rgb) return;
  const key = `${rgb[0]},${rgb[1]},${rgb[2]}`;
  if (!force && key === lastSyncedPsRgb) return;
  lastSyncedPsRgb = key;
  suppressWebviewColorUntil = Date.now() + 250;
  webview.postMessage({
    source: "gouache-ps-host",
    type: "sync-fg-color",
    r: rgb[0],
    g: rgb[1],
    b: rgb[2],
    keepDirty: !force,
  });
}

async function flushPendingWebviewColor() {
  if (!pendingWebviewColor) return;
  if (
    isApplyingBrush ||
    isFillingSelection ||
    isApplyingPuppet ||
    isApplyingWebviewColor ||
    (core.isModal && core.isModal())
  ) {
    if (webviewColorTimer) clearTimeout(webviewColorTimer);
    webviewColorTimer = setTimeout(() => {
      webviewColorTimer = null;
      flushPendingWebviewColor();
    }, 75);
    return;
  }

  const next = pendingWebviewColor;
  pendingWebviewColor = null;
  isApplyingWebviewColor = true;
  const key = `${next.r},${next.g},${next.b}`;
  lastSyncedPsRgb = key;
  suppressPsColorUntil = Date.now() + 650;
  try {
    await executeAsModalWhenReady(
      async () => {
        const SolidColor = app.SolidColor;
        const c = new SolidColor();
        c.rgb.red = next.r;
        c.rgb.green = next.g;
        c.rgb.blue = next.b;
        app.foregroundColor = c;
      },
      { commandName: "Sync Gouache Color" },
      3000
    );
  } catch (err) {
    if (!isModalBusyError(err)) {
      console.warn("Failed to set PS foregroundColor:", err);
    }
  } finally {
    suppressPsColorUntil = Date.now() + 650;
    isApplyingWebviewColor = false;
    if (pendingWebviewColor) {
      if (webviewColorTimer) clearTimeout(webviewColorTimer);
      webviewColorTimer = setTimeout(() => {
        webviewColorTimer = null;
        flushPendingWebviewColor();
      }, 55);
    }
  }
}

function applyWebviewColorToPs(r, g, b) {
  if (Date.now() < suppressWebviewColorUntil) return;
  const nr = Math.max(0, Math.min(255, Math.round(Number(r) || 0)));
  const ng = Math.max(0, Math.min(255, Math.round(Number(g) || 0)));
  const nb = Math.max(0, Math.min(255, Math.round(Number(b) || 0)));
  const key = `${nr},${ng},${nb}`;
  if (key === lastSyncedPsRgb && !pendingWebviewColor) return;
  pendingWebviewColor = { r: nr, g: ng, b: nb };
  if (webviewColorTimer) clearTimeout(webviewColorTimer);
  webviewColorTimer = setTimeout(() => {
    webviewColorTimer = null;
    flushPendingWebviewColor();
  }, 55);
}

function psUnitToPixels(valObj, doc, axis) {
  if (typeof valObj === "number" && Number.isFinite(valObj)) return valObj;
  if (!valObj || typeof valObj !== "object") return null;
  const v = Number(valObj._value);
  if (!Number.isFinite(v)) return null;
  const res = (doc && Number(doc.resolution)) || 72;
  switch (valObj._unit) {
    case "pixelsUnit":
    case undefined:
      return v;
    case "pointsUnit":
    case "distanceUnit":
      return v * (res / 72);
    case "inchesUnit":
      return v * res;
    case "centimetersUnit":
      return v * (res / 2.54);
    case "millimetersUnit":
      return v * (res / 25.4);
    case "percentUnit":
      return (v / 100) * (axis === "x" ? doc.width : doc.height);
    default:
      return v;
  }
}

function extractSamplePointFromSelectionDescriptor(descriptor, doc) {
  const to = descriptor && descriptor.to;
  if (!to || typeof to !== "object") return null;

  const pts = Array.isArray(to.points)
    ? to.points
    : Array.isArray(to.pointList)
    ? to.pointList
    : null;
  if (pts && pts.length > 0) {
    let sx = 0;
    let sy = 0;
    let count = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!p || typeof p !== "object") continue;
      const hx = psUnitToPixels(p.horizontal !== undefined ? p.horizontal : p.x, doc, "x");
      const vy = psUnitToPixels(p.vertical !== undefined ? p.vertical : p.y, doc, "y");
      if (hx !== null && vy !== null) {
        sx += hx;
        sy += vy;
        count++;
      }
    }
    if (count > 0) {
      return {
        x: Math.max(0, Math.min(doc.width - 1, Math.round(sx / count))),
        y: Math.max(0, Math.min(doc.height - 1, Math.round(sy / count))),
      };
    }
  }

  const left = psUnitToPixels(to.left, doc, "x");
  const right = psUnitToPixels(to.right, doc, "x");
  const top = psUnitToPixels(to.top, doc, "y");
  const bottom = psUnitToPixels(to.bottom, doc, "y");
  if (left !== null && right !== null && top !== null && bottom !== null) {
    return {
      x: Math.max(0, Math.min(doc.width - 1, Math.round((left + right) * 0.5))),
      y: Math.max(0, Math.min(doc.height - 1, Math.round((top + bottom) * 0.5))),
    };
  }

  return null;
}

function samplePsDirtyRibbonFromRgba(rgba, width, height, cx, cy, radius, minAlpha = 20) {
  const slots = 24;
  if (!rgba || width < 1 || height < 1 || rgba.length < width * height * 4) return null;
  const ix0 = Math.max(0, Math.min(width - 1, Math.round(cx)));
  const iy0 = Math.max(0, Math.min(height - 1, Math.round(cy)));
  const i0 = (iy0 * width + ix0) * 4;
  const a0 = rgba[i0 + 3];
  const r0 = a0 >= 253 ? rgba[i0] : Math.round((rgba[i0] * a0 + 255 * (255 - a0)) / 255);
  const g0 = a0 >= 253 ? rgba[i0 + 1] : Math.round((rgba[i0 + 1] * a0 + 255 * (255 - a0)) / 255);
  const b0 = a0 >= 253 ? rgba[i0 + 2] : Math.round((rgba[i0 + 2] * a0 + 255 * (255 - a0)) / 255);
  const samples = [];
  if (a0 >= minAlpha) {
    samples.push(r0, g0, b0);
  }
  const axes = [
    [1, 0],
    [0, 1],
    [0.7071, 0.7071],
    [-0.7071, 0.7071],
  ];
  const steps = Math.max(6, Math.round(radius));
  for (let ai = 0; ai < axes.length; ai++) {
    const dx = axes[ai][0];
    const dy = axes[ai][1];
    for (let s = -steps; s <= steps; s += 2) {
      if (s === 0) continue;
      const px = Math.round(cx + dx * s);
      const py = Math.round(cy + dy * s);
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const idx = (py * width + px) * 4;
      const a = rgba[idx + 3];
      if (a < minAlpha) continue;
      const sr = a >= 253 ? rgba[idx] : Math.round((rgba[idx] * a + 255 * (255 - a)) / 255);
      const sg = a >= 253 ? rgba[idx + 1] : Math.round((rgba[idx + 1] * a + 255 * (255 - a)) / 255);
      const sb = a >= 253 ? rgba[idx + 2] : Math.round((rgba[idx + 2] * a + 255 * (255 - a)) / 255);
      samples.push(sr, sg, sb);
    }
  }
  const n = (samples.length / 3) | 0;
  if (n < 2) return null;
  let distinctCount = 0;
  for (let i = 0; i < n; i++) {
    const dr = samples[i * 3] - r0;
    const dg = samples[i * 3 + 1] - g0;
    const db = samples[i * 3 + 2] - b0;
    if (dr * dr + dg * dg + db * db >= 144) {
      distinctCount++;
      if (distinctCount >= 2) break;
    }
  }
  if (distinctCount < 2) return null;
  const out = new Array(slots * 3);
  for (let s = 0; s < slots; s++) {
    const si = Math.min(n - 1, Math.floor((s / slots) * n));
    out[s * 3] = samples[si * 3];
    out[s * 3 + 1] = samples[si * 3 + 1];
    out[s * 3 + 2] = samples[si * 3 + 2];
  }
  return out;
}

async function sampleCompositePixelAtPoint(doc, px, py) {
  let sampledRgb = null;
  let sampledDirtyRibbon = null;
  const wantDirty = Boolean(studioState.dirtyMode);
  const patchR = wantDirty ? 26 : 0;
  await executeAsModalWhenReady(
    async () => {
      const bounds = {
        left: Math.max(0, px - patchR),
        top: Math.max(0, py - patchR),
        right: Math.min(doc.width, px + patchR + 1),
        bottom: Math.min(doc.height, py + patchR + 1),
      };
      let pixelRes = null;
      try {
        pixelRes = await imaging.getPixels({
          documentID: doc.id,
          sourceBounds: bounds,
          componentSize: 8,
          applyAlpha: false,
        });
      } catch {
        const active = doc.activeLayers && doc.activeLayers[0];
        if (active && isReadableRasterLayer(active)) {
          pixelRes = await imaging.getPixels({
            documentID: doc.id,
            layerID: active.id,
            sourceBounds: bounds,
            componentSize: 8,
            applyAlpha: false,
          });
        }
      }

      if (!pixelRes || !pixelRes.imageData) return;
      const img = pixelRes.imageData;
      try {
        const sb = pixelRes.sourceBounds || bounds;
        const sbLeft = Math.round(sb.left || bounds.left);
        const sbTop = Math.round(sb.top || bounds.top);
        const iw = Math.max(1, img.width || 1);
        const ih = Math.max(1, img.height || 1);
        const comps = Math.max(3, img.components || 4);
        const raw = await img.getData({ chunky: true });
        const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
        if (bytes.length < 3) return;

        const cx = Math.max(0, Math.min(iw - 1, px - sbLeft));
        const cy = Math.max(0, Math.min(ih - 1, py - sbTop));
        const ci = (cy * iw + cx) * comps;
        let r = bytes[ci];
        let g = bytes[ci + 1];
        let b = bytes[ci + 2];
        if (comps >= 4 && ci + 3 < bytes.length) {
          const a = bytes[ci + 3] / 255;
          r = Math.round(r * a + 255 * (1 - a));
          g = Math.round(g * a + 255 * (1 - a));
          b = Math.round(b * a + 255 * (1 - a));
        }
        r = Math.max(0, Math.min(255, r));
        g = Math.max(0, Math.min(255, g));
        b = Math.max(0, Math.min(255, b));
        sampledRgb = [r, g, b];

        if (wantDirty && iw >= 3 && ih >= 3) {
          let rgbaBuf;
          if (comps === 4 && bytes.length >= iw * ih * 4) {
            rgbaBuf = bytes;
          } else {
            rgbaBuf = new Uint8Array(iw * ih * 4);
            for (let p = 0; p < iw * ih; p++) {
              const s = p * comps;
              const d = p * 4;
              rgbaBuf[d] = bytes[s];
              rgbaBuf[d + 1] = bytes[s + 1];
              rgbaBuf[d + 2] = bytes[s + 2];
              rgbaBuf[d + 3] = 255;
            }
          }
          sampledDirtyRibbon = samplePsDirtyRibbonFromRgba(rgbaBuf, iw, ih, cx, cy, 26, 20);
        }

        const SolidColor = app.SolidColor;
        const c = new SolidColor();
        c.rgb.red = r;
        c.rgb.green = g;
        c.rgb.blue = b;
        app.foregroundColor = c;
      } finally {
        img.dispose();
      }
    },
    { commandName: wantDirty ? "Sample Dirty Patch Under Cursor" : "Sample Color Under Lasso" }
  );

  if (sampledRgb) {
    lastSyncedPsRgb = `${sampledRgb[0]},${sampledRgb[1]},${sampledRgb[2]}`;
    suppressPsColorUntil = Date.now() + 650;
    suppressWebviewColorUntil = Date.now() + 350;
    if (webview) {
      webview.postMessage({
        source: "gouache-ps-host",
        type: "sync-fg-color",
        r: sampledRgb[0],
        g: sampledRgb[1],
        b: sampledRgb[2],
        dirtyColors: sampledDirtyRibbon,
        fromPsPicker: true,
      });
    }
    setFeedback(
      sampledDirtyRibbon
        ? `Dirty Patch (${sampledRgb[0]},${sampledRgb[1]},${sampledRgb[2]})`
        : `Picked (${sampledRgb[0]},${sampledRgb[1]},${sampledRgb[2]})`
    );
  }
}

async function readRgbaCropFromLayer(docId, layerId, bounds, historyStateId = undefined) {
  const w = Math.max(1, bounds.right - bounds.left);
  const h = Math.max(1, bounds.bottom - bounds.top);
  const out = new Uint8Array(w * h * 4);
  try {
    const opts = {
      documentID: docId,
      layerID: layerId,
      sourceBounds: bounds,
      componentSize: 8,
      applyAlpha: false,
    };
    if (historyStateId !== undefined) opts.historyStateID = historyStateId;
    const res = await imaging.getPixels(opts);
    if (res && res.imageData) {
      const img = res.imageData;
      try {
        const sb = res.sourceBounds || bounds;
        const x0 = Math.round(sb.left);
        const y0 = Math.round(sb.top);
        const iw = img.width;
        const ih = img.height;
        const comps = Math.max(3, img.components || 4);
        const raw = await img.getData({ chunky: true });
        const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);

        if (comps === 4 && iw === w && ih === h && x0 === bounds.left && y0 === bounds.top && bytes.length >= out.length) {
          out.set(bytes.subarray(0, out.length));
        } else if (comps === 4) {
          const sxStart = Math.max(0, bounds.left - x0);
          const sxEnd = Math.min(iw, bounds.right - x0);
          if (sxEnd > sxStart) {
            const dxStart = x0 + sxStart - bounds.left;
            const copyBytes = (sxEnd - sxStart) * 4;
            for (let y = 0; y < ih; y++) {
              const dy = y0 + y - bounds.top;
              if (dy < 0 || dy >= h) continue;
              const si = (y * iw + sxStart) * 4;
              const di = (dy * w + dxStart) * 4;
              out.set(bytes.subarray(si, si + copyBytes), di);
            }
          }
        } else {
          for (let y = 0; y < ih; y++) {
            const dy = y0 + y - bounds.top;
            if (dy < 0 || dy >= h) continue;
            for (let x = 0; x < iw; x++) {
              const dx = x0 + x - bounds.left;
              if (dx < 0 || dx >= w) continue;
              const si = (y * iw + x) * comps;
              const di = (dy * w + dx) * 4;
              out[di] = bytes[si];
              out[di + 1] = bytes[si + 1];
              out[di + 2] = bytes[si + 2];
              out[di + 3] = 255;
            }
          }
        }
      } finally {
        img.dispose();
      }
    }
  } catch {
    // Empty pixel region or history state before layer had pixels -> transparent zeros
  }
  return out;
}

async function readScanGridFromLayer(docId, layerId, searchBounds, scanW, scanH, historyStateId = undefined) {
  const grid = new Uint8Array(scanW * scanH * 4);
  const sbW = Math.max(1, searchBounds.right - searchBounds.left);
  const sbH = Math.max(1, searchBounds.bottom - searchBounds.top);
  try {
    const opts = {
      documentID: docId,
      layerID: layerId,
      sourceBounds: searchBounds,
      targetSize: { width: scanW, height: scanH },
      componentSize: 8,
      applyAlpha: false,
    };
    if (historyStateId !== undefined) opts.historyStateID = historyStateId;
    const res = await imaging.getPixels(opts);
    if (res && res.imageData) {
      const img = res.imageData;
      try {
        const sb = res.sourceBounds || searchBounds;
        const sbLeft = typeof sb.left === "number" ? sb.left : searchBounds.left;
        const sbTop = typeof sb.top === "number" ? sb.top : searchBounds.top;
        const sbRight = typeof sb.right === "number" ? sb.right : searchBounds.right;
        const sbBottom = typeof sb.bottom === "number" ? sb.bottom : searchBounds.bottom;
        const resW = Math.max(1, sbRight - sbLeft);
        const resH = Math.max(1, sbBottom - sbTop);
        const iw = img.width;
        const ih = img.height;
        const comps = Math.max(3, img.components || 4);
        const raw = await img.getData({ chunky: true });
        const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);

        if (
          iw === scanW &&
          ih === scanH &&
          Math.abs(sbLeft - searchBounds.left) < 1 &&
          Math.abs(sbTop - searchBounds.top) < 1 &&
          Math.abs(resW - sbW) < 2 &&
          Math.abs(resH - sbH) < 2
        ) {
          if (comps === 4) {
            grid.set(bytes.subarray(0, grid.length));
          } else {
            for (let i = 0, s = 0; i < grid.length; i += 4, s += comps) {
              grid[i] = bytes[s];
              grid[i + 1] = bytes[s + 1];
              grid[i + 2] = bytes[s + 2];
              grid[i + 3] = 255;
            }
          }
        } else {
          const xStart = Math.max(0, Math.floor(((sbLeft - searchBounds.left) / sbW) * scanW));
          const yStart = Math.max(0, Math.floor(((sbTop - searchBounds.top) / sbH) * scanH));
          const xEnd = Math.min(scanW, Math.ceil(((sbRight - searchBounds.left) / sbW) * scanW));
          const yEnd = Math.min(scanH, Math.ceil(((sbBottom - searchBounds.top) / sbH) * scanH));
          const mapW = Math.max(1, xEnd - xStart);
          const mapH = Math.max(1, yEnd - yStart);
          for (let gy = yStart; gy < yEnd; gy++) {
            const sy = Math.min(ih - 1, Math.floor(((gy - yStart) / mapH) * ih));
            const sRow = sy * iw;
            const dRow = gy * scanW;
            for (let gx = xStart; gx < xEnd; gx++) {
              const sx = Math.min(iw - 1, Math.floor(((gx - xStart) / mapW) * iw));
              const si = (sRow + sx) * comps;
              const di = (dRow + gx) * 4;
              grid[di] = bytes[si];
              grid[di + 1] = bytes[si + 1];
              grid[di + 2] = bytes[si + 2];
              grid[di + 3] = comps >= 4 ? bytes[si + 3] : 255;
            }
          }
        }
      } finally {
        img.dispose();
      }
    }
  } catch {
    // Empty at history state -> grid stays transparent zeros
  }
  return grid;
}

function extractBrushDiffAlpha(beforeBytes, afterBytes, width, height, fgRgb, isEraserStroke = false, bgRgb = null) {
  const fgR = fgRgb ? fgRgb[0] : 0;
  const fgG = fgRgb ? fgRgb[1] : 0;
  const fgB = fgRgb ? fgRgb[2] : 0;
  const refR = isEraserStroke && bgRgb ? bgRgb[0] : fgR;
  const refG = isEraserStroke && bgRgb ? bgRgb[1] : fgG;
  const refB = isEraserStroke && bgRgb ? bgRgb[2] : fgB;
  const len = width * height;
  const alphaOut = new Uint8Array(len);
  const aligned32 = (afterBytes.byteOffset & 3) === 0 && (beforeBytes.byteOffset & 3) === 0;
  const a32 = aligned32 ? new Uint32Array(afterBytes.buffer, afterBytes.byteOffset, len) : null;
  const b32 = aligned32 ? new Uint32Array(beforeBytes.buffer, beforeBytes.byteOffset, len) : null;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      const idx = row + x;
      if (a32 && a32[idx] === b32[idx]) continue;
      const o4 = idx * 4;
      const aR = afterBytes[o4];
      const aG = afterBytes[o4 + 1];
      const aB = afterBytes[o4 + 2];
      const aA = afterBytes[o4 + 3];
      const bR = beforeBytes[o4];
      const bG = beforeBytes[o4 + 1];
      const bB = beforeBytes[o4 + 2];
      const bA = beforeBytes[o4 + 3];

      let strokeAlpha = 0;
      if (bA <= 2) {
        if (aA > 2) strokeAlpha = aA;
      } else if (bA > aA + 2) {
        // Photoshop Eraser Tool reduced pixel alpha
        strokeAlpha = Math.max(0, Math.min(255, Math.round(((bA - aA) / Math.max(1, bA)) * 255)));
      } else if (aA > bA + 2 && bA < 252) {
        strokeAlpha = Math.max(0, Math.min(255, Math.round(((aA - bA) / Math.max(1, 255 - bA)) * 255)));
        const rgbDist = Math.hypot(aR - bR, aG - bG, aB - bB);
        if (rgbDist >= 2) {
          const denom = Math.max(6, Math.hypot(refR - bR, refG - bG, refB - bB));
          strokeAlpha = Math.max(strokeAlpha, Math.max(0, Math.min(255, Math.round((rgbDist / denom) * 255))));
        }
      } else {
        const rgbDist = Math.hypot(aR - bR, aG - bG, aB - bB);
        const alphaDiff = Math.abs(aA - bA);
        if (rgbDist >= 1.5 || alphaDiff >= 2) {
          const fgDist = Math.hypot(refR - bR, refG - bG, refB - bB);
          const denom = Math.max(4, fgDist);
          strokeAlpha = Math.max(0, Math.min(255, Math.round((Math.max(rgbDist, alphaDiff) / denom) * 255)));
          if (rgbDist >= 2 && fgDist < 12) {
            strokeAlpha = Math.max(
              strokeAlpha,
              Math.min(255, Math.round((rgbDist / Math.max(2, fgDist)) * 255))
            );
          }
        }
      }

      if (strokeAlpha >= 4) {
        alphaOut[idx] = strokeAlpha;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Seal isolated 1-2px interior pinholes where existing textured paint matched fgRgb
  if (maxX > minX + 1 && maxY > minY + 1) {
    const sealed = new Uint8Array(alphaOut);
    const y0 = Math.max(1, minY);
    const y1 = Math.min(height - 2, maxY);
    const x0 = Math.max(1, minX);
    const x1 = Math.min(width - 2, maxX);
    for (let y = y0; y <= y1; y++) {
      const row = y * width;
      for (let x = x0; x <= x1; x++) {
        const idx = row + x;
        if (alphaOut[idx] >= 4) continue;
        if (beforeBytes[idx * 4 + 3] <= 15) continue;
        const l = alphaOut[idx - 1];
        const r = alphaOut[idx + 1];
        const u = alphaOut[idx - width];
        const d = alphaOut[idx + width];
        if ((l >= 48 && r >= 48) || (u >= 48 && d >= 48)) {
          let sum = 0;
          let cnt = 0;
          if (l >= 32) { sum += l; cnt++; }
          if (r >= 32) { sum += r; cnt++; }
          if (u >= 32) { sum += u; cnt++; }
          if (d >= 32) { sum += d; cnt++; }
          const ul = alphaOut[idx - width - 1];
          const ur = alphaOut[idx - width + 1];
          const dl = alphaOut[idx + width - 1];
          const dr = alphaOut[idx + width + 1];
          if (ul >= 32) { sum += ul; cnt++; }
          if (ur >= 32) { sum += ur; cnt++; }
          if (dl >= 32) { sum += dl; cnt++; }
          if (dr >= 32) { sum += dr; cnt++; }
          if (cnt >= 5) {
            sealed[idx] = Math.min(255, Math.round(sum / cnt));
          }
        }
      }
    }
    alphaOut.set(sealed);
  }

  return { alphaOut, minX, minY, maxX, maxY };
}

async function putBrushRgbaInPhotoshop(rgbaBytes, width, height, layerName, ox = 0, oy = 0, mode = "ps-brush-fill") {
  const safeName = (layerName || "Gouache Brush").replace(/[^a-zA-Z0-9 _().-]/g, "_").slice(0, 64);
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const isSmudge = mode === "ps-brush-smudge";
  const isErase = mode === "ps-brush-erase";
  const baseline = pendingBrushBaseline;
  pendingBrushBaseline = null;

  setFeedback(
    isErase
      ? "Applying Brush Eraser..."
      : isSmudge
      ? studioState.brushEngine === "Push Paint"
        ? "Pushing Paint..."
        : studioState.brushEngine === "Oil Smudge"
        ? "Applying Oil Smudge..."
        : "Applying Brush Smudge..."
      : `Applying ${safeName}...`
  );
  try {
    await executeAsModalWhenReady(
      async () => {
        const doc = app.activeDocument;
        if (!doc) return;

        const activeBeforeCreate = doc.activeLayers && doc.activeLayers[0];
        let targetLayer = null;
        if (baseline && doc.id === baseline.docId) {
          if (activeBeforeCreate && activeBeforeCreate.id === baseline.layerId && isBrushEditableLayer(activeBeforeCreate)) {
            targetLayer = activeBeforeCreate;
          }
        }
        if (!targetLayer) {
          if (isBrushEditableLayer(activeBeforeCreate)) {
            targetLayer = activeBeforeCreate;
          }
        }
        if (!targetLayer) {
          if (isErase) return;
          targetLayer = await createLayerRespectingHierarchy(doc, safeName, activeBeforeCreate);
        }

        const wasGrouped = Boolean(targetLayer.grouped);
        const lockTransparent = await getLayerTransparencyLocked(doc.id, targetLayer);

        const rawLeft = Math.round(ox || 0);
        const rawTop = Math.round(oy || 0);
        const left = Math.max(0, rawLeft);
        const top = Math.max(0, rawTop);
        const right = Math.min(doc.width, rawLeft + w);
        const bottom = Math.min(doc.height, rawTop + h);
        const cw = right - left;
        const ch = bottom - top;
        if (cw <= 0 || ch <= 0) return;

        const srcOffX = left - rawLeft;
        const srcOffY = top - rawTop;

        // Union with baseline bounds so every pixel of Photoshop's preview brush stroke gets cleanly restored/replaced
        let writeLeft = left;
        let writeTop = top;
        let writeRight = right;
        let writeBottom = bottom;
        const canUseBaseline =
          baseline &&
          baseline.docId === doc.id &&
          baseline.layerId === targetLayer.id &&
          baseline.beforeRgba;
        if (canUseBaseline) {
          writeLeft = Math.max(0, Math.min(left, baseline.ox));
          writeTop = Math.max(0, Math.min(top, baseline.oy));
          writeRight = Math.min(doc.width, Math.max(right, baseline.ox + baseline.width));
          writeBottom = Math.min(doc.height, Math.max(bottom, baseline.oy + baseline.height));
        }

        const ww = Math.max(1, writeRight - writeLeft);
        const wh = Math.max(1, writeBottom - writeTop);
        const outBytes = new Uint8Array(ww * wh * 4);

        const activeHistId = doc.activeHistoryState ? doc.activeHistoryState.id : null;
        const layerChangedSinceCapture =
          canUseBaseline &&
          Boolean(baseline.afterRgba) &&
          (baseline.isHistorical || (baseline.historyStateId != null && activeHistId !== baseline.historyStateId));

        if (canUseBaseline && !layerChangedSinceCapture) {
          const bw = baseline.width;
          const bh = baseline.height;
          const bOx = baseline.ox;
          const bOy = baseline.oy;
          const bRgba = baseline.beforeRgba;
          for (let y = 0; y < bh; y++) {
            const dy = bOy + y - writeTop;
            if (dy < 0 || dy >= wh) continue;
            const sStart = Math.max(0, writeLeft - bOx);
            const sEnd = Math.min(bw, writeRight - bOx);
            if (sEnd <= sStart) continue;
            const dX = bOx + sStart - writeLeft;
            outBytes.set(bRgba.subarray((y * bw + sStart) * 4, (y * bw + sEnd) * 4), (dy * ww + dX) * 4);
          }
          // Fill any fringe outside baseline crop (if patch slightly expanded beyond baseline pad) from current layer
          if (
            left < bOx ||
            top < bOy ||
            right > bOx + bw ||
            bottom > bOy + bh
          ) {
            const extraBefore = await readRgbaCropFromLayer(
              doc.id,
              targetLayer.id,
              { left: writeLeft, top: writeTop, right: writeRight, bottom: writeBottom }
            );
            for (let y = 0; y < wh; y++) {
              const docY = writeTop + y;
              const inB_Y = docY >= bOy && docY < bOy + bh;
              for (let x = 0; x < ww; x++) {
                const docX = writeLeft + x;
                if (inB_Y && docX >= bOx && docX < bOx + bw) continue;
                const di = (y * ww + x) * 4;
                outBytes[di] = extraBefore[di];
                outBytes[di + 1] = extraBefore[di + 1];
                outBytes[di + 2] = extraBefore[di + 2];
                outBytes[di + 3] = extraBefore[di + 3];
              }
            }
          }
        } else if (canUseBaseline && layerChangedSinceCapture) {
          // Another stroke happened in parallel: keep newer paint intact, only erase raw PS preview pixels of THIS stroke
          const cur = await readRgbaCropFromLayer(doc.id, targetLayer.id, {
            left: writeLeft,
            top: writeTop,
            right: writeRight,
            bottom: writeBottom,
          });
          outBytes.set(cur);
          const bw = baseline.width;
          const bh = baseline.height;
          const bOx = baseline.ox;
          const bOy = baseline.oy;
          const bBefore = baseline.beforeRgba;
          const bAfter = baseline.afterRgba;
          for (let y = 0; y < bh; y++) {
            const dy = bOy + y - writeTop;
            if (dy < 0 || dy >= wh) continue;
            const dRow = dy * ww;
            const sRow = y * bw;
            for (let x = 0; x < bw; x++) {
              const dx = bOx + x - writeLeft;
              if (dx < 0 || dx >= ww) continue;
              const si = (sRow + x) * 4;
              const di = (dRow + dx) * 4;
              const changedInStroke =
                Math.abs(bAfter[si] - bBefore[si]) >= 2 ||
                Math.abs(bAfter[si + 1] - bBefore[si + 1]) >= 2 ||
                Math.abs(bAfter[si + 2] - bBefore[si + 2]) >= 2 ||
                Math.abs(bAfter[si + 3] - bBefore[si + 3]) >= 2;
              if (!changedInStroke) continue;
              const stillMatchesRawAfter =
                Math.abs(outBytes[di] - bAfter[si]) <= 3 &&
                Math.abs(outBytes[di + 1] - bAfter[si + 1]) <= 3 &&
                Math.abs(outBytes[di + 2] - bAfter[si + 2]) <= 3 &&
                Math.abs(outBytes[di + 3] - bAfter[si + 3]) <= 3;
              if (stillMatchesRawAfter) {
                outBytes[di] = bBefore[si];
                outBytes[di + 1] = bBefore[si + 1];
                outBytes[di + 2] = bBefore[si + 2];
                outBytes[di + 3] = bBefore[si + 3];
              }
            }
          }
        } else {
          const cur = await readRgbaCropFromLayer(doc.id, targetLayer.id, {
            left: writeLeft,
            top: writeTop,
            right: writeRight,
            bottom: writeBottom,
          });
          outBytes.set(cur);
        }

        const dstOffX = left - writeLeft;
        const dstOffY = top - writeTop;
        if (isSmudge) {
          if (lockTransparent) {
            for (let y = 0; y < ch; y++) {
              const sy = srcOffY + y;
              const dy = dstOffY + y;
              for (let x = 0; x < cw; x++) {
                const di = (dy * ww + (dstOffX + x)) * 4;
                const origA = outBytes[di + 3];
                if (origA === 0) continue;
                const si = (sy * w + (srcOffX + x)) * 4;
                outBytes[di] = rgbaBytes[si];
                outBytes[di + 1] = rgbaBytes[si + 1];
                outBytes[di + 2] = rgbaBytes[si + 2];
                outBytes[di + 3] = origA;
              }
            }
          } else {
            for (let y = 0; y < ch; y++) {
              const srcRow = ((srcOffY + y) * w + srcOffX) * 4;
              const dstRow = ((dstOffY + y) * ww + dstOffX) * 4;
              outBytes.set(rgbaBytes.subarray(srcRow, srcRow + cw * 4), dstRow);
            }
          }
        } else if (isErase) {
          for (let y = 0; y < ch; y++) {
            const sy = srcOffY + y;
            const dy = dstOffY + y;
            for (let x = 0; x < cw; x++) {
              const sx = srcOffX + x;
              const dx = dstOffX + x;
              const si = (sy * w + sx) * 4;
              const saByte = rgbaBytes[si + 3];
              if (saByte === 0) continue;
              const di = (dy * ww + dx) * 4;
              const daByte = outBytes[di + 3];
              if (daByte === 0) continue;
              const outA = ((daByte * (1 - saByte * (1 / 255))) + 0.5) | 0;
              if (outA <= 0) {
                outBytes[di] = 0;
                outBytes[di + 1] = 0;
                outBytes[di + 2] = 0;
                outBytes[di + 3] = 0;
              } else {
                outBytes[di + 3] = outA;
              }
            }
          }
        } else if (lockTransparent) {
          for (let y = 0; y < ch; y++) {
            const sy = srcOffY + y;
            const dy = dstOffY + y;
            for (let x = 0; x < cw; x++) {
              const sx = srcOffX + x;
              const dx = dstOffX + x;
              const si = (sy * w + sx) * 4;
              const saByte = rgbaBytes[si + 3];
              if (saByte === 0) continue;
              const di = (dy * ww + dx) * 4;
              const daByte = outBytes[di + 3];
              if (daByte === 0) continue;
              if (saByte === 255) {
                outBytes[di] = rgbaBytes[si];
                outBytes[di + 1] = rgbaBytes[si + 1];
                outBytes[di + 2] = rgbaBytes[si + 2];
              } else {
                const sa = saByte * (1 / 255);
                const invSa = 1 - sa;
                outBytes[di] = ((rgbaBytes[si] * sa + outBytes[di] * invSa) + 0.5) | 0;
                outBytes[di + 1] = ((rgbaBytes[si + 1] * sa + outBytes[di + 1] * invSa) + 0.5) | 0;
                outBytes[di + 2] = ((rgbaBytes[si + 2] * sa + outBytes[di + 2] * invSa) + 0.5) | 0;
              }
              outBytes[di + 3] = daByte;
            }
          }
        } else {
          for (let y = 0; y < ch; y++) {
            const sy = srcOffY + y;
            const dy = dstOffY + y;
            for (let x = 0; x < cw; x++) {
              const sx = srcOffX + x;
              const dx = dstOffX + x;
              const si = (sy * w + sx) * 4;
              const saByte = rgbaBytes[si + 3];
              if (saByte === 0) continue;
              const di = (dy * ww + dx) * 4;
              const daByte = outBytes[di + 3];
              if (saByte === 255 || daByte === 0) {
                outBytes[di] = rgbaBytes[si];
                outBytes[di + 1] = rgbaBytes[si + 1];
                outBytes[di + 2] = rgbaBytes[si + 2];
                outBytes[di + 3] = saByte;
              } else {
                const sa = saByte * (1 / 255);
                const da = daByte * (1 / 255);
                const dW = da * (1 - sa);
                const outA = sa + dW;
                const invOutA = outA > 0 ? 1 / outA : 0;
                outBytes[di] = (((rgbaBytes[si] * sa + outBytes[di] * dW) * invOutA) + 0.5) | 0;
                outBytes[di + 1] = (((rgbaBytes[si + 1] * sa + outBytes[di + 1] * dW) * invOutA) + 0.5) | 0;
                outBytes[di + 2] = (((rgbaBytes[si + 2] * sa + outBytes[di + 2] * dW) * invOutA) + 0.5) | 0;
                outBytes[di + 3] = ((outA * 255) + 0.5) | 0;
              }
            }
          }
        }

        let unlockedTemp = false;
        if (lockTransparent) {
          unlockedTemp = await setLayerTransparencyLock(doc.id, targetLayer, false);
        }
        try {
          await putLayerImageData(
            doc.id,
            targetLayer,
            outBytes,
            ww,
            wh,
            { left: writeLeft, top: writeTop },
            false,
            isErase ? "Gouache Brush Eraser" : isSmudge ? "Gouache Brush Smudge" : safeName
          );
        } finally {
          if (unlockedTemp) {
            await setLayerTransparencyLock(doc.id, targetLayer, true);
          }
          if (wasGrouped && !targetLayer.grouped) {
            try { targetLayer.grouped = true; } catch {}
          }
        }

        if (doc.activeHistoryState) {
          markHistoryProcessed(doc.id, doc.activeHistoryState.id);
        }
      },
      { commandName: isErase ? "Gouache Brush Eraser" : isSmudge ? "Gouache Brush Smudge" : safeName }
    );

    setFeedback(isErase ? "Erased Brush Stroke" : `Applied ${safeName}`);
  } catch (err) {
    console.error("putBrushRgbaInPhotoshop failed:", err);
    setFeedback("Brush Error: " + (err && err.message ? err.message : String(err)));
  } finally {
    finishBrushCycle();
  }
}

async function applyPhotoshopBrushStroke(isManual = true, explicitStates = null) {
  if (isApplyingBrush || isFillingSelection) {
    if (!isManual && autoBrushEnabled) queuedAutoBrush = true;
    return;
  }
  const doc = app.activeDocument;
  if (!doc) {
    if (isManual) setFeedback("Open a document in Photoshop first");
    return;
  }
  const active = doc.activeLayers && doc.activeLayers[0];
  if (!active || !isBrushEditableLayer(active)) {
    if (isManual) setFeedback("Select an unlocked pixel layer first");
    return;
  }

  let targetState = doc.activeHistoryState;
  const states = doc.historyStates || [];
  if (!targetState || states.length < 2) {
    if (isManual) setFeedback("Draw a Brush stroke in PS first");
    return;
  }

  let targetIdx = states.findIndex((s) => s.id === targetState.id);
  if (targetIdx < 1) {
    if (isManual) setFeedback("Draw a Brush stroke in PS first");
    return;
  }

  let prevState = states[targetIdx - 1];
  let isHistorical = false;

  if (
    explicitStates &&
    explicitStates.beforeStateId !== undefined &&
    explicitStates.afterStateId !== undefined
  ) {
    const expAfterIdx = states.findIndex((s) => s.id === explicitStates.afterStateId);
    const expBefore = states.find((s) => s.id === explicitStates.beforeStateId);
    if (expAfterIdx >= 1 && expBefore) {
      targetIdx = expAfterIdx;
      targetState = states[expAfterIdx];
      prevState = expBefore;
      isHistorical = targetState.id !== doc.activeHistoryState.id;
    }
  } else if (!isManual) {
    const pendingEntry = findPendingBrushHistoryEntry(doc);
    if (!pendingEntry) return;
    targetState = pendingEntry.state;
    prevState = pendingEntry.prevState;
    targetIdx = pendingEntry.idx;
    isHistorical = pendingEntry.isHistorical;
  }

  isApplyingBrush = true;
  queuedAutoBrush = false;
  clearBrushWatchdog();
  brushWatchdogTimer = setTimeout(() => {
    if (isApplyingBrush) {
      setFeedback("Brush render reset");
      finishBrushCycle();
    }
  }, 20000);

  const histNameLower = String(targetState.name || "").toLowerCase();
  const isEraserHistory = histNameLower.includes("eraser") || histNameLower.includes("erase");
  const isEraseStroke = Boolean(studioState.eraserActive || isEraserHistory);
  const needSrcPixels = !isEraseStroke && Boolean(studioState.smudgeActive || studioState.washActive);
  const wantOilSrcPixels = !isEraseStroke && studioState.brushEngine === "Oil Brush";
  setFeedback(isEraseStroke ? "Rendering Brush Eraser..." : `Rendering ${studioState.brushEngine || "Brush"}...`);

  try {
    let payload = null;
    let tightMask = null;
    let paddedSrcRgba = null;
    let hasSrcPaint = false;
    let captureCompleted = false;
    const fgRgb = getPsForegroundRgb();
    const bgRgb = isEraseStroke ? getPsBackgroundRgb() : null;

    await executeAsModalWhenReady(
      async () => {
        const b = active.bounds;
        const hasLayerBounds =
          b &&
          typeof b.left === "number" &&
          typeof b.right === "number" &&
          b.right > b.left &&
          b.bottom > b.top;

        const sLeft = hasLayerBounds ? Math.max(0, Math.floor(b.left) - 16) : 0;
        const sTop = hasLayerBounds ? Math.max(0, Math.floor(b.top) - 16) : 0;
        const sRight = hasLayerBounds ? Math.min(doc.width, Math.ceil(b.right) + 16) : doc.width;
        const sBottom = hasLayerBounds ? Math.min(doc.height, Math.ceil(b.bottom) + 16) : doc.height;
        const searchBounds = { left: sLeft, top: sTop, right: sRight, bottom: sBottom };
        const sbW = Math.max(1, sRight - sLeft);
        const sbH = Math.max(1, sBottom - sTop);
        const afterHistOpt = isHistorical ? targetState.id : undefined;

        let cropLeft = sLeft;
        let cropTop = sTop;
        let cropRight = sRight;
        let cropBottom = sBottom;
        let beforeCrop = null;
        let afterCrop = null;

        if (sbW * sbH <= 1600000) {
          // Direct 1:1 diff inside layer bounds
          afterCrop = await readRgbaCropFromLayer(doc.id, active.id, searchBounds, afterHistOpt);
          beforeCrop = await readRgbaCropFromLayer(doc.id, active.id, searchBounds, prevState.id);
        } else {
          // Exact 1:1 horizontal strip diff using fast 32-bit comparison (zero downscale truncation)
          const stripH = Math.max(64, Math.floor(1400000 / sbW));
          let minDX = sRight;
          let minDY = sBottom;
          let maxDX = -1;
          let maxDY = -1;
          const cachedStrips = [];
          let keepStripsInMemory = true;

          for (let y0 = sTop; y0 < sBottom; y0 += stripH) {
            const y1 = Math.min(sBottom, y0 + stripH);
            const stBounds = { left: sLeft, top: y0, right: sRight, bottom: y1 };
            const stAfter = await readRgbaCropFromLayer(doc.id, active.id, stBounds, afterHistOpt);
            const stBefore = await readRgbaCropFromLayer(doc.id, active.id, stBounds, prevState.id);
            const a32 = new Uint32Array(stAfter.buffer, stAfter.byteOffset, stAfter.length >>> 2);
            const b32 = new Uint32Array(stBefore.buffer, stBefore.byteOffset, stBefore.length >>> 2);
            const sh = y1 - y0;
            let stripChanged = false;
            for (let y = 0; y < sh; y++) {
              const row = y * sbW;
              for (let x = 0; x < sbW; x++) {
                const idx = row + x;
                if (a32[idx] !== b32[idx]) {
                  const i4 = idx * 4;
                  if (stAfter[i4 + 3] !== 0 || stBefore[i4 + 3] !== 0) {
                    const gx = sLeft + x;
                    const gy = y0 + y;
                    if (gx < minDX) minDX = gx;
                    if (gx > maxDX) maxDX = gx;
                    if (gy < minDY) minDY = gy;
                    if (gy > maxDY) maxDY = gy;
                    stripChanged = true;
                  }
                }
              }
            }
            if (keepStripsInMemory && stripChanged) {
              if (cachedStrips.length < 8) {
                cachedStrips.push({ y0, y1, stAfter, stBefore });
              } else {
                keepStripsInMemory = false;
                cachedStrips.length = 0;
              }
            }
          }

          if (maxDX < minDX || maxDY < minDY) {
            captureCompleted = true;
            return;
          }

          cropLeft = Math.max(0, minDX - 12);
          cropTop = Math.max(0, minDY - 12);
          cropRight = Math.min(doc.width, maxDX + 1 + 12);
          cropBottom = Math.min(doc.height, maxDY + 1 + 12);

          if (keepStripsInMemory && cachedStrips.length > 0 && cropLeft >= sLeft && cropRight <= sRight && cropTop >= sTop && cropBottom <= sBottom) {
            const cWOut = Math.max(1, cropRight - cropLeft);
            const cHOut = Math.max(1, cropBottom - cropTop);
            afterCrop = new Uint8Array(cWOut * cHOut * 4);
            beforeCrop = new Uint8Array(cWOut * cHOut * 4);
            const copyX0 = cropLeft - sLeft;
            const copyRowBytes = cWOut * 4;
            let coveredRows = 0;
            for (let s = 0; s < cachedStrips.length; s++) {
              const st = cachedStrips[s];
              const oy0 = Math.max(cropTop, st.y0);
              const oy1 = Math.min(cropBottom, st.y1);
              if (oy1 <= oy0) continue;
              coveredRows += oy1 - oy0;
              for (let gy = oy0; gy < oy1; gy++) {
                const sOff = ((gy - st.y0) * sbW + copyX0) * 4;
                const dOff = (gy - cropTop) * cWOut * 4;
                afterCrop.set(st.stAfter.subarray(sOff, sOff + copyRowBytes), dOff);
                beforeCrop.set(st.stBefore.subarray(sOff, sOff + copyRowBytes), dOff);
              }
            }
            if (coveredRows < cHOut) {
              const fullBounds = { left: cropLeft, top: cropTop, right: cropRight, bottom: cropBottom };
              afterCrop = await readRgbaCropFromLayer(doc.id, active.id, fullBounds, afterHistOpt);
              beforeCrop = await readRgbaCropFromLayer(doc.id, active.id, fullBounds, prevState.id);
            }
          } else {
            const fullBounds = { left: cropLeft, top: cropTop, right: cropRight, bottom: cropBottom };
            afterCrop = await readRgbaCropFromLayer(doc.id, active.id, fullBounds, afterHistOpt);
            beforeCrop = await readRgbaCropFromLayer(doc.id, active.id, fullBounds, prevState.id);
          }
        }

        captureCompleted = true;
        const cW = Math.max(1, cropRight - cropLeft);
        const cH = Math.max(1, cropBottom - cropTop);
        const diff = extractBrushDiffAlpha(beforeCrop, afterCrop, cW, cH, fgRgb, isEraserHistory, bgRgb);
        if (diff.maxX < diff.minX || diff.maxY < diff.minY) return;

        const sx = cropLeft + diff.minX;
        const sy = cropTop + diff.minY;
        const sw = diff.maxX - diff.minX + 1;
        const sh = diff.maxY - diff.minY + 1;

        tightMask = new Uint8Array(sw * sh);
        for (let y = 0; y < sh; y++) {
          const srcRow = (diff.minY + y) * cW + diff.minX;
          tightMask.set(diff.alphaOut.subarray(srcRow, srcRow + sw), y * sw);
        }

        // Save tightly-cropped beforeRgba/afterRgba around the stroke so putPixels touches minimal pixels
        const bx0 = Math.max(cropLeft, sx - 4);
        const by0 = Math.max(cropTop, sy - 4);
        const bx1 = Math.min(cropRight, sx + sw + 4);
        const by1 = Math.min(cropBottom, sy + sh + 4);
        const bW = Math.max(1, bx1 - bx0);
        const bH = Math.max(1, by1 - by0);
        let baseBefore = beforeCrop;
        let baseAfter = afterCrop;
        if (bx0 > cropLeft || by0 > cropTop || bx1 < cropRight || by1 < cropBottom) {
          baseBefore = new Uint8Array(bW * bH * 4);
          baseAfter = new Uint8Array(bW * bH * 4);
          const copyX = bx0 - cropLeft;
          const rowBytes = bW * 4;
          for (let y = 0; y < bH; y++) {
            const sOff = ((by0 - cropTop + y) * cW + copyX) * 4;
            const dOff = y * rowBytes;
            baseBefore.set(beforeCrop.subarray(sOff, sOff + rowBytes), dOff);
            baseAfter.set(afterCrop.subarray(sOff, sOff + rowBytes), dOff);
          }
        }

        pendingBrushBaseline = {
          docId: doc.id,
          layerId: active.id,
          historyStateId: targetState.id,
          isHistorical,
          ox: bx0,
          oy: by0,
          width: bW,
          height: bH,
          beforeRgba: baseBefore,
          afterRgba: baseAfter,
        };

        let srcOx = sx;
        let srcOy = sy;
        let srcW = sw;
        let srcH = sh;

        if (needSrcPixels) {
          const pad = Math.min(340, Math.max(96, studioState.padNeeded || 96));
          srcOx = Math.max(0, sx - pad);
          srcOy = Math.max(0, sy - pad);
          const srcRight = Math.min(doc.width, sx + sw + pad);
          const srcBottom = Math.min(doc.height, sy + sh + pad);
          srcW = Math.max(1, srcRight - srcOx);
          srcH = Math.max(1, srcBottom - srcOy);

          if (srcOx >= cropLeft && srcOy >= cropTop && srcRight <= cropRight && srcBottom <= cropBottom) {
            paddedSrcRgba = new Uint8Array(srcW * srcH * 4);
            for (let y = 0; y < srcH; y++) {
              const sRow = ((srcOy - cropTop + y) * cW + (srcOx - cropLeft)) * 4;
              paddedSrcRgba.set(beforeCrop.subarray(sRow, sRow + srcW * 4), y * srcW * 4);
            }
          } else {
            paddedSrcRgba = await readRgbaCropFromLayer(
              doc.id,
              active.id,
              { left: srcOx, top: srcOy, right: srcRight, bottom: srcBottom },
              prevState.id
            );
            // Expand baseline only by the outer padded region when needed
            const paddedAfterRgba = await readRgbaCropFromLayer(
              doc.id,
              active.id,
              { left: srcOx, top: srcOy, right: srcRight, bottom: srcBottom },
              afterHistOpt
            );
            pendingBrushBaseline = {
              docId: doc.id,
              layerId: active.id,
              historyStateId: targetState.id,
              isHistorical,
              ox: srcOx,
              oy: srcOy,
              width: srcW,
              height: srcH,
              beforeRgba: paddedSrcRgba,
              afterRgba: paddedAfterRgba,
            };
          }

          for (let i = 3; i < paddedSrcRgba.length; i += 4) {
            if (paddedSrcRgba[i] > 0) {
              hasSrcPaint = true;
              break;
            }
          }
        } else if (wantOilSrcPixels) {
          // Oil Brush only samples within <= 28px lag: crop srcRgba tightly around the stroke!
          const oilPad = 32;
          srcOx = Math.max(cropLeft, sx - oilPad);
          srcOy = Math.max(cropTop, sy - oilPad);
          const oilRight = Math.min(cropRight, sx + sw + oilPad);
          const oilBottom = Math.min(cropBottom, sy + sh + oilPad);
          srcW = Math.max(1, oilRight - srcOx);
          srcH = Math.max(1, oilBottom - srcOy);
          const oilCrop = new Uint8Array(srcW * srcH * 4);
          const copyX = srcOx - cropLeft;
          const rowBytes = srcW * 4;
          for (let y = 0; y < srcH; y++) {
            const sRow = ((srcOy - cropTop + y) * cW + copyX) * 4;
            const slice = beforeCrop.subarray(sRow, sRow + rowBytes);
            oilCrop.set(slice, y * rowBytes);
            if (!hasSrcPaint) {
              for (let a = 3; a < rowBytes; a += 4) {
                if (slice[a] > 0) {
                  hasSrcPaint = true;
                  break;
                }
              }
            }
          }
          if (hasSrcPaint) {
            paddedSrcRgba = oilCrop;
          }
        }

        payload = {
          source: "gouache-ps-host",
          type: "render-ps-brush",
          ox: sx,
          oy: sy,
          width: sw,
          height: sh,
          docWidth: doc.width,
          docHeight: doc.height,
          fgRgb,
          isEraser: isEraseStroke,
        };

        if (hasSrcPaint && paddedSrcRgba) {
          payload.srcOx = srcOx;
          payload.srcOy = srcOy;
          payload.srcWidth = srcW;
          payload.srcHeight = srcH;
        }
      },
      { commandName: "Capture Photoshop Brush Stroke" }
    );

    if (captureCompleted) {
      markHistoryProcessed(doc.id, targetState.id);
    }

    if (!isEraseStroke && studioState.smudgeActive && !hasSrcPaint) {
      setFeedback(
        studioState.brushEngine === "Mix Noise"
          ? "Paint on an existing layer to mix"
          : "Paint on an existing layer to smudge"
      );
      finishBrushCycle();
      return;
    }

    if (payload && tightMask && webview) {
      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const rleMask = packBitsEncode(tightMask);
      if (rleMask.length < tightMask.length) {
        if (rleMask.length <= IPC_CHUNK_BYTES) {
          payload.maskRleBase64 = uint8ArrayToBase64(rleMask);
        } else {
          const maskTid = `bmask-rle-${stamp}`;
          postBinaryChunksToWebview(maskTid, rleMask);
          payload.maskRleTransferId = maskTid;
        }
      } else if (tightMask.length <= IPC_CHUNK_BYTES) {
        payload.maskBase64 = uint8ArrayToBase64(tightMask);
      } else {
        const maskTid = `bmask-${stamp}`;
        postBinaryChunksToWebview(maskTid, tightMask);
        payload.maskTransferId = maskTid;
      }

      if (hasSrcPaint && paddedSrcRgba) {
        const rleSrc = encodeRgbaRle(paddedSrcRgba);
        if (rleSrc) {
          if (rleSrc.length <= IPC_CHUNK_BYTES) {
            payload.srcRleBase64 = uint8ArrayToBase64(rleSrc);
          } else {
            const srcTid = `bsrc-rle-${stamp}`;
            postBinaryChunksToWebview(srcTid, rleSrc);
            payload.srcRleTransferId = srcTid;
          }
        } else if (paddedSrcRgba.length <= IPC_CHUNK_BYTES) {
          payload.srcBase64 = uint8ArrayToBase64(paddedSrcRgba);
        } else {
          const srcTid = `bsrc-${stamp}`;
          postBinaryChunksToWebview(srcTid, paddedSrcRgba);
          payload.srcTransferId = srcTid;
        }
      }

      webview.postMessage(payload);
    } else {
      if (isManual) setFeedback("No new Brush pixels detected");
      else setFeedback("Auto Brush ready");
      finishBrushCycle();
    }
  } catch (err) {
    console.error("applyPhotoshopBrushStroke failed:", err);
    if (!isManual && autoBrushEnabled && isModalBusyError(err)) {
      queuedAutoBrush = true;
    }
    setFeedback("Brush Error: " + (err && err.message ? err.message : String(err)));
    finishBrushCycle();
  }
}

async function putRgbaInPhotoshop(rgbaBytes, width, height, layerName, ox = 0, oy = 0, mode = "flattened") {
  const safeName = (layerName || "Gouache Paint").replace(/[^a-zA-Z0-9 _().-]/g, "_").slice(0, 64);
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const isSmudgePatch = mode === "ps-selection-smudge";
  const isErasePatch = mode === "ps-selection-erase";
  const isSelectionPatch = mode === "ps-selection-fill" || isSmudgePatch || isErasePatch;

  setFeedback(
    isErasePatch
      ? "Erasing PS Lasso..."
      : isSmudgePatch
      ? studioState.brushEngine === "Push Paint"
        ? "Pushing Paint..."
        : studioState.brushEngine === "Oil Smudge"
        ? "Applying Oil Smudge..."
        : "Applying PS Smudge..."
      : isSelectionPatch
      ? "Applying PS Lasso..."
      : "Writing PS layer..."
  );
  try {
    await executeAsModalWhenReady(
      async () => {
        let doc = app.activeDocument;
        if (!doc) {
          if (isErasePatch) return;
          doc = await app.documents.add({
            width: w,
            height: h,
            resolution: 72,
            mode: "RGBColorMode",
            fill: "transparent",
          });
        }

        const activeBeforeCreate = doc.activeLayers && doc.activeLayers[0];
        let targetLayer = null;
        let layerAlreadyExisted = false;
        if (isSelectionPatch) {
          if (isEditablePixelLayer(activeBeforeCreate, isErasePatch)) {
            targetLayer = activeBeforeCreate;
            layerAlreadyExisted = true;
          }
        }
        if (!targetLayer) {
          if (isErasePatch) {
            await deselectPhotoshopSelection(doc);
            return;
          }
          targetLayer = await createLayerRespectingHierarchy(doc, safeName, activeBeforeCreate);
        }

        const wasGrouped = Boolean(targetLayer.grouped);
        const lockTransparent = layerAlreadyExisted
          ? await getLayerTransparencyLocked(doc.id, targetLayer)
          : false;

        const rawLeft = isSelectionPatch
          ? Math.round(ox || 0)
          : doc.width > w
          ? Math.floor((doc.width - w) / 2)
          : 0;
        const rawTop = isSelectionPatch
          ? Math.round(oy || 0)
          : doc.height > h
          ? Math.floor((doc.height - h) / 2)
          : 0;

        const left = Math.max(0, rawLeft);
        const top = Math.max(0, rawTop);
        const right = Math.min(doc.width, rawLeft + w);
        const bottom = Math.min(doc.height, rawTop + h);
        const cw = right - left;
        const ch = bottom - top;
        if (cw <= 0 || ch <= 0) {
          if (isSelectionPatch) await deselectPhotoshopSelection(doc);
          return;
        }

        const srcOffX = left - rawLeft;
        const srcOffY = top - rawTop;
        const outBytes = new Uint8Array(cw * ch * 4);

        if (
          isSelectionPatch &&
          layerAlreadyExisted &&
          (!isSmudgePatch || lockTransparent) &&
          doesLayerOverlapBounds(targetLayer, left, top, right, bottom)
        ) {
          const existing = await readRgbaCropFromLayer(doc.id, targetLayer.id, {
            left,
            top,
            right,
            bottom,
          });
          outBytes.set(existing);
        }

        if (isSmudgePatch) {
          if (lockTransparent) {
            for (let y = 0; y < ch; y++) {
              const sy = srcOffY + y;
              for (let x = 0; x < cw; x++) {
                const di = (y * cw + x) * 4;
                const origA = outBytes[di + 3];
                if (origA === 0) continue;
                const si = (sy * w + (srcOffX + x)) * 4;
                outBytes[di] = rgbaBytes[si];
                outBytes[di + 1] = rgbaBytes[si + 1];
                outBytes[di + 2] = rgbaBytes[si + 2];
                outBytes[di + 3] = origA;
              }
            }
          } else {
            for (let y = 0; y < ch; y++) {
              const sy = srcOffY + y;
              const srcRow = (sy * w + srcOffX) * 4;
              const dstRow = y * cw * 4;
              outBytes.set(rgbaBytes.subarray(srcRow, srcRow + cw * 4), dstRow);
            }
          }
        } else if (isErasePatch) {
          for (let y = 0; y < ch; y++) {
            const sy = srcOffY + y;
            for (let x = 0; x < cw; x++) {
              const sx = srcOffX + x;
              const si = (sy * w + sx) * 4;
              const saByte = rgbaBytes[si + 3];
              if (saByte === 0) continue;
              const di = (y * cw + x) * 4;
              const daByte = outBytes[di + 3];
              if (daByte === 0) continue;
              const outA = ((daByte * (1 - saByte * (1 / 255))) + 0.5) | 0;
              if (outA <= 0) {
                outBytes[di] = 0;
                outBytes[di + 1] = 0;
                outBytes[di + 2] = 0;
                outBytes[di + 3] = 0;
              } else {
                outBytes[di + 3] = outA;
              }
            }
          }
        } else if (lockTransparent) {
          for (let y = 0; y < ch; y++) {
            const sy = srcOffY + y;
            for (let x = 0; x < cw; x++) {
              const sx = srcOffX + x;
              const si = (sy * w + sx) * 4;
              const saByte = rgbaBytes[si + 3];
              if (saByte === 0) continue;
              const di = (y * cw + x) * 4;
              const daByte = outBytes[di + 3];
              if (daByte === 0) continue;
              if (saByte === 255) {
                outBytes[di] = rgbaBytes[si];
                outBytes[di + 1] = rgbaBytes[si + 1];
                outBytes[di + 2] = rgbaBytes[si + 2];
              } else {
                const sa = saByte * (1 / 255);
                const invSa = 1 - sa;
                outBytes[di] = ((rgbaBytes[si] * sa + outBytes[di] * invSa) + 0.5) | 0;
                outBytes[di + 1] = ((rgbaBytes[si + 1] * sa + outBytes[di + 1] * invSa) + 0.5) | 0;
                outBytes[di + 2] = ((rgbaBytes[si + 2] * sa + outBytes[di + 2] * invSa) + 0.5) | 0;
              }
              outBytes[di + 3] = daByte;
            }
          }
        } else {
          for (let y = 0; y < ch; y++) {
            const sy = srcOffY + y;
            for (let x = 0; x < cw; x++) {
              const sx = srcOffX + x;
              const si = (sy * w + sx) * 4;
              const saByte = rgbaBytes[si + 3];
              if (saByte === 0) continue;
              const di = (y * cw + x) * 4;
              const daByte = outBytes[di + 3];
              if (saByte === 255 || daByte === 0) {
                outBytes[di] = rgbaBytes[si];
                outBytes[di + 1] = rgbaBytes[si + 1];
                outBytes[di + 2] = rgbaBytes[si + 2];
                outBytes[di + 3] = saByte;
              } else {
                const sa = saByte * (1 / 255);
                const da = daByte * (1 / 255);
                const dW = da * (1 - sa);
                const outA = sa + dW;
                const invOutA = outA > 0 ? 1 / outA : 0;
                outBytes[di] = (((rgbaBytes[si] * sa + outBytes[di] * dW) * invOutA) + 0.5) | 0;
                outBytes[di + 1] = (((rgbaBytes[si + 1] * sa + outBytes[di + 1] * dW) * invOutA) + 0.5) | 0;
                outBytes[di + 2] = (((rgbaBytes[si + 2] * sa + outBytes[di + 2] * dW) * invOutA) + 0.5) | 0;
                outBytes[di + 3] = ((outA * 255) + 0.5) | 0;
              }
            }
          }
        }

        let unlockedTemp = false;
        if (lockTransparent) {
          unlockedTemp = await setLayerTransparencyLock(doc.id, targetLayer, false);
        }
        try {
          await putLayerImageData(
            doc.id,
            targetLayer,
            outBytes,
            cw,
            ch,
            { left, top },
            !isSelectionPatch,
            isErasePatch
              ? "Gouache Lasso Eraser"
              : isSmudgePatch
              ? "Gouache Lasso Smudge"
              : isSelectionPatch
              ? "Gouache Lasso Fill"
              : "Import Gouache Studio Layer"
          );
        } finally {
          if (unlockedTemp) {
            await setLayerTransparencyLock(doc.id, targetLayer, true);
          }
          if (wasGrouped && !targetLayer.grouped) {
            try { targetLayer.grouped = true; } catch {}
          }
        }

        if (isSelectionPatch) {
          await deselectPhotoshopSelection(doc);
        }

        if (doc.activeHistoryState) {
          markHistoryProcessed(doc.id, doc.activeHistoryState.id);
        }
      },
      {
        commandName: isErasePatch
          ? "Gouache Lasso Eraser"
          : isSmudgePatch
          ? "Gouache Lasso Smudge"
          : isSelectionPatch
          ? "Gouache Lasso Fill"
          : "Import Gouache Studio Layer",
      }
    );

    setFeedback(
      isErasePatch
        ? "Erased PS Lasso"
        : isSmudgePatch
        ? "Smudged PS Lasso"
        : isSelectionPatch
        ? `Filled PS Lasso (${layerName || "Gouache"})`
        : `Placed "${safeName}"`
    );
  } catch (err) {
    console.error("putRgbaInPhotoshop failed:", err);
    setFeedback("PS Error: " + (err && err.message ? err.message : String(err)));
  } finally {
    if (isSelectionPatch) {
      finishSelectionCycle();
    }
  }
}

async function fillPhotoshopSelection() {
  if (isFillingSelection || isApplyingBrush) {
    if (autoLassoEnabled) queuedAutoLasso = true;
    return;
  }
  const doc = app.activeDocument;
  if (!doc) {
    setFeedback("Open a document in Photoshop first");
    return;
  }
  const selBounds = doc.selection && doc.selection.bounds;
  if (!selBounds) {
    setFeedback("Draw a Lasso/Marquee selection in PS first");
    return;
  }

  const reqLeft = Math.max(0, Math.floor(selBounds.left));
  const reqTop = Math.max(0, Math.floor(selBounds.top));
  const reqRight = Math.min(doc.width, Math.ceil(selBounds.right));
  const reqBottom = Math.min(doc.height, Math.ceil(selBounds.bottom));
  if (reqRight <= reqLeft || reqBottom <= reqTop) return;

  isFillingSelection = true;
  queuedAutoLasso = false;
  clearFillWatchdog();
  fillWatchdogTimer = setTimeout(() => {
    if (isFillingSelection) {
      setFeedback("Lasso render reset");
      finishSelectionCycle();
    }
  }, 8000);

  const needSrcPixels = !studioState.eraserActive && Boolean(studioState.smudgeActive || studioState.washActive);
  if (
    autoLassoEnabled &&
    !edgesHideFailedDocs.has(doc.id) &&
    (!antsHiddenByPlugin || edgesHiddenDocId !== doc.id)
  ) {
    await setPhotoshopSelectionEdgesVisible(false);
  }
  setFeedback(
    studioState.eraserActive
      ? "Erasing PS Lasso..."
      : studioState.smudgeActive
      ? studioState.brushEngine === "Mix Noise"
        ? "Mixing PS Lasso..."
        : "Smudging PS Lasso..."
      : "Rendering PS Lasso..."
  );

  try {
    let payload = null;
    let tightMask = null;
    let srcRgba = null;
    let hasSrcPaint = false;

    await executeAsModalWhenReady(
      async () => {
        const res = await imaging.getSelection({
          documentID: doc.id,
          sourceBounds: { left: reqLeft, top: reqTop, right: reqRight, bottom: reqBottom },
        });
        const imgData = res.imageData;
        let sx = reqLeft;
        let sy = reqTop;
        let sw = 0;
        let sh = 0;

        try {
          const actual = res.sourceBounds || { left: reqLeft, top: reqTop };
          sx = Math.max(0, Math.round(actual.left));
          sy = Math.max(0, Math.round(actual.top));
          sw = imgData.width;
          sh = imgData.height;

          const rawBytes = await imgData.getData({ chunky: true });
          const u8 = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
          const comps = Math.max(1, imgData.components || 1);

          const totalPx = sw * sh;
          tightMask = new Uint8Array(totalPx);
          if (comps === 1) {
            for (let p = 0; p < totalPx; p++) {
              tightMask[p] = u8[p] >= 96 ? 255 : 0;
            }
          } else {
            for (let i = 0, p = 0; p < totalPx; i += comps, p++) {
              tightMask[p] = u8[i] >= 96 ? 255 : 0;
            }
          }
        } finally {
          imgData.dispose();
        }

        if (sw <= 0 || sh <= 0) return;

        let srcOx = sx;
        let srcOy = sy;
        let srcW = sw;
        let srcH = sh;

        if (needSrcPixels) {
          const pad = Math.min(340, Math.max(96, studioState.padNeeded || 96));
          srcOx = Math.max(0, sx - pad);
          srcOy = Math.max(0, sy - pad);
          const srcRight = Math.min(doc.width, sx + sw + pad);
          const srcBottom = Math.min(doc.height, sy + sh + pad);
          srcW = Math.max(1, srcRight - srcOx);
          srcH = Math.max(1, srcBottom - srcOy);

          const active = doc.activeLayers && doc.activeLayers[0];
          if (isReadableRasterLayer(active)) {
            srcRgba = await readRgbaCropFromLayer(doc.id, active.id, {
              left: srcOx,
              top: srcOy,
              right: srcRight,
              bottom: srcBottom,
            });
            for (let i = 3; i < srcRgba.length; i += 4) {
              if (srcRgba[i] > 0) {
                hasSrcPaint = true;
                break;
              }
            }
          }
        }

        payload = {
          source: "gouache-ps-host",
          type: "render-ps-selection",
          ox: sx,
          oy: sy,
          width: sw,
          height: sh,
          docWidth: doc.width,
          docHeight: doc.height,
          fgRgb: getPsForegroundRgb(),
        };

        if (hasSrcPaint && srcRgba) {
          payload.srcOx = srcOx;
          payload.srcOy = srcOy;
          payload.srcWidth = srcW;
          payload.srcHeight = srcH;
        }
      },
      { commandName: "Read Photoshop Selection" }
    );

    if (!studioState.eraserActive && studioState.smudgeActive && !hasSrcPaint) {
      setFeedback(
        studioState.brushEngine === "Mix Noise"
          ? "Select a painted PS layer to mix"
          : "Select a painted PS layer to smudge"
      );
      finishSelectionCycle();
      return;
    }

    if (payload && tightMask && webview) {
      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const rleMask = packBitsEncode(tightMask);
      if (rleMask.length < tightMask.length) {
        if (rleMask.length <= IPC_CHUNK_BYTES) {
          payload.maskRleBase64 = uint8ArrayToBase64(rleMask);
        } else {
          const maskTid = `mask-rle-${stamp}`;
          postBinaryChunksToWebview(maskTid, rleMask);
          payload.maskRleTransferId = maskTid;
        }
      } else if (tightMask.length <= IPC_CHUNK_BYTES) {
        payload.maskBase64 = uint8ArrayToBase64(tightMask);
      } else {
        const maskTid = `mask-${stamp}`;
        postBinaryChunksToWebview(maskTid, tightMask);
        payload.maskTransferId = maskTid;
      }

      if (hasSrcPaint && srcRgba) {
        const rleSrc = encodeRgbaRle(srcRgba);
        if (rleSrc) {
          if (rleSrc.length <= IPC_CHUNK_BYTES) {
            payload.srcRleBase64 = uint8ArrayToBase64(rleSrc);
          } else {
            const srcTid = `src-rle-${stamp}`;
            postBinaryChunksToWebview(srcTid, rleSrc);
            payload.srcRleTransferId = srcTid;
          }
        } else if (srcRgba.length <= IPC_CHUNK_BYTES) {
          payload.srcBase64 = uint8ArrayToBase64(srcRgba);
        } else {
          const srcTid = `src-${stamp}`;
          postBinaryChunksToWebview(srcTid, srcRgba);
          payload.srcTransferId = srcTid;
        }
      }

      webview.postMessage(payload);
    } else {
      finishSelectionCycle();
    }
  } catch (err) {
    console.error("fillPhotoshopSelection failed:", err);
    setFeedback("Lasso Error: " + (err && err.message ? err.message : String(err)));
    finishSelectionCycle();
  }
}

async function placePngInPhotoshop(dataUrl, layerName) {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) {
    setFeedback("Invalid PNG payload");
    return;
  }
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx < 0) return;

  const bytes = base64ToUint8Array(dataUrl.slice(commaIdx + 1));
  const safeName = (layerName || "Gouache Paint").replace(/[^a-zA-Z0-9 _().-]/g, "_").slice(0, 64);

  setFeedback("Sending PNG to PS...");
  try {
    const tempFolder = await fs.getTemporaryFolder();
    const pngFile = await tempFolder.createFile("gouache-studio-export.png", { overwrite: true });
    await pngFile.write(bytes, { format: formats.binary });

    await executeAsModalWhenReady(
      async () => {
        if (!app.activeDocument) {
          await app.open(pngFile);
          if (app.activeDocument && app.activeDocument.activeLayers && app.activeDocument.activeLayers[0]) {
            app.activeDocument.activeLayers[0].name = safeName;
          }
          return;
        }

        const doc = app.activeDocument;
        const activeBeforePlace = doc && doc.activeLayers && doc.activeLayers[0];
        const sessionToken = fs.createSessionToken(pngFile);
        await action.batchPlay(
          [
            {
              _obj: "placeEvent",
              null: {
                _kind: "local",
                _path: sessionToken,
              },
              freeTransformCenterState: {
                _enum: "quadCenterState",
                _value: "QCSAverage",
              },
              offset: {
                _obj: "offset",
                horizontal: { _unit: "pixelsUnit", _value: 0 },
                vertical: { _unit: "pixelsUnit", _value: 0 },
              },
            },
          ],
          { dialogOptions: "dontDisplay" }
        );

        await action.batchPlay(
          [
            {
              _obj: "rasterizeLayer",
              _target: [{ _ref: "layer", _enum: "ordinal", _value: "targetEnum" }],
            },
          ],
          { dialogOptions: "dontDisplay" }
        );

        const activeLayer = app.activeDocument.activeLayers && app.activeDocument.activeLayers[0];
        if (activeLayer) {
          activeLayer.name = safeName;
          if (activeBeforePlace && isGroupLayer(activeBeforePlace)) {
            await placeCreatedLayerRespectingHierarchy(app.activeDocument, activeLayer, activeBeforePlace);
          }
        }
      },
      { commandName: "Import Gouache Studio Layer" }
    );

    setFeedback(`Placed "${safeName}"`);
  } catch (err) {
    console.error("Photoshop import failed:", err);
    setFeedback("PS Error: " + (err && err.message ? err.message : String(err)));
  }
}

async function pullActiveLayerFromPhotoshop() {
  const doc = app.activeDocument;
  if (!doc) {
    setFeedback("Open a document in Photoshop first");
    return;
  }

  setFeedback("Reading PS layer...");
  try {
    let payload = null;

    await executeAsModalWhenReady(
      async () => {
        const activeLayer = doc.activeLayers && doc.activeLayers[0];
        const maxSide = Math.max(doc.width, doc.height);
        const scale = maxSide > 2048 ? 2048 / maxSide : 1;
        const targetW = Math.max(1, Math.round(doc.width * scale));
        const targetH = Math.max(1, Math.round(doc.height * scale));

        const pixelRes = await imaging.getPixels({
          documentID: doc.id,
          layerID: activeLayer ? activeLayer.id : undefined,
          targetSize: { width: targetW, height: targetH },
          componentSize: 8,
          applyAlpha: false,
        });

        const imgData = pixelRes.imageData;
        try {
          const rawBytes = await imgData.getData({ chunky: true });
          const u8 = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
          payload = {
            source: "gouache-ps-host",
            type: "import-pixels",
            width: imgData.width,
            height: imgData.height,
            components: imgData.components === 3 ? 3 : 4,
            rgbaBase64: uint8ArrayToBase64(u8),
            layerName: activeLayer ? activeLayer.name : "PS Layer",
            matchDocSize: true,
          };
        } finally {
          imgData.dispose();
        }
      },
      { commandName: "Send Layer to Gouache Studio" }
    );

    if (payload && webview) {
      webview.postMessage(payload);
      setFeedback(`Pulled "${payload.layerName}" (${payload.width}x${payload.height})`);
    }
  } catch (err) {
    console.error("Pull PS layer failed:", err);
    setFeedback("Pull failed: " + (err && err.message ? err.message : String(err)));
  }
}

function matchPhotoshopSize() {
  const doc = app.activeDocument;
  if (!doc || !webview) {
    setFeedback("Open a document in Photoshop first");
    return;
  }
  const maxSide = Math.max(doc.width, doc.height);
  const scale = maxSide > 4096 ? 4096 / maxSide : 1;
  const w = Math.max(64, Math.round(doc.width * scale));
  const h = Math.max(64, Math.round(doc.height * scale));
  webview.postMessage({
    source: "gouache-ps-host",
    type: "match-doc-size",
    width: w,
    height: h,
  });
  setFeedback(`Matched ${w}x${h}`);
}

function readNumField(val) {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (val && typeof val === "object" && typeof val._value === "number" && Number.isFinite(val._value)) {
    return val._value;
  }
  return null;
}

async function readPhotoshopActiveBrushInfo() {
  const curTool = getCurrentPsToolId() || lastKnownPsTool || "";
  if (core.isModal && core.isModal()) {
    return (
      lastKnownPsBrushInfo || {
        toolId: curTool || "paintbrushTool",
        brushName: "PS Brush",
        diameter: null,
        hardness: null,
        angle: null,
        spacing: null,
        roundness: null,
        opacity: null,
        flow: null,
      }
    );
  }
  try {
    const res = await action.batchPlay(
      [
        {
          _obj: "get",
          _target: [
            { _ref: "property", _property: "currentToolOptions" },
            { _ref: "application", _enum: "ordinal", _value: "targetEnum" },
          ],
          _options: { dialogOptions: "silent" },
        },
      ],
      { synchronousExecution: false, dialogOptions: "silent" }
    );
    const opts = res && res[0] && (res[0].currentToolOptions || res[0]);
    if (opts && typeof opts === "object") {
      const brushObj = opts.brush && typeof opts.brush === "object" ? opts.brush : null;
      const diameter =
        readNumField(brushObj && brushObj.diameter) ??
        readNumField(brushObj && brushObj.masterDiameter) ??
        readNumField(opts.diameter);
      const hardness = readNumField(brushObj && brushObj.hardness);
      const angle = readNumField(brushObj && brushObj.angle);
      const spacing = readNumField(brushObj && brushObj.spacing);
      const roundness = readNumField(brushObj && brushObj.roundness);
      const opacity = readNumField(opts.opacity);
      const flow = readNumField(opts.flow);
      const rawName =
        (brushObj && typeof brushObj.name === "string" && brushObj.name) ||
        (opts.presetName && String(opts.presetName)) ||
        (lastKnownPsBrushInfo && lastKnownPsBrushInfo.brushName) ||
        "PS Brush";

      if (brushObj || diameter !== null || curTool === "paintbrushTool" || curTool === "eraserTool" || curTool === "pencilTool" || curTool === "mixerBrushTool") {
        lastKnownPsBrushInfo = {
          toolId: curTool || "paintbrushTool",
          brushName: rawName,
          diameter: diameter !== null ? Math.round(diameter * 10) / 10 : (lastKnownPsBrushInfo ? lastKnownPsBrushInfo.diameter : null),
          hardness: hardness !== null ? Math.round(hardness) : (lastKnownPsBrushInfo ? lastKnownPsBrushInfo.hardness : null),
          angle: angle !== null ? Math.round(angle) : (lastKnownPsBrushInfo ? lastKnownPsBrushInfo.angle : null),
          spacing: spacing !== null ? Math.round(spacing) : (lastKnownPsBrushInfo ? lastKnownPsBrushInfo.spacing : null),
          roundness: roundness !== null ? Math.round(roundness) : (lastKnownPsBrushInfo ? lastKnownPsBrushInfo.roundness : null),
          opacity: opacity !== null ? Math.round(opacity) : (lastKnownPsBrushInfo ? lastKnownPsBrushInfo.opacity : null),
          flow: flow !== null ? Math.round(flow) : (lastKnownPsBrushInfo ? lastKnownPsBrushInfo.flow : null),
        };
      }
    }
  } catch {}
  return (
    lastKnownPsBrushInfo || {
      toolId: curTool || "paintbrushTool",
      brushName: "PS Brush",
      diameter: null,
      hardness: null,
      angle: null,
      spacing: null,
      roundness: null,
      opacity: null,
      flow: null,
    }
  );
}

async function broadcastPsBrushInfo() {
  if (!webview) return;
  const info = await readPhotoshopActiveBrushInfo();
  webview.postMessage({
    source: "gouache-ps-host",
    type: "ps-brush-info",
    info,
  });
}

function schedulePsBrushInfoSync(delayMs = 90) {
  if (psBrushInfoTimer) clearTimeout(psBrushInfoTimer);
  psBrushInfoTimer = setTimeout(() => {
    psBrushInfoTimer = null;
    broadcastPsBrushInfo();
  }, delayMs);
}

async function runBatchPlayChecked(
  commands,
  options = { synchronousExecution: false, dialogOptions: "silent" }
) {
  const safeCommands = Array.isArray(commands)
    ? commands.map((cmd) =>
        cmd && typeof cmd === "object"
          ? { ...cmd, _options: { ...(cmd._options || {}), dialogOptions: "silent" } }
          : cmd
      )
    : commands;
  const safeOptions = {
    synchronousExecution: false,
    ...(options || {}),
    dialogOptions: "silent",
  };
  const res = await action.batchPlay(safeCommands, safeOptions);
  if (Array.isArray(res)) {
    for (let i = 0; i < res.length; i++) {
      const r = res[i];
      if (r && (r._obj === "error" || (typeof r.message === "string" && r.message.length > 0))) {
        throw new Error(r.message || "Photoshop Action error");
      }
    }
  }
  return res;
}

function findPhotoshopPathItemForStroke(doc, preferWorkPath = true) {
  if (!doc || !doc.pathItems) return null;
  let items = [];
  try {
    items = Array.from(doc.pathItems);
  } catch {
    try {
      const len = Number(doc.pathItems.length) || 0;
      for (let i = 0; i < len; i++) {
        if (doc.pathItems[i]) items.push(doc.pathItems[i]);
      }
    } catch {}
  }
  if (items.length === 0) return null;
  const workKind = constants && constants.PathKind ? constants.PathKind.WORKPATH : null;
  const workItem =
    items.find((p) => (workKind && p.kind === workKind) || String(p.name || "").toLowerCase() === "work path") ||
    null;
  if (preferWorkPath && workItem) return workItem;
  const selectedOrNonWork = items.find((p) => p !== workItem) || null;
  return selectedOrNonWork || workItem || items[0] || null;
}

async function queryPhotoshopPathContents(doc, skipBatchGetIfDomFound = false) {
  const domFound = findPhotoshopPathItemForStroke(doc, true);
  if (skipBatchGetIfDomFound && domFound) {
    return { pathContents: null, targetRef: [{ _ref: "path", _property: "workPath" }] };
  }
  const targets = [
    [{ _ref: "path", _property: "workPath" }, { _ref: "document", _id: doc.id }],
    [{ _ref: "path", _enum: "ordinal", _value: "targetEnum" }, { _ref: "document", _id: doc.id }],
    [{ _ref: "property", _property: "pathContents" }, { _ref: "path", _property: "workPath" }, { _ref: "document", _id: doc.id }],
    [{ _ref: "property", _property: "pathContents" }, { _ref: "path", _enum: "ordinal", _value: "targetEnum" }, { _ref: "document", _id: doc.id }],
  ];
  for (let i = 0; i < targets.length; i++) {
    try {
      const res = await runBatchPlayChecked(
        [
          {
            _obj: "get",
            _target: targets[i],
            _options: { dialogOptions: "silent" },
          },
        ],
        { synchronousExecution: false, dialogOptions: "silent" }
      );
      const pc = res && res[0] && (res[0].pathContents || res[0]);
      if (pc && Array.isArray(pc.pathComponents) && pc.pathComponents.length > 0) {
        return { pathContents: pc, targetRef: targets[i].filter((t) => !t._property || t._property === "workPath") };
      }
    } catch {}
  }
  if (domFound) {
    return { pathContents: null, targetRef: [{ _ref: "path", _property: "workPath" }] };
  }
  return null;
}

async function createPhotoshopWorkPathFromAnchors(doc, anchors, closed, scaleX, scaleY) {
  const docRes = (doc && Number(doc.resolution)) || 72;
  const ptScale = 72 / docRes;

  const buildActionPoints = (unitName, unitScale) =>
    anchors.map((pt) => {
      const ax = Number(pt.x || 0) * scaleX * unitScale;
      const ay = Number(pt.y || 0) * scaleY * unitScale;
      const ix = (pt.inX !== undefined ? Number(pt.inX) : Number(pt.x || 0)) * scaleX * unitScale;
      const iy = (pt.inY !== undefined ? Number(pt.inY) : Number(pt.y || 0)) * scaleY * unitScale;
      const ox = (pt.outX !== undefined ? Number(pt.outX) : Number(pt.x || 0)) * scaleX * unitScale;
      const oy = (pt.outY !== undefined ? Number(pt.outY) : Number(pt.y || 0)) * scaleY * unitScale;
      return {
        _obj: "pathPoint",
        anchor: {
          _obj: "point",
          horizontal: { _unit: unitName, _value: ax },
          vertical: { _unit: unitName, _value: ay },
        },
        backward: {
          _obj: "point",
          horizontal: { _unit: unitName, _value: ix },
          vertical: { _unit: unitName, _value: iy },
        },
        forward: {
          _obj: "point",
          horizontal: { _unit: unitName, _value: ox },
          vertical: { _unit: unitName, _value: oy },
        },
        smooth: !pt.corner,
      };
    });

  const makePathComponent = (unitName, unitScale) => ({
    _obj: "pathComponent",
    shapeOperation: { _enum: "shapeOperation", _value: "add" },
    subpathListKey: [
      {
        _obj: "subpathsList",
        closedSubpath: Boolean(closed),
        points: buildActionPoints(unitName, unitScale),
      },
    ],
  });

  const batchAttempts = [
    {
      _obj: "set",
      _target: [{ _ref: "path", _property: "workPath" }],
      to: [makePathComponent("pixelsUnit", 1)],
      _options: { dialogOptions: "silent" },
    },
    {
      _obj: "set",
      _target: [{ _ref: "path", _property: "workPath" }],
      to: [makePathComponent("pointsUnit", ptScale)],
      _options: { dialogOptions: "silent" },
    },
    {
      _obj: "set",
      _target: [{ _ref: "path", _property: "workPath" }],
      to: {
        _obj: "path",
        pathComponents: [makePathComponent("pointsUnit", ptScale)],
      },
      _options: { dialogOptions: "silent" },
    },
    {
      _obj: "set",
      _target: [{ _ref: "path", _property: "workPath" }],
      to: {
        _obj: "path",
        pathComponents: [makePathComponent("pixelsUnit", 1)],
      },
      _options: { dialogOptions: "silent" },
    },
  ];

  let lastErr = null;
  for (let i = 0; i < batchAttempts.length; i++) {
    try {
      await runBatchPlayChecked([batchAttempts[i]], {
        synchronousExecution: false,
        dialogOptions: "silent",
      });
      return { domPathItem: null };
    } catch (err) {
      lastErr = err;
    }
  }

  // Fallback to UXP DOM PathItems.add if constructors exist in this Photoshop runtime
  try {
    const psMod = require("photoshop");
    const PPoint =
      psMod.PathPointInfo ||
      app.PathPointInfo ||
      (typeof PathPointInfo !== "undefined" ? PathPointInfo : null);
    const SPath =
      psMod.SubPathInfo ||
      app.SubPathInfo ||
      (typeof SubPathInfo !== "undefined" ? SubPathInfo : null);
    if (PPoint && SPath && doc && doc.pathItems && typeof doc.pathItems.add === "function") {
      const domPoints = anchors.map((pt) => {
        const p = new PPoint();
        const ax = Number(pt.x || 0) * scaleX;
        const ay = Number(pt.y || 0) * scaleY;
        const ix = (pt.inX !== undefined ? Number(pt.inX) : Number(pt.x || 0)) * scaleX;
        const iy = (pt.inY !== undefined ? Number(pt.inY) : Number(pt.y || 0)) * scaleY;
        const ox = (pt.outX !== undefined ? Number(pt.outX) : Number(pt.x || 0)) * scaleX;
        const oy = (pt.outY !== undefined ? Number(pt.outY) : Number(pt.y || 0)) * scaleY;
        p.anchor = [ax, ay];
        p.leftDirection = [ix, iy];
        p.rightDirection = [ox, oy];
        if (constants && constants.PointKind) {
          p.kind = pt.corner ? constants.PointKind.CORNERPOINT : constants.PointKind.SMOOTHPOINT;
        }
        return p;
      });
      const sub = new SPath();
      sub.closed = Boolean(closed);
      if (constants && constants.ShapeOperation && constants.ShapeOperation.SHAPEADD) {
        sub.operation = constants.ShapeOperation.SHAPEADD;
      }
      if ("entireSubPath" in sub) sub.entireSubPath = domPoints;
      else sub.pathPoints = domPoints;
      const domPathItem = doc.pathItems.add(`GouachePen_${Date.now().toString(36)}`, [sub]);
      return { domPathItem };
    }
  } catch (domErr) {
    lastErr = domErr;
  }

  throw lastErr || new Error("Could not create Photoshop Work Path");
}

async function strokePenPathInPhotoshop(opts = {}) {
  if (isFillingSelection || isApplyingBrush) {
    setFeedback("Busy — wait a moment");
    if (webview) {
      webview.postMessage({
        source: "gouache-ps-host",
        type: "ps-pen-stroke-done",
        ok: false,
        reason: "Busy applying brush or selection",
      });
    }
    return;
  }
  const doc = app.activeDocument;
  if (!doc) {
    setFeedback("Open a document in Photoshop first");
    if (webview) {
      webview.postMessage({ source: "gouache-ps-host", type: "ps-pen-stroke-done", ok: false, reason: "No PS document" });
    }
    return;
  }

  const anchors = Array.isArray(opts.anchors) ? opts.anchors : null;
  const hasPayloadAnchors = Boolean(anchors && anchors.length >= 2);
  const closed = Boolean(opts.closed);
  const simulatePressure = opts.simulatePressure !== false;
  const isEraser = Boolean(opts.isEraser || studioState.eraserActive);
  const captureToStudioEngine = Boolean(opts.captureToStudioEngine);
  const keepWorkPath = Boolean(opts.keepWorkPath);
  const studioW = Math.max(1, Number(opts.studioDocW) || doc.width);
  const studioH = Math.max(1, Number(opts.studioDocH) || doc.height);
  const scaleX = doc.width / studioW;
  const scaleY = doc.height / studioH;

  setFeedback(captureToStudioEngine ? "Pen → PS + Studio..." : "Stroking Pen with PS Brush...");

  try {
    let createdWorkPath = false;
    let createdDomPathItem = null;
    let strokeSucceeded = false;
    let beforeStrokeHistId = undefined;
    let afterStrokeHistId = undefined;
    let beforeModalHistCount = Array.isArray(doc.historyStates) ? doc.historyStates.length : 0;
    const prevTool = getCurrentPsToolId() || lastKnownPsTool || "";

    await executeAsModalWhenReady(
      async () => {
        beforeModalHistCount = Array.isArray(doc.historyStates) ? doc.historyStates.length : 0;

        const activeBefore = doc.activeLayers && doc.activeLayers[0];
        let targetLayer = null;
        if (isBrushEditableLayer(activeBefore)) {
          targetLayer = activeBefore;
        } else if (!isEraser) {
          targetLayer = await createLayerRespectingHierarchy(doc, "Pen Brush Stroke", activeBefore);
        }
        if (!targetLayer) {
          throw new Error("Select an unlocked pixel layer first");
        }

        if (hasPayloadAnchors) {
          const createdInfo = await createPhotoshopWorkPathFromAnchors(doc, anchors, closed, scaleX, scaleY);
          createdWorkPath = true;
          createdDomPathItem = createdInfo ? createdInfo.domPathItem : null;
        } else {
          const existing = await queryPhotoshopPathContents(doc, true);
          if (!existing) {
            throw new Error("Draw a Pen path on the canvas first");
          }
        }

        // Ensure target pixel layer remains active right before stroking
        await selectSingleLayer(doc.id, targetLayer);

        const brushToolId = isEraser ? "eraserTool" : "paintbrushTool";
        if (getCurrentPsToolId() !== brushToolId) {
          await runBatchPlayChecked(
            [
              {
                _obj: "select",
                _target: [{ _ref: brushToolId }],
                dontRecord: true,
                forceNotify: false,
              },
            ],
            { synchronousExecution: false, dialogOptions: "silent" }
          );
        }

        const beforeStrokeState = doc.activeHistoryState;
        beforeStrokeHistId = beforeStrokeState ? beforeStrokeState.id : undefined;

        let lastStrokeErr = null;

        // Tier 1: Native UXP DOM PathItem.strokePath (Photoshop 23.3+)
        try {
          const domPath = createdDomPathItem || findPhotoshopPathItemForStroke(doc, createdWorkPath);
          if (domPath && typeof domPath.strokePath === "function" && constants && constants.ToolType) {
            const toolEnum = isEraser ? constants.ToolType.ERASER : constants.ToolType.BRUSH;
            if (toolEnum) {
              if (!createdDomPathItem && typeof domPath.select === "function") {
                try { await domPath.select(); } catch {}
              }
              await domPath.strokePath(toolEnum, simulatePressure);
              const afterDomState = doc.activeHistoryState;
              if (!beforeStrokeState || (afterDomState && afterDomState.id !== beforeStrokeState.id)) {
                strokeSucceeded = true;
              }
            }
          }
        } catch (domStrokeErr) {
          lastStrokeErr = domStrokeErr;
        }

        // Tier 2: ActionManager batchPlay "stroke" across workPath / targetEnum targets
        if (!strokeSucceeded) {
          const targetRefs = createdWorkPath
            ? [
                [{ _ref: "path", _property: "workPath" }],
                [{ _ref: "path", _enum: "ordinal", _value: "targetEnum" }],
              ]
            : [
                [{ _ref: "path", _enum: "ordinal", _value: "targetEnum" }],
                [{ _ref: "path", _property: "workPath" }],
              ];
          const enumToolName = isEraser ? "eraser" : "brush";

          for (let t = 0; t < targetRefs.length && !strokeSucceeded; t++) {
            const targetRef = targetRefs[t];
            const strokeVariants = [
              {
                _obj: "stroke",
                _target: targetRef,
                using: { _class: brushToolId },
                simulatePressure,
                _options: { dialogOptions: "silent" },
              },
              {
                _obj: "stroke",
                _target: targetRef,
                using: { _obj: brushToolId },
                simulatePressure,
                _options: { dialogOptions: "silent" },
              },
              {
                _obj: "stroke",
                _target: targetRef,
                using: { _ref: brushToolId },
                simulatePressure,
                _options: { dialogOptions: "silent" },
              },
              {
                _obj: "stroke",
                _target: targetRef,
                using: { _class: brushToolId },
                pressure: simulatePressure,
                _options: { dialogOptions: "silent" },
              },
              {
                _obj: "stroke",
                _target: targetRef,
                using: { _enum: "tool", _value: enumToolName },
                simulatePressure,
                _options: { dialogOptions: "silent" },
              },
              {
                _obj: "stroke",
                _target: targetRef,
                using: { _class: brushToolId },
                _options: { dialogOptions: "silent" },
              },
            ];
            for (let v = 0; v < strokeVariants.length; v++) {
              try {
                await runBatchPlayChecked([strokeVariants[v]], {
                  synchronousExecution: false,
                  dialogOptions: "silent",
                });
                strokeSucceeded = true;
                break;
              } catch (e) {
                lastStrokeErr = e;
              }
            }
          }
        }

        if (!strokeSucceeded) {
          throw lastStrokeErr || new Error("Could not execute Stroke Path in Photoshop");
        }

        const afterStrokeState = doc.activeHistoryState;
        afterStrokeHistId = afterStrokeState ? afterStrokeState.id : undefined;

        if (createdWorkPath && !keepWorkPath) {
          if (createdDomPathItem && typeof createdDomPathItem.remove === "function") {
            try {
              await createdDomPathItem.remove();
            } catch {}
          } else {
            try {
              await action.batchPlay(
                [
                  {
                    _obj: "delete",
                    _target: [{ _ref: "path", _property: "workPath" }],
                    dontRecord: true,
                    _options: { dialogOptions: "silent" },
                  },
                ],
                { synchronousExecution: false, dialogOptions: "silent" }
              );
            } catch {}
          }
        }

        // Restore Photoshop's Pen tool if the user initiated this from PS's own Pen canvas
        if (!hasPayloadAnchors && PEN_PS_TOOLS.has(prevTool)) {
          try {
            await action.batchPlay(
              [
                {
                  _obj: "select",
                  _target: [{ _ref: prevTool }],
                  dontRecord: true,
                  forceNotify: false,
                },
              ],
              { synchronousExecution: false, dialogOptions: "silent" }
            );
            lastKnownPsTool = prevTool;
          } catch {}
        }

        if (!captureToStudioEngine) {
          ignoreBrushHistoryUntil = Date.now() + 1200;
          const allStates = doc.historyStates || [];
          const startMark = Math.max(0, beforeModalHistCount - 1);
          for (let i = startMark; i < allStates.length; i++) {
            if (allStates[i]) markHistoryProcessed(doc.id, allStates[i].id);
          }
          if (doc.activeHistoryState) {
            markHistoryProcessed(doc.id, doc.activeHistoryState.id);
          }
        }
      },
      { commandName: "Stroke Pen Path with PS Brush" }
    );

    if (strokeSucceeded) {
      await broadcastPsBrushInfo();
      if (captureToStudioEngine) {
        const explicitStates =
          beforeStrokeHistId !== undefined &&
          afterStrokeHistId !== undefined &&
          beforeStrokeHistId !== afterStrokeHistId
            ? { beforeStateId: beforeStrokeHistId, afterStateId: afterStrokeHistId }
            : null;
        await applyPhotoshopBrushStroke(true, explicitStates);
      } else {
        const bName = (lastKnownPsBrushInfo && lastKnownPsBrushInfo.brushName) || "PS Brush";
        setFeedback(`Stroked Pen (${bName})`);
      }
      if (webview) {
        webview.postMessage({ source: "gouache-ps-host", type: "ps-pen-stroke-done", ok: true });
      }
    }
  } catch (err) {
    console.error("strokePenPathInPhotoshop failed:", err);
    const msg = err && err.message ? err.message : String(err);
    setFeedback("Pen Error: " + msg);
    if (webview) {
      webview.postMessage({ source: "gouache-ps-host", type: "ps-pen-stroke-done", ok: false, reason: msg });
    }
  }
}

async function pullWorkPathFromPhotoshop() {
  const doc = app.activeDocument;
  if (!doc) {
    setFeedback("Open a document in Photoshop first");
    return;
  }
  try {
    let imported = null;
    await executeAsModalWhenReady(
      async () => {
        // Tier 1: Pure UXP DOM (no ActionManager Get popup risk)
        const domItem = findPhotoshopPathItemForStroke(doc, false);
        const subItems = domItem && domItem.subPathItems ? Array.from(domItem.subPathItems) : [];
        if (subItems.length > 0) {
          const firstSub = subItems[0];
          const pathPts = firstSub && firstSub.pathPoints ? Array.from(firstSub.pathPoints) : [];
          if (pathPts.length > 0) {
            const cornerKind = constants && constants.PointKind ? constants.PointKind.CORNERPOINT : null;
            const anchors = pathPts.map((pt, idx) => {
              const a = Array.isArray(pt.anchor) ? pt.anchor : [0, 0];
              const l = Array.isArray(pt.leftDirection) ? pt.leftDirection : a;
              const r = Array.isArray(pt.rightDirection) ? pt.rightDirection : a;
              const ax = Number(a[0]) || 0;
              const ay = Number(a[1]) || 0;
              const ix = Number(l[0]) || ax;
              const iy = Number(l[1]) || ay;
              const ox = Number(r[0]) || ax;
              const oy = Number(r[1]) || ay;
              return {
                id: `ps-pt-${Date.now()}-${idx}`,
                x: ax,
                y: ay,
                inX: ix,
                inY: iy,
                outX: ox,
                outY: oy,
                corner:
                  (cornerKind !== null && pt.kind === cornerKind) ||
                  (Math.hypot(ix - ax, iy - ay) < 0.75 && Math.hypot(ox - ax, oy - ay) < 0.75),
              };
            });
            imported = {
              anchors,
              closed: Boolean(firstSub.closed),
            };
            return;
          }
        }

        // Tier 2: Silent batchPlay pathContents fallback
        const found = await queryPhotoshopPathContents(doc, false);
        const pc = found && found.pathContents;
        const comps = pc && Array.isArray(pc.pathComponents) ? pc.pathComponents : [];
        let sp = null;
        for (let c = 0; c < comps.length && !sp; c++) {
          const subs = Array.isArray(comps[c] && comps[c].subpathListKey) ? comps[c].subpathListKey : [];
          for (let s = 0; s < subs.length; s++) {
            if (Array.isArray(subs[s] && subs[s].points) && subs[s].points.length > 0) {
              sp = subs[s];
              break;
            }
          }
        }

        if (sp) {
          const pts = sp.points;
          const anchors = pts.map((p, idx) => {
            const ax = psUnitToPixels(p.anchor && p.anchor.horizontal, doc, "x") ?? 0;
            const ay = psUnitToPixels(p.anchor && p.anchor.vertical, doc, "y") ?? 0;
            const ix = psUnitToPixels(p.backward && p.backward.horizontal, doc, "x") ?? ax;
            const iy = psUnitToPixels(p.backward && p.backward.vertical, doc, "y") ?? ay;
            const ox = psUnitToPixels(p.forward && p.forward.horizontal, doc, "x") ?? ax;
            const oy = psUnitToPixels(p.forward && p.forward.vertical, doc, "y") ?? ay;
            return {
              id: `ps-pt-${Date.now()}-${idx}`,
              x: ax,
              y: ay,
              inX: ix,
              inY: iy,
              outX: ox,
              outY: oy,
              corner:
                p.smooth === false ||
                (Math.hypot(ix - ax, iy - ay) < 0.75 && Math.hypot(ox - ax, oy - ay) < 0.75),
            };
          });
          imported = {
            anchors,
            closed: Boolean(sp.closedSubpath),
          };
        }
      },
      { commandName: "Pull Photoshop Path" }
    );

    if (imported && webview) {
      webview.postMessage({
        source: "gouache-ps-host",
        type: "ps-pen-path-imported",
        path: imported,
        docWidth: doc.width,
        docHeight: doc.height,
      });
      setFeedback(`Pulled ${imported.anchors.length} path pts`);
    } else {
      setFeedback("No active Path in PS");
    }
  } catch (err) {
    console.warn("pullWorkPathFromPhotoshop failed:", err);
    setFeedback("No active Path in PS");
  }
}

function findLayerById(layers, targetId) {
  if (!Array.isArray(layers) || !targetId) return null;
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (!l) continue;
    if (l.id === targetId) return l;
    if (Array.isArray(l.layers)) {
      const hit = findLayerById(l.layers, targetId);
      if (hit) return hit;
    }
  }
  return null;
}

async function capturePhotoshopPuppetTarget() {
  if (isApplyingBrush || isFillingSelection || isApplyingPuppet) {
    setFeedback("PS busy, try again...");
    return;
  }
  const doc = app.activeDocument;
  if (!doc) {
    setFeedback("Open a PS doc first");
    return;
  }
  const active = doc.activeLayers && doc.activeLayers[0];
  if (!active || !isBrushEditableLayer(active)) {
    setFeedback("Select a raster layer for Puppet");
    return;
  }

  isApplyingPuppet = true;
  setFeedback("Capturing PS shape for Puppet...");
  let cutoutRgba = null;
  let origOx = 0;
  let origOy = 0;
  let origW = 0;
  let origH = 0;
  let hadSelection = false;
  let backdropRgba = null;
  let backdropWidth = 0;
  let backdropHeight = 0;
  let failReason = "";

  try {
    await executeAsModalWhenReady(
      async () => {
        let selBounds = null;
        try {
          selBounds = doc.selection && doc.selection.bounds ? doc.selection.bounds : null;
        } catch {}

        if (selBounds) {
          hadSelection = true;
          const reqLeft = Math.max(0, Math.floor(selBounds.left));
          const reqTop = Math.max(0, Math.floor(selBounds.top));
          const reqRight = Math.min(doc.width, Math.ceil(selBounds.right));
          const reqBottom = Math.min(doc.height, Math.ceil(selBounds.bottom));
          if (reqRight <= reqLeft || reqBottom <= reqTop) {
            failReason = "Empty Photoshop selection";
            return;
          }

          const selRes = await imaging.getSelection({
            documentID: doc.id,
            sourceBounds: { left: reqLeft, top: reqTop, right: reqRight, bottom: reqBottom },
          });
          const imgData = selRes.imageData;
          let sx = reqLeft;
          let sy = reqTop;
          let sw = 0;
          let sh = 0;
          let selAlpha = null;
          let sMinX = 0;
          let sMinY = 0;
          let sMaxX = -1;
          let sMaxY = -1;

          try {
            const actual = selRes.sourceBounds || { left: reqLeft, top: reqTop };
            sx = Math.max(0, Math.round(actual.left));
            sy = Math.max(0, Math.round(actual.top));
            sw = imgData.width;
            sh = imgData.height;
            const rawBytes = await imgData.getData({ chunky: true });
            const u8 = rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes);
            const comps = Math.max(1, imgData.components || 1);
            const totalPx = sw * sh;
            selAlpha = new Uint8Array(totalPx);
            sMinX = sw;
            sMinY = sh;
            for (let p = 0; p < totalPx; p++) {
              const a = comps === 1 ? u8[p] : u8[p * comps + (comps - 1)];
              if (a >= 12) {
                selAlpha[p] = a;
                const y = (p / sw) | 0;
                const x = p - y * sw;
                if (x < sMinX) sMinX = x;
                if (x > sMaxX) sMaxX = x;
                if (y < sMinY) sMinY = y;
                if (y > sMaxY) sMaxY = y;
              }
            }
          } finally {
            imgData.dispose();
          }

          if (!selAlpha || sMaxX < sMinX || sMaxY < sMinY) {
            failReason = "Empty Photoshop selection";
            return;
          }

          const cropLeft = sx + sMinX;
          const cropTop = sy + sMinY;
          const cropW = sMaxX - sMinX + 1;
          const cropH = sMaxY - sMinY + 1;
          const layerBytes = await readRgbaCropFromLayer(doc.id, active.id, {
            left: cropLeft,
            top: cropTop,
            right: cropLeft + cropW,
            bottom: cropTop + cropH,
          });

          let pMinX = cropW;
          let pMinY = cropH;
          let pMaxX = -1;
          let pMaxY = -1;
          for (let y = 0; y < cropH; y++) {
            const sRow = (sMinY + y) * sw + sMinX;
            for (let x = 0; x < cropW; x++) {
              const o4 = (y * cropW + x) * 4;
              const sa = selAlpha[sRow + x];
              if (sa === 0) {
                layerBytes[o4] = 0;
                layerBytes[o4 + 1] = 0;
                layerBytes[o4 + 2] = 0;
                layerBytes[o4 + 3] = 0;
                continue;
              }
              const maskedA = sa >= 253 ? layerBytes[o4 + 3] : Math.round((layerBytes[o4 + 3] * sa) / 255);
              if (maskedA <= 2) {
                layerBytes[o4] = 0;
                layerBytes[o4 + 1] = 0;
                layerBytes[o4 + 2] = 0;
                layerBytes[o4 + 3] = 0;
              } else {
                layerBytes[o4 + 3] = maskedA;
                if (x < pMinX) pMinX = x;
                if (x > pMaxX) pMaxX = x;
                if (y < pMinY) pMinY = y;
                if (y > pMaxY) pMaxY = y;
              }
            }
          }

          if (pMaxX < pMinX || pMaxY < pMinY) {
            failReason = "No layer paint inside selection";
            return;
          }

          origOx = cropLeft + pMinX;
          origOy = cropTop + pMinY;
          origW = pMaxX - pMinX + 1;
          origH = pMaxY - pMinY + 1;
          cutoutRgba = new Uint8Array(origW * origH * 4);
          const rowBytes = origW * 4;
          for (let y = 0; y < origH; y++) {
            const srcOff = ((pMinY + y) * cropW + pMinX) * 4;
            cutoutRgba.set(layerBytes.subarray(srcOff, srcOff + rowBytes), y * rowBytes);
          }
        } else {
          let lb = null;
          try {
            lb = active.boundsNoEffects || active.bounds;
          } catch {}
          const left = lb && typeof lb.left === "number" ? Math.max(0, Math.floor(lb.left)) : 0;
          const top = lb && typeof lb.top === "number" ? Math.max(0, Math.floor(lb.top)) : 0;
          const right = lb && typeof lb.right === "number" ? Math.min(doc.width, Math.ceil(lb.right)) : doc.width;
          const bottom = lb && typeof lb.bottom === "number" ? Math.min(doc.height, Math.ceil(lb.bottom)) : doc.height;
          if (right <= left || bottom <= top) {
            failReason = "Active PS layer is empty";
            return;
          }
          const lw = right - left;
          const lh = bottom - top;
          const layerBytes = await readRgbaCropFromLayer(doc.id, active.id, { left, top, right, bottom });
          let pMinX = lw;
          let pMinY = lh;
          let pMaxX = -1;
          let pMaxY = -1;
          for (let y = 0; y < lh; y++) {
            const row = y * lw;
            for (let x = 0; x < lw; x++) {
              const a = layerBytes[(row + x) * 4 + 3];
              if (a > 2) {
                if (x < pMinX) pMinX = x;
                if (x > pMaxX) pMaxX = x;
                if (y < pMinY) pMinY = y;
                if (y > pMaxY) pMaxY = y;
              }
            }
          }
          if (pMaxX < pMinX || pMaxY < pMinY) {
            failReason = "Active PS layer is empty";
            return;
          }
          origOx = left + pMinX;
          origOy = top + pMinY;
          origW = pMaxX - pMinX + 1;
          origH = pMaxY - pMinY + 1;
          cutoutRgba = new Uint8Array(origW * origH * 4);
          const rowBytes = origW * 4;
          for (let y = 0; y < origH; y++) {
            const srcOff = ((pMinY + y) * lw + pMinX) * 4;
            cutoutRgba.set(layerBytes.subarray(srcOff, srcOff + rowBytes), y * rowBytes);
          }
        }

        // Capture downscaled composite backdrop for context in Studio preview
        try {
          const maxSide = Math.max(doc.width, doc.height);
          const bdScale = maxSide > 1024 ? 1024 / maxSide : 1;
          const bdW = Math.max(1, Math.round(doc.width * bdScale));
          const bdH = Math.max(1, Math.round(doc.height * bdScale));
          const bdRes = await imaging.getPixels({
            documentID: doc.id,
            targetSize: { width: bdW, height: bdH },
            componentSize: 8,
            applyAlpha: false,
          });
          if (bdRes && bdRes.imageData) {
            const bdImg = bdRes.imageData;
            try {
              const comps = Math.max(3, bdImg.components || 4);
              const raw = await bdImg.getData({ chunky: true });
              const u8 = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
              backdropWidth = bdImg.width;
              backdropHeight = bdImg.height;
              const pxCount = backdropWidth * backdropHeight;
              if (comps === 4 && u8.length >= pxCount * 4) {
                backdropRgba = u8.slice(0, pxCount * 4);
              } else {
                backdropRgba = new Uint8Array(pxCount * 4);
                for (let p = 0; p < pxCount; p++) {
                  const s = p * comps;
                  const d = p * 4;
                  backdropRgba[d] = u8[s];
                  backdropRgba[d + 1] = u8[s + 1];
                  backdropRgba[d + 2] = u8[s + 2];
                  backdropRgba[d + 3] = 255;
                }
              }
            } finally {
              bdImg.dispose();
            }
          }
        } catch {}
      },
      { commandName: "Capture PS Shape for Puppet" }
    );

    if (failReason || !cutoutRgba || origW < 1 || origH < 1) {
      setFeedback(failReason || "Nothing to Puppet");
      return;
    }

    if (webview) {
      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const msg = {
        source: "gouache-ps-host",
        type: "start-ps-puppet",
        docId: doc.id,
        layerId: active.id,
        layerName: active.name || "PS Layer",
        docWidth: doc.width,
        docHeight: doc.height,
        origOx,
        origOy,
        origW,
        origH,
        hadSelection,
        backdropWidth: backdropWidth || 1,
        backdropHeight: backdropHeight || 1,
      };

      const rleCut = encodeRgbaRle(cutoutRgba);
      if (rleCut) {
        if (rleCut.length <= IPC_CHUNK_BYTES) {
          msg.cutoutRleBase64 = uint8ArrayToBase64(rleCut);
        } else {
          const cutTid = `pcut-rle-${stamp}`;
          postBinaryChunksToWebview(cutTid, rleCut);
          msg.cutoutRleTransferId = cutTid;
        }
      } else if (cutoutRgba.length <= IPC_CHUNK_BYTES) {
        msg.cutoutBase64 = uint8ArrayToBase64(cutoutRgba);
      } else {
        const cutTid = `pcut-${stamp}`;
        postBinaryChunksToWebview(cutTid, cutoutRgba);
        msg.cutoutTransferId = cutTid;
      }

      if (backdropRgba && backdropWidth > 0 && backdropHeight > 0) {
        const rleBd = encodeRgbaRle(backdropRgba);
        if (rleBd) {
          if (rleBd.length <= IPC_CHUNK_BYTES) {
            msg.backdropRleBase64 = uint8ArrayToBase64(rleBd);
          } else {
            const bdTid = `pbd-rle-${stamp}`;
            postBinaryChunksToWebview(bdTid, rleBd);
            msg.backdropRleTransferId = bdTid;
          }
        } else if (backdropRgba.length <= IPC_CHUNK_BYTES) {
          msg.backdropBase64 = uint8ArrayToBase64(backdropRgba);
        } else {
          const bdTid = `pbd-${stamp}`;
          postBinaryChunksToWebview(bdTid, backdropRgba);
          msg.backdropTransferId = bdTid;
        }
      }

      webview.postMessage(msg);
      setFeedback(`Puppet: ${active.name || "PS Shape"}`);
    }
  } catch (err) {
    console.error("capturePhotoshopPuppetTarget failed:", err);
    setFeedback("Puppet Error: " + (err && err.message ? err.message : String(err)));
  } finally {
    isApplyingPuppet = false;
  }
}

async function applyPhotoshopPuppetWarp(msg) {
  const consumeStudioBin = (tid) => {
    if (!tid) return null;
    const tr = studioInboundBins.get(tid);
    studioInboundBins.delete(tid);
    if (!tr) return null;
    return tr.buffer;
  };

  const origMaskBytes = msg.origMaskTransferId
    ? consumeStudioBin(msg.origMaskTransferId)
    : msg.origMaskBase64
    ? base64ToUint8Array(msg.origMaskBase64)
    : null;

  const warpedEncoded = msg.dataTransferId
    ? consumeStudioBin(msg.dataTransferId)
    : msg.dataBase64
    ? base64ToUint8Array(msg.dataBase64)
    : null;

  if (!origMaskBytes || !warpedEncoded) {
    if (webview) {
      webview.postMessage({ source: "gouache-ps-host", type: "ps-puppet-done", ok: false, reason: "Missing warp data" });
    }
    setFeedback("Puppet apply failed");
    return;
  }

  const origW = Math.max(1, Math.round(msg.origW));
  const origH = Math.max(1, Math.round(msg.origH));
  const origOx = Math.round(msg.origOx || 0);
  const origOy = Math.round(msg.origOy || 0);
  const warpW = Math.max(1, Math.round(msg.warpedW));
  const warpH = Math.max(1, Math.round(msg.warpedH));
  const warpOx = Math.round(msg.warpedOx || 0);
  const warpOy = Math.round(msg.warpedOy || 0);
  const totalBytes = Math.max(warpW * warpH * 4, Number(msg.totalBytes) || 0);
  const warpedRgba = msg.isRle ? decodeRgbaRle(warpedEncoded, totalBytes) : warpedEncoded;

  const doc = app.activeDocument;
  if (!doc) {
    if (webview) {
      webview.postMessage({ source: "gouache-ps-host", type: "ps-puppet-done", ok: false, reason: "No active PS document" });
    }
    return;
  }

  const oLeft = Math.max(0, origOx);
  const oTop = Math.max(0, origOy);
  const oRight = Math.min(doc.width, origOx + origW);
  const oBottom = Math.min(doc.height, origOy + origH);
  const hasOrig = oRight > oLeft && oBottom > oTop;

  const wLeft = Math.max(0, warpOx);
  const wTop = Math.max(0, warpOy);
  const wRight = Math.min(doc.width, warpOx + warpW);
  const wBottom = Math.min(doc.height, warpOy + warpH);
  const hasWarp = wRight > wLeft && wBottom > wTop;

  if (!hasOrig && !hasWarp) {
    if (webview) {
      webview.postMessage({ source: "gouache-ps-host", type: "ps-puppet-done", ok: true });
    }
    return;
  }

  const uLeft = hasOrig && hasWarp ? Math.min(oLeft, wLeft) : hasOrig ? oLeft : wLeft;
  const uTop = hasOrig && hasWarp ? Math.min(oTop, wTop) : hasOrig ? oTop : wTop;
  const uRight = hasOrig && hasWarp ? Math.max(oRight, wRight) : hasOrig ? oRight : wRight;
  const uBottom = hasOrig && hasWarp ? Math.max(oBottom, wBottom) : hasOrig ? oBottom : wBottom;
  const uw = Math.max(1, uRight - uLeft);
  const uh = Math.max(1, uBottom - uTop);

  isApplyingPuppet = true;
  setFeedback("Applying PS Puppet...");
  let ok = false;
  let reason = "";
  try {
    await executeAsModalWhenReady(
      async () => {
        const targetLayer = findLayerById(doc.layers, msg.layerId) || (doc.activeLayers && doc.activeLayers[0]);
        if (!targetLayer || !isBrushEditableLayer(targetLayer)) {
          reason = "Target PS layer locked or missing";
          return;
        }
        const wasGrouped = Boolean(targetLayer.grouped);
        const lockTransparent = await getLayerTransparencyLocked(doc.id, targetLayer);
        const curBytes = await readRgbaCropFromLayer(doc.id, targetLayer.id, {
          left: uLeft,
          top: uTop,
          right: uRight,
          bottom: uBottom,
        });

        // 1. Lift the original shape pixels cleanly
        if (hasOrig) {
          for (let py = oTop; py < oBottom; py++) {
            const oy = py - origOy;
            const dy = py - uTop;
            const mRow = oy * origW;
            const dRow = dy * uw;
            for (let px = oLeft; px < oRight; px++) {
              const ox = px - origOx;
              const cutA = origMaskBytes[mRow + ox];
              if (cutA === 0) continue;
              const di = (dRow + (px - uLeft)) * 4;
              const curA = curBytes[di + 3];
              if (curA === 0) continue;
              if (cutA >= 253) {
                curBytes[di] = 0;
                curBytes[di + 1] = 0;
                curBytes[di + 2] = 0;
                curBytes[di + 3] = 0;
              } else {
                const newA = Math.max(0, curA - cutA);
                if (newA === 0) {
                  curBytes[di] = 0;
                  curBytes[di + 1] = 0;
                  curBytes[di + 2] = 0;
                  curBytes[di + 3] = 0;
                } else {
                  curBytes[di + 3] = newA;
                }
              }
            }
          }
        }

        // 2. Composite the warped cutout via source-over
        if (hasWarp) {
          for (let py = wTop; py < wBottom; py++) {
            const wy = py - warpOy;
            const dy = py - uTop;
            const wRow = wy * warpW;
            const dRow = dy * uw;
            for (let px = wLeft; px < wRight; px++) {
              const wx = px - warpOx;
              const si = (wRow + wx) * 4;
              const saByte = warpedRgba[si + 3];
              if (saByte === 0) continue;
              const di = (dRow + (px - uLeft)) * 4;
              const daByte = curBytes[di + 3];
              if (lockTransparent && daByte === 0) continue;
              if (saByte === 255 || daByte === 0) {
                curBytes[di] = warpedRgba[si];
                curBytes[di + 1] = warpedRgba[si + 1];
                curBytes[di + 2] = warpedRgba[si + 2];
                curBytes[di + 3] = lockTransparent ? daByte : saByte;
              } else {
                const sa = saByte * (1 / 255);
                const da = daByte * (1 / 255);
                const dW = da * (1 - sa);
                const outA = sa + dW;
                const invOutA = outA > 0 ? 1 / outA : 0;
                curBytes[di] = (((warpedRgba[si] * sa + curBytes[di] * dW) * invOutA) + 0.5) | 0;
                curBytes[di + 1] = (((warpedRgba[si + 1] * sa + curBytes[di + 1] * dW) * invOutA) + 0.5) | 0;
                curBytes[di + 2] = (((warpedRgba[si + 2] * sa + curBytes[di + 2] * dW) * invOutA) + 0.5) | 0;
                curBytes[di + 3] = lockTransparent ? daByte : (((outA * 255) + 0.5) | 0);
              }
            }
          }
        }

        let unlockedTemp = false;
        if (lockTransparent) {
          unlockedTemp = await setLayerTransparencyLock(doc.id, targetLayer, false);
        }
        try {
          await putLayerImageData(
            doc.id,
            targetLayer,
            curBytes,
            uw,
            uh,
            { left: uLeft, top: uTop },
            false,
            "Puppet Warp Layer"
          );
        } finally {
          if (unlockedTemp) {
            await setLayerTransparencyLock(doc.id, targetLayer, true);
          }
          if (wasGrouped && !targetLayer.grouped) {
            try { targetLayer.grouped = true; } catch {}
          }
        }

        if (msg.hadSelection) {
          await deselectPhotoshopSelection(doc);
        }
        if (doc.activeHistoryState) {
          markHistoryProcessed(doc.id, doc.activeHistoryState.id);
        }
        ok = true;
      },
      { commandName: "Puppet Warp Layer" }
    );
  } catch (err) {
    reason = err && err.message ? err.message : String(err);
  } finally {
    isApplyingPuppet = false;
  }

  if (webview) {
    webview.postMessage({
      source: "gouache-ps-host",
      type: "ps-puppet-done",
      ok,
      reason: ok ? undefined : reason || "Failed to apply PS Puppet",
    });
  }
  setFeedback(ok ? "PS Puppet applied" : reason || "PS Puppet failed");
}

function parseWebviewMessage(event) {
  let raw = event && (event.data !== undefined ? event.data : event.message);
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!raw || typeof raw !== "object" || raw.source !== "gouache-studio") return null;
  return raw;
}

if (webview) {
  webview.addEventListener("message", (event) => {
    const msg = parseWebviewMessage(event);
    if (!msg) return;

    if (msg.type === "ready") {
      setFeedback("Connected");
      syncPsForegroundColorToWebview(true);
      broadcastPsBrushInfo();
      webview.postMessage({ source: "gouache-ps-host", type: "request-studio-state" });
      return;
    }

    if (msg.type === "request-ps-brush-info") {
      broadcastPsBrushInfo();
      return;
    }

    if (msg.type === "stroke-pen-path-ps") {
      strokePenPathInPhotoshop(msg);
      return;
    }

    if (msg.type === "pull-ps-work-path") {
      pullWorkPathFromPhotoshop();
      return;
    }

    if (msg.type === "capture-ps-puppet") {
      capturePhotoshopPuppetTarget();
      return;
    }

    if (msg.type === "studio-bin-start") {
      const now = Date.now();
      for (const [k, v] of studioInboundBins.entries()) {
        if (now - v.createdAt > 30000) studioInboundBins.delete(k);
      }
      const totalBytes = Math.min(96 * 1024 * 1024, Math.max(0, Number(msg.totalBytes) || 0));
      studioInboundBins.set(msg.transferId, {
        totalBytes,
        buffer: new Uint8Array(totalBytes),
        offset: 0,
        createdAt: now,
      });
      return;
    }

    if (msg.type === "studio-bin-chunk") {
      const tr = studioInboundBins.get(msg.transferId);
      if (!tr) return;
      const chunk = base64ToUint8Array(msg.dataBase64 || "");
      const len = Math.min(chunk.length, tr.buffer.length - tr.offset);
      if (len > 0) {
        tr.buffer.set(chunk.subarray(0, len), tr.offset);
        tr.offset += len;
      }
      return;
    }

    if (msg.type === "apply-ps-puppet") {
      applyPhotoshopPuppetWarp(msg);
      return;
    }

    if (msg.type === "sync-studio-state") {
      studioState = {
        smudgeActive: Boolean(msg.smudgeActive),
        washActive: Boolean(msg.washActive),
        eraserActive: Boolean(msg.eraserActive),
        dirtyMode: Boolean(msg.dirtyMode),
        padNeeded: Math.max(24, Math.min(340, Math.round(msg.padNeeded || 96))),
        brushEngine: msg.brushEngine || "Gouache Brush",
      };
      return;
    }

    if (msg.type === "sync-ps-tool") {
      selectPhotoshopTool(msg.psTool);
      schedulePsBrushInfoSync(120);
      return;
    }

    if (msg.type === "ps-selection-noop") {
      setFeedback(msg.reason || "Nothing to apply");
      finishSelectionCycle();
      return;
    }

    if (msg.type === "ps-brush-noop") {
      setFeedback(msg.reason || "Nothing to apply");
      finishBrushCycle();
      return;
    }

    if (msg.type === "fg-color-changed") {
      applyWebviewColorToPs(msg.r, msg.g, msg.b);
      return;
    }

    if (msg.type === "export-rgba-direct") {
      const mode = msg.mode || "flattened";
      const totalBytes = Math.max(0, Number(msg.totalBytes) || msg.width * msg.height * 4);
      const rawChunk = base64ToUint8Array(msg.dataBase64 || "");
      const rgbaBuf = msg.isRle ? decodeRgbaRle(rawChunk, totalBytes) : rawChunk;
      if (mode === "ps-brush-fill" || mode === "ps-brush-smudge" || mode === "ps-brush-erase") {
        putBrushRgbaInPhotoshop(rgbaBuf, msg.width, msg.height, msg.layerName, msg.ox || 0, msg.oy || 0, mode);
      } else {
        putRgbaInPhotoshop(rgbaBuf, msg.width, msg.height, msg.layerName, msg.ox || 0, msg.oy || 0, mode);
      }
      return;
    }

    if (msg.type === "export-rgba-start") {
      const now = Date.now();
      for (const [k, v] of pendingTransfers.entries()) {
        if (v && v.createdAt && now - v.createdAt > 30000) {
          pendingTransfers.delete(k);
        }
      }
      const encodedBytes = Math.min(96 * 1024 * 1024, Math.max(0, Number(msg.encodedBytes || msg.totalBytes) || 0));
      pendingTransfers.set(msg.transferId, {
        width: msg.width,
        height: msg.height,
        ox: msg.ox || 0,
        oy: msg.oy || 0,
        mode: msg.mode || "flattened",
        isRle: Boolean(msg.isRle),
        totalBytes: Math.max(0, Number(msg.totalBytes) || encodedBytes),
        layerName: msg.layerName,
        totalChunks: Math.max(1, Number(msg.totalChunks) || 1),
        buffer: new Uint8Array(encodedBytes),
        offset: 0,
        chunksReceived: 0,
        createdAt: now,
      });
      return;
    }

    if (msg.type === "export-rgba-chunk") {
      const tr = pendingTransfers.get(msg.transferId);
      if (!tr) return;
      const chunkBytes = base64ToUint8Array(msg.dataBase64 || "");
      const writeLen = Math.min(chunkBytes.length, tr.buffer.length - tr.offset);
      if (writeLen > 0) {
        tr.buffer.set(chunkBytes.subarray(0, writeLen), tr.offset);
        tr.offset += writeLen;
      }
      tr.chunksReceived += 1;
      return;
    }

    if (msg.type === "export-rgba-end") {
      const tr = pendingTransfers.get(msg.transferId);
      pendingTransfers.delete(msg.transferId);
      if (!tr) {
        finishSelectionCycle();
        finishBrushCycle();
        return;
      }
      const rgbaBuf = tr.isRle ? decodeRgbaRle(tr.buffer, tr.totalBytes) : tr.buffer;
      if (tr.mode === "ps-brush-fill" || tr.mode === "ps-brush-smudge" || tr.mode === "ps-brush-erase") {
        putBrushRgbaInPhotoshop(rgbaBuf, tr.width, tr.height, tr.layerName, tr.ox, tr.oy, tr.mode);
      } else {
        putRgbaInPhotoshop(rgbaBuf, tr.width, tr.height, tr.layerName, tr.ox, tr.oy, tr.mode);
      }
      return;
    }

    if (msg.type === "export-png") {
      placePngInPhotoshop(msg.dataUrl, msg.layerName);
    }
  });
}

function scheduleAutoBrushCheck(delayMs = 4) {
  if (!autoBrushEnabled) return;
  if (Date.now() < ignoreBrushHistoryUntil) return;
  if (isApplyingBrush || isFillingSelection) {
    queuedAutoBrush = true;
    return;
  }
  const doc = app.activeDocument;
  if (!findPendingBrushHistoryEntry(doc)) {
    return;
  }
  if (autoBrushTimer) clearTimeout(autoBrushTimer);
  autoBrushTimer = setTimeout(() => {
    autoBrushTimer = null;
    if (!autoBrushEnabled || isApplyingBrush || isFillingSelection || Date.now() < ignoreBrushHistoryUntil) return;
    if (core.isModal && core.isModal()) {
      scheduleAutoBrushCheck(14);
      return;
    }
    applyPhotoshopBrushStroke(false);
  }, delayMs);
}

function handlePhotoshopNotification(eventName, descriptor) {
  try {
    const targets = Array.isArray(descriptor && descriptor._target) ? descriptor._target : [];
    const props = targets.map((t) => (t && (t._property || t.property || t._ref)) || "");

    if (eventName === "select") {
      const nextTool = props.find((p) => ALLOWED_PS_TOOLS.has(p) || p.endsWith("Tool"));
      if (nextTool) {
        const prevTool = lastKnownPsTool || getCurrentPsToolId();
        lastKnownPsTool = nextTool;
        if (nextTool === "eyedropperTool" && autoLassoEnabled && SELECTION_PS_TOOLS.has(prevTool)) {
          pendingReturnToolAfterPick = prevTool;
          syncPickButtons();
          setFeedback("Click PS canvas to pick → Lasso");
        } else if (nextTool !== "eyedropperTool" && pendingReturnToolAfterPick) {
          pendingReturnToolAfterPick = "";
          syncPickButtons();
        }
      }
    }

    let sampledEyedropperDirty = false;
    if (eventName === "eyedropperTool" && studioState.dirtyMode) {
      const doc = app.activeDocument;
      if (doc && descriptor && typeof descriptor === "object") {
        const ptObj = descriptor.position || descriptor.at || descriptor;
        const ex = psUnitToPixels(
          ptObj.horizontal !== undefined ? ptObj.horizontal : ptObj.x,
          doc,
          "x"
        );
        const ey = psUnitToPixels(
          ptObj.vertical !== undefined ? ptObj.vertical : ptObj.y,
          doc,
          "y"
        );
        if (ex !== null && ey !== null) {
          sampledEyedropperDirty = true;
          const sx = Math.max(0, Math.min(doc.width - 1, Math.round(ex)));
          const sy = Math.max(0, Math.min(doc.height - 1, Math.round(ey)));
          sampleCompositePixelAtPoint(doc, sx, sy).catch((err) => {
            console.warn("Eyedropper dirty sample failed:", err);
          });
        }
      }
    }

    const isColorChange =
      eventName === "reset" ||
      eventName === "exchange" ||
      eventName === "eyedropperTool" ||
      props.includes("foregroundColor") ||
      props.includes("color");

    if (!sampledEyedropperDirty && (isColorChange || eventName === "toolModalStateChanged" || eventName === "select")) {
      syncPsForegroundColorToWebview(isColorChange);
    }

    const modalStateVal =
      eventName === "toolModalStateChanged" && descriptor && descriptor.state
        ? descriptor.state._value || descriptor.state
        : "";
    if (
      eventName === "select" ||
      eventName === "set" ||
      eventName === "brush" ||
      eventName === "paintbrushTool" ||
      (eventName === "toolModalStateChanged" && modalStateVal !== "enter")
    ) {
      schedulePsBrushInfoSync(90);
    }

    if (
      pendingReturnToolAfterPick &&
      (eventName === "eyedropperTool" ||
        (eventName === "set" && (props.includes("foregroundColor") || props.includes("color"))))
    ) {
      scheduleReturnToLassoAfterPick();
    }

    if (
      autoLassoEnabled &&
      !suppressSelectionAutoFill &&
      eventName === "subtractFrom" &&
      props.includes("selection")
    ) {
      const doc = app.activeDocument;
      let hasSel = false;
      try {
        hasSel = Boolean(doc && doc.selection && doc.selection.bounds);
      } catch {}
      if (doc && !hasSel) {
        const pt = extractSamplePointFromSelectionDescriptor(descriptor, doc);
        if (pt) {
          sampleCompositePixelAtPoint(doc, pt.x, pt.y).catch((err) => {
            console.warn("Alt-lasso color sample failed:", err);
          });
          return;
        }
      }
    }

    if (autoLassoEnabled && !suppressSelectionAutoFill && props.includes("selection")) {
      const toObj = descriptor && descriptor.to;
      const toVal = toObj && (toObj._value || toObj._enum);
      if (toVal === "none") return;

      if (isFillingSelection || isApplyingBrush) {
        queuedAutoLasso = true;
        return;
      }

      if (autoLassoTimer) clearTimeout(autoLassoTimer);
      autoLassoTimer = setTimeout(() => {
        autoLassoTimer = null;
        if (isFillingSelection || isApplyingBrush || !autoLassoEnabled) return;
        const doc = app.activeDocument;
        if (doc && doc.selection && doc.selection.bounds) {
          fillPhotoshopSelection();
        }
      }, 2);
    }

    if (
      autoBrushEnabled &&
      (eventName === "historyStateChanged" ||
        eventName === "toolModalStateChanged" ||
        eventName === "paint" ||
        eventName === "brush" ||
        eventName === "paintbrushTool" ||
        eventName === "eraserTool" ||
        eventName === "pencilTool" ||
        eventName === "airbrushTool" ||
        eventName === "mixerBrushTool")
    ) {
      scheduleAutoBrushCheck(4);
    }
  } catch (err) {
    console.warn("Notification listener error:", err);
  }
}

try {
  action.addNotificationListener(
    [
      { event: "set" },
      { event: "select" },
      { event: "addTo" },
      { event: "subtractFrom" },
      { event: "intersectWith" },
      { event: "reset" },
      { event: "exchange" },
      { event: "eyedropperTool" },
      { event: "historyStateChanged" },
      { event: "toolModalStateChanged" },
      { event: "paint" },
      { event: "brush" },
      { event: "paintbrushTool" },
      { event: "eraserTool" },
      { event: "pencilTool" },
      { event: "airbrushTool" },
      { event: "mixerBrushTool" },
    ],
    handlePhotoshopNotification
  );
} catch (err) {
  console.warn("Failed to register Photoshop notification listener:", err);
}

try {
  const { entrypoints } = require("uxp");
  if (entrypoints && typeof entrypoints.setup === "function") {
    entrypoints.setup({
      commands: {
        pickColorReturnLasso: {
          run() {
            triggerLassoEyedropperPick();
          },
        },
      },
    });
  }
} catch {}

function startAutoLassoColorPoll() {
  stopAutoLassoColorPoll();
  autoLassoColorPollTimer = setInterval(() => {
    if (!autoLassoEnabled) return;
    try {
      const curTool = getCurrentPsToolId();
      if (curTool && curTool !== "eyedropperTool") {
        lastKnownPsTool = curTool;
      }
      syncPsForegroundColorToWebview(false);
    } catch {}
  }, 180);
}

function stopAutoLassoColorPoll() {
  if (autoLassoColorPollTimer) {
    clearInterval(autoLassoColorPollTimer);
    autoLassoColorPollTimer = null;
  }
}

function startAutoBrushPoll() {
  stopAutoBrushPoll();
  autoBrushPollTimer = setInterval(() => {
    if (!autoBrushEnabled || isApplyingBrush || isFillingSelection || autoBrushTimer || Date.now() < ignoreBrushHistoryUntil) return;
    try {
      if (core.isModal && core.isModal()) return;
      const doc = app.activeDocument;
      if (findPendingBrushHistoryEntry(doc)) {
        scheduleAutoBrushCheck(4);
      }
    } catch {}
  }, 120);
}

function stopAutoBrushPoll() {
  if (autoBrushPollTimer) {
    clearInterval(autoBrushPollTimer);
    autoBrushPollTimer = null;
  }
}

function requestExportFromWebview(mode) {
  if (!webview) return;
  const doc = app.activeDocument;
  setFeedback(mode === "active-layer" ? "Exporting paint layer..." : "Exporting flattened...");
  webview.postMessage({
    source: "gouache-ps-host",
    type: "request-export",
    mode,
    maxWidth: doc ? doc.width : 0,
    maxHeight: doc ? doc.height : 0,
  });
}

function syncPickButtons() {
  const picking = Boolean(pendingReturnToolAfterPick);
  if (btnPickLasso) {
    btnPickLasso.textContent = picking ? "Picking..." : "Pick (I)";
    btnPickLasso.className = picking ? "ps-btn ps-btn-active" : "ps-btn";
  }
  if (btnMiniPick) {
    btnMiniPick.textContent = picking ? "Pick..." : "Pick";
    btnMiniPick.className = picking ? "ps-btn ps-btn-xs ps-btn-active" : "ps-btn ps-btn-xs";
  }
}

function syncMiniButtons() {
  if (btnMiniAutoLasso) {
    btnMiniAutoLasso.textContent = autoLassoEnabled ? "Auto Lasso: On" : "Auto Lasso";
    btnMiniAutoLasso.className = autoLassoEnabled
      ? "ps-btn ps-btn-xs ps-btn-active"
      : "ps-btn ps-btn-xs";
  }
  if (btnMiniAutoBrush) {
    btnMiniAutoBrush.textContent = autoBrushEnabled ? "Auto Brush: On" : "Auto Brush";
    btnMiniAutoBrush.className = autoBrushEnabled
      ? "ps-btn ps-btn-xs ps-btn-active"
      : "ps-btn ps-btn-xs";
  }
  syncPickButtons();
}

let psBarCollapsed = false;
let psMoreOpen = false;
try {
  psBarCollapsed = localStorage.getItem("gouache_ps_bar_collapsed") === "1";
  psMoreOpen = localStorage.getItem("gouache_ps_more_open") === "1";
} catch {}

function applyBarChromeState() {
  if (psBar) {
    psBar.classList.toggle("is-collapsed", psBarCollapsed);
  }
  if (psMiniBar) {
    psMiniBar.classList.toggle("is-visible", psBarCollapsed);
  }
  if (psMoreTray) {
    psMoreTray.classList.toggle("is-open", psMoreOpen);
  }
  if (btnToggleMore) {
    btnToggleMore.textContent = psMoreOpen ? "Sync ▴" : "Sync ▾";
    btnToggleMore.className = psMoreOpen ? "ps-btn ps-btn-active" : "ps-btn";
  }
}
applyBarChromeState();
syncMiniButtons();

if (btnToggleMore) {
  btnToggleMore.addEventListener("click", () => {
    psMoreOpen = !psMoreOpen;
    try {
      localStorage.setItem("gouache_ps_more_open", psMoreOpen ? "1" : "0");
    } catch {}
    applyBarChromeState();
  });
}

if (btnCollapseBar) {
  btnCollapseBar.addEventListener("click", () => {
    psBarCollapsed = true;
    try {
      localStorage.setItem("gouache_ps_bar_collapsed", "1");
    } catch {}
    applyBarChromeState();
  });
}

if (btnExpandBar) {
  btnExpandBar.addEventListener("click", () => {
    psBarCollapsed = false;
    try {
      localStorage.setItem("gouache_ps_bar_collapsed", "0");
    } catch {}
    applyBarChromeState();
  });
}

if (btnMiniFill && btnFillSelection) {
  btnMiniFill.addEventListener("click", () => btnFillSelection.click());
}
if (btnMiniAutoLasso && btnAutoLasso) {
  btnMiniAutoLasso.addEventListener("click", () => btnAutoLasso.click());
}
if (btnMiniPick && btnPickLasso) {
  btnMiniPick.addEventListener("click", () => btnPickLasso.click());
}
if (btnMiniBrush && btnApplyBrush) {
  btnMiniBrush.addEventListener("click", () => btnApplyBrush.click());
}
if (btnMiniAutoBrush && btnAutoBrush) {
  btnMiniAutoBrush.addEventListener("click", () => btnAutoBrush.click());
}

if (btnPickLasso) {
  btnPickLasso.addEventListener("click", () => {
    triggerLassoEyedropperPick();
  });
}

if (btnFillSelection) {
  btnFillSelection.addEventListener("click", () => {
    fillPhotoshopSelection();
  });
}

if (btnAutoLasso) {
  btnAutoLasso.addEventListener("click", async () => {
    autoLassoEnabled = !autoLassoEnabled;
    btnAutoLasso.textContent = autoLassoEnabled ? "Auto Lasso: On" : "Auto Lasso: Off";
    btnAutoLasso.className = autoLassoEnabled ? "ps-btn ps-btn-active" : "ps-btn";
    syncMiniButtons();
    if (autoLassoEnabled) {
      startAutoLassoColorPoll();
      const hiddenOk = await setPhotoshopSelectionEdgesVisible(false);
      setFeedback(
        hiddenOk
          ? "Auto-fill ready: draw PS Lasso (hold I to pick)"
          : "Auto-fill ready: PS Lasso (L) · hold I to pick"
      );
    } else {
      stopAutoLassoColorPoll();
      pendingReturnToolAfterPick = "";
      syncPickButtons();
      queuedAutoLasso = false;
      if (autoLassoTimer) {
        clearTimeout(autoLassoTimer);
        autoLassoTimer = null;
      }
      if (antsHiddenByPlugin) {
        await setPhotoshopSelectionEdgesVisible(true);
      }
      setFeedback("Auto Lasso paused");
    }
  });
}

if (btnApplyBrush) {
  btnApplyBrush.addEventListener("click", () => {
    applyPhotoshopBrushStroke(true);
  });
}

if (btnAutoBrush) {
  btnAutoBrush.addEventListener("click", () => {
    autoBrushEnabled = !autoBrushEnabled;
    btnAutoBrush.textContent = autoBrushEnabled ? "Auto Brush: On" : "Auto Brush: Off";
    btnAutoBrush.className = autoBrushEnabled ? "ps-btn ps-btn-active" : "ps-btn";
    syncMiniButtons();
    if (autoBrushEnabled) {
      const doc = app.activeDocument;
      if (doc && doc.activeHistoryState && Array.isArray(doc.historyStates)) {
        const states = doc.historyStates;
        const currIdx = states.findIndex((s) => s.id === doc.activeHistoryState.id);
        const endIdx = currIdx >= 0 ? currIdx : states.length - 1;
        for (let i = 0; i <= endIdx; i++) {
          if (states[i]) markHistoryProcessed(doc.id, states[i].id);
        }
      } else if (doc && doc.activeHistoryState) {
        markHistoryProcessed(doc.id, doc.activeHistoryState.id);
      }
      startAutoBrushPoll();
      setFeedback(`Auto Brush ready (${studioState.brushEngine || "Gouache"})`);
    } else {
      stopAutoBrushPoll();
      queuedAutoBrush = false;
      if (autoBrushTimer) {
        clearTimeout(autoBrushTimer);
        autoBrushTimer = null;
      }
      setFeedback("Auto Brush paused");
    }
  });
}

if (btnSendLayer) {
  btnSendLayer.addEventListener("click", () => {
    requestExportFromWebview("active-layer");
  });
}

if (btnSendFlat) {
  btnSendFlat.addEventListener("click", () => {
    requestExportFromWebview("flattened");
  });
}

if (btnPullLayer) {
  btnPullLayer.addEventListener("click", () => {
    pullActiveLayerFromPhotoshop();
  });
}

if (btnStrokePsPath) {
  btnStrokePsPath.addEventListener("click", () => {
    strokePenPathInPhotoshop({
      simulatePressure: true,
      isEraser: Boolean(studioState.eraserActive),
      captureToStudioEngine: false,
      keepWorkPath: true,
    });
  });
}

if (btnPullPsPath) {
  btnPullPsPath.addEventListener("click", () => {
    pullWorkPathFromPhotoshop();
  });
}

if (btnPuppetPs) {
  btnPuppetPs.addEventListener("click", () => {
    capturePhotoshopPuppetTarget();
  });
}

if (btnMatchSize) {
  btnMatchSize.addEventListener("click", () => {
    matchPhotoshopSize();
  });
}

if (btnReload) {
  btnReload.addEventListener("click", () => {
    if (!webview) return;
    webview.src = "plugin:web/index.html";
    setFeedback("Reloading...");
  });
}
