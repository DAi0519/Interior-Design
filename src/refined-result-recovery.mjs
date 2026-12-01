/**
 * [INPUT]: 依赖精模生成回执、服务器同步记录、飞书归档字段与参考图内容校验
 * [OUTPUT]: 只读恢复历史纯词精模任务的已校验主图、用户要求、最终提示词和冻结光影身份
 * [POS]: src 的主工作台精模回执恢复层，复用已成功同步的原任务归档
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { referenceImageMime } from "../public/reference-image-format.js";
import { readImageDimensions } from "./image-dimensions.mjs";
import { runLarkCli } from "./lark-cli.mjs";
import { LARK_SYNC_CONFIG, readVerifiedArchiveRecord } from "./lark-sync.mjs";
import { MODEL_CONFIGS } from "./model-config.mjs";
import { GENERATION_REFERENCE_IMAGE_POLICY } from "./reference-image.mjs";

const SOURCE_FIELDS = ["fileName", "mimeType", "size", "width", "height", "sha256"];
const SHA256 = /^[a-f0-9]{64}$/;

function textCell(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(textCell).join("");
  return value?.text ?? value?.name ?? value?.value ?? "";
}

function promptOnlyPreset(lighting) {
  if (lighting?.mode !== "preset" || lighting.execution !== "prompt-only"
    || lighting.imageRoles?.source !== 1 || lighting.imageRoles.atmosphere !== undefined
    || lighting.digestScope !== "source-original" || typeof lighting.presetId !== "string" || !lighting.presetId
    || !Number.isSafeInteger(lighting.version) || lighting.version < 1 || !SHA256.test(lighting.sha256 || "")) return null;
  const { mode, execution, presetId, version, sha256 } = lighting;
  return { mode, execution, presetId, version, sha256 };
}

function verifiedSource(archive, snapshot) {
  if (!archive || !snapshot || SOURCE_FIELDS.some(field => archive[field] !== snapshot[field])) return null;
  if (!SHA256.test(archive.sha256 || "") || !GENERATION_REFERENCE_IMAGE_POLICY.accept.includes(archive.mimeType)
    || typeof archive.fileName !== "string" || !archive.fileName
    || ![archive.width, archive.height, archive.size].every(value => Number.isSafeInteger(value) && value > 0)
    || archive.size > GENERATION_REFERENCE_IMAGE_POLICY.maxTotalBytes) return null;
  return archive;
}

async function readCandidate(outcome, syncFor, config, run) {
  const result = outcome?.value;
  const generationId = result?.sync?.generationId;
  const preset = promptOnlyPreset(result?.refinedLighting);
  const model = Object.hasOwn(MODEL_CONFIGS, outcome?.item?.key) ? MODEL_CONFIGS[outcome.item.key] : null;
  if (outcome?.status !== "fulfilled" || !result?.images?.[0]?.url || !generationId || !preset
    || !model || result.request?.model !== model.id || result.request.referenceImageCount !== 1) return null;

  try {
    const sync = await syncFor(generationId);
    if (sync?.status !== "success" || sync.generationId !== generationId || !/^rec[A-Za-z0-9]+$/.test(sync.recordId || "")) return null;
    const fields = await readVerifiedArchiveRecord(config, sync.recordId, run, "精模");
    if (textCell(fields["功能"]) !== "精模渲染" || textCell(fields["状态"]) !== "成功"
      || textCell(fields["生图模型"]) !== model.label) return null;
    const parameters = JSON.parse(textCell(fields["生成参数"]));
    const workflow = parameters.workflow;
    if (workflow?.feature !== "refined-model-rendering" || workflow.generationId !== generationId
      || parameters.referenceImageCount !== 1 || workflow.promptCode !== result.prompt?.code
      || !Number.isSafeInteger(workflow.promptVersion) || workflow.promptVersion < 1
      || workflow.promptVersion !== result.prompt?.version) return null;
    const archivedPreset = promptOnlyPreset(workflow.refinedLighting);
    const identity = verifiedSource(workflow.refinedLighting?.source, result.refinedLighting.source);
    const attachments = fields["参考图"];
    const fileToken = attachments?.[0]?.file_token;
    if (!archivedPreset || Object.keys(preset).some(key => preset[key] !== archivedPreset[key]) || !identity
      || !Array.isArray(attachments) || attachments.length !== 1 || fields["风格参考图"]?.length
      || typeof fileToken !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(fileToken)) return null;
    const finalPrompt = textCell(fields["最终 Prompt"]);
    const sourcePrompt = textCell(fields["原始 Prompt"]);
    if (typeof finalPrompt !== "string" || !finalPrompt.trim() || typeof sourcePrompt !== "string"
      || Boolean(sourcePrompt) !== workflow.customPromptUsed
      || (result.finalPrompt && result.finalPrompt !== finalPrompt)) return null;
    return { identity, fileToken, recordId: sync.recordId,
      entry: { generationId, sourcePrompt, finalPrompt, refinedLighting: preset, promptVersion: workflow.promptVersion } };
  } catch {
    return null;
  }
}

async function downloadSource({ identity, recordId, fileToken }, directory, config, run) {
  const filename = "source.bin";
  const path = join(directory, filename);
  try {
    await run(config, ["base", "+record-download-attachment", "--as", "user", "--base-token", config.baseToken,
      "--table-id", config.tableId, "--record-id", recordId, "--file-token", fileToken,
      "--output", filename, "--format", "json"], { cwd: directory });
    const metadata = await stat(path);
    if (!metadata.isFile() || metadata.size !== identity.size) return null;
    const bytes = await readFile(path);
    if (referenceImageMime(bytes) !== identity.mimeType
      || createHash("sha256").update(bytes).digest("hex") !== identity.sha256) return null;
    const dimensions = readImageDimensions(bytes, identity.mimeType);
    if (dimensions?.width !== identity.width || dimensions.height !== identity.height) return null;
    return { dataUrl: `data:${identity.mimeType};base64,${bytes.toString("base64")}`, name: identity.fileName,
      size: metadata.size, type: identity.mimeType, width: dimensions.width, height: dimensions.height };
  } catch {
    return null;
  } finally {
    await rm(path, { force: true });
  }
}

export async function recoverRefinedResults({ outcomes, syncFor, config = LARK_SYNC_CONFIG, run = runLarkCli }) {
  const candidates = (await Promise.all(outcomes.map(outcome => readCandidate(outcome, syncFor, config, run)))).filter(Boolean);
  if (new Set(candidates.map(({ identity }) => identity.sha256)).size !== 1) return { source: null, entries: [] };
  const directory = await mkdtemp(join(tmpdir(), "canvas-refined-recovery-"));
  try {
    // -------- 同一份原图按摘要复用；附件不可用时尝试该批次另一条已验证记录 --------
    for (const candidate of candidates) {
      const source = await downloadSource(candidate, directory, config, run);
      if (source) return { source, entries: candidates.map(({ entry }) => entry) };
    }
    return { source: null, entries: [] };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
