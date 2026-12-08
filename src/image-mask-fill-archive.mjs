/**
 * [INPUT]: 依赖批次、遮罩和标注模式合同、输入/结果元数据与实际送模辅助图
 * [OUTPUT]: 区分实际与请求尺寸，校验遮罩/圈选/编号图及真实送模词，标注沿用提示词模式并记录传输路径和回执
 * [POS]: src 的二次编辑归档边界，由应用服务与 lark-sync 共享，不执行 GPU 或飞书写操作
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { normalizeGenerationBatch } from "./generation-batch.mjs";
import { normalizeReferenceImage } from "./reference-image.mjs";
import { resolveImageMaskFillMode } from "./image-mask-fill-workflow.mjs";
import { maskFillInferenceTier, maskFillReferencePurpose, normalizeMaskFillOperation } from "../public/image-mask-fill-geometry.js";
import { MODEL_CONFIGS } from "./model-config.mjs";
import { MARK_EDIT_MODE } from "./image-mark-edit.mjs";

export const IMAGE_MASK_FILL_ARCHIVE_FEATURE_LABEL = "二次编辑";
export const IMAGE_MASK_FILL_ARCHIVE_MODEL_LABEL = "Flux2 Klein 9B · 二次编辑";
export const IMAGE_MASK_FILL_ARCHIVE_FIELDS = Object.freeze({
  "二次编辑模式": "select", "局部推理尺寸（px）": "number", "遮罩扩展（px）": "number",
  "二次编辑工作流版本": "text", "遮罩图": "attachment", "编辑参考图": "attachment", "框选原图": "attachment",
});
export const IMAGE_MASK_FILL_ARCHIVE_MODE_LABELS = Object.freeze(["提示词编辑", "参考图编辑"]);

export function maskFillRecordFields(workflow) {
  if (workflow?.feature !== "image-mask-fill") return {};
  const mode = resolveImageMaskFillMode(workflow.mode === MARK_EDIT_MODE.key ? "prompt" : workflow.mode);
  if ((workflow.inferenceSize != null && (!Number.isInteger(workflow.inferenceSize) || workflow.inferenceSize < 1 || workflow.inferenceSize > 16384)) || !Number.isInteger(workflow.maskExpand)
    || workflow.maskExpand < 0 || workflow.maskExpand > 256 || !workflow.workflowVersion) throw new TypeError("二次编辑归档参数或版本缺失");
  return { "二次编辑模式": mode.label, "局部推理尺寸（px）": workflow.inferenceSize ?? null,
    "遮罩扩展（px）": workflow.maskExpand, "二次编辑工作流版本": workflow.workflowVersion };
}

export function buildImageMaskFillArchive({ input, validated, result, maskImage = validated.mask, boxedSourceImage = null }) {
  const metadata = result.upstream?.metadata;
  const maskOmitted = validated.provider === "oneapi" && validated.mask == null && metadata?.hasMask === false;
  if (!metadata?.prompt?.trim() || !result.images?.[0]?.url || !validated.source?.imageUrl
    || (!maskOmitted && (!validated.mask?.imageUrl || !maskImage?.imageUrl)) || (maskOmitted && maskImage)) {
    throw new TypeError("二次编辑归档缺少实际完整 Prompt、主图、遮罩或结果图");
  }
  const annotated = validated.mode === MARK_EDIT_MODE.key;
  if (annotated && (!maskOmitted || validated.editRegion || !validated.annotations?.length
    || metadata.mode !== MARK_EDIT_MODE.key || metadata.annotationCount !== validated.annotations.length
    || !isDeepStrictEqual(metadata.annotations, validated.annotations))) {
    throw new TypeError("标注改图的目标或模式与实际提交回执不一致");
  }
  const boxSelected = validated.provider === "oneapi" && (annotated || Boolean(validated.editRegion));
  if (Boolean(boxedSourceImage) !== boxSelected) throw new TypeError("框选归档需独立提供实际提交的圈选标记原图，非框选不能提供");
  if (boxSelected) {
    const encoded = boxedSourceImage.imageUrl?.match(/^data:image\/png;base64,([A-Za-z0-9+/=\r\n]+)$/)?.[1];
    const bytes = encoded ? Buffer.from(encoded, "base64") : null;
    if (!bytes?.length || boxedSourceImage.mimeType !== "image/png" || boxedSourceImage.size !== bytes.length
      || createHash("sha256").update(bytes).digest("hex") !== (annotated ? metadata.submittedGuideSha256 : metadata.submittedSourceSha256)) {
      throw new TypeError(annotated ? "编号定位图 PNG、字节数或 SHA-256 与实际提交回执不一致"
        : "框选原图 PNG、字节数或 SHA-256 与实际提交回执不一致");
    }
  }
  const mode = annotated ? MARK_EDIT_MODE : resolveImageMaskFillMode(validated.mode);
  const maskFillOperation = normalizeMaskFillOperation(validated.maskFillOperation, mode.key);
  if (metadata.maskFillOperation !== maskFillOperation) throw new TypeError("消除操作与实际提交回执不一致");
  const operationFields = maskFillOperation ? { maskFillOperation } : {};
  const fillReferencePurpose = maskFillReferencePurpose(validated.fillReferencePurpose, validated.modelKey, mode.key);
  if (metadata.fillReferencePurpose !== undefined && metadata.fillReferencePurpose !== fillReferencePurpose) {
    throw new TypeError("参考用途与实际提交回执不一致");
  }
  if (mode.key === "reference" && !validated.reference?.imageUrl) throw new TypeError("参考图编辑归档缺少编辑参考图");
  const originalSource = normalizeReferenceImage(input.referenceImages?.[0]);
  const originalReference = mode.key === "reference" ? normalizeReferenceImage(input.fillReferenceImage) : null;
  const tier = maskFillInferenceTier(validated.inferenceTier, validated.modelKey);
  const provider = validated.provider || "comfyui";
  const hasMeasuredInference = provider !== "oneapi" && metadata.inferenceDimensionSource === "history";
  const inferenceSize = hasMeasuredInference ? metadata.inferenceSize ?? null : null;
  const requestedInferenceSize = provider !== "oneapi" && tier.key !== "original" ? validated.inferenceSize : undefined;
  return {
    durationMs: result.durationMs, finalPrompt: metadata.prompt, sourcePrompt: validated.prompt,
    modelLabel: provider === "oneapi" ? MODEL_CONFIGS[validated.modelKey].label
      : validated.modelKey === "qwenImageEdit2511" ? "Qwen Image Edit 2511" : IMAGE_MASK_FILL_ARCHIVE_MODEL_LABEL,
    preview: { ...result.request, ...operationFields, ...(fillReferencePurpose ? { fillReferencePurpose } : {}),
      resolution: result.request?.resolution || tier.key, inferenceSize, requestedInferenceSize, syncMode: "lark", provider, transport: result.upstream.transport },
    referenceImages: [originalSource], resultImage: result.images[0], maskImage, fillReferenceImage: originalReference, boxedSourceImage,
    workflow: { ...normalizeGenerationBatch(input), ...metadata, feature: "image-mask-fill", provider,
      mode: mode.key, ...operationFields, inferenceTier: tier.key, inferenceSize, requestedInferenceSize,
      ...(fillReferencePurpose ? { fillReferencePurpose } : {}),
      inferenceWidth: hasMeasuredInference ? metadata.inferenceWidth ?? null : null,
      inferenceHeight: hasMeasuredInference ? metadata.inferenceHeight ?? null : null, maskExpand: validated.maskExpand,
      workflowId: result.workflow.key, workflowVersion: result.workflow.version,
      promptSource: provider === "oneapi"
        ? result.upstream.transport === "responses-background" ? "submitted Responses background prompt"
          : result.upstream.transport === "responses" ? "submitted Responses prompt" : "submitted Images edits prompt"
        : "submitted ComfyUI text condition", finalPromptCaptured: true, syncMode: "lark",
      originalReferenceSha256: validated.reference?.originalSha256 || null },
  };
}
