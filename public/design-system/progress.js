/**
 * [INPUT]: 依赖宿主提供的进度数值、上限与可访问名称
 * [OUTPUT]: 创建轻量进度轨道，并统一原生或自定义进度条的数值投影
 * [POS]: design-system 的进度原子，可独立用于上传、安装和任务反馈
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export function createProgressBar(doc, { label } = {}) {
  const element = doc.createElement("div");
  const fill = doc.createElement("span");
  element.className = "ds-progress";
  fill.className = "ds-progress-fill";
  element.setAttribute("role", "progressbar");
  if (label) element.setAttribute("aria-label", label);
  fill.setAttribute("aria-hidden", "true");
  element.append(fill);
  return { element, fill };
}

export function renderProgress(element, { fill, value, total = 100, valueText } = {}) {
  const max = Number.isFinite(total) && total > 0 ? total : 0;
  const current = max && Number.isFinite(value) ? Math.min(Math.max(value, 0), max) : null;
  if (fill) {
    fill.style.transform = `scaleX(${current === null ? 0 : current / max})`;
    element.setAttribute("aria-valuemin", "0");
    element.setAttribute("aria-valuemax", String(max || 1));
    if (current === null) element.removeAttribute("aria-valuenow");
    else element.setAttribute("aria-valuenow", String(current));
  } else {
    element.max = max || 1;
    if (current === null) element.removeAttribute("value");
    else element.value = current;
  }
  if (valueText) element.setAttribute("aria-valuetext", valueText);
  else element.removeAttribute("aria-valuetext");
  return { value: current, total: max };
}
