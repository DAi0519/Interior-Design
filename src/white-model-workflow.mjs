/**
 * [INPUT]: 依赖共享自由设计正文校验/用户原文前置、白模/空房/旧房/风格转换的独立飞书Agent、空房画板标注导引、白模可选纯词光影、房型/家具、Style DNA、主图/风格图、Flux负向Prompt、双Provider、批次/提示词缓存及可注入的模型客户端
 * [OUTPUT]: 对外提供用户要求前置的设计Agent输入/最终Prompt与同文归档；空房参考图分支直接说明图像角色并省略重复字段，空房画板按模型能力传递无编号图文导引，空房/旧房接受自由JSON或纯文本，白模/风格转换保持字段校验及独立System Prompt，成功结果含实际送模提示词
 * [POS]: src 的设计模型渲染应用服务，在 Prompt 阶段按功能与模式选择稳定 Agent，再统一复用最终出图、画幅和归档链路
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createHash } from "node:crypto";
import { normalizeDesignPromptOutput as normalizeRoomDesignPromptOutput, prependDesignUserRequirements } from "./design-prompt-output.mjs";

import { agentModelOrThrow } from "./agent-model-config.mjs";
import {
  appendEmptyRoomAnnotationInstructions,
  EMPTY_ROOM_ANNOTATION_GUIDE_VERSION,
  emptyRoomAnnotationAgentInstructions,
  normalizeEmptyRoomAnnotations,
  prepareEmptyRoomAnnotationGuide,
} from "./empty-room-annotations.mjs";
import { furniturePromptInput, normalizeFurnitureSelection } from "./empty-room-furniture.mjs";
import {
  EMPTY_ROOM_TYPE_DETAIL_MAX_LENGTH,
  normalizeEmptyRoomType,
  normalizeEmptyRoomTypeDetail,
} from "./empty-room-type.mjs";
import { normalizeGenerationBatch } from "./generation-batch.mjs";
import { createGenerationRequest, publicModelCatalog } from "./model-config.mjs";
import {
  EMPTY_ROOM_PROMPT_CONFIG,
  getPublishedPromptAgent,
  ROOM_RENOVATION_PROMPT_CONFIG,
  STYLE_TRANSFER_PROMPT_CONFIG,
} from "./prompt-agent.mjs";
import { normalizeReferenceImages } from "./reference-image.mjs";
import { getPublishedStyle } from "./style-library.mjs";
import { resolveWhiteModelLightingInput, WHITE_MODEL_LIGHTING_TARGET_FIELD } from "./white-model-lighting.mjs";

export const SMART_DEFAULT_RENDER_MODE = "smart-default";
export const STYLE_DNA_RENDER_MODE = "style-dna";
export const STYLE_REFERENCE_RENDER_MODE = "style-reference";
export const EMPTY_ROOM_FEATURE_MODE = "emptyRoom";
export const WHITE_MODEL_FEATURE_MODE = "whiteModel";
export const STYLE_TRANSFER_FEATURE_MODE = "styleTransfer";

const ROOM_RENOVATION_SCENARIO = "room-renovation";
const DESIGN_PROMPT_ASSEMBLY_VERSION = "user-requirements-first-v1";
const ROOM_DESIGN_PROMPT_OUTPUT_VERSION = "flexible-output-v1";
const EMPTY_ROOM_STYLE_REFERENCE_INPUT_VERSION = "explicit-image-roles-v1";
const EMPTY_ROOM_SINGLE_GUIDE_INPUT_VERSION = "single-guide-v1";

function workflowError(message, statusCode = 400) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export function parsePromptAgentOutput(text, { strict = false } = {}) {
  const normalized = String(text || "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let payload;
  try {
    payload = JSON.parse(normalized);
  } catch {
    throw workflowError("Prompt Agent 没有返回合法 JSON", 502);
  }

  const visual = payload?.visual_application;
  const hasGenerationRequirement = Object.hasOwn(
    payload ?? {},
    "generation_requirement",
  );
  const required = [
    ...(strict ? [payload?.scene_preservation] : []),
    visual?.materials,
    visual?.colors,
    visual?.photography,
    ...(!strict || hasGenerationRequirement
      ? [payload?.generation_requirement]
      : []),
  ];
  if (required.some((value) => typeof value !== "string" || !value.trim())) {
    throw workflowError("Prompt Agent 返回内容缺少必需字段", 502);
  }
  if (strict) {
    const rootFields = Object.keys(payload || {}).sort();
    const visualFields = Object.keys(visual || {}).sort();
    const allowedRootFields = [
      ["scene_preservation", "visual_application"],
      [
        "generation_requirement",
        "scene_preservation",
        "visual_application",
      ],
    ];
    if (
      !allowedRootFields.some(
        (fields) => JSON.stringify(rootFields) === JSON.stringify(fields),
      )
      || JSON.stringify(visualFields) !== JSON.stringify([
        "colors",
        "materials",
        "photography",
      ])
    ) {
      throw workflowError("智能默认 Agent 返回了合同外字段", 502);
    }
  }
  return payload;
}


function styleReferenceContract(hasStyleReference) {
  if (!hasStyleReference) return [];
  return [
    "",
    "input_image_roles:",
    "图片 1 是白模图，是空间、建筑、家具、物体位置、机位、透视和构图的唯一事实来源。",
    "图片 2 是风格参考图，只提取可迁移的材质、颜色关系、表面处理、家具造型语言、软装气质和灯光氛围。",
    "不得迁移图片 2 的房型、家具清单、物体位置、镜头或构图。",
    "冲突优先级：白模可见空间事实 > 用户明确要求 > 风格参考图 > Style DNA 或系统默认值。",
    "继续按既有 JSON Schema 输出，不增加分析、图片描述或合同外字段。",
  ];
}

export function buildPromptAgentInput({
  hasStyleReference = false,
  lightingPrompt = null,
  styleDna,
  userRequirements,
}) {
  return [
    "user_requirements:",
    String(userRequirements || "").trim() || "无补充要求",
    "",
    "请执行设计模型渲染 Prompt 整合任务。",
    "",
    "style_dna:",
    JSON.stringify(styleDna),
    ...styleReferenceContract(hasStyleReference),
    ...(lightingPrompt ? ["", lightingPrompt] : []),
  ].join("\n");
}

export function buildSmartDefaultPromptAgentInput({
  hasStyleReference = false,
  lightingPrompt = null,
  userRequirements,
}) {
  return [
    "user_requirements:",
    String(userRequirements || "").trim() || "无补充要求",
    "",
    "请执行白模智能默认材质化任务。",
    "",
    "render_mode:",
    SMART_DEFAULT_RENDER_MODE,
    ...styleReferenceContract(hasStyleReference),
    ...(lightingPrompt ? ["", lightingPrompt] : []),
  ].join("\n");
}

export function buildEmptyRoomSmartDefaultPromptAgentInput({
  furnitureSelection,
  hasAnnotationGuide = false,
  hasStyleReference = false,
  roomType,
  roomTypeDetail,
  taskName = "空房",
  userRequirements,
}) {
  const isEmptyRoomReference = taskName === "空房" && hasStyleReference;
  const detail = String(roomTypeDetail || "").trim();
  const lines = [
    "user_requirements:",
    String(userRequirements || "").trim() || "无补充要求",
    ...(!isEmptyRoomReference ? ["", `请执行${taskName}智能默认设计任务。`] : []),
    "",
    "room_type:",
    String(roomType || "").trim(),
    ...(detail || !isEmptyRoomReference ? ["", "room_type_detail:", detail || "不适用"] : []),
    ...furniturePromptInput(furnitureSelection),
  ];
  if (!isEmptyRoomReference) lines.push("", "style_reference_present:", hasStyleReference ? "true" : "false");
  else if (!hasAnnotationGuide) lines.push("", "Image 1 is the original empty room. Image 2 provides style only.");
  return lines.join("\n");
}

export function buildEmptyRoomFusionPromptAgentInput({
  furnitureSelection,
  roomType,
  roomTypeDetail,
  styleDna,
  taskName = "空房",
  userRequirements,
}) {
  return [
    "user_requirements:",
    String(userRequirements || "").trim() || "无补充要求",
    "",
    `请执行${taskName}平台风格融合任务。`,
    "",
    "room_type:",
    String(roomType || "").trim(),
    "",
    "room_type_detail:",
    String(roomTypeDetail || "").trim() || "不适用",
    ...furniturePromptInput(furnitureSelection),
    "",
    "style_dna:",
    JSON.stringify(styleDna),
  ].join("\n");
}

function buildRoomRenovationPromptAgentInput({ smartDefault, ...options }) {
  return smartDefault
    ? buildEmptyRoomSmartDefaultPromptAgentInput({ ...options, taskName: "旧房改造" })
    : buildEmptyRoomFusionPromptAgentInput({ ...options, taskName: "旧房改造" });
}

export function buildStyleTransferPromptAgentInput({
  hasStyleReference = false,
  renderMode,
  styleDna = null,
  userRequirements,
}) {
  return [
    "user_requirements:",
    String(userRequirements || "").trim() || "无补充要求",
    "",
    "请执行空间图风格转换任务。",
    "",
    "feature_mode:",
    STYLE_TRANSFER_FEATURE_MODE,
    "",
    "render_mode:",
    renderMode,
    "",
    "input_image_roles:",
    "图片 1 是用户上传的空间图，是空间结构、门窗位置、机位、透视、构图、功能分区及主要家具位置的唯一事实来源。",
    "严格保留图片 1 的空间结构、视角和布局；转换材质、色彩、家具造型、软装及灯光风格，不移动或新增门窗，不重排主要家具。",
    ...(hasStyleReference ? [
      "图片 2 是风格参考图，只提取可迁移的材质、颜色关系、家具造型语言、软装气质和灯光氛围；不得迁移其空间结构、物件位置、镜头或构图。",
      "冲突优先级：图片 1 的空间事实 > 用户明确要求 > 图片 2 的风格。",
    ] : ["冲突优先级：图片 1 的空间事实 > 用户明确要求 > 用户所选平台 Style DNA。"]),
    "",
    "style_reference_present:",
    hasStyleReference ? "true" : "false",
    ...(styleDna ? ["", "style_dna:", JSON.stringify(styleDna)] : []),
    "",
    "严格按既定 JSON Schema 输出，所有字符串值使用英文，不增加分析或合同外字段。",
  ].join("\n");
}

function normalizeFeatureMode(input) {
  const requested = String(input.featureMode || WHITE_MODEL_FEATURE_MODE).trim();
  if ([WHITE_MODEL_FEATURE_MODE, EMPTY_ROOM_FEATURE_MODE, STYLE_TRANSFER_FEATURE_MODE].includes(requested)) {
    return requested;
  }
  throw workflowError("设计功能不受支持");
}

function normalizeRenderMode(input, featureMode) {
  const requested = String(input.renderMode || "").trim();
  if (featureMode === STYLE_TRANSFER_FEATURE_MODE) {
    if (requested === SMART_DEFAULT_RENDER_MODE) {
      throw workflowError("风格转换不支持智能默认，请选择平台风格或上传风格参考图");
    }
    if (![STYLE_DNA_RENDER_MODE, STYLE_REFERENCE_RENDER_MODE].includes(requested)) {
      throw workflowError("风格转换必须选择平台风格或上传风格参考图");
    }
    return requested;
  }
  if (!requested) return STYLE_DNA_RENDER_MODE;
  if ([SMART_DEFAULT_RENDER_MODE, STYLE_DNA_RENDER_MODE].includes(requested)) {
    return requested;
  }
  throw workflowError("设计渲染方式不受支持");
}

export function normalizeStyleTransferSelection(input, { styleReferenceCount = null, requireVersion = false } = {}) {
  const renderMode = normalizeRenderMode(input, STYLE_TRANSFER_FEATURE_MODE);
  const referenceMode = renderMode === STYLE_REFERENCE_RENDER_MODE;
  const referenceCount = styleReferenceCount ?? normalizeReferenceImages(input.styleReferenceImages, { maxCount: 1 }).length;
  if (referenceMode && referenceCount !== 1) {
    throw workflowError("风格转换参考图模式必须上传 1 张风格参考图");
  }
  if (!referenceMode && referenceCount > 0) {
    throw workflowError("风格转换平台风格模式不接收风格参考图，请改用参考图模式");
  }
  if (!referenceMode && !String(input.styleCode || "").trim()) {
    throw workflowError("风格转换必须选择一个平台风格");
  }
  const versionField = referenceMode ? "styleTransferReferenceVersion" : "styleTransferPromptAgentVersion";
  const version = requireVersion ? Number(input[versionField]) : input[versionField];
  if (requireVersion && (!Number.isInteger(version) || version < 1)) {
    throw workflowError(`请先读取可用的风格转换${referenceMode ? "参考图" : "平台风格"} Prompt 版本`);
  }
  return { renderMode, version, versionField };
}

function promptResultCacheKey({
  agent,
  annotationGuide,
  annotations,
  designScenario,
  featureMode,
  furnitureSelection,
  promptModel,
  renderMode,
  roomType,
  roomTypeDetail,
  style,
  styleReference,
  userRequirements,
  whiteModel,
  whiteModelLighting,
}) {
  const hash = createHash("sha256");
  const parts = [
    DESIGN_PROMPT_ASSEMBLY_VERSION,
    ...(featureMode === EMPTY_ROOM_FEATURE_MODE ? [ROOM_DESIGN_PROMPT_OUTPUT_VERSION] : []),
    ...(featureMode === EMPTY_ROOM_FEATURE_MODE && !designScenario && styleReference ? [EMPTY_ROOM_STYLE_REFERENCE_INPUT_VERSION] : []),
    ...(annotationGuide && !styleReference ? [EMPTY_ROOM_SINGLE_GUIDE_INPUT_VERSION] : []),
    agent.code,
    agent.version,
    agent.systemPrompt,
    featureMode,
    ...(designScenario ? [designScenario] : []),
    JSON.stringify(furnitureSelection || null),
    promptModel.id,
    renderMode,
    roomType,
    roomTypeDetail,
    style?.code,
    style?.version,
    JSON.stringify(style?.styleDna || null),
    userRequirements,
    whiteModel.imageUrl,
    whiteModel.width,
    whiteModel.height,
    styleReference?.imageUrl,
    styleReference?.width,
    styleReference?.height,
    ...(whiteModelLighting?.promptSha256 ? [JSON.stringify(whiteModelLighting)] : []),
    ...(annotationGuide ? [EMPTY_ROOM_ANNOTATION_GUIDE_VERSION, annotationGuide.sha256, JSON.stringify(annotations)] : []),
  ];
  for (const part of parts) {
    hash.update(String(part ?? ""));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export async function executeWhiteModelWorkflow(
  input,
  {
    availableModels = null,
    client,
    imageClient = client,
    loadAgent = getPublishedPromptAgent,
    loadStyle = getPublishedStyle,
    loadLightingAssets,
    promptResultCache = null,
    refreshModels = null,
    scheduleSync = null,
  },
) {
  if (!client) throw new TypeError("design model workflow requires client");
  if (!imageClient) {
    throw new TypeError("design model workflow requires image client");
  }

  const userRequirements = String(input.prompt || "").trim();
  if (userRequirements.length > 8000) {
    throw workflowError("补充要求不能超过 8000 字符");
  }
  const featureMode = normalizeFeatureMode(input);
  const emptyRoom = featureMode === EMPTY_ROOM_FEATURE_MODE;
  const designScenario = input.designScenario;
  if (designScenario !== undefined && (!emptyRoom || designScenario !== ROOM_RENOVATION_SCENARIO)) {
    throw workflowError("旧房提示词场景仅支持空房设计的 room-renovation");
  }
  const annotations = normalizeEmptyRoomAnnotations(input, featureMode);
  const styleTransfer = featureMode === STYLE_TRANSFER_FEATURE_MODE;
  const roomType = emptyRoom ? normalizeEmptyRoomType(input.roomType) : null;
  if (emptyRoom && !String(input.roomType || "").trim()) {
    throw workflowError("空房设计必须选择房间类型");
  }
  if (emptyRoom && !roomType) throw workflowError("空房房间类型不受支持");
  const normalizedRoomTypeDetail = normalizeEmptyRoomTypeDetail(
    input.roomTypeDetail,
  );
  if (
    emptyRoom && roomType === "其他" && !normalizedRoomTypeDetail
  ) {
    throw workflowError("选择其他时必须填写具体空间类型");
  }
  if (
    emptyRoom && roomType === "其他"
    && normalizedRoomTypeDetail.length > EMPTY_ROOM_TYPE_DETAIL_MAX_LENGTH
  ) {
    throw workflowError(
      `具体空间类型不能超过 ${EMPTY_ROOM_TYPE_DETAIL_MAX_LENGTH} 个字符`,
    );
  }
  const roomTypeDetail = emptyRoom && roomType === "其他"
    ? normalizedRoomTypeDetail
    : null;
  const furnitureSelection = emptyRoom
    ? normalizeFurnitureSelection(input.furnitureSelection, roomType) : null;
  const sourceImages = normalizeReferenceImages(input.referenceImages);
  if (sourceImages.length !== 1) {
    throw workflowError(
      emptyRoom
        ? "空房设计需要且只允许 1 张空房图"
        : styleTransfer
          ? "风格转换需要且只允许 1 张空间图"
          : "白模渲染需要且只允许 1 张白模图",
    );
  }
  const styleReferences = normalizeReferenceImages(input.styleReferenceImages, {
    maxCount: 1,
  });
  const promptModel = agentModelOrThrow(input.promptAgentModelKey);
  const forcePromptRegeneration = input.forcePromptRegeneration === true;
  const renderMode = styleTransfer
    ? normalizeStyleTransferSelection(input, { styleReferenceCount: styleReferences.length }).renderMode
    : normalizeRenderMode(input, featureMode);
  const smartDefault = renderMode === SMART_DEFAULT_RENDER_MODE;
  const styleReference = renderMode === STYLE_REFERENCE_RENDER_MODE;
  if (emptyRoom && !smartDefault && styleReferences.length > 0) {
    throw workflowError("空房平台风格模式不接收风格参考图，请改用智能默认");
  }
  const annotationGuide = await prepareEmptyRoomAnnotationGuide(sourceImages[0], annotations);
  const hasStyleReference = styleReferences.length > 0;
  const imageModel = publicModelCatalog().find(entry => entry.key === String(input.modelKey || ""));
  const annotationGuideReceipt = annotationGuide && {
    version: EMPTY_ROOM_ANNOTATION_GUIDE_VERSION,
    width: annotationGuide.width,
    height: annotationGuide.height,
    sha256: annotationGuide.sha256,
    usedForImageGeneration: imageModel?.provider === "oneapi" && imageModel.maxReferenceImages >= 2,
  };
  const agentImages = [
    annotationGuide?.imageUrl ?? sourceImages[0].imageUrl,
    ...styleReferences.map(image => image.imageUrl),
  ];
  const lighting = await resolveWhiteModelLightingInput({ ...input, featureMode }, {
    ...(loadLightingAssets ? { loadAssets: loadLightingAssets } : {}),
  });
  let style = null;
  let agent;
  if (styleTransfer) {
    if (styleReference) {
      agent = await loadAgent("style-transfer-reference", {
        config: STYLE_TRANSFER_PROMPT_CONFIG,
        version: input.styleTransferReferenceVersion,
      });
    } else {
      [style, agent] = await Promise.all([
        loadStyle(input.styleCode),
        loadAgent("style-transfer-fusion", {
          config: STYLE_TRANSFER_PROMPT_CONFIG,
          version: input.styleTransferPromptAgentVersion,
        }),
      ]);
    }
  } else if (emptyRoom) {
    const config = designScenario ? ROOM_RENOVATION_PROMPT_CONFIG : EMPTY_ROOM_PROMPT_CONFIG;
    if (smartDefault) {
      agent = await loadAgent(designScenario ? "room-renovation-smart-default" : "empty-room-smart-default", {
        config,
        version: designScenario ? input.roomRenovationSmartDefaultVersion : input.emptyRoomSmartDefaultVersion,
      });
    } else {
      [style, agent] = await Promise.all([
        loadStyle(input.styleCode),
        loadAgent(designScenario ? "room-renovation-fusion" : "empty-room-fusion", {
          config,
          version: designScenario ? input.roomRenovationPromptAgentVersion : input.emptyRoomPromptAgentVersion,
        }),
      ]);
    }
  } else if (smartDefault) {
    agent = await loadAgent("white-model-smart-default", {
      version: input.smartDefaultAgentVersion,
    });
  } else {
    [style, agent] = await Promise.all([
      loadStyle(input.styleCode),
      loadAgent("white-model-fusion", {
        version: input.promptAgentVersion,
      }),
    ]);
  }
  if (lighting.selection && !agent.systemPrompt.includes(WHITE_MODEL_LIGHTING_TARGET_FIELD)) {
    throw workflowError("当前白模 Agent 版本不支持光影选择，请刷新配置并选择最新版本，或改为自动", 409);
  }
  let modelCatalog = availableModels || (await client.listModels());
  let availableIds = new Set(
    modelCatalog.map((model) => model.id || model.name).filter(Boolean),
  );
  if (!availableIds.has(promptModel.id) && refreshModels) {
    modelCatalog = await refreshModels();
    availableIds = new Set(
      modelCatalog.map((model) => model.id || model.name).filter(Boolean),
    );
  }
  if (!availableIds.has(promptModel.id)) {
    throw workflowError(`${promptModel.label} 当前未向这个 API Key 开放`, 409);
  }

  const startedAt = Date.now();
  const promptStartedAt = Date.now();
  let promptGenerated = false;
  const generateFinalPrompt = async () => {
    promptGenerated = true;
    const userPrompt = styleTransfer
        ? buildStyleTransferPromptAgentInput({
            hasStyleReference,
            renderMode,
            styleDna: style?.styleDna,
            userRequirements,
          })
        : designScenario
          ? buildRoomRenovationPromptAgentInput({
              furnitureSelection,
              hasStyleReference,
              roomType,
              roomTypeDetail,
              smartDefault,
              styleDna: style?.styleDna,
              userRequirements,
            })
        : emptyRoom
        ? smartDefault
          ? buildEmptyRoomSmartDefaultPromptAgentInput({
              furnitureSelection,
              hasAnnotationGuide: Boolean(annotationGuide),
              hasStyleReference,
              roomType,
              roomTypeDetail,
              userRequirements,
            })
          : buildEmptyRoomFusionPromptAgentInput({
              furnitureSelection,
              roomType,
              roomTypeDetail,
              styleDna: style.styleDna,
              userRequirements,
            })
        : smartDefault
          ? buildSmartDefaultPromptAgentInput({
              hasStyleReference,
              lightingPrompt: lighting.prompt,
              userRequirements,
            })
          : buildPromptAgentInput({
              hasStyleReference,
              lightingPrompt: lighting.prompt,
              styleDna: style.styleDna,
              userRequirements,
            });
    const promptResult = await client.generatePrompt({
      ...(agentImages.length > 1 ? { imageUrls: agentImages } : { imageUrl: agentImages[0] }),
      model: promptModel.id,
      systemPrompt: agent.systemPrompt,
      userPrompt: annotationGuide
        ? `${userPrompt}\n\n${emptyRoomAnnotationAgentInstructions(annotations, { hasStyleReference })}`
        : userPrompt,
    });
    if (emptyRoom) return normalizeRoomDesignPromptOutput(promptResult.text);
    return JSON.stringify(parsePromptAgentOutput(promptResult.text, {
      strict: smartDefault || styleTransfer,
    }), null, 2);
  };
  const agentPrompt = promptResultCache
    ? await promptResultCache.get(
        promptResultCacheKey({
          agent,
          annotationGuide,
          annotations,
          designScenario,
          featureMode,
          furnitureSelection,
          promptModel,
          renderMode,
          roomType,
          roomTypeDetail,
          style,
          styleReference: styleReferences[0],
          userRequirements,
          whiteModel: sourceImages[0],
          whiteModelLighting: lighting.metadata,
        }),
        generateFinalPrompt,
        { force: forcePromptRegeneration },
      )
    : await generateFinalPrompt();
  // -------- 原文独立前置；保留 Agent 的自由正文或设计字段 --------
  const finalPrompt = prependDesignUserRequirements(annotationGuideReceipt
    ? appendEmptyRoomAnnotationInstructions(agentPrompt, annotations, annotationGuideReceipt)
    : agentPrompt, userRequirements);
  const promptDurationMs = Date.now() - promptStartedAt;
  const promptReused = Boolean(promptResultCache && !promptGenerated);
  const generation = createGenerationRequest(
    {
      ...input,
      prompt: finalPrompt,
      ...(annotationGuide ? { referenceImages: [
        { name: sourceImages[0].fileName, dataUrl: annotationGuideReceipt.usedForImageGeneration
          ? annotationGuide.agentSourceUrl : annotationGuide.sourceUrl },
        ...(annotationGuideReceipt.usedForImageGeneration ? [
          { name: annotationGuide.fileName, dataUrl: annotationGuide.imageUrl },
        ] : []),
      ] } : {}),
    },
    {
      compiledPrompt: emptyRoom || Boolean(userRequirements),
      preferSourceAspect: input.ratioMode !== "manual",
      sourceDimensions: {
        height: annotationGuide?.sourceHeight ?? sourceImages[0].height,
        width: annotationGuide?.sourceWidth ?? sourceImages[0].width,
      },
    },
  );
  const imageStartedAt = Date.now();
  const result = await imageClient.generateImage(generation.request);
  const imageDurationMs = Date.now() - imageStartedAt;
  const durationMs = Date.now() - startedAt;
  const preview = {
    ...generation.preview,
    provider: generation.provider,
    requestedQuality: generation.request.quality ?? generation.preview.quality,
    quality: result.quality ?? generation.preview.quality,
    transport: result.transport || "responses",
    ...(annotationGuideReceipt ? { emptyRoomAnnotationGuide: annotationGuideReceipt } : {}),
  };
  const referenceImages = annotationGuide ? [sourceImages[0], annotationGuide].map(({ fileName, imageUrl, mimeType }) => ({
    fileName, imageUrl, mimeType,
  })) : generation.request.images.map((image, index) => ({
    fileName: generation.preview.referenceImages[index]?.fileName,
    imageUrl: image.image_url,
    mimeType: generation.preview.referenceImages[index]?.mimeType,
  }));
  const styleReferenceImages = styleReferences.map((image) => ({
    fileName: image.fileName,
    imageUrl: image.imageUrl,
    mimeType: image.mimeType,
  }));
  const workflow = {
    ...normalizeGenerationBatch(input),
    agentCode: agent.code,
    agentModel: promptModel.id,
    agentModelLabel: promptModel.label,
    agentVersion: agent.version,
    feature: styleTransfer ? "style-transfer" : emptyRoom ? "empty-room-design" : "white-model-rendering",
    imageDurationMs,
    provider: generation.provider,
    promptDurationMs,
    promptReused,
    renderMode,
    ...(lighting.metadata ? { whiteModelLighting: lighting.metadata } : {}),
    ...(roomType ? { roomType } : {}),
    ...(roomTypeDetail ? { roomTypeDetail } : {}),
    ...(emptyRoom ? { furnitureSelection } : {}),
    ...(annotationGuideReceipt ? { emptyRoomAnnotations: annotations, emptyRoomAnnotationGuide: annotationGuideReceipt } : {}),
    ...(designScenario ? { designScenario } : {}),
    selectionName: styleReference ? "参考图风格" : smartDefault ? "智能默认" : style.name,
    styleReferenceUsed: styleReferences.length > 0,
    ...(generation.workflowMetadata || {}),
    ...(style
      ? {
          styleCode: style.code,
          styleName: style.name,
          styleVersion: style.version,
        }
      : {}),
    ...(result.metadata || {}),
  };
  const syncInput = {
    durationMs,
    finalPrompt,
    modelLabel: imageModel.label,
    preview,
    referenceImages,
    resultImage: result.images[0],
    sourcePrompt: userRequirements,
    styleReferenceImages,
    workflow,
  };
  const sync = scheduleSync
    ? scheduleSync(syncInput)
    : { generationId: null, status: "skipped" };

  return {
    durationMs,
    featureMode,
    finalPrompt: generation.request.prompt,
    ...(featureMode === WHITE_MODEL_FEATURE_MODE ? { whiteModelLighting: lighting.selection } : {}),
    ...(designScenario ? { designScenario } : {}),
    images: result.images,
    promptAgent: {
      durationMs: promptDurationMs,
      inputImageCount: agentImages.length,
      model: promptModel.id,
      name: agent.name,
      reused: promptReused,
      version: agent.version,
    },
    renderMode,
    roomType,
    roomTypeDetail,
    ...(emptyRoom ? { furnitureSelection } : {}),
    ...(annotationGuideReceipt ? { emptyRoomAnnotations: annotations } : {}),
    request: preview,
    style: style
      ? { code: style.code, name: style.name, version: style.version }
      : null,
    sync,
    upstream: {
      created: result.created,
      imageDurationMs,
      metadata: result.metadata || null,
      outputFormat: result.outputFormat,
      transport: result.transport || "responses",
    },
  };
}
