/**
 * [INPUT]: 依赖主工作台归档执行器、同步注册表、真实图片字节及飞书 CLI 替身
 * [OUTPUT]: 验证逐图字段和附件回读、部分上传续传、归档范围拒绝及同任务 ID 重试
 * [POS]: test 的主工作台生成记录归档合同，无真实飞书写入或模型调用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import test from "node:test";
import sharp from "sharp";
import { publicAgentModelCatalog } from "../src/agent-model-config.mjs";
import { EMPTY_ROOM_TYPES } from "../src/empty-room-type.mjs";
import { MULTI_ANGLE_ARCHIVE_FIELDS, MULTI_ANGLE_ARCHIVE_MODEL_LABELS, MULTI_ANGLE_FRAMING_LABELS } from "../src/image-multi-angle-archive.mjs";
import { IMAGE_OUTPAINT_ARCHIVE_MODEL_LABELS } from "../src/image-outpaint-archive.mjs";
import { LARK_SYNC_CONFIG, WORKBENCH_ARCHIVE_ID_FIELD } from "../src/lark-sync.mjs";
import { publicModelCatalog } from "../src/model-config.mjs";
import { createSyncJobRegistry } from "../src/sync-jobs.mjs";
import { createWorkbenchArchiveScheduler, syncWorkbenchArchive } from "../src/workbench-archive.mjs";

const config = { ...LARK_SYNC_CONFIG, baseToken: "base-test", tableId: "tblTest", baseUrl: "https://example.test/base/base-test" };
const attachmentIds = { "参考图": config.referenceFieldId, "结果图": config.resultFieldId,
  "风格参考图": config.styleReferenceFieldId };
const basicFeatures = ["自由生图", "白模渲染", "空房设计", "风格转换", "精模渲染", "效果图氛围转换",
  "效果图美化", "全景图美化", "质感增强", "光影转换", "AI扩图", "多角度"];
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

function schema({ omitFeature } = {}) {
  const types = { ...MULTI_ANGLE_ARCHIVE_FIELDS, [WORKBENCH_ARCHIVE_ID_FIELD]: "text",
    "Agent 编码": "text", "Agent 版本": "number", "家具选择": "text", "其他空间类型": "text",
    "原始 Prompt": "text", "尺寸": "text", "标题": "text", "生成参数": "text",
    "最终 Prompt": "text", "耗时（秒）": "number", "错误信息": "text", "风格选择": "text" };
  const options = {
    "功能": [...basicFeatures, "添加人物/宠物", "家具宣传图", "旧房改造"].filter(name => name !== omitFeature),
    "生图模型": [...publicModelCatalog().map(model => model.label), ...IMAGE_OUTPAINT_ARCHIVE_MODEL_LABELS, ...MULTI_ANGLE_ARCHIVE_MODEL_LABELS],
    "Prompt融合": publicAgentModelCatalog().filter(model => model.imageInput).map(model => model.label),
    "状态": ["成功", "同步失败"], "空间类型": EMPTY_ROOM_TYPES, "设计方式": ["智能默认", "平台风格", "参考图风格"],
    "景别": Object.values(MULTI_ANGLE_FRAMING_LABELS),
  };
  return [
    ...Object.entries(types).filter(([name]) => !Object.hasOwn(options, name)).map(([name, type]) => ({ name, type })),
    ...Object.entries(options).map(([name, values]) => ({ name, type: "select", options: values.map(value => ({ name: value })) })),
    ...Object.entries(attachmentIds).map(([name, id]) => ({ name, id, type: "attachment" })),
  ];
}

function fakeLark({ failPartialUpload = false, corruptDownload = false, omitFeature } = {}) {
  const records = new Map(), attachments = new Map(), commands = [];
  let failed = false;
  async function run(_config, args, context) {
    const command = args[1];
    const value = key => args.includes(key) ? args[args.indexOf(key) + 1] : undefined;
    const id = value("--record-id");
    const record = records.get(id);
    commands.push(command);
    if (command === "+field-list") return { ok: true, data: { fields: schema({ omitFeature }) } };
    if (command === "+record-list") {
      const [[name, relation, archiveId]] = JSON.parse(value("--filter-json")).conditions;
      assert.equal(name, WORKBENCH_ARCHIVE_ID_FIELD);
      assert.equal(relation, "==");
      const found = [...records].filter(([, fields]) => fields[name] === archiveId);
      return { ok: true, data: { record_id_list: found.map(([id]) => id), data: found.map(() => [archiveId]), has_more: false } };
    }
    if (command === "+record-batch-create") {
      const { fields, rows } = JSON.parse(value("--json"));
      assert.equal(rows.length, 1);
      const recordId = `recTest${records.size + 1}`;
      records.set(recordId, Object.fromEntries(fields.map((name, index) => [name, rows[0][index]])));
      return { ok: true, data: { record_id_list: [recordId] } };
    }
    assert.ok(record, `归档记录不存在：${id}`);
    if (command === "+record-get") return { ok: true, data: { record: { record_id: id, fields: structuredClone(record) } } };
    if (command === "+record-upsert") {
      Object.assign(record, JSON.parse(value("--json")));
      return { ok: true };
    }
    if (command === "+record-upload-attachment") {
      const field = Object.keys(attachmentIds).find(name => attachmentIds[name] === value("--field-id"));
      assert.ok(field, "附件必须写入实际配置的字段");
      record[field] ||= [];
      for (const [index, arg] of args.entries()) {
        if (arg !== "--file") continue;
        const filename = args[index + 1];
        const bytes = await readFile(join(context.cwd, filename));
        const token = `token${attachments.size + 1}`;
        attachments.set(token, { bytes, field });
        record[field].push({ file_token: token, size: bytes.length });
        if (failPartialUpload && field === "参考图" && !failed) {
          failed = true;
          throw new Error("上传响应丢失");
        }
      }
      return { ok: true };
    }
    if (command === "+record-download-attachment") {
      const { bytes: uploadedBytes, field } = attachments.get(value("--file-token"));
      const bytes = Buffer.from(uploadedBytes);
      if (corruptDownload && field === "结果图") bytes[bytes.length - 1] ^= 1;
      await writeFile(join(context.cwd, value("--output")), bytes);
      return { ok: true };
    }
    assert.fail(`意外的 CLI 命令 ${command}`);
  }
  return { records, attachments, commands, run };
}

async function picture(width, height, background) {
  const bytes = await sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
  const mimeType = "image/png";
  const url = `data:${mimeType};base64,${bytes.toString("base64")}`;
  return { url, imageUrl: url, mimeType, sha256: digest(bytes) };
}

async function imageFixture() {
  const generationId = "furniture-job1-picture1";
  const resultImage = await picture(16, 9, "#323232");
  return {
    generationId, modelLabel: "Banana 2.1", durationMs: 1567, sourcePrompt: "保留机位",
    finalPrompt: "The exact submitted prompt.",
    preview: { outputFormat: "png", ratio: "16:9", resolution: "2K", referenceImageCount: 2 },
    workflow: { feature: "furniture-showcase", generationId, imageIndex: 1, outputSha256: resultImage.sha256,
      agentModelLabel: "Gemini 3.1 Pro", agentCode: "product-photography", agentVersion: 6 },
    referenceImages: [await picture(8, 7, "#932323"), await picture(8, 7, "#232393")],
    resultImage,
  };
}

async function terminal(registry, generationId) {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const job = registry.get(generationId);
    if (job?.status !== "pending") return job;
    await setTimeout(10);
  }
  assert.fail("模拟归档任务未在时限内完成");
}

test("图片部分上传后按稳定任务 ID 续传成功，并发重试只复用一条记录", async () => {
  const input = await imageFixture();
  const lark = fakeLark({ failPartialUpload: true });
  const registry = createSyncJobRegistry();
  const schedule = createWorkbenchArchiveScheduler(registry, archive => syncWorkbenchArchive(archive, config, lark));
  const { generationId } = input;
  const pending = schedule(input);
  assert.equal(pending.status, "pending");
  assert.equal(pending.generationId, generationId);
  assert.deepEqual(schedule(input), pending);

  const first = await terminal(registry, generationId);
  assert.equal(first.status, "failed");
  assert.equal(first.retryable, true);
  assert.match(first.error, /上传响应丢失/);
  assert.equal(lark.records.get(first.recordId)["状态"], "同步失败");
  assert.equal(lark.attachments.size, 2);

  assert.equal(registry.retry(generationId).status, "pending");
  assert.equal(registry.retry(generationId).status, "pending");
  const second = await terminal(registry, generationId);
  assert.equal(second.status, "success", second.error);
  assert.equal(second.recordId, first.recordId);
  assert.equal(new URL(second.recordUrl).searchParams.get("record"), second.recordId);
  assert.equal(lark.records.size, 1);
  assert.equal(lark.attachments.size, 3);
  const record = lark.records.get(second.recordId);
  assert.equal(record[WORKBENCH_ARCHIVE_ID_FIELD], generationId);
  assert.equal(record["功能"], "家具宣传图");
  assert.equal(record["状态"], "成功");
  assert.equal(record["错误信息"], null);
  assert.equal(record["尺寸"], "16x9");
  assert.equal(record["原始 Prompt"], input.sourcePrompt);
  assert.equal(record["最终 Prompt"], input.finalPrompt);
  assert.equal(record["生图模型"], input.modelLabel);
  assert.equal(record["Prompt融合"], input.workflow.agentModelLabel);
  const { attachmentManifest } = JSON.parse(record["生成参数"]).workflow;
  assert.deepEqual(attachmentManifest["参考图"].map(({ sha256 }) => sha256), input.referenceImages.map(({ sha256 }) => sha256));
  assert.equal(attachmentManifest["结果图"][0].sha256, input.resultImage.sha256);
  assert.equal(lark.commands.filter(command => command === "+record-batch-create").length, 1);
  assert.equal(lark.commands.filter(command => command === "+record-download-attachment").length, 3);
  assert.deepEqual(schedule(input), second);
  assert.equal(registry.retry(generationId), null);
});

test("新上传附件的同字节数损坏无法通过下载回读", async () => {
  const lark = fakeLark({ corruptDownload: true });
  const result = await syncWorkbenchArchive(await imageFixture(), config, lark);
  assert.equal(result.ok, false);
  assert.match(result.error, /附件.*(不符|不一致)|SHA/);
  assert.equal(lark.records.get(result.recordId)["状态"], "同步失败");
});

test("飞书缺少功能枚举、工作流超出归档范围或缺少结果图时不创建记录", async () => {
  const input = await imageFixture();
  const noOption = fakeLark({ omitFeature: "家具宣传图" });
  const missing = await syncWorkbenchArchive(input, config, noOption);
  assert.equal(missing.ok, false);
  assert.match(missing.error, /功能.*家具宣传图/);
  assert.deepEqual(noOption.commands, ["+field-list"]);

  for (const incompatible of [{ ...input, resultImage: undefined },
    { ...input, workflow: { ...input.workflow, feature: "unknown-feature" } }]) {
    const lark = fakeLark();
    const result = await syncWorkbenchArchive(incompatible, config, lark);
    assert.equal(result.ok, false);
    assert.equal(lark.records.size, 0);
    assert.equal(lark.attachments.size, 0);
    assert.ok(!lark.commands.some(command => /create|upsert|upload/.test(command)));
  }
});
