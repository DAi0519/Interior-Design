/**
 * [INPUT]: 依赖添加人物/宠物的真实页面、控制器、参数与模型目录、内存 DOM、共享画廊及任务 API 替身
 * [OUTPUT]: 验证角色、参考图、出图规格和张数、多模型提交、逐图参数与实际生图词回执、单张成片复用及旧任务恢复
 * [POS]: test 的添加人物/宠物前端交互回归，不访问网络或收费模型
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import vm from "node:vm";
import { createBetaRunId } from "../public/beta-run-id.js";
import { createImageResultCard, resultOutputSpecs, showResultGallery, submittedImagePrompt } from "../public/result-receipt.js";
import * as presets from "../public/scene-cast-presets.js";
import { MODEL_CONFIGS } from "../src/model-config.mjs";

const [page, script] = await Promise.all(["html", "js"].map(extension =>
  readFile(new URL(`../public/scene-cast.${extension}`, import.meta.url), "utf8")));
const primaryModel = {
  key: "gptImage25Sunburst", label: "测试模型 A", available: true, outputResolutions: ["1K", "2K"],
  qualityOptions: ["low", "medium", "high"], defaultQuality: "medium",
  sizes: { "4:3": { "1K": "1024x768", "2K": "2048x1536" }, "1:1": { "1K": "1024x1024", "2K": "2048x2048" } },
};
const alternateModel = {
  key: "gptImage26Flare", label: "测试模型 B", available: true, outputResolutions: ["2K", "4K"],
  qualityOptions: ["medium", "max"], defaultQuality: "medium",
  sizes: { "4:3": { "2K": "2048x1536", "4K": "4096x3072" }, "16:9": { "2K": "2048x1152", "4K": "4096x2304" } },
};
const unavailableModel = { ...alternateModel, key: "gptImage26Sunburst", label: "无权限模型", available: false };
const config = {
  available: true, defaultModelKey: primaryModel.key, referenceRoles: ["person", "pet"],
  supportsIndexedReferences: true, supportsMultipleModels: true, imageCounts: [1, 2, 3, 4], maxImages: 12,
  maxDescriptionLength: 900, workflow: { version: "2026-11-27.scene-cast.7" },
  models: [primaryModel, alternateModel, unavailableModel],
};
function catalogModel(key) {
  const { id, label, sizes, qualityOptions, defaultQuality = null, defaultResolution } = MODEL_CONFIGS[key];
  return { key, id, label, sizes, qualityOptions, defaultQuality, available: true,
    outputResolutions: Object.keys(Object.values(sizes)[0]), defaultOutputResolution: defaultResolution };
}
const [gptModel, bananaModel, seedreamLiteModel, seedream55Model] =
  ["gptImage25Sunburst", "banana21", "seedream5", "seedream55"].map(catalogModel);
const extendedConfig = { ...config, models: [gptModel, bananaModel, seedreamLiteModel, seedream55Model] };
const source = { name: "场景.png", dataUrl: "data:image/png;base64,c291cmNl", type: "image/png", size: 6 };
const personOne = { ...source, name: "人物1.png", dataUrl: "data:image/png;base64,cGVyc29uMQ==" };
const personTwo = { ...source, name: "人物2.png", dataUrl: "data:image/png;base64,cGVyc29uMg==" };
const pet = { ...source, name: "宠物.png", dataUrl: "data:image/png;base64,cGV0" };

// --- 模拟表单 DOM，实际控制器处理上传、提交和任务恢复。 ---
function readDocument(html) {
  const voidTags = new Set(["meta", "link", "input", "img", "br"]);
  const document = { createElement: tag => new Element(tag) };
  const asDataKey = name => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  class Element {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.attributes = new Map();
      this.listeners = new Map();
      this.children = [];
      this.dataset = {};
      this.hidden = this.open = this.disabled = this.checked = false;
      this.ownerDocument = document;
      const classes = () => new Set(this.className.split(/\s+/).filter(Boolean));
      this.classList = {
        contains: name => classes().has(name),
        add: name => this.classList.toggle(name, true),
        remove: name => this.classList.toggle(name, false),
        toggle: (name, enabled = !classes().has(name)) => {
          const values = classes();
          values[enabled ? "add" : "delete"](name);
          this.className = [...values].join(" ");
          return enabled;
        },
      };
    }
    get textContent() { return (this.text || "") + this.children.map(child => child.textContent).join(""); }
    set textContent(value) { this.text = value; this.replaceChildren(); }
    get firstElementChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children.at(-1) || null; }
    get nextElementSibling() {
      const siblings = this.parentElement?.children;
      return siblings?.[siblings.indexOf(this) + 1] ?? null;
    }
    get className() { return this.getAttribute("class") || ""; }
    set className(value) { this.setAttribute("class", value); }
    get id() { return this.getAttribute("id") || ""; }
    set id(value) { this.setAttribute("id", value); }
    get options() { return this.children; }
    get selectedOptions() {
      const option = this.options.find(item => item.selected) || this.options[0];
      return option ? [option] : [];
    }
    get value() {
      if (this.tagName === "SELECT") return this.selectedOptions[0]?.value ?? "";
      if (this.tagName === "OPTION") return this.formValue ?? this.textContent.trim();
      return this.formValue ?? "";
    }
    set value(value) {
      if (this.tagName === "SELECT") for (const option of this.options) option.selected = option.value === String(value);
      else this.formValue = String(value);
    }
    get src() { return this.getAttribute("src"); }
    set src(value) { this.setAttribute("src", value); }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
      if (name.startsWith("data-")) this.dataset[asDataKey(name.slice(5))] = String(value);
    }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    removeAttribute(name) {
      this.attributes.delete(name);
      if (name.startsWith("data-")) delete this.dataset[asDataKey(name.slice(5))];
    }
    toggleAttribute(name, active) { if (active) this.setAttribute(name, ""); else this.removeAttribute(name); }
    append(...children) {
      for (const child of children) {
        child.remove();
        this.children.push(child);
        child.parentElement = this;
      }
    }
    replaceChildren(...children) {
      for (const child of this.children) child.parentElement = null;
      this.children = [];
      this.append(...children);
    }
    after(node) {
      const parent = this.parentElement;
      if (!parent) return;
      node.remove();
      parent.children.splice(parent.children.indexOf(this) + 1, 0, node);
      node.parentElement = parent;
    }
    remove() {
      if (!this.parentElement) return;
      this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1);
      this.parentElement = null;
    }
    matches(selectors) {
      return selectors.split(",").some(selector => {
        const [, part, attr, value] = selector.trim().match(/^([\w.#-]*)(?:\[([\w-]+)(?:="([^"]*)")?\])?$/) || [];
        if (part === undefined) return false;
        const actual = attr ? this.getAttribute(attr) : null;
        if (attr && (actual === null || (value !== undefined && actual !== value))) return false;
        if (part.startsWith("#")) return this.id === part.slice(1);
        if (part.startsWith(".")) return this.getAttribute("class")?.split(/\s+/).includes(part.slice(1));
        return !part || this.tagName === part.toUpperCase();
      });
    }
    querySelectorAll(selector) {
      return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    closest(selector) {
      if (this.matches(selector)) return this;
      return this.parentElement?.closest(selector) || null;
    }
    cloneNode(deep) {
      const clone = new Element(this.tagName);
      for (const [name, value] of this.attributes) clone.setAttribute(name, value);
      Object.assign(clone, { text: this.text, hidden: this.hidden, formValue: this.formValue });
      if (deep) clone.append(...this.children.map(child => child.cloneNode(true)));
      return clone;
    }
    addEventListener(name, listener) { this.listeners.set(name, [...(this.listeners.get(name) || []), listener]); }
    fire(name) {
      const event = { target: this, preventDefault() {} };
      for (let node = this; node; node = node.parentElement) {
        for (const listener of node.listeners.get(name) || []) listener(event);
      }
    }
    focus() {}
  }
  const root = new Element("document"), stack = [root];
  for (const [token] of html.matchAll(/<!--[\s\S]*?-->|<![^>]*>|<\/?[\w-]+\b[^>]*>|[^<]+/g)) {
    const parent = stack.at(-1);
    if (token.startsWith("<!")) continue;
    if (token.startsWith("</")) { stack.pop(); continue; }
    const opening = token.match(/^<([\w-]+)\b([^>]*)>/);
    if (!opening) { parent.text = (parent.text || "") + token; continue; }
    const [, tag, attributes] = opening;
    const element = new Element(tag);
    for (const [, name, value = ""] of attributes.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) {
      element.setAttribute(name, value);
      if (["id", "value"].includes(name)) element[name] = value;
      else if (["hidden", "disabled", "open", "checked", "selected"].includes(name)) element[name] = true;
    }
    parent.append(element);
    if (tag === "template") element.content = new Element("fragment");
    if (!voidTags.has(tag) && !token.endsWith("/>")) stack.push(element.content || element);
  }
  document.querySelectorAll = selector => root.querySelectorAll(selector);
  document.querySelector = selector => root.querySelector(selector);
  document.body = document.querySelector("body");
  return document;
}

async function fixture({ restoredResult, submittedResult, configuration = config } = {}) {
  const document = readDocument(page);
  const node = id => document.querySelector(`#${id}`);
  const calls = [];
  const picker = {};
  const galleryShows = [];
  let uuid = 0;
  const storage = new Map(restoredResult ? [["canvas-lab:scene-cast:job:v1", "saved-scene-cast"]] : []);
  const context = vm.createContext({
    ...presets, document, URL, window: {
      location: { href: "http://localhost/scene-cast.html", origin: "http://localhost" },
      addEventListener() {},
    },
    sessionStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    crypto: { randomUUID: () => `scene-cast-fixture-${++uuid}` }, clearTimeout() {}, setTimeout() {},
    mountWorkspaceControls: () => false,
    cancelGenerationReveal() {}, revealGenerationImage() {},
    formatBytes: bytes => `${bytes}B`,
    readFileAsInput: async file => file,
    readImageDimensions: async () => ({ width: 800, height: 600 }),
    bindModelMultiSelect({ container, onChange, presentOption }) {
      Object.assign(picker, { container, onChange, presentOption, keys: [] });
      return {
        render(catalog, keys) { picker.catalog = Array.from(catalog); picker.keys = Array.from(keys); },
        setDisabled(disabled) { picker.disabled = disabled; },
        values: () => [...picker.keys],
      };
    },
    bindGenerationResults({ elements, canReuse, onReuse }) {
      return {
        showEmpty() {}, showError() {}, showLoading() {},
        showResults(outcomes, options) {
          const cards = outcomes.filter(outcome => outcome.status === "fulfilled").map(outcome => createImageResultCard(document, {
            media: document.createElement("div"), title: outcome.item.label, parameters: outcome.value.receiptParameters,
            prompt: submittedImagePrompt(outcome.value), specs: resultOutputSpecs(outcome.value),
          }));
          showResultGallery(elements.gallery, cards);
          const context = index => ({ outcome: outcomes[index], featureMode: options.featureMode, jobId: options.jobId });
          galleryShows.push({ outcomes, options, cards, canReuse: index => canReuse(context(index)), reuse: index => onReuse(context(index)) });
        },
      };
    },
    fillSelect(select, options, currentValue) {
      select.replaceChildren(...options.map(({ value, label }) => {
        const option = document.createElement("option");
        Object.assign(option, { value, textContent: label, selected: value === currentValue });
        return option;
      }));
    },
    async api(path, { method = "GET", body } = {}) {
      const payload = body && JSON.parse(body);
      calls.push({ path, method, payload });
      if (path === "/api/scene-cast/config") return configuration;
      if (method === "POST" && path === "/api/scene-cast/jobs") {
        const job = submittedResult
          ? { jobId: payload.jobId, status: "success", result: submittedResult }
          : { jobId: payload.jobId, status: "failed", error: "离线提交验证" };
        return { job };
      }
      if (restoredResult && path === "/api/scene-cast/jobs/saved-scene-cast") {
        return { job: { jobId: "saved-scene-cast", status: "success", result: restoredResult } };
      }
      assert.fail(`意外请求 ${method} ${path}`);
    },
  });
  const body = script.replace(/^import[^\n]*\n/gm, "").replace(/^\s*void import\([^\n]*\n/m, "");
  vm.runInContext(body, context);
  const upload = async (prefix, image) => {
    const input = node(`cast${prefix}File`);
    input.files = [image];
    input.fire("change");
    await setImmediate();
  };
  const count = value => { node("castPeopleCount").value = value; node("castPeopleCount").fire("change"); };
  const togglePet = checked => { node("castAddPet").checked = checked; node("castAddPet").fire("change"); };
  const selectOutput = (id, value) => { node(id).value = value; node(id).fire("change"); };
  const selectModels = models => {
    picker.keys = models.map(({ key }) => key);
    picker.onChange([...picker.keys]);
  };
  const posts = () => calls.filter(call => call.method === "POST");
  const submit = async () => {
    const previous = posts().length;
    assert.equal(node("castGenerate").disabled, false);
    node("castGenerate").fire("click");
    await setImmediate();
    assert.equal(posts().length, previous + 1);
    return posts().at(-1)?.payload;
  };
  await setImmediate();
  return { document, node, calls, picker, galleryShows, selectOutput, selectModels, upload, count, togglePet, submit };
}

const descriptor = ({ name, dataUrl }) => ({ name, dataUrl });
const outputOptions = (fixture, id) => fixture.node(id).options.filter(option => !option.disabled).map(option => option.value);
const ageSelector = 'select[data-trait="age"]';
const genderSelector = 'select[data-trait="gender"]';
const speciesSelector = 'select[data-trait="species"]';

test("场景图和角色按顺序显示，可选 0–3 人并添加一只猫或狗", async () => {
  const f = await fixture();
  assert.deepEqual(outputOptions(f, "castPeopleCount"), ["0", "1", "2", "3"]);
  f.count(2);
  const ordered = f.document.querySelectorAll("[id]").map(element => element.id);
  const sections = ["castSourceUpload", "castPeopleCount", "castPerson1Title", "castPerson1RefUpload",
    "castPerson1Settings", "castPerson2Title", "castPerson2RefUpload", "castPerson2Settings", "castPetTitle"];
  assert.deepEqual(ordered.filter(id => sections.includes(id)), sections);
  assert.equal(f.node("castPerson1Title").textContent.trim(), "人物 1");
  assert.equal(f.node("castPerson2Title").textContent.trim(), "人物 2");
  for (const id of ["castPerson1", "castPerson2"]) {
    assert.equal(f.node(id).getAttribute("aria-labelledby"), `${id}Title`);
    assert.equal(f.node(`${id}RefUpload`).getAttribute("aria-controls"), `${id}RefFile`);
  }
  assert.equal(f.node("castPerson1").hidden, false);
  assert.equal(f.node("castPerson2").hidden, false);
  for (const id of ["castPerson1Settings", "castPerson2Settings"]) {
    const settings = f.node(id);
    assert.equal(settings.tagName, "DIV");
    assert.ok(settings.matches(".scene-cast-quick-choices"));
    assert.ok(!settings.closest("details") && !settings.querySelector("summary"));
    assert.equal(settings.hidden, false);
    for (const [selector, title] of [[ageSelector, "年龄"], [genderSelector, "性别"]]) {
      const select = settings.querySelector(selector);
      assert.match(select.getAttribute("aria-label") ?? "", new RegExp(title));
      assert.equal(select.disabled, false);
      assert.equal(select.value, "");
    }
  }
  assert.equal(f.node("castAddPet").getAttribute("type"), "checkbox");
  assert.equal(f.node("castAddPet").getAttribute("role"), "switch");
  assert.equal(f.node("castAddPet").checked, false);
  assert.equal(f.node("castPetCount"), null);
  assert.equal(f.node("castPet").hidden, true);
  await f.upload("Source", source);
  assert.equal(f.node("castGenerate").disabled, false);
  f.count(3);
  assert.equal(f.node("castAddPet").disabled, false);
  f.togglePet(true);
  assert.equal(f.node("castPerson3").hidden, false);
  assert.equal(f.node("castPet").hidden, false);
  f.togglePet(false);
  f.count(0);
  assert.equal(f.node("castPerson1").hidden, true);
  assert.equal(f.node("castGenerate").disabled, true);
  f.togglePet(true);
  assert.equal(f.node("castPet").hidden, false);
  const petSettings = f.node("castPetSettings"), species = petSettings.querySelector(speciesSelector);
  assert.equal(petSettings.tagName, "DIV");
  assert.ok(!petSettings.closest("details"), "种类选择应直接显示");
  assert.equal(petSettings.hidden, false);
  assert.equal(species.disabled, false);
  assert.equal(species.value, "");
  assert.deepEqual(species.options.map(option => option.value), ["", "猫", "狗"]);
  species.value = "猫";
  assert.deepEqual(outputOptions(f, "castPeopleCount"), ["0", "1", "2", "3"]);
  await f.upload("PetRef", pet);
  const payload = await f.submit();
  assert.deepEqual(payload.cast, { people: [], pets: [{}], interaction: "auto" });
  assert.deepEqual(payload.referenceImages, { pet: descriptor(pet) });
  f.togglePet(false);
  assert.equal(f.node("castPet").hidden, true);
  assert.equal(f.node("castGenerate").disabled, true);
  f.togglePet(true);
  assert.equal(f.node("castPetRefThumb").src, pet.dataUrl);
  assert.equal(petSettings.hidden, true);
  f.node("castPetRefRemove").fire("click");
  assert.equal(petSettings.hidden, false);
  assert.equal(species.value, "猫");
});

test("逐人上传绑定准确位置，隐藏各自随机参数，人数还原后图与草稿各归原位", async () => {
  const f = await fixture();
  assert.equal(f.node("castPeopleCount").value, "1");
  await f.upload("Source", source);
  f.count(2);
  f.togglePet(true);
  const first = f.node("castPerson1Settings"), second = f.node("castPerson2Settings");
  const firstAge = first.querySelector(ageSelector), secondAge = second.querySelector(ageSelector);
  const firstGender = first.querySelector(genderSelector), secondGender = second.querySelector(genderSelector);
  firstAge.value = "老年";
  secondAge.value = "青年";
  firstGender.value = "女性";
  secondGender.value = "男性";
  f.node("castPetSettings").querySelector(speciesSelector).value = "猫";
  await f.upload("Person2Ref", personTwo);
  assert.equal(first.hidden, false);
  assert.equal(second.hidden, true);
  assert.equal(firstGender.disabled, false);
  assert.equal(secondGender.disabled, true);
  assert.equal(f.node("castPerson2").hidden, false);
  assert.equal(f.node("castPetSettings").hidden, false);
  f.node("castRequirements").value = " 第一位人物坐在沙发旁 ";
  const payload = await f.submit();
  assert.deepEqual(payload.cast, { people: [{ age: "老年", gender: "女性" }, {}], pets: [{ species: "猫" }], interaction: "auto" });
  assert.deepEqual(payload.referenceImages, { people: [null, descriptor(personTwo)] });
  assert.equal(payload.requirements, "第一位人物坐在沙发旁");
  assert.ok(!Object.hasOwn(payload, "position") && !Object.hasOwn(payload, "action"));
  await f.upload("Person1Ref", personOne);
  await f.upload("PetRef", pet);
  assert.equal(first.hidden, true);
  assert.equal(f.node("castPetSettings").hidden, true);
  const full = await f.submit();
  assert.deepEqual(full.cast.people, [{}, {}]);
  assert.deepEqual(full.referenceImages, { people: [descriptor(personOne), descriptor(personTwo)], pet: descriptor(pet) });
  f.count(1);
  assert.equal(f.node("castPerson2").hidden, true);
  assert.deepEqual((await f.submit()).referenceImages, { people: [descriptor(personOne)], pet: descriptor(pet) });
  f.count(2);
  assert.equal(f.node("castPerson2").hidden, false);
  assert.equal(f.node("castPerson2RefThumb").src, personTwo.dataUrl);
  assert.equal(second.hidden, true);
  f.node("castPerson2RefRemove").fire("click");
  assert.equal(second.hidden, false);
  assert.equal(secondAge.value, "青年");
  assert.equal(secondGender.value, "男性");
  assert.equal(secondGender.disabled, false);
  assert.equal(first.hidden, true);
  assert.equal(firstAge.value, "老年");
  assert.equal(firstGender.value, "女性");
  assert.equal(f.node("castPerson1RefThumb").src, personOne.dataUrl);
});

test("补充要求和出图设置直接显示，出图字段均有明确标签和默认值", async () => {
  const f = await fixture();
  const requirements = f.node("castRequirements");
  assert.equal(requirements.tagName, "TEXTAREA");
  assert.ok(!requirements.closest("details"), "补充要求应直接显示");
  assert.equal(requirements.getAttribute("required"), null);
  assert.match(f.document.querySelector('label[for="castRequirements"]')?.textContent ?? "", /补充要求/);
  assert.equal(requirements.maxLength, config.maxDescriptionLength);

  const output = f.node("castModel").closest("section");
  const outputTitle = f.node(output.getAttribute("aria-labelledby"));
  assert.equal(outputTitle.textContent.trim(), "出图设置");
  const header = outputTitle.closest(".section-heading");
  assert.ok(header && f.node("castRefresh").closest(".section-heading") === header, "刷新按钮应与出图设置标题同行");
  const fields = [
    ["castModel", "模型", config.defaultModelKey],
    ["castRatio", "画幅", "auto"],
    ["castResolution", "分辨率", "2K"],
    ["castQuality", "质量", "medium"],
    ["castImageCount", "每模型张数", "1"],
  ];
  const grid = output.querySelector(".field-grid");
  assert.deepEqual(grid.children.filter(field => field.matches(".field"))
    .map(field => field.querySelector("#castModel, select")?.id), fields.map(([id]) => id));
  for (const [id, title, defaultValue] of fields) {
    const field = f.node(id);
    assert.ok(field.closest("section") === output, `${title}应属于出图设置`);
    assert.ok(!field.closest("details"), `${title}应直接显示`);
    const label = f.document.querySelector(`label[for="${id}"]`) ?? field.closest(".field");
    assert.match(label?.textContent ?? "", new RegExp(title));
    if (id === "castModel") assert.deepEqual(f.picker.keys, [defaultValue]);
    else assert.equal(field.value, defaultValue);
  }
  await f.upload("Source", source);
  const { modelKey, ratio, resolution, quality, requirements: submittedRequirements } = await f.submit();
  assert.deepEqual({ modelKey, ratio, resolution, quality }, {
    modelKey: config.defaultModelKey, ratio: "auto", resolution: "2K", quality: "medium",
  });
  assert.equal(submittedRequirements, undefined);
});

test("多选模型取共同出图能力，并按选择顺序只提交一次", async () => {
  const f = await fixture();
  assert.ok(f.picker.container === f.node("castModel"));
  assert.deepEqual(f.picker.keys, [primaryModel.key]);
  assert.equal(f.picker.disabled, false);
  const unavailable = f.picker.catalog.find(model => model.key === unavailableModel.key);
  assert.equal(f.picker.presentOption(unavailable).selectable, false);

  await f.upload("Source", source);
  f.selectModels([alternateModel]);
  f.selectOutput("castResolution", "4K");
  f.selectOutput("castRatio", "16:9");
  f.selectOutput("castQuality", "max");
  assert.equal((await f.submit()).modelKey, alternateModel.key);

  f.selectModels([alternateModel, primaryModel]);
  assert.deepEqual(f.picker.keys, [alternateModel.key, primaryModel.key]);
  assert.deepEqual(outputOptions(f, "castResolution"), ["2K"]);
  assert.deepEqual(outputOptions(f, "castRatio"), ["auto", "4:3"]);
  assert.deepEqual(outputOptions(f, "castQuality"), ["medium"]);
  f.selectOutput("castRatio", "4:3");
  const payload = await f.submit();
  assert.deepEqual(payload.modelKeys, [alternateModel.key, primaryModel.key]);
  assert.equal(payload.modelKey, undefined);
  assert.deepEqual({ ratio: payload.ratio, resolution: payload.resolution, quality: payload.quality },
    { ratio: "4:3", resolution: "2K", quality: "medium" });
  assert.equal(f.calls.filter(call => call.method === "POST").length, 2);
});

test("只选 Banana 或与 Seedream Lite 搭配时隐藏质量，画幅和分辨率按实际支持范围取交集", async () => {
  const f = await fixture({ configuration: extendedConfig });
  await f.upload("Source", source);
  f.selectModels([bananaModel]);
  assert.equal(f.node("castQualityField").hidden, true);
  assert.equal(f.node("castQuality").disabled, true);
  assert.deepEqual(outputOptions(f, "castResolution"), ["1K", "2K", "4K"]);
  assert.ok(outputOptions(f, "castRatio").includes("1:4"));
  f.selectOutput("castRatio", "1:4");
  const banana = await f.submit();
  assert.equal(banana.modelKey, bananaModel.key);
  assert.equal(banana.ratio, "1:4");
  assert.equal(Object.hasOwn(banana, "quality"), false);

  f.selectModels([bananaModel, seedreamLiteModel]);
  assert.equal(f.node("castQualityField").hidden, true);
  assert.deepEqual(outputOptions(f, "castResolution"), ["2K", "4K"]);
  const ratios = outputOptions(f, "castRatio");
  assert.ok(ratios.includes("4:3"));
  assert.ok(!ratios.includes("1:4") && !ratios.includes("2:1"));
  assert.equal(f.node("castRatio").value, "auto");
  const batch = await f.submit();
  assert.deepEqual(batch.modelKeys, [bananaModel.key, seedreamLiteModel.key]);
  assert.equal(Object.hasOwn(batch, "quality"), false);
});

test("GPT 与两种 Seedream 混选时质量只对 GPT，切换模型时保留质量草稿", async () => {
  const f = await fixture({ configuration: extendedConfig });
  await f.upload("Source", source);
  f.selectOutput("castQuality", "high");
  f.selectModels([seedream55Model]);
  assert.equal(f.node("castQualityField").hidden, true);
  assert.deepEqual(outputOptions(f, "castResolution"), ["1K", "2K"]);
  assert.ok(outputOptions(f, "castRatio").includes("2:1"));
  f.selectOutput("castRatio", "2:1");
  const seedream = await f.submit();
  assert.equal(seedream.modelKey, seedream55Model.key);
  assert.equal(Object.hasOwn(seedream, "quality"), false);

  f.selectModels([seedreamLiteModel, seedream55Model, gptModel]);
  assert.equal(f.node("castQualityField").hidden, false);
  assert.equal(f.node("castQualityLabel").textContent.trim(), "质量（仅 GPT）");
  assert.deepEqual(outputOptions(f, "castQuality"), gptModel.qualityOptions);
  assert.equal(f.node("castQuality").value, "high");
  assert.deepEqual(outputOptions(f, "castResolution"), ["2K"]);
  assert.ok(!outputOptions(f, "castRatio").includes("2:1"));
  assert.equal(f.node("castRatio").value, "auto");
  const batch = await f.submit();
  assert.deepEqual(batch.modelKeys, [seedreamLiteModel.key, seedream55Model.key, gptModel.key]);
  assert.equal(batch.quality, "high");
});

test("旧服务可继续单模型首位参考，多模型和额外人物参考提示更新服务", async () => {
  const configuration = { ...config, workflow: { version: "2026-11-27.scene-cast.5" } };
  delete configuration.supportsIndexedReferences;
  delete configuration.supportsMultipleModels;
  const f = await fixture({ configuration });
  await f.upload("Source", source);
  f.count(2);
  await f.upload("Person1Ref", personOne);
  const payload = await f.submit();
  assert.deepEqual(payload.referenceImages, { person: descriptor(personOne) });
  await f.upload("Person2Ref", personTwo);
  assert.equal(f.node("castGenerate").disabled, true);
  assert.match(f.node("castCapacityError").textContent, /重启|更新/);
  f.node("castPerson2RefRemove").fire("click");
  assert.equal(f.node("castGenerate").disabled, false);
  f.selectModels([primaryModel, alternateModel]);
  assert.equal(f.node("castGenerate").disabled, true);
  assert.match(f.node("castModelError").textContent, /重启|更新/);
  f.selectModels([primaryModel]);
  assert.equal(f.node("castGenerate").disabled, false);
});

test("只计算在用角色参考图，增加人物超过总容量时阻止提交", async () => {
  const f = await fixture();
  const large = image => ({ ...image, size: 6 * 1024 * 1024 });
  f.count(2);
  f.togglePet(true);
  await f.upload("Source", large(source));
  await f.upload("Person1Ref", large(personOne));
  await f.upload("Person2Ref", large(personTwo));
  assert.equal(f.node("castGenerate").disabled, false);
  await f.upload("PetRef", large(pet));
  assert.equal(f.node("castGenerate").disabled, true);
  assert.match(f.node("castCapacityError").textContent, /20MB|20971520B/);
  f.count(1);
  assert.equal(f.node("castGenerate").disabled, false);
  f.count(2);
  assert.equal(f.node("castGenerate").disabled, true);
});

test("逐图回执收起已提交角色和参考图参数，最终词独立保留原样", async () => {
  const actualPrompt = "  最终人宠送模词\n原样保留  ";
  const f = await fixture({ restoredResult: {
    images: [{ url: source.dataUrl }], request: { size: "2048x1536", requirements: "用户补充要求", referenceSubjects: ["person", "person", "pet"],
      cast: { people: [{ age: "青年" }, {}], pets: [{ species: "猫" }], interaction: "no" } },
    upstream: { metadata: { prompt: actualPrompt, referenceImages: [
      { role: "person", subjectIndex: 1, fileName: personOne.name },
      { role: "person", subjectIndex: 2, fileName: personTwo.name, width: 800, height: 600 },
      { role: "pet", fileName: pet.name },
    ] } },
  } });
  const { outcomes: [{ value }], cards: [card] } = f.galleryShows.at(-1);
  const details = card.querySelector("details");
  assert.equal(details.open, false);
  assert.match(details.querySelector("summary").textContent, /^全部参数/);
  assert.equal(details.querySelector("pre").textContent, actualPrompt);
  const values = details.querySelectorAll("dd").map(node => node.textContent);
  assert.ok(values.includes("用户补充要求"));
  assert.ok(values.includes("年龄：青年"));
  assert.ok(values.includes("种类：猫"));
  assert.ok(values.includes("人物 1、人物 2、宠物"));
  assert.ok(values.some(value => value.includes(`人物 2 · ${personTwo.name} · 800 × 600`)));
  assert.deepEqual(value.upstream.metadata.referenceImages.map(ref => [ref.role, ref.subjectIndex, ref.fileName]), [
    ["person", 1, personOne.name], ["person", 2, personTwo.name], ["pet", undefined, pet.name],
  ]);
});

test("旧任务恢复只查询原任务并保留旧参数与来源，不用来源提示词补填合成回执", async () => {
  const f = await fixture({ restoredResult: {
    images: [{ url: source.dataUrl }],
    request: { size: "2048x1536", position: "窗边", action: "坐下看书", referenceSubject: "person",
      sourceRender: { actualPrompt: "旧渲染提示词" } },
  } });
  assert.deepEqual(f.calls.map(({ method, path }) => [method, path]), [
    ["GET", "/api/scene-cast/config"], ["GET", "/api/scene-cast/jobs/saved-scene-cast"],
  ]);
  const { outcomes: [legacy], options, cards: [card] } = f.galleryShows.at(-1);
  assert.equal(legacy.status, "fulfilled");
  assert.equal(legacy.value.images[0].url, source.dataUrl);
  assert.equal(legacy.value.request.outputFormat, "png");
  assert.equal(options.featureMode, "sceneCast");
  assert.ok(!options.comparisonImage);
  assert.equal(f.node("castSourceDetails").hidden, false);
  assert.match(f.node("castSourceParams").textContent, /旧渲染提示词/);
  assert.equal(legacy.value.request.referenceSubject, "person");
  assert.equal(legacy.value.request.position, "窗边");
  assert.equal(legacy.value.request.action, "坐下看书");
  const details = card.querySelector("details");
  assert.match(details.querySelector("summary").textContent, /^全部参数/);
  const values = details.querySelectorAll("dd").map(node => node.textContent);
  assert.ok(values.includes("窗边"));
  assert.ok(values.includes("坐下看书"));
  assert.ok(values.includes("人物"));
  assert.equal(details.querySelector("pre"), null);
  assert.doesNotMatch(card.textContent, /旧渲染提示词/);
});

function completedOutput(model, image, request = {}) {
  return {
    modelKey: model.key, model: model.key, modelLabel: model.label, status: "success",
    result: { images: [{ url: image.dataUrl }], request: { modelKey: model.key, size: "2048x1536", ...request }, durationMs: 32 },
  };
}

test("同批次的成功图与失败原因进入共享画廊，使用本次上传原图滑动对比", async () => {
  const requestedSize = bananaModel.sizes["4:3"]["2K"];
  const success = completedOutput(bananaModel, personTwo, { requirements: "人物面向窗边", size: requestedSize });
  success.result.upstream = { metadata: { requestedSize, actualOutputWidth: 2304, actualOutputHeight: 1728, sizeMatched: false,
    prompt: "将实际人物合成到画面中" } };
  const f = await fixture({ configuration: extendedConfig, submittedResult: { outputs: [
    success,
    { modelKey: gptModel.key, model: gptModel.id, modelLabel: gptModel.label, status: "failed", error: "测试模型失败" },
  ] } });
  await f.upload("Source", source);
  f.selectModels([bananaModel, gptModel]);
  f.selectOutput("castRatio", "4:3");
  const payload = await f.submit();
  const { outcomes, options, cards } = f.galleryShows.at(-1);
  assert.deepEqual(Array.from(outcomes, outcome => [outcome.item.label, outcome.status]), [
    [bananaModel.label, "fulfilled"], [gptModel.label, "rejected"],
  ]);
  assert.equal(outcomes[0].value.images[0].url, personTwo.dataUrl);
  assert.equal(outcomes[0].value.request.outputFormat, "png");
  assert.equal(outcomes[0].value.request.size, "2304x1728");
  assert.equal(success.result.request.size, requestedSize);
  assert.equal(outcomes[1].reason.message, "测试模型失败");
  assert.equal(options.comparisonImage.dataUrl, source.dataUrl);
  assert.equal(options.jobId, payload.jobId);
  assert.equal(options.reveal, true);
  assert.equal(cards[0].querySelector("pre").textContent, "将实际人物合成到画面中");
  assert.match(cards[0].querySelector("summary").textContent, /2304 × 1728/);
  assert.equal(outcomes[0].value.request.requirements, "人物面向窗边");
  assert.equal(outcomes[0].value.upstream.metadata.requestedSize, requestedSize);
  assert.equal(f.calls.filter(call => call.method === "POST").length, 1);
});

test("只读恢复把不同模型的结果和回执交给同一画廊，原图随结果恢复", async () => {
  const f = await fixture({ restoredResult: {
    comparisonImage: { dataUrl: source.dataUrl },
    outputs: [
      completedOutput(primaryModel, personOne, { quality: "medium", resolution: "2K" }),
      completedOutput(alternateModel, personTwo, { quality: "medium", resolution: "4K", size: "4096x3072" }),
    ],
  } });
  const { outcomes, options, cards } = f.galleryShows.at(-1);
  assert.deepEqual(Array.from(outcomes, outcome => outcome.value.images[0].url), [personOne.dataUrl, personTwo.dataUrl]);
  assert.equal(options.comparisonImage.dataUrl, source.dataUrl);
  assert.equal(options.reveal, false);
  assert.deepEqual(Array.from(cards, card => card.querySelector("strong").textContent), [primaryModel.label, alternateModel.label]);
  const gallery = f.node("castGallery");
  assert.equal(gallery.children.length, 2);
  assert.equal(gallery.querySelector(".result-batch-meta"), null);
  assert.ok(!gallery.nextElementSibling?.classList.contains("result-specs-dock"));
  for (const [index, card] of cards.entries()) {
    const size = index === 0 ? "2048 × 1536" : "4096 × 3072";
    const details = card.querySelector("details");
    assert.ok(details.querySelector("summary").textContent.includes(size));
    const values = details.querySelectorAll("dd").map(node => node.textContent);
    for (const value of [size, index === 0 ? "2K" : "4K", "PNG", "medium"]) assert.ok(values.includes(value));
  }
  assert.deepEqual(f.calls.map(({ method, path }) => [method, path]), [
    ["GET", "/api/scene-cast/config"], ["GET", "/api/scene-cast/jobs/saved-scene-cast"],
  ]);
});

test("复用其中一张成片带回场景素材、角色编号参考和本张模型，点 START 后才提交", async () => {
  const cast = { people: [{ age: "中年" }, {}], pets: [{}], interaction: "auto" };
  const settings = { cast, requirements: "看向窗外", ratio: "4:3", resolution: "2K", quality: "medium",
    referenceSubjects: ["person", "pet"] };
  const f = await fixture({ submittedResult: { imageCount: 2, outputs: [
    completedOutput(primaryModel, personOne, settings), { ...completedOutput(alternateModel, personTwo, settings), index: 2 },
  ] } });
  await f.upload("Source", source);
  f.count(2);
  f.togglePet(true);
  f.node("castPerson1").querySelector(ageSelector).value = "中年";
  await f.upload("Person2Ref", personTwo);
  await f.upload("PetRef", pet);
  f.node("castRequirements").value = settings.requirements;
  f.selectModels([primaryModel, alternateModel]);
  f.selectOutput("castRatio", settings.ratio);
  f.selectOutput("castImageCount", "2");
  assert.equal(f.node("castImageTotal").textContent, "2 个模型 × 2 张，共 4 张");
  assert.equal((await f.submit()).imageCount, 2);
  f.count(0);
  f.togglePet(false);
  f.node("castPerson2RefRemove").fire("click");
  f.node("castPetRefRemove").fire("click");
  f.node("castRequirements").value = "待编辑草稿";
  f.selectModels([primaryModel]); f.selectOutput("castImageCount", "1");
  const gallery = f.galleryShows.at(-1);
  assert.equal(gallery.outcomes[1].item.label, `${alternateModel.label} · 第 2 张`);
  assert.equal(gallery.canReuse(1), true);
  gallery.reuse(1);
  assert.equal(f.calls.filter(call => call.method === "POST").length, 1);
  assert.equal(f.node("castPeopleCount").value, "2");
  assert.equal(f.node("castAddPet").checked, true);
  assert.equal(f.node("castPerson2RefThumb").src, personTwo.dataUrl);
  assert.equal(f.node("castPetRefThumb").src, pet.dataUrl);
  assert.equal(f.node("castRequirements").value, settings.requirements);
  assert.deepEqual(f.picker.keys, [alternateModel.key]);
  assert.equal(f.node("castRatio").value, settings.ratio);
  const next = await f.submit();
  assert.equal(next.modelKey, alternateModel.key);
  assert.equal(next.imageCount, 2);
  assert.ok(!Object.hasOwn(next, "modelKeys"));
  assert.deepEqual(next.sourceImage, descriptor(source));
  assert.deepEqual(next.referenceImages, { people: [null, descriptor(personTwo)], pet: descriptor(pet) });
  assert.deepEqual(next.cast, cast);
  assert.equal(next.quality, settings.quality);
});

test("刷新后只在场景原图和所需角色素材齐全时允许带回参数", async () => {
  const cast = { people: [{ age: "成年", hairColor: "棕色" }], pets: [], interaction: "no" };
  const bare = { cast, resolution: "1K", ratio: "1:1", quality: "low", position: "窗边", action: "看书",
    requirements: "补充要求", sourceRender: { actualPrompt: "旧渲染提示词" } };
  const supported = completedOutput(primaryModel, personOne, bare).result;
  const requiresRef = completedOutput(primaryModel, personTwo, { ...bare, referenceSubject: "person" }).result;
  const result = { comparisonImage: { dataUrl: source.dataUrl }, outputs: [
    { modelKey: primaryModel.key, result: supported }, { modelKey: primaryModel.key, result: requiresRef },
  ] };
  supported.upstream = { metadata: { sourceFileName: source.name } };
  const f = await fixture({ restoredResult: result });
  const gallery = f.galleryShows.at(-1);
  assert.equal(gallery.canReuse(0), true);
  assert.equal(gallery.canReuse(1), false);
  gallery.reuse(0);
  assert.equal(f.calls.filter(call => call.method === "POST").length, 0);
  assert.equal(f.node("castSourceThumb").src, source.dataUrl);
  assert.equal(f.node("castPerson1").querySelector(ageSelector).value, "成年");
  const next = await f.submit();
  assert.deepEqual(next.sourceImage, descriptor(source));
  assert.deepEqual(next.cast, cast);
  assert.equal(next.position, bare.position);
  assert.equal(next.action, bare.action);
  assert.equal(next.requirements, bare.requirements);
  assert.equal(next.resolution, bare.resolution);
  assert.deepEqual(next.sourceRender, bare.sourceRender);
});

test("Beta人宠场景按样本乘模型建档，编号参考图只进共享配置", async () => {
  const [beta, controller] = await Promise.all(["beta.html", "beta-scene-cast.js"].map(file =>
    readFile(new URL(`../public/${file}`, import.meta.url), "utf8")));
  const document = readDocument(beta);
  const node = id => document.querySelector(`#${id}`);
  const elements = Object.fromEntries([
    "betaSceneCastFields", "betaSceneCastPeople", "betaSceneCastPet", "betaSceneCastRoles", "betaSceneCastRoleTemplate",
    "commonPromptInput", "qualityField", "qualityLabel", "qualitySelect", "ratioSelect", "resolutionSelect",
  ].map(id => [id, node(id)]));
  const uploads = new Map();
  const samples = [{ caseId: "scene-one", label: "客厅" }, { caseId: "scene-two", label: "卧室" }];
  const selected = [gptModel, bananaModel, seedream55Model];
  const script = controller.replace(/^import[^\n]*\n/gm, "").replaceAll("export function ", "function ");
  const { createBetaSceneCastConfiguration: create, normalizeBetaSceneCastState: normalize } =
    vm.runInNewContext(`${script}\n({ createBetaSceneCastConfiguration, normalizeBetaSceneCastState })`, {
    ...presets, createBetaRunId, formatBytes: value => `${value}B`,
    bindImageDrop: ({ input, onFiles }) => uploads.set(input.getAttribute("aria-label"), onFiles),
    readBetaImage: async image => image,
    renderBetaSingleReference() {},
  });
  const legacy = normalize({ peopleCount: 4, addPet: true, people: [{}, {}, { age: "青年" }, {}], pet: { species: "豚鼠" } });
  assert.equal(legacy.peopleCount, 3);
  assert.equal(legacy.people.length, 3);
  assert.equal(legacy.people[2].age, "青年");
  assert.equal(legacy.pet.species, "");
  assert.equal(legacy.addPet, true);
  const cast = create({ elements, sourceImages: () => samples, onChange() {}, fillSelect(select, options, selectedValue) {
    select.replaceChildren(...options.map(({ value, label }) => Object.assign(document.createElement("option"), {
      value, textContent: label, selected: value === selectedValue,
    })));
  } });
  cast.configure({ maxSubjects: 4, maxDescriptionLength: 1000,
    modelKeys: selected.map(model => model.key), imagePolicy: { maxTotalBytes: 20 * 1024 * 1024 } });
  cast.setVisible(true);
  elements.betaSceneCastPeople.value = "0";
  elements.betaSceneCastPeople.fire("change");
  assert.equal(cast.reason(selected), "请选择至少一位人物或一只宠物");
  elements.betaSceneCastPeople.value = "2";
  elements.betaSceneCastPeople.fire("change");
  elements.betaSceneCastPet.checked = true;
  elements.betaSceneCastPet.fire("change");
  assert.deepEqual(elements.betaSceneCastPeople.options.filter(option => !option.disabled).map(option => option.value),
    ["0", "1", "2", "3"]);
  const petSpecies = elements.betaSceneCastRoles.querySelectorAll('[data-trait="species"]').find(field => !field.hidden);
  assert.deepEqual(petSpecies.querySelector("select").options.map(option => option.value), ["", "猫", "狗"]);
  await uploads.get("添加人物 2参考图")([personTwo]);
  await uploads.get("添加宠物参考图")([pet]);
  elements.commonPromptInput.value = "  坐在沙发旁  ";
  cast.renderOutput(selected);
  assert.equal(elements.qualityLabel.textContent, "质量（仅 GPT）");
  assert.equal(elements.resolutionSelect.value, "2K");
  assert.deepEqual(Array.from(elements.resolutionSelect.options, option => option.value), ["1K", "2K"]);
  assert.equal(cast.reason(selected), "");
  cast.setVisible(false);
  cast.setVisible(true);
  const items = cast.buildItems(samples, selected, new Date("2026-11-30T10:00:00+08:00"));
  assert.deepEqual(Array.from(items, item => item.sampleId), ["scene-one", "scene-one", "scene-one", "scene-two", "scene-two", "scene-two"]);
  assert.equal(new Set(items.map(item => item.runId)).size, 6);
  assert.deepEqual(Array.from(items, item => item.input.quality), ["medium", undefined, undefined, "medium", undefined, undefined]);
  assert.equal(items.some(item => "referenceImages" in item.input || "cast" in item.input), false);
  const shared = JSON.parse(JSON.stringify(cast.payload()));
  assert.deepEqual(shared, { cast: { people: [{}, {}], pets: [{}], interaction: "auto" }, requirements: "坐在沙发旁",
    referenceImages: { people: [null, descriptor(personTwo)], pet: descriptor(pet) } });
  assert.doesNotMatch(JSON.stringify(cast.snapshot()), /data:image|人物2\.png|宠物\.png/);
});
