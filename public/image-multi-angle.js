/**
 * [INPUT]: 依赖模型目录、共享摄影机球与工具栏原子、共享短名与质量档文案、尺寸策略、原图和统一任务接口
 * [OUTPUT]: 提供多角度机位工具、接收源图后显示的规格读数、模型和质量选择、档位记忆、请求冻结和历史恢复。
 * [POS]: public 的多角度主工作台适配层，不持有模型路径或提示词
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindCameraSphere } from "./camera-sphere.js";
import { cameraSphereMarkup, setCameraSpherePhoto } from "./camera-sphere-controls.js";
import { createCanvasToolbarGroup, updateCanvasToolbarButton } from "./design-system/canvas-toolbar.js";
import { planMultiAngleImage, MULTI_ANGLE_IMAGE_POLICY } from "./image-multi-angle-geometry.js";
import { outputModelName } from "./output-model-name.js";
import { QUALITY_LABELS } from "./model-capabilities.js";

const camera = cameraSphereMarkup();
const CONTROLS = `
  ${camera.heading("imageMultiAngleTitle")}
  ${camera.stage}
  <section class="output-parameters" aria-labelledby="multiAngleOutputTitle">
    <div class="section-heading"><h2 id="multiAngleOutputTitle">出图参数</h2></div>
    <div class="output-parameter-fields">
      <div class="field" data-output-parameter="model" data-output-parameter-wide><span id="multiAngleModelLabel">模型</span><div class="cs-models" data-angle-models role="group" aria-labelledby="multiAngleModelLabel"></div></div>
      <label class="field cs-quality-group" data-angle-quality-field data-output-parameter="quality" hidden><span>质量档</span><select aria-label="多角度质量档位" data-angle-quality></select></label>
    </div>
  </section>
  ${camera.controls}
  <div class="multi-angle-output workspace-guidance" hidden><span>输出尺寸</span><output data-angle-size></output></div>
  <p class="multi-angle-source-error workspace-inline-error" data-angle-source-error role="status" hidden></p>
  <p data-angle-status class="ds-type-caption" role="status">读取工作流中…</p>
`;

function mountCanvasToolbar(root) {
  const stage = root.querySelector(".cs-stage");
  const create = (className) => {
    const element = root.ownerDocument.createElement("div");
    element.className = className;
    return element;
  };
  const dock = create("cs-toolbar-dock canvas-toolbar-dock");
  const toolbar = create("canvas-toolbar");
  toolbar.setAttribute("role", "group");
  toolbar.setAttribute("aria-label", "机位调整工具");
  toolbar.addEventListener("pointerdown", event => event.stopPropagation());
  const nudgeGroup = createCanvasToolbarGroup(root.ownerDocument, "微调机位");
  const resetGroup = createCanvasToolbarGroup(root.ownerDocument, "机位复位");
  for (const direction of ["left", "up", "down", "right"]) {
    const button = stage.querySelector(`[data-nudge="${direction}"]`);
    button.classList.add("canvas-toolbar-button", "canvas-toolbar-icon");
    updateCanvasToolbarButton(button, { title: button.getAttribute("aria-label") });
    nudgeGroup.append(button);
  }
  const reset = root.querySelector("[data-reset]");
  reset.classList.add("canvas-toolbar-button", "canvas-toolbar-icon");
  updateCanvasToolbarButton(reset, { label: "重置机位" });
  reset.querySelector("span").classList.add("sr-only");
  resetGroup.append(reset);
  toolbar.append(nudgeGroup, resetGroup);
  dock.append(root.querySelector(".multi-angle-output"), root.querySelector("[data-angle-source-error]"), toolbar);
  stage.append(dock);
}

export function bindImageMultiAngle({ root, getSourceImage, onChange, emptyModel, emptySize, exactSize, uploadInput,
  isActive = () => true, onSourceChange = () => {} }) {
  root.innerHTML = CONTROLS;
  mountCanvasToolbar(root);
  let config = { available: false, loading: true, reason: "多角度工作流读取中" };
  let modelKey = "qwenMultiAngle";
  let quality = "medium";
  try { modelKey = sessionStorage.getItem("canvas-lab.multi-angle-model") || modelKey; } catch {}
  try { quality = sessionStorage.getItem("canvas-lab.multi-angle-quality") || quality; } catch {}
  const modelList = root.querySelector("[data-angle-models]");
  const qualityField = root.querySelector("[data-angle-quality-field]");
  const qualitySelect = root.querySelector("[data-angle-quality]");
  const selectedModel = () => config.models?.find(model => model.key === modelKey);
  const available = () => Boolean(selectedModel()?.available);
  const unavailableReason = () => selectedModel()?.reason || config.reason || "所选多角度模型不可用";
  function renderQuality() {
    const model = selectedModel();
    const options = model?.qualityOptions || [];
    qualityField.hidden = !options.length;
    qualitySelect.disabled = !options.length || !model.available;
    if (options.length && !options.includes(quality)) quality = model.defaultQuality || options[0];
    qualitySelect.replaceChildren(...options.map(value => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = QUALITY_LABELS[value] || value;
      option.selected = value === quality;
      return option;
    }));
  }
  qualitySelect.addEventListener("change", () => {
    if (!selectedModel()?.qualityOptions?.includes(qualitySelect.value)) return;
    quality = qualitySelect.value;
    try { sessionStorage.setItem("canvas-lab.multi-angle-quality", quality); } catch {}
    renderSummary(); onChange();
  });
  function renderModels() {
    modelList.replaceChildren(...(config.models || []).map(model => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.angleModel = model.key;
      button.textContent = model.key === "qwenMultiAngle" ? "Qwen" : outputModelName(model.label).name;
      button.title = model.available ? model.label : `${model.label}：${model.reason}`;
      button.setAttribute("aria-label", model.label);
      button.setAttribute("aria-pressed", String(model.key === modelKey));
      button.disabled = !model.available;
      button.addEventListener("click", () => {
        modelKey = model.key;
        try { sessionStorage.setItem("canvas-lab.multi-angle-model", modelKey); } catch {}
        renderModels(); renderSummary(); onChange();
      });
      return button;
    }));
    renderQuality();
  }
  const sphere = bindCameraSphere(root, { onChange, light: true });
  const photo = root.querySelector("[data-photo]");
  const output = root.querySelector("[data-angle-size]");
  const status = root.querySelector("[data-angle-status]");
  const referenceLabel = root.querySelector(".cs-reference-label");
  const sourceError = root.querySelector("[data-angle-source-error]");
  photo.addEventListener("click", () => uploadInput.click());
  function sourceIssue(source = getSourceImage()) {
    if (!source) return "请先上传1张原图";
    if (source.size > MULTI_ANGLE_IMAGE_POLICY.maxInputBytes) return "原图不能超过20MB";
    try { planMultiAngleImage(source.width, source.height); return ""; }
    catch (error) { return error.message; }
  }
  function renderSummary() {
    const source = getSourceImage();
    onSourceChange(source);
    setCameraSpherePhoto(photo, source);
    const issue = sourceIssue(source);
    const plan = issue ? null : planMultiAngleImage(source.width, source.height);
    const summary = selectedModel()?.provider === "oneapi" ? "最高 2K · 按模型画幅"
      : plan ? `${plan.outputWidth} × ${plan.outputHeight}` : "长边最高 2K";
    output.textContent = summary;
    output.parentElement.hidden = !plan;
    referenceLabel.hidden = !source;
    sourceError.textContent = source && issue ? issue : "";
    sourceError.hidden = !sourceError.textContent;
    if (isActive()) {
      emptyModel.textContent = selectedModel()?.label || "多角度";
      emptySize.textContent = exactSize.textContent = summary;
    }
    status.textContent = !available() ? unavailableReason() : "";
    status.hidden = available();
    status.classList.toggle("workspace-inline-error", !available() && !config.loading);
    sphere.draw();
  }
  const currentItem = () => ({ key: modelKey, label: selectedModel()?.label || "多角度", provider: selectedModel()?.provider });
  return {
    configure(value) { config = value; renderModels(); if (!root.classList.contains("hidden")) renderSummary(); },
    restoreDraft({ multiAngleModel, cameraPose, quality: savedQuality }) {
      modelKey = multiAngleModel;
      quality = savedQuality || "medium";
      sphere.setValue(cameraPose);
      renderModels(); renderSummary(); onChange();
    },
    activate: renderSummary, renderSummary, currentItem,
    availabilityReason: () => !available() ? unavailableReason() : sourceIssue(),
    isAvailable: () => available() && !sourceIssue(),
    inputPolicy: (base) => base && ({ ...base, maxBytesPerImage: MULTI_ANGLE_IMAGE_POLICY.maxInputBytes, maxTotalBytes: MULTI_ANGLE_IMAGE_POLICY.maxInputBytes, maxCount: 1 }),
    jobRequest({ image, jobId }) {
      const issue = !available() ? unavailableReason() : sourceIssue(image);
      if (issue) throw new Error(issue);
      const { dataUrl, name, size, type } = image;
      return { jobId, featureMode: "imageMultiAngle", batchId: null,
        sharedInput: { referenceImages: [{ dataUrl, name, size, type }] },
        items: [{ ...currentItem(), input: { multiAngleModel: modelKey, cameraPose: sphere.value(),
          ...(selectedModel()?.qualityOptions?.length ? { quality } : {}) } }] };
    },
    loadingCopy: () => "正在生成新的镜头视角…",
  };
}
