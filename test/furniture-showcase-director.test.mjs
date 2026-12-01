/**
 * [INPUT]: 依赖家具宣传图服务及可检查的飞书资产、视觉推理和图像模型替身
 * [OUTPUT]: 验证默认模型、飞书原文与摘要冻结、摄影风格和器材必填、两行格式兼容、原机位及批内回执
 * [POS]: test 的家具摄影导演合同，所有上游均为离线替身
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { executeFurnitureShowcase, prepareFurnitureShowcaseInput, readFurnitureShowcaseConfig } from "../src/furniture-showcase-service.mjs";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const png = (size, background) => sharp({ create: { width: size, height: size, channels: 3, background } }).png().toBuffer();
const pngUrl = bytes => `data:image/png;base64,${bytes.toString("base64")}`;
const banana = { id: "gemini-nano-banana-2.1" };
const deepSeek = { id: "deepseek-v4-flash-vision-exp" };
const gemini = { id: "gemini-3.1-pro-preview" };
const catalog = [banana, deepSeek, { id: "deepseek-v4-pro" }, gemini];
const sourceImage = { dataUrl: pngUrl(await png(440, "#573900")), name: "扶手椅.png", type: "image/png" };
const guide = pngUrl(await png(240, "#747777"));
const outputImage = pngUrl(await png(2048, "#252a2a"));
const geometry = { horizonY: 0.5, cameraHeightRatio: 0.5, dimensionsMeters: { width: 0.83, height: 0.69, depth: 0.72 }, gridStepMeters: 0.25 };
const input = { sourceImage, sourceKind: "model", view: "front_right_45", scene: "wood_dining_room", directorModelKey: "deepseekFlashVisionExp",
  perspective: { guideDataUrl: guide, ...geometry } };
const originalMotherPrompt = [
  "# 角色与目标",
  "根据商品身份、共同透视和场景摄影方向设计画面。",
  "",
  "# 输出格式",
  "只返回包含一个字符串的 JSON 数组，字符串按「布景：」和「光线：」分为两行。",
  "用户指定光影优先，输出省略画幅、像素、模板名、设备或镜头型号。",
].join("\n");
const asset = { code: "furniture-photo-director", name: "工业产品摄影导演", version: 5, source: "feishu",
  tableUrl: "https://example.test/base?table=directors", prompt: originalMotherPrompt, sha256: sha256(originalMotherPrompt) };
const photographyMotherPrompt = [
  "# 输出格式与规则",
  "只返回包含一个中文字符串的 JSON 数组，字符串按下列格式分为两行。",
  "布景：可见布景｜摄影风格：大师姓名与具体手法｜摄影器材：机身型号 + 镜头型号",
  "光线：可见光影",
  "摄影风格和摄影器材必填，遵守核心原则，省略画幅、像素及场景模板名。",
].join("\n");
const photographyAsset = { ...asset, version: 6, prompt: photographyMotherPrompt, sha256: sha256(photographyMotherPrompt) };
const directorText = (setting, lighting) => `布景：${setting}\n光线：${lighting}`;
const promptHeadings = prompt => prompt.match(/^(?:Subject|Camera|Setting|Light|Style|Equipment|Details):/gm);

test("默认 Gemini 3.1 Pro，缺少权限时回退到已授权视觉模型，并只展示飞书资产身份", async () => {
  const options = [];
  const config = await readFurnitureShowcaseConfig({ getOneApiModels: async () => catalog, getDirectorPrompt: async query => {
    options.push(query);
    return asset;
  } });
  assert.equal(config.directorEnabled, true);
  assert.equal(config.directorAvailable, true);
  assert.equal(config.defaultDirectorModelKey, "gemini3pro");
  assert.equal(config.directorModels.find(model => model.key === config.defaultDirectorModelKey)?.available, true);
  assert.equal(config.directorModels.some(model => model.id === "deepseek-v4-pro"), false);
  assert.deepEqual(config.directorPrompt, Object.fromEntries(Object.entries(asset).filter(([field]) => field !== "prompt")));
  assert.ok(!JSON.stringify(config).includes(originalMotherPrompt));
  assert.deepEqual(options, [{ forceRefresh: false }]);
  const fallback = await readFurnitureShowcaseConfig({ getOneApiModels: async () => [banana, deepSeek], getDirectorPrompt: async () => asset });
  assert.equal(fallback.directorAvailable, true);
  assert.equal(fallback.defaultDirectorModelKey, "deepseekFlashVisionExp");
  assert.equal(fallback.directorModels.find(model => model.key === "gemini3pro")?.available, false);
});

test("按飞书版本冻结包括输出规则在内的母提示词原文，同一取景先分析再出图", async () => {
  const options = [];
  const liveAsset = { ...asset };
  const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: async query => {
    options.push(query);
    return liveAsset;
  } });
  liveAsset.prompt = "由其他任务修改的系统词";
  liveAsset.version += 1;
  liveAsset.sha256 = sha256(liveAsset.prompt);
  const calls = [], progress = [];
  const setting = "原木地板的纵缝沿透视收束，桌椅旁有一面白纱。";
  const lighting = "低位的暖阳穿过白纱，在家具底部留下柔和接触影。";
  const generatedPrompt = directorText(setting, lighting);
  let submittedPrompt;
  const result = await executeFurnitureShowcase(prepared, {
    onProgress: step => progress.push(step.phase),
    client: {
      async generatePrompt(request) {
        calls.push("director");
        assert.equal(request.model, deepSeek.id);
        assert.equal(request.imageUrl, sourceImage.dataUrl);
        assert.equal(request.imageUrls, undefined);
        assert.equal(request.systemPrompt, originalMotherPrompt);
        assert.equal(sha256(request.systemPrompt), asset.sha256);
        assert.equal(request.requireCompleteOutput, true);
        const context = JSON.parse(request.userPrompt);
        assert.equal(context.camera.view, "front_right_45");
        assert.deepEqual(context.camera.perspective, geometry);
        assert.deepEqual(Object.keys(context.scene), ["direction"]);
        assert.match(context.scene.direction, /木|wood|dining/i);
        assert.equal(Object.hasOwn(context, "aspect_ratio"), false);
        return { text: JSON.stringify([generatedPrompt]), requestId: "reasoning-001", usageCost: 1 };
      },
      async generateImage(request) {
        calls.push("image");
        assert.equal(request.model, banana.id);
        assert.deepEqual(request.images, [{ image_url: sourceImage.dataUrl }, { image_url: guide }]);
        submittedPrompt = request.prompt;
        assert.deepEqual(promptHeadings(request.prompt), ["Subject:", "Camera:", "Setting:", "Light:"]);
        assert.ok(request.prompt.indexOf("Image 1 is the sole, authoritative identity AND camera-view reference") < request.prompt.indexOf(setting));
        assert.match(request.prompt, /Image 2 is a construction guide/);
        assert.ok(request.prompt.includes(setting));
        assert.ok(request.prompt.includes(lighting));
        assert.doesNotMatch(request.prompt, /原木餐厅|wood_dining_room|front_right_45|0\.83 ×|Setting type|Selected scene direction|Output framing/);
        assert.ok(!request.prompt.includes(originalMotherPrompt));
        return { images: [{ url: outputImage }], requestId: "image-002" };
      },
    },
  });
  assert.deepEqual(options, [{ forceRefresh: true }]);
  assert.deepEqual(calls, ["director", "image"]);
  assert.deepEqual(progress, ["directing", "executing"]);
  assert.equal(result.request.directorModelKey, input.directorModelKey);
  assert.equal(result.request.directorModelLabel, "DeepSeek V4 Flash Vision Exp");
  assert.equal(result.upstream.requestId, "image-002");
  assert.equal(result.upstream.metadata.director.requestId, "reasoning-001");
  assert.equal(result.upstream.metadata.director.asset.version, asset.version);
  assert.equal(result.upstream.metadata.director.asset.sha256, asset.sha256);
  assert.equal(result.upstream.metadata.director.prompt, generatedPrompt);
  assert.equal(result.upstream.metadata.director.promptSha256, sha256(generatedPrompt));
  assert.equal(result.upstream.metadata.prompt, submittedPrompt);
  assert.equal(result.upstream.metadata.submittedPromptSha256, sha256(submittedPrompt));
  assert.deepEqual(result.request.perspective, geometry);
  assert.deepEqual(result.perspective, { ...geometry, guideDataUrl: guide });
  assert.ok(!JSON.stringify(result).includes(originalMotherPrompt));
});

test("飞书 v6 冻结原文，摄影风格和机身镜头进入送模词并保留在指定光影下", async () => {
  const publishedAsset = { ...photographyAsset };
  const prepared = await prepareFurnitureShowcaseInput({ ...input, lighting: "soft_daylight" }, catalog,
    { getDirectorPrompt: async () => publishedAsset });
  Object.assign(publishedAsset, { version: 7, prompt: "后来修改的母提示词", sha256: sha256("后来修改的母提示词") });
  const setting = "浅灰背景在商品后方连续过渡到地面。";
  const lighting = "左后方琥珀色硬光形成强烈的投影。";
  const style = "欧文·佩恩，以简洁背景和留白突出商品轮廓。";
  const equipment = "Nikon Z8 + NIKKOR Z 85mm f/1.8 S";
  const direction = directorText(`${setting}｜摄影风格：${style}｜摄影器材：${equipment}`, lighting);
  let submittedPrompt;
  const result = await executeFurnitureShowcase(prepared, { client: {
    async generatePrompt(request) {
      assert.equal(request.systemPrompt, photographyMotherPrompt);
      assert.equal(sha256(request.systemPrompt), photographyAsset.sha256);
      return { text: JSON.stringify([direction]) };
    },
    async generateImage(request) {
      submittedPrompt = request.prompt;
      assert.deepEqual(promptHeadings(request.prompt), ["Subject:", "Camera:", "Setting:", "Light:", "Style:", "Equipment:"]);
      assert.ok(request.prompt.includes(setting));
      assert.match(request.prompt, /soft, diffused daylight/);
      assert.ok(!request.prompt.includes(lighting));
      assert.ok(request.prompt.split("\n").includes(`Style: ${style}`));
      assert.ok(request.prompt.split("\n").includes(`Equipment: ${equipment}`));
      assert.doesNotMatch(request.prompt, /摄影风格：|摄影器材：|原木餐厅|wood_dining_room|Output framing|1:1/);
      assert.equal(request.size, "2048x2048");
      return { images: [{ url: outputImage }] };
    },
  } });
  assert.equal(result.request.ratio, "1:1");
  assert.equal(result.upstream.metadata.director.asset.version, 6);
  assert.equal(result.upstream.metadata.director.asset.sha256, photographyAsset.sha256);
  assert.equal(result.upstream.metadata.director.prompt, direction);
  assert.equal(result.upstream.metadata.director.promptSha256, sha256(direction));
  assert.deepEqual(result.upstream.metadata.director.direction, { setting, lighting, style, equipment });
  assert.equal(result.upstream.metadata.prompt, submittedPrompt);
  assert.equal(result.upstream.metadata.submittedPromptSha256, sha256(submittedPrompt));
});

test("飞书 v6 缺少大师、手法、机身或镜头时在付费生图前报错", async () => {
  const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: async () => photographyAsset });
  const setting = "侧窗旁有一张木桌。";
  const style = "摄影风格：欧文·佩恩，保留边缘留白。";
  const equipment = "摄影器材：Nikon Z8 + NIKKOR Z 85mm f/1.8 S";
  let generated = 0;
  const incompleteScenes = [
    setting,
    `${setting}｜${style}`,
    `${setting}｜${equipment}`,
    `${setting}｜摄影风格： ，保留边缘留白。｜${equipment}`,
    `${setting}｜摄影风格：欧文·佩恩， ｜${equipment}`,
    `${setting}｜${style}｜摄影器材：Nikon Z8`,
    `${setting}｜${style}｜摄影器材：  + NIKKOR Z 85mm f/1.8 S`,
    `${setting}｜${style}｜摄影器材：Nikon Z8 +  `,
    `${setting}｜${equipment}｜${style}`,
  ];
  for (const sceneLine of incompleteScenes) {
    const direction = directorText(sceneLine, "窗边漫射光照亮扶手。");
    await assert.rejects(executeFurnitureShowcase(prepared, { client: {
      async generatePrompt() { return { text: JSON.stringify([direction]) }; },
      async generateImage() { generated += 1; },
    } }), { statusCode: 502, message: /未返回完整的布景、摄影风格和摄影器材/ });
  }
  assert.equal(generated, 0);
});

test("三个拍摄场景的区别同时进入视觉导演、生图模型和回执", async () => {
  const cameraPose = { azimuth: 270, elevation: 0, distance: 50 };
  const photo = { sourceImage, sourceKind: "image", cameraPose };
  const { defaultDirectorModelKey } = await readFurnitureShowcaseConfig({ getOneApiModels: async () => catalog,
    getDirectorPrompt: async () => asset });
  const cases = [
    { scene: "minimal_studio", label: "极简影棚", marker: /无缝背景/, setting: "浅灰背景与地面连续过渡，只留出商品轮廓。" },
    { scene: "indoor_life", label: "室内生活", marker: /室内|使用痕迹|陪衬/, setting: "浅木边几放在靠窗处，地面有一块素色地毯。" },
    { scene: "natural_outdoors", label: "自然户外", marker: /树影|植被|水岸|野趣/, setting: "石砾地面与低矮植被围出休息角。", lighting: "soft_daylight" },
  ];
  for (const { scene, label, marker, setting, lighting } of cases) {
    const prepared = await prepareFurnitureShowcaseInput({ ...photo, scene, lighting, directorModelKey: defaultDirectorModelKey }, catalog,
      { getDirectorPrompt: async () => asset });
    const directorLight = "左后方的琥珀色硬光落下清晰阴影。";
    const direction = directorText(setting, directorLight);
    let sceneContext, submittedPrompt;
    const result = await executeFurnitureShowcase(prepared, { client: {
      async generatePrompt(request) {
        assert.equal(request.model, gemini.id);
        const context = JSON.parse(request.userPrompt);
        assert.deepEqual(Object.keys(context.scene), ["direction"]);
        assert.match(context.scene.direction, marker);
        assert.deepEqual(context.camera.relative_to_source, cameraPose);
        assert.equal(Object.hasOwn(context, "aspect_ratio"), false);
        if (lighting) {
          assert.match(context.explicit_lighting, /soft, diffused daylight/);
          assert.match(request.systemPrompt, /用户指定光影优先/);
        } else {
          assert.equal(context.explicit_lighting, null);
        }
        sceneContext = context.scene.direction;
        return { text: JSON.stringify([direction]) };
      },
      async generateImage(request) {
        submittedPrompt = request.prompt;
        assert.deepEqual(promptHeadings(request.prompt), ["Subject:", "Camera:", "Setting:", "Light:"]);
        assert.ok(request.prompt.includes(setting));
        assert.ok(!request.prompt.includes(sceneContext));
        assert.ok(!request.prompt.includes(label));
        assert.doesNotMatch(request.prompt, /Setting type|Selected scene direction|Output framing|1:1/);
        assert.match(request.prompt, /Orbit 90 degrees to the left/);
        assert.deepEqual(request.images, [{ image_url: sourceImage.dataUrl }]);
        if (lighting) {
          assert.match(request.prompt, /soft, diffused daylight/);
          assert.ok(!request.prompt.includes(directorLight));
        } else assert.ok(request.prompt.includes(directorLight));
        return { images: [{ url: outputImage }] };
      },
    } });
    assert.equal(result.request.scene, scene);
    assert.equal(result.request.resolvedScene, scene);
    assert.equal(result.request.directorModelLabel, "Gemini 3.1 Pro");
    assert.equal(result.request.ratio, "1:1");
    assert.equal(result.request.size, "2048x2048");
    assert.equal(result.upstream.metadata.prompt, submittedPrompt);
    assert.equal(result.upstream.metadata.submittedPromptSha256, sha256(submittedPrompt));
  }
});

test("照片导演以原图分析商品、按正俯视目标机位置景，最终生图仍只发原图", async () => {
  const cameraPose = { azimuth: 315, elevation: 90, distance: 0 };
  const prepared = await prepareFurnitureShowcaseInput({ sourceImage, sourceKind: "image", cameraPose,
    scene: input.scene, directorModelKey: input.directorModelKey }, catalog, { getDirectorPrompt: async () => asset });
  const setting = "原木餐区里只留一块素色地毯。";
  const directorPrompt = directorText(setting, "侧窗漫射光照亮靠背与椅脚。");
  const result = await executeFurnitureShowcase(prepared, { client: {
    async generatePrompt(request) {
      assert.equal(request.imageUrl, sourceImage.dataUrl);
      assert.equal(request.systemPrompt, originalMotherPrompt);
      const { camera, image_role: imageRole, view_contract: contract } = JSON.parse(request.userPrompt);
      assert.deepEqual(camera.relative_to_source, cameraPose);
      assert.equal(camera.perspective, null);
      assert.match(imageRole, /机位以原图为零点/);
      assert.match(contract, /按相对于原图的目标机位/);
      assert.match(contract, /景别 0 为特写、100 为远景，优先于构图，50 沿用选定构图/);
      return { text: JSON.stringify([directorPrompt]) };
    },
    async generateImage(request) {
      assert.deepEqual(request.images, [{ image_url: sourceImage.dataUrl }]);
      assert.match(request.prompt, /90-degree top-down view/);
      assert.match(request.prompt, /overhead framing 315 degrees clockwise/);
      assert.match(request.prompt, /closer for a close-up/);
      assert.doesNotMatch(request.prompt, /Preserve exactly the apparent camera angle|without cropping its silhouette/);
      assert.ok(request.prompt.indexOf("90-degree top-down view") < request.prompt.indexOf(setting));
      return { images: [{ url: outputImage }] };
    },
  } });
  assert.deepEqual(result.request.cameraPose, cameraPose);
});

test("多张家具宣传图只运行一次导演，并共用同一机位、透视图及最终提示词", async () => {
  const prepared = await prepareFurnitureShowcaseInput({ ...input, imageCount: 3 }, catalog, { getDirectorPrompt: async () => asset });
  const prompts = [], stages = [];
  let directors = 0;
  const setting = "纱帘窗边有一张低矮木桌。";
  const direction = directorText(setting, "侧窗漫射光。");
  const result = await executeFurnitureShowcase(prepared, { onProgress: progress => stages.push(progress), client: {
    async generatePrompt(request) {
      directors += 1;
      assert.equal(request.imageUrl, sourceImage.dataUrl);
      return { text: JSON.stringify([direction]), requestId: "one-director" };
    },
    async generateImage(request) {
      assert.equal(directors, 1);
      assert.equal(request.n, 1);
      assert.deepEqual(request.images, [{ image_url: sourceImage.dataUrl }, { image_url: guide }]);
      prompts.push(request.prompt);
      return { images: [{ url: outputImage }], requestId: `image-${prompts.length}` };
    },
  } });
  assert.equal(directors, 1);
  assert.equal(prompts.length, 3);
  assert.ok(prompts.every(prompt => prompt === prompts[0] && prompt.includes(setting)));
  assert.equal(stages.filter(progress => progress.phase === "directing").length, 1);
  assert.deepEqual(stages.filter(progress => progress.phase === "executing").map(progress => progress.completed), [0, 1, 2, 3]);
  assert.deepEqual(result.images.map(({ index }) => index), [1, 2, 3]);
  assert.equal(Object.hasOwn(result, "failures"), false);
  assert.equal(result.upstream.metadata.director.requestId, "one-director");
  assert.equal(result.upstream.metadata.prompt, prompts[0]);
  assert.equal(result.upstream.metadata.submittedPromptSha256, sha256(prompts[0]));
  assert.equal(result.upstream.metadata.perspectiveGuideSha256, sha256(Buffer.from(guide.split(",")[1], "base64")));
  assert.deepEqual(result.perspective, { ...geometry, guideDataUrl: guide });
});

test("旧照片、省略机位与显式原视角都保留原机位和选定构图", async () => {
  const oldPhoto = { sourceImage, sourceKind: "image", composition: "environment" };
  const legacy = await prepareFurnitureShowcaseInput(oldPhoto, catalog);
  const explicit = await prepareFurnitureShowcaseInput({ ...oldPhoto, cameraPose: { azimuth: 360, elevation: 0, distance: 50 } }, catalog);
  const side = await prepareFurnitureShowcaseInput({ ...oldPhoto, cameraPose: { azimuth: 270, elevation: 0, distance: 50 } }, catalog);
  assert.equal(legacy.cameraPose, undefined);
  assert.deepEqual(explicit.cameraPose, { azimuth: 0, elevation: 0, distance: 50 });
  assert.equal(explicit.prompt, legacy.prompt);
  assert.match(legacy.prompt, /Preserve exactly the apparent camera angle/);
  assert.match(legacy.prompt, /Include enough environment/);
  assert.match(side.prompt, /Orbit 90 degrees to the left/);
  assert.match(side.prompt, /Show enough of the new setting to convey use and scale/);
});

test("坏格式、截断与多条输出均不会发出付费生图", async () => {
  const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: async () => asset });
  let generated = 0;
  const badOutputs = ["不是数组", '["  "]', '["第一条","第二条"]', '[{"prompt":"错误对象"}]', '```json\n["摄影方案"]\n```',
    JSON.stringify(["布景：靠窗有木桌。"]), JSON.stringify([directorText("  ", "侧光。")]),
    JSON.stringify(["光线：侧光。\n布景：靠窗有木桌。"]), JSON.stringify([`${directorText("靠窗有木桌。", "侧光。")}\n画幅：16:9`])];
  for (const bad of badOutputs) {
    await assert.rejects(executeFurnitureShowcase(prepared,
      { client: { async generatePrompt() { return { text: bad }; }, async generateImage() { generated += 1; } } }), /仅含一条完整提示词/);
  }
  await assert.rejects(executeFurnitureShowcase(prepared, { client: {
    async generatePrompt() { throw Object.assign(new Error(originalMotherPrompt), { code: "incomplete_prompt" }); },
    async generateImage() { generated += 1; },
  } }), /输出被截断/);
  assert.equal(generated, 0);
});

test("飞书资产坏摘要、无模型权限、旧接口直出各自保持边界", async () => {
  const invalid = async () => ({ ...asset, sha256: "bad-sha" });
  await assert.rejects(prepareFurnitureShowcaseInput(input, [banana], { getDirectorPrompt: async () => asset }), /未开放 DeepSeek/);
  await assert.rejects(prepareFurnitureShowcaseInput({ ...input, directorModelKey: "gemini3pro" }, [banana, deepSeek],
    { getDirectorPrompt: async () => asset }), /未开放 Gemini 3\.1 Pro/);
  await assert.rejects(prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: invalid }), /无法读取已启用的飞书摄影母提示词/);
  const config = await readFurnitureShowcaseConfig({ getOneApiModels: async () => catalog, getDirectorPrompt: invalid });
  assert.equal(config.directorAvailable, false);
  assert.equal(config.directorPrompt, null);
  assert.equal(config.available, true);
  const { directorModelKey, ...legacy } = input;
  const prepared = await prepareFurnitureShowcaseInput(legacy, catalog, { getDirectorPrompt: async () => assert.fail("不应读取飞书") });
  assert.equal(prepared.director, null);
  assert.match(prepared.prompt, /^Setting:/m);
  assert.match(prepared.prompt, /木|wood|dining/i);
  assert.doesNotMatch(prepared.prompt, /原木餐厅|wood_dining_room|Setting type|Output framing/);
});
