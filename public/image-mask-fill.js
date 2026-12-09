/**
 * [INPUT]: 依赖二次编辑模型目录、共享单选按钮、质量档、参数浮层及工具栏、原图上传、遮罩画布、标注编辑及请求规则
 * [OUTPUT]: 提供二次编辑方式、画布及草稿恢复，支持兼容模型请求和按外部方式恢复批量样本
 * [POS]: public 的区域编辑控制器，不持有上游地址或工作流正文；换模型保留三类独立历史，当前工具决定请求，权限失效及旧服务缺少对应选区能力时阻断原选择
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindReferenceUpload } from "./reference-upload.js?v=2";
import { bindMaskFillCanvas } from "./image-mask-fill-canvas.js?v=3";
import { bindImageMarkEdit, markEditChatMessage } from "./image-mark-edit.js?v=13";
import { bindParameterPopover } from "./parameter-popover.js";
import { canvasToolbarButtonMarkup, canvasToolbarGroupMarkup } from "./design-system/canvas-toolbar.js";
import { bindChoiceRadios } from "./design-system/form-controls.js";
import { QUALITY_LABELS } from "./model-capabilities.js";
import { buildMaskFillJobRequest, MASK_FILL_IMAGE_POLICY,
  MASK_FILL_ANNOTATION_MODE, MASK_FILL_MODES, MASK_FILL_MODELS, maskFillModel, MASK_FILL_INFERENCE_TIERS, MASK_FILL_GPT_RESOLUTIONS,
  maskFillGptOutputSize, maskFillGuideOutputSize, maskFillOutputSize, maskFillImageIssue, maskFillMode, maskFillPromptOptional,
  MASK_FILL_REFERENCE_PURPOSES, MASK_FILL_REMOVAL_PROMPT_VERSION } from "./image-mask-fill-geometry.js?v=2";

const PROMPT_EXAMPLES = {
  prompt: "推荐写法：移除图1中的吊灯，补全其后的窗户和背景。保持原机位、房间布局、其他物体和光线。",
  reference: "推荐写法：将图1中的床替换成图2的床，只参考床的造型和材质。保持图1的机位、房间布局、其他家具和光线，床的大小与透视符合原空间。",
};
const BOX_PROMPT_EXAMPLES = {
  prompt: "推荐写法：移除图1蓝色圈选区域内的吊灯，补全其后的窗户和背景。保持原机位、房间布局、其他物体和光线。",
  reference: "推荐写法：将图1蓝色圈选区域内的床替换成图2的床，只参考床的造型和材质。保持其他家具和光线，床的大小与透视符合原空间。",
};
const REMOVAL_PROMPTS = {
  selection: "去除框选区域的物品，其余保持不变，最后去掉蓝色框。",
  mask: "去除涂抹区域的物品，其余保持不变。",
};
const CONTENT_MODEL = "gptImage25Sunburst";
const drawingTools = [
  ["brush", "画笔", "brush"],
  ["erase", "擦除", "eraser"],
  ["box", "框选", "area"],
  ["lasso", "圈选", "lasso"],
];
const toolbarButton = (label, icon, options) => canvasToolbarButtonMarkup({
  label, hint: label, iconHref: `/design-system/icons.svg#canvas-${icon}`, ...options,
});
const CONTROLS = `
  <div class="mask-fill-settings panel-section-group">
  <section class="mask-fill-setup" aria-labelledby="imageMaskFillTitle">
  <div class="section-heading"><h2 id="imageMaskFillTitle">编辑设置</h2><span data-mask-availability class="micro-status" aria-live="polite">读取中</span></div>
  <div class="mask-fill-mode-field"><span class="mask-fill-field-label">编辑方式</span><div class="mask-fill-modes" role="radiogroup" aria-label="二次编辑模式" data-choice-style="flat">
    <button type="button" data-mask-mode="prompt" role="radio" aria-checked="true" class="selected">提示词编辑</button>
    <button type="button" data-mask-mode="reference" role="radio" aria-checked="false">参考图编辑</button>
    <button type="button" data-mask-mode="remove" role="radio" aria-checked="false">局部消除</button>
    <button type="button" data-mask-mode="${MASK_FILL_ANNOTATION_MODE}" role="radio" aria-checked="false" hidden>标注编辑</button>
  </div></div>
  <p data-mask-status class="compact-config-note" role="status" hidden></p>
  </section>
  <section data-mask-reference-purpose-section aria-labelledby="maskFillReferencePurposeTitle" hidden>
    <div class="section-heading"><h2 id="maskFillReferencePurposeTitle">参考用途</h2></div>
    <div class="mask-fill-modes" role="radiogroup" aria-label="参考图用途" data-choice-style="flat">${MASK_FILL_REFERENCE_PURPOSES.map(({ key, label }, index) => `<button type="button" data-mask-reference-purpose="${key}" role="radio" aria-checked="${index === 0}" tabindex="${index === 0 ? 0 : -1}">${label}</button>`).join("")}</div>
  </section>
  <section data-mask-reference-section aria-labelledby="maskFillReferenceTitle" hidden>
    <div class="section-heading"><h2 id="maskFillReferenceTitle">编辑参考图 <span class="optional">必填 · 1张</span></h2><span data-mask-reference-count class="micro-status">0 / 1</span></div>
    <label data-mask-reference-drop class="reference-drop-zone">
      <input class="reference-input" data-mask-reference-input type="file" accept="image/png,image/jpeg,image/webp" aria-label="添加编辑参考图" />
      <svg viewBox="0 0 24 24" aria-hidden="true"><use href="/design-system/icons.svg#upload"></use></svg>
      <svg class="ds-icon mask-reference-compact-icon" aria-hidden="true"><use href="/design-system/icons.svg#plus"></use></svg>
      <span>添加或拖入编辑参考图</span><small>PNG / JPEG / WebP · 单张6MB · 单边4096px</small>
    </label>
    <div data-mask-reference-list class="reference-list" role="group" aria-label="编辑参考图"></div>
  </section>
  <section class="mask-fill-prompt-block" aria-labelledby="maskFillInstructionTitle">
    <label class="mask-fill-instruction"><span id="maskFillInstructionTitle" data-mask-prompt-label>编辑指令</span><textarea class="form-textarea" data-mask-prompt maxlength="8000" aria-label="二次编辑指令" rows="5"></textarea></label>
    <div data-mask-mark-composer hidden></div>
  </section>
  <section class="output-parameters" aria-labelledby="maskFillOutputTitle">
    <div class="section-heading"><h2 id="maskFillOutputTitle">出图参数</h2></div>
    <div class="output-parameter-fields">
      <label class="field" data-output-parameter="model"><span>模型</span><select data-mask-model aria-label="二次编辑模型">${MASK_FILL_MODELS.map(model => `<option value="${model.key}"${model.annotationOnly ? " hidden" : ""}>${model.label}</option>`).join("")}</select></label>
      <label class="field" data-mask-resolution-field data-output-parameter="resolution" hidden><span>分辨率</span><select data-mask-output aria-label="二次编辑输出档位">${MASK_FILL_GPT_RESOLUTIONS.map(value => `<option value="${value}">${value}</option>`).join("")}</select></label>
      <label class="field" data-mask-quality-field data-output-parameter="quality" hidden><span>质量档</span><select data-mask-quality aria-label="GPT二次编辑生成质量"><option value="medium">${QUALITY_LABELS.medium}</option></select></label>
    </div>
  </section>
  <section data-mask-parameters aria-labelledby="maskFillSelectionTitle">
    <div class="section-heading"><h2 id="maskFillSelectionTitle">遮罩设置</h2></div>
    <div class="field-grid mask-fill-parameters">
      <label class="field" data-mask-tier-field><span>推理档位</span><select data-mask-inference aria-label="二次编辑推理档位">${MASK_FILL_INFERENCE_TIERS.map(tier => `<option value="${tier.key}">${tier.label}</option>`).join("")}</select></label>
      <label class="field" data-mask-expand-field><span>遮罩扩展</span><input data-mask-expand type="number" aria-label="遮罩扩展像素" min="0" max="256" step="1" value="10" /></label>
    </div>
  </section>
  </div>
  <div class="mask-fill-preview" aria-label="遮罩绘制区">
    <p class="mask-fill-empty" data-mask-empty>上传原图开始编辑</p>
    <div class="mask-fill-frame" data-mask-frame hidden>
      <img data-mask-source alt="二次编辑原图" draggable="false" />
      <canvas data-mask-canvas aria-label="用画笔涂白需要编辑的区域，支持鼠标和触屏"></canvas>
      <p data-mask-drawing-status class="workspace-guidance workspace-guidance--overlay" aria-live="polite" hidden></p>
    </div>
    <div data-mask-mark-editor hidden></div>
  </div>
  <div class="mask-fill-toolbar" aria-label="二次编辑工具">
    <div class="mask-fill-drawing-actions canvas-toolbar" role="group" aria-label="遮罩绘制工具">
      ${canvasToolbarGroupMarkup("选择绘制方式", drawingTools.map(([key, label, icon]) => toolbarButton(label, icon, {
        attributes: { "data-mask-tool": key }, pressed: key === "brush", hidden: key === "box" || key === "lasso",
        hint: key === "brush" ? "画笔 · 调节大小" : label,
      })).join(""))}
      ${canvasToolbarGroupMarkup("修改遮罩", `
        ${toolbarButton("撤销", "undo", { attributes: { "data-mask-undo": "" }, disabled: true })}
        ${toolbarButton("清空", "clear", { attributes: { "data-mask-clear": "" }, disabled: true })}
      `)}
    </div>
    <div class="mask-fill-brush-panel" data-mask-brush-panel>
      <label><span>画笔大小 <output data-mask-brush-size aria-hidden="true">32 px</output></span><input class="form-range" data-mask-brush type="range" min="4" max="128" step="1" value="32" aria-label="画笔大小" /></label>
    </div>
    <div data-mask-mark-toolbar hidden></div>
  </div>
`;

export function bindImageMaskFill({ root, getSourceImage, onChange, onSourceChange = () => {},
  showToast = () => {}, emptyModel, emptySize, exactSize, isActive = () => true, recognize, revealComposer,
  onMarkModeChange = () => {}, contentOnly = false, externalMode = false }) {
  root.innerHTML = CONTROLS;
  const by = selector => root.querySelector(selector);
  const modeButtons = [...root.querySelectorAll("[data-mask-mode]")];
  const markModeChoice = modeButtons.find(button => button.dataset.maskMode === MASK_FILL_ANNOTATION_MODE);
  const purposeButtons = [...root.querySelectorAll("[data-mask-reference-purpose]")];
  const prompt = by("[data-mask-prompt]");
  const instruction = by(".mask-fill-instruction");
  const promptLabel = by("[data-mask-prompt-label]");
  const expand = by("[data-mask-expand]");
  const inference = by("[data-mask-inference]");
  const modelSelect = by("[data-mask-model]");
  const outputResolution = by("[data-mask-output]"); outputResolution.value = "1K";
  const quality = by("[data-mask-quality]"); quality.value = "medium";
  modelSelect.value = contentOnly ? CONTENT_MODEL : "flux2Klein";
  if (contentOnly) by(".output-parameters").hidden = true;
  if (externalMode) by(".mask-fill-setup").hidden = true;
  const referenceSection = by("[data-mask-reference-section]");
  const availability = by("[data-mask-availability]");
  const status = by("[data-mask-status]");
  const brush = by("[data-mask-brush]");
  const brushSize = by("[data-mask-brush-size]");
  const brushTrigger = by('[data-mask-tool="brush"]');
  const preview = by(".mask-fill-preview");
  const toolbar = by(".mask-fill-toolbar");
  const markToolbar = by("[data-mask-mark-toolbar]");
  const markComposer = by("[data-mask-mark-composer]");
  let config = { available: false, reason: "二次编辑配置读取中", modes: [] };
  let mode = "prompt";
  let selectedMode = "prompt";
  let previousModel = null;
  let fillReferencePurpose = "object";
  const values = { prompt: { prompt: "", expand: 10 }, reference: { prompt: "", expand: 80 },
    remove: { prompt: REMOVAL_PROMPTS.selection, expand: 10 }, [MASK_FILL_ANNOTATION_MODE]: { prompt: "", expand: 10 } };
  prompt.value = values.prompt.prompt;
  prompt.placeholder = PROMPT_EXAMPLES.prompt;
  const drawing = bindMaskFillCanvas({ preview, toolbar,
    getBrushSize: () => brush.value, onChange: () => { renderMaskControls(); renderStatus(); onChange(); } });
  const emptyDrawing = externalMode ? drawing.captureDraft() : null;
  const brushPopover = bindParameterPopover({ trigger: brushTrigger, content: by("[data-mask-brush-panel]"), minWidth: 208, align: "center" });
  const markEditor = recognize && bindImageMarkEdit({ root: by("[data-mask-mark-editor]"), toolbarHost: markToolbar,
    composerHost: markComposer, revealComposer, recognize, onChange, showToast });
  const canEditMarks = () => markEditor && (contentOnly || config.supportsMarkEdit === true);
  const referenceUpload = bindReferenceUpload({ count: by("[data-mask-reference-count]"),
    dropZone: by("[data-mask-reference-drop]"), input: by("[data-mask-reference-input]"),
    list: by("[data-mask-reference-list]"), getLimit: () => 1,
    getPolicy: () => MASK_FILL_IMAGE_POLICY, getSubject: () => "编辑参考图", showToast,
    onChange: () => { renderStatus(); onChange(); } });
  const selectedModel = () => maskFillModel(modelSelect.value);
  const markMode = () => mode === MASK_FILL_ANNOTATION_MODE;
  const selectedModelConfig = (key = modelSelect.value) => config.models?.find(entry => entry.key === key);
  function unavailableReason(key = modelSelect.value) {
    const model = maskFillModel(key);
    const catalog = selectedModelConfig(key);
    const modeConfig = (catalog?.modes || (key === "flux2Klein" ? config.modes : []))?.find(entry => entry.key === mode);
    if (config.version && config.available === true && !config.reason && key !== "flux2Klein" && !catalog) {
      return "二次编辑模型配置未更新，请重启当前工作台后刷新页面";
    }
    if (model.annotationOnly && !markMode()) return "此模型仅支持标注编辑";
    if (!modeConfig?.available) return modeConfig?.reason || catalog?.reason || config.reason || "二次编辑工作流当前不可用";
    if (model.provider === "oneapi") {
      if (!catalog?.sizes || !catalog.outputResolutions || !catalog.qualityOptions) {
        return model.annotationOnly ? "标注改图输出档位配置未更新，请重启当前工作台" : "GPT输出档位配置未更新，请重启当前工作台";
      }
      if (!markMode() && drawing.isLassoSelection() && !catalog.supportsLassoSelection) return "圈选配置未更新，请重启当前工作台";
      if (!markMode() && drawing.isBoxSelection() && !catalog.supportsBoxSelection) return "框选配置未更新，请重启当前工作台";
    } else {
      if (drawing.editRegion()) return "此模型需要使用画笔涂抹编辑区域";
      if (mode === "reference" && fillReferencePurpose === "material" && selectedModel().provider === "oneapi") {
        return "此模型不支持当前选中的换材质用途";
      }
    }
    return selectedMode === "remove" && config.removalPromptVersion !== MASK_FILL_REMOVAL_PROMPT_VERSION
      ? "局部消除提示词配置未更新，请重启当前工作台" : "";
  }
  const currentItem = () => markMode() ? { key: `${selectedModel().key}-${mode}`, label: `${selectedModel().label} · 标注改图`, provider: "oneapi" }
    : selectedModel().key === "flux2Klein"
    ? { key: MASK_FILL_MODES[mode].key, label: selectedMode === "remove" ? "Flux2 局部消除" : MASK_FILL_MODES[mode].label, provider: "comfyui" }
    : { key: `${modelSelect.value}-${mode}`, label: `${selectedModel().label} · ${selectedMode === "remove" ? "局部消除" : mode === "prompt" ? "提示词编辑" : "参考图编辑"}`, provider: selectedModel().provider };
  const modelIssue = (key = modelSelect.value) => {
    const model = maskFillModel(key);
    const source = getSourceImage();
    return source && model.provider === "oneapi" && !model.annotationOnly
      && Math.max(source.width, source.height) / Math.min(source.width, source.height) > 3
      ? "GPT二次编辑仅支持1:3至3:1的原图比例" : "";
  };

  function renderStatus() {
    const unavailable = contentOnly ? "" : unavailableReason();
    availability.textContent = unavailable ? "不可用" : "已就绪";
    availability.classList.toggle("ready", !unavailable);
    const sourceIssue = getSourceImage() && (maskFillImageIssue(getSourceImage()) || !contentOnly && modelIssue());
    const referenceIssue = mode === "reference" && referenceUpload.images()[0]
      ? maskFillImageIssue(referenceUpload.images()[0], "编辑参考图") : "";
    const issue = unavailable || sourceIssue || referenceIssue || "";
    status.textContent = issue;
    status.hidden = !issue;
    status.classList.toggle("error", Boolean(issue));
    status.classList.toggle("workspace-inline-error", Boolean(issue));
  }

  function selectMode(next) {
    if (next === selectedMode) return;
    if (next === MASK_FILL_ANNOTATION_MODE) {
      if (!canEditMarks()) {
        showToast("标注改图配置未就绪，请刷新二次编辑配置");
        return;
      }
      previousModel = modelSelect.value;
      if (selectedModel().provider !== "oneapi") {
        modelSelect.value = config.models?.find(entry => entry.modes?.some(item => item.key === next && item.available))?.key
          || "gptImage25Sunburst";
      }
    } else if (markMode() && previousModel) {
      if (selectedModel().annotationOnly || maskFillModel(previousModel).provider !== "oneapi") modelSelect.value = previousModel;
      previousModel = null;
    }
    if (!externalMode) values[selectedMode] = { prompt: prompt.value, expand: expand.value };
    selectedMode = next === "remove" ? "remove" : maskFillMode(next);
    mode = maskFillMode(next);
    prompt.value = values[selectedMode].prompt;
    expand.value = values[selectedMode].expand;
    referenceSection.hidden = mode !== "reference";
    renderModeChoice(selectedMode);
    preview.dataset.markEdit = toolbar.dataset.markEdit = String(markMode());
    preview.setAttribute("aria-label", markMode() ? "标注改图预览" : "遮罩绘制区");
    onMarkModeChange(markMode());
    for (const option of modelSelect.options ?? []) {
      const model = maskFillModel(option.value);
      option.hidden = Boolean(model.annotationOnly) && !markMode();
      option.disabled = markMode() && model.provider !== "oneapi";
    }
    if (selectedMode === "remove") {
      if (selectedModel().provider !== "oneapi") modelSelect.value = "gptImage25Sunburst";
      drawing.setBoxSelectionAvailable(true);
      drawing.setTool("box");
    }
    modelSelect.dispatchEvent(new Event("change", { bubbles: true }));
  }

  const renderModeChoice = bindChoiceRadios(modeButtons, { getValue: button => button.dataset.maskMode, onSelect: selectMode });
  const renderPurposeChoice = bindChoiceRadios(purposeButtons, {
    getValue: button => button.dataset.maskReferencePurpose,
    onSelect(value) {
      fillReferencePurpose = value;
      renderPurposeChoice(value);
      renderSummary(); onChange();
    },
  });
  renderModeChoice(selectedMode);
  renderPurposeChoice(fillReferencePurpose);
  [prompt, expand, inference].forEach(control => control.addEventListener("input", onChange));
  modelSelect.addEventListener("change", () => { updateOutputOptions(); renderSummary(); onChange(); });
  [outputResolution, quality].forEach(control => control.addEventListener("change", () => { renderSummary(); onChange(); }));
  function updateBrushSize() {
    brushSize.textContent = `${brush.value} px`;
    brush.setAttribute("aria-valuetext", `${brush.value} 像素`);
  }
  brush.addEventListener("input", updateBrushSize);
  updateBrushSize();

  function updateOutputOptions() {
    if (contentOnly) return;
    const model = selectedModelConfig();
    if (model?.outputResolutions?.length) {
      const previous = outputResolution.value;
      const resolutions = model.outputResolutions;
      outputResolution.innerHTML = resolutions.map(value => `<option value="${value}">${value}</option>`).join("");
      outputResolution.value = resolutions.includes(previous) ? previous : model.defaultOutputResolution;
    }
    const choices = model?.qualityOptions;
    if (!choices?.length) return;
    const previous = quality.value;
    quality.innerHTML = choices.map(value => `<option value="${value}">${QUALITY_LABELS[value] || value}</option>`).join("");
    quality.value = choices.includes(previous) ? previous : model.defaultQuality;
  }

  function renderMaskControls() {
    const optional = selectedModel().provider === "oneapi";
    const selection = optional && drawing.isSelection();
    if (markMode() || !drawing.isBrush()) brushPopover.close();
    by("[data-mask-expand-field]").hidden = selection;
    by("[data-mask-parameters]").hidden = markMode() || selection || contentOnly && !drawing.hasMask();
    instruction.hidden = markMode();
    markToolbar.hidden = markComposer.hidden = !markMode();
    expand.disabled = optional && !drawing.hasMask();
    by("[data-mask-reference-purpose-section]").hidden = !maskFillPromptOptional(selectedModel().key, mode);
    promptLabel.textContent = maskFillPromptOptional(selectedModel().key, mode) ? "补充指令（可选）" : "编辑指令";
    prompt.dataset.workspacePlaceholder = recommendedPrompt();
    prompt.dataset.homePlaceholder = selectedMode === "remove" ? "可补充消除要求…"
      : maskFillPromptOptional(selectedModel().key, mode) ? "可补充物品或材质要求…"
        : mode === "reference" ? "描述如何使用参考图…" : "描述要编辑的内容…";
    prompt.placeholder = prompt.classList.contains("home-image-chat-input")
      ? prompt.dataset.homePlaceholder : prompt.dataset.workspacePlaceholder;
    if (selectedMode === "remove" && Object.values(REMOVAL_PROMPTS).includes(prompt.value)) {
      prompt.value = selection ? REMOVAL_PROMPTS.selection : REMOVAL_PROMPTS.mask;
    }
  }

  function recommendedPrompt() {
    if (markMode()) return "";
    if (selectedMode === "remove") return "可补充要消除的物品或背景要求。";
    if (mode === "reference" && selectedModel().provider === "oneapi") {
      return fillReferencePurpose === "material"
        ? "可选：补充材质要求；留空按参考图更换目标表面的材质，保留原有造型。"
        : "可选：补充替换要求；留空按参考图替换目标物品。";
    }
    return (drawing.isSelection() ? BOX_PROMPT_EXAMPLES : PROMPT_EXAMPLES)[mode];
  }

  function renderSummary() {
    const source = getSourceImage();
    const { provider, annotationOnly } = selectedModel();
    const oneapi = provider === "oneapi";
    const qwen = selectedModel().key === "qwenImageEdit2511";
    by("[data-mask-resolution-field]").hidden = !oneapi;
    by("[data-mask-quality-field]").hidden = !oneapi || Boolean(annotationOnly);
    by("[data-mask-tier-field]").hidden = oneapi || qwen;
    drawing.setBoxSelectionAvailable(oneapi && !annotationOnly);
    drawing.setMaskOptional(oneapi && selectedMode !== "remove");
    drawing.setSource(source);
    markEditor?.setSource(source);
    markEditor?.setActive(markMode());
    renderMaskControls();
    onSourceChange(source);
    if (!contentOnly && isActive()) {
      emptyModel.textContent = currentItem().label;
      let output = source && maskFillOutputSize(source);
      if (oneapi && source) {
        try {
          const model = selectedModelConfig();
          output = annotationOnly ? maskFillGuideOutputSize(source, outputResolution.value, model)
            : maskFillGptOutputSize(source, outputResolution.value, model?.sizes);
        } catch { output = null; }
      }
      emptySize.textContent = exactSize.textContent = output ? `输出 ${output.width} × ${output.height}`
        : oneapi ? `${annotationOnly ? "适配原图" : "原图比例"} · ${outputResolution.value}输出` : "原图比例 · 输出最高2K";
    }
    renderStatus();
  }

  function modelSelectionIssue(key) { return unavailableReason(key) || modelIssue(key); }

  function modelRunSettings(key = modelSelect.value) {
    const model = maskFillModel(key);
    const primary = key === modelSelect.value;
    if (model.provider !== "oneapi") {
      return { inferenceTier: key === "qwenImageEdit2511" ? "1mp"
        : primary || selectedModel().key === "flux2Klein" ? inference.value : "2k" };
    }
    const catalog = selectedModelConfig(key);
    const fallback = catalog?.defaultOutputResolution;
    const preferred = selectedModel().provider === "oneapi" ? outputResolution.value : fallback;
    const source = getSourceImage();
    const resolution = primary ? outputResolution.value : [preferred, fallback, ...(catalog?.outputResolutions || [])].find(value => {
      if (!value || !catalog?.outputResolutions?.includes(value)) return false;
      try {
        if (model.annotationOnly && source) maskFillGuideOutputSize(source, value, catalog);
        else if (source) maskFillGptOutputSize(source, value, catalog.sizes);
        return true;
      } catch { return false; }
    });
    if (!resolution) throw new Error("此模型没有适用于这张图的输出档位");
    if (model.annotationOnly) return { outputResolution: resolution };
    const pickedQuality = selectedModel().provider === "oneapi" && !selectedModel().annotationOnly
      && catalog?.qualityOptions?.includes(quality.value);
    return { outputResolution: resolution, quality: primary || pickedQuality ? quality.value
      : catalog?.defaultQuality || catalog?.qualityOptions?.[0] };
  }

  function validate(annotationDraft, { modelKey = modelSelect.value } = {}) {
    const model = maskFillModel(modelKey);
    const sourceIssue = (!contentOnly && modelSelectionIssue(modelKey)) || maskFillImageIssue(getSourceImage());
    if (sourceIssue) return { message: sourceIssue };
    if (modelKey !== modelSelect.value) {
      try { modelRunSettings(modelKey); } catch (error) { return { message: error.message }; }
    }
    if (markMode()) {
      const draft = annotationDraft ?? markEditor.getDraft();
      const message = draft.error || (!draft.annotations?.length ? "请先添加有修改说明的标注" : "");
      return message ? { message } : null;
    }
    const hasMask = drawing.hasMask();
    const message = (mode === "reference" ? maskFillImageIssue(referenceUpload.images()[0], "编辑参考图") : "")
      || (!prompt.value.trim() && !maskFillPromptOptional(modelKey, mode) ? "请填写明确的编辑指令" : "")
      || (selectedMode === "remove" && !drawing.editRegion() && !hasMask ? "请先框选、圈选或涂抹需要消除的物品" : "")
      || (!hasMask && model.provider !== "oneapi" ? "请先在原图上涂抹需要编辑的区域" : "")
      || (hasMask && (!Number.isInteger(Number(expand.value)) || Number(expand.value) < 0 || Number(expand.value) > 256) ? "遮罩扩展应为0–256的整数" : "");
    return message ? { message } : null;
  }

  function restoreDraft(draft) {
    selectMode(draft.selectedMode);
    if (!contentOnly) modelSelect.value = draft.modelKey;
    updateOutputOptions();
    fillReferencePurpose = draft.fillReferencePurpose ?? "object";
    renderPurposeChoice(fillReferencePurpose);
    prompt.value = draft.prompt;
    expand.value = draft.expand;
    if (!contentOnly) {
      inference.value = draft.inference;
      outputResolution.value = draft.outputResolution;
      quality.value = draft.quality;
    }
    referenceUpload.restore(draft.references, { notify: false });
    drawing.restoreDraft(draft.drawing);
    markEditor?.setSource(getSourceImage());
    markEditor?.restoreDraft(draft.annotationDraft);
    for (const field of [modelSelect, outputResolution, quality]) field.dispatchEvent(new Event("change"));
    prompt.dispatchEvent(new Event("input", { bubbles: true }));
    renderSummary(); onChange();
  }

  function restoreSampleDraft(sampleMode, draft) {
    renderSummary();
    restoreDraft(draft?.selectedMode === sampleMode ? draft : {
      ...values[sampleMode], selectedMode: sampleMode, modelKey: modelSelect.value,
      references: [], drawing: { ...emptyDrawing, tool: sampleMode === "remove" ? "box" : emptyDrawing.tool },
    });
  }

  return {
    configure(value) {
      config = value;
      if (markModeChoice) markModeChoice.hidden = !markEditor || !markMode() && !canEditMarks();
      renderModeChoice(selectedMode);
      updateOutputOptions();
      renderSummary();
    },
    activate: renderSummary, renderSummary, currentItem, validate, modelSelectionIssue, modelRunSettings,
    modelSettings: () => ({ selectedMode, modelKey: modelSelect.value }),
    setModelKey(key) {
      if (contentOnly || maskFillModel(key).key === modelSelect.value) return;
      modelSelect.value = key;
      modelSelect.dispatchEvent(new Event("change", { bubbles: true }));
    },
    captureDraft: (annotationDraft) => ({ modelKey: modelSelect.value, selectedMode, fillReferencePurpose,
      prompt: prompt.value, expand: expand.value, inference: inference.value,
      outputResolution: outputResolution.value, quality: quality.value,
      drawing: drawing.captureDraft(), references: referenceUpload.images(),
      annotationDraft: annotationDraft ?? markEditor?.captureDraft() }),
    restoreDraft,
    ...(externalMode ? { restoreSampleDraft } : {}),
    inputPolicy: () => MASK_FILL_IMAGE_POLICY,
    isAvailable: annotationDraft => !validate(annotationDraft),
    availabilityReason: annotationDraft => validate(annotationDraft)?.message || "",
    isMarkEdit: markMode,
    chatMessage: markEditChatMessage,
    markDraft: () => markMode() ? markEditor.getDraft() : null,
    closeOverlays() { brushPopover.close(); markEditor?.closeOverlays(); },
    setBusy: busy => markEditor?.setBusy(busy),
    loadingCopy: () => markMode() ? "正在按各处标注编辑图片…" : selectedMode === "remove" ? "正在消除选中物品并补全背景…"
      : `正在${mode === "reference" ? "按参考图" : "按提示词"}${drawing.editRegion() ? "编辑圈选目标" : drawing.hasMask() ? "编辑遮罩区域" : "编辑图片"}…`,
    jobRequest({ image, jobId, annotationDraft, modelKey = modelSelect.value, sharedMaskImage }) {
      const issue = validate(annotationDraft, { modelKey });
      if (issue) throw new Error(issue.message);
      const output = modelRunSettings(modelKey);
      if (markMode()) {
        const { prompt, annotations } = annotationDraft ?? markEditor.getDraft();
        return buildMaskFillJobRequest({ image, jobId, mode, maskFillModel: modelKey, prompt, annotations, ...output });
      }
      const editRegion = drawing.editRegion();
      return buildMaskFillJobRequest({ image, jobId, mode, maskFillModel: modelKey, prompt: prompt.value, ...output,
        ...(selectedMode === "remove" ? { maskFillOperation: "remove" } : {}),
        ...(maskFillPromptOptional(modelKey, mode) ? { fillReferencePurpose: selectedModel().provider === "oneapi" ? fillReferencePurpose : "object" } : {}),
        maskExpand: expand.value,
        ...(editRegion ? { editRegion } : {}),
        ...(drawing.hasMask() ? { maskImage: sharedMaskImage ?? drawing.exportMask() } : {}), fillReferenceImage: referenceUpload.images()[0] });
    },
  };
}
