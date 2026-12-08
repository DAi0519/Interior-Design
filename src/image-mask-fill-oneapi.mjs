/**
 * [INPUT]: 依赖已解码主图、遮罩/选区/编号标注与参考用途、模型真源、sharp、产物读取与注入的OneAPI编辑客户端
 * [OUTPUT]: GPT编辑与Banana/Seedream双图标注的实际送模词、标记图、原生结果及尺寸
 * [POS]: src 的二次编辑OneAPI适配器，分流普通Responses、GPT后台Responses与Images edits
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import { MODEL_CONFIGS } from "./model-config.mjs";
import { loadImageBytes } from "./image-artifact.mjs";
import { MARK_EDIT_MODE, MARK_EDIT_VERSION, buildMarkEditPrompt, renderMarkGuide } from "./image-mark-edit.mjs";
import { MASK_FILL_GPT_OUTPUT_LIMITS, MASK_FILL_SELECTION_COLOR, maskFillGptOutputSize, maskFillGuideOutputSize, maskFillModel, maskFillReferencePurpose,
  normalizeMaskFillOperation, MASK_FILL_REMOVAL_PROMPT_VERSION } from "../public/image-mask-fill-geometry.js";

export const MASK_FILL_ONEAPI_VERSION = "2026-10-29.sunburst.16";
export const MASK_FILL_ONEAPI_MODEL = MODEL_CONFIGS.gptImage25Sunburst;
export const MASK_FILL_ONEAPI_LIMITS = Object.freeze({ ...MASK_FILL_GPT_OUTPUT_LIMITS, maxImageUrlCharacters: 20_971_520 });
const GUIDE_EDIT_MAX_OUTPUT_PIXELS = 32 * 1024 * 1024;
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const bytesOf = image => Buffer.from(image.imageUrl.split(",")[1], "base64");
const pngUrl = bytes => `data:image/png;base64,${bytes.toString("base64")}`;

export function sunburstMaskOutputSize(source, resolution = "1K", modelKey = "gptImage25Sunburst") {
  const model = MODEL_CONFIGS[modelKey];
  try { return maskFillModel(modelKey).annotationOnly
    ? maskFillGuideOutputSize(source, resolution, model)
    : maskFillGptOutputSize(source, resolution, model.sizes); }
  catch (error) { throw fail(error.message); }
}
export function sunburstMaskQuality(value, modelKey = "gptImage25Sunburst") {
  const { defaultQuality, qualityOptions } = MODEL_CONFIGS[modelKey];
  const quality = value === undefined ? defaultQuality : value;
  if (!qualityOptions.includes(quality)) throw fail(`GPT质量请选择${qualityOptions.join("、")}`);
  return quality;
}

export function sunburstMaskPrompt({ prompt, mode, mask, editRegion, fillReferencePurpose, maskFillOperation, annotations }) {
  const instruction = typeof prompt === "string" ? prompt.trim() : "";
  if (mode === MARK_EDIT_MODE.key) return buildMarkEditPrompt(instruction, annotations);
  const purpose = maskFillReferencePurpose(fillReferencePurpose, "gptImage25Sunburst", mode);
  if (normalizeMaskFillOperation(maskFillOperation, mode) === "remove") {
    if (!instruction) throw fail("局部消除指令不能为空");
    return instruction;
  }
  const referenceTarget = editRegion ? "the selected target in image 1"
    : mask ? "the target in the masked region of image 1"
    : purpose === "material" ? "the relevant surface in image 1" : "the relevant object in image 1";
  const referenceInstruction = purpose === "material"
    ? `Apply the material from image 2 to ${referenceTarget}. Preserve the target's original form, structure and position. Match the surface's scale, perspective, lighting and shadows, and preserve unrelated content.`
    : `Replace ${referenceTarget} with the corresponding object from image 2. Match image 1's scale, perspective and lighting, and preserve unrelated content.`;
  return [...(instruction ? [`User instruction: ${instruction}`] : []),
    editRegion ? "Image 1 is the image to edit. The temporary blue outline identifies the edit target. Edit this selected target and preserve unrelated content. The outline is a guide, not part of the scene or a hard boundary for editing. Keep the scene's composition, perspective and lighting consistent. Remove all blue guide marks from the final image."
    : mask ? "Edit image 1 only in the transparent area of the supplied mask. Preserve its composition, perspective, lighting and all protected areas."
    : mode === "reference" ? "Image 1 is the image to edit. Preserve the scene composition, perspective, lighting and unrelated content."
    : "Edit image 1 according to the user instruction. Preserve the scene composition, perspective, lighting and everything unrelated to the requested change.",
    ...(mode === "reference" ? [`${referenceInstruction} If additional instructions are provided, follow them. Do not copy unrelated content or background from image 2.`] : []),
    editRegion ? "Return one complete image without blue selection outlines, guide marks, labels or a collage."
      : "Return one complete image, without borders, labels or a collage."].join("\n");
}

export async function prepareSunburstMaskInput(validated) {
  const { source, mask, reference, maskExpand, editRegion, annotations } = validated;
  const model = maskFillModel(validated.modelKey || "gptImage25Sunburst");
  const target = sunburstMaskOutputSize(source, validated.outputResolution, model.key);
  const outputOptions = model.annotationOnly
    ? { response_format: "url" }
    : { quality: sunburstMaskQuality(validated.quality, model.key), response_format: "b64_json" };
  // -------- 源与mask同尺寸、同PNG；不把输出3840上限误用于输入 --------
  let sourceBytes = await sharp(bytesOf(source)).png().toBuffer();
  let editRegionPixels = null, regionAnnotation = null;
  if (editRegion) {
    const polygon = editRegion.type === "polygon";
    const points = polygon ? editRegion.points.map(point => ({
      x: Math.max(0, Math.min(source.width - 1, Math.round(point.x * source.width))),
      y: Math.max(0, Math.min(source.height - 1, Math.round(point.y * source.height))),
    })) : null;
    // -------- 归一化轮廓有面积，落到像素网格后仍可能合点或共线 --------
    if (polygon && points.reduce((area, point, index) => {
      const next = points[(index + 1) % points.length];
      return area + point.x * next.y - next.x * point.y;
    }, 0) === 0) throw fail("圈选区域太小或轮廓无效，请重新圈选");
    const left = polygon ? Math.min(...points.map(point => point.x)) : Math.floor(editRegion.x * source.width);
    const top = polygon ? Math.min(...points.map(point => point.y)) : Math.floor(editRegion.y * source.height);
    const right = polygon ? Math.max(...points.map(point => point.x))
      : Math.min(source.width, Math.ceil((editRegion.x + editRegion.width) * source.width));
    const bottom = polygon ? Math.max(...points.map(point => point.y))
      : Math.min(source.height, Math.ceil((editRegion.y + editRegion.height) * source.height));
    // -------- 多边形边界包含端点像素；描边沿真实轮廓，不替换为外接框 --------
    const width = right - left + (polygon ? 1 : 0), height = bottom - top + (polygon ? 1 : 0);
    if (width < 3 || height < 3) throw fail("框选区域太小，请重新框选");
    const strokeWidth = Math.min(width - 1, height - 1, Math.max(2, Math.min(8, Math.round(Math.min(source.width, source.height) / 320))));
    editRegionPixels = polygon ? { type: "polygon", points, bounds: { left, top, width, height } } : { left, top, width, height };
    regionAnnotation = { color: MASK_FILL_SELECTION_COLOR, strokeWidth,
      placement: polygon ? "centered-on-contour" : "inside-selection", ...(polygon ? { shape: "polygon" } : {}) };
    const shape = polygon ? `<polygon points="${points.map(point => `${point.x},${point.y}`).join(" ")}" stroke-linejoin="round"`
      : `<rect x="${left + strokeWidth / 2}" y="${top + strokeWidth / 2}" width="${width - strokeWidth}" height="${height - strokeWidth}"`;
    const outline = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${source.width}" height="${source.height}">${shape} fill="none" stroke="${regionAnnotation.color}" stroke-width="${strokeWidth}"/></svg>`);
    sourceBytes = await sharp(sourceBytes).composite([{ input: outline }]).png().toBuffer();
  }
  let editMask = null, maskBytes = null;
  if (mask) {
    const drawnMask = await sharp(bytesOf(mask)).toColourspace("srgb").removeAlpha().extractChannel("red").raw().toBuffer();
    let maskPipeline = sharp(drawnMask, { raw: { width: source.width, height: source.height, channels: 1 } });
    // -------- libvips形态学以前景黑色定义；erode收缩黑区即扩展白色编辑区 --------
    if (maskExpand) maskPipeline = maskPipeline.erode(maskExpand);
    editMask = await maskPipeline.toColourspace("b-w").raw().toBuffer();
    const protection = Buffer.from(editMask.map(value => 255 - value));
    maskBytes = await sharp({ create: { width: source.width, height: source.height, channels: 3, background: "#ffffff" } })
      .joinChannel(protection, { raw: { width: source.width, height: source.height, channels: 1 } }).png().toBuffer();
  }
  const referenceBytes = reference ? await sharp(bytesOf(reference)).png().toBuffer() : null;
  const guideBytes = annotations ? await renderMarkGuide(sourceBytes, source, annotations) : null;
  const secondaryImage = guideBytes || referenceBytes;
  const images = [sourceBytes, ...(secondaryImage ? [secondaryImage] : [])].map(bytes => ({ image_url: pngUrl(bytes) }));
  const maskUrl = maskBytes ? pngUrl(maskBytes) : null;
  if ([...images.map(image => image.image_url), ...(maskUrl ? [maskUrl] : [])].some(url => url.length > MASK_FILL_ONEAPI_LIMITS.maxImageUrlCharacters)) {
    throw fail("转换PNG后超过编辑接口单图20MiB的image_url字符限制，请减小图片文件");
  }
  return { sourceBytes, maskBytes, editMask, referenceBytes, guideBytes, target, editRegionPixels, regionAnnotation,
    request: { model: MODEL_CONFIGS[model.key].id, images, ...(maskUrl ? { mask: { image_url: maskUrl } } : {}),
      prompt: sunburstMaskPrompt(validated), size: `${target.width}x${target.height}`, ...outputOptions,
      n: 1, output_format: "png" } };
}

export async function executeSunburstMaskFill(validated, { imageClient, onProgress = () => {} }) {
  const fillReferencePurpose = maskFillReferencePurpose(validated.fillReferencePurpose, "gptImage25Sunburst", validated.mode);
  const maskFillOperation = normalizeMaskFillOperation(validated.maskFillOperation, validated.mode);
  const removalFields = maskFillOperation ? { maskFillOperation, removalPromptVersion: MASK_FILL_REMOVAL_PROMPT_VERSION } : {};
  const { label, annotationOnly } = maskFillModel(validated.modelKey || "gptImage25Sunburst");
  const method = annotationOnly ? "generateImage" : validated.mask ? "editImage" : "editImageAsync";
  if (typeof imageClient?.[method] !== "function") throw fail(`${label}编辑客户端尚未配置`, 409);
  const prepared = await prepareSunburstMaskInput(validated);
  const version = prepared.guideBytes ? MARK_EDIT_VERSION : MASK_FILL_ONEAPI_VERSION;
  const annotationFields = prepared.guideBytes ? { annotations: validated.annotations, annotationCount: validated.annotations.length } : {};
  const startedAt = Date.now();
  onProgress({ phase: "executing", message: `${label} 正在${prepared.guideBytes ? "编辑标注目标" : validated.editRegion ? "编辑圈选物体" : validated.mask ? "编辑遮罩区域" : "按指令编辑图片"}` });
  const generated = await imageClient[method](prepared.request, {
    ...(annotationOnly ? { preserveInputImages: true } : {}),
    onSubmitted({ id, status }) {
      onProgress({ phase: "executing", message: "GPT 编辑任务已提交，正在后台生成", upstreamResponseId: id, upstreamStatus: status });
    },
  });
  if (generated.images?.length !== 1) throw fail(`${label}没有返回唯一结果图片`, 502);
  const nativeBytes = await loadImageBytes(generated.images[0].url);
  const nativeImage = sharp(nativeBytes, { limitInputPixels: annotationOnly ? GUIDE_EDIT_MAX_OUTPUT_PIXELS : MASK_FILL_ONEAPI_LIMITS.maxOutputPixels });
  const native = await nativeImage.metadata();
  const allowedFormats = annotationOnly ? ["png", "jpeg"] : ["png"];
  if (!allowedFormats.includes(native.format) || (native.pages || 1) !== 1) {
    throw fail(`${label}实际返回不是有效的单帧${allowedFormats.join("或").toUpperCase()}图片`, 502);
  }
  const isMarkEdit = validated.mode === MARK_EDIT_MODE.key && Boolean(prepared.guideBytes);
  const outputSizeMismatch = native.width !== prepared.target.width || native.height !== prepared.target.height;
  if (outputSizeMismatch && !isMarkEdit) {
    throw fail(`Sunburst实际返回${native.width}×${native.height}，与请求${prepared.request.size}不一致`, 502);
  }
  if (isMarkEdit) {
    try { await nativeImage.stats(); }
    catch { throw fail(`${label}标注改图返回的${native.format.toUpperCase()}无法完整解码`, 502); }
  }
  const { source } = validated;
  const delivery = { width: native.width, height: native.height };
  // -------- 完整交付上游PNG原始字节；不按mask截取、不回贴、不重编码 --------
  const outputSha256 = digest(nativeBytes);
  const metadata = { provider: "oneapi", model: MODEL_CONFIGS[validated.modelKey || "gptImage25Sunburst"].id, version,
    prompt: prepared.request.prompt, sourcePrompt: validated.prompt, mode: validated.mode, quality: prepared.request.quality, ...removalFields,
    ...annotationFields, ...(prepared.guideBytes ? { submittedGuideSha256: digest(prepared.guideBytes) } : {}),
    ...(fillReferencePurpose ? { fillReferencePurpose } : {}),
    outputResolution: validated.outputResolution, protectedSourceResampled: false,
    sourceWidth: source.width, sourceHeight: source.height, sourceSha256: source.sha256,
    originalSourceWidth: validated.originalSource.width, originalSourceHeight: validated.originalSource.height,
    originalSourceSha256: source.originalSha256, sourceOriented: validated.sourceOriented,
    inputWidth: source.width, inputHeight: source.height, inputResized: false, inputFormat: "png",
    submittedSourceSha256: digest(prepared.sourceBytes), hasMask: Boolean(validated.mask),
    editRegion: validated.editRegion || null, editRegionPixels: prepared.editRegionPixels, regionAnnotation: prepared.regionAnnotation,
    submittedMaskSha256: prepared.maskBytes ? digest(prepared.maskBytes) : null,
    drawnMaskSha256: validated.mask?.sha256 || null, maskSha256: prepared.maskBytes ? digest(prepared.maskBytes) : null,
    maskConvention: prepared.maskBytes ? "alpha0-edit-alpha255-protect" : null,
    referenceWidth: validated.reference?.width || null, referenceHeight: validated.reference?.height || null,
    referenceSha256: prepared.referenceBytes ? digest(prepared.referenceBytes) : null,
    inferenceTier: validated.inferenceTier,
    requestedSize: prepared.request.size, ...(isMarkEdit ? { outputSizeMismatch } : {}),
    nativeOutputWidth: native.width, nativeOutputHeight: native.height,
    nativeOutputSha256: outputSha256, outputWidth: delivery.width, outputHeight: delivery.height,
    actualOutputWidth: delivery.width, actualOutputHeight: delivery.height, outputSha256,
    outputResized: false, protectedAreaComposited: false, postUpscaled: false, maskExpand: validated.maskExpand,
    requestId: generated.requestId || null, upstreamAsync: method === "editImageAsync", usageCost: generated.usageCost || null };
  const outputUrl = `data:image/${native.format};base64,${nativeBytes.toString("base64")}`;
  return { durationMs: Date.now() - startedAt, finalPrompt: prepared.request.prompt, images: [{ url: outputUrl, ...(isMarkEdit ? delivery : {}) }],
    request: { model: prepared.request.model, provider: "oneapi", quality: prepared.request.quality, outputFormat: native.format,
      outputResolution: validated.outputResolution, resolution: validated.outputResolution, ...removalFields, ...annotationFields,
      referenceImageCount: prepared.request.images.length, hasMask: Boolean(validated.mask), editRegion: validated.editRegion || null, maskFillMode: validated.mode, inferenceTier: validated.inferenceTier,
      ...(fillReferencePurpose ? { fillReferencePurpose } : {}),
      maskExpand: validated.maskExpand, requestedSize: prepared.request.size, size: `${delivery.width}x${delivery.height}`,
      ...(isMarkEdit ? { outputSizeMismatch } : {}), syncMode: "local-only" },
    sync: { generationId: null, status: "skipped" },
    upstream: { created: generated.created, outputFormat: native.format, transport: generated.transport, metadata,
      requestId: generated.requestId, usageCost: generated.usageCost || null },
    workflow: { key: annotationOnly ? "oneapi-guide-edit" : "sunburst-mask-fill", label, version, mode: validated.mode, ...removalFields,
      ...(fillReferencePurpose ? { fillReferencePurpose } : {}) },
    archiveMaskImage: prepared.maskBytes ? { imageUrl: pngUrl(prepared.maskBytes), mimeType: "image/png", fileName: "submitted-alpha-mask.png", size: prepared.maskBytes.length } : null,
    archiveBoxedSourceImage: prepared.guideBytes ? { imageUrl: prepared.request.images[1].image_url, mimeType: "image/png",
      fileName: "submitted-numbered-guide.png", size: prepared.guideBytes.length }
      : validated.editRegion ? { imageUrl: prepared.request.images[0].image_url, mimeType: "image/png",
        fileName: "submitted-boxed-source.png", size: prepared.sourceBytes.length } : null };
}
