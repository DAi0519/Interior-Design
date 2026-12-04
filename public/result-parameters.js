/**
 * [INPUT]: 依赖逐图任务回执和同任务冻结的提交设置
 * [OUTPUT]: 展示二次编辑标注、请求尺寸和档位、空房标注及实际送模方式、全景请求像素与分析图模板和变量
 * [POS]: public 的主工作台结果参数映射层，供当前和历史成片共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { EFFECT_BEAUTIFICATION_ATMOSPHERES } from "./effect-beautification-controls.js";
import { REFINED_LIGHTING_EXECUTION_LABELS } from "./refined-flux-reference.js";
import { describeRefinedRender, REFINED_RENDER_TIMES, REFINED_RENDER_WEATHERS } from "./refined-render-presets.js";
import { analysisTemplateParameterFields } from "./analysis-diagram-template-contract.js";
import { MASK_FILL_ANNOTATION_MODE } from "./image-mask-fill-geometry.js";
import { markEditPromptText } from "./image-mark-edit.js";

const DESIGN_FEATURES = new Set(["whiteModel", "emptyRoom", "roomRenovation", "styleTransfer"]);
const DESIGN_MODES = { "smart-default": "智能默认", "style-dna": "平台风格", "style-reference": "参考图风格" };
const NEGATIVE_MODES = { custom: "自定义", default: "模型默认", "disabled-fixed-prompt": "未启用" };
const ANNOTATION_KINDS = { rectangle: "矩形", polygon: "多边形", arrow: "箭头", freehand: "涂色", line: "线条" };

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
  const roomAnnotations = result.emptyRoomAnnotations || input.emptyRoomAnnotations;
  const annotationGuide = request.emptyRoomAnnotationGuide;
  const editMode = request.maskFillMode || input.maskFillMode;
  const markEdit = editMode === MASK_FILL_ANNOTATION_MODE;
  const editMarks = markEdit ? (request.annotations || input.annotations || []) : [];
  const sizeMode = input.ratioMode || (request.sizeMode?.startsWith("source-") ? "auto" : request.sizeMode === "preset" ? "manual" : undefined);
  const wireSize = markEdit ? request.requestedSize ?? metadata.requestedSize ?? request.size : request.size;
  const requestedSize = typeof wireSize === "string" ? wireSize.replace(/\s*[x×]\s*/i, " × ") : undefined;
  const agent = result.promptAgent;
  const analysisFields = analysisTemplateParameterFields(request.analysisTemplateCode).map(({ key, label }) =>
    [label, request.analysisTemplateParameters?.[key]]);
  const pose = metadata.pose || input.pose;
  const expansion = request.expansion;
  const expansionLabel = expansion ? [["上", expansion.top], ["右", expansion.right], ["下", expansion.bottom], ["左", expansion.left]]
    .filter(([, pixels]) => Number.isFinite(pixels)).map(([side, pixels]) => `${side} ${pixels}px`).join(" · ") : undefined;

  return [
    ...(result.receiptParameters || []),
    ["画幅设置", sizeMode === "auto" ? "跟随原图" : sizeMode === "manual" ? "手动选择" : undefined],
    ["请求画幅", input.ratio && input.ratio !== specs.ratio ? input.ratio : undefined],
    ["请求尺寸", featureMode === "panoramaEnhancement" || requestedSize !== specs.size ? requestedSize : undefined],
    [markEdit ? "请求档位" : "分辨率", featureMode === "panoramaEnhancement" ? undefined : request.resolution || input.resolution],
    ["生成质量", request.quality || input.quality],
    ["分析图模板", request.analysisTemplateLabel],
    ["模板版本", request.analysisTemplateVersion ? `v${request.analysisTemplateVersion}` : undefined],
    ...analysisFields,
    ["分析类型", request.analysisTypeLabel],
    ["表现风格", request.analysisStyleLabel],
    ["色板", request.analysisPaletteLabel],
    ["色值", request.analysisColors?.join(" · ")],
    ["设计模式", DESIGN_MODES[mode]],
    ["设计风格", namedVersion(result.style) || (DESIGN_FEATURES.has(featureMode) ? input.styleCode : undefined)],
    ["房间类型", result.roomTypeDetail || input.roomTypeDetail || result.roomType || input.roomType],
    ["家具", furniture ? [...(furniture.items || []), furniture.other].filter(Boolean).join("、") : undefined],
    ["空房标注", roomAnnotations?.map(({ kind, name, label }, index) =>
      `${index + 1}. ${[ANNOTATION_KINDS[kind], name, label].filter(Boolean).join(" · ")}`).join("；")],
    ["标注用法", annotationGuide && (annotationGuide.usedForImageGeneration
      ? "标注图参与出图" : "Prompt Agent 将标注转为位置描述")],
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
    ["补充要求", markEdit ? markEditPromptText(input.prompt ?? metadata.sourcePrompt)
      : input.prompt ?? result.userRequirements ?? metadata.sourcePrompt],
    ["负向提示词模式", NEGATIVE_MODES[metadata.negativePromptMode || request.negativePromptMode]],
    ["自定义负向提示词", input.negativePrompt],
    ["思考强度", metadata.requestedComplexity || request.complexity || input.complexity],
    ["工作流", namedVersion(result.workflow)],
    ["推理分辨率", metadata.inferenceResolution || request.inferenceResolution],
    ["后置超分", [metadata.upscaleWorkflowLabel, metadata.upscaleResolution].filter(Boolean).join(" · ")],
    ["输入噪声", metadata.upscaleInputNoiseScale ?? request.upscaleInputNoiseScale],
    ["潜空间噪声", metadata.upscaleLatentNoiseScale ?? request.upscaleLatentNoiseScale],
    ["扩图边距", expansionLabel],
    ["编辑模式", markEdit ? "标注编辑" : request.maskFillOperation || editMode],
    ...editMarks.map(mark => [`标注 #${mark.number}`, [mark.label, mark.description].filter(Boolean).join(" · ")]),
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
