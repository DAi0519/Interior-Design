/**
 * [INPUT]: 依赖共享任务语义和进度、Beta 任务快照、飞书记录链接与页面请求错误
 * [OUTPUT]: 提供出图与同步反馈、恢复配置的真实状态、按阶段恢复动作、逐项预警和共享下拉
 * [POS]: public 的 Beta跑图监控预警组件，以安全文本呈现生成/归档/连接问题，结果继续在飞书查看
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { renderTaskFeedbackRegion, taskFeedback } from "./design-system/task-feedback.js";
import { renderProgress } from "./design-system/progress.js";

export function betaRetryAction(job) {
  const work = job?.result?.retryWork;
  const saved = "已成功结果保留";
  if (!work) return { summary: "暂无已确认的重试项", hint: "检查原批次状态后再决定如何处理。", disabled: true };
  const actions = [
    work.generate > 0 && `重新生成 ${work.generate} 张`,
    work.sync > 0 && `仅同步 ${work.sync} 张`,
    work.checkArchive > 0 && `先核对 ${work.checkArchive} 张归档`,
  ].filter(Boolean);
  return {
    summary: actions.join(" · ") || "无可重试项",
    hint: work.blocked > 0 ? `${work.blocked} 张无法自动恢复 · ${saved}` : saved,
    disabled: actions.length === 0,
  };
}

export function betaRecoveryActions(job) {
  const work = job?.result?.retryWork;
  if (job?.status !== "failed") return { check: false, generation: "", sync: "" };
  return {
    check: !work || work.blocked > 0,
    generation: work?.generate > 0 ? "重试失败出图" : "",
    sync: work?.sync > 0 ? taskFeedback({ syncStatus: "failed" }).syncActionLabel
      : work?.checkArchive > 0 ? taskFeedback({ syncStatus: "unconfirmed" }).syncActionLabel : "",
  };
}

export function betaTaskFeedback(job, { recovering = false, checking = false, submitting = false, retryScope = null } = {}) {
  const total = Number(job?.total) || 0;
  const generated = Number(job?.stages?.generated ?? (job?.status === "success" ? total : job?.completed)) || 0;
  const synced = Number(job?.stages?.synced ?? job?.completed) || 0;
  const scope = retryScope || job?.result?.retryScope || job?.retryScope;
  const work = job?.result?.retryWork;
  const running = submitting || job?.status === "running";
  const syncing = running && scope === "sync";
  const generatedAll = total > 0 && generated >= total;
  const onlyUnconfirmed = job?.status === "failed" && work?.blocked > 0
    && !(work.generate > 0 || work.sync > 0 || work.checkArchive > 0);
  const status = recovering || onlyUnconfirmed || syncing && generated === 0 ? "unconfirmed"
    : syncing || running && generatedAll && !submitting ? "finished"
      : submitting ? "submitting"
        : job?.status === "running" ? "running"
          : job?.status === "success" || job?.status === "failed" ? "finished" : "idle";
  const syncStatus = recovering && (syncing || scope === "sync") ? "unconfirmed" : syncing ? "syncing"
    : work?.sync > 0 ? "failed"
      : work?.checkArchive > 0 ? "unconfirmed"
        : generated > 0 && synced >= generated ? "synced"
          : generated > synced && recovering ? "unconfirmed"
            : generated > synced ? running ? "syncing" : "failed" : undefined;
  return taskFeedback({ status, total, generated, syncStatus, synced, checking,
    detail: onlyUnconfirmed ? "原任务的出图结果尚未确认。已成功结果保留。" : "" });
}

export function renderBetaRunBar(elements, controls, state, draftSummary, blockReason) {
  const { job, featureMode, taskState, betaConfig, betaConfigIssue, switchingTask, taskDirectoryReady } = state;
  const { recovering, checking, submitting, retryScope } = taskState;
  const running = submitting || job?.status === "running";
  const failed = job?.status === "failed";
  const retry = betaRecoveryActions(job);
  const feedback = betaTaskFeedback(job, taskState);
  const check = taskFeedback({ status: "unconfirmed", checking });
  const syncOnly = retryScope === "sync" && running;
  const primaryScope = retry.generation ? "generation" : retry.sync ? "sync" : null;
  const primaryLabel = retry[primaryScope];
  const supports = scope => betaConfig?.retryScopes?.includes(scope) === true;
  const retryNotice = failed && (retry.generation && !supports("generation") || retry.sync && !supports("sync"))
    ? betaConfigIssue || "更新工作台服务后可按阶段重试。" : "";
  const showCheck = recovering || retry.check && !running;
  const canDraft = featureMode && !failed && !running;

  elements.betaGenerationActions.hidden = recovering || !(running || canDraft || primaryLabel);
  elements.betaGenerationActions.classList.toggle("is-busy", running);
  elements.newBatchButton.hidden = !failed || running || recovering;
  elements.monitorBaseLink.hidden = !(Number(job?.stages?.synced ?? job?.completed) > 0 || job?.status === "success");
  elements.monitorRefresh.hidden = !showCheck;
  elements.monitorRetrySync.hidden = recovering || running || !(retry.generation && retry.sync);
  controls.check.update({ state: checking ? "running" : "ready", text: check.actionLabel });
  controls.sync.update({ state: supports("sync") ? "ready" : "blocked", text: retry.sync });

  const actionLabel = running ? syncOnly ? "同步中…" : "RUNNING…" : failed ? primaryLabel || "" : "START";
  const accessibleName = running ? syncOnly ? "飞书同步中" : feedback.title : failed ? primaryLabel || "" : "开始批量运行";
  const blocked = failed ? !supports(primaryScope) || switchingTask || !job?.jobId || !taskDirectoryReady : Boolean(blockReason);
  const recoveryAction = failed || syncOnly || running && retryScope === "generation";
  elements.runButton.toggleAttribute("data-recovery-action", recoveryAction);
  elements.runButton.classList.toggle("functional-accent-button", !recoveryAction);
  controls.run.update({ state: running ? "running" : blocked ? "blocked" : "ready", text: actionLabel, accessibleName });

  if (recovering || running || failed) {
    const summary = [feedback.title, job && feedback.generationLabel, feedback.syncLabel].filter(Boolean);
    const description = failed && !recovering && !running ? betaRetryAction(job) : null;
    updateText(elements.runSummary, summary.join(" · "));
    updateText(elements.runHint, [feedback.detail, description?.summary, description?.hint, retryNotice].filter(Boolean).join(" · "));
  } else {
    updateText(elements.runSummary, draftSummary);
    updateText(elements.runHint, canDraft ? blockReason || "结果自动同步飞书" : "");
  }
}

export function betaJobWarnings(job, error = "") {
  const warnings = Array.isArray(job?.result?.warnings) ? job.result.warnings : [];
  const normalized = warnings.filter((warning) => warning?.message).map((warning) => ({ ...warning }));
  if (!normalized.length && job?.status === "failed" && job.error) {
    normalized.push({ stage: "generation", label: "批次执行失败", message: job.error });
  }
  if (error && !normalized.some(warning => warning.message === error)) {
    normalized.unshift({ stage: "connection", label: "请求未完成", message: String(error) });
  }
  return normalized;
}

function recordUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return /^https?:$/.test(url.protocol) ? url.href : "";
  } catch { return ""; }
}

function updateText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function warningRow(doc, key) {
  const row = doc.createElement("article");
  row.className = "monitor-warning";
  row.dataset.warningKey = key;
  const label = doc.createElement("span");
  label.className = "monitor-warning-label";
  row.append(doc.createElement("strong"), label, doc.createElement("p"));
  return row;
}

function updateWarning(row, warning) {
  const [heading, label, message, previousLink] = row.children;
  const stage = warning.stage || "generation";
  if (row.dataset.stage !== stage) row.dataset.stage = stage;
  updateText(heading, stage === "sync" ? "飞书同步失败"
    : stage === "archive" ? "飞书建档失败"
      : stage === "connection" ? "连接或请求异常" : "生成异常");
  updateText(label, warning.label || warning.caseId || "当前批次");
  updateText(message, warning.message);
  const href = recordUrl(warning.recordUrl);
  if (!href) {
    previousLink?.remove();
    return;
  }
  const link = previousLink || row.ownerDocument.createElement("a");
  if (link.href !== href) link.href = href;
  if (!previousLink) {
    link.target = "_blank";
    link.rel = "noreferrer";
    link.textContent = "在飞书查看明细";
    row.append(link);
  }
}

export function renderBetaWarnings({ container, count, job = null, error = "" }) {
  const warnings = betaJobWarnings(job, error);
  updateText(count, warnings.length ? `${warnings.length} 项` : "");
  const previousRows = new Map([...container.children].map(row => [row.dataset.warningKey, row]));
  const occurrences = new Map();
  // 保持已有行原位，轮询不打断键盘焦点或正在阅读的位置。
  for (const warning of warnings) {
    const identity = [job?.jobId, warning.runId || [warning.stage, warning.caseId, warning.modelLabel, warning.label]];
    const baseKey = JSON.stringify(identity);
    const index = occurrences.get(baseKey) || 0;
    occurrences.set(baseKey, index + 1);
    const key = `${baseKey}:${index}`;
    const existing = previousRows.get(key);
    const row = existing || warningRow(container.ownerDocument, key);
    updateWarning(row, warning);
    if (existing) previousRows.delete(key);
    else container.append(row);
  }
  for (const row of previousRows.values()) row.remove();
  return warnings.length;
}

function runningDetail(job) {
  const message = job.message || "";
  const warnings = Array.isArray(job.result?.warnings) ? job.result.warnings : [];
  for (const warning of warnings) {
    if (!warning?.message) continue;
    if (message === warning.message) return "";
    const prefix = `${warning.label} · `;
    const start = message.startsWith(prefix) ? message.indexOf(warning.message, prefix.length) : -1;
    if (start === -1) continue;
    // 原因已展示在异常条目中，保留后面的自动重试提示。
    const suffix = message.slice(start + warning.message.length).replace(/^ · /, "");
    return suffix ? `${prefix}${suffix}` : "";
  }
  return message;
}

export function renderBetaMonitor(elements, job, { error = "", recovering = false, checking = false, submitting = false, retryScope = null } = {}) {
  const feedback = betaTaskFeedback(job, { recovering, checking, submitting, retryScope });
  const message = !recovering && job?.status === "running" ? runningDetail(job) : "";
  const detail = [feedback.syncLabel, feedback.detail, message].filter(Boolean).join(" · ");
  renderTaskFeedbackRegion({ region: elements.jobStatus, heading: elements.jobStatus, message: elements.jobProgressLabel },
    { ...feedback, detail });
  const warningCount = renderBetaWarnings({ container: elements.monitorWarnings, count: elements.monitorWarningsCount, job, error });
  elements.monitorWarningsSection.hidden = !warningCount;
  elements.jobProgress.hidden = !job;
  elements.jobProgressLabel.hidden = !detail;
  if (!job) return;

  const total = Number(job.total) || 0;
  const completed = Number(job.completed) || 0;
  const generated = Number(job.stages?.generated ?? (job.status === "success" ? total : completed)) || 0;
  const synced = Number(job.stages?.synced ?? completed) || 0;
  const scope = retryScope || job.result?.retryScope;
  const archiveTotal = job.status !== "running" || scope === "sync" ? generated : total;
  renderBetaProgress(elements.generationProgressTrack, elements.generationProgressBar, elements.generationProgressCount, generated, total);
  renderBetaProgress(elements.jobProgressTrack, elements.jobProgressBar, elements.jobProgressCount, synced, archiveTotal,
    archiveTotal === generated ? feedback.syncCount : "");
}

export function fillBetaSelect(select, options, current = "") {
  const selected = options.find((option) => String(option.value) === String(current) && !option.disabled)
    || options.find((option) => !option.disabled);
  select.replaceChildren(...options.map((entry) => {
    const { disabled = false, label, value } = entry;
    const option = document.createElement("option");
    option.value = String(value);
    option.textContent = label;
    option.disabled = disabled;
    option.selected = entry === selected;
    return option;
  }));
  if (!selected) select.value = "";
}
export function renderBetaProgress(track, bar, count, value, total, valueText) {
  const progress = renderProgress(track, { fill: bar, value: Number(value), total: Number(total), valueText });
  updateText(count, `${progress.value ?? 0} / ${progress.total}`);
}
