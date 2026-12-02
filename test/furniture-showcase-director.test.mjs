/**
 * [INPUT]: 依赖家具宣传图服务及可检查的飞书资产、视觉推理和图像模型替身
 * [OUTPUT]: 验证飞书原文、单条摄影方案的格式兼容、照片构图与 GLB 透视、商品保真和前景控制中文送模词、批内回执与失败边界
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
const outputImage = pngUrl(await png(2048, "#252a2a"));
const geometry = { horizonY: 0.5, cameraHeightRatio: 0.5, dimensionsMeters: { width: 0.83, height: 0.69, depth: 0.72 } };
const input = { sourceImage, sourceKind: "model", view: "front_right_45", scene: "wood_dining_room", directorModelKey: "deepseekFlashVisionExp",
  perspective: geometry };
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
const photographyV7Asset = { ...photographyAsset, version: 7 };
const directorText = (setting, lighting) => `布景：${setting}\n光线：${lighting}`;
const promptHeadings = prompt => prompt.match(/^[^：:\n]+[：:]/gm);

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
        assert.deepEqual(promptHeadings(request.prompt), ["商品：", "构图：", "布景：", "光线："]);
        assert.match(request.prompt, /^商品：.*沿用图 1 的观察方向、俯仰和透视/m);
        assert.match(request.prompt, /^构图：.*家具前方默认留空.*水平地平线约在自画面顶部向下 50% 处/m);
        assert.doesNotMatch(request.prompt, /图 2|网格/);
        assert.match(request.prompt, /^构图：商品保持图 1 中的位置和画面占比/m);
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
      assert.deepEqual(promptHeadings(request.prompt), ["商品：", "构图：", "布景：", "光线：", "摄影风格：", "摄影器材："]);
      assert.ok(request.prompt.includes(setting));
      assert.match(request.prompt, /柔和的漫射日光/);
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

test("飞书 v7 保留母词并补充构图要求，画幅通过构图方向与请求尺寸分别传递", async () => {
  const setting = "浅色墙面后退形成留白，扶手椅脚下是完整地板。";
  const style = "Irving Penn，以简洁背景突出家具轮廓。";
  const equipment = "Nikon Z8 + NIKKOR Z 85mm f/1.8 S";
  const direction = directorText(`${setting}｜摄影风格：${style}｜摄影器材：${equipment}`, "窗光从画面左侧照进来，接触影紧贴四条椅脚。");
  const requirements = '保留原图的 "Walnut 01" 铭牌';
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
        assert.match(compositionBrief, /合法的 JSON 数组.*一个字符串/);
        const context = JSON.parse(request.userPrompt);
        assert.equal(Object.hasOwn(context, "camera"), false);
        assert.equal(context.framing.orientation, orientation);
        assert.equal(context.framing.projection, "reference_photo");
        assert.match(context.output_language, /中文.*摄影师姓名与器材型号保留原名/);
        assert.ok(context.framing.direction.trim());
        framings.push(context.framing.direction);
        return { text: JSON.stringify([direction]) };
      },
      async generateImage(request) {
        assert.equal(request.size, size);
        assert.ok(!request.prompt.includes(ratio));
        assert.deepEqual(promptHeadings(request.prompt), ["商品：", "构图：", "布景：", "光线：", "摄影风格：", "摄影器材：", "补充要求："]);
        assert.match(request.prompt, /^构图：.*背景边界、建筑边线和高反差物体.*材质清楚.*背景细节随距离自然减弱/m);
        assert.doesNotMatch(request.prompt, /^构图：.*前景.*中景.*远景/m);
        assert.ok(request.prompt.split("\n").includes(`摄影风格：${style}`));
        assert.ok(request.prompt.split("\n").includes(`摄影器材：${equipment}`));
        assert.ok(request.prompt.includes(JSON.stringify(requirements)));
        assert.deepEqual(request.images, [{ image_url: sourceImage.dataUrl }]);
        const [width, height] = size.split("x").map(Number);
        const bytes = await sharp({ create: { width, height, channels: 3, background: "#252a2a" } }).png().toBuffer();
        return { images: [{ url: pngUrl(bytes) }] };
      },
    } });
    assert.equal(result.upstream.metadata.director.asset.sha256, sha256(photographyMotherPrompt));
    assert.equal(result.upstream.metadata.director.systemPromptSha256, sha256(effectiveSystemPrompt));
  }
  assert.notEqual(framings[0], framings[1]);
});

test("三个拍摄场景的区别同时进入视觉导演、生图模型和回执", async () => {
  const photo = { sourceImage, sourceKind: "image" };
  const { defaultDirectorModelKey } = await readFurnitureShowcaseConfig({ getOneApiModels: async () => catalog,
    getDirectorPrompt: async () => asset });
  const cases = [
    { scene: "minimal_studio", label: "极简影棚", marker: /无缝背景/, setting: "浅灰背景与地面连续过渡，只留出商品轮廓。" },
    { scene: "indoor_life", label: "室内生活", marker: /材料、色彩和明暗表现背景纵深.*真实生活区域/, setting: "浅木边几靠近暖灰灰泥墙，侧光掠过墙面，右侧收进低柜的阴影。" },
    { scene: "landscape_outdoor", label: "景观户外", marker: /家具周围一两步.*短草、苔藓或低矮地被.*小面积、低对比背景.*草根、岩脚/, setting: "椅脚落在林缘短草间，右后侧的贴地苔藓沿着岩脚生长。", lighting: "soft_daylight" },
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
        assert.equal(Object.hasOwn(context, "camera"), false);
        assert.equal(Object.hasOwn(context, "view_contract"), false);
        assert.equal(Object.hasOwn(context, "aspect_ratio"), false);
        if (lighting) {
          assert.match(context.explicit_lighting, /柔和的漫射日光/);
          assert.match(request.systemPrompt, /用户指定光影优先/);
        } else {
          assert.equal(context.explicit_lighting, null);
        }
        sceneContext = context.scene.direction;
        return { text: JSON.stringify([direction]) };
      },
      async generateImage(request) {
        submittedPrompt = request.prompt;
        assert.deepEqual(promptHeadings(request.prompt), ["商品：", "构图：", "布景：", "光线："]);
        assert.ok(request.prompt.includes(setting));
        assert.ok(!request.prompt.includes(sceneContext));
        assert.ok(!request.prompt.includes(label));
        assert.doesNotMatch(request.prompt, /Setting type|Selected scene direction|Output framing|1:1/);
        assert.doesNotMatch(request.prompt, /^机位：/m);
        assert.doesNotMatch(request.prompt, /[a-z]/i);
        assert.deepEqual(request.images, [{ image_url: sourceImage.dataUrl }]);
        assert.match(request.prompt, /^构图：.*家具和环境共用图 1 的视点.*以家具可见接地点定承托面/m);
        assert.match(request.prompt, /^构图：.*背景细节随距离自然减弱/m);
        assert.doesNotMatch(request.prompt, /^构图：.*前景.*中景.*远景/m);
        assert.equal(/^布景：.*家具周围一两步.*小面积、低对比背景.*无人工铺装、建筑、平台及秀场设施/m.test(request.prompt), scene === "landscape_outdoor");
        assert.equal(/^布景：.*材料、色彩和明暗表现背景纵深.*地毯和柜体的边线各自遵循/m.test(request.prompt), scene === "indoor_life");
        if (lighting) {
          assert.match(request.prompt, /柔和的漫射日光/);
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
  const setting = "原木餐区里只留一块素色地毯。";
  const directorPrompt = directorText(setting, "侧窗漫射光照亮靠背与椅脚。");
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
      assert.doesNotMatch(request.prompt, /^机位：/m);
      assert.match(request.prompt, /^构图：.*完整保留家具轮廓与落地点.*尺度变化作用于整个画面/m);
      assert.match(request.prompt, /^构图：.*留白.*背景细节随距离自然减弱/m);
      assert.doesNotMatch(request.prompt, /保持图 1 中的位置和画面占比|垂直俯拍|90[°度]/);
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
  const setting = "纱帘窗边有一张低矮木桌。";
  const direction = directorText(`${setting}｜摄影风格：Irving Penn，用留白突出木桌轮廓。｜摄影器材：Nikon Z8 + NIKKOR Z 50mm`, "侧窗漫射光。");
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
  const setting = '窗纱前留一块地板，保留 "Walnut 01" 铭牌。';
  const style = "Irving Penn，以留白突出主体轮廓。";
  const equipment = "Nikon Z8 + NIKKOR Z 50mm";
  const lighting = "侧窗漫射光照亮木材，暗部保留纹理。";
  const plan = directorText(`${setting}｜摄影风格：${style}｜摄影器材：${equipment}`, lighting);
  const array = JSON.stringify([plan]);
  const spacedPlan = `布景 : ${setting} | 摄影风格 : ${style.replace("，", ", ")} | 摄影器材 : ${equipment.replace(" + ", "＋")}\r\n 光线 : ${lighting}`;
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

test("坏格式、截断与多条输出不会重试导演或发出付费生图", async () => {
  const prepared = await prepareFurnitureShowcaseInput(input, catalog, { getDirectorPrompt: async () => photographyV7Asset });
  const completePlan = directorText("保留窗边留白。｜摄影风格：Irving Penn，以留白突出家具。｜摄影器材：Nikon Z8 + NIKKOR Z 50mm", "侧窗漫射光。");
  const completeArray = JSON.stringify([completePlan]);
  let directors = 0, generated = 0;
  const badOutputs = ["不是数组", '["  "]', '["第一条","第二条"]', '[{"prompt":"错误对象"}]', '```json\n["摄影方案"]\n```',
    JSON.stringify(["布景：靠窗有木桌。"]), JSON.stringify([directorText("  ", "侧光。")]),
    JSON.stringify(["光线：侧光。\n布景：靠窗有木桌。"]), JSON.stringify([`${directorText("靠窗有木桌。", "侧光。")}\n画幅：16:9`]),
    `以下为摄影方案：\n${completePlan}`, `${completePlan}\n希望对您有帮助。`, `${completePlan}\n${completePlan}`,
    ["```json", completeArray].join("\n"), JSON.stringify([completePlan, completePlan]), JSON.stringify({ prompt: completePlan }),
    completeArray.replace("\\n", "\n").replace("侧窗", "\\q侧窗")];
  for (const bad of badOutputs) {
    await assert.rejects(executeFurnitureShowcase(prepared,
      { client: { async generatePrompt() { directors += 1; return { text: bad }; }, async generateImage() { generated += 1; } } }), /仅含一条完整提示词|单条完整|摄影方案/);
  }
  await assert.rejects(executeFurnitureShowcase(prepared, { client: {
    async generatePrompt() { directors += 1; throw Object.assign(new Error(originalMotherPrompt), { code: "incomplete_prompt" }); },
    async generateImage() { generated += 1; },
  } }), /输出被截断/);
  assert.equal(directors, badOutputs.length + 1);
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
  const prepared = await prepareFurnitureShowcaseInput({ ...legacy, composition: "detail", detailTarget: "扶手接缝" }, catalog,
    { getDirectorPrompt: async () => assert.fail("不应读取飞书") });
  assert.equal(prepared.director, null);
  assert.match(prepared.prompt, /^布景：/m);
  assert.match(prepared.prompt, /木|餐/);
  assert.doesNotMatch(prepared.prompt, /[a-z]/i);
  assert.doesNotMatch(prepared.prompt, /原木餐厅|wood_dining_room|Setting type|Output framing/);
  assert.match(prepared.prompt, /^构图：从参考视角裁取清楚可见的真实细节/m);
  assert.doesNotMatch(prepared.prompt, /^构图：.*焦平面/m);
});
