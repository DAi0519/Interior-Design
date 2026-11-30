/**
 * [INPUT]: 依赖家具的真实取景与同机位地面导向图、飞书摄影母提示词、场景摄影指令、共享图片校验和 OneAPI
 * [OUTPUT]: 提供 2K 能力及摄影导演目录、冻结的商品取景、导演提示词、透视导向及分阶段回执
 * [POS]: src 的家具宣传图生成服务，三维模型由浏览器取景后仅提交 PNG
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { decodeImageDataUrl, fitImageDataUrlForRequest, loadImageBytes, DEFAULT_MAX_IMAGE_BASE64_BYTES } from "./image-artifact.mjs";
import { executeFurnitureDirector, prepareFurnitureDirector, readFurnitureDirectorConfig } from "./furniture-showcase-director.mjs";
import { MODEL_CONFIGS } from "./model-config.mjs";
import { normalizeReferenceImage, REFERENCE_IMAGE_POLICY } from "./reference-image.mjs";
import { FURNITURE_SCENES, FURNITURE_FALLBACK_SCENE, FURNITURE_VIEW_ANGLES, FURNITURE_VIEW_HEIGHTS,
  FURNITURE_CUSTOM_VIEW, FURNITURE_ORBIT_PITCH, FURNITURE_COMPOSITIONS, FURNITURE_RATIOS,
  FURNITURE_LIGHTING } from "../public/furniture-showcase-config.js";

export const FURNITURE_SHOWCASE_FEATURE = "furnitureShowcase";
const WORKFLOW = Object.freeze({ key: "furniture-showcase", label: "家具宣传图", version: "2026-11-30.furniture-showcase.4" });
const IMAGE_POLICY = Object.freeze({ accept: REFERENCE_IMAGE_POLICY.accept,
  maxBytesPerImage: REFERENCE_IMAGE_POLICY.maxBytesPerImage, maxDimension: 4096, maxPixels: 16_777_216 });
const IMAGE_MIME = Object.freeze({ png: "image/png", jpeg: "image/jpeg", webp: "image/webp" });
const MODEL_KEYS = Object.freeze(["banana21", "bananaPro", "banana2", "gptImage26Sunburst", "gptImage26Flare",
  "gptImage25Sunburst", "gptImage25Flare", "gptImage2", "seedream55", "seedream5Pro", "seedream5"]);
const RESOLUTION = "2K";
const MIN_OUTPUT_LONG_EDGE = 2048;
const IMAGE_FIELDS = ["dataUrl", "name", "type", "size"];
const INPUT_FIELDS = ["sourceImage", "sourceKind", "scene", "resolvedScene", "view", "viewHeight", "front", "freeView",
  "composition", "detailTarget", "ratio", "lighting", "requirements", "modelKey", "perspective", "directorModelKey"];
const SCENE_BY_ID = new Map(FURNITURE_SCENES.map(scene => [scene.id, scene]));
const VIEW_OPTIONS = [...FURNITURE_VIEW_ANGLES.map(angle => angle.id), FURNITURE_CUSTOM_VIEW];
const MAX_RATIO_DRIFT = 0.02;
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const sha256 = value => createHash("sha256").update(value).digest("hex");
const hasModel = (catalog, id) => Array.isArray(catalog) && catalog.some(entry => (entry?.id || entry?.name) === id);
const dataUrl = (bytes, mimeType = "image/png") => `data:${mimeType};base64,${bytes.toString("base64")}`;
const modelMethod = key => key.startsWith("gptImage") ? "editImageAsync" : "generateImage";
const supportedRatios = model => FURNITURE_RATIOS.filter(ratio => model.sizes[ratio]?.[RESOLUTION]);

export async function readFurnitureShowcaseConfig({ getOneApiModels, getDirectorPrompt }) {
  let catalog = [], catalogError = false;
  try { catalog = await getOneApiModels(); }
  catch { catalogError = true; }
  const models = MODEL_KEYS.map(key => {
    const model = MODEL_CONFIGS[key];
    return { key, id: model.id, label: model.label, available: hasModel(catalog, model.id), ratios: supportedRatios(model) };
  });
  const defaultModelByRatio = Object.fromEntries(FURNITURE_RATIOS.map(ratio => [
    ratio, models.find(model => model.available && model.ratios.includes(ratio))?.key ?? null,
  ]));
  const available = models.some(model => model.available);
  const directorConfig = await readFurnitureDirectorConfig(catalog, getDirectorPrompt);
  return { available, models, defaultModelByRatio, defaultModelKey: defaultModelByRatio["1:1"],
    reason: available ? null : catalogError ? "无法读取 OneAPI 模型权限，请检查连接" : "请连接有图像模型权限的 OneAPI Key",
    resolution: RESOLUTION, imagePolicy: IMAGE_POLICY, perspectiveGuide: true, supportsFreeView: true, workflow: WORKFLOW,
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
  const selected = modelKey ?? MODEL_KEYS.find(key => hasModel(catalog, MODEL_CONFIGS[key].id)
    && supportedRatios(MODEL_CONFIGS[key]).includes(ratio));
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
  return Object.freeze({ fileName: source.fileName, originalMimeType: source.mimeType, originalWidth: source.width,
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
const LIGHTING_PROMPTS = Object.freeze({
  soft_daylight: "Use soft, diffused daylight with readable product material and subtle contact shadows.",
  warm_light: "Use gentle warm light without shifting the furniture's underlying color or material identity.",
  studio_soft: "Use soft photographic studio light, with legible surface texture and controlled highlights.",
});

function perspectiveNotes(geometry) {
  if (!geometry) return null;
  const { horizonY, cameraHeightRatio, dimensionsMeters, gridStepMeters } = geometry;
  const horizon = horizonY < 0 ? `${(-horizonY * 100).toFixed(1)}% of frame height above the top` : `${(horizonY * 100).toFixed(1)}% of frame height down from the top`;
  const dimensionText = dimensionsMeters
    ? `Authored glTF bounding size in metres (width × height × depth): ${dimensionsMeters.width} × ${dimensionsMeters.height} × ${dimensionsMeters.depth}.`
    : "Use relative scale anchored to the product.";
  const cameraHeightText = cameraHeightRatio == null ? null : dimensionsMeters
    ? `The same-camera height above the ground is approximately ${(dimensionsMeters.height * cameraHeightRatio).toFixed(2)} m.`
    : `Camera height above the ground is ${(cameraHeightRatio * 100).toFixed(1)}% of the product height.`;
  return [
    "Image 2 is a construction guide rendered from the exact camera of image 1. Its ground grid and the furniture foot contacts define one floor plane. Use its horizon and receding line families for the generated space; room walls may turn on this same plane. Do not reproduce the grid or any guide marks.",
    `The shared horizon is ${horizon}.`, dimensionText, cameraHeightText,
    gridStepMeters ? `Each guide grid square is ${gridStepMeters} m across.` : null,
  ].filter(Boolean).join(" ");
}

function createPrompt({ scene, view, viewHeight, freeView, composition, detailTarget, lighting, requirements, ratio, geometry, directorPrompt }) {
  const confirmedView = freeView
    ? `custom orbit (yaw ${freeView.yaw.toFixed(1)}° relative to the calibrated product front, elevation ${freeView.pitch.toFixed(1)}°)`
    : `${view}${viewHeight ? ` / ${viewHeight}` : ""}`;
  return [
    "Create one high-quality, photorealistic furniture product photograph. Image 1 is the sole, authoritative identity AND camera-view reference for the product.",
    "Preserve exactly the apparent camera angle and orientation of the product in image 1. No rotation, reversal, mirroring, alternate side, guessed hidden construction, or lens distortion. The background camera and perspective must follow this product view.",
    `Confirmed input view: ${confirmedView}. Build the setting around the product as already shown in image 1.`,
    "Keep its silhouette, structural connections and count, proportions, material, color, visible finish and texture, upholstery seams and any actual markings. Do not redesign, replace or duplicate it.",
    "Use one camera and one ground plane for the product and the scene. Ground the product and any nearby props at real, comparable sizes. An equally sized object farther away has its ground contact nearer the horizon and a smaller projection. Parallel structural edges converge consistently toward the same vanishing point, and horizontal line families share one horizon. A horizontal surface above the camera eye height cannot show its top face. Shadows must touch the actual ground contacts.",
    perspectiveNotes(geometry),
    `Setting: ${scene.label}. ${scene.description}`,
    "Use a single-product still-life hierarchy. Keep quiet space around the contour and between the legs. Preserve directional falloff and readable shadow detail. Let matte textile scatter light, finished wood show narrow subdued reflections, and existing metal fasteners emit only small points of specular light. Keep original marks and grain rather than adding artificial surface detail.",
    "Adapt the scene's photographic styling to the fixed camera, apparent product size and physically plausible scale.",
    directorPrompt ? `Photography direction from the director (apply staging and style subject to the product, camera, and grounding constraints above):\n${directorPrompt}`
      : `Scene-specific photographic direction: ${scene.photoDirection}`,
    lighting === "scene_default" ? null : `Explicit lighting override (takes precedence over conflicting light direction, hardness or color of the scene): ${LIGHTING_PROMPTS[lighting]}`,
    COMPOSITION_PROMPTS[composition],
    detailTarget ? `Focus on this user-identified visible detail only: ${JSON.stringify(detailTarget)}.` : null,
    `Output framing: ${ratio}. Keep realistic scale, clean edges, coherent lighting, natural ground contact, and restrained supporting decor. Do not obscure product features with props. No captions, graphics, promotional text, prices, watermarks, or fabricated branding.`,
    requirements ? `Optional styling notes (apply only where consistent with all scene, view, composition and product fidelity rules above): ${JSON.stringify(requirements)}.` : null,
  ].filter(Boolean).join("\n");
}

export async function prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt } = {}) {
  checkedObject(input, INPUT_FIELDS, "家具宣传图设置");
  const sourceKind = choice(input.sourceKind ?? "image", ["image", "model"], "素材来源");
  const ratio = choice(input.ratio ?? "1:1", FURNITURE_RATIOS, "画幅");
  const settings = chooseModel(input.modelKey, ratio, catalog);
  const view = choice(input.view ?? (sourceKind === "image" ? "source" : "front_left_45"), VIEW_OPTIONS, "拍摄角度");
  const customView = view === FURNITURE_CUSTOM_VIEW;
  const defaultHeight = sourceKind === "model" && !customView ? "eye_level" : null;
  const viewHeight = input.viewHeight === undefined ? defaultHeight : input.viewHeight;
  const front = input.front ?? 0;
  if (sourceKind === "image" && (view !== "source" || viewHeight !== null || front !== 0)) {
    throw fail("单张照片或截图请沿用原图视角，或更换为同款对应角度的图");
  }
  if (sourceKind === "model") {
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
  const scene = choice(input.scene ?? "auto", ["auto", ...SCENE_BY_ID.keys()], "场景");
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
  const plan = { sourceKind, scene, resolvedScene, view, viewHeight, front, composition, detailTarget, ratio, lighting,
    requirements, ...(freeView ? { freeView } : {}) };
  const director = await prepareFurnitureDirector(input.directorModelKey, catalog, getDirectorPrompt);
  return Object.freeze({ ...settings, ...plan, source, perspective, director,
    prompt: createPrompt({ ...plan, scene: SCENE_BY_ID.get(resolvedScene), geometry: perspective?.geometry }) });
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
    directorReceipt = await executeFurnitureDirector({ director, client, source, scene, plan: { ...plan, ratio },
      geometry: perspective?.geometry, lightingOverride: LIGHTING_PROMPTS[plan.lighting] });
    prompt = createPrompt({ ...plan, ratio, scene, geometry: perspective?.geometry, directorPrompt: directorReceipt.prompt });
  }
  onProgress({ phase: "executing", message: `${model.label} 正在生成家具宣传图` });
  const images = [{ image_url: source.submittedUrl }];
  if (perspective) images.push({ image_url: perspective.guide.submittedUrl });
  const generated = await client[method]({ model: model.id, images, prompt, size,
    ...(quality ? { quality } : {}), n: 1, output_format: "png", response_format: "b64_json" }, {
    onSubmitted({ id, status }) { onProgress({ phase: "executing", message: "已提交，正在后台生成", upstreamResponseId: id, upstreamStatus: status }); },
  });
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
  if (Math.max(metadata.width, metadata.height) < MIN_OUTPUT_LONG_EDGE) {
    throw fail(`模型实际输出 ${metadata.width}×${metadata.height}，低于 2K 商品图规格`, 502);
  }
  const { submittedUrl, ...sourceReceipt } = source;
  return { durationMs: Date.now() - startedAt, images: [{ url: dataUrl(delivery) }],
    comparisonImage: { dataUrl: submittedUrl, name: source.fileName, type: source.submittedMimeType, size: source.submittedSizeBytes },
    ...(perspective ? { perspective: { ...perspective.geometry, guideDataUrl: perspective.guide.submittedUrl } } : {}),
    request: { ...plan, model: model.id, modelKey, provider: "oneapi", resolution: RESOLUTION,
      ...(directorReceipt ? { directorModelKey: directorReceipt.model.key, directorModelLabel: directorReceipt.model.label } : {}),
      quality, ratio, size, outputFormat: "png", reviewStatus: "needs_review", syncMode: "local-only",
      perspective: perspective?.geometry ?? null },
    upstream: { requestId: generated.requestId ?? null, usageCost: generated.usageCost ?? null,
      transport: generated.transport, metadata: { ...sourceReceipt, prompt, submittedPromptSha256: sha256(prompt),
        ...(directorReceipt ? { director: directorReceipt } : {}),
        perspectiveGuideSha256: perspective?.guide.submittedSha256 ?? null,
        actualOutputWidth: metadata.width, actualOutputHeight: metadata.height, requestedSize: size, sizeMatched,
        nativeFormat: metadata.format, nativeSha256: sha256(outputBytes), outputSha256: sha256(delivery) } },
    workflow: WORKFLOW };
}
