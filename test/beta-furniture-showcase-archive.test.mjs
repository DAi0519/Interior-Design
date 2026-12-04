/**
 * [INPUT]: 依赖批量家具宣传图飞书归档合同与真实 PNG 字节夹具
 * [OUTPUT]: 验证运行快照与最终提示词、场景身份及成片原件一致
 * [POS]: test 的家具宣传图 Beta 归档测试，全部使用本地夹具
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { buildBetaRunFields } from "../src/beta-base.mjs";
import { verifyFurnitureShowcaseArchive } from "../src/beta-furniture-showcase-archive.mjs";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const source = await sharp({ create: { width: 8, height: 8, channels: 3, background: "white" } }).png().toBuffer();
const output = await sharp({ create: { width: 12, height: 8, channels: 3, background: "black" } }).png().toBuffer();
const prompt = "Setting: An oak chair stands beside a window.";
const featureMode = "furnitureShowcase";
const sceneTemplate = { id: "cream_interior", label: "奶油风室内", version: 2, promptSha256: sha256("模板"), recordId: "recScene" };
const directorPrompt = { code: "furniture-showcase-director", name: "产品摄影", version: 4, sha256: sha256("母词") };
const workflowVersion = "2026-12-04.furniture-showcase.51";

function receipt() {
  const input = { featureMode, scene: sceneTemplate.id, modelKey: "banana21", directorModelKey: "gemini3pro",
    ratio: "3:2", resolution: "2K", composition: "environment", lighting: "scene_default", prompt: "保留木色。",
    furnitureSceneTemplate: sceneTemplate, furnitureDirectorPrompt: directorPrompt, furnitureWorkflowVersion: workflowVersion };
  const run = buildBetaRunFields({ batchId: "BATCH-FURNITURE", featureMode, testTime: "2026-12-04",
    item: { input, caseId: "SAMPLE-CHAIR", runId: "RUN-CHAIR" } });
  const parameters = { referenceImageCount: 1, submittedPromptSha256: sha256(prompt), workflow: {
    key: "furniture-showcase", version: workflowVersion, furnitureShowcase: { sceneTemplate, directorPrompt,
      modelKey: input.modelKey, directorModelKey: input.directorModelKey, ratio: input.ratio, resolution: input.resolution,
      composition: input.composition, lighting: input.lighting, originalSha256: sha256(source), submittedSha256: sha256(source),
      submittedPromptSha256: sha256(prompt), outputSha256: sha256(output), actualOutputWidth: 12, actualOutputHeight: 8 },
  } };
  const fields = { "最终 Prompt": prompt, "尺寸": "12x8", "生成参数": JSON.stringify(parameters) };
  return { run, snapshot: JSON.parse(run["配置快照"]), fields, parameters };
}

test("批量家具广告的飞书快照冻结场景和导演版本，回执与成片原件一致", () => {
  const { run, snapshot, fields } = receipt();
  assert.equal(run["功能"], "家具宣传图");
  assert.equal(run["输入文本"], "保留木色。");
  assert.equal(JSON.parse(run["场景参数"]).scene, sceneTemplate.id);
  assert.deepEqual(snapshot.furnitureSceneTemplate, sceneTemplate);
  assert.deepEqual(snapshot.furnitureDirectorPrompt, directorPrompt);
  assert.equal(verifyFurnitureShowcaseArchive(fields, snapshot, output).outputSha256, sha256(output));
});

test("家具广告归档拦截被改写的送模词、场景版本及成片字节", () => {
  const { snapshot, fields, parameters } = receipt();
  assert.throws(() => verifyFurnitureShowcaseArchive({ ...fields, "最终 Prompt": "Different set." }, snapshot, output), /提示词回执/);
  assert.throws(() => verifyFurnitureShowcaseArchive(fields, snapshot, source), /尺寸或原件摘要/);
  parameters.workflow.furnitureShowcase.sceneTemplate = { ...sceneTemplate, version: 3 };
  assert.throws(() => verifyFurnitureShowcaseArchive({ ...fields, "生成参数": JSON.stringify(parameters) }, snapshot, output), /与冻结配置不一致/);
});
