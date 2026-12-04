/**
 * [INPUT]: 依赖家具宣传图的运行模型规格、共享下拉和冻结任务回执
 * [OUTPUT]: 提供模型多选、共同画幅与分辨率、默认项、历史恢复和可提交的出图规格
 * [POS]: public 的家具宣传图生图模型控件，独立于摄影导演
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindModelMultiSelect } from "./model-multi-select.js";
import { fillSelect } from "./workbench-utils.js";
import { FURNITURE_RATIOS } from "./furniture-showcase-config.js?v=6";

const DEFAULT_RATIO = "1:1";
const DEFAULT_RESOLUTION = "2K";

function fillSpecSelect(select, options, selected) {
  const unavailable = !options.includes(selected);
  const rows = unavailable ? [{ value: selected, label: `${selected}（不可用）` }, ...options] : options;
  fillSelect(select, rows, selected);
  if (unavailable) select.options[0].disabled = true;
}

export function bindFurnitureImageModel(container, { ratio, resolution, onChange, onMessage }) {
  let config;
  let preferredKeys;
  let preferredResolution;
  let historicalModel;
  const models = () => config?.models ?? [];
  const modelFor = key => models().find(model => model.key === key);
  const hasResolutionCatalog = () => Array.isArray(config?.resolutions) && config.resolutions.length > 0;
  const supportsSpec = (model, ratioValue, resolutionValue) =>
    (model.ratiosByResolution?.[resolutionValue] ?? (resolutionValue === DEFAULT_RESOLUTION ? model.ratios : []))?.includes(ratioValue);

  function explicitKeys() {
    if (preferredKeys) return preferredKeys;
    const model = historicalModel && models().find(entry => entry.id === historicalModel);
    return model ? [model.key] : [];
  }
  function selectedKeys() {
    const keys = explicitKeys();
    if (keys.length) return keys;
    const available = models().filter(model => model.available && supportsSpec(model, ratio.value, resolution.value));
    const defaultKey = config?.defaultModelByResolution?.[resolution.value]?.[ratio.value]
      ?? (resolution.value === DEFAULT_RESOLUTION ? config?.defaultModelByRatio?.[ratio.value] : undefined);
    const defaultModel = available.find(model => model.key === defaultKey)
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

  function refresh({ ratioValue = ratio.value, resolutionValue, adaptLegacyRatio = false } = {}) {
    if (resolutionValue) preferredResolution = resolutionValue;
    const adjustableResolution = hasResolutionCatalog();
    const tiers = adjustableResolution ? config.resolutions : [DEFAULT_RESOLUTION];
    const explicitModels = explicitKeys().map(modelFor).filter(model => model?.available);
    const runnableModels = models().filter(model => model.available);
    const runnable = (candidate, tier) => explicitModels.length
      ? explicitModels.every(model => supportsSpec(model, candidate, tier))
      : runnableModels.some(model => supportsSpec(model, candidate, tier));
    const advertised = config?.ratios ?? models().flatMap(model => model.ratios ?? []);
    const ratios = FURNITURE_RATIOS.filter(candidate => adjustableResolution
      ? tiers.some(tier => runnable(candidate, tier))
      : (!config || !Array.isArray(advertised) || advertised.includes(candidate))
        && explicitModels.every(model => supportsSpec(model, candidate, DEFAULT_RESOLUTION)));
    let selectedRatio = FURNITURE_RATIOS.includes(ratioValue) ? ratioValue : DEFAULT_RATIO;
    if (!adjustableResolution && adaptLegacyRatio && ratios.length && !ratios.includes(selectedRatio)) {
      selectedRatio = ratios.includes(DEFAULT_RATIO) ? DEFAULT_RATIO : ratios[0];
    }
    fillSpecSelect(ratio, ratios, selectedRatio);
    const resolutions = adjustableResolution ? tiers.filter(tier => runnable(selectedRatio, tier)) : tiers;
    const selectedResolution = adjustableResolution
      ? preferredResolution ?? config.defaultResolution ?? DEFAULT_RESOLUTION : DEFAULT_RESOLUTION;
    fillSpecSelect(resolution, resolutions, selectedResolution);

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
      refresh({ ratioValue: request.ratio ?? DEFAULT_RATIO, resolutionValue: request.resolution ?? DEFAULT_RESOLUTION });
    },
    refresh,
    setLocked(locked) {
      picker.setDisabled(locked || !config || !models().some(model => model.available));
      resolution.disabled = locked || !hasResolutionCatalog() || [...resolution.options].every(option => option.disabled);
    },
    get count() { return selectedKeys().length; },
    issue() {
      const keys = selectedKeys();
      if (keys.length > 1 && config?.supportsModelComparison !== true) return "当前工作台服务需要更新才能一次测试多个生图模型。";
      for (const key of keys) {
        const model = modelFor(key);
        if (!model?.available) return `${model?.label || (keys.length === 1 && historicalModel) || key} 不可用，请选择其他生图模型。`;
      }
      if (ratio.selectedOptions[0]?.disabled) {
        if (keys.length < 2) return "当前模型不支持此画幅，请调整画幅或模型。";
        return ratio.options.length > 1 ? "请选择所选模型共同支持的画幅。" : "所选模型没有共同画幅，请调整生图模型。";
      }
      if (resolution.selectedOptions[0]?.disabled) return "请选择当前画幅和所选模型支持的分辨率。";
      return keys.length ? "" : "当前没有支持此画幅和分辨率的生图模型，请调整出图设置。";
    },
    request() {
      const keys = selectedKeys();
      return { ...(keys.length > 1 ? { modelKeys: keys } : { modelKey: keys[0] }),
        ...(hasResolutionCatalog() ? { resolution: resolution.value } : {}) };
    },
    receiptLabel({ modelKey, model, modelLabel }) {
      return modelLabel ?? models().find(entry => entry.key === modelKey || entry.id === model)?.label ?? model ?? modelKey;
    },
  };
}
