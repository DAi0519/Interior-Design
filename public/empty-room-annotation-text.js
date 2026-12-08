/**
 * [INPUT]: 依赖空房原图框、标注锚点和共享排版计算，以及画板的保存和删除回调。
 * [OUTPUT]: 提供标签避让与引线、原位输入、失焦保存和键盘操作。
 * [POS]: public 空房标注画板的文字图层，统一工作区和首页弹窗的操作。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { annotationBounds, annotationTextAnchor, emptyRoomAnnotationColor, EMPTY_ROOM_ANNOTATION_LIMITS, EMPTY_ROOM_ANNOTATION_STYLE,
  moveAnnotation } from "./empty-room-annotation-drawing.js?v=10";
import { annotationLabelLeader, placeAnnotationLabel } from "./empty-room-annotation-layout.js?v=1";

const { textBackground, textForeground, textSizeToShortSide } = EMPTY_ROOM_ANNOTATION_STYLE;
const KEY_DIRECTIONS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const SVG_NS = "http://www.w3.org/2000/svg";
const NOTE_GAP = 6;
const TOUCH_NOTE_GAP = 18;

function leaderPath(anchor, tip, color) {
  const group = document.createElementNS(SVG_NS, "g");
  const line = document.createElementNS(SVG_NS, "path");
  line.setAttribute("d", `M${anchor.x},${anchor.y} L${tip.x},${tip.y}`);
  line.setAttribute("stroke", textBackground);
  line.setAttribute("stroke-width", "4");
  const stroke = line.cloneNode();
  stroke.setAttribute("stroke", color);
  stroke.setAttribute("stroke-width", "1.5");
  const point = document.createElementNS(SVG_NS, "circle");
  point.setAttribute("cx", anchor.x);
  point.setAttribute("cy", anchor.y);
  point.setAttribute("r", "2.5");
  point.setAttribute("fill", color);
  point.setAttribute("stroke", textBackground);
  group.append(line, stroke, point);
  return group;
}

export function bindEmptyRoomTextAnnotations({ frame, canvas, canPlace, onSave, onDelete }) {
  const layer = document.createElement("div");
  layer.className = "empty-room-annotation-text-layer";
  layer.style.setProperty("--annotation-text-background", textBackground);
  layer.style.setProperty("--annotation-text-foreground", textForeground);
  frame.append(layer);

  const leaders = document.createElementNS(SVG_NS, "svg");
  leaders.classList.add("empty-room-annotation-text-leaders");
  leaders.setAttribute("aria-hidden", "true");
  leaders.setAttribute("stroke-linecap", "round");
  layer.append(leaders);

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
  const coarsePointer = window.matchMedia("(any-pointer: coarse)");
  let marks = [];
  let edit = null;

  function layout(preview) {
    const bounds = frame.getBoundingClientRect();
    const { width, height } = bounds;
    if (layer.hidden || !width || !height) return;
    const shortSide = Math.min(width, height);
    layer.style.setProperty("--annotation-text-font", `${Math.max(12, Math.min(22, shortSide * textSizeToShortSide))}px`);
    const visible = [...buttons].filter(([, button]) => !button.hidden);
    // --- 正在编辑的文字占住当前位置，已有正文优先于「添加说明」 ---
    visible.sort(([first], [second]) => Number(!marks[first].label) - Number(!marks[second].label));
    if (edit) visible.unshift([edit.index, input]);

    const gap = coarsePointer.matches ? TOUCH_NOTE_GAP : NOTE_GAP;
    const boxes = [];
    const lines = [];
    const entries = visible.map(([index, element]) => {
      const mark = preview?.index === index ? preview.mark : marks[index];
      const centered = mark && mark.kind !== "text";
      if (centered && element !== input) {
        const { left, right } = annotationBounds(mark);
        element.style.setProperty("--annotation-region-width", `${(right - left) * width}px`);
      }
      return { index, element, mark, centered };
    });
    const sizes = entries.map(({ element }) => element.getBoundingClientRect());
    for (const [slot, { index, element, mark, centered }] of entries.entries()) {
      const size = sizes[slot];
      const point = mark ? annotationTextAnchor(mark) : edit.point;
      const anchor = { x: point.x * width, y: point.y * height };
      const natural = placeAnnotationLabel({ width: size.width, height: size.height,
        x: anchor.x - (centered ? size.width / 2 : 0), y: anchor.y - (centered ? size.height / 2 : 0) }, bounds, []);
      const origin = element === input ? edit.origin : null;
      const position = placeAnnotationLabel(origin ? { ...natural, x: origin.x * width, y: origin.y * height } : natural, bounds, boxes, gap);
      boxes.push(position);
      element.style.setProperty("--annotation-text-x", `${100 * position.x / width}%`);
      element.style.setProperty("--annotation-text-y", `${100 * position.y / height}%`);
      if (Math.hypot(position.x - natural.x, position.y - natural.y) <= 1) continue;
      const tip = annotationLabelLeader(anchor, position);
      if (tip) lines.push(leaderPath(anchor, tip, centered ? emptyRoomAnnotationColor(index, mark.lineColor ?? mark.color) : textForeground));
    }
    leaders.setAttribute("viewBox", `0 0 ${width} ${height}`);
    leaders.replaceChildren(...lines);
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
    const bounds = frame.getBoundingClientRect();
    const note = buttons.get(index)?.getBoundingClientRect();
    const origin = note && bounds.width && bounds.height
      ? { x: (note.left - bounds.left) / bounds.width, y: (note.top - bounds.top) / bounds.height } : null;
    const previousIndex = edit?.index;
    if (finish() && previousIndex < index) index -= 1;
    if (index < 0 && !canPlace()) return;
    const button = buttons.get(index);
    const isRegion = marks[index]?.kind !== "text" && index >= 0;
    edit = { index, point, origin };
    input.value = marks[index]?.label ?? "";
    input.setAttribute("aria-label", isRegion ? "区域说明" : "标注文字");
    input.toggleAttribute("data-centered", isRegion);
    input.style.setProperty("--annotation-text-entry-width", note ? `${note.width}px` : "8em");
    input.hidden = false;
    if (button) button.hidden = true;
    layout();
    input.focus({ preventScroll: true });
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
  input.addEventListener("input", () => layout());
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
      const next = moveAnnotation(mark, dx / bounds.width, dy / bounds.height);
      if (next !== mark) onSave(index, next);
    }
  });

  const noteBounds = index => buttons.get(index)?.getBoundingClientRect();
  return { update, layout, noteBounds, place: point => openEditor(-1, point), finish, cancel, isEditing: () => Boolean(edit) };
}
