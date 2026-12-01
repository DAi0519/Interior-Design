/**
 * [INPUT]: 依赖统一 API、页面可见性、定时器和 Beta 批次状态
 * [OUTPUT]: 提供轻量进度轮询与底栏可见状态比较
 * [POS]: public 的批量任务监控数据层，由 beta-app.js 挂载
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const FOREGROUND_INTERVAL_MS = 800;
const BACKGROUND_INTERVAL_MS = 5_000;

function waitForPoll(page) {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      page.removeEventListener("visibilitychange", wake);
      resolve();
    };
    const wake = () => { if (!page.hidden) finish(); };
    const timer = setTimeout(finish, page.hidden ? BACKGROUND_INTERVAL_MS : FOREGROUND_INTERVAL_MS);
    page.addEventListener("visibilitychange", wake);
  });
}

function monitorSnapshot(job) {
  return JSON.stringify([job.status, job.completed, job.total, job.stages?.generated,
    job.stages?.synced, job.message, job.error, job.result?.warnings]);
}

export function betaJobSummaryChanged(previous, job) {
  const hasSyncedResults = (item) => Number(item?.stages?.synced ?? item?.completed) > 0;
  return previous?.jobId !== job?.jobId || previous?.status !== job?.status
    || previous?.total !== job?.total || hasSyncedResults(previous) !== hasSyncedResults(job);
}

export async function followBetaJob(api, jobId, onChange, page = document) {
  const path = `/api/beta/jobs/${encodeURIComponent(jobId)}?view=progress`;
  let previous;
  while (true) {
    await waitForPoll(page);
    const { job } = await api(path);
    if (job.status !== "running") {
      onChange(job);
      return job;
    }
    const current = monitorSnapshot(job);
    if (current !== previous) onChange(job);
    previous = current;
  }
}
