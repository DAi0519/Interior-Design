/**
 * [INPUT]: 依赖本机HTTP响应类别与已知静态页面路径
 * [OUTPUT]: 提供统一安全响应头、编辑器同源嵌入/断网，以及保活工作区的同源嵌入和家具取景固定 import map 策略
 * [POS]: src 的HTTP安全策略真源，由server消费；API与其他页面继续禁止嵌入
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
export const SECURITY_HEADERS = Object.freeze({
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self'; script-src 'self'; connect-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
});

export function staticSecurityHeaders(pathname) {
  if (pathname === "/vendor/house-plan-designer/editor.html") return { ...SECURITY_HEADERS,
    "X-Frame-Options": "SAMEORIGIN",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
  };
  const furniture = pathname === "/furniture-showcase.html";
  if (!furniture && !["/ai-render-studio.html", "/scene-cast.html", "/floor-plan-camera.html", "/floor-plan.html", "/house-plan.html"].includes(pathname)) return SECURITY_HEADERS;
  const policy = SECURITY_HEADERS["Content-Security-Policy"].replace("frame-ancestors 'none'", "frame-ancestors 'self'");
  return { ...SECURITY_HEADERS,
    // --- 仅家具页的固定 import map 可作为内联脚本执行 ---
    "Content-Security-Policy": furniture
      ? policy.replace("script-src 'self'", "script-src 'self' 'sha256-4baXyVKBWNrAfBOL458fqX6NxYT4oapgdytghrdQz4A='")
      : policy,
    "X-Frame-Options": "SAMEORIGIN" };
}
