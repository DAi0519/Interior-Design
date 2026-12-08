/**
 * [INPUT]: 依赖宿主的可读文案、语义状态和现有文本节点
 * [OUTPUT]: 在原节点更新状态、文本及可选显示，保持实时播报和焦点
 * [POS]: design-system 的行内提示原子，宿主决定何时向辅助技术播报
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export function renderStatusText(element, text, { tone, hidden, detail } = {}) {
  if (element.textContent !== text) element.textContent = text;
  if (tone && element.getAttribute("data-tone") !== tone) element.setAttribute("data-tone", tone);
  if (hidden !== undefined) {
    element.hidden = hidden;
    element.classList.toggle("hidden", hidden);
  }
  if (detail !== undefined) {
    if (detail) element.setAttribute("title", detail);
    else element.removeAttribute("title");
  }
}
