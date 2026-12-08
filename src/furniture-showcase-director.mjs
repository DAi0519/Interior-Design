/**
 * [INPUT]: 依赖视觉 Agent 目录、飞书摄影直出母词编码、场景提示词、商品参考图、GLB 取景和文字要求
 * [OUTPUT]: 原样提供摄影导演直出的中文最终提示词和实际系统词摘要，兼容旧母词的摄影方案回执
 * [POS]: src 的家具宣传图摄影导演边界，由家具宣传图服务编排实际生图
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import { agentModelOrThrow, checkAgentModelAvailability } from "./agent-model-config.mjs";
import { FURNITURE_SHOWCASE_DIRECT_PROMPT_CODE } from "./furniture-showcase-prompt.mjs";

const FEATURE = "furnitureShowcase";
const DEFAULT_DIRECTOR_MODEL_KEY = "gemini3pro";
const MAX_OUTPUT_TOKENS = 8192;
const ENGLISH_DIRECTOR_VERSION = 4;
const STRUCTURED_DIRECTOR_VERSIONS = new Set([2, 3, ENGLISH_DIRECTOR_VERSION]);
const IMAGE_PROMPT_OPENING = /^# 生图首句[ \t]*\r?\n([\s\S]*?)(?=^#{1,6}[ \t]+|(?![\s\S]))/mu;
const EMBEDDED_SCENE_GUIDE = /^# 布景设计[ \t]*\r?\n[\s\S]*?(?=^# 摄影[ \t]*\r?$)/mu;
const SCENE_TEMPLATE_GUIDE = "# 布景设计\n按本次场景提示词布景。结合商品和画幅，把[场景风格与基调]、[陈设搭配与空间关系]及可见的氛围细节写进「布景」，把[用光与场景氛围]中的光线写进「光影」。自然段形式的提示词沿用同一原则。服从参考图中的商品视角和透视。\n\n";
const DIRECTION_FIELDS = Object.freeze({ 布景: "setting", 光影: "lighting", 摄影风格: "style", 摄影器材: "equipment",
  细节目标: "detailTarget", 补充要求: "requirements" });
export const FURNITURE_ENGLISH_DIRECTION_LABELS = Object.freeze({ setting: "Setting", lighting: "Lighting",
  style: "Photography style", equipment: "Camera and lens", detailTarget: "Detail target", requirements: "Additional requirements" });
const REQUIRED_DIRECTION_FIELDS = ["布景", "光影", "摄影风格", "摄影器材"];
const DIRECTION_HEADING = /^[ \t]*(?:#{1,6}[ \t]+)?(?:\*\*)?(布景|光影|摄影风格|摄影器材|细节目标|补充要求)(?:\*\*)?[ \t]*(?:[：:](?:\*\*)?[ \t]*|(?=\r?$))/gmu;
const V7_COMPOSITION_BRIEF = `# 本次拍摄的构图规则
保留前面的商品识别与器材规则。涉及主体原图位置、主体画面占比和道具数量时，以本节和本次 framing 字段为准。
照片沿用原图的观察方向、俯仰和透视。允许通过整幅裁切或延展安排留白，家具与环境按同一投影统一缩放。GLB 沿用已确认的取景和尺度；有透视导向时保留地平线与落地点。
在「布景」中先描述一项主体布局或负空间的决定，再写承托面与服务于主体的空间层次。按轮廓选择平衡的对称或偏置。优先把明显的地平线、建筑线和高反差物体移出关键轮廓。影棚可只用背景明暗和接触影；室内用有使用或尺度作用的场景元素；户外选一项远景衬托近处家具，道具按需要取舍。
「光线」交代主光方向、光质及接触影的关系。摄影手法写画面里能看到的处理。相机与焦段服务于参考图已确认的透视。
用自然语言描述摄影方案，内容聚焦画面中的布景、光线和摄影处理。`;
const FRAME_DIRECTIONS = Object.freeze({
  square: "方幅平衡主体与留白，可根据家具轮廓采用对称或偏置。",
  portrait: "竖幅让家具上下留出呼吸空间，沿纵深安排背景，避免一线横切靠背或脚部。",
  landscape: "横幅用侧向留白或较弱的环境延伸平衡主体，避免等量铺满两侧。",
});
const FRAMING_BY_COMPOSITION = Object.freeze({
  product: "留出完整轮廓和落地点，给商品与框边留适量空间。",
  environment: "带出家具用途和环境尺度，保持完整轮廓与主体优先。",
  detail: "围绕指定的可见细节安排焦点和边缘，裁切只发生在已确认视角内。",
});
const ASSET_UNAVAILABLE = "无法读取已启用的飞书摄影母提示词，请检查表格和授权";
const ENGLISH_REFERENCE_VIEW = "Strictly preserve the furniture's viewpoint and perspective from the reference image.";
const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode });
const sha256 = value => createHash("sha256").update(value).digest("hex");

function isEnglishText(value) {
  return typeof value === "string" && /\p{Script=Latin}/u.test(value) && !/[^\P{Letter}\p{Script_Extensions=Latin}]/u.test(value);
}

function directorModels(catalog) {
  return checkAgentModelAvailability(Array.isArray(catalog) ? catalog.filter(Boolean) : [], FEATURE)
    .filter(model => model.imageInput)
    .map(({ key, id, label, selectable, reason }) => ({ key, id, label, available: selectable, unavailableReason: reason }));
}

function preferredDirector(models) {
  return models.find(model => model.key === DEFAULT_DIRECTOR_MODEL_KEY && model.available) ?? models.find(model => model.available);
}

function promptIdentity({ code, name, version, sha256: hash, source, tableUrl }) {
  return Object.freeze({ code, name: typeof name === "string" ? name : code, version, sha256: hash,
    source: typeof source === "string" ? source : null, tableUrl: typeof tableUrl === "string" ? tableUrl : null });
}

async function readAsset(getDirectorPrompt, forceRefresh) {
  try {
    const asset = await getDirectorPrompt({ forceRefresh });
    const versionIsValid = Number.isSafeInteger(asset?.version) && asset.version > 0
      || typeof asset?.version === "string" && asset.version.trim().length > 0;
    if (typeof asset?.code !== "string" || !asset.code.trim() || !versionIsValid
      || typeof asset.prompt !== "string" || !asset.prompt.trim() || sha256(asset.prompt) !== asset.sha256) {
      throw new Error("furniture director asset identity invalid");
    }
    const directOutput = asset.code === FURNITURE_SHOWCASE_DIRECT_PROMPT_CODE;
    const configuredOpening = directOutput ? undefined : IMAGE_PROMPT_OPENING.exec(asset.prompt)?.[1].trim().split(/\r?\n/u, 1)[0];
    const englishOutput = !directOutput && Number(asset.version) === ENGLISH_DIRECTOR_VERSION;
    const openingLine = englishOutput && !isEnglishText(configuredOpening) ? ENGLISH_REFERENCE_VIEW : configuredOpening;
    return Object.freeze({ ...promptIdentity(asset), prompt: asset.prompt, openingLine, englishOutput, directOutput });
  } catch {
    throw fail(ASSET_UNAVAILABLE, 409);
  }
}

export async function readFurnitureDirectorPromptIdentity(getDirectorPrompt, { forceRefresh = false } = {}) {
  return promptIdentity(await readAsset(getDirectorPrompt, forceRefresh));
}

export async function readFurnitureDirectorConfig(catalog, getDirectorPrompt) {
  if (typeof getDirectorPrompt !== "function") return { directorEnabled: false, directorAvailable: false };
  const models = directorModels(catalog);
  const prompt = await readFurnitureDirectorPromptIdentity(getDirectorPrompt).catch(() => null);
  const defaultModel = preferredDirector(models);
  return { directorEnabled: true, directorAvailable: Boolean(prompt && defaultModel),
    directorReason: !prompt ? ASSET_UNAVAILABLE : defaultModel ? null : "当前 OneAPI Key 未开放支持图片输入的摄影导演模型",
    directorModels: models, defaultDirectorModelKey: defaultModel?.key ?? null, directorPrompt: prompt };
}

export async function prepareFurnitureDirector(modelKey, catalog, getDirectorPrompt, { useDefault = false } = {}) {
  if (modelKey === undefined) {
    if (!useDefault || typeof getDirectorPrompt !== "function") return null;
    modelKey = preferredDirector(directorModels(catalog))?.key;
    if (!modelKey) throw fail("当前 OneAPI Key 未开放支持图片输入的摄影导演模型", 409);
  }
  if (typeof modelKey !== "string" || !modelKey) throw fail("请选择有效的摄影导演模型", 400);
  if (typeof getDirectorPrompt !== "function") throw fail(ASSET_UNAVAILABLE, 409);
  const model = agentModelOrThrow(modelKey, FEATURE);
  if (!directorModels(catalog).find(candidate => candidate.key === modelKey)?.available) {
    throw fail(`当前 OneAPI Key 未开放 ${model.label}`, 409);
  }
  const asset = await readAsset(getDirectorPrompt, true);
  return Object.freeze({ model: Object.freeze({ key: modelKey, id: model.id, label: model.label }), asset });
}

function readDirectionText(text) {
  if (typeof text !== "string") return "";
  const trimmed = text.trim();
  const fence = /^```[^\r\n`]*\r?\n([\s\S]*?)\r?\n```$/u.exec(trimmed);
  const payload = (fence?.[1] ?? trimmed).trim();
  try {
    const decoded = JSON.parse(payload);
    if (typeof decoded === "string") return decoded.trim();
    if (Array.isArray(decoded) && decoded.length === 1 && typeof decoded[0] === "string") return decoded[0].trim();
  } catch {
    // -------- 旧式单字符串数组可能包含实际换行 --------
    const quoted = /^\[\s*("(?:[^"\\]|\\[\s\S])*")\s*\]$/u.exec(payload)?.[1];
    if (quoted && /[\r\n]/u.test(quoted)) {
      try { return JSON.parse(quoted.replace(/\r\n?|\n/gu, "\\n")).trim(); } catch { /* 保留原文 */ }
    }
  }
  return payload;
}

function parseDirection(text) {
  const body = readDirectionText(text);
  if (!body) throw fail("摄影导演未返回摄影方案，请重试", 502);
  const match = /^Setting[ \t]*:([^\r\n]+)\r?\n[ \t]*Lighting[ \t]*:([^\r\n]+)(?:\r?\n[ \t]*Detail target[ \t]*:([^\r\n]+))?(?:\r?\n[ \t]*Additional requirements[ \t]*:([^\r\n]+))?$/iu.exec(body);
  const [, settingLine, lighting, detailTarget, requirements] = (match ?? []).map(value => value?.trim());
  if (!settingLine || !lighting) return { prompt: body, direction: Object.freeze({ text: body }) };
  const direction = { setting: settingLine, lighting, ...(detailTarget ? { detailTarget } : {}),
    ...(requirements ? { requirements } : {}) };
  let setting = settingLine;
  const fields = /^([^｜|]+)[｜|][ \t]*Photography style[ \t]*:([^｜|,]+),([^｜|]+)[｜|][ \t]*Equipment[ \t]*:([^｜|]+)$/iu.exec(settingLine);
  const [, description, master, technique, gear] = fields ?? [];
  const [cameraBody, lens, ...extraGear] = gear?.split(/[ \t]*[+＋][ \t]*/u) ?? [];
  if (!extraGear.length && [description, master, technique, cameraBody, lens].every(field => field?.trim())) {
    direction.setting = description.trim();
    direction.style = `${master.trim()}, ${technique.trim()}`;
    direction.equipment = `${cameraBody.trim()} + ${lens.trim()}`;
    setting = `${direction.setting} | Photography style: ${direction.style} | Equipment: ${direction.equipment}`;
  }
  const prompt = [`Setting: ${setting}`, `Lighting: ${lighting}`, detailTarget && `Detail target: ${detailTarget}`,
    requirements && `Additional requirements: ${requirements}`].filter(Boolean).join("\n");
  return { prompt, direction: Object.freeze(direction) };
}

function readStructuredFields(body) {
  try {
    const decoded = JSON.parse(body);
    if (decoded && typeof decoded === "object" && !Array.isArray(decoded)) return decoded;
  } catch { /* 兼容带字段标题的中文回复 */ }
  const headings = [...body.matchAll(DIRECTION_HEADING)];
  return Object.fromEntries(headings.map(([heading, label], index) => [label,
    body.slice(headings[index].index + heading.length, headings[index + 1]?.index)]));
}

function parseStructuredDirection(text, plan, englishOutput) {
  const body = readDirectionText(text);
  if (!body) throw fail("摄影导演未返回摄影方案，请重试", 502);
  const values = readStructuredFields(body);
  const fields = Object.fromEntries(Object.keys(DIRECTION_FIELDS).flatMap(label => {
    const value = typeof values[label] === "string" ? values[label].replace(/\s+/gu, " ").trim() : "";
    return value ? [[label, value]] : [];
  }));
  const missing = REQUIRED_DIRECTION_FIELDS.filter(label => !fields[label]);
  if (missing.length) throw fail(`摄影导演缺少${missing.join("、")}，请重试`, 502);
  const entries = REQUIRED_DIRECTION_FIELDS.map(label => [label, fields[label]]);
  if (plan.detailTarget) entries.push(["细节目标", fields.细节目标 || plan.detailTarget.replace(/\s+/gu, " ")]);
  if (plan.requirements) entries.push(["补充要求", fields.补充要求 || plan.requirements.replace(/\s+/gu, " ")]);
  if (englishOutput) {
    const invalid = entries.filter(([, value]) => !isEnglishText(value)).map(([label]) => label);
    if (invalid.length) throw fail(`摄影导演未提供完整的英文${invalid.join("、")}，请重试`, 502);
  }
  const prompt = entries.map(([label, value]) => englishOutput
    ? `${FURNITURE_ENGLISH_DIRECTION_LABELS[DIRECTION_FIELDS[label]]}: ${value}`
    : `${label}：${value}`).join("\n");
  const direction = Object.freeze(Object.fromEntries(entries.map(([label, value]) => [DIRECTION_FIELDS[label], value])));
  return { prompt, direction };
}

function framingBrief(plan) {
  const [width, height] = plan.ratio.split(":").map(Number);
  const orientation = width === height ? "square" : width < height ? "portrait" : "landscape";
  const projection = plan.sourceKind === "image" ? "reference_photo" : "confirmed_glb";
  return { orientation, projection, direction: `${FRAME_DIRECTIONS[orientation]} ${FRAMING_BY_COMPOSITION[plan.composition]}` };
}

export async function executeFurnitureDirector({ director, source, scene, plan, geometry, lightingOverride, client }) {
  if (typeof client?.generatePrompt !== "function") throw fail("当前连接不支持摄影导演识图", 409);
  const { model, asset } = director;
  const { directOutput } = asset;
  const structuredOutput = !directOutput && STRUCTURED_DIRECTOR_VERSIONS.has(Number(asset.version));
  const basePrompt = !directOutput && Number(asset.version) === 7 ? `${asset.prompt}\n\n${V7_COMPOSITION_BRIEF}` : asset.prompt;
  const systemPrompt = !directOutput && scene.template ? basePrompt.replace(EMBEDDED_SCENE_GUIDE, SCENE_TEMPLATE_GUIDE) : basePrompt;
  const modelSource = plan.sourceKind === "model";
  let response;
  try {
    response = await client.generatePrompt({ model: model.id, imageUrl: source.submittedUrl,
      maxOutputTokens: MAX_OUTPUT_TOKENS, requireCompleteOutput: true, systemPrompt,
      ...(directOutput ? { preserveWhitespace: true } : {}),
      userPrompt: JSON.stringify({
        image_role: "输入图提供商品的可见形态、色彩、饰面和观察视角。环境与家具沿用同一透视。",
        product: { source_kind: plan.sourceKind },
        ...(modelSource ? {
          camera: { view: plan.view, view_height: plan.viewHeight, front: plan.front, free_view: plan.freeView ?? null,
            perspective: geometry ?? null, perspective_coordinate_system: "horizonY：图像顶部为0、底部为1，负值表示地平线在画框上方。" },
          view_contract: "沿用已确认的 GLB 取景。以家具接地点与地平线位置约束地面和景物透视；地平线在画外时，按同一俯角设计画内景物的可见表面。",
        } : {}),
        scene: scene.template ? { name: scene.label, category: scene.group, template: scene.prompt } : { direction: scene.direction },
        composition: plan.composition, framing: framingBrief(plan), detail_target: plan.detailTarget || null,
        explicit_lighting: lightingOverride ?? null, user_requirements: plan.requirements || null,
        output_format: directOutput ? undefined : asset.englishOutput
          ? "Return one JSON object. Use the exact keys 布景, 光影, 摄影风格, 摄影器材 with nonempty English strings. Preserve the scene template's visual intent. When explicit_lighting is supplied, apply it in 光影. When detail_target or user_requirements is supplied, translate it completely into English under 细节目标 or 补充要求, respectively. Omit absent optional fields. All values must be English. Use Latin spellings for names and model numbers."
          : structuredOutput
            ? "只输出一个简体中文 JSON 对象。按顺序填写布景、光影、摄影风格、摄影器材四个非空字符串，再按输入填写细节目标、补充要求。省略空的可选字段。布景聚焦可见空间和家具陈设。"
            : "用自然的简体中文写出摄影方案，结构自定。把细节目标和补充要求写进中文方案，保留专有名称及器材型号。",
      }),
    });
  } catch (error) {
    const message = error?.code === "incomplete_prompt" ? "摄影导演输出被截断，请检查飞书母提示词后重试"
      : "摄影导演未完成分析，请检查模型权限或连接后重试";
    throw fail(message, 502);
  }
  const text = response?.text;
  if (directOutput) {
    const content = typeof text === "string" ? text.trimStart() : "";
    if (!/\p{Script=Han}/u.test(content) || /^(?:```|\{\s*"|\[\s*(?:"|\{))/u.test(content)) {
      throw fail("摄影导演未返回有效的中文提示词，请检查飞书母词或重试", 502);
    }
  }
  const { prompt, direction } = directOutput ? { prompt: text }
    : structuredOutput ? parseStructuredDirection(text, plan, asset.englishOutput) : parseDirection(text);
  return Object.freeze({ model, asset: promptIdentity(asset), requestId: response.requestId ?? null,
    usageCost: response.usageCost ?? null, systemPromptSha256: sha256(systemPrompt), prompt, promptSha256: sha256(prompt),
    ...(direction ? { direction } : {}) });
}
