/**
 * [INPUT]: 依赖原图浏览器 URL、归一化标注草稿、共享标注颜色和绘制模块、工作区容器、Canvas2D 和首页 Dialog。
 * [OUTPUT]: 提供支持逐笔粗细与撤销的图形及涂色、主动放置和原位编辑的文字标注。
 * [POS]: public 的空房设计预处理画板，只绘制透明标注层，不读写上传原图的字节。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import {
  annotationCoordinate as coordinate, drawKeyboardCursor, drawMark, emptyRoomAnnotationColor, EMPTY_ROOM_ANNOTATION_LIMITS,
  EMPTY_ROOM_ANNOTATION_STYLE, EMPTY_ROOM_BRUSH_COLORS, EMPTY_ROOM_BRUSH_WIDTH, hitMark, polygonHasArea, samplePoints,
} from "./empty-room-annotation-drawing.js?v=5";
import { bindEmptyRoomTextAnnotations } from "./empty-room-annotation-text.js?v=2";
import { bindEmptyRoomBrushSettings, emptyRoomBrushSettingsMarkup } from "./empty-room-annotation-brush.js";

export {
  emptyRoomAnnotationColor, EMPTY_ROOM_ANNOTATION_COLOR, EMPTY_ROOM_ANNOTATION_LIMITS, EMPTY_ROOM_ANNOTATION_STYLE,
} from "./empty-room-annotation-drawing.js?v=5";

const { maxAnnotations, maxPoints, maxStrokesPerColor, maxBrushPoints, maxNameLength, maxLabelLength } = EMPTY_ROOM_ANNOTATION_LIMITS;
const TOOL_LABELS = Object.freeze({ select: "选择", polygon: "多边形", rectangle: "矩形", freehand: "涂色", line: "画线" });
const CONTROL_ICONS = Object.freeze({
  select: '<path d="m4 3 11 8-5 .8-2.5 4.5z"/>',
  polygon: '<path d="m5 14 1.5-8 8-2.5 2 9-5.5 3.5z"/><path d="M5 14h.01M6.5 6h.01M14.5 3.5h.01M16.5 12.5h.01M11 16h.01" stroke-width="2.8"/>',
  rectangle: '<rect x="4" y="4.5" width="12" height="11" rx="1.2"/>',
  freehand: '<path d="m8.5 11 5.8-6.5a1.6 1.6 0 0 1 2.2 2.2L10 12.5M8.5 11l1.5 1.5c.4 1.6-.2 2.9-1.4 3.5-1.3.6-2.8 0-4.4.5.8-.8.6-2.1 1-3.2.5-1.6 1.8-2.3 3.3-2.3Z"/>',
  line: '<path d="m5.5 14.5 9-9"/><circle cx="4.5" cy="15.5" r="1.4"/><circle cx="15.5" cy="4.5" r="1.4"/>',
  undo: '<path d="m7 5-3.5 3.5L7 12m-3.5-3.5h8a3.5 3.5 0 0 1 0 7H10"/>',
  panel: '<rect x="3.5" y="4" width="13" height="12" rx="1.5"/><path d="M11 4v12m2.9-8H14m-.1 4H14"/>',
  text: '<path d="M4.5 4.5h11M10 4.5v11m-2.5 0h5"/>',
});
const LEGACY_ARROW_LABEL = "箭头";
const MAX_DRAFT_POINTS = 1024;
const MAX_UNDO_STEPS = 50;
const PANEL_HOVER_GRACE_MS = 140;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
let nextBoardId = 0;

function controlIcon(key) {
  return `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${CONTROL_ICONS[key]}</svg>`;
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
        </div>
      </div>
    </div>
    ${inline ? actions : ""}
    <footer class="empty-room-annotation-footer canvas-toolbar-dock">
      <p id="${id}Hint" data-annotation-hint aria-live="polite"></p>
      <button type="button" data-annotation-finish hidden>完成多边形</button>
      <p class="empty-room-annotation-sr-only" id="${id}KeyboardHint">用方向键移动光标，Shift 加速。空格可选择标注、放置文字、拖绘或添加多边形顶点，Enter 完成多边形，Escape 取消。</p>
      <p class="empty-room-annotation-sr-only" id="${id}BrushColor" data-annotation-brush-current></p>
      <div class="canvas-toolbar empty-room-annotation-toolbar">
        <div class="canvas-toolbar-group" role="group" aria-label="绘制工具">
          ${Object.entries(TOOL_LABELS).map(([tool, label]) => {
            const brush = tool === "freehand";
            const disclosure = brush ? ` aria-expanded="false" aria-controls="${id}BrushPalette" aria-describedby="${id}BrushColor"` : "";
            const indicator = brush ? '<span class="empty-room-annotation-brush-color" aria-hidden="true"></span>' : "";
            return `<button type="button" class="canvas-toolbar-button canvas-toolbar-icon" data-annotation-tool="${tool}" aria-pressed="false" aria-label="${label}"${disclosure}>${controlIcon(tool)}${indicator}<span class="canvas-toolbar-label" aria-hidden="true">${label}</span></button>`;
          }).join("")}
        </div>
        <div class="canvas-toolbar-group" role="group" aria-label="管理标注">
          <button type="button" class="canvas-toolbar-button canvas-toolbar-icon" data-annotation-undo aria-label="撤销" aria-keyshortcuts="Control+Z Meta+Z">${controlIcon("undo")}<span class="canvas-toolbar-label" aria-hidden="true">撤销</span></button>
          <button type="button" class="canvas-toolbar-button canvas-toolbar-icon" data-annotation-panel-trigger aria-label="标注列表" aria-describedby="${id}NotesCount" aria-controls="${id}Notes" aria-expanded="false">
            ${controlIcon("panel")}<span id="${id}NotesCount" data-annotation-panel-count></span><span class="canvas-toolbar-label" aria-hidden="true">标注列表</span>
          </button>
          <button type="button" class="canvas-toolbar-button canvas-toolbar-icon" data-annotation-tool="text" aria-label="添加文字" aria-pressed="false">${controlIcon("text")}<span class="canvas-toolbar-label" aria-hidden="true">添加文字</span></button>
        </div>
      </div>
      <div class="empty-room-annotation-side">
        <aside class="empty-room-annotation-notes" id="${id}Notes" aria-labelledby="${id}NotesTitle" hidden>
          <div class="empty-room-annotation-notes-header">
            <div class="empty-room-annotation-notes-title">
              <h3 id="${id}NotesTitle">标注</h3>
              <output data-annotation-count aria-label="标注数量" aria-live="off"></output>
            </div>
            <div class="empty-room-annotation-panel-actions" role="group" aria-label="标注显示与清理">
              <button type="button" data-annotation-toggle>隐藏标注</button>
              <button type="button" data-annotation-clear>清空</button>
            </div>
          </div>
          <p data-annotation-empty>画出的图形和手动添加的文字会显示在这里。</p>
          <ol class="empty-room-annotation-list"></ol>
          <div class="empty-room-annotation-inspector" hidden>
            <label>用途 / 设计名称<input type="text" maxlength="${maxNameLength}" data-annotation-field="name"></label>
            <label>具体设计要求<textarea rows="3" maxlength="${maxLabelLength}" data-annotation-field="label"></textarea></label>
            <button type="button" data-annotation-delete>删除标注</button>
          </div>
        </aside>
      </div>
      ${emptyRoomBrushSettingsMarkup(id)}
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
  const empty = editor.querySelector("[data-annotation-empty]");
  const list = editor.querySelector(".empty-room-annotation-list");
  const count = editor.querySelector("[data-annotation-count]");
  const body = editor.querySelector(".empty-room-annotation-body");
  const panel = editor.querySelector(".empty-room-annotation-notes");
  const panelTrigger = editor.querySelector("[data-annotation-panel-trigger]");
  const panelCount = panelTrigger.querySelector("[data-annotation-panel-count]");
  const hint = editor.querySelector("[data-annotation-hint]");
  const undo = editor.querySelector("[data-annotation-undo]");
  const clear = editor.querySelector("[data-annotation-clear]");
  const finishPolygon = editor.querySelector("[data-annotation-finish]");
  const toggle = editor.querySelector("[data-annotation-toggle]");
  const inspector = editor.querySelector(".empty-room-annotation-inspector");
  const fields = [...inspector.querySelectorAll("[data-annotation-field]")];
  const remove = inspector.querySelector("[data-annotation-delete]");
  const apply = editor.querySelector("[data-annotation-apply]");
  const toolButtons = [...editor.querySelectorAll("[data-annotation-tool]")];
  const brushButton = editor.querySelector('[data-annotation-tool="freehand"]');
  const brushDescription = editor.querySelector("[data-annotation-brush-current]");
  const footer = editor.querySelector(".empty-room-annotation-footer");
  const toolbar = footer.querySelector(".empty-room-annotation-toolbar");
  const palette = editor.querySelector("[data-annotation-palette]");
  let annotations = [];
  let history = [];
  let tool = "select";
  let brushColor = EMPTY_ROOM_BRUSH_COLORS[0].id;
  let paletteOpen = false;
  let draft = null;
  let polygonHover = null;
  let pointerId = null;
  let selected = -1;
  let marksVisible = true;
  let keyboardCursor = null;
  let session = null;
  let ready = false;
  let panelPinned = false;
  let panelHovered = false;
  let panelCloseTimer;

  const brushSettings = bindEmptyRoomBrushSettings({
    palette, brushButton, description: brushDescription, onColor: changeBrushColor, onLeave: () => setPaletteOpen(false),
  });
  const text = bindEmptyRoomTextAnnotations({
    frame, canvas, canPlace: () => annotations.length < maxAnnotations, onSave: saveText, onDelete: removeMark,
  });
  const snapshot = () => annotations.map(mark => ({ ...mark, ...(mark.name == null ? {} : { name: mark.name.trim() }), label: mark.label.trim() }));
  function notifyChange() {
    if (live) onChange(snapshot());
  }

  function remember() {
    history.push({ annotations, selected });
    if (history.length > MAX_UNDO_STEPS) history.shift();
  }

  // --- 工具条浮层的悬停、固定和键盘焦点 ---
  const isPanelTarget = target => panelTrigger.contains(target) || panel.contains(target);

  function setPanelOpen(open) {
    if (panel.hidden === !open) return;
    if (open) setPaletteOpen(false);
    panel.hidden = !open;
    panelTrigger.setAttribute("aria-expanded", String(open));
    if (open) positionPopups();
  }

  function dismissPanel(restoreFocus = false) {
    panelPinned = false;
    panelHovered = false;
    if (restoreFocus) panelTrigger.focus({ preventScroll: true });
    window.clearTimeout(panelCloseTimer);
    setPanelOpen(false);
  }

  function schedulePanelClose() {
    window.clearTimeout(panelCloseTimer);
    panelCloseTimer = window.setTimeout(() => {
      if (!panelPinned && !panelHovered && !isPanelTarget(document.activeElement)) setPanelOpen(false);
    }, PANEL_HOVER_GRACE_MS);
  }

  function positionPopup(popup, button, name, top, alignEnd) {
    const anchor = button.getBoundingClientRect();
    const bounds = footer.getBoundingClientRect();
    const { width, height } = popup.getBoundingClientRect();
    const gutter = Number.parseFloat(getComputedStyle(footer).paddingLeft) || 0;
    const anchorLeft = alignEnd ? anchor.right - width : anchor.left + (anchor.width - width) / 2;
    const left = clamp(anchorLeft - bounds.left, gutter, Math.max(gutter, bounds.width - gutter - width));
    footer.style.setProperty(`--annotation-${name}-offset`, `${left}px`);
    footer.style.setProperty(`--annotation-${name}-bottom`, `calc(${bounds.bottom - top}px + var(--canvas-toolbar-above))`);
    return height;
  }

  function positionPopups() {
    if (paletteOpen) {
      const height = positionPopup(palette, brushButton, "palette", toolbar.getBoundingClientRect().top, false);
      footer.style.setProperty("--annotation-palette-height", `${height}px`);
    }
    if (!panel.hidden) {
      const controlAbove = finishPolygon.hidden ? toolbar : finishPolygon;
      const top = controlAbove.getBoundingClientRect().top;
      const available = top - body.getBoundingClientRect().top;
      footer.style.setProperty("--annotation-notes-max-height", `max(0px, calc(${available}px - 2 * var(--canvas-toolbar-above)))`);
      positionPopup(panel, panelTrigger, "notes", top, true);
    }
  }

  function setPaletteOpen(open, restoreFocus = false) {
    if (paletteOpen === open) return;
    if (open) dismissPanel();
    paletteOpen = open;
    palette.hidden = !open;
    brushButton.setAttribute("aria-expanded", String(open));
    if (open) {
      positionPopups();
      brushSettings.focusColor(brushColor);
    } else if (restoreFocus) brushButton.focus({ preventScroll: true });
  }

  function dismissOutsidePopups(event) {
    if (paletteOpen && !palette.contains(event.target) && !brushButton.contains(event.target)) setPaletteOpen(false);
    if (panel.hidden || isPanelTarget(event.target)) return;
    dismissPanel();
  }

  for (const target of [panelTrigger, panel]) {
    target.addEventListener("pointerenter", event => {
      if (event.pointerType === "touch" || !ready || (panel.hidden && (draft || paletteOpen))) return;
      panelHovered = true;
      window.clearTimeout(panelCloseTimer);
      setPanelOpen(true);
    });
    target.addEventListener("pointerleave", event => {
      if (event.pointerType === "touch") return;
      panelHovered = false;
      schedulePanelClose();
    });
    target.addEventListener("focusout", event => {
      if (!isPanelTarget(event.relatedTarget)) schedulePanelClose();
    });
  }
  panelTrigger.addEventListener("focus", () => {
    if (!panelTrigger.matches(":focus-visible")) return;
    window.clearTimeout(panelCloseTimer);
    setPanelOpen(true);
  });
  panelTrigger.addEventListener("click", () => {
    if (panelPinned) dismissPanel();
    else {
      window.clearTimeout(panelCloseTimer);
      panelPinned = true;
      setPanelOpen(true);
    }
  });

  function repaint() {
    if (!ready) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    context.clearRect(0, 0, width, height);
    if (marksVisible) {
      annotations.forEach((mark, index) => drawMark(context, mark, width, height, {
        color: emptyRoomAnnotationColor(index, mark.color),
      }));
      if (draft) drawMark(context, draft, width, height, {
        draft: true, hover: polygonHover, color: emptyRoomAnnotationColor(annotations.length, draft.color),
      });
    }
    if (keyboardCursor && document.activeElement === canvas) drawKeyboardCursor(context, keyboardCursor, width, height);
  }

  function updateControls() {
    undo.disabled = !ready || !(history.length || draft?.kind === "polygon");
    panelTrigger.disabled = !ready;
    clear.disabled = !ready || !annotations.length;
    toggle.disabled = !ready || !annotations.length;
    toggle.textContent = marksVisible ? "隐藏标注" : "显示标注";
    finishPolygon.hidden = draft?.kind !== "polygon";
    finishPolygon.disabled = !draft || !polygonHasArea(draft.points);
    canvas.classList.toggle("annotation-select-mode", tool === "select");
    canvas.toggleAttribute("data-annotation-text-placement", tool === "text");
    text.update(annotations, { visible: ready && marksVisible, interactive: tool === "select" || tool === "text", selected });
    if (apply) apply.disabled = !ready || draft?.kind === "polygon";
    toolButtons.forEach(button => {
      button.disabled = !ready;
      button.setAttribute("aria-pressed", String(button.dataset.annotationTool === tool));
    });
    if (!ready || tool !== "freehand") setPaletteOpen(false);
    brushSettings.updateColor(brushColor);
    const nextPanelCount = String(annotations.length);
    const nextCount = `${nextPanelCount} / ${maxAnnotations}`;
    const nextHint = !ready ? "" : drawingLimit()
      || (tool === "polygon" && !draft ? "依次点击顶点，点回起点或双击完成。" : "");
    if (count.textContent !== nextCount) count.textContent = nextCount;
    if (panelCount.textContent !== nextPanelCount) panelCount.textContent = nextPanelCount;
    if (hint.textContent !== nextHint) hint.textContent = nextHint;
  }

  function markTitle(mark) {
    if (mark.kind === "text") return mark.label;
    const color = EMPTY_ROOM_BRUSH_COLORS.find(({ id }) => id === mark.color);
    return mark.name?.trim() || (color ? `${color.label}涂色` : TOOL_LABELS[mark.kind]) || LEGACY_ARROW_LABEL;
  }

  function renderNotes({ focusList = false } = {}) {
    empty.hidden = Boolean(annotations.length);
    list.replaceChildren(...annotations.map((mark, index) => {
      const row = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("aria-pressed", String(index === selected));
      const swatch = document.createElement("span");
      const color = mark.kind === "text" ? EMPTY_ROOM_ANNOTATION_STYLE.textBackground : emptyRoomAnnotationColor(index, mark.color);
      swatch.className = "empty-room-annotation-list-color";
      swatch.setAttribute("aria-hidden", "true");
      swatch.style.setProperty("--annotation-mark", color);
      const title = document.createElement("span");
      title.className = "empty-room-annotation-name";
      title.textContent = markTitle(mark);
      button.addEventListener("click", () => {
        if (mark.kind === "text") { dismissPanel(); text.editNote(index); }
        else selectMark(index, true);
      });
      button.append(swatch, title);
      row.append(button);
      return row;
    }));
    const mark = annotations[selected];
    inspector.hidden = !mark || mark.kind === "text";
    if (mark) fields.forEach(field => { field.value = mark[field.dataset.annotationField] ?? ""; });
    const selectedButton = list.children[selected]?.querySelector("button");
    if (focusList) {
      const target = selectedButton || toolButtons.find(button => button.dataset.annotationTool === tool);
      target.focus({ preventScroll: true });
    }
    if (selectedButton) {
      const top = selectedButton.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (top < 0 || top + selectedButton.offsetHeight > list.clientHeight) list.scrollTop += top;
    }
  }

  function selectMark(index, focusList = false) {
    cancelDraft();
    tool = "select";
    selected = index;
    if (annotations[index]?.color) brushColor = annotations[index].color;
    renderNotes({ focusList });
    updateControls();
    repaint();
  }

  function save(next, nextSelected, focusList = false) {
    remember();
    annotations = next;
    selected = nextSelected;
    renderNotes({ focusList });
    updateControls();
    repaint();
    notifyChange();
  }

  function saveText(index, mark) {
    if (index < 0) save([...annotations, mark], annotations.length);
    else if (annotations[index]?.kind === "text") save(annotations.map((item, position) => position === index ? mark : item), index);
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
    renderNotes();
    updateControls();
    repaint();
    notifyChange();
  }

  fields.forEach(field => {
    let editingIndex = -1;
    const key = field.dataset.annotationField;
    field.addEventListener("input", () => {
      if (!annotations[selected]) return;
      if (editingIndex !== selected) remember();
      editingIndex = selected;
      annotations = annotations.map((mark, index) => index === selected ? { ...mark, [key]: field.value } : mark);
      if (key === "name") {
        const button = list.children[selected].querySelector("button");
        const title = markTitle(annotations[selected]);
        button.querySelector(".empty-room-annotation-name").textContent = title;
      }
      updateControls();
      notifyChange();
    });
    field.addEventListener("blur", () => { editingIndex = -1; });
  });
  function removeMark(index, focusList = false) {
    if (index < 0) return;
    const next = annotations.filter((_, position) => position !== index);
    save(next, Math.min(index, next.length - 1), focusList);
  }
  remove.addEventListener("click", () => removeMark(selected, true));

  // --- 指针与键盘共享画布坐标与草稿 ---
  function pointAt(event) {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    return { x: coordinate((event.clientX - left) / width), y: coordinate((event.clientY - top) / height) };
  }

  function track(point) {
    const { points, kind } = draft;
    if (kind !== "freehand") points[1] = point;
    else {
      const last = points.at(-1);
      if (last.x !== point.x || last.y !== point.y) points.push(point);
      if (points.length > MAX_DRAFT_POINTS) draft.points = samplePoints(points, MAX_DRAFT_POINTS / 2);
    }
    repaint();
  }

  function startDraft(point) {
    draft = { kind: tool, points: [point] };
    if (tool === "freehand") Object.assign(draft, { color: brushColor, strokeWidths: [brushSettings.width()] });
  }

  function cancelDraft() {
    const active = pointerId;
    draft = null;
    polygonHover = null;
    pointerId = null;
    if (active !== null && canvas.hasPointerCapture(active)) canvas.releasePointerCapture(active);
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
      const stroke = samplePoints(points, maxBrushPoints);
      const hasMovement = stroke.some(point => point.x !== start.x || point.y !== start.y);
      saveBrushStroke(hasMovement ? stroke : [start], color, strokeWidths[0]);
      return;
    }
    if (!end) return;
    const dx = Math.abs(end.x - start.x) * width;
    const dy = Math.abs(end.y - start.y) * height;
    if (kind === "rectangle" && (dx < 4 || dy < 4)) return;
    if (kind === "line" && Math.hypot(dx, dy) < 6) return;
    tool = "select";
    save([...annotations, { kind, points: samplePoints(points, maxPoints), label: "" }], annotations.length);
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
    save(annotations.toSpliced(position, existing ? 1 : 0, mark), position);
  }

  function selectAt(point) {
    if (!marksVisible) return;
    const { width, height } = canvas.getBoundingClientRect();
    selectMark(annotations.findLastIndex(mark => hitMark(mark, point, width, height)));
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
  canvas.addEventListener("pointerdown", event => {
    if (!isDragTool() || !canDraw() || !event.isPrimary || event.button !== 0 || pointerId !== null) return;
    cancelDraft();
    marksVisible = true;
    keyboardCursor = null;
    pointerId = event.pointerId;
    canvas.setPointerCapture(pointerId);
    startDraft(pointAt(event));
    repaint();
  });
  canvas.addEventListener("pointermove", event => {
    if (event.pointerId === pointerId) track(pointAt(event));
    else if (event.pointerType !== "touch" && draft?.kind === "polygon") {
      polygonHover = pointAt(event);
      repaint();
    }
  });
  canvas.addEventListener("pointerleave", () => {
    if (draft?.kind === "polygon") { polygonHover = null; repaint(); }
  });
  canvas.addEventListener("pointerup", event => {
    if (event.pointerId !== pointerId) return;
    track(pointAt(event));
    finishDraft();
  });
  canvas.addEventListener("click", event => {
    if (!ready || event.button !== 0) return;
    if (tool === "select") selectAt(pointAt(event));
    else if (tool === "text" && canDraw()) text.place(pointAt(event));
    else if (tool === "polygon" && canDraw()) {
      if (event.detail > 1) {
        if (draft?.points.length >= 3) finishDraft();
        return;
      }
      marksVisible = true;
      keyboardCursor = null;
      polygonVertex(pointAt(event));
    }
  });
  for (const eventName of ["pointercancel", "lostpointercapture"]) {
    canvas.addEventListener(eventName, event => {
      if (event.pointerId === pointerId) cancelDraft();
    });
  }
  canvas.addEventListener("focus", () => {
    if (canvas.matches(":focus-visible")) keyboardCursor ||= { x: .5, y: .5 };
    repaint();
  });
  canvas.addEventListener("blur", () => {
    if (pointerId === null && draft?.kind !== "polygon") cancelDraft();
    else repaint();
  });
  canvas.addEventListener("keydown", event => {
    if (!ready || pointerId !== null) return;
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
      if (tool === "select") selectAt(keyboardCursor);
      else if (tool === "text") text.place(keyboardCursor);
      else {
        marksVisible = true;
        if (tool === "polygon") {
          if (event.key === " ") polygonVertex(keyboardCursor);
          else if (draft?.points.length >= 3) finishDraft();
        } else if (draft) finishDraft();
        else startDraft(keyboardCursor);
      }
      repaint();
    } else if (event.key === "Escape" && draft) {
      event.preventDefault();
      cancelDraft();
    }
  });

  toolButtons.forEach(button => button.addEventListener("click", () => {
    const shouldOpen = button === brushButton && !paletteOpen;
    text.finish();
    cancelDraft();
    tool = button.dataset.annotationTool;
    if (tool === "freehand") { selected = brushGroupIndex(); renderNotes(); }
    marksVisible = true;
    updateControls();
    setPaletteOpen(shouldOpen);
    repaint();
  }));
  function changeBrushColor(color) {
    cancelDraft();
    brushColor = color;
    selected = brushGroupIndex();
    renderNotes();
    updateControls();
    setPaletteOpen(false, true);
    repaint();
  }
  finishPolygon.addEventListener("click", () => {
    if (draft?.points.length >= 3) { finishDraft(); canvas.focus({ preventScroll: true }); }
  });
  toggle.addEventListener("click", () => {
    text.finish();
    marksVisible = !marksVisible;
    if (!marksVisible) cancelDraft();
    updateControls();
    repaint();
  });
  undo.addEventListener("click", undoLastChange);
  clear.addEventListener("click", () => { text.cancel(); cancelDraft(); save([], -1); });
  editor.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === "Escape" && paletteOpen) {
      event.preventDefault();
      setPaletteOpen(false, true);
      return;
    }
    if (event.key === "Escape" && draft) { event.preventDefault(); cancelDraft(); return; }
    if (event.key === "Escape" && text.isEditing()) { event.preventDefault(); text.cancel(true); return; }
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      dismissPanel(isPanelTarget(document.activeElement));
      return;
    }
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
      else if (!panel.hidden) dismissPanel(isPanelTarget(document.activeElement));
      else close();
    });
    editor.addEventListener("close", () => {
      if (!editor.open) close();
    });
  }
  const resizeObserver = new ResizeObserver(() => { positionPopups(); text.layout(); repaint(); });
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
    document.removeEventListener("pointerdown", dismissOutsidePopups, true);
    dismissPanel();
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
    document.addEventListener("pointerdown", dismissOutsidePopups, true);
    annotations = existing.map(mark => ({ ...mark, label: mark.label || "" }));
    history = [];
    selected = annotations.length ? 0 : -1;
    marksVisible = true;
    ready = false;
    tool = "select";
    brushColor = annotations[selected]?.color ?? EMPTY_ROOM_BRUSH_COLORS[0].id;
    keyboardCursor = null;
    frame.hidden = true;
    loading.hidden = false;
    renderNotes();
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
