/**
 * [INPUT]: 依赖 image-artifact 的请求图片体积收敛、image-dimensions 的图片头识别、model-config 的思考强度准入、oneapi-image-async 的后台提交/轮询、undici Agent 与取消信号，接收公司 API Key 和可选的本机模型供应商路由
 * [OUTPUT]: 对外提供按额度/目录/提示词/出图/分析/评审/风格反推独立限时的 OneAPI 客户端、主动取消、Prompt Agent 单/双图及可选原文输出、输出预算与完整性校验、空或截断回复的已知费用回执、请求侧图片压缩或保留经预检的送模字节、内联回包实测宽高和格式、可选complexity图生图、透明PNG遮罩编辑、图片/PDF评审及阶段脱敏诊断
 * [POS]: src 的外部服务边界，Claude 双图评分走 Chat Completions，分析/多模态及无mask异步编辑走 Responses，文生图与透明遮罩编辑走 Images generations/edits，并集中记录不含 Key/Prompt/图片正文的失败诊断
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { fitImageDataUrlForRequest } from "./image-artifact.mjs";
import { readImageHeader } from "./image-dimensions.mjs";
import { runAsyncImageEdit } from "./oneapi-image-async.mjs";
import { normalizeImageComplexity } from "./model-config.mjs";
import { Agent } from "undici";

const BASE_URL = "https://oneapi.qunhequnhe.com/v1";
export const ONEAPI_REQUEST_TIMEOUTS = Object.freeze({
  quota: Object.freeze({ label: "额度查询", timeoutMs: 8_000 }),
  catalog: Object.freeze({ label: "模型目录读取", timeoutMs: 30_000 }),
  prompt: Object.freeze({ label: "提示词生成", timeoutMs: 300_000 }),
  image: Object.freeze({ label: "图像生成", timeoutMs: 600_000 }),
  analysis: Object.freeze({ label: "图像分析", timeoutMs: 180_000 }),
  review: Object.freeze({ label: "图像评审", timeoutMs: 180_000 }),
  styleDna: Object.freeze({ label: "风格反推", timeoutMs: 300_000 }),
});

// -------- 仅覆盖 OneAPI 连接的默认限时，各阶段由请求计时器统一截止 --------
const ONEAPI_DISPATCHER = new Agent({ headersTimeout: 0, bodyTimeout: 0 });

function defaultDiagnosticSink(event) {
  process.stderr.write(`[OneAPI] ${JSON.stringify(event)}\n`);
}

function imageBase64Length(imageUrl) {
  const match = String(imageUrl || "").match(/^data:image\/[a-z0-9.+-]+;base64,(.+)$/is);
  return match ? Buffer.byteLength(match[1].replace(/\s/g, ""), "ascii") : null;
}

async function prepareGenerationImages(images) {
  const originalBase64Bytes = images.reduce(
    (total, image) => total + (imageBase64Length(image.image_url) || 0),
    0,
  );
  const prepared = await Promise.all(images.map(async (image) => ({
    ...image,
    image_url: await fitImageDataUrlForRequest(image.image_url),
  })));
  const sentBase64Bytes = prepared.reduce(
    (total, image) => total + (imageBase64Length(image.image_url) || 0),
    0,
  );
  const submittedReferenceImages = prepared.flatMap((image, index) => {
    if (image.image_url === images[index].image_url) return [];
    const header = inlineImageInfo(image.image_url)?.header;
    return header ? [{ ordinal: index + 1, width: header.width, height: header.height, format: header.type.slice(6) }] : [];
  });
  return { images: prepared, originalBase64Bytes, sentBase64Bytes, submittedReferenceImages };
}

export class OneApiError extends Error {
  constructor(message, statusCode = 502, code = null) {
    super(message);
    this.name = "OneApiError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

async function parseResponseBody(response) {
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return response.json();
  }
  const text = await response.text();
  return text ? { message: text } : {};
}

export function redactUpstreamMessage(value) {
  return String(value || "")
    .replace(
      /data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\r\n]+/gi,
      "[IMAGE_DATA_REDACTED]",
    )
    .replace(/[a-z0-9+/]{512,}={0,2}/gi, "[BINARY_DATA_REDACTED]")
    .slice(0, 2000);
}

function upstreamMessage(body, fallback) {
  const message =
    body?.error?.message ||
    body?.error?.detail ||
    body?.detail ||
    body?.message ||
    fallback;
  return redactUpstreamMessage(message);
}

function imageSource(entry, outputFormat) {
  if (entry.url) return entry.url;

  const encoded = entry.b64_json || entry.result || null;
  if (!encoded) return null;
  if (/^(?:https?:|data:image\/)/.test(encoded)) return encoded;
  return `data:image/${outputFormat === "jpg" ? "jpeg" : outputFormat};base64,${encoded}`;
}

function inlineImageInfo(url) {
  const prefix = /^data:image\/[a-z0-9.+-]+;base64,/i.exec(url)?.[0];
  if (!prefix) return null;
  const encoded = url.slice(prefix.length);
  const header = readImageHeader(Buffer.from(encoded, "base64"));
  return header ? { header, encoded } : null;
}

export function normalizeImages(body, outputFormat) {
  const entries = Array.isArray(body?.data)
    ? body.data
    : Array.isArray(body?.output)
      ? body.output.filter((item) => item.type === "image_generation_call")
      : [];

  return entries.flatMap(entry => {
    const url = imageSource(entry, outputFormat);
    if (!url) return [];
    const inline = inlineImageInfo(url);
    return [inline ? { url: `data:${inline.header.type};base64,${inline.encoded}`, ...inline.header } : { url }];
  });
}

export function extractResponseText(body, { preserveWhitespace = false } = {}) {
  const format = value => preserveWhitespace ? value : value.trim();
  const separator = preserveWhitespace ? "" : "\n";
  if (typeof body?.output_text === "string" && body.output_text.trim()) {
    return format(body.output_text);
  }

  const chatContent = body?.choices?.[0]?.message?.content;
  if (typeof chatContent === "string" && chatContent.trim()) {
    return format(chatContent);
  }
  if (Array.isArray(chatContent)) {
    const chatText = chatContent.map((part) => part?.text).filter(Boolean).join(separator);
    if (chatText.trim()) return format(chatText);
  }

  const parts = Array.isArray(body?.output)
    ? body.output.flatMap((item) =>
        Array.isArray(item?.content)
          ? item.content.map((content) => content?.text).filter(Boolean)
          : [],
      )
    : [];
  return format(parts.join(separator));
}

export function extractUsageCost(body) {
  const price = body?.usage?.price;
  const rawAmount = price?.payable_amount ?? price?.actual_amount;
  if (rawAmount == null) return null;
  const nativeAmount = Number(rawAmount);
  const currency = String(price?.currency || "").trim().toUpperCase();
  const exchangeRate = Number(price?.exchange_rate);
  if (!Number.isFinite(nativeAmount) || nativeAmount < 0 || !currency) return null;
  const costUsd = currency === "USD"
    ? nativeAmount
    : Number.isFinite(exchangeRate) && exchangeRate > 0
      ? nativeAmount / exchangeRate
      : null;
  return {
    cost: currency === "CNY" ? nativeAmount : null,
    costUsd,
    currency,
    exchangeRate: Number.isFinite(exchangeRate) && exchangeRate > 0 ? exchangeRate : null,
    nativeAmount,
  };
}

function responseUsage(body) {
  const usageCost = extractUsageCost(body);
  return usageCost ? { usageCost, ...usageCost } : {};
}

function imageGenerationResult(body, generationRequest, transport) {
  const images = normalizeImages(body, generationRequest.output_format);
  if (images.length === 0) {
    throw new OneApiError("API 已响应，但没有返回可展示的图片", 502, "empty_image");
  }
  return {
    ...responseUsage(body),
    created: body.created_at || body.created || null,
    images,
    outputFormat: images.every(({ type }) => type && type === images[0].type)
      ? images[0].type.slice(6) : body.output_format || generationRequest.output_format,
    quality: generationRequest.quality || null,
    requestId: body.id || null,
    transport,
  };
}

export function buildResponseImageRequest(generationRequest) {
  const images = Array.isArray(generationRequest.images)
    ? generationRequest.images
    : [];
  if (images.length === 0) {
    throw new TypeError("Responses 图生图请求至少需要一张参考图");
  }
  const imageFormat =
    generationRequest.output_format === "jpeg"
      ? "jpg"
      : generationRequest.output_format;
  if (!["jpg", "png"].includes(imageFormat)) {
    throw new OneApiError("图生图目前仅支持 PNG 或 JPEG", 400, "image_format");
  }
  const imageTool = {
    image_format: imageFormat,
    n: generationRequest.n || 1,
    response_format: generationRequest.response_format || "url",
    size: generationRequest.size,
    type: "image_generation",
  };
  if (generationRequest.quality) {
    imageTool.quality = generationRequest.quality;
  }
  const complexity = normalizeImageComplexity(generationRequest.model, generationRequest.complexity);
  if (complexity !== null) imageTool.complexity = complexity;

  return {
    background: false,
    input: [
      {
        content: [
          { text: generationRequest.prompt, type: "input_text" },
          ...images.map((image) => ({
            image_url: image.image_url,
            type: "input_image",
          })),
        ],
        role: "user",
        type: "message",
      },
    ],
    model: generationRequest.model,
    tools: [imageTool],
  };
}

export function buildStyleDnaResponseRequest({
  attachments = [],
  messages,
  model,
  systemPrompt,
}) {
  const latestUserIndex = messages.findLastIndex(
    (message) => message.role === "user",
  );
  return {
    input: messages.map((message, index) => ({
      content: [
        {
          text: message.content,
          type: message.role === "assistant" ? "output_text" : "input_text",
        },
        ...(index === latestUserIndex
          ? attachments.map((attachment) =>
              attachment.kind === "file"
                ? {
                    file_data: attachment.fileData,
                    filename: attachment.fileName,
                    type: "input_file",
                  }
                : {
                    image_url: attachment.imageUrl,
                    type: "input_image",
                  },
            )
          : []),
      ],
      role: message.role,
      type: "message",
    })),
    instructions: systemPrompt,
    max_output_tokens: 4096,
    model,
  };
}

function buildImageAnalysisRequest({
  imageUrls,
  maxOutputTokens = 1024,
  model,
  systemPrompt,
  userPrompt,
}) {
  return {
    input: [
      {
        content: [
          { text: userPrompt, type: "input_text" },
          ...imageUrls.map((imageUrl) => ({
            image_url: imageUrl,
            type: "input_image",
          })),
        ],
        role: "user",
        type: "message",
      },
    ],
    instructions: systemPrompt,
    max_output_tokens: maxOutputTokens,
    model,
  };
}

export function buildSingleImageAnalysisRequest({
  imageUrl,
  model,
  systemPrompt,
  userPrompt,
}) {
  if (typeof imageUrl !== "string" || !imageUrl.trim()) {
    throw new TypeError("单图分析需要一张图片");
  }
  return buildImageAnalysisRequest({
    imageUrls: [imageUrl],
    model,
    systemPrompt,
    userPrompt,
  });
}

export function buildPromptGenerationRequest({
  imageUrl,
  imageUrls,
  maxOutputTokens = 4096,
  model,
  systemPrompt,
  userPrompt,
}) {
  const resolvedImageUrls = imageUrls ?? (imageUrl ? [imageUrl] : []);
  if (
    !Array.isArray(resolvedImageUrls)
    || resolvedImageUrls.length < 1
    || resolvedImageUrls.length > 2
    || resolvedImageUrls.some((value) => typeof value !== "string" || !value.trim())
  ) {
    throw new TypeError("Prompt Agent 需要一至两张图片");
  }
  return buildImageAnalysisRequest({
    imageUrls: resolvedImageUrls,
    maxOutputTokens,
    model,
    systemPrompt,
    userPrompt,
  });
}

export function buildMultiImageReviewRequest({
  imageUrls,
  model,
  systemPrompt,
  userPrompt,
}) {
  if (!Array.isArray(imageUrls) || imageUrls.length < 2) {
    throw new TypeError("多图评审至少需要两张图片");
  }
  return buildImageAnalysisRequest({
    imageUrls,
    maxOutputTokens: 4096,
    model,
    systemPrompt,
    userPrompt,
  });
}

export function buildChatCompletionsReviewRequest({
  imageUrls,
  model,
  systemPrompt,
  userPrompt,
}) {
  if (!Array.isArray(imageUrls) || imageUrls.length < 2) {
    throw new TypeError("多图评审至少需要两张图片");
  }
  const labels = ["source image", "generated image"];
  return {
    messages: [
      { content: systemPrompt, role: "system" },
      {
        content: [
          { text: userPrompt, type: "text" },
          ...imageUrls.flatMap((imageUrl, index) => [
            { text: `${labels[index] || `image ${index + 1}`}:`, type: "text" },
            { image_url: { url: imageUrl }, type: "image_url" },
          ]),
        ],
        role: "user",
      },
    ],
    model,
  };
}

function isAnthropicModel(model) {
  return /(?:claude|anthropic)/i.test(String(model || ""));
}

function readModelProviderRoutes(value) {
  if (!value?.trim()) return new Map();
  let routes;
  try { routes = JSON.parse(value); } catch { /* 格式错误用固定消息报告。 */ }
  if (!routes || typeof routes !== "object" || Array.isArray(routes)) {
    throw new TypeError("ONEAPI_MODEL_PROVIDER_ROUTES 必须是模型 ID 到供应商 ID 的 JSON 对象");
  }
  const entries = Object.entries(routes);
  if (entries.some(([model, provider]) => !model.trim() || !Number.isSafeInteger(provider) || provider < 1)) {
    throw new TypeError("ONEAPI_MODEL_PROVIDER_ROUTES 需要非空模型 ID 和正整数供应商 ID");
  }
  return new Map(entries);
}

export function createOneApiClient(
  apiKey,
  {
    diagnosticSink = defaultDiagnosticSink,
    signal: externalSignal = null,
    modelProviderRoutes = process.env.ONEAPI_MODEL_PROVIDER_ROUTES,
  } = {},
) {
  const authorization = `Bearer ${apiKey}`;
  const providerRoutes = readModelProviderRoutes(modelProviderRoutes);

  function emitDiagnostic(event) {
    try {
      diagnosticSink?.({
        at: new Date().toISOString(),
        ...event,
      });
    } catch {
      // 诊断输出不能影响模型请求。
    }
  }

  async function request(pathname, options, {
    model = null, stage, signal: requestSignal = null, timeoutMs: requestTimeoutMs,
  }) {
    const { label, timeoutMs: defaultTimeoutMs } = ONEAPI_REQUEST_TIMEOUTS[stage];
    const timeoutMs = requestTimeoutMs ?? defaultTimeoutMs;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const signal = AbortSignal.any([controller.signal, externalSignal, requestSignal].filter(Boolean));
    const startedAt = Date.now();
    const requestBytes = Buffer.byteLength(String(options.body || ""), "utf8");
    const providerId = providerRoutes.get(model);
    let responseStatus = null;

    try {
      externalSignal?.throwIfAborted();
      requestSignal?.throwIfAborted();
      const response = await fetch(`${BASE_URL}${pathname}`, {
        ...options,
        dispatcher: ONEAPI_DISPATCHER,
        headers: {
          Authorization: providerId ? `${authorization}-${providerId}` : authorization,
          "Content-Type": "application/json",
          ...(options.headers || {}),
        },
        signal,
      });
      responseStatus = response.status;
      const body = await parseResponseBody(response);

      if (!response.ok) {
        throw new OneApiError(
          upstreamMessage(body, `公司 API 返回 ${response.status}`),
          response.status,
          body?.error?.code || null,
        );
      }

      return body;
    } catch (error) {
      let normalizedError = error;
      if (externalSignal?.aborted) {
        normalizedError = externalSignal.reason instanceof Error
          ? externalSignal.reason
          : new DOMException("用户已停止任务", "AbortError");
      } else if (requestSignal?.aborted) {
        normalizedError = requestSignal.reason instanceof Error
          ? requestSignal.reason
          : new DOMException("请求已停止", "AbortError");
      } else if (controller.signal.aborted) {
        normalizedError = new OneApiError(
          `${label}超过 ${timeoutMs / 1000} 秒，已停止等待；上游任务可能仍在处理，请勿立即重复提交`,
          504,
          "timeout",
        );
        normalizedError.stage = stage;
        normalizedError.timeoutMs = timeoutMs;
      } else if (!(error instanceof OneApiError)) {
        normalizedError = new OneApiError(
          `无法连接公司 API：${error.message}`,
          502,
          "network",
        );
      }
      emitDiagnostic({
        code: normalizedError?.code || normalizedError?.name || "unknown",
        elapsedMs: Date.now() - startedAt,
        event: "request_failed",
        method: String(options.method || "GET").toUpperCase(),
        model,
        pathname,
        requestBytes,
        responseStatus,
        stage,
        timeoutMs,
      });
      throw normalizedError;
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    async getQuota() {
      let body;
      try {
        body = await request("/balance", { method: "GET", redirect: "error" }, { stage: "quota" });
      } catch (error) {
        if (error.statusCode === 401 || error.statusCode === 403) {
          throw new OneApiError("当前 OneAPI Key 无法查询额度", error.statusCode);
        }
        if (error.statusCode === 504) {
          throw new OneApiError("OneAPI 额度查询超时，请重试", 504);
        }
        throw new OneApiError("OneAPI 额度查询失败，请重试", 502);
      }
      if (typeof body?.unlimited !== "boolean" || (!body.unlimited && !Number.isFinite(body.remaining))) {
        throw new OneApiError("OneAPI 返回的额度格式无效", 502);
      }
      return {
        remaining: body.unlimited ? null : body.remaining,
        currency: typeof body.currency === "string" ? body.currency.trim() || null : null,
        unlimited: body.unlimited,
        checkedAt: new Date().toISOString(),
      };
    },

    async analyzeImage({ imageUrl, model, systemPrompt, userPrompt }) {
      const body = await request("/responses", {
        body: JSON.stringify(
          buildSingleImageAnalysisRequest({
            imageUrl,
            model,
            systemPrompt,
            userPrompt,
          }),
        ),
        method: "POST",
      }, { model, stage: "analysis" });
      const text = extractResponseText(body);
      if (!text) {
        throw new OneApiError(
          "分析模型已响应，但没有返回结果",
          502,
          "empty_analysis",
        );
      }
      return {
        ...responseUsage(body),
        requestId: body.id || null,
        text,
      };
    },

    async reviewImages({ imageUrls, model, systemPrompt, userPrompt }) {
      const requestImageUrls = await Promise.all(
        imageUrls.map((imageUrl) => fitImageDataUrlForRequest(imageUrl)),
      );
      const anthropic = isAnthropicModel(model);
      const body = await request(anthropic ? "/chat/completions" : "/responses", {
        body: JSON.stringify(anthropic
          ? buildChatCompletionsReviewRequest({
              imageUrls: requestImageUrls,
              model,
              systemPrompt,
              userPrompt,
            })
          : buildMultiImageReviewRequest({
            imageUrls: requestImageUrls,
            model,
            systemPrompt,
            userPrompt,
          })),
        method: "POST",
      }, { model, stage: "review" });
      const text = extractResponseText(body);
      if (!text) {
        throw new OneApiError(
          "评分模型已响应，但没有返回评分",
          502,
          "empty_review",
        );
      }
      return {
        ...responseUsage(body),
        requestId: body.id || null,
        text,
      };
    },

    async generatePrompt({ imageUrl, imageUrls, maxOutputTokens, model, preserveWhitespace, requireCompleteOutput = false, systemPrompt, userPrompt }) {
      const body = await request("/responses", {
        body: JSON.stringify(buildPromptGenerationRequest({
          imageUrl,
          imageUrls,
          maxOutputTokens,
          model,
          systemPrompt,
          userPrompt,
        })),
        method: "POST",
      }, { model, stage: "prompt" });
      const incomplete = requireCompleteOutput && (body?.status === "incomplete" || body?.choices?.[0]?.finish_reason === "length");
      const text = incomplete ? "" : extractResponseText(body, { preserveWhitespace });
      if (!text.trim()) {
        throw Object.assign(new OneApiError(
          incomplete ? "Prompt Agent 未返回完整的提示词" : "Prompt Agent 已响应，但没有返回提示词",
          502,
          incomplete ? "incomplete_prompt" : "empty_prompt",
        ), { ...responseUsage(body), requestId: body?.id || null });
      }
      return {
        ...responseUsage(body),
        created: body.created_at || body.created || null,
        requestId: body.id || null,
        text,
      };
    },

    async generateStyleDna({
      attachments = [],
      messages,
      model,
      systemPrompt,
    }) {
      const body = await request("/responses", {
        body: JSON.stringify(
          buildStyleDnaResponseRequest({
            attachments,
            messages,
            model,
            systemPrompt,
          }),
        ),
        method: "POST",
      }, { model, stage: "styleDna" });
      const text = extractResponseText(body);
      if (!text) {
        throw new OneApiError(
          "Style DNA 反推 Agent 已响应，但没有返回内容",
          502,
          "empty_style_dna",
        );
      }
      return { ...responseUsage(body), created: body.created_at || body.created || null, text };
    },

    async generateImage(generationRequest, { preserveInputImages = false } = {}) {
      const useResponses = Boolean(generationRequest.images?.length);
      let preparedRequest = generationRequest;
      let submittedReferenceImages = [];
      if (useResponses && !preserveInputImages) {
        const preparedImages = await prepareGenerationImages(generationRequest.images);
        submittedReferenceImages = preparedImages.submittedReferenceImages;
        preparedRequest = {
          ...generationRequest,
          images: preparedImages.images,
        };
        if (preparedImages.sentBase64Bytes < preparedImages.originalBase64Bytes) {
          emitDiagnostic({
            event: "image_input_compressed",
            imageCount: preparedImages.images.length,
            model: generationRequest.model || null,
            originalBase64Bytes: preparedImages.originalBase64Bytes,
            sentBase64Bytes: preparedImages.sentBase64Bytes,
          });
        }
      }
      const requestBody = useResponses
        ? buildResponseImageRequest(preparedRequest)
        : preparedRequest;
      const body = await request(
        useResponses ? "/responses" : "/images/generations",
        {
          body: JSON.stringify(requestBody),
          method: "POST",
        },
        { model: generationRequest.model || null, stage: "image" },
      );
      const result = imageGenerationResult(body, generationRequest, useResponses ? "responses" : "images-generations");
      return submittedReferenceImages.length ? {
        ...result, metadata: { ...result.metadata, submittedReferenceImages },
      } : result;
    },

    async editImage(generationRequest) {
      // 编辑画布与遮罩保留原始字节及透明度，不复用图生图 JPEG 压缩。
      const body = await request("/images/edits", {
        body: JSON.stringify(generationRequest),
        method: "POST",
      }, { model: generationRequest.model || null, stage: "image" });
      return imageGenerationResult(body, generationRequest, "images-edits");
    },

    async editImageAsync(generationRequest, { onSubmitted } = {}) {
      const body = await runAsyncImageEdit(generationRequest, {
        request, signal: externalSignal, onSubmitted,
        timeoutMs: ONEAPI_REQUEST_TIMEOUTS.image.timeoutMs,
      });
      return imageGenerationResult(body, generationRequest, "responses-background");
    },

    async listModels() {
      const body = await request("/models", { method: "GET" }, { stage: "catalog" });
      return Array.isArray(body?.data) ? body.data : [];
    },
  };
}
