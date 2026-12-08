/**
 * [INPUT]: 依赖本地任务引用、服务端出图任务快照、ComfyUI/API 阶段消息与设计系统的任务反馈语义
 * [OUTPUT]: 对外提供按功能保存的原任务及终态凭证、区分已确认结果与待确认状态的结果区视图
 * [POS]: public 的生成任务恢复状态层，只保存任务引用而不复制图片结果
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { taskFeedback } from "./design-system/task-feedback.js";

export const GENERATION_TASK_STORAGE_KEY = "canvas-lab:generation-tasks:v1";
const FEATURE_MODES = new Set([
  "analysisDiagram",
  "effectBeautification",
  "effectEnhancement",
  "textureEnhancement",
  "lightingTransfer",
  "emptyRoom",
  "roomRenovation",
  "free",
  "imageUpscale",
  "imageMultiAngle",
  "imageOutpaint",
  "imageMaskFill",
  "imageRelight",
  "panoramaEnhancement",
  "refinedModel",
  "styleTransfer",
  "whiteModel",
]);

function validTask(task) {
  return task
    && FEATURE_MODES.has(task.featureMode)
    && typeof task.jobId === "string"
    && task.jobId.startsWith("generation-")
    && typeof task.loadingLabel === "string";
}

export function createGenerationTask({
  createId = () => crypto.randomUUID(),
  featureMode,
  loadingLabel,
  models,
  now = Date.now,
}) {
  if (!FEATURE_MODES.has(featureMode)) {
    throw new TypeError("生成功能不支持任务恢复");
  }
  return {
    createdAt: now(),
    featureMode,
    items: models.map(({ key, label }) => ({ key, label })),
    jobId: `generation-${createId()}`,
    loadingLabel,
  };
}

export function readGenerationTasks(storage) {
  try {
    const parsed = JSON.parse(storage.getItem(GENERATION_TASK_STORAGE_KEY) || "{}");
    return Object.fromEntries(Object.entries(parsed).filter(
      ([featureMode, task]) => featureMode === task?.featureMode && validTask(task),
    ));
  } catch {
    return {};
  }
}

export function saveGenerationTask(storage, task) {
  const tasks = readGenerationTasks(storage);
  tasks[task.featureMode] = task;
  storage.setItem(GENERATION_TASK_STORAGE_KEY, JSON.stringify(tasks));
  return tasks;
}

export function generationTaskView(task, job, issue) {
  if (!task) return { stage: "empty" };
  const outcomes = Array.isArray(job?.result?.outcomes) ? job.result.outcomes : [];
  const generated = outcomes.filter(outcome => outcome.status === "fulfilled").length;
  const total = Number(job?.total) || task.items?.length || 0;
  if (issue) {
    const feedback = taskFeedback({ status: "unconfirmed", total: generated ? total : 0,
      generated, checking: issue.checking, detail: issue.detail });
    return { blocksStart: true, checking: Boolean(issue.checking), feedback, message: feedback.detail,
      ...(generated ? { stage: "results", outcomes } : { stage: "error" }) };
  }
  if (!job || job.status === "submitting" || job.status === "running") {
    const completed = Number(job?.completed) || 0;
    const imageToolMessage = ["imageUpscale", "imageOutpaint", "imageMultiAngle", "imageMaskFill", "imageRelight", "panoramaEnhancement"].includes(task.featureMode)
      && (job?.stages?.comfyUi || job?.stages?.imageEdit)
      ? job.message
      : null;
    const feedback = taskFeedback({ status: job?.status === "submitting" ? "submitting" : "running" });
    const message = imageToolMessage || (job?.status === "submitting" ? feedback.title
      : completed > 0 ? `已处理 ${completed} / ${total} 张` : task.loadingLabel);
    return { blocksStart: true, feedback, message, stage: "loading" };
  }
  const feedback = taskFeedback({ status: job.status === "success" ? "finished" : "failed", total, generated });
  if (job.status === "missing") {
    return { feedback: { ...feedback, kind: "expired", title: "原任务记录已过期" },
      message: "已确认结束的任务记录已不在本机。", stage: "error" };
  }
  if (!generated) {
    const reasons = [...new Set(outcomes.map(outcome => outcome.reason?.message).filter(Boolean))];
    return { feedback, message: job.error || reasons.join("\n") || "本轮未生成图片", retry: true, stage: "error" };
  }
  return { feedback, outcomes, stage: "results" };
}
