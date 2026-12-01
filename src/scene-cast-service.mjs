/**
 * [INPUT]: 依赖共享参考图校验、模型尺寸和请求构造、图片请求体积收敛、批任务及OneAPI同步生图和异步编辑
 * [OUTPUT]: 提供工作台与Beta共用的编号参考预处理、可选参考原件留存、GPT/Banana/Seedream送模、每模型张数准入及逐图回执
 * [POS]: src 的AI渲染成图后编辑服务，独立于控光及二次编辑的替换语义
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { runGenerationJobBatch } from "./generation-jobs.mjs";
import { decodeImageDataUrl, fitImageDataUrlForRequest, loadImageBytes } from "./image-artifact.mjs";
import { createGenerationRequest, MODEL_CONFIGS } from "./model-config.mjs";
import { normalizeReferenceImage, REFERENCE_IMAGE_POLICY } from "./reference-image.mjs";
import { MASK_FILL_GPT_OUTPUT_LIMITS, maskFillGptOutputSize } from "../public/image-mask-fill-geometry.js";
import { RELIGHT_MODEL_KEY, RELIGHT_MODEL_KEYS } from "../public/image-relight-geometry.js";
import { AI_RENDER_STUDIO_IMAGE_POLICY } from "./ai-render-studio-definitions.mjs";

export const SCENE_CAST_FEATURE = "sceneCast";
const WORKFLOW = Object.freeze({ key: "scene-cast", label: "添加人物/宠物", version: "2026-11-30.scene-cast.9" });
const MODEL_KEYS = Object.freeze([...RELIGHT_MODEL_KEYS, "banana2", "banana21", "bananaPro", "seedream5", "seedream5Pro", "seedream55"]);
const IMAGE_COUNTS = Object.freeze([1, 2, 3, 4]);
const MAX_IMAGES = 12;
const MAX_SUBJECTS = 4;
const MAX_DESCRIPTION_LENGTH = 1_000;
const MAX_TRAIT_LENGTH = 120;
const MAX_SOURCE_METADATA_BYTES = 256 * 1024;
const IMAGE_POLICY = Object.freeze({ accept: AI_RENDER_STUDIO_IMAGE_POLICY.accept,
  maxBytesPerImage: AI_RENDER_STUDIO_IMAGE_POLICY.maxBytesPerImage,
  maxTotalBytes: REFERENCE_IMAGE_POLICY.maxTotalBytes,
  maxDimension: AI_RENDER_STUDIO_IMAGE_POLICY.maxInputEdge, maxPixels: AI_RENDER_STUDIO_IMAGE_POLICY.maxPixels });
const DEFAULT_RESOLUTION = "1K";
const DEFAULT_MIXED_RESOLUTION = "2K";
const SUBJECTS = ["person", "pet"];
const PEOPLE_FIELDS = ["age", "gender", "region", "build", "hairColor", "description"];
const PET_FIELDS = ["species", "breed", "description"];
const INPUT_FIELDS = ["sourceImage", "referenceImage", "referenceSubject", "referenceImages", "subject", "cast", "position", "action",
  "requirements", "modelKey", "resolution", "quality", "ratio", "sourceRender", "imageCount"];
const SOURCE_FIELDS = ["featureMode", "featureLabel", "jobId", "modelKey", "model", "resolution", "quality", "size", "width", "height",
  "renderStyle", "materialMode", "lightingPreset", "sourcePrompt", "actualPrompt", "promptVersion", "promptSha256", "outputSha256",
  "requestId", "parameters", "workflow", "origin"];
const IMAGE_MIME = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };
const REFERENCE_LABELS = { person: "人物参考图", pet: "宠物参考图" };
const INVALID_METADATA_KEYS = ["__proto__", "constructor", "prototype"];
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const isObject = value => value && typeof value === "object" && !Array.isArray(value);
const dataUrl = (bytes, mimeType) => `data:${mimeType};base64,${bytes.toString("base64")}`;
const hasModel = (catalog, model) => Array.isArray(catalog) && catalog.some(entry => (entry?.id || entry?.name) === model.id);
const modelMethod = key => RELIGHT_MODEL_KEYS.includes(key) ? "editImageAsync" : "generateImage";
const modelResolution = (key, model) => modelMethod(key) === "editImageAsync" ? DEFAULT_RESOLUTION : model.defaultResolution;

export async function readSceneCastConfig({ getOneApiModels } = {}) {
  let catalog = [], catalogError = false;
  try { if (getOneApiModels) catalog = await getOneApiModels(); }
  catch { catalogError = true; }
  const models = MODEL_KEYS.map(key => {
    const model = MODEL_CONFIGS[key];
    const { id, label, sizes, qualityOptions, defaultQuality = null } = model;
    return { key, id, label, sizes, qualityOptions, defaultQuality, available: hasModel(catalog, model),
      outputResolutions: [...new Set(Object.values(sizes).flatMap(Object.keys))], defaultOutputResolution: modelResolution(key, model) };
  });
  const firstAllowed = models.find(model => model.available);
  return { available: Boolean(firstAllowed),
    reason: firstAllowed ? null : catalogError ? "无法读取OneAPI模型权限，请检查连接" : "请连接有图像模型权限的OneAPI Key",
    models, defaultModelKey: firstAllowed?.key || RELIGHT_MODEL_KEY, imagePolicy: IMAGE_POLICY,
    maxSubjects: MAX_SUBJECTS, referenceRoles: SUBJECTS, supportsIndexedReferences: true, supportsMultipleModels: true,
    maxDescriptionLength: MAX_DESCRIPTION_LENGTH, imageCounts: IMAGE_COUNTS, maxImages: MAX_IMAGES,
    archiveMode: "local-only", workflow: WORKFLOW };
}

export function sceneCastImageCount(value = IMAGE_COUNTS[0], modelCount = 1) {
  if (!IMAGE_COUNTS.includes(value)) throw fail("每个模型可生成 1 至 4 张合成图");
  if (value * modelCount > MAX_IMAGES) throw fail(`每次最多生成 ${MAX_IMAGES} 张合成图`);
  return value;
}

function checkedObject(value, keys, label) {
  if (!isObject(value) || Object.keys(value).some(key => !keys.includes(key))) throw fail(`${label}包含未知字段或格式无效`);
  return value;
}

function optionalText(value, label, limit = MAX_DESCRIPTION_LENGTH) {
  if (value === undefined) return "";
  if (typeof value !== "string" || value.length > limit) throw fail(`${label}必须是${limit}字符以内的文本`);
  return value.trim();
}

function subjectList(entries = [], fields, label) {
  if (!Array.isArray(entries) || entries.length > MAX_SUBJECTS) throw fail(`${label}列表格式无效或超过${MAX_SUBJECTS}位`);
  return entries.map(entry => {
    checkedObject(entry, fields, label);
    return Object.fromEntries(Object.entries(entry).map(([key, value]) => [key,
      optionalText(value, label, key === "description" ? MAX_DESCRIPTION_LENGTH : MAX_TRAIT_LENGTH)]));
  });
}

function normalizeCast(input) {
  if (input.subject !== undefined && ![...SUBJECTS, "mixed"].includes(input.subject)) throw fail("请选择人物或宠物");
  const raw = input.cast === undefined
    ? input.subject === "pet" ? { pets: [{}] } : { people: [{}] }
    : checkedObject(input.cast, ["people", "pets", "interaction"], "模特设置");
  const people = subjectList(raw.people, PEOPLE_FIELDS, "人物");
  const pets = subjectList(raw.pets, PET_FIELDS, "宠物");
  if (people.length + pets.length < 1 || people.length + pets.length > MAX_SUBJECTS) throw fail(`请设置1–${MAX_SUBJECTS}位人物或宠物`);
  const subject = people.length && pets.length ? "mixed" : people.length ? "person" : "pet";
  if (input.subject !== undefined && input.subject !== subject) throw fail("模特类型与人物或宠物设置不一致");
  const interaction = raw.interaction ?? "auto";
  if (!["auto", "yes", "no"].includes(interaction)) throw fail("模特互动设置无效");
  return { subject, cast: { people, pets, interaction } };
}

function referenceUploads(input, subject, peopleCount) {
  const appliesTo = role => SUBJECTS.includes(role) && (subject === "mixed" || subject === role);
  if (input.referenceImages !== undefined) {
    if (input.referenceImage !== undefined || input.referenceSubject !== undefined) throw fail("不能混用旧版单参考字段和人物/宠物参考图字段");
    const uploads = checkedObject(input.referenceImages, [...SUBJECTS, "people"], "人物/宠物参考图");
    const indexed = Object.hasOwn(uploads, "people");
    if (indexed && Object.hasOwn(uploads, "person")) throw fail("不能混用单张人物参考图和按人物编号的参考图");
    const people = indexed ? uploads.people : [];
    if (!Array.isArray(people) || people.length > peopleCount) throw fail("人物参考图列表格式无效或超出已启用人物数");
    return [
      ...people.flatMap((image, index) => image === null ? [] : [{ role: "person", subjectIndex: index + 1, image }]),
      ...SUBJECTS.filter(role => Object.hasOwn(uploads, role)).map(role => {
        if (!appliesTo(role)) throw fail(`${REFERENCE_LABELS[role]}需要先启用对应模特`);
        return { role, image: uploads[role] };
      }),
    ];
  }
  const referenceSubject = input.referenceImage == null ? undefined
    : input.referenceSubject ?? (subject === "mixed" ? undefined : subject);
  if (input.referenceImage == null && input.referenceSubject !== undefined) throw fail("请上传模特参考图后再选择参考对象");
  if (input.referenceImage != null && !appliesTo(referenceSubject)) {
    throw fail("请选择参考图对应的人物或宠物");
  }
  return referenceSubject ? [{ role: referenceSubject, image: input.referenceImage }] : [];
}

function sourceSnapshot(value, sourceSha256) {
  if (value == null) return null;
  checkedObject(value, SOURCE_FIELDS, "原渲染参数");
  if (value.outputSha256 != null && (typeof value.outputSha256 !== "string" || value.outputSha256.toLowerCase() !== sourceSha256)) {
    throw fail("原渲染产物摘要与本次上传的场景图不一致，请重新选择原成图");
  }
  const encoded = JSON.stringify(value, (key, item) => {
    if (INVALID_METADATA_KEYS.includes(key) || (typeof item === "string" && /data:image\//i.test(item))) {
      throw fail("原渲染参数仅接受参数摘要，不能包含图片数据");
    }
    return item;
  });
  if (Buffer.byteLength(encoded) > MAX_SOURCE_METADATA_BYTES) throw fail("原渲染参数不能超过256KiB");
  return JSON.parse(encoded);
}

async function decodeInput(input, label, { keepOriginal = false } = {}) {
  const image = normalizeReferenceImage(input, IMAGE_POLICY);
  if (!image) throw fail(`请上传${label}`);
  const bytes = Buffer.from(image.imageUrl.split(",")[1], "base64");
  try {
    const pipeline = sharp(bytes, { failOn: "error", limitInputPixels: IMAGE_POLICY.maxPixels });
    const metadata = await pipeline.metadata();
    if (IMAGE_MIME[metadata.format] !== image.mimeType || (metadata.pages || 1) !== 1
      || Math.max(metadata.width, metadata.height) > IMAGE_POLICY.maxDimension) throw new Error("format or dimensions");
    const oriented = Boolean(metadata.orientation && metadata.orientation !== 1);
    const decoded = await pipeline.autoOrient().toBuffer({ resolveWithObject: true });
    const submitted = oriented ? decoded.data : bytes;
    return { fileName: image.fileName, mimeType: image.mimeType, width: decoded.info.width, height: decoded.info.height,
      originalWidth: metadata.width, originalHeight: metadata.height, originalSizeBytes: bytes.length, submittedSizeBytes: submitted.length,
      ...(keepOriginal ? { originalUrl: image.imageUrl } : {}),
      originalSha256: sha256(bytes), submittedSha256: sha256(submitted), url: oriented ? dataUrl(submitted, image.mimeType) : image.imageUrl };
  } catch {
    throw fail(`${label}无法解码，或超出单帧4096px、16MP限制`);
  }
}

function describeSubjects(entries, label) {
  return entries.flatMap((entry, index) => {
    const traits = Object.entries(entry).filter(([, value]) => value)
      .map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
    return traits.length ? [`${label} ${index + 1}: ${traits.join(", ")}.`] : [];
  });
}

function buildPrompt({ cast, references, position, action, requirements }) {
  const { people, pets, interaction } = cast;
  const counts = [
    people.length ? `${people.length} ${people.length === 1 ? "person" : "people"}` : "",
    pets.length ? `${pets.length} ${pets.length === 1 ? "pet" : "pets"}` : "",
  ];
  let behavior = "Place the added subjects naturally in the scene.";
  if (interaction === "no") {
    behavior = "Keep the added subjects independent, without deliberate interaction.";
  } else if (people.length && pets.length && (interaction === "yes" || !action)) {
    behavior = interaction === "auto" && requirements
      ? "Have the people and pets interact naturally in the scene where their behavior is unspecified."
      : "Have the people and pets interact naturally in the scene.";
  } else if (interaction === "yes") {
    behavior = "Show natural interaction with the scene.";
  }
  return [
    `Add ${counts.filter(Boolean).join(" and ")} to image 1.`,
    position ? `Position: ${position}` : null,
    action ? `Action: ${action}` : null,
    requirements ? `Added-subject requirements for appearance, placement and actions: ${JSON.stringify(requirements)}.` : null,
    ...describeSubjects(people, "Person"),
    ...describeSubjects(pets, "Pet"),
    behavior,
    ...references.map(({ role, subjectIndex = 1 }, index) => `Use image ${index + 2} only as the identity reference for ${role} ${subjectIndex}.`),
    requirements && references.length ? "When text and an identity reference conflict about that subject's appearance, follow the reference." : null,
    "Preserve the original room design, camera angle and lighting.",
  ].filter(Boolean).join("\n");
}

export function sceneCastModelOptions(input, modelKey) {
  if (!MODEL_KEYS.includes(modelKey)) throw fail("请选择支持的图像模型");
  const model = MODEL_CONFIGS[modelKey];
  const method = modelMethod(modelKey);
  const resolution = input.resolution ?? modelResolution(modelKey, model);
  const quality = model.qualityOptions.length ? input.quality ?? model.defaultQuality : null;
  const ratio = input.ratio ?? "auto";
  if (model.qualityOptions.length && !model.qualityOptions.includes(quality)) throw fail(`${model.label} 不支持该质量档`);
  if (typeof ratio !== "string" || (ratio !== "auto" && !Object.hasOwn(model.sizes, ratio))) throw fail(`${model.label} 不支持该画幅`);
  const sizes = ratio === "auto" ? Object.values(model.sizes) : [model.sizes[ratio]];
  if (typeof resolution !== "string" || !sizes.some(row => Object.hasOwn(row, resolution))) throw fail(`${model.label} 不支持该分辨率档`);
  return { modelKey, model, method, resolution, quality, ratio };
}

function sceneCastOutputOptions(source, prompt, { modelKey, model, method, resolution, ratio }) {
  if (method === "generateImage") {
    const { preview } = createGenerationRequest({ modelKey, prompt, resolution, ratio, outputFormat: "png" },
      { compiledPrompt: true, preferSourceAspect: ratio === "auto", sourceDimensions: source });
    return { size: preview.size, resolvedRatio: preview.ratio };
  }
  if (ratio !== "auto") return { size: model.sizes[ratio][resolution] };
  try {
    const target = maskFillGptOutputSize(source, resolution, model.sizes);
    return { size: `${target.width}x${target.height}` };
  } catch (error) {
    throw fail(error.message.replace("Sunburst局部重绘", "AI模特"));
  }
}

async function fitGenerationInput(image) {
  const url = await fitImageDataUrlForRequest(image.url);
  if (url === image.url) {
    return { ...image, submittedMimeType: image.mimeType, submittedWidth: image.width, submittedHeight: image.height };
  }
  const bytes = decodeImageDataUrl(url);
  const { format, width, height } = await sharp(bytes).metadata();
  return { ...image, url, submittedSha256: sha256(bytes), submittedSizeBytes: bytes.length,
    submittedMimeType: IMAGE_MIME[format], submittedWidth: width, submittedHeight: height };
}

export async function prepareSceneCastSharedInput(input, { keepOriginalReferences = false } = {}) {
  const { subject, cast } = normalizeCast(input);
  const uploads = referenceUploads(input, subject, cast.people.length);
  const position = optionalText(input.position, "模特位置");
  const action = optionalText(input.action, "动作与补充要求");
  const requirements = optionalText(input.requirements, "补充要求");
  const references = await Promise.all(uploads.map(async ({ image, ...identity }) => {
    const { role, subjectIndex } = identity;
    const label = subjectIndex === undefined ? REFERENCE_LABELS[role] : `人物 ${subjectIndex} 参考图`;
    return { ...identity, ...await decodeInput(image, label, { keepOriginal: keepOriginalReferences }) };
  }));
  const referenceBytes = references.reduce((total, image) => total + image.originalSizeBytes, 0);
  if (referenceBytes >= IMAGE_POLICY.maxTotalBytes) throw fail("场景图和参考图合计不能超过20MiB");
  const shared = { cast, subject, position, action, requirements, references };
  let fittedReferences;
  return { ...shared, prompt: buildPrompt(shared), referenceBytes,
    fitReferences: () => fittedReferences ??= Promise.all(references.map(fitGenerationInput)) };
}

export async function prepareSceneCastSourceInput(input, shared, models) {
  const source = await decodeInput(input.sourceImage, "场景原图", { keepOriginal: true });
  if (source.originalSizeBytes + shared.referenceBytes > IMAGE_POLICY.maxTotalBytes) {
    throw fail("场景图和参考图合计不能超过20MiB");
  }
  const sourceRender = sourceSnapshot(input.sourceRender, source.originalSha256);
  const { fitReferences, referenceBytes, prompt, ...settings } = shared;
  const plans = models.map(options => ({ ...settings, source, sourceRender, ...options, ...sceneCastOutputOptions(source, prompt, options), prompt }));
  if (!plans.some(({ method }) => method === "generateImage")) return plans;
  const [fittedSource, fittedReferences] = await Promise.all([fitGenerationInput(source), fitReferences()]);
  return plans.map(plan => plan.method === "generateImage" ? { ...plan, source: fittedSource, references: fittedReferences } : plan);
}

async function prepareSceneCastModels(input, modelKeys, options) {
  sceneCastImageCount(input.imageCount, modelKeys.length);
  const mixed = modelKeys.length > 1 && modelKeys.some(key => modelMethod(key) === "generateImage");
  const output = mixed ? { ...input, resolution: input.resolution ?? DEFAULT_MIXED_RESOLUTION } : input;
  const models = modelKeys.map(modelKey => sceneCastModelOptions(output, modelKey));
  return prepareSceneCastSourceInput(input, await prepareSceneCastSharedInput(input, options), models);
}

export async function prepareSceneCastInput(input, options) {
  checkedObject(input, INPUT_FIELDS, "AI模特输入");
  const [prepared] = await prepareSceneCastModels(input, [input.modelKey ?? RELIGHT_MODEL_KEY], options);
  return prepared;
}

export async function prepareSceneCastBatchInput(input, options) {
  checkedObject(input, [...INPUT_FIELDS, "modelKeys"], "AI模特输入");
  if (Object.hasOwn(input, "modelKey")) throw fail("不能同时提交单个模型和多个模型");
  if (!Array.isArray(input.modelKeys) || !input.modelKeys.length || input.modelKeys.length > MODEL_KEYS.length) {
    throw fail(`请选择1至${MODEL_KEYS.length}个图像模型`);
  }
  const modelKeys = [...input.modelKeys];
  if (new Set(modelKeys).size !== modelKeys.length) throw fail("请选择不同的图像编辑模型");
  return prepareSceneCastModels(input, modelKeys, options);
}

export async function assertSceneCastModelAccess(client, ...prepared) {
  let catalog;
  try { catalog = await client.listModels(); }
  catch { throw fail("无法读取OneAPI模型权限，请检查连接", 409); }
  const denied = prepared.filter(({ model, method }) => !hasModel(catalog, model) || typeof client[method] !== "function");
  if (denied.length) {
    const message = "当前OneAPI Key没有所选图像模型权限";
    throw fail(prepared.length > 1 && denied.length ? `${message}：${denied.map(({ model }) => model.label).join("、")}` : message, 409);
  }
}

export async function executeSceneCast(prepared, { client, onProgress = () => {} }) {
  const { model, modelKey, method, source, references, cast, subject, position, action, requirements, quality, ratio, resolution,
    size, resolvedRatio, sourceRender, prompt } = prepared;
  const images = [source, ...references].map(image => ({ image_url: image.url }));
  const gpt = method === "editImageAsync";
  const startedAt = Date.now();
  onProgress({ phase: "executing", message: `${model.label} 正在将模特融入场景` });
  const generated = await client[method]({ model: model.id, images, prompt, size, ...(quality ? { quality } : {}), n: 1,
    output_format: "png", response_format: "b64_json" }, {
    onSubmitted({ id, status }) { onProgress({ phase: "executing", message: "AI模特已提交，正在后台生成", upstreamResponseId: id, upstreamStatus: status }); },
  });
  if (generated.images?.length !== 1) throw fail("模型未返回唯一结果图片", 502);
  const outputBytes = await loadImageBytes(generated.images[0].url);
  const [requestedWidth, requestedHeight] = size.split("x").map(Number);
  const pixelLimit = gpt ? MASK_FILL_GPT_OUTPUT_LIMITS.maxOutputPixels : Math.max(IMAGE_POLICY.maxPixels, requestedWidth * requestedHeight);
  let native, delivery;
  try {
    const image = sharp(outputBytes, { failOn: "error", limitInputPixels: pixelLimit });
    native = await image.metadata();
    const validFormat = gpt ? native.format === "png" : Object.hasOwn(IMAGE_MIME, native.format);
    if (!validFormat || (native.pages || 1) !== 1) throw new Error("format");
    if (native.format === "png") {
      await image.stats();
      delivery = outputBytes;
    } else delivery = await image.png().toBuffer();
  } catch { throw fail(gpt ? "GPT编辑未返回有效的单帧PNG图片" : "模型未返回有效的单帧图片", 502); }
  const sizeMatched = `${native.width}x${native.height}` === size;
  if (gpt && !sizeMatched) throw fail(`GPT编辑返回${native.width}×${native.height}，与请求尺寸${size}不一致`, 502);
  const nativeSha256 = sha256(outputBytes);
  const outputSha256 = delivery === outputBytes ? nativeSha256 : sha256(delivery);
  const referenceImages = references.map(({ url: unusedUrl, originalUrl: unusedOriginal, ...receipt }, index) => ({ ...receipt, imageIndex: index + 2 }));
  const reference = referenceImages.length === 1 ? referenceImages[0] : null;
  return { durationMs: Date.now() - startedAt, images: [{ url: dataUrl(delivery, "image/png") }],
    request: { model: model.id, modelKey, provider: "oneapi", resolution, quality, ratio, size, subject, position, action,
      ...(resolvedRatio ? { resolvedRatio } : {}),
      ...(requirements ? { requirements } : {}),
      cast, referenceSubjects: referenceImages.map(entry => entry.role), referenceSubject: reference?.role ?? null,
      sourceRender, outputFormat: "png", syncMode: "local-only" },
    upstream: { requestId: generated.requestId ?? null, usageCost: generated.usageCost ?? null, transport: generated.transport,
      metadata: { prompt, submittedPromptSha256: sha256(prompt), referenceImageCount: images.length, referenceImages,
        sourceFileName: source.fileName, sourceWidth: source.width, sourceHeight: source.height, sourceSha256: source.originalSha256,
        submittedSourceWidth: source.submittedWidth ?? source.width, submittedSourceHeight: source.submittedHeight ?? source.height,
        submittedSourceMimeType: source.submittedMimeType ?? source.mimeType, submittedSourceSizeBytes: source.submittedSizeBytes,
        submittedSourceSha256: source.submittedSha256, referenceFileName: reference?.fileName ?? null,
        referenceWidth: reference?.width ?? null, referenceHeight: reference?.height ?? null, referenceSha256: reference?.originalSha256 ?? null,
        submittedReferenceSha256: reference?.submittedSha256 ?? null, actualOutputWidth: native.width, actualOutputHeight: native.height,
        outputWidth: native.width, outputHeight: native.height, requestedSize: size, sizeMatched,
        nativeFormat: native.format, nativeSha256, outputConverted: delivery !== outputBytes, outputSha256 } },
    workflow: WORKFLOW };
}

export async function executeSceneCastBatch(prepared, { client, onProgress, imageCount = 1 }) {
  sceneCastImageCount(imageCount, prepared.length);
  const items = prepared.flatMap(item => Array.from({ length: imageCount }, (_, index) => ({
    ...item, key: item.modelKey, label: item.model.label, imageIndex: index + 1,
  })));
  const outcomes = await runGenerationJobBatch({ items, onProgress, execute: item => executeSceneCast(item, { client }) });
  return { ...(imageCount > 1 ? { imageCount } : {}), outputs: outcomes.map(({ index, status, value, reason }) => {
    const { modelKey, model, imageIndex } = items[index];
    const identity = { modelKey, model: model.id, modelLabel: model.label, ...(imageCount > 1 ? { index: imageIndex } : {}) };
    return status === "fulfilled"
      ? { ...identity, status: "success", result: value }
      : { ...identity, status: "failed", error: reason.message.slice(0, 1000) };
  }) };
}
