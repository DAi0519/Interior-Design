/**
 * [INPUT]: 依赖原生 select 的值、change、动态选项、表单重置及共享下拉渲染器
 * [OUTPUT]: bindNativeSelect、enhanceNativeSelect 和 observeNativeSelects，可按单控件或宿主启用并销毁
 * [POS]: public/design-system 的原生表单适配层，由宿主选择启用范围
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindChoiceSelect } from "./choice-select.js";

const nativeHidden = select => select.hidden;

export function bindNativeSelect(select, {
  bindChoice = bindChoiceSelect, searchable = select.dataset.searchable === "true", isHidden = nativeHidden,
} = {}) {
  const doc = select.ownerDocument || document;
  const labels = [...(select.labels || [])];
  const root = doc.createElement("div");
  select.insertAdjacentElement("afterend", root);
  const picker = bindChoice({
    container: root,
    label: select.getAttribute("aria-label") || select.labels?.[0]?.querySelector?.("span")?.textContent.trim()
      || [...(select.labels?.[0]?.childNodes || [])].filter(node => node.nodeType === 3).map(node => node.textContent).join("").trim() || "选择选项",
    searchable, placement: select.dataset.dropdownPlacement || "auto",
    multiple: false,
    placeholder: select.dataset.placeholder || "请选择",
    searchPlaceholder: select.dataset.searchPlaceholder || "搜索选项名称",
    presentOption: (option) => ({ label: option.label, compactLabel: option.compactLabel, selectable: !option.disabled }),
    onChange(keys) {
      const option = [...select.options].find((entry) => entry.value === keys[0]);
      if (!option || (searchable && !option.value) || option.disabled || option.parentElement?.disabled === true || select.disabled) return;
      select.value = option.value;
      const ChangeEvent = doc.defaultView?.Event || Event;
      select.dispatchEvent(new ChangeEvent("change", { bubbles: true }));
    },
  });
  const trigger = root.querySelector?.(".model-picker-trigger");

  function activateFromLabel(event) {
    if (event.defaultPrevented || event.target.closest?.("a[href], button, input, select, textarea, summary, [contenteditable], [role='button'], [role='link']")) return;
    event.preventDefault();
    if (!select.disabled && !root.hidden && !event.ctrlKey) trigger?.click();
  }
  for (const label of labels) label.addEventListener("click", activateFromLabel);

  function sync() {
    const catalog = [...select.options].filter((option) => (!searchable || option.value) && !option.hidden)
      .map((option) => ({ key: option.value, label: option.textContent, compactLabel: option.dataset?.compactLabel,
        disabled: option.disabled || option.parentElement?.disabled === true }));
    root.hidden = isHidden(select);
    const description = select.getAttribute("aria-describedby");
    if (description) trigger?.setAttribute("aria-describedby", description);
    else trigger?.removeAttribute("aria-describedby");
    picker.setDisabled(select.disabled || root.hidden);
    picker.render(catalog, catalog.some((option) => option.key === select.value) ? [select.value] : []);
  }

  const form = select.form;
  let destroyed = false;
  let resetTimer;
  function reset() {
    // -------- 下一任务读取浏览器完成默认重置后的值 --------
    clearTimeout(resetTimer);
    resetTimer = setTimeout(sync, 0);
  }
  select.addEventListener("change", sync);
  form?.addEventListener("reset", reset);
  const Observer = doc.defaultView?.MutationObserver || MutationObserver;
  const observer = new Observer(sync);
  observer.observe(select, { attributes: true, childList: true, subtree: true });
  sync();
  return { ...picker, destroy() {
    if (destroyed) return;
    destroyed = true;
    clearTimeout(resetTimer);
    observer.disconnect();
    for (const label of labels) label.removeEventListener("click", activateFromLabel);
    select.removeEventListener("change", sync);
    form?.removeEventListener("reset", reset);
    picker.destroy();
    root.remove();
  } };
}

export function enhanceNativeSelect(select, options) {
  if (select.multiple || select.dataset.enhanced === "true") return;
  const previousTabIndex = select.getAttribute("tabindex");
  const previousAriaHidden = select.getAttribute("aria-hidden");
  const wasNative = select.classList.contains("custom-select-native");
  const picker = bindNativeSelect(select, options);
  select.dataset.enhanced = "true";
  select.classList.add("custom-select-native");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");
  return { ...picker, destroy() {
    picker.destroy();
    delete select.dataset.enhanced;
    if (!wasNative) select.classList.remove("custom-select-native");
    restoreAttribute(select, "tabindex", previousTabIndex);
    restoreAttribute(select, "aria-hidden", previousAriaHidden);
  } };
}

function restoreAttribute(select, name, value) {
  if (value == null) select.removeAttribute(name);
  else select.setAttribute(name, value);
}

export function observeNativeSelects(host, { selector = "select[data-choice-select]", enhance = enhanceNativeSelect } = {}) {
  const Observer = host.ownerDocument?.defaultView?.MutationObserver || MutationObserver;
  const controllers = new Map();
  function enhanceWithin(root) {
    if (root.matches?.(selector)) register(root);
    root.querySelectorAll?.(selector).forEach(register);
  }
  function register(select) {
    if (controllers.has(select) || !host.contains(select)) return;
    const picker = enhance(select);
    if (picker) controllers.set(select, picker);
  }
  enhanceWithin(host);
  const observer = new Observer(records => {
    for (const record of records) for (const node of record.addedNodes) enhanceWithin(node);
    if (records.some(record => record.removedNodes.length)) {
      for (const [select, picker] of controllers) {
        if (host.contains(select)) continue;
        picker.destroy();
        controllers.delete(select);
      }
    }
  });
  observer.observe(host, { childList: true, subtree: true });
  return { destroy() {
    observer.disconnect();
    for (const picker of controllers.values()) picker.destroy();
    controllers.clear();
  } };
}
