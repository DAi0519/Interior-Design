/**
 * [INPUT]: 依赖批次出图策略、共享二次编辑模型目录和旧样本设置的附件恢复
 * [OUTPUT]: 验证共用档位交集、所选方式的模型准入、旧样本方式恢复和独立模型请求
 * [POS]: test 的批量二次编辑出图参数合同，不发送生成或飞书请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import test from "node:test";
import { betaMaskFillModelIssue, betaMaskFillOutputOptions, betaMaskFillRunInput } from "../public/beta-mask-fill-output.js";
import { restoredBetaMaskFillInputs, suggestedBetaMaskFillMode } from "../public/beta-mask-fill-settings.js";
import { MASK_FILL_REMOVAL_PROMPT_VERSION, maskFillModel } from "../public/image-mask-fill-geometry.js";

const sample = { width: 1024, height: 1024 };
const config = { supportsMarkEdit: true, removalPromptVersion: MASK_FILL_REMOVAL_PROMPT_VERSION };
const mask = { dataUrl: "data:image/png;base64,bWFzaw==", name: "mask.png" };
const reference = { dataUrl: "data:image/png;base64,cmVm", name: "ref.png" };
const sha256 = "a".repeat(64);
const annotation = { number: 1, label: "墙面", description: "改成暖灰色", selection: { type: "point", x: 0.4, y: 0.6 } };
const savedMark = { maskFillMode: "annotations", prompt: "修改[@mark:#1:墙面]", annotations: [annotation] };
const outputSizes = { "1:1": { "1K": "1024x1024", "2K": "1536x1536", "4K": "2816x2816" } };

function availableModel(key, modeKeys, output = {}) {
  const model = maskFillModel(key);
  return { ...model, available: true, modes: modeKeys.map(mode => ({ key: mode, available: true })),
    supportsMarkEdit: model.provider === "oneapi",
    supportsBoxSelection: model.provider === "oneapi" && !model.annotationOnly,
    ...output };
}

const sunburst = availableModel("gptImage25Sunburst", ["prompt", "reference", "annotations"], {
  outputResolutions: ["1K", "2K", "4K"], qualityOptions: ["low", "medium", "high"], sizes: outputSizes,
  defaultOutputResolution: "1K", defaultQuality: "medium",
});
const flare = availableModel("gptImage25Flare", ["prompt", "reference", "annotations"], {
  outputResolutions: ["1K", "2K"], qualityOptions: ["medium", "high"], sizes: outputSizes,
  defaultOutputResolution: "1K", defaultQuality: "medium",
});
const guide = availableModel("seedream55", ["annotations"], {
  outputResolutions: ["2K", "4K"], qualityOptions: [], sizes: outputSizes, defaultRatio: "1:1", defaultOutputResolution: "2K",
});
const flux = availableModel("flux2Klein", ["prompt", "reference"], {
  inferenceTiers: [{ key: "2k", label: "2K" }, { key: "4k", label: "4K" }], defaultInferenceTier: "2k",
});

test("二次编辑批量选项收窄到所选模型共用档位，标注专用模型不抹去 GPT 质量档", () => {
  const models = [sunburst, flare];
  assert.deepEqual(betaMaskFillOutputOptions(models, [{ sample, input: savedMark }]), {
    resolutions: ["1K", "2K"], qualities: ["medium", "high"],
  });
  assert.deepEqual(betaMaskFillOutputOptions([...models, guide], [{ sample, input: savedMark }]), {
    resolutions: ["2K"], qualities: ["medium", "high"],
  });
});

test("同一批的标注和参考编辑样本阻止只支持其中一种方式的模型", () => {
  const paintedReference = { maskFillMode: "reference", prompt: "按参考图换地毯", fillReferenceImage: reference, maskImage: mask };
  const mixedEntries = [savedMark, paintedReference].map(input => ({ sample, input }));
  assert.equal(betaMaskFillModelIssue(sunburst, mixedEntries, config), "");
  assert.ok(betaMaskFillModelIssue(flux, mixedEntries, config));
  assert.ok(betaMaskFillModelIssue(guide, mixedEntries, config));
  assert.equal(betaMaskFillModelIssue(flux, [{ sample, input: paintedReference }], config), "");
  for (const input of [{ ...paintedReference, prompt: "" }, { ...paintedReference, fillReferencePurpose: "material" },
    { ...paintedReference, maskImage: undefined, editRegion: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 } }]) {
    assert.ok(betaMaskFillModelIssue(flux, [{ sample, input }], config));
  }
});

test("尚未编辑样本时，批次方式已经限定出图模型，兼容旧样本中的标注方式", () => {
  assert.equal(betaMaskFillModelIssue(guide, [], config, "annotations"), "");
  assert.match(betaMaskFillModelIssue(guide, [], config, "reference"), /编辑方式/);
  assert.match(betaMaskFillModelIssue(flux, [], config, "annotations"), /编辑方式/);
  assert.match(betaMaskFillModelIssue(sunburst, [], {}, "remove"), /局部消除/);

  const records = [{ byMode: { prompt: { input: {} }, annotations: { input: savedMark } } },
    { byMode: { annotations: { input: savedMark } } }, { phase: "loading" }];
  assert.equal(suggestedBetaMaskFillMode(records, ["prompt", "reference", "remove", "annotations"]), "annotations");
});

test("旧样本可换批次模型实际执行，沿用原图摘要和编辑内容并清除旧模型档位", () => {
  const oldOptions = { modelKey: sunburst.key, maskFillModel: sunburst.key, expectedSourceSha256: sha256,
    inferenceTier: "1k", outputResolution: "1K", quality: "low" };
  const legacyMark = { ...savedMark, ...oldOptions };
  const legacySnapshot = { draft: { references: [reference] }, assets: { maskImage: mask }, inputs: [
    { ...oldOptions, maskFillMode: "reference", maskExpand: 24, prompt: "替换地毯", fillReferencePurpose: "object" },
  ] };
  const [legacyReference] = restoredBetaMaskFillInputs(legacySnapshot);
  const options = { resolution: "2K", quality: "high", inferenceTier: "4k" };
  const markRun = betaMaskFillRunInput(legacyMark, guide, options);
  assert.equal(markRun.maskFillModel, guide.key);
  assert.deepEqual(markRun.annotations, [annotation]);
  assert.equal(markRun.prompt, savedMark.prompt);
  assert.equal(markRun.expectedSourceSha256, sha256);
  assert.equal(markRun.outputResolution, "2K");
  assert.equal(markRun.quality, undefined);
  assert.equal(markRun.inferenceTier, undefined);

  const referenceRun = betaMaskFillRunInput(legacyReference, flux, options);
  assert.equal(referenceRun.maskFillModel, flux.key);
  assert.equal(referenceRun.expectedSourceSha256, sha256);
  assert.equal(referenceRun.prompt, legacyReference.prompt);
  assert.equal(referenceRun.maskExpand, 24);
  assert.equal(referenceRun.maskImage, mask);
  assert.equal(referenceRun.fillReferenceImage, reference);
  assert.equal(referenceRun.inferenceTier, "4k");
  assert.equal(referenceRun.outputResolution, undefined);
  assert.equal(referenceRun.quality, undefined);
  assert.equal(referenceRun.fillReferencePurpose, undefined);
  assert.equal(legacyReference.quality, "low");
});
