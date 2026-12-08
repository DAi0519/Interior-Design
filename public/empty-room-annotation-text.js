/**
 * [INPUT]: 依赖空房原图框、标注边界与锚点、共享文字尺度和排版计算、画板的保存和删除回调。
 * [OUTPUT]: 提供独立文字、区域说明与历史笔迹组说明的编辑、标签避让。
 * [POS]: public 空房标注画板的说明图层，统一工作区和首页弹窗的操作。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { annotationBounds, annotationTextAnchor, emptyRoomAnnotationColor, emptyRoomAnnotationTextFontSize,
  EMPTY_ROOM_ANNOTATION_LIMITS, EMPTY_ROOM_ANNOTATION_STYLE, EMPTY_ROOM_BRUSH_COLORS, moveAnnotation } from "./empty-room-annotation-drawing.js?v=12";
import { annotationLabelLeader, placeAnnotationLabel } from "./empty-room-annotation-layout.js?v=1";
import { createIcon } from "./design-system/icons.js";
import { createIndexedChip, renderIndexedChip } from "./design-system/indexed-chip.js";

const { textBackground, textForeground, textPaddingX, textPaddingY } = EMPTY_ROOM_ANNOTATION_STYLE;
const KEY_DIRECTIONS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const SVG_NS = "http://www.w3.org/2000/svg";
const NOTE_GAP = 6;
const TOUCH_NOTE_GAP = 18;
const CARD_EDGE = 8;
const CARD_WIDTH = 256;
const CARD_MIN_IMAGE_WIDTH = 220;
const CARD_MIN_IMAGE_HEIGHT = 160;
let cardId = 0;

function leaderPath(doc, anchor, tip, color) {
  const group = doc.createElementNS(SVG_NS, "g");
  const line = doc.createElementNS(SVG_NS, "path");
  line.setAttribute("d", `M${anchor.x},${anchor.y} L${tip.x},${tip.y}`);
  line.setAttribute("stroke", textBackground);
  line.setAttribute("stroke-width", "4");
  const stroke = line.cloneNode();
  stroke.setAttribute("stroke", color);
  stroke.setAttribute("stroke-width", "1.5");
  const point = doc.createElementNS(SVG_NS, "circle");
  point.setAttribute("cx", anchor.x);
  point.setAttribute("cy", anchor.y);
  point.setAttribute("r", "2.5");
  point.setAttribute("fill", color);
  point.setAttribute("stroke", textBackground);
  group.append(line, stroke, point);
  return group;
}

function isRegion(mark) {
  return mark?.kind === "rectangle" || mark?.kind === "polygon";
}

function descriptionType(mark) {
  if (mark.kind === "freehand") {
    const color = EMPTY_ROOM_BRUSH_COLORS.find(({ id }) => id === mark.color)?.label ?? "";
    return `${color}笔迹`;
  }
  return isRegion(mark) ? "区域" : "标注";
}

function createNoteCard(doc) {
  const card = doc.createElement("section");
  const titleId = `empty-room-annotation-note-title-${++cardId}`;
  card.id = `empty-room-annotation-note-${cardId}`;
  card.className = "empty-room-annotation-text-card ds-modal-surface";
  card.hidden = true;
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-labelledby", titleId);
  card.innerHTML = `
    <div class="empty-room-annotation-text-card-heading">
      <h3 id="${titleId}"></h3>
      <button type="button" class="empty-room-annotation-note-close" aria-label="取消编辑"></button>
    </div>
    <form class="empty-room-annotation-text-card-form">
      <label class="form-input-label"><span>设计要求</span>
        <textarea class="form-textarea empty-room-annotation-text-entry" rows="2" autocomplete="off"
          enterkeyhint="done" maxlength="${EMPTY_ROOM_ANNOTATION_LIMITS.maxLabelLength}" placeholder="例如在这里放一张书桌" required></textarea>
      </label>
      <div class="empty-room-annotation-text-card-actions">
        <button type="button" class="empty-room-annotation-note-clear" hidden>移除说明</button>
        <button type="submit" class="primary-button empty-room-annotation-note-done">完成</button>
      </div>
    </form>`;
  const close = card.querySelector(".empty-room-annotation-note-close");
  close.append(createIcon(doc, "close"));
  return { card, close, title: card.querySelector("h3"), form: card.querySelector("form"), input: card.querySelector("textarea"),
    clear: card.querySelector(".empty-room-annotation-note-clear"), done: card.querySelector("[type=submit]") };
}

function placeNoteCard(card, stage, image, anchor) {
  const stageBounds = stage.getBoundingClientRect();
  const views = image.width >= CARD_MIN_IMAGE_WIDTH && image.height >= CARD_MIN_IMAGE_HEIGHT ? [image, stageBounds] : [stageBounds];
  for (const view of views) {
    const bounds = { width: Math.max(1, view.width - CARD_EDGE * 2), height: Math.max(1, view.height - CARD_EDGE * 2) };
    card.style.setProperty("--annotation-note-card-width", `${Math.min(CARD_WIDTH, bounds.width)}px`);
    card.style.setProperty("--annotation-note-card-height", `${bounds.height}px`);
    const { width, height } = card.getBoundingClientRect();
    const left = view.left + CARD_EDGE;
    const top = view.top + CARD_EDGE;
    const x = anchor.left - left;
    const y = anchor.top - top;
    const right = x + anchor.width + NOTE_GAP;
    const bottom = y + anchor.height + NOTE_GAP;
    const above = y - height - NOTE_GAP;
    const beside = x - width - NOTE_GAP;
    const options = [{ x: right, y, fits: right + width <= bounds.width }, { x: beside, y, fits: beside >= 0 },
      { x, y: bottom, fits: bottom + height <= bounds.height }, { x, y: above, fits: above >= 0 }];
    const openSpace = options.find(option => option.fits);
    if (!openSpace && view !== stageBounds) continue;
    const position = openSpace ?? options[y < bounds.height / 2 ? 2 : 3];
    const box = placeAnnotationLabel({ ...position, width, height }, bounds, []);
    card.style.left = `${box.x + left - stageBounds.left}px`;
    card.style.top = `${box.y + top - stageBounds.top}px`;
    return;
  }
}

export function bindEmptyRoomTextAnnotations({ frame, canvas, canPlace, onSave, onDelete }) {
  const doc = frame.ownerDocument;
  const stage = frame.parentElement;
  const layer = doc.createElement("div");
  layer.className = "empty-room-annotation-text-layer";
  layer.style.setProperty("--annotation-text-padding-x", `${textPaddingX}em`);
  layer.style.setProperty("--annotation-text-padding-y", `${textPaddingY}em`);
  const leaders = doc.createElementNS(SVG_NS, "svg");
  leaders.classList.add("empty-room-annotation-text-leaders");
  leaders.setAttribute("aria-hidden", "true");
  leaders.setAttribute("stroke-linecap", "round");

  layer.append(leaders);
  frame.append(layer);
  const { card, title, input, form, clear, close, done } = createNoteCard(doc);
  const inputLabel = form.querySelector("label > span");
  stage.append(card);
  const markers = new Map();
  const coarsePointer = doc.defaultView.matchMedia("(any-pointer: coarse)");
  let marks = [];
  let view = {};
  let editing = null;

  function layout(preview) {
    const bounds = frame.getBoundingClientRect();
    const { width, height } = bounds;
    if (layer.hidden || !width || !height) return;
    const fontSize = emptyRoomAnnotationTextFontSize(Math.min(width, height));
    layer.style.setProperty("--annotation-text-font-size", `${fontSize}px`);
    const visible = [];
    for (const [index, marker] of markers) {
      if (marker.hidden) continue;
      const mark = preview?.index === index ? preview.mark : marks[index];
      if (mark.kind !== "text") {
        const { left, right } = annotationBounds(mark);
        marker.style.setProperty("--annotation-region-width", `${(right - left) * width}px`);
      }
      visible.push({ index, marker, mark });
    }
    const placed = [];
    const lines = [];
    const gap = coarsePointer.matches ? TOUCH_NOTE_GAP : NOTE_GAP;
    const sizes = visible.map(({ marker }) => marker.getBoundingClientRect());

    for (const [slot, { index, marker, mark }] of visible.entries()) {
      const point = annotationTextAnchor(mark);
      const anchor = { x: point.x * width, y: point.y * height };
      const size = sizes[slot];
      const standalone = mark.kind === "text";
      const box = placeAnnotationLabel({ width: size.width, height: size.height,
        x: standalone ? anchor.x : anchor.x - size.width / 2,
        y: standalone ? anchor.y : anchor.y - size.height / 2 }, bounds, placed, gap);
      placed.push(box);
      marker.style.setProperty("--annotation-text-x", `${box.x}px`);
      marker.style.setProperty("--annotation-text-y", `${box.y}px`);
      const tip = annotationLabelLeader(anchor, box);
      if (tip) lines.push(leaderPath(doc, anchor, tip, standalone ? textForeground
        : emptyRoomAnnotationColor(index, mark.lineColor ?? mark.color)));
    }
    const markerAnchor = markers.get(editing?.index);
    if (editing?.point) {
      const x = editing.point.x * width;
      const y = editing.point.y * height;
      const point = doc.createElementNS(SVG_NS, "circle");
      point.setAttribute("cx", x);
      point.setAttribute("cy", y);
      point.setAttribute("r", "3");
      point.setAttribute("fill", textForeground);
      point.setAttribute("stroke", textBackground);
      lines.push(point);
      placeNoteCard(card, stage, bounds, { left: bounds.left + x, top: bounds.top + y, width: 0, height: 0 });
    } else if (markerAnchor) {
      placeNoteCard(card, stage, bounds, markerAnchor.getBoundingClientRect());
    } else if (editing && marks[editing.index]) {
      const point = annotationTextAnchor(marks[editing.index]);
      placeNoteCard(card, stage, bounds, { left: bounds.left + point.x * width, top: bounds.top + point.y * height, width: 0, height: 0 });
    }
    leaders.setAttribute("viewBox", `0 0 ${width} ${height}`);
    leaders.replaceChildren(...lines);
  }

  function createMarker(index) {
    const marker = createIndexedChip(doc, { interactive: true });
    marker.classList.add("empty-room-annotation-text-marker");
    const button = marker.firstElementChild;
    button.classList.add("empty-room-annotation-text-note");
    button.dataset.annotationTextIndex = index;
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-controls", card.id);
    layer.append(marker);
    markers.set(index, marker);
    return marker;
  }

  function renderMarkers() {
    const { visible, interactive, selected } = view;
    layer.hidden = !visible;
    layer.toggleAttribute("data-annotation-text-interactive", Boolean(visible && interactive));
    for (const [index, marker] of markers) {
      if (marks[index]?.label) continue;
      marker.remove();
      markers.delete(index);
    }
    marks.forEach((mark, index) => {
      if (!mark.label) return;
      const marker = markers.get(index) || createMarker(index);
      const button = marker.firstElementChild;
      const active = selected === index;
      const open = editing?.index === index;
      const standalone = mark.kind === "text";
      marker.hidden = !visible;
      marker.toggleAttribute("data-standalone-text", standalone);
      marker.toggleAttribute("data-selected", active || open);
      renderIndexedChip(marker, { index: "", label: mark.label,
        labelAction: standalone ? `编辑文字 ${mark.label}` : `编辑${descriptionType(mark)}说明 ${mark.label}` });
      button.removeAttribute("title");
      button.setAttribute("aria-expanded", String(open));
      button.tabIndex = visible && interactive && !marker.hidden ? 0 : -1;
    });
    layout();
  }

  function update(next, options) {
    marks = next;
    view = options;
    renderMarkers();
  }

  function restoreFocus(index) {
    const marker = markers.get(index);
    (view.interactive && marker && !marker.hidden ? marker.firstElementChild : canvas).focus({ preventScroll: true });
  }

  function closeEditor() {
    const previous = editing;
    if (!previous) return null;
    editing = null;
    card.hidden = true;
    renderMarkers();
    return previous;
  }

  function cancel(restore = false) {
    const previous = closeEditor();
    if (restore && previous) restoreFocus(previous.index);
  }

  function finish(restore = false) {
    const previous = closeEditor();
    if (!previous) return;
    const { index, point } = previous;
    const label = input.value.trim();
    const mark = marks[index];
    if (label) {
      if (point && canPlace()) onSave(-1, { kind: "text", points: [point], label });
      else if (mark && label !== mark.label) onSave(index, { ...mark, label });
    }
    if (restore) restoreFocus(index);
  }

  function openEditor(index, point = null) {
    if (!view.visible || !point && !marks[index]) return;
    if (!point && editing?.index === index) return input.focus({ preventScroll: true });
    finish();
    if (point && !canPlace()) return;
    const mark = marks[index];
    editing = { index, point };
    const standalone = Boolean(point) || mark.kind === "text";
    title.textContent = standalone ? "文字标注" : `${descriptionType(mark)}说明`;
    inputLabel.textContent = standalone ? "文字" : "设计要求";
    input.placeholder = standalone ? "输入标注文字" : "例如在这里放一张书桌";
    input.value = mark?.label ?? "";
    done.disabled = !input.value.trim();
    clear.hidden = standalone;
    clear.textContent = mark?.label ? "移除说明" : "跳过";
    card.hidden = false;
    renderMarkers();
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
  }

  input.addEventListener("input", () => { done.disabled = !input.value.trim(); });
  card.addEventListener("keydown", event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      cancel(true);
    } else if (event.target === input && event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!done.disabled) finish(true);
    }
  });
  card.addEventListener("focusout", event => {
    if (!card.contains(event.relatedTarget)) finish();
  });
  form.addEventListener("submit", event => { event.preventDefault(); finish(true); });
  close.addEventListener("click", () => cancel(true));
  clear.addEventListener("click", () => {
    const previous = closeEditor();
    if (!previous) return;
    const { index } = previous;
    const mark = marks[index];
    if (mark?.label) onSave(index, { ...mark, label: "" });
    restoreFocus(index);
  });

  layer.addEventListener("click", event => {
    const button = event.target.closest("[data-annotation-text-index]");
    if (button) openEditor(Number(button.dataset.annotationTextIndex));
  });
  layer.addEventListener("keydown", event => {
    const button = event.target.closest("[data-annotation-text-index]");
    if (!button || !view.interactive) return;
    const index = Number(button.dataset.annotationTextIndex);
    const mark = marks[index];
    // --- 历史笔迹组的说明只作文字编辑入口，逐笔操作由画布处理 ---
    if (!mark || mark.strokes) return;
    const direction = KEY_DIRECTIONS[event.key];
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      onDelete(index);
      canvas.focus({ preventScroll: true });
    } else if (direction) {
      event.preventDefault();
      const bounds = frame.getBoundingClientRect();
      const step = event.shiftKey ? 12 : 2;
      const next = moveAnnotation(mark, direction[0] * step / bounds.width, direction[1] * step / bounds.height);
      if (next !== mark) onSave(index, next);
    }
  });

  const noteBounds = index => markers.get(index)?.firstElementChild.getBoundingClientRect();
  function openRegion(index) {
    if (isRegion(marks[index])) openEditor(index);
  }
  return { update, layout, noteBounds, place: point => openEditor(-1, point), openRegion, finish, cancel, isEditing: () => Boolean(editing) };
}
