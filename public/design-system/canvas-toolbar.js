/**
 * [INPUT]: 依赖工具名称、作者提供的图标及状态和原生按钮
 * [OUTPUT]: 生成具名图标按钮、工具组和工具状态更新
 * [POS]: design-system 的画板操作原子，供独立画布和既有模板组合
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escape = value => String(value).replace(/[&<>"]/g, character => ESCAPES[character]);

function updateAttribute(element, name, value) {
  if (value === undefined) return;
  const text = String(value);
  if (element.getAttribute(name) !== text) element.setAttribute(name, text);
}

export function canvasToolbarButtonMarkup({
  label, iconHref, content = "", title, hint, pressed, disabled = false, hidden = false, attributes = {},
}) {
  const extra = Object.entries(attributes)
    .filter(([key]) => /^(?:id|(?:aria|data)-[a-z0-9-]+)$/.test(key) && key !== "aria-label" && key !== "aria-pressed")
    .map(([key, value]) => ` ${key}="${escape(value)}"`).join("");
  const pressedAttribute = pressed === undefined ? "" : ` aria-pressed="${Boolean(pressed)}"`;
  const titleAttribute = title === undefined ? "" : ` title="${escape(title)}"`;
  const icon = iconHref ? `<svg aria-hidden="true"><use href="${escape(iconHref)}"></use></svg>` : "";
  const caption = hint === undefined ? "" : `<span class="canvas-toolbar-label" aria-hidden="true">${escape(hint)}</span>`;
  return `<button type="button" class="canvas-toolbar-button canvas-toolbar-icon"${extra} aria-label="${escape(label)}"${pressedAttribute}${titleAttribute}${disabled ? " disabled" : ""}${hidden ? " hidden" : ""}>${icon}${content}${caption}</button>`;
}

export function canvasToolbarGroupMarkup(label, content) {
  return `<div class="canvas-toolbar-group" role="group" aria-label="${escape(label)}">${content}</div>`;
}

export function createCanvasToolbarGroup(document, label) {
  const group = document.createElement("div");
  group.className = "canvas-toolbar-group";
  if (label) {
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", label);
  }
  return group;
}

export function updateCanvasToolbarButton(button, { pressed, disabled, hidden, label, hint, title, expanded } = {}) {
  if (disabled !== undefined && button.disabled !== disabled) button.disabled = disabled;
  if (hidden !== undefined && button.hidden !== hidden) button.hidden = hidden;
  updateAttribute(button, "aria-pressed", pressed);
  updateAttribute(button, "aria-expanded", expanded);
  updateAttribute(button, "aria-label", label);
  if (title !== undefined && button.title !== title) button.title = title;
  if (hint !== undefined) {
    const caption = button.querySelector(".canvas-toolbar-label");
    if (caption && caption.textContent !== hint) caption.textContent = hint;
  }
}
