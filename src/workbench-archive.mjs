/**
 * [INPUT]: 依赖主工作台逐图归档回执、飞书字段与附件读写、同步任务注册表及原件字节
 * [OUTPUT]: 提供按归档任务 ID 查重的后台同步，并校验字段、成品与输入附件的回读；失败可只重试归档
 * [POS]: src 的人物宠物、家具宣传图与旧房改造共享归档执行器，写入主工作台生成记录
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionForImageFormat, loadImageBytes } from "./image-artifact.mjs";
import { runLarkCli } from "./lark-cli.mjs";
import {
  actualImageSize, buildRecordFields, createRecord, LARK_SYNC_CONFIG, readVerifiedArchiveRecord,
  recordIdFrom, recordUrl, uploadAttachments, upsertRecord, verifyArchiveAttachments,
  verifyArchiveFields, verifyLarkSyncSchema, WORKBENCH_ARCHIVE_ID_FIELD, workbenchArchiveScope,
} from "./lark-sync.mjs";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function materializeAttachments(input, directory) {
  const resultBytes = await loadImageBytes(input.resultImage.url);
  const fields = {
    "结果图": [{
      filename: `result.${extensionForImageFormat(input.preview.outputFormat)}`,
      bytes: resultBytes, sha256: input.resultImage.sha256 || input.workflow.outputSha256,
    }],
  };
  for (const [field, images, prefix] of [
    ["参考图", input.referenceImages, "source"], ["风格参考图", input.styleReferenceImages, "reference"],
  ]) {
    if (!images?.length) continue;
    fields[field] = await Promise.all(images.map(async (image, index) => {
      const extension = extensionForImageFormat(image.mimeType.split("/")[1]);
      if (!/^[a-z0-9]+$/.test(extension)) throw new Error("归档附件格式无效");
      const bytes = await loadImageBytes(image.imageUrl);
      return { filename: `${prefix}-${index + 1}.${extension}`, bytes, sha256: image.sha256 };
    }));
  }
  const manifest = {};
  for (const [field, files] of Object.entries(fields)) {
    manifest[field] = [];
    for (const file of files) {
      const sha256 = digest(file.bytes);
      if (!file.bytes.length || file.sha256 && file.sha256 !== sha256) throw new Error(`归档附件与原件不一致：${field}`);
      await writeFile(join(directory, file.filename), file.bytes);
      manifest[field].push({ filename: file.filename, sha256, size: file.bytes.length });
    }
  }
  return { manifest, size: actualImageSize(resultBytes) };
}

async function findRecord(config, id, run) {
  const body = await run(config, ["base", "+record-list", "--as", "user", "--base-token", config.baseToken,
    "--table-id", config.tableId, "--field-id", WORKBENCH_ARCHIVE_ID_FIELD, "--filter-json",
    JSON.stringify({ logic: "and", conditions: [[WORKBENCH_ARCHIVE_ID_FIELD, "==", id]] }), "--limit", "2", "--format", "json"]);
  const data = body?.data;
  if (!Array.isArray(data?.record_id_list)) throw new Error("飞书归档查重未返回有效记录");
  if (data.has_more || data.record_id_list.length > 1) throw new Error("此任务存在重复归档，请核对飞书记录");
  return data.record_id_list[0] || null;
}

function attachmentVerifier(config, recordId, directory, run) {
  const verified = new Map();
  return async (field, attachment, file) => {
    const token = attachment.file_token;
    if (verified.get(token) === file.sha256) return;
    const output = `verify-${verified.size}.bin`;
    await run(config, ["base", "+record-download-attachment", "--as", "user", "--base-token", config.baseToken,
      "--table-id", config.tableId, "--record-id", recordId, "--file-token", token,
      "--output", output, "--overwrite", "--format", "json"], { cwd: directory });
    if (digest(await readFile(join(directory, output))) !== file.sha256) throw new Error(`飞书归档附件下载字节不符：${field}`);
    verified.set(token, file.sha256);
  };
}

async function uploadRemaining(config, recordId, current, manifest, fieldIds, directory, run, verifyFile) {
  for (const [field, files] of Object.entries(manifest)) {
    const existing = current[field] || [];
    verifyArchiveAttachments(current, { [field]: files.slice(0, existing.length) }, null, "工作台");
    for (const [position, attachment] of existing.entries()) await verifyFile(field, attachment, files[position]);
    const missing = files.slice(existing.length).map(({ filename }) => filename);
    await uploadAttachments(config, recordId, fieldIds[field], missing, directory, run);
  }
}

export async function syncWorkbenchArchive(input, config = LARK_SYNC_CONFIG, { run = runLarkCli } = {}) {
  let recordId = null;
  let verified = false;
  let directory = null;
  try {
    const { generationId } = input.workflow;
    if (!generationId) throw new Error("归档缺少任务 ID");
    const scope = workbenchArchiveScope(input.workflow);
    if (!scope) throw new Error("归档缺少工作台功能标识");
    if (!input.resultImage?.url) throw new Error("归档缺少成品图片");
    const schema = await verifyLarkSyncSchema(config, { scope, run });
    directory = await mkdtemp(join(tmpdir(), "canvas-workbench-archive-"));
    const { manifest, size } = await materializeAttachments(input, directory);
    const fields = { ...buildRecordFields({
      ...input, actualSize: size, workflow: { ...input.workflow, attachmentManifest: manifest },
    }), [WORKBENCH_ARCHIVE_ID_FIELD]: generationId };
    recordId = await findRecord(config, generationId, run);
    if (!recordId) recordId = recordIdFrom(await createRecord(config, fields, run));
    if (!recordId) throw new Error("飞书未返回记录 ID，下次同步将按任务 ID 核对");

    const initial = await readVerifiedArchiveRecord(config, recordId, run, "工作台");
    verifyArchiveFields(initial, fields, "工作台");
    verified = true;
    const verifyFile = attachmentVerifier(config, recordId, directory, run);
    await uploadRemaining(config, recordId, initial, manifest, schema.attachmentFieldIds, directory, run, verifyFile);
    const uploaded = await readVerifiedArchiveRecord(config, recordId, run, "工作台");
    const identities = verifyArchiveAttachments(uploaded, manifest, null, "工作台");
    for (const [field, files] of Object.entries(manifest)) {
      for (const [index, file] of files.entries()) await verifyFile(field, uploaded[field][index], file);
    }
    const completed = { "状态": "成功", "错误信息": null };
    await upsertRecord(config, completed, recordId, run);
    const final = await readVerifiedArchiveRecord(config, recordId, run, "工作台");
    verifyArchiveFields(final, { ...fields, ...completed }, "工作台");
    verifyArchiveAttachments(final, manifest, identities, "工作台");
    return { ok: true, recordId, recordUrl: recordUrl(config, recordId) };
  } catch (error) {
    const message = String(error?.message || "飞书同步失败").slice(0, 700);
    if (verified) {
      try { await upsertRecord(config, { "状态": "同步失败", "错误信息": message }, recordId, run); }
      catch { /* ---- 保留原始同步错误，按任务 ID 续传 ---- */ }
    }
    return { ok: false, error: message, recordId, recordUrl: recordId ? recordUrl(config, recordId) : null };
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true });
  }
}

export function createWorkbenchArchiveScheduler(syncJobs, syncArchive = syncWorkbenchArchive) {
  let queue = Promise.resolve();
  return (input) => {
    const generationId = input.generationId || randomUUID();
    const archive = { ...input, workflow: { ...input.workflow, generationId } };
    return syncJobs.enqueue(generationId, () => {
      const operation = queue.then(() => syncArchive(archive));
      queue = operation.catch(() => {});
      return operation;
    }, { retryable: true });
  };
}
