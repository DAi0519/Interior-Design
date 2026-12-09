/**
 * [INPUT]: 依赖 Beta 样本 ID、原图版本、设置附件元数据和 Beta 样本二次编辑设置 API
 * [OUTPUT]: 限流读取并按版本缓存逐样本各编辑方式，按预期版本保存，并还原共享遮罩与参考图
 * [POS]: public 的持久化适配层，供批量二次编辑控制器恢复样本配置与组装 Run
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const MAX_PENDING_READS = 3;
const unconfigured = { phase: "ready", settings: null, revision: null, byMode: {} };

function identity(setId, sample) {
  return JSON.stringify([setId, sample.sampleId, sample.previewUrl]);
}

function settingsPath(setId, sample) {
  return `/api/beta/sample-sets/${encodeURIComponent(setId)}/samples/${encodeURIComponent(sample.sampleId)}/mask-fill-settings`;
}

function readSnapshot(value) {
  if (value?.settings === null && value.revision === null) return unconfigured;
  if (!value?.settings || typeof value.revision !== "string" || !value.revision) {
    throw new Error("样本编辑设置响应无效");
  }
  const { settings, revision } = value;
  const byMode = Object.fromEntries([...Object.values(settings.savedByMode || {}), settings].map(snapshot => [
    snapshot.draft.selectedMode, { draft: snapshot.draft, sha256: snapshot.sha256, input: restoredBetaMaskFillInputs(snapshot)[0] },
  ]));
  return { phase: "ready", settings, revision, byMode };
}

export function suggestedBetaMaskFillMode(entries, modes) {
  const count = mode => entries.reduce((total, entry) => total + Number(Boolean(entry.byMode?.[mode]?.input)), 0);
  return modes.reduce((best, mode) => count(mode) > count(best) ? mode : best, modes[0]);
}

export function restoredBetaMaskFillInputs(settings) {
  if (!settings) return [];
  const { maskImage, fillReferenceImage = settings.draft?.references?.[0] } = settings.assets || {};
  return settings.inputs.map(input => ({
    ...input,
    ...(maskImage && input.maskFillMode !== "annotations" ? { maskImage } : {}),
    ...(fillReferenceImage && input.maskFillMode === "reference" ? { fillReferenceImage } : {}),
  }));
}

export function createBetaMaskFillSettingsStore({ api, onChange }) {
  const records = new Map();
  const queue = [];
  let activeReads = 0;
  let activeSetId;

  function activate(setId) {
    if (setId === activeSetId) return;
    activeSetId = setId;
    for (const record of records.values()) record.cancel?.();
    records.clear();
    queue.length = 0;
  }

  function cached(setId, sample) {
    const entry = records.get(identity(setId, sample));
    return entry?.hint === (sample.maskFillSettings?.revision ?? null) ? entry : undefined;
  }

  function commit(setId, sample, result) {
    sample.maskFillSettings = result.settings ? {
      revision: result.revision,
      modelKeys: result.settings.inputs.map(input => input.maskFillModel),
    } : null;
    const record = { ...result, hint: result.revision };
    records.set(identity(setId, sample), record);
    return record;
  }

  function drain() {
    while (activeReads < MAX_PENDING_READS && queue.length) {
      activeReads += 1;
      queue.shift()().finally(() => { activeReads -= 1; drain(); });
    }
  }

  function enqueue(setId, sample, { priority = false, refresh = false, retry = false } = {}) {
    activate(setId);
    const key = identity(setId, sample);
    const current = cached(setId, sample);
    if (current?.phase === "loading") {
      const index = queue.indexOf(current.start);
      if (priority && index > 0) queue.unshift(...queue.splice(index, 1));
      return current;
    }
    if (!refresh && current && (current.phase !== "error" || !retry)) return current;
    const hint = sample.maskFillSettings?.revision ?? null;
    if (!hint && !refresh) return unconfigured;
    const record = { phase: "loading", hint };
    const controller = new AbortController();
    record.pending = new Promise(resolve => {
      record.cancel = () => {
        controller.abort();
        resolve({ phase: "error", error: new Error("已切换样本集") });
      };
      record.start = async () => {
        let result;
        try { result = readSnapshot(await api(settingsPath(setId, sample), { signal: controller.signal })); }
        catch (error) { result = { phase: "error", error, hint }; }
        if (records.get(key) === record) {
          if (result.phase === "ready") commit(setId, sample, result);
          else records.set(key, result);
          onChange();
        }
        resolve(result);
      };
    });
    records.set(key, record);
    if (priority) queue.unshift(record.start);
    else queue.push(record.start);
    drain();
    return record;
  }

  return {
    activate,
    status(setId, sample) { return enqueue(setId, sample); },
    async load(setId, sample, options) {
      const record = enqueue(setId, sample, { priority: true, retry: true, ...options });
      const result = await (record.pending || record);
      if (result.phase === "error") throw result.error;
      return result;
    },
    async save(setId, sample, settings, expectedRevision) {
      const response = await api(settingsPath(setId, sample), {
        method: "PUT", body: JSON.stringify({ settings, expectedRevision }),
      });
      const result = readSnapshot(response);
      if (!result.settings) throw new Error("服务器未返回已保存的编辑设置");
      return commit(setId, sample, result);
    },
  };
}
