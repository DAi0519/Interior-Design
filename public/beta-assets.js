/**
 * [INPUT]: 依赖 Beta Run 输入中的图像引用、样本 ID 与当前功能
 * [OUTPUT]: 提供批次传输体积预检，并分别去重共享主图、风格图、活动光影图及逐样本编辑遮罩/参考图，已有飞书样本只保留样本 ID
 * [POS]: public 的 Beta 批次传输边界，防止样本原图随整批请求重复提交
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

const MAX_BATCH_JSON_BYTES = 30 * 1024 * 1024;

export function checkBetaBatchPayload(payload) {
  if (payload.featureMode === "imageMaskFill" && new Blob([JSON.stringify(payload)]).size > MAX_BATCH_JSON_BYTES) {
    throw new Error("本批编辑素材超过 30MB，请缩小参考图或分批提交");
  }
  return payload;
}

export function packBatchAssets(items, featureMode) {
  const assets = {};
  const editAssetsByDataUrl = new Map();
  let editAssetCount = 0;
  function editAssetKey(image) {
    if (!image?.dataUrl) return null;
    const names = editAssetsByDataUrl.get(image.dataUrl) ?? new Map();
    const existing = names.get(image.name);
    if (existing) return existing;
    const key = `edit-asset-${++editAssetCount}`;
    names.set(image.name, key);
    editAssetsByDataUrl.set(image.dataUrl, names);
    assets[key] = [image];
    return key;
  }
  const packedItems = items.map((item) => {
    const input = { ...item.input };
    const referenceAssetKey = featureMode === "free" && input.referenceImages?.length
      ? "shared-source"
      : null;
    const styleReferenceAssetKey = input.styleReferenceImages?.length
      ? "shared-style"
      : null;
    const lightingReferenceAssetKey = featureMode === "refinedModel" && input.refinedLighting?.mode === "reference"
      && input.lightingReferenceImages?.length ? "shared-lighting" : null;
    if (referenceAssetKey && !assets[referenceAssetKey]) {
      assets[referenceAssetKey] = input.referenceImages;
    }
    if (styleReferenceAssetKey && !assets[styleReferenceAssetKey]) {
      assets[styleReferenceAssetKey] = input.styleReferenceImages;
    }
    if (lightingReferenceAssetKey && !assets[lightingReferenceAssetKey]) {
      assets[lightingReferenceAssetKey] = input.lightingReferenceImages;
    }
    delete input.referenceImages;
    delete input.styleReferenceImages;
    delete input.lightingReferenceImages;
    const maskImageAssetKey = featureMode === "imageMaskFill" ? editAssetKey(input.maskImage) : null;
    const fillReferenceAssetKey = featureMode === "imageMaskFill" ? editAssetKey(input.fillReferenceImage) : null;
    if (maskImageAssetKey) delete input.maskImage;
    if (fillReferenceAssetKey) delete input.fillReferenceImage;
    return {
      ...item,
      input,
      ...(referenceAssetKey ? { referenceAssetKey } : {}),
      ...(styleReferenceAssetKey ? { styleReferenceAssetKey } : {}),
      ...(lightingReferenceAssetKey ? { lightingReferenceAssetKey } : {}),
      ...(maskImageAssetKey ? { maskImageAssetKey } : {}),
      ...(fillReferenceAssetKey ? { fillReferenceAssetKey } : {}),
    };
  });
  return { assets, items: packedItems };
}
