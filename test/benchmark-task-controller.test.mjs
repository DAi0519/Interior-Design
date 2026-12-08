/**
 * [INPUT]: 依赖 Benchmark 任务控制器、内存会话、请求及定时器替身
 * [OUTPUT]: 验证回包丢失与刷新同号恢复、停止中防重、旧服务兼容及评分原输入
 * [POS]: test 的 Benchmark 任务状态行为测试，不访问模型、网络或飞书
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createBenchmarkTaskController } from "../public/benchmark-task-controller.js";

function fixture({ respond, wait, storage = new Map() }) {
  const calls = [];
  const updates = [];
  const task = createBenchmarkTaskController({
    storage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key) },
    createId: kind => `${kind}-client-id`,
    api(path, { method = "GET", body } = {}) {
      const call = { method, path, input: body && JSON.parse(body) };
      calls.push(call);
      return respond(call);
    },
    onUpdate: (job, status) => updates.push({ job, ...status }),
    onTerminal() {},
    openPanel() {},
    wait,
  });
  return { calls, storage, task, last: () => updates.at(-1) };
}

test("首次提交回包丢失时保留编号，刷新和回查只走原 GET", async () => {
  const first = fixture({ respond() { throw new Error("连接中断"); } });
  const clientIds = { supportsClientJobIds: true };
  await first.task.submit("generation", { experimentId: "EXP" }, clientIds);
  await first.task.submit("generation", { experimentId: "EXP" }, clientIds);
  assert.equal(first.last().recovering, true);
  assert.equal(first.calls.length, 1);
  assert.deepEqual(first.calls[0].input, { confirm: true, experimentId: "EXP", jobId: "generation-client-id" });

  let reads = 0;
  const reopened = fixture({ storage: first.storage, respond({ path }) {
    assert.equal(path, "/api/benchmark/jobs/generation-client-id");
    reads += 1;
    if (reads === 1) return { job: { jobId: "generation-other", status: "success" } };
    if (reads === 2) throw Object.assign(new Error("暂时查不到"), { statusCode: 404 });
    return { job: { jobId: "generation-client-id", kind: "generation", status: "success", completed: 3 } };
  } });
  await reopened.task.check({ restore: true });
  assert.equal(reopened.last().recovering, true);
  await reopened.task.check();
  assert.equal(reopened.last().recovering, true);
  await reopened.task.check();
  assert.equal(reopened.last().recovering, false);
  assert.equal(reopened.last().job.completed, 3);
  assert.deepEqual(reopened.calls.map(call => call.method), ["GET", "GET", "GET"]);
});

test("停止保留同一任务，忽略迟到的运行状态且重复点击只发一次停止请求", async () => {
  const queued = [];
  const job = { jobId: "generation-client-id", kind: "generation", status: "running", completed: 2 };
  let polls = 0;
  const f = fixture({
    wait() {
      const pending = Promise.withResolvers();
      queued.push(pending);
      return pending.promise;
    },
    respond({ path }) {
      if (path.endsWith("/run")) return { job };
      if (path.endsWith("/cancel")) return { job: { ...job, status: "cancelling" } };
      return { job: polls++ ? { ...job, status: "cancelled" } : job };
    },
  });
  await f.task.submit("generation", {}, { supportsClientJobIds: true });
  await setImmediate();
  await f.task.cancel();
  await f.task.cancel();
  assert.equal(f.last().job.status, "cancelling");
  queued.shift().resolve();
  await setImmediate();
  assert.equal(f.last().job.status, "cancelling");
  queued.shift().resolve();
  await setImmediate();
  assert.equal(f.last().job.status, "cancelled");
  assert.equal(f.last().job.completed, 2);
  assert.deepEqual(f.calls.map(call => [call.method, call.path]), [
    ["POST", "/api/benchmark/experiments/run"],
    ["POST", "/api/benchmark/jobs/generation-client-id/cancel"],
    ["GET", "/api/benchmark/jobs/generation-client-id"],
    ["GET", "/api/benchmark/jobs/generation-client-id"],
  ]);
});

test("旧服务继续使用服务分配的编号，评分保留原实验和范围", async () => {
  const input = { experimentId: "EXISTING", caseIds: ["CASE-1"], scorerModelKey: "gpt" };
  const f = fixture({ respond() {
    return { job: { jobId: "review-server-id", kind: "review", status: "failed", phase: "review" } };
  } });
  await f.task.submit("review", input);
  await setImmediate();
  assert.deepEqual(f.calls[0].input, { ...input, confirm: true });
  assert.equal(f.last().job.jobId, "review-server-id");
  assert.deepEqual(f.task.reviewInput(), input);
  const reopened = fixture({ storage: f.storage });
  assert.deepEqual(reopened.task.reviewInput(), input);
});
