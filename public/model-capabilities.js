/**
 * [INPUT]: 依赖room-renovation 的旧房/空房模式判定、 image-ratio.js，接收公开模型能力、功能模式、参考图、Seedream 5.0 Pro 全景自定义尺寸、Flux 1K/2K 原生档与 2K→4K/6K 后置超分档及当前尺寸选择
 * [OUTPUT]: 提供共享质量档词表、尺寸规则、模型准入、后置 KS 预检、参考图要求与数量校验和最终尺寸摘要
 * [POS]: public 的模型能力解释层，隔离 DOM 与模型能力差异，统一分析图的单底图、双参考图和服务版本准入
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { refinedReferenceModel, refinedFluxDimensions } from "./refined-flux-reference.js";
import { isEmptyRoomDesign } from "./room-renovation.js";
import { nearestSupportedRatio, sourceAspectLabel } from "./image-ratio.js";

export const QUALITY_LABELS = Object.freeze({ auto: "自动", low: "低", medium: "中", high: "高", xhigh: "极高", max: "最高" });

export function generationFeatureUnavailableReason(featureMode, supportedModes, models = []) {
  if (featureMode === "analysisDiagram" && (!Array.isArray(supportedModes) || !supportedModes.includes(featureMode))) return "当前服务尚未加载分析图，请重新启动工作台";
  if (featureMode === "lightingTransfer" && (!Array.isArray(supportedModes) || !supportedModes.includes(featureMode))) return "当前服务尚未加载光影转换，请使用已更新的工作台入口";
  if (featureMode === "panoramaEnhancement" && (!Array.isArray(supportedModes) || !supportedModes.includes(featureMode)
    || models.some(model => model.key === "aiTextureEnhancement" && model.panoramaWorkflow?.id !== "panorama-r5-4"))) return "当前服务尚未加载R5_4全景链路，请使用已更新的工作台入口";
  return featureMode === "textureEnhancement" && (!Array.isArray(supportedModes) || !supportedModes.includes(featureMode))
    ? "当前服务尚未加载质感增强，请使用已更新的工作台入口"
    : null;
}

function modelResolutionKeys(model, ratio) {
  return [
    ...Object.keys(model.sizes[ratio] || {}),
    ...(ratio === "source" ? Object.keys(model.postUpscale || {}) : []),
  ];
}

export function sizesForFeature(model, featureMode) {
  const overrides = model.featureSizeOverrides?.[featureMode];
  if (featureMode === "panoramaEnhancement" && model.sizingMode !== "source") {
    const panoramaSizes = { ...model.sizes["2:1"], ...overrides?.["2:1"] };
    // --- 全景尺寸覆盖中用 null 移除通用目录里的档位。 ---
    const supportedSizes = Object.entries(panoramaSizes).filter(([, size]) => size !== null);
    if (Object.keys(panoramaSizes).length) {
      return supportedSizes.length ? { "2:1": Object.fromEntries(supportedSizes) } : {};
    }
  }
  if (!overrides) return model.sizes;
  return {
    ...model.sizes,
    ...Object.fromEntries(Object.entries(overrides).map(([ratio, sizes]) => [
      ratio, { ...model.sizes[ratio], ...sizes },
    ])),
  };
}

export function panoramaModelSelectable(model) {
  return model.sizingMode === "source" || Boolean(sizesForFeature(model, "panoramaEnhancement")["2:1"]);
}

function sourceInferenceDimensions(model, resolution, sourceImage) {
  if (![sourceImage?.width, sourceImage?.height].every(value => Number.isInteger(value) && value > 0)) return null;
  if (model.sourceLongEdgeLimits) return refinedFluxDimensions(sourceImage, resolution);
  const sourceResolution = model.postUpscale?.[resolution]?.sourceResolution || resolution;
  const pixelArea = Number(model.sizes.source?.[sourceResolution]);
  if (!Number.isInteger(pixelArea) || pixelArea < 1) return null;
  const aspectRatio = sourceImage.width / sourceImage.height;
  const height = Math.max(16, Math.floor(Math.sqrt(pixelArea / aspectRatio) / 16) * 16);
  let width = Math.max(16, Math.round(height * aspectRatio / 16) * 16);
  while (width * height > pixelArea && width > 16) width -= 16;
  return { width, height };
}

export function fluxPostUpscaleState({ featureMode, refinedLighting, model, resolution, sourceImage }) {
  const modes = ["free", "analysisDiagram", "whiteModel", "emptyRoom", "roomRenovation", "styleTransfer", "refinedModel",
    "effectEnhancement", "effectBeautification", "textureEnhancement"];
  if (!model || featureMode && !modes.includes(featureMode)) return { reason: null, requestFields: {} };
  model = refinedReferenceModel(model, featureMode, refinedLighting);
  const choice = model.postUpscale?.[resolution];
  if (!choice) return { reason: null, requestFields: {} };
  if (!choice.workflowKey || !choice.workflowVersion) return {
    reason: "当前服务尚未加载功能内 KS 直入超分，请更新工作台服务后刷新", requestFields: {},
  };
  const dimensions = sourceInferenceDimensions(model, resolution, sourceImage);
  const limit = choice.inputSize;
  const invalid = dimensions && limit && (dimensions.width < limit.minWidth || dimensions.width > limit.maxWidth
    || dimensions.height < limit.minHeight || dimensions.height > limit.maxHeight);
  return {
    reason: invalid ? `当前画幅的 ${choice.sourceResolution} 结果为 ${dimensions.width}×${dimensions.height}，KS 直入要求每边 ${limit.minWidth}–${limit.maxWidth}px；请选择原生 1K/2K 或调整画幅` : null,
    requestFields: { postUpscaleWorkflowKey: choice.workflowKey, postUpscaleWorkflowVersion: choice.workflowVersion },
  };
}

export function referenceSubject(featureMode) {
  return ({ analysisDiagram: "分析底图", whiteModel: "白模图", emptyRoom: "空房图", roomRenovation: "旧房照片", styleTransfer: "待转换空间图", refinedModel: "精模图",
    effectEnhancement: "待转换效果图", lightingTransfer: "待转换效果图", effectBeautification: "待美化效果图", textureEnhancement: "待增强效果图",
    panoramaEnhancement: "待美化全景图", imageOutpaint: "待扩图图片",
    imageMultiAngle: "多角度原图", imageMaskFill: "待编辑原图", imageRelight: "打光原图", imageUpscale: "待超分图片" })[featureMode] || "参考图";
}

export function singleReferenceValidation(featureMode, count) {
  const subject = referenceSubject(featureMode);
  if (count === 0) return `请添加 1 张${subject}`;
  if (count > 1) return `已添加 ${count} 张图，请只保留 1 张${subject}`;
  return null;
}

export function analysisReferenceValidation(count, required) {
  if (required === 1) return singleReferenceValidation("analysisDiagram", count);
  return count === required ? null : "请按顺序上传空间原图和版式参考图各 1 张";
}

export function referenceCapability({ featureMode, model, policy, analysisReferenceCount = 1 }) {
  if (featureMode === "analysisDiagram" && analysisReferenceCount === 2) return {
    ariaLabel: "按顺序添加空间原图和版式参考图",
    dropLabel: "添加或拖入空间原图和版式参考图",
    limit: 2, requiredCount: 2, multiple: true, optionalLabel: "必填 · 2张", title: "空间原图和版式参考图",
  };
  const isWhiteModel = featureMode === "whiteModel";
  const isEmptyRoom = isEmptyRoomDesign(featureMode);
  const isStyleTransfer = featureMode === "styleTransfer";
  const isRefinedModel = featureMode === "refinedModel";
  const isEffectEnhancement = featureMode === "effectEnhancement";
  const isEffectBeautification = featureMode === "effectBeautification";
  const isPanoramaEnhancement = featureMode === "panoramaEnhancement";
  const fixedSingleImage = isWhiteModel || isEmptyRoom || isStyleTransfer || isRefinedModel
    || isEffectEnhancement || isEffectBeautification || isPanoramaEnhancement || ["analysisDiagram", "lightingTransfer", "textureEnhancement", "imageMultiAngle", "imageRelight"].includes(featureMode);
  const subject = referenceSubject(featureMode);
  const requiresSingleImage =
    fixedSingleImage || model?.requiresReferenceImage === true;
  return {
    ariaLabel: fixedSingleImage
      ? `添加${subject}`
      : "添加参考图",
    dropLabel: fixedSingleImage
      ? `添加或拖入${subject}`
      : requiresSingleImage
        ? "添加或拖入待增强图片"
        : "添加或拖入参考图",
    limit: fixedSingleImage
      ? 1
      : Math.min(
          model?.maxReferenceImages || Number.POSITIVE_INFINITY,
          policy?.maxCount || 4,
        ),
    requiredCount: requiresSingleImage ? 1 : 0,
    multiple: !requiresSingleImage,
    optionalLabel: requiresSingleImage ? "必填 · 1张" : "可选",
    title: fixedSingleImage ? subject : "参考图",
  };
}

export function sizeControlState({
  currentRatio,
  currentResolution,
  refinedLighting, featureMode,
  model,
  preserveResolution,
  ratioMode,
  sourceImage,
}) {
  if (featureMode === "panoramaEnhancement" && model.panoramaWorkflow?.sourceSize) return {
    ratio: "source", ratioDisabled: true, ratioOptions: [{ label: "2:1", value: "source" }],
    resolution: "original", resolutionDisabled: true, resolutionOptions: [{ label: "原图尺寸", value: "original" }],
  };
  model = refinedReferenceModel(model, featureMode, refinedLighting);
  model = { ...model, sizes: sizesForFeature(model, featureMode) };
  const fixedPanoramaRatio = featureMode === "panoramaEnhancement" && Boolean(model.sizes["2:1"]);
  const sourceAspect = model.sizingMode === "source";
  const ratio = fixedPanoramaRatio ? "2:1"
    : sourceAspect ? model.defaultRatio
      : ratioMode === "manual" ? (Object.hasOwn(model.sizes, currentRatio) ? currentRatio : model.defaultRatio)
        : nearestSupportedRatio(model, sourceImage);
  const resolutions = modelResolutionKeys(model, ratio);
  const preservedResolution =
    preserveResolution && resolutions.includes(currentResolution)
      ? currentResolution
      : model.defaultResolution;
  const resolution = resolutions.includes(preservedResolution)
    ? preservedResolution
    : resolutions.includes(model.defaultResolution)
      ? model.defaultResolution
      : resolutions[0];
  return {
    ratio,
    ratioDisabled: sourceAspect || fixedPanoramaRatio,
    ratioOptions: Object.keys(model.sizes).map((value) => ({
      label: value === "source" ? "跟随原图" : value,
      value,
    })),
    resolution,
    resolutionDisabled: resolutions.length <= 1,
    resolutionOptions: resolutions.map((value) => ({
      label: fixedPanoramaRatio ? model.sizes[ratio][value].replace("x", "×")
        : value === "source" ? "原图尺寸"
          : model.postUpscale?.[value]
            ? `${value} · ${model.postUpscale[value].sourceResolution}→${model.postUpscale[value].workflowLabel || "攸行超分"}`
            : value,
      value,
    })),
  };
}

export function sizeSummary({ featureMode, refinedLighting, model, ratio, ratioMode, resolution, sourceImage }) {
  if (featureMode === "panoramaEnhancement" && model.panoramaWorkflow?.sourceSize) {
    const value = sourceImage ? `${sourceImage.width} × ${sourceImage.height}` : "上传2:1全景图后显示";
    return { emptySize: value, exactSize: `${value} · R5_4 全景`, resolution: "original" };
  }
  model = refinedReferenceModel(model, featureMode, refinedLighting);
  model = { ...model, sizes: sizesForFeature(model, featureMode) };
  if (model.sizingMode === "source") {
    const resolutions = modelResolutionKeys(model, "source");
    const resolvedResolution = resolutions.includes(resolution)
      ? resolution
      : model.defaultResolution;
    const postUpscale = model.postUpscale?.[resolvedResolution] || null;
    let dimensions = sourceInferenceDimensions(model, resolvedResolution, sourceImage);
    if (dimensions && postUpscale) {
      const { width, height } = dimensions;
      const scale = Number(postUpscale.longEdge) / Math.max(width, height);
      const even = (value) => Math.max(2, Math.round(value / 2) * 2);
      dimensions = width >= height
        ? { height: even(height * scale), width: Number(postUpscale.longEdge) }
        : { height: Number(postUpscale.longEdge), width: even(width * scale) };
    }
    const value = dimensions
      ? `${dimensions.width} × ${dimensions.height}`
      : "上传参考图后计算";
    return { emptySize: value, exactSize: value, resolution: resolvedResolution };
  }

  const resolutions = Object.keys(model.sizes[ratio] || {});
  const resolvedResolution = resolutions.includes(resolution)
    ? resolution
    : resolutions.includes(model.defaultResolution)
      ? model.defaultResolution
      : resolutions[0];
  const size = model.sizes[ratio][resolvedResolution];
  return {
    emptySize: size.replace("x", " × "),
    exactSize:
      sourceImage && ratioMode === "auto"
        ? `${sourceAspectLabel(sourceImage)} → ${ratio} · ${size}`
        : size,
    resolution: resolvedResolution,
  };
}
