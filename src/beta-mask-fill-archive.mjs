/**
 * [INPUT]: 依赖二次编辑冻结请求、模型目录、送模回执和 Beta 原件与成品字节
 * [OUTPUT]: 提供二次编辑配置快照、既有参考附件的遮罩和编辑参考图角色、入档与冷恢复的证据核验
 * [POS]: src 的 Beta 二次编辑归档合同，由 beta-base 消费，不提交生成或写飞书
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { MASK_FILL_ANNOTATION_MODE, maskFillModel } from "../public/image-mask-fill-geometry.js";
import { betaBaseContractError } from "./beta-base-schema.mjs";
import { MODEL_CONFIGS } from "./model-config.mjs";

const isSha256 = value => /^[0-9a-f]{64}$/.test(value || "");

export function maskFillArchiveReferences(input) {
  return [input.maskImage, input.fillReferenceImage].filter(Boolean);
}

export function maskFillArchiveSnapshot(input) {
  if (input.featureMode !== "imageMaskFill") return {};
  return {
    maskFillModel: input.maskFillModel,
    maskFillMode: input.maskFillMode,
    maskFillOperation: input.maskFillOperation,
    maskExpand: input.maskExpand,
    inferenceTier: input.inferenceTier,
    outputResolution: input.outputResolution,
    fillReferencePurpose: input.fillReferencePurpose,
    editRegion: input.editRegion,
    annotations: input.annotations,
    expectedSourceSha256: input.expectedSourceSha256,
    maskFillAttachmentRoles: [input.maskImage && "drawn-mask", input.fillReferenceImage && "edit-reference"].filter(Boolean),
  };
}

export function verifyBetaMaskFillArchive(fields, snapshot, { resultBytes, sourceSha256, auxiliarySha256 }) {
  let parameters;
  try { parameters = JSON.parse(fields["生成参数"]); }
  catch (cause) { throw betaBaseContractError("二次编辑缺少实际生成参数", cause); }
  const workflow = parameters?.workflow;
  const model = maskFillModel(snapshot.maskFillModel);
  const annotated = snapshot.maskFillMode === MASK_FILL_ANNOTATION_MODE;
  const hasMask = snapshot.maskFillAttachmentRoles.includes("drawn-mask");
  const hasReference = snapshot.maskFillAttachmentRoles.includes("edit-reference");
  const expectedModel = model.provider === "oneapi" ? MODEL_CONFIGS[model.key].id : model.key;
  const actualModel = model.provider === "oneapi" ? workflow?.model : workflow?.maskFillModel
    || (workflow?.workflowId === "flux2-mask-fill" ? "flux2Klein" : null);
  if (workflow?.feature !== "image-mask-fill" || workflow.provider !== model.provider || actualModel !== expectedModel
    || workflow.mode !== snapshot.maskFillMode || workflow.maskFillOperation !== snapshot.maskFillOperation
    || !isDeepStrictEqual(workflow.editRegion ?? null, snapshot.editRegion ?? null)
    || (snapshot.inferenceTier !== undefined && workflow.inferenceTier !== snapshot.inferenceTier)
    || (snapshot.outputResolution !== undefined && parameters.resolution !== snapshot.outputResolution)
    || (snapshot.quality !== undefined && parameters.quality !== snapshot.quality)
    || (snapshot.fillReferencePurpose !== undefined && workflow.fillReferencePurpose !== snapshot.fillReferencePurpose)
    || (snapshot.maskExpand !== undefined && workflow.maskExpand !== (hasMask ? snapshot.maskExpand : 0))
    || (workflow.hasMask !== undefined && workflow.hasMask !== hasMask)
    || parameters.referenceImageCount !== (annotated || hasReference ? 2 : 1)
    || !workflow.workflowVersion || fields["Prompt / 工作流版本"] !== `${workflow.workflowId}@${workflow.workflowVersion}`) {
    throw betaBaseContractError("二次编辑实际模式、模型、选区、参数或工作流与冻结配置不一致");
  }
  if (annotated && (!isDeepStrictEqual(workflow.annotations, snapshot.annotations)
    || workflow.annotationCount !== snapshot.annotations?.length || !isSha256(workflow.submittedGuideSha256))) {
    throw betaBaseContractError("标注改图实际编号、说明或定位图摘要与冻结配置不一致");
  }
  const finalPrompt = fields["最终 Prompt"];
  if (typeof finalPrompt !== "string" || !finalPrompt.trim() || workflow.finalPromptCaptured !== true
    || workflow.prompt !== finalPrompt || workflow.sourcePrompt !== String(fields["输入文本"] ?? "")) {
    throw betaBaseContractError("二次编辑用户原文或实际送模 Prompt 与回执不一致");
  }
  const auxiliary = snapshot.maskFillAttachmentRoles.map(role => role === "drawn-mask"
    ? workflow.drawnMaskSha256 || workflow.maskSha256 : workflow.originalReferenceSha256);
  if (!isSha256(sourceSha256) || workflow.originalSourceSha256 !== sourceSha256
    || (snapshot.expectedSourceSha256 && snapshot.expectedSourceSha256 !== sourceSha256)
    || auxiliary.some(sha => !isSha256(sha)) || !isDeepStrictEqual(auxiliary, auxiliarySha256)) {
    throw betaBaseContractError("二次编辑主图、遮罩或编辑参考图的原件 SHA-256 与回执不一致");
  }
  const width = workflow.actualOutputWidth ?? workflow.outputWidth;
  const height = workflow.actualOutputHeight ?? workflow.outputHeight;
  if (createHash("sha256").update(resultBytes).digest("hex") !== workflow.outputSha256
    || parameters.actualOutputFormat !== parameters.outputFormat || fields["尺寸"] !== `${width}x${height}`) {
    throw betaBaseContractError("二次编辑成品格式、实际尺寸或 SHA-256 与回执不一致");
  }
}
