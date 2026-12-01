/**
 * [INPUT]: 依赖商品原图或 GLB 取景与透视导向、共享机位校验、摄影导演、场景目录、任务批处理和 OneAPI
 * [OUTPUT]: 提供场景和 2K 画幅能力目录、冻结的原始商品图与实际送图、保留导演摄影风格和器材的送模词及逐图回执
 * [POS]: src 的家具宣传图生成服务，按照片目标机位或浏览器确认的 GLB 取景生成
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { decodeImageDataUrl, fitImageDataUrlForRequest, loadImageBytes, DEFAULT_MAX_IMAGE_BASE64_BYTES } from "./image-artifact.mjs";
import { executeFurnitureDirector, prepareFurnitureDirector, readFurnitureDirectorConfig } from "./furniture-showcase-director.mjs";
import { runGenerationJobBatch } from "./generation-jobs.mjs";
import { describeCameraAzimuth, normalizeCameraPose } from "./image-multi-angle-prompt.mjs";
import { MODEL_CONFIGS } from "./model-config.mjs";
import { normalizeReferenceImage, REFERENCE_IMAGE_POLICY } from "./reference-image.mjs";
import { FURNITURE_ACTIVE_SCENES, FURNITURE_SCENES, FURNITURE_FALLBACK_SCENE, FURNITURE_VIEW_ANGLES, FURNITURE_VIEW_HEIGHTS,
  FURNITURE_CUSTOM_VIEW, FURNITURE_ORBIT_PITCH, FURNITURE_COMPOSITIONS, FURNITURE_RATIOS,
  FURNITURE_LIGHTING } from "../public/furniture-showcase-config.js";

export const FURNITURE_SHOWCASE_FEATURE = "furnitureShowcase";
const WORKFLOW = Object.freeze({ key: "furniture-showcase", label: "家具宣传图", version: "2026-12-01.furniture-showcase.13" });
const IMAGE_POLICY = Object.freeze({ accept: REFERENCE_IMAGE_POLICY.accept,
  maxBytesPerImage: REFERENCE_IMAGE_POLICY.maxBytesPerImage, maxDimension: 4096, maxPixels: 16_777_216 });
const IMAGE_MIME = Object.freeze({ png: "image/png", jpeg: "image/jpeg", webp: "image/webp" });
const MODEL_KEYS = Object.freeze(["banana21", "bananaPro", "banana2", "gptImage26Sunburst", "gptImage26Flare",
  "gptImage25Sunburst", "gptImage25Flare", "gptImage2", "seedream55", "seedream5Pro", "seedream5"]);
const DEFAULT_MODEL_KEY = "seedream5Pro";
const DEFAULT_MODEL_ORDER = [DEFAULT_MODEL_KEY, ...MODEL_KEYS.filter(key => key !== DEFAULT_MODEL_KEY)];
const RESOLUTION = "2K";
const IMAGE_COUNTS = Object.freeze([1, 2, 3, 4]);
const MIN_OUTPUT_LONG_EDGE = 2048;
const IMAGE_FIELDS = ["dataUrl", "name", "type", "size"];
const INPUT_FIELDS = ["sourceImage", "sourceKind", "scene", "resolvedScene", "view", "viewHeight", "front", "freeView", "cameraPose",
  "composition", "detailTarget", "ratio", "lighting", "requirements", "modelKey", "perspective", "directorModelKey", "imageCount"];
const SCENE_DIRECTIONS = Object.freeze({
  minimal_studio: ["低饱和的无缝背景和干净的落地平面，留出完整商品轮廓，省去装饰道具。",
    "用方向一致的主光、少量补光和自然接触影表现家具的形体与材质，反光克制。"],
  indoor_life: ["按家具原本用途安排可辨认的室内一角，少量配景交代尺度和使用关系，保留自然使用痕迹。",
    "以窗光或室内主光照亮家具和邻近陈设，让材质和明暗层次清楚。"],
  natural_outdoors: ["安排一处可停留的户外空间，以树影、自然植被、水岸或粗粝地面之一衬托家具。",
    "用有方向的自然日光和贴地阴影保持户外的空间感，商品轮廓清楚。"],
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
    supportsImageCameraPose: true, imageCounts: IMAGE_COUNTS, workflow: WORKFLOW,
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
  if (!IMAGE_COUNTS.includes(value)) throw fail("每次请选择 1 至 4 张家具宣传图");
  return value;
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

async function readSource(raw, { sourceKind, ratio, method }) {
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
  if (sourceKind === "model" && method === "generateImage" && source.imageUrl.split(",")[1].length > DEFAULT_MAX_IMAGE_BASE64_BYTES) {
    throw fail("三维取景图超过模型可原样接收的大小，请重新预览");
  }
  const submittedUrl = method === "generateImage" ? await fitImageDataUrlForRequest(source.imageUrl) : source.imageUrl;
  const submittedBytes = submittedUrl === source.imageUrl ? originalBytes : decodeImageDataUrl(submittedUrl);
  const submittedMetadata = submittedUrl === source.imageUrl ? source : await sharp(submittedBytes).metadata();
  return Object.freeze({ fileName: source.fileName, originalUrl: source.imageUrl,
    originalMimeType: source.mimeType, originalWidth: source.width,
    originalHeight: source.height, originalSha256: sha256(originalBytes), submittedSizeBytes: submittedBytes.length,
    submittedWidth: submittedMetadata.width, submittedHeight: submittedMetadata.height,
    submittedMimeType: submittedMetadata.mimeType ?? IMAGE_MIME[submittedMetadata.format],
    submittedSha256: sha256(submittedBytes), submittedUrl });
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
  product: "Keep the complete product at the same apparent size and position as image 1, with its uncropped silhouette. Compose the environment around it.",
  environment: "Include enough environment to convey use and scale while keeping the entire product foremost. Any wider framing must apply uniformly to the whole shared projection.",
  detail: "Make an intentional framing crop from the supplied viewpoint, retaining only demonstrably visible product detail. Do not hallucinate additional texture or construction.",
});
const PHOTO_TARGET_COMPOSITION_PROMPTS = Object.freeze({
  product: "Frame the whole product at the requested viewpoint without cropping its silhouette, using a comparable apparent size to the reference.",
  environment: "Show enough of the new setting to convey use and scale while keeping the whole product foremost in the requested view.",
  detail: "Frame the user-identified detail if the requested camera can see it. Preserve its documented texture and construction.",
});
const LIGHTING_PROMPTS = Object.freeze({
  soft_daylight: "Use soft, diffused daylight with readable product material and subtle contact shadows.",
  warm_light: "Use gentle warm light without shifting the furniture's underlying color or material identity.",
  studio_soft: "Use soft photographic studio light, with legible surface texture and controlled highlights.",
});

function perspectiveNotes(geometry) {
  if (!geometry) return null;
  return "Image 2 is a construction guide from the same camera. Use its horizon, floor grid and furniture contact points to align the ground plane and scale. Do not reproduce the guide marks.";
}

function photoCameraNotes(pose) {
  if (!pose) return null;
  const { azimuth, elevation, distance } = pose;
  if (azimuth === 0 && elevation === 0 && distance === 50) return null;
  const { direction, degrees, reverse } = describeCameraAzimuth(azimuth);
  const angle = elevation === 90
    ? `Place the camera directly above the furniture for a 90-degree top-down view, pointing straight down. Use the side closest to the original camera as the bottom of the frame at 0 degrees.${azimuth ? ` Rotate the overhead framing ${azimuth} degrees clockwise from that reference.` : ""}`
    : [azimuth === 180 ? "Move the camera to the opposite side of the furniture (180 degrees from the original camera position)."
      : azimuth ? `Orbit ${degrees} degrees to the ${direction} from the original photo${reverse ? " to reach the back half of the orbit" : ""}, with the lens aimed at the product.`
        : "Keep the original horizontal camera position.",
    elevation > 0 ? `Raise the camera ${elevation} degrees from the source angle and look down toward the product.`
      : elevation < 0 ? `Lower the camera ${-elevation} degrees from the source angle and look up toward the product.`
        : "Keep the source camera elevation."].join(" ");
  const framing = distance === 0 ? "Move the camera closer for a close-up that makes the product or the requested detail occupy more of the frame."
    : distance === 100 ? "Move the camera farther away for a wide shot, with the complete product smaller in frame and more of the designed setting visible."
      : null;
  return [
    "Use the original photo as the camera's zero point and orbit around the furniture.",
    angle, framing,
    "Keep the furniture fixed. Extend its visible materials and construction conservatively onto newly visible surfaces. View the setting from the same camera.",
  ].filter(Boolean).join(" ");
}

function createPrompt({ scene, cameraPose, composition, detailTarget, lighting, requirements, geometry, directorDirection }) {
  const targetCamera = photoCameraNotes(cameraPose);
  const sourceCamera = "Image 1 is the sole, authoritative identity AND camera-view reference. Preserve exactly the apparent camera angle and orientation, and build the setting in that same projection.";
  const framing = targetCamera ? (cameraPose.distance === 50 ? PHOTO_TARGET_COMPOSITION_PROMPTS[composition] : null)
    : COMPOSITION_PROMPTS[composition];
  const camera = [targetCamera || sourceCamera, framing, perspectiveNotes(geometry)].filter(Boolean).join(" ");
  const setting = directorDirection?.setting ?? scene.setting;
  const light = LIGHTING_PROMPTS[lighting] ?? directorDirection?.lighting ?? scene.lighting;
  const details = [detailTarget && `Keep this detail readable within the requested framing if visible from the target camera: ${JSON.stringify(detailTarget)}.`,
    requirements && `Apply these additional visual requirements where consistent with the subject and camera: ${JSON.stringify(requirements)}.`]
    .filter(Boolean).join(" ");
  return [
    "Subject: Create a photorealistic photograph of the furniture in Image 1. Preserve its structure and part count, proportions, materials, color, finish, texture, seams and actual markings. Do not redesign, mirror or duplicate it.",
    `Camera: ${camera}`,
    `Setting: ${setting} Keep the furniture foremost, grounded at realistic scale, with its features clear. No added text, graphics or branding.`,
    light && `Light: ${light}`,
    directorDirection?.style && `Style: ${directorDirection.style}`,
    directorDirection?.equipment && `Equipment: ${directorDirection.equipment}`,
    details && `Details: ${details}`,
  ].filter(Boolean).join("\n");
}

export async function prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt } = {}) {
  checkedObject(input, INPUT_FIELDS, "家具宣传图设置");
  const imageCount = readFurnitureShowcaseImageCount(input.imageCount);
  const sourceKind = choice(input.sourceKind ?? "image", ["image", "model"], "素材来源");
  const ratio = choice(input.ratio ?? "1:1", FURNITURE_RATIOS, "画幅");
  const settings = chooseModel(input.modelKey, ratio, catalog);
  const view = choice(input.view ?? (sourceKind === "image" ? "source" : "front_left_45"), VIEW_OPTIONS, "拍摄角度");
  const customView = view === FURNITURE_CUSTOM_VIEW;
  const defaultHeight = sourceKind === "model" && !customView ? "eye_level" : null;
  const viewHeight = input.viewHeight === undefined ? defaultHeight : input.viewHeight;
  const front = input.front ?? 0;
  if (sourceKind === "image" && (view !== "source" || viewHeight !== null || front !== 0)) {
    throw fail("照片以原图视角为零点，请使用照片相对机位选择拍摄角度");
  }
  if (sourceKind === "model") {
    if (input.cameraPose !== undefined) throw fail("相对原图机位仅适用于上传的商品照片");
    if (view === "source") throw fail("请先确认三维模型的实际取景角度");
    if (customView && viewHeight !== null) throw fail("自定义视角以拖动确定的俯仰角为准");
    if (!customView) choice(viewHeight, FURNITURE_VIEW_HEIGHTS.map(height => height.id), "机位高度");
    choice(front, [0, 90, 180, 270], "模型正面");
  }
  if (!customView && input.freeView !== undefined) throw fail("自定义视角仅适用于三维家具的自由取景");
  const freeView = customView ? readFreeView(input.freeView) : null;
  let cameraPose;
  if (input.cameraPose !== undefined) {
    checkedObject(input.cameraPose, ["azimuth", "elevation", "distance"], "照片相对机位");
    cameraPose = Object.freeze(normalizeCameraPose(input.cameraPose));
  }
  const composition = choice(input.composition ?? "product", FURNITURE_COMPOSITIONS.map(item => item.id), "构图");
  const detailTarget = text(input.detailTarget, 160, "近景细节");
  if (composition === "detail" && !detailTarget) throw fail("请选择源素材中清楚可见的近景细节");
  if (composition !== "detail" && detailTarget) throw fail("近景细节仅在细节近景构图下可填写");
  const lighting = choice(input.lighting ?? "scene_default", FURNITURE_LIGHTING.map(item => item.id), "光影");
  const scene = choice(input.scene ?? FURNITURE_FALLBACK_SCENE, ["auto", ...SCENE_BY_ID.keys()], "场景");
  const requirements = text(input.requirements, 1000, "补充要求");
  const sourceOptions = { sourceKind, ratio, method: settings.method };
  const [source, perspective] = await Promise.all([
    readSource(input.sourceImage, sourceOptions),
    readPerspective(input.perspective, sourceOptions),
  ]);
  const resolvedScene = input.resolvedScene == null ? (scene === "auto" ? automaticScene(`${source.fileName} ${requirements}`) : scene)
    : choice(input.resolvedScene, [...SCENE_BY_ID.keys()], "实际场景");
  if (scene !== "auto" && scene !== resolvedScene) throw fail("实际场景必须与选中的模板一致");
  if (lighting === "studio_soft" && SCENE_BY_ID.get(resolvedScene).group === "outdoor") {
    throw fail("室外布景请选择随场景、柔和日光或暖光");
  }
  const plan = { sourceKind, scene, resolvedScene, view, viewHeight, front, composition, detailTarget, ratio, lighting, imageCount,
    requirements, ...(freeView ? { freeView } : {}), ...(cameraPose ? { cameraPose } : {}) };
  const director = await prepareFurnitureDirector(input.directorModelKey, catalog, getDirectorPrompt);
  return Object.freeze({ ...settings, ...plan, source, perspective, director,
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

async function generateFurnitureImages({ model, method, ratio, request, imageCount }, { client, onProgress }) {
  const multiple = imageCount > 1;
  let completed = 0;
  const progressMessage = () => `${model.label} 正在生成家具宣传图${multiple ? ` · 已完成 ${completed} / ${imageCount} 张` : ""}`;
  function report(details) {
    onProgress({ phase: "executing", completed, total: imageCount, message: progressMessage(), ...details });
  }
  report();
  function execute({ index }) {
    return generateFurnitureImage({ method, ratio, request }, { client,
      onSubmitted({ id, status }) {
        report({ index, upstreamResponseId: id, upstreamStatus: status,
          ...(!multiple ? { message: "已提交，正在后台生成" } : {}) });
      },
    });
  }
  if (!multiple) {
    const { url, upstream } = await execute({ index: 1 });
    return { images: [{ url }], upstream };
  }
  const items = Array.from({ length: imageCount }, (_, offset) => ({ index: offset + 1 }));
  const results = await runGenerationJobBatch({ items, execute,
    onProgress(progress) { completed = progress.completed; report(); } });
  const images = [], failures = [];
  for (const result of results) {
    const index = result.index + 1;
    if (result.status === "fulfilled") images.push({ index, ...result.value });
    else failures.push({ index, error: result.reason.message.slice(0, 1000) });
  }
  if (!images.length) throw fail([...new Set(failures.map(({ error }) => error))].join("；"), 502);
  return { images, ...(failures.length ? { failures } : {}) };
}

export async function executeFurnitureShowcase(prepared, { client, onProgress = () => {} }) {
  const { model, modelKey, method, size, quality, source, ratio, perspective, director, prompt: directPrompt, ...plan } = prepared;
  if (typeof client?.[method] !== "function") throw fail("当前连接不支持该模型的图片编辑", 409);
  const startedAt = Date.now();
  let prompt = directPrompt;
  let directorReceipt = null;
  if (director) {
    const scene = SCENE_BY_ID.get(plan.resolvedScene);
    onProgress({ phase: "directing", message: `${director.model.label} 正在制定摄影方案` });
    directorReceipt = await executeFurnitureDirector({ director, client, source, scene, plan,
      geometry: perspective?.geometry, lightingOverride: LIGHTING_PROMPTS[plan.lighting],
      changesPhotoCamera: Boolean(photoCameraNotes(plan.cameraPose)) });
    prompt = createPrompt({ ...plan, scene, geometry: perspective?.geometry, directorDirection: directorReceipt.direction });
  }
  const images = [{ image_url: source.submittedUrl }];
  if (perspective) images.push({ image_url: perspective.guide.submittedUrl });
  const request = { model: model.id, images, prompt, size,
    ...(quality ? { quality } : {}), n: 1, output_format: "png", response_format: "b64_json" };
  const { upstream, ...output } = await generateFurnitureImages({ model, method, ratio, request, imageCount: plan.imageCount }, { client, onProgress });
  const { originalUrl: _originalUrl, submittedUrl, ...sourceReceipt } = source;
  return { durationMs: Date.now() - startedAt, ...output,
    comparisonImage: { dataUrl: submittedUrl, name: source.fileName, type: source.submittedMimeType, size: source.submittedSizeBytes },
    ...(perspective ? { perspective: { ...perspective.geometry, guideDataUrl: perspective.guide.submittedUrl } } : {}),
    request: { ...plan, model: model.id, modelKey, provider: "oneapi", resolution: RESOLUTION,
      ...(directorReceipt ? { directorModelKey: directorReceipt.model.key, directorModelLabel: directorReceipt.model.label } : {}),
      quality, ratio, size, outputFormat: "png", reviewStatus: "needs_review", syncMode: "local-only",
      perspective: perspective?.geometry ?? null },
    upstream: { ...upstream, metadata: { ...sourceReceipt, prompt, submittedPromptSha256: sha256(prompt),
        ...(directorReceipt ? { director: directorReceipt } : {}),
        perspectiveGuideSha256: perspective?.guide.submittedSha256 ?? null,
        requestedSize: size,
        ...upstream?.metadata } },
    workflow: WORKFLOW };
}
