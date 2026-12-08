/**
 * [INPUT]: 依赖统一 API、共享任务监控、会话存储和 Beta 批次状态
 * [OUTPUT]: 提供提交、原任务只读恢复、轻量进度轮询与底栏可见状态比较
 * [POS]: public 的批量任务监控数据层，由 beta-app.js 挂载
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { confirmTaskSnapshot, isTaskSubmissionRejected, watchTask } from "./design-system/task-monitor.js";

const FOREGROUND_INTERVAL_MS = 800;
const BACKGROUND_INTERVAL_MS = 5_000;
const JOB_STORAGE_KEY = "canvas-lab:beta-run-job";
const PENDING_JOB_KEY = "canvas-lab:beta-run-pending";
const QUERY_TIMEOUT_MS = 12_000;
const SUBMISSION_TIMEOUT_MS = 90_000;

async function readJob(api, path, jobId) {
  const { job } = await api(path, { signal: AbortSignal.timeout(QUERY_TIMEOUT_MS) });
  return confirmTaskSnapshot(job, jobId);
}

function waitForPoll(page) {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      page.removeEventListener("visibilitychange", wake);
      resolve();
    };
    const wake = () => { if (!page.hidden) finish(); };
    const timer = setTimeout(finish, page.hidden ? BACKGROUND_INTERVAL_MS : FOREGROUND_INTERVAL_MS);
    page.addEventListener("visibilitychange", wake);
  });
}

function monitorSnapshot(job) {
  return JSON.stringify([job.status, job.completed, job.total, job.stages?.generated,
    job.stages?.synced, job.message, job.error, job.result?.warnings]);
}

export function betaJobSummaryChanged(previous, job) {
  const hasSyncedResults = (item) => Number(item?.stages?.synced ?? item?.completed) > 0;
  return previous?.jobId !== job?.jobId || previous?.status !== job?.status
    || previous?.total !== job?.total || hasSyncedResults(previous) !== hasSyncedResults(job);
}

export async function followBetaJob(api, jobId, onChange, page = document) {
  const path = `/api/beta/jobs/${encodeURIComponent(jobId)}?view=progress`;
  let previous;
  await waitForPoll(page);
  return watchTask({
    read: () => readJob(api, path, jobId),
    wait: () => waitForPoll(page),
    onSnapshot(job) {
      const current = monitorSnapshot(job);
      if (current !== previous || job.status !== "running") onChange(job);
      previous = current;
    },
  });
}

export function createBetaJobMonitor({ api, storage, onChange, follow = followBetaJob }) {
  let job = null;
  let trackedId = storage.getItem(JOB_STORAGE_KEY);
  let pendingId = storage.getItem(PENDING_JOB_KEY);
  let recovering = Boolean(trackedId || pendingId);
  let submitting = false;
  let checking = false;
  let following = false;
  let error = "";
  let retryScope = null;

  const report = () => onChange(job, { recovering, submitting, checking, error, retryScope });
  function accept(snapshot, expectedId) {
    job = confirmTaskSnapshot(snapshot, expectedId);
    retryScope = job.result?.retryScope || retryScope;
    if (trackedId !== job.jobId) storage.setItem(JOB_STORAGE_KEY, job.jobId);
    trackedId = job.jobId;
    if (pendingId) storage.removeItem(PENDING_JOB_KEY);
    pendingId = null;
    recovering = false;
    error = "";
  }

  async function followCurrent() {
    following = true;
    try {
      await follow(api, trackedId, snapshot => { accept(snapshot); report(); });
    } catch (cause) {
      recovering = true;
      error = cause.message;
      report();
    } finally {
      following = false;
    }
  }

  async function check() {
    const id = pendingId || trackedId;
    if (!id || submitting || checking || following) return;
    checking = true;
    recovering = true;
    report();
    let found = false;
    try {
      const snapshot = await readJob(api, `/api/beta/jobs/${encodeURIComponent(id)}`, id);
      accept(snapshot, id);
      found = true;
    } catch (cause) {
      error = cause.message;
      if (!job && trackedId && trackedId !== id) {
        try {
          job = await readJob(api, `/api/beta/jobs/${encodeURIComponent(trackedId)}`, trackedId);
        } catch { /* 保留原请求的确认状态和错误。 */ }
      }
    } finally {
      checking = false;
      report();
    }
    if (found && job.status === "running") await followCurrent();
  }

  async function submit(payload) {
    if (submitting || recovering || checking || following || job?.status === "running") return;
    const body = JSON.stringify(payload);
    storage.setItem(PENDING_JOB_KEY, payload.jobId);
    pendingId = payload.jobId;
    retryScope = payload.retryScope || null;
    submitting = true;
    error = "";
    report();
    let accepted = false;
    try {
      const { job: snapshot } = await api("/api/beta/jobs", { method: "POST", body,
        signal: AbortSignal.timeout(SUBMISSION_TIMEOUT_MS) });
      accept(snapshot, payload.jobId);
      accepted = true;
    } catch (cause) {
      if (isTaskSubmissionRejected(cause)) {
        storage.removeItem(PENDING_JOB_KEY);
        pendingId = null;
      } else recovering = true;
      error = cause.message;
    } finally {
      submitting = false;
      report();
    }
    if (accepted && job.status === "running") await followCurrent();
  }

  function clear() {
    if (recovering || submitting || checking || following || job?.status === "running") return false;
    storage.removeItem(JOB_STORAGE_KEY);
    trackedId = null;
    job = null;
    error = "";
    report();
    return true;
  }

  return { check, clear, submit };
}
