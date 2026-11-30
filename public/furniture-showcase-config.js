/**
 * [INPUT]: 依赖家具宣传图场景实拍缩略图反推的光线、影调、色彩与空间调度，以及拍摄参数约定
 * [OUTPUT]: 提供页面与生成服务共用的场景、真实机位、自定义俯仰范围、构图、画幅和光影选项
 * [POS]: public 的家具宣传图公开能力合同，由独立工作区和服务端共用
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

export const FURNITURE_SHOWCASE_MODE = "furnitureShowcase";
export const FURNITURE_SHOWCASE_LABEL = "家具宣传图";
export const FURNITURE_FALLBACK_SCENE = "minimal_studio";

function scene(id, label, group, description, direction) {
  return Object.freeze({ id, label, group, description, photoDirection: direction.join(" "),
    thumbnail: `/furniture-showcase-scenes/${id}.jpg` });
}

export const FURNITURE_SCENES = Object.freeze([
  scene("sunlit_living_room", "暖阳客厅", "indoor", "黑框高窗、橄榄灰肌理墙和板地的客厅，少量布置", [
    "Photograph a low-key editorial living room with the single chair already framed at its supplied angle.",
    "Hard, low afternoon sun enters from the camera-right side through a tall black-framed window.",
    "A broad diagonal beam and crisp mullion shadows cut across finely textured olive-gray plaster.",
    "Hold the background underexposed with a deep black point, readable shadow texture and restrained warm highlights.",
    "Give the orange textile only a narrow grazing highlight with quiet reflected fill, preserving its hue and matte nap.",
    "Use close architectural framing and a natural normal-lens perspective, with the window and nearby wall still readable.",
    "Leave the foreground clear of competing furniture.",
  ]),
  scene("modern_apartment", "现代公寓", "indoor", "落地黑框窗和中性灰墙的城市公寓，浅色地面与整洁空间", [
    "Use cool-neutral architectural editorial light.",
    "A row of tall black-trimmed windows behind and beside the chair supplies broad overcast daylight, with no sharp sun patches.",
    "The exterior city facade stays bright and legible through the glass.",
    "Keep the interior a half step darker, with open charcoal shadow, controlled whites, and neutral gray plaster rather than beige warmth.",
    "Show a restrained, pale matte floor and subtle fabric grain.",
    "Let repeated window uprights and straight verticals create rhythm and modest apartment depth.",
    "Use a natural architectural perspective and medium depth of field.",
    "Retain the supplied chair angle, upholstery color and construction as the only furniture focus.",
  ]),
  scene("wood_dining_room", "原木餐厅", "indoor", "浅木与白墙的现代餐厅，横向大窗外可见秋树", [
    "Make a high-key contemporary dining editorial, opening onto softly legible autumn foliage through a broad pale-oak-framed picture window.",
    "Clean daylight comes from the back-right and creates defined oblique window-frame shadows on an otherwise bright floor.",
    "Let neutral white plaster carry the exposure, with warm pale-oak accents, clear fine grain, soft off-white fill, and a restrained dark point.",
    "Preserve light interior air and a readable exterior without an HDR look.",
    "Keep large verticals straight, with a natural medium-wide architectural feel and moderate background detail.",
    "The supplied chair remains complete at its fixed angle with its orange matte textile and dark wood unchanged.",
  ]),
  scene("quiet_bedroom", "安静卧室", "indoor", "灰褐床头与中性色亚麻的卧室，右侧有带百叶的花园窗", [
    "Create a layered, slightly low-key bedroom photograph using two visibly distinct sources.",
    "Warm bedside practical light from camera-left makes a small amber pool on the taupe wall and nearby linen.",
    "Cooler green-tinged daylight enters the opposite side through a large camera-right window with partly lowered dark blinds and vivid garden greens beyond.",
    "Keep the interior comfortably darker than outdoors, with substantial but open shadows and lamp highlights below clipping.",
    "Use honest linen, timber and paint texture with realistic falloff and medium-deep architectural focus.",
    "The room stays secondary.",
    "Keep the supplied orange chair at its fixed angle and retain its product color under the mixed light.",
  ]),
  scene("study_corner", "书房一角", "indoor", "百叶、蜂蜜木工作台和低调书架的书房", [
    "Shoot a restrained, slightly vintage study portrait with diffuse daylight from a large rear window filled edge to edge with horizontal white blinds.",
    "The blinds remain the brightest readable plane.",
    "Keep light soft and filtered, with muted amber timber, gray-white walls and a modest olive accent.",
    "Hold soft but weighty shadows beneath the furniture and near corners.",
    "Let horizontal slats balance a simple, straight-on architectural background with the supplied chair held at its original angle.",
    "Use natural lens perspective, moderate depth of field, tactile wood grain and subtle photographic grain.",
    "Avoid heavy blur, strong direct sun streaks and any second furniture hero.",
  ]),
  scene("minimal_studio", "极简影棚", "indoor", "浅中性灰无缝背景，极简商品静物影棚", [
    "Use a quiet high-key catalogue studio with a neutral light-gray seamless sweep and a very subtle tonal gradient.",
    "A broad soft source above and slightly off-axis gives smooth, wraparound illumination, with gentle edge modeling and restrained floor contact shadow.",
    "Keep soft whites below clipping, with no heavy black point, warm cast, rim glare or visible horizon line.",
    "Frame the complete supplied chair with clean negative space and sharply readable edges.",
    "Use a normal-to-short-telephoto catalogue feel without altering any apparent perspective from the supplied angle.",
    "Keep the original matte orange textile, seam relief, fasteners and wood finish.",
    "Include no props or secondary furniture.",
  ]),
  scene("rooftop_terrace", "城市屋顶露台", "outdoor", "浅石材露台、低女儿墙和远处老城陶瓦屋顶", [
    "Use the airy, slightly sun-washed look of a bright old-city rooftop photograph.",
    "Strong high side sunlight makes the cream and pale warm-gray stone luminous, with short, readable cast shadows; exposed highlights should stay textured, not clipped.",
    "Keep color restrained: dusty terracotta roofs, sandy beige masonry, and a very pale blue sky.",
    "Layer the low parapet and distant compact historic rooftops behind the chair, with a restrained clipped potted shrub if useful.",
    "Aim for clear environmental depth and a natural rooftop editorial exposure, without a dark steel-balustrade look.",
    "Keep the supplied chair fully visible at its fixed camera angle.",
  ]),
  scene("garden_courtyard", "庭院花园", "outdoor", "植物围合的庭院，奶油灰墙面和深浅石砖", [
    "Shoot in the softly shaded enclosure of an elegantly lived-in patio.",
    "Filtered daylight is broad and calm, retaining dark foliage and woven or stone details with no harsh sunbeams.",
    "Use moist deep botanical greens, cream stucco and dark gray stone, with a low-key warm earthy counterpoint; the tiled floor can have a gentle real sheen.",
    "Give the setting near and far layers through a soft edge of plants beside the frame, a little depth falloff, and a plaster backdrop.",
    "Preserve the orange upholstery and dark wood exactly; keep greenery, staging and glass entirely clear of the hero chair.",
  ]),
  scene("poolside", "泳池休闲区", "outdoor", "泳池边灰木平台、深色池水、细枝和深色绿植", [
    "Treat this as an austere architectural pool photograph, quietly lit in cool, diffuse daylight.",
    "Keep the scene close to monochrome: charcoal water, weathered silver-gray timber, pale sculptural branches and a very dark green backdrop.",
    "Use a strong horizontal deck edge and a low band of still water carrying a soft branch reflection.",
    "Favor broad smooth highlights, soft contact shadows and rich but uncrushed blacks, with the original orange upholstery as the one true saturated color.",
    "Keep the deck readable and the chair clearly above water, in full view at the reference GLB angle.",
    "Avoid bright turquoise resort grading and glossy luxury effects.",
  ]),
  scene("coastal_terrace", "海边露台", "outdoor", "深青海面、海平线和暖浅色铺装的海边露台", [
    "Give the seaside photograph its deep, cinematic teal sea and blue-green sky, with a crisp level horizon set well above the chair.",
    "Use strong side sunlight across warm pale sand or weathered wood, preserving firm inky shadows and a slightly low-key exposure overall.",
    "Let lit surfaces remain honest and textured; echo the warm highlights and dark tones of the real photograph rather than the usual bright cyan vacation look.",
    "A sparing edge of dark coastal foliage may frame the upper corners.",
    "Keep the chair as the featured foreground product with the same fixed pose, upscale editorial depth, and no added furniture competing with it.",
  ]),
  scene("woodland_camp", "林间营地", "outdoor", "有树干、干草与少量粗石陈设的林缘营地", [
    "Style as a quiet late-afternoon woodland-edge lifestyle photograph, with warm amber light raking across patches of dry grass and soft cool shade under trees.",
    "Keep the palette subdued in ochre, olive, smoky brown and rough gray stone, leaving the original orange upholstery and wood leg color intact.",
    "Let a tree trunk and the clearing recede softly while dry grass, a rough camp surface and the chair keep tactile texture.",
    "If a fire-ring detail is used, keep it at the lateral edge and subdued, away from the chair; no competing furniture.",
    "Preserve the fixed product angle and readable floor contact.",
  ]),
  scene("covered_walkway", "建筑外廊", "outdoor", "沙色混凝土柱廊、浅砾石和有纵深的退台", [
    "Use a restrained minimalist architectural photograph with warm sand-colored rendered concrete, large rectilinear columns, a deeply recessed dark passage and fine pale gravel.",
    "Strong overhead directional sunlight should cut a graphic diagonal across the wall and paving, leaving solid near-black pockets of shade while still holding natural grain.",
    "Keep the background geometry squared and calm, with only a small cool blue or green note in the recess if useful.",
    "Light the supplied chair enough to read its original orange cloth and dark wood; retain its exact angle and structure.",
    "Avoid evenly lit corridors, excessive blur and extra seating.",
  ]),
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
export const FURNITURE_RATIOS = Object.freeze(["1:1", "4:5", "16:9"]);
export const FURNITURE_LIGHTING = options([
  ["scene_default", "随场景"], ["soft_daylight", "柔和日光"], ["warm_light", "暖光"], ["studio_soft", "棚拍柔光"],
]);
