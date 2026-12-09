/**
 * [INPUT]: 依赖 node:test/assert、node:fs 与三页 HTML、共享令牌、按钮按压底座、raycast-accent.css 和连接中心控件样式
 * [OUTPUT]: 验证侧栏额度与刷新、连接弹层读数、共享中性色和 START 的实线边框、弱高光与状态反馈
 * [POS]: test 的跨工作台 Raycast 重点色护栏，不启动服务或访问外部网络
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const accentHref = "raycast-accent.css?v=45";

test("三页最后加载同一份 Raycast 统一按钮层", async () => {
  const [indexHtml, betaHtml, benchmarkHtml] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/beta.html", import.meta.url), "utf8"),
    readFile(new URL("../public/benchmark.html", import.meta.url), "utf8"),
  ]);

  for (const html of [indexHtml, betaHtml, benchmarkHtml]) {
    const stylesheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)" \/>/g)]
      .map((match) => match[1]);
    assert.match(stylesheets.at(-1), new RegExp(`${accentHref.replace("?", "\\?")}$`));
  }
});

test("按钮以纯黑白字表达选中并统一用 #f37021 标记关键执行与小面积状态", async () => {
  const [css, themeCss, tokensCss, buttonsCss, pressableCss, colorEntry, indexHtml, betaHtml, benchmarkHtml] = await Promise.all([
    readFile(new URL("../public/raycast-accent.css", import.meta.url), "utf8"),
    readFile(new URL("../public/theme.css", import.meta.url), "utf8"),
    readFile(new URL("../public/design-system/tokens.css", import.meta.url), "utf8"),
    readFile(new URL("../public/design-system/buttons.css", import.meta.url), "utf8"),
    readFile(new URL("../public/design-system/pressable.css", import.meta.url), "utf8"),
    readFile(new URL("../public/workbench-colors.css", import.meta.url), "utf8"),
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/beta.html", import.meta.url), "utf8"),
    readFile(new URL("../public/benchmark.html", import.meta.url), "utf8"),
  ]);

  assert.match(colorEntry, /@import url\("\.\/design-system\/tokens\.css"\);/);
  assert.match(css, /@import url\("\.\/design-system\/buttons\.css\?v=\d+"\);/);
  assert.doesNotMatch(buttonsCss, /\.generation-actions|\.job-progress-actions|\.result-download-button/);
  assert.doesNotMatch(tokensCss, /#ff6363|#c9364d|#ffe9ec|255 99 99|201 54 77|brand-accent/);
  assert.match(tokensCss, /--brand-nav-bg-top: rgb\(255 255 255 \/ 94%\)/);
  assert.match(tokensCss, /--brand-nav-bg-bottom: rgb\(245 245 247 \/ 90%\)/);
  assert.match(tokensCss, /--brand-nav-border: #d9dadd/);
  assert.match(tokensCss, /--functional-action-bg: #f37021/);
  for (const token of ["border", "hover-bg", "active-bg"]) {
    assert.ok(tokensCss.includes(`--functional-action-${token}: var(--functional-action-bg);`));
  }
  for (const token of ["hover-border", "active-border"]) {
    assert.ok(tokensCss.includes(`--functional-action-${token}: var(--functional-action-border);`));
  }
  assert.match(tokensCss, /--functional-action-ink: #202024/);
  assert.doesNotMatch(tokensCss, /#de742f/);
  assert.match(tokensCss, /--functional-action-highlight: rgb\(255 255 255 \/ 10%\)/);
  assert.match(tokensCss, /--functional-action-shadow:\s*inset 0 1px 0 var\(--functional-action-highlight\),\s*inset 0 -1px 0 rgb\(32 32 36 \/ 18%\),\s*0 1px 2px rgb\(25 26 28 \/ 18%\),\s*0 8px 18px rgb\(25 26 28 \/ 14%\)/s);
  assert.match(tokensCss, /--functional-action-hover-shadow:\s*inset 0 1px 0 var\(--functional-action-highlight\)[^;]*0 12px 24px rgb\(25 26 28 \/ 16%\)/s);
  assert.match(tokensCss, /--functional-action-active-shadow:[^;]*inset 0 2px 4px rgb\(25 26 28 \/ 18%\)[^;]*0 3px 8px rgb\(25 26 28 \/ 11%\)/s);
  assert.match(tokensCss, /--functional-action-busy-shadow:\s*inset 0 1px 0 var\(--functional-action-highlight\)[^;]*0 4px 12px rgb\(25 26 28 \/ 13%\)/s);
  assert.doesNotMatch(tokensCss, /functional-accent-(?:mark|soft|on-dark)|#ffad73|#9a4318|#f5dfd0|#c9682b|#e9823d|#d57632|#cf6d32|#b95b26/);
  assert.match(tokensCss, /--ds-radius-sm: 6px/);
  assert.match(tokensCss, /--brand-control-radius: var\(--ds-radius-sm\)/);
  assert.match(tokensCss, /--brand-key-bg: #fff/);
  assert.match(tokensCss, /--brand-key-selected-bg: #000/);
  assert.match(tokensCss, /--brand-key-selected-active-bg: #000/);
  assert.match(tokensCss, /--brand-key-primary-bg: #f8f8f9/);
  assert.match(tokensCss, /--brand-key-active-bg: #dedfe3/);
  assert.match(tokensCss, /--brand-key-border: #e3e3e6/);
  assert.match(tokensCss, /--brand-key-hover-border: #d7d8dc/);
  assert.match(tokensCss, /--brand-key-selected-border: #000/);
  assert.match(tokensCss, /--brand-key-selected-active-border: #000/);
  assert.match(tokensCss, /--brand-selected-shadow: none;/);
  assert.match(tokensCss, /--brand-key-primary-border: #c5c6cb/);
  assert.match(tokensCss, /--brand-key-active-border: #bbbcc2/);
  assert.match(tokensCss, /--brand-key-disabled-border: #e6e6e8/);
  assert.match(tokensCss, /--brand-key-ink: #5b5b61/);
  assert.match(tokensCss, /--brand-key-strong-ink: #202024/);
  assert.match(tokensCss, /--brand-key-selected-ink: #fff/);
  assert.match(tokensCss, /--ds-focus-fill: oklch\(/);
  assert.match(tokensCss, /--ds-focus-fill: Highlight;\s*--ds-focus-ink: HighlightText;/);
  assert.match(tokensCss, /--brand-check-bg: #000/);
  assert.doesNotMatch(tokensCss, /#45464b|#34353a|#393a3f|#2f3035/);
  const topbarBlock = css.match(/\.topbar\s*\{([^}]*)\}/)?.[1] || "";
  assert.doesNotMatch(topbarBlock, /radial-gradient|brand-accent|brand-surface|255 99 99|201 54 77/);
  assert.match(topbarBlock, /linear-gradient\(180deg, var\(--brand-nav-bg-top\), var\(--brand-nav-bg-bottom\)\)/);
  assert.match(topbarBlock, /border-color: var\(--brand-nav-border\)/);
  assert.match(topbarBlock, /inset 0 1px 0 #fff/);
  assert.match(topbarBlock, /0 18px 48px rgb\(20 20 24 \/ 10%\)/);
  assert.match(css, /\.topbar::before\s*\{[^}]*rgb\(255 255 255 \/ 46%\)/s);
  assert.match(css, /\.topbar::after\s*\{[^}]*rgb\(255 255 255 \/ 96%\)/s);
  assert.match(css, /\.topbar \.brand-title\s*\{[^}]*color: var\(--brand-key-strong-ink\)/s);
  assert.match(css, /\.topbar \.topbar-actions\s*\{[^}]*background: transparent[^}]*border: 0[^}]*box-shadow: none[^}]*padding: 0/s);
  assert.match(css, /\.topbar \.product-status\s*\{[^}]*font-weight: 500[^}]*min-height: 30px/s);
  assert.match(css, /\.topbar \.connection-button,[^{]*\.topbar \.status-pill\s*\{[^}]*background: #fff[^}]*border-color: var\(--brand-key-border\)[^}]*border-radius: var\(--brand-control-radius\)[^}]*var\(--brand-key-shadow\)[^}]*font-weight: 600[^}]*min-height: 30px/s);
  assert.match(css, /\.topbar \.connection-button:not\(\.connected\) \.status-dot,[^{]*\.topbar \.status-pill:not\(\.ready\)::before\s*\{[^}]*background: var\(--muted\)[^}]*box-shadow: none[^}]*height: 6px[^}]*width: 6px/s);
  assert.match(css, /\.topbar \.connection-button\.connected \.status-dot,[^{]*\.topbar \.status-pill\.ready::before\s*\{[^}]*background: var\(--brand-check-bg\)[^}]*box-shadow: none[^}]*height: 6px[^}]*width: 6px/s);
  assert.match(css, /\.topbar \.connection-button:hover:where\(:not\(:focus-visible\)\)\s*{[^}]*background: var\(--brand-key-hover-bg\)[^}]*border-color: var\(--brand-key-hover-border\)[^}]*color: var\(--brand-key-strong-ink\)/s);
  assert.match(css, /\.feature-mode-option,[^{]*\.quiet-button,[^{]*\.result-download-button\s*\{[^}]*var\(--brand-key-bg\)[^}]*var\(--brand-key-border\)[^}]*var\(--brand-key-shadow\)[^}]*var\(--brand-key-ink\)/s);
  assert.match(css, /\.result-download-button\s*\{[^}]*font-size: var\(--ds-type-compact-size\)[^}]*font-weight: var\(--ds-type-heading-weight\)[^}]*height: 30px[^}]*min-width: 48px[^}]*padding: 0 var\(--ds-space-3\)[^}]*transition: var\(--ds-pressable-transition\)/s);
  assert.match(css, /\.result-download-button:disabled\s*\{[^}]*background: var\(--brand-key-disabled-bg\)[^}]*border-color: var\(--brand-key-disabled-border\)[^}]*box-shadow: none[^}]*color: var\(--brand-key-muted-ink\)[^}]*opacity: 1/s);
  assert.match(css, /\.feature-mode-option:hover:not\(\.selected\):not\(:disabled\):where\(:not\(:focus-visible\)\),[^{]*\.result-download-button:hover:not\(:disabled\):where\(:not\(:focus-visible\)\),[^}]*\.step:hover:not\(\.active\):where\(:not\(:focus-visible\)\)\s*\{[^}]*background: var\(--brand-key-hover-bg\)[^}]*border-color: var\(--brand-key-hover-border\)[^}]*var\(--brand-key-hover-shadow\)[^}]*translateY\(-1px\)/s);
  assert.match(css, /\.feature-mode-option:active:not\(:disabled\),[^{]*\.result-download-button:active:not\(:disabled\),[^}]*\.step:active:not\(:disabled\)\s*\{[^}]*scale\(var\(--ds-press-scale\)\)/s);
  assert.match(css, /\.feature-mode-option\.selected,[^{]*\.room-type-option\.selected\s*{[^}]*background: var\(--brand-key-selected-bg\)[^}]*border-color: var\(--brand-key-selected-border\)[^}]*var\(--brand-selected-shadow\)[^}]*var\(--brand-key-selected-ink\)/s);
  assert.match(css, /\.model-option-toggle\.selected i\s*\{[^}]*background: var\(--functional-action-bg\)[^}]*color: var\(--functional-action-ink\)/s);
  assert.match(css, /\.config-option:has\(input:checked\)\s*\{[^}]*background: var\(--brand-key-selected-bg\)[^}]*border-color: var\(--brand-key-selected-border\)[^}]*var\(--brand-selected-shadow\)[^}]*var\(--brand-key-selected-ink\)/s);
  assert.match(css, /\.config-option:has\(input:checked\) input\s*\{[^}]*accent-color: var\(--functional-action-bg\)/s);
  assert.match(css, /\.step\.active span\s*\{[^}]*color: var\(--functional-action-bg\)[^}]*font-weight: 700/s);
  assert.match(css, /\.empty-specs i\s*\{[^}]*background: var\(--functional-action-bg\)/s);
  assert.match(buttonsCss, /\.secondary-button\s*\{[^}]*var\(--brand-key-bg\)[^}]*var\(--brand-key-border\)[^}]*var\(--brand-key-shadow\)[^}]*var\(--brand-key-ink\)/s);
  assert.match(buttonsCss, /\.primary-button\s*\{[^}]*background: var\(--brand-key-primary-bg\)[^}]*border-color: var\(--brand-key-primary-border\)[^}]*var\(--brand-primary-shadow\)[^}]*var\(--brand-key-strong-ink\)/s);
  assert.match(buttonsCss, /\.danger-button\s*\{[^}]*background: var\(--brand-key-bg\)[^}]*border-color: var\(--brand-key-primary-border\)[^}]*var\(--brand-key-shadow\)[^}]*var\(--danger, #9f3028\)/s);
  assert.match(buttonsCss, /\.primary-button:hover:not\(:disabled, \[aria-disabled="true"\], :focus-visible\)\s*\{[^}]*background: var\(--brand-key-hover-bg\)[^}]*border-color: var\(--brand-key-hover-border\)[^}]*var\(--brand-key-strong-ink\)/s);
  const startResetBlock = css.match(/\.generation-actions \.generate-button\s*\{([^}]*)\}/)?.[1] || "";
  const startBlock = css.match(/\.generation-actions \.generate-button:where\(:not\(\.functional-accent-button\)\)\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(startResetBlock, /backdrop-filter: none/);
  assert.doesNotMatch(startBlock, /radial-gradient|brand-accent|brand-surface/);
  assert.match(startBlock, /rgb\(250 250 251 \/ 99%\)/);
  assert.match(startBlock, /border-color: var\(--brand-key-primary-border\)/);
  assert.match(startBlock, /box-shadow: var\(--brand-primary-shadow\)/);
  assert.match(startBlock, /color: var\(--brand-key-strong-ink\)/);
  const startHoverBlock = css.match(/\.generation-actions \.generate-button:hover:not\(:disabled\):where\(:not\(\.functional-accent-button\)\)\s*\{([^}]*)\}/)?.[1] || "";
  assert.doesNotMatch(startHoverBlock, /radial-gradient|brand-accent|brand-surface/);
  assert.match(startHoverBlock, /rgb\(255 255 255 \/ 99%\)/);
  assert.match(startHoverBlock, /border-color: var\(--brand-key-hover-border\)/);
  assert.match(startHoverBlock, /0 10px 22px rgb\(25 26 28 \/ 17%\)/);
  assert.match(startHoverBlock, /color: var\(--brand-key-strong-ink\)/);
  assert.match(css, /\.generation-actions \.generate-button:active:not\(:disabled\):where\(:not\(\.functional-accent-button\)\)\s*\{[^}]*rgb\(236 236 239 \/ 99%\)[^}]*border-color: var\(--brand-key-active-border\)[^}]*0 5px 12px rgb\(25 26 28 \/ 12%\)/s);
  assert.match(css, /\.generation-actions \.generate-button:disabled:where\(:not\(\.functional-accent-button\)\)\s*\{[^}]*rgb\(243 243 244 \/ 99%\)[^}]*border-color: var\(--brand-key-disabled-border\)[^}]*var\(--brand-key-muted-ink\)[^}]*opacity: 1/s);
  assert.match(indexHtml, /id="generateButton" class="generate-button functional-accent-button"/);
  assert.match(betaHtml, /id="runButton" class="generate-button functional-accent-button"/);
  assert.match(benchmarkHtml, /id="planButton" class="secondary-button functional-accent-button"/);
  assert.match(benchmarkHtml, /id="runButton" class="danger-button functional-accent-button"/);
  assert.match(benchmarkHtml, /id="reviewButton" class="primary-button functional-accent-button"/);
  assert.doesNotMatch(benchmarkHtml, /id="saveCasesButton" class="[^"]*functional-accent-button/);
  assert.doesNotMatch(indexHtml, /id="larkCompleteButton" class="[^"]*functional-accent-button/);
  const functionalBlock = buttonsCss.match(/\.functional-accent-button\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(functionalBlock, /background: var\(--functional-action-bg\)/);
  assert.match(functionalBlock, /border-color: var\(--functional-action-border\)/);
  assert.match(functionalBlock, /border-style: solid/);
  assert.match(functionalBlock, /--functional-button-shadow: var\(--functional-action-shadow\)/);
  assert.match(functionalBlock, /box-shadow: var\(--functional-button-shadow\)/);
  assert.match(css, /\.generation-actions \.generate-button\.functional-accent-button\s*\{[^}]*box-shadow: var\(--functional-button-shadow\)/s);
  assert.match(functionalBlock, /color: var\(--functional-action-ink\)/);
  assert.match(buttonsCss, /@import url\("\.\/pressable\.css"\);/);
  assert.match(pressableCss, /box-shadow var\(--ds-motion-fast\) var\(--ds-ease-out\)/);
  assert.match(pressableCss, /transform var\(--ds-motion-press\) var\(--ds-ease-out\)/);
  assert.match(buttonsCss, /\.functional-accent-button:hover:not\(:disabled, \[aria-disabled="true"\], :focus-visible\)\s*\{[^}]*var\(--functional-action-hover-shadow\)[^}]*var\(--functional-action-hover-bg\)[^}]*var\(--functional-action-hover-border\)[^}]*var\(--functional-action-ink\)[^}]*translateY\(-1px\)/s);
  assert.match(buttonsCss, /\.functional-accent-button:active:not\(:disabled, \[aria-disabled="true"\]\)\s*\{[^}]*var\(--functional-action-active-shadow\)[^}]*var\(--functional-action-active-bg\)[^}]*var\(--functional-action-active-border\)[^}]*var\(--functional-action-ink\)[^}]*translateY\(1px\) scale\(var\(--ds-press-scale\)\)/s);
  assert.match(buttonsCss, /\.functional-accent-button:is\(:disabled, \[aria-disabled="true"\]\)\s*\{[^}]*--functional-button-shadow: none[^}]*var\(--brand-key-disabled-bg\)[^}]*var\(--brand-key-disabled-border\)[^}]*var\(--brand-key-muted-ink\)[^}]*opacity: 1/s);
  assert.match(buttonsCss, /\.functional-accent-button\[aria-busy="true"\]:is\(:disabled, \[aria-disabled="true"\]\)\s*\{[^}]*--functional-button-shadow: var\(--functional-action-busy-shadow\)[^}]*background: var\(--functional-action-bg\)[^}]*color: var\(--functional-action-ink\)[^}]*cursor: progress/s);
  assert.match(pressableCss, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*:is\(:hover, :active\)\s*\{\s*transform: none !important;/);
  assert.match(css, /\.step\s*\{[^}]*var\(--brand-key-bg\)[^}]*border: 1px solid var\(--brand-key-border\)[^}]*var\(--brand-key-shadow\)[^}]*var\(--brand-key-ink\)/s);
  assert.match(css, /\.feature-mode-option\.selected:active:not\(:disabled\),[^{]*\.room-type-option\.selected:active:not\(:disabled\)\s*\{[^}]*var\(--brand-key-selected-active-bg\)[^}]*var\(--brand-key-selected-active-border\)[^}]*var\(--brand-key-selected-ink\)/s);
  assert.match(css, /\.step\.active,[^{]*\.step\.active:hover\s*\{[^}]*var\(--brand-key-selected-bg\)[^}]*border-color: var\(--brand-key-selected-border\)[^}]*var\(--brand-selected-shadow\)[^}]*var\(--brand-key-selected-ink\)/s);
  assert.match(css, /\.ghost-button,[^{]*\.job-progress-actions \.job-cancel-button\s*\{[^}]*var\(--brand-key-bg\)[^}]*border-color: var\(--brand-key-border\)[^}]*var\(--brand-key-shadow\)[^}]*var\(--brand-key-ink\)/s);
  assert.match(css, /\.job-progress-actions \.job-resume-button\s*\{[^}]*var\(--brand-key-primary-bg\)[^}]*border-color: var\(--brand-key-primary-border\)[^}]*var\(--brand-primary-shadow\)[^}]*var\(--brand-key-strong-ink\)/s);
  assert.match(css, /\.connection-action-button:active,[^{]*\.job-progress-actions \.job-resume-button:active:not\(:disabled\)\s*\{[^}]*var\(--brand-key-active-bg\)[^}]*border-color: var\(--brand-key-active-border\)/s);
  assert.match(css, /\.regenerate-prompt-button:active:not\(:disabled\),[^{]*\.job-progress-actions \.job-cancel-button:active:not\(:disabled\)\s*\{[^}]*var\(--brand-key-active-bg\)[^}]*border-color: var\(--brand-key-active-border\)/s);
  assert.doesNotMatch(css, /#ded5da|#cbbfc5/);
  assert.match(css, /\.model-option-toggle,[^{]*:focus-visible\s*\{[^}]*background: var\(--ds-focus-fill\)/s);
  const keySection = css.match(/SHARED BRAND KEYS[\s\S]*?FOCUS \+ INPUT/)?.[0] || "";
  assert.doesNotMatch(keySection, /radial-gradient|brand-accent|brand-surface|255 99 99|201 54 77|64 38 49/);
  assert.doesNotMatch(css, /\.scan-line\s*\{/);
  assert.doesNotMatch(themeCss, /\.scan-line\s*\{/);
  assert.doesNotMatch(css, /outline-color:/);
  assert.match(css, /:where\(button, \.product-switch-option, \.custom-select-trigger, \.custom-select-option\)\s*\{[^}]*touch-action: manipulation/s);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*transition-duration: 0\.01ms !important[\s\S]*transform: none !important/s);
  assert.match(css, /@media \(prefers-reduced-transparency: reduce\)[\s\S]*backdrop-filter: none[\s\S]*background: #fcfcfd/s);
  assert.match(css, /@media \(prefers-contrast: more\)[\s\S]*background: #fff[\s\S]*border-color: #8f9097/s);
  assert.match(css, /\.config-option input,[^{]*\.remember-control input\s*\{[^}]*accent-color: var\(--brand-check-bg\)/s);
  assert.match(css, /progress\s*{[^}]*accent-color: var\(--functional-action-bg\)/s);
  assert.doesNotMatch(css, /body::before/);
  assert.doesNotMatch(css, /\.product-switcher:not\(\.is-motion-ready\)/);
  assert.doesNotMatch(css, /\.product-switch-option\[aria-current="page"\]::after/);
  assert.doesNotMatch(css, /\.feature-mode-option\.selected::after/);
  assert.doesNotMatch(css, /\.model-option-toggle\.selected i\s*{[^}]*background: var\(--brand-accent\)/s);
  assert.doesNotMatch(css, /\.style-choice-option\.selected small\s*{[^}]*background: var\(--brand-accent\)/s);
  assert.doesNotMatch(css, /(?:\.generate-button|\.primary-button)\s*{[^}]*background: var\(--brand-accent\)/s);
  assert.doesNotMatch(css, /(?:\.feature-mode-option\.selected|\.model-option-toggle\.selected)[^{]*{[^}]*var\(--accent, var\(--mist\)\)/s);
});

test("连接中心共享输入焦点和中性色动作", async () => {
  const [html, dialog, baseCss, accentCss, formCss] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/connection-center-markup.js", import.meta.url), "utf8"),
    readFile(new URL("../public/connection-center.css", import.meta.url), "utf8"),
    readFile(new URL("../public/raycast-accent.css", import.meta.url), "utf8"),
    readFile(new URL("../public/design-system/form-controls.css", import.meta.url), "utf8"),
  ]);

  assert.match(html, /\/connection-center\.css\?v=20/);
  const topbar = html.match(/<header class="topbar workspace-topbar">[\s\S]*?<\/header>/)?.[0] || "";
  const footer = html.match(/<footer class="product-sidebar-footer"[^>]*>[\s\S]*?<\/footer>/)?.[0] || "";
  assert.match(dialog, /id="connectionDialog"/);
  const connectionControl = footer.match(/<div class="connection-control">[\s\S]*?<\/div>/)?.[0] || "";
  assert.match(connectionControl, /<button id="connectionButton"[^>]*>[\s\S]*?id="apiQuotaValue"[\s\S]*?<\/button>/);
  assert.match(connectionControl, /<\/button>\s*<button id="apiQuotaRefresh"[^>]*aria-disabled="true" hidden>[\s\S]*?id="apiQuotaDetail"/);
  assert.doesNotMatch(footer, /class="status-dot"/);
  assert.equal((footer.match(/id="connectionButton"/g) || []).length, 1);
  assert.doesNotMatch(topbar, /connectionButton|apiQuota|data-app-update/);
  assert.match(dialog, /id="apiKeyInput" class="form-input" type="password"/);
  assert.match(dialog, /id="connectionQuotaRow"[^>]*hidden>[\s\S]*?id="connectionQuotaValue"/);
  assert.doesNotMatch(dialog, /id="apiQuota(?:Value|Refresh|Detail)"/);
  const fieldFocus = formCss.match(/&:focus-visible\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(fieldFocus, /background: var\(--ds-focus-fill\);/);
  assert.match(fieldFocus, /outline: none;/);
  assert.doesNotMatch(fieldFocus, /border-color:|box-shadow:\s*0 0 0/);
  assert.doesNotMatch(baseCss, /\.api-key-field input:focus/);
  for (const id of [
    "disconnectButton",
    "saveConnectionButton",
    "larkRefreshButton",
    "larkLoginButton",
  ]) {
    assert.match(dialog, new RegExp(`id="${id}"[\\s\\S]*?class="connection-action-button"`));
  }

  const baseButtonBlock = baseCss.match(/\.connection-action-button\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(baseButtonBlock, /border-radius: 6px/);
  assert.match(baseButtonBlock, /height: 32px/);
  assert.match(baseButtonBlock, /font-weight: 600/);
  assert.match(baseButtonBlock, /background: var\(--brand-key-primary-bg, #f8f8f9\)/);
  assert.match(baseButtonBlock, /border: 1px solid var\(--brand-key-primary-border, #c5c6cb\)/);
  assert.doesNotMatch(baseCss, /#ff6363|#c9364d|#ffe9ec|255 99 99|201 54 77|brand-surface/);
  const finalButtonBlock = accentCss.match(/\.connection-action-button,[^{]*\.app-update-install\s*\{([^}]*)\}/)?.[1] || "";
  assert.match(finalButtonBlock, /background: var\(--brand-key-primary-bg\)/);
  assert.match(finalButtonBlock, /border-color: var\(--brand-key-primary-border\)/);
  assert.match(finalButtonBlock, /box-shadow: var\(--brand-key-shadow\)/);
  assert.match(finalButtonBlock, /color: var\(--brand-key-strong-ink\)/);
  assert.doesNotMatch(finalButtonBlock, /radial-gradient|brand-surface|brand-accent/);
  assert.match(accentCss, /\.connection-action-button:hover:not\(:disabled, :active, :focus-visible\),[^{]*\.app-update-install:hover:not\(:disabled, :active, :focus-visible\)\s*\{[^}]*var\(--brand-key-hover-bg\)[^}]*var\(--brand-key-hover-border\)[^}]*var\(--brand-key-strong-ink\)/s);
  assert.match(accentCss, /\.connection-action-button:disabled,[^{]*\.job-progress-actions \.job-cancel-button:disabled\s*\{[^}]*var\(--brand-key-disabled-bg\)[^}]*var\(--brand-key-disabled-border\)[^}]*var\(--brand-key-muted-ink\)/s);
});
