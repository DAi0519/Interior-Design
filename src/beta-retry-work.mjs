/**
 * [INPUT]: 依赖原批次公开状态、已冻结工作项和已有归档的读取结果
 * [OUTPUT]: 提供重试范围、历史恢复与重试计数，保留未确认的二次编辑派发状态
 * [POS]: src 的 Beta 重试状态投影，由批量任务服务查询时提供
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export const BETA_RETRY_SCOPES = Object.freeze(["generation", "sync"]);

export function betaRetryStage(state, canRecoverArchive) {
  if (state.synced) return null;
  if (state.result) return "sync";
  if (canRecoverArchive && state.recoverArchived) return "checkArchive";
  if (state.syncRecoveryRequired || state.multiAngleDispatched || state.sceneCastUnconfirmed || state.furnitureUnconfirmed || state.maskFillUnconfirmed) return "blocked";
  return "generate";
}

export function betaRetryScope(body) {
  const scope = body.retryScope ?? "failed";
  if (scope !== "failed" && !BETA_RETRY_SCOPES.includes(scope)) {
    throw Object.assign(new Error("未知批量跑图重试范围"), { statusCode: 400 });
  }
  return scope;
}

export function betaRetryIncludes(state, scope, canRecoverArchive) {
  const stage = betaRetryStage(state, canRecoverArchive);
  if (scope === "sync") return stage === "sync" || stage === "checkArchive";
  if (scope === "generation") return stage === "generate";
  return true;
}

export function withBetaRetryWork(job, states, canRecoverArchive) {
  if (job?.status !== "failed" || !states) return job;
  const retryWork = { generate: 0, sync: 0, checkArchive: 0, blocked: 0 };
  for (const state of states) {
    const stage = betaRetryStage(state, canRecoverArchive);
    if (stage) retryWork[stage] += 1;
  }
  return { ...job, result: { ...job.result, retryWork } };
}

function matchesAttempt(runId, originalRunId) {
  return runId === originalRunId || String(runId || "").startsWith(`${originalRunId.slice(0, 116)}-A`);
}

export function restoreBetaRetryStates(batch, previousJob, initialAttempts) {
  const { results = [], warnings = [] } = previousJob.result || {};
  const successful = new Map(results.map((result) => [result.index, result]));
  return batch.items.map((item, index) => {
    const result = successful.get(index);
    if (result && !matchesAttempt(result.runId, item.runId)) {
      throw Object.assign(new Error("重试 Run 与原成功记录不一致"), { statusCode: 400, retryable: false });
    }
    const warning = warnings.find(({ runId }) => matchesAttempt(runId, item.runId));
    const syncRecoveryRequired = warning?.stage === "sync";
    return { item, index, attempt: result?.attempt || warning?.attempt || Math.max(item.attempt - 1, initialAttempts(item)),
      generated: Boolean(result || syncRecoveryRequired), synced: Boolean(result), result: null,
      archive: warning?.recordUrl ? { recordUrl: warning.recordUrl } : null,
      error: warning?.message ? { message: warning.message, retryable: warning.retryable } : null,
      stage: warning?.stage || "generation", publicResult: result, recoverArchived: !result, syncRecoveryRequired,
      sceneCastUnconfirmed: batch.featureMode === "sceneCast" && Boolean(warning?.sceneCastUnconfirmed),
      furnitureUnconfirmed: batch.featureMode === "furnitureShowcase" && Boolean(warning?.furnitureUnconfirmed),
      maskFillUnconfirmed: batch.featureMode === "imageMaskFill" && Boolean(warning?.maskFillUnconfirmed),
      multiAngleDispatched: batch.featureMode === "imageMultiAngle" && !result };
  });
}

export async function recoverBetaRetryArchive(state, batch, baseStore) {
  const { item, index } = state;
  const recovered = state.recoverArchived && await baseStore.recoverRun?.({ batchId: batch.batchId,
    featureMode: batch.featureMode, item, testTime: batch.testTime });
  if (!recovered) {
    state.recoverArchived = state.syncRecoveryRequired;
    if (state.syncRecoveryRequired) {
      throw Object.assign(new Error("未找到可核对的已有成片附件，请在飞书核对原记录"), { statusCode: 409, retryable: false });
    }
    return null;
  }
  state.stage = "sync";
  state.recoverArchived = false;
  state.archive = recovered;
  state.attempt = recovered.attempt;
  state.generated = true;
  state.synced = true;
  state.error = null;
  state.publicResult = { attempt: state.attempt, caseId: item.caseId, index, label: item.label,
    modelLabel: item.modelLabel, originalRunId: item.runId, previewUrl: null,
    recordUrl: recovered.recordUrl, runId: recovered.runId };
  return { archive: recovered, attempt: state.attempt };
}
