/**
 * [INPUT]: 依赖 Benchmark 任务呈现和共享 DOM 替身
 * [OUTPUT]: 验证任务阶段、同号检查、部分进度、停止与继续、评分断点和操作保焦
 * [POS]: test 的 Benchmark 任务呈现回归，不访问 Base 或模型
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { FixtureElement } from "./choice-element-fixture.mjs";

import {
  benchmarkJobFeedback,
  canCancelGenerationJob,
  canResumeGenerationJob,
  createJobRenderer,
  generationResumeInput,
  generationRetryInput,
  persistedGenerationJob,
  reviewResumeLabel,
  retryableFailedImages,
} from "../public/benchmark-job-ui.js";
import { jobPanelFor } from "../public/benchmark-review-ui.js";

test("只有运行中的生成任务显示停止出图", () => {
  assert.equal(canCancelGenerationJob({ kind: "generation", status: "running" }), true);
  assert.equal(canCancelGenerationJob({ kind: "generation", status: "cancelled" }), false);
  assert.equal(canCancelGenerationJob({ kind: "review", status: "running" }), false);
});

test("已停止的生成任务显示真实进度并沿用冻结参数继续", () => {
  const experiment = {
    experimentId: "EXP-STOPPED",
    groupId: "EXP-STOPPED",
    options: { caseIds: ["CASE-1"], maxCases: 1 },
    status: "cancelled",
    summary: { imageRuns: 668, processedImages: 143 },
  };
  const job = persistedGenerationJob(experiment);
  const input = generationResumeInput(experiment);

  assert.equal(job.completed, 143);
  assert.equal(job.total, 668);
  assert.equal(canResumeGenerationJob(job), true);
  assert.equal(input.experimentId, "EXP-STOPPED");
  assert.deepEqual(input.caseIds, ["CASE-1"]);
  assert.throws(() => generationResumeInput({ ...experiment, status: "completed" }), /不是已停止状态/);
});

test("评分失败卡显示剩余结果的继续动作", () => {
  assert.equal(reviewResumeLabel({ completed: 1, phase: "review", status: "failed", total: 16 }), "继续评分剩余 15 张");
  assert.equal(reviewResumeLabel({ completed: 0, phase: "review", status: "failed", total: 16 }), "重试评分 16 张");
  assert.equal(reviewResumeLabel({ completed: 1, phase: "generation", status: "failed", total: 16 }), "");
});

const partialExperiment = {
  completedAt: "2026-08-05T04:00:00.000Z",
  experimentId: "EXP-PARTIAL",
  groupId: "EXP-PARTIAL",
  options: {
    caseIds: ["CASE-1"],
    draftConfig: { imageModelKeys: ["banana2", "aiTextureEnhancement"] },
    maxCases: 1,
  },
  result: { failedImages: 1, generatedImages: 3, skippedImages: 0 },
  status: "completed",
  summary: { imageRuns: 4 },
};

test("部分失败的持久化任务保留完整进度并暴露重试数量", () => {
  const job = persistedGenerationJob(partialExperiment);

  assert.equal(job.completed, 4);
  assert.equal(job.total, 4);
  assert.equal(job.message, "任务完成，1 张出图失败");
  assert.equal(retryableFailedImages(job), 1);
});

test("失败出图沿用同一实验与冻结参数发起断点重试", () => {
  const input = generationRetryInput(partialExperiment);

  assert.equal(input.experimentId, "EXP-PARTIAL");
  assert.equal(input.groupId, "EXP-PARTIAL");
  assert.deepEqual(input.caseIds, ["CASE-1"]);
  assert.deepEqual(input.draftConfig.imageModelKeys, ["banana2", "aiTextureEnhancement"]);
  assert.throws(
    () => generationRetryInput({ ...partialExperiment, result: { failedImages: 0 } }),
    /没有可重试的失败出图/,
  );
});

test("任务状态统一语义，已处理数与实际出图数各自呈现", () => {
  const partial = persistedGenerationJob(partialExperiment);
  assert.equal(benchmarkJobFeedback(partial).title, "部分出图");
  assert.equal(benchmarkJobFeedback(partial).generationLabel, "已出图 3 / 4 张");
  assert.equal(benchmarkJobFeedback({ ...partial, status: "running" }).title, "正在出图");
  assert.equal(benchmarkJobFeedback({ ...partial, status: "cancelling" }).title, "停止中");
  assert.equal(benchmarkJobFeedback({ kind: "review", phase: "review", status: "running" }).title, "评分中");
});

test("停止键保焦防重复，原任务待确认只暴露检查动作", () => {
  const doc = {};
  const nodes = new Map();
  function byId(id) {
    if (!nodes.has(id)) nodes.set(id, Object.assign(new FixtureElement("div", doc), {
      getAttribute(name) { return this.attributes.get(name) ?? null; },
      removeAttribute(name) { this.attributes.delete(name); },
    }));
    return nodes.get(id);
  }
  const card = byId("jobProgress");
  const check = byId("jobCheckButton");
  const cancel = byId("jobCancelButton");
  const resume = byId("jobResumeButton");
  const retry = byId("jobRetryButton");
  card.append(check, cancel, resume, retry, byId("jobMessage"));
  let checks = 0;
  let cancellations = 0;
  const render = createJobRenderer({ byId, jobPanelFor, onCheck: () => { checks += 1; },
    onCancel: () => { cancellations += 1; } });
  const active = { kind: "generation", jobId: "original-id", phase: "generation", status: "running", completed: 2, total: 4 };
  render(active, { tracked: true });
  cancel.focus();
  cancel.emit("click");
  render(active, { tracked: true, operation: "stopping" });
  assert.equal(doc.activeElement, cancel);
  assert.equal(cancel.disabled, false);
  assert.equal(cancel.getAttribute("aria-busy"), "true");
  cancel.emit("click");
  assert.equal(cancellations, 1);

  render(active, { tracked: true, recovering: true });
  assert.equal(doc.activeElement, byId("jobMessage"));
  assert.equal(byId("jobId").textContent, active.jobId);
  assert.equal(byId("jobNumbers").textContent, "2 / 4");
  assert.equal(byId("jobStatus").textContent, "任务状态待确认");
  assert.equal(cancel.classList.contains("hidden"), true);
  assert.equal(resume.classList.contains("hidden"), true);
  assert.equal(retry.classList.contains("hidden"), true);
  assert.equal(check.textContent, "检查现有任务");
  check.emit("click");
  assert.equal(checks, 1);
});
