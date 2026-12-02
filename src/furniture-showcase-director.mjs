/**
 * [INPUT]: 依赖视觉 Agent 目录、飞书摄影母提示词、商品参考图、GLB 取景数值、构图模式和文字要求
 * [OUTPUT]: 提供摄影导演能力、构图简报、摄影方案和可选补充字段解析、实际系统词摘要
 * [POS]: src 的家具宣传图摄影导演边界，由家具宣传图服务编排实际生图
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import { agentModelOrThrow, checkAgentModelAvailability } from "./agent-model-config.mjs";

const FEATURE = "furnitureShowcase";
const DEFAULT_DIRECTOR_MODEL_KEY = "gemini3pro";
const MAX_OUTPUT_TOKENS = 8192;
const MAX_DIRECTION_CHARS = 6000;
const MAX_DIRECTION_RESPONSE_CHARS = 40_000;
const PHOTOGRAPHY_FIELDS_VERSION = 6;
const V7_COMPOSITION_BRIEF = `# 本次拍摄的构图规则
保留前面的输出格式、商品识别与器材规则。涉及主体原图位置、主体画面占比和道具数量时，以本节和本次 framing 字段为准。
照片沿用原图的观察方向、俯仰和透视。允许通过整幅裁切或延展安排留白，家具与环境按同一投影统一缩放。GLB 沿用已确认的取景和尺度；有透视导向时保留地平线与落地点。
在「布景」中先描述一项主体布局或负空间的决定，再写承托面与服务于主体的空间层次。按轮廓选择平衡的对称或偏置。优先把明显的地平线、建筑线和高反差物体移出关键轮廓。影棚可只用背景明暗和接触影；室内用有使用或尺度作用的场景元素；户外选一项远景衬托近处家具，道具按需要取舍。
「光线」交代主光方向、光质及接触影的关系。摄影手法写画面里能看到的处理。相机与焦段服务于参考图已确认的透视。
返回合法的 JSON 数组，数组恰好包含一个字符串。按 output_format 的段落标签、分隔符和行顺序返回。数组外不添加说明或 Markdown 围栏，内容不复述画幅或尺寸。`;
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
const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode });
const sha256 = value => createHash("sha256").update(value).digest("hex");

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
    return Object.freeze({ ...promptIdentity(asset), prompt: asset.prompt });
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
  if (typeof text !== "string" || text.length > MAX_DIRECTION_RESPONSE_CHARS) return "";
  const trimmed = text.trim();
  const fence = /^(```)(?:json|text)?[ \t]*\r?\n([\s\S]*?)\r?\n\1$/iu.exec(trimmed);
  const payload = (fence?.[2] ?? trimmed).trim();
  if (/^Setting[ \t]*:/iu.test(payload)) return payload;
  try {
    const decoded = JSON.parse(payload);
    return Array.isArray(decoded) && decoded.length === 1 && typeof decoded[0] === "string" ? decoded[0] : "";
  } catch {
    // 只修复单字符串数组内的实际换行，其他 JSON 错误继续拒绝。
    const quoted = /^\[\s*("(?:[^"\\]|\\[\s\S])*")\s*\]$/u.exec(payload)?.[1];
    if (!quoted || !/[\r\n]/u.test(quoted)) return "";
    try { return JSON.parse(quoted.replace(/\r\n?|\n/gu, "\\n")); } catch { return ""; }
  }
}

function parseDirection(text, version) {
  const body = readDirectionText(text).trim();
  const match = /^Setting[ \t]*:([^\r\n]+)\r?\n[ \t]*Lighting[ \t]*:([^\r\n]+)(?:\r?\n[ \t]*Detail target[ \t]*:([^\r\n]+))?(?:\r?\n[ \t]*Additional requirements[ \t]*:([^\r\n]+))?$/iu.exec(body);
  const [, settingLine, lighting, detailTarget, requirements] = (match ?? []).map(value => value?.trim());
  if (!settingLine || !lighting || body.length > MAX_DIRECTION_CHARS
      || /(?:Setting|Lighting)[ \t]*:/iu.test(`${settingLine}\n${lighting}`)) {
    throw fail("摄影导演未返回仅含一条完整提示词的回复，请重试", 502);
  }
  const direction = { setting: settingLine, lighting, ...(detailTarget ? { detailTarget } : {}),
    ...(requirements ? { requirements } : {}) };
  let setting = settingLine;
  if (Number(version) >= PHOTOGRAPHY_FIELDS_VERSION) {
    const fields = /^([^｜|]+)[｜|][ \t]*Photography style[ \t]*:([^｜|,]+),([^｜|]+)[｜|][ \t]*Equipment[ \t]*:([^｜|]+)$/iu.exec(settingLine);
    const [, description, master, technique, gear] = fields ?? [];
    const [cameraBody, lens, ...extraGear] = gear?.split(/[ \t]*[+＋][ \t]*/u) ?? [];
    if (extraGear.length || ![description, master, technique, cameraBody, lens].every(field => field?.trim())) {
      throw fail("摄影导演未返回完整的布景、摄影风格和摄影器材，请检查飞书母提示词后重试", 502);
    }
    direction.setting = description.trim();
    direction.style = `${master.trim()}, ${technique.trim()}`;
    direction.equipment = `${cameraBody.trim()} + ${lens.trim()}`;
    setting = `${direction.setting} | Photography style: ${direction.style} | Equipment: ${direction.equipment}`;
  }
  const prompt = [`Setting: ${setting}`, `Lighting: ${lighting}`, detailTarget && `Detail target: ${detailTarget}`,
    requirements && `Additional requirements: ${requirements}`].filter(Boolean).join("\n");
  return { prompt, direction: Object.freeze(direction) };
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
  const systemPrompt = Number(asset.version) === 7 ? `${asset.prompt}\n\n${V7_COMPOSITION_BRIEF}` : asset.prompt;
  const modelSource = plan.sourceKind === "model";
  const outputLines = [Number(asset.version) >= PHOTOGRAPHY_FIELDS_VERSION
    ? "Setting: ... | Photography style: photographer, technique | Equipment: camera + lens" : "Setting: ...",
  "Lighting: ...", plan.detailTarget && "Detail target: ...", plan.requirements && "Additional requirements: ..."].filter(Boolean);
  let response;
  try {
    response = await client.generatePrompt({ model: model.id, imageUrl: source.submittedUrl,
      maxOutputTokens: MAX_OUTPUT_TOKENS, requireCompleteOutput: true, systemPrompt,
      userPrompt: JSON.stringify({
        image_role: "输入图提供商品的可见形态、色彩、饰面和观察视角。环境与家具沿用同一透视。",
        product: { source_kind: plan.sourceKind },
        ...(modelSource ? {
          camera: { view: plan.view, view_height: plan.viewHeight, front: plan.front, free_view: plan.freeView ?? null,
            perspective: geometry ?? null, perspective_coordinate_system: "horizonY：图像顶部为0、底部为1，负值表示地平线在画框上方。" },
          view_contract: "沿用已确认的 GLB 取景。以家具接地点与地平线位置约束地面和景物透视；地平线在画外时，按同一俯角设计画内景物的可见表面。",
        } : {}),
        scene: { direction: scene.direction },
        composition: plan.composition, framing: framingBrief(plan), detail_target: plan.detailTarget || null,
        explicit_lighting: lightingOverride ?? null, user_requirements: plan.requirements || null,
        output_format: `Follow the language and translation instructions in the system prompt. Return a JSON array with one string. Use these lines in order, separated by \\n: ${outputLines.join("\\n")}.`,
      }),
    });
  } catch (error) {
    const message = error?.code === "incomplete_prompt" ? "摄影导演输出被截断，请检查飞书母提示词后重试"
      : "摄影导演未完成分析，请检查模型权限或连接后重试";
    throw fail(message, 502);
  }
  const { prompt, direction } = parseDirection(response?.text, asset.version);
  return Object.freeze({ model, asset: promptIdentity(asset), requestId: response.requestId ?? null,
    usageCost: response.usageCost ?? null, systemPromptSha256: sha256(systemPrompt), prompt, promptSha256: sha256(prompt), direction });
}
