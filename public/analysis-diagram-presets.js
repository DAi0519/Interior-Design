/**
 * [INPUT]: 依赖分析图模板与采集快照中的 12 套命名色板
 * [OUTPUT]: 提供完整类型、风格、色板、默认选择及按 ID 查找
 * [POS]: AI设计分析图的共享目录，供参数面板与服务端生成请求消费
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { DEFAULT_ANALYSIS_DIAGRAM_STYLE } from "./analysis-diagram-templates.js";

export { ANALYSIS_DIAGRAM_TYPES, ANALYSIS_DIAGRAM_STYLES, DEFAULT_ANALYSIS_DIAGRAM_STYLE,
  findAnalysisDiagramType, findAnalysisDiagramStyle } from "./analysis-diagram-templates.js";
export const ANALYSIS_DIAGRAM_MODE = "analysisDiagram";

function palette(id, label, colors, { primary = 2, accent = 3, text = 4 } = {}) {
  return Object.freeze({
    id,
    label,
    colors: Object.freeze(colors),
    roles: Object.freeze({
      background: colors[0],
      secondary: colors[1],
      primary: colors[primary],
      accent: colors[accent],
      text: typeof text === "number" ? colors[text] : text,
    }),
  });
}

// --- 来源：fenxitu.cn/secai/，2026-11-27 核验，保留原始展示顺序 ---
export const ANALYSIS_DIAGRAM_PALETTES = Object.freeze([
  palette("mint", "日系薄荷", ["#F3F1EA", "#CFE3D8", "#8FC1B5", "#4E8D86", "#2F4858"]),
  palette("morandi", "莫兰迪灰绿", ["#E9E4DC", "#C9C2B5", "#A3AE9E", "#7D8C7A", "#5B6457"]),
  palette("jingsai", "竞赛橙蓝", ["#F5F2EC", "#F2A541", "#F06A3B", "#2D6A8F", "#1B2F45"], { primary: 3, accent: 2 }),
  palette("shengtai", "生态绿", ["#F1F5E8", "#C7DFA3", "#8CC152", "#4C9A52", "#2E5E3A"]),
  palette("nuanyang", "暖阳橘粉", ["#FFF4E6", "#FFD3A5", "#FD9E6A", "#E86A5C", "#6B4E71"]),
  palette("qinglan", "清冷蓝灰", ["#EEF2F5", "#C8D5DF", "#8FA9BD", "#4F6D85", "#263B4D"]),
  palette("niupizhi", "复古牛皮纸", ["#EFE2C8", "#D9BF94", "#B08A5B", "#7A5C3E", "#3B2F2A"]),
  palette("hongdian", "黑白红点缀", ["#FFFFFF", "#D9D9D9", "#8C8C8C", "#1E1E1E", "#E0322B"], { accent: 4, text: 3 }),
  palette("makalong", "马卡龙", ["#FDF6F0", "#F9C6C9", "#BFD7EA", "#C3E5AE", "#F6E3A1"], { text: "#202024" }),
  palette("dadi", "大地色", ["#F2EBDD", "#D6C3A1", "#A68A64", "#6E7B5B", "#43493A"]),
  palette("shuimo", "水墨灰", ["#F7F6F2", "#D7D5CF", "#9E9B94", "#5C5A55", "#2B2A28"]),
  palette("yejing", "夜景霓虹", ["#1B1E3C", "#3A3F7A", "#2EC4B6", "#FF6B9A", "#FFD166"]),
]);

export const DEFAULT_ANALYSIS_DIAGRAM = Object.freeze({
  analysisType: "functional-zoning",
  analysisPaletteId: "jingsai",
  analysisStyleId: DEFAULT_ANALYSIS_DIAGRAM_STYLE,
});

export function findAnalysisDiagramPalette(id) {
  return ANALYSIS_DIAGRAM_PALETTES.find((preset) => preset.id === id);
}
