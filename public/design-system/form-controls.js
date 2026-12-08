/**
 * [INPUT]: 依赖原生表单节点、宿主传入的选项及当前选择
 * [OUTPUT]: 提供单选和多选按钮网格、条件字段的显示与必填状态
 * [POS]: public/design-system 的通用表单交互层，房型和家具选择共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export function bindChoiceGrid(root, {
  multiple = false, onSelect, optionClass, keyAttribute = "data-choice-value",
}) {
  const doc = root.ownerDocument;
  const buttons = new Map();
  root.classList.add("form-choice-grid");
  root.setAttribute("role", multiple ? "group" : "radiogroup");

  function render(options, values = []) {
    const selected = new Set(values);
    const available = options.find(option => !option.disabled && selected.has(option.value))
      ?? options.find(option => !option.disabled);
    const next = options.map(({ value, label, disabled }) => {
      let button = buttons.get(value);
      if (!button) {
        button = doc.createElement("button");
        button.type = "button";
        button.className = "form-choice-option";
        if (optionClass) button.classList.add(optionClass);
        button.setAttribute(keyAttribute, value);
        button.setAttribute("role", multiple ? "checkbox" : "radio");
        button.addEventListener("click", () => onSelect(value));
        buttons.set(value, button);
      }
      button.disabled = Boolean(disabled);
      if (button.textContent !== label) button.textContent = label;
      const checked = selected.has(value);
      button.setAttribute("aria-checked", String(checked));
      button.classList.toggle("selected", checked);
      if (!multiple) button.tabIndex = available?.value === value ? 0 : -1;
      return button;
    });
    if (root.children.length !== next.length || next.some((button, index) => button !== root.children[index])) {
      const focused = doc.activeElement;
      root.replaceChildren(...next);
      if (next.includes(focused) && !focused.disabled) focused.focus({ preventScroll: true });
      const retained = new Set(options.map(option => option.value));
      for (const value of buttons.keys()) if (!retained.has(value)) buttons.delete(value);
    }
  }

  if (!multiple) root.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const offset = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!offset && event.key !== "Home" && event.key !== "End") return;
    const enabled = Array.from(root.children).filter(button => !button.disabled);
    const current = enabled.indexOf(event.target);
    if (current < 0) return;
    event.preventDefault();
    const next = event.key === "Home" ? enabled[0] : event.key === "End" ? enabled.at(-1)
      : enabled[(current + offset + enabled.length) % enabled.length];
    next.focus({ preventScroll: true });
    next.click();
  });

  return {
    render,
    focus(value) {
      const button = buttons.get(value) ?? Array.from(root.children).find(item => !item.disabled);
      if (button && !button.disabled) button.focus({ preventScroll: true });
    },
  };
}

export function bindConditionalField(field, control, { required = false } = {}) {
  return visible => {
    field.hidden = !visible;
    field.classList.toggle("hidden", !visible);
    control.required = required && visible;
  };
}
