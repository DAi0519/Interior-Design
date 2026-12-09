/**
 * [INPUT]: 依赖主工作台二次编辑模式/模型/尺寸、标注、真实图校验和运行能力目录，接收 Beta Run 的样本草稿
 * [OUTPUT]: 提供 Beta 二次编辑目录、同样本共享输入及模型组合校验，复用原功能的真实图片校验
 * [POS]: src 的批量二次编辑适配层，原图由 Beta 样本集装载，编辑执行交给共享生成服务
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { isDeepStrictEqual } from "node:util";
import { MODEL_CONFIGS } from "./model-config.mjs";
import { IMAGE_MASK_FILL_IMAGE_POLICY, validateMaskFillInput } from "./image-mask-fill-service.mjs";
import { resolveImageMaskFillMode } from "./image-mask-fill-workflow.mjs";
import { sunburstMaskQuality } from "./image-mask-fill-oneapi.mjs";
import { MARK_EDIT_MODE, normalizeMarkEdits } from "./image-mark-edit.mjs";
import { normalizeReferenceImage } from "./reference-image.mjs";
import {
  MASK_FILL_ANNOTATION_LIMIT, MASK_FILL_MODELS, MASK_FILL_REMOVAL_PROMPT_VERSION,
  maskFillGptResolution, maskFillGuideResolution, maskFillInferenceTier,
  maskFillModel, maskFillPromptOptional, maskFillReferencePurpose,
  normalizeMaskFillEditRegion, normalizeMaskFillOperation,
} from "../public/image-mask-fill-geometry.js";

const bad = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode, retryable: false });

// -------- 仅投影已知公开字段；权限和模型参数沿用主工作台真源 --------
export function publicBetaMaskFillConfig(config = {}) {
  const models = MASK_FILL_MODELS.map(model => {
    const entry = config.models?.find(candidate => candidate.key === model.key);
    const available = entry?.available === true;
    const modes = (entry?.modes ?? []).map(mode => ({
      key: mode.key, label: mode.label, available: mode.available === true,
      reason: mode.available === true ? null : mode.reason || null,
      defaultMaskExpand: mode.defaultMaskExpand, maskRequired: mode.maskRequired ?? model.provider === "comfyui",
    }));
    return { ...model, available, modes, reason: available ? null : entry?.reason || "二次编辑模型暂不可用",
      supportsBoxSelection: entry?.supportsBoxSelection === true, supportsLassoSelection: entry?.supportsLassoSelection === true,
      supportsMarkEdit: entry?.supportsMarkEdit === true, defaultQuality: entry?.defaultQuality ?? null,
      qualityOptions: entry?.qualityOptions ?? [], outputResolutions: entry?.outputResolutions ?? [],
      defaultOutputResolution: entry?.defaultOutputResolution ?? null, sizes: entry?.sizes ?? null,
      defaultRatio: entry?.defaultRatio ?? MODEL_CONFIGS[model.key]?.defaultRatio ?? null,
      inferenceTiers: entry?.inferenceTiers ?? (model.provider === "comfyui" ? config.inferenceTiers : undefined) ?? [],
      defaultInferenceTier: entry?.defaultInferenceTier ?? (model.provider === "comfyui" ? config.defaultInferenceTier : undefined) ?? null,
      referencePurposes: entry?.referencePurposes ?? [], defaultReferencePurpose: entry?.defaultReferencePurpose ?? null };
  });
  return { available: models.some(model => model.available), models, defaultModel: config.defaultModel || MASK_FILL_MODELS[0].key,
    defaultMode: "prompt", supportsMarkEdit: config.supportsMarkEdit === true, maxAnnotations: MASK_FILL_ANNOTATION_LIMIT,
    removalPromptVersion: config.removalPromptVersion || null, imagePolicy: IMAGE_MASK_FILL_IMAGE_POLICY, maxMaskExpand: 256 };
}

function attachment(value, label, accept) {
  if (value == null) return undefined;
  let normalized;
  try {
    normalized = normalizeReferenceImage(value, { maxBytesPerImage: IMAGE_MASK_FILL_IMAGE_POLICY.maxBytesPerImage, accept });
  } catch (error) {
    throw bad(`${label}：${error.message}`);
  }
  const { imageUrl: dataUrl, fileName: name, mimeType: type, size, width, height } = normalized;
  if (!width || !height) throw bad(`${label}内容或 MIME 类型无效`);
  return { dataUrl, name, type, size, width, height };
}

export function normalizeBetaMaskFillInput(input = {}) {
  const key = input.maskFillModel ?? input.modelKey;
  if (!key || (input.modelKey !== undefined && input.modelKey !== key)) throw bad("批量二次编辑的模型身份不一致或缺失");
  if (input.referenceImages?.length || input.styleReferenceImages?.length || input.lightingReferenceImages?.length) {
    throw bad("批量二次编辑只按样本 ID 读取主图，并使用当前样本的编辑参考图");
  }
  if (input.inferenceSize !== undefined) throw bad("推理尺寸已改为推理档位");
  const { expectedSourceSha256 } = input;
  if (expectedSourceSha256 !== undefined && (typeof expectedSourceSha256 !== "string" || !/^[a-f0-9]{64}$/.test(expectedSourceSha256))) {
    throw bad("样本原图摘要无效，请重新载入样本");
  }
  if (input.prompt !== undefined && typeof input.prompt !== "string") throw bad("二次编辑指令必须是文本");
  const prompt = (input.prompt ?? "").trim();
  if (prompt.length > 8000) throw bad("二次编辑指令不能超过8000字符");

  try {
    const model = maskFillModel(key);
    const isMark = input.maskFillMode === MARK_EDIT_MODE.key;
    const mode = isMark ? MARK_EDIT_MODE : resolveImageMaskFillMode(input.maskFillMode);
    if (isMark && model.provider !== "oneapi") throw bad("所选模型不支持标注改图");
    if (!isMark && model.annotationOnly) throw bad("所选模型仅支持标注编辑");
    const operation = normalizeMaskFillOperation(input.maskFillOperation, mode.key);
    const purpose = maskFillReferencePurpose(input.fillReferencePurpose, model.key, mode.key);
    const editRegion = normalizeMaskFillEditRegion(input.editRegion);
    if (editRegion && (model.provider !== "oneapi" || input.maskImage != null)) throw bad("框选需使用 GPT 模型且不能同时提交涂抹遮罩");
    if (isMark && (editRegion || input.maskImage != null || input.fillReferenceImage != null)) throw bad("标注改图只接收标记和一张主图");
    if (!isMark && input.annotations != null) throw bad("标记仅支持标注改图模式");
    if (!isMark && !maskFillPromptOptional(model.key, mode.key) && !prompt) throw bad("请逐个样本填写编辑指令");
    const annotations = isMark ? normalizeMarkEdits(input.annotations, prompt) : null;
    const maskImage = attachment(input.maskImage, "样本遮罩", IMAGE_MASK_FILL_IMAGE_POLICY.maskAccept);
    if (model.provider !== "oneapi" && !maskImage) throw bad("所选模型需要逐个样本绘制遮罩");
    if (operation && !maskImage && !editRegion) throw bad("局部消除需要逐个样本框选、圈选或涂抹");
    const fillReferenceImage = attachment(input.fillReferenceImage, "样本编辑参考图", IMAGE_MASK_FILL_IMAGE_POLICY.accept);
    if ((mode.key === "reference") !== Boolean(fillReferenceImage)) {
      throw bad(mode.key === "reference" ? "参考图编辑需要逐个样本关联编辑参考图" : "所选方式不接收编辑参考图");
    }
    const maskExpand = input.maskExpand ?? mode.defaultMaskExpand;
    if (!Number.isInteger(maskExpand) || maskExpand < 0 || maskExpand > 256) throw bad("遮罩扩展需要为0–256的整数");
    let outputResolution, quality;
    if (model.annotationOnly) {
      outputResolution = maskFillGuideResolution(input.outputResolution, input.inferenceTier, MODEL_CONFIGS[key].defaultResolution);
      if (input.quality !== undefined) throw bad("所选模型不提供独立质量档");
      if (!Object.values(MODEL_CONFIGS[key].sizes).some(sizes => sizes[outputResolution])) throw bad("所选模型不支持此输出档位");
    } else if (model.provider === "oneapi") {
      outputResolution = maskFillGptResolution(input.outputResolution, input.inferenceTier);
      quality = sunburstMaskQuality(input.quality, key);
    } else if (input.outputResolution !== undefined || input.quality !== undefined) {
      throw bad("所选模型使用推理档位，请勿提交不支持的输出档位或质量");
    }
    const inferenceTier = maskFillInferenceTier(outputResolution?.toLowerCase() ?? input.inferenceTier, key).key;
    return { featureMode: "imageMaskFill", modelKey: key, maskFillModel: key, maskFillMode: mode.key,
      prompt, inferenceTier, maskExpand: maskImage ? maskExpand : 0,
      ...(expectedSourceSha256 ? { expectedSourceSha256 } : {}),
      ...(outputResolution ? { outputResolution } : {}), ...(quality ? { quality } : {}),
      ...(operation ? { maskFillOperation: operation } : {}), ...(purpose ? { fillReferencePurpose: purpose } : {}),
      ...(editRegion ? { editRegion } : {}), ...(annotations ? { annotations } : {}),
      ...(maskImage ? { maskImage } : {}), ...(fillReferenceImage ? { fillReferenceImage } : {}) };
  } catch (error) {
    if (error.retryable === false) throw error;
    throw bad(error.message);
  }
}

export function assertBetaMaskFillSharedEdits(items) {
  const samples = new Map();
  for (const { input, sampleId } of items) {
    const { maskFillModel, maskFillMode, maskFillOperation, prompt, annotations, editRegion, expectedSourceSha256,
      fillReferencePurpose, fillReferenceImage, maskImage, maskExpand } = input;
    const draft = { maskFillMode, maskFillOperation, prompt, annotations, editRegion, expectedSourceSha256, maskExpand,
      fillReferenceImage: fillReferenceImage?.dataUrl, maskImage: maskImage?.dataUrl };
    const previous = samples.get(sampleId);
    if (!previous) {
      samples.set(sampleId, { draft, models: new Set([maskFillModel]), purpose: fillReferencePurpose });
      continue;
    }
    if (previous.models.has(maskFillModel)) throw bad(`样本 ${sampleId} 的同一编辑模型只能组合一次`);
    if (!isDeepStrictEqual(previous.draft, draft) || (previous.purpose !== undefined && fillReferencePurpose !== undefined
      && previous.purpose !== fillReferencePurpose)) {
      throw bad(`样本 ${sampleId} 的多个模型须共享同一原图摘要和编辑设置`);
    }
    previous.models.add(maskFillModel);
    previous.purpose ??= fillReferencePurpose;
  }
}

export function verifyBetaMaskFillBatch(batch, config) {
  const models = publicBetaMaskFillConfig(config).models;
  for (const item of batch.items) {
    const input = item.input;
    const model = models.find(model => model.key === input.maskFillModel);
    const mode = model?.modes.find(mode => mode.key === input.maskFillMode);
    if (!mode?.available || model.available !== true) {
      throw bad(`${model?.label || "所选二次编辑模型"} 暂不可用：${mode?.reason || model?.reason || "目录不可用"}`, 409);
    }
    if (input.outputResolution && model.outputResolutions.length && !model.outputResolutions.includes(input.outputResolution)) {
      throw bad(`${model.label} 不支持所选的二次编辑输出档位`, 409);
    }
    if (input.maskFillMode === MARK_EDIT_MODE.key && (config.supportsMarkEdit !== true || !model.supportsMarkEdit)) {
      throw bad("当前服务尚未声明标注改图能力，请刷新二次编辑配置", 409);
    }
    if (input.maskFillOperation === "remove" && config.removalPromptVersion !== MASK_FILL_REMOVAL_PROMPT_VERSION) {
      throw bad("当前服务尚未声明局部消除提示词版本，请刷新二次编辑配置", 409);
    }
    if ((input.editRegion?.type === "polygon" && !model.supportsLassoSelection)
      || (input.editRegion && input.editRegion.type !== "polygon" && !model.supportsBoxSelection)) {
      throw bad("当前服务尚未声明所用的二次编辑圈选能力，请刷新配置", 409);
    }
    item.modelLabel = model.label;
  }
}

export async function validateBetaMaskFillItem(input) {
  try {
    const validated = await validateMaskFillInput(input);
    if (input.expectedSourceSha256 && validated.source.originalSha256 !== input.expectedSourceSha256) {
      throw bad("样本原图已改变，请重新载入并确认编辑区域", 409);
    }
    return validated;
  } catch (error) {
    if (error.statusCode === 400) throw bad(error.message);
    throw error;
  }
}
