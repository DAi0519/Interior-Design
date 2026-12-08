/**
 * [INPUT]: 依赖普通生图的参考图合计容量、商品原图或单张 GLB 取景、摄影导演、飞书场景提示词、共享模型尺寸矩阵、任务批处理和 OneAPI
 * [OUTPUT]: 提供场景目录和出图规格，将补充要求前置于导演正文并记录最终送模词、逐图像素及模板身份
 * [POS]: src 的家具宣传图生成服务，同一商品与机位用于所有场景，各场景共用自身摄影方案，以图 1 保真
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { decodeImageDataUrl, fitImageDataUrlForRequest, loadImageBytes, DEFAULT_MAX_IMAGE_BASE64_BYTES } from "./image-artifact.mjs";
import { executeFurnitureDirector, FURNITURE_ENGLISH_DIRECTION_LABELS, prepareFurnitureDirector,
  readFurnitureDirectorConfig } from "./furniture-showcase-director.mjs";
import { runGenerationJobBatch } from "./generation-jobs.mjs";
import { MODEL_CONFIGS } from "./model-config.mjs";
import { GENERATION_REFERENCE_IMAGE_POLICY, normalizeReferenceImage, normalizeReferenceImages, REFERENCE_IMAGE_POLICY } from "./reference-image.mjs";
import { FURNITURE_ACTIVE_SCENES, FURNITURE_SCENES, FURNITURE_FALLBACK_SCENE, FURNITURE_LANDSCAPE_OUTDOOR_SCENE,
  FURNITURE_VIEW_ANGLES, FURNITURE_VIEW_HEIGHTS, FURNITURE_CUSTOM_VIEW, FURNITURE_ORBIT_PITCH, FURNITURE_COMPOSITIONS, FURNITURE_RATIOS,
  FURNITURE_LIGHTING } from "../public/furniture-showcase-config.js";

export const FURNITURE_SHOWCASE_FEATURE = "furnitureShowcase";
const WORKFLOW = Object.freeze({ key: "furniture-showcase", label: "家具宣传图", version: "2026-12-07.furniture-showcase.55" });
const IMAGE_POLICY = Object.freeze({ accept: REFERENCE_IMAGE_POLICY.accept,
  maxBytesPerImage: GENERATION_REFERENCE_IMAGE_POLICY.maxBytesPerImage,
  maxTotalBytes: GENERATION_REFERENCE_IMAGE_POLICY.maxTotalBytes,
  maxCaptureBytes: REFERENCE_IMAGE_POLICY.maxBytesPerImage, maxDimension: 4096, maxPixels: 16_777_216 });
const IMAGE_MIME = Object.freeze({ png: "image/png", jpeg: "image/jpeg", webp: "image/webp" });
const MODEL_KEYS = Object.freeze(["banana21", "bananaPro", "banana2", "gptImage26Sunburst", "gptImage26Flare",
  "gptImage25Sunburst", "gptImage25Flare", "gptImage2", "seedream55", "seedream5Pro", "seedream5"]);
const DEFAULT_MODEL_KEY = "seedream5Pro";
const DEFAULT_MODEL_ORDER = [DEFAULT_MODEL_KEY, ...MODEL_KEYS.filter(key => key !== DEFAULT_MODEL_KEY)];
const DEFAULT_RESOLUTION = "2K";
const RESOLUTIONS = Object.freeze(["512", "1K", "2K", "3K", "4K"]);
const IMAGE_COUNTS = Object.freeze([1, 2, 3, 4]);
const MAX_IMAGES_PER_TASK = 12;
const MIN_DEFAULT_OUTPUT_LONG_EDGE = 2048;
const IMAGE_FIELDS = ["dataUrl", "name", "type", "size"];
// cameraPose 仅供旧版照片请求通过校验，视角由输入照片决定。
const INPUT_FIELDS = ["sourceImage", "sourceKind", "scene", "scenes", "resolvedScene", "view", "viewHeight", "front", "freeView", "cameraPose",
  "composition", "detailTarget", "ratio", "resolution", "lighting", "requirements", "modelKey", "modelKeys", "perspective", "directorModelKey", "imageCount"];
const SCENE_BRIEFS = Object.freeze({
  indoor_life: "在可入住的精装住宅中，围绕主商品组织一个主要生活区。主商品是沙发时，用尺度合适的低茶几与小沙发组成会客区，空间紧凑时用单椅代替小沙发。地毯和灯具围绕同一组家具安排，保持主商品轮廓清楚、背景简洁、通行空间充足。",
  [FURNITURE_LANDSCAPE_OUTDOOR_SCENE]: "把布景集中在家具周围一两步的范围。用克制的配色布置成组植物和天然石块，在家具侧后方安排一处视觉重点。短草、苔藓或低矮地被可延伸到家具下方和前方，保持支脚和接触阴影清晰可见。远景占小面积，反差柔和。使用天然地面，避免铺装、建筑、平台和秀场设施。",
});
const SCENE_DIRECTIONS = Object.freeze({
  minimal_studio: ["使用无缝白幕，背景自然过渡到承托面。让家具轮廓的视觉中心对齐画面中心，四周留白均衡。",
    "用一束柔和侧光表现形体和材质，以少量反光保留暗部纹理，并让接触阴影贴地。"],
  indoor_life: [`${SCENE_BRIEFS.indoor_life} 用一段连贯的墙面、窗帘或闭合柜面作为背景。相邻空间在画面边缘略有延伸，日常物件集中摆在一处。`,
    "让家具和背景共享合理的光源。表现侧光擦过墙面或织物、向室内深处渐弱的过程，呈现细腻的纹理和明暗过渡。"],
  [FURNITURE_LANDSCAPE_OUTDOOR_SCENE]: [`${SCENE_BRIEFS[FURNITURE_LANDSCAPE_OUTDOOR_SCENE]} 像拍摄户外时装大片一样取景，只展示小片自然地形。用成片地被与少量风化石块或草丛形成层次。根据家具落地点确定地面，呈现植物根部、石块底部、可见顶面与材质过渡。`,
    "用薄云或开阔阴影柔化日光。让天空光略微提亮草地和家具暗面，保持平滑的明暗过渡、清楚的材质纹理和柔和的贴地接触影。"],
  sunlit_living_room: ["把家具放在窗边休息区，布置少量日常用品。", "暖日光照到家具与周围地板。"],
  modern_apartment: ["把家具放在城市公寓一角，用简洁的墙地饰面和少量当代家具说明其用途。"],
  wood_dining_room: ["在主商品周围搭配少量木质餐厅家具，给人留出舒适的行走和坐卧空间。"],
  quiet_bedroom: ["把家具放在安静的卧室一角，搭配克制的织物和少量实用的床边物品。"],
  study_corner: ["布置阅读或工作区，摆放少量书籍和常用文具，保持家具轮廓清楚。"],
  rooftop_terrace: ["把家具放在开阔的屋顶露台，用低女儿墙和远处天际线表现高度。"],
  garden_courtyard: ["把家具放在绿植环绕的庭院休息区，用连续地面和有层次的植物表现纵深。"],
  poolside: ["把家具放在泳池旁的干燥休息区，沿池边留出清晰的通道。"],
  coastal_terrace: ["把家具放在海边露台，近处地面连续，远处能看到开阔水面。"],
  woodland_camp: ["把家具放在树木间平整的休息处，用树干和地被植物表现背景纵深。"],
  covered_walkway: ["把家具放在带顶的户外走廊，用连续铺地、立柱和开敞的一侧交代空间。"],
});
const normalizeSceneId = id => id === "natural_outdoors" || id === "semi_outdoor" ? FURNITURE_LANDSCAPE_OUTDOOR_SCENE : id;
const SCENE_BY_ID = new Map(FURNITURE_SCENES.map(scene => {
  const [setting, lighting] = SCENE_DIRECTIONS[normalizeSceneId(scene.id)];
  return [scene.id, { ...scene, setting, lighting, direction: [setting, lighting].filter(Boolean).join(" ") }];
}));
const ACTIVE_SCENE_IDS = new Set(FURNITURE_ACTIVE_SCENES.map(({ id }) => id));
const VIEW_OPTIONS = [...FURNITURE_VIEW_ANGLES.map(angle => angle.id), FURNITURE_CUSTOM_VIEW];
const MAX_RATIO_DRIFT = 0.02;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const sha256 = value => createHash("sha256").update(value).digest("hex");
const hasModel = (catalog, id) => Array.isArray(catalog) && catalog.some(entry => (entry?.id || entry?.name) === id);
const dataUrl = (bytes, mimeType = "image/png") => `data:${mimeType};base64,${bytes.toString("base64")}`;
const modelMethod = key => key.startsWith("gptImage") ? "editImageAsync" : "generateImage";
const imageDimensions = size => size.split("x").map(Number);

function furnitureSize(modelKey, ratio, resolution) {
  const size = MODEL_CONFIGS[modelKey].sizes[ratio]?.[resolution];
  if (!size || !withinAspect(...imageDimensions(size), ratio)) return null;
  // -------- 同一图生图接口的 Banana 2 / 2:1 实测降档，仅保留 1440×720 --------
  if (modelKey === "banana2" && ratio === "2:1" && resolution !== "1K") return null;
  return size;
}

function defaultGenerationModelKey(ratio, resolution, catalog) {
  return DEFAULT_MODEL_ORDER.find(key => {
    const model = MODEL_CONFIGS[key];
    return furnitureSize(key, ratio, resolution) && hasModel(catalog, model.id);
  }) ?? null;
}

export async function readFurnitureShowcaseConfig({ getOneApiModels, getDirectorPrompt, getSceneTemplates }) {
  const templatesResult = getSceneTemplates
    ? Promise.resolve().then(() => getSceneTemplates({ forceRefresh: true })).catch(() => null)
    : null;
  let catalog = [], catalogError = false;
  try { catalog = await getOneApiModels(); }
  catch { catalogError = true; }
  const models = MODEL_KEYS.map(key => {
    const model = MODEL_CONFIGS[key];
    const ratiosByResolution = Object.fromEntries(RESOLUTIONS.map(resolution =>
      [resolution, FURNITURE_RATIOS.filter(ratio => furnitureSize(key, ratio, resolution))]));
    return { key, id: model.id, label: model.label, available: hasModel(catalog, model.id),
      ratios: ratiosByResolution[DEFAULT_RESOLUTION], ratiosByResolution };
  });
  const defaultModelByResolution = Object.fromEntries(RESOLUTIONS.map(resolution => [resolution,
    Object.fromEntries(FURNITURE_RATIOS.map(ratio => [ratio, defaultGenerationModelKey(ratio, resolution, catalog)]))]));
  const defaultModelByRatio = defaultModelByResolution[DEFAULT_RESOLUTION];
  const available = models.some(model => model.available);
  const directorConfig = await readFurnitureDirectorConfig(catalog, getDirectorPrompt);
  const templates = await templatesResult;
  const scenes = getSceneTemplates ? (templates ?? []).map(({ id, label, group, version, previewUrl }) => ({
    id, label, group, version, previewUrl,
  })) : FURNITURE_ACTIVE_SCENES;
  const defaultScene = scenes.some(scene => scene.id === FURNITURE_FALLBACK_SCENE) ? FURNITURE_FALLBACK_SCENE : scenes[0]?.id ?? null;
  return { available, models, defaultModelByRatio, defaultModelByResolution, defaultModelKey: defaultModelByRatio["1:1"],
    reason: available ? null : catalogError ? "无法读取 OneAPI 模型权限，请检查连接" : "请连接有图像模型权限的 OneAPI Key",
    resolution: DEFAULT_RESOLUTION, defaultResolution: DEFAULT_RESOLUTION, resolutions: RESOLUTIONS,
    ratios: FURNITURE_RATIOS, imagePolicy: IMAGE_POLICY, supportsPerspectiveGeometry: true, supportsFreeView: true,
    supportsImageCameraPose: false, supportsModelComparison: true, supportsSceneComparison: true,
    imageCounts: IMAGE_COUNTS, maxImagesPerTask: MAX_IMAGES_PER_TASK, workflow: WORKFLOW,
    scenes, defaultScene,
    ...(getSceneTemplates ? { sceneTemplatesEnabled: true, sceneReason: templates === null ? "飞书家具场景模板暂不可用，请刷新后重试。"
      : scenes.length ? null : "飞书还没有上架的家具场景模板。" } : {}),
    ...directorConfig };
}

function checkedObject(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) {
    throw fail(`${label}包含未知字段或格式无效`);
  }
}

function choice(value, choices, label) {
  if (!choices.includes(value)) throw fail(`请选择有效的${label}`);
  return value;
}

export function readFurnitureShowcaseImageCount(value = IMAGE_COUNTS[0]) {
  if (!IMAGE_COUNTS.includes(value)) throw fail("每组场景和模型请选择 1 至 4 张家具宣传图");
  return value;
}

function readSceneComparison(input, isAvailableScene) {
  if (!Object.hasOwn(input, "scenes")) return null;
  if (Object.hasOwn(input, "scene") || Object.hasOwn(input, "resolvedScene")) {
    throw fail("不能同时提交单个场景和多个场景");
  }
  const scenes = Array.isArray(input.scenes) ? input.scenes.map(normalizeSceneId) : [];
  if (!scenes.length || scenes.some(scene => !isAvailableScene(scene))) {
    throw fail("请至少选择一个当前可用的拍摄场景");
  }
  if (new Set(scenes).size !== scenes.length) throw fail("请选择不同的拍摄场景");
  return scenes;
}

function readModelComparison(input) {
  if (!Object.hasOwn(input, "modelKeys")) return null;
  if (Object.hasOwn(input, "modelKey")) throw fail("不能同时提交单个模型和多个模型");
  const { modelKeys } = input;
  if (!Array.isArray(modelKeys) || !modelKeys.length || modelKeys.some(key => !MODEL_KEYS.includes(key))) {
    throw fail("请至少选择一个有效的图像模型");
  }
  if (new Set(modelKeys).size !== modelKeys.length) throw fail("请选择不同的图像模型");
  return [...modelKeys];
}

export function readFurnitureShowcaseBatch(input, { isAvailableScene = id => ACTIVE_SCENE_IDS.has(id) } = {}) {
  const imageCount = readFurnitureShowcaseImageCount(input.imageCount);
  const resolution = choice(input.resolution ?? DEFAULT_RESOLUTION, RESOLUTIONS, "分辨率");
  const scenes = readSceneComparison(input, isAvailableScene);
  const modelKeys = readModelComparison(input);
  const totalImages = (scenes?.length ?? 1) * (modelKeys?.length ?? 1) * imageCount;
  if (totalImages > MAX_IMAGES_PER_TASK) throw fail(`每次最多生成 ${MAX_IMAGES_PER_TASK} 张家具宣传图`);
  return { imageCount, resolution, totalImages, modelKeys, scenes };
}

function readFreeView(raw) {
  checkedObject(raw, ["yaw", "pitch"], "自定义视角");
  const { yaw, pitch } = raw;
  const [minPitch, maxPitch] = FURNITURE_ORBIT_PITCH;
  if (!Number.isFinite(yaw) || yaw < -180 || yaw >= 180
    || !Number.isFinite(pitch) || pitch < minPitch || pitch > maxPitch) {
    throw fail("自定义视角的水平角或俯仰角无效，请重新取景");
  }
  return Object.freeze({ yaw, pitch });
}

function text(value, limit, label) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || value.length > limit) throw fail(`${label}必须为 ${limit} 字符以内的文本`);
  return value.trim();
}

function minFurnitureOutputLongEdge(modelKey, ratio, resolution, size) {
  const requestedLongEdge = Math.max(...imageDimensions(size));
  if (resolution !== DEFAULT_RESOLUTION) return requestedLongEdge;
  // -------- 保留 2K 的历史容差，同时阻止超宽或竖长画幅的 1K 回包通过 --------
  const lowerEdges = RESOLUTIONS.slice(0, RESOLUTIONS.indexOf(resolution)).flatMap(tier => {
    const lowerSize = furnitureSize(modelKey, ratio, tier);
    return lowerSize ? [Math.max(...imageDimensions(lowerSize)) + 1] : [];
  });
  return Math.min(requestedLongEdge, Math.max(MIN_DEFAULT_OUTPUT_LONG_EDGE, ...lowerEdges));
}

function chooseModel(modelKey, ratio, resolution, catalog) {
  if (modelKey != null) choice(modelKey, MODEL_KEYS, "图像模型");
  const selected = modelKey ?? defaultGenerationModelKey(ratio, resolution, catalog);
  if (!selected) throw fail(`当前 OneAPI Key 没有支持 ${ratio} 画幅 / ${resolution} 的图像模型权限`, 409);
  const model = MODEL_CONFIGS[selected];
  if (!hasModel(catalog, model.id)) throw fail(`当前 OneAPI Key 没有 ${model.label} 权限`, 409);
  const size = furnitureSize(selected, ratio, resolution);
  if (!size) throw fail(`${model.label} 不支持 ${ratio} 画幅 / ${resolution}，请选择支持该规格的模型`);
  return { modelKey: selected, model, method: modelMethod(selected), size, quality: model.defaultQuality ?? null,
    minOutputLongEdge: minFurnitureOutputLongEdge(selected, ratio, resolution, size) };
}

function withinAspect(width, height, ratio) {
  const [x, y] = ratio.split(":").map(Number);
  return Math.abs((width * y) / (height * x) - 1) <= MAX_RATIO_DRIFT;
}

async function readSource(raw, { sourceKind, ratio }) {
  checkedObject(raw, IMAGE_FIELDS, "家具图片");
  const source = sourceKind === "model"
    ? normalizeReferenceImage(raw, { ...IMAGE_POLICY, maxBytesPerImage: IMAGE_POLICY.maxCaptureBytes })
    : normalizeReferenceImages([raw], { ...IMAGE_POLICY, normalizeFormats: false })[0];
  const originalBytes = decodeImageDataUrl(source.imageUrl);
  try {
    const pipeline = sharp(originalBytes, { failOn: "error", limitInputPixels: IMAGE_POLICY.maxPixels });
    const metadata = await pipeline.metadata();
    if (IMAGE_MIME[metadata.format] !== source.mimeType || (metadata.pages || 1) !== 1
      || Math.max(metadata.width, metadata.height) > IMAGE_POLICY.maxDimension) throw new Error("format or dimensions");
    await pipeline.stats();
  } catch {
    throw fail("家具图片需为可解码的单帧图片，最长边不超过 4096 px");
  }
  if (sourceKind === "model" && (source.mimeType !== "image/png" || !withinAspect(source.width, source.height, ratio))) {
    throw fail("三维家具需要与所选画幅一致的 PNG 取景，请重新预览");
  }
  const digest = sha256(originalBytes);
  return Object.freeze({ fileName: source.fileName, originalUrl: source.imageUrl,
    originalMimeType: source.mimeType, originalWidth: source.width, originalHeight: source.height,
    originalSha256: digest, submittedSizeBytes: originalBytes.length, submittedWidth: source.width,
    submittedHeight: source.height, submittedMimeType: source.mimeType, submittedSha256: digest, submittedUrl: source.imageUrl });
}

async function fitFurnitureSource(source, sourceKind) {
  if (sourceKind === "model" && source.originalUrl.split(",")[1].length > DEFAULT_MAX_IMAGE_BASE64_BYTES) {
    throw fail("三维取景图超过模型可原样接收的大小，请重新预览");
  }
  const submittedUrl = await fitImageDataUrlForRequest(source.originalUrl);
  if (submittedUrl === source.originalUrl) return source;
  const submittedBytes = decodeImageDataUrl(submittedUrl);
  const { width, height, format } = await sharp(submittedBytes).metadata();
  return Object.freeze({ ...source, submittedUrl, submittedSizeBytes: submittedBytes.length,
    submittedWidth: width, submittedHeight: height, submittedMimeType: IMAGE_MIME[format], submittedSha256: sha256(submittedBytes) });
}

function readPerspective(raw, sourceKind) {
  if (raw == null) return null;
  if (sourceKind !== "model") throw fail("透视数据必须来自 GLB 的实际取景机位");
  // --- 兼容旧客户端提交的网格图片和间距；当前任务只读取几何数据 ---
  checkedObject(raw, ["guideDataUrl", "horizonY", "cameraHeightRatio", "dimensionsMeters", "gridStepMeters"], "透视数据");
  const { horizonY, cameraHeightRatio, dimensionsMeters } = raw;
  const within = (value, minimum, maximum) => Number.isFinite(value) && value >= minimum && value <= maximum;
  if (!within(horizonY, -1, 1) || (cameraHeightRatio !== null && !within(cameraHeightRatio, 0, 100_000))) {
    throw fail("地平线或相机高度数据无效");
  }
  if (dimensionsMeters != null) {
    checkedObject(dimensionsMeters, ["width", "height", "depth"], "模型三维尺寸");
    if (!["width", "height", "depth"].every(key => within(dimensionsMeters[key], 0.001, 20))) {
      throw fail("模型三维尺寸数据无效");
    }
  }
  return Object.freeze({ horizonY, cameraHeightRatio, dimensionsMeters: dimensionsMeters ?? null });
}

function automaticScene(hint) {
  if (/户外(家具|桌|椅|沙发|长椅)|outdoor[\s_-]*(furniture|chair|table|sofa)|patio[\s_-]*(chair|table)/i.test(hint)) return "garden_courtyard";
  if (/床头柜|卧室|床垫|nightstand|\bbed(room)?\b/i.test(hint)) return "quiet_bedroom";
  if (/餐桌|餐椅|餐边柜|dining/i.test(hint)) return "wood_dining_room";
  if (/书桌|书架|书柜|办公椅|书房|\bdesk\b|book(case|shelf)/i.test(hint)) return "study_corner";
  if (/沙发|茶几|客厅|sofa|couch|coffee[\s_-]*table/i.test(hint)) return "sunlit_living_room";
  return FURNITURE_FALLBACK_SCENE;
}

const PRODUCT_FIDELITY = "写实呈现参考家具，保持原有轮廓、比例、构件、材质和颜色。";
const LIGHTING_PROMPTS = Object.freeze({
  soft_daylight: "用柔和漫射日光表现家具材质，保留贴近地面的浅接触影。",
  warm_light: "用柔和暖光表现家具形体，保持原本的颜色和材质。",
  studio_soft: "用柔和的棚拍光表现表面纹理，控制高光。",
});
const ENGLISH_LIGHTING_PROMPTS = Object.freeze({
  soft_daylight: "Use soft, diffused daylight to reveal the furniture's materials, with faint contact shadows close to the ground.",
  warm_light: "Use soft, warm light to model the furniture's form while preserving its original colors and materials.",
  studio_soft: "Use soft studio light to show surface texture and keep highlights controlled.",
});

function perspectiveNotes(geometry) {
  if (!geometry) return null;
  if (geometry.horizonY < 0) return "地平线在画面上方。";
  const position = Math.round(geometry.horizonY * 100);
  return `地平线约在参考画面顶部向下 ${position}% 处。`;
}

function createPrompt({ scene, detailTarget, lighting, requirements, geometry, directorDirection, openingLine }) {
  const setting = [directorDirection?.setting ? (scene.template ? null : SCENE_BRIEFS[scene.id]) : scene.setting,
    directorDirection?.setting, perspectiveNotes(geometry)]
    .filter(Boolean).join(" ");
  const selectedLight = LIGHTING_PROMPTS[lighting];
  const sceneLight = !scene.template && !selectedLight && directorDirection && scene.id === FURNITURE_LANDSCAPE_OUTDOOR_SCENE ? scene.lighting : null;
  const light = [selectedLight ?? directorDirection?.lighting ?? scene.lighting, sceneLight,
    "接触影、反射与高光遵循同一主光方向，亮部和暗部都保留材质细节。"].filter(Boolean).join(" ");
  const target = directorDirection ? directorDirection.detailTarget : detailTarget;
  const additions = directorDirection ? directorDirection.requirements : requirements;
  const details = [target && `围绕这个细节取景，清晰呈现纹理与结构：${JSON.stringify(target)}。`,
    additions && `遵循补充要求：${JSON.stringify(additions)}。`]
    .filter(Boolean).join(" ");
  return [
    openingLine,
    `商品：${PRODUCT_FIDELITY}`,
    `布景：${setting}`,
    directorDirection?.text,
    `光影：${light}`,
    directorDirection?.style && `摄影风格：${directorDirection.style}`,
    directorDirection?.equipment && `摄影器材：${directorDirection.equipment}`,
    details && `补充要求：${details}`,
  ].filter(Boolean).join("\n");
}

function createEnglishPrompt({ lighting, geometry, directorDirection, openingLine }) {
  const horizon = geometry && (geometry.horizonY < 0 ? "The horizon is above the image frame."
    : `The horizon is approximately ${Math.round(geometry.horizonY * 100)}% down from the top of the reference image.`);
  const fields = { ...directorDirection,
    setting: [directorDirection.setting, horizon].filter(Boolean).join(" "),
    lighting: `${ENGLISH_LIGHTING_PROMPTS[lighting] ?? directorDirection.lighting} Contact shadows, reflections and highlights follow the same key-light direction. Preserve material detail in highlights and shadows.`,
    ...(directorDirection.detailTarget ? { detailTarget: `Frame the specified detail to show its texture and construction clearly: ${directorDirection.detailTarget}` } : {}),
  };
  return [openingLine, "Product: Render the reference furniture realistically, preserving its silhouette, proportions, components, materials and colors.",
    ...Object.entries(FURNITURE_ENGLISH_DIRECTION_LABELS).flatMap(([field, label]) => fields[field] ? [`${label}: ${fields[field]}`] : []),
  ].join("\n");
}

export async function prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt, sceneTemplates } = {}) {
  checkedObject(input, INPUT_FIELDS, "家具宣传图设置");
  const templateDefinitions = sceneTemplates && new Map(sceneTemplates.map(({ id, label, group, prompt, version, promptSha256, recordId }) =>
    [id, Object.freeze({ id, label, group, prompt, template: Object.freeze({ id, label, version, promptSha256, recordId }) })]));
  if (templateDefinitions && !templateDefinitions.size) throw fail("飞书还没有上架的家具场景模板", 409);
  const sceneCatalog = templateDefinitions ?? SCENE_BY_ID;
  const defaultScene = sceneCatalog.has(FURNITURE_FALLBACK_SCENE) ? FURNITURE_FALLBACK_SCENE : sceneCatalog.keys().next().value;
  const sceneOptions = [...sceneCatalog.keys()];
  const { imageCount, resolution, totalImages, modelKeys, scenes } = readFurnitureShowcaseBatch(input,
    templateDefinitions ? { isAvailableScene: id => templateDefinitions.has(id) } : undefined);
  const sourceKind = choice(input.sourceKind ?? "image", ["image", "model"], "素材来源");
  const ratio = choice(input.ratio ?? "1:1", FURNITURE_RATIOS, "画幅");
  const settings = (modelKeys ?? [input.modelKey]).map(key => chooseModel(key, ratio, resolution, catalog));
  const view = choice(input.view ?? (sourceKind === "image" ? "source" : "front_left_45"), VIEW_OPTIONS, "拍摄角度");
  const customView = view === FURNITURE_CUSTOM_VIEW;
  const defaultHeight = sourceKind === "model" && !customView ? "eye_level" : null;
  const viewHeight = input.viewHeight === undefined ? defaultHeight : input.viewHeight;
  const front = input.front ?? 0;
  if (sourceKind === "image" && (view !== "source" || viewHeight !== null || front !== 0)) {
    throw fail("上传照片使用原图视角，请重新选择家具素材");
  }
  if (sourceKind === "model") {
    if (input.cameraPose !== undefined) throw fail("GLB 请使用预设机位或自由取景参数");
    if (view === "source") throw fail("请先确认三维模型的实际取景角度");
    if (customView && viewHeight !== null) throw fail("自定义视角以拖动确定的俯仰角为准");
    if (!customView) choice(viewHeight, FURNITURE_VIEW_HEIGHTS.map(height => height.id), "机位高度");
    choice(front, [0, 90, 180, 270], "模型正面");
  }
  if (!customView && input.freeView !== undefined) throw fail("自定义视角仅适用于三维家具的自由取景");
  const freeView = customView ? readFreeView(input.freeView) : null;
  const composition = choice(input.composition ?? "product", FURNITURE_COMPOSITIONS.map(item => item.id), "构图");
  const detailTarget = text(input.detailTarget, 160, "近景细节");
  if (composition === "detail" && !detailTarget) throw fail("请选择源素材中清楚可见的近景细节");
  if (composition !== "detail" && detailTarget) throw fail("近景细节仅在细节近景构图下可填写");
  const lighting = choice(input.lighting ?? "scene_default", FURNITURE_LIGHTING.map(item => item.id), "光影");
  const scene = scenes?.[0] ?? choice(normalizeSceneId(input.scene ?? defaultScene), ["auto", ...sceneOptions], "场景");
  const requirements = text(input.requirements, 1000, "补充要求");
  const perspective = readPerspective(input.perspective, sourceKind);
  const source = await readSource(input.sourceImage, { sourceKind, ratio });
  const fittedSource = settings.some(({ method }) => method === "generateImage") ? await fitFurnitureSource(source, sourceKind) : source;
  const modelPlans = Object.freeze(settings.map(model => Object.freeze({ ...model,
    source: model.method === "generateImage" ? fittedSource : source,
  })));
  const automatic = scene === "auto" ? automaticScene(`${source.fileName} ${requirements}`) : null;
  const autoResolved = sceneCatalog.has(automatic) ? automatic : defaultScene;
  const resolvedScene = input.resolvedScene == null ? (automatic ? autoResolved : scene)
    : choice(normalizeSceneId(input.resolvedScene), sceneOptions, "实际场景");
  if (scene !== "auto" && scene !== resolvedScene) throw fail("实际场景必须与选中的模板一致");
  const resolvedScenes = scenes ?? [resolvedScene];
  if (lighting === "studio_soft" && resolvedScenes.some(id => sceneCatalog.get(id).group === "outdoor")) {
    throw fail("室外布景请选择随场景、柔和日光或暖光");
  }
  const plan = { sourceKind, scene, resolvedScene, view, viewHeight, front, composition, detailTarget, ratio, resolution, lighting, imageCount,
    ...(modelKeys ? { modelKeys: Object.freeze(modelPlans.map(model => model.modelKey)) } : {}),
    ...(scenes ? { scenes: Object.freeze(scenes) } : {}),
    ...(templateDefinitions ? { sceneTemplates: Object.freeze(Object.fromEntries(resolvedScenes.map(id => [id, templateDefinitions.get(id).template]))) } : {}),
    ...(modelKeys || scenes ? { totalImages } : {}),
    requirements, ...(freeView ? { freeView } : {}) };
  const director = await prepareFurnitureDirector(input.directorModelKey, catalog, getDirectorPrompt,
    { useDefault: Boolean(templateDefinitions || requirements || detailTarget) });
  if (templateDefinitions && !director) throw fail("请配置家具宣传图的摄影导演后再使用场景模板", 409);
  const scenePlans = Object.freeze(resolvedScenes.map(id => {
    const definition = sceneCatalog.get(id);
    return Object.freeze({ scene: scenes ? id : scene, resolvedScene: id, definition,
      prompt: director ? null : createPrompt({ ...plan, scene: definition, geometry: perspective }) });
  }));
  return Object.freeze({ ...plan, modelPlans, scenePlans, director, perspective, prompt: scenePlans[0].prompt });
}

async function generateFurnitureImage({ method, ratio, resolution, minOutputLongEdge, request }, { client, onSubmitted }) {
  const startedAt = Date.now();
  const { size } = request;
  const generated = await client[method](request, { onSubmitted });
  if (generated.images?.length !== 1) throw fail("模型未返回唯一成片", 502);
  const outputBytes = await loadImageBytes(generated.images[0].url);
  const [requestedWidth, requestedHeight] = imageDimensions(size);
  let metadata, delivery;
  try {
    const image = sharp(outputBytes, { failOn: "error", limitInputPixels: Math.max(IMAGE_POLICY.maxPixels, requestedWidth * requestedHeight) });
    metadata = await image.metadata();
    if (!Object.hasOwn(IMAGE_MIME, metadata.format) || (metadata.pages || 1) !== 1) throw new Error("format");
    if (metadata.format === "png") {
      await image.stats();
      delivery = outputBytes;
    } else delivery = await image.png().toBuffer();
  } catch {
    throw fail("模型未返回有效的单帧图片", 502);
  }
  const sizeMatched = `${metadata.width}x${metadata.height}` === size;
  if (!withinAspect(metadata.width, metadata.height, ratio) || (method === "editImageAsync" && !sizeMatched)) {
    throw fail(`模型实际输出 ${metadata.width}×${metadata.height}，与请求画幅 ${ratio} 或尺寸不一致`, 502);
  }
  if (Math.max(metadata.width, metadata.height) < minOutputLongEdge) {
    throw fail(`模型实际输出 ${metadata.width}×${metadata.height}，低于 ${resolution} 商品图规格`, 502);
  }
  return { url: dataUrl(delivery), durationMs: Date.now() - startedAt,
    upstream: { requestId: generated.requestId ?? null, usageCost: generated.usageCost ?? null,
      transport: generated.transport, metadata: {
        actualOutputWidth: metadata.width, actualOutputHeight: metadata.height, requestedSize: size, sizeMatched,
        nativeFormat: metadata.format, nativeSha256: sha256(outputBytes), outputSha256: sha256(delivery),
      } },
  };
}

async function generateFurnitureImages(modelPlans, scenePlans, { ratio, resolution, imageCount, modelKeys, scenes }, { client, onProgress }) {
  const items = scenePlans.flatMap(scenePlan => modelPlans.flatMap(({ model, modelKey, method, size, quality, source, minOutputLongEdge }) => {
    const images = [{ image_url: source.submittedUrl }];
    const request = { model: model.id, images, prompt: scenePlan.receipt?.prompt, size,
      ...(quality ? { quality } : {}), n: 1, output_format: "png", response_format: "b64_json" };
    return Array.from({ length: imageCount }, () => ({ key: modelKey, label: model.label, method, minOutputLongEdge, request, scenePlan }));
  }));
  const total = items.length;
  const comparison = Boolean(modelKeys || scenes);
  const modelsLabel = modelPlans.length > 1 ? `${modelPlans.length} 个模型` : items[0].label;
  let completed = 0;
  const progressMessage = () => `${modelsLabel} 正在生成家具宣传图${total > 1 ? ` · 已完成 ${completed} / ${total} 张` : ""}`;
  function report(details) {
    onProgress({ phase: "executing", completed, total, message: progressMessage(), ...details });
  }
  function imageIdentity({ key, label, request, scenePlan }, index) {
    return { index: index + 1,
      ...(comparison ? { modelKey: key, modelLabel: label, model: request.model, quality: request.quality ?? null,
        requestedSize: request.size } : {}),
      ...(scenes ? { scene: scenePlan.scene, resolvedScene: scenePlan.resolvedScene } : {}) };
  }
  function execute({ method, minOutputLongEdge, request, scenePlan }, index) {
    if (scenePlan.error) throw fail(scenePlan.error, 502);
    return generateFurnitureImage({ method, ratio, resolution, minOutputLongEdge, request }, { client,
      onSubmitted({ id, status }) {
        report({ index: index + 1, upstreamResponseId: id, upstreamStatus: status,
          ...(total === 1 ? { message: "已提交，正在后台生成" } : {}) });
      },
    });
  }
  report();
  if (total === 1) {
    const output = await execute(items[0], 0);
    const image = comparison ? { ...imageIdentity(items[0], 0), ...output } : { url: output.url };
    return { images: [image], upstream: output.upstream };
  }
  const results = await runGenerationJobBatch({ items, execute,
    onProgress(progress) { completed = progress.completed; report(); } });
  const images = [], failures = [];
  for (const result of results) {
    const identity = imageIdentity(items[result.index], result.index);
    if (result.status === "fulfilled") images.push({ ...identity, ...result.value });
    else failures.push({ ...identity, error: result.reason.message.slice(0, 1000) });
  }
  if (!images.length) {
    const reasons = failures.map(({ index, scene, modelLabel, error }) => {
      const label = [scene && items[index - 1].scenePlan.definition.label, modelLabel].filter(Boolean).join(" / ");
      return label ? `${label}：${error}` : error;
    });
    throw fail([...new Set(reasons)].join("；"), 502);
  }
  return { images, ...(failures.length ? { failures } : {}) };
}

export function assertFurnitureShowcaseImageClient({ modelPlans }, client) {
  if (modelPlans.some(({ method }) => typeof client?.[method] !== "function")) {
    throw fail("当前连接不支持所选模型的图片编辑", 409);
  }
}

function comparisonImage(source) {
  return { dataUrl: source.submittedUrl, name: source.fileName, type: source.submittedMimeType, size: source.submittedSizeBytes };
}

async function executeScenePlans(scenePlans, plan, { director, source, geometry, client, onProgress }) {
  async function execute(scenePlan) {
    const scene = scenePlan.definition;
    const englishOutput = director?.asset.englishOutput;
    const lightingPrompts = englishOutput ? ENGLISH_LIGHTING_PROMPTS : LIGHTING_PROMPTS;
    const directorReceipt = director ? await executeFurnitureDirector({ director, client, source, scene,
      plan: { ...plan, scene: scenePlan.scene, resolvedScene: scenePlan.resolvedScene },
      geometry, lightingOverride: lightingPrompts[plan.lighting] }) : null;
    const renderPrompt = englishOutput ? createEnglishPrompt : createPrompt;
    const prompt = director?.asset.directOutput
      ? [plan.requirements, directorReceipt.prompt].filter(Boolean).join("\n\n")
      : directorReceipt ? renderPrompt({ ...plan, scene, geometry,
        directorDirection: directorReceipt.direction, openingLine: director.asset.openingLine }) : scenePlan.prompt;
    return { ...scenePlan, receipt: { prompt, submittedPromptSha256: sha256(prompt), director: directorReceipt } };
  }
  if (!director) return Promise.all(scenePlans.map(execute));
  const message = `${director.model.label} 正在制定摄影方案`;
  onProgress({ phase: "directing", message });
  if (scenePlans.length === 1) return [await execute(scenePlans[0])];
  const outcomes = await runGenerationJobBatch({ items: scenePlans, execute,
    onProgress({ completed, total }) { onProgress({ phase: "directing", message: `${message} · ${completed} / ${total} 个场景` }); } });
  return outcomes.map(result => result.status === "fulfilled" ? result.value
    : { ...scenePlans[result.index], error: result.reason.message });
}

export async function executeFurnitureShowcase(prepared, { client, onProgress = () => {} }) {
  const { modelPlans, scenePlans, director, perspective, prompt: _directPrompt, ...plan } = prepared;
  const { model, modelKey, size, quality, source } = modelPlans[0];
  assertFurnitureShowcaseImageClient(prepared, client);
  const startedAt = Date.now();
  const photographyPlans = await executeScenePlans(scenePlans, plan, { director, source, geometry: perspective, client, onProgress });
  const { upstream, ...output } = await generateFurnitureImages(modelPlans, photographyPlans, plan, { client, onProgress });
  const sceneReceipts = Object.fromEntries(photographyPlans.filter(({ receipt }) => receipt).map(({ resolvedScene, receipt }) => [resolvedScene, receipt]));
  const { prompt, submittedPromptSha256, director: directorReceipt } = sceneReceipts[output.images[0].resolvedScene ?? plan.resolvedScene];
  const { originalUrl: _originalUrl, submittedUrl: _submittedUrl, ...sourceReceipt } = source;
  const alternateSources = modelPlans.filter(plan => plan.source.submittedSha256 !== source.submittedSha256);
  return { durationMs: Date.now() - startedAt, ...output,
    ...(plan.scenes ? { sceneReceipts } : {}),
    comparisonImage: comparisonImage(source),
    ...(alternateSources.length ? { comparisonImages: Object.fromEntries(alternateSources.map(plan => [plan.modelKey, comparisonImage(plan.source)])) } : {}),
    ...(perspective ? { perspective } : {}),
    request: { ...plan, model: model.id, modelKey, provider: "oneapi",
      ...(directorReceipt ? { directorModelKey: directorReceipt.model.key, directorModelLabel: directorReceipt.model.label } : {}),
      quality, size, outputFormat: "png", reviewStatus: "needs_review", syncMode: "local-only",
      perspective },
    upstream: { ...upstream, metadata: { ...sourceReceipt, prompt, submittedPromptSha256,
        ...(directorReceipt ? { director: directorReceipt } : {}),
        requestedSize: size,
        ...upstream?.metadata } },
    workflow: WORKFLOW };
}
