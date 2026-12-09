/**
 * [INPUT]: 依赖共享 API 请求函数、AbortController 和浏览器定时器
 * [OUTPUT]: 提供模型目录、工作流配置和风格/Prompt 配置独立加载，支持超时及忽略过期响应
 * [POS]: public 的批量跑图启动请求层，由 beta-app 接收各资源状态并更新界面
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const STARTUP_TIMEOUT_MS = 45_000;

export function createBetaStartup(api) {
  function resource(path, label) {
    let active;
    return async function load(onUpdate) {
      active?.abort();
      const controller = new AbortController();
      const { signal } = controller;
      active = controller;
      onUpdate(null, `正在读取${label}…`);
      if (signal.aborted) return;

      const aborted = new Promise(resolve => signal.addEventListener("abort", () => resolve(null), { once: true }));
      const timer = setTimeout(() => controller.abort(), STARTUP_TIMEOUT_MS);
      let value = null;
      let issue = "";
      try {
        value = await Promise.race([api(path, { signal }), aborted]);
      } catch {
        issue = `读取${label}失败，请刷新重试`;
      } finally {
        clearTimeout(timer);
      }

      if (active !== controller) return;
      active = null;
      if (signal.aborted) onUpdate(null, `读取${label}超时，请刷新重试`);
      else onUpdate(value, issue);
    };
  }

  return {
    catalog: resource("/api/catalog", "模型目录"),
    workflows: resource("/api/beta/config", "批量工作流配置"),
    styles: resource("/api/styles", "风格和提示词配置"),
  };
}
