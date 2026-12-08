/**
 * [INPUT]: 依赖 node:test/assert、内存任务存储、模拟同源 API 与生成任务控制器和视图
 * [OUTPUT]: 保障任务状态、分功能恢复、局部成片和请求不明时只读原任务
 * [POS]: test 的生成页恢复状态测试，不访问真实浏览器存储
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  createGenerationTask,
  generationTaskView,
  readGenerationTasks,
  saveGenerationTask,
} from "../public/generation-task-state.js";
import { bindGenerationTaskController } from "../public/generation-task-controller.js";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test("白模与自由生图任务按功能独立保留", () => {
  const storage = memoryStorage();
  const whiteModel = createGenerationTask({
    createId: () => "white-123456789",
    featureMode: "whiteModel",
    loadingLabel: "正在生成白模",
    models: [{ key: "seedream5", label: "Seedream 5.0" }],
    now: () => 1,
  });
  const free = createGenerationTask({
    createId: () => "free-1234567890",
    featureMode: "free",
    loadingLabel: "正在自由生图",
    models: [{ key: "seedream5", label: "Seedream 5.0" }],
    now: () => 2,
  });
  saveGenerationTask(storage, whiteModel);
  saveGenerationTask(storage, free);
  assert.deepEqual(Object.keys(readGenerationTasks(storage)).sort(), [
    "free",
    "whiteModel",
  ]);
});

test("全景图美化任务可独立恢复", () => {
  const storage = memoryStorage();
  const task = createGenerationTask({
    createId: () => "panorama-123456",
    featureMode: "panoramaEnhancement",
    loadingLabel: "正在美化全景图",
    models: [{ key: "gptImage2", label: "GPT Image 2" }],
  });
  saveGenerationTask(storage, task);
  assert.equal(readGenerationTasks(storage).panoramaEnhancement.jobId, task.jobId);
});

test("效果图氛围转换与美化分别恢复，不覆盖任务引用", () => {
  const storage = memoryStorage();
  for (const featureMode of ["effectEnhancement", "effectBeautification"]) {
    saveGenerationTask(storage, createGenerationTask({
      createId: () => `${featureMode}-123456`,
      featureMode,
      loadingLabel: `正在运行 ${featureMode}`,
      models: [{ key: "gptImage2", label: "GPT Image 2" }],
    }));
  }
  const restored = readGenerationTasks(storage);
  assert.equal(restored.effectEnhancement.featureMode, "effectEnhancement");
  assert.equal(restored.effectBeautification.featureMode, "effectBeautification");
  assert.notEqual(restored.effectEnhancement.jobId, restored.effectBeautification.jobId);
});

test("任务快照稳定推导加载、结果与过期状态", () => {
  const task = createGenerationTask({
    createId: () => "white-123456789",
    featureMode: "whiteModel",
    loadingLabel: "正在生成白模",
    models: [
      { key: "a", label: "A" },
      { key: "b", label: "B" },
    ],
  });
  const running = generationTaskView(task, { completed: 1, status: "running", total: 2 });
  assert.equal(running.message, "已处理 1 / 2 张");
  assert.equal(running.stage, "loading");
  assert.equal(running.blocksStart, true);
  const outcomes = [{ status: "fulfilled" }, { status: "rejected" }];
  const partial = generationTaskView(task, {
    result: { outcomes },
    status: "success",
  });
  assert.equal(partial.stage, "results");
  assert.equal(partial.outcomes, outcomes);
  assert.equal(partial.feedback.title, "部分出图");
  assert.equal(partial.feedback.generationLabel, "已出图 1 / 2 张");
  assert.equal(generationTaskView(task, { status: "missing" }).stage, "error");
});

test("图片超分优先显示 ComfyUI 排队与执行阶段", () => {
  const task = createGenerationTask({
    createId: () => "upscale-12345678",
    featureMode: "imageUpscale",
    loadingLabel: "正在用 SeedVR2 超分到 8K…",
    models: [{ key: "seedvr2_1mp", label: "SeedVR2 · 8K" }],
  });
  assert.equal(generationTaskView(task, {
    message: "8K 超分已提交 ComfyUI，正在排队",
    stages: { comfyUi: "queued" },
    status: "running",
  }).message, "8K 超分已提交 ComfyUI，正在排队");
  assert.equal(generationTaskView(task, {
    message: "ComfyUI 正在执行 8K 超分",
    stages: { comfyUi: "executing" },
    status: "running",
  }).message, "ComfyUI 正在执行 8K 超分");
});

test("Sunburst 扩图恢复 API 编辑阶段与原始错误", () => {
  const task = createGenerationTask({
    createId: () => "outpaint-12345678",
    featureMode: "imageOutpaint",
    loadingLabel: "正在扩图…",
    models: [{ key: "gptImage25Sunburst", label: "GPT Image 2.5 Sunburst" }],
  });
  const running = generationTaskView(task, {
    message: "Sunburst 正在执行扩图",
    stages: { imageEdit: "executing" },
    status: "running",
  });
  assert.equal(running.stage, "loading");
  assert.equal(running.message, "Sunburst 正在执行扩图");
  const failed = generationTaskView(task, {
    error: "输出尺寸不符合扩图画布",
    stages: { imageEdit: "failed" },
    status: "failed",
  });
  assert.equal(failed.stage, "error");
  assert.equal(failed.message, "输出尺寸不符合扩图画布");
  assert.equal(failed.retry, true);
});

function recoveryFixture(storage = memoryStorage()) {
  const calls = [];
  const responses = [];
  const task = createGenerationTask({
    createId: () => "texture-123456789",
    featureMode: "textureEnhancement", loadingLabel: "正在增强质感",
    models: [{ key: "a", label: "A" }, { key: "b", label: "B" }],
  });
  const results = [];
  const errors = [];
  const controller = bindGenerationTaskController({
    api: async (path, options) => {
      calls.push([options?.method || "GET", path]);
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return response;
    },
    generationResults: { showLoading() {}, showError: message => errors.push(message), showEmpty() {},
      showResults: (outcomes, context) => results.push({ outcomes, ...context }) },
    getFeatureMode: () => task.featureMode, onBusy() {}, storage, wait: async () => {},
  });
  const path = `/api/generation-jobs/${task.jobId}`;
  return { calls, controller, errors, path, responses, results, storage, task };
}

test("提交无回执后只查询原 ID，锁住同一功能的新提交并保留部分成片", async () => {
  const { calls, controller, path, responses, results, storage, task } = recoveryFixture();
  const request = { jobId: task.jobId };
  const outcomes = [{ status: "fulfilled", value: { images: [{ url: "/result.png" }] } }, { status: "rejected" }];
  responses.push(new Error("提交响应超时"), Object.assign(new Error("未找到"), { statusCode: 404 }),
    { job: { jobId: task.jobId, status: "success", total: 2, result: { outcomes } } });
  assert.equal(controller.start(task), true);
  assert.equal(controller.view().feedback.title, "正在提交任务");
  await controller.submit(task, request);
  assert.equal(controller.view().feedback.title, "任务状态待确认");
  assert.equal(controller.view().feedback.actionLabel, "检查现有任务");
  assert.equal(controller.start({ ...task, jobId: "duplicate" }), false);
  assert.equal(await controller.submit(task, request), null);
  const checking = controller.check();
  assert.equal(controller.view().feedback.actionLabel, "正在检查…");
  assert.equal(controller.check(), null);
  await checking;
  assert.equal(controller.view().blocksStart, true);
  await controller.check();
  assert.deepEqual(calls, [["POST", "/api/generation-jobs"], ["GET", path], ["GET", path]]);
  assert.equal(results.at(-1).feedback.title, "部分出图");
  assert.equal(results.at(-1).outcomes, outcomes);
  assert.equal(readGenerationTasks(storage)[task.featureMode].settled, true);
});

test("恢复时读任务失败不会丢掉原 ID，确认过的终态过期可以新开任务", async () => {
  const { controller, calls, path, responses, storage, task } = recoveryFixture();
  assert.equal(controller.start(task), true);
  responses.push(new Error("查询超时"));
  controller.resume();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [["GET", path]]);
  assert.equal(controller.view().feedback.kind, "unconfirmed");
  assert.equal(controller.view().blocksStart, true);
  responses.push({ job: { jobId: task.jobId, status: "failed", error: "出图服务已拒绝" } });
  await controller.check();
  assert.equal(controller.view().feedback.kind, "error");
  assert.equal(controller.view().retry, true);

  const reopened = recoveryFixture(storage);
  reopened.responses.push(Object.assign(new Error("已过期"), { statusCode: 404 }));
  reopened.controller.resume();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reopened.controller.view().feedback.kind, "expired");
  assert.equal(reopened.controller.start({ ...task, jobId: "generation-new-12345678" }), true);
});

test("确认被拒的提交不会启动轮询，允许修正后再生成", async () => {
  const { controller, calls, responses, task } = recoveryFixture();
  responses.push(Object.assign(new Error("参数无效"), { statusCode: 400 }));
  controller.start(task);
  await controller.submit(task, { jobId: task.jobId });
  assert.deepEqual(calls, [["POST", "/api/generation-jobs"]]);
  assert.equal(controller.view().message, "参数无效");
  assert.equal(controller.view().retry, true);
});

test("读状态中断时保留已经确认的成片，并区分检查中与新生成", async () => {
  const { controller, path, calls, responses, results, task } = recoveryFixture();
  const outcomes = [{ status: "fulfilled", value: { images: [{ url: "/result.png" }] } }];
  controller.start(task);
  responses.push({ job: { jobId: task.jobId, status: "running", total: 2, result: { outcomes } } }, new Error("轮询超时"));
  await controller.submit(task, { jobId: task.jobId });
  const unknown = controller.view();
  assert.equal(unknown.stage, "results");
  assert.equal(results.at(-1).outcomes, outcomes);
  assert.equal(unknown.feedback.generationLabel, "已出图 1 / 2 张");
  assert.equal(unknown.feedback.actionLabel, "检查现有任务");
  assert.equal(unknown.blocksStart, true);
  assert.deepEqual(calls, [["POST", "/api/generation-jobs"], ["GET", path]]);
});
