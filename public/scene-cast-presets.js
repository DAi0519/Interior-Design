/**
 * [INPUT]: 依赖添加人物/宠物的随机生成选项与公开模型尺寸和质量目录
 * [OUTPUT]: 提供人数上限、人物年龄段、性别、猫狗种类与多模型共同出图规格
 * [POS]: public 的人宠预设，供独立工作台与批量跑图共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export const MAX_SCENE_CAST_PEOPLE = 3;
export const CAST_PRESETS = {
  age: ["儿童", "青少年", "青年", "中年", "老年"],
  gender: ["女性", "男性"],
  species: ["猫", "狗"],
};

export const QUALITY_LABELS = { low: "低", medium: "中", high: "高", xhigh: "极高", max: "最高" };
const choices = (values, labels = {}) => values.map(value => ({ value, label: labels[value] || value }));

function commonOptions(models, values) {
  const [first, ...others] = models;
  return first ? values(first).filter(value => others.every(model => values(model).includes(value))) : [];
}

export function sceneCastOutputOptions(models, { currentRatio, currentResolution, currentQuality } = {}) {
  const resolutions = commonOptions(models, model => model.outputResolutions
    ?? [...new Set(Object.values(model.sizes || {}).flatMap(Object.keys))]);
  const preferredResolution = models[0]?.defaultOutputResolution || models[0]?.defaultResolution;
  const resolution = resolutions.includes(currentResolution) ? currentResolution
    : resolutions.includes("2K") ? "2K" : resolutions.includes(preferredResolution) ? preferredResolution : resolutions[0];
  const ratios = commonOptions(models, model => Object.keys(model.sizes || {})
    .filter(ratio => model.sizes[ratio]?.[resolution]));
  const qualityModels = models.filter(model => model.qualityOptions?.length);
  const qualities = commonOptions(qualityModels, model => model.qualityOptions);
  const quality = qualities.includes(currentQuality) ? currentQuality
    : qualities.includes(qualityModels[0]?.defaultQuality) ? qualityModels[0].defaultQuality : qualities[0];
  return {
    resolution, resolutionOptions: choices(resolutions),
    ratio: ratios.includes(currentRatio) ? currentRatio : "auto",
    ratioOptions: [{ value: "auto", label: "原图" }, ...choices(ratios)],
    quality, qualityOptions: choices(qualities, QUALITY_LABELS),
    qualityModelCount: qualityModels.length,
  };
}
