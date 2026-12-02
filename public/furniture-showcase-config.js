/**
 * [INPUT]: 依赖家具宣传图的当前及历史场景、拍摄参数和共享模型 2K 画幅约定
 * [OUTPUT]: 提供三个可选场景、景观户外场景 ID、极简影棚默认值、历史场景及共用拍摄与画幅选项
 * [POS]: public 的家具宣传图公开能力合同，由独立工作区和服务端共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export const FURNITURE_SHOWCASE_MODE = "furnitureShowcase";
export const FURNITURE_SHOWCASE_LABEL = "家具宣传图";
export const FURNITURE_FALLBACK_SCENE = "minimal_studio";
export const FURNITURE_LANDSCAPE_OUTDOOR_SCENE = "landscape_outdoor";

export const FURNITURE_ACTIVE_SCENES = Object.freeze([
  { id: FURNITURE_FALLBACK_SCENE, label: "极简影棚", group: "indoor", description: "极致纯粹光影" },
  { id: "indoor_life", label: "室内生活", group: "indoor", description: "富有生活气息" },
  { id: FURNITURE_LANDSCAPE_OUTDOOR_SCENE, label: "景观户外", group: "outdoor", description: "经设计的露天景观空间" },
].map(Object.freeze));

function legacyScene(id, label, group) {
  return Object.freeze({ id, label, group, thumbnail: `/furniture-showcase-scenes/${id}.jpg` });
}

export const FURNITURE_SCENES = Object.freeze([
  ...FURNITURE_ACTIVE_SCENES,
  Object.freeze({ id: "semi_outdoor", label: "半室外", group: "outdoor" }),
  Object.freeze({ id: "natural_outdoors", label: "自然户外", group: "outdoor" }),
  legacyScene("sunlit_living_room", "暖阳客厅", "indoor"),
  legacyScene("modern_apartment", "现代公寓", "indoor"),
  legacyScene("wood_dining_room", "原木餐厅", "indoor"),
  legacyScene("quiet_bedroom", "安静卧室", "indoor"),
  legacyScene("study_corner", "书房一角", "indoor"),
  legacyScene("rooftop_terrace", "城市屋顶露台", "outdoor"),
  legacyScene("garden_courtyard", "庭院花园", "outdoor"),
  legacyScene("poolside", "泳池休闲区", "outdoor"),
  legacyScene("coastal_terrace", "海边露台", "outdoor"),
  legacyScene("woodland_camp", "林间营地", "outdoor"),
  legacyScene("covered_walkway", "建筑外廊", "outdoor"),
]);

function options(items) {
  return Object.freeze(items.map(([id, label]) => Object.freeze({ id, label })));
}

export const FURNITURE_VIEW_ANGLES = options([
  ["source", "原图视角"], ["front", "正面"], ["front_left_45", "左前 45°"],
  ["front_right_45", "右前 45°"], ["left_side", "左侧"], ["right_side", "右侧"],
]);
export const FURNITURE_VIEW_HEIGHTS = options([["eye_level", "平视"], ["slight_top_down", "轻俯视"]]);
export const FURNITURE_CUSTOM_VIEW = "custom";
export const FURNITURE_ORBIT_PITCH = Object.freeze([-10, 40]);
export const FURNITURE_COMPOSITIONS = options([["product", "商品全貌"], ["environment", "带环境"], ["detail", "细节近景"]]);
export const FURNITURE_RATIOS = Object.freeze([
  "1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9",
  "2:1", "21:9", "9:21", "1:4", "4:1", "1:8", "8:1",
]);
export const FURNITURE_LIGHTING = options([
  ["scene_default", "随场景"], ["soft_daylight", "柔和日光"], ["warm_light", "暖光"], ["studio_soft", "棚拍柔光"],
]);
