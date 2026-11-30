/**
 * [INPUT]: 依赖 public 静态目录、允许的本地依赖资产和 HTTP 静态安全头
 * [OUTPUT]: 提供工作台页面、样式、图片、字体和同源浏览器模块的响应写入
 * [POS]: src 的静态文件服务，由项目 HTTP 入口在 API 分流后调用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { createReadStream, statSync } from "node:fs";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { staticSecurityHeaders } from "./http-security.mjs";

const ROOT_DIR = fileURLToPath(new URL("../", import.meta.url));
const PUBLIC_DIR = join(ROOT_DIR, "public");
const VENDOR_ASSETS = Object.freeze({
  "/vendor/inter-variable-latin.woff2": "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  "/vendor/pannellum.css": "pannellum/build/pannellum.css",
  "/vendor/pannellum.js": "pannellum/build/pannellum.js",
  "/vendor/three/build/three.module.js": "three/build/three.module.js",
  "/vendor/three/build/three.core.js": "three/build/three.core.js",
  "/vendor/three/addons/loaders/GLTFLoader.js": "three/examples/jsm/loaders/GLTFLoader.js",
  "/vendor/three/addons/utils/BufferGeometryUtils.js": "three/examples/jsm/utils/BufferGeometryUtils.js",
  "/vendor/three/addons/utils/SkeletonUtils.js": "three/examples/jsm/utils/SkeletonUtils.js",
  "/vendor/three/addons/environments/RoomEnvironment.js": "three/examples/jsm/environments/RoomEnvironment.js",
});
const MIME_TYPES = Object.freeze({
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
});

function safeStaticPath(pathname) {
  if (Object.hasOwn(VENDOR_ASSETS, pathname)) return join(ROOT_DIR, "node_modules", VENDOR_ASSETS[pathname]);
  const requestedPath = pathname === "/" ? "index.html" : pathname.slice(1);
  const resolvedPath = normalize(join(PUBLIC_DIR, requestedPath));
  return resolvedPath.startsWith(PUBLIC_DIR + sep) ? resolvedPath : null;
}

export function serveStatic(response, pathname) {
  const filePath = safeStaticPath(pathname);
  if (!filePath || !statSync(filePath, { throwIfNoEntry: false })?.isFile()) return false;

  response.writeHead(200, {
    ...staticSecurityHeaders(pathname),
    "Cache-Control": "no-cache",
    "Content-Type": MIME_TYPES[extname(filePath)] || "application/octet-stream",
  });
  const stream = createReadStream(filePath);
  stream.once("error", () => response.destroy());
  stream.pipe(response);
  return true;
}
