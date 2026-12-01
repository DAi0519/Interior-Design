/**
 * [INPUT]: 依赖家具宣传图的运行模型目录和当前画幅、共享表单下拉与冻结的任务回执
 * [OUTPUT]: 提供生图模型默认选择、显式选择和历史恢复、权限与画幅校验、成片模型名称
 * [POS]: public 的家具宣传图生图模型控件，独立于摄影导演
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { fillSelect } from "./workbench-utils.js";

export function bindFurnitureImageModel(select, ratio, onChange) {
  let config;
  let preferredKey;
  let historicalLabel;
  const models = () => config?.models ?? [];
  const supportsRatio = model => model?.ratios?.includes(ratio.value);
  const usable = model => Boolean(model?.available && supportsRatio(model));
  const candidates = () => models().filter(usable);
  const selected = () => models().find(model => model.key === select.value);

  function refresh() {
    const available = candidates();
    const defaultModel = available.find(model => model.key === config?.defaultModelByRatio?.[ratio.value])
      ?? available.find(model => model.key === config?.defaultModelKey) ?? available[0];
    const key = preferredKey ?? defaultModel?.key;
    const options = models().map(model => ({
      value: model.key,
      label: model.label + (!model.available ? "（不可用）" : !supportsRatio(model) ? "（不支持当前画幅）" : ""),
      disabled: !usable(model),
    }));
    if (!options.some(option => option.value === key)) {
      const label = key ? `${historicalLabel || key}（不可用）` : "请选择生图模型";
      options.unshift({ value: key || "", label, disabled: true });
    }
    fillSelect(select, options, key || "");
    for (const [index, option] of [...select.options].entries()) option.disabled = options[index].disabled;
  }

  select.addEventListener("change", () => {
    if (select.disabled || !usable(selected())) return;
    preferredKey = select.value;
    historicalLabel = selected().label;
    onChange();
  });

  return {
    configure(value) { config = value; refresh(); },
    restore(request) {
      preferredKey = request.modelKey ?? models().find(model => model.id === request.model)?.key;
      historicalLabel = request.model;
      refresh();
    },
    refresh,
    enabled: () => usable(selected()),
    setLocked(locked) { select.disabled = locked || candidates().length === 0; },
    get key() { return select.value; },
    issue() {
      if (!select.value) return "当前没有支持此画幅的生图模型，请调整画幅。";
      const model = selected();
      if (!model?.available) return `${model?.label || historicalLabel || select.value} 不可用，请选择其他生图模型。`;
      if (!supportsRatio(model)) return `${model.label} 不支持当前画幅，请调整画幅或选择其他生图模型。`;
      return "";
    },
    receiptLabel({ modelKey, model }) {
      return models().find(entry => entry.key === modelKey || entry.id === model)?.label ?? model ?? modelKey;
    },
  };
}
