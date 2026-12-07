/**
 * [INPUT]: 依赖空房原图框、绘图画布、共享文字样式与标注上限，以及画板的保存和删除回调。
 * [OUTPUT]: 提供紧凑的原位输入、失焦保存、键盘撤回和文字框角上操作的锚点。
 * [POS]: public 空房标注画板的文字图层，统一工作区和首页弹窗的操作。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { annotationCoordinate, annotationTextAnchor, EMPTY_ROOM_ANNOTATION_LIMITS, EMPTY_ROOM_ANNOTATION_STYLE,
  moveAnnotation } from "./empty-room-annotation-drawing.js?v=8";

const { textBackground, textForeground, textSizeToShortSide } = EMPTY_ROOM_ANNOTATION_STYLE;
const KEY_DIRECTIONS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function fit(value, size, extent) {
  return Math.max(0, Math.min(value, extent - size));
}

export function bindEmptyRoomTextAnnotations({ frame, canvas, canPlace, onSave, onDelete }) {
  const layer = document.createElement("div");
  layer.className = "empty-room-annotation-text-layer";
  layer.style.setProperty("--annotation-text-background", textBackground);
  layer.style.setProperty("--annotation-text-foreground", textForeground);
  frame.append(layer);

  const input = document.createElement("textarea");
  input.className = "empty-room-annotation-text-note empty-room-annotation-text-entry";
  input.hidden = true;
  input.rows = 1;
  input.wrap = "off";
  input.maxLength = EMPTY_ROOM_ANNOTATION_LIMITS.maxLabelLength;
  input.spellcheck = false;
  input.setAttribute("autocomplete", "off");
  input.setAttribute("enterkeyhint", "done");
  layer.append(input);
  const buttons = new Map();
  let marks = [];
  let edit = null;

  function positionNote(button, mark, { width, height }) {
    const point = annotationTextAnchor(mark);
    const centered = mark.kind !== "text";
    const x = fit(point.x * width - (centered ? button.offsetWidth / 2 : 0), button.offsetWidth, width);
    const y = fit(point.y * height - (centered ? button.offsetHeight / 2 : 0), button.offsetHeight, height);
    button.style.setProperty("--annotation-text-x", `${100 * x / width}%`);
    button.style.setProperty("--annotation-text-y", `${100 * y / height}%`);
  }

  function layout() {
    const bounds = frame.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const shortSide = Math.min(bounds.width, bounds.height);
    layer.style.setProperty("--annotation-text-font", `${Math.max(12, Math.min(22, shortSide * textSizeToShortSide))}px`);
    for (const [index, button] of buttons) {
      if (!button.hidden) positionNote(button, marks[index], bounds);
    }
    if (edit) positionNote(input, marks[edit.index] || { kind: "text", points: [edit.point] }, bounds);
  }

  function hasNote(mark) {
    return ["text", "rectangle", "polygon", "freehand"].includes(mark?.kind) || Boolean(mark?.label);
  }

  function update(next, { visible, interactive, selected }) {
    if (marks !== next) {
      marks = next;
      for (const [index, button] of buttons) {
        if (hasNote(marks[index])) continue;
        button.remove();
        buttons.delete(index);
      }
      marks.forEach((mark, index) => {
        if (!hasNote(mark)) return;
        let button = buttons.get(index);
        if (!button) {
          button = document.createElement("button");
          button.type = "button";
          button.className = "empty-room-annotation-text-note";
          button.dataset.annotationTextIndex = index;
          button.append(document.createElement("span"));
          layer.append(button);
          buttons.set(index, button);
        }
        button.toggleAttribute("data-annotation-region-note", mark.kind !== "text");
        button.toggleAttribute("data-placeholder", !mark.label);
        const copy = mark.label || "添加说明";
        if (button.firstElementChild.textContent !== copy) button.firstElementChild.textContent = copy;
        button.setAttribute("aria-label", mark.label ? `编辑文字：${mark.label}` : "添加区域说明");
      });
    }
    const canInteract = visible && interactive;
    layer.hidden = !visible;
    layer.toggleAttribute("data-annotation-text-interactive", canInteract);
    for (const [index, button] of buttons) {
      button.hidden = edit?.index === index;
      button.tabIndex = visible && (interactive || marks[index].kind !== "text") ? 0 : -1;
      button.toggleAttribute("data-selected", selected === index);
    }
    layout();
  }

  function closeEditor() {
    const previous = edit;
    if (!previous) return null;
    edit = null;
    input.hidden = true;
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
    const mark = marks[index];
    if (index < 0) {
      if (label) onSave(index, { kind: "text", points: [point], label });
    } else if (mark && label !== mark.label) {
      if (!label && mark.kind === "text") {
        onDelete(index);
        if (restoreFocus) canvas.focus({ preventScroll: true });
        return true;
      }
      onSave(index, { ...mark, label });
    }
    if (restoreFocus) (buttons.get(index) || canvas).focus({ preventScroll: true });
  }

  function openEditor(index, point) {
    if (edit?.index === index && index >= 0) return input.focus({ preventScroll: true });
    finish();
    if (index < 0 && !canPlace()) return;
    const button = buttons.get(index);
    const isRegion = marks[index]?.kind !== "text" && index >= 0;
    edit = { index, point };
    input.value = marks[index]?.label ?? "";
    input.setAttribute("aria-label", isRegion ? "区域说明" : "标注文字");
    input.toggleAttribute("data-centered", isRegion);
    input.style.setProperty("--annotation-text-entry-width", button ? `${button.offsetWidth}px` : "8em");
    input.hidden = false;
    if (button) button.hidden = true;
    layout();
    input.focus({ preventScroll: true });
  }

  function preview(index, mark) {
    const button = buttons.get(index);
    const bounds = frame.getBoundingClientRect();
    if (button && bounds.width && bounds.height) positionNote(button, mark, bounds);
  }

  function moveStandalone(index, left, top) {
    const mark = marks[index];
    const button = buttons.get(index);
    const { width, height } = frame.getBoundingClientRect();
    const point = {
      x: annotationCoordinate(fit(left, button.offsetWidth, width) / width),
      y: annotationCoordinate(fit(top, button.offsetHeight, height) / height),
    };
    return point.x === mark.points[0].x && point.y === mark.points[0].y ? mark : { ...mark, points: [point] };
  }

  input.addEventListener("keydown", event => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      cancel(true);
    } else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      finish(true);
    }
  });
  input.addEventListener("input", layout);
  input.addEventListener("blur", () => finish());

  layer.addEventListener("click", event => {
    const button = event.target.closest("[data-annotation-text-index]");
    if (!button) return;
    const index = Number(button.dataset.annotationTextIndex);
    openEditor(index, annotationTextAnchor(marks[index]));
  });
  layer.addEventListener("keydown", event => {
    const button = event.target.closest("[data-annotation-text-index]");
    if (!button || !layer.hasAttribute("data-annotation-text-interactive")) return;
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
      const mark = marks[index];
      const dx = direction[0] * step;
      const dy = direction[1] * step;
      const next = mark.kind === "text" ? moveStandalone(index, button.offsetLeft + dx, button.offsetTop + dy)
        : moveAnnotation(mark, dx / bounds.width, dy / bounds.height);
      if (next !== mark) onSave(index, next);
    }
  });

  const noteBounds = index => buttons.get(index)?.getBoundingClientRect();
  return { update, layout, preview, moveStandalone, noteBounds, place: point => openEditor(-1, point), finish, cancel, isEditing: () => Boolean(edit) };
}
