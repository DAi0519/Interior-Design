/**
 * [INPUT]: 依赖共享工具栏按钮与图标、视图标签、对应面板以及宿主的切换动作
 * [OUTPUT]: 提供图标视图页签、可访问名称、选中投影和自动或手动激活的键盘切换
 * [POS]: design-system 的画布视图切换组件，宿主继续管理视图内容和业务状态
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { updateCanvasToolbarButton } from "./canvas-toolbar.js";
import { iconHref as sharedIconHref } from "./icons.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const NAVIGATION_KEYS = new Set(["ArrowLeft", "ArrowRight", "Home", "End"]);

export function bindCanvasViewSwitch(root, {
  choices, onSelect, label = "画布视图", activation = "automatic", toolbar = true,
  iconHref = sharedIconHref,
}) {
  const doc = root.ownerDocument;
  root.setAttribute("role", "tablist");
  root.setAttribute("aria-label", label);
  const items = choices.map(({ button: existing, id, ...choice }) => {
    const button = existing ?? doc.createElement("button");
    button.type = "button";
    if (id) button.id = id;
    button.className = toolbar ? "canvas-view-button canvas-toolbar-button canvas-toolbar-icon" : "canvas-view-button";
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", choice.controls);
    const svg = doc.createElementNS(SVG_NS, "svg");
    const symbol = doc.createElementNS(SVG_NS, "use");
    svg.setAttribute("aria-hidden", "true");
    const caption = doc.createElement("span");
    caption.className = "canvas-toolbar-label";
    caption.setAttribute("aria-hidden", "true");
    svg.append(symbol);
    button.replaceChildren(svg, caption);
    if (!existing) root.append(button);
    return { ...choice, button, symbol };
  });
  const enabled = item => !item.button.disabled && !item.button.hidden;
  let selected;

  function updateFocusStop(candidate) {
    const stop = candidate && enabled(candidate) ? candidate : items.find(enabled);
    for (const item of items) {
      const tabIndex = item === stop ? "0" : "-1";
      if (item.button.getAttribute("tabindex") !== tabIndex) item.button.setAttribute("tabindex", tabIndex);
    }
  }

  function select(key) {
    const item = items.find(choice => choice.key === key);
    if (!item || !enabled(item)) return false;
    onSelect(key);
    return true;
  }

  for (const item of items) {
    const { button, key } = item;
    button.addEventListener("click", () => select(key));
    button.addEventListener("focus", () => updateFocusStop(item));
    button.addEventListener("blur", event => {
      if (!root.contains(event.relatedTarget)) updateFocusStop(selected);
    });
    button.addEventListener("keydown", event => {
      if (root.hidden || root.classList.contains("hidden") || event.defaultPrevented
        || event.altKey || event.ctrlKey || event.metaKey || !NAVIGATION_KEYS.has(event.key)) return;
      const available = items.filter(enabled);
      const index = available.indexOf(item);
      if (index < 0) return;
      event.preventDefault();
      const last = available.length - 1;
      const offset = event.key === "ArrowRight" ? 1 : last;
      const next = available[event.key === "Home" ? 0 : event.key === "End" ? last : (index + offset) % available.length];
      if (activation === "automatic" && next !== item) select(next.key);
      updateFocusStop(next);
      next.button.focus({ preventScroll: true });
    });
  }

  return {
    select,
    render(key, options = {}) {
      selected = items.find(item => item.key === key);
      for (const item of items) {
        const { button, symbol } = item;
        const { label = item.label, icon = item.icon, disabled } = options[item.key] ?? {};
        const selection = String(item === selected);
        const href = iconHref(icon);
        if (button.getAttribute("aria-selected") !== selection) button.setAttribute("aria-selected", selection);
        updateCanvasToolbarButton(button, { label, hint: label, disabled, title: toolbar ? undefined : label });
        if (symbol.getAttribute("href") !== href) symbol.setAttribute("href", href);
      }
      const focused = items.find(item => item.button === doc.activeElement && enabled(item));
      updateFocusStop(focused || selected);
    },
  };
}
