/**
 * [INPUT]: 依赖全景预览纯功能判定、页面/结果层接线源码与静态资源模块及共享HTTP安全策略
 * [OUTPUT]: 校验全景专属 360° 预览、本地 Pannellum、共用关闭键和底部工具条
 * [POS]: test 的全景预览专项测试，不加载真实图片或启动 WebGL
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { bindPanoramaViewer, isPanoramaPreviewFeature } from "../public/panorama-viewer.js";
import { SECURITY_HEADERS } from "../src/http-security.mjs";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("360°预览仅对全景图美化开放", () => {
  assert.equal(isPanoramaPreviewFeature("panoramaEnhancement"), true);
  for (const featureMode of [
    "effectEnhancement",
    "emptyRoom",
    "free",
    "imageUpscale",
    "refinedModel",
    "whiteModel",
  ]) {
    assert.equal(isPanoramaPreviewFeature(featureMode), false);
  }
});

test("360°预览按需从本地加载 Pannellum 并提供可关闭 dialog", async () => {
  const [html, staticSource, css, viewer, resultViewer] = await Promise.all([
    read("../public/index.html"),
    read("../src/serve-static.mjs"),
    read("../public/panorama-viewer.css"),
    read("../public/panorama-viewer.js"),
    read("../public/result-image-viewer.js"),
  ]);
  assert.doesNotMatch(html, /\/vendor\/pannellum\.(?:css|js)/);
  assert.match(viewer, /style\.href = "\/vendor\/pannellum\.css"/);
  assert.match(viewer, /script\.src = "\/vendor\/pannellum\.js"/);
  assert.match(html, /id="panoramaViewerDialog"/);
  assert.match(html, /id="panoramaViewerReset"/);
  assert.match(html, /id="panoramaViewerClose" class="result-image-viewer-close"[^>]*>\s*<svg[^>]*><use href="\/design-system\/icons\.svg#close"/);
  assert.match(resultViewer, /close\.append\(createIcon\(document, "close"\)\)/);
  assert.match(html, /panorama-viewer\.css\?v=4/);
  assert.match(staticSource, /"\/vendor\/pannellum\.js"/);
  assert.match(staticSource, /"\/vendor\/pannellum\.css"/);
  assert.match(SECURITY_HEADERS["Content-Security-Policy"], /img-src 'self' data: blob: https:/);
  assert.match(SECURITY_HEADERS["Content-Security-Policy"], /connect-src 'self' blob:/);
  assert.match(css, /var\(--panel, #fcfcfd\)/);
  assert.match(css, /grid-template-rows: auto minmax\(0, 1fr\)/);
  assert.match(css, /var\(--functional-action-bg, #f37021\)/);
  assert.match(html, /id="panoramaViewerDock"[^>]*canvas-toolbar-dock/);
  assert.match(viewer, /showControls: false/);
  assert.match(viewer, /container\.append\(dock\)/);
  assert.match(css, /\.panorama-viewer-dock \.canvas-toolbar/);
});

test("结果层按 featureMode 决定是否渲染 360°入口", async () => {
  const [results, controller] = await Promise.all([
    read("../public/generation-results.js"),
    read("../public/generation-task-controller.js"),
  ]);
  assert.match(results, /isPanoramaPreviewFeature\(featureMode\)/);
  assert.match(results, /panorama\.open/);
  assert.match(controller, /comparisonImage: comparisonImages\.get\(currentTask\.jobId\) \|\| null/);
  assert.match(controller, /featureMode,/);
});

test("全景缩放、全屏和复位保留，减少动态时立即复位，遮罩关闭后归焦", async () => {
  class Node extends EventTarget {
    children = [];
    attributes = new Map();
    hidden = false;
    open = false;
    parentNode = null;
    append(child) {
      if (child.parentNode) child.parentNode.children = child.parentNode.children.filter(node => node !== child);
      child.parentNode = this;
      this.children.push(child);
    }
    replaceChildren() {
      for (const child of this.children) child.parentNode = null;
      this.children = [];
    }
    setAttribute(name, value) { this.attributes.set(name, value); }
    showModal() { this.open = true; }
    close() { this.open = false; this.dispatchEvent(new Event("close")); }
    click() { this.dispatchEvent(new Event("click")); }
  }
  const elements = new Map(["Dialog", "Canvas", "Close", "Reset", "Title", "Dock", "Fullscreen", "ZoomIn", "ZoomOut"]
    .map(name => [name, new Node()]));
  let reduceMotion = false, restoredFocus = false;
  const opener = { isConnected: true, focus() { restoredFocus = true; } };
  const document = Object.assign(new EventTarget(), { fullscreenEnabled: true, activeElement: opener,
    defaultView: { matchMedia: () => ({ matches: reduceMotion }) } });
  const dialog = elements.get("Dialog");
  dialog.ownerDocument = document;
  dialog.contains = node => node === dialog;
  dialog.getBoundingClientRect = () => ({ left: 10, right: 100, top: 10, bottom: 100 });
  const press = (type, clientX = 1) => dialog.dispatchEvent(Object.assign(new Event(type), { button: 0, clientX, clientY: 50 }));
  const canvas = elements.get("Canvas");
  canvas.ownerDocument = document;
  const dock = elements.get("Dock");
  const shell = new Node();
  shell.append(dock);
  const fullscreenLabel = { textContent: "全屏" };
  const fullscreenSymbol = new Node();
  elements.get("Fullscreen").querySelector = selector => selector === "use" ? fullscreenSymbol : fullscreenLabel;
  let hfov = 100;
  let reset;
  let destroyed = false;
  const controller = bindPanoramaViewer({
    root: { querySelector: selector => elements.get(selector.replace("#panoramaViewer", "")) },
    prepareImage: async () => ({ objectUrl: "blob:panorama-fixture" }),
    showToast: assert.fail,
    viewerFactory(node, options) {
      assert.equal(node, canvas);
      assert.equal(options.showControls, false);
      return {
        destroy() { destroyed = true; },
        getHfov: () => hfov,
        setHfov(value) { hfov = value; },
        lookAt(...view) { reset = view; },
        toggleFullscreen() { document.fullscreenElement = canvas; document.dispatchEvent(new Event("fullscreenchange")); },
      };
    },
  });
  await controller.open({ modelLabel: "模拟模型" });
  document.activeElement = dialog;
  assert.equal(dock.parentNode, canvas);
  assert.equal(dock.hidden, false);
  elements.get("ZoomIn").click();
  assert.equal(hfov, 95);
  elements.get("ZoomOut").click();
  assert.equal(hfov, 100);
  elements.get("Reset").click();
  assert.deepEqual(reset, [0, 0, 100, 500]);
  reduceMotion = true;
  elements.get("Reset").click();
  assert.deepEqual(reset, [0, 0, 100, 0]);
  elements.get("Fullscreen").click();
  assert.equal(fullscreenLabel.textContent, "退出全屏");
  assert.match(fullscreenSymbol.attributes.get("href"), /icons\.svg#minimize$/);
  press("pointerdown");
  press("click");
  assert.equal(dialog.open, true);
  document.fullscreenElement = null;
  document.dispatchEvent(new Event("fullscreenchange"));
  assert.match(fullscreenSymbol.attributes.get("href"), /icons\.svg#maximize$/);
  press("pointerdown", 20);
  press("click");
  assert.equal(dialog.open, true);
  press("pointerdown");
  press("click");
  assert.equal(destroyed, true);
  assert.equal(dock.parentNode, shell);
  assert.equal(dock.hidden, true);
  assert.equal(restoredFocus, true);
});
