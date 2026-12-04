/**
 * [INPUT]: 依赖共享空房画笔色板、宽度范围和底部工具条的画笔入口。
 * [OUTPUT]: 提供色板与粗细滑块、选色归焦、键盘浏览和当前宽度预览。
 * [POS]: public 空房标注画板的画笔设置浮层，分别交给画板管理选色、显示和绘制。
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { EMPTY_ROOM_BRUSH_COLORS, EMPTY_ROOM_BRUSH_WIDTH } from "./empty-room-annotation-drawing.js?v=5";

export function emptyRoomBrushSettingsMarkup(id) {
  const { min, max, step, default: initial } = EMPTY_ROOM_BRUSH_WIDTH;
  return `
    <p class="empty-room-annotation-sr-only" id="${id}BrushHelp">同色笔触共用一条标注。粗细只应用于接下来画的笔触。</p>
    <div class="canvas-toolbar empty-room-annotation-palette" id="${id}BrushPalette" data-annotation-palette role="group" aria-label="画笔设置" aria-describedby="${id}BrushHelp" hidden>
      <div class="canvas-toolbar-group" role="group" aria-label="画笔颜色">
        ${EMPTY_ROOM_BRUSH_COLORS.map(({ id, label }) => `<button type="button" class="canvas-toolbar-button canvas-toolbar-icon" data-annotation-brush-color="${id}" aria-label="${label}" aria-pressed="false"><span class="empty-room-annotation-swatch" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="m4 8 2.5 2.5L12 5"/></svg></span></button>`).join("")}
      </div>
      <label class="empty-room-annotation-brush-width">
        <span>粗细</span>
        <input type="range" data-annotation-brush-width min="${min * 100}" max="${max * 100}" step="${step * 100}" value="${initial * 100}">
        <span class="empty-room-annotation-brush-width-preview" aria-hidden="true"></span>
      </label>
    </div>`;
}

export function bindEmptyRoomBrushSettings({ palette, brushButton, description, onColor, onLeave }) {
  const buttons = [...palette.querySelectorAll("[data-annotation-brush-color]")];
  const range = palette.querySelector("[data-annotation-brush-width]");
  const tooltip = brushButton.querySelector(".canvas-toolbar-label");
  const width = () => range.valueAsNumber / 100;
  let activeColor;

  function updateColor(id) {
    if (activeColor === id) return;
    activeColor = id;
    const color = EMPTY_ROOM_BRUSH_COLORS.find(entry => entry.id === id) ?? EMPTY_ROOM_BRUSH_COLORS[0];
    brushButton.style.setProperty("--annotation-brush-color", color.hex);
    palette.style.setProperty("--annotation-brush-color", color.hex);
    description.textContent = `当前颜色为${color.label}`;
    tooltip.textContent = `涂色 · ${color.label}`;
    buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.annotationBrushColor === id)));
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
    if (!palette.contains(event.relatedTarget) && event.relatedTarget !== brushButton) onLeave();
  }

  palette.addEventListener("focusout", dismissOnBlur);
  brushButton.addEventListener("focusout", dismissOnBlur);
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
  return { width, updateColor, focusColor };
}
