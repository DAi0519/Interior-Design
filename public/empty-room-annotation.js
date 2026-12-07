/**
 * [INPUT]: 依赖原图浏览器 URL、归一化标注草稿、共享标注颜色和绘制模块、工作区容器、Canvas2D 和首页 Dialog。
 * [OUTPUT]: 提供连续绘制、画笔指针采样、选色、区域说明、选中高亮、整体拖动、角上删除和撤销。
 * [POS]: public 的空房设计预处理画板，只绘制透明标注层，不读写上传原图的字节。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import {
  annotationActionAnchor, annotationCoordinate as coordinate, drawKeyboardCursor, drawMark, emptyRoomAnnotationColor, EMPTY_ROOM_ANNOTATION_LIMITS,
  EMPTY_ROOM_BRUSH_COLORS, EMPTY_ROOM_BRUSH_WIDTH, hitMark, moveAnnotation, polygonHasArea, sampleBrushPoints, samplePoints,
} from "./empty-room-annotation-drawing.js?v=9";
import { bindEmptyRoomTextAnnotations } from "./empty-room-annotation-text.js?v=7";
import { bindEmptyRoomAnnotationPalette, emptyRoomAnnotationPaletteMarkup } from "./empty-room-annotation-brush.js?v=4";

export {
  emptyRoomAnnotationColor, EMPTY_ROOM_ANNOTATION_COLOR, EMPTY_ROOM_ANNOTATION_LIMITS, EMPTY_ROOM_ANNOTATION_STYLE,
} from "./empty-room-annotation-drawing.js?v=9";

const { maxAnnotations, maxPoints, maxStrokesPerColor, maxBrushPoints } = EMPTY_ROOM_ANNOTATION_LIMITS;
const TOOL_LABELS = Object.freeze({ select: "选择", polygon: "多边形", rectangle: "矩形", freehand: "涂色", line: "画线", text: "添加文字" });
const COLOR_TOOLS = ["freehand", "line"];
const paletteColor = id => EMPTY_ROOM_BRUSH_COLORS.find(color => color.id === id) ?? EMPTY_ROOM_BRUSH_COLORS[0];
const CONTROL_ICONS = Object.freeze({
  select: '<path d="m4 3 11 8-5 .8-2.5 4.5z"/>',
  polygon: '<path d="m5 14 1.5-8 8-2.5 2 9-5.5 3.5z"/><path d="M5 14h.01M6.5 6h.01M14.5 3.5h.01M16.5 12.5h.01M11 16h.01" stroke-width="2.8"/>',
  rectangle: '<rect x="4" y="4.5" width="12" height="11" rx="1.2"/>',
  freehand: '<path d="m8.5 11 5.8-6.5a1.6 1.6 0 0 1 2.2 2.2L10 12.5M8.5 11l1.5 1.5c.4 1.6-.2 2.9-1.4 3.5-1.3.6-2.8 0-4.4.5.8-.8.6-2.1 1-3.2.5-1.6 1.8-2.3 3.3-2.3Z"/>',
  line: '<path d="m5.5 14.5 9-9"/><circle cx="4.5" cy="15.5" r="1.4"/><circle cx="15.5" cy="4.5" r="1.4"/>',
  undo: '<path d="m7 5-3.5 3.5L7 12m-3.5-3.5h8a3.5 3.5 0 0 1 0 7H10"/>',
  remove: '<path d="M5 5l10 10m0-10L5 15"/>',
  text: '<path d="M4.5 4.5h11M10 4.5v11m-2.5 0h5"/>',
});
const MAX_DRAFT_POINTS = 1024;
const MAX_UNDO_STEPS = 50;
const DEFAULT_TOOL = "polygon";
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
let nextBoardId = 0;

function controlIcon(key) {
  return `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${CONTROL_ICONS[key]}</svg>`;
}

function renderTools(tools, id) {
  return tools.map(tool => {
    const label = TOOL_LABELS[tool];
    const color = COLOR_TOOLS.includes(tool);
    const disclosure = color ? ` aria-expanded="false" aria-controls="${id}ColorPalette" aria-describedby="${id}-${tool}-color"` : "";
    const indicator = color ? '<span class="empty-room-annotation-brush-color" aria-hidden="true"></span>' : "";
    return `<button type="button" class="canvas-toolbar-button canvas-toolbar-icon" data-annotation-tool="${tool}" aria-pressed="false" aria-label="${label}"${disclosure}>${controlIcon(tool)}${indicator}<span class="canvas-toolbar-label" aria-hidden="true">${label}</span></button>`;
  }).join("");
}

function createEditor(host, live) {
  const inline = Boolean(host);
  const id = `emptyRoomAnnotation${++nextBoardId}`;
  const actions = live ? "" : `<div class="empty-room-annotation-actions">
    <button type="button" data-annotation-cancel>取消</button>
    <button type="button" class="empty-room-annotation-apply" data-annotation-apply>应用标注</button>
  </div>`;
  const editor = document.createElement(inline ? "section" : "dialog");
  editor.className = `empty-room-annotation-editor empty-room-annotation-${inline ? "inline" : "dialog"}`;
  if (inline) {
    editor.hidden = true;
    editor.tabIndex = -1;
    editor.setAttribute("aria-label", "空房标注");
    host.classList.add("empty-room-annotation-host");
  } else editor.setAttribute("aria-labelledby", `${id}Title`);
  editor.innerHTML = `
    ${inline ? "" : `<header class="empty-room-annotation-header">
      <h2 id="${id}Title">空房标注</h2>
      <div class="empty-room-annotation-header-actions">
        ${actions}
        <button type="button" data-annotation-close aria-label="关闭画板" title="关闭画板">
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 5l10 10m0-10L5 15"/></svg>
        </button>
      </div>
    </header>`}
    <div class="empty-room-annotation-body">
      <div class="empty-room-annotation-stage">
        <span data-annotation-loading role="status">正在读取原图…</span>
        <div class="empty-room-annotation-frame" hidden>
          <img alt="空房原图" draggable="false">
          <canvas tabindex="0" aria-label="空房标注画布" aria-describedby="${id}Hint ${id}KeyboardHint"></canvas>
          <button class="canvas-toolbar-button empty-room-annotation-delete" type="button" data-annotation-remove aria-label="删除选中标注" aria-keyshortcuts="Delete Backspace" hidden>${controlIcon("remove")}</button>
        </div>
      </div>
    </div>
    ${inline ? actions : ""}
    <footer class="empty-room-annotation-footer canvas-toolbar-dock">
      <p id="${id}Hint" data-annotation-hint aria-live="polite"></p>
      <button type="button" data-annotation-finish hidden>完成多边形</button>
      <p class="empty-room-annotation-sr-only" id="${id}KeyboardHint">方向键移动光标，Shift 加速。空格可选择标注、放置文字、拖绘或添加顶点。用 Tab 找到区域说明。Delete 删除选中标注，Enter 完成多边形，Escape 取消。</p>
      ${COLOR_TOOLS.map(tool => `<p class="empty-room-annotation-sr-only" id="${id}-${tool}-color" data-annotation-color-current="${tool}"></p>`).join("")}
      <div class="canvas-toolbar empty-room-annotation-toolbar">
        <div class="canvas-toolbar-group" role="group" aria-label="绘制工具">
          ${renderTools(["select", "polygon", "rectangle", "freehand"], id)}
        </div>
        <div class="empty-room-annotation-placement-tools" role="group" aria-label="线条和文字">
          ${renderTools(["line", "text"], id)}
        </div>
        <div class="canvas-toolbar-group" role="group" aria-label="管理标注">
          <button type="button" class="canvas-toolbar-button canvas-toolbar-icon" data-annotation-undo aria-label="撤销" aria-keyshortcuts="Control+Z Meta+Z">${controlIcon("undo")}<span class="canvas-toolbar-label" aria-hidden="true">撤销</span></button>
        </div>
      </div>
      ${emptyRoomAnnotationPaletteMarkup(id)}
    </footer>`;
  (host || document.body).append(editor);
  return editor;
}

export function createEmptyRoomAnnotationBoard({ host, onChange } = {}) {
  const live = Boolean(host && onChange);
  const editor = createEditor(host, live);
  const frame = editor.querySelector(".empty-room-annotation-frame");
  const image = frame.querySelector("img");
  const canvas = frame.querySelector("canvas");
  const context = canvas.getContext("2d");
  const loading = editor.querySelector("[data-annotation-loading]");
  const hint = editor.querySelector("[data-annotation-hint]");
  const undo = editor.querySelector("[data-annotation-undo]");
  const remove = editor.querySelector("[data-annotation-remove]");
  const finishPolygon = editor.querySelector("[data-annotation-finish]");
  const apply = editor.querySelector("[data-annotation-apply]");
  const toolButtons = [...editor.querySelectorAll("[data-annotation-tool]")];
  const colorControls = Object.fromEntries(COLOR_TOOLS.map(tool => [tool, {
    button: editor.querySelector(`[data-annotation-tool="${tool}"]`),
    description: editor.querySelector(`[data-annotation-color-current="${tool}"]`),
    value: EMPTY_ROOM_BRUSH_COLORS[0].id,
  }]));
  const footer = editor.querySelector(".empty-room-annotation-footer");
  const toolbar = footer.querySelector(".empty-room-annotation-toolbar");
  const palette = editor.querySelector("[data-annotation-palette]");
  let annotations = [];
  let history = [];
  let tool = DEFAULT_TOOL;
  let paletteTool = null;
  let draft = null;
  let polygonHover = null;
  let pointer = null;
  let skipNoteClick = false;
  let selected = -1;
  let keyboardCursor = null;
  let session = null;
  let ready = false;

  const paletteSettings = bindEmptyRoomAnnotationPalette({
    palette, triggers: COLOR_TOOLS.map(key => colorControls[key].button), onColor: changeColor,
    onLeave: target => { if (target !== colorControls[paletteTool]?.button) setPaletteTool(null); },
  });
  const text = bindEmptyRoomTextAnnotations({
    frame, canvas, canPlace: () => annotations.length < maxAnnotations, onSave: saveNote, onDelete: removeMark,
  });
  const snapshot = () => annotations.map(mark => ({ ...mark, ...(mark.name == null ? {} : { name: mark.name.trim() }), label: mark.label.trim() }));
  function notifyChange() {
    if (live) onChange(snapshot());
  }

  function remember() {
    history.push({ annotations, selected });
    if (history.length > MAX_UNDO_STEPS) history.shift();
  }

  // --- 共用色板定位在当前工具上方 ---
  function positionPalette() {
    if (!paletteTool) return;
    const anchor = colorControls[paletteTool].button.getBoundingClientRect();
    const bounds = footer.getBoundingClientRect();
    const { width, height } = palette.getBoundingClientRect();
    const gutter = Number.parseFloat(getComputedStyle(footer).paddingLeft) || 0;
    const anchorLeft = anchor.left + (anchor.width - width) / 2;
    const left = clamp(anchorLeft - bounds.left, gutter, Math.max(gutter, bounds.width - gutter - width));
    const top = toolbar.getBoundingClientRect().top;
    footer.style.setProperty("--annotation-palette-offset", `${left}px`);
    footer.style.setProperty("--annotation-palette-bottom", `calc(${bounds.bottom - top}px + var(--canvas-toolbar-above))`);
    footer.style.setProperty("--annotation-palette-height", `${height}px`);
  }

  function setPaletteTool(next, restoreFocus = false) {
    if (paletteTool === next) return;
    const previous = colorControls[paletteTool]?.button;
    paletteTool = next;
    previous?.setAttribute("aria-expanded", "false");
    palette.hidden = !next;
    if (next) {
      const { button, value } = colorControls[next];
      button.setAttribute("aria-expanded", "true");
      paletteSettings.show(next, paletteColor(value));
      positionPalette();
      paletteSettings.focusColor(value);
    } else if (restoreFocus) previous?.focus({ preventScroll: true });
  }

  function dismissOutsidePalette(event) {
    if (paletteTool && !palette.contains(event.target) && !colorControls[paletteTool].button.contains(event.target)) {
      setPaletteTool(null);
    }
  }

  function positionDelete(mark, { left, top, width, height }) {
    const note = mark.kind === "text" ? text.noteBounds(selected) : null;
    const anchor = annotationActionAnchor(mark);
    const x = note?.width ? note.right - left : anchor.x * width;
    const y = note?.height ? note.top - top : anchor.y * height;
    const gap = 4;
    remove.style.left = `${clamp(x + gap, 2, Math.max(2, width - remove.offsetWidth - 2))}px`;
    remove.style.top = `${clamp(y - gap - remove.offsetHeight, 2, Math.max(2, height - remove.offsetHeight - 2))}px`;
  }

  function repaint() {
    if (!ready) return;
    const bounds = canvas.getBoundingClientRect();
    const { width, height } = bounds;
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    context.clearRect(0, 0, width, height);
    const activeIndex = tool === "select" ? selected : -1;
    annotations.forEach((mark, index) => {
      if (index === activeIndex) return;
      const view = pointer?.index === index && pointer.preview ? pointer.preview : mark;
      drawMark(context, view, width, height, { color: emptyRoomAnnotationColor(index, mark.lineColor ?? mark.color) });
    });
    if (pointer?.preview) text.preview(pointer.index, pointer.preview);
    const activeMark = (pointer?.index === activeIndex ? pointer.preview : null) ?? annotations[activeIndex];
    if (activeMark) {
      drawMark(context, activeMark, width, height, { selected: true, color: emptyRoomAnnotationColor(activeIndex, activeMark.lineColor ?? activeMark.color) });
      positionDelete(activeMark, bounds);
    }
    if (draft) {
      const preview = draft.kind === "freehand"
        ? { ...draft, points: sampleBrushPoints(draft.points, maxBrushPoints, width, height) }
        : draft;
      drawMark(context, preview, width, height, {
        draft: true, hover: polygonHover, color: emptyRoomAnnotationColor(annotations.length, draft.lineColor ?? draft.color),
      });
    }
    if (keyboardCursor && document.activeElement === canvas) drawKeyboardCursor(context, keyboardCursor, width, height);
  }

  function updateControls() {
    undo.disabled = !ready || !(history.length || draft?.kind === "polygon");
    remove.hidden = !ready || tool !== "select" || !annotations[selected];
    finishPolygon.hidden = draft?.kind !== "polygon";
    finishPolygon.disabled = !draft || !polygonHasArea(draft.points);
    canvas.classList.toggle("annotation-select-mode", tool === "select");
    canvas.toggleAttribute("data-annotation-text-placement", tool === "text");
    text.update(annotations, { visible: ready, interactive: tool === "select" || tool === "text", selected: tool === "select" ? selected : -1 });
    if (apply) apply.disabled = !ready || draft?.kind === "polygon";
    toolButtons.forEach(button => {
      button.disabled = !ready;
      button.setAttribute("aria-pressed", String(button.dataset.annotationTool === tool));
    });
    if (!ready || paletteTool !== tool) setPaletteTool(null);
    for (const key of COLOR_TOOLS) {
      const { button, description, value } = colorControls[key];
      const color = paletteColor(value);
      const copy = `当前颜色为${color.label}`;
      if (description.textContent === copy) continue;
      button.style.setProperty("--annotation-brush-color", color.hex);
      description.textContent = copy;
      button.querySelector(".canvas-toolbar-label").textContent = `${TOOL_LABELS[key]} · ${color.label}`;
    }
    const nextHint = !ready ? "" : drawingLimit()
      || (tool === "polygon" && !draft ? "依次点击顶点，点回起点或双击完成。" : "");
    if (hint.textContent !== nextHint) hint.textContent = nextHint;
  }

  function save(next, nextSelected) {
    remember();
    annotations = next;
    selected = nextSelected;
    updateControls();
    repaint();
    notifyChange();
  }

  function saveNote(index, mark) {
    if (index < 0) save([...annotations, mark], annotations.length);
    else if (annotations[index]) save(annotations.toSpliced(index, 1, mark), index);
  }

  function undoLastChange() {
    if (text.isEditing()) return text.cancel(true);
    if (draft?.kind === "polygon") {
      draft.points.pop();
      if (!draft.points.length) cancelDraft();
      else { updateControls(); repaint(); }
      return;
    }
    if (!history.length) return;
    cancelDraft();
    ({ annotations, selected } = history.pop());
    updateControls();
    repaint();
    notifyChange();
  }

  function removeMark(index) {
    if (!annotations[index]) return;
    save(annotations.toSpliced(index, 1), -1);
  }

  // --- 指针与键盘共享画布坐标与草稿 ---
  function pointAt(event, { left, top, width, height } = canvas.getBoundingClientRect()) {
    return { x: coordinate((event.clientX - left) / width), y: coordinate((event.clientY - top) / height) };
  }

  function track(point, coalesced = []) {
    const { points, kind } = draft;
    if (kind !== "freehand") points[1] = point;
    else {
      for (const sample of [...coalesced, point]) {
        const last = points.at(-1);
        if (last.x !== sample.x || last.y !== sample.y) points.push(sample);
      }
      if (points.length > MAX_DRAFT_POINTS) {
        const { width, height } = canvas.getBoundingClientRect();
        draft.points = sampleBrushPoints(points, MAX_DRAFT_POINTS / 2, width, height);
      }
    }
    repaint();
  }

  function trackDrawingPointer(event) {
    const bounds = canvas.getBoundingClientRect();
    const samples = draft.kind === "freehand" ? event.getCoalescedEvents?.() ?? [] : [];
    track(pointAt(event, bounds), samples.map(sample => pointAt(sample, bounds)));
  }

  function startDraft(point) {
    draft = { kind: tool, points: [point] };
    if (tool === "freehand") Object.assign(draft, { color: colorControls.freehand.value, strokeWidths: [paletteSettings.width()] });
    if (tool === "line") draft.lineColor = colorControls.line.value;
  }

  function releasePointer() {
    const active = pointer;
    pointer = null;
    canvas.removeAttribute("data-annotation-moving");
    if (active?.target.hasPointerCapture(active.id)) active.target.releasePointerCapture(active.id);
  }

  function cancelDraft() {
    draft = null;
    polygonHover = null;
    releasePointer();
    updateControls();
    repaint();
  }

  function polygonVertex(point) {
    if (!draft) draft = { kind: "polygon", points: [] };
    const { points } = draft;
    const { width, height } = canvas.getBoundingClientRect();
    const distance = from => Math.hypot((point.x - from.x) * width, (point.y - from.y) * height);
    if (points.length >= 3 && distance(points[0]) <= 11) { finishDraft(); return; }
    if (points.length >= maxPoints) return;
    if (!points.length || distance(points.at(-1)) >= 4) points.push(point);
    polygonHover = null;
    if (points.length === maxPoints) finishDraft();
    else { updateControls(); repaint(); }
  }

  function finishDraft() {
    const { kind, points, color, lineColor, strokeWidths } = draft;
    if (kind === "polygon" && !polygonHasArea(points)) return;
    const { width, height } = canvas.getBoundingClientRect();
    const [start, end] = points;
    cancelDraft();
    if (kind === "freehand") {
      const stroke = sampleBrushPoints(points, maxBrushPoints, width, height);
      const hasMovement = stroke.some(point => point.x !== start.x || point.y !== start.y);
      saveBrushStroke(hasMovement ? stroke : [start], color, strokeWidths[0]);
      return;
    }
    if (!end) return;
    const dx = Math.abs(end.x - start.x) * width;
    const dy = Math.abs(end.y - start.y) * height;
    if (kind === "rectangle" && (dx < 4 || dy < 4)) return;
    if (kind === "line" && Math.hypot(dx, dy) < 6) return;
    save([...annotations, { kind, points: samplePoints(points, maxPoints), ...(lineColor ? { lineColor } : {}), label: "" }], annotations.length);
  }

  function brushGroupIndex(color = colorControls.freehand.value) {
    return annotations.findIndex(mark => mark.kind === "freehand" && mark.color === color && mark.strokes);
  }

  function saveBrushStroke(stroke, color, width) {
    const index = brushGroupIndex(color);
    const existing = annotations[index];
    const position = existing ? index : annotations.length;
    const mark = { ...(existing ?? { kind: "freehand", color, label: "" }), strokes: [...(existing?.strokes ?? []), stroke] };
    if (existing?.strokeWidths || width !== EMPTY_ROOM_BRUSH_WIDTH.default) {
      const previousWidths = existing?.strokeWidths ?? existing?.strokes.map(() => EMPTY_ROOM_BRUSH_WIDTH.default) ?? [];
      mark.strokeWidths = [...previousWidths, width];
    }
    save(annotations.toSpliced(position, existing ? 1 : 0, mark), position);
  }

  function markAt(point) {
    const { width, height } = canvas.getBoundingClientRect();
    return annotations.findLastIndex(mark => hitMark(mark, point, width, height));
  }

  function select(index) {
    selected = index;
    const mark = annotations[selected];
    if (mark?.color) colorControls.freehand.value = mark.color;
    if (mark?.lineColor) colorControls.line.value = mark.lineColor;
    updateControls();
  }

  function drawingLimit() {
    const group = tool === "freehand" ? annotations[brushGroupIndex()] : null;
    if (group) return group.strokes.length >= maxStrokesPerColor ? `每种颜色最多可画 ${maxStrokesPerColor} 笔，可撤销或换色继续。` : "";
    return annotations.length >= maxAnnotations ? `最多可标注 ${maxAnnotations} 处。删除一处后可继续绘制。` : "";
  }

  const canDraw = () => ready && !drawingLimit();
  const isDragTool = () => !["select", "polygon", "text"].includes(tool);

  // 触屏拖绘由指针事件处理，落笔后不触发兼容点击。
  canvas.addEventListener("touchstart", event => {
    if (isDragTool() && canDraw()) event.preventDefault();
  }, { passive: false });
  frame.addEventListener("pointerdown", event => {
    if (!ready || !event.isPrimary || event.button !== 0 || pointer) return;
    let note = event.target.closest("[data-annotation-text-index]");
    if (!note && event.target !== canvas) return;
    skipNoteClick = false;
    if (text.finish() && note) {
      // --- 清空独立文字可能移除节点，重新命中当前指针下的说明 ---
      note = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-annotation-text-index]");
    }
    const start = pointAt(event);
    let index = -1;
    let selectOnly = false;
    if (tool === "select" || tool === "text" && note) {
      const noteIndex = note ? Number(note.dataset.annotationTextIndex) : -1;
      const bounds = note?.getBoundingClientRect();
      const insideNote = bounds && event.clientX >= bounds.left && event.clientX <= bounds.right
        && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
      if (tool === "select" && !insideNote) index = markAt(start);
      if (index < 0) index = noteIndex;
      selectOnly = Boolean(note && tool === "select" && (index !== noteIndex || annotations[index]?.kind === "text" && index !== selected));
      if (note && index !== noteIndex) {
        // --- 说明的触控扩展区让位于指针实际命中的几何标注 ---
        note = null;
        event.preventDefault();
      }
      select(index);
      if (index < 0) { repaint(); return; }
    } else {
      if (!isDragTool() || !canDraw()) return;
      cancelDraft();
      // --- 说明上的轻点编辑文字，按住拖过阈值仍以当前工具起笔 ---
      if (!note) startDraft(start);
    }
    keyboardCursor = null;
    const target = note || canvas;
    pointer = { id: event.pointerId, target, note, start, index, selectOnly, x: event.clientX, y: event.clientY };
    if (annotations[index]?.kind === "text") pointer.textOrigin = { left: note.offsetLeft, top: note.offsetTop };
    target.setPointerCapture(pointer.id);
    repaint();
  });

  function trackPointer(event) {
    if (pointer.index < 0 && draft) { trackDrawingPointer(event); return; }
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (!pointer.preview && Math.hypot(dx, dy) < (event.pointerType === "touch" ? 8 : 3)) return;
    if (pointer.index < 0) {
      startDraft(pointer.start);
      trackDrawingPointer(event);
      return;
    }
    const { width, height } = canvas.getBoundingClientRect();
    pointer.preview = pointer.textOrigin ? text.moveStandalone(pointer.index, pointer.textOrigin.left + dx, pointer.textOrigin.top + dy)
      : moveAnnotation(annotations[pointer.index], dx / width, dy / height);
    canvas.setAttribute("data-annotation-moving", "");
    repaint();
  }

  frame.addEventListener("pointermove", event => {
    if (event.pointerId === pointer?.id) trackPointer(event);
    else if (event.target === canvas && event.pointerType !== "touch" && draft?.kind === "polygon") {
      polygonHover = pointAt(event);
      repaint();
    }
  });
  canvas.addEventListener("pointerleave", () => {
    if (draft?.kind === "polygon") { polygonHover = null; repaint(); }
  });
  frame.addEventListener("pointerup", event => {
    if (event.pointerId !== pointer?.id) return;
    trackPointer(event);
    const { index, note, preview, selectOnly } = pointer;
    skipNoteClick = selectOnly || Boolean(note && (preview || draft));
    if (draft) { finishDraft(); return; }
    releasePointer();
    if (preview && preview !== annotations[index]) saveNote(index, preview);
    else { text.layout(); repaint(); }
  });
  frame.addEventListener("click", event => {
    if (!skipNoteClick || event.detail === 0 || !event.target.closest("[data-annotation-text-index]")) return;
    skipNoteClick = false;
    event.stopPropagation();
    event.preventDefault();
  }, true);
  canvas.addEventListener("click", event => {
    if (!ready || event.button !== 0) return;
    if (tool === "text" && canDraw()) text.place(pointAt(event));
    else if (tool === "polygon" && canDraw()) {
      if (event.detail > 1) {
        if (draft?.points.length >= 3) finishDraft();
        return;
      }
      keyboardCursor = null;
      polygonVertex(pointAt(event));
    }
  });
  for (const eventName of ["pointercancel", "lostpointercapture"]) {
    frame.addEventListener(eventName, event => {
      if (event.pointerId === pointer?.id && event.target === pointer.target) cancelDraft();
    });
  }
  canvas.addEventListener("focus", () => {
    if (canvas.matches(":focus-visible")) keyboardCursor ||= { x: .5, y: .5 };
    repaint();
  });
  canvas.addEventListener("blur", () => {
    if (!pointer && draft?.kind !== "polygon") cancelDraft();
    else repaint();
  });
  canvas.addEventListener("keydown", event => {
    if (!ready || pointer) return;
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (direction) {
      event.preventDefault();
      const { x, y } = keyboardCursor || { x: .5, y: .5 };
      const step = event.shiftKey ? .05 : .015;
      keyboardCursor = { x: coordinate(x + direction[0] * step), y: coordinate(y + direction[1] * step) };
      if (draft?.kind === "polygon") polygonHover = keyboardCursor;
      if (draft && draft.kind !== "polygon") track(keyboardCursor);
      else repaint();
    } else if ((event.key === " " || event.key === "Enter") && (tool === "select" || canDraw())) {
      event.preventDefault();
      if (event.repeat) return;
      keyboardCursor ||= { x: .5, y: .5 };
      if (tool === "select") select(markAt(keyboardCursor));
      else if (tool === "text") text.place(keyboardCursor);
      else {
        if (tool === "polygon") {
          if (event.key === " ") polygonVertex(keyboardCursor);
          else if (draft?.points.length >= 3) finishDraft();
        } else if (draft) finishDraft();
        else startDraft(keyboardCursor);
      }
      repaint();
    } else if (tool === "select" && selected >= 0 && (event.key === "Delete" || event.key === "Backspace")) {
      event.preventDefault();
      removeMark(selected);
    } else if (event.key === "Escape" && draft) {
      event.preventDefault();
      cancelDraft();
    }
  });

  toolButtons.forEach(button => button.addEventListener("click", () => {
    const next = button.dataset.annotationTool;
    const open = colorControls[next] && paletteTool !== next ? next : null;
    text.finish();
    cancelDraft();
    if (next === "select" && tool !== "select") selected = -1;
    tool = next;
    if (tool === "freehand") selected = brushGroupIndex();
    updateControls();
    setPaletteTool(open);
    repaint();
  }));
  function changeColor(color) {
    if (!paletteTool) return;
    cancelDraft();
    colorControls[paletteTool].value = color;
    if (paletteTool === "freehand") selected = brushGroupIndex();
    updateControls();
    setPaletteTool(null, true);
    repaint();
  }
  finishPolygon.addEventListener("click", () => {
    if (draft?.points.length >= 3) { finishDraft(); canvas.focus({ preventScroll: true }); }
  });
  undo.addEventListener("click", undoLastChange);
  remove.addEventListener("click", () => { removeMark(selected); canvas.focus({ preventScroll: true }); });
  editor.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === "Escape" && paletteTool) {
      event.preventDefault();
      setPaletteTool(null, true);
      return;
    }
    if (event.key === "Escape" && (draft || pointer)) { event.preventDefault(); cancelDraft(); return; }
    if (event.key === "Escape" && text.isEditing()) { event.preventDefault(); text.cancel(true); return; }
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.key.toLowerCase() !== "z" || event.target.matches("input, textarea")) return;
    event.preventDefault();
    undoLastChange();
  });
  editor.querySelector("[data-annotation-close]")?.addEventListener("click", close);
  editor.querySelector("[data-annotation-cancel]")?.addEventListener("click", close);
  apply?.addEventListener("click", () => { text.finish(); complete({ applied: true }); });
  if (!host) {
    editor.addEventListener("cancel", event => {
      event.preventDefault();
      if (paletteTool) setPaletteTool(null, true);
      else if (text.isEditing()) text.cancel(true);
      else close();
    });
    editor.addEventListener("close", () => {
      if (!editor.open) close();
    });
  }
  const resizeObserver = new ResizeObserver(() => { positionPalette(); text.layout(); repaint(); });
  resizeObserver.observe(frame);
  resizeObserver.observe(frame.parentElement);
  resizeObserver.observe(footer);
  resizeObserver.observe(palette);
  window.addEventListener("resize", repaint);

  function complete({ applied, error } = {}) {
    const closed = session;
    if (!closed) return;
    session = null;
    ready = false;
    text.cancel();
    cancelDraft();
    document.removeEventListener("pointerdown", dismissOutsidePalette, true);
    if (host) editor.hidden = true;
    else if (editor.open) editor.close();
    image.removeAttribute("src");
    if (error) closed.reject(error);
    else closed.resolve(applied ? { annotations: snapshot() } : null);
  }

  function close() {
    complete();
  }

  function focus() {
    if (!session) return;
    session.focusRequested = !ready;
    (ready ? canvas : editor).focus({ preventScroll: true });
  }

  function open({ sourceUrl, annotations: existing = [] }) {
    if (session?.sourceUrl === sourceUrl) return session.promise;
    if (!sourceUrl || !context) return Promise.reject(new Error("无法打开画板，请重新上传原图。"));
    close();
    let callbacks;
    const promise = new Promise((resolve, reject) => { callbacks = { resolve, reject }; });
    const current = { ...callbacks, promise, sourceUrl };
    session = current;
    document.addEventListener("pointerdown", dismissOutsidePalette, true);
    annotations = existing.map(mark => ({ ...mark, label: mark.label || "" }));
    history = [];
    selected = -1;
    ready = false;
    tool = DEFAULT_TOOL;
    colorControls.freehand.value = paletteColor(annotations.find(mark => mark.kind === "freehand" && mark.color)?.color).id;
    colorControls.line.value = paletteColor(annotations.findLast(mark => mark.kind === "line" && mark.lineColor)?.lineColor).id;
    keyboardCursor = null;
    frame.hidden = true;
    loading.hidden = false;
    updateControls();
    if (host) editor.hidden = false;
    else editor.showModal();
    image.src = sourceUrl;
    image.decode().then(() => {
      if (session !== current) return;
      frame.style.setProperty("--annotation-source-ratio", image.naturalWidth / image.naturalHeight);
      frame.hidden = false;
      loading.hidden = true;
      ready = true;
      updateControls();
      repaint();
      if (current.focusRequested) focus();
    }, () => {
      if (session !== current) return;
      complete({ error: new Error("无法读取原图，请重新上传后再标注。") });
    });
    return promise;
  }

  const pendingMessage = () => text.isEditing() ? "请先完成文字标注，或取消当前输入" :
    draft?.kind === "polygon" && draft.points.length ? "请先完成多边形，或按 Escape 取消当前绘制" : null;
  return { open, close, focus, pendingMessage };
}
