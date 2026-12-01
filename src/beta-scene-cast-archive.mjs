/**
 * [INPUT]: 依赖批次冻结的角色和原始参考图摘要、人物/宠物服务的实际送模和成图回执、Beta 附件下载与生成记录字段
 * [OUTPUT]: 提供添加人物/宠物的归档标签、无图片数据的配置快照、最终提示词和实际回执投影，以及归档和冷恢复校验
 * [POS]: src 的 Beta 添加人物/宠物归档合同，供 beta-base 逐场景与模型写入独立跑图明细
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { downloadBetaAttachment } from "./beta-base-attachments.mjs";
import { betaBaseContractError } from "./beta-base-schema.mjs";
import { buildRecordFields } from "./lark-sync.mjs";
import { MODEL_CONFIGS } from "./model-config.mjs";

export const BETA_SCENE_CAST_LABEL = "添加人物/宠物";
const sha256 = value => createHash("sha256").update(value).digest("hex");

function referenceIdentity({ role, subjectIndex, imageIndex, fileName, mimeType,
  originalWidth, originalHeight, originalSha256, originalSizeBytes }) {
  return { role, ...(subjectIndex == null ? {} : { subjectIndex }), imageIndex, fileName, mimeType,
    originalWidth, originalHeight, originalSha256, originalSizeBytes };
}

export function sceneCastArchiveSnapshot(input) {
  if (input.featureMode !== "sceneCast" || !input.sceneCast) return {};
  const { cast, requirements, references, workflowVersion } = input.sceneCast;
  return { sceneCast: { cast, requirements, references: references.map(referenceIdentity), workflowVersion } };
}

export function sceneCastArchiveReferences(input) {
  const images = input.sceneCastReferenceImages || [];
  if (input.referenceImages?.length !== 1 || !Array.isArray(input.sceneCast?.references)
    || input.sceneCast.references.length !== images.length) {
    throw betaBaseContractError("添加人物/宠物归档缺少场景原图或冻结参考图");
  }
  return images;
}

export function sceneCastGeneratedFields(result) {
  const { request, upstream, workflow } = result;
  const { prompt, referenceImageCount, ...receipt } = upstream.metadata;
  const fields = buildRecordFields({ finalPrompt: prompt, durationMs: result.durationMs, modelLabel: workflow.label,
    preview: { ...request, referenceImageCount, transport: upstream.transport },
    workflow: { ...receipt, feature: "scene-cast", workflowId: workflow.key, workflowVersion: workflow.version,
      model: request.model, modelKey: request.modelKey, provider: request.provider, cast: request.cast,
      requirements: request.requirements, resolvedRatio: request.resolvedRatio,
      requestedSize: request.size, requestId: upstream.requestId, usageCost: upstream.usageCost } });
  return { "最终 Prompt": fields["最终 Prompt"], "生成参数": fields["生成参数"] };
}

export function verifySceneCastArchive(fields, snapshot, resultBytes) {
  let parameters;
  try { parameters = JSON.parse(fields["生成参数"]); }
  catch (cause) { throw betaBaseContractError("添加人物/宠物缺少实际生成参数", cause); }
  const frozen = snapshot.sceneCast;
  const actual = parameters?.workflow;
  const references = actual?.referenceImages;
  if (!frozen || !actual || actual.feature !== "scene-cast" || actual.workflowId !== "scene-cast"
    || !actual.workflowVersion || (frozen.workflowVersion && actual.workflowVersion !== frozen.workflowVersion)
    || fields["Prompt / 工作流版本"] !== `${actual.workflowId}@${actual.workflowVersion}`
    || actual.modelKey !== snapshot.modelKey || actual.model !== MODEL_CONFIGS[snapshot.modelKey]?.id || actual.provider !== "oneapi"
    || !isDeepStrictEqual(actual.cast, frozen.cast) || (actual.requirements || "") !== (frozen.requirements || "")
    || parameters.ratio !== snapshot.ratio || parameters.resolution !== snapshot.resolution
    || (parameters.quality ?? null) !== (snapshot.quality ?? null) || parameters.outputFormat !== "png"
    || !Array.isArray(references) || parameters.referenceImageCount !== frozen.references.length + 1
    || references.some((reference, index) => reference.imageIndex !== index + 2)
    || !isDeepStrictEqual(references.map(referenceIdentity), frozen.references)) {
    throw betaBaseContractError("添加人物/宠物实际角色、参考图顺序、模型或出图设置与冻结配置不一致");
  }
  const prompt = fields["最终 Prompt"];
  if (typeof prompt !== "string" || !prompt.trim() || sha256(prompt) !== actual.submittedPromptSha256
    || !/^[a-f0-9]{64}$/.test(actual.sourceSha256)
    || sha256(resultBytes) !== actual.outputSha256
    || fields["尺寸"] !== `${actual.actualOutputWidth}x${actual.actualOutputHeight}`) {
    throw betaBaseContractError("添加人物/宠物最终提示词、原图摘要或成图尺寸和摘要不一致");
  }
  return actual;
}

export async function verifyRecoveredSceneCastInputs(run, config, recordId, fields, actual, directory) {
  const inputFiles = [...fields["输入图"], ...(fields["风格参考图"] || [])];
  const originals = [actual.sourceSha256, ...actual.referenceImages.map(reference => reference.originalSha256)];
  await Promise.all(inputFiles.map(async (file, index) => {
    const bytes = await downloadBetaAttachment(run, config, recordId, file.file_token, `scene-cast-input-${index}`, directory);
    if (bytes.length !== Number(file.size) || sha256(bytes) !== originals[index]) {
      throw betaBaseContractError("已有添加人物/宠物任务的场景原图或角色参考图摘要不一致");
    }
  }));
}
