/**
 * [INPUT]: 依赖 Beta 样本原图与附件元数据、二次编辑请求校验及飞书附件读写
 * [OUTPUT]: 提供逐样本各编辑方式的附件快照、旧稿恢复、公开版本摘要、冲突校验及写入回读
 * [POS]: src 的 Beta 样本设置持久化边界，在现有附件字段独立保存各方式草稿和可运行参数
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { MASK_FILL_MODELS, normalizeMaskFillEditRegion } from "../public/image-mask-fill-geometry.js";
import { downloadBetaAttachment, removeBetaAttachments } from "./beta-base-attachments.mjs";
import { assertBetaMaskFillSharedEdits, normalizeBetaMaskFillInput } from "./beta-mask-fill.mjs";

export const BETA_MASK_FILL_SETTINGS_FIELD = "二次编辑设置";
const SUPPORTED_MODES = new Set(["prompt", "reference", "remove", "annotations"]);
const DRAWING_TOOLS = new Set(["brush", "erase", "box", "lasso"]);
const MODEL_KEYS = new Set(MASK_FILL_MODELS.map(({ key }) => key));
const LEGACY_SETTINGS_FILE = /^mask-fill-v1-([0-9a-f]{16})-[0-9a-f]{16}(?:-([A-Za-z0-9]+(?:\+[A-Za-z0-9]+)*))?\.json$/;
const SETTINGS_FILE = /^mask-fill-v2-([0-9a-f]{16})-[0-9a-f]{16}-(prompt|reference|remove|annotations)(?:-([A-Za-z0-9]+(?:\+[A-Za-z0-9]+)*))?\.json$/;
const MAX_SETTINGS_BYTES = 24 * 1024 * 1024;
const digest = value => createHash("sha256").update(value).digest("hex");
const object = value => value && typeof value === "object" && !Array.isArray(value);
const issue = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

function conflict() {
  return issue("二次编辑设置已改变，请重新打开样本后再保存", 409);
}

function uniqueAsset(first, next, label) {
  if (next == null) return first;
  if (!object(next) || typeof next.dataUrl !== "string" || (first && first.dataUrl !== next.dataUrl)) {
    throw issue(`同一张样本的${label}必须一致`);
  }
  return first || next;
}

function checkDrawing(drawing) {
  if (!object(drawing) || !DRAWING_TOOLS.has(drawing.tool) || !Array.isArray(drawing.strokes)
    || !Array.isArray(drawing.boxHistory) || !Array.isArray(drawing.lassoHistory)
    || !drawing.strokes.every(stroke => object(stroke) && ["brush", "erase"].includes(stroke.tool)
      && Number.isFinite(stroke.size) && stroke.size > 0 && Array.isArray(stroke.points) && stroke.points.length > 0
      && stroke.points.every(point => object(point) && [point.x, point.y].every(value => Number.isFinite(value) && value >= 0)))) {
    throw issue("二次编辑草稿的画笔或选区记录无效");
  }
  try {
    if (!drawing.boxHistory.every(region => normalizeMaskFillEditRegion(region)?.type !== "polygon" && region)
      || !drawing.lassoHistory.every(region => normalizeMaskFillEditRegion(region)?.type === "polygon")) throw new Error();
  } catch { throw issue("二次编辑草稿的框选或圈选记录无效"); }
}

function normalizeSettings(value, sampleId) {
  if (!object(value) || typeof value.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(value.sha256)) {
    throw issue("二次编辑设置缺少有效的样本原图摘要");
  }
  const { draft, sha256 } = value;
  if (!object(draft) || !SUPPORTED_MODES.has(draft.selectedMode) || typeof draft.prompt !== "string"
    || !MODEL_KEYS.has(draft.modelKey) || !Array.isArray(draft.references) || draft.references.length > 1
    || (draft.annotationDraft !== undefined && !object(draft.annotationDraft))) throw issue("二次编辑草稿格式无效");
  checkDrawing(draft.drawing);
  if (!object(value.modelKeysByMode) || !Array.isArray(value.inputs) || value.inputs.length > MODEL_KEYS.size
    || (value.assets !== undefined && !object(value.assets))) throw issue("二次编辑模型设置格式无效");
  const modelKeysByMode = Object.fromEntries(Object.entries(value.modelKeysByMode).map(([mode, keys]) => {
    if (!SUPPORTED_MODES.has(mode) || !Array.isArray(keys) || new Set(keys).size !== keys.length
      || keys.some(key => !MODEL_KEYS.has(key))) throw issue("二次编辑模式或模型选择无效");
    return [mode, keys];
  }));
  let maskImage = uniqueAsset(undefined, value.assets?.maskImage, "遮罩");
  const draftReference = uniqueAsset(undefined, draft.references[0], "编辑参考图");
  let fillReferenceImage = uniqueAsset(draftReference, value.assets?.fillReferenceImage, "编辑参考图");
  for (const input of value.inputs) {
    if (!object(input)) throw issue("二次编辑模型设置格式无效");
    maskImage = uniqueAsset(maskImage, input.maskImage, "遮罩");
    fillReferenceImage = uniqueAsset(fillReferenceImage, input.fillReferenceImage, "编辑参考图");
  }
  const expectedMode = draft.selectedMode === "remove" ? "prompt" : draft.selectedMode;
  const expectedOperation = draft.selectedMode === "remove" ? "remove" : undefined;
  if ((expectedMode === "annotations" && maskImage) || (expectedMode !== "reference"
    && (value.assets?.fillReferenceImage != null || value.inputs.some(input => input.fillReferenceImage != null)))) {
    throw issue("所选模式不接收遮罩或编辑参考图");
  }
  const runs = value.inputs.map(input => {
    if (input.maskFillMode !== expectedMode || input.maskFillOperation !== expectedOperation
      || (input.expectedSourceSha256 !== undefined && input.expectedSourceSha256 !== sha256)) {
      throw issue("二次编辑出图设置与草稿模式或样本原图不一致");
    }
    return normalizeBetaMaskFillInput({ ...input, expectedSourceSha256: sha256, maskImage,
      fillReferenceImage: expectedMode === "reference" ? fillReferenceImage : undefined });
  });
  assertBetaMaskFillSharedEdits(runs.map(input => ({ sampleId, input })));
  const inputs = runs.map(({ maskImage: _mask, fillReferenceImage: _reference, ...input }) => input);
  const seen = new Set(inputs.map(input => input.modelKey));
  if (inputs.length) {
    const keys = modelKeysByMode[draft.selectedMode] ?? [...seen];
    if (keys.length !== seen.size || keys.some(key => !seen.has(key))) throw issue("二次编辑出图设置与已选模型不一致");
    modelKeysByMode[draft.selectedMode] = keys;
  }
  const assets = { ...(maskImage && expectedMode !== "annotations" ? { maskImage } : {}),
    ...(fillReferenceImage && !draft.references[0] && expectedMode === "reference" ? { fillReferenceImage } : {}) };
  return { draft, modelKeysByMode, inputs, sha256, ...(Object.keys(assets).length ? { assets } : {}) };
}

const sourceToken = row => row.fields["样本图"]?.[0]?.file_token;
const sourceVersion = row => sourceToken(row) ? digest(sourceToken(row)).slice(0, 16) : "";

function attachments(row) {
  const files = row.fields[BETA_MASK_FILL_SETTINGS_FIELD];
  if (!Array.isArray(files)) return [];
  const source = sourceVersion(row);
  return files.flatMap(file => {
    const name = String(file?.name || "");
    const current = name.match(SETTINGS_FILE);
    const legacy = current ? null : name.match(LEGACY_SETTINGS_FILE);
    if (!file?.file_token || (current?.[1] ?? legacy?.[1]) !== source) return [];
    return [{ ...file, revision: digest(file.file_token), mode: current?.[2], modelKeys: (current?.[3] ?? legacy?.[2])?.split("+") ?? [] }];
  });
}

export function betaMaskFillSettingsMetadata(row) {
  const current = attachments(row).at(-1);
  return current ? { revision: current.revision, modelKeys: current.modelKeys } : null;
}

export function createBetaMaskFillSettingsStore({ config, run, findSample, refreshSample, readOriginal, exclusive, uploadAttachments }) {
  function requireField() {
    if (!config.maskFillSettingsFieldId) throw issue("当前 Beta 样本表未配置二次编辑设置附件字段", 409);
  }

  async function read(row, file, directory) {
    const size = Number(file.size);
    if (!Number.isInteger(size) || size < 1 || size > MAX_SETTINGS_BYTES) throw issue("已保存的二次编辑设置大小无效", 409);
    const bytes = await downloadBetaAttachment(run, config, row.recordId, file.file_token, "settings.json", directory, config.sampleTableId, size);
    try {
      if (bytes.length !== size) throw new Error("附件大小与回读不一致");
      const settings = normalizeSettings(JSON.parse(bytes.toString("utf8")), row.fields["样本 ID"]);
      if ((file.mode && settings.draft.selectedMode !== file.mode)
        || JSON.stringify(file.modelKeys) !== JSON.stringify(settings.inputs.map(input => input.modelKey))) throw new Error("附件摘要与配置不一致");
      return { settings, bytes };
    } catch { throw issue("已保存的二次编辑设置无法核验，请检查样本附件", 409); }
  }

  async function readSnapshots(row, files, directory, { skipMode } = {}) {
    const snapshots = new Map();
    let legacy;
    for (const file of files.slice().reverse()) {
      if (file.mode ? file.mode === skipMode || snapshots.has(file.mode) : legacy) continue;
      const { settings } = await read(row, file, directory);
      const { selectedMode } = settings.draft;
      if (!file.mode) legacy = { file, settings };
      if (selectedMode !== skipMode && !snapshots.has(selectedMode)) snapshots.set(selectedMode, { file, settings });
    }
    return { snapshots, legacy };
  }

  function assertSource(snapshots, sha256) {
    if ([...snapshots.values()].some(({ settings }) => settings.sha256 !== sha256)) {
      throw issue("已保存的二次编辑设置与样本原图不一致", 409);
    }
  }

  function response({ file, settings }, snapshots) {
    const savedByMode = Object.fromEntries([...snapshots].filter(([mode]) => mode !== settings.draft.selectedMode)
      .map(([mode, saved]) => [mode, saved.settings]));
    return { settings: { ...settings, ...(Object.keys(savedByMode).length ? { savedByMode } : {}) }, revision: file.revision };
  }

  async function remove(row, files) {
    await removeBetaAttachments(run, config, row.recordId, config.maskFillSettingsFieldId,
      files.map(file => file.file_token), config.sampleTableId);
  }

  return {
    async getSampleMaskFillSettings(setId, sampleId) {
      requireField();
      const row = await findSample(setId, sampleId);
      const files = attachments(row);
      if (!files.length) return { settings: null, revision: null };
      const directory = await mkdtemp(join(tmpdir(), "canvas-lab-beta-edit-"));
      try {
        const { snapshots } = await readSnapshots(row, files, directory);
        const latest = snapshots.values().next().value;
        assertSource(snapshots, latest.settings.sha256);
        return response(latest, snapshots);
      } finally { await rm(directory, { force: true, recursive: true }); }
    },

    async putSampleMaskFillSettings(setId, sampleId, payload) {
      requireField();
      if (!object(payload) || !(payload.expectedRevision === null || typeof payload.expectedRevision === "string"
        && /^[0-9a-f]{64}$/.test(payload.expectedRevision))) throw issue("请提供本次编辑的设置版本");
      const settings = normalizeSettings(payload.settings, sampleId);
      const { selectedMode } = settings.draft;
      const bytes = Buffer.from(JSON.stringify(settings));
      if (bytes.length > MAX_SETTINGS_BYTES) throw issue("二次编辑设置附件不能超过 24 MiB", 413);
      const { expectedRevision } = payload;

      return exclusive(setId, async () => {
        const row = await findSample(setId, sampleId);
        if ((attachments(row).at(-1)?.revision ?? null) !== expectedRevision) throw conflict();
        if (digest(await readOriginal(row)) !== settings.sha256) throw issue("样本原图已改变，请重新载入并确认编辑区域", 409);
        const current = await refreshSample(row);
        const previous = attachments(current);
        if (sourceToken(current) !== sourceToken(row) || (previous.at(-1)?.revision ?? null) !== expectedRevision) throw conflict();
        const oldTokens = new Set(previous.map(file => file.file_token));
        const modelKeys = settings.inputs.map(input => input.modelKey);
        const modelSuffix = modelKeys.length ? `-${modelKeys.join("+")}` : "";
        const fileName = `mask-fill-v2-${sourceVersion(row)}-${randomBytes(8).toString("hex")}-${selectedMode}${modelSuffix}.json`;
        const directory = await mkdtemp(join(tmpdir(), "canvas-lab-beta-edit-"));
        let uploaded;
        let otherModes, superseded;
        try {
          const { snapshots, legacy } = await readSnapshots(current, previous, directory, { skipMode: selectedMode });
          assertSource(snapshots, settings.sha256);
          otherModes = snapshots;
          superseded = previous.filter(file => file.mode === selectedMode || !file.mode && legacy?.settings.draft.selectedMode === selectedMode);
          await writeFile(join(directory, fileName), bytes);
          let uploadError;
          try { await uploadAttachments(run, config, row.recordId, config.maskFillSettingsFieldId, [fileName], directory, config.sampleTableId); }
          catch (error) { uploadError = error; }
          let saved, files;
          for (const delay of [0, 100, 250, 500]) {
            if (delay) await wait(delay);
            saved = await refreshSample(row);
            files = attachments(saved);
            uploaded = files.find(file => file.name === fileName);
            if (uploaded || sourceToken(saved) !== sourceToken(row)) break;
          }
          if (sourceToken(saved) !== sourceToken(row)) throw conflict();
          if (!uploaded) throw uploadError || issue("飞书未回读到新保存的二次编辑设置，请重试", 502);
          if (files.some(file => !oldTokens.has(file.file_token) && file.file_token !== uploaded.file_token)
            || files.at(-1).file_token !== uploaded.file_token) throw conflict();
          const verified = await read(saved, uploaded, directory);
          if (!bytes.equals(verified.bytes)) throw issue("飞书二次编辑设置附件内容回读不一致", 502);
        } catch (error) {
          if (uploaded) await remove(row, [uploaded]).catch(() => {});
          throw error;
        } finally { await rm(directory, { force: true, recursive: true }); }
        // -------- 新版本确认后只清理原图当前方式的旧版本 --------
        await remove(row, superseded).catch(() => {});
        return response({ file: uploaded, settings }, otherModes);
      });
    },
  };
}
