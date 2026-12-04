/**
 * [INPUT]: 依赖批量家具广告的冻结场景、导演、送模回执与成片原件
 * [OUTPUT]: 提供家具宣传图的场景参数、配置快照与归档校验
 * [POS]: src 的批量家具宣传图飞书归档合同，由 beta-base.mjs 在同步与恢复时使用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { betaBaseContractError } from "./beta-base-schema.mjs";
import { readImageHeader } from "./image-dimensions.mjs";

export const BETA_FURNITURE_SHOWCASE_LABEL = "家具宣传图";

export function furnitureShowcaseSceneParameters(input) {
  if (input.featureMode !== "furnitureShowcase") return {};
  return { scene: input.scene, composition: input.composition, lighting: input.lighting, detailTarget: input.detailTarget };
}

export function furnitureShowcaseArchiveSnapshot(input) {
  if (input.featureMode !== "furnitureShowcase") return {};
  return {
    ...furnitureShowcaseSceneParameters(input), directorModelKey: input.directorModelKey,
    furnitureSceneTemplate: input.furnitureSceneTemplate, furnitureDirectorPrompt: input.furnitureDirectorPrompt,
    furnitureWorkflowVersion: input.furnitureWorkflowVersion,
  };
}

const sha256 = value => createHash("sha256").update(value).digest("hex");
const isDigest = value => /^[a-f0-9]{64}$/.test(value || "");

export function verifyFurnitureShowcaseArchive(fields, snapshot, imageBytes) {
  let parameters;
  try { parameters = JSON.parse(fields["生成参数"]); }
  catch { throw betaBaseContractError("家具宣传图缺少实际生成参数"); }
  const { workflow } = parameters || {};
  const actual = workflow?.furnitureShowcase;
  const expected = { modelKey: snapshot.modelKey, directorModelKey: snapshot.directorModelKey,
    ratio: snapshot.ratio, resolution: snapshot.resolution, composition: snapshot.composition, lighting: snapshot.lighting };
  if (!actual || workflow.key !== "furniture-showcase" || workflow.version !== snapshot.furnitureWorkflowVersion
    || !snapshot.furnitureSceneTemplate || !isDeepStrictEqual(actual.sceneTemplate, snapshot.furnitureSceneTemplate)
    || !snapshot.furnitureDirectorPrompt || !isDeepStrictEqual(actual.directorPrompt, snapshot.furnitureDirectorPrompt)
    || Object.entries(expected).some(([key, value]) => value != null && actual[key] !== value)) {
    throw betaBaseContractError("家具宣传图实际场景、导演或出图配置与冻结配置不一致");
  }
  const finalPrompt = fields["最终 Prompt"];
  if (parameters.referenceImageCount !== 1 || !isDigest(actual.originalSha256) || !isDigest(actual.submittedSha256)
    || typeof finalPrompt !== "string" || !finalPrompt.trim() || sha256(finalPrompt) !== actual.submittedPromptSha256
    || parameters.submittedPromptSha256 !== actual.submittedPromptSha256) {
    throw betaBaseContractError("家具宣传图实际送模原图或最终提示词回执不一致");
  }
  const { width, height } = readImageHeader(imageBytes) || {};
  if (!width || !height || `${width}x${height}` !== fields["尺寸"]
    || width !== actual.actualOutputWidth || height !== actual.actualOutputHeight || sha256(imageBytes) !== actual.outputSha256) {
    throw betaBaseContractError("家具宣传图成片尺寸或原件摘要与回执不一致");
  }
  return actual;
}
