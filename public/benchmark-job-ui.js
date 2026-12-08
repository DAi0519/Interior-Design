/**
 * [INPUT]: 依赖共享执行按钮、任务反馈区域、Benchmark 任务阶段和归属面板
 * [OUTPUT]: 提供生成/评分进度、原任务检查、停止/继续与重试动作、冻结输入和持久化任务投影
 * [POS]: public 的 Benchmark 任务呈现组件，与 benchmark-app.js 的轮询编排和 benchmark-review-ui.js 的面板归属分责
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindActionButton } from "./design-system/action-button.js";
import { renderProgress } from "./design-system/progress.js";
import { renderTaskFeedbackRegion, taskFeedback } from "./design-system/task-feedback.js";

const JOB_PHASE_LABELS = {
  "config-write": "冻结生成配置",
  generation: "批量出图",
  preflight: "运行前检查",
  queued: "等待执行",
  review: "AI 评分",
};

const JOB_STATUS_LABELS = {
  cancelled: "已停止",
  cancelling: "停止中",
  failed: "失败",
  running: "运行中",
  success: "已完成",
};

export function canCancelGenerationJob(job) {
  return job?.kind === "generation" && job?.status === "running";
}

export function canResumeGenerationJob(job) {
  return job?.kind === "generation" && job?.status === "cancelled";
}

export function generationResumeInput(experiment) {
  if (experiment?.status !== "cancelled") {
    throw new Error("当前实验不是已停止状态");
  }
  if (!experiment.options || !experiment.experimentId) {
    throw new Error("当前实验缺少可恢复的冻结参数");
  }
  return {
    ...experiment.options,
    experimentId: experiment.experimentId,
    groupId: experiment.groupId || experiment.experimentId,
  };
}

export function generationRetryInput(experiment) {
  const failedImages = Number(experiment?.result?.failedImages || 0);
  if (experiment?.status !== "completed" || failedImages < 1) {
    throw new Error("当前实验没有可重试的失败出图");
  }
  if (!experiment.options || !experiment.experimentId) {
    throw new Error("当前实验缺少可恢复的冻结参数");
  }
  return {
    ...experiment.options,
    experimentId: experiment.experimentId,
    groupId: experiment.groupId || experiment.experimentId,
  };
}

export function persistedGenerationJob(experiment) {
  const failedImages = Number(experiment?.result?.failedImages || 0);
  const total = Number(experiment?.summary?.imageRuns || 0);
  const completed = experiment?.status === "completed"
    ? total
    : Math.min(total, Number(
      experiment?.summary?.processedImages ??
      experiment?.result?.processedImages ??
      experiment?.result?.generatedImages ??
      0,
    ));
  const failedPhase = JOB_PHASE_LABELS[experiment?.phase];
  return {
    completed,
    error: experiment?.error || null,
    jobId: experiment?.experimentId || "",
    kind: "generation",
    message: experiment?.status === "failed"
      ? `${failedPhase || "任务执行"}失败`
      : experiment?.status === "cancelled"
        ? "任务已停止，已完成结果已保留"
      : experiment?.status === "completed"
        ? failedImages ? `任务完成，${failedImages} 张出图失败` : "任务完成"
        : "任务运行中",
    persisted: experiment?.status === "completed" || experiment?.phase === "generation",
    phase: experiment?.phase || (experiment?.status === "completed" ? "generation" : "preflight"),
    result: experiment?.result || null,
    status: experiment?.status === "completed" ? "success" : experiment?.status,
    storage: "Benchmark Base",
    total,
  };
}

export function retryableFailedImages(job) {
  if (job?.kind === "review" || job?.status !== "success") return 0;
  return Math.max(0, Number(job?.result?.failedImages || 0));
}

export function reviewResumeLabel(job) {
  if (job?.phase !== "review" || job?.status !== "failed") return "";
  const total = Number(job.total || 0);
  const completed = Number(job.completed || 0);
  const remaining = Math.max(0, total - completed);
  return completed > 0 ? `继续评分剩余 ${remaining} 张` : `重试评分 ${remaining} 张`;
}

export function benchmarkJobFeedback(job, { recovering = false, operation } = {}) {
  if (recovering) return taskFeedback({ status: "unconfirmed", checking: operation === "checking" });
  if (operation === "submitting") return taskFeedback({ status: "submitting" });
  const detail = job.message || JOB_PHASE_LABELS[job.phase] || "任务运行中";
  if (job.status === "cancelling" || operation === "stopping" && job.status === "running") {
    return { kind: "running", title: "停止中", detail: "已完成结果会保留。" };
  }
  if (job.status === "cancelled") return { kind: "stopped", title: "已停止", detail };
  if (job.kind === "generation" && job.phase === "generation" && job.status === "running") {
    return taskFeedback({ status: "running", detail });
  }
  if (job.kind === "generation" && job.status === "success" && job.result) {
    const failed = retryableFailedImages(job);
    const generated = Object.hasOwn(job.result, "generatedImages")
      ? Number(job.result.generatedImages || 0) + Number(job.result.skippedImages || 0)
      : Math.max(0, Number(job.total || 0) - failed);
    const total = Number(job.total || 0) || generated + failed;
    return total ? taskFeedback({ status: "finished", total, generated, detail })
      : { kind: "success", title: "已完成", detail };
  }
  const kind = { running: "running", success: "success", failed: "error" }[job.status];
  const reviewTitle = { running: "评分中", success: "评分完成", failed: "评分未完成" }[job.status];
  return { kind, title: job.kind === "review" && job.phase === "review"
    ? reviewTitle : JOB_STATUS_LABELS[job.status], detail };
}

function failureCopy(job) {
  const error = String(job.error || "");
  const idConflict = error.includes("已存在但冻结参数不同");
  if (job.phase === "config-write" || job.phase === "preflight") {
    return {
      action: idConflict,
      advice: idConflict
        ? "当前实验 ID 已关联旧配置。生成新 ID 后重新生成计划，不会覆盖历史实验。"
        : "返回实验配置检查提示；修正后重新生成计划，再开始正式运行。",
      impact: "尚未进入出图阶段，模型没有被调用，也没有产生结果图。",
      title: idConflict ? "实验 ID 与历史冻结配置冲突" : "运行在出图前被拦截",
    };
  }
  if (job.phase === "generation") {
    return {
      action: false,
      advice: "保留当前实验 ID 重试，系统会沿用已写入数据并从可断点位置继续。",
      impact: "部分 Prompt、Run 或结果可能已写入 Benchmark Base，请勿新建实验 ID。",
      title: "批量出图已中断",
    };
  }
  if (job.phase === "review") {
    return {
      action: false,
      advice: "点击继续评分；系统会按 Run ID 跳过已有正式评分，只处理剩余结果。",
      impact: "Benchmark Base 中的生成结果不受影响，已保存的评分版本也会保留。",
      title: "AI 评分未完成",
    };
  }
  return {
    action: false,
    advice: "保留当前任务标识，检查技术详情后重试。",
    impact: job.persisted ? "已有业务数据已保留。" : "本次任务尚未完整落库。",
    title: "任务未完成",
  };
}

export function createJobRenderer({ byId, jobPanelFor, onCheck, onCancel, onResume, onRetry, onReviewResume }) {
  const checkAction = bindActionButton(byId("jobCheckButton"), { onActivate: onCheck });
  const cancelAction = bindActionButton(byId("jobCancelButton"), { onActivate: onCancel });
  const resumeAction = bindActionButton(byId("jobResumeButton"), { onActivate: onResume });
  const retryAction = bindActionButton(byId("jobRetryButton"), { onActivate: onRetry });
  const reviewResumeAction = bindActionButton(byId("jobReviewResumeButton"), { onActivate: onReviewResume });
  const card = byId("jobProgress");
  const heading = byId("jobStatus");
  const message = byId("jobMessage");

  function renderFailure(job, { recovering, locked, submitting }) {
    const visible = !recovering && job.status === "failed";
    const region = byId("jobFailure");
    region.classList.toggle("hidden", !visible);
    const canReviewResume = visible && reviewResumeLabel(job);
    byId("jobReviewResumeButton").classList.toggle("hidden", !canReviewResume);
    reviewResumeAction.update({ text: canReviewResume || "继续评分",
      state: submitting ? "running" : canReviewResume && !locked ? "ready" : "blocked" });
    if (!visible) return;
    const copy = failureCopy(job);
    renderTaskFeedbackRegion({
      region, heading: byId("jobFailureTitle"), message: byId("jobFailureImpact"),
    }, { kind: "error", title: copy.title, detail: copy.impact });
    byId("jobFailureAdvice").textContent = copy.advice;
    byId("jobError").textContent = job.error || "";
    byId("jobNewExperimentButton").classList.toggle("hidden", !copy.action);
  }

  return function renderJob(job, { recovering = false, operation = "", diagnostic = "", tracked = false } = {}) {
    card.classList.toggle("hidden", !job);
    if (!job) return;
    const focused = card.ownerDocument.activeElement;
    const reviewJob = jobPanelFor(job) === "review";
    const slot = byId(reviewJob ? "reviewJobSlot" : "generationJobSlot");
    if (card.parentElement !== slot) slot.append(card);
    const completed = Number(job.completed || 0);
    const total = Number(job.total || 0);
    const feedback = benchmarkJobFeedback(job, { recovering, operation });
    renderTaskFeedbackRegion({ region: card, heading, message }, feedback);
    if (diagnostic) message.setAttribute("title", diagnostic);
    else message.removeAttribute("title");
    byId("jobPhase").textContent = JOB_PHASE_LABELS[job.phase] || "后台任务";
    byId("jobId").textContent = job.jobId || "";
    byId("jobNumbers").textContent = total
      ? `${completed} / ${total}`
      : reviewJob ? "尚未进入评分" : "尚未进入出图";
    renderProgress(byId("jobBar"), {
      total: total || (job.status === "success" ? 1 : 0),
      value: completed || (job.status === "success" ? 1 : 0),
    });
    byId("jobStorage").textContent = job.persisted
      ? `业务数据已写入 ${job.storage || "Benchmark Base"}`
      : `尚未写入 ${job.storage || "Benchmark Base"}`;
    const failedImages = retryableFailedImages(job);
    const locked = recovering || Boolean(operation);
    const cancelling = job.status === "cancelling" || operation === "stopping";
    const canStop = !recovering && !reviewJob && tracked && operation !== "submitting" &&
      (canCancelGenerationJob(job) || cancelling);
    const canResume = !recovering && !reviewJob && canResumeGenerationJob(job);
    const canRetry = !recovering && !reviewJob && failedImages > 0;
    byId("jobCheckButton").classList.toggle("hidden", !recovering);
    checkAction.update({ state: operation === "checking" ? "running" : recovering ? "ready" : "blocked",
      text: feedback.actionLabel || "检查现有任务" });
    byId("jobCancelButton").classList.toggle("hidden", !canStop);
    cancelAction.update({ state: cancelling ? "running" : canStop && !locked ? "ready" : "blocked",
      text: cancelling ? "正在停止…" : "停止出图" });
    byId("jobResumeButton").classList.toggle("hidden", !canResume);
    resumeAction.update({ state: canResume && !locked ? "ready" : "blocked", text: "继续生成" });
    byId("jobRetryButton").classList.toggle("hidden", !canRetry);
    retryAction.update({ state: canRetry && !locked ? "ready" : "blocked", text: `重试 ${failedImages} 张失败出图` });
    renderFailure(job, { recovering, locked, submitting: operation === "submitting" });
    if (focused && card.contains(focused) && focused.closest(".hidden")) message.focus({ preventScroll: true });
  };
}
