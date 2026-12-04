/**
 * [INPUT]: 依赖飞书分析图模板编码、立早自然光附件的时段对照及秋炎家具尺寸模板的变量
 * [OUTPUT]: 提供分析图功能标识、模板参考图数量、参数字段、参数归一化与固定提示词变量替换
 * [POS]: public 的分析图输入合同，供工作台表单和服务端生成共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export const ANALYSIS_DIAGRAM_MODE = "analysisDiagram";

const COLOR_TEMPLATE = "analysis-lizao-color";
const DAYLIGHT_TEMPLATE = "analysis-lizao-daylight";
const FURNITURE_DIMENSION_TEMPLATE = "analysis-qiuyan-furniture-dimension";

const DAYLIGHT_PERIODS = {
  上午: {
    time_point: "09:00",
    strong_direction: "东向、东南向外窗附近",
    medium_direction: "南向区域、客厅中部、阳台开口附近",
    weak_direction: "西向、北向远窗区域、门厅、卫生间和内部过道",
  },
  中午: {
    time_point: "12:00",
    strong_direction: "南向外窗和南向阳台附近",
    medium_direction: "东向、西向区域、客厅中部",
    weak_direction: "北向区域、门厅、卫生间和内部过道",
  },
  下午: {
    time_point: "15:00",
    strong_direction: "西向、西南向外窗附近",
    medium_direction: "南向区域、客厅中部、阳台开口附近",
    weak_direction: "东向、北向远窗区域、门厅、卫生间和内部过道",
  },
};

const DAYLIGHT_FIELDS = Object.freeze([
  Object.freeze({
    key: "season", label: "分析季节", type: "select", required: true,
    options: Object.freeze(["春季", "夏季", "秋季", "冬季"]),
  }),
  Object.freeze({
    key: "timePeriod", label: "分析时段", type: "select", required: true,
    options: Object.freeze(Object.keys(DAYLIGHT_PERIODS)),
  }),
]);

const FURNITURE_DIMENSION_FIELDS = Object.freeze([
  Object.freeze({ key: "widthMm", label: "总宽（毫米）", type: "integer", required: false }),
  Object.freeze({ key: "depthMm", label: "总深（毫米）", type: "integer", required: false }),
  Object.freeze({ key: "heightMm", label: "总高（毫米）", type: "integer", required: false }),
]);

const NO_FIELDS = Object.freeze([]);

export function analysisTemplateReferenceCount(code) {
  return code === COLOR_TEMPLATE ? 2 : 1;
}

export function analysisTemplateParameterFields(code) {
  if (code === DAYLIGHT_TEMPLATE) return DAYLIGHT_FIELDS;
  if (code === FURNITURE_DIMENSION_TEMPLATE) return FURNITURE_DIMENSION_FIELDS;
  return NO_FIELDS;
}

export function normalizeAnalysisTemplateParameters(code, parameters) {
  if (parameters != null && (typeof parameters !== "object" || Array.isArray(parameters))) {
    throw new TypeError("分析图模板参数格式无效");
  }
  const normalized = {};
  for (const { key, label, type, options } of analysisTemplateParameterFields(code)) {
    const value = parameters?.[key];
    if (type === "select") {
      if (!options.includes(value)) throw new TypeError(`请选择有效的${label}`);
      normalized[key] = value;
      continue;
    }
    const input = typeof value === "string" ? value.trim() : value;
    if (input == null || input === "") continue;
    const number = typeof input === "string" && /^\d+$/.test(input) ? Number(input) : input;
    if (!Number.isSafeInteger(number) || number <= 0) {
      throw new TypeError(`${label}须为正整数`);
    }
    normalized[key] = number;
  }
  return normalized;
}

export function renderAnalysisTemplatePrompt(code, prompt, parameters) {
  if (typeof prompt !== "string") throw new TypeError("分析图模板正文格式无效");
  const values = normalizeAnalysisTemplateParameters(code, parameters);
  let replacements = {};
  if (code === DAYLIGHT_TEMPLATE) {
    replacements = {
      season: values.season,
      time_period: values.timePeriod,
      weather: "晴天",
      hemisphere: "北半球",
      north_direction: "以户型图北向箭头为准",
      ...DAYLIGHT_PERIODS[values.timePeriod],
    };
  } else if (code === FURNITURE_DIMENSION_TEMPLATE) {
    const { widthMm = "未提供", depthMm = "未提供", heightMm = "未提供" } = values;
    replacements = { widthMm, depthMm, heightMm };
  }
  return prompt.replace(/\{\{([^{}\r\n]+)\}\}/g, (_, key) => {
    if (!Object.hasOwn(replacements, key)) throw new TypeError(`分析图模板变量未配置：${key}`);
    return replacements[key];
  });
}
