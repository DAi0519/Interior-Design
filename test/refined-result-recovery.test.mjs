/**
 * [INPUT]: 依赖历史精模回执、伪造同步状态和只读飞书 CLI、原始图片字节夹具
 * [OUTPUT]: 验证历史精模按真实记录身份恢复、逐图提示词、批内原件复用和不可信附件阻断
 * [POS]: test 的精模历史回执离线合同，无模型或真实归档调用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { MODEL_CONFIGS } from "../src/model-config.mjs";
import { recoverRefinedResults } from "../src/refined-result-recovery.mjs";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jgk8AAAAASUVORK5CYII=", "base64");
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

function fixture({ modelKey, index, sourcePrompt = "保留窗帘" }) {
  const recordId = `recArchive${index}`;
  const generationId = `archived-generation-${index}`;
  const model = MODEL_CONFIGS[modelKey];
  const prompt = { code: "refined-prompt", version: 6 };
  const finalPrompt = `${sourcePrompt}\n\n模型实际收到的正文 ${index}`;
  const refinedLighting = { mode: "preset", execution: "prompt-only", presetId: "recPreset", version: 2,
    sha256: "a".repeat(64), digestScope: "source-original", imageRoles: { source: 1 },
    source: { fileName: "带材质模型.png", mimeType: "image/png", size: png.length, width: 1, height: 1, sha256: digest(png) } };
  const workflow = { feature: "refined-model-rendering", generationId, promptCode: prompt.code, promptVersion: prompt.version,
    customPromptUsed: Boolean(sourcePrompt), refinedLighting: structuredClone(refinedLighting) };
  const fields = { 功能: [{ name: "精模渲染" }], 状态: "成功", 生图模型: model.label,
    "原始 Prompt": [{ text: sourcePrompt }], "最终 Prompt": [{ text: finalPrompt }],
    参考图: [{ file_token: `sourceToken${index}` }], 风格参考图: [] };
  const outcome = { status: "fulfilled", item: { key: modelKey, label: model.label }, value: {
    images: [{ url: "data:image/png;base64,output" }], sync: { generationId }, request: { model: model.id, referenceImageCount: 1 },
    prompt, refinedLighting,
  } };
  return { recordId, generationId, workflow, fields, outcome, finalPrompt, sourcePrompt };
}

function recover(fixtures, { syncStatus = "success", sourceBytes = png, skipped = [] } = {}) {
  const reads = [], downloads = [];
  const options = {
    outcomes: [...fixtures.map(item => item.outcome), ...skipped], config: { baseToken: "base", tableId: "table" },
    syncFor(generationId) {
      const item = fixtures.find(candidate => candidate.generationId === generationId);
      return item ? { generationId, recordId: item.recordId, status: syncStatus } : null;
    },
    async run(_config, args, options) {
      const arg = flag => args[args.indexOf(flag) + 1];
      const recordId = arg("--record-id");
      const item = fixtures.find(candidate => candidate.recordId === recordId);
      if (args[1] === "+record-get") {
        reads.push(recordId);
        const fields = { ...item.fields, 生成参数: JSON.stringify({ referenceImageCount: 1, workflow: item.workflow }) };
        return { data: { fields: Object.keys(fields), data: [Object.values(fields)], record_id_list: [recordId] } };
      }
      assert.equal(args[1], "+record-download-attachment");
      assert.equal(arg("--file-token"), item.fields.参考图[0].file_token);
      downloads.push(recordId);
      await writeFile(join(options.cwd, arg("--output")), sourceBytes);
      return { ok: true };
    },
  };
  return { promise: recoverRefinedResults(options), reads, downloads };
}

test("按成功同步记录恢复每张精模的确切词和冻结光影，同一原图只下载一次", async () => {
  const fixtures = [fixture({ modelKey: "banana21", index: 1 }), fixture({ modelKey: "seedream55", index: 2, sourcePrompt: "" })];
  const { promise, reads, downloads } = recover(fixtures, { skipped: [{ status: "rejected" }, { status: "fulfilled" }] });
  const result = await promise;
  assert.deepEqual(result.source, { dataUrl: `data:image/png;base64,${png.toString("base64")}`,
    name: "带材质模型.png", type: "image/png", size: png.length, width: 1, height: 1 });
  assert.deepEqual(result.entries, fixtures.map(item => ({ generationId: item.generationId, sourcePrompt: item.sourcePrompt,
    finalPrompt: item.finalPrompt, promptVersion: 6,
    refinedLighting: { mode: "preset", execution: "prompt-only", presetId: "recPreset", version: 2, sha256: "a".repeat(64) } })));
  assert.equal(reads.length, 2);
  assert.equal(downloads.length, 1);
});

test("跨任务、模型、光影或原图身份的记录无法参与历史恢复", async () => {
  const fixtures = [1, 2, 3, 4, 5].map(index => fixture({ modelKey: "banana21", index }));
  fixtures[1].workflow.generationId = "unrelated-generation";
  fixtures[2].fields.生图模型 = "Seedream 5.5";
  fixtures[3].workflow.refinedLighting.version += 1;
  fixtures[4].workflow.refinedLighting.source.sha256 = "b".repeat(64);
  const { promise, downloads } = recover(fixtures);
  assert.deepEqual((await promise).entries.map(item => item.generationId), [fixtures[0].generationId]);
  assert.deepEqual(downloads, [fixtures[0].recordId]);
});

test("没有成功同步或无法证明附件原件时不补造历史数据", async () => {
  const item = fixture({ modelKey: "banana21", index: 1 });
  const pending = recover([item], { syncStatus: "pending" });
  assert.deepEqual(await pending.promise, { source: null, entries: [] });
  assert.equal(pending.reads.length, 0);
  const altered = Buffer.from(png);
  altered[altered.length - 1] ^= 1;
  const corrupt = recover([item], { sourceBytes: altered });
  assert.deepEqual(await corrupt.promise, { source: null, entries: [] });
  assert.equal(corrupt.downloads.length, 1);
});

test("纯词恢复拒绝疑似次图或与回执冲突的已归档最终词", async () => {
  const fixtures = [1, 2, 3].map(index => fixture({ modelKey: "banana21", index }));
  fixtures[0].fields.风格参考图 = [{ file_token: "secondaryToken" }];
  fixtures[1].outcome.value.refinedLighting.imageRoles.atmosphere = 2;
  fixtures[2].outcome.value.finalPrompt = "回执保存了另一份正文";
  const { promise, downloads } = recover(fixtures);
  assert.deepEqual(await promise, { source: null, entries: [] });
  assert.equal(downloads.length, 0);
});
