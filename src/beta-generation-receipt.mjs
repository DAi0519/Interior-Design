/**
 * [INPUT]: 依赖主工作台归档字段映射与批量生成结果
 * [OUTPUT]: 提供批量结果版本摘要、费用和主工作台归档字段投影
 * [POS]: src 的批量生成回执适配器，由 beta-base.mjs 和服务端使用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { buildRecordFields } from "./lark-sync.mjs";
import { isLightingReference } from "../public/refined-flux-reference.js";

const compactObject = value => Object.fromEntries(Object.entries(value).filter(([, entry]) =>
  entry !== undefined && entry !== null && entry !== ""));

export function betaResultVersion(result = {}) {
  const workflowVersion = result.upstream?.metadata?.workflowVersion || result.workflow?.version;
  const workflowKey = result.upstream?.metadata?.workflowId || result.workflow?.key;
  const atmospherePrompt = result.atmospherePrompt || result.workflow?.atmospherePrompt;
  const lighting = result.refinedLighting || result.workflow?.refinedLighting;
  const panoramaLighting = result.panoramaLighting || result.workflow?.panoramaLighting || result.request?.panoramaLighting;
  const beautificationLighting = result.effectBeautificationLighting || result.workflow?.effectBeautificationLighting || result.request?.effectBeautificationLighting;
  const metadata = result.upstream?.metadata || result.workflow || {};
  const postUpscale = metadata.postUpscale;
  const postUpscaleKey = postUpscale?.workflowId || metadata.upscaleWorkflowKey;
  const postUpscaleVersion = postUpscale?.workflowVersion || metadata.upscaleWorkflowVersion;
  const values = [
    workflowKey && workflowVersion ? `${workflowKey}@${workflowVersion}` : null,
    postUpscaleKey && postUpscaleVersion ? `${postUpscaleKey}@${postUpscaleVersion}` : null,
    result.prompt?.code && result.prompt?.version
      ? `${result.prompt.code}@v${result.prompt.version}`
      : null,
    atmospherePrompt?.code && atmospherePrompt?.version
      ? `${atmospherePrompt.code}@v${atmospherePrompt.version}`
      : null,
    result.promptAgent?.version ? `Prompt Agent v${result.promptAgent.version}` : null,
    result.style?.code && result.style?.version
      ? `${result.style.code}@v${result.style.version}`
      : null,
    ...[lighting?.rule, lighting?.preset].map(asset => asset?.code && asset?.version ? `${asset.code}@v${asset.version}` : null),
    panoramaLighting?.preset?.code && panoramaLighting.preset.version
      ? `${panoramaLighting.preset.code}@v${panoramaLighting.preset.version}` : null,
    beautificationLighting?.preset?.code && beautificationLighting.preset.version
      ? `${beautificationLighting.preset.code}@v${beautificationLighting.preset.version}` : null,
    lighting?.mode === "preset" && isLightingReference(lighting) ? lighting.execution : null,
  ].filter(Boolean);
  return [...new Set(values)].join(" · ");
}

export function betaResultCostUsd(result = {}) {
  const raw = result.upstream?.metadata?.costUsd
      ?? result.upstream?.metadata?.usageCost?.costUsd
      ?? result.upstream?.usageCost?.costUsd;
  if (raw == null || raw === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

// 仅供 Beta 服务端归档消费，不写旧表，也不进入浏览器任务快照。
export function captureBetaGenerationArchive(input) {
  const fields = buildRecordFields(input);
  return {
    generationId: null,
    status: "skipped",
    archiveFields: { ...compactObject({
      "场景标签": [fields["空间类型"], fields["其他空间类型"]].filter(Boolean),
      "最终 Prompt": fields["最终 Prompt"],
      "设计方式": fields["设计方式"],
      "风格选择": fields["风格选择"],
      "家具选择": fields["家具选择"],
      "Prompt融合": fields["Prompt融合"],
      "Agent 编码": fields["Agent 编码"],
      "Agent 版本": fields["Agent 版本"],
      "生成参数": fields["生成参数"],
    }), ...(input.workflow?.feature === "image-upscale" ? { "最终 Prompt": "" } : {}) },
  };
}

