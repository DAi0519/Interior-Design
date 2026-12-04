/**
 * [INPUT]: 依赖飞书已上架的分析图模板快照、共享模板输入合同和通用模型请求
 * [OUTPUT]: 提供模板身份准入、实际送模词及可追溯的逐图回执快照
 * [POS]: src 的分析图编排边界，供任务入队预检与冻结执行共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { ANALYSIS_DIAGRAM_MODE, analysisTemplateReferenceCount, normalizeAnalysisTemplateParameters,
  renderAnalysisTemplatePrompt } from "../public/analysis-diagram-template-contract.js";
import { createGenerationRequest, MODEL_CONFIGS } from "./model-config.mjs";

export const ANALYSIS_DIAGRAM_ARCHIVE_FEATURE = "analysis-diagram";
export const ANALYSIS_DIAGRAM_ARCHIVE_LABEL = "分析图";

const LEGACY_FIELDS = ["analysisType", "analysisPaletteId", "analysisStyleId"];
const TEMPLATE_FIELDS = ["analysisTemplateCode", "analysisTemplateVersion", "analysisTemplateRecordId",
  "analysisTemplateSha256", "analysisTemplateParameters"];

function validationError(message, statusCode = 400) {
  return Object.assign(new TypeError(message), { statusCode });
}

export function assertAnalysisDiagramFeature(input, featureMode) {
  if (featureMode !== ANALYSIS_DIAGRAM_MODE && [...LEGACY_FIELDS, ...TEMPLATE_FIELDS].some(key => input?.[key] != null)) {
    throw validationError("分析图模板参数仅适用于分析图");
  }
  if (featureMode === ANALYSIS_DIAGRAM_MODE && LEGACY_FIELDS.some(key => input?.[key] != null)) {
    throw validationError("请刷新工作台并选择飞书分析图模板", 409);
  }
}

export function analysisDiagramPromptSnapshot(input, templates) {
  if (!input.analysisTemplateCode) throw validationError("请选择分析图模板");
  const template = templates.find(entry => entry.code === input.analysisTemplateCode);
  if (!template?.prompt) throw validationError(template?.reason || "所选模板没有飞书上架提示词，请刷新模板", 409);
  return Object.freeze({ ...template });
}

export function createAnalysisDiagramRequest(input, template) {
  assertAnalysisDiagramFeature(input, ANALYSIS_DIAGRAM_MODE);
  if (!template?.prompt || input.analysisTemplateCode !== template.code || input.analysisTemplateVersion !== template.version
    || input.analysisTemplateRecordId !== template.recordId || input.analysisTemplateSha256 !== template.sha256) {
    throw validationError("分析图提示词版本已变更，请刷新模板后重新提交", 409);
  }
  if (String(input.prompt ?? "").trim()) throw validationError("分析图提示词由飞书模板提供");

  const required = analysisTemplateReferenceCount(template.code);
  if (!Array.isArray(input.referenceImages) || input.referenceImages.length !== required) {
    throw validationError(required === 2 ? "请按顺序上传空间原图和版式参考图各 1 张" : "请上传 1 张分析底图");
  }
  if (required > (MODEL_CONFIGS[input.modelKey]?.maxReferenceImages ?? 4)) {
    throw validationError("所选分析图模板需要支持两张参考图的模型");
  }

  let parameters, prompt;
  try {
    parameters = normalizeAnalysisTemplateParameters(template.code, input.analysisTemplateParameters);
    prompt = renderAnalysisTemplatePrompt(template.code, template.prompt, parameters);
  } catch (error) {
    throw validationError(error.message, error.statusCode || 400);
  }
  const generation = createGenerationRequest({ ...input, featureMode: ANALYSIS_DIAGRAM_MODE, prompt }, {
    compiledPrompt: true,
    preferSourceAspect: input.ratioMode === "auto",
  });
  if (generation.preview.referenceImages.some(image => !image.width || !image.height)) {
    throw validationError("无法读取分析图参考图片的真实尺寸");
  }
  const analysis = {
    analysisTemplateCode: template.code,
    analysisTemplateLabel: template.label,
    analysisTemplateVersion: template.version,
    analysisTemplateRecordId: template.recordId,
    analysisTemplateSha256: template.sha256,
    analysisTemplateParameters: parameters,
  };
  return { ...generation, analysis, preview: { ...generation.preview, ...analysis } };
}
