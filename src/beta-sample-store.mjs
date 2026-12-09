/**
 * [INPUT]: 依赖飞书记录/附件及 {id} 对象关联 CellValue、旧房/空房共享房型、参考图真实字节/MIME/尺寸/8MB与全景2:1校验和轻量预览，接收样本集 ID 和逐张样本上传
 * [OUTPUT]: 样本和附件读取、批量二次编辑原件复用，以及逐样本设置的版本与成员校验
 * [POS]: src 的 Beta 样本资产边界，被 beta-base.mjs 组合；缩略图复用短期索引与按附件版本缓存的 WebP
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { createImagePreviewDataUrl, decodeImageDataUrl } from "./image-artifact.mjs";
import { normalizeReferenceImage, normalizeReferenceImages, REFERENCE_IMAGE_POLICY } from "./reference-image.mjs";
import { normalizeEmptyRoomType, normalizeEmptyRoomTypeDetail, EMPTY_ROOM_TYPE_DETAIL_MAX_LENGTH } from "./empty-room-type.mjs";
import { betaBaseContractError } from "./beta-base-schema.mjs";
import { BETA_MASK_FILL_SETTINGS_FIELD, betaMaskFillSettingsMetadata, createBetaMaskFillSettingsStore } from "./beta-mask-fill-settings.mjs";
import { MASK_FILL_IMAGE_POLICY } from "../public/image-mask-fill-geometry.js";

const SET_FIELDS = ["样本集 ID", "名称", "功能", "状态", "样本数量", "说明"];
const SAMPLE_FIELDS = ["样本 ID", "样本集", "样本图", "提示词", "文件名", "状态", "空间类型", "其他空间类型"];
const FREE_IMAGE_SET_DESCRIPTION = "自由生图图片样本集";
const PREVIEW_INDEX_TTL_MS = 10_000;
const MAX_PREVIEW_INDEXES = 8;
const MAX_CACHED_PREVIEWS = 128;
const MASK_FILL_BATCH_SOURCE_CACHE_SIZE = 4;
const selectValue = (value) => Array.isArray(value) ? value[0] ?? null : value ?? null;
const links = (value) => Array.isArray(value) ? value.map((entry) => typeof entry === "string"
  ? entry : entry?.record_id || entry?.recordId || entry?.id).filter(Boolean) : [];
const types = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

function rememberBounded(cache, key, value, limit) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > limit) cache.delete(cache.keys().next().value);
}

// -------- 同批同样本的模型任务复用原件和进行中的读取，保留少量最近图像 --------
export function createBetaMaskFillSampleReader(loadSample) {
  const sources = new Map();
  return (item) => {
    const key = JSON.stringify([item.sampleId, item.sourceRecordId, item.sourceSetRecordId]);
    const pending = sources.get(key) || Promise.resolve().then(() => loadSample(item)).catch(error => {
      if (sources.get(key) === pending) sources.delete(key);
      throw error;
    });
    rememberBounded(sources, key, pending, MASK_FILL_BATCH_SOURCE_CACHE_SIZE);
    return pending;
  };
}

function inputError(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode, retryable: false });
}

export function normalizeBetaSampleImage(image, featureMode) {
  const normalized = normalizeReferenceImage(image);
  if (!normalized?.width || !normalized?.height) throw inputError("样本图内容或 MIME 类型无效");
  if (featureMode === "panoramaEnhancement" && normalized.width !== normalized.height * 2) {
    throw inputError(`全景图样本必须为 2:1 等距柱状投影图片（当前 ${normalized.width}x${normalized.height}）`);
  }
  if (featureMode === "imageMaskFill" && (normalized.size > MASK_FILL_IMAGE_POLICY.maxBytesPerImage
    || Math.max(normalized.width, normalized.height) > MASK_FILL_IMAGE_POLICY.maxInputEdge)) {
    throw inputError("二次编辑原图须在 6 MiB 内，单边最多 4096 px");
  }
  return { dataUrl: normalized.imageUrl, name: normalized.fileName, size: normalized.size,
    type: normalized.mimeType, width: normalized.width, height: normalized.height };
}

export function singleSharedImages(images, fieldName) {
  if (images == null) return [];
  return normalizeReferenceImages(images, {
    ...REFERENCE_IMAGE_POLICY, maxCount: 1, maxTotalBytes: REFERENCE_IMAGE_POLICY.maxBytesPerImage,
  })
    .map((image) => {
      if (!image.width || !image.height) throw inputError(`${fieldName}内容或 MIME 类型无效`);
      return { dataUrl: image.imageUrl, name: image.fileName, type: image.mimeType,
        size: image.size, width: image.width, height: image.height };
    });
}

export function normalizeBetaSampleSet(body, featureModes) {
  const featureMode = String(body.featureMode || "").trim();
  const name = String(body.name || "").trim();
  const { sampleType } = body;
  const samples = Array.isArray(body.samples) ? body.samples : [];
  if (!featureModes.includes(featureMode)) {
    throw inputError("样本集功能不受支持");
  }
  if (sampleType !== undefined && (featureMode !== "free" || sampleType !== "image")) throw inputError("样本集类型不受支持");
  if (!name || name.length > 80) throw inputError("样本集名称需要 1–80 个字符");
  return {
    featureMode,
    name,
    ...(sampleType ? { sampleType } : {}),
    samples: samples.map((sample, index) => {
      const prompt = String(sample?.prompt || "").trim();
      const image = sample?.image && typeof sample.image === "object" ? sample.image : null;
      if (featureMode === "free" && sampleType !== "image") {
        if (!prompt) throw inputError(`第 ${index + 1} 个样本缺少提示词`);
        return { image: null, prompt };
      }
      if (!image?.dataUrl || !["image/png", "image/jpeg", "image/webp"].includes(image.type)) {
        throw inputError(`第 ${index + 1} 个样本缺少有效图片`);
      }
      const roomType = normalizeEmptyRoomType(sample.roomType);
      const roomTypeDetail = roomType === "其他" ? normalizeEmptyRoomTypeDetail(sample.roomTypeDetail) : "";
      if (["emptyRoom", "roomRenovation"].includes(featureMode) && (!roomType || (roomType === "其他"
        && (!roomTypeDetail || roomTypeDetail.length > EMPTY_ROOM_TYPE_DETAIL_MAX_LENGTH)))) {
        throw inputError(`第 ${index + 1} 个样本需要有效房间类型；其他类型需填写 1–40 字详情`);
      }
      return {
        ...(["emptyRoom", "roomRenovation"].includes(featureMode) ? { roomType, roomTypeDetail } : {}),
        image: ["panoramaEnhancement", "styleTransfer", "imageMaskFill"].includes(featureMode) ? normalizeBetaSampleImage(image, featureMode) : {
          dataUrl: String(image.dataUrl),
          name: String(image.name || `sample-${index + 1}`).slice(0, 160),
          size: Number(image.size) || 0,
          type: image.type,
        },
        prompt,
      };
    }),
  };
}

export function normalizeSingleBetaSample(sample, { featureMode, sampleType }, featureModes) {
  const sampleId = String(sample.sampleId || "").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(sampleId)) throw inputError("样本 ID 无效");
  const normalized = normalizeBetaSampleSet({ featureMode, sampleType, name: "单样本", samples: [sample] }, featureModes).samples[0];
  return { ...normalized, sampleId, image: normalized.image ? normalizeBetaSampleImage(normalized.image, featureMode) : null };
}

export async function bindBatchSamples(batch, baseStore, { preserveInput = false } = {}) {
  if (!batch.sampleSetId) throw inputError("请选择已保存的飞书样本集");
  const set = await baseStore.getSampleSet(batch.sampleSetId);
  if (!set || set.status !== "可用") throw inputError("样本集不存在或尚未上传完成");
  const free = batch.featureMode === "free";
  const usesSampleImage = !free || set.sampleType === "image" || Boolean(batch.sharedPrompt && set.featureMode !== "free");
  if (free && usesSampleImage && !batch.sharedPrompt) throw inputError("自由生图图片样本集需要填写批次提示词");
  const samples = new Map(set.samples.map((sample) => [sample.sampleId, sample]));
  const sharedAssets = new Map();
  const sharedImages = (images, label) => {
    if (!images) return [];
    if (!sharedAssets.has(images)) sharedAssets.set(images, singleSharedImages(images, label));
    return sharedAssets.get(images);
  };
  for (const item of batch.items) {
    const sample = samples.get(item.sampleId);
    if (!sample) throw inputError("样本不属于所选样本集或尚未上传确认");
    if (preserveInput && ((item.sourceRecordId && item.sourceRecordId !== sample.recordId)
      || (item.sourceSetRecordId && item.sourceSetRecordId !== set.recordId))) throw inputError("原冻结样本关联已改变");
    if (free && preserveInput && item.usesSampleImage !== undefined && item.usesSampleImage !== usesSampleImage) {
      throw inputError("原冻结样本类型已改变");
    }
    if (free) item.usesSampleImage = usesSampleImage;
    if (usesSampleImage) {
      if (item.input.referenceImages?.length) throw inputError("图像样本请仅提交飞书样本 ID");
      if (!sample.image || !REFERENCE_IMAGE_POLICY.accept.includes(sample.image.type)) throw inputError("飞书样本缺少有效原图");
      if (Number(sample.image.size) > REFERENCE_IMAGE_POLICY.maxBytesPerImage) throw inputError("样本图不能超过 8MB");
      if (batch.featureMode === "imageMaskFill" && Number(sample.image.size) > MASK_FILL_IMAGE_POLICY.maxBytesPerImage) {
        throw inputError(`样本 ${sample.image.name || item.sampleId} 超过二次编辑原图的 6 MiB 上限`);
      }
    } else {
      const prompt = preserveInput ? item.input.prompt : sample.prompt;
      if (typeof prompt !== "string" || !prompt.trim()) throw inputError("自由生图需要含有效提示词的样本");
      if (!preserveInput && !batch.sharedPrompt) item.input.prompt = prompt.trim();
      item.input.referenceImages = sharedImages(item.input.referenceImages, "共用源图");
    }
    if (!preserveInput || free || batch.featureMode === "sceneCast") {
      item.caseId = sample.sampleId;
      item.sourceRecordId = sample.recordId;
      item.sourceSetRecordId = set.recordId;
    }
    if (preserveInput) continue;
    item.input.styleReferenceImages = sharedImages(item.input.styleReferenceImages, "风格参考图");
    if (batch.featureMode === "refinedModel") item.input.lightingReferenceImages = sharedImages(item.input.lightingReferenceImages, "光影参考图");
    if (["emptyRoom", "roomRenovation"].includes(batch.featureMode)) {
      const roomType = normalizeEmptyRoomType(item.input.roomType || sample.roomType);
      const roomTypeDetail = roomType === "其他" ? normalizeEmptyRoomTypeDetail(item.input.roomTypeDetail || sample.roomTypeDetail) : "";
      if (!roomType || (roomType === "其他" && (!roomTypeDetail || roomTypeDetail.length > EMPTY_ROOM_TYPE_DETAIL_MAX_LENGTH))) {
        throw inputError("每个设计样本需要有效房间类型；其他类型需填写 1–40 字详情");
      }
      Object.assign(item.input, { roomType, roomTypeDetail });
    }
  }
  return batch;
}

export function createBetaSampleStore({ config, run, featureLabels, createRecord, updateRecord,
  listRecords, getRecord, uploadAttachments }) {
  const settingsFields = config.maskFillSettingsFieldId ? [...SAMPLE_FIELDS, BETA_MASK_FILL_SETTINGS_FIELD] : SAMPLE_FIELDS;
  const locks = new Map();
  const previewIndexes = new Map();
  const previews = new Map();
  async function exclusive(setId, operation) {
    const previous = locks.get(setId) || Promise.resolve();
    const pending = previous.catch(() => {}).then(operation);
    locks.set(setId, pending);
    try { return await pending; }
    finally { if (locks.get(setId) === pending) locks.delete(setId); }
  }
  function setMetadata({ fields, recordId }) {
    const featureMode = Object.entries(featureLabels).find(([, label]) => label === selectValue(fields["功能"]))?.[0] || null;
    return {
      featureMode,
      ...(featureMode === "free" && fields["说明"] === FREE_IMAGE_SET_DESCRIPTION ? { sampleType: "image" } : {}),
      name: String(fields["名称"] || "").trim(), recordId,
      sampleCount: Number(fields["样本数量"]) || 0,
      sampleSetId: String(fields["样本集 ID"] || "").trim(), status: selectValue(fields["状态"]),
    };
  }
  async function sets() {
    const rows = await listRecords(run, config, config.sampleSetTableId, SET_FIELDS);
    return rows.map(setMetadata).filter((entry) => entry.sampleSetId);
  }
  async function findSet(setId, includeDraft = false) {
    return (await sets()).find((entry) => entry.sampleSetId === setId
      && (entry.status === "可用" || (includeDraft && !entry.status))) || null;
  }
  async function sampleRows(set, fields = SAMPLE_FIELDS) {
    return (await listRecords(run, config, config.sampleTableId, fields))
      .filter(({ fields }) => links(fields["样本集"]).includes(set.recordId));
  }
  function assertSettingsMember(row, sampleId, setRecordId) {
    if (!row || row.fields["样本 ID"] !== sampleId || selectValue(row.fields["状态"]) !== "可用"
      || !links(row.fields["样本集"]).includes(setRecordId)) {
      throw inputError("样本不属于所选样本集或尚未上传确认", 409);
    }
    if (!row.fields["样本图"]?.[0]?.file_token) throw inputError("飞书样本缺少原图", 409);
  }

  const maskFillSettings = createBetaMaskFillSettingsStore({ config, run, uploadAttachments, exclusive,
    async findSample(setId, sampleId) {
      const set = await findSet(setId);
      if (!set) throw inputError("样本集不存在或已归档", 404);
      const row = (await sampleRows(set, settingsFields)).find(({ fields }) => fields["样本 ID"] === sampleId);
      assertSettingsMember(row, sampleId, set.recordId);
      return { ...row, sampleId, setRecordId: set.recordId };
    },
    async refreshSample({ recordId, sampleId, setRecordId }) {
      const row = await getRecord(run, config, config.sampleTableId, recordId, settingsFields);
      assertSettingsMember(row, sampleId, setRecordId);
      return row;
    },
    async readOriginal(row) {
      return decodeImageDataUrl((await download(row, "imageMaskFill")).dataUrl);
    },
  });
  function indexPreviewRows(set, rows) {
    const bySampleId = new Map();
    for (const row of rows) {
      const id = row.fields["样本 ID"];
      if (!bySampleId.has(id)) bySampleId.set(id, row);
    }
    return { set, bySampleId };
  }
  function previewIndex(setId) {
    const cached = previewIndexes.get(setId);
    if (cached?.expiresAt > Date.now()) return cached.value;
    const entry = { expiresAt: Infinity };
    entry.value = (async () => {
      const set = await findSet(setId);
      if (!set) throw inputError("样本集不存在或已归档", 404);
      const index = indexPreviewRows(set, await sampleRows(set));
      entry.expiresAt = Date.now() + PREVIEW_INDEX_TTL_MS;
      return index;
    })().catch((error) => {
      if (previewIndexes.get(setId) === entry) previewIndexes.delete(setId);
      throw error;
    });
    rememberBounded(previewIndexes, setId, entry, MAX_PREVIEW_INDEXES);
    return entry.value;
  }
  function metadata(set, { fields, recordId }) {
    const attachment = Array.isArray(fields["样本图"]) ? fields["样本图"][0] : null;
    const sampleId = String(fields["样本 ID"] || "").trim();
    const maskFillSettings = betaMaskFillSettingsMetadata({ fields });
    return {
      sampleId, recordId, status: selectValue(fields["状态"]),
      prompt: String(fields["提示词"] || "").trim(),
      roomType: selectValue(fields["空间类型"]) || "",
      roomTypeDetail: String(fields["其他空间类型"] || "").trim(),
      ...(maskFillSettings ? { maskFillSettings } : {}),
      image: attachment?.file_token ? {
        name: String(fields["文件名"] || attachment.name || ""), size: Number(attachment.size) || 0,
        type: types[extname(attachment.name || fields["文件名"] || "").toLowerCase()] || "",
        previewUrl: `/api/beta/sample-sets/${encodeURIComponent(set.sampleSetId)}/samples/${encodeURIComponent(sampleId)}/image?v=${digest(attachment.file_token).slice(0, 16)}`,
      } : null,
    };
  }
  async function download(row, featureMode) {
    const attachment = row.fields["样本图"]?.[0];
    if (!attachment?.file_token) throw inputError("飞书样本缺少原图", 409);
    if (Number(attachment.size) > REFERENCE_IMAGE_POLICY.maxBytesPerImage) throw inputError("样本图不能超过 8MB", 409);
    const type = types[extname(attachment.name || "").toLowerCase()];
    if (!type) throw inputError("样本图仅支持 PNG、JPEG、WebP", 409);
    const directory = await mkdtemp(join(tmpdir(), "canvas-lab-beta-sample-"));
    const file = `sample${extname(attachment.name).toLowerCase()}`;
    try {
      await run(config, ["base", "+record-download-attachment", "--as", "user", "--base-token", config.baseToken,
        "--table-id", config.sampleTableId, "--record-id", row.recordId, "--file-token", attachment.file_token,
        "--output", file, "--overwrite", "--format", "json"], { cwd: directory });
      if ((await stat(join(directory, file))).size > REFERENCE_IMAGE_POLICY.maxBytesPerImage) {
        throw inputError("样本图不能超过 8MB", 409);
      }
      const bytes = await readFile(join(directory, file));
      return normalizeBetaSampleImage({ dataUrl: `data:${type};base64,${bytes.toString("base64")}`,
        type, size: Number(attachment.size), name: row.fields["文件名"] || attachment.name }, featureMode);
    } finally { await rm(directory, { force: true, recursive: true }); }
  }
  const store = {
    ...maskFillSettings,
    async listSampleSets() { return (await sets()).filter((entry) => entry.status === "可用"); },
    async getSampleSet(setId, { includeDraft = false } = {}) {
      const set = await findSet(setId, includeDraft);
      if (!set) {
        previewIndexes.delete(setId);
        return null;
      }
      const rows = await sampleRows(set, settingsFields);
      if (set.status === "可用") rememberBounded(previewIndexes, setId, {
        expiresAt: Date.now() + PREVIEW_INDEX_TTL_MS, value: indexPreviewRows(set, rows),
      }, MAX_PREVIEW_INDEXES);
      return { ...set, samples: rows.filter(({ fields }) => selectValue(fields["状态"]) === "可用")
        .map((row) => metadata(set, row)) };
    },
    async createSampleSet({ featureMode, name, samples = [], sampleType }) {
      const sampleSetId = `SET-${randomUUID().slice(0, 12).toUpperCase()}`;
      const description = featureMode === "free" && sampleType === "image" ? FREE_IMAGE_SET_DESCRIPTION : "";
      const recordId = await createRecord(run, config, {
        "样本集 ID": sampleSetId, "名称": name, "功能": featureLabels[featureMode], "状态": null, "样本数量": 0,
        ...(description ? { "说明": description } : {}),
      }, config.sampleSetTableId);
      // 飞书创建记录会把显式 null 填成字段默认值，创建后用更新清空并真实回读。
      await updateRecord(run, config, recordId, { "状态": null }, config.sampleSetTableId);
      const draft = await getRecord(run, config, config.sampleSetTableId, recordId, SET_FIELDS);
      if (selectValue(draft?.fields["状态"]) || draft?.fields["样本集 ID"] !== sampleSetId
        || draft?.fields["名称"] !== name || selectValue(draft?.fields["功能"]) !== featureLabels[featureMode]
        || Number(draft?.fields["样本数量"]) !== 0 || (description && draft?.fields["说明"] !== description)) {
        throw betaBaseContractError("飞书样本集草稿信息回读不一致");
      }
      const set = { featureMode, name, sampleSetId, recordId, sampleCount: 0, status: null, samples: [],
        ...(description ? { sampleType } : {}) };
      // 内部历史调用仍可组合逐张保存；HTTP 入口只接收无图片的草稿创建。
      for (const [index, sample] of samples.entries()) {
        await store.addSample(sampleSetId, { ...sample, sampleId: `${sampleSetId}-${String(index + 1).padStart(3, "0")}` });
      }
      return samples.length ? store.completeSampleSet(sampleSetId,
        samples.map((_, index) => `${sampleSetId}-${String(index + 1).padStart(3, "0")}`)) : set;
    },
    async addSample(setId, sample) {
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(String(sample.sampleId || ""))) throw inputError("样本 ID 无效");
      return exclusive(setId, async () => {
        const set = await findSet(setId, true);
        if (!set) throw inputError("样本集不存在或已归档", 404);
        if (set.status === "可用") throw inputError("已完成的样本集不能继续上传", 409);
        const image = sample.image ? normalizeBetaSampleImage(sample.image, set.featureMode) : null;
        if ((set.featureMode !== "free" || set.sampleType === "image") && !image) throw inputError("样本缺少有效图片");
        if (set.featureMode === "free" && set.sampleType !== "image" && image) throw inputError("文字样本集不能添加图片");
        const rows = await sampleRows(set);
        const row = rows.find(({ fields }) => fields["样本 ID"] === sample.sampleId);
        const fields = { "样本 ID": sample.sampleId, "样本集": [{ id: set.recordId }],
          "提示词": sample.prompt || "", "文件名": image?.name || "",
          ...(["emptyRoom", "roomRenovation"].includes(set.featureMode) ? { "空间类型": sample.roomType, "其他空间类型": sample.roomTypeDetail || "" } : {}) };
        const sameField = (field, value, actual) => field === "样本集"
          ? String(links(actual)) === String(links(value)) : String(actual ?? "") === String(value);
        if (selectValue(row?.fields["状态"]) === "可用" && Object.entries(fields)
          .some(([field, value]) => !sameField(field, value, row.fields[field]))) {
          throw inputError("样本 ID 已对应另一份内容，请保留原样本重试", 409);
        }
        const recordId = row?.recordId || await createRecord(run, config, { ...fields, "状态": null }, config.sampleTableId);
        if (!row) await updateRecord(run, config, recordId, { "状态": null }, config.sampleTableId);
        if (row?.fields["样本图"]?.[0]?.file_token) {
          const previous = await download(row, set.featureMode);
          if (!image || digest(decodeImageDataUrl(previous.dataUrl)) !== digest(decodeImageDataUrl(image.dataUrl))) {
            throw inputError("样本 ID 已对应另一张图片，请保留原样本重试", 409);
          }
        } else if (image) {
          const directory = await mkdtemp(join(tmpdir(), "canvas-lab-beta-library-"));
          const file = `${sample.sampleId}.${image.type === "image/jpeg" ? "jpg" : image.type.split("/")[1]}`;
          try {
            await writeFile(join(directory, file), decodeImageDataUrl(image.dataUrl));
            await uploadAttachments(run, config, recordId, config.sampleImageFieldId, [file], directory, config.sampleTableId);
          } finally { await rm(directory, { force: true, recursive: true }); }
        }
        await updateRecord(run, config, recordId, fields, config.sampleTableId);
        const saved = await getRecord(run, config, config.sampleTableId, recordId, SAMPLE_FIELDS);
        for (const [field, value] of Object.entries(fields)) {
          if (!sameField(field, value, saved?.fields[field])) throw betaBaseContractError(`飞书样本信息回读不一致：${field}`);
        }
        const attachment = saved?.fields["样本图"]?.[0];
        if (image && (!attachment?.file_token || Number(attachment.size) !== image.size)) {
          throw betaBaseContractError("飞书样本附件校验失败");
        }
        await updateRecord(run, config, recordId, { "状态": "可用" }, config.sampleTableId);
        const confirmed = await getRecord(run, config, config.sampleTableId, recordId, SAMPLE_FIELDS);
        if (selectValue(confirmed?.fields["状态"]) !== "可用") throw betaBaseContractError("飞书样本状态回读不一致");
        return metadata(set, confirmed);
      });
    },
    async completeSampleSet(setId, sampleIds) {
      return exclusive(setId, async () => {
        const set = await findSet(setId, true);
        if (!set) throw inputError("样本集不存在或已归档", 404);
        const rows = (await sampleRows(set)).filter(({ fields }) => selectValue(fields["状态"]) === "可用");
        const actualIds = rows.map(({ fields }) => String(fields["样本 ID"] || ""));
        if (!sampleIds.length || new Set(sampleIds).size !== sampleIds.length
          || actualIds.length !== sampleIds.length || sampleIds.some((id) => !actualIds.includes(id))) {
          throw inputError("样本集未全部上传确认，请重试剩余样本", 409);
        }
        if ((set.featureMode !== "free" || set.sampleType === "image")
          && rows.some(({ fields }) => !fields["样本图"]?.[0]?.file_token)) {
          throw inputError("样本集仍有缺少原图的样本", 409);
        }
        await updateRecord(run, config, set.recordId, { "状态": "可用", "样本数量": rows.length }, config.sampleSetTableId);
        const saved = await getRecord(run, config, config.sampleSetTableId, set.recordId, SET_FIELDS);
        if (selectValue(saved?.fields["状态"]) !== "可用" || Number(saved?.fields["样本数量"]) !== rows.length
          || setMetadata(saved).sampleType !== set.sampleType) {
          throw betaBaseContractError("飞书样本集完成信息回读不一致");
        }
        return store.getSampleSet(setId);
      });
    },
    async resolveSample(setId, sampleId, { recordId, sampleSetRecordId, targetFeatureMode } = {}) {
      const setRow = sampleSetRecordId
        ? await getRecord(run, config, config.sampleSetTableId, sampleSetRecordId, SET_FIELDS) : null;
      const set = setRow ? setMetadata(setRow) : await findSet(setId);
      if (!set || set.sampleSetId !== setId || set.status !== "可用") throw inputError("样本集不存在或已归档", 404);
      const targetMode = targetFeatureMode ?? set.featureMode;
      if (targetFeatureMode !== undefined && !Object.hasOwn(featureLabels, targetFeatureMode)) throw inputError("样本目标功能不受支持");
      const row = recordId ? await getRecord(run, config, config.sampleTableId, recordId, SAMPLE_FIELDS)
        : (await sampleRows(set)).find(({ fields }) => fields["样本 ID"] === sampleId);
      if (!row || row.fields["样本 ID"] !== sampleId || selectValue(row.fields["状态"]) !== "可用"
        || !links(row.fields["样本集"]).includes(set.recordId)) {
        throw inputError("样本不属于所选样本集或尚未上传确认", 409);
      }
      return { ...metadata(set, row), featureMode: set.featureMode,
        image: targetMode === "free" && set.featureMode === "free" && set.sampleType !== "image"
          ? null : await download(row, targetMode) };
    },
    async getSampleImage(setId, sampleId) {
      const { set, bySampleId } = await previewIndex(setId);
      const row = bySampleId.get(sampleId);
      if (!row || selectValue(row.fields["状态"]) !== "可用") {
        throw inputError("样本不属于所选样本集或尚未上传确认", 409);
      }
      if (set.featureMode === "free" && set.sampleType !== "image") throw inputError("此样本没有图片", 404);
      const attachment = row.fields["样本图"]?.[0];
      const key = JSON.stringify([row.recordId, set.featureMode, attachment?.file_token, attachment?.name, attachment?.size]);
      if (previews.has(key)) return previews.get(key);
      const pending = (async () => {
        const image = await download(row, set.featureMode);
        const preview = await createImagePreviewDataUrl(decodeImageDataUrl(image.dataUrl));
        const bytes = decodeImageDataUrl(preview);
        return { bytes, contentType: "image/webp", etag: `"${digest(bytes)}"` };
      })().catch((error) => {
        if (previews.get(key) === pending) previews.delete(key);
        throw error;
      });
      rememberBounded(previews, key, pending, MAX_CACHED_PREVIEWS);
      return pending;
    },
    async getSampleSource(setId, sampleId) {
      const { image } = await store.resolveSample(setId, sampleId, { targetFeatureMode: "imageMaskFill" });
      const bytes = decodeImageDataUrl(image.dataUrl);
      return { bytes, contentType: image.type, etag: `"${digest(bytes)}"` };
    },
  };
  return store;
}
