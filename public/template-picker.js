/**
 * [INPUT]: 依赖模板名称、封面图、共用下拉图标与调用方的展开及选择状态
 * [OUTPUT]: 提供共享折叠入口、封面图卡、选中标记、方向键和 Escape 收起交互
 * [POS]: public 的光影预设与家具场景模板共用界面
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
export function templatePickerMarkup(namespace, label, placeholder) {
  return `<button type="button" data-${namespace}-toggle class="refined-lighting-picker-trigger" aria-expanded="false">
    <img data-${namespace}-selected-preview alt="" hidden /><span data-${namespace}-selected-name aria-live="polite">${placeholder}</span>
    <svg aria-hidden="true"><use href="/design-system/icons.svg#chevron-down"></use></svg>
  </button>
  <div data-${namespace}-grid class="refined-lighting-grid" role="group" aria-label="${label}" hidden></div>`;
}

export function bindTemplateDisclosure({ toggle, grid, onExpandedChange, beforeToggle }) {
  toggle.addEventListener("click", () => {
    if (toggle.disabled) return;
    beforeToggle?.();
    onExpandedChange(grid.hidden);
  });

  function closeOnEscape(event) {
    if (event.key !== "Escape" || grid.hidden) return;
    event.preventDefault();
    onExpandedChange(false);
    toggle.focus({ preventScroll: true });
  }

  toggle.addEventListener("keydown", closeOnEscape);
  grid.addEventListener("keydown", (event) => {
    if (grid.hidden || event.defaultPrevented) return;
    if (event.key === "Escape") { closeOnEscape(event); return; }
    const doc = grid.ownerDocument;
    const cards = [...grid.querySelectorAll("button")].filter(button => !button.disabled && !button.hidden);
    const index = cards.indexOf(doc.activeElement);
    if (index < 0) return;
    const tracks = doc.defaultView?.getComputedStyle(grid).gridTemplateColumns;
    const columns = tracks ? tracks.trim().split(/\s+/).length : 3;
    const offsets = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns };
    const offset = offsets[event.key];
    if (!Number.isFinite(offset) && event.key !== "Home" && event.key !== "End") return;
    const last = cards.length - 1;
    const next = event.key === "Home" ? 0 : event.key === "End" ? last : Math.max(0, Math.min(last, index + offset));
    event.preventDefault();
    cards[next].focus();
  });

  return { render(expanded) {
    toggle.setAttribute("aria-expanded", String(expanded));
    grid.hidden = !expanded;
  } };
}

export function createTemplateCard(doc) {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "refined-lighting-card";
  const image = doc.createElement("img");
  image.alt = "";
  image.loading = "lazy";
  const name = doc.createElement("span");
  name.className = "refined-lighting-card-label";
  const check = doc.createElement("span");
  check.className = "refined-lighting-check";
  check.setAttribute("aria-hidden", "true");
  button.append(image, name, check);
  return { button, image, name, setSelected(selected) {
    button.setAttribute("aria-pressed", String(selected));
    check.hidden = !selected;
  } };
}
