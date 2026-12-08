/**
 * [INPUT]: 依赖本地 Pannellum、全景结果 Blob URL、共用图标、浮层退出和 Toast
 * [OUTPUT]: 提供全景功能判定、360° 预览、遮罩退出归焦及全屏内的视角控制
 * [POS]: public 的全景结果专属交互层，仅由 panoramaEnhancement 成功结果按需唤起
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindOverlayDismiss, restoreOverlayFocus } from "./design-system/overlay.js";
import { iconHref } from "./design-system/icons.js";

const INITIAL_VIEW = Object.freeze({ hfov: 100, pitch: 0, yaw: 0 });
const ZOOM_STEP = 5;
let pannellumAssets;

function loadPannellum() {
  if (pannellumAssets) return pannellumAssets;
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "/vendor/pannellum.css";
  const script = document.createElement("script");
  script.src = "/vendor/pannellum.js";
  pannellumAssets = Promise.all([style, script].map((asset) => new Promise((resolve, reject) => {
    asset.addEventListener("load", resolve, { once: true });
    asset.addEventListener("error", () => reject(new Error("360°预览组件加载失败，请重试")), { once: true });
    document.head.append(asset);
  }))).then(() => {
    if (typeof window.pannellum?.viewer !== "function") throw new Error("360°预览组件未就绪");
    return window.pannellum.viewer.bind(window.pannellum);
  }).catch((error) => {
    style.remove();
    script.remove();
    pannellumAssets = null;
    throw error;
  });
  return pannellumAssets;
}

export function isPanoramaPreviewFeature(featureMode) {
  return featureMode === "panoramaEnhancement";
}

export function bindPanoramaViewer({
  prepareImage,
  root = document,
  showToast,
  viewerFactory,
} = {}) {
  const dialog = root.querySelector("#panoramaViewerDialog");
  const container = root.querySelector("#panoramaViewerCanvas");
  const closeButton = root.querySelector("#panoramaViewerClose");
  const resetButton = root.querySelector("#panoramaViewerReset");
  const title = root.querySelector("#panoramaViewerTitle");
  const dock = root.querySelector("#panoramaViewerDock");
  const dockHome = dock.parentNode;
  const fullscreen = root.querySelector("#panoramaViewerFullscreen");
  const doc = container.ownerDocument;
  fullscreen.hidden = !doc.fullscreenEnabled;
  let openId = 0;
  let viewer = null;
  let objectUrl = null;
  let returnFocus = null;

  function destroyViewer() {
    openId += 1;
    dock.hidden = true;
    dockHome.append(dock);
    viewer?.destroy();
    viewer = null;
    container.replaceChildren();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }

  function close() {
    if (dialog.open) dialog.close();
    else destroyViewer();
  }

  function reset() {
    viewer?.lookAt(
      INITIAL_VIEW.pitch,
      INITIAL_VIEW.yaw,
      INITIAL_VIEW.hfov,
      doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 500,
    );
  }

  async function open({ imageUrl, modelLabel, outputFormat }) {
    destroyViewer();
    const currentOpenId = ++openId;
    title.textContent = `${modelLabel} · 360°预览`;
    if (!dialog.open) {
      returnFocus = doc.activeElement;
      dialog.showModal();
    }
    try {
      const createViewer = viewerFactory || await loadPannellum();
      if (currentOpenId !== openId || !dialog.open) return;
      const prepared = await prepareImage({ imageUrl, modelLabel, outputFormat });
      if (currentOpenId !== openId || !dialog.open) {
        URL.revokeObjectURL(prepared.objectUrl);
        return;
      }
      objectUrl = prepared.objectUrl;
      viewer = createViewer(container, {
        autoLoad: true,
        backgroundColor: [8, 8, 10],
        draggable: true,
        hfov: INITIAL_VIEW.hfov,
        keyboardZoom: true,
        maxHfov: 120,
        minHfov: 35,
        mouseZoom: true,
        panorama: objectUrl,
        pitch: INITIAL_VIEW.pitch,
        showControls: false,
        type: "equirectangular",
        yaw: INITIAL_VIEW.yaw,
      });
      container.append(dock);
      dock.hidden = false;
    } catch (error) {
      if (currentOpenId !== openId || !dialog.open) return;
      close();
      showToast(`360°预览失败：${error.message}`);
    }
  }

  closeButton.addEventListener("click", close);
  resetButton.addEventListener("click", reset);
  for (const [id, delta] of [["panoramaViewerZoomIn", -ZOOM_STEP], ["panoramaViewerZoomOut", ZOOM_STEP]]) {
    root.querySelector(`#${id}`).addEventListener("click", () => {
      if (viewer) viewer.setHfov(viewer.getHfov() + delta);
    });
  }
  fullscreen.addEventListener("click", () => viewer?.toggleFullscreen());
  doc.addEventListener("fullscreenchange", () => {
    const active = doc.fullscreenElement === container;
    fullscreen.setAttribute("aria-pressed", String(active));
    const label = active ? "退出全屏" : "全屏";
    fullscreen.setAttribute("aria-label", label);
    fullscreen.querySelector(".canvas-toolbar-label").textContent = label;
    fullscreen.querySelector("use").setAttribute("href", iconHref(active ? "minimize" : "maximize"));
  });
  bindOverlayDismiss(dialog, { canDismiss: reason => reason !== "backdrop" || doc.fullscreenElement !== container });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    destroyViewer();
    restoreOverlayFocus([returnFocus], { overlay: dialog, previous: returnFocus });
    returnFocus = null;
  });

  return { close, open, reset };
}
