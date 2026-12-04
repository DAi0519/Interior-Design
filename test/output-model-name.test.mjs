/**
 * [INPUT]: 依赖 node:test/assert 和出图模型短名格式化器
 * [OUTPUT]: 核对各出图模型家族的正常短名和窄栏可见版本、变体
 * [POS]: test 中的出图模型文案规则离线回归
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { outputModelName } from "../public/output-model-name.js";

test("出图模型短名的窄栏部分保留完整版本与变体", () => {
  for (const [label, family, name] of [
    ["GPT Image 2", "", "GPT 2"],
    ["GPT Image 2.5 Sunburst", "GPT ", "2.5 Sunburst"],
    ["GPT Image 2.6 Flare", "GPT ", "2.6 Flare"],
    ["Seedream 5.0 Pro", "Seedream ", "5.0 Pro"],
    ["Seedream 5.0 Lite", "Seedream ", "5.0 Lite"],
    ["Seedream 5.5", "", "Seedream 5.5"],
    ["Qwen Image Edit 2511", "Qwen ", "Edit 2511"],
    ["Flux2 Klein 9B", "Flux", "2 Klein 9B"],
    ["Banana 2.1", "", "Banana 2.1"],
  ]) assert.deepEqual(outputModelName(label), { family, name }, label);
});
