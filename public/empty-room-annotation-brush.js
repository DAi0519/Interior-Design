/**
 * [INPUT]: 依赖共享工具栏按钮与选中勾号、空房画笔色板和宽度范围。
 * [OUTPUT]: 提供画线与画笔共用色板、键盘浏览及适中起始笔径的粗细预览。
 * [POS]: public 空房画板的颜色浮层，由画板管理对应工具和归焦。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { EMPTY_ROOM_BRUSH_COLORS, EMPTY_ROOM_BRUSH_WIDTH } from "./empty-room-annotation-drawing.js?v=9";
import { canvasToolbarButtonMarkup, canvasToolbarGroupMarkup, updateCanvasToolbarButton } from "./design-system/canvas-toolbar.js";
import { iconHref } from "./design-system/icons.js";

const swatch = `<span class="empty-room-annotation-swatch" aria-hidden="true"><svg><use href="${iconHref("check")}"></use></svg></span>`;

export function emptyRoomAnnotationPaletteMarkup(id) {
  const { min, max, step, default: defaultWidth } = EMPTY_ROOM_BRUSH_WIDTH;
  return `
    <p class="empty-room-annotation-sr-only" id="${id}BrushHelp">同色笔触共用一条标注。粗细只应用于接下来画的笔触。</p>
    <div class="canvas-toolbar empty-room-annotation-palette" id="${id}ColorPalette" data-annotation-palette role="group" aria-label="画笔设置" aria-describedby="${id}BrushHelp" hidden>
      ${canvasToolbarGroupMarkup("颜色", EMPTY_ROOM_BRUSH_COLORS.map(({ id, label }) => canvasToolbarButtonMarkup({
        label, content: swatch, pressed: false, attributes: { "data-annotation-brush-color": id },
      })).join(""))}
      <label class="empty-room-annotation-brush-width">
        <span>粗细</span>
        <input class="form-range" type="range" data-annotation-brush-width min="${min * 100}" max="${max * 100}" step="${step * 100}" value="${defaultWidth * 100}">
        <span class="empty-room-annotation-brush-width-preview" aria-hidden="true"></span>
      </label>
    </div>`;
}

export function bindEmptyRoomAnnotationPalette({ palette, triggers, onColor, onLeave }) {
  const buttons = [...palette.querySelectorAll("[data-annotation-brush-color]")];
  const range = palette.querySelector("[data-annotation-brush-width]");
  const brushHelp = palette.getAttribute("aria-describedby");
  const width = () => range.valueAsNumber / 100;

  function show(tool, color) {
    const brush = tool === "freehand";
    palette.setAttribute("aria-label", brush ? "画笔设置" : "线条颜色");
    if (brush) palette.setAttribute("aria-describedby", brushHelp);
    else palette.removeAttribute("aria-describedby");
    range.closest("label").hidden = !brush;
    palette.style.setProperty("--annotation-brush-color", color.hex);
    buttons.forEach(button => updateCanvasToolbarButton(button, { pressed: button.dataset.annotationBrushColor === color.id }));
  }

  function updateWidthPreview() {
    palette.style.setProperty("--annotation-brush-preview-size", `${Math.max(3, width() * 200)}px`);
    range.setAttribute("aria-valuetext", `原图短边的 ${range.value}%`);
  }

  buttons.forEach((button, index) => {
    button.style.setProperty("--annotation-brush-color", EMPTY_ROOM_BRUSH_COLORS[index].hex);
    button.addEventListener("click", () => onColor(button.dataset.annotationBrushColor));
  });
  range.addEventListener("input", updateWidthPreview);
  updateWidthPreview();

  function dismissOnBlur(event) {
    if (!palette.contains(event.relatedTarget)) onLeave(event.relatedTarget);
  }

  palette.addEventListener("focusout", dismissOnBlur);
  for (const trigger of triggers) trigger.addEventListener("focusout", dismissOnBlur);
  palette.addEventListener("keydown", event => {
    const index = buttons.indexOf(event.target);
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (index < 0 || step === undefined) return;
    event.preventDefault();
    buttons[(index + step + buttons.length) % buttons.length].focus({ preventScroll: true });
  });
  function focusColor(id) {
    buttons.find(button => button.dataset.annotationBrushColor === id)?.focus({ preventScroll: true });
  }
  return { width, show, focusColor };
}
