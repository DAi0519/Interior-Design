/**
 * [INPUT]: 依赖逐图任务回执和同任务冻结的提交设置
 * [OUTPUT]: 将生成参数映射成回执，全景保留请求像素，分析图展示冻结的类型、表现风格、色板和 HEX
 * [POS]: public 的主工作台结果参数映射层，供当前和历史成片共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { EFFECT_BEAUTIFICATION_ATMOSPHERES } from "./effect-beautification-controls.js";
import { REFINED_LIGHTING_EXECUTION_LABELS } from "./refined-flux-reference.js";
import { describeRefinedRender, REFINED_RENDER_TIMES, REFINED_RENDER_WEATHERS } from "./refined-render-presets.js";
import { findAnalysisDiagramPalette, findAnalysisDiagramStyle, findAnalysisDiagramType } from "./analysis-diagram-presets.js";

const DESIGN_FEATURES = new Set(["whiteModel", "emptyRoom", "roomRenovation", "styleTransfer"]);
const DESIGN_MODES = { "smart-default": "智能默认", "style-dna": "平台风格", "style-reference": "参考图风格" };
const NEGATIVE_MODES = { custom: "自定义", default: "模型默认", "disabled-fixed-prompt": "未启用" };

function namedVersion(asset) {
  if (!asset) return undefined;
  const name = asset.name || asset.presetName || asset.label || asset.code;
  return [name, asset.version ? `v${asset.version}` : null].filter(Boolean).join(" · ");
}

function imageNames(images) {
  return Array.isArray(images) ? images.map(image => image?.fileName || image?.name).filter(Boolean).join("、") : undefined;
}

function degrees(value) {
  return Number.isFinite(value) ? `${value}°` : undefined;
}

function seconds(value) {
  return Number.isFinite(value) ? `${(value / 1000).toFixed(1)} 秒` : undefined;
}

export function generationResultParameters(result, input = {}, featureMode, specs = {}) {
  const request = result.request || {};
  const metadata = result.upstream?.metadata || {};
  const lighting = result.refinedLighting || input.refinedLighting;
  const panorama = request.panoramaLighting || input.panoramaLighting;
  const beauty = request.effectBeautification || input.effectBeautification;
  const beautyLighting = request.effectBeautificationLighting || input.effectBeautificationLighting;
  const whiteLighting = result.whiteModelLighting || input.whiteModelLighting;
  const mode = result.renderMode || (DESIGN_FEATURES.has(featureMode) ? input.renderMode : undefined);
  const furniture = result.furnitureSelection || input.furnitureSelection;
  const sizeMode = input.ratioMode || (request.sizeMode?.startsWith("source-") ? "auto" : request.sizeMode === "preset" ? "manual" : undefined);
  const requestedSize = typeof request.size === "string" ? request.size.replace(/\s*[x×]\s*/i, " × ") : undefined;
  const agent = result.promptAgent;
  const analysisType = featureMode === "analysisDiagram" ? findAnalysisDiagramType(request.analysisType ?? input.analysisType) : null;
  const analysisPalette = featureMode === "analysisDiagram" ? findAnalysisDiagramPalette(request.analysisPaletteId ?? input.analysisPaletteId) : null;
  const analysisStyle = featureMode === "analysisDiagram" ? findAnalysisDiagramStyle(request.analysisStyleId ?? input.analysisStyleId) : null;
  const pose = metadata.pose || input.pose;
  const expansion = request.expansion;
  const expansionLabel = expansion ? [["上", expansion.top], ["右", expansion.right], ["下", expansion.bottom], ["左", expansion.left]]
    .filter(([, pixels]) => Number.isFinite(pixels)).map(([side, pixels]) => `${side} ${pixels}px`).join(" · ") : undefined;

  return [
    ...(result.receiptParameters || []),
    ["画幅设置", sizeMode === "auto" ? "跟随原图" : sizeMode === "manual" ? "手动选择" : undefined],
    ["请求画幅", input.ratio && input.ratio !== specs.ratio ? input.ratio : undefined],
    ["请求尺寸", featureMode === "panoramaEnhancement" || requestedSize !== specs.size ? requestedSize : undefined],
    ["分辨率", featureMode === "panoramaEnhancement" ? undefined : request.resolution || input.resolution],
    ["生成质量", request.quality || input.quality],
    ["分析类型", request.analysisTypeLabel || analysisType?.label],
    ["表现风格", request.analysisStyleLabel || analysisStyle?.label],
    ["色板", request.analysisPaletteLabel || analysisPalette?.label],
    ["色值", (request.analysisColors || analysisPalette?.colors)?.join(" · ")],
    ["设计模式", DESIGN_MODES[mode]],
    ["设计风格", namedVersion(result.style) || (DESIGN_FEATURES.has(featureMode) ? input.styleCode : undefined)],
    ["房间类型", result.roomTypeDetail || input.roomTypeDetail || result.roomType || input.roomType],
    ["家具", furniture ? [...(furniture.items || []), furniture.other].filter(Boolean).join("、") : undefined],
    ["光影模板", namedVersion(lighting || panorama || beautyLighting || whiteLighting)
      || (result.refinedRender && !lighting ? describeRefinedRender(result.refinedRender) : undefined)],
    ["光影来源", lighting?.mode === "reference" ? "氛围参考图" : undefined],
    ["渲染方式", REFINED_LIGHTING_EXECUTION_LABELS[lighting?.execution]],
    ["美化氛围", beautyLighting ? undefined : EFFECT_BEAUTIFICATION_ATMOSPHERES.find(option => option.intensity === beauty?.intensity && option.tone === beauty?.tone)?.name],
    ["时段", input.effectTime === "preserve" ? "保持原时段" : REFINED_RENDER_TIMES.find(option => option.key === input.effectTime)?.label],
    ["天气", input.effectWeather === "preserve" ? "保持原天气" : REFINED_RENDER_WEATHERS.find(option => option.key === input.effectWeather)?.label],
    ["Prompt 版本", namedVersion(result.prompt) || (metadata.promptVersion ? `v${metadata.promptVersion}` : undefined)],
    ["Prompt Agent", agent?.model],
    ["Agent 版本", namedVersion(agent)],
    ["复用融合提示词", agent?.reused],
    ["上传原图", lighting?.source?.fileName || imageNames(input.referenceImages) || imageNames(request.referenceImages)],
    ["风格参考图", imageNames(input.styleReferenceImages) || imageNames(request.styleReferenceImages)],
    ["光影参考图", imageNames(input.lightingReferenceImages) || lighting?.reference?.fileName],
    ["送模参考图数", request.referenceImageCount],
    ["补充要求", input.prompt ?? result.userRequirements ?? metadata.sourcePrompt],
    ["负向提示词模式", NEGATIVE_MODES[metadata.negativePromptMode || request.negativePromptMode]],
    ["自定义负向提示词", input.negativePrompt],
    ["思考强度", metadata.requestedComplexity || request.complexity || input.complexity],
    ["工作流", namedVersion(result.workflow)],
    ["推理分辨率", metadata.inferenceResolution || request.inferenceResolution],
    ["后置超分", [metadata.upscaleWorkflowLabel, metadata.upscaleResolution].filter(Boolean).join(" · ")],
    ["输入噪声", metadata.upscaleInputNoiseScale ?? request.upscaleInputNoiseScale],
    ["潜空间噪声", metadata.upscaleLatentNoiseScale ?? request.upscaleLatentNoiseScale],
    ["扩图边距", expansionLabel],
    ["编辑模式", request.maskFillOperation || request.maskFillMode || input.maskFillMode],
    ["参考图用途", metadata.fillReferencePurpose || input.fillReferencePurpose],
    ["遮罩扩展", request.maskExpand ?? input.maskExpand],
    ["光照模板", request.templateKey || metadata.templateKey || input.templateKey],
    ["光照融合方式", request.blendMode || metadata.blendMode || input.blendMode],
    ["光源数量", request.lightCount ?? metadata.lights?.length ?? input.lights?.length],
    ["机位方位角", degrees(pose?.azimuth ?? input.azimuth)],
    ["机位仰角", degrees(pose?.elevation ?? input.elevation)],
    ["机位距离", pose?.distance ?? input.distance],
    ["随机种子", metadata.seed],
    ["采样步数", metadata.steps],
    ["提示词引导强度", metadata.cfg],
    ["去噪强度", metadata.denoise],
    ["采样器", metadata.sampler],
    ["调度器", metadata.scheduler],
    ["融合耗时", seconds(agent?.durationMs)],
    ["排队耗时", seconds(metadata.queueDurationMs)],
    ["执行耗时", seconds(metadata.executionDurationMs)],
  ];
}
