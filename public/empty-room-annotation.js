/**
 * [INPUT]: 依赖原图浏览器 URL、标注草稿、手填说明图层、共享画布工具和 Canvas2D。
 * [OUTPUT]: 提供图内工具指引、拖动矩形和就地闭合多边形、区域说明、独立文字、画笔逐笔选择、拖动、删除和撤销。
 * [POS]: public 的空房设计预处理画板，只绘制透明标注层，不读写上传原图的字节。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import {
  annotationActionAnchor, annotationCoordinate as coordinate, brushStrokeMark, drawKeyboardCursor, drawMark,
  emptyRoomAnnotationColor, EMPTY_ROOM_ANNOTATION_LIMITS, EMPTY_ROOM_BRUSH_COLORS, EMPTY_ROOM_BRUSH_WIDTH,
  hitBrushStroke, hitMark, moveAnnotation, polygonHasArea, sampleBrushPoints, samplePoints,
} from "./empty-room-annotation-drawing.js?v=12";
import { bindEmptyRoomTextAnnotations } from "./empty-room-annotation-text.js?v=15";
import { bindEmptyRoomAnnotationPalette, emptyRoomAnnotationPaletteMarkup } from "./empty-room-annotation-brush.js?v=9";
import { canvasToolbarButtonMarkup, canvasToolbarGroupMarkup, updateCanvasToolbarButton } from "./design-system/canvas-toolbar.js";
import { iconHref } from "./design-system/icons.js";

export {
  emptyRoomAnnotationColor, EMPTY_ROOM_ANNOTATION_COLOR, EMPTY_ROOM_ANNOTATION_LIMITS, EMPTY_ROOM_ANNOTATION_STYLE,
} from "./empty-room-annotation-drawing.js?v=12";

const { maxAnnotations, maxPoints, maxStrokesPerColor, maxBrushPoints } = EMPTY_ROOM_ANNOTATION_LIMITS;
const TOOL_LABELS = Object.freeze({ select: "选择", rectangle: "矩形", polygon: "多边形", freehand: "画笔", text: "文字" });
const DRAW_TOOLS = ["rectangle", "freehand"];
const paletteColor = id => EMPTY_ROOM_BRUSH_COLORS.find(color => color.id === id) ?? EMPTY_ROOM_BRUSH_COLORS[0];
const TOOL_ICONS = Object.freeze({
  select: "canvas-select", rectangle: "canvas-area", polygon: "pentagon", freehand: "canvas-brush", text: "type",
});
const MAX_DRAFT_POINTS = 1024;
const MAX_UNDO_STEPS = 50;
const DEFAULT_TOOL = "polygon";
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
let nextBoardId = 0;

function withoutBrushStroke(mark, strokeIndex) {
  if (mark.strokes.length === 1) return null;
  return {
    ...mark,
    strokes: mark.strokes.toSpliced(strokeIndex, 1),
    ...(mark.strokeWidths && { strokeWidths: mark.strokeWidths.toSpliced(strokeIndex, 1) }),
  };
}

function renderTools(tools, id) {
  return tools.map(tool => {
    const label = TOOL_LABELS[tool];
    const color = tool === "freehand";
    const disclosure = color ? { "aria-expanded": false, "aria-controls": `${id}ColorPalette`, "aria-describedby": `${id}BrushColor` } : {};
    const indicator = color ? '<span class="empty-room-annotation-brush-color" aria-hidden="true"></span>' : "";
    return canvasToolbarButtonMarkup({
      label, hint: label, pressed: false, attributes: { "data-annotation-tool": tool, ...disclosure },
      iconHref: iconHref(TOOL_ICONS[tool]), content: indicator,
    });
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
          <svg class="ds-icon" aria-hidden="true"><use href="${iconHref("close")}"></use></svg>
        </button>
      </div>
    </header>`}
    <div class="empty-room-annotation-body">
      <div class="empty-room-annotation-stage">
        <span data-annotation-loading role="status">正在读取原图…</span>
        <div class="empty-room-annotation-frame" hidden>
          <img alt="空房原图" draggable="false">
          <canvas tabindex="0" aria-label="空房标注画布" aria-describedby="${id}Hint ${id}KeyboardHint"></canvas>
          <p id="${id}Hint" class="workspace-guidance workspace-guidance--overlay" data-annotation-hint aria-live="polite" hidden></p>
          <button class="canvas-toolbar-button empty-room-annotation-delete" type="button" data-annotation-remove aria-label="删除选中标注" aria-keyshortcuts="Delete Backspace" hidden><svg class="ds-icon" aria-hidden="true"><use href="${iconHref("canvas-delete")}"></use></svg></button>
        </div>
      </div>
    </div>
    ${inline ? actions : ""}
    <footer class="empty-room-annotation-footer canvas-toolbar-dock">
      <p class="empty-room-annotation-sr-only" id="${id}KeyboardHint">方向键移动光标，Shift 加速。空格可选择标注、拖绘、添加顶点或放置文字。Delete 删除选中标注，Enter 完成多边形，Escape 取消。</p>
      <p class="empty-room-annotation-sr-only" id="${id}BrushColor" data-annotation-color-current></p>
      <div class="canvas-toolbar empty-room-annotation-toolbar">
        ${canvasToolbarGroupMarkup("标注工具", renderTools(Object.keys(TOOL_LABELS), id))}
        ${canvasToolbarGroupMarkup("管理标注", canvasToolbarButtonMarkup({
          label: "撤销", hint: "撤销", iconHref: iconHref("canvas-undo"),
          attributes: { "data-annotation-undo": "", "aria-keyshortcuts": "Control+Z Meta+Z" },
        }))}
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
  const apply = editor.querySelector("[data-annotation-apply]");
  const toolButtons = [...editor.querySelectorAll("[data-annotation-tool]")];
  const brushButton = editor.querySelector('[data-annotation-tool="freehand"]');
  const brushDescription = editor.querySelector("[data-annotation-color-current]");
  const footer = editor.querySelector(".empty-room-annotation-footer");
  const toolbar = footer.querySelector(".empty-room-annotation-toolbar");
  const palette = editor.querySelector("[data-annotation-palette]");
  let annotations = [];
  let history = [];
  let tool = DEFAULT_TOOL;
  let showTextHint = false;
  let brushColor = EMPTY_ROOM_BRUSH_COLORS[0].id;
  let paletteOpen = false;
  let draft = null;
  let polygonHover = null;
  let pointer = null;
  let skipNoteClick = false;
  let selection = null;
  let keyboardCursor = null;
  let session = null;
  let ready = false;

  const paletteSettings = bindEmptyRoomAnnotationPalette({
    palette, trigger: brushButton, onColor: changeColor,
    onLeave: target => { if (target !== brushButton) setPaletteOpen(false); },
  });
  const text = bindEmptyRoomTextAnnotations({
    frame, canvas, canPlace: () => annotations.length < maxAnnotations, onSave: saveNote,
    onDelete: index => removeSelection({ index }),
  });
  const snapshot = () => annotations.map(mark => ({ ...mark, ...(mark.name == null ? {} : { name: mark.name.trim() }), label: mark.label.trim() }));
  function notifyChange() {
    if (live) onChange(snapshot());
  }

  function remember() {
    history.push({ annotations, selection });
    if (history.length > MAX_UNDO_STEPS) history.shift();
  }

  // --- 共用色板定位在当前工具上方 ---
  function positionPalette() {
    if (!paletteOpen) return;
    const anchor = brushButton.getBoundingClientRect();
    const bounds = footer.getBoundingClientRect();
    const { width } = palette.getBoundingClientRect();
    const gutter = Number.parseFloat(getComputedStyle(footer).paddingLeft) || 0;
    const anchorLeft = anchor.left + (anchor.width - width) / 2;
    const left = clamp(anchorLeft - bounds.left, gutter, Math.max(gutter, bounds.width - gutter - width));
    const top = toolbar.getBoundingClientRect().top;
    footer.style.setProperty("--annotation-palette-offset", `${left}px`);
    footer.style.setProperty("--annotation-palette-bottom", `calc(${bounds.bottom - top}px + var(--canvas-toolbar-above))`);
  }

  function setPaletteOpen(open, restoreFocus = false) {
    if (paletteOpen === open) return;
    paletteOpen = open;
    updateCanvasToolbarButton(brushButton, { expanded: open });
    palette.hidden = !open;
    if (open) {
      paletteSettings.show(paletteColor(brushColor), legacyBrushColors());
      positionPalette();
      paletteSettings.focusColor(brushColor);
    } else if (restoreFocus) brushButton.focus({ preventScroll: true });
  }

  function dismissOutsidePalette(event) {
    if (paletteOpen && !palette.contains(event.target) && !brushButton.contains(event.target)) {
      setPaletteOpen(false);
    }
  }

  function positionDelete(mark, index, { left, top, width, height }) {
    const note = mark.kind === "text" ? text.noteBounds(index) : null;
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
    const active = tool === "select" ? selection : null;
    const preview = pointer?.preview;
    annotations.forEach((mark, index) => {
      let view = mark;
      if (index === active?.index) {
        if (active.strokeIndex === undefined) return;
        view = withoutBrushStroke(mark, active.strokeIndex);
      }
      if (view) drawMark(context, view, width, height, { color: emptyRoomAnnotationColor(index, mark.lineColor ?? mark.color) });
    });
    if (preview) text.layout({ index: pointer.selection.index, mark: preview });
    if (active) {
      const mark = preview ?? annotations[active.index];
      const view = active.strokeIndex === undefined ? mark : brushStrokeMark(mark, active.strokeIndex);
      drawMark(context, view, width, height, { selected: true, color: emptyRoomAnnotationColor(active.index, view.lineColor ?? view.color) });
      positionDelete(view, active.index, bounds);
    }
    if (draft) {
      const preview = draft.kind === "freehand"
        ? { ...draft, points: sampleBrushPoints(draft.points, maxBrushPoints, width, height) }
        : draft;
      drawMark(context, preview, width, height, {
        draft: true, hover: polygonHover, color: emptyRoomAnnotationColor(annotations.length, draft.color),
      });
    }
    if (keyboardCursor && document.activeElement === canvas) drawKeyboardCursor(context, keyboardCursor, width, height);
  }

  function updateControls() {
    updateCanvasToolbarButton(undo, { disabled: !ready || !(history.length || draft?.kind === "polygon") });
    const active = tool === "select" ? selection : null;
    const mark = annotations[active?.index];
    remove.hidden = !ready || !mark;
    remove.setAttribute("aria-label", mark?.kind === "freehand" ? "删除选中笔迹" : "删除选中标注");
    canvas.classList.toggle("annotation-select-mode", tool === "select");
    canvas.toggleAttribute("data-annotation-text-placement", tool === "text");
    text.update(annotations, { visible: ready, interactive: tool === "select" || tool === "text",
      selected: active?.strokeIndex === undefined ? active?.index ?? -1 : -1 });
    if (apply) apply.disabled = !ready || draft?.kind === "polygon";
    toolButtons.forEach(button => updateCanvasToolbarButton(button, {
      disabled: !ready, pressed: button.dataset.annotationTool === tool,
    }));
    if (!ready || tool !== "freehand") setPaletteOpen(false);
    brushColor = availableBrushColor(brushColor);
    const color = paletteColor(brushColor);
    const copy = `当前颜色为${color.label}`;
    if (brushDescription.textContent !== copy) {
      brushButton.style.setProperty("--annotation-brush-color", color.hex);
      brushDescription.textContent = copy;
      updateCanvasToolbarButton(brushButton, { hint: `画笔 · ${color.label}` });
    }
    const limit = ready && drawingLimit();
    let toolHint = "";
    if (tool === "polygon" && !draft) toolHint = "点击顶点，点回起点或双击完成。";
    if (tool === "text" && showTextHint) toolHint = "点击想放文字的位置。";
    const nextHint = ready ? limit || toolHint : "";
    if (hint.textContent !== nextHint) hint.textContent = nextHint;
    hint.classList.toggle("workspace-inline-error", Boolean(limit));
    hint.hidden = !nextHint;
  }

  function placeText(point) {
    text.place(point);
    if (showTextHint && text.isEditing()) {
      showTextHint = false;
      updateControls();
    }
  }

  function save(next, nextSelection = null) {
    remember();
    annotations = next;
    selection = nextSelection;
    updateControls();
    repaint();
    notifyChange();
  }

  function saveNote(index, mark) {
    if (index < 0) save([...annotations, mark], { index: annotations.length });
    else if (annotations[index]) {
      const nextSelection = mark.strokes ? (selection?.index === index ? selection : null) : { index };
      save(annotations.toSpliced(index, 1, mark), nextSelection);
    }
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
    ({ annotations, selection } = history.pop());
    updateControls();
    repaint();
    notifyChange();
  }

  function removeSelection(target) {
    if (!target) return;
    const { index, strokeIndex } = target;
    const mark = annotations[index];
    if (!mark || (mark.strokes && !mark.strokes[strokeIndex])) return;
    const remaining = mark.strokes ? withoutBrushStroke(mark, strokeIndex) : null;
    save(remaining ? annotations.toSpliced(index, 1, remaining) : annotations.toSpliced(index, 1));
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
    if (tool === "freehand") Object.assign(draft, { color: brushColor, strokeWidths: [paletteSettings.width()] });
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
    const { kind, points, color, strokeWidths } = draft;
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
    const index = annotations.length;
    save([...annotations, { kind, points: samplePoints(points, maxPoints), label: "" }], { index });
    text.openRegion(index);
  }

  // --- 旧笔迹组的说明保留其原有范围，新笔迹用没有绑定说明的颜色 ---
  function legacyBrushColors() {
    return new Set(annotations.filter(mark => mark.strokes && (mark.label || mark.name)).map(mark => mark.color));
  }

  function availableBrushColor(preferred) {
    const color = paletteColor(preferred).id;
    const reserved = legacyBrushColors();
    if (!reserved.has(color)) return color;
    return EMPTY_ROOM_BRUSH_COLORS.find(entry => !reserved.has(entry.id))?.id ?? color;
  }

  function brushGroupIndex(color = brushColor) {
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
    save(annotations.toSpliced(position, existing ? 1 : 0, mark));
  }

  function markAt(point) {
    const { width, height } = canvas.getBoundingClientRect();
    for (let index = annotations.length - 1; index >= 0; index--) {
      const mark = annotations[index];
      if (mark.strokes) {
        const strokeIndex = hitBrushStroke(mark, point, width, height);
        if (strokeIndex >= 0) return { index, strokeIndex };
      } else if (hitMark(mark, point, width, height)) return { index };
    }
    return null;
  }

  function select(target) {
    selection = target;
    const mark = annotations[selection?.index];
    if (mark?.color && !mark.label && !mark.name) brushColor = mark.color;
    updateControls();
  }

  function drawingLimit() {
    const group = tool === "freehand" ? annotations[brushGroupIndex()] : null;
    if (group?.label || group?.name) return "可用颜色已关联旧说明。移除一组旧说明后可继续画。";
    if (group) return group.strokes.length >= maxStrokesPerColor ? `每种颜色最多可画 ${maxStrokesPerColor} 笔，可撤销或换色继续。` : "";
    return annotations.length >= maxAnnotations ? `最多可标注 ${maxAnnotations} 处。删除一处后可继续绘制。` : "";
  }

  const canDraw = () => ready && !drawingLimit();
  const isDragTool = () => DRAW_TOOLS.includes(tool);

  // 触屏拖绘由指针事件处理，落笔后不触发兼容点击。
  canvas.addEventListener("touchstart", event => {
    if (isDragTool() && canDraw()) event.preventDefault();
  }, { passive: false });
  frame.addEventListener("pointerdown", event => {
    if (!ready || !event.isPrimary || event.button !== 0 || pointer) return;
    let note = event.target.closest("[data-annotation-text-index]");
    if (!note && event.target !== canvas) return;
    skipNoteClick = false;
    if (note && text.isEditing()) {
      // --- 等点击确认后再换编辑对象，避免失焦保存把标签移出指针下方 ---
      event.preventDefault();
      return;
    }
    text.finish();
    const start = pointAt(event);
    let targetSelection = null;
    let selectOnly = false;
    if (tool === "select") {
      const noteIndex = note ? Number(note.dataset.annotationTextIndex) : -1;
      const bounds = note?.getBoundingClientRect();
      const insideNote = bounds && event.clientX >= bounds.left && event.clientX <= bounds.right
        && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
      if (!insideNote) targetSelection = markAt(start);
      if (!targetSelection && note && !annotations[noteIndex]?.strokes) targetSelection = { index: noteIndex };
      // --- 触控扩展区命中其他区域时只选中区域 ---
      selectOnly = Boolean(note && targetSelection && (targetSelection.index !== noteIndex || targetSelection.strokeIndex !== undefined));
      if (selectOnly) {
        note = null;
        event.preventDefault();
      }
      select(targetSelection);
      if (!targetSelection) { repaint(); return; }
    } else {
      if (!isDragTool() || !canDraw()) return;
      cancelDraft();
      startDraft(start);
    }
    keyboardCursor = null;
    const target = note || canvas;
    pointer = { id: event.pointerId, target, note, selection: targetSelection, selectOnly, x: event.clientX, y: event.clientY };
    target.setPointerCapture(pointer.id);
    repaint();
  });

  function trackPointer(event) {
    if (draft) { trackDrawingPointer(event); return; }
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (!pointer.preview && Math.hypot(dx, dy) < (event.pointerType === "touch" ? 8 : 3)) return;
    const { width, height } = canvas.getBoundingClientRect();
    const { index, strokeIndex } = pointer.selection;
    const mark = annotations[index];
    if (strokeIndex === undefined) pointer.preview = moveAnnotation(mark, dx / width, dy / height);
    else {
      const stroke = brushStrokeMark(mark, strokeIndex);
      const moved = moveAnnotation(stroke, dx / width, dy / height);
      pointer.preview = moved === stroke ? mark : { ...mark, strokes: mark.strokes.with(strokeIndex, moved.strokes[0]) };
    }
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
    const { selection: targetSelection, note, preview, selectOnly } = pointer;
    skipNoteClick = selectOnly || Boolean(draft || note && preview);
    if (draft) { finishDraft(); return; }
    releasePointer();
    if (preview && preview !== annotations[targetSelection.index]) {
      save(annotations.toSpliced(targetSelection.index, 1, preview), targetSelection);
    }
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
    if (tool === "text" && canDraw()) placeText(pointAt(event));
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
      else if (tool === "text") placeText(keyboardCursor);
      else {
        if (tool === "polygon") {
          if (event.key === " ") polygonVertex(keyboardCursor);
          else if (draft?.points.length >= 3) finishDraft();
        } else if (draft) finishDraft();
        else startDraft(keyboardCursor);
      }
      repaint();
    } else if (tool === "select" && selection && (event.key === "Delete" || event.key === "Backspace")) {
      event.preventDefault();
      removeSelection(selection);
    } else if (event.key === "Escape" && draft) {
      event.preventDefault();
      cancelDraft();
    }
  });

  toolButtons.forEach(button => button.addEventListener("click", () => {
    const next = button.dataset.annotationTool;
    const open = next === "freehand" && !paletteOpen;
    text.finish();
    cancelDraft();
    if (next === "select" && tool !== "select") selection = null;
    tool = next;
    showTextHint = next === "text";
    updateControls();
    setPaletteOpen(open);
    repaint();
  }));
  function changeColor(color) {
    if (!paletteOpen) return;
    cancelDraft();
    brushColor = color;
    updateControls();
    setPaletteOpen(false, true);
    repaint();
  }
  undo.addEventListener("click", undoLastChange);
  remove.addEventListener("click", () => { removeSelection(selection); canvas.focus({ preventScroll: true }); });
  editor.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === "Escape" && paletteOpen) {
      event.preventDefault();
      setPaletteOpen(false, true);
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
      if (paletteOpen) setPaletteOpen(false, true);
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
    selection = null;
    ready = false;
    tool = DEFAULT_TOOL;
    showTextHint = false;
    brushColor = availableBrushColor(annotations.find(mark => mark.kind === "freehand" && mark.color)?.color);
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
