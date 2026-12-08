/**
 * [INPUT]: 依赖 node:test/assert、内存节点和 Beta 任务监控渲染器
 * [OUTPUT]: 验证批次分阶段反馈、只读恢复、连接异常与轮询保留链接
 * [POS]: test 的批量跑图监控回归，仅使用内存状态
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { betaJobWarnings, betaRecoveryActions, renderBetaMonitor, renderBetaWarnings } from "../public/beta-results.js";
import { createBetaJobMonitor } from "../public/beta-job-monitor.js";

test("预警保留逐项阶段与原始原因，旧批次错误和连接错误均可见", () => {
  const warnings = [{ runId: "failed-1", stage: "sync", message: "费用回读不一致", label: "样本 · Flux" }];
  const job = { status: "failed", error: "1 张失败", result: { warnings } };
  const actual = betaJobWarnings(job, "网络断开");
  assert.equal(actual.length, 2);
  assert.equal(actual[0].stage, "connection");
  assert.deepEqual(actual[1], warnings[0]);
  assert.notEqual(actual[1], warnings[0]);
  assert.equal(betaJobWarnings({ status: "failed", error: "旧任务失败" })[0].message, "旧任务失败");
  assert.deepEqual(betaJobWarnings({ status: "success", result: { warnings: [] } }), []);
});

function monitorNode(tag) {
  return {
    tag, ownerDocument: { createElement: monitorNode }, dataset: {}, style: {}, children: [],
    append(...children) {
      for (const child of children) child.parent = this;
      this.children.push(...children);
    },
    remove() {
      this.parent.children.splice(this.parent.children.indexOf(this), 1);
    },
    setAttribute(name, value) { this[name] = value; },
    removeAttribute(name) { delete this[name]; },
  };
}

test("预警使用安全文本，轮询时保留同一明细链接并移除已恢复的预警", () => {
  const node = monitorNode;
  const container = node("div");
  const count = node("small");
  const warning = { runId: "run-1", stage: "sync", label: "<img onerror=alert(1)>", message: "附件校验失败" };
  const render = warnings => renderBetaWarnings({ container, count, job: { jobId: "batch-1", status: "running", result: { warnings } } });
  render([{ ...warning, recordUrl: "javascript:alert(1)" }]);
  assert.equal(count.textContent, "1 项");
  const [row] = container.children;
  assert.deepEqual(row.children.map((child) => child.tag), ["strong", "span", "p"]);
  assert.equal(row.children[0].textContent, "飞书同步失败");
  assert.equal(row.children[1].textContent, "<img onerror=alert(1)>");

  const linkedWarning = { ...warning, recordUrl: "https://example.test/record" };
  render([linkedWarning]);
  const link = row.children[3];
  assert.equal(link.href, linkedWarning.recordUrl);
  render([{ ...warning, runId: "run-2" }, { ...linkedWarning, message: "正在重读附件" }]);
  assert.equal(container.children[0], row);
  assert.equal(row.children[3], link);
  assert.equal(row.children[2].textContent, "正在重读附件");
  render([{ ...warning, stage: "archive" }]);
  assert.equal(row.children[0].textContent, "飞书建档失败");
  render([]);
  assert.equal(count.textContent, "");
  assert.equal(container.children.length, 0);
});

test("监控按批次状态显示进度，请求错误只展示一次，运行中保留自动重试提示", () => {
  const ids = ["jobStatus", "jobProgress", "jobProgressLabel", "monitorWarnings",
    "monitorWarningsCount", "monitorWarningsSection", "monitorRefresh", "generationProgressTrack",
    "generationProgressBar", "generationProgressCount", "jobProgressTrack", "jobProgressBar", "jobProgressCount"];
  const ui = Object.fromEntries(ids.map(id => [id, monitorNode("div")]));
  renderBetaMonitor(ui, null);
  assert.equal(ui.jobStatus.textContent, "待运行");
  assert.equal(ui.jobProgress.hidden, true);
  assert.equal(ui.monitorWarningsSection.hidden, true);

  const warning = { label: "客厅", stage: "sync", message: "附件读取失败" };
  renderBetaMonitor(ui, {
    status: "running", total: 2, stages: { generated: 1, synced: 0 },
    result: { warnings: [warning] }, message: "客厅 · 附件读取失败 · 自动重试同步 2/3",
  });
  assert.equal(ui.jobProgress.hidden, false);
  assert.equal(ui.generationProgressCount.textContent, "1 / 2");
  assert.equal(ui.jobProgressCount.textContent, "0 / 2");
  assert.equal(ui.jobProgressLabel.textContent, "飞书同步中 · 客厅 · 自动重试同步 2/3");
  assert.equal(ui.monitorWarnings.children[0].children[2].textContent, warning.message);

  renderBetaMonitor(ui, null, { error: "连接中断", recovering: true });
  assert.equal(ui.jobProgress.hidden, true);
  assert.equal(ui.jobStatus.textContent, "任务状态待确认");
  assert.equal(ui.monitorWarnings.children.length, 1);
  assert.equal(ui.monitorWarnings.children[0].children[2].textContent, "连接中断");

  const partial = { status: "failed", total: 3, stages: { generated: 2, synced: 1 },
    result: { retryWork: { generate: 1, sync: 1, checkArchive: 0, blocked: 0 } } };
  renderBetaMonitor(ui, partial);
  assert.equal(ui.jobStatus.textContent, "部分出图");
  assert.equal(ui.jobProgressLabel.textContent, "飞书同步失败");
  assert.equal(ui.generationProgressCount.textContent, "2 / 3");
  assert.equal(ui.jobProgressCount.textContent, "1 / 2");
  assert.equal(ui.jobProgressTrack["aria-valuetext"], "已同步 1 / 2 张");
  assert.deepEqual(betaRecoveryActions(partial), { check: false, generation: "重试失败出图", sync: "重试同步" });

  renderBetaMonitor(ui, { ...partial, status: "running", result: { retryScope: "sync" } });
  assert.equal(ui.jobStatus.textContent, "部分出图");
  assert.equal(ui.jobProgressLabel.textContent, "飞书同步中");
  assert.equal(ui.jobProgressCount.textContent, "1 / 2");
  renderBetaMonitor(ui, { ...partial, stages: { generated: 2, synced: 2 }, result: {} });
  assert.equal(ui.jobProgressLabel.textContent, "已同步飞书");
  assert.equal(ui.jobProgressCount.textContent, "2 / 2");
  assert.equal(ui.jobProgressTrack["aria-valuetext"], "已同步 2 / 2 张");
  assert.deepEqual(betaRecoveryActions({ status: "failed", result: { retryWork: { checkArchive: 2, blocked: 1 } } }),
    { check: true, generation: "", sync: "检查同步状态" });
});

test("提交回包丢失后保留原编号，刷新只读检查，404 不解除执行保护", async () => {
  const saved = new Map();
  const storage = { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) };
  const pendingKey = "canvas-lab:beta-run-pending";
  const jobId = "beta-test-existing";
  const requests = [];
  const reports = [];
  let visible = false;
  const monitorOptions = {
    storage, onChange: (job, state) => reports.push({ job, ...state }),
    async api(path, options) {
      requests.push([path, options?.method || "GET"]);
      if (options?.method === "POST") {
        assert.equal(storage.getItem(pendingKey), jobId);
        throw new TypeError("网络中断");
      }
      if (!visible) throw Object.assign(new Error("暂未找到任务"), { statusCode: 404 });
      return { job: { jobId, status: "success", completed: 1, total: 1 } };
    },
  };
  await createBetaJobMonitor(monitorOptions).submit({ jobId });
  assert.equal(reports.at(-1).recovering, true);
  const afterRefresh = createBetaJobMonitor(monitorOptions);
  await afterRefresh.check();
  await afterRefresh.submit({ jobId: "beta-new" });
  assert.equal(afterRefresh.clear(), false);
  assert.equal(reports.at(-1).recovering, true);
  assert.equal(storage.getItem(pendingKey), jobId);
  visible = true;
  await afterRefresh.check();
  assert.equal(storage.getItem(pendingKey), undefined);
  assert.equal(reports.at(-1).recovering, false);
  assert.equal(reports.at(-1).job.jobId, jobId);
  assert.deepEqual(requests, [["/api/beta/jobs", "POST"], [`/api/beta/jobs/${jobId}`, "GET"], [`/api/beta/jobs/${jobId}`, "GET"]]);
});

test("确认拒绝的提交解除门禁，断开的同步恢复保留已知出图和归档计数", async () => {
  const saved = new Map([["canvas-lab:beta-run-job", "beta-original"], ["canvas-lab:beta-run-pending", "beta-sync-retry"]]);
  const storage = { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key) };
  const original = { jobId: "beta-original", status: "failed", stages: { generated: 2, synced: 1 }, total: 3 };
  let report;
  let retryReady = false;
  const monitor = createBetaJobMonitor({
    storage, onChange: (job, state) => { report = { job, ...state }; },
    async api(path, options) {
      if (options?.method === "POST") throw Object.assign(new Error("配置不可用"), { statusCode: 400 });
      if (path.endsWith("/beta-original")) return { job: original };
      if (!retryReady) throw new TypeError("网络中断");
      return { job: { ...original, jobId: "beta-sync-retry", stages: { generated: 2, synced: 2 } } };
    },
  });
  await monitor.check();
  assert.equal(report.job, original);
  assert.equal(report.recovering, true);
  retryReady = true;
  await monitor.check();
  assert.equal(report.job.stages.synced, 2);
  assert.equal(report.recovering, false);
  await monitor.submit({ jobId: "beta-invalid", retryScope: "generation" });
  assert.equal(report.error, "配置不可用");
  assert.equal(report.recovering, false);
  assert.equal(report.job.stages.synced, 2);
  assert.equal(storage.getItem("canvas-lab:beta-run-pending"), undefined);
});
