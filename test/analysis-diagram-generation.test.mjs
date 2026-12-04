/**
 * [INPUT]: 依赖飞书分析图模板目录、生成任务 API、模型请求编排和飞书归档字段
 * [OUTPUT]: 验证模板目录脱敏及强刷、分页和上架准入、版本冻结、双图顺序与归档一致性
 * [POS]: test 的分析图生成链路回归，使用内存表、队列和模型替身
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { ANALYSIS_DIAGRAM_MODE } from "../public/analysis-diagram-template-contract.js";
import { createAnalysisDiagramPromptLibrary } from "../src/analysis-diagram-prompt-library.mjs";
import { createGenerationJobApiHandler } from "../src/generation-job-api.mjs";
import { createGenerationJobRegistry } from "../src/generation-jobs.mjs";
import { createGenerationService } from "../src/generation-service.mjs";
import { buildRecordFields } from "../src/lark-sync.mjs";

const CONFIG_PATH = "/api/analysis-diagram/config";
const JOBS_PATH = "/api/generation-jobs";
const BASE_FIELDS = ["Prompt 正文", "上架状态", "版本", "Prompt 名称", "Prompt 编码"];
const MODEL_KEY = "gptImage26Sunburst";
const BASE_SOURCE = {
  dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z7JkAAAAASUVORK5CYII=",
  name: "空间原图.png",
  type: "image/png",
};

function asset({ code = "analysis-qiuyan-circulation", label = "室内动线分析", version = 1,
  recordId = "recAnalysisOne", prompt = "  保留墙体。\r\n用中文标注。\n" } = {}) {
  return { code, label, version, recordId, prompt, sha256: createHash("sha256").update(prompt).digest("hex") };
}

function basePage(rows, hasMore = false) {
  return { ok: true, data: {
    fields: BASE_FIELDS,
    data: rows.map(({ code, label, version, status = "上架", prompt }) => [prompt, [status], version, label, code]),
    record_id_list: rows.map(row => row.recordId),
    has_more: hasMore,
  } };
}

function fixtureLibrary(run) {
  return createAnalysisDiagramPromptLibrary({ config: { baseToken: "testBase", tableId: "tblAnalysis" }, run });
}

function templateFields(template) {
  return {
    analysisTemplateCode: template.code,
    analysisTemplateLabel: template.label,
    analysisTemplateVersion: template.version,
    analysisTemplateRecordId: template.recordId,
    analysisTemplateSha256: template.sha256,
    analysisTemplateParameters: {},
  };
}

function jobBody(template, { modelKey = MODEL_KEY, jobId = "generation-analysis-diagram-test",
  featureMode = ANALYSIS_DIAGRAM_MODE, ...overrides } = {}) {
  const { analysisTemplateLabel, ...selection } = templateFields(template);
  return { featureMode, jobId,
    sharedInput: { ...selection, outputFormat: "png", ratio: "4:3", resolution: "2K",
      referenceImages: [BASE_SOURCE], ...overrides },
    items: [{ input: { modelKey }, key: modelKey, label: modelKey }],
  };
}

function fixtureHandler(options) {
  return createGenerationJobApiHandler({
    readJson: async request => request.body,
    sendJson(response, status, body) { Object.assign(response, { status, json: JSON.parse(JSON.stringify(body)) }); },
    ...options,
  });
}

async function request(handler, method, pathname, body) {
  const response = {};
  assert.equal(await handler({ method, body }, response, pathname), true);
  return response;
}

function imageService(requests, archives) {
  return createGenerationService({
    imageClientForModel(modelKey) {
      assert.equal(modelKey, MODEL_KEY);
      return { async generateImage(input) {
        requests.push(input);
        return { images: [{ url: BASE_SOURCE.dataUrl }], outputFormat: "png" };
      } };
    },
    scheduleGenerationSync(input) {
      archives.push(input);
      return { generationId: "analysis-archive", status: "pending" };
    },
  });
}

async function getFinishedJob(handler, body) {
  for (let turn = 0; turn < 50; turn += 1) {
    const result = await request(handler, "GET", `${JOBS_PATH}/${body.jobId}`);
    assert.equal(result.status, 200);
    if (result.json.job.status !== "running") return result.json.job;
    await new Promise(setImmediate);
  }
  assert.fail("分析图任务未结束");
}

test("公开目录显示 18 个模板，缓存读取和主动强刷只返回身份与状态", async () => {
  const active = asset();
  const draftRows = Array.from({ length: 17 }, (_, index) => ({
    ...asset({ code: `analysis-draft-${index}`, label: `待验证模板 ${index}`, recordId: `recDraft${index}`,
      prompt: `不可暴露的草稿 ${index}` }), status: "待验证",
  }));
  let activeRow = active;
  let reads = 0;
  const library = fixtureLibrary(async (config, args) => {
    reads += 1;
    assert.equal(config.tableId, "tblAnalysis");
    assert.equal(args[3], "user");
    return basePage([activeRow, ...draftRows]);
  });
  const handler = fixtureHandler({ readAnalysisDiagramTemplates: library.read });
  const first = await request(handler, "GET", CONFIG_PATH);
  assert.equal(first.status, 200);
  assert.deepEqual(first.json.templates[0], {
    code: active.code, label: active.label, version: active.version, recordId: active.recordId, sha256: active.sha256,
  });
  assert.equal(first.json.templates.length, 18);
  for (const [index, item] of first.json.templates.slice(1).entries()) {
    assert.deepEqual(item, { code: draftRows[index].code, label: draftRows[index].label, reason: "该分析图模板尚未上架" });
  }
  assert.ok(first.json.templates.every(item => !Object.hasOwn(item, "prompt")));
  assert.doesNotMatch(JSON.stringify(first.json), /不可暴露的草稿|保留墙体/);

  activeRow = asset({ version: 2, recordId: "recAnalysisTwo", prompt: "新版固定正文" });
  assert.deepEqual(await request(handler, "GET", CONFIG_PATH), first);
  assert.equal(reads, 1);
  const refreshed = await request(handler, "POST", `${CONFIG_PATH}/refresh`);
  assert.equal(refreshed.status, 200);
  assert.equal(reads, 2);
  assert.equal(refreshed.json.templates[0].version, 2);
  assert.equal(refreshed.json.templates[0].sha256, activeRow.sha256);
  assert.ok(!JSON.stringify(refreshed.json).includes(activeRow.prompt));
});

test("固定提示词库对跨页上架冲突逐编码拦截，失败的主动刷新可以重试", async () => {
  const active = asset();
  const duplicate = asset({ code: "analysis-duplicate", recordId: "recDuplicateA" });
  const filledPage = Array.from({ length: 198 }, (_, index) => ({
    code: "unrelated", label: "", version: 1, recordId: `recOther${index}`, prompt: "",
  }));
  const offsets = [];
  let fail = false;
  const library = fixtureLibrary(async (_config, args) => {
    const offset = Number(args[args.indexOf("--offset") + 1]);
    offsets.push(offset);
    if (fail) throw new Error("内部请求报错正文");
    if (!offset) return basePage([active, duplicate, ...filledPage], true);
    return basePage([
      { ...duplicate, recordId: "recDuplicateB", version: 2 },
      asset({ code: "analysis-incomplete", recordId: "recIncomplete", prompt: " \n " }),
    ]);
  });
  const initial = await library.read();
  assert.deepEqual(offsets, [0, 200]);
  assert.deepEqual(initial.templates[0], active);
  assert.match(initial.templates[1].reason, /多个上架/);
  assert.match(initial.templates[2].reason, /不完整/);
  assert.ok(initial.templates.slice(1).every(item => !Object.hasOwn(item, "prompt")));

  fail = true;
  const handler = fixtureHandler({ readAnalysisDiagramTemplates: library.read });
  const failure = await request(handler, "POST", `${CONFIG_PATH}/refresh`);
  assert.equal(failure.status, 503);
  assert.doesNotMatch(failure.json.error, /内部请求报错正文/);
  fail = false;
  assert.deepEqual((await library.read()).templates, initial.templates);
  assert.deepEqual(offsets, [0, 200, 0, 0, 200]);
});

test("版本、状态、旧参数及伪造提示词在飞书同步检查和模型请求前拦截", async () => {
  const active = asset();
  const draft = asset({ code: "analysis-draft-only", label: "待验证模板", recordId: "recDraftOnly" });
  const duplicate = asset({ code: "analysis-duplicate", label: "双上架模板", recordId: "recDuplicateA" });
  const library = fixtureLibrary(async () => basePage([
    active, { ...draft, status: "待验证" }, duplicate, { ...duplicate, recordId: "recDuplicateB", version: 2 },
  ]));
  const handler = fixtureHandler({
    readAnalysisDiagramTemplates: library.read,
    generationJobs: { enqueue() { assert.fail("无效任务不应入队"); } },
    generationService: { executeForMode() { assert.fail("无效任务不应调用模型"); } },
    verifySyncContract() { assert.fail("无效任务不应校验归档合同"); },
  });

  const invalid = [
    [jobBody(active, { analysisTemplateVersion: 2 }), 409, /版本已变更/],
    [jobBody(active, { analysisTemplateRecordId: "recDifferent" }), 409, /版本已变更/],
    [jobBody(active, { analysisTemplateSha256: "0".repeat(64) }), 409, /版本已变更/],
    [jobBody(active, { analysisTemplateCode: "analysis-missing" }), 409, /没有飞书上架/],
    [jobBody(draft), 409, /尚未上架/],
    [jobBody(duplicate), 409, /多个上架/],
    [jobBody(active, { analysisTemplateCode: undefined }), 400, /请选择分析图模板/],
    [jobBody(active, { prompt: "客户端试图换词" }), 400, /由飞书模板提供/],
    [jobBody(active, { referenceImages: [] }), 400, /上传 1 张/],
    [jobBody(active, { referenceImages: [BASE_SOURCE, BASE_SOURCE] }), 400, /上传 1 张/],
    [jobBody(active, { referenceImages: [{ ...BASE_SOURCE, dataUrl: "data:image/png;base64,YQ==" }] }), 400, /真实尺寸/],
    [jobBody(active, { featureMode: "free" }), 400, /仅适用于分析图/],
  ];
  const itemSpoof = jobBody(active);
  itemSpoof.items[0].input.prompt = "逐项试图换词";
  invalid.push([itemSpoof, 400, /由飞书模板提供/]);
  for (const [body, status, message] of invalid) {
    const rejected = await request(handler, "POST", JOBS_PATH, body);
    assert.equal(rejected.status, status, rejected.json.error);
    assert.match(rejected.json.error, message);
  }

  for (const legacyField of ["analysisType", "analysisPaletteId", "analysisStyleId"]) {
    const legacy = await request(handler, "POST", JOBS_PATH, jobBody(active, { [legacyField]: "legacy" }));
    assert.ok([400, 409].includes(legacy.status));
    assert.match(legacy.json.error, /刷新工作台并选择飞书分析图模板/);
  }
});

test("任务入队冻结作者正文与版本，强刷和同 ID 重试后送模及归档仍逐字一致", async () => {
  const active = asset();
  let current = active;
  const requests = [];
  const archives = [];
  const readOptions = [];
  const queued = Promise.withResolvers();
  const jobs = createGenerationJobRegistry();
  const generationJobs = {
    ...jobs,
    enqueue(jobId, properties, task) {
      return jobs.enqueue(jobId, properties, async update => {
        await queued.promise;
        return task(update);
      });
    },
  };
  const handler = fixtureHandler({
    generationJobs, generationService: imageService(requests, archives),
    async readAnalysisDiagramTemplates(options) {
      readOptions.push(options);
      return { templates: [current] };
    },
  });
  const body = jobBody(active);
  const accepted = await request(handler, "POST", JOBS_PATH, body);
  assert.equal(accepted.status, 202);
  assert.equal(accepted.json.job.result, null);
  assert.equal(requests.length, 0);

  current = asset({ version: 2, recordId: "recRefreshed", prompt: "后来更新的作者正文" });
  assert.equal((await request(handler, "POST", `${CONFIG_PATH}/refresh`)).json.templates[0].version, 2);
  assert.equal((await request(handler, "POST", JOBS_PATH, body)).status, 202);
  queued.resolve();

  const job = await getFinishedJob(handler, body);
  assert.equal(job.status, "success");
  const [outcome] = job.result.outcomes;
  assert.equal(outcome.status, "fulfilled", outcome.reason?.message);
  assert.equal(requests.length, 1);
  assert.equal(archives.length, 1);
  assert.deepEqual(readOptions, [{ forceRefresh: true }, { forceRefresh: true }]);
  assert.equal(requests[0].model, "gpt-image-2.6-sunburst");
  assert.equal(requests[0].images[0].image_url, BASE_SOURCE.dataUrl);
  assert.equal(requests[0].prompt, active.prompt);

  const { value } = outcome;
  const archive = archives[0];
  for (const [key, expected] of Object.entries(templateFields(active))) {
    assert.deepEqual(value.request[key], expected);
    assert.deepEqual(archive.workflow[key], expected);
  }
  assert.equal(value.finalPrompt, active.prompt);
  assert.equal(archive.finalPrompt, active.prompt);
  assert.equal(archive.sourcePrompt, "");
  assert.equal(archive.workflow.feature, "analysis-diagram");
  const fields = buildRecordFields({ ...archive, actualSize: "2048x1536", featureOptions: ["自由生图", "分析图"] });
  assert.equal(fields["标题"], "分析图 · 室内动线分析");
  assert.equal(fields["功能"], "分析图");
  assert.equal(fields["原始 Prompt"], "");
  assert.equal(fields["最终 Prompt"], active.prompt);
  assert.deepEqual(JSON.parse(fields["生成参数"]).workflow, archive.workflow);
});

test("立早色彩模板要求空间原图和版式参考按序送模，拒绝单图和只支持单图的模型", async () => {
  const color = asset({ code: "analysis-lizao-color", label: "住宅空间色彩搭配分析",
    prompt: "只从图1取色，图2只参考版式。" });
  const bytes = await sharp({ create: { width: 3, height: 2, channels: 3, background: "#f40" } }).png().toBuffer();
  const layout = { dataUrl: `data:image/png;base64,${bytes.toString("base64")}`, name: "版式参考.png", type: "image/png" };
  const referenceImages = [BASE_SOURCE, layout];
  const requests = [];
  const archives = [];
  let syncChecks = 0;
  const handler = fixtureHandler({
    generationJobs: createGenerationJobRegistry(), generationService: imageService(requests, archives),
    readAnalysisDiagramTemplates: async () => ({ templates: [color] }),
    verifySyncContract() { syncChecks += 1; },
  });

  const missingLayout = await request(handler, "POST", JOBS_PATH, jobBody(color));
  assert.equal(missingLayout.status, 400);
  assert.match(missingLayout.json.error, /空间原图和版式参考图/);
  const unsupportedModel = await request(handler, "POST", JOBS_PATH,
    jobBody(color, { modelKey: "aiTextureEnhancement", referenceImages }));
  assert.equal(unsupportedModel.status, 400);
  assert.match(unsupportedModel.json.error, /支持两张参考图的模型/);
  assert.equal(syncChecks, 0);

  const body = jobBody(color, { referenceImages });
  assert.equal((await request(handler, "POST", JOBS_PATH, body)).status, 202);
  const [outcome] = (await getFinishedJob(handler, body)).result.outcomes;
  assert.equal(outcome.status, "fulfilled", outcome.reason?.message);
  assert.equal(syncChecks, 1);
  assert.deepEqual(requests[0].images.map(image => image.image_url), referenceImages.map(image => image.dataUrl));
  assert.deepEqual(archives[0].referenceImages.map(image => image.fileName), referenceImages.map(image => image.name));
  assert.equal(requests[0].prompt, color.prompt);
});
