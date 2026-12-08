/**
 * [INPUT]: 依赖原生刷新按钮和宿主提供的异步刷新操作
 * [OUTPUT]: 提供刷新互斥、忙碌反馈和键盘保焦
 * [POS]: 参数分区和配置刷新入口共用的交互状态
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export function setRefreshButtonBusy(button, busy, { unavailable = false } = {}) {
  const blocked = busy || unavailable;
  button.disabled = unavailable || (busy && button.ownerDocument?.activeElement !== button);
  button.setAttribute("aria-busy", String(busy));
  button.setAttribute("aria-disabled", String(blocked));
}

export function createRefreshAction(run, setBusy) {
  let pending = false;
  return async (...args) => {
    if (pending) return;
    pending = true;
    try {
      setBusy(true);
      return await run(...args);
    } finally {
      pending = false;
      setBusy(false);
    }
  };
}
