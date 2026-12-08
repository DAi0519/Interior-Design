/**
 * [INPUT]: 依赖实时状态节点、显示时间与可选的当前工作区容器
 * [OUTPUT]: 提供统一样式的短提示、场景定位以及对单次提示的取消
 * [POS]: 主工作台、AI 渲染台与横评共用的即时提示行为
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export function bindToast(node, { duration = 3200, host } = {}) {
  const page = node.ownerDocument?.defaultView ?? globalThis;
  const defaultParent = node.parentNode;
  let timer;
  let sequence = 0;
  node.classList.add("ds-toast");

  function setVisible(visible) {
    node.hidden = !visible;
    node.classList.toggle("hidden", !visible);
  }

  return (message) => {
    page.clearTimeout(timer);
    const current = ++sequence;
    if (!message) {
      setVisible(false);
      return;
    }
    const target = typeof host === "function" ? host() : host;
    if (target) {
      target.classList.add("ds-toast-host");
      if (node.parentNode !== target) target.prepend(node);
    } else if (node.parentNode !== defaultParent) {
      defaultParent?.append(node);
    }
    node.textContent = message;
    setVisible(true);
    function dismiss() {
      if (current !== sequence) return;
      page.clearTimeout(timer);
      setVisible(false);
    }
    timer = page.setTimeout(dismiss, duration);
    return dismiss;
  };
}
