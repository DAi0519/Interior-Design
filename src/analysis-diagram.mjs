/**
 * [INPUT]: 依赖 analysis-diagram-prompt 的选择解析与提示词组合，依赖 model-config 的图片请求与提示词长度合同
 * [OUTPUT]: 提供分析图请求准入、服务端提示词，以及随逐图回执与归档保存的类型、表现风格和配色快照
 * [POS]: src 的分析图编排边界，供生成任务预检与执行复用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { ANALYSIS_DIAGRAM_MODE } from "../public/analysis-diagram-presets.js";
import { composeAnalysisDiagramPrompt, resolveAnalysisDiagramSelection } from "../public/analysis-diagram-prompt.js";
import { createGenerationRequest, USER_PROMPT_LENGTH } from "./model-config.mjs";

export const ANALYSIS_DIAGRAM_ARCHIVE_FEATURE = "analysis-diagram";
export const ANALYSIS_DIAGRAM_ARCHIVE_LABEL = "分析图";

function validationError(message) {
  return Object.assign(new TypeError(message), { statusCode: 400 });
}

export function assertAnalysisDiagramFeature(input, featureMode) {
  if (featureMode !== ANALYSIS_DIAGRAM_MODE && [input?.analysisType, input?.analysisPaletteId, input?.analysisStyleId].some(value => value != null)) {
    throw validationError("分析类型、表现风格和分析图色板仅适用于分析图");
  }
}

export function createAnalysisDiagramRequest(input) {
  let selection;
  try {
    selection = resolveAnalysisDiagramSelection(input);
  } catch (error) {
    throw validationError(error.message);
  }
  const { type, palette, style } = selection;
  if (!Array.isArray(input.referenceImages) || input.referenceImages.length !== 1) {
    throw validationError("分析图需要且只允许 1 张分析底图");
  }
  const sourcePrompt = String(input.prompt ?? "").trim();
  if (sourcePrompt.length > USER_PROMPT_LENGTH.max) {
    throw validationError(`补充要求不能超过 ${USER_PROMPT_LENGTH.max} 字符`);
  }

  const prompt = composeAnalysisDiagramPrompt(selection, sourcePrompt);
  const generation = createGenerationRequest({ ...input, featureMode: ANALYSIS_DIAGRAM_MODE, prompt }, {
    compiledPrompt: true,
    preferSourceAspect: input.ratioMode === "auto",
  });
  const source = generation.preview.referenceImages[0];
  if (!source?.width || !source?.height) throw validationError("无法读取分析底图的真实尺寸");

  const analysis = {
    analysisType: type.id,
    analysisTypeLabel: type.label,
    analysisStyleId: style.id,
    analysisStyleLabel: style.label,
    analysisPaletteId: palette.id,
    analysisPaletteLabel: palette.label,
    analysisColors: [...palette.colors],
    analysisRoles: { ...palette.roles },
    analysisPromptVersion: 2,
  };
  return { ...generation, analysis, preview: { ...generation.preview, ...analysis } };
}
