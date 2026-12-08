/**
 * [INPUT]: 依赖宿主的归档读取或重试、工作台任务文案和成片操作区域
 * [OUTPUT]: 提供归档状态文案、同编号读取、重试回包不明时的只读检查与逐图轮询
 * [POS]: public 的成片归档交互，供主工作台和独立工作区消费
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { updateResultSyncActions } from "./result-receipt.js?v=4";
import { taskFeedback } from "./design-system/task-feedback.js";

const pollIntervalMs = 1500;
const maxPolls = 160;
const SYNC_PHASES = new Map([
  ['pending', 'syncing'], ['success', 'synced'], ['failed', 'failed'], ['unavailable', 'unconfirmed'],
]);

export function syncReceiptFeedback(status) {
  return taskFeedback({ syncStatus: SYNC_PHASES.get(status) });
}

export async function requestSyncReceipt({ read, retry }) {
  if (retry) {
    try { return await retry(); }
    catch { /* --- 重试回包不明时检查原归档 --- */ }
  }
  return read();
}

export async function readResultSync(api, generationId, { retry = false } = {}) {
  const route = `/api/sync-jobs/${encodeURIComponent(generationId)}`;
  const { sync } = retry ? await api(`${route}/retry`, { method: 'POST', body: '{}' }) : await api(route);
  if (sync?.generationId !== generationId || !['pending', 'success', 'failed'].includes(sync.status)) {
    throw new Error('同步状态暂未确认');
  }
  return sync;
}

export async function resolveResultSync(api, receipt, { retry = false } = {}) {
  const { generationId } = receipt;
  try {
    return await requestSyncReceipt({
      read: () => readResultSync(api, generationId),
      retry: retry ? () => readResultSync(api, generationId, { retry: true }) : undefined,
    });
  } catch (error) {
    return { ...receipt, status: 'unavailable', error: error.statusCode === 404
      ? '同步状态已过保留时间' : '同步状态暂未确认' };
  }
}

function safeRecordUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}

export function bindGenerationSync({ api, container, status, link, retry }) {
  const elements = { container, status, link, retry };
  status.tabIndex = -1;
  const known = new WeakMap();
  const retrying = new WeakSet();
  let active = null;
  let current = null;
  let revision = 0;
  let timer;

  function render() {
    const { syncLabel, syncActionLabel } = syncReceiptFeedback(current?.status);
    const busy = retrying.has(active);
    const canAct = current?.generationId && (current.status === 'unavailable' || current.retryable !== false);
    updateResultSyncActions(elements, {
      state: busy ? 'pending' : current?.status,
      visible: Boolean(syncLabel), message: busy ? (current?.status === 'unavailable' ? '正在检查同步状态…' : '正在提交同步重试…') : syncLabel,
      error: current?.error,
      href: safeRecordUrl(current?.recordUrl), synced: current?.status === 'success', action: canAct ? syncActionLabel : '', busy,
    });
  }

  function setReceipt(receipt) {
    current = receipt;
    if (active) known.set(active, receipt);
    render();
  }

  function follow(version, attempt = 0) {
    const generationId = current?.generationId;
    if (current?.status !== 'pending' || !generationId) return;
    timer = setTimeout(async () => {
      if (version !== revision) return;
      try {
        const sync = await readResultSync(api, generationId);
        if (version !== revision) return;
        setReceipt(sync);
        if (sync.status !== 'pending') return;
      } catch (error) {
        if (version !== revision) return;
        if (error.statusCode === 404) {
          setReceipt({ ...current, status: 'unavailable', error: '同步状态已过保留时间' });
          return;
        }
      }
      if (attempt + 1 < maxPolls) follow(version, attempt + 1);
      else setReceipt({ ...current, status: 'unavailable', error: '同步状态暂未确认' });
    }, pollIntervalMs);
  }

  retry.addEventListener('click', async () => {
    if (retry.hidden || retry.disabled || retrying.has(active)) return;
    const source = active;
    const receipt = current;
    retrying.add(source);
    render();
    try {
      const sync = await resolveResultSync(api, receipt, { retry: receipt.status === 'failed' });
      known.set(source, sync);
    } finally {
      retrying.delete(source);
    }
    if (source !== active) return;
    setReceipt(known.get(source));
    follow(revision);
  });

  return {
    show(receipt) {
      const next = receipt && typeof receipt === 'object' ? receipt : null;
      if (next === active) return;
      clearTimeout(timer);
      revision += 1;
      active = next;
      current = next && (known.get(next) || next);
      render();
      follow(revision);
    },
  };
}
