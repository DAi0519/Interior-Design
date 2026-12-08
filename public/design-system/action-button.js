/**
 * [INPUT]: 依赖宿主提供的原生按钮、可选标签槽位和激活事件
 * [OUTPUT]: 提供 bindActionButton，统一就绪、不可执行、运行中的禁用、保焦、点击及快捷键保护
 * [POS]: design-system 的执行动作组件，业务宿主决定文案、阻断原因和恢复动作
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const ACTION_STATES = new Set(["ready", "blocked", "running"]);

export function bindActionButton(button, { label = button, onActivate } = {}) {
  function activate(event) {
    if (button.disabled || button.getAttribute("aria-disabled") === "true") {
      event.preventDefault();
      return;
    }
    return onActivate?.(event);
  }

  button.addEventListener("click", activate);
  return {
    activate,
    update({ state, text, accessibleName }) {
      if (!ACTION_STATES.has(state)) throw new TypeError(`未知执行按钮状态：${state}`);
      const running = state === "running";
      const unavailable = state !== "ready";
      if (text !== undefined && label.textContent !== text) label.textContent = text;
      if (accessibleName !== undefined) button.setAttribute("aria-label", accessibleName);
      button.setAttribute("aria-busy", String(running));
      button.setAttribute("aria-disabled", String(unavailable));
      button.disabled = unavailable && !(running && button.ownerDocument.activeElement === button);
    },
    destroy() {
      button.removeEventListener("click", activate);
    },
  };
}
