/**
 * [INPUT]: 依赖共享任务回执核验与轮询、横评任务 API 及同标签会话存储
 * [OUTPUT]: 提供出图/评分提交、停止以及沿同一任务编号查询恢复的控制器
 * [POS]: public 的 Benchmark 任务数据层，给页面提供确认状态和可用动作
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { confirmTaskSnapshot, isTaskSubmissionRejected, watchTask } from "./design-system/task-monitor.js";

const ID_KEY = "benchmark.activeJobId";
const STATUS_KEY = "benchmark.activeJobStatus";
const REVIEW_INPUT_KEY = "benchmark.activeReviewInput";
const JOBS_PATH = "/api/benchmark/jobs";
const RUN_PATH = {
  generation: "/api/benchmark/experiments/run",
  review: "/api/benchmark/reviews/run",
};
const READ_TIMEOUT_MS = 12_000;
const COMMAND_TIMEOUT_MS = 20_000;
const STOP_STATUSES = ["cancelling", "cancelled"];
const isActive = (job) => job?.status === "running" || job?.status === "cancelling";

export function createBenchmarkTaskController({
  api, storage, onUpdate, onTerminal, onExpired, openPanel,
  createId = kind => `${kind}-${crypto.randomUUID()}`,
  wait = () => new Promise(resolve => setTimeout(resolve, 1800)),
}) {
  let activeId = storage.getItem(ID_KEY) || "";
  const savedStatus = storage.getItem(STATUS_KEY);
  let legacyRecord = Boolean(activeId && !savedStatus);
  let job = activeId ? { jobId: activeId, status: savedStatus, phase: "queued",
    kind: activeId.startsWith("review-") ? "review" : "generation" } : null;
  let recovering = Boolean(activeId);
  let following = false;
  let operation = "";
  let diagnostic = "";

  const notify = () => onUpdate(job, { recovering, operation, diagnostic, tracked: Boolean(activeId) });
  const route = id => `${JOBS_PATH}/${encodeURIComponent(id)}`;
  function store(snapshot) {
    job = snapshot;
    activeId = job?.jobId || "";
    legacyRecord = false;
    if (activeId) storage.setItem(ID_KEY, activeId);
    else storage.removeItem(ID_KEY);
    if (job?.status) storage.setItem(STATUS_KEY, job.status);
    else storage.removeItem(STATUS_KEY);
  }

  async function follow(initial) {
    if (!activeId || following) return;
    following = true;
    const id = activeId;
    let terminal = null;
    let expired = false;
    try {
      terminal = await watchTask({
        initial, wait, isActive,
        async read() {
          const { job: snapshot } = await api(route(id), { signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
          return confirmTaskSnapshot(snapshot, id, STOP_STATUSES);
        },
        onSnapshot(snapshot) {
          // --- 早于停止回执发起的读取可能仍报告运行中 ---
          if (job?.status === "cancelling" && snapshot.status === "running") return job;
          store(snapshot);
          recovering = false;
          diagnostic = "";
          if (operation === "checking") operation = "";
          notify();
          return snapshot;
        },
      });
    } catch (error) {
      if (error.statusCode === 404 && (legacyRecord || job?.status && !isActive(job))) {
        store(null);
        recovering = false;
        expired = true;
      } else {
        recovering = true;
        diagnostic = error.message;
      }
    } finally {
      following = false;
      if (operation === "checking") operation = "";
      if (terminal && !operation) operation = "settling";
      notify();
    }
    if (expired) onExpired?.();
    if (terminal) {
      try {
        await onTerminal(terminal);
      } finally {
        if (operation === "settling") { operation = ""; notify(); }
      }
    }
  }

  async function submit(kind, input, { supportsClientJobIds = false } = {}) {
    if (operation || recovering || following || isActive(job)) return;
    const previous = job;
    const previousReview = storage.getItem(REVIEW_INPUT_KEY);
    const id = supportsClientJobIds ? createId(kind) : "";
    const body = JSON.stringify({ ...input, confirm: true, ...(id ? { jobId: id } : {}) });
    store({ jobId: id, kind, phase: "queued", status: "running" });
    if (kind === "review" && id) storage.setItem(REVIEW_INPUT_KEY, JSON.stringify({ id, input }));
    operation = "submitting";
    openPanel(job);
    notify();
    let snapshot;
    try {
      const { job: reply } = await api(RUN_PATH[kind], {
        method: "POST", body, signal: AbortSignal.timeout(COMMAND_TIMEOUT_MS),
      });
      snapshot = confirmTaskSnapshot(reply, id, STOP_STATUSES);
      store(snapshot);
      if (kind === "review" && !id) storage.setItem(REVIEW_INPUT_KEY, JSON.stringify({ id: activeId, input }));
    } catch (error) {
      if (id && !isTaskSubmissionRejected(error, [404, 409, 429])) {
        recovering = true;
        diagnostic = error.message;
      } else {
        store(previous);
        if (previousReview) storage.setItem(REVIEW_INPUT_KEY, previousReview);
        else storage.removeItem(REVIEW_INPUT_KEY);
        throw error;
      }
    } finally {
      operation = "";
      notify();
    }
    if (snapshot) void follow(snapshot);
  }

  async function cancel() {
    if (!activeId || operation || recovering || job?.kind !== "generation" || job.status !== "running") return;
    operation = "stopping";
    notify();
    const id = activeId;
    try {
      const { job: reply } = await api(`${route(id)}/cancel`, {
        method: "POST", body: "{}", signal: AbortSignal.timeout(COMMAND_TIMEOUT_MS),
      });
      const snapshot = confirmTaskSnapshot(reply, id, STOP_STATUSES);
      if (isActive(job)) store(snapshot);
    } catch (error) {
      if (isActive(job)) {
        recovering = true;
        diagnostic = error.message;
      }
    } finally {
      operation = "";
      notify();
    }
    if (isActive(job)) return follow();
  }

  function check({ restore = false } = {}) {
    if (!activeId || operation || following) return;
    if (restore) openPanel(job);
    operation = "checking";
    notify();
    return follow();
  }

  function clear() {
    if (operation || recovering || isActive(job)) return false;
    store(null);
    notify();
    return true;
  }

  function reviewInput() {
    try {
      const saved = JSON.parse(storage.getItem(REVIEW_INPUT_KEY));
      if (activeId && saved?.id === activeId) return saved.input;
    } catch { /* --- 兼容旧会话 --- */ }
    return null;
  }

  return { cancel, check, clear, notify, reviewInput, submit, hasJob: () => Boolean(activeId) };
}
