/**
 * [INPUT]: 依赖 node:test/assert、工作台静态入口与配置状态/生成输入映射器、效果图氛围转换/全景图两套独立 Prompt 解析器与可注入工作流边界
 * [OUTPUT]: 对外提供氛围展示名/旧编码、正常无说明与不可用反馈、环境模块、全景MAIN版本及R5_4工作流/请求/脱敏归档回归
 * [POS]: test 的效果图氛围转换/全景图美化独立资产与工作流专项测试，所有外部 API 与飞书同步均使用内存替身
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import sharp from "sharp";

import { effectEnhancementPromptStatus } from "../public/config-refresh.js";
import { mountEnvironmentEffect } from "../public/environment-effect.js";
import { buildGenerationInput } from "../public/generation-input.js";
import { FixtureElement } from "./choice-element-fixture.mjs";
import {
  composeEffectEnhancementPrompt,
  composePanoramaEnhancementPrompt,
  EFFECT_ENHANCEMENT_PROMPT_CONFIG,
  PANORAMA_ENHANCEMENT_PROMPT_CONFIG,
  parseEffectEnhancementPrompt,
  parsePanoramaEnhancementPrompt,
  publicEffectEnhancementPromptConfig,
  publicPanoramaEnhancementPromptConfig,
} from "../src/effect-render-enhancement-prompt.mjs";
import { executeEffectRenderEnhancementWorkflow } from "../src/effect-render-enhancement-workflow.mjs";

const onePixelPng =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Z7JkAAAAASUVORK5CYII=";

const sourcePromptObject = {
  BASE: {
    "Main Objective": "BASE INTRO",
    "Source Lock": "SOURCE LOCK BODY",
    "Global Lighting Optimization": "BASE BODY",
  },
  DEFAULT: [
    "This is same-condition restoration, never relighting or time conversion.",
    "Night stays night, dusk stays dusk, day stays day.",
    "For night sources, keep the sky and exterior deep dark to near-black at the source luminance; never reinterpret them as daylight, overcast gray, or dusk. Preserve lamp dominance and recover detail only locally, never by brightening the sky, exterior, windows, or whole frame.",
    "Match source sky and exterior luminance, global exposure and black level, indoor–outdoor brightness ratio, lamp dominance, and shadow structure.",
  ].join("\n"),
  CONTRACT: "CONTRACT BODY",
  TIME: {
    DAYTIME: "DAY BODY",
    DUSK: "DUSK BODY",
    NIGHT: "NIGHT BODY",
  },
  WEATHER: {
    CLEAR: "CLEAR BODY",
    OVERCAST: "OVERCAST BODY",
    RAINY: "RAIN BODY",
    FOGGY: "FOG BODY",
  },
};
const sourcePrompt = JSON.stringify(sourcePromptObject, null, 2);
const panoramaSourcePromptObject = {
  MAIN: [
    "[BASE]",
    "This is same-condition restoration from the independently maintained panorama prompt.",
    "[PANORAMA CONTINUITY]",
    "Treat the left and right edges as physically adjacent and produce a seamless horizontal wrap-around.",
  ].join("\n"),
};
const panoramaSourcePrompt = JSON.stringify(panoramaSourcePromptObject, null, 2);

test("全景图美化默认配置指向独立飞书表", () => {
  assert.notEqual(
    PANORAMA_ENHANCEMENT_PROMPT_CONFIG.tableId,
    EFFECT_ENHANCEMENT_PROMPT_CONFIG.tableId,
  );
  assert.equal(PANORAMA_ENHANCEMENT_PROMPT_CONFIG.tableId, "tblNVM20GiWeVEiT");
});

test("工作台在出图参数内提供效果图氛围转换和完整天气时段选项", async () => {
  const [html, app, draft] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
    readFile(new URL("../public/workbench-generation-draft.js", import.meta.url), "utf8"),
  ]);
  assert.match(html, /data-feature-mode="effectEnhancement"[^>]*>[\s\S]*?效果图氛围转换/);
  assert.match(html, /id="parameterSection"[^>]*>(?:(?!<\/section>)[\s\S])*?<section id="effectEnhancementSection" class="hidden" data-parameter-nested><\/section>\s*<\/section>/);
  assert.doesNotMatch(html, /id="effect(?:TimeSelect|WeatherSelect|PromptAvailability|PromptNote)"/);
  assert.match(app, /mountEnvironmentEffect\(document\.getElementById\("effectEnhancementSection"\)[\s\S]*?createAppElements\(document, \{ environmentEffect \}\)/);
  const doc = { createElement: tag => new FixtureElement(tag, doc), createTextNode: text => ({ textContent: text }),
    createElementNS: (_namespace, tag) => new FixtureElement(tag, doc) };
  const effect = mountEnvironmentEffect(doc.createElement("section"));
  assert.equal(effect.root.attributes.get("aria-labelledby"), "effectEnhancementTitle");
  assert.equal(effect.refresh.attributes.get("aria-label"), "刷新效果图氛围转换 Prompt 版本");
  assert.deepEqual(effect.time.children.map(option => option.value), ["preserve", "daytime", "dusk", "night"]);
  assert.deepEqual(effect.weather.children.map(option => option.value), ["preserve", "clear", "overcast", "rainy", "foggy"]);
  assert.ok(effect.root.children.every(child => child.id !== "effectSelectionRule"));
  assert.match(draft, /effectTime:\s*elements\.effectTimeSelect\.value/);
  assert.match(draft, /effectWeather:\s*elements\.effectWeatherSelect\.value/);
});

test("工作台提供独立全景图美化入口且不暴露环境覆盖控件", async () => {
  const [html, app] = await Promise.all([
    readFile(new URL("../public/index.html", import.meta.url), "utf8"),
    readFile(new URL("../public/app.js", import.meta.url), "utf8"),
  ]);
  assert.match(html, /data-feature-mode="panoramaEnhancement"[^>]*>[\s\S]*?全景图美化/);
  assert.match(app, /isPanoramaEnhancement = featureMode === "panoramaEnhancement"/);
  assert.match(app, /effectEnhancementSection\.classList\.toggle\("hidden", !isEffectEnhancement\)/);
  assert.doesNotMatch(html, /panoramaTuningPanel|data-panorama-parameter|全景调试参数/);
  assert.doesNotMatch(html, /euler_panorama/);
  assert.doesNotMatch(app, /bindPanoramaTuning|panoramaTuning/);
  assert.match(app, /state\.ratioMode = elements\.ratioSelect\.value === SOURCE_ASPECT_OPTION \? "auto" : "manual"/);
});

test("效果图氛围转换只回显最高已上架版本并投影新名称，旧表记录不需改写", async () => {
  const fields = ["Prompt 名称", "Prompt 编码", "版本", "上架状态", "Prompt 正文", "变更说明"];
  const config = await publicEffectEnhancementPromptConfig({
    config: { baseToken: "base", cliPath: "lark-cli", tableId: "table" },
    run: async () => ({
      data: {
        data: [
          ["效果图美化完整模块 Prompt", "effect-render-enhancement", 2, ["下架"], sourcePrompt, "测试中"],
          ["效果图美化完整模块 Prompt", "effect-render-enhancement", 1, ["上架"], sourcePrompt, "当前发布"],
        ],
        fields,
        has_more: false,
      },
      ok: true,
    }),
  });
  assert.deepEqual(config, {
    available: true,
    code: "effect-render-enhancement",
    name: "效果图氛围转换 Prompt",
    published: true,
    version: 1,
  });
  assert.equal(JSON.stringify(config).includes("BASE BODY"), false);
  assert.deepEqual(effectEnhancementPromptStatus(config), {
    availability: "Prompt v1 · 已上架",
    note: "",
    ready: true,
  });
});

test("效果图氛围转换 Prompt 不可用时给出明确恢复信息", async () => {
  const config = await publicEffectEnhancementPromptConfig({
    config: { baseToken: "base", cliPath: "lark-cli", tableId: "table" },
    run: async () => ({ data: { data: [], fields: [], has_more: false }, ok: true }),
  });
  const status = effectEnhancementPromptStatus(config);
  assert.equal(config.available, false);
  assert.equal(status.availability, "Prompt 未配置");
  assert.match(status.note, /未读取到可用的上架 Prompt/);
  assert.equal(status.ready, false);
});

test("全景可用性目录只读取独立表并返回脱敏的最高上架版本", async () => {
  const fields = ["Prompt 名称", "Prompt 编码", "版本", "上架状态", "Prompt 正文", "变更说明"];
  const config = await publicPanoramaEnhancementPromptConfig({
    run: async (_config, args) => {
      assert.equal(args[args.indexOf("--table-id") + 1], PANORAMA_ENHANCEMENT_PROMPT_CONFIG.tableId);
      return { ok: true, data: { fields, data: [
        ["独立全景 Prompt", "panorama-render-enhancement", 4, ["下架"], panoramaSourcePrompt, "草稿"],
        ["独立全景 Prompt", "panorama-render-enhancement", 3, ["上架"], panoramaSourcePrompt, "已发布"],
        ["其他功能", "effect-render-enhancement", 9, ["上架"], sourcePrompt, "其他功能"],
      ], has_more: false } };
    },
  });
  assert.deepEqual(config, { available: true, code: "panorama-render-enhancement",
    name: "独立全景 Prompt", published: true, version: 3 });
  assert.doesNotMatch(JSON.stringify(config), /same-condition|MAIN|Prompt 正文/);
  let reads = 0;
  const unavailable = await publicPanoramaEnhancementPromptConfig({ run: async () => {
    reads += 1;
    return { ok: true, data: { fields, data: [
      ["氛围转换", "effect-render-enhancement", 9, ["上架"], sourcePrompt, "不许回退"],
    ], has_more: false } };
  } });
  assert.equal(reads, 1);
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.version, null);
  assert.equal(unavailable.code, "panorama-render-enhancement");
  assert.match(unavailable.reason, /全景图美化.*没有 panorama-render-enhancement/);
});

test("效果图氛围转换输入只提交受控选项与单图，不提交页面 Prompt", () => {
  const image = { dataUrl: onePixelPng, name: "render.png", size: 68, type: "image/png" };
  const input = buildGenerationInput({
    effectTime: "night",
    effectWeather: "rainy",
    emptyRoomFields: {},
    featureMode: "effectEnhancement",
    model: { key: "gptImage2", qualityOptions: [] },
    prompt: { free: "页面自由 Prompt", refined: "精模要求" },
    promptAgentModelKey: "gemini3pro",
    promptAgentVersion: 2,
    promptVersion: 3,
    quality: "",
    ratio: "4:3",
    ratioMode: "auto",
    referenceImages: [image],
    renderMode: { mode: "smart-default" },
    resolution: "1K",
    styleReferenceImages: [],
  });

  assert.equal(input.prompt, "");
  assert.equal(input.effectTime, "night");
  assert.equal(input.effectWeather, "rainy");
  assert.deepEqual(input.referenceImages, [image]);
  assert.equal("styleReferenceImages" in input, false);
});

test("全景图美化只提交单图与固定功能模式，不提交页面或环境 Prompt", () => {
  const image = { dataUrl: onePixelPng, name: "panorama.png", size: 68, type: "image/png" };
  const input = buildGenerationInput({
    effectTime: "night",
    effectWeather: "rainy",
    emptyRoomFields: {},
    featureMode: "panoramaEnhancement",
    model: { key: "gptImage2", qualityOptions: [] },
    prompt: { free: "页面自由 Prompt", refined: "精模要求" },
    promptAgentModelKey: "gemini3pro",
    promptAgentVersion: 2,
    promptVersion: 3,
    quality: "",
    ratio: "2:1",
    ratioMode: "auto",
    referenceImages: [image],
    renderMode: { mode: "smart-default" },
    resolution: "2K",
    styleReferenceImages: [],
  });

  assert.equal(input.featureMode, "panoramaEnhancement");
  assert.equal(input.prompt, "");
  assert.equal("effectTime" in input, false);
  assert.equal("effectWeather" in input, false);
  assert.equal("panoramaTuning" in input, false);
  assert.deepEqual(input.referenceImages, [image]);
});

test("JSON 模块中默认光照与环境契约互斥，时段始终在天气之前", () => {
  const modules = parseEffectEnhancementPrompt(sourcePrompt);
  assert.equal(Object.keys(modules).length, 10);

  const baseOnly = composeEffectEnhancementPrompt(sourcePrompt);
  assert.match(baseOnly, /BASE BODY[\s\S]*same-condition restoration/);
  assert.match(baseOnly, /Night stays night, dusk stays dusk, day stays day/);
  assert.match(baseOnly, /deep dark to near-black at the source luminance/);
  assert.match(baseOnly, /global exposure and black level/);
  assert.doesNotMatch(baseOnly, /\[CONTRACT\]|CONTRACT BODY|\[TIME:|\[WEATHER:|indoor rain/);

  const weatherOnly = composeEffectEnhancementPrompt(sourcePrompt, {
    weather: "rainy",
  });
  assert.ok(weatherOnly.indexOf("BASE BODY") < weatherOnly.indexOf("CONTRACT BODY"));
  assert.ok(weatherOnly.indexOf("CONTRACT BODY") < weatherOnly.indexOf("RAIN BODY"));
  assert.doesNotMatch(weatherOnly, /same-condition restoration|Night stays night|deep dark to near-black|\[TIME:/);

  const timeOnly = composeEffectEnhancementPrompt(sourcePrompt, {
    time: "night",
  });
  assert.match(timeOnly, /CONTRACT BODY[\s\S]*NIGHT BODY$/);
  assert.doesNotMatch(timeOnly, /same-condition restoration|Night stays night|deep dark to near-black|\[WEATHER:/);

  const combined = composeEffectEnhancementPrompt(sourcePrompt, {
    time: "night",
    weather: "foggy",
  });
  assert.ok(combined.indexOf("BASE BODY") < combined.indexOf("NIGHT BODY"));
  assert.ok(combined.indexOf("CONTRACT BODY") < combined.indexOf("NIGHT BODY"));
  assert.ok(combined.indexOf("NIGHT BODY") < combined.indexOf("FOG BODY"));
  assert.doesNotMatch(combined, /same-condition restoration|Night stays night|deep dark to near-black|DAY BODY|DUSK BODY|RAIN BODY|indoor rain/);
  assert.throws(
    () => composeEffectEnhancementPrompt(sourcePrompt, { weather: "storm" }),
    /天气选项不合法/,
  );
});

test("Prompt 只接受固定 JSON Schema 并保留基础模块旧标题", () => {
  assert.match(composeEffectEnhancementPrompt(sourcePrompt), /^\[BASE\]/);
  assert.match(
    composeEffectEnhancementPrompt(sourcePrompt),
    /\[Main Objective\][\s\S]*\[Source Lock\][\s\S]*\[Global Lighting Optimization\]/,
  );
  assert.throws(
    () => parseEffectEnhancementPrompt("[BASE]\nnot json"),
    /JSON 结构错误/,
  );
  assert.throws(
    () => parseEffectEnhancementPrompt(JSON.stringify({
      ...sourcePromptObject,
      EXTRA: "unexpected",
    })),
    /JSON 结构错误/,
  );
});

test("全景图美化只读取 MAIN 且不限制 JSON 字段与顺序", () => {
  const modules = parsePanoramaEnhancementPrompt(panoramaSourcePrompt);
  const panoramaPrompt = composePanoramaEnhancementPrompt(panoramaSourcePrompt);
  assert.equal(panoramaPrompt, panoramaSourcePromptObject.MAIN);
  assert.match(panoramaPrompt, /same-condition restoration/);
  assert.match(panoramaPrompt, /left and right edges as physically adjacent/);
  assert.match(panoramaPrompt, /seamless horizontal wrap-around/);
  assert.deepEqual(Object.keys(modules), ["main"]);
  assert.throws(
    () => composePanoramaEnhancementPrompt(sourcePrompt),
    /全景图美化 Prompt JSON 结构错误/,
  );
  assert.equal(
    parsePanoramaEnhancementPrompt(JSON.stringify({
      EXTRA: "由飞书自由维护",
      MAIN: panoramaSourcePromptObject.MAIN,
    })).main,
    panoramaSourcePromptObject.MAIN,
  );
  assert.equal(
    parsePanoramaEnhancementPrompt(`{
      "MAIN": ${JSON.stringify(panoramaSourcePromptObject.MAIN)},
    }`).main,
    panoramaSourcePromptObject.MAIN,
  );
  assert.equal(
    parsePanoramaEnhancementPrompt("直接维护的全景主 Prompt").main,
    "直接维护的全景主 Prompt",
  );
});

test("JSON 模块缺失、错型或乱序时拒绝生成", () => {
  assert.throws(
    () => parseEffectEnhancementPrompt(JSON.stringify({
      ...sourcePromptObject,
      TIME: { DAYTIME: "DAY BODY", NIGHT: "NIGHT BODY" },
    })),
    /JSON 结构错误/,
  );
  assert.throws(
    () => parseEffectEnhancementPrompt(JSON.stringify({
      ...sourcePromptObject,
      WEATHER: { ...sourcePromptObject.WEATHER, RAINY: [] },
    })),
    /JSON 结构错误/,
  );
  assert.throws(
    () => parseEffectEnhancementPrompt(JSON.stringify({
      DEFAULT: sourcePromptObject.DEFAULT,
      BASE: sourcePromptObject.BASE,
      CONTRACT: sourcePromptObject.CONTRACT,
      TIME: sourcePromptObject.TIME,
      WEATHER: sourcePromptObject.WEATHER,
    })),
    /JSON 结构错误/,
  );
});

test("氛围转换工作流使用单图、最新上架 Prompt 与天气时段元数据", async () => {
  let generatedRequest;
  let syncedInput;
  const result = await executeEffectRenderEnhancementWorkflow({
    batchCount: 2,
    batchId: "batch_effect_1",
    batchIndex: 1,
    effectTime: "dusk",
    effectWeather: "overcast",
    modelKey: "gptImage2",
    outputFormat: "png",
    ratio: "4:3",
    ratioMode: "auto",
    referenceImages: [{
      dataUrl: onePixelPng,
      name: "render.png",
      size: Buffer.from(onePixelPng.split(",")[1], "base64").length,
      type: "image/png",
    }],
    resolution: "1K",
  }, {
    imageClient: {
      async generateImage(request) {
        generatedRequest = request;
        return {
          created: 1,
          images: [{ url: "data:image/png;base64,aQ==" }],
          outputFormat: "png",
          transport: "responses",
        };
      },
    },
    loadEffectPrompt: async () => ({
      code: "effect-render-enhancement",
      name: "效果图氛围转换 Prompt",
      prompt: sourcePrompt,
      published: true,
      version: 1,
    }),
    scheduleSync(value) {
      syncedInput = value;
      return { generationId: "generation-effect-1", status: "pending" };
    },
  });

  assert.match(generatedRequest.prompt, /BASE BODY[\s\S]*DUSK BODY[\s\S]*OVERCAST BODY$/);
  assert.doesNotMatch(generatedRequest.prompt, /DAY BODY|NIGHT BODY|RAIN BODY|indoor rain/);
  assert.equal(generatedRequest.images.length, 1);
  assert.equal(syncedInput.sourcePrompt, "");
  assert.equal(syncedInput.workflow.effectTime, "dusk");
  assert.equal(syncedInput.workflow.effectWeather, "overcast");
  assert.equal(syncedInput.workflow.feature, "effect-render-enhancement");
  assert.equal(syncedInput.workflow.promptVersion, 1);
  assert.deepEqual(result.prompt, {
    code: "effect-render-enhancement",
    name: "效果图氛围转换 Prompt",
    published: true,
    version: 1,
  });
  assert.equal(result.finalPrompt, syncedInput.finalPrompt);
  assert.equal(JSON.stringify({ ...result, finalPrompt: undefined }).includes("BASE BODY"), false);
});

test("美化工作流拒绝缺图和多图", async () => {
  const dependencies = { imageClient: { generateImage() {} } };
  await assert.rejects(
    executeEffectRenderEnhancementWorkflow({ referenceImages: [] }, dependencies),
    /需要且只允许 1 张/,
  );
  const image = { dataUrl: onePixelPng, name: "a.png", size: 68, type: "image/png" };
  await assert.rejects(
    executeEffectRenderEnhancementWorkflow(
      { referenceImages: [image, image] },
      dependencies,
    ),
    /需要且只允许 1 张/,
  );
});

test("Flux 全景图美化路由R5_4专用工作流请求", async () => {
  const generatedRequests = [];
  const generationOptions = [];
  let syncedInput;
  const panoramaBytes = await sharp({ create: { width: 64, height: 32, channels: 3, background: "#999999" } }).png().toBuffer();
  await executeEffectRenderEnhancementWorkflow({
    featureMode: "panoramaEnhancement",
    panoramaPromptVersion: 7,
    modelKey: "aiTextureEnhancement",
    outputFormat: "png",
    ratio: "2:1",
    ratioMode: "auto",
    referenceImages: [{
      dataUrl: `data:image/png;base64,${panoramaBytes.toString("base64")}`,
      name: "panorama.png",
      size: panoramaBytes.length,
      type: "image/png",
    }],
    resolution: "2K",
  }, {
    imageClient: {
      async generateImage(request, options) {
        generatedRequests.push(request);
        generationOptions.push(options);
        return {
          created: 1,
          images: [{ url: onePixelPng }],
          metadata: { engine: "comfyui" },
          outputFormat: "png",
          transport: "responses",
        };
      },
    },
    loadEffectPrompt: async () => {
      throw new Error("全景链路不应读取效果图 Prompt");
    },
    loadPanoramaPrompt: async (options) => {
      assert.deepEqual(options, { version: 7 });
      return { code: "panorama-render-enhancement", name: "全景图美化完整 Prompt",
        prompt: panoramaSourcePrompt, published: true, version: 7 };
    },
    scheduleSync(value) {
      syncedInput = value;
      return { generationId: "generation-panorama-1", status: "pending" };
    },
  });

  assert.equal(generatedRequests.length, 1);
  assert.deepEqual(generationOptions, [undefined]);
  assert.match(generatedRequests[0].prompt, /same-condition restoration/);
  assert.match(generatedRequests[0].prompt, /seamless horizontal wrap-around/);
  assert.equal(generatedRequests[0].workflow_kind, "panorama-r5-4");
  assert.equal(generatedRequests[0].width, 64);
  assert.equal(generatedRequests[0].height, 32);
  assert.equal("panorama_circular_sampling" in generatedRequests[0], false);
  assert.equal("panorama_enhancement_denoise" in generatedRequests[0], false);
  assert.equal("panorama_wrap_padding" in generatedRequests[0], false);
  assert.equal("panorama_wrap_ratio" in generatedRequests[0], false);
  assert.equal("panorama_seam_prompt" in generatedRequests[0], false);
  assert.equal(syncedInput.workflow.effectTime, "preserve");
  assert.equal(syncedInput.workflow.effectWeather, "preserve");
  assert.equal(syncedInput.workflow.feature, "panorama-render-enhancement");
  assert.equal(syncedInput.workflow.promptCode, "panorama-render-enhancement");
  assert.equal(syncedInput.workflow.promptVersion, 7);
  assert.equal("panoramaCircularSampling" in syncedInput.workflow, false);
});
