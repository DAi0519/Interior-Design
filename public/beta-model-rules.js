/**
 * [INPUT]: 依赖 model-capabilities 的按功能、全景准入及精模Flux双图尺寸合同、共享多角度尺寸和二次编辑图片规则、公开模型目录与 Beta 当前功能/尺寸选择
 * [OUTPUT]: 提供任务目录与旧进程门禁、逐样本二次编辑图片校验和后置KS预检、目录驱动的分辨率及全景输出规格
 * [POS]: public 的 Beta 功能与模型纯规则层，供页面编排、持久配置和测试复用，不读取 DOM 或图片正文
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { fluxPostUpscaleState, panoramaModelSelectable, sizeControlState } from "./model-capabilities.js";
import { planMultiAngleImage } from "./image-multi-angle-geometry.js";
import { MASK_FILL_IMAGE_POLICY } from "./image-mask-fill-geometry.js?v=2";

export const BETA_FEATURE_COPY = Object.freeze({
  housePlanLayout: { label: "户型平面布局", prompt: "补充需求（可选）", source: "户型原图" },
  floorPlanCamera: { label: "平面图机位渲染", prompt: "补充要求（可选）", source: "平面图" },
  furnitureShowcase: { label: "家具宣传图", prompt: "补充要求（可选）", source: "家具照片", keywords: "单品 商品 家具 摄影 产品" },
  sceneCast: { label: "添加人物/宠物", prompt: "补充要求（可选）", source: "场景图", keywords: "人宠 合成 加人 加宠物" },
  whiteModel: { label: "白模渲染", prompt: "补充要求（可选）", source: "白模图" },
  emptyRoom: { label: "空房设计", prompt: "补充要求（可选）", source: "空房图" },
  roomRenovation: { label: "旧房改造", prompt: "补充要求（可选）", source: "旧房照片" },
  styleTransfer: { label: "风格转换", prompt: "补充要求（可选）", source: "待转换空间图" },
  refinedModel: { label: "精模渲染", prompt: "自定义要求（可选）", source: "带材质精模图" },
  textureEnhancement: { label: "质感增强", prompt: "", promptConfig: "textureEnhancementPrompt", source: "待增强效果图" },
  effectEnhancement: { label: "效果图氛围转换", prompt: "", promptConfig: "effectEnhancementPrompt", source: "待转换效果图" },
  effectBeautification: { label: "效果图美化", prompt: "", promptConfig: "effectBeautificationPrompt", source: "待美化效果图" },
  panoramaEnhancement: { label: "全景图美化", prompt: "", promptConfig: "panoramaEnhancementPrompt", source: "待美化全景图" },
  free: { label: "自由生图", prompt: "整批提示词", source: "样本图" },
  imageOutpaint: { label: "AI扩图", prompt: "", source: "待扩图图片" },
  imageMultiAngle: { label: "多角度", prompt: "", source: "多角度原图" },
  imageUpscale: { label: "AI超分", prompt: "", source: "待超分图片" },
  imageMaskFill: { label: "二次编辑", prompt: "", source: "待编辑原图", keywords: "标注改图 提示词编辑 参考图编辑 局部消除" },
});

export function betaFeatureUnavailableReason(featureMode, config) {
  if (featureMode === "free" && !config?.freeSharedPrompt) return "当前服务尚未加载自由生图整批提示词，请更新工作台服务后刷新";
  return ["housePlanLayout", "floorPlanCamera", "roomRenovation", "textureEnhancement", "imageMultiAngle", "imageMaskFill", "sceneCast", "furnitureShowcase"].includes(featureMode) && !config?.features?.includes(featureMode)
    ? `当前服务尚未加载 Beta ${BETA_FEATURE_COPY[featureMode].label}，请更新工作台服务后刷新` : null;
}

export function betaPostUpscaleUnavailableReason({ featureMode, models, resolution, sources = [], refinedLighting }) {
  for (const model of models) for (const [index, sourceImage] of (sources.length ? sources : [null]).entries()) {
    const issue = fluxPostUpscaleState({ featureMode, model, resolution, sourceImage, refinedLighting }).reason;
    if (issue) return sourceImage ? `第 ${index + 1} 张样本：${issue}` : issue;
  }
  return null;
}

export function betaModelSelectable(model, featureMode) {
  return featureMode !== "panoramaEnhancement" || panoramaModelSelectable(model);
}

export function assertBetaPanoramaSource(featureMode, image) {
  if (featureMode === "panoramaEnhancement"
    && (!Number.isInteger(image?.width) || !Number.isInteger(image?.height)
      || image.width < 1 || image.height < 1 || image.width !== image.height * 2)) {
    throw new Error(`${image?.name || "全景图"} 必须是 2:1 等距柱状全景图`);
  }
}

export function assertBetaImageSource(featureMode, image) {
  assertBetaPanoramaSource(featureMode, image);
  if (featureMode === "imageMultiAngle") planMultiAngleImage(image.width, image.height);
  if (featureMode === "imageMaskFill") {
    const { accept, maxBytesPerImage, maxInputEdge } = MASK_FILL_IMAGE_POLICY;
    if (image.type && !accept.includes(image.type)) throw new Error(`${image.name} 不是 PNG、JPEG 或 WebP`);
    if (image.size > maxBytesPerImage) throw new Error(`${image.name} 超过 6MB`);
    if (Math.max(image.width, image.height) > maxInputEdge) throw new Error(`${image.name} 单边超过 4096px`);
  }
}

function intersection(values) {
  if (!values.length) return [];
  return values[0].filter((value) => values.every((entries) => entries.includes(value)));
}

export function betaSizeOptions({ models, featureMode, refinedLighting, currentRatio, currentResolution }) {
  const panorama = featureMode === "panoramaEnhancement";
  const automatic = featureMode !== "free";
  const ratios = intersection(models.map((model) => Object.keys(model.sizes)));
  const ratioOptions = panorama
    ? [{ label: "2:1 · 全景", value: "2:1" }]
    : [
      ...(automatic ? [{ label: "跟随原图 · 智能适配", value: "auto" }] : []),
      ...ratios.map((value) => ({ label: value === "source" ? "跟随原图" : value, value })),
    ];
  const ratio = panorama ? "2:1"
    : ratioOptions.some((option) => option.value === currentRatio) ? currentRatio
      : automatic ? "auto" : models[0]?.defaultRatio;
  const effectiveRatio = ratio === "auto" ? models[0]?.defaultRatio : ratio;
  const controls = models.map((model) => sizeControlState({
    currentRatio: effectiveRatio,
    featureMode, refinedLighting,
    model,
    ratioMode: "manual",
    sourceImage: null,
  }));
  const resolutionSets = controls.map(({ resolutionOptions }) => resolutionOptions.map(({ value }) => value));
  const commonResolutions = intersection(resolutionSets);
  const resolutions = commonResolutions.length ? commonResolutions : [...new Set(resolutionSets.flat())];
  return {
    ratio,
    ratioDisabled: panorama,
    ratioOptions,
    resolution: resolutions.includes(currentResolution) ? currentResolution : resolutions.includes(models[0]?.defaultResolution) ? models[0]?.defaultResolution : resolutions[0],
    resolutionOptions: resolutions.map((value) => {
      if (panorama) {
        const sizes = controls.map(({ resolution, resolutionOptions }) =>
          (resolutionOptions.find(option => option.value === value)
            || resolutionOptions.find(option => option.value === resolution))?.label);
        return { label: [...new Set(sizes.filter(Boolean))].join(" / "), value };
      }
      const post = models.find(model => model.postUpscale?.[value])?.postUpscale[value];
      return { label: value === "original" ? "原图尺寸 · R5_4 全景" : post
        ? `${value} · ${models.length > 1 ? "Flux " : ""}${post.sourceResolution}→${post.workflowLabel || "攸行超分"}` : value, value };
    }),
  };
}
