/**
 * [INPUT]: 依赖家具宣传图的运行模型目录与当前画幅、共享模型多选下拉和冻结任务回执
 * [OUTPUT]: 提供生图模型默认项、多选与历史恢复、共同画幅、请求和成片模型名称
 * [POS]: public 的家具宣传图生图模型控件，独立于摄影导演
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindModelMultiSelect } from "./model-multi-select.js";

export function bindFurnitureImageModel(container, ratio, { onChange, onMessage }) {
  let config;
  let preferredKeys;
  let historicalModel;
  const models = () => config?.models ?? [];
  const modelFor = key => models().find(model => model.key === key);
  const supportsRatio = (model, value = ratio.value) => model?.ratios?.includes(value);
  const usable = model => Boolean(model?.available && supportsRatio(model));
  function explicitKeys() {
    if (preferredKeys) return preferredKeys;
    const model = historicalModel && models().find(entry => entry.id === historicalModel);
    return model ? [model.key] : [];
  }
  function selectedKeys() {
    const keys = explicitKeys();
    if (keys.length) return keys;
    const available = models().filter(usable);
    const defaultModel = available.find(model => model.key === config?.defaultModelByRatio?.[ratio.value])
      ?? available.find(model => model.key === config?.defaultModelKey) ?? available[0];
    return defaultModel ? [defaultModel.key] : [];
  }

  const picker = bindModelMultiSelect({
    container, onMessage,
    presentOption(model) {
      const reason = model.available ? "" : model.unavailableReason || "不可用";
      return { label: model.label, reason, selectable: model.available || selectedKeys().includes(model.key) };
    },
    onChange(keys) {
      preferredKeys = keys;
      historicalModel = undefined;
      onMessage("");
      onChange();
    },
  });

  function refresh() {
    const keys = selectedKeys();
    const historical = keys.filter(key => !modelFor(key)).map(key => ({
      key, label: keys.length === 1 ? historicalModel || key : key, available: false,
    }));
    picker.render([...models(), ...historical], keys);
  }

  return {
    configure(value) { config = value; },
    restore(request) {
      preferredKeys = request.modelKeys?.length ? [...new Set(request.modelKeys)]
        : request.modelKey ? [request.modelKey] : undefined;
      historicalModel = request.model;
    },
    refresh,
    commonRatios(values) {
      const selected = explicitKeys().map(modelFor).filter(model => model?.available);
      return values.filter(value => selected.every(model => supportsRatio(model, value)));
    },
    setLocked(locked) { picker.setDisabled(locked || !config || !models().some(model => model.available)); },
    get count() { return selectedKeys().length; },
    issue() {
      const keys = selectedKeys();
      if (!keys.length) return "当前没有支持此画幅的生图模型，请调整画幅。";
      if (keys.length > 1 && config?.supportsModelComparison !== true) return "当前工作台服务需要更新才能一次测试多个生图模型。";
      for (const key of keys) {
        const model = modelFor(key);
        if (!model?.available) return `${model?.label || (keys.length === 1 && historicalModel) || key} 不可用，请选择其他生图模型。`;
        if (!supportsRatio(model)) return `${model.label} 不支持当前画幅，请调整画幅或选择其他生图模型。`;
      }
      return "";
    },
    request() {
      const keys = selectedKeys();
      return keys.length > 1 ? { modelKeys: keys } : { modelKey: keys[0] };
    },
    receiptLabel({ modelKey, model, modelLabel }) {
      return modelLabel ?? models().find(entry => entry.key === modelKey || entry.id === model)?.label ?? model ?? modelKey;
    },
  };
}
