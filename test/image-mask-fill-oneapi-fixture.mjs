/**
 * [INPUT]: 依赖 sharp 和工作台的 OneAPI 局部重绘默认模型
 * [OUTPUT]: 提供合成图片、默认模型目录、遮罩请求和 OneAPI 客户端替身
 * [POS]: test 的共用夹具，被 OneAPI 服务与路由测试使用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import sharp from "sharp";
import { MASK_FILL_ONEAPI_MODEL } from "../src/image-mask-fill-oneapi.mjs";

export const descriptor = bytes => ({ dataUrl: `data:image/png;base64,${bytes.toString("base64")}`, name: "synthetic.png", type: "image/png", size: bytes.length });
export const picture = (width, height, background) => sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
export const catalog = async () => [{ id: MASK_FILL_ONEAPI_MODEL.id }];
export async function fixture(width = 96, height = 64, extra = {}) {
  const source = await picture(width, height, "#204060");
  const mask = await sharp({ create: { width, height, channels: 3, background: "#000" } })
    .composite([{ input: await picture(Math.floor(width / 3), Math.floor(height / 3), "#fff"), left: Math.floor(width / 3), top: Math.floor(height / 3) }]).png().toBuffer();
  return { maskFillModel: "gptImage25Sunburst", maskFillMode: "prompt", maskExpand: 0,
    prompt: "Replace the masked object with a red chair.", referenceImages: [descriptor(source)], maskImage: descriptor(mask), ...extra };
}
export function clientFixture({ mismatch = false, error = null, format = "png" } = {}) {
  const requests = [], results = [], syncRequests = [], asyncRequests = [];
  const edit = async (request, asynchronous, onSubmitted = () => {}) => {
    requests.push(request);
    (asynchronous ? asyncRequests : syncRequests).push(request);
    if (error) throw error;
    if (asynchronous) await onSubmitted({ id: "resp_mask_synthetic", status: "queued" });
    const [width, height] = request.size.split("x").map(Number);
    const png = await picture(mismatch ? width - 16 : width, height, "#ee3322");
    const bytes = format === "png" ? png : await sharp(png).toFormat(format).toBuffer();
    results.push(bytes);
    return { images: [{ url: descriptor(bytes).dataUrl }], outputFormat: "png",
      transport: asynchronous ? "responses-background" : "images-edits-fixture", requestId: asynchronous ? "resp_mask_synthetic" : "req-mask-synthetic",
      usageCost: { amount: 0.0123, currency: "USD", source: "fixture" } };
  };
  return { requests, results, syncRequests, asyncRequests,
    editImage: request => edit(request, false), editImageAsync: (request, { onSubmitted } = {}) => edit(request, true, onSubmitted) };
}
