/**
 * [INPUT]: 依赖HTTP安全头与静态路径策略
 * [OUTPUT]: 验证独立工作区只允许同源嵌入且其他静态页面/API保持原拒绝策略
 * [POS]: test 的嵌入边界合同，无浏览器或网络调用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { SECURITY_HEADERS, staticSecurityHeaders } from "../src/http-security.mjs";

test("渲染台只开放同源宿主嵌入，其他安全指令不变", () => {
  const studio = staticSecurityHeaders("/ai-render-studio.html");
  assert.equal(studio["X-Frame-Options"], "SAMEORIGIN");
  assert.match(studio["Content-Security-Policy"], /frame-ancestors 'self'/);
  assert.equal(studio["Content-Security-Policy"].replace("frame-ancestors 'self'", "frame-ancestors 'none'"), SECURITY_HEADERS["Content-Security-Policy"]);
  for (const path of ["/", "/index.html", "/beta.html", "/benchmark.html", "/api/ai-render-studio/jobs", "/other/ai-render-studio.html"]) {
    assert.strictEqual(staticSecurityHeaders(path), SECURITY_HEADERS);
  }
  assert.equal(SECURITY_HEADERS["X-Frame-Options"], "DENY");
});

test("平面布局同源嵌入，其他路径保持默认拒绝策略", () => {
  const page = staticSecurityHeaders("/floor-plan.html");
  assert.equal(page["X-Frame-Options"], "SAMEORIGIN");
  assert.strictEqual(staticSecurityHeaders("/other/floor-plan.html"), SECURITY_HEADERS);
});

test("平面机位仅对明确静态入口开放同源嵌入", () => {
  const page = staticSecurityHeaders("/floor-plan-camera.html");
  assert.equal(page["X-Frame-Options"], "SAMEORIGIN");
  assert.match(page["Content-Security-Policy"], /frame-ancestors 'self'/);
  for (const path of ["/other/floor-plan-camera.html", "/api/floor-plan-camera/jobs"]) {
    assert.strictEqual(staticSecurityHeaders(path), SECURITY_HEADERS);
  }
});

test("家具宣传图仅开放同源嵌入和固定 Three.js import map", async () => {
  const markup = await readFile(new URL("../public/furniture-showcase.html", import.meta.url), "utf8");
  const importMap = markup.match(/<script type="importmap">([^<]+)<\/script>/)?.[1];
  assert.ok(importMap);
  const hash = createHash("sha256").update(importMap).digest("base64");
  const headers = staticSecurityHeaders("/furniture-showcase.html");
  assert.equal(headers["X-Frame-Options"], "SAMEORIGIN");
  assert.equal(headers["Content-Security-Policy"], SECURITY_HEADERS["Content-Security-Policy"]
    .replace("frame-ancestors 'none'", "frame-ancestors 'self'")
    .replace("script-src 'self'", `script-src 'self' 'sha256-${hash}'`));
  assert.strictEqual(staticSecurityHeaders("/other/furniture-showcase.html"), SECURITY_HEADERS);
});
