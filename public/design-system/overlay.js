/**
 * [INPUT]: 依赖宿主覆盖层、浏览器指针和原生对话框取消事件、可选退出条件
 * [OUTPUT]: 提供完整遮罩点击、取消门禁、非原生弹层的键盘焦点循环和入口归焦
 * [POS]: design-system 的浮层交互基础，宿主管理打开方式、层内内容及清理
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

function nativeBackdrop(overlay, event) {
  if (event.target !== overlay) return false;
  const { left, right, top, bottom } = overlay.getBoundingClientRect();
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
}

export function bindOverlayDismiss(overlay, {
  dismiss = () => overlay.close(),
  canDismiss = () => true,
  isBackdrop = event => nativeBackdrop(overlay, event),
  manualCancel = false,
} = {}) {
  let pressed = false;
  const reset = () => { pressed = false; };
  const listeners = {
    pointerdown(event) {
      if (event.isPrimary === false) return;
      pressed = event.button === 0 && !event.ctrlKey && !event.defaultPrevented
        && isBackdrop(event) && canDismiss("backdrop", event);
    },
    pointercancel: reset,
    click(event) {
      const complete = pressed && !event.defaultPrevented && isBackdrop(event) && canDismiss("backdrop", event);
      reset();
      if (complete) dismiss();
    },
    cancel(event) {
      if (event.defaultPrevented) return;
      const allowed = canDismiss("escape", event);
      if (!allowed || manualCancel) event.preventDefault();
      if (allowed && manualCancel) dismiss();
    },
    close: reset,
  };
  for (const [type, listener] of Object.entries(listeners)) overlay.addEventListener(type, listener);
  return () => {
    for (const [type, listener] of Object.entries(listeners)) overlay.removeEventListener(type, listener);
    reset();
  };
}

export function restoreOverlayFocus(candidates, { overlay, previous } = {}) {
  if (overlay?.ownerDocument) {
    const { activeElement, body } = overlay.ownerDocument;
    if (activeElement && activeElement !== previous && activeElement !== body && !overlay.contains(activeElement)) return;
  }
  const target = candidates.find(node => node?.isConnected && !node.hidden && !node.disabled
    && node !== node.ownerDocument?.body && !node.closest?.("[inert]") && (node.getClientRects?.().length ?? 1) > 0);
  target?.focus({ preventScroll: true });
}

export function bindModalKeyboard(panel, { isActive, dismiss }) {
  const doc = panel.ownerDocument ?? globalThis.document;
  function keydown(event) {
    if (event.defaultPrevented || event.isComposing || !isActive()) return;
    if (event.key === "Escape") {
      event.preventDefault();
      dismiss();
      return;
    }
    if (event.key !== "Tab") return;
    const stops = [...panel.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")].filter(node =>
      node.tabIndex >= 0 && !node.matches(":disabled") && !node.closest("[inert]") && node.getClientRects().length);
    const active = doc.activeElement;
    const outside = !stops.includes(active);
    const next = event.shiftKey ? stops.at(-1) : stops[0];
    const boundary = event.shiftKey ? stops[0] : stops.at(-1);
    if (!outside && active !== boundary) return;
    event.preventDefault();
    (next ?? panel).focus({ preventScroll: true });
  }
  doc.addEventListener("keydown", keydown);
  return () => doc.removeEventListener("keydown", keydown);
}
