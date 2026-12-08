/**
 * [INPUT]: 依赖 node:test/assert、node:fs、node:vm 与三页 HTML、共享侧栏 CSS/JS、设计系统排版和字形、工作区首帧交接及字体兼容路由
 * [OUTPUT]: 验证三页导航首帧、首页及全部功能深链的首帧识别、同源 Inter 字形、横排双入口、当前态与键盘焦点以及移动抽屉
 * [POS]: test 的跨工作台品牌字体护栏，不启动服务或访问外部网络
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const fontHref = "/design-system/inter-latin-wght-normal.woff2";

test("三页预加载同一设计系统字形，侧栏品牌与工作台共用字族", async () => {
  const [indexHtml, betaHtml, benchmarkHtml, navigationCss, typographyCss, staticSource, font, legacyFont] =
    await Promise.all([
      readFile(new URL("../public/index.html", import.meta.url), "utf8"),
      readFile(new URL("../public/beta.html", import.meta.url), "utf8"),
      readFile(new URL("../public/benchmark.html", import.meta.url), "utf8"),
      readFile(new URL("../public/product-navigation.css", import.meta.url), "utf8"),
      readFile(new URL("../public/design-system/typography.css", import.meta.url), "utf8"),
      readFile(new URL("../src/serve-static.mjs", import.meta.url), "utf8"),
      readFile(new URL(`../public${fontHref}`, import.meta.url)),
      readFile(new URL("../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", import.meta.url)),
    ]);

  for (const html of [indexHtml, betaHtml, benchmarkHtml]) {
    assert.ok(html.includes(`<link rel="preload" href="${fontHref}" as="font" type="font/woff2" crossorigin />`));
    assert.doesNotMatch(html, /\/vendor\/inter-variable-latin\.woff2/);
  }

  assert.match(navigationCss, /\.product-sidebar-head \.brand-title\s*{[^}]*font-family: var\(--ds-font-sans\)/s);
  assert.doesNotMatch(navigationCss, /@font-face/);
  assert.match(navigationCss, /font-feature-settings: "calt", "kern", "liga", "ss03"/);
  assert.match(navigationCss, /font-optical-sizing: auto/);
  assert.match(navigationCss, /font-weight: 600/);
  assert.match(navigationCss, /\.product-sidebar-head\s*{[^}]*align-items: center;[^}]*flex: 0 0 var\(--workbench-header-height\);/s);
  assert.match(navigationCss, /\.product-sidebar-head \.brand-title\s*{[^}]*font-size: 16px/s);
  assert.match(typographyCss, /--ds-font-sans: "Inter Variable"/);
  assert.match(typographyCss, /src: url\("\.\/inter-latin-wght-normal\.woff2"\) format\("woff2"\)/);
  assert.match(staticSource, /"\/vendor\/inter-variable-latin\.woff2": "@fontsource-variable\/inter\/files\/inter-latin-wght-normal\.woff2"/);
  assert.equal(font.subarray(0, 4).toString(), "wOF2");
  assert.deepEqual(font, legacyFont);
});

test("三页侧栏只提供生图测试和批量跑图，两页首帧标出当前入口", async () => {
  const routes = ["/", "/beta.html"];
  const labels = ["生图测试", "批量跑图"];
  const currentRoutes = { index: ["/"], beta: ["/beta.html"], benchmark: [] };
  const pages = await Promise.all(Object.entries(currentRoutes).map(async ([name, current]) => ({
    html: await readFile(new URL(`../public/${name}.html`, import.meta.url), "utf8"),
    current,
  })));
  for (const { html, current } of pages) {
    const sidebar = html.match(/<aside id="productSidebar"[^>]*>[\s\S]*?<\/aside>/)?.[0] || "";
    const navigation = sidebar.match(/<nav id="productSwitcher"[^>]*>[\s\S]*?<\/nav>/)?.[0] || "";
    const links = [...navigation.matchAll(/<a class="product-switch-option" href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/g)];
    assert.match(html, /class="app-shell workbench-shell"/);
    assert.deepEqual(links.map((link) => link[1]), routes);
    assert.deepEqual(links.filter((link) => link[2].includes('aria-current="page"')).map((link) => link[1]), current);
    assert.deepEqual(links.map((link) => link[2].match(/aria-label="([^"]+)"/)?.[1]), labels);
    assert.deepEqual(links.map((link) => link[2].match(/title="([^"]+)"/)?.[1]), labels);
    assert.deepEqual(links.map((link) => link[3].match(/class="product-switch-label">([^<]+)</)?.[1]), labels);
    assert.match(html, /id="productSidebarOpen"[^>]*aria-controls="productSidebarDialog"/);
    assert.match(html, /<dialog id="productSidebarDialog"/);
    assert.match(html, /product-navigation\.css\?v=32/);
    assert.match(html, /<script src="\/product-navigation\.js\?v=\d+"(?: data-home-image-chat)?><\/script>\s*<\/head>/);
    assert.equal(html.includes('data-home-image-chat></script>'), current.includes("/"));
    const footer = sidebar.match(/<footer class="product-sidebar-footer"[^>]*>[\s\S]*?<\/footer>/)?.[0] || "";
    const brand = sidebar.match(/<div class="product-sidebar-head">[\s\S]*?<\/div>/)?.[0] || "";
    assert.doesNotMatch(brand, /data-app-update|sidebar-update-notice/);
    assert.match(footer, /class="app-update-trigger sidebar-version"[^>]*data-app-update[\s\S]*?sidebar-version-label" data-app-update-label/);
    assert.match(footer, /product-status/);
    const header = html.match(/<header class="topbar[^"]*">[\s\S]*?<\/header>/)?.[0] || "";
    assert.doesNotMatch(header, /productSwitcher|data-app-update|product-status/);
  }

  const css = await readFile(new URL("../public/product-navigation.css", import.meta.url), "utf8");
  const source = await readFile(new URL("../public/product-navigation.js", import.meta.url), "utf8");
  assert.match(css, /\.app-shell\.workbench-shell\s*{[^}]*--workbench-sidebar-width: 168px;[^}]*height: 100dvh;[^}]*max-width: none;/s);
  assert.match(css, /\.workbench-sidebar-collapsed \.app-shell\.workbench-shell\s*{[^}]*--workbench-sidebar-width: 52px;/s);
  assert.match(css, /\.product-switcher\s*{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/s);
  assert.match(css, /\.workbench-sidebar-collapsed \.workbench-shell > \.product-sidebar \.product-switcher\s*{[^}]*grid-template-columns: minmax\(0, 1fr\)/s);
  assert.match(css, /\.product-switch-option\[aria-current="page"\]\s*{[^}]*var\(--brand-key-selected-bg,[^}]*var\(--brand-key-selected-ink,/s);
  const selectionRules = css.match(/\.product-switch-option\[aria-current="page"\]\s*{[^}]*}/)?.[0] || "";
  assert.doesNotMatch(selectionRules, /border|box-shadow|outline/);
  assert.match(css, /\.product-switch-option:focus-visible:where\(:not\(\[aria-current="page"\]\)\),\s*\.product-sidebar-footer > \.sidebar-version:focus-visible\s*\{[^}]*background:/s);
  assert.match(css, /\.product-switch-option\[aria-current="page"\]:focus-visible\s*\{[^}]*-webkit-text-stroke: 0\.5px currentColor;/);
  assert.match(css, /\.product-switch-option\[aria-current="page"\]:focus-visible svg\s*\{[^}]*stroke-width: var\(--ds-icon-focus-stroke\);/);
  assert.doesNotMatch(css, /\.product-switch-option[^\s,{]*:focus-visible::(?:before|after)/);
  assert.match(css, /@media \(max-width: 900px\)\s*{[\s\S]*grid-template-areas: "topbar" "content";/);
  assert.match(source, /window\.localStorage\.getItem\(storageKey\)[\s\S]*DOMContentLoaded/);
  assert.match(source, /dialog\.append\(sidebar\)[\s\S]*shell\.prepend\(sidebar\)/);
  assert.match(source, /dialog\.showModal\(\)/);
  assert.match(source, /dialog\.addEventListener\("close",[\s\S]*opener\.focus\(/);
  assert.match(source, /if \(mobile\.matches && !openingUtility\) opener\.focus\(/);
  assert.match(source, /\[data-app-update\], #connectionButton[\s\S]*?openingUtility = true;\s*dialog\.close\(\);\s*opener\.focus\([\s\S]*?capture: true/);
  assert.match(source, /event\.repeat && \(event\.key === "Enter" \|\| event\.key === " "\)\) event\.preventDefault\(\)/);
  assert.match(source, /dialog\.addEventListener\("pointerdown",[\s\S]*backdropPress && onBackdrop\(event\)/);
  assert.doesNotMatch(source, /location\.assign|location\.replace/);
});

test("全部生图功能深链在 DOM 渲染前进入待初始化状态", async () => {
  const [source, index] = await Promise.all([
    readFile(new URL("../public/product-navigation.js", import.meta.url), "utf8"),
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
  ]);
  const features = [...new Set(Array.from(index.matchAll(/data-feature-mode="([^"]+)"/g), match => match[1]))];
  assert.ok(features.length > 0);
  const routes = [
    ["", true, ["image-chat-home"]],
    ["?other=keep", true, ["image-chat-home"]],
    ["?feature=", true, ["image-chat-home"]],
    ...[...features, "unsupported"].map(feature => [`?feature=${feature}`, true, ["feature-workspace-pending"]]),
    ["?feature=housePlanLayout", false, []],
  ];
  for (const [search, imageWorkbench, expected] of routes) {
    const classes = new Set();
    const document = {
      currentScript: { hasAttribute: attribute => imageWorkbench && attribute === "data-home-image-chat" },
      documentElement: { classList: {
        add: name => classes.add(name),
        toggle: (name, active) => active ? classes.add(name) : classes.delete(name),
      } },
      addEventListener() {},
    };
    const window = { location: { search }, localStorage: { getItem: () => null } };
    runInNewContext(source, { document, window, URLSearchParams });
    assert.deepEqual([...classes], expected, search);
  }
});

test("功能首帧等候真实参数和结果接管，初始化失败后可见错误", async () => {
  const [html, app, css] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../public/workspace-panel.css", import.meta.url), "utf8"),
  ]);
  assert.match(html, /<head>[\s\S]*?<link rel="stylesheet" href="\/workspace-panel\.css\?v=\d+"[^>]*>[\s\S]*?<script[^>]*data-home-image-chat><\/script>\s*<\/head>/);
  const pendingRules = css.match(/[^{}]+\.feature-workspace-pending[^{}]*\{[^{}]*display:\s*none !important[^{}]*\}/g)?.join("\n") || "";
  assert.match(pendingRules, /html:is\(\.feature-workspace-pending, \.feature-workspace-error\) #configurationPanel > :is\(\.control-panel-scroll, \.action-section\):not\(\.isolated-workspace-settings, \.isolated-workspace-actions\)/);
  assert.match(pendingRules, /html\.feature-workspace-pending \.workspace > \.result-panel/);
  assert.doesNotMatch(pendingRules, /productSidebar|workspace-mobile-actions/);
  assert.match(app, /if \(!supported\.includes\(featureMode\)\) return;\s*document\.documentElement\.classList\.remove\("feature-workspace-pending", "feature-workspace-error"\);\s*aiRenderStudioHost\.hide/);
  assert.match(app, /initialize\(\)\.catch\(\(error\) => \{[\s\S]*?generationResults\.showError\([^\n]+\);\s*document\.documentElement\.classList\.replace\("feature-workspace-pending", "feature-workspace-error"\);/);
});

test("启动先选择直链功能，配置到达时刷新用户当前所选功能", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const initialize = app.match(/^async function initialize\(\) \{[\s\S]*?^\}/m)?.[0];
  assert.ok(initialize);
  const modes = ["emptyRoom", "styleDna", "imageMaskFill", "whiteModel", "refinedModel"];
  const featureModeButtons = modes.map((featureMode) => ({ dataset: { featureMode } }));
  const noop = () => {};
  const control = {
    configure: noop, render: noop, setCapabilities: noop, setCatalog: noop,
    setOptions: noop, setPolicy: noop, setReady: noop,
  };
  for (const [search, firstMode, home = false] of [
    ["?feature=emptyRoom", "emptyRoom"],
    ["?feature=styleDna", "styleDna"],
    ["?feature=imageMaskFill", "imageMaskFill"],
    ["?feature=unknown", "whiteModel"],
    ["", "free", true],
  ]) {
    const calls = [];
    const state = { featureMode: "whiteModel" };
    const startup = Promise.withResolvers();
    const boot = runInNewContext(`${initialize}\ninitialize()`, {
      URLSearchParams,
      window: { location: { search } },
      elements: { featureModeButtons },
      state,
      selectFeatureMode(mode, options) {
        calls.push([mode, Boolean(options?.home)]);
        state.featureMode = mode;
      },
      generationTasks: { resume() { calls.push("resume"); } },
      loadWorkbenchStartup() { calls.push("load"); return startup.promise; },
      api: noop,
      imageTools: { forMode: noop, relight: control, multiAngle: control, maskFill: control },
      homeChat: control, panoramaLighting: control, whiteModelLighting: control,
      effectBeautification: control, refinedModel: control, lightingTransfer: control,
      imageUpscale: control, imageOutpaint: control, emptyRoomType: control, styleDnaChat: control,
      referenceUpload: control, styleReferenceUpload: control, renderPromptAgentModels: noop,
      loadConfiguration: noop, updatePromptCount: noop, setApiConnectionState: noop,
    });
    assert.deepEqual(calls, [[firstMode, home], "resume", "load"], search);
    state.featureMode = "refinedModel";
    startup.resolve([{ models: [] }, { connected: false }]);
    await boot;
    assert.deepEqual(calls.at(-1), ["refinedModel", false], search);
  }
});

test("全局动效不补间布局属性并响应减少动态偏好", async () => {
  const publicDirectory = new URL("../public/", import.meta.url);
  const cssNames = (await readdir(publicDirectory)).filter((name) => name.endsWith(".css"));
  const cssEntries = await Promise.all(cssNames.map(async (name) => ({
    name,
    source: await readFile(new URL(name, publicDirectory), "utf8"),
  })));

  for (const { name, source } of cssEntries) {
    assert.doesNotMatch(source, /transition\s*:\s*all\b/, `${name} 不得使用 transition: all`);
    assert.doesNotMatch(
      source,
      /transition(?:-property)?\s*:[^;]*(?:width|height|top|right|bottom|left|margin|padding|grid|flex)[^;]*;/s,
      `${name} 不得补间会触发布局的属性`,
    );
  }

  const styles = cssEntries.find(({ name }) => name === "styles.css")?.source || "";
  const benchmarkResponsive = cssEntries.find(
    ({ name }) => name === "benchmark-responsive.css",
  )?.source || "";
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation-duration: 1ms !important/);
  assert.match(benchmarkResponsive, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation-duration: 0\.01ms !important/);
});
