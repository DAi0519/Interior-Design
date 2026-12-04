/**
 * [INPUT]: 依赖空房原图框、绘图画布、共享文字样式与标注上限，以及画板的保存和删除回调。
 * [OUTPUT]: 提供原位新建、编辑、拖动和删除文字，按原图归一化保存左上锚点。
 * [POS]: public 空房标注画板的文字图层，统一工作区和首页弹窗的操作。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { annotationCoordinate, EMPTY_ROOM_ANNOTATION_LIMITS, EMPTY_ROOM_ANNOTATION_STYLE } from "./empty-room-annotation-drawing.js?v=4";

const { textBackground, textForeground, textSizeToShortSide } = EMPTY_ROOM_ANNOTATION_STYLE;
const KEY_DIRECTIONS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function fit(value, size, extent) {
  return Math.max(0, Math.min(value, extent - size));
}

export function bindEmptyRoomTextAnnotations({ frame, canvas, canPlace, onSave, onDelete }) {
  const stage = frame.parentElement;
  const layer = document.createElement("div");
  layer.className = "empty-room-annotation-text-layer";
  stage.style.setProperty("--annotation-text-background", textBackground);
  stage.style.setProperty("--annotation-text-foreground", textForeground);
  frame.append(layer);

  const form = document.createElement("form");
  form.className = "empty-room-annotation-text-editor";
  form.hidden = true;
  form.innerHTML = `
    <textarea rows="2" maxlength="${EMPTY_ROOM_ANNOTATION_LIMITS.maxLabelLength}" aria-label="标注文字" placeholder="输入标注文字"></textarea>
    <div class="empty-room-annotation-text-actions">
      <button type="button" data-annotation-text-delete>删除文字</button>
      <button type="button" data-annotation-text-cancel>取消</button>
      <button type="submit">完成</button>
    </div>`;
  stage.append(form);
  const input = form.querySelector("textarea");
  const remove = form.querySelector("[data-annotation-text-delete]");
  const submit = form.querySelector('[type="submit"]');
  const buttons = new Map();
  let marks = [];
  let edit = null;
  let drag = null;
  let skipClick = false;

  function positionNote(button, point, { width, height }) {
    const x = fit(point.x * width, button.offsetWidth, width);
    const y = fit(point.y * height, button.offsetHeight, height);
    button.style.setProperty("--annotation-text-x", `${100 * x / width}%`);
    button.style.setProperty("--annotation-text-y", `${100 * y / height}%`);
    return { x: annotationCoordinate(x / width), y: annotationCoordinate(y / height) };
  }

  function layout() {
    const bounds = frame.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const shortSide = Math.min(bounds.width, bounds.height);
    layer.style.setProperty("--annotation-text-font", `${Math.max(12, Math.min(22, shortSide * textSizeToShortSide))}px`);
    for (const [index, button] of buttons) {
      if (!button.hidden && drag?.button !== button) positionNote(button, marks[index].points[0], bounds);
    }
    if (edit) {
      const area = stage.getBoundingClientRect();
      const x = fit(bounds.left - area.left + bounds.width * edit.point.x, form.offsetWidth, area.width);
      const y = fit(bounds.top - area.top + bounds.height * edit.point.y, form.offsetHeight, area.height);
      form.style.setProperty("--annotation-text-editor-x", `${x}px`);
      form.style.setProperty("--annotation-text-editor-y", `${y}px`);
    }
  }

  function update(next, { visible, interactive, selected }) {
    if (marks !== next) {
      marks = next;
      for (const [index, button] of buttons) {
        if (marks[index]?.kind === "text") continue;
        button.remove();
        buttons.delete(index);
      }
      marks.forEach((mark, index) => {
        if (mark.kind !== "text") return;
        let button = buttons.get(index);
        if (!button) {
          button = document.createElement("button");
          button.type = "button";
          button.className = "empty-room-annotation-text-note";
          button.dataset.annotationTextIndex = index;
          layer.append(button);
          buttons.set(index, button);
        }
        button.textContent = mark.label;
        button.setAttribute("aria-label", `编辑文字：${mark.label}`);
      });
    }
    const canInteract = visible && interactive;
    layer.hidden = !visible;
    layer.toggleAttribute("data-annotation-text-interactive", canInteract);
    for (const [index, button] of buttons) {
      button.hidden = edit?.index === index;
      button.tabIndex = canInteract ? 0 : -1;
      button.toggleAttribute("data-selected", selected === index);
    }
    layout();
  }

  function closeEditor() {
    const previous = edit;
    if (!previous) return null;
    edit = null;
    form.hidden = true;
    const note = buttons.get(previous.index);
    if (note) note.hidden = false;
    layout();
    return previous;
  }

  function cancel(restoreFocus = false) {
    const previous = closeEditor();
    if (restoreFocus && previous) (buttons.get(previous.index) || canvas).focus({ preventScroll: true });
  }

  function finish(restoreFocus = false) {
    const previous = closeEditor();
    if (!previous) return;
    const { index, point } = previous;
    const label = input.value.trim();
    if (label && label !== marks[index]?.label) onSave(index, { kind: "text", points: [point], label });
    if (restoreFocus) (buttons.get(index) || canvas).focus({ preventScroll: true });
  }

  function openEditor(index, point) {
    if (edit?.index === index && index >= 0) return input.focus({ preventScroll: true });
    finish();
    if (index < 0 && !canPlace()) return;
    edit = { index, point };
    input.value = marks[index]?.label ?? "";
    submit.disabled = !input.value.trim();
    remove.hidden = index < 0;
    form.hidden = false;
    const button = buttons.get(index);
    if (button) button.hidden = true;
    layout();
    input.focus({ preventScroll: true });
  }

  function editNote(index) {
    if (marks[index]?.kind === "text") openEditor(index, marks[index].points[0]);
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    finish(true);
  });
  form.addEventListener("keydown", event => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      cancel(true);
    } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !submit.disabled) {
      event.preventDefault();
      finish(true);
    }
  });
  input.addEventListener("input", () => { submit.disabled = !input.value.trim(); });
  form.querySelector("[data-annotation-text-cancel]").addEventListener("click", () => cancel(true));
  remove.addEventListener("click", () => {
    const previous = closeEditor();
    if (previous?.index >= 0) onDelete(previous.index);
    canvas.focus({ preventScroll: true });
  });

  layer.addEventListener("click", event => {
    const button = event.target.closest("[data-annotation-text-index]");
    if (!button) return;
    if (skipClick && event.detail) { skipClick = false; return; }
    editNote(Number(button.dataset.annotationTextIndex));
  });
  layer.addEventListener("pointerdown", event => {
    const button = event.target.closest("[data-annotation-text-index]");
    if (!button || !event.isPrimary || event.button !== 0 || drag) return;
    finish();
    skipClick = false;
    drag = {
      button, index: Number(button.dataset.annotationTextIndex), pointerId: event.pointerId,
      x: event.clientX, y: event.clientY, left: button.offsetLeft, top: button.offsetTop, point: null,
    };
    button.setPointerCapture(event.pointerId);
  });
  layer.addEventListener("pointermove", event => {
    if (drag?.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.point && Math.hypot(dx, dy) < (event.pointerType === "touch" ? 8 : 3)) return;
    const bounds = frame.getBoundingClientRect();
    drag.point = positionNote(drag.button, { x: (drag.left + dx) / bounds.width, y: (drag.top + dy) / bounds.height }, bounds);
  });
  layer.addEventListener("pointerup", event => {
    if (drag?.pointerId !== event.pointerId) return;
    const { index, point } = drag;
    drag = null;
    if (!point) return;
    skipClick = true;
    onSave(index, { ...marks[index], points: [point] });
  });
  for (const type of ["pointercancel", "lostpointercapture"]) {
    layer.addEventListener(type, event => {
      if (drag?.pointerId !== event.pointerId) return;
      drag = null;
      layout();
    });
  }
  layer.addEventListener("keydown", event => {
    const button = event.target.closest("[data-annotation-text-index]");
    if (!button) return;
    const index = Number(button.dataset.annotationTextIndex);
    const direction = KEY_DIRECTIONS[event.key];
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      onDelete(index);
      canvas.focus({ preventScroll: true });
    } else if (direction) {
      event.preventDefault();
      const bounds = frame.getBoundingClientRect();
      const step = event.shiftKey ? 12 : 2;
      const point = positionNote(button, {
        x: (button.offsetLeft + direction[0] * step) / bounds.width,
        y: (button.offsetTop + direction[1] * step) / bounds.height,
      }, bounds);
      onSave(index, { ...marks[index], points: [point] });
    }
  });

  return { update, layout, place: point => openEditor(-1, point), editNote, finish, cancel, isEditing: () => Boolean(edit) };
}
