/**
 * [INPUT]: 依赖 analysis-diagram-presets 的分析类型、表现风格、色板及默认风格
 * [OUTPUT]: 提供分析图目录版本、选择解析和提示词组合，供工作台预览与服务端送模共用
 * [POS]: 分析图的纯提示词模块，按已核实的底图关系组合类型、风格与配色
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import {
  DEFAULT_ANALYSIS_DIAGRAM,
  findAnalysisDiagramPalette,
  findAnalysisDiagramStyle,
  findAnalysisDiagramType,
} from "./analysis-diagram-presets.js";

export const ANALYSIS_DIAGRAM_PRESET_CATALOG_VERSION = 2;

export function resolveAnalysisDiagramSelection({ analysisType, analysisPaletteId, analysisStyleId } = {}) {
  const type = findAnalysisDiagramType(analysisType);
  if (!type) throw new TypeError("请选择有效的分析图类型");
  const palette = findAnalysisDiagramPalette(analysisPaletteId);
  if (!palette) throw new TypeError("请选择有效的分析图色板");
  const style = findAnalysisDiagramStyle(analysisStyleId ?? DEFAULT_ANALYSIS_DIAGRAM.analysisStyleId);
  if (!style) throw new TypeError("请选择有效的表现风格");
  return { type, palette, style };
}

export function composeAnalysisDiagramPrompt({ type, palette, style }, sourcePrompt = "") {
  const requirement = String(sourcePrompt ?? "").trim();
  const { background, secondary, primary, accent, text } = palette.roles;
  return [
    `依据上传的分析底图绘制图面，分析类型为「${type.label}」，采用「${style.label}」表现风格和「${palette.label}」色板。`,
    "保留底图可确认的比例、边界、已知方位、关键点位及连通关系。按分析类型调整视角或拆分图层时，以已有构成为依据。地点、结构、日照、流量或历史阶段等缺少可靠材料时，只表达能确认的关系，推演和概念表达应明确标为示意。",
    type.prompt,
    style.prompt,
    `配色使用 ${palette.colors.join("、")}。背景 ${background}，次要区域与底图层 ${secondary}，主分析图层 ${primary}，重点 ${accent}，轮廓与文字 ${text}。`,
    "完整纳入分析范围，留出图例与注释空间。图例的色块、线型和符号与实际标注一一对应。标签使用必要的简体中文短语，图面只呈现分析内容。",
    requirement && `补充要求（以底图事实和所选风格、色板为准）：${requirement}`,
  ].filter(Boolean).join("\n");
}
