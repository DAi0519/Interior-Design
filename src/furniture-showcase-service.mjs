/**
 * [INPUT]: 依赖商品原图或单张 GLB 取景与几何数据、摄影导演、场景目录、任务批处理和 OneAPI
 * [OUTPUT]: 提供全英文最终提示词、室内与景观布景、单图与数值透视、2K 能力、组合准入及逐图回执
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
const WORKFLOW = Object.freeze({ key: "furniture-showcase", label: "家具宣传图", version: "2026-12-02.furniture-showcase.34" });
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
  indoor_life: "Show the planned furnishings and accessories in frame at their natural scale. Keep the featured furniture's silhouette and access clear. Project horizontal rug edges and vertical cabinet edges according to their respective directions.",
  [FURNITURE_LANDSCAPE_OUTDOOR_SCENE]: "Keep the set within a step or two of the furniture. Arrange groups of plants and natural stones deliberately, with a restrained palette and one focal grouping behind and to the side. Short grass, moss or low ground cover can continue beneath and in front of the furniture. Keep the feet and their contact shadows visible. Any distant scenery should occupy a small, low-contrast part of the frame. Use natural ground, with no paving, buildings, platforms or runway structures.",
});
const SCENE_DIRECTIONS = Object.freeze({
  minimal_studio: ["Use a muted seamless backdrop that blends into the supporting surface. Separate the silhouette through tonal contrast and leave deliberate negative space on one side.",
    "Use one soft side light to define form and material, with gentle bounce to retain shadow texture and grounded contact shadows."],
  indoor_life: [`${SCENE_BRIEFS.indoor_life} Choose a believable area suited to the furniture's use. Coordinate the room layout, textiles, lighting and accessories through a shared palette or recurring materials.`,
    "Light the furniture and its background from a believable shared source. Describe how side light grazes a wall or fabric and fades farther into the room, revealing subtle texture and tonal variation."],
  [FURNITURE_LANDSCAPE_OUTDOOR_SCENE]: [`${SCENE_BRIEFS[FURNITURE_LANDSCAPE_OUTDOOR_SCENE]} Frame a small part of the natural terrain like an outdoor fashion editorial. Balance broad ground cover against small areas of weathered stone or tufts of grass. Use the furniture contact points to set the ground plane. Show roots, rock bases, exposed upper surfaces and material transitions at the same camera pitch.`,
    "Soften daylight with thin cloud or open shade. Let sky fill lift the grass and the shadow side of the furniture slightly. Keep smooth tonal transitions, visible material texture, and soft grounded contact shadows."],
  sunlit_living_room: ["Place the furniture in a sitting area by a window with a few everyday objects.", "Warm daylight reaches the furniture and the adjacent floor."],
  modern_apartment: ["Place the furniture in a city apartment corner, with simple wall and floor finishes and a few contemporary pieces that explain its use."],
  wood_dining_room: ["Arrange a few wooden dining pieces around the furniture and leave enough room for people to move and sit comfortably."],
  quiet_bedroom: ["Place the furniture in a quiet bedroom corner, with restrained textiles and a few useful bedside objects."],
  study_corner: ["Create a reading or work area with a few books and everyday stationery. Keep the furniture silhouette clear."],
  rooftop_terrace: ["Place the furniture on an open rooftop terrace. A low parapet and distant skyline convey elevation."],
  garden_courtyard: ["Place the furniture in a planted outdoor sitting area. Use continuous ground and layered plants to show the depth of the garden courtyard."],
  poolside: ["Set the furniture on a dry sitting area beside a pool, with a clear path along the water's edge."],
  coastal_terrace: ["Place the furniture on a coastal terrace, with continuous ground nearby and open water visible in the distance."],
  woodland_camp: ["Place the furniture on a level resting spot among the trees. Let trunks and ground cover give the background depth."],
  covered_walkway: ["Place the furniture in a covered exterior passage. Continuous paving, columns and the open side define the space."],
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
  product: "Keep the position and scale of the furniture from image 1, with its full silhouette in frame. Balance the frame with negative space and the setting.",
  environment: "Keep the entire piece of furniture as the main subject and show enough of the setting to convey use and scale. If widening the frame, preserve one consistent projection across the whole image.",
  detail: "Crop to a genuine detail clearly visible from the reference view. Frame and focus around that detail while preserving its texture and construction.",
});
const PHOTO_PRODUCT_COMPOSITION = "Keep the full silhouette and ground contact points visible, with room around the furniture. Crop or extend the entire frame to adjust negative space, and scale the entire image uniformly to preserve the furniture's proportions. Balance the subject and negative space according to its shape and visual weight.";
const PRODUCT_FIDELITY = [
  "Create a photorealistic product photograph of the single piece of furniture in image 1. Match its silhouette and proportions, the count, shape, relative size, spacing and joinery of visible parts, any openings, and its color, materials, finish, texture, seams and existing markings.",
  "Keep the viewpoint, camera pitch and perspective of image 1, including the orientation, visible surfaces and occlusion between parts. Scale the furniture only with the entire frame. Do not stretch, warp, flip or duplicate it.",
].join(" ");
const COMPOSITION_FINISH = [
  "Use the viewpoint, pitch and perspective of image 1 for both the furniture and the environment. Set the supporting surface from the visible furniture contact points. Project ground textures, other objects' contact points, visible upper surfaces and scale with depth consistently. Keep the ground continuous in depth.",
  "Keep background edges, architectural lines and high-contrast objects clear of important parts of the furniture silhouette. Keep its structure and material legible, with background detail easing naturally into the distance.",
  "Keep the area in front of the furniture clear. If foreground elements are needed, place them at the edges of the frame, clear of the visible silhouette, parts and ground contact points.",
].join(" ");
const LIGHTING_PROMPTS = Object.freeze({
  soft_daylight: "Use soft, diffused daylight to reveal the furniture's material, with light contact shadows close to the ground.",
  warm_light: "Use soft, warm light to shape the furniture while preserving its original color and material.",
  studio_soft: "Use soft studio light to reveal surface texture and keep highlights controlled.",
});

function perspectiveNotes(geometry) {
  if (!geometry) return null;
  if (geometry.horizonY < 0) return "The level-ground horizon lies above the frame. Continue the ground plane and show the visible upper surfaces from this same downward angle.";
  const position = Math.round(geometry.horizonY * 100);
  return `The level-ground horizon is about ${position}% down from the top of the reference frame. Let horizontal surfaces converge accordingly. Nearby objects may naturally obscure the horizon.`;
}

function createPrompt({ scene, sourceKind, composition, detailTarget, lighting, requirements, geometry, directorDirection }) {
  const framing = sourceKind === "image" && composition === "product" ? PHOTO_PRODUCT_COMPOSITION : COMPOSITION_PROMPTS[composition];
  const layout = [framing, COMPOSITION_FINISH, perspectiveNotes(geometry)].filter(Boolean).join(" ");
  const setting = directorDirection ? [SCENE_BRIEFS[scene.id], directorDirection.setting].filter(Boolean).join(" ") : scene.setting;
  const selectedLight = LIGHTING_PROMPTS[lighting];
  const sceneLight = !selectedLight && directorDirection && scene.id === FURNITURE_LANDSCAPE_OUTDOOR_SCENE ? scene.lighting : null;
  const light = [selectedLight ?? directorDirection?.lighting ?? scene.lighting, sceneLight,
    "Use one coherent key-light direction for contact shadows, reflections and highlights. Keep materials legible in both lit areas and shadows."].filter(Boolean).join(" ");
  const target = directorDirection ? directorDirection.detailTarget : detailTarget;
  const additions = directorDirection ? directorDirection.requirements : requirements;
  const details = [target && `Clearly show this detail from the reference view: ${JSON.stringify(target)}.`,
    additions && `Follow the additional request while preserving the furniture's structure, materials, reference view and visibility: ${JSON.stringify(additions)}.`]
    .filter(Boolean).join(" ");
  return [
    `Product: ${PRODUCT_FIDELITY}`,
    `Composition: ${layout}`,
    `Setting: ${setting} Place the furniture on its supporting surface at a believable scale, with its silhouette and functional parts clear. Keep captions, graphic overlays, watermarks and added branding out of the image.`,
    `Lighting: ${light}`,
    directorDirection?.style && `Photography style: ${directorDirection.style}`,
    directorDirection?.equipment && `Equipment: ${directorDirection.equipment}`,
    details && `Additional requirements: ${details}`,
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
  const director = await prepareFurnitureDirector(input.directorModelKey, catalog, getDirectorPrompt,
    { useDefault: Boolean(requirements || detailTarget) });
  const scenePlans = Object.freeze(resolvedScenes.map(id => Object.freeze({ scene: scenes ? id : scene, resolvedScene: id,
    prompt: director ? null : createPrompt({ ...plan, scene: SCENE_BY_ID.get(id), geometry: perspective }) })));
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
