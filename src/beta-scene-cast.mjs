/**
 * [INPUT]: 依赖添加人物/宠物服务及 Beta 经样本集解析的场景原件
 * [OUTPUT]: 提供批次角色设置冻结、模型准入、逐图执行计划，并投影原始角色参考附件
 * [POS]: src 的批量人物/宠物适配器，复用主工作台的生图协议
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { assertSceneCastModelAccess, executeSceneCast, prepareSceneCastSharedInput,
  prepareSceneCastSourceInput, readSceneCastConfig, sceneCastModelOptions, SCENE_CAST_FEATURE } from "./scene-cast-service.mjs";

const SHARED_FIELDS = ["cast", "requirements", "referenceImages"];
const ITEM_FIELDS = ["featureMode", "modelKey", "ratio", "resolution", "quality"];
const ASYNC_TERMINAL_ERRORS = new Set(["async_failed", "async_cancelled", "async_incomplete"]);
const UNKNOWN_SUBMISSION_ERRORS = new Set(["async_response_id", "timeout"]);
const invalid = message => Object.assign(new Error(message), { statusCode: 400, retryable: false });

function sceneCastRecoveryError(error, responseId = error?.responseId) {
  if (ASYNC_TERMINAL_ERRORS.has(error?.code)) return null;
  if (!responseId && !UNKNOWN_SUBMISSION_ERRORS.has(error?.code)) return null;
  const message = `上游任务可能已提交，请先核对结果${responseId ? `（上游 ID：${responseId}）` : ""}`;
  return Object.assign(new Error(message, { cause: error }), { statusCode: 409, retryable: false, code: "scene_cast_dispatch_unknown" });
}

export function normalizeBetaSceneCastItem(input) {
  if (Array.isArray(input) || Object.keys(input).some(key => !ITEM_FIELDS.includes(key))
    || (input.featureMode !== undefined && input.featureMode !== SCENE_CAST_FEATURE)) {
    throw invalid("添加人物/宠物的参考图和角色设置由整批共用，每个 Run 只接受出图配置");
  }
  if (typeof input.resolution !== "string" || typeof input.ratio !== "string") {
    throw invalid("请选择整批画幅和分辨率");
  }
  const { modelKey, model, ratio, resolution, quality } = sceneCastModelOptions(input, input.modelKey);
  return { modelLabel: model.label, input: { featureMode: SCENE_CAST_FEATURE, modelKey, ratio, resolution, quality } };
}

export function createBetaSceneCastService({ getClient }) {
  return {
    async config() {
      const { models, defaultModelKey, maxSubjects, maxDescriptionLength, imagePolicy } = await readSceneCastConfig();
      return { modelKeys: models.map(model => model.key), defaultModelKey, maxSubjects, maxDescriptionLength, imagePolicy };
    },
    async freeze(input) {
      if (!input || typeof input !== "object" || Array.isArray(input)
        || Object.keys(input).some(key => !SHARED_FIELDS.includes(key)) || !input.cast) {
        throw invalid("请配置整批共用的人物/宠物及参考图");
      }
      const shared = await prepareSceneCastSharedInput(input, { keepOriginalReferences: true });
      const { workflow } = await readSceneCastConfig();
      const references = shared.references.map(({ url, originalUrl, ...receipt }, index) => ({ ...receipt, imageIndex: index + 2 }));
      const attachments = shared.references.map(({ fileName, mimeType, originalSizeBytes, originalUrl }) => ({
        name: fileName, type: mimeType, size: originalSizeBytes, dataUrl: originalUrl,
      }));
      return { shared, attachments, snapshot: { cast: shared.cast, requirements: shared.requirements,
        references, workflowVersion: workflow.version } };
    },
    async authorize(items) {
      const selected = new Map(items.map(({ input }) => [input.modelKey, sceneCastModelOptions(input, input.modelKey)]));
      const client = getClient();
      await assertSceneCastModelAccess(client, ...selected.values());
      return client;
    },
    async prepare(item, frozen) {
      const [sourceImage] = item.input.referenceImages || [];
      if (!sourceImage) throw invalid("每个添加人物/宠物样本需要一张场景原图");
      const model = sceneCastModelOptions(item.input, item.input.modelKey);
      const [prepared] = await prepareSceneCastSourceInput({ sourceImage }, frozen.shared, [model]);
      return prepared;
    },
    archiveItem(item, { attachments }) {
      return { ...item, input: { ...item.input, sceneCastReferenceImages: attachments } };
    },
    async execute(prepared, client) {
      let responseId;
      try {
        return await executeSceneCast(prepared, { client, onProgress: event => { responseId ||= event.upstreamResponseId; } });
      } catch (error) {
        throw sceneCastRecoveryError(error, responseId) || error;
      }
    },
  };
}
