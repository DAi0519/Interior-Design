/**
 * [INPUT]: 依赖 node:test/assert、内存节点和 Beta 任务监控渲染器
 * [OUTPUT]: 验证批次进度、运行重试提示、预警与连接异常、轮询保留链接
 * [POS]: test 的批量跑图监控回归，仅使用内存状态
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { betaJobWarnings, renderBetaMonitor, renderBetaWarnings } from "../public/beta-results.js";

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
  assert.equal(row.children[1].textContent, "<img onerror=alert(1)>");

  const linkedWarning = { ...warning, recordUrl: "https://example.test/record" };
  render([linkedWarning]);
  const link = row.children[3];
  assert.equal(link.href, linkedWarning.recordUrl);
  render([{ ...warning, runId: "run-2" }, { ...linkedWarning, message: "正在重读附件" }]);
  assert.equal(container.children[0], row);
  assert.equal(row.children[3], link);
  assert.equal(row.children[2].textContent, "正在重读附件");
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
  assert.equal(ui.jobProgressLabel.textContent, "客厅 · 自动重试同步 2/3");
  assert.equal(ui.monitorWarnings.children[0].children[2].textContent, warning.message);

  renderBetaMonitor(ui, null, { error: "连接中断", canRefresh: true });
  assert.equal(ui.jobProgress.hidden, true);
  assert.equal(ui.jobStatus.textContent, "请求失败");
  assert.equal(ui.monitorRefresh.hidden, false);
  assert.equal(ui.monitorWarnings.children.length, 1);
  assert.equal(ui.monitorWarnings.children[0].children[2].textContent, "连接中断");
});
