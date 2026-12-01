/**
 * [INPUT]: 依赖 Three.js、GLTFLoader、RoomEnvironment、本地图片解码、浏览器 WebGL2 和家具自由视角与画幅配置，接收内嵌资源 GLB 与预览视口尺寸
 * [OUTPUT]: 提供 FURNITURE_MODEL_MAX_BYTES 和 loadFurnitureModel，返回 WebGL 网格、指定画幅的取景 PNG、同机位透视引导及释放动作
 * [POS]: 家具宣传图的本地模型预览器，实时预览和商品 PNG 共用固定轨道半径，分别使用预览柔光和送图布光
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import {
  Box3, BufferGeometry, Color, DirectionalLight, GridHelper, Group, HemisphereLight, Line,
  LineBasicMaterial, LoadingManager, MathUtils, PerspectiveCamera, PMREMGenerator, Scene, Texture, Vector3, WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { FURNITURE_CUSTOM_VIEW, FURNITURE_ORBIT_PITCH, FURNITURE_RATIOS } from "./furniture-showcase-config.js?v=4";

export const FURNITURE_MODEL_MAX_BYTES = 32 * 1024 * 1024;

const MAX_PNG_URL_LENGTH = 4_850_000;
const MAX_GUIDE_PNG_URL_LENGTH = 1_500_000;
const MAX_PREVIEW_DIMENSION = 640;
const MAX_VIEWPORT_DIMENSION = 960;
const CAPTURE_FOV = 34;
const CAPTURE_HALF_TANGENT = Math.tan(MathUtils.degToRad(CAPTURE_FOV / 2));
const FRAME_FILL = 0.84;
const GUIDE_GRID_DIVISIONS = 20;
const ANGLES = Object.freeze({ front: 0, front_left_45: -45, front_right_45: 45, left_side: -90, right_side: 90 });
const HEIGHTS = Object.freeze({ eye_level: 0, slight_top_down: 18 });
const CAMERA_ERROR = "模型的视角、朝向或画幅无效，请重新选择。";
const CAPTURE_LONG_EDGES = [1024, 896];
const FRAME_SIZES = Object.freeze(Object.fromEntries(FURNITURE_RATIOS.map(ratio => {
  const [width, height] = ratio.split(":").map(Number);
  const longSide = Math.max(width, height);
  // --- 使用偶数倍保留原画幅，透视导向图的两边可各减半 ---
  const sizes = CAPTURE_LONG_EDGES.map(edge => {
    const scale = 2 * Math.floor(edge / (2 * longSide));
    return [width * scale, height * scale];
  });
  return [ratio, sizes];
})));
const BUFFER_DATA = /^data:application\/(?:octet-stream|gltf-buffer);base64,/i;
const IMAGE_DATA = /^data:image\/(?:png|jpeg|webp|avif);base64,/i;
const IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/avif"]);
const COMPRESSED_EXTENSIONS = ["KHR_draco_mesh_compression", "EXT_meshopt_compression", "KHR_texture_basisu"];
const STUDIO_BACKGROUND = 0xeeedea;
const CAPTURE_LIGHTING = Object.freeze({ environment: 0.7, hemisphere: 0.55, key: 1.25 });
const PREVIEW_LIGHTING = Object.freeze({ environment: 0.5, hemisphere: 0.64, key: 0.72 });

function parseGlbDocument(bytes) {
  try {
    const header = new DataView(bytes);
    const jsonLength = header.getUint32(12, true);
    if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2
        || header.getUint32(8, true) !== bytes.byteLength || header.getUint32(16, true) !== 0x4e4f534a
        || jsonLength < 2 || jsonLength % 4 !== 0 || 20 + jsonLength > bytes.byteLength) {
      throw new Error("invalid GLB header");
    }
    const document = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes, 20, jsonLength)));
    if (document?.asset?.version !== "2.0" || !Array.isArray(document.meshes) || !document.meshes.length) {
      throw new Error("no glTF 2.0 meshes");
    }
    return document;
  } catch (cause) {
    throw new Error("文件不是可用的 GLB 2.0 模型，或其中没有三维家具网格。", { cause });
  }
}

function validateEmbeddedResources(document) {
  const buffers = document.buffers ?? [];
  const images = document.images ?? [];
  if (!Array.isArray(buffers) || !Array.isArray(images)
      || buffers.some((buffer) => !buffer || (buffer.uri !== undefined
        && (typeof buffer.uri !== "string" || !BUFFER_DATA.test(buffer.uri))))
      || images.some((image) => !image || (image.uri !== undefined
        && (typeof image.uri !== "string" || !IMAGE_DATA.test(image.uri))))) {
    throw new Error("模型引用了外部或不支持的资源，请导出已内嵌贴图和缓冲区的 GLB。");
  }
  const required = document.extensionsRequired ?? [];
  const used = document.extensionsUsed ?? [];
  const accessors = document.accessors ?? [];
  if (!Array.isArray(required) || !Array.isArray(used) || !Array.isArray(accessors)) {
    throw new Error("模型包含无效的扩展或网格数据。");
  }
  if (COMPRESSED_EXTENSIONS.some((extension) => required.includes(extension))
      || ["KHR_draco_mesh_compression", "EXT_meshopt_compression"].some((extension) => used.includes(extension))) {
    throw new Error("该 GLB 使用了压缩网格或 KTX2 贴图，请重新导出未压缩 GLB。");
  }
  if (images.some((image) => image.bufferView !== undefined && !IMAGE_MIME_TYPES.has(image.mimeType)
      && !(image.mimeType === "image/ktx2" && used.includes("KHR_texture_basisu")))) {
    throw new Error("GLB 内嵌贴图格式不受支持，请导出含 PNG、JPEG、WebP 或 AVIF 贴图的模型。");
  }
  let totalAttributeValues = 0;
  const attributeWidths = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
  for (const accessor of accessors) {
    const width = attributeWidths[accessor?.type];
    if (!Number.isSafeInteger(accessor?.count) || accessor.count <= 0 || !width) {
      throw new Error("模型包含无效的网格数据。");
    }
    totalAttributeValues += accessor.count * width;
  }
  if (totalAttributeValues > 24_000_000 || images.length > 48 || (document.nodes?.length || 0) > 8_000) {
    throw new Error("模型网格或贴图数量过多，请简化后重新导出 GLB。");
  }
}

function disposeScene(scenes, bitmaps = []) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const images = new Set(bitmaps);
  for (const scene of scenes) {
    scene.traverse((object) => {
      if (object.geometry) geometries.add(object.geometry);
      for (const material of [object.material].flat()) {
        if (material) materials.add(material);
      }
    });
  }
  for (const material of materials) {
    for (const value of Object.values(material)) {
      if (!value?.isTexture) continue;
      textures.add(value);
      if (typeof value.image?.close === "function") images.add(value.image);
    }
    material.dispose();
  }
  for (const geometry of geometries) geometry.dispose();
  for (const texture of textures) texture.dispose();
  for (const image of images) image.close();
}

class GlbResourceError extends Error {}

function readEmbeddedData(uri, accepted) {
  const prefix = uri?.match(accepted)?.[0];
  if (!prefix) throw new Error("invalid embedded data URI");
  const value = uri.slice(prefix.length);
  const base64 = value.includes("%") ? decodeURIComponent(value) : value;
  const binary = typeof Uint8Array.fromBase64 === "function" ? Uint8Array.fromBase64(base64)
    : Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  return { binary, mimeType: prefix.slice(5, prefix.indexOf(";")).toLowerCase() };
}

async function decodeTextureImage(blob, useBitmap) {
  if (useBitmap) {
    try {
      return await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    } catch { /* 浏览器可用原生图片解码器再试一次。 */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decodeModel(bytes, bitmaps) {
  const manager = new LoadingManager();
  manager.setURLModifier(() => { throw new Error("GLB 中含有外部资源"); });
  const sources = new Map();
  let textureError;
  let stopped = false;
  const loader = new GLTFLoader(manager).register(parser => {
    // --- 只接管本次解析的内嵌资源，几何、材质与贴图采样继续由 Three.js 配置 ---
    const readBuffer = parser.loadBuffer.bind(parser);
    parser.loadBuffer = async index => {
      try {
        const definition = parser.json.buffers?.[index];
        if (definition?.uri === undefined || (definition.type && definition.type !== "arraybuffer")) {
          return await readBuffer(index);
        }
        const { binary } = readEmbeddedData(definition.uri, BUFFER_DATA);
        if (binary.byteLength < definition.byteLength) throw new Error("incomplete embedded buffer");
        return binary.buffer;
      } catch (cause) {
        throw new GlbResourceError(`GLB 的第 ${index + 1} 个内嵌缓冲区无法读取，请检查文件后重新导出。`, { cause });
      }
    };

    parser.loadImageSource = (index, textureLoader) => {
      if (stopped) return Promise.reject(new Error("GLB 读取已终止"));
      if (sources.has(index)) return sources.get(index).then(texture => texture.clone());
      const pending = (async () => {
        const source = parser.json.images[index];
        const { binary, mimeType } = source.bufferView === undefined ? readEmbeddedData(source.uri, IMAGE_DATA)
          : { binary: await parser.getDependency("bufferView", source.bufferView), mimeType: source.mimeType };
        const image = await decodeTextureImage(new Blob([binary], { type: mimeType }), textureLoader.isImageBitmapLoader === true);
        if (typeof image.close === "function") bitmaps.add(image);
        const texture = new Texture(image);
        texture.needsUpdate = true;
        if (source.extras && typeof source.extras === "object") Object.assign(texture.userData, source.extras);
        texture.userData.mimeType = mimeType;
        return texture;
      })().catch(cause => {
        const error = cause instanceof GlbResourceError ? cause
          : new GlbResourceError(`GLB 的第 ${index + 1} 张内嵌贴图无法解码。请检查该贴图，或用 PNG / JPEG 重新导出。`, { cause });
        textureError ??= error;
        throw error;
      });
      sources.set(index, pending);
      return pending;
    };
    return { name: "CanvasLabEmbeddedGlb" };
  });

  let gltf;
  try {
    gltf = await loader.parseAsync(bytes, "");
    if (textureError) throw textureError;
    if (!gltf.scene) throw new Error("missing scene");
    return gltf;
  } catch (cause) {
    stopped = true;
    await Promise.allSettled(sources.values());
    disposeScene(gltf?.scenes ?? [], bitmaps);
    if (cause instanceof GlbResourceError) throw cause;
    throw new Error("GLB 的三维场景或网格无法读取，请检查文件后重新导出。", { cause });
  }
}

function prepareScene(model) {
  const scene = new Scene();
  scene.background = new Color(STUDIO_BACKGROUND);
  const modelGroup = new Group();
  modelGroup.add(model);
  let hasMesh = false;
  model.traverseVisible((object) => {
    if (object.isLight) object.intensity = 0;
    if (object.isMesh && object.geometry?.attributes.position?.count > 2) hasMesh = true;
  });
  const bounds = new Box3().setFromObject(modelGroup, true);
  const size = bounds.getSize(new Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  if (!hasMesh || bounds.isEmpty() || !Number.isFinite(longest) || longest <= 0) {
    throw new Error("模型中没有可取景的三维家具网格。");
  }
  const center = bounds.getCenter(new Vector3());
  const scale = 1 / longest;
  if (![scale, center.x, center.y, center.z].every(Number.isFinite)) {
    throw new Error("模型尺寸异常，请重新导出 GLB。");
  }
  modelGroup.scale.setScalar(scale);
  modelGroup.position.copy(center).multiplyScalar(-scale);
  const hemisphere = new HemisphereLight(0xffffff, 0xc3c0b9, CAPTURE_LIGHTING.hemisphere);
  const key = new DirectionalLight(0xffffff, CAPTURE_LIGHTING.key);
  key.position.set(-3, 5, 4);
  scene.add(modelGroup, hemisphere, key);
  return { scene, size, scale, hemisphere, key };
}

function setupPreviewRenderer(scene) {
  const canvas = document.createElement("canvas");
  let renderer;
  let environment;
  let pmrem;
  try {
    const context = canvas.getContext("webgl2", { alpha: false, antialias: true, preserveDrawingBuffer: true });
    if (!context) throw new Error("WebGL 2 unavailable");
    renderer = new WebGLRenderer({ canvas, context });
    environment = new RoomEnvironment();
    pmrem = new PMREMGenerator(renderer);
    const reflections = pmrem.fromScene(environment, 0.04);
    scene.environment = reflections.texture;
    scene.environmentIntensity = CAPTURE_LIGHTING.environment;
    return { renderer, reflections };
  } catch (cause) {
    renderer?.dispose();
    renderer?.forceContextLoss();
    throw new Error("当前浏览器无法用 WebGL 2 预览三维模型，请启用图形加速后重试。", { cause });
  } finally {
    environment?.dispose();
    pmrem?.dispose();
  }
}

function normalizeFurnitureViewOrbit(orbit) {
  const { yaw, pitch } = orbit ?? {};
  if (!Number.isFinite(yaw) || !Number.isFinite(pitch)) throw new Error(CAMERA_ERROR);
  return {
    yaw: yaw >= -180 && yaw < 180 ? yaw : MathUtils.euclideanModulo(yaw + 180, 360) - 180,
    pitch: MathUtils.clamp(pitch, ...FURNITURE_ORBIT_PITCH),
  };
}

function getFurnitureViewOrbit({ angle = "front_left_45", height = "eye_level", freeView } = {}) {
  if (angle === FURNITURE_CUSTOM_VIEW || freeView != null) return normalizeFurnitureViewOrbit(freeView);
  if (!Object.hasOwn(ANGLES, angle) || !Object.hasOwn(HEIGHTS, height)) throw new Error(CAMERA_ERROR);
  return { yaw: ANGLES[angle], pitch: HEIGHTS[height] };
}

function orbitDistance(radius, aspect) {
  // --- 包围球与留白后的画幅短边相切，所有角度共用同一距离 ---
  const halfAngle = Math.atan(CAPTURE_HALF_TANGENT * FRAME_FILL * Math.min(1, aspect));
  return Math.max(radius / Math.sin(halfAngle), 0.8);
}

function previewProjection(ratio, viewport) {
  const [[frameWidth, frameHeight]] = FRAME_SIZES[ratio];
  const frameAspect = frameWidth / frameHeight;
  const { width, height } = viewport ?? {};
  if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
    // --- 扩大预览视野，画幅居中区域仍与送图的透视尺寸一致 ---
    const fittedHeight = Math.min(height, width / frameAspect);
    const fov = MathUtils.radToDeg(2 * Math.atan(CAPTURE_HALF_TANGENT * height / fittedHeight));
    const scale = Math.min(2, MAX_VIEWPORT_DIMENSION / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)),
      aspect: width / height, fov };
  }
  const scale = MAX_PREVIEW_DIMENSION / Math.max(frameWidth, frameHeight);
  return { width: Math.round(frameWidth * scale), height: Math.round(frameHeight * scale), aspect: frameAspect, fov: CAPTURE_FOV };
}

function aimCamera(camera, { yaw, pitch, front }, distance, aspect, fov) {
  const azimuth = MathUtils.degToRad(front + yaw);
  const elevation = MathUtils.degToRad(pitch);
  camera.position.set(
    Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation),
  ).multiplyScalar(distance);
  camera.lookAt(0, 0, 0);
  camera.aspect = aspect;
  camera.fov = fov;
  camera.updateProjectionMatrix();
}

function authoredDimensions(size, front) {
  const longest = Math.max(size.x, size.y, size.z);
  if (longest < 0.12 || longest > 12 || Math.min(size.x, size.y, size.z) < 0.01) return null;
  return front % 180 === 0
    ? { width: size.x, height: size.y, depth: size.z }
    : { width: size.z, height: size.y, depth: size.x };
}

function makeHorizonGuide(camera) {
  const forward = camera.getWorldDirection(new Vector3()).setY(0).normalize();
  const center = camera.position.clone().addScaledVector(forward, camera.far * 0.4);
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const endpoints = [-1, 1].map(side => center.clone().addScaledVector(right, side * camera.far * 0.5));
  return new Line(new BufferGeometry().setFromPoints(endpoints),
    new LineBasicMaterial({ color: 0x9b5c38, transparent: true, opacity: 0.55, depthWrite: false }));
}

function makeFloorGrid({ floor, span, divisions, centerColor, lineColor, opacity }) {
  const grid = new GridHelper(span, divisions, centerColor, lineColor);
  grid.position.y = floor - 0.001;
  grid.material.transparent = true;
  grid.material.opacity = opacity;
  grid.material.depthWrite = false;
  return grid;
}

function renderPerspectiveGuide({ renderer, scene, camera, size, scale, front, width, height }) {
  const normalizedHeight = size.y * scale;
  const floor = -normalizedHeight / 2;
  const dimensionsMeters = authoredDimensions(size, front);
  const longest = 1 / scale;
  const gridStepMeters = dimensionsMeters == null ? null
    : [0.05, 0.1, 0.25, 0.5, 1, 2, 4].find(step => step >= longest / 4);
  const normalizedStep = gridStepMeters == null ? 0.25 : gridStepMeters * scale;
  const grid = makeFloorGrid({ floor, span: normalizedStep * GUIDE_GRID_DIVISIONS, divisions: GUIDE_GRID_DIVISIONS,
    centerColor: 0x37595b, lineColor: 0x628488, opacity: 0.64 });

  camera.updateMatrixWorld();
  const direction = camera.getWorldDirection(new Vector3());
  const elevation = Math.atan2(-direction.y, Math.hypot(direction.x, direction.z));
  const horizonY = 0.5 - Math.tan(elevation) / (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)));
  const cameraHeightRatio = normalizedHeight > 0 ? (camera.position.y - floor) / normalizedHeight : null;
  const guides = [grid];
  if (horizonY >= 0 && horizonY <= 1) guides.push(makeHorizonGuide(camera));
  // --- 用同一个相机渲染独立引导图，保留轮廓遮挡与原始商品图的字节 ---
  scene.add(...guides);
  try {
    renderer.setSize(width / 2, height / 2, false);
    renderer.render(scene, camera);
    const guideDataUrl = renderer.domElement.toDataURL("image/png");
    if (!guideDataUrl.startsWith("data:image/png;base64,") || guideDataUrl.length > MAX_GUIDE_PNG_URL_LENGTH) {
      throw new Error("三维透视引导图过大或无法读取，请换一个机位后重试。");
    }
    return { guideDataUrl, horizonY, cameraHeightRatio, dimensionsMeters, gridStepMeters };
  } finally {
    for (const guide of guides) {
      scene.remove(guide);
      guide.geometry.dispose();
      guide.material.dispose();
    }
    renderer.setSize(width, height, false);
  }
}

export async function loadFurnitureModel(file) {
  if (!file || !/\.glb$/i.test(file.name) || typeof file.arrayBuffer !== "function") {
    throw new Error("请选择 GLB 三维模型文件。");
  }
  if (file.size > FURNITURE_MODEL_MAX_BYTES) throw new Error("GLB 模型不能超过 32 MiB。");
  const fileBytes = await file.arrayBuffer();
  if (fileBytes.byteLength > FURNITURE_MODEL_MAX_BYTES) throw new Error("GLB 模型不能超过 32 MiB。");
  // --- 主工作台拖入的文件可来自父页面，GLTFLoader 按当前窗口的 ArrayBuffer 类型识别二进制 ---
  const bytes = fileBytes instanceof ArrayBuffer ? fileBytes : new Uint8Array(fileBytes).slice().buffer;
  validateEmbeddedResources(parseGlbDocument(bytes));
  const bitmaps = new Set();
  const gltf = await decodeModel(bytes, bitmaps);
  let preview;
  let scene;
  let size;
  let scale;
  let hemisphere;
  let key;
  try {
    ({ scene, size, scale, hemisphere, key } = prepareScene(gltf.scene));
    preview = setupPreviewRenderer(scene);
  } catch (error) {
    disposeScene(gltf.scenes, bitmaps);
    throw error;
  }

  const { renderer, reflections } = preview;
  const previewElement = renderer.domElement;
  const camera = new PerspectiveCamera(CAPTURE_FOV, 1, 0.01, 50);
  const radius = Math.hypot(size.x * scale, size.y * scale, size.z * scale) / 2;
  const distances = new Map(Object.entries(FRAME_SIZES).map(([ratio, [[width, height]]]) => [ratio, orbitDistance(radius, width / height)]));
  const previewGrid = makeFloorGrid({ floor: -size.y * scale / 2, span: 64, divisions: 256,
    centerColor: 0x9fa5a5, lineColor: 0xb1b6b4, opacity: 0.45 });
  previewGrid.visible = false;
  scene.add(previewGrid);
  let disposed = false;
  let lastPreview = null;

  function invalidatePreview() {
    lastPreview = null;
  }
  previewElement.addEventListener("webglcontextrestored", invalidatePreview);

  function readCamera({ angle, height, ratio = "1:1", front = 0, freeView } = {}) {
    if (disposed || renderer.getContext().isContextLost()) {
      throw new Error("模型预览已失效，请重新上传模型。");
    }
    if (!Object.hasOwn(FRAME_SIZES, ratio) || ![0, 90, 180, 270].includes(front)) throw new Error(CAMERA_ERROR);
    return { ...getFurnitureViewOrbit({ angle, height, freeView }), front, ratio };
  }

  function renderFrame(width, height) {
    if (previewElement.width !== width || previewElement.height !== height) {
      renderer.setSize(width, height, false);
    }
    renderer.render(scene, camera);
  }

  function setLighting({ environment, hemisphere: fillIntensity, key: keyIntensity }) {
    scene.environmentIntensity = environment;
    hemisphere.intensity = fillIntensity;
    key.intensity = keyIntensity;
  }

  function captureFrame(options) {
    const view = readCamera(options);
    const sizes = FRAME_SIZES[view.ratio];
    const [[frameWidth, frameHeight]] = sizes;
    invalidatePreview();
    previewGrid.visible = false;
    setLighting(CAPTURE_LIGHTING);
    aimCamera(camera, view, distances.get(view.ratio), frameWidth / frameHeight, CAPTURE_FOV);
    for (const [width, height] of sizes) {
      renderFrame(width, height);
      const png = previewElement.toDataURL("image/png");
      if (png.startsWith("data:image/png;base64,") && png.length <= MAX_PNG_URL_LENGTH) {
        return { dataUrl: png, width, height, front: view.front };
      }
    }
    throw new Error("模型取景图过大或无法读取，请换一个机位后重试。");
  }
  return {
    previewElement,
    getOrbit: getFurnitureViewOrbit,
    normalizeOrbit: normalizeFurnitureViewOrbit,
    renderPreview(options) {
      const view = readCamera(options);
      const { width, height, aspect, fov } = previewProjection(view.ratio, options?.viewport);
      if (lastPreview?.yaw === view.yaw && lastPreview.pitch === view.pitch
          && lastPreview.front === view.front && lastPreview.ratio === view.ratio
          && lastPreview.width === width && lastPreview.height === height && lastPreview.aspect === aspect) return;
      aimCamera(camera, view, distances.get(view.ratio), aspect, fov);
      previewGrid.visible = true;
      setLighting(PREVIEW_LIGHTING);
      renderFrame(width, height);
      lastPreview = { ...view, width, height, aspect };
    },
    capture(options) {
      return captureFrame(options).dataUrl;
    },
    capturePerspective(options) {
      const frame = captureFrame(options);
      return { dataUrl: frame.dataUrl, perspective: renderPerspectiveGuide({ renderer, scene, camera, size, scale,
        front: frame.front, width: frame.width, height: frame.height }) };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      previewElement.removeEventListener("webglcontextrestored", invalidatePreview);
      scene.environment = null;
      reflections.dispose();
      previewGrid.dispose();
      disposeScene(gltf.scenes, bitmaps);
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
