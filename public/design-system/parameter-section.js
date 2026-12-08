/**
 * [INPUT]: 依赖宿主元素、原生字段和可选状态、操作及说明节点
 * [OUTPUT]: 提供共用参数分区与字段，兼容既有出图参数的业务标记
 * [POS]: design-system 的参数组装层，由工作台和组件验收页调用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

let nextTitle = 0;

export function mountParameterSection(root, {
  title, titleId, headingTag = "h2", qualifier, status, action, fields, fieldContainer, content = [], notes = [],
}) {
  const doc = root.ownerDocument;
  const header = doc.createElement("div");
  const heading = doc.createElement(headingTag);
  header.className = "section-heading";
  heading.id = titleId || (root.id ? `${root.id}-title` : `parameter-section-title-${++nextTitle}`);
  heading.textContent = title;
  if (qualifier) {
    const badge = doc.createElement("span");
    badge.className = qualifier === "必填" ? "required-badge" : "optional";
    badge.textContent = qualifier;
    heading.append(doc.createTextNode(" "), badge);
  }
  header.append(heading);
  if (status || action) {
    const actions = doc.createElement("div");
    header.classList.add("section-heading--config");
    actions.className = "config-heading-status";
    if (status) actions.append(status);
    if (action) actions.append(action);
    header.append(actions);
  }
  const grid = fieldContainer || (fields && doc.createElement("div"));
  if (grid) {
    grid.classList.add("parameter-fields");
    root.classList.add("parameter-field-section");
    if (fields) grid.append(...fields);
    // --- 保留出图参数的原业务标记，同时接入同一字段布局 ---
    for (const field of grid.querySelectorAll?.("[data-output-parameter]:not([data-parameter-field])") ?? []) {
      field.dataset.parameterField = field.dataset.outputParameter;
    }
  }
  root.classList.add("panel-section", "parameter-section-component");
  root.setAttribute("aria-labelledby", heading.id);
  root.replaceChildren(header, ...(grid ? [grid] : []), ...content, ...notes);
  return { root, header, heading, fields: grid };
}

export function createParameterField(doc, { label, control, key = "" }) {
  const field = doc.createElement("label");
  const caption = doc.createElement("span");
  field.className = "field";
  field.dataset.parameterField = key;
  caption.textContent = label;
  field.append(caption, control);
  return { field, label: caption };
}

export function mountOutputParameters(root, {
  titleId, headingTag, status, action, fields, fieldContainer, content = [],
} = {}) {
  root.classList.add("output-parameters");
  const section = mountParameterSection(root, {
    title: "出图参数",
    titleId,
    headingTag,
    status,
    action,
    fields,
    fieldContainer,
    content,
  });
  section.fields?.classList.add("output-parameter-fields");
  return section;
}

export function enhanceOutputParameters(host) {
  for (const section of host?.querySelectorAll?.("[data-output-parameters]") ?? []) {
    const titleId = section.getAttribute("data-output-parameters");
    const fieldContainer = section.querySelector(".output-parameter-fields");
    if (!fieldContainer) continue;
    mountOutputParameters(section, { titleId, fieldContainer, action: section.querySelector("[data-output-action]") });
    section.removeAttribute("data-output-parameters");
  }
}
