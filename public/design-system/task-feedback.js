/**
 * [INPUT]: 依赖宿主给出的任务状态、出图与归档计数及现有反馈节点
 * [OUTPUT]: 提供任务文案、反馈区域及保留原画布的提示，协调危险色、实时播报和等候占位
 * [POS]: 设计系统的任务反馈组件，供主工作台、批量跑图和独立工作区消费
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const TASK_STATUS = {
  idle: { kind: "idle", title: "待运行" },
  submitting: { kind: "running", title: "正在提交任务" },
  running: { kind: "running", title: "正在出图" },
  unconfirmed: { kind: "unconfirmed", title: "任务状态待确认" },
  failed: { kind: "error", title: "出图失败" },
  partial: { kind: "partial", title: "部分出图" },
  finished: { kind: "success", title: "出图完成" },
};

const SYNC_STATUS = {
  syncing: { label: "飞书同步中" },
  synced: { label: "已同步飞书" },
  failed: { label: "飞书同步失败", action: "重试同步" },
  unconfirmed: { label: "飞书同步待确认", action: "检查同步状态" },
};

export function taskFeedback({
  status = "idle", total = 0, generated = 0, syncStatus, synced, checking = false, detail = "",
} = {}) {
  let phase = status;
  if (status === "finished" || status === "failed") {
    if (generated === 0) phase = "failed";
    else phase = generated < total ? "partial" : "finished";
  }
  const sync = SYNC_STATUS[syncStatus];
  const unconfirmed = phase === "unconfirmed";
  return {
    ...TASK_STATUS[phase],
    detail: detail || (unconfirmed ? "已保留原任务，可重新检查进度。" : ""),
    generationLabel: total > 0 ? `已出图 ${generated} / ${total} 张` : generated > 0 ? `已出图 ${generated} 张` : "",
    syncLabel: sync?.label || "",
    syncCount: sync && generated > 0 && synced !== undefined ? `已同步 ${synced} / ${generated} 张` : "",
    actionLabel: unconfirmed ? checking ? "正在检查…" : "检查现有任务" : "",
    syncActionLabel: sync?.action || "",
  };
}

export function renderTaskFeedbackRegion({ region, heading, message, preview, icon }, {
  kind, title, detail, alertOnError = false,
}) {
  if (region && kind && region.dataset.state !== kind) region.dataset.state = kind;
  if (alertOnError) region.setAttribute("role", kind === "error" ? "alert" : "status");
  if (heading && title !== undefined) {
    if (heading.textContent !== title) heading.textContent = title;
    heading.hidden = !title;
  }
  if (message && detail !== undefined && message.textContent !== detail) message.textContent = detail;
  if (preview) {
    const running = kind === "running";
    preview.hidden = !running;
    message?.classList.toggle("generation-feedback-text", running);
  }
  icon?.classList.toggle("hidden", kind !== "error");
}

export function bindWorkspaceTaskNotice(host) {
  const notice = host.ownerDocument.createElement("p");
  notice.className = "workspace-task-notice ds-type-caption";
  notice.setAttribute("role", "status");
  notice.hidden = true;
  host.prepend(notice);
  return (feedback) => {
    const text = feedback ? [feedback.title, feedback.detail].filter(Boolean).join(" · ") : "";
    notice.hidden = !text;
    notice.setAttribute("data-state", feedback?.kind || "");
    if (notice.textContent !== text) notice.textContent = text;
  };
}

export function workspaceTaskError(error, { pending, submitted = true } = {}) {
  if (submitted && error.statusCode === 404) return { kind: "expired", title: "任务已过期", detail: "可检查设置后手动开始新任务。" };
  if (pending) {
    const feedback = taskFeedback({ status: "unconfirmed" });
    return { ...feedback, detail: `点击“${feedback.actionLabel}”继续查询。` };
  }
  if (!submitted) return { kind: "error", title: "请求未接受", detail: error.message };
  return taskFeedback({ status: "failed", detail: error.message });
}
