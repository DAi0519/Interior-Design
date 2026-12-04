/**
 * [INPUT]: 依赖失败批次公开状态和冻结工作项的成图、同步与恢复状态
 * [OUTPUT]: 在失败快照上附加可再生成、仅同步、待核对归档与家具等上游提交未确认的结果计数
 * [POS]: src 的 Beta 重试状态投影，由批量任务服务查询时提供
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export function withBetaRetryWork(job, states, canRecoverArchive) {
  if (job?.status !== "failed" || !states) return job;
  const retryWork = { generate: 0, sync: 0, checkArchive: 0, blocked: 0 };
  for (const state of states) {
    if (state.synced) continue;
    if (state.result) retryWork.sync += 1;
    else if (canRecoverArchive && state.recoverArchived) retryWork.checkArchive += 1;
    else if (state.multiAngleDispatched || state.sceneCastUnconfirmed || state.furnitureUnconfirmed) retryWork.blocked += 1;
    else retryWork.generate += 1;
  }
  return { ...job, result: { ...job.result, retryWork } };
}
