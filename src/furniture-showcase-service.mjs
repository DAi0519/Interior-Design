/**
 * [INPUT]: 依赖商品原图或 GLB 取景与透视导向、摄影导演、场景目录、任务批处理和 OneAPI
 * [OUTPUT]: 提供场景和 2K 画幅能力目录、多模型准入、冻结送图、保护商品结构和视角的中文摄影提示词及逐图回执
 * [POS]: src 的家具宣传图生成服务，以图 1 保真，控制前景遮挡，GLB 透视导向写入构图
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { decodeImageDataUrl, fitImageDataUrlForRequest, loadImageBytes, DEFAULT_MAX_IMAGE_BASE64_BYTES } from "./image-artifact.mjs";
import { executeFurnitureDirector, prepareFurnitureDirector, readFurnitureDirectorConfig } from "./furniture-showcase-director.mjs";
import { runGenerationJobBatch } from "./generation-jobs.mjs";
import { MODEL_CONFIGS } from "./model-config.mjs";
import { normalizeReferenceImage, REFERENCE_IMAGE_POLICY } from "./reference-image.mjs";
import { FURNITURE_ACTIVE_SCENES, FURNITURE_SCENES, FURNITURE_FALLBACK_SCENE, FURNITURE_VIEW_ANGLES, FURNITURE_VIEW_HEIGHTS,
  FURNITURE_CUSTOM_VIEW, FURNITURE_ORBIT_PITCH, FURNITURE_COMPOSITIONS, FURNITURE_RATIOS,
  FURNITURE_LIGHTING } from "../public/furniture-showcase-config.js";

export const FURNITURE_SHOWCASE_FEATURE = "furnitureShowcase";
const WORKFLOW = Object.freeze({ key: "furniture-showcase", label: "家具宣传图", version: "2026-12-01.furniture-showcase.22" });
const IMAGE_POLICY = Object.freeze({ accept: REFERENCE_IMAGE_POLICY.accept,
  maxBytesPerImage: REFERENCE_IMAGE_POLICY.maxBytesPerImage, maxDimension: 4096, maxPixels: 16_777_216 });
const IMAGE_MIME = Object.freeze({ png: "image/png", jpeg: "image/jpeg", webp: "image/webp" });
const MODEL_KEYS = Object.freeze(["banana21", "bananaPro", "banana2", "gptImage26Sunburst", "gptImage26Flare",
  "gptImage25Sunburst", "gptImage25Flare", "gptImage2", "seedream55", "seedream5Pro", "seedream5"]);
const DEFAULT_MODEL_KEY = "seedream5Pro";
const DEFAULT_MODEL_ORDER = [DEFAULT_MODEL_KEY, ...MODEL_KEYS.filter(key => key !== DEFAULT_MODEL_KEY)];
const RESOLUTION = "2K";
const IMAGE_COUNTS = Object.freeze([1, 2, 3, 4]);
const MAX_IMAGES_PER_TASK = 12;
const MIN_OUTPUT_LONG_EDGE = 2048;
const IMAGE_FIELDS = ["dataUrl", "name", "type", "size"];
// cameraPose 仅供旧版照片请求通过校验，视角由输入照片决定。
const INPUT_FIELDS = ["sourceImage", "sourceKind", "scene", "resolvedScene", "view", "viewHeight", "front", "freeView", "cameraPose",
  "composition", "detailTarget", "ratio", "lighting", "requirements", "modelKey", "modelKeys", "perspective", "directorModelKey", "imageCount"];
const SCENE_DIRECTIONS = Object.freeze({
  minimal_studio: ["安排低饱和的无缝背景与连续承托面，用背景明度分离商品轮廓，在画面一侧留有意图的空白。",
    "以一处侧向柔光塑造材质和体积，少量反射补光保留暗部纹理，接触影贴地。"],
  indoor_life: ["按家具用途选择一个可辨认的室内空间，以地板、墙面或窗洞的线条引向商品；陪衬只保留能交代使用或尺度的物件。",
    "用一处窗光或室内主光照亮家具，近处、商品和远处形成递进的明暗层次。"],
  natural_outdoors: ["用连续地面从近处引到商品，远处选植被、水岸或山林中的一层交代户外环境。地平线和明显的树干避开家具关键轮廓。",
    "从清楚的方向投下自然日光，以天空反射保留暗部材质；近处接触影较实，远景细节自然减弱。"],
  sunlit_living_room: ["家具放在靠窗的起居区，配少量家居陈设。", "温暖日光落在家具和邻近地面。"],
  modern_apartment: ["家具置于城市住宅一角，用简洁墙地材质和少量现代家居交代用途。"],
  wood_dining_room: ["家具周围布置适量木质餐室陈设，保留真实的用餐动线。"],
  quiet_bedroom: ["家具置于安静的卧室一角，用克制的织物和床边陈设交代用途。"],
  study_corner: ["布置有有限书籍和日常文具的阅读或工作区，家具轮廓保持清楚。"],
  rooftop_terrace: ["家具落在露天平台上，以低矮栏沿和远处城市轮廓交代高度。"],
  garden_courtyard: ["家具摆在植物围合的室外休憩区，以连贯地面和近远植被交代庭院深度。"],
  poolside: ["家具落在泳池旁与水边相接的干燥休憩地面，留出可通行的池边距离。"],
  coastal_terrace: ["家具落在临海露台上，远处可见开阔水面，近处地面连续。"],
  woodland_camp: ["家具放在林木之间平整的户外休息点，背景留出树干与地面层次。"],
  covered_walkway: ["家具位于建筑外侧的有顶通道，下方连续铺装，边缘由柱墙和开敞室外界定。"],
});
const SCENE_BY_ID = new Map(FURNITURE_SCENES.map(scene => {
  const [setting, lighting] = SCENE_DIRECTIONS[scene.id];
  return [scene.id, { ...scene, setting, lighting, direction: [setting, lighting].filter(Boolean).join(" ") }];
}));
const VIEW_OPTIONS = [...FURNITURE_VIEW_ANGLES.map(angle => angle.id), FURNITURE_CUSTOM_VIEW];
const MAX_RATIO_DRIFT = 0.02;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const sha256 = value => createHash("sha256").update(value).digest("hex");
const hasModel = (catalog, id) => Array.isArray(catalog) && catalog.some(entry => (entry?.id || entry?.name) === id);
const dataUrl = (bytes, mimeType = "image/png") => `data:${mimeType};base64,${bytes.toString("base64")}`;
const modelMethod = key => key.startsWith("gptImage") ? "editImageAsync" : "generateImage";
const supportedRatios = model => FURNITURE_RATIOS.filter(ratio => model.sizes[ratio]?.[RESOLUTION]);

function defaultGenerationModelKey(ratio, catalog) {
  return DEFAULT_MODEL_ORDER.find(key => {
    const model = MODEL_CONFIGS[key];
    return model.sizes[ratio]?.[RESOLUTION] && hasModel(catalog, model.id);
  }) ?? null;
}

export async function readFurnitureShowcaseConfig({ getOneApiModels, getDirectorPrompt }) {
  let catalog = [], catalogError = false;
  try { catalog = await getOneApiModels(); }
  catch { catalogError = true; }
  const models = MODEL_KEYS.map(key => {
    const model = MODEL_CONFIGS[key];
    return { key, id: model.id, label: model.label, available: hasModel(catalog, model.id), ratios: supportedRatios(model) };
  });
  const defaultModelByRatio = Object.fromEntries(FURNITURE_RATIOS.map(ratio => [
    ratio, defaultGenerationModelKey(ratio, catalog),
  ]));
  const available = models.some(model => model.available);
  const directorConfig = await readFurnitureDirectorConfig(catalog, getDirectorPrompt);
  return { available, models, defaultModelByRatio, defaultModelKey: defaultModelByRatio["1:1"],
    reason: available ? null : catalogError ? "无法读取 OneAPI 模型权限，请检查连接" : "请连接有图像模型权限的 OneAPI Key",
    resolution: RESOLUTION, ratios: FURNITURE_RATIOS, imagePolicy: IMAGE_POLICY, perspectiveGuide: true, supportsFreeView: true,
    supportsImageCameraPose: false, supportsModelComparison: true, imageCounts: IMAGE_COUNTS, maxImagesPerTask: MAX_IMAGES_PER_TASK, workflow: WORKFLOW,
    scenes: FURNITURE_ACTIVE_SCENES, defaultScene: FURNITURE_FALLBACK_SCENE,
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
  if (!IMAGE_COUNTS.includes(value)) throw fail("每个模型请选择 1 至 4 张家具宣传图");
  return value;
}

export function readFurnitureShowcaseBatch(input) {
  const imageCount = readFurnitureShowcaseImageCount(input.imageCount);
  const comparison = Object.hasOwn(input, "modelKeys");
  if (!comparison) return { imageCount, totalImages: imageCount, modelKeys: [input.modelKey], comparison };
  if (Object.hasOwn(input, "modelKey")) throw fail("不能同时提交单个模型和多个模型");
  const modelKeys = input.modelKeys;
  if (!Array.isArray(modelKeys) || !modelKeys.length || modelKeys.some(key => !MODEL_KEYS.includes(key))) {
    throw fail("请至少选择一个有效的图像模型");
  }
  if (new Set(modelKeys).size !== modelKeys.length) throw fail("请选择不同的图像模型");
  const totalImages = imageCount * modelKeys.length;
  if (totalImages > MAX_IMAGES_PER_TASK) throw fail(`每次最多生成 ${MAX_IMAGES_PER_TASK} 张家具宣传图`);
  return { imageCount, totalImages, modelKeys, comparison };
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

function chooseModel(modelKey, ratio, catalog) {
  if (modelKey != null) choice(modelKey, MODEL_KEYS, "图像模型");
  const selected = modelKey ?? defaultGenerationModelKey(ratio, catalog);
  if (!selected) throw fail(`当前 OneAPI Key 没有支持 ${ratio} 画幅的图像模型权限`, 409);
  const model = MODEL_CONFIGS[selected];
  if (!hasModel(catalog, model.id)) throw fail(`当前 OneAPI Key 没有 ${model.label} 权限`, 409);
  const size = model.sizes[ratio]?.[RESOLUTION];
  if (!size) throw fail(`${model.label} 不支持 ${ratio} 画幅，请选择支持该画幅的模型`);
  return { modelKey: selected, model, method: modelMethod(selected), size, quality: model.defaultQuality ?? null };
}

function withinAspect(width, height, ratio) {
  const [x, y] = ratio.split(":").map(Number);
  return Math.abs((width * y) / (height * x) - 1) <= MAX_RATIO_DRIFT;
}

async function readSource(raw, { sourceKind, ratio }) {
  checkedObject(raw, IMAGE_FIELDS, "家具图片");
  const source = normalizeReferenceImage(raw, IMAGE_POLICY);
  const originalBytes = decodeImageDataUrl(source.imageUrl);
  try {
    const pipeline = sharp(originalBytes, { failOn: "error", limitInputPixels: IMAGE_POLICY.maxPixels });
    const metadata = await pipeline.metadata();
    if (IMAGE_MIME[metadata.format] !== source.mimeType || (metadata.pages || 1) !== 1
      || Math.max(metadata.width, metadata.height) > IMAGE_POLICY.maxDimension) throw new Error("format or dimensions");
    await pipeline.stats();
  } catch {
    throw fail("家具图片无法解码，或超过单帧 4096px、16MP 限制");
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

async function readPerspective(raw, options) {
  if (raw == null) return null;
  if (options.sourceKind !== "model") throw fail("透视导向图必须来自 GLB 的实际取景机位");
  checkedObject(raw, ["guideDataUrl", "horizonY", "cameraHeightRatio", "dimensionsMeters", "gridStepMeters"], "透视导向");
  const { horizonY, cameraHeightRatio, dimensionsMeters, gridStepMeters } = raw;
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
  if (gridStepMeters != null && (!dimensionsMeters || !within(gridStepMeters, 0.01, 10))) throw fail("地面网格间距无效");
  if (typeof raw.guideDataUrl !== "string" || raw.guideDataUrl.length > 1_500_000) throw fail("透视导向图无效或过大");
  const guide = await readSource({ dataUrl: raw.guideDataUrl, name: "perspective-guide.png", type: "image/png" }, options);
  const geometry = Object.freeze({ horizonY, cameraHeightRatio, dimensionsMeters: dimensionsMeters ?? null, gridStepMeters: gridStepMeters ?? null });
  return Object.freeze({ geometry, guide });
}

function automaticScene(hint) {
  if (/户外(家具|桌|椅|沙发|长椅)|outdoor[\s_-]*(furniture|chair|table|sofa)|patio[\s_-]*(chair|table)/i.test(hint)) return "garden_courtyard";
  if (/床头柜|卧室|床垫|nightstand|\bbed(room)?\b/i.test(hint)) return "quiet_bedroom";
  if (/餐桌|餐椅|餐边柜|dining/i.test(hint)) return "wood_dining_room";
  if (/书桌|书架|书柜|办公椅|书房|\bdesk\b|book(case|shelf)/i.test(hint)) return "study_corner";
  if (/沙发|茶几|客厅|sofa|couch|coffee[\s_-]*table/i.test(hint)) return "sunlit_living_room";
  return FURNITURE_FALLBACK_SCENE;
}

const COMPOSITION_PROMPTS = Object.freeze({
  product: "商品保持图 1 中的位置和画面占比，完整轮廓入画。用周围的留白和布景平衡画面。",
  environment: "保留完整家具为主，给环境留出足够空间交代用途和尺度。取景如需放宽，整个画面沿同一投影统一变化。",
  detail: "从参考视角裁取清楚可见的真实细节，围绕该部位安排焦点和画面边缘，保留原有纹理与结构。",
});
const PHOTO_PRODUCT_COMPOSITION = "完整保留家具轮廓与落地点，给商品与画框留出呼吸空间。允许整幅裁切或延展来调整留白，尺度变化作用于整个画面并保持商品比例。按家具的形态和视觉重量安排主体位置与留白。";
const PRODUCT_FIDELITY = [
  "为图 1 中的单件家具拍摄一张真实的商品照片。以图 1 为准，保持家具外轮廓和宽高比例，保留可见部件的数量、形状、相对尺寸、间距、连接位置和镂空，以及颜色、材质、饰面、纹理、接缝和原有标记。",
  "沿用图 1 的观察方向、俯仰和透视，维持家具朝向、可见面与部件的遮挡关系。家具仅随整幅画面等比缩放，禁止拉伸、扭曲、翻转或复制。",
].join(" ");
const COMPOSITION_FINISH = [
  "让地平线、建筑边线和高反差物体避开家具的关键轮廓。家具结构与材质清楚，背景细节随距离自然减弱，保留可辨认的空间层次。",
  "家具前方默认留空。确需前景时，仅将自然的场景元素放在画面边缘，与画面内可见的家具轮廓、部件和落地点分离。",
].join(" ");
const LIGHTING_PROMPTS = Object.freeze({
  soft_daylight: "用柔和的漫射日光照出家具材质，保留轻而贴地的接触影。",
  warm_light: "用柔和暖光塑造家具体积，保留家具本身的颜色与材质。",
  studio_soft: "用柔和棚灯表现表面纹理，收住高光。",
});

function perspectiveNotes(geometry) {
  if (!geometry) return null;
  return "图 2 是同机位透视导向。用地平线、地面网格和家具落地点对齐承托面与尺度，成片去掉导向标记。";
}

function createPrompt({ scene, sourceKind, composition, detailTarget, lighting, requirements, geometry, directorDirection }) {
  const framing = sourceKind === "image" && composition === "product" ? PHOTO_PRODUCT_COMPOSITION : COMPOSITION_PROMPTS[composition];
  const layout = [framing, COMPOSITION_FINISH, perspectiveNotes(geometry)].filter(Boolean).join(" ");
  const setting = directorDirection?.setting ?? scene.setting;
  const light = [LIGHTING_PROMPTS[lighting] ?? directorDirection?.lighting ?? scene.lighting,
    "用一个明确的主光方向统一接触影、反光和高光，让受光面与暗部都能看清材质。"].filter(Boolean).join(" ");
  const details = [detailTarget && `清楚呈现参考视角可见的细节 ${JSON.stringify(detailTarget)}。`,
    requirements && `在保留商品结构、材质和参考图视角，且家具保持清晰可见的前提下，满足用户要求 ${JSON.stringify(requirements)}。`]
    .filter(Boolean).join(" ");
  return [
    `商品：${PRODUCT_FIDELITY}`,
    `构图：${layout}`,
    `布景：${setting} 家具按真实尺度落在承托面上，轮廓和使用部位清楚。画面不添加文字、图形或品牌标记。`,
    `光线：${light}`,
    directorDirection?.style && `摄影风格：${directorDirection.style}`,
    directorDirection?.equipment && `摄影器材：${directorDirection.equipment}`,
    details && `补充要求：${details}`,
  ].filter(Boolean).join("\n");
}

export async function prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt } = {}) {
  checkedObject(input, INPUT_FIELDS, "家具宣传图设置");
  const { imageCount, totalImages, modelKeys, comparison } = readFurnitureShowcaseBatch(input);
  const sourceKind = choice(input.sourceKind ?? "image", ["image", "model"], "素材来源");
  const ratio = choice(input.ratio ?? "1:1", FURNITURE_RATIOS, "画幅");
  const settings = modelKeys.map(key => chooseModel(key, ratio, catalog));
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
  const scene = choice(input.scene ?? FURNITURE_FALLBACK_SCENE, ["auto", ...SCENE_BY_ID.keys()], "场景");
  const requirements = text(input.requirements, 1000, "补充要求");
  const sourceOptions = { sourceKind, ratio };
  const [source, perspective] = await Promise.all([
    readSource(input.sourceImage, sourceOptions),
    readPerspective(input.perspective, sourceOptions),
  ]);
  const [fittedSource, fittedGuide] = settings.some(({ method }) => method === "generateImage") ? await Promise.all([
    fitFurnitureSource(source, sourceKind),
    perspective && fitFurnitureSource(perspective.guide, sourceKind),
  ]) : [source, perspective?.guide];
  const modelPlans = Object.freeze(settings.map(model => Object.freeze({ ...model,
    source: model.method === "generateImage" ? fittedSource : source,
    perspective: perspective && (model.method === "generateImage" ? Object.freeze({ ...perspective, guide: fittedGuide }) : perspective),
  })));
  const resolvedScene = input.resolvedScene == null ? (scene === "auto" ? automaticScene(`${source.fileName} ${requirements}`) : scene)
    : choice(input.resolvedScene, [...SCENE_BY_ID.keys()], "实际场景");
  if (scene !== "auto" && scene !== resolvedScene) throw fail("实际场景必须与选中的模板一致");
  if (lighting === "studio_soft" && SCENE_BY_ID.get(resolvedScene).group === "outdoor") {
    throw fail("室外布景请选择随场景、柔和日光或暖光");
  }
  const plan = { sourceKind, scene, resolvedScene, view, viewHeight, front, composition, detailTarget, ratio, lighting, imageCount,
    ...(comparison ? { modelKeys: Object.freeze(modelPlans.map(model => model.modelKey)), totalImages } : {}),
    requirements, ...(freeView ? { freeView } : {}) };
  const director = await prepareFurnitureDirector(input.directorModelKey, catalog, getDirectorPrompt);
  return Object.freeze({ ...plan, modelPlans, director,
    prompt: createPrompt({ ...plan, scene: SCENE_BY_ID.get(resolvedScene), geometry: perspective?.geometry }) });
}

async function generateFurnitureImage({ method, ratio, request }, { client, onSubmitted }) {
  const startedAt = Date.now();
  const { size } = request;
  const generated = await client[method](request, { onSubmitted });
  if (generated.images?.length !== 1) throw fail("模型未返回唯一成片", 502);
  const outputBytes = await loadImageBytes(generated.images[0].url);
  let metadata, delivery;
  try {
    const image = sharp(outputBytes, { failOn: "error", limitInputPixels: IMAGE_POLICY.maxPixels });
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
  // 兼容 GPT 超宽画幅在共享 2K 矩阵中的原生 2016px 长边。
  const requestedLongEdge = Math.max(...size.split("x").map(Number));
  if (Math.max(metadata.width, metadata.height) < Math.min(MIN_OUTPUT_LONG_EDGE, requestedLongEdge)) {
    throw fail(`模型实际输出 ${metadata.width}×${metadata.height}，低于 2K 商品图规格`, 502);
  }
  return { url: dataUrl(delivery), durationMs: Date.now() - startedAt,
    upstream: { requestId: generated.requestId ?? null, usageCost: generated.usageCost ?? null,
      transport: generated.transport, metadata: {
        actualOutputWidth: metadata.width, actualOutputHeight: metadata.height, requestedSize: size, sizeMatched,
        nativeFormat: metadata.format, nativeSha256: sha256(outputBytes), outputSha256: sha256(delivery),
      } },
  };
}

async function generateFurnitureImages(modelPlans, { ratio, imageCount, modelKeys }, { client, onProgress, prompt }) {
  const items = modelPlans.flatMap(({ model, modelKey, method, size, quality, source, perspective }) => {
    const images = [{ image_url: source.submittedUrl }];
    if (perspective) images.push({ image_url: perspective.guide.submittedUrl });
    const request = { model: model.id, images, prompt, size,
      ...(quality ? { quality } : {}), n: 1, output_format: "png", response_format: "b64_json" };
    return Array.from({ length: imageCount }, () => ({ key: modelKey, label: model.label, method, request }));
  });
  const total = items.length;
  const modelsLabel = modelPlans.length > 1 ? `${modelPlans.length} 个模型` : items[0].label;
  let completed = 0;
  const progressMessage = () => `${modelsLabel} 正在生成家具宣传图${total > 1 ? ` · 已完成 ${completed} / ${total} 张` : ""}`;
  function report(details) {
    onProgress({ phase: "executing", completed, total, message: progressMessage(), ...details });
  }
  function imageIdentity({ key, label, request }, index) {
    return { index: index + 1, ...(modelKeys ? { modelKey: key, modelLabel: label, model: request.model,
      quality: request.quality ?? null, requestedSize: request.size } : {}) };
  }
  function execute({ method, request }, index) {
    return generateFurnitureImage({ method, ratio, request }, { client,
      onSubmitted({ id, status }) {
        report({ index: index + 1, upstreamResponseId: id, upstreamStatus: status,
          ...(total === 1 ? { message: "已提交，正在后台生成" } : {}) });
      },
    });
  }
  report();
  if (total === 1) {
    const output = await execute(items[0], 0);
    const image = modelKeys ? { ...imageIdentity(items[0], 0), ...output } : { url: output.url };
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
    const reasons = failures.map(({ modelLabel, error }) => modelLabel ? `${modelLabel}：${error}` : error);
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

export async function executeFurnitureShowcase(prepared, { client, onProgress = () => {} }) {
  const { modelPlans, director, prompt: directPrompt, ...plan } = prepared;
  const { model, modelKey, size, quality, source, perspective } = modelPlans[0];
  assertFurnitureShowcaseImageClient(prepared, client);
  const startedAt = Date.now();
  let prompt = directPrompt;
  let directorReceipt = null;
  if (director) {
    const scene = SCENE_BY_ID.get(plan.resolvedScene);
    onProgress({ phase: "directing", message: `${director.model.label} 正在制定摄影方案` });
    directorReceipt = await executeFurnitureDirector({ director, client, source, scene, plan,
      geometry: perspective?.geometry, lightingOverride: LIGHTING_PROMPTS[plan.lighting] });
    prompt = createPrompt({ ...plan, scene, geometry: perspective?.geometry, directorDirection: directorReceipt.direction });
  }
  const { upstream, ...output } = await generateFurnitureImages(modelPlans, plan, { client, onProgress, prompt });
  const { originalUrl: _originalUrl, submittedUrl: _submittedUrl, ...sourceReceipt } = source;
  const alternateSources = modelPlans.filter(plan => plan.source.submittedSha256 !== source.submittedSha256);
  return { durationMs: Date.now() - startedAt, ...output,
    comparisonImage: comparisonImage(source),
    ...(alternateSources.length ? { comparisonImages: Object.fromEntries(alternateSources.map(plan => [plan.modelKey, comparisonImage(plan.source)])) } : {}),
    ...(perspective ? { perspective: { ...perspective.geometry, guideDataUrl: perspective.guide.submittedUrl } } : {}),
    request: { ...plan, model: model.id, modelKey, provider: "oneapi", resolution: RESOLUTION,
      ...(directorReceipt ? { directorModelKey: directorReceipt.model.key, directorModelLabel: directorReceipt.model.label } : {}),
      quality, size, outputFormat: "png", reviewStatus: "needs_review", syncMode: "local-only",
      perspective: perspective?.geometry ?? null },
    upstream: { ...upstream, metadata: { ...sourceReceipt, prompt, submittedPromptSha256: sha256(prompt),
        ...(directorReceipt ? { director: directorReceipt } : {}),
        perspectiveGuideSha256: perspective?.guide.submittedSha256 ?? null,
        requestedSize: size,
        ...upstream?.metadata } },
    workflow: WORKFLOW };
}
