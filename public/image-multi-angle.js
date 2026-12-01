/**
 * [INPUT]: 依赖模型目录、共享摄影机球与镜头界面、尺寸策略、原图、工作流配置、当前工具状态与统一任务接口
 * [OUTPUT]: bindImageMultiAngle 单图工具控制器，公开能力/尺寸与Sunburst质量档位记忆、机位预览/结果切换、冻结模型/档位/机位请求和飞书同步结果任务。从成片恢复原机位、模型及质量。
 * [POS]: public 的多角度主工作台适配层，不持有模型路径或提示词
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindCameraSphere } from "./camera-sphere.js";
import { cameraSphereMarkup, setCameraSpherePhoto } from "./camera-sphere-controls.js";
import { planMultiAngleImage, MULTI_ANGLE_IMAGE_POLICY } from "./image-multi-angle-geometry.js";

const camera = cameraSphereMarkup();
const CONTROLS = `
  ${camera.heading("imageMultiAngleTitle")}
  ${camera.stage}
  <div class="cs-model-group"><div class="cs-label" id="multiAngleModelLabel">生成模型</div><div class="cs-models" data-angle-models role="group" aria-labelledby="multiAngleModelLabel"></div></div>
  <label class="cs-quality-group" data-angle-quality-field hidden><span class="cs-label">质量档位</span><select aria-label="多角度质量档位" data-angle-quality></select></label>
  ${camera.controls}
  <p class="compact-config-note">调整机位后点击 START，实际视角以出图为准。</p>
  <div class="multi-angle-output"><span>输出尺寸 <output data-angle-size>长边最高 2K</output></span><span>长边最高 2048px</span></div>
  <p data-angle-status class="compact-config-note" role="status">读取工作流中…</p>
`;

export function bindImageMultiAngle({ root, getSourceImage, onChange, emptyModel, emptySize, exactSize, uploadInput,
  isActive = () => true, onSourceChange = () => {} }) {
  root.innerHTML = CONTROLS;
  let config = { available: false, reason: "多角度工作流读取中" };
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
      option.value = option.textContent = value;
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
      button.textContent = model.key === "qwenMultiAngle" ? "Qwen" : model.key === "gptImage25Sunburst" ? "Sunburst" : model.label;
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
    const issue = sourceIssue();
    const plan = issue ? null : planMultiAngleImage(source.width, source.height);
    const summary = selectedModel()?.provider === "oneapi" ? "最高 2K · 按模型画幅"
      : plan ? `${plan.outputWidth} × ${plan.outputHeight}` : "长边最高 2K";
    output.textContent = summary;
    if (isActive()) {
      emptyModel.textContent = selectedModel()?.label || "多角度";
      emptySize.textContent = exactSize.textContent = summary;
    }
    status.textContent = !available() ? unavailableReason() : issue || '';
    status.hidden = available() && !issue;
    status.classList.toggle("error", !available() || Boolean(source && issue));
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
