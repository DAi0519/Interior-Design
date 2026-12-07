/**
 * [INPUT]: 依赖 design-system 的原生表单适配器与工作台下拉兼容入口
 * [OUTPUT]: 保留原生单选增强及动态自动接入，沿用工作台隐藏与短名规则
 * [POS]: public 的原生 select 兼容入口，现有页面继续自动启用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindChoiceSelect } from "./choice-select.js?v=6";
import { bindNativeSelect, enhanceNativeSelect, observeNativeSelects } from "./design-system/native-select.js";

export { stabilizePointerFocus } from "./choice-select.js?v=6";

const isHidden = select => select.hidden || select.classList.contains("hidden");

export function enhanceSearchableSelect(select, bindChoice = bindChoiceSelect, { searchable = true } = {}) {
  return bindNativeSelect(select, { bindChoice, searchable, isHidden });
}

export function enhanceSelect(select) {
  return enhanceNativeSelect(select, { bindChoice: bindChoiceSelect, isHidden });
}

if (typeof document !== "undefined") {
  observeNativeSelects(document.body, { selector: "select", enhance: enhanceSelect });
}
