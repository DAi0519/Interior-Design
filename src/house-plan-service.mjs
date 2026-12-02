/**
 * [INPUT]: 依赖飞书布局资产、视觉Agent目录、原图准入、共享空间标注SVG、单张图片执行原语和有界批执行器
 * [OUTPUT]: 提供标注图冻结、飞书版本目录、一次布局分析后的1–4张出图及逐图回执，兼容旧单图任务，成功结果含实际送模提示词
 * [POS]: src 的独立户型平面布局编排，默认GPT2.5，不改变实验室四动作
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import sharp from 'sharp';
import { housePlanAnnotationSvg } from '../public/house-plan-annotation.js';
import { checkAgentModelAvailability } from './agent-model-config.mjs';
import { readFloorPlanConfig, normalizeFloorPlanReferenceImage, generateFloorPlanImage, FLOOR_PLAN_GPT_MODEL_KEYS, FLOOR_PLAN_MODEL_KEY, FLOOR_PLAN_REFERENCE_BASE64_BUDGET } from './floor-plan-service.mjs';
import { decodeImageDataUrl, fitImageDataUrlForRequest } from './image-artifact.mjs';
import { getHousePlanPrompt, listHousePlanPrompts, housePlanHash, housePlanError as fail, parseHousePlanOutput } from './house-plan-prompt.mjs';
import { runGenerationJobBatch } from './generation-jobs.mjs';
export const HOUSE_PLAN_WORKFLOW = '2026-11-09.house-plan.2';
const HOUSE_PLAN_AGENT_MAX_OUTPUT_TOKENS = 16_384;
const IMAGE_COUNTS = Object.freeze([1, 2, 3, 4]);
const annotationLegend = '图中橙色框为主卧，蓝色框为其他指定空间，同色底白字为名称。框和标签仅为位置提示，不是墙体或家具，最终布局图不保留这些辅助标记。';
const identity = ({ code, name, version, sha256, source, tableUrl }) => ({ code, name, version, sha256, source, tableUrl });
const receipt = response => ({ requestId: typeof response?.requestId === 'string' ? response.requestId.slice(0, 160) : null,
  usageCost: Object.fromEntries(Object.entries(response?.usageCost || {}).filter(([key, value]) =>
    ['cost', 'costUsd', 'nativeAmount', 'exchangeRate'].includes(key) && typeof value === 'number' && Number.isFinite(value) && value >= 0)) });
export const housePlanTaskTotal = input => IMAGE_COUNTS.includes(input.imageCount) ? input.imageCount : 1;
export function validateHousePlanAnnotations(value) {
  if (!Array.isArray(value) || !value.length || value.length > 20) throw fail('请框选主卧，可选标注最多19个其他空间');
  const result = value.map((item, index) => {
    if (!item || typeof item !== 'object' || Object.keys(item).sort().join() !== 'height,label,width,x,y'
      || typeof item.label !== 'string' || !item.label.trim() || item.label.length > 40 || /[\u0000-\u001f\u007f]/.test(item.label)
      || ['x','y','width','height'].some(key => typeof item[key] !== 'number' || !Number.isFinite(item[key]))
      || item.x < 0 || item.y < 0 || item.width < .005 || item.height < .005
      || item.x + item.width > 1.000001 || item.y + item.height > 1.000001) throw fail('空间标注范围或名称无效');
    if (index === 0 && item.label !== '主卧') throw fail('第一个标注必须是主卧');
    return { label: item.label, x: item.x, y: item.y, width: item.width, height: item.height };
  });
  if (result.slice(1).some(item => item.label === '主卧')) throw fail('只能指定一个主卧');
  return result;
}
export async function readHousePlanConfig({ getModels, getPrompt = getHousePlanPrompt } = {}) {
  const [base, assets, agents] = await Promise.allSettled([
    readFloorPlanConfig({ getModels, readPromptConfig: async () => ({ available: true, published: true }) }),
    getPrompt === getHousePlanPrompt ? listHousePlanPrompts() : getPrompt().then(asset => [asset]), getModels({ forceRefresh: true })]);
  const models = base.status === 'fulfilled' ? base.value.layoutModels : [];
  const agentModels = agents.status === 'fulfilled' ? checkAgentModelAvailability(agents.value).filter(model => model.selectable)
    .map(({ key, id, label }) => ({ key, id, label })) : [];
  const reason = assets.status === 'rejected' ? assets.reason.message : !models.some(model => model.available)
    ? '当前Key没有可用生图模型' : !agentModels.length ? '当前Key没有可用视觉Agent模型' : null;
  return { featureMode: 'housePlanLayout', workflowVersion: HOUSE_PLAN_WORKFLOW, available: !reason, reason, batch: { imageCounts: IMAGE_COUNTS },
    layoutModels: models, defaultModel: FLOOR_PLAN_MODEL_KEY, agentModels,
    defaultAgentModel: agentModels.find(model => model.key === 'gemini3pro')?.key || agentModels[0]?.key || null,
    promptVersionSelection: true,
    promptVersions: assets.status === 'fulfilled' ? assets.value.map(identity) : [],
    prompt: assets.status === 'fulfilled' ? identity(assets.value[0]) : null };
}
async function checkModels(input, getModels) {
  const config = await readHousePlanConfig({ getModels, getPrompt: async () => input.prompt });
  const model = config.layoutModels.find(model => model.key === input.modelKey && model.available);
  const agent = config.agentModels.find(model => model.key === input.agentModelKey);
  if (!model || !agent) throw fail('所选生图或Agent模型不可用，请刷新后重新选择', 409);
  return { model, agent };
}
export async function prepareHousePlanInput(input, { getModels, getPrompt = getHousePlanPrompt } = {}) {
  const allowed = ['action','referenceImage','annotations','userRequirements','modelKey','agentModelKey','promptVersion','promptSha256','imageCount'];
  if (!input || input.action !== 'layout' || Object.keys(input).some(key => !allowed.includes(key))) throw fail('户型平面布局请求字段无效');
  if (input.imageCount !== undefined && !IMAGE_COUNTS.includes(input.imageCount)) throw fail('户型平面布局每次可生成1至4张图片');
  const annotations = validateHousePlanAnnotations(input.annotations);
  const userRequirements = input.userRequirements ?? '';
  if (typeof userRequirements !== 'string' || userRequirements.length > 4000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(userRequirements)) throw fail('特殊需求最多4000字');
  if (!Number.isSafeInteger(input.promptVersion) || input.promptVersion < 1 || !/^[a-f0-9]{64}$/.test(input.promptSha256 || '')) throw fail('请刷新Prompt配置');
  const prompt = await getPrompt({ version: input.promptVersion, expectedSha256: input.promptSha256 });
  const fields = { action: 'layout', modelKey: input.modelKey || FLOOR_PLAN_MODEL_KEY, agentModelKey: input.agentModelKey,
    annotations, userRequirements, prompt, imageCount: housePlanTaskTotal(input) };
  const { model, agent } = await checkModels(fields, getModels);
  const reference = await normalizeFloorPlanReferenceImage(input.referenceImage);
  // --- 标注烧入唯一送模图；压缩完成后冻结，Agent、生图及归档使用完全相同的字节。 ---
  const overlay = housePlanAnnotationSvg(annotations, reference.source.width, reference.source.height);
  const annotated = await sharp(decodeImageDataUrl(reference.imageUrl)).composite([{ input: Buffer.from(overlay) }]).png().toBuffer();
  reference.imageUrl = await fitImageDataUrlForRequest(`data:image/png;base64,${annotated.toString('base64')}`,
    FLOOR_PLAN_GPT_MODEL_KEYS.includes(fields.modelKey) ? { maxBase64Bytes: FLOOR_PLAN_REFERENCE_BASE64_BUDGET } : undefined);
  const bytes = decodeImageDataUrl(reference.imageUrl), metadata = await sharp(bytes).metadata();
  reference.source = { ...reference.source, submittedRole: 'space-annotated-plan', submittedSha256: housePlanHash(bytes), submittedFormat: metadata.format,
    submittedWidth: metadata.width, submittedHeight: metadata.height };
  return { ...fields, ...reference, model, agent, defaults: model.defaults };
}
function housePlanExecutionError(error) {
  return error.floorPlanSafe ? error : error.code === 'incomplete_prompt'
    ? fail('布局Agent输出被截断，未调用生图模型；请手动重试或更换分析模型', 502)
    : fail('户型布局任务未完成，请检查原任务；不会自动重试', 502);
}

async function renderHousePlanImage(input, common, { client, prompt, onProgress, assertConnection, agentReceipt, startedAt }) {
  assertConnection();
  const result = await generateFloorPlanImage(input, { client, prompt, onProgress });
  const bytes = decodeImageDataUrl(result.url), metadata = await sharp(bytes).metadata();
  const image = { url: result.url, width: metadata.width, height: metadata.height, type: 'image/png', sha256: housePlanHash(bytes) };
  return { ...common, image, receipts: { ...(agentReceipt ? { agent: agentReceipt } : {}), image: receipt(result.response) },
    actual: { ...result.actual, agentOutputContract: 'final-prompt-text-or-json-v1' }, durationMs: Date.now() - startedAt };
}

export async function executeHousePlan(input, { client, getModels, getPrompt = getHousePlanPrompt, onProgress = () => {},
  onCompiledPrompt = () => {}, assertConnection = () => {} } = {}) {
  const asset = await getPrompt({ version: input.prompt.version, expectedSha256: input.prompt.sha256 });
  if (asset.source !== input.prompt.source) throw fail('布局资产来源已变化，请刷新', 409);
  const { model, agent } = await checkModels(input, getModels);
  if (model.id !== input.model.id || agent.id !== input.agent.id) throw fail('模型身份已变更，请刷新', 409);
  const imageMethod = FLOOR_PLAN_GPT_MODEL_KEYS.includes(input.modelKey) ? "editImageAsync" : "generateImage";
  if (typeof client?.generatePrompt !== "function" || typeof client?.[imageMethod] !== "function") throw fail("布局模型连接未就绪", 409);
  const startedAt = Date.now();
  let agentResponse;
  try {
    assertConnection();
    onProgress({ message: 'Prompt Agent 正在分析户型、主卧和功能分配…' });
    agentResponse = await client.generatePrompt({ maxOutputTokens: HOUSE_PLAN_AGENT_MAX_OUTPUT_TOKENS, requireCompleteOutput: true, model: agent.id, imageUrl: input.imageUrl, systemPrompt: asset.prompt,
      userPrompt: JSON.stringify({ ...(input.userRequirements.trim() ? { user_requirements: input.userRequirements } : {}),
        annotations: input.annotations, coordinate_system: 'normalized_0_1_top_left_origin',
        annotation_legend: annotationLegend,
        ...(!input.userRequirements.trim() ? { default_requirements: '普通家庭默认布局，按系统提示词中的默认规则执行' } : {}),
        output_contract: {
          stage: '当前仅进行文字布局分析，尚未生图；系统随后会调用图像模型。',
          format: '遵循系统提示词，输出可直接用于生图的完整布局提示词，包含当前户型的具体方案和全部出图约束。',
          unresolvable: '如果无法识别有效户型，只输出UNRESOLVABLE_LAYOUT及简短原因，不编造方案。'
        } }) });
    const plan = parseHousePlanOutput(agentResponse.text);
    // --- 用户原文置前；生图使用Agent产出的完整正文，不把“只输出提示词”等Agent工作指令再送给生图模型。 ---
    const finalPrompt = [input.userRequirements.trim() ? input.userRequirements : null,
      plan.layout_prompt, JSON.stringify({ annotations: input.annotations, annotation_legend: annotationLegend })].filter(Boolean).join('\n\n');
    onCompiledPrompt(finalPrompt);
    const refreshed = await checkModels(input, getModels);
    if (refreshed.model.id !== model.id || refreshed.agent.id !== agent.id) throw fail('模型身份已变更，请刷新', 409);
    const refreshedAsset = await getPrompt({ version: input.prompt.version, expectedSha256: input.prompt.sha256 });
    if (refreshedAsset.source !== asset.source) throw fail('布局资产来源已变化，请刷新', 409);
    onProgress({ message: '布局方案已整理，正在生成平面布局图…' });
    const common = { action: 'layout', featureMode: 'housePlanLayout', workflowVersion: HOUSE_PLAN_WORKFLOW,
      model: { key: model.key, id: model.id, label: model.label }, agent, source: input.source,
      annotations: input.annotations, userRequirements: input.userRequirements, plan, prompt: identity(asset),
      compiledPrompt: finalPrompt, compiledPromptSha256: housePlanHash(finalPrompt) };
    const imageOptions = { client, prompt: finalPrompt, assertConnection, startedAt };
    const agentReceipt = receipt(agentResponse);
    const imageCount = housePlanTaskTotal(input);
    if (imageCount === 1) return await renderHousePlanImage(input, common, { ...imageOptions, onProgress, agentReceipt });
    const outcomes = await runGenerationJobBatch({ items: Array.from({ length: imageCount }, () => common.model), onProgress,
      execute: async (model, index) => {
        try {
          const result = await renderHousePlanImage(input, common, imageOptions);
          return { model, index: index + 1, status: 'success', result };
        } catch (error) {
          return { model, index: index + 1, status: 'failed', result: null, error: housePlanExecutionError(error).message,
            receipt: receipt(error.floorPlanDiagnostic || error) };
        }
      },
    });
    return { ...common, imageCount, items: outcomes.map(outcome => outcome.value),
      receipts: { agent: agentReceipt }, durationMs: Date.now() - startedAt };
  } catch (error) {
    const safe = housePlanExecutionError(error);
    safe.floorPlanDiagnostic = { agent: receipt(agentResponse || error), ...(error.floorPlanDiagnostic ? { image: error.floorPlanDiagnostic } : {}) };
    throw safe;
  }
}
