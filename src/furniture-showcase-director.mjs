/**
 * [INPUT]: 依赖共享视觉 Agent 目录、飞书摄影母提示词读取器和已冻结的商品取景及场景参数
 * [OUTPUT]: 提供摄影导演能力目录、任务准入、单段提示词解析和带飞书身份的阶段回执
 * [POS]: src 的家具宣传图摄影导演边界，由家具宣传图服务编排实际生图
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import { agentModelOrThrow, checkAgentModelAvailability } from "./agent-model-config.mjs";

const FEATURE = "furnitureShowcase";
const DEFAULT_DIRECTOR_MODEL_KEY = "deepseekFlashVisionExp";
const MAX_OUTPUT_TOKENS = 8192;
const MAX_DIRECTION_CHARS = 6000;
const ASSET_UNAVAILABLE = "无法读取已启用的飞书摄影母提示词，请检查表格和授权";
const fail = (message, statusCode) => Object.assign(new Error(message), { statusCode });
const sha256 = value => createHash("sha256").update(value).digest("hex");

function directorModels(catalog) {
  return checkAgentModelAvailability(Array.isArray(catalog) ? catalog.filter(Boolean) : [], FEATURE)
    .filter(model => model.imageInput)
    .map(({ key, id, label, selectable, reason }) => ({ key, id, label, available: selectable, unavailableReason: reason }));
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

export async function readFurnitureDirectorConfig(catalog, getDirectorPrompt) {
  if (typeof getDirectorPrompt !== "function") return { directorEnabled: false, directorAvailable: false };
  const models = directorModels(catalog);
  const prompt = await readAsset(getDirectorPrompt, false).then(promptIdentity, () => null);
  const hasAllowedModel = models.some(model => model.available);
  return { directorEnabled: true, directorAvailable: Boolean(prompt && hasAllowedModel),
    directorReason: !prompt ? ASSET_UNAVAILABLE : hasAllowedModel ? null : "当前 OneAPI Key 未开放支持图片输入的摄影导演模型",
    directorModels: models, defaultDirectorModelKey: DEFAULT_DIRECTOR_MODEL_KEY, directorPrompt: prompt };
}

export async function prepareFurnitureDirector(modelKey, catalog, getDirectorPrompt) {
  if (modelKey === undefined) return null;
  if (typeof modelKey !== "string" || !modelKey) throw fail("请选择有效的摄影导演模型", 400);
  if (typeof getDirectorPrompt !== "function") throw fail(ASSET_UNAVAILABLE, 409);
  const model = agentModelOrThrow(modelKey, FEATURE);
  if (!directorModels(catalog).find(candidate => candidate.key === modelKey)?.available) {
    throw fail(`当前 OneAPI Key 未开放 ${model.label}`, 409);
  }
  const asset = await readAsset(getDirectorPrompt, true);
  return Object.freeze({ model: Object.freeze({ key: modelKey, id: model.id, label: model.label }), asset });
}

function parseDirection(text) {
  let decoded;
  if (typeof text === "string") {
    try { decoded = JSON.parse(text); } catch { /* 校验在下方统一拒绝。 */ }
  }
  const prompt = Array.isArray(decoded) && decoded.length === 1 && typeof decoded[0] === "string" && decoded[0].trim();
  if (!prompt || prompt.length > MAX_DIRECTION_CHARS) {
    throw fail("摄影导演未返回仅含一条完整提示词的 JSON 数组，请检查飞书母提示词后重试", 502);
  }
  return prompt;
}

export async function executeFurnitureDirector({ director, source, scene, plan, geometry, lightingOverride, client }) {
  if (typeof client?.generatePrompt !== "function") throw fail("当前连接不支持摄影导演识图", 409);
  const { model, asset } = director;
  let response;
  try {
    response = await client.generatePrompt({ model: model.id, imageUrl: source.submittedUrl,
      maxOutputTokens: MAX_OUTPUT_TOKENS, requireCompleteOutput: true, systemPrompt: asset.prompt,
      userPrompt: JSON.stringify({
        image_role: "唯一输入图片是已确认的商品取景。商品原有形态、色彩、饰面和机位以这张图为证据。",
        product: { source_kind: plan.sourceKind },
        camera: { view: plan.view, view_height: plan.viewHeight, front: plan.front, free_view: plan.freeView ?? null,
          perspective: geometry ?? null, perspective_coordinate_system: "horizonY：图像顶部为0、底部为1" },
        scene: { label: scene.label, description: scene.description, photography_reference_direction: scene.photoDirection },
        composition: plan.composition, detail_target: plan.detailTarget || null, aspect_ratio: plan.ratio,
        explicit_lighting: lightingOverride ?? null, user_requirements: plan.requirements || null,
        output_contract: "一条可直接送入生图模型的中文提示词。只输出含一个非空字符串的 JSON 数组。已确认的商品身份、真实机位、地面透视、相对尺度和用户显式光影优先。",
      }),
    });
  } catch (error) {
    const message = error?.code === "incomplete_prompt" ? "摄影导演输出被截断，请检查飞书母提示词后重试"
      : "摄影导演未完成分析，请检查模型权限或连接后重试";
    throw fail(message, 502);
  }
  const prompt = parseDirection(response?.text);
  return Object.freeze({ model, asset: promptIdentity(asset), requestId: response.requestId ?? null,
    usageCost: response.usageCost ?? null, prompt, promptSha256: sha256(prompt) });
}
