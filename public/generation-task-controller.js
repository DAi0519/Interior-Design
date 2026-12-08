/**
 * [INPUT]: 依赖任务引用、共享任务监控、统一 API 和结果呈现器
 * [OUTPUT]: 提供生成提交和恢复、提交阶段反馈、查询不明时只读原任务及按功能保留成片与对比原图
 * [POS]: public 的生成任务交互层，连接纯状态契约与页面 DOM，不组装生图业务请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import {
  generationTaskView,
  readGenerationTasks,
  saveGenerationTask,
} from "./generation-task-state.js?v=3";
import { confirmTaskSnapshot, isTaskSubmissionRejected, watchTask } from "./design-system/task-monitor.js";

const JOBS_PATH = "/api/generation-jobs";
const JOB_QUERY_TIMEOUT_MS = 12_000;
const JOB_SUBMISSION_TIMEOUT_MS = 90_000;
const waitForPoll = () => new Promise(resolve => setTimeout(resolve, 750));

function confirmedJob(body, jobId) {
  const job = confirmTaskSnapshot(body?.job, jobId);
  if (job.status === "success" && !Array.isArray(job.result?.outcomes)) {
    throw new Error("原任务回执不完整");
  }
  return job;
}

export function bindGenerationTaskController({
  api,
  generationResults,
  getFeatureMode,
  onBusy,
  canPresent = () => true,
  canShowTask = () => true,
  storage = window.sessionStorage,
  restoreResult = null,
  wait = waitForPoll,
}) {
  const followers = new Map();
  const jobs = new Map();
  const issues = new Map();
  const dispatching = new Set();
  const comparisonImages = new Map();
  const pendingReveals = new Map();
  const tasks = new Map(Object.entries(readGenerationTasks(storage)));

  function task(featureMode = getFeatureMode()) {
    return tasks.get(featureMode);
  }

  function view(featureMode = getFeatureMode()) {
    const currentTask = task(featureMode);
    const current = generationTaskView(
      currentTask,
      currentTask ? jobs.get(currentTask.jobId) : null,
      currentTask ? issues.get(currentTask.jobId) : null,
    );
    return current.stage === "results"
      ? { ...current, featureMode, comparisonImage: comparisonImages.get(currentTask.jobId) || null }
      : current;
  }

  function render() {
    const featureMode = getFeatureMode();
    if (featureMode === "styleDna" || !canPresent()) return;
    const currentTask = task(featureMode);
    const current = view(featureMode);
    const jobId = currentTask?.jobId;
    const status = jobs.get(jobId)?.status;
    onBusy(current.stage === "loading", { view: current, task: currentTask,
      running: status === "running", submitting: status === "submitting" });
    if (!canShowTask(currentTask)) return;
    if (current.stage === "empty") generationResults.showEmpty();
    if (current.stage === "loading") generationResults.showLoading(current.message, current.feedback);
    if (current.stage === "error") {
      if (!current.blocksStart) pendingReveals.delete(featureMode);
      generationResults.showError(current.message, current);
    }
    if (current.stage === "results") {
      generationResults.showResults(current.outcomes, {
        comparisonImage: current.comparisonImage,
        featureMode,
        feedback: current.feedback,
        checking: current.checking,
        jobId,
        reveal: pendingReveals.get(featureMode) === jobId,
      });
      if (!current.blocksStart) pendingReveals.delete(featureMode);
    }
  }

  async function load(jobId) {
    const body = await api(`${JOBS_PATH}/${encodeURIComponent(jobId)}`, { signal: AbortSignal.timeout(JOB_QUERY_TIMEOUT_MS) });
    return confirmedJob(body, jobId);
  }

  function renderCurrent(currentTask) {
    if (getFeatureMode() === currentTask.featureMode && task()?.jobId === currentTask.jobId) render();
  }

  function markUnconfirmed(currentTask, detail) {
    issues.set(currentTask.jobId, { detail });
    renderCurrent(currentTask);
  }

  function record(currentTask, job) {
    const { jobId, featureMode } = currentTask;
    jobs.set(jobId, job);
    issues.delete(jobId);
    const storedTask = task(featureMode);
    if (storedTask?.jobId === jobId) {
      if (job.status === "running") pendingReveals.set(featureMode, jobId);
      if (["success", "failed"].includes(job.status) && storedTask.settled !== true) {
        const settledTask = { ...storedTask, settled: true };
        tasks.set(featureMode, settledTask);
        try { saveGenerationTask(storage, settledTask); } catch { /* 保留已读到的终态。 */ }
      }
    }
    renderCurrent(currentTask);
  }

  function follow(currentTask, firstJob) {
    if (followers.has(currentTask.jobId)) return followers.get(currentTask.jobId);
    const follower = watchTask({
      initial: firstJob,
      wait,
      async read() {
        try {
          return await load(currentTask.jobId);
        } catch (error) {
          if (error.statusCode === 404 && task(currentTask.featureMode)?.settled === true) {
            return { jobId: currentTask.jobId, status: "missing" };
          }
          markUnconfirmed(currentTask, error.statusCode === 404
            ? "暂未查到原任务。请检查连接后再次查询，原任务编号已保留。"
            : "暂时无法读取原任务，请检查连接后再次查询。");
          return null;
        }
      },
      async onSnapshot(job) {
        if (job.result?.outcomes?.some(outcome => outcome.status === "fulfilled") && restoreResult) {
          const restored = await restoreResult(currentTask, job).catch(() => null);
          if (restored?.comparisonImage) comparisonImages.set(currentTask.jobId, restored.comparisonImage);
          if (restored?.job) job = restored.job;
        }
        record(currentTask, job);
        return job;
      },
    }).finally(() => followers.delete(currentTask.jobId));
    followers.set(currentTask.jobId, follower);
    return follower;
  }

  function resume() {
    for (const currentTask of tasks.values()) void follow(currentTask);
  }

  function check() {
    const currentTask = task();
    const issue = issues.get(currentTask?.jobId);
    if (!issue || issue.checking) return null;
    issues.set(currentTask.jobId, { ...issue, checking: true });
    render();
    return follow(currentTask);
  }

  async function submit(currentTask, request) {
    const { featureMode, jobId } = currentTask;
    if (task(featureMode)?.jobId !== jobId || jobs.get(jobId)?.status !== "submitting"
      || dispatching.has(jobId) || issues.has(jobId)) return null;
    dispatching.add(jobId);
    let accepted;
    try {
      accepted = confirmedJob(await api(JOBS_PATH, { method: "POST", body: JSON.stringify(request),
        signal: AbortSignal.timeout(JOB_SUBMISSION_TIMEOUT_MS) }), jobId);
    } catch (error) {
      if (isTaskSubmissionRejected(error, [409, 429])) record(currentTask, { jobId, status: "failed", error: error.message });
      else markUnconfirmed(currentTask, "提交回执未确认。请检查原任务，原任务编号已保留。");
      return null;
    } finally {
      dispatching.delete(jobId);
    }
    return follow(currentTask, accepted);
  }

  return {
    check,
    render,
    resume,
    showUnsubmittedError(currentTask, error) {
      record(currentTask, { jobId: currentTask.jobId, status: "failed", error });
    },
    start(currentTask, { comparisonImage = null } = {}) {
      if (view(currentTask.featureMode).blocksStart) return false;
      saveGenerationTask(storage, currentTask);
      const previousId = task(currentTask.featureMode)?.jobId;
      comparisonImages.delete(previousId);
      jobs.delete(previousId);
      issues.delete(previousId);
      tasks.set(currentTask.featureMode, currentTask);
      pendingReveals.set(currentTask.featureMode, currentTask.jobId);
      if (comparisonImage?.dataUrl) {
        comparisonImages.set(currentTask.jobId, comparisonImage);
      }
      jobs.set(currentTask.jobId, { status: "submitting" });
      render();
      return true;
    },
    submit,
    task,
    view,
  };
}
