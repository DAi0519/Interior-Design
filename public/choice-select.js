/**
 * [INPUT]: 依赖 design-system 的下拉组件、出图模型短名和现有工作台浮层
 * [OUTPUT]: 保留 bindChoiceSelect、filterChoiceCatalog 和 stabilizePointerFocus 的工作台入口
 * [POS]: public 的下拉兼容层，为通用组件注入模型文案和宿主行为
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindChoiceSelect as bindSharedChoiceSelect } from "./design-system/choice-select.js";
import { outputModelName } from "./output-model-name.js";

export { filterChoiceCatalog, stabilizePointerFocus } from "./design-system/choice-select.js";

function bindModelTriggerLabel({ trigger, primary }) {
  const doc = primary.ownerDocument;
  const familyLabel = doc.createElement("span");
  const nameLabel = doc.createElement("span");
  familyLabel.className = "model-picker-model-family";
  nameLabel.className = "model-picker-model-name";
  trigger.dataset.outputModelTrigger = "";
  primary.append(familyLabel, nameLabel);

  return text => {
    const { family, name } = outputModelName(text);
    familyLabel.hidden = !family;
    familyLabel.textContent = family;
    nameLabel.textContent = name;
  };
}

function selectAllTitle({ allSelected, query }) {
  if (allSelected) {
    const action = query ? "取消筛选结果中的可用模型，保留筛选外选择" : "取消全选";
    return `${action}；若会清空，至少保留首选模型`;
  }
  return query ? "全选筛选结果中的可用模型，保留已有选择" : "全选可用模型，保留首选和已有选择";
}

export function bindChoiceSelect({
  container, label = "选择选项", outputModel = Boolean(container.closest?.('[data-output-parameter="model"]')), ...options
}) {
  const emptySubject = label === "出图模型" ? "模型" : label.includes("风格") ? "风格" : "选项";
  return bindSharedChoiceSelect({
    container, label, canClearSelection: false,
    emptyText: `没有找到匹配的${emptySubject}`, selectAllTitle,
    sidePointerQuery: "(min-width: 901px) and (hover: hover) and (pointer: fine)",
    menuHost: source => source.closest?.('dialog[open], [role="dialog"][aria-modal="true"], .parameter-popover'),
    ...(outputModel ? { bindTriggerLabel: bindModelTriggerLabel } : {}),
    ...options,
  });
}
