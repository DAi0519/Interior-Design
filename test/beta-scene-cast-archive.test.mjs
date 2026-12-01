/**
 * [INPUT]: 依赖人物/宠物 Beta 适配器、飞书归档 Store、真实 PNG 夹具及内存 CLI/模型替身
 * [OUTPUT]: 验证实际归档模型、角色空槽和原始字节、Prompt/费用与成图回读、冷恢复和参考图篡改阻断
 * [POS]: test 的添加人物/宠物归档链路测试，不访问飞书或模型服务
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { createBetaBaseStore } from "../src/beta-base.mjs";
import { createBetaSceneCastService, normalizeBetaSceneCastItem } from "../src/beta-scene-cast.mjs";

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

async function image(name, background) {
  const bytes = await sharp({ create: { width: 12, height: 8, channels: 3, background } }).png().toBuffer();
  return { bytes, upload: { name: `${name}.png`, type: "image/png", dataUrl: `data:image/png;base64,${bytes.toString("base64")}` } };
}

function memoryArchive() {
  const fields = {};
  const attachments = new Map();
  const recordId = "rec-scene-cast";
  const run = async (config, args, { cwd } = {}) => {
    const flag = key => args[args.indexOf(key) + 1];
    assert.equal(flag("--table-id"), config.tableId);
    if (args.includes("+record-batch-create")) {
      const body = JSON.parse(flag("--json"));
      Object.assign(fields, Object.fromEntries(body.fields.map((name, index) => [name, body.rows[0][index]])));
      return { ok: true, data: { record_id_list: [recordId] } };
    }
    if (args.includes("+record-upsert")) Object.assign(fields, JSON.parse(flag("--json")));
    if (args.includes("+record-upload-attachment")) {
      const field = new Map([[config.inputFieldId, "输入图"], [config.styleReferenceFieldId, "风格参考图"],
        [config.resultFieldId, "结果图"]]).get(flag("--field-id"));
      const names = args.flatMap((arg, index) => arg === "--file" ? [args[index + 1]] : []);
      fields[field] = await Promise.all(names.map(async (name, index) => {
        const bytes = await readFile(join(cwd, name));
        const fileToken = `${field}-${index}`;
        attachments.set(fileToken, bytes);
        return { name, size: bytes.length, file_token: fileToken };
      }));
    }
    if (args.includes("+record-download-attachment")) {
      await writeFile(join(cwd, flag("--output")), attachments.get(flag("--file-token")));
    }
    if (args.includes("+record-get") || args.includes("+record-list")) {
      return { ok: true, data: { fields: Object.keys(fields), data: [Object.values(fields)], record_id_list: [recordId] } };
    }
    return { ok: true, data: {} };
  };
  return { fields, attachments, run, recordId };
}

test("人物/宠物逐 Run 归档只含一张场景原图、按实际图序保存两张角色参考，且冷恢复拒绝篡改", async () => {
  const [source, person, pet, output] = await Promise.all([
    image("room", "orange"), image("person", "navy"), image("pet", "white"), image("result", "green"),
  ]);
  const { fields, attachments, run, recordId } = memoryArchive();
  const store = createBetaBaseStore({ run });
  const { config, freeze, archiveItem, execute, prepare } = createBetaSceneCastService({});
  const shared = await freeze({ cast: { people: [{ age: "成人" }, {}], pets: [{}], interaction: "auto" },
    referenceImages: { people: [null, person.upload], pet: pet.upload }, requirements: "从画面左侧入场" });
  const { input } = normalizeBetaSceneCastItem({ modelKey: "banana21", ratio: "16:9", resolution: "2K" });
  const item = { caseId: "SAMPLE-CAST-1", runId: "RUN-cast-1", input: { ...input,
    sceneCast: shared.snapshot, prompt: shared.snapshot.requirements, referenceImages: [source.upload] } };
  const batch = { batchId: "BETA-scene-cast", featureMode: "sceneCast", testTime: "2026-11-30 14:00:00" };
  assert.ok((await config()).modelKeys.includes(input.modelKey));
  await store.beginRun({ ...batch, item: archiveItem(item, shared) });
  assert.equal(fields["功能"], "添加人物/宠物");
  assert.equal(fields["出图模型"], "Banana 2.1");
  assert.equal(fields["输入文本"], "从画面左侧入场");
  assert.doesNotMatch(fields["配置快照"], /data:image/);
  const configuration = JSON.parse(fields["配置快照"]).sceneCast;
  assert.deepEqual(configuration.references.map(ref => [ref.role, ref.subjectIndex, ref.imageIndex, ref.originalSha256]), [
    ["person", 2, 2, sha256(person.bytes)], ["pet", undefined, 3, sha256(pet.bytes)],
  ]);
  const archivedBytes = field => fields[field].map(attachment => attachments.get(attachment.file_token));
  assert.deepEqual(archivedBytes("输入图"), [source.bytes]);
  assert.deepEqual(archivedBytes("风格参考图"), [person.bytes, pet.bytes]);

  let actualPrompt;
  const result = await execute(await prepare(item, shared), { async generateImage(request) {
    actualPrompt = request.prompt;
    return { images: [{ url: output.upload.dataUrl }], usageCost: { costUsd: .01 }, transport: "fixture" };
  } });
  await store.completeRun(recordId, { ...result, durationMs: 123 });
  assert.equal(fields["状态"], "成功");
  assert.equal(fields["最终 Prompt"], actualPrompt);
  assert.equal(fields["Prompt融合"], null);
  assert.equal(fields["尺寸"], "12x8");
  assert.equal(fields["费用（USD）"], .01);
  assert.match(fields["Prompt / 工作流版本"], /^scene-cast@/);
  assert.doesNotMatch(fields["生成参数"], /data:image/);
  assert.deepEqual(archivedBytes("结果图"), [output.bytes]);

  const coldStore = createBetaBaseStore({ run });
  const recover = { ...batch, item: { ...item, input: { ...item.input, referenceImages: [] } } };
  assert.equal((await coldStore.recoverRun(recover)).runId, item.runId);
  const tampered = Buffer.from(person.bytes);
  tampered[tampered.length - 1] ^= 1;
  attachments.set(fields["风格参考图"][0].file_token, tampered);
  await assert.rejects(coldStore.recoverRun(recover), /场景原图或角色参考图摘要不一致/);
});
