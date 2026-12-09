/**
 * [INPUT]: 依赖 Beta HTTP 和样本设置存储、真实 PNG 与内存飞书附件替身
 * [OUTPUT]: 验证样本各编辑方式独立持久化、旧附件恢复、版本冲突、失败回滚及共享附件压缩
 * [POS]: test 的批量二次编辑设置端到端离线测试，不访问真实飞书或模型
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";
import { createBetaApiHandler } from "../src/beta-api.mjs";
import { BETA_MASK_FILL_SETTINGS_FIELD as field } from "../src/beta-mask-fill-settings.mjs";
import { createBetaSampleStore } from "../src/beta-sample-store.mjs";

const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const png = (background) => sharp({ create: { width: 80, height: 64, channels: 3, background } }).png().toBuffer();
const descriptor = (bytes, name) => ({ dataUrl: `data:image/png;base64,${bytes.toString("base64")}`,
  type: "image/png", name, size: bytes.length });
const setId = "SET-test", sampleId = "SAMPLE-test";
const route = `/api/beta/sample-sets/${setId}/samples/${sampleId}/mask-fill-settings`;
const source = await png("#745343");
const annotation = { number: 3, label: "吊灯", description: "换纸灯", selection: { type: "point", x: 0.4, y: 0.55 } };
const selectedModels = ["gptImage25Sunburst", "banana21"];
const drawing = () => ({ tool: "brush", strokes: [], boxHistory: [], lassoHistory: [] });

function annotationSettings(prompt = "只替换吊灯") {
  return { sha256: sha256(source), modelKeysByMode: { annotations: selectedModels },
    draft: { selectedMode: "annotations", modelKey: selectedModels[0], prompt: "", drawing: drawing(), references: [],
      annotationDraft: { prompt, annotations: [annotation], includedNumbers: [3] } },
    inputs: selectedModels.map(maskFillModel => ({ maskFillModel, maskFillMode: "annotations", prompt, annotations: [annotation], outputResolution: "2K" })) };
}

function fixture({ configured = true } = {}) {
  const config = { baseToken: "fixture", sampleSetTableId: "sample-sets", sampleTableId: "samples",
    sampleImageFieldId: "sample-image", maskFillSettingsFieldId: configured ? "sample-edit-settings" : null };
  const set = { recordId: "rec-set", fields: { "样本集 ID": setId, "功能": "空房设计", "状态": "可用", "样本数量": 1 } };
  const row = { recordId: "rec-sample", fields: { "样本 ID": sampleId, "样本集": [{ id: set.recordId }], "状态": "可用",
    "提示词": "保留原样本提示词", "文件名": "original.png", "样本图": [{ file_token: "source-token", name: "original.png", size: source.length }],
    [field]: [] } };
  const data = new Map([["source-token", source]]);
  const uploads = [], removals = [], reads = [];
  const flags = { corrupt: false, cleanupFails: false };
  const store = () => createBetaSampleStore({ config, featureLabels: { emptyRoom: "空房设计" },
    createRecord: () => assert.fail("不能创建其它记录"), updateRecord: () => assert.fail("不能改写样本字段"),
    async run(_, args, { cwd } = {}) {
      const arg = key => args[args.indexOf(key) + 1];
      assert.equal(arg("--table-id"), config.sampleTableId);
      assert.equal(arg("--record-id"), row.recordId);
      if (args.includes("+record-download-attachment")) {
        reads.push(arg("--file-token"));
        await writeFile(join(cwd, arg("--output")), data.get(arg("--file-token")));
      } else if (args.includes("+record-remove-attachment")) {
        assert.equal(arg("--field-id"), config.maskFillSettingsFieldId);
        const tokens = args.flatMap((key, index) => key === "--file-token" ? [args[index + 1]] : []);
        removals.push(tokens);
        if (flags.cleanupFails) throw new Error("飞书不可达");
        row.fields[field] = row.fields[field].filter(file => !tokens.includes(file.file_token));
      } else assert.fail(`意外调用 ${args[1]}`);
    },
    async listRecords(_, _config, table) { return structuredClone([table === config.sampleTableId ? row : set]); },
    async getRecord(_, _config, table, recordId) {
      assert.equal(table, config.sampleTableId); assert.equal(recordId, row.recordId);
      return structuredClone(row);
    },
    async uploadAttachments(_, _config, recordId, fieldId, files, cwd, table) {
      assert.equal(table, config.sampleTableId); assert.equal(recordId, row.recordId);
      assert.equal(fieldId, config.maskFillSettingsFieldId); assert.equal(files.length, 1);
      const name = files[0];
      const bytes = await readFile(join(cwd, name));
      const token = `raw-token-${uploads.length + 1}`;
      uploads.push({ name, bytes });
      data.set(token, flags.corrupt ? Buffer.concat([bytes, Buffer.of(0)]) : bytes);
      row.fields[field].push({ name, size: bytes.length, file_token: token });
    },
  });
  return { store, data, flags, reads, removals, row, uploads };
}

test("二次编辑设置经 HTTP 保存在该样本附件里，冷读只通过摘要暴露最新已确认版本", async () => {
  const { store, row, uploads, removals } = fixture();
  const service = store();
  let response;
  let body;
  const api = createBetaApiHandler({ service, readJson: async () => body,
    sendJson: (_, status, json) => { response = { status, ...json }; } });
  assert.equal(await api({ method: "GET" }, {}, route), true);
  assert.deepEqual(response, { status: 200, settings: null, revision: null });
  body = { settings: annotationSettings(), expectedRevision: null };
  assert.equal(await api({ method: "PUT" }, {}, route), true);
  assert.equal(response.status, 200);
  const first = response.revision;
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(response.settings.inputs[0].expectedSourceSha256, sha256(source));
  assert.deepEqual(response.settings.inputs.map(input => input.modelKey), selectedModels);
  assert.ok(selectedModels.every(key => uploads[0].name.includes(key)));

  const cold = store();
  const set = await cold.getSampleSet(setId);
  assert.deepEqual(set.samples[0].maskFillSettings, { revision: first, modelKeys: selectedModels });
  assert.doesNotMatch(JSON.stringify(set), /raw-token|base64/);
  assert.equal(row.fields["提示词"], "保留原样本提示词");
  assert.equal(row.fields["样本图"][0].file_token, "source-token");
  assert.deepEqual(await cold.getSampleMaskFillSettings(setId, sampleId), { settings: response.settings, revision: first });

  await assert.rejects(cold.putSampleMaskFillSettings(setId, sampleId, body), { statusCode: 409 });
  assert.equal(uploads.length, 1);
  body = { settings: annotationSettings("改成浅色纸灯"), expectedRevision: first };
  await api({ method: "PUT" }, {}, route);
  assert.notEqual(response.revision, first);
  assert.equal(response.settings.inputs[1].prompt, "改成浅色纸灯");
  assert.deepEqual(removals, [["raw-token-1"]]);
});

test("损坏的保存会移除自己的附件并保留旧版，旧附件清理失败仍可读取已核验新版", async () => {
  const { store, flags, row, removals, uploads } = fixture();
  const service = store();
  const first = await service.putSampleMaskFillSettings(setId, sampleId, { settings: annotationSettings(), expectedRevision: null });
  flags.corrupt = true;
  await assert.rejects(service.putSampleMaskFillSettings(setId, sampleId,
    { settings: annotationSettings("另一个修改"), expectedRevision: first.revision }), /实际字节数/);
  assert.deepEqual(removals, [["raw-token-2"]]);
  assert.equal((await store().getSampleMaskFillSettings(setId, sampleId)).revision, first.revision);
  assert.equal(row.fields[field].length, 1);

  flags.corrupt = false;
  flags.cleanupFails = true;
  const latest = await service.putSampleMaskFillSettings(setId, sampleId,
    { settings: annotationSettings("新版要求"), expectedRevision: first.revision });
  assert.equal(row.fields[field].length, 2);
  assert.deepEqual(await store().getSampleMaskFillSettings(setId, sampleId), latest);

  const bad = annotationSettings(); bad.inputs[1].prompt = "给另一模型的不同要求";
  await assert.rejects(service.putSampleMaskFillSettings(setId, sampleId, { settings: bad, expectedRevision: latest.revision }), /须共享同一/);
  const invalid = annotationSettings(); invalid.draft.drawing.strokes = [null];
  await assert.rejects(service.putSampleMaskFillSettings(setId, sampleId, { settings: invalid, expectedRevision: latest.revision }), /画笔或选区/);
  const unrelated = annotationSettings(); unrelated.sha256 = "0".repeat(64);
  await assert.rejects(service.putSampleMaskFillSettings(setId, sampleId, { settings: unrelated, expectedRevision: latest.revision }), /样本原图已改变/);
  await assert.rejects(service.getSampleMaskFillSettings(setId, "unrelated"), { statusCode: 409 });
  assert.equal(uploads.length, 3);
});

test("切换批次编辑方式保留旧 V1 标注，后续按方式更新且沿用样本版本保护", async () => {
  const { store, row, uploads, removals, data } = fixture();
  const service = store();
  const first = await service.putSampleMaskFillSettings(setId, sampleId, { settings: annotationSettings(), expectedRevision: null });
  const legacy = row.fields[field][0];
  legacy.name = legacy.name.replace("mask-fill-v2", "mask-fill-v1").replace("-annotations-", "-");
  assert.deepEqual(await store().getSampleMaskFillSettings(setId, sampleId), first);

  const model = selectedModels[0];
  const prompt = "只把墙面换成米白色";
  const promptSettings = { sha256: sha256(source), modelKeysByMode: { prompt: [model] },
    draft: { selectedMode: "prompt", modelKey: model, prompt, drawing: drawing(), references: [] },
    inputs: [{ maskFillModel: model, maskFillMode: "prompt", prompt, outputResolution: "1K" }] };
  const second = await service.putSampleMaskFillSettings(setId, sampleId, { settings: promptSettings, expectedRevision: first.revision });
  assert.equal(second.settings.inputs[0].prompt, prompt);
  assert.deepEqual(second.settings.savedByMode.annotations, first.settings);
  assert.equal(JSON.parse(uploads[1].bytes).savedByMode, undefined);
  assert.equal(row.fields[field].length, 2);
  assert.equal(row.fields[field][0].file_token, legacy.file_token);
  assert.deepEqual(await store().getSampleMaskFillSettings(setId, sampleId), second);

  await assert.rejects(service.putSampleMaskFillSettings(setId, sampleId,
    { settings: annotationSettings("其它修改"), expectedRevision: first.revision }), { statusCode: 409 });
  assert.equal(uploads.length, 2);
  const third = await service.putSampleMaskFillSettings(setId, sampleId,
    { settings: annotationSettings("换深色纸灯"), expectedRevision: second.revision });
  assert.deepEqual(third.settings.savedByMode.prompt.inputs, second.settings.inputs);
  assert.equal(third.settings.inputs[0].prompt, "换深色纸灯");
  assert.deepEqual(removals, [[legacy.file_token]]);
  assert.deepEqual(row.fields[field].map(file => file.file_token), ["raw-token-2", "raw-token-3"]);
  assert.deepEqual(await store().getSampleMaskFillSettings(setId, sampleId), third);

  data.set("replacement-token", source);
  row.fields["样本图"][0].file_token = "replacement-token";
  assert.deepEqual(await store().getSampleMaskFillSettings(setId, sampleId), { settings: null, revision: null });
  await assert.rejects(service.putSampleMaskFillSettings(setId, sampleId,
    { settings: annotationSettings(), expectedRevision: third.revision }), { statusCode: 409 });
});

test("多模型共享遮罩和参考图只保存一次，未配置字段的旧样本集仍可读取", async () => {
  const { store, uploads } = fixture();
  const [mask, reference] = await Promise.all([png("#ffffff"), png("#173026")]);
  const models = ["gptImage25Sunburst", "gptImage26Sunburst"];
  const settings = { sha256: sha256(source), modelKeysByMode: { reference: models },
    draft: { selectedMode: "reference", modelKey: models[0], prompt: "更换物品", drawing: drawing(),
      references: [descriptor(reference, "reference.png")] },
    assets: { maskImage: descriptor(mask, "mask.png") },
    inputs: models.map(maskFillModel => ({ maskFillModel, maskFillMode: "reference", prompt: "更换物品" })) };
  const saved = await store().putSampleMaskFillSettings(setId, sampleId, { settings, expectedRevision: null });
  assert.equal(saved.settings.inputs[0].fillReferencePurpose, "object");
  assert.ok(saved.settings.inputs.every(input => !input.maskImage && !input.fillReferenceImage));
  const payload = uploads[0].bytes.toString();
  for (const image of [settings.assets.maskImage, settings.draft.references[0]]) assert.equal(payload.split(image.dataUrl).length, 2);
  assert.deepEqual(await store().getSampleMaskFillSettings(setId, sampleId), saved);

  const old = fixture({ configured: false }).store();
  assert.equal((await old.getSampleSet(setId)).samples[0].maskFillSettings, undefined);
  await assert.rejects(old.getSampleMaskFillSettings(setId, sampleId), /未配置二次编辑设置/);
});
