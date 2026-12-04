/**
 * [INPUT]: 依赖model-capabilities的功能/模型尺寸规则、共享fillSelect、尺寸控件与当前原图/光影选择
 * [OUTPUT]: 提供功能出图参数的原生字段挂载，张数排在可选质量之前，尺寸说明随分辨率移动，后置 KS 生成门禁在字段旁显示原因
 * [POS]: public 的生成尺寸界面适配层，复用纯规则并从app.js分离DOM投影
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { fluxPostUpscaleState, sizeControlState, sizeSummary } from "./model-capabilities.js";
import { fillSelect } from "./workbench-utils.js";

export const SOURCE_ASPECT_OPTION = "source-aspect";

function bindWorkbenchOutputFields(elements) {
  const toolSections = {
    imageUpscale: elements.imageUpscaleSection,
    imageOutpaint: elements.imageOutpaintSection,
    imageMaskFill: elements.imageMaskFillSection,
    imageRelight: elements.imageRelightSection,
    imageMultiAngle: elements.imageMultiAngleSection,
  };
  const { resolutionField, generationCountField, outputSizeIssue } = elements;
  const origins = [resolutionField, generationCountField].map(field => {
    const anchor = field.ownerDocument.createComment("原出图参数位置");
    field.before(anchor);
    return [field, anchor];
  });
  let mounted = null;
  return featureMode => {
    const section = toolSections[featureMode];
    const fields = section?.querySelector(".output-parameter-fields") ?? null;
    if (fields !== mounted) {
      for (const [field, anchor] of origins) anchor.after(field);
      if (featureMode === "imageUpscale" && fields) {
        outputSizeIssue.textContent = "";
        outputSizeIssue.hidden = true;
        fields.append(resolutionField);
      }
      fields?.insertBefore(generationCountField, fields.querySelector(':scope > [data-output-parameter="quality"]'));
      mounted = fields;
    }
    return Boolean(fields);
  };
}

export function bindGenerationSizeControls({ elements, getContext }) {
  const readControls = (context, options) => sizeControlState({ ...context, ...options,
    currentRatio: options.draft?.ratio ?? elements.ratioSelect.value,
    currentResolution: options.draft?.resolution ?? elements.resolutionSelect.value });
  function selectedRatio(context = getContext()) {
    const value = elements.ratioSelect.value;
    return value === SOURCE_ASPECT_OPTION ? readControls(context, { ratioMode: "auto" }).ratio : value;
  }
  return {
    placeOutputFields: elements.parameterSection ? bindWorkbenchOutputFields(elements) : undefined,
    selectedRatio,
    unavailableReason(models = [getContext().model]) {
      const context = getContext();
      return models.map(model => fluxPostUpscaleState({ ...context, model,
        resolution: elements.resolutionSelect.value }).reason).find(Boolean) || null;
    },
    configure({ preserveResolution = false, draft = null } = {}) {
      const context = getContext();
      const controls = readControls(context, { preserveResolution: preserveResolution || Boolean(draft), draft });
      const canFollowSource = context.sourceImage && !controls.ratioDisabled;
      const ratios = canFollowSource
        ? [{ label: "跟随原图", value: SOURCE_ASPECT_OPTION }, ...controls.ratioOptions]
        : controls.ratioOptions;
      const selection = canFollowSource && context.ratioMode === "auto" ? SOURCE_ASPECT_OPTION : controls.ratio;
      fillSelect(elements.ratioSelect, ratios, selection);
      fillSelect(elements.resolutionSelect, controls.resolutionOptions, controls.resolution);
      elements.ratioSelect.disabled = controls.ratioDisabled;
      elements.resolutionSelect.disabled = controls.resolutionDisabled;
    },
    renderSummary() {
      const context = getContext();
      const ratio = selectedRatio(context);
      const summary = sizeSummary({ ...context, ratio, resolution: elements.resolutionSelect.value });
      if (summary.resolution !== elements.resolutionSelect.value) {
        const controls = readControls(context, { preserveResolution: true });
        fillSelect(elements.resolutionSelect, controls.resolutionOptions, summary.resolution);
      }
      const reason = fluxPostUpscaleState({ ...context, resolution: elements.resolutionSelect.value }).reason;
      elements.exactSize.textContent = summary.exactSize;
      elements.outputSizeIssue.textContent = reason || "";
      elements.outputSizeIssue.hidden = !reason;
      elements.emptyModel.textContent = context.model.label;
      elements.emptySize.textContent = summary.emptySize;
    },
  };
}
