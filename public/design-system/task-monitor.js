/**
 * [INPUT]: 依赖宿主的任务读取、轮询间隔和状态接收函数
 * [OUTPUT]: 提供同 ID 回执核验、已拒绝提交判定和保留原任务的轮询流程
 * [POS]: 主工作台、批量跑图及独立工作区共用的任务读取基础层
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const STATUSES = new Set(["running", "failed", "success"]);
const REJECTED = new Set([400, 401, 403, 413, 415, 422]);

export function confirmTaskSnapshot(snapshot, expectedId, additionalStatuses = []) {
  if (!snapshot?.jobId || (expectedId && snapshot.jobId !== expectedId)
    || (!STATUSES.has(snapshot.status) && !additionalStatuses.includes(snapshot.status))) {
    throw new Error("服务未返回可确认的原任务状态");
  }
  return snapshot;
}

export function isTaskSubmissionRejected(error, additionalStatuses = []) {
  return REJECTED.has(error.statusCode) || additionalStatuses.includes(error.statusCode);
}

export async function watchTask({ initial, read, onSnapshot, wait, isActive = snapshot => snapshot.status === "running" }) {
  let snapshot = initial ?? await read();
  while (snapshot) {
    const current = await onSnapshot(snapshot) ?? snapshot;
    if (!isActive(current)) return current;
    await wait();
    snapshot = await read();
  }
  return null;
}
