/**
 * [INPUT]: 依赖 node:test/assert、node:crypto、sharp 与 OneAPI Prompt 单/双图、分析/评审/生成请求构造、响应归一化、文本提取和错误脱敏函数
 * [OUTPUT]: 验证本机指定供应商路由、Prompt Agent 输出预算、截断与空回复的请求身份及费用、单/双图顺序、主动取消、评审/图生图压缩、complexity准入、透明PNG遮罩原样编辑、Style DNA 多轮附件和敏感错误脱敏
 * [POS]: test 的 OneAPI 响应契约测试，不发送真实 API 请求
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import sharp from "sharp";

import { DEFAULT_MAX_IMAGE_BASE64_BYTES } from "../src/image-artifact.mjs";

import {
  buildChatCompletionsReviewRequest,
  buildMultiImageReviewRequest,
  buildPromptGenerationRequest,
  buildResponseImageRequest,
  buildSingleImageAnalysisRequest,
  buildStyleDnaResponseRequest,
  createOneApiClient,
  extractResponseText,
  extractUsageCost,
  normalizeImages,
  redactUpstreamMessage,
} from "../src/oneapi-client.mjs";

test("OneAPI 费用保留原币并统一折算 USD", () => {
  assert.deepEqual(extractUsageCost({ usage: { price: {
    currency: "CNY", exchange_rate: 7, payable_amount: 0.333,
  } } }), {
    cost: 0.333,
    costUsd: 0.333 / 7,
    currency: "CNY",
    exchangeRate: 7,
    nativeAmount: 0.333,
  });
  assert.equal(extractUsageCost({ usage: { price: {
    currency: "USD", exchange_rate: 1, payable_amount: 0.0757,
  } } }).costUsd, 0.0757);
  assert.equal(extractUsageCost({ usage: {} }), null);
});

test("OneAPI 按模型指定供应商，保留目录查询和其他模型的原 Key", async (context) => {
  const calls = [];
  context.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([new URL(url).pathname, options.headers.Authorization]);
    const body = url.endsWith("/models") ? { data: [] } : { output_text: "OK" };
    return Response.json(body);
  });
  const client = createOneApiClient("sample-key", {
    modelProviderRoutes: '{"routed-model":123}',
  });
  const input = {
    imageUrl: "data:image/png;base64,c2FtcGxl",
    systemPrompt: "只回复 OK", userPrompt: "识别样本",
  };
  await client.generatePrompt({ ...input, model: "routed-model" });
  await client.generatePrompt({ ...input, model: "other-model" });
  await client.listModels();
  assert.deepEqual(calls, [
    ["/v1/responses", "Bearer sample-key-123"],
    ["/v1/responses", "Bearer sample-key"],
    ["/v1/models", "Bearer sample-key"],
  ]);
  assert.throws(
    () => createOneApiClient("sample-key", { modelProviderRoutes: '{"routed-model":"invalid"}' }),
    /ONEAPI_MODEL_PROVIDER_ROUTES/,
  );
});

test("OneAPI 客户端把外部取消信号传给正在运行的模型请求", async (context) => {
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async (_url, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
  });

  const request = createOneApiClient("test-key", {
    diagnosticSink: () => {},
    signal: controller.signal,
  })
    .generateImage({ model: "test-model", output_format: "png", prompt: "test" });
  const reason = new Error("用户已停止任务");
  reason.name = "AbortError";
  controller.abort(reason);

  await assert.rejects(request, (error) => error === reason);
});

test("单图分析请求只发送当前图片", () => {
  const request = buildSingleImageAnalysisRequest({
    imageUrl: "data:image/png;base64,c2FtcGxl",
    model: "gemini-3.5-flash",
    systemPrompt: "只返回 JSON",
    userPrompt: "识别样本",
  });

  assert.equal(request.input[0].content.length, 2);
  assert.equal(request.input[0].content[1].image_url, "data:image/png;base64,c2FtcGxl");
  assert.equal(request.input[0].content[1].type, "input_image");
  assert.throws(() => buildSingleImageAnalysisRequest({ imageUrl: "" }), /一张图片/);
});

test("Prompt Agent 请求按顺序携带白模与可选风格参考图", () => {
  const request = buildPromptGenerationRequest({
    imageUrls: [
      "data:image/png;base64,d2hpdGU=",
      "data:image/png;base64,c3R5bGU=",
    ],
    model: "gemini-3.1-pro-preview",
    systemPrompt: "只返回 JSON",
    userPrompt: "图片 1 是白模，图片 2 是风格参考",
  });
  assert.deepEqual(
    request.input[0].content.slice(1).map((item) => item.image_url),
    ["data:image/png;base64,d2hpdGU=", "data:image/png;base64,c3R5bGU="],
  );
  assert.equal(request.max_output_tokens, 4096);
  assert.throws(
    () => buildPromptGenerationRequest({ imageUrls: [] }),
    /一至两张图片/,
  );
});

test("OneAPI 单图分析客户端不经过多图数量限制", async (context) => {
  const originalFetch = globalThis.fetch;
  let requestBody;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({
      id: "resp-single-image",
      output_text: '{"category":"客厅"}',
    }), {
      headers: { "content-type": "application/json" },
      status: 200,
    });
  };

  const result = await createOneApiClient("test-key").analyzeImage({
    imageUrl: "data:image/png;base64,c2FtcGxl",
    model: "gemini-3.5-flash",
    systemPrompt: "只返回 JSON",
    userPrompt: "识别样本",
  });

  assert.equal(requestBody.input[0].content[1].type, "input_image");
  assert.equal(requestBody.input[0].content.length, 2);
  assert.equal(result.requestId, "resp-single-image");
});

test("AI 评审请求固定按参考图、结果图顺序发送", () => {
  const request = buildMultiImageReviewRequest({
    imageUrls: ["data:image/png;base64,cmVm", "data:image/png;base64,b3V0"],
    model: "gpt-5.5",
    systemPrompt: "只返回 JSON",
    userPrompt: "开始评分",
  });

  assert.equal(request.input[0].content[1].image_url.endsWith("cmVm"), true);
  assert.equal(request.input[0].content[2].image_url.endsWith("b3V0"), true);
  assert.equal(request.instructions, "只返回 JSON");
  assert.equal(request.max_output_tokens, 4096);
  assert.throws(() => buildMultiImageReviewRequest({ imageUrls: ["one"] }), /两张/);
});

test("Claude 双图评审使用 Chat Completions 且省略 OpenAI 专属参数", () => {
  const request = buildChatCompletionsReviewRequest({
    imageUrls: ["data:image/png;base64,cmVm", "data:image/png;base64,b3V0"],
    model: "claude-sonnet-5",
    systemPrompt: "评分规则",
    userPrompt: "开始评分",
  });

  assert.deepEqual(request.messages.map((message) => message.role), ["system", "user"]);
  assert.equal(request.messages[1].content[1].text, "source image:");
  assert.equal(request.messages[1].content[2].image_url.url.endsWith("cmVm"), true);
  assert.equal(request.messages[1].content[3].text, "generated image:");
  assert.equal(request.messages[1].content[4].image_url.url.endsWith("b3V0"), true);
  assert.equal("response_format" in request, false);
  assert.equal("temperature" in request, false);
});

test("非 Claude 双图评审继续使用 Responses", async (context) => {
  const originalFetch = globalThis.fetch;
  let requestUrl;
  let requestBody;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async (url, options) => {
    requestUrl = url;
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({ id: "resp-review", output_text: "ok" }), {
      headers: { "content-type": "application/json" },
      status: 200,
    });
  };

  await createOneApiClient("test-key").reviewImages({
    imageUrls: ["data:image/png;base64,cmVm", "data:image/png;base64,b3V0"],
    model: "gemini-3.1-pro-preview",
    systemPrompt: "只返回 JSON",
    userPrompt: "开始评分",
  });

  assert.match(requestUrl, /\/responses$/);
  assert.equal(requestBody.input[0].content[2].image_url.endsWith("b3V0"), true);
});

test("AI 评审发送前把超限结果图压缩到 4.9MB 内", async (context) => {
  const originalFetch = globalThis.fetch;
  let requestUrl;
  let requestBody;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async (url, options) => {
    requestUrl = url;
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({
      choices: [{ message: { content: "ok" } }],
      id: "resp-review",
    }), {
      headers: { "content-type": "application/json" },
      status: 200,
    });
  };

  const width = 1200;
  const height = 1200;
  const png = await sharp(randomBytes(width * height * 3), {
    raw: { channels: 3, height, width },
  }).png({ compressionLevel: 0 }).toBuffer();
  const oversized = png.toString("base64");
  assert.ok(Buffer.byteLength(oversized, "ascii") > DEFAULT_MAX_IMAGE_BASE64_BYTES);

  await createOneApiClient("test-key").reviewImages({
    imageUrls: [
      "data:image/png;base64,c2FtcGxl",
      `data:image/png;base64,${oversized}`,
    ],
    model: "claude-sonnet-5",
    systemPrompt: "只返回 JSON",
    userPrompt: "开始评分",
  });

  assert.match(requestUrl, /\/chat\/completions$/);
  const sent = requestBody.messages[1].content[4].image_url.url;
  assert.match(sent, /^data:image\/jpeg;base64,/);
  assert.ok(Buffer.byteLength(sent.split(",")[1], "ascii") <= DEFAULT_MAX_IMAGE_BASE64_BYTES);
});

test("Responses image_generation_call 的 result 裸 Base64 转为 data URL", () => {
  const images = normalizeImages(
    {
      output: [
        {
          result: "aGVsbG8=",
          type: "image_generation_call",
        },
      ],
    },
    "png",
  );

  assert.equal(images[0].url, "data:image/png;base64,aGVsbG8=");
});

test("Images API 的 b64_json 转为 data URL", () => {
  const images = normalizeImages({ data: [{ b64_json: "d29ybGQ=" }] }, "webp");
  assert.equal(images[0].url, "data:image/webp;base64,d29ybGQ=");
});

test("远程 URL 和已成形 data URL 保持不变", () => {
  const remote = "https://example.com/result.png";
  const dataUrl = "data:image/jpeg;base64,aW1hZ2U=";

  assert.equal(normalizeImages({ data: [{ url: remote }] }, "png")[0].url, remote);
  assert.equal(
    normalizeImages(
      { output: [{ result: dataUrl, type: "image_generation_call" }] },
      "jpeg",
    )[0].url,
    dataUrl,
  );
});

test("Responses 从返回原件读取成图像素和真实格式，请求尺寸原样送出", async (context) => {
  const output = await sharp({ create: { width: 1440, height: 720, channels: 3, background: "#264862" } }).png().toBuffer();
  context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.match(url, /\/responses$/);
    const sent = JSON.parse(options.body);
    assert.equal(sent.tools[0].size, "5760x2880");
    assert.equal(sent.tools[0].image_format, "jpg");
    return Response.json({ output_format: "jpeg", output: [{ type: "image_generation_call", result: output.toString("base64") }] });
  });
  const result = await createOneApiClient("test-key").generateImage({
    model: "gemini-3.1-flash-image-preview", output_format: "jpeg", size: "5760x2880", prompt: "保留全景布局",
    images: [{ image_url: "data:image/png;base64,aW5wdXQ=" }],
  });
  assert.equal(result.outputFormat, "png");
  assert.deepEqual(result.images, [{ type: "image/png", width: 1440, height: 720, url: `data:image/png;base64,${output.toString("base64")}` }]);
});

test("Responses 与 Chat Completions 文本都能提取", () => {
  assert.equal(extractResponseText({ output_text: "  first  " }), "first");
  assert.equal(
    extractResponseText({
      output: [{ content: [{ text: "one" }, { text: "two" }] }],
    }),
    "one\ntwo",
  );
  assert.equal(
    extractResponseText({ choices: [{ message: { content: "  chat text  " } }] }),
    "chat text",
  );
  assert.equal(
    extractResponseText({
      choices: [{ message: { content: [{ text: "part one" }, { text: "part two" }] } }],
    }),
    "part one\npart two",
  );
});

test("保留原文选项逐字提取导演正文，分片之间不插入字符", () => {
  const first = "\n从家具右侧拍摄。\r\n";
  const second = "\r\n窗光掠过木纹。  \n";
  const parts = [{ text: first }, { text: second }];
  const options = { preserveWhitespace: true };
  assert.equal(extractResponseText({ output_text: first + second }, options), first + second);
  assert.equal(extractResponseText({ choices: [{ message: { content: parts } }] }, options), first + second);
  assert.equal(extractResponseText({ output: [{ content: parts }] }, options), first + second);
});

test("参考图生成构造 Responses input_image 与 image_generation 工具", () => {
  const request = buildResponseImageRequest({
    images: [{ image_url: "data:image/jpeg;base64,aA==" }],
    model: "gpt-image-2",
    n: 1,
    output_format: "jpeg",
    prompt: "保持结构并完成材质化",
    quality: "medium",
    response_format: "url",
    size: "1024x1024",
  });

  assert.equal(request.input[0].type, "message");
  assert.equal(request.input[0].content[1].type, "input_image");
  assert.equal(request.tools[0].type, "image_generation");
  assert.equal(request.tools[0].image_format, "jpg");
  assert.equal(request.tools[0].quality, "medium");
  assert.equal(Object.hasOwn(request.tools[0], "complexity"), false);
  assert.equal("images" in request, false);
  assert.throws(
    () => buildResponseImageRequest({ ...request, images: [{ image_url: "x" }], output_format: "webp" }),
    /仅支持 PNG 或 JPEG/,
  );
});

test("同步Responses仅GPT2.6三档complexity进入工具，非法值在HTTP前拒绝", async context => {
  const source = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#abcdef' } }).png().toBuffer();
  const calls = [];
  context.mock.method(globalThis, 'fetch', async (_url, options) => {
    calls.push(JSON.parse(options.body));
    return Response.json({ output: [{ type: 'image_generation_call', result: source.toString('base64') }] });
  });
  const client = createOneApiClient('test-key', { diagnosticSink: () => {} });
  const base = { images: [{ image_url: `data:image/png;base64,${source.toString('base64')}` }],
    output_format: 'png', prompt: 'Interior view', quality: 'medium', size: '1536x864' };
  for (const model of ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare']) {
    for (const complexity of [undefined, 'low', 'medium', 'high']) {
      await client.generateImage({ ...base, model, ...(complexity ? { complexity } : {}) });
      const body = calls.at(-1);
      assert.equal(body.background, false); assert.equal(body.tools[0].complexity, complexity);
      assert.equal(Object.hasOwn(body.tools[0], 'complexity'), complexity !== undefined);
      assert.equal(body.tools[0].quality, 'medium'); assert.equal(Object.hasOwn(body, 'reasoning'), false);
    }
  }
  for (const [model, complexity] of [['gpt-image-2.6-flare', 'max'], ['gpt-image-2', 'high'], ['gpt-image-2.5-sunburst', 'low']]) {
    await assert.rejects(client.generateImage({ ...base, model, complexity }), error => error.statusCode === 400);
  }
  assert.equal(calls.length, 8);
});

test("OneAPI 按实际送出的收缩后参考图记录尺寸、格式与脱敏诊断", async (context) => {
  const originalFetch = globalThis.fetch;
  const diagnostics = [];
  let requestBody;
  context.after(() => {
    globalThis.fetch = originalFetch;
  });
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({
      id: "resp-generation",
      output: [{ result: "cmVzdWx0", type: "image_generation_call" }],
    }), {
      headers: { "content-type": "application/json" },
      status: 200,
    });
  };

  const width = 1200;
  const height = 1200;
  const png = await sharp(randomBytes(width * height * 3), {
    raw: { channels: 3, height, width },
  }).png({ compressionLevel: 0 }).toBuffer();
  const oversized = png.toString("base64");
  assert.ok(Buffer.byteLength(oversized, "ascii") > DEFAULT_MAX_IMAGE_BASE64_BYTES);

  const unchanged = "data:image/png;base64,aW1hZ2U=";
  const result = await createOneApiClient("test-key", {
    diagnosticSink: (event) => diagnostics.push(event),
  }).generateImage({
    images: [{ image_url: unchanged }, { image_url: `data:image/png;base64,${oversized}` }],
    model: "doubao-seedream-5.0-pro",
    n: 1,
    output_format: "png",
    prompt: "保持全景结构并提升材质",
    response_format: "url",
    size: "2880x1440",
  });

  assert.equal(requestBody.input[0].content[1].image_url, unchanged);
  const sent = requestBody.input[0].content[2].image_url;
  assert.match(sent, /^data:image\/jpeg;base64,/);
  assert.ok(Buffer.byteLength(sent.split(",")[1], "ascii") <= DEFAULT_MAX_IMAGE_BASE64_BYTES);
  const sentImage = await sharp(Buffer.from(sent.split(",")[1], "base64")).metadata();
  assert.deepEqual(result.metadata.submittedReferenceImages,
    [{ ordinal: 2, width: sentImage.width, height: sentImage.height, format: sentImage.format }]);
  assert.equal(diagnostics.length, 1);
  assert.deepEqual(
    {
      event: diagnostics[0].event,
      imageCount: diagnostics[0].imageCount,
      model: diagnostics[0].model,
    },
    {
      event: "image_input_compressed",
      imageCount: 2,
      model: "doubao-seedream-5.0-pro",
    },
  );
  assert.ok(diagnostics[0].sentBase64Bytes < diagnostics[0].originalBase64Bytes);
  assert.equal(JSON.stringify(diagnostics).includes("保持全景结构"), false);
  assert.equal(JSON.stringify(diagnostics).includes("data:image"), false);
});

test("OneAPI 遮罩编辑使用 Images edits 并原样保留超限透明 PNG 与遮罩", async (context) => {
  const originalFetch = globalThis.fetch;
  const diagnostics = [];
  let requestUrl;
  let requestOptions;
  context.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (url, options) => {
    requestUrl = url;
    requestOptions = options;
    return Response.json({
      created: 1720000000,
      data: [{ b64_json: "cmVzdWx0" }],
      id: "edit-result",
      usage: { price: { currency: "CNY", exchange_rate: 7, payable_amount: 0.7 } },
    });
  };
  const width = 1200;
  const height = 1200;
  const canvas = await sharp(randomBytes(width * height * 4), {
    raw: { channels: 4, height, width },
  }).png({ compressionLevel: 0 }).toBuffer();
  const mask = await sharp({ create: {
    background: { r: 0, g: 0, b: 0, alpha: 0 }, channels: 4, height, width,
  } }).png().toBuffer();
  const imageUrl = `data:image/png;base64,${canvas.toString("base64")}`;
  const maskUrl = `data:image/png;base64,${mask.toString("base64")}`;
  assert.ok(Buffer.byteLength(canvas.toString("base64"), "ascii") > DEFAULT_MAX_IMAGE_BASE64_BYTES);
  const generationRequest = {
    images: [{ image_url: imageUrl }],
    mask: { image_url: maskUrl },
    model: "gpt-image-2.5-sunburst",
    n: 1,
    output_format: "png",
    prompt: "只延展外围画布并保持原图结构",
    quality: "medium",
    response_format: "b64_json",
    size: "1200x1200",
  };
  const result = await createOneApiClient("test-key", {
    diagnosticSink: (event) => diagnostics.push(event),
  }).editImage(generationRequest);
  assert.equal(requestUrl, "https://oneapi.qunhequnhe.com/v1/images/edits");
  assert.equal(requestOptions.method, "POST");
  assert.equal(requestOptions.headers["Content-Type"], "application/json");
  assert.equal(requestOptions.headers.Authorization, "Bearer test-key");
  const sent = JSON.parse(requestOptions.body);
  assert.deepEqual(sent, generationRequest);
  assert.deepEqual(Buffer.from(sent.images[0].image_url.split(",")[1], "base64"), canvas);
  assert.deepEqual(Buffer.from(sent.mask.image_url.split(",")[1], "base64"), mask);
  assert.equal((await sharp(canvas).metadata()).hasAlpha, true);
  assert.equal(diagnostics.length, 0);
  assert.deepEqual(result, {
    cost: 0.7,
    costUsd: 0.7 / 7,
    created: 1720000000,
    currency: "CNY",
    exchangeRate: 7,
    images: [{ url: "data:image/png;base64,cmVzdWx0" }],
    nativeAmount: 0.7,
    outputFormat: "png",
    quality: "medium",
    requestId: "edit-result",
    transport: "images-edits",
    usageCost: { cost: 0.7, costUsd: 0.7 / 7, currency: "CNY", exchangeRate: 7, nativeAmount: 0.7 },
  });
});

test("OneAPI 遮罩编辑保留远程结果 URL 并拦截空图片响应", async (context) => {
  const originalFetch = globalThis.fetch;
  const request = { model: "gpt-image-2.5-sunburst", output_format: "png", quality: "medium" };
  context.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => Response.json({
    data: [{ url: "https://example.com/edit.png" }], id: "edit-url", output_format: "png",
  });
  const client = createOneApiClient("test-key", { diagnosticSink: () => {} });
  const result = await client.editImage(request);
  assert.deepEqual(result.images, [{ url: "https://example.com/edit.png" }]);
  assert.equal(result.requestId, "edit-url");
  assert.equal(result.transport, "images-edits");
  globalThis.fetch = async () => Response.json({ data: [] });
  await assert.rejects(client.editImage(request), (error) =>
    error.statusCode === 502 && error.code === "empty_image");
});

test("OneAPI 遮罩编辑保留上游状态与错误且不重试付费 POST", async (context) => {
  const originalFetch = globalThis.fetch;
  const diagnostics = [];
  let calls = 0;
  context.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => {
    calls += 1;
    return Response.json({ error: { code: "unsupported_mask", message: "当前路由不支持 mask" } }, {
      status: 422,
    });
  };
  await assert.rejects(createOneApiClient("test-key", {
    diagnosticSink: (event) => diagnostics.push(event),
  }).editImage({ model: "gpt-image-2.5-sunburst", output_format: "png" }), (error) =>
    error.message === "当前路由不支持 mask" && error.statusCode === 422 && error.code === "unsupported_mask");
  assert.equal(calls, 1);
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].pathname, "/images/edits");
  assert.equal(diagnostics[0].model, "gpt-image-2.5-sunburst");
  assert.equal(JSON.stringify(diagnostics).includes("test-key"), false);
});

test("Style DNA 反推仅在最后一条用户消息附加图片与 PDF", () => {
  const request = buildStyleDnaResponseRequest({
    attachments: [
      {
        imageUrl: "data:image/png;base64,aA==",
        kind: "image",
      },
      {
        fileData: "JVBERi0xLjQKJSVFT0Y=",
        fileName: "moodboard.pdf",
        kind: "file",
      },
    ],
    messages: [
      { content: "提取风格", role: "user" },
      { content: '{"style_dna":{}}', role: "assistant" },
      { content: "收敛色彩比例", role: "user" },
    ],
    model: "gpt-5.5",
    systemPrompt: "system",
  });

  assert.equal(request.instructions, "system");
  assert.equal(request.input[0].content.length, 1);
  assert.equal(request.input[1].content[0].type, "output_text");
  assert.equal(request.input[2].content.length, 3);
  assert.equal(request.input[2].content[1].type, "input_image");
  assert.deepEqual(request.input[2].content[2], {
    file_data: "JVBERi0xLjQKJSVFT0Y=",
    filename: "moodboard.pdf",
    type: "input_file",
  });
  assert.equal("tools" in request, false);
});

test("Style DNA 多轮修正允许不重复附加参考图", () => {
  const request = buildStyleDnaResponseRequest({
    attachments: [],
    messages: [
      { content: "已上传 1 张风格参考图", role: "user" },
      { content: '{"style_dna":{}}', role: "assistant" },
      { content: "我希望更法式一些", role: "user" },
    ],
    model: "gpt-5.5",
    systemPrompt: "system",
  });

  assert.equal(request.input[2].content.length, 1);
  assert.equal(request.input[2].content[0].type, "input_text");
  assert.equal(
    request.input.flatMap((message) => message.content).some(
      (content) => content.type === "input_image",
    ),
    false,
  );
});

test("上游错误中的图片和超长二进制内容被脱敏", () => {
  const message = `FileId data:image/jpeg;base64,${"A".repeat(1024)} Not Found`;
  const redacted = redactUpstreamMessage(message);

  assert.equal(redacted, "FileId [IMAGE_DATA_REDACTED] Not Found");
  assert.equal(redacted.includes("AAAA"), false);
});

test('Prompt Agent HTTP成功但正文为空仍保留已知费用与请求ID，不带响应正文', async context => {
  let calls = 0;
  context.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return Response.json({ id: 'agent-empty-paid', output: [], private: 'PRIVATE_BODY',
      usage: { price: { currency: 'USD', payable_amount: .001 } } });
  });
  const client = createOneApiClient('test-key', { diagnosticSink: () => {} });
  await assert.rejects(client.generatePrompt({ model: 'gemini-3.1-pro-preview',
    imageUrl: 'data:image/png;base64,cGxhbg==', systemPrompt: 'system', userPrompt: 'camera' }), error => {
    assert.equal(error.code, 'empty_prompt'); assert.equal(error.statusCode, 502);
    assert.equal(error.message, 'Prompt Agent 已响应，但没有返回提示词');
    assert.equal(error.requestId, 'agent-empty-paid'); assert.equal(error.usageCost.costUsd, .001);
    assert.ok(!JSON.stringify(error).includes('PRIVATE_BODY')); return true;
  });
  assert.equal(calls, 1);
});

test('机位 Agent 可独立增加输出预算并拦截 Responses 与兼容网关标注的截断回复', async context => {
  const requests = [];
  const incompleteReplies = [{ status: 'incomplete' }, { choices: [{ finish_reason: 'length' }] }];
  context.mock.method(globalThis, 'fetch', async (_url, options) => {
    requests.push(JSON.parse(options.body));
    const reply = incompleteReplies.shift() || { status: 'incomplete' };
    return Response.json({ ...reply, id: 'agent-cutoff', output_text: 'PRIVATE_PARTIAL_BODY',
      usage: { price: { currency: 'USD', payable_amount: .002 } } });
  });
  const client = createOneApiClient('test-key', { diagnosticSink: () => {} });
  const input = { model: 'gemini-3.1-pro-preview', imageUrl: 'data:image/png;base64,cGxhbg==', systemPrompt: 'system', userPrompt: 'camera' };
  for (let index = 0; index < 2; index++) {
    await assert.rejects(client.generatePrompt({ ...input, maxOutputTokens: 8192, requireCompleteOutput: true }), error => {
      assert.equal(error.code, 'incomplete_prompt');
      assert.equal(error.requestId, 'agent-cutoff');
      assert.equal(error.usageCost.costUsd, .002);
      assert.doesNotMatch(JSON.stringify(error), /PRIVATE_PARTIAL_BODY/);
      return true;
    });
  }
  assert.equal((await client.generatePrompt(input)).text, 'PRIVATE_PARTIAL_BODY');
  assert.deepEqual(requests.map(({ max_output_tokens }) => max_output_tokens), [8192, 8192, 4096]);
});
