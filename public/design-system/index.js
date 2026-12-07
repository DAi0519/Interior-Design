/**
 * [INPUT]: 依赖本包的执行按钮、共享下拉与原生表单适配
 * [OUTPUT]: 对外提供 bindActionButton、bindChoiceSelect、filterChoiceCatalog、stabilizePointerFocus、enhanceNativeSelect 和 observeNativeSelects
 * [POS]: design-system 的浏览器 ES module 与本地 npm 包入口
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export { bindActionButton } from "./action-button.js";
export { bindChoiceSelect, filterChoiceCatalog, stabilizePointerFocus } from "./choice-select.js";
export { enhanceNativeSelect, observeNativeSelects } from "./native-select.js";
