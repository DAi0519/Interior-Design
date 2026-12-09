/**
 * [INPUT]: 依赖二次编辑控制器、Popover 和 Canvas 接口、附件 DOM 及固定图像数据，支持外置批次方式
 * [OUTPUT]: 提供 fixture、image、reference、mask，复用编辑方式按钮、DOM/Canvas/上传替身和原图切换与绘制助手
 * [POS]: test 的二次编辑UI共享夹具，被原功能与局部消除合同测试消费，不访问网络或GPU
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindImageMaskFill } from "../public/image-mask-fill.js";

export const image = { id: "source-1", dataUrl: "data:image/png;base64,c291cmNl", name: "source.png", type: "image/png", size: 6, width: 2048, height: 1024 };
export const reference = { ...image, id: "ref-1", dataUrl: "data:image/png;base64,cmVm", name: "ref.png" };
export const mask = { dataUrl: "data:image/png;base64,bWFzaw==", name: "mask.png", type: "image/png", size: 4 };


export function fixture({ prefillInstruction = true, externalMode = false } = {}) {
  const nodes = new Map(), draws = [], exports = [];
  const eventTarget = { addEventListener() {}, removeEventListener() {} };
  const document = { ...eventTarget, createElement: () => make(), createElementNS: () => make(),
    defaultView: { ...eventTarget, innerWidth: 640, innerHeight: 480,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} } } };
  const make = () => {
    const listeners = new Map(), classes = new Set(), attributes = new Map(), styles = new Map();
    const emit = event => {
      let result;
      for (const listen of listeners.get(event.type) || []) result = listen(event);
      return result;
    };
    return { ownerDocument: document, value: "", hidden: false, disabled: false, title: "", dataset: {}, textContent: "", attributes,
      style: { setProperty: (name, value) => styles.set(name, value), getPropertyValue: name => styles.get(name) },
      classList: { add: name => classes.add(name), remove: name => classes.delete(name),
        toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); }, contains: name => classes.has(name) },
      getAttribute: name => attributes.get(name) ?? null,
      setAttribute: (name, value) => attributes.set(name, value), removeAttribute: name => attributes.delete(name),
      addEventListener(name, callback) { listeners.set(name, [...(listeners.get(name) || []), callback]); },
      dispatchEvent(event) { emit(event); return true; },
      fire(name, event = {}) { return emit({ type: name, preventDefault() {}, ...event }); },
      querySelector: selector => node(selector), querySelectorAll: selector => selector === "[data-mask-tool]" ? tools : [],
      append() {}, replaceChildren() {}, contains() { return false; }, focus() { document.activeElement = this; },
    };
  };
  const node = selector => { if (!nodes.has(selector)) nodes.set(selector, make()); return nodes.get(selector); };
  const modes = ["prompt", "reference", "remove", "annotations"].map(mode => {
    const element = make(); element.dataset.maskMode = mode; return element;
  });
  const purposes = ["object", "material"].map(key => { const element = make(); element.dataset.maskReferencePurpose = key; return element; });
  const tools = ["brush", "erase", "box", "lasso"].map(tool => {
    const element = node(`[data-mask-tool="${tool}"]`);
    element.dataset.maskTool = tool;
    return element;
  });
  const canvas = node("[data-mask-canvas]");
  let painted = false;
  const context = { globalCompositeOperation: "source-over", clearRect() { painted = false; },
    beginPath() {}, moveTo(x, y) { draws.push(["move", x, y]); }, lineTo(x, y) { draws.push(["line", x, y]); },
    arc(x, y, radius) { draws.push(["arc", x, y, radius]); },
    closePath() { draws.push(["close"]); },
    strokeRect(...args) { draws.push(["box", ...args, this.strokeStyle]); },
    fill() { painted = this.globalCompositeOperation !== "destination-out"; },
    stroke() { painted = this.globalCompositeOperation !== "destination-out"; draws.push(["stroke", this.strokeStyle]); },
    getImageData() { return { data: new Uint8ClampedArray([255, 255, 255, painted ? 255 : 0]) }; },
  };
  canvas.getContext = () => context;
  canvas.getBoundingClientRect = () => ({ left: 100, top: 40, width: 512, height: 256 });
  let capture = null;
  canvas.setPointerCapture = id => { capture = id; };
  canvas.hasPointerCapture = id => capture === id;
  canvas.releasePointerCapture = () => { capture = null; };
  canvas.ownerDocument = { createElement() {
    const result = { getContext: () => ({ set fillStyle(value) { exports.push(["fill", value]); },
      fillRect(...args) { exports.push(["background", ...args]); }, drawImage(input) { exports.push(["mask", input.width, input.height]); } }),
    toDataURL: () => mask.dataUrl };
    exports.push(result); return result;
  } };
  const brush = node("[data-mask-brush]");
  brush.value = "32";
  const brushTrigger = node('[data-mask-tool="brush"]');
  brushTrigger.getBoundingClientRect = () => ({ left: 100, width: 40, top: 380, bottom: 420 });
  const brushPanel = node("[data-mask-brush-panel]");
  brushPanel.getBoundingClientRect = () => ({ height: 60 });
  brushPanel.querySelectorAll = () => [brush];
  brush.getClientRects = () => [brushPanel.getBoundingClientRect()];
  brush.matches = () => false;
  let brushOpen = false;
  brushPanel.matches = selector => selector === ":popover-open" && brushOpen;
  brushPanel.showPopover = () => { brushOpen = true; brushPanel.fire("toggle", { newState: "open" }); };
  brushPanel.hidePopover = () => { brushOpen = false; brushPanel.fire("toggle", { newState: "closed" }); };
  node("[data-mask-expand]").value = "10";
  node("[data-mask-inference]").value = "2k";
  const root = { innerHTML: "", querySelector: node, querySelectorAll: selector => selector === "[data-mask-reference-purpose]" ? purposes : modes };
  let source = image;
  const emptySize = make(), exactSize = make();
  const controller = bindImageMaskFill({ root, getSourceImage: () => source, onChange() {},
    emptyModel: make(), emptySize, exactSize, contentOnly: externalMode, externalMode });
  if (prefillInstruction) node("[data-mask-prompt]").value = "Remove the selected object.";
  controller.configure({ available: true, modes: [{ key: "prompt", available: true }, { key: "reference", available: true }] });
  controller.activate();
  return { root, controller, node, modes, purposes, tools, canvas, draws, exports, emptySize, exactSize,
    source(next) { source = next; controller.renderSummary(); },
    paint(type = "touch") { canvas.fire("pointerdown", { pointerId: 3, pointerType: type, button: 0, clientX: 356, clientY: 168 });
      canvas.fire("pointermove", { pointerId: 3, clientX: 612, clientY: 296 });
      canvas.fire("pointerup", { pointerId: 3 }); },
  };
}

