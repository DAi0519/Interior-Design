/**
 * [INPUT]: 依赖真实 PNG/JPEG、Beta Store 与二次编辑生成服务，注入模型和飞书 CLI 替身
 * [OUTPUT]: 验证主图、辅助附件、实际指令/请求和成品尺寸的逐条归档、冷恢复及原件篡改阻断
 * [POS]: test 的 Beta 二次编辑离线归档验证，不访问模型或飞书
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { BETA_BASE_CONFIG, buildBetaRunFields, captureBetaGenerationArchive, createBetaBaseStore } from "../src/beta-base.mjs";
import { IMAGE_MASK_FILL_ARCHIVE_MODEL_LABEL } from "../src/image-mask-fill-archive.mjs";
import { executeImageMaskFill } from "../src/image-mask-fill-service.mjs";
import { MODEL_CONFIGS } from "../src/model-config.mjs";

const offlineConfig = { ...BETA_BASE_CONFIG, cliPath: "/__canvas_lab_beta_mask_archive_no_real_cli__" };
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const imageUrl = (bytes, subtype) => `data:image/${subtype};base64,${bytes.toString("base64")}`;
const imageBytes = (width, height, background, format = "png") =>
  sharp({ create: { width, height, channels: 3, background } })[format]().toBuffer();
const descriptor = (bytes, name) => ({ dataUrl: imageUrl(bytes, "png"), type: "image/png", name, size: bytes.length });

function archiveFixture() {
  const recordId = "rec-beta-mask-fill";
  const fields = {};
  const attachments = new Map();
  const store = () => createBetaBaseStore({ config: offlineConfig, async run(config, args, { cwd } = {}) {
    const flag = key => args[args.indexOf(key) + 1];
    assert.equal(flag("--table-id"), config.tableId);
    if (args.includes("+record-batch-create")) {
      const body = JSON.parse(flag("--json"));
      Object.assign(fields, Object.fromEntries(body.fields.map((name, index) => [name, body.rows[0][index]])));
      return { ok: true, data: { record_id_list: [recordId] } };
    }
    if (args.includes("+record-upsert")) Object.assign(fields, JSON.parse(flag("--json")));
    if (args.includes("+record-upload-attachment")) {
      const column = { [config.inputFieldId]: "输入图", [config.styleReferenceFieldId]: "风格参考图", [config.resultFieldId]: "结果图" };
      const fieldName = column[flag("--field-id")];
      const names = args.flatMap((argument, index) => argument === "--file" ? [args[index + 1]] : []);
      fields[fieldName] = await Promise.all(names.map(async (name, index) => {
        const bytes = await readFile(join(cwd, name));
        const token = `${fieldName}-${index}`;
        attachments.set(token, bytes);
        return { file_token: token, name, size: bytes.length };
      }));
    }
    if (args.includes("+record-download-attachment")) await writeFile(join(cwd, flag("--output")), attachments.get(flag("--file-token")));
    if (args.includes("+record-get") || args.includes("+record-list")) {
      return { ok: true, data: { fields: Object.keys(fields), data: [Object.values(fields)], record_id_list: [recordId] } };
    }
    return { ok: true, data: {} };
  } });
  return { attachments, fields, recordId, store };
}

function betaRun(input) {
  return { batchId: "BETA-mask-edit-contract", featureMode: "imageMaskFill", testTime: "2026-12-07 09:30:00",
    item: { runId: "RUN-beta-mask-edit", caseId: "样本-1", input } };
}

test("Beta 标注改图归档记录真实送模词、编号、请求和原生成品尺寸并校验冷恢复原件", async () => {
  const original = await imageBytes(80, 64, "#e28367");
  const native = await imageBytes(112, 72, "#6934ba", "jpeg");
  const modelKey = "banana21";
  const annotations = [{ number: 4, selection: { type: "point", x: 0.5, y: 0.5 }, label: "吊灯", description: "换成纸灯" }];
  const input = { modelKey, maskFillModel: modelKey, maskFillMode: "annotations", outputResolution: "2K", inferenceTier: "2k", maskExpand: 0,
    referenceImages: [descriptor(original, "room.png")], prompt: "保留朝向", annotations, expectedSourceSha256: sha256(original) };
  const batch = betaRun(input);
  const { fields, attachments, recordId, store } = archiveFixture();
  const baseStore = store();
  await baseStore.beginRun(batch);
  assert.equal(fields["功能"], "二次编辑");
  assert.equal(fields["出图模型"], MODEL_CONFIGS[modelKey].label);
  assert.equal(fields["输入文本"], input.prompt);
  assert.deepEqual(JSON.parse(fields["配置快照"]).annotations, annotations);
  assert.deepEqual(attachments.get("输入图-0"), original);
  let paidRequest;
  const result = await executeImageMaskFill(input, {
    imageClient: { async generateImage(request) {
      paidRequest = request;
      return { images: [{ url: imageUrl(native, "jpeg") }], transport: "responses", usageCost: { costUsd: 0.016 } };
    } }, getOneApiModels: async () => [{ id: MODEL_CONFIGS[modelKey].id }],
    verifySyncContract: async () => {}, scheduleSync: captureBetaGenerationArchive,
  });
  await baseStore.completeRun(recordId, { ...result, durationMs: 134 });
  const { workflow, outputFormat, actualOutputFormat } = JSON.parse(fields["生成参数"]);
  assert.equal(paidRequest.images.length, 2);
  assert.equal(fields["最终 Prompt"], paidRequest.prompt);
  assert.deepEqual(workflow.annotations, annotations);
  assert.equal(workflow.submittedGuideSha256, sha256(Buffer.from(paidRequest.images[1].image_url.split(",")[1], "base64")));
  assert.equal(workflow.requestedSize, paidRequest.size);
  assert.notEqual(workflow.requestedSize, fields["尺寸"]);
  assert.equal(fields["尺寸"], "112x72");
  assert.equal(outputFormat, "jpeg");
  assert.equal(actualOutputFormat, "jpeg");
  assert.equal(fields["费用（USD）"], 0.016);
  assert.deepEqual(attachments.get("结果图-0"), native);
  assert.match(fields["结果图"][0].name, /\.jpe?g$/);
  assert.equal((await store().recoverRun(batch)).runId, batch.item.runId);

  const altered = Buffer.from(original);
  altered[0] ^= 1;
  attachments.set("输入图-0", altered);
  await assert.rejects(store().recoverRun(batch), /二次编辑主图.*SHA-256/);
  attachments.set("输入图-0", original);
  workflow.annotations[0].description = "归档内容漂移";
  const parameters = JSON.parse(fields["生成参数"]);
  fields["生成参数"] = JSON.stringify({ ...parameters, workflow });
  await assert.rejects(store().recoverRun(batch), /标注改图实际编号、说明/);
});

test("Beta 参考图编辑在既有附图区保留原始遮罩与编辑参考图，实际回执区分送模遮罩", async () => {
  const [original, mask, reference] = await Promise.all([
    imageBytes(80, 64, "#e28367"), imageBytes(80, 64, "#ffffff"), imageBytes(44, 32, "#6934ba"),
  ]);
  const modelKey = "gptImage25Sunburst";
  const input = { modelKey, maskFillModel: modelKey, maskFillMode: "reference", outputResolution: "1K", inferenceTier: "1k", quality: "medium",
    prompt: "仅更换椅子", fillReferencePurpose: "object", maskExpand: 3, referenceImages: [descriptor(original, "room.png")],
    maskImage: descriptor(mask, "mask.png"), fillReferenceImage: descriptor(reference, "chair.png") };
  const batch = betaRun(input);
  const { fields, attachments, recordId, store } = archiveFixture();
  const baseStore = store();
  await baseStore.beginRun(batch);
  const snapshot = JSON.parse(fields["配置快照"]);
  assert.deepEqual(snapshot.maskFillAttachmentRoles, ["drawn-mask", "edit-reference"]);
  assert.doesNotMatch(fields["配置快照"], /base64/);
  assert.deepEqual(attachments.get("风格参考图-0"), mask);
  assert.deepEqual(attachments.get("风格参考图-1"), reference);
  const result = await executeImageMaskFill(input, {
    imageClient: { async editImage(request) {
      const [width, height] = request.size.split("x").map(Number);
      return { images: [{ url: imageUrl(await imageBytes(width, height, "#5544aa"), "png") }], transport: "images-edits" };
    } }, getOneApiModels: async () => [{ id: MODEL_CONFIGS[modelKey].id }],
    verifySyncContract: async () => {}, scheduleSync: captureBetaGenerationArchive,
  });
  await baseStore.completeRun(recordId, { ...result, durationMs: 134 });
  const { workflow } = JSON.parse(fields["生成参数"]);
  assert.equal(workflow.originalReferenceSha256, sha256(reference));
  assert.equal(workflow.drawnMaskSha256, sha256(mask));
  assert.notEqual(workflow.submittedMaskSha256, workflow.drawnMaskSha256);
  assert.equal((await store().recoverRun(batch)).runId, batch.item.runId);
  assert.equal(buildBetaRunFields(betaRun({ ...input, modelKey: "flux2Klein", maskFillModel: "flux2Klein" }))["出图模型"], IMAGE_MASK_FILL_ARCHIVE_MODEL_LABEL);
  assert.equal(buildBetaRunFields(betaRun({ ...input, modelKey: "qwenImageEdit2511", maskFillModel: "qwenImageEdit2511" }))["出图模型"], "Qwen Image Edit 2511");
});
