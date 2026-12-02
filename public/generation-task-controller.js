/**
 * [INPUT]: 依赖生成任务存储/阶段推导、服务端任务查询与结果上下文恢复、结果呈现器和忙碌状态回调
 * [OUTPUT]: 提供按功能的任务恢复、忙碌状态、首次可见揭示和对应任务的对比原图
 * [POS]: public 的生成任务交互层，连接纯状态契约与页面 DOM，不组装生图业务请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import {
  generationTaskView,
  readGenerationTasks,
  saveGenerationTask,
} from "./generation-task-state.js";

function wait(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

export function bindGenerationTaskController({
  generationResults,
  getFeatureMode,
  onBusy,
  canPresent = () => true,
  canShowTask = () => true,
  storage = window.sessionStorage,
  restoreResult = null,
}) {
  const followers = new Map();
  const jobs = new Map();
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
    onBusy(current.stage === "loading", { view: current, task: currentTask, running: jobs.get(jobId)?.status === "running" });
    if (!canShowTask(currentTask)) return;
    if (current.stage === "empty") generationResults.showEmpty();
    if (current.stage === "loading") generationResults.showLoading(current.message);
    if (current.stage === "error") {
      pendingReveals.delete(featureMode);
      generationResults.showError(current.message);
    }
    if (current.stage === "results") {
      generationResults.showResults(current.outcomes, {
        comparisonImage: current.comparisonImage,
        featureMode,
        jobId,
        reveal: pendingReveals.get(featureMode) === jobId,
      });
      pendingReveals.delete(featureMode);
    }
  }

  async function load(jobId) {
    const response = await fetch(`/api/generation-jobs/${encodeURIComponent(jobId)}`);
    const body = await response.json().catch(() => ({}));
    if (response.status === 404) return { jobId, status: "missing" };
    if (!response.ok) {
      throw new Error(body.error || `任务查询失败（${response.status}）`);
    }
    return body.job;
  }

  function follow(currentTask) {
    if (followers.has(currentTask.jobId)) return followers.get(currentTask.jobId);
    const follower = (async () => {
      while (true) {
        let job = await load(currentTask.jobId);
        if (job.status === "missing" && Date.now() - currentTask.createdAt < 15_000) {
          await wait(750);
          continue;
        }
        if (job.status === "success" && restoreResult) {
          const restored = await restoreResult(currentTask, job).catch(() => null);
          if (restored?.comparisonImage) comparisonImages.set(currentTask.jobId, restored.comparisonImage);
          if (restored?.job) job = restored.job;
        }
        jobs.set(currentTask.jobId, job);
        if (job.status === "running" && task(currentTask.featureMode)?.jobId === currentTask.jobId) {
          pendingReveals.set(currentTask.featureMode, currentTask.jobId);
        }
        if (getFeatureMode() === currentTask.featureMode) render();
        if (job.status !== "running") return job;
        await wait(750);
      }
    })().finally(() => followers.delete(currentTask.jobId));
    followers.set(currentTask.jobId, follower);
    return follower;
  }

  function resume() {
    for (const currentTask of tasks.values()) {
      void follow(currentTask).catch((error) => {
        jobs.set(currentTask.jobId, {
          error: error.message,
          jobId: currentTask.jobId,
          status: "failed",
        });
        if (getFeatureMode() === currentTask.featureMode) render();
      });
    }
  }

  return {
    follow,
    render,
    resume,
    setJob(jobId, job) {
      jobs.set(jobId, job);
    },
    start(currentTask, { comparisonImage = null } = {}) {
      comparisonImages.delete(task(currentTask.featureMode)?.jobId);
      tasks.set(currentTask.featureMode, currentTask);
      pendingReveals.set(currentTask.featureMode, currentTask.jobId);
      if (comparisonImage?.dataUrl) {
        comparisonImages.set(currentTask.jobId, comparisonImage);
      }
      jobs.delete(currentTask.jobId);
      saveGenerationTask(storage, currentTask);
      render();
    },
    task,
    view,
  };
}
