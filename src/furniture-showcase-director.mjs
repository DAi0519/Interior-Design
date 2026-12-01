/**
 * [INPUT]: 依赖共享视觉 Agent 目录、含输出规则的飞书摄影母提示词、冻结的商品取景、目标机位和可见的场景摄影方向
 * [OUTPUT]: 提供摄影导演能力目录、任务准入、飞书母词原文提交、摄影字段校验及带飞书身份的阶段回执
 * [POS]: src 的家具宣传图摄影导演边界，由家具宣传图服务编排实际生图
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createHash } from "node:crypto";
import { agentModelOrThrow, checkAgentModelAvailability } from "./agent-model-config.mjs";

const FEATURE = "furnitureShowcase";
const DEFAULT_DIRECTOR_MODEL_KEY = "gemini3pro";
const MAX_OUTPUT_TOKENS = 8192;
const MAX_DIRECTION_CHARS = 6000;
const PHOTOGRAPHY_FIELDS_VERSION = 6;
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
  const defaultModel = models.find(model => model.key === DEFAULT_DIRECTOR_MODEL_KEY && model.available)
    ?? models.find(model => model.available);
  return { directorEnabled: true, directorAvailable: Boolean(prompt && defaultModel),
    directorReason: !prompt ? ASSET_UNAVAILABLE : defaultModel ? null : "当前 OneAPI Key 未开放支持图片输入的摄影导演模型",
    directorModels: models, defaultDirectorModelKey: defaultModel?.key ?? null, directorPrompt: prompt };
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

function parseDirection(text, version) {
  let decoded;
  if (typeof text === "string") {
    try { decoded = JSON.parse(text); } catch { /* 校验在下方统一拒绝。 */ }
  }
  const prompt = Array.isArray(decoded) && decoded.length === 1 && typeof decoded[0] === "string" ? decoded[0].trim() : "";
  const match = /^布景：([^\r\n]+)\r?\n光线：([^\r\n]+)$/u.exec(prompt);
  const settingLine = match?.[1].trim();
  const lighting = match?.[2].trim();
  if (!settingLine || !lighting || prompt.length > MAX_DIRECTION_CHARS) {
    throw fail("摄影导演未返回仅含一条完整提示词的 JSON 数组，请检查布景和光线两行后重试", 502);
  }
  if (Number(version) >= PHOTOGRAPHY_FIELDS_VERSION) {
    const fields = /^([^｜]+)｜摄影风格：([^｜，]+)，([^｜]+)｜摄影器材：([^｜]+)$/u.exec(settingLine);
    const [, setting, master, technique, gear] = fields ?? [];
    const [body, lens, ...extraGear] = gear?.split(" + ") ?? [];
    if (extraGear.length || ![setting, master, technique, body, lens].every(field => field?.trim())) {
      throw fail("摄影导演未返回完整的布景、摄影风格和摄影器材，请检查飞书母提示词后重试", 502);
    }
    return { prompt, direction: Object.freeze({ setting: setting.trim(), lighting,
      style: `${master.trim()}，${technique.trim()}`, equipment: `${body.trim()} + ${lens.trim()}` }) };
  }
  return { prompt, direction: Object.freeze({ setting: settingLine, lighting }) };
}

export async function executeFurnitureDirector({ director, source, scene, plan, geometry, lightingOverride, changesPhotoCamera, client }) {
  if (typeof client?.generatePrompt !== "function") throw fail("当前连接不支持摄影导演识图", 409);
  const { model, asset } = director;
  const viewContract = changesPhotoCamera
    ? "按相对于原图的目标机位设计布景与光线。景别 0 为特写、100 为远景，优先于构图，50 沿用选定构图。"
    : "根据已确认的商品取景、地面透视与相对尺度设计布景与光线。";
  let response;
  try {
    response = await client.generatePrompt({ model: model.id, imageUrl: source.submittedUrl,
      maxOutputTokens: MAX_OUTPUT_TOKENS, requireCompleteOutput: true, systemPrompt: asset.prompt,
      userPrompt: JSON.stringify({
        image_role: changesPhotoCamera
          ? "唯一输入图片提供商品原有形态、色彩、饰面及机位起点。相对机位以原图为零点，以商品为绕行中心。"
          : "唯一输入图片是已确认的商品取景。商品原有形态、色彩、饰面和机位以这张图为证据。",
        product: { source_kind: plan.sourceKind },
        camera: { view: plan.view, view_height: plan.viewHeight, front: plan.front, free_view: plan.freeView ?? null,
          ...(plan.cameraPose ? { relative_to_source: plan.cameraPose } : {}),
          perspective: geometry ?? null, perspective_coordinate_system: "horizonY：图像顶部为0、底部为1" },
        scene: { direction: scene.direction },
        composition: plan.composition, detail_target: plan.detailTarget || null,
        explicit_lighting: lightingOverride ?? null, user_requirements: plan.requirements || null,
        view_contract: viewContract,
      }),
    });
  } catch (error) {
    const message = error?.code === "incomplete_prompt" ? "摄影导演输出被截断，请检查飞书母提示词后重试"
      : "摄影导演未完成分析，请检查模型权限或连接后重试";
    throw fail(message, 502);
  }
  const { prompt, direction } = parseDirection(response?.text, asset.version);
  return Object.freeze({ model, asset: promptIdentity(asset), requestId: response.requestId ?? null,
    usageCost: response.usageCost ?? null, prompt, promptSha256: sha256(prompt), direction });
}
