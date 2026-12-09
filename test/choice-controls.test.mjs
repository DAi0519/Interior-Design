/**
 * [INPUT]: 依赖 node:test/assert、node:fs、共享刷新符号和样式、静态与动态刷新入口、共享令牌及功能/超分/风格下拉主题
 * [OUTPUT]: 验证功能/超分共享控件、风格下拉引用及主页面和嵌入工具共用刷新图标与参数标题样式版本
 * [POS]: test 的工作台选择按钮视觉合同护栏，不启动服务或访问外部网络
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readSources = async () => {
  const [html, themeCss, interactionCss, accentCss, tokensCss, workbenchCss, pressableCss] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/theme.css", import.meta.url), "utf8"),
    readFile(new URL("../public/theme-interactions.css", import.meta.url), "utf8"),
    readFile(new URL("../public/raycast-accent.css", import.meta.url), "utf8"),
    readFile(new URL("../public/design-system/tokens.css", import.meta.url), "utf8"),
    readFile(new URL("../public/workbench-colors.css", import.meta.url), "utf8"),
    readFile(new URL("../public/design-system/pressable.css", import.meta.url), "utf8"),
  ]);
  return { accentCss, html, interactionCss, themeCss, tokensCss, workbenchCss, pressableCss };
};

test("功能与超分按钮维持共享尺寸且加载风格下拉样式", async () => {
  const { html, themeCss, workbenchCss, tokensCss } = await readSources();

  assert.match(themeCss, /@import url\("\/workbench-colors\.css/);
  assert.match(workbenchCss, /--choice-control-height: var\(--ds-control-height\)/);
  assert.match(workbenchCss, /--choice-control-radius: var\(--ds-radius-sm\)/);
  assert.match(workbenchCss, /--choice-control-padding: var\(--ds-space-3\)/);
  assert.match(workbenchCss, /--choice-control-gap: var\(--ds-space-2\)/);
  assert.match(tokensCss, /--ds-control-height: 38px/);
  assert.match(themeCss, /\.feature-mode-option,\s*\.model-option-toggle\s*{[^}]*min-height: var\(--choice-control-height\)[^}]*text-align: left/s);
  assert.match(themeCss, /\.feature-mode-option,\s*\.model-option-toggle\s*{[^}]*font-weight: var\(--ds-type-label-weight\)[^}]*padding: 0 var\(--choice-control-padding\)/s);
  assert.match(html, /<link rel="stylesheet" href="\/theme\.css\?v=\d+" \/>/);
  assert.match(html, /\/theme-interactions\.css\?v=3/);
  assert.match(html, /\/white-model-render-mode\.css\?v=\d+/);
});

test("主页面和嵌入工具的刷新图标复用圆角单箭头符号", async () => {
  const pages = ["index.html", "beta.html", "ai-render-studio.html", "floor-plan-camera.html", "furniture-showcase.html", "house-plan.html", "scene-cast.html"];
  const controls = ["config-refresh.js", "effect-beautification-controls.js", "image-relight.js", "panorama-lighting-controls.js", "refined-lighting-controls.js"];
  const files = [...pages, ...controls, "config-refresh-button.css", "theme.css", "design-system/icons.svg"];
  const sources = new Map(await Promise.all(files.map(async (file) => [
    file, await readFile(new URL(`../public/${file}`, import.meta.url), "utf8"),
  ])));
  const stylesheetLink = /href="\/config-refresh-button\.css\?v=\d+"/g;
  const workbenchLinks = sources.get("index.html").match(stylesheetLink);
  assert.equal(workbenchLinks?.length, 1);
  for (const file of pages) assert.deepEqual(sources.get(file).match(stylesheetLink), workbenchLinks, file);
  const sharedIcon = /<use href="\/design-system\/icons\.svg#refresh"><\/use>/;
  for (const file of ["index.html", "beta.html", "floor-plan-camera.html", "house-plan.html", "scene-cast.html", ...controls]) {
    const buttons = sources.get(file).match(/<button\b[^>]*aria-label="刷新[^"]*"[^>]*>[\s\S]*?<\/button>/g) || [];
    assert.ok(buttons.length > 0, file);
    for (const button of buttons) assert.match(button, sharedIcon, file);
  }
  const sprite = sources.get("design-system/icons.svg");
  assert.match(sprite, /<symbol id="refresh"[^>]*>[\s\S]*?stroke="currentColor"[\s\S]*?stroke-linecap="round"/);
  const symbols = [...sprite.matchAll(/<symbol id="([^"]+)"/g)].map(([, name]) => name);
  assert.equal(symbols.length, new Set(symbols).size);
  for (const markup of sources.values()) {
    for (const [, name] of markup.matchAll(/<use href="\/design-system\/icons\.svg#([^"]+)"/g)) {
      assert.ok(symbols.includes(name), `图标集未声明 ${name}`);
    }
  }
  assert.match(sources.get("config-refresh-button.css"), /\.config-refresh-button \.refresh-icon\s*\{[^}]*height: var\(--ds-icon-sm\);[^}]*width: var\(--ds-icon-sm\);/s);
  const theme = sources.get("theme.css");
  assert.doesNotMatch(theme, /\.config-refresh-button\s*\{/);
});

test("功能与超分按钮保留原有选中态与键盘、指针反馈", async () => {
  const { accentCss, interactionCss, themeCss, tokensCss, pressableCss } = await readSources();

  assert.match(themeCss, /\.feature-mode-option\.selected,\s*\.model-option-toggle\.selected\s*{[^}]*box-shadow: none[^}]*font-weight: 600/s);
  assert.match(pressableCss, /\.feature-mode-option,\s*\.model-option-toggle,/);
  assert.match(pressableCss, /&:focus-visible\s*{[^}]*outline: none;/s);
  assert.match(pressableCss, /\.pressable:focus-visible\s*{[^}]*background-color: var\(--ds-focus-fill\);/s);
  assert.match(pressableCss, /transform: var\(--pressable-pressed-transform, scale\(var\(--ds-press-scale\)\)\)/);
  assert.match(interactionCss, /\.feature-mode-option:hover:not\(\.selected\):not\(:disabled\),\s*\.model-option-toggle:hover:not\(\.selected\):not\(:disabled\)/s);
  assert.match(accentCss, /\.feature-mode-option\.selected,[^{]*\.room-type-option\.selected\s*\{[^}]*background: var\(--brand-key-selected-bg\)[^}]*border-color: var\(--brand-key-selected-border\)[^}]*color: var\(--brand-key-selected-ink\)/s);
  assert.match(tokensCss, /--brand-key-selected-bg: #000/);
  assert.match(tokensCss, /--brand-key-selected-border: #000/);
  assert.match(tokensCss, /--brand-key-selected-ink: #fff/);
});
