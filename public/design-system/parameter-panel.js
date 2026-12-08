/**
 * [INPUT]: 依赖宿主参数栏及其原表单与底部动作节点
 * [OUTPUT]: 生成参数栏标题，连接共享滚动区及底部动作样式，保留原控件身份
 * [POS]: design-system 的独立工具参数栏外壳，工作台宿主可接走其原内容
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

let nextPanel = 0;

export function mountParameterPanel(root, { settings, actions, title = "参数配置", titleId } = {}) {
  if (!root || settings?.parentElement !== root || actions?.parentElement !== root) return null;
  const existing = root.firstElementChild;
  if (existing?.classList.contains("parameter-panel-heading")) return existing;

  const doc = root.ownerDocument;
  const header = doc.createElement("header");
  const heading = doc.createElement("h2");
  heading.id = titleId || root.dataset.parameterPanel || `${root.id || `parameter-panel-${++nextPanel}`}-title`;
  heading.textContent = title;
  header.className = "parameter-panel-heading";
  header.append(heading);
  root.classList.add("parameter-panel");
  settings.classList.add("parameter-panel-scroll");
  actions.classList.add("parameter-panel-actions");
  if (!root.hasAttribute("aria-label")) root.setAttribute("aria-labelledby", heading.id);
  root.prepend(header);
  return header;
}
