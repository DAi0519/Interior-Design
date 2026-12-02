/**
 * [INPUT]: 依赖商品原图或单张 GLB 取景与几何数据、摄影导演、场景目录、任务批处理和 OneAPI
 * [OUTPUT]: 提供室内与户外布景、单图和透视文字送模、2K 能力、组合准入及逐图回执
 * [POS]: src 的家具宣传图生成服务，同一商品与机位用于所有场景，各场景共用自身摄影方案，以图 1 保真
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { decodeImageDataUrl, fitImageDataUrlForRequest, loadImageBytes, DEFAULT_MAX_IMAGE_BASE64_BYTES } from "./image-artifact.mjs";
import { executeFurnitureDirector, prepareFurnitureDirector, readFurnitureDirectorConfig } from "./furniture-showcase-director.mjs";
import { runGenerationJobBatch } from "./generation-jobs.mjs";
import { MODEL_CONFIGS } from "./model-config.mjs";
import { normalizeReferenceImage, REFERENCE_IMAGE_POLICY } from "./reference-image.mjs";
import { FURNITURE_ACTIVE_SCENES, FURNITURE_SCENES, FURNITURE_FALLBACK_SCENE, FURNITURE_LANDSCAPE_OUTDOOR_SCENE,
  FURNITURE_VIEW_ANGLES, FURNITURE_VIEW_HEIGHTS, FURNITURE_CUSTOM_VIEW, FURNITURE_ORBIT_PITCH, FURNITURE_COMPOSITIONS, FURNITURE_RATIOS,
  FURNITURE_LIGHTING } from "../public/furniture-showcase-config.js";

export const FURNITURE_SHOWCASE_FEATURE = "furnitureShowcase";
const WORKFLOW = Object.freeze({ key: "furniture-showcase", label: "家具宣传图", version: "2026-12-02.furniture-showcase.30" });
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
const INPUT_FIELDS = ["sourceImage", "sourceKind", "scene", "scenes", "resolvedScene", "view", "viewHeight", "front", "freeView", "cameraPose",
  "composition", "detailTarget", "ratio", "lighting", "requirements", "modelKey", "modelKeys", "perspective", "directorModelKey", "imageCount"];
const SCENE_BRIEFS = Object.freeze({
  indoor_life: "把家具身后的背景当作真实的居住空间设计。用一处安静的墙面、窗面或柜体建立主次，以相衬的材料、色彩和明暗表现背景纵深。家具轮廓周围留安静的背景面，地毯和柜体的边线各自遵循其水平或竖直方向。",
  [FURNITURE_LANDSCAPE_OUTDOOR_SCENE]: "布景集中在家具周围一两步范围。家具脚下和前方可连续覆盖短草、苔藓或低矮地被，让脚底与接触影清楚可见。远景如入画只作小面积、低对比背景。画面无人工铺装、建筑、平台及秀场设施。",
});
const SCENE_DIRECTIONS = Object.freeze({
  minimal_studio: ["安排低饱和的无缝背景与连续承托面，用背景明度分离商品轮廓，在画面一侧留有意图的空白。",
    "以一处侧向柔光塑造材质和体积，少量反射补光保留暗部纹理，接触影贴地。"],
  indoor_life: [`${SCENE_BRIEFS.indoor_life} 先选与家具用途相符的真实生活区域，再组织家具、背景面和更深处的过渡。用少量有使用关系的陈设交代生活痕迹与尺度。`,
    "从家具和背景共同可见的真实光源安排明暗。具体交代侧光怎样扫过墙面或织物、背景在哪一处退入柔暗，让受光背景有细微纹理和亮度变化。"],
  [FURNITURE_LANDSCAPE_OUTDOOR_SCENE]: [`${SCENE_BRIEFS[FURNITURE_LANDSCAPE_OUTDOOR_SCENE]} 以户外时装秀的构图选取一处自然地貌的局部。优先尝试疏密自然的草地、贴地苔藓或地被与露土相间的原生地面。用家具接地点定承托面，在同一俯仰下描写草根、岩脚、可见上表面和材质交界。较高草丛和岩石放在侧后方。`,
    "用自然侧光或漫射光照出落点周围的材质。可用光刚擦亮岩棱或风刚带动几片叶子交代一个瞬间，家具的接触影贴地。"],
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
    resolution: RESOLUTION, ratios: FURNITURE_RATIOS, imagePolicy: IMAGE_POLICY, supportsPerspectiveGeometry: true, supportsFreeView: true,
    supportsImageCameraPose: false, supportsModelComparison: true, supportsSceneComparison: true,
    imageCounts: IMAGE_COUNTS, maxImagesPerTask: MAX_IMAGES_PER_TASK, workflow: WORKFLOW,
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
  if (!IMAGE_COUNTS.includes(value)) throw fail("每组场景和模型请选择 1 至 4 张家具宣传图");
  return value;
}

function readSceneComparison(input) {
  if (!Object.hasOwn(input, "scenes")) return null;
  if (Object.hasOwn(input, "scene") || Object.hasOwn(input, "resolvedScene")) {
    throw fail("不能同时提交单个场景和多个场景");
  }
  const scenes = Array.isArray(input.scenes) ? input.scenes.map(normalizeSceneId) : [];
  if (!scenes.length || scenes.some(scene => !ACTIVE_SCENE_IDS.has(scene))) {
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

export function readFurnitureShowcaseBatch(input) {
  const imageCount = readFurnitureShowcaseImageCount(input.imageCount);
  const scenes = readSceneComparison(input);
  const modelKeys = readModelComparison(input);
  const totalImages = (scenes?.length ?? 1) * (modelKeys?.length ?? 1) * imageCount;
  if (totalImages > MAX_IMAGES_PER_TASK) throw fail(`每次最多生成 ${MAX_IMAGES_PER_TASK} 张家具宣传图`);
  return { imageCount, totalImages, modelKeys, scenes };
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
  "家具和环境共用图 1 的视点、俯仰和透视。以家具可见接地点定承托面，按同一投影安排地面纹理、景物落地点、可见上表面和随距离变化的尺度。地面各处的深度变化连续。",
  "安排背景边界、建筑边线和高反差物体避开家具的关键轮廓。家具结构与材质清楚，背景细节随距离自然减弱，保留可辨认的空间层次。",
  "家具前方默认留空。确需前景时，仅将自然的场景元素放在画面边缘，与画面内可见的家具轮廓、部件和落地点分离。",
].join(" ");
const LIGHTING_PROMPTS = Object.freeze({
  soft_daylight: "用柔和的漫射日光照出家具材质，保留轻而贴地的接触影。",
  warm_light: "用柔和暖光塑造家具体积，保留家具本身的颜色与材质。",
  studio_soft: "用柔和棚灯表现表面纹理，收住高光。",
});

function perspectiveNotes(geometry) {
  if (!geometry) return null;
  if (geometry.horizonY < 0) return "原取景的水平地平线在画框上方。画内按同一俯视角延续地面，并表现景物可见的上表面。";
  const position = Math.round(geometry.horizonY * 100);
  return `原取景的水平地平线约在自画面顶部向下 ${position}% 处，水平地面沿相应方向收束。近处景物可自然遮住此线。`;
}

function createPrompt({ scene, sourceKind, composition, detailTarget, lighting, requirements, geometry, directorDirection }) {
  const framing = sourceKind === "image" && composition === "product" ? PHOTO_PRODUCT_COMPOSITION : COMPOSITION_PROMPTS[composition];
  const layout = [framing, COMPOSITION_FINISH, perspectiveNotes(geometry)].filter(Boolean).join(" ");
  const setting = directorDirection ? [SCENE_BRIEFS[scene.id], directorDirection.setting].filter(Boolean).join(" ") : scene.setting;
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
  const { imageCount, totalImages, modelKeys, scenes } = readFurnitureShowcaseBatch(input);
  const sourceKind = choice(input.sourceKind ?? "image", ["image", "model"], "素材来源");
  const ratio = choice(input.ratio ?? "1:1", FURNITURE_RATIOS, "画幅");
  const settings = (modelKeys ?? [input.modelKey]).map(key => chooseModel(key, ratio, catalog));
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
  const scene = scenes?.[0] ?? choice(normalizeSceneId(input.scene ?? FURNITURE_FALLBACK_SCENE), ["auto", ...SCENE_BY_ID.keys()], "场景");
  const requirements = text(input.requirements, 1000, "补充要求");
  const perspective = readPerspective(input.perspective, sourceKind);
  const source = await readSource(input.sourceImage, { sourceKind, ratio });
  const fittedSource = settings.some(({ method }) => method === "generateImage") ? await fitFurnitureSource(source, sourceKind) : source;
  const modelPlans = Object.freeze(settings.map(model => Object.freeze({ ...model,
    source: model.method === "generateImage" ? fittedSource : source,
  })));
  const resolvedScene = input.resolvedScene == null ? (scene === "auto" ? automaticScene(`${source.fileName} ${requirements}`) : scene)
    : choice(normalizeSceneId(input.resolvedScene), [...SCENE_BY_ID.keys()], "实际场景");
  if (scene !== "auto" && scene !== resolvedScene) throw fail("实际场景必须与选中的模板一致");
  const resolvedScenes = scenes ?? [resolvedScene];
  if (lighting === "studio_soft" && resolvedScenes.some(id => SCENE_BY_ID.get(id).group === "outdoor")) {
    throw fail("室外布景请选择随场景、柔和日光或暖光");
  }
  const plan = { sourceKind, scene, resolvedScene, view, viewHeight, front, composition, detailTarget, ratio, lighting, imageCount,
    ...(modelKeys ? { modelKeys: Object.freeze(modelPlans.map(model => model.modelKey)) } : {}),
    ...(scenes ? { scenes: Object.freeze(scenes) } : {}),
    ...(modelKeys || scenes ? { totalImages } : {}),
    requirements, ...(freeView ? { freeView } : {}) };
  const scenePlans = Object.freeze(resolvedScenes.map(id => Object.freeze({ scene: scenes ? id : scene, resolvedScene: id,
    prompt: createPrompt({ ...plan, scene: SCENE_BY_ID.get(id), geometry: perspective }) })));
  const director = await prepareFurnitureDirector(input.directorModelKey, catalog, getDirectorPrompt);
  return Object.freeze({ ...plan, modelPlans, scenePlans, director, perspective, prompt: scenePlans[0].prompt });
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

async function generateFurnitureImages(modelPlans, scenePlans, { ratio, imageCount, modelKeys, scenes }, { client, onProgress }) {
  const items = scenePlans.flatMap(scenePlan => modelPlans.flatMap(({ model, modelKey, method, size, quality, source }) => {
    const images = [{ image_url: source.submittedUrl }];
    const request = { model: model.id, images, prompt: scenePlan.receipt?.prompt, size,
      ...(quality ? { quality } : {}), n: 1, output_format: "png", response_format: "b64_json" };
    return Array.from({ length: imageCount }, () => ({ key: modelKey, label: model.label, method, request, scenePlan }));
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
  function execute({ method, request, scenePlan }, index) {
    if (scenePlan.error) throw fail(scenePlan.error, 502);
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
    const reasons = failures.map(({ scene, modelLabel, error }) => {
      const label = [SCENE_BY_ID.get(scene)?.label, modelLabel].filter(Boolean).join(" / ");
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
    const scene = SCENE_BY_ID.get(scenePlan.resolvedScene);
    const directorReceipt = director ? await executeFurnitureDirector({ director, client, source, scene,
      plan: { ...plan, scene: scenePlan.scene, resolvedScene: scenePlan.resolvedScene },
      geometry, lightingOverride: LIGHTING_PROMPTS[plan.lighting] }) : null;
    const prompt = directorReceipt ? createPrompt({ ...plan, scene, geometry, directorDirection: directorReceipt.direction }) : scenePlan.prompt;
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
    request: { ...plan, model: model.id, modelKey, provider: "oneapi", resolution: RESOLUTION,
      ...(directorReceipt ? { directorModelKey: directorReceipt.model.key, directorModelLabel: directorReceipt.model.label } : {}),
      quality, size, outputFormat: "png", reviewStatus: "needs_review", syncMode: "local-only",
      perspective },
    upstream: { ...upstream, metadata: { ...sourceReceipt, prompt, submittedPromptSha256,
        ...(directorReceipt ? { director: directorReceipt } : {}),
        requestedSize: size,
        ...upstream?.metadata } },
    workflow: WORKFLOW };
}
