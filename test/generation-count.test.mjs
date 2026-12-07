/**
 * [INPUT]: 依赖 node:test/assert、node:fs、生成张数和尺寸控制器与工作台 HTML/自定义下拉静态合同
 * [OUTPUT]: 对外提供 1–4 张归一化、原生 select 向上菜单、工具共用张数控件和可选质量顺序的回归保障
 * [POS]: test 的生成张数合同测试，使用内存字段替身，不发送真实生成请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  GENERATION_COUNT_VALUES,
  normalizeGenerationCount,
} from "../public/generation-count.js";
import { bindGenerationSizeControls } from "../public/generation-size-controls.js";

test("生成张数只接受 1–4 并对非法值回退到一张", () => {
  assert.deepEqual(GENERATION_COUNT_VALUES, [1, 2, 3, 4]);
  assert.equal(normalizeGenerationCount("4"), 4);
  assert.equal(normalizeGenerationCount(0), 1);
  assert.equal(normalizeGenerationCount(5), 1);
  assert.equal(normalizeGenerationCount("invalid"), 1);
});

test("生成张数使用向上展开的四项下拉菜单", async () => {
  const [html, customSelectCss] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/design-system/choice-select.js", import.meta.url), "utf8"),
  ]);
  const field = html.match(/<label id="generationCountField"[\s\S]*?<\/label>/)?.[0] || "";
  assert.match(field, /<select id="generationCountSelect"[^>]*data-dropdown-placement="top"/);
  assert.equal((field.match(/<option value="[1-4]">[1-4] 张<\/option>/g) || []).length, 4);
  assert.doesNotMatch(field, /data-generation-count=|role="radio"/);
  assert.match(customSelectCss, /placement === "top"/);
});

test("原生工具的同一张数控件插在可选质量之前，切回普通模式时归位", () => {
  const restored = [];
  const document = { createComment: () => ({ after: field => restored.push(field) }) };
  const makeField = () => ({ ownerDocument: document, before() {} });
  const generationCountField = makeField();
  const resolutionField = makeField();
  const outputSizeIssue = { hidden: false, textContent: "尺寸超出限制" };
  const quality = { hidden: true };
  const insertions = [];
  const toolSection = qualityField => ({ querySelector: () => ({
    querySelector: () => qualityField,
    insertBefore: (field, before) => insertions.push([field, before]),
    append: (field) => insertions.push([field]),
  }) });
  const controls = bindGenerationSizeControls({ elements: {
    parameterSection: {}, generationCountField, resolutionField, outputSizeIssue,
    imageMaskFillSection: toolSection(quality), imageOutpaintSection: toolSection(null),
    imageUpscaleSection: toolSection(null),
  } });

  assert.equal(controls.placeOutputFields("imageMaskFill"), true);
  assert.equal(controls.placeOutputFields("imageOutpaint"), true);
  assert.deepEqual(insertions, [[generationCountField, quality], [generationCountField, null]]);
  assert.equal(controls.placeOutputFields("imageUpscale"), true);
  assert.deepEqual(insertions.slice(-2), [[resolutionField], [generationCountField, null]]);
  assert.deepEqual(outputSizeIssue, { hidden: true, textContent: "" });
  restored.length = 0;
  assert.equal(controls.placeOutputFields("free"), false);
  assert.ok(restored.includes(generationCountField));
});
