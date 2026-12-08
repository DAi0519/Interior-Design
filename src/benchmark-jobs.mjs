/**
 * [INPUT]: 依赖可选客户端任务 ID、任务类型、异步执行函数、停止信号和阶段更新
 * [OUTPUT]: 提供任务 ID 解析、幂等入队、停止、状态查询及忙碌检查
 * [POS]: src 的评测工作台进程内调度层，隔离长耗时生图与 AI 评分请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createHash, randomUUID } from "node:crypto";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function benchmarkJobId(kind, requested) {
  if (requested === undefined) return `${kind}-${randomUUID()}`;
  if (typeof requested === "string" && requested.startsWith(`${kind}-`)
    && UUID.test(requested.slice(kind.length + 1))) return requested;
  throw Object.assign(new Error("评测任务编号无效"), { statusCode: 400 });
}

function publicJob(job) {
  return {
    completed: job.completed,
    error: job.error,
    finishedAt: job.finishedAt,
    jobId: job.jobId,
    kind: job.kind,
    message: job.message,
    persisted: job.persisted,
    phase: job.phase,
    result: job.result,
    startedAt: job.startedAt,
    status: job.status,
    storage: job.storage,
    total: job.total,
  };
}

function cancellationError() {
  const error = new Error("用户已停止任务");
  error.name = "AbortError";
  return error;
}

function failureMessage(job) {
  const messages = {
    "config-write": "冻结生成配置失败",
    generation: "批量出图中断",
    preflight: "运行前检查失败",
    review: "AI 评分中断",
  };
  return messages[job.phase] || "任务执行失败";
}

export function createBenchmarkJobRegistry({ maxJobs = 50, now = Date.now } = {}) {
  const jobs = new Map();

  function enqueue(jobId, kind, task, input) {
    const fingerprint = input === undefined ? null : createHash("sha256").update(JSON.stringify(input)).digest("hex");
    const existing = jobs.get(jobId);
    if (existing) {
      if (kind !== existing.kind || fingerprint !== existing.fingerprint) {
        throw Object.assign(new Error("同一评测任务编号不能用于不同输入"), { statusCode: 409 });
      }
      return publicJob(existing);
    }
    while (jobs.size >= maxJobs) {
      const finished = [...jobs.entries()].find(
        ([, job]) => !["running", "cancelling"].includes(job.status),
      );
      if (!finished) break;
      jobs.delete(finished[0]);
    }
    const controller = new AbortController();
    const job = {
      completed: 0,
      error: null,
      fingerprint,
      finishedAt: null,
      jobId,
      kind,
      message: "任务已入队",
      persisted: false,
      phase: "queued",
      result: null,
      startedAt: now(),
      status: "running",
      storage: kind === "generation" ? "Benchmark Base" : "本地评分版本库",
      total: 0,
    };
    jobs.set(jobId, job);
    const update = (progress = {}) => {
      controller.signal.throwIfAborted();
      Object.assign(job, progress);
    };
    Promise.resolve()
      .then(() => task(update, { signal: controller.signal }))
      .then((result) => {
        controller.signal.throwIfAborted();
        job.finishedAt = now();
        job.persisted = true;
        job.result = result ?? null;
        job.status = "success";
        job.message = result?.failedImages
          ? `任务完成，${result.failedImages} 张出图失败`
          : "任务完成";
      })
      .catch((error) => {
        job.finishedAt = now();
        if (controller.signal.aborted) {
          job.error = null;
          job.status = "cancelled";
          job.message = "任务已停止，已完成结果已保留";
          return;
        }
        job.error = String(error?.message || "评测任务失败").slice(0, 1000);
        job.status = "failed";
        job.message = failureMessage(job);
      });
    Object.defineProperty(job, "controller", {
      enumerable: false,
      value: controller,
    });
    return publicJob(job);
  }

  return {
    cancel(jobId) {
      const job = jobs.get(String(jobId || ""));
      if (!job) return null;
      if (job.status !== "running") return publicJob(job);
      job.status = "cancelling";
      job.message = "正在停止，已完成结果会保留";
      job.controller.abort(cancellationError());
      return publicJob(job);
    },
    enqueue,
    hasActiveJobs() {
      return [...jobs.values()].some((job) => ["running", "cancelling"].includes(job.status));
    },
    get(jobId) {
      const job = jobs.get(String(jobId || ""));
      return job ? publicJob(job) : null;
    },
  };
}
