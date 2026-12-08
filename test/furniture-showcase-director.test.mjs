/**
 * [INPUT]: 依赖家具宣传图服务及可检查的飞书资产、视觉推理和图像模型替身
 * [OUTPUT]: 验证飞书原文、补充要求前置及导演正文保真、旧结构化方案、照片与 GLB 透视、批内回执与失败边界
 * [POS]: test 的家具摄影导演合同，所有上游均为离线替身
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import sharp from "sharp";
import { executeFurnitureShowcase, prepareFurnitureShowcaseInput, readFurnitureShowcaseConfig } from "../src/furniture-showcase-service.mjs";
import { FURNITURE_SHOWCASE_DIRECT_PROMPT_CODE, getFurnitureShowcaseDirectorPrompt } from "../src/furniture-showcase-prompt.mjs";

const sha256 = value => createHash("sha256").update(value).digest("hex");
const png = (size, background) => sharp({ create: { width: size, height: size, channels: 3, background } }).png().toBuffer();
const pngUrl = bytes => `data:image/png;base64,${bytes.toString("base64")}`;
const banana = { id: "gemini-nano-banana-2.1" };
const deepSeek = { id: "deepseek-v4-flash-vision-exp" };
const gemini = { id: "gemini-3.1-pro-preview" };
const catalog = [banana, deepSeek, { id: "deepseek-v4-pro" }, gemini];
const sourceImage = { dataUrl: pngUrl(await png(440, "#573900")), name: "扶手椅.png", type: "image/png" };
const outputImage = pngUrl(await png(2048, "#252a2a"));
const geometry = { horizonY: 0.5, cameraHeightRatio: 0.5, dimensionsMeters: { width: 0.83, height: 0.69, depth: 0.72 } };
const input = { sourceImage, sourceKind: "model", view: "front_right_45", scene: "wood_dining_room", directorModelKey: "deepseekFlashVisionExp",
  perspective: geometry };
const openingLine = "沿用参考图的家具朝向与透视。";
const originalMotherPrompt = [
  "# 生图首句",
  "",
  openingLine,
  "",
  "# 角色与目标",
  "根据商品身份、共同透视和场景摄影方向设计画面。",
  "",
  "# 输出格式",
  "只返回包含一个字符串的 JSON 数组，字符串按「Setting: 」和「Lighting: 」分为两行。",
  "用户指定光影优先，输出省略画幅、像素、模板名、设备或镜头型号。",
].join("\n");
const asset = { code: "furniture-photo-director", name: "工业产品摄影导演", version: 5, source: "feishu",
  tableUrl: "https://example.test/base?table=directors", prompt: originalMotherPrompt, sha256: sha256(originalMotherPrompt) };
const photographyMotherPrompt = [
  "# 输出格式与规则",
  "只返回包含一个英文字符串的 JSON 数组，字符串按下列格式分为两行。",
  "Setting: 可见布景 | Photography style: 大师姓名与具体手法 | Equipment: 机身型号 + 镜头型号",
  "Lighting: 可见光影",
  "摄影风格和摄影器材必填，遵守核心原则，省略画幅、像素及场景模板名。",
].join("\n");
const photographyAsset = { ...asset, version: 6, prompt: photographyMotherPrompt, sha256: sha256(photographyMotherPrompt) };
const photographyV7Asset = { ...photographyAsset, version: 7 };
const directorText = (setting, lighting) => `Setting: ${setting}\nLighting: ${lighting}`;
const promptHeadings = prompt => prompt.match(/^[^：:\n]+[：:]/gm);

test("工作台只使用上架的直出母词，遇到下架时不会切回旧组装规则", async () => {
  const fields = ["Prompt 名称", "Prompt 编码", "版本", "上架状态", "Prompt 正文", "变更说明"];
  const previous = ["产品摄影", "furniture-showcase-director", 4, ["上架"], originalMotherPrompt, ""];
  const current = ["产品摄影", FURNITURE_SHOWCASE_DIRECT_PROMPT_CODE, 5, ["下架"], originalMotherPrompt, ""];
  const run = async () => ({ ok: true, data: { fields, data: [previous, current] } });
  await assert.rejects(getFurnitureShowcaseDirectorPrompt({ run }), { statusCode: 409, message: /缺少已上架的产品摄影直出母词/u });

  current[3] = ["上架"];
  const selected = await getFurnitureShowcaseDirectorPrompt({ run });
  assert.equal(selected.code, FURNITURE_SHOWCASE_DIRECT_PROMPT_CODE);
  assert.equal(selected.version, 5);
});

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
  const setting = "Wood floor seams converge in perspective beside a sheer white curtain.";
  const lighting = "Low warm sunlight filters through the curtain and casts soft contact shadows.";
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
        assert.match(context.camera.perspective_coordinate_system, /负值表示地平线在画框上方/);
        assert.equal(context.framing.projection, "confirmed_glb");
        assert.equal(context.framing.orientation, "square");
        assert.deepEqual(Object.keys(context.scene), ["direction"]);
        assert.match(context.scene.direction, /木|wood|dining/i);
        assert.equal(Object.hasOwn(context, "aspect_ratio"), false);
        return { text: JSON.stringify([generatedPrompt]), requestId: "reasoning-001", usageCost: 1 };
      },
      async generateImage(request) {
        calls.push("image");
        assert.equal(request.model, banana.id);
        assert.deepEqual(request.images, [{ image_url: sourceImage.dataUrl }]);
        submittedPrompt = request.prompt;
        assert.deepEqual(promptHeadings(request.prompt), ["商品：", "布景：", "光影："]);
        assert.equal(request.prompt.split("\n")[0], openingLine);
        assert.match(request.prompt, /^布景：.*地平线约在参考画面顶部向下 50%/m);
        assert.doesNotMatch(request.prompt, /图 2|网格/);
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
  assert.deepEqual(result.perspective, geometry);
  assert.ok(!JSON.stringify(result).includes(originalMotherPrompt));
});

test("飞书 v6 冻结原文，摄影风格和机身镜头进入送模词并保留在指定光影下", async () => {
  const publishedAsset = { ...photographyAsset };
  const prepared = await prepareFurnitureShowcaseInput({ ...input, lighting: "soft_daylight" }, catalog,
    { getDirectorPrompt: async () => publishedAsset });
  Object.assign(publishedAsset, { version: 7, prompt: "后来修改的母提示词", sha256: sha256("后来修改的母提示词") });
  const setting = "A light gray backdrop blends into the floor.";
  const lighting = "Hard amber light from the back left casts a strong shadow.";
  const style = "Irving Penn, use a simple backdrop and negative space to define the silhouette.";
  const equipment = "Nikon Z8 + NIKKOR Z 85mm f/1.8 S";
  const direction = directorText(`${setting} | Photography style: ${style} | Equipment: ${equipment}`, lighting);
  let submittedPrompt;
  const result = await executeFurnitureShowcase(prepared, { client: {
    async generatePrompt(request) {
      assert.equal(request.systemPrompt, photographyMotherPrompt);
      assert.equal(sha256(request.systemPrompt), photographyAsset.sha256);
      return { text: JSON.stringify([direction]) };
    },
    async generateImage(request) {
      submittedPrompt = request.prompt;
      assert.deepEqual(promptHeadings(request.prompt), ["商品：", "布景：", "光影：", "摄影风格：", "摄影器材："]);
      assert.ok(request.prompt.includes(setting));
      assert.match(request.prompt, /柔和漫射日光/);
      assert.ok(!request.prompt.includes(lighting));
      assert.ok(request.prompt.split("\n").includes(`摄影风格：${style}`));
      assert.ok(request.prompt.split("\n").includes(`摄影器材：${equipment}`));
      assert.doesNotMatch(request.prompt, /原木餐厅|wood_dining_room|Output framing|1:1/);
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

test("旧摄影方案缺少大师、手法、机身或镜头时保留已返回的正文", async () => {
  const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: async () => photographyAsset });
  const setting = "A wooden table sits beside a side window.";
  const style = "Photography style: Irving Penn, leave negative space along the edges.";
  const equipment = "Equipment: Nikon Z8 + NIKKOR Z 85mm f/1.8 S";
  let generated = 0;
  const incompleteScenes = [
    setting,
    `${setting} | ${style}`,
    `${setting} | ${equipment}`,
    `${setting} | Photography style: , leave negative space along the edges. | ${equipment}`,
    `${setting} | Photography style: Irving Penn,  | ${equipment}`,
    `${setting} | ${style} | Equipment: Nikon Z8`,
    `${setting} | ${style} | Equipment:   + NIKKOR Z 85mm f/1.8 S`,
    `${setting} | ${style} | Equipment: Nikon Z8 +  `,
    `${setting} | ${equipment} | ${style}`,
  ];
  for (const sceneLine of incompleteScenes) {
    const direction = directorText(sceneLine.trim(), "Diffused window light illuminates the armrest.");
    const result = await executeFurnitureShowcase(prepared, { client: {
      async generatePrompt() { return { text: JSON.stringify([direction]) }; },
      async generateImage(request) {
        generated += 1;
        assert.ok(request.prompt.includes(sceneLine.trim()));
        return { images: [{ url: outputImage }] };
      },
    } });
    assert.equal(result.upstream.metadata.director.prompt, direction);
  }
  assert.equal(generated, incompleteScenes.length);
});

test("飞书 v7 保留母词并补充构图要求，画幅通过构图方向与请求尺寸分别传递", async () => {
  const setting = "A pale wall provides negative space behind the chair on a continuous floor.";
  const style = "Irving Penn, use a simple backdrop to define the silhouette.";
  const equipment = "Nikon Z8 + NIKKOR Z 85mm f/1.8 S";
  const requirements = '保留原图的 "Walnut 01" 铭牌';
  const englishRequirements = 'Keep the original "Walnut 01" nameplate';
  const direction = `${directorText(`${setting} | Photography style: ${style} | Equipment: ${equipment}`, "Window light comes from the left and casts close contact shadows beneath the chair legs.")}\nAdditional requirements: ${englishRequirements}`;
  const framings = [];
  const cases = [
    { ratio: "16:9", size: "2752x1536", orientation: "landscape" },
    { ratio: "9:16", size: "1536x2752", orientation: "portrait" },
  ];
  for (const { ratio, size, orientation } of cases) {
    const prepared = await prepareFurnitureShowcaseInput({ sourceImage, sourceKind: "image", ratio, requirements,
      scene: "indoor_life", directorModelKey: input.directorModelKey }, catalog, { getDirectorPrompt: async () => photographyV7Asset });
    let effectiveSystemPrompt;
    const result = await executeFurnitureShowcase(prepared, { client: {
      async generatePrompt(request) {
        effectiveSystemPrompt = request.systemPrompt;
        assert.ok(effectiveSystemPrompt.startsWith(`${photographyMotherPrompt}\n`));
        const compositionBrief = effectiveSystemPrompt.slice(photographyMotherPrompt.length);
        assert.match(compositionBrief, /主体布局.*承托面.*高反差物体.*关键轮廓/);
        assert.doesNotMatch(compositionBrief, /前景.*中景.*远景/s);
        assert.match(compositionBrief, /用自然语言描述摄影方案/);
        const context = JSON.parse(request.userPrompt);
        assert.equal(Object.hasOwn(context, "camera"), false);
        assert.equal(context.framing.orientation, orientation);
        assert.equal(context.framing.projection, "reference_photo");
        assert.match(context.output_format, /自然的简体中文.*结构自定/);
        assert.ok(context.framing.direction.trim());
        framings.push(context.framing.direction);
        return { text: JSON.stringify([direction]) };
      },
      async generateImage(request) {
        assert.equal(request.size, size);
        assert.ok(!request.prompt.includes(ratio));
        assert.deepEqual(promptHeadings(request.prompt), ["商品：", "布景：", "光影：", "摄影风格：", "摄影器材：", "补充要求："]);
        assert.ok(request.prompt.split("\n").includes(`摄影风格：${style}`));
        assert.ok(request.prompt.split("\n").includes(`摄影器材：${equipment}`));
        assert.ok(request.prompt.includes(JSON.stringify(englishRequirements)));
        assert.deepEqual(request.images, [{ image_url: sourceImage.dataUrl }]);
        const [width, height] = size.split("x").map(Number);
        const bytes = await sharp({ create: { width, height, channels: 3, background: "#252a2a" } }).png().toBuffer();
        return { images: [{ url: pngUrl(bytes) }] };
      },
    } });
    assert.equal(result.upstream.metadata.director.asset.sha256, sha256(photographyMotherPrompt));
    assert.equal(result.upstream.metadata.director.systemPromptSha256, sha256(effectiveSystemPrompt));
    assert.equal(result.request.requirements, requirements);
  }
  assert.notEqual(framings[0], framings[1]);
});

test("三个拍摄场景的区别同时进入视觉导演、生图模型和回执", async () => {
  const photo = { sourceImage, sourceKind: "image" };
  const { defaultDirectorModelKey } = await readFurnitureShowcaseConfig({ getOneApiModels: async () => catalog,
    getDirectorPrompt: async () => asset });
  const cases = [
    { scene: "minimal_studio", label: "极简影棚", marker: /无缝白幕.*视觉中心对齐画面中心/, setting: "无缝白幕过渡到地面，家具居中，四周留白。" },
    { scene: "indoor_life", label: "室内生活", marker: /可入住的精装住宅.*一个主要生活区.*低茶几与小沙发.*相邻空间在画面边缘略有延伸.*日常物件集中摆在一处/, setting: "床旁有蓝白地毯和赭色灯，边桌上方挂着版画。" },
    { scene: "landscape_outdoor", label: "景观户外", marker: /成组植物.*薄云或开阔阴影/, setting: "地面的苔藓延伸至右后方一组风化灰石。" },
    { scene: "landscape_outdoor", label: "景观户外", marker: /家具周围一两步.*短草、苔藓或低矮地被.*远景占小面积.*植物根部、石块底部/, setting: "椅子立在短草地上，右后方岩石下有苔藓。", lighting: "soft_daylight" },
  ];
  for (const { scene, label, marker, setting, lighting } of cases) {
    const prepared = await prepareFurnitureShowcaseInput({ ...photo, scene, lighting, directorModelKey: defaultDirectorModelKey }, catalog,
      { getDirectorPrompt: async () => asset });
    const directorLight = scene === "landscape_outdoor" ? "左前方的漫射光提亮石面。" : "左后方的琥珀色光投下清楚的阴影。";
    const direction = directorText(setting, directorLight);
    let sceneContext, submittedPrompt;
    const result = await executeFurnitureShowcase(prepared, { client: {
      async generatePrompt(request) {
        assert.equal(request.model, gemini.id);
        const context = JSON.parse(request.userPrompt);
        assert.deepEqual(Object.keys(context.scene), ["direction"]);
        assert.match(context.scene.direction, marker);
        assert.equal(Object.hasOwn(context, "camera"), false);
        assert.equal(Object.hasOwn(context, "view_contract"), false);
        assert.equal(Object.hasOwn(context, "aspect_ratio"), false);
        if (lighting) {
          assert.match(context.explicit_lighting, /柔和漫射日光/);
          assert.match(request.systemPrompt, /用户指定光影优先/);
        } else {
          assert.equal(context.explicit_lighting, null);
        }
        sceneContext = context.scene.direction;
        return { text: JSON.stringify([direction]) };
      },
      async generateImage(request) {
        submittedPrompt = request.prompt;
        assert.deepEqual(promptHeadings(request.prompt), ["商品：", "布景：", "光影："]);
        assert.ok(request.prompt.includes(setting));
        assert.ok(!request.prompt.includes(sceneContext));
        assert.ok(!request.prompt.includes(label));
        assert.doesNotMatch(request.prompt, /Setting type|Selected scene direction|Output framing|1:1/);
        assert.doesNotMatch(request.prompt, /^Camera:/m);
        assert.doesNotMatch(request.prompt, /\p{Script=Latin}/u);
        assert.deepEqual(request.images, [{ image_url: sourceImage.dataUrl }]);
        assert.equal(/^布景：.*家具周围一两步.*远景占小面积.*避免铺装、建筑、平台和秀场设施/m.test(request.prompt), scene === "landscape_outdoor");
        assert.equal(/^布景：.*布置成组植物和天然石块/m.test(request.prompt), scene === "landscape_outdoor");
        assert.equal(/^光影：.*薄云或开阔阴影.*柔和的贴地接触影/m.test(request.prompt), scene === "landscape_outdoor" && !lighting);
        assert.equal(/^布景：在可入住的精装住宅中，围绕主商品组织一个主要生活区。.*低茶几与小沙发组成会客区.*主商品轮廓清楚、背景简洁/m.test(request.prompt), scene === "indoor_life");
        assert.doesNotMatch(request.prompt, /^布景：.*(?:墙面用乳胶漆|装修收口)/m);
        assert.doesNotMatch(request.prompt, /^布景：.*透视/m);
        assert.doesNotMatch(request.prompt, /Give a quiet wall.*visual priority|Do not add text, graphics/);
        if (lighting) {
          assert.match(request.prompt, /柔和漫射日光/);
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

test("旧照片机位字段不进入导演和生图请求，两阶段共用商品原图", async () => {
  const cameraPose = { azimuth: 315, elevation: 90, distance: 0 };
  const prepared = await prepareFurnitureShowcaseInput({ sourceImage, sourceKind: "image", cameraPose,
    scene: input.scene, directorModelKey: input.directorModelKey }, catalog, { getDirectorPrompt: async () => asset });
  const setting = "Leave one plain rug in the wood dining area.";
  const directorPrompt = directorText(setting, "Diffused window light illuminates the backrest and legs.");
  const result = await executeFurnitureShowcase(prepared, { client: {
    async generatePrompt(request) {
      assert.equal(request.imageUrl, sourceImage.dataUrl);
      assert.equal(request.systemPrompt, originalMotherPrompt);
      const context = JSON.parse(request.userPrompt);
      assert.equal(Object.hasOwn(context, "camera"), false);
      assert.equal(Object.hasOwn(context, "view_contract"), false);
      assert.match(context.image_role, /观察视角.*环境与家具沿用同一透视/);
      return { text: JSON.stringify([directorPrompt]) };
    },
    async generateImage(request) {
      assert.deepEqual(request.images, [{ image_url: sourceImage.dataUrl }]);
      assert.doesNotMatch(request.prompt, /^Camera:/m);
      assert.doesNotMatch(request.prompt, /^构图：/m);
      assert.doesNotMatch(request.prompt, /保持参考图中的位置和尺度|垂直俯拍|90[°度]/);
      return { images: [{ url: outputImage }] };
    },
  } });
  assert.equal(result.request.view, "source");
  assert.equal(Object.hasOwn(result.request, "cameraPose"), false);
});

test("围栏包裹的单条摄影方案只运行一次导演，多张成片共用单张取景及最终提示词", async () => {
  const prepared = await prepareFurnitureShowcaseInput({ ...input, imageCount: 3 }, catalog, { getDirectorPrompt: async () => photographyV7Asset });
  const prompts = [], stages = [];
  let directors = 0;
  const setting = "A low wood table stands beside a sheer curtain.";
  const direction = directorText(`${setting} | Photography style: Irving Penn, define the table silhouette with negative space. | Equipment: Nikon Z8 + NIKKOR Z 50mm`, "Soft side window light.");
  const result = await executeFurnitureShowcase(prepared, { onProgress: progress => stages.push(progress), client: {
    async generatePrompt(request) {
      directors += 1;
      assert.equal(request.imageUrl, sourceImage.dataUrl);
      return { text: ["```json", JSON.stringify([direction]), "```"].join("\n"), requestId: "one-director" };
    },
    async generateImage(request) {
      assert.equal(directors, 1);
      assert.equal(request.n, 1);
      assert.deepEqual(request.images, [{ image_url: sourceImage.dataUrl }]);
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
  assert.equal(result.upstream.metadata.director.prompt, direction);
  assert.equal(result.upstream.metadata.director.promptSha256, sha256(direction));
  assert.equal(result.upstream.metadata.prompt, prompts[0]);
  assert.equal(result.upstream.metadata.submittedPromptSha256, sha256(prompts[0]));
  assert.deepEqual(result.perspective, geometry);
});

test("单条摄影方案在兼容的两行和数组格式下统一保存与送模", async () => {
  const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: async () => photographyV7Asset });
  const setting = 'Leave a visible patch of floor in front of the sheer curtain and retain the "Walnut 01" mark.';
  const style = "Irving Penn, use negative space to outline the subject.";
  const equipment = "Nikon Z8 + NIKKOR Z 50mm";
  const lighting = "Diffused side light reveals the wood grain, including in shadow.";
  const plan = directorText(`${setting} | Photography style: ${style} | Equipment: ${equipment}`, lighting);
  const array = JSON.stringify([plan]);
  const spacedPlan = `Setting : ${setting} | Photography style : ${style} | Equipment : ${equipment.replace(" + ", "＋")}\r\n Lighting : ${lighting}`;
  const inputs = [
    array, ["```", array, "```"].join("\n"), plan, ["```text", plan, "```"].join("\r\n"), spacedPlan,
    array.replace("\\n", "\n"),
  ];
  const sent = [];
  let directors = 0;
  for (const text of inputs) {
    const result = await executeFurnitureShowcase(prepared, { client: {
      async generatePrompt() { directors += 1; return { text }; },
      async generateImage(request) {
        sent.push(request.prompt);
        return { images: [{ url: outputImage }] };
      },
    } });
    assert.equal(result.upstream.metadata.director.prompt, plan);
    assert.equal(result.upstream.metadata.director.promptSha256, sha256(plan));
    assert.deepEqual(result.upstream.metadata.director.direction, { setting, lighting, style, equipment });
    assert.equal(result.upstream.metadata.prompt, sent.at(-1));
  }
  assert.equal(directors, inputs.length);
  assert.equal(sent.length, inputs.length);
  assert.equal(new Set(sent).size, 1);
});

test("自由段落、标题、JSON 或缺少旧标签的摄影方案均传给生图模型", async () => {
  const prompt = `# 生图首句\r\n\r\n${photographyV7Asset.prompt.replaceAll("\n", "\r\n")}`;
  const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: async () =>
    ({ ...photographyV7Asset, prompt, sha256: sha256(prompt) }) });
  const prose = "把桌子放在窗边。\n\n用左侧的柔和日光照亮木纹。";
  const heading = `## 窗边布景\n${prose}`;
  const object = JSON.stringify({ 方案: prose.replaceAll("\n", " ") });
  const list = JSON.stringify(["把桌子放在窗边。", "用左侧的柔和日光照亮木纹。"]);
  const incompleteFields = "Lighting: Soft window light.\nSetting: Place the table beside the window.";
  const responses = [[prose, prose], [heading, heading], [`\`\`\`markdown\n${heading}\n\`\`\``, heading],
    [object, object], [list, list], [JSON.stringify([incompleteFields]), incompleteFields]];
  for (const [text, expected] of responses) {
    let finalPrompt;
    const result = await executeFurnitureShowcase(prepared, { client: {
      async generatePrompt() { return { text }; },
      async generateImage(request) {
        finalPrompt = request.prompt;
        return { images: [{ url: outputImage }] };
      },
    } });
    assert.match(finalPrompt, /^商品：/);
    if (expected !== incompleteFields) assert.doesNotMatch(finalPrompt, /\p{Script=Latin}/u);
    assert.ok(finalPrompt.includes(`\n${expected}\n`));
    assert.deepEqual(result.upstream.metadata.director.direction, { text: expected });
    assert.equal(result.upstream.metadata.director.prompt, expected);
    assert.equal(result.upstream.metadata.submittedPromptSha256, sha256(finalPrompt));
  }
});

test("空方案和上游截断不触发生图", async () => {
  const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: async () => photographyV7Asset });
  let generated = 0;
  for (const text of ["", '" "', '["  "]']) {
    await assert.rejects(executeFurnitureShowcase(prepared, { client: {
      async generatePrompt() { return { text }; },
      async generateImage() { generated += 1; },
    } }), /未返回摄影方案/);
  }
  await assert.rejects(executeFurnitureShowcase(prepared, { client: {
    async generatePrompt() { throw Object.assign(new Error(originalMotherPrompt), { code: "incomplete_prompt" }); },
    async generateImage() { generated += 1; },
  } }), /输出被截断/);
  assert.equal(generated, 0);
});

test("v2 规范化中文字段后按固定顺序送模，兼容围栏和分段标题", async () => {
  const v2Asset = { ...asset, version: 2 };
  const requirements = "保留天然木色。";
  const prepared = await prepareFurnitureShowcaseInput({ ...input, requirements }, catalog,
    { getDirectorPrompt: async () => v2Asset });
  const fields = { 光影: "柔和窗光擦过木纹。", 摄影器材: "尼康 Z8 搭配 50mm 镜头。",
    布景: "家具放在窗边。\n地板保持连续。", 摄影风格: "欧文·佩恩，以留白突出轮廓。" };
  const json = JSON.stringify({ ...fields, 说明: "这段解释不进入送模词。" });
  const markdown = Object.entries(fields).map(([label, value]) => `### ${label}\n${value}`).join("\n\n");
  const submitted = [];
  for (const text of [json, `\`\`\`json\n${json}\n\`\`\``, markdown]) {
    const result = await executeFurnitureShowcase(prepared, { client: {
      async generatePrompt({ userPrompt }) {
        const { output_format: format } = JSON.parse(userPrompt);
        assert.match(format, /只输出一个简体中文 JSON 对象.*布景、光影、摄影风格、摄影器材/);
        assert.match(format, /布景聚焦可见空间和家具陈设/);
        return { text };
      },
      async generateImage(request) {
        submitted.push(request.prompt);
        return { images: [{ url: outputImage }] };
      },
    } });
    const prompt = submitted.at(-1);
    assert.deepEqual(promptHeadings(prompt), ["商品：", "布景：", "光影：", "摄影风格：", "摄影器材：", "补充要求："]);
    assert.equal(prompt.split("\n")[0], openingLine);
    assert.equal(prompt.match(/透视/g)?.length, 1);
    const [, productLine] = prompt.split("\n");
    assert.doesNotMatch(productLine, /避免|不要|禁止|不得/);
    assert.ok(productLine.length < 45);
    assert.match(prompt, /^布景：.*家具放在窗边。 地板保持连续。/m);
    assert.match(prompt, /^补充要求：.*保留天然木色/m);
    assert.doesNotMatch(prompt, /这段解释|```|^###/m);
    assert.equal(result.upstream.metadata.submittedPromptSha256, sha256(prompt));
  }
  assert.equal(new Set(submitted).size, 1);
});

test("v2 缺少必填摄影字段时指出缺项，正文不会直接送模", async () => {
  const prepared = await prepareFurnitureShowcaseInput(input, catalog,
    { getDirectorPrompt: async () => ({ ...asset, version: 2 }) });
  await assert.rejects(executeFurnitureShowcase(prepared, { client: {
    async generatePrompt() { return { text: JSON.stringify({ 布景: "家具放在窗边。", 光影: "柔光。" }) }; },
    async generateImage() { assert.fail("缺字段时不应出图"); },
  } }), /摄影导演缺少摄影风格、摄影器材/);
});

const englishOpening = "Keep the exact furniture viewpoint and perspective shown in the reference image.";
const v4Prompt = `# 生图首句\n\n${englishOpening}\n\n# 摄影\n沿用参考图视角。`;
const englishAsset = { ...asset, version: 4, prompt: v4Prompt, sha256: sha256(v4Prompt) };
const englishFields = { 布景: "Place the chair beside an oak table and a linen curtain.", 光影: "Diffuse the key light through the curtain.",
  摄影风格: "Pia Ulin, soft lateral composition.", 摄影器材: "Nikon Z8 + NIKKOR Z 50mm" };

const directOpening = "严格保留参考图中家具的拍摄视角与透视关系。";
const directMother = "# 最终提示词\n直接输出完整中文提示词。用自然的语言说明商品沿用参考图视角。";
const directAsset = { ...asset, version: 6, code: FURNITURE_SHOWCASE_DIRECT_PROMPT_CODE,
  prompt: directMother, sha256: sha256(directMother) };

test("原样前置已有的补充要求，保留导演正文、空白和原始回执", async () => {
  const directorText = "\n采用与上传照片一致的拍摄角度，保留家具透视。\r\n\r\n让柔和窗光擦过木纹。\n布景选用庭院绿植，保留木本色。  \n";
  const requirements = "保持参考图视角不变\n木色保持浅暖色。";
  const cases = [
    { note: `  ${requirements}  `, directorNote: requirements, expected: `${requirements}\n\n${directorText}` },
    { note: " \t ", directorNote: null, expected: directorText },
  ];
  for (const { note, directorNote, expected } of cases) {
    const prepared = await prepareFurnitureShowcaseInput({ ...input, requirements: note }, catalog,
      { getDirectorPrompt: async () => directAsset });
    const result = await executeFurnitureShowcase(prepared, { client: {
      async generatePrompt({ userPrompt, systemPrompt, preserveWhitespace }) {
        assert.equal(systemPrompt, directMother);
        assert.equal(preserveWhitespace, true);
        const context = JSON.parse(userPrompt);
        assert.equal(context.output_format, undefined);
        assert.equal(context.camera.perspective.horizonY, geometry.horizonY);
        assert.equal(context.user_requirements, directorNote);
        return { text: directorText };
      },
      async generateImage({ prompt: submitted }) {
        assert.equal(submitted, expected);
        return { images: [{ url: outputImage }] };
      },
    } });
    const receipt = result.upstream.metadata;
    assert.equal(receipt.prompt, expected);
    assert.equal(receipt.submittedPromptSha256, sha256(expected));
    assert.equal(receipt.director.prompt, directorText);
    assert.equal(receipt.director.promptSha256, sha256(directorText));
    assert.equal(receipt.director.direction, undefined);
  }
});

test("导演直出为空、缺少中文或返回结构化包裹时不送生图", async () => {
  const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: async () => directAsset });
  for (const text of ["   ", "Use a wooden table.",
    JSON.stringify({ prompt: directOpening + "\n窗边布置木桌。" })]) {
    await assert.rejects(executeFurnitureShowcase(prepared, { client: {
      async generatePrompt() { return { text }; },
      async generateImage() { assert.fail("格式异常时不应提交生图"); },
    } }), /未返回有效的中文提示词/);
  }
});

test("v4 将中文细节与要求翻成英文，GLB 透视与显式光影进入同一份英文送模词", async () => {
  const detailTarget = "扶手接缝";
  const requirements = "保留天然木色。";
  const prepared = await prepareFurnitureShowcaseInput({ ...input, composition: "detail", detailTarget, requirements, lighting: "warm_light" },
    catalog, { getDirectorPrompt: async () => englishAsset });
  let submitted;
  const result = await executeFurnitureShowcase(prepared, { client: {
    async generatePrompt({ systemPrompt, userPrompt }) {
      assert.equal(systemPrompt, v4Prompt);
      const context = JSON.parse(userPrompt);
      assert.match(context.output_format, /exact keys 布景, 光影, 摄影风格, 摄影器材 with nonempty English strings/);
      assert.match(context.output_format, /Preserve the scene template's visual intent.*explicit_lighting is supplied, apply it in 光影/);
      assert.equal(context.detail_target, detailTarget);
      assert.equal(context.user_requirements, requirements);
      assert.match(context.explicit_lighting, /warm light/);
      return { text: JSON.stringify({ ...englishFields, 细节目标: "Armrest joint", 补充要求: "Preserve the natural wood color." }) };
    },
    async generateImage({ prompt }) {
      submitted = prompt;
      return { images: [{ url: outputImage }] };
    },
  } });
  assert.equal(submitted.split("\n")[0], englishOpening);
  assert.deepEqual(promptHeadings(submitted), ["Product:", "Setting:", "Lighting:", "Photography style:", "Camera and lens:", "Detail target:", "Additional requirements:"]);
  assert.match(submitted, /^Product:.*preserving its silhouette, proportions, components, materials and colors\./m);
  assert.match(submitted, /^Setting:.*oak table.*50% down from the top of the reference image\./m);
  assert.match(submitted, /^Lighting:.*warm light.*Contact shadows/m);
  assert.match(submitted, /^Detail target:.*Armrest joint$/m);
  assert.match(submitted, /^Additional requirements: Preserve the natural wood color\.$/m);
  assert.doesNotMatch(submitted, /\p{Script=Han}|Diffuse the key light through the curtain/u);
  assert.doesNotMatch(result.upstream.metadata.director.prompt, /\p{Script=Han}/u);
  assert.equal(result.upstream.metadata.submittedPromptSha256, sha256(submitted));
});

test("v4 照片沿用参考视角，并为中文首句使用英文保真首句", async () => {
  const { view, perspective, ...photoInput } = input;
  const prompt = v4Prompt.replace(englishOpening, openingLine);
  const requirements = "Leave the canvas uncluttered.";
  const prepared = await prepareFurnitureShowcaseInput({ ...photoInput, sourceKind: "image", requirements }, catalog,
    { getDirectorPrompt: async () => ({ ...englishAsset, prompt, sha256: sha256(prompt) }) });
  const result = await executeFurnitureShowcase(prepared, { client: {
    async generatePrompt({ userPrompt }) {
      assert.equal(JSON.parse(userPrompt).camera, undefined);
      return { text: JSON.stringify(englishFields) };
    },
    async generateImage({ prompt: submitted }) {
      assert.match(submitted, /^Strictly preserve the furniture's viewpoint and perspective from the reference image\./);
      assert.match(submitted, /^Lighting: Diffuse the key light through the curtain\./m);
      assert.doesNotMatch(submitted, /horizon|\p{Script=Han}/u);
      return { images: [{ url: outputImage }] };
    },
  } });
  assert.equal(result.upstream.metadata.director.direction.requirements, requirements);
});

test("v4 阻止非英文摄影方案或未翻译的中文要求进入生图", async () => {
  const prepared = await prepareFurnitureShowcaseInput({ ...input, requirements: "保留天然木色。" }, catalog,
    { getDirectorPrompt: async () => englishAsset });
  for (const [fields, missing] of [
    [englishFields, /英文补充要求/],
    [{ ...englishFields, 摄影器材: "Nikon Z8 搭配 50mm", 补充要求: "Preserve the natural wood color." }, /英文摄影器材/],
  ]) {
    await assert.rejects(executeFurnitureShowcase(prepared, { client: {
      async generatePrompt() { return { text: JSON.stringify(fields) }; },
      async generateImage() { assert.fail("非英文摄影方案不应出图"); },
    } }), missing);
  }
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
  const prepared = await prepareFurnitureShowcaseInput({ ...legacy, composition: "detail", detailTarget: "扶手接缝" }, catalog);
  assert.equal(prepared.director, null);
  assert.match(prepared.prompt, /^布景：/m);
  assert.match(prepared.prompt, /木质餐厅家具/);
  assert.doesNotMatch(prepared.prompt, /\p{Script=Latin}/u);
  assert.doesNotMatch(prepared.prompt, /原木餐厅|wood_dining_room|Setting type|Output framing/);
  assert.match(prepared.prompt, /^补充要求：围绕这个细节取景.*扶手接缝/m);
  assert.doesNotMatch(prepared.prompt, /^构图：/m);
});

test("重新编号为 v1 的母词仍兼容旧摄影字段和可选补充要求", async () => {
  const detailTarget = "扶手接缝";
  const requirements = "只保留一张木桌，不加花瓶";
  const capture = { ...input, directorModelKey: undefined, composition: "detail", detailTarget, requirements };
  const prepared = await prepareFurnitureShowcaseInput(capture, catalog,
    { getDirectorPrompt: async () => ({ ...photographyAsset, version: 1 }) });
  const base = directorText("A wood table sits by the chair. | Photography style: François Halard, frame the joinery with soft side light. | Equipment: Nikon Z8 + NIKKOR Z 50mm", "Soft window light.");
  const translated = `${base}\nDetail target: the armrest seam\nAdditional requirements: Keep just one wood table and omit the vase.`;
  let renders = 0;
  const client = response => ({
    async generatePrompt(request) {
      const context = JSON.parse(request.userPrompt);
      assert.equal(context.detail_target, detailTarget);
      assert.equal(context.user_requirements, requirements);
      assert.match(context.output_format, /自然的简体中文.*结构自定/);
      return { text: JSON.stringify([response]) };
    },
    async generateImage(request) {
      renders += 1;
      if (response === translated) assert.match(request.prompt, /^补充要求：.*armrest seam.*omit the vase/m);
      else assert.match(request.prompt, /^光影：窗边柔光。/m);
      return { images: [{ url: outputImage }] };
    },
  });
  await executeFurnitureShowcase(prepared, { client: client(base.replace("Soft window light.", "窗边柔光。")) });
  assert.equal(renders, 1);
  const result = await executeFurnitureShowcase(prepared, { client: client(translated) });
  assert.equal(renders, 2);
  assert.equal(result.upstream.metadata.director.prompt, translated);
  assert.equal(result.upstream.metadata.director.asset.version, 1);
  assert.equal(result.request.detailTarget, detailTarget);
  assert.equal(result.request.requirements, requirements);
});
