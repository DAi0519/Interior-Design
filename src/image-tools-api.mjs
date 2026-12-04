/**
 * [INPUT]: 依赖图片工具公开配置、ComfyUI、可取消的OneAPI视觉客户端和JSON读写
 * [OUTPUT]: 对外提供图片工具可用性配置及二次编辑标注识别的HTTP处理器
 * [POS]: src 的独立图片工具配置入口，保持根 HTTP 组合文件精简
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { readMultiAngleConfig } from "./image-multi-angle-service.mjs";
import { publicImageOutpaintConfig } from "./image-outpaint-service.mjs";
import { readImageUpscaleConfig } from "./image-upscale-service.mjs";
import { readImageMaskFillConfig, recognizeImageMaskFillMark } from "./image-mask-fill-service.mjs";

export function createImageToolsApiHandler({ imageMultiAngleClient, getImageMultiAngleConfig = () => readMultiAngleConfig(imageMultiAngleClient), imageMaskFillClient, getImageMaskFillConfig = () => readImageMaskFillConfig(imageMaskFillClient), getImageMaskFillAnalysisClient, getImageRelightConfig, imageUpscaleClient, getImageOutpaintConfig = async () => publicImageOutpaintConfig(), readJson, sendJson }) {
  return async function handleImageToolsApi(request, response, pathname) {
    if (request.method === "POST" && pathname === "/api/image-mask-fill/recognize" && readJson) {
      const controller = new AbortController();
      const disconnected = () => controller.abort();
      response.once?.("close", disconnected);
      try {
        const input = await readJson(request);
        const result = await recognizeImageMaskFillMark(input, {
          getClient: () => getImageMaskFillAnalysisClient?.({ signal: controller.signal }),
        });
        if (!controller.signal.aborted) sendJson(response, 200, result);
      } catch (error) {
        if (!controller.signal.aborted) throw error;
      } finally {
        response.off?.("close", disconnected);
      }
      return true;
    }
    if (request.method !== "GET") return false;
    if (pathname === "/api/image-relight/config" && getImageRelightConfig) {
      const forceRefresh = new URL(request.url || pathname, "http://localhost").searchParams.get("forceRefresh") === "1";
      sendJson(response, 200, await getImageRelightConfig({ forceRefresh }));
      return true;
    }
    if (pathname === "/api/image-mask-fill/config") {
      sendJson(response, 200, await getImageMaskFillConfig());
      return true;
    }
    if (pathname === "/api/image-multi-angle/config") {
      sendJson(response, 200, await getImageMultiAngleConfig());
      return true;
    }
    if (pathname === "/api/image-outpaint/config") {
      sendJson(response, 200, await getImageOutpaintConfig());
      return true;
    }
    if (pathname !== "/api/image-upscale/config") return false;
    sendJson(response, 200, await readImageUpscaleConfig(imageUpscaleClient));
    return true;
  };
}
