/**
 * [INPUT]: 依赖 Beta 模型目录、批次编辑方式、已保存的样本编辑输入和共享模型多选与参数分区
 * [OUTPUT]: 提供按编辑方式记忆的批次模型和规格选择、逐样本兼容性检查及同一规格下的独立模型输入
 * [POS]: public 的批量二次编辑出图边界，样本保存独立于本批选择
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createParameterField, mountOutputParameters } from "./design-system/parameter-section.js";
import { MASK_FILL_ANNOTATION_MODE, MASK_FILL_MODELS, MASK_FILL_REMOVAL_PROMPT_VERSION,
  maskFillGptOutputSize, maskFillGuideOutputSize, maskFillMode } from "./image-mask-fill-geometry.js?v=2";
import { QUALITY_LABELS } from "./model-capabilities.js";
import { bindModelMultiSelect } from "./model-multi-select.js?v=7";

const storageKey = "canvas-lab:beta:mask-fill-output";
const knownModels = new Set(MASK_FILL_MODELS.map(model => model.key));

export const BETA_MASK_FILL_EDIT_MODES = Object.freeze([
  { key: "prompt", label: "提示词编辑" }, { key: "reference", label: "参考图编辑" },
  { key: "remove", label: "局部消除" }, { key: MASK_FILL_ANNOTATION_MODE, label: "标注编辑" },
]);

function supportsSize(model, resolution, sample) {
  if (!sample.width || !sample.height) return true;
  try {
    if (model.annotationOnly) maskFillGuideOutputSize(sample, resolution, model);
    else maskFillGptOutputSize(sample, resolution, model.sizes);
    return true;
  } catch { return false; }
}

export function betaMaskFillOutputOptions(models, sampleEntries = []) {
  const online = models.filter(model => model.provider === "oneapi");
  const withQuality = online.filter(model => !model.annotationOnly);
  const resolutions = (online[0]?.outputResolutions || []).filter(value => online.every(model =>
    model.outputResolutions?.includes(value) && sampleEntries.every(({ sample }) => supportsSize(model, value, sample))));
  const qualities = (withQuality[0]?.qualityOptions || []).filter(value => withQuality.every(model => model.qualityOptions?.includes(value)));
  return { resolutions, qualities };
}

function betaMaskFillModeIssue(model, editMode, config) {
  const mode = model.modes?.find(entry => entry.key === maskFillMode(editMode));
  if (!mode?.available) return mode?.reason || "不支持当前编辑方式";
  if (editMode === MASK_FILL_ANNOTATION_MODE && (!model.supportsMarkEdit || !config.supportsMarkEdit)) return "不支持标注编辑";
  if (editMode === "remove" && config.removalPromptVersion !== MASK_FILL_REMOVAL_PROMPT_VERSION) return "局部消除配置未就绪";
  return "";
}

export function betaMaskFillModelIssue(model, sampleEntries, config, editMode) {
  if (model.available !== true) return model.reason || "当前不可用";
  const modeIssue = editMode && betaMaskFillModeIssue(model, editMode, config);
  if (modeIssue) return modeIssue;
  for (const { input } of sampleEntries) {
    const inputIssue = !editMode && betaMaskFillModeIssue(model, input.maskFillOperation || input.maskFillMode, config);
    if (inputIssue) return inputIssue;
    if (input.editRegion?.type === "polygon" && !model.supportsLassoSelection) return "有样本使用了此模型不支持的圈选";
    if (input.editRegion && input.editRegion.type !== "polygon" && !model.supportsBoxSelection) return "有样本使用了此模型不支持的框选";
    if (model.provider === "comfyui") {
      if (!input.maskImage) return "有样本需要涂抹遮罩";
      if (input.fillReferencePurpose === "material") return "有样本使用了此模型不支持的换材质";
      if (!input.prompt) return "有样本需要填写编辑指令";
    }
  }
  if (model.provider === "oneapi") {
    const { resolutions, qualities } = betaMaskFillOutputOptions([model], sampleEntries);
    if (!resolutions.length) return "此模型没有适用于当前样本的分辨率";
    if (!model.annotationOnly && !qualities.length) return "模型质量档配置未就绪";
  }
  return "";
}

export function betaMaskFillRunInput(input, model, { resolution, quality, inferenceTier }) {
  const { modelKey: _model, maskFillModel: _maskFillModel, inferenceTier: _inference,
    outputResolution: _resolution, quality: _quality, fillReferencePurpose, ...content } = input;
  const online = model.provider === "oneapi";
  return {
    ...content, modelKey: model.key, maskFillModel: model.key,
    ...(online ? { outputResolution: resolution } : { inferenceTier: model.key === "qwenImageEdit2511" ? "1mp" : inferenceTier }),
    ...(online && !model.annotationOnly ? { quality } : {}),
    ...(online && content.maskFillMode === "reference" ? { fillReferencePurpose: fillReferencePurpose || "object" } : {}),
  };
}

function normalizePreference(value) {
  const modelKeys = [...new Set((Array.isArray(value?.modelKeys) ? value.modelKeys : []).filter(key => knownModels.has(key)))];
  return { modelKeys, resolution: value?.resolution, quality: value?.quality, inferenceTier: value?.inferenceTier };
}

function readSettings(storage) {
  try {
    const value = JSON.parse(storage.getItem(storageKey));
    return { legacy: normalizePreference(value), byMode: Object.fromEntries(BETA_MASK_FILL_EDIT_MODES
      .filter(({ key }) => value?.byMode?.[key]).map(({ key }) => [key, normalizePreference(value.byMode[key])])) };
  } catch { return { legacy: normalizePreference(null), byMode: {} }; }
}

export function bindBetaMaskFillOutput({ root, storage, onChange }) {
  const doc = root.ownerDocument;
  const saved = readSettings(storage);
  let editMode = "prompt";
  let preference = saved.legacy;
  let config = {};
  let samples = [];
  let locked = false;
  let active = false;
  let keys = [];
  let issues = new Map();
  let effective = {};
  let issue = "";
  let pickerSignature = "";
  const modelHeading = doc.createElement("span");
  const modelHost = doc.createElement("div");
  const modelField = doc.createElement("div");
  modelHeading.textContent = "模型";
  modelField.className = "field";
  modelField.dataset.outputParameter = "model";
  modelField.append(modelHeading, modelHost);
  const note = doc.createElement("p");
  note.className = "compact-config-note";
  note.setAttribute("role", "status");
  const fields = Object.fromEntries([
    ["resolution", "分辨率", "批次二次编辑分辨率"], ["quality", "质量档", "批次二次编辑质量档"],
    ["inferenceTier", "Flux 推理档位", "批次二次编辑 Flux 推理档位"],
  ].map(([key, label, name]) => {
    const control = doc.createElement("select");
    control.setAttribute("aria-label", name);
    const { field } = createParameterField(doc, { label, control, key });
    field.dataset.outputParameter = key;
    control.addEventListener("change", () => {
      save({ [key]: control.value });
    });
    return [key, { control, field, signature: "" }];
  }));
  const picker = bindModelMultiSelect({
    container: modelHost,
    presentOption(model) {
      const reason = issues.get(model.key);
      return { label: model.label, selectable: !reason || keys.includes(model.key), reason };
    },
    onChange: modelKeys => save({ modelKeys }),
    onMessage(message) {
      if (!message || issue) return;
      note.textContent = message;
      note.hidden = false;
    },
  });
  mountOutputParameters(root, { titleId: "betaMaskFillBatchTitle", headingTag: "h3",
    fields: [modelField, ...Object.values(fields).map(entry => entry.field)], content: [note] });

  function save(change) {
    preference = saved.byMode[editMode] = { ...preference, modelKeys: keys, ...change };
    try { storage.setItem(storageKey, JSON.stringify({ ...saved.legacy, byMode: saved.byMode })); } catch { /* 会话仍保留本批出图参数 */ }
    refresh();
    onChange();
  }

  function renderField(key, options, fallback, visible, labels = {}) {
    const field = fields[key];
    const { control } = field;
    field.field.hidden = !visible;
    const value = [preference[key], fallback, ...options].find(value => options.includes(value)) || "";
    const signature = JSON.stringify([options, value]);
    if (signature !== field.signature) {
      field.signature = signature;
      control.replaceChildren(...options.map(option => {
        const node = doc.createElement("option");
        node.value = option;
        node.textContent = labels[option] || option;
        return node;
      }));
      control.value = value;
    }
    control.disabled = locked || !options.length;
    return value;
  }

  function selectedModels() {
    return keys.map(key => config.models?.find(model => model.key === key)).filter(Boolean);
  }

  function refresh() {
    if (!active) return;
    const models = (config.models || []).filter(model => editMode === MASK_FILL_ANNOTATION_MODE
      ? model.provider === "oneapi" : !model.annotationOnly);
    issues = new Map(models.map(model => [model.key, betaMaskFillModelIssue(model, samples, config, editMode)]));
    const compatible = [models.find(model => model.key === config.defaultModel), ...models]
      .find(model => model && !issues.get(model.key));
    keys = preference.modelKeys.filter(key => models.some(model => model.key === key)
      && (saved.byMode[editMode] || !betaMaskFillModeIssue(models.find(model => model.key === key), editMode, config)));
    if (!keys.length && compatible) keys = [compatible.key];
    const selected = selectedModels();
    const signature = JSON.stringify([selected.map(model => model.key), models.map(model => model.label), [...issues]]);
    if (pickerSignature !== signature) {
      pickerSignature = signature;
      picker.render(models, keys);
    }
    picker.setDisabled(locked || !models.length);

    const online = selected.filter(model => model.provider === "oneapi");
    const qualityModel = online.find(model => !model.annotationOnly);
    const flux = selected.find(model => model.key === "flux2Klein");
    const tiers = flux?.inferenceTiers || [];
    const { resolutions, qualities } = betaMaskFillOutputOptions(selected, samples);
    effective = {
      resolution: renderField("resolution", resolutions, online[0]?.defaultOutputResolution, Boolean(online.length)),
      quality: renderField("quality", qualities, qualityModel?.defaultQuality, Boolean(qualityModel), QUALITY_LABELS),
      inferenceTier: renderField("inferenceTier", tiers.map(tier => tier.key), flux?.defaultInferenceTier, Boolean(flux),
        Object.fromEntries(tiers.map(tier => [tier.key, tier.label]))),
    };
    const incompatible = selected.find(model => issues.get(model.key));
    issue = !config.models?.length ? config.reason || "正在读取二次编辑模型" : incompatible ? `${incompatible.label} · ${issues.get(incompatible.key)}`
      : !selected.length ? "当前编辑方式没有可用的出图模型" : online.length && !resolutions.length ? "所选模型没有共用分辨率，请调整模型"
        : qualityModel && !qualities.length ? "所选模型没有共用质量档，请调整模型"
          : flux && !effective.inferenceTier ? "Flux 推理档位未就绪" : "";
    const message = issue || (selected.some(model => model.provider === "comfyui") && online.length ? "分辨率适用于在线模型，ComfyUI 沿用原图比例，输出最高 2K" : "");
    if (note.textContent !== message) note.textContent = message;
    note.classList.toggle("error", Boolean(issue));
    note.hidden = !message;
  }

  return {
    render(nextConfig, nextSamples, { visible, disabled, mode = "prompt" }) {
      config = nextConfig;
      samples = nextSamples;
      active = visible;
      locked = disabled;
      editMode = mode;
      preference = saved.byMode[mode] || saved.legacy;
      refresh();
    },
    reason: () => issue,
    selectedModels,
    settings: () => effective,
  };
}
