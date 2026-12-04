/**
 * [INPUT]: 依赖人物/宠物预设与共同出图规格、Beta 图片上传与样本元数据、公开合成配置和共享 Run ID
 * [OUTPUT]: 管理整批 0–3 人与可选猫狗、编号参考图、轻量角色草稿、共同输出和按样本乘模型展开的任务
 * [POS]: public 的 Beta 人宠配置层，每批共用角色及参考图，场景只引用飞书样本 ID
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */
import { bindImageDrop, readBetaImage, renderBetaSingleReference } from "./beta-upload.js?v=2";
import { createBetaRunId } from "./beta-run-id.js?v=3";
import { CAST_PRESETS, MAX_SCENE_CAST_PEOPLE, sceneCastOutputOptions } from "./scene-cast-presets.js?v=4";
import { formatBytes } from "./workbench-utils.js";

const MAX_SUBJECTS = MAX_SCENE_CAST_PEOPLE + 1;
const PERSON_TRAITS = ["age", "gender"];
const PET_TRAITS = ["species"];
const settingsFor = (source, fields) => Object.fromEntries(fields.map(field => [
  field, CAST_PRESETS[field].includes(source?.[field]) ? source[field] : "",
]));
const traitsFor = (settings, image) => image ? {} : Object.fromEntries(
  Object.entries(settings).filter(([, value]) => value),
);
const descriptor = ({ name, dataUrl }) => ({ name, dataUrl });

export function normalizeBetaSceneCastState(input) {
  const peopleCount = Number.isInteger(input?.peopleCount) && input.peopleCount >= 0 && input.peopleCount <= MAX_SUBJECTS
    ? Math.min(input.peopleCount, MAX_SCENE_CAST_PEOPLE) : 1;
  return {
    peopleCount,
    addPet: input?.addPet === true,
    people: Array.from({ length: MAX_SCENE_CAST_PEOPLE }, (_, index) => settingsFor(input?.people?.[index], PERSON_TRAITS)),
    pet: settingsFor(input?.pet, PET_TRAITS),
  };
}

function imageSizeIssue(image, policy) {
  if (image.width > policy.maxDimension || image.height > policy.maxDimension || image.width * image.height > policy.maxPixels) {
    return `${image.name} 超出合成图片尺寸上限`;
  }
  return "";
}

export function createBetaSceneCastConfiguration({ elements, initialState, fillSelect, onChange, sourceImages }) {
  const { betaSceneCastFields, betaSceneCastPeople, betaSceneCastPet, betaSceneCastRoles, betaSceneCastRoleTemplate,
    commonPromptInput, qualityField, qualityLabel, qualitySelect, ratioSelect, resolutionSelect } = elements;
  const settings = normalizeBetaSceneCastState(initialState);
  const people = settings.people.map((traits, index) => createRole(`人物 ${index + 1}`, traits, `person-${index + 1}`));
  const pet = createRole("宠物", settings.pet, "pet");
  const roles = [...people, pet];
  let config;
  const maxSubjects = () => Math.min(MAX_SUBJECTS, config?.maxSubjects ?? MAX_SUBJECTS);
  const activePeople = () => people.slice(0, settings.peopleCount);
  const activeRoles = () => settings.addPet ? [...activePeople(), pet] : activePeople();
  betaSceneCastRoles.append(...roles.map(role => role.section));

  function createRole(label, traits, id) {
    const section = betaSceneCastRoleTemplate.content.firstElementChild.cloneNode(true);
    const title = section.querySelector("h3");
    title.id = `beta-scene-cast-${id}`;
    title.textContent = label;
    section.setAttribute("aria-labelledby", title.id);
    const dropZone = section.querySelector(".reference-drop-zone");
    const input = dropZone.querySelector("input");
    input.setAttribute("aria-label", `添加${label}参考图`);
    const list = section.querySelector(".image-list");
    const role = { section, traits, controls: section.querySelector(".beta-scene-cast-traits"),
      error: section.querySelector('[role="alert"]'), image: null, pending: false, revision: 0 };
    for (const field of role.controls.querySelectorAll("[data-trait]")) {
      const select = field.querySelector("select");
      const name = field.dataset.trait;
      field.hidden = !Object.hasOwn(traits, name);
      if (field.hidden) continue;
      fillSelect(select, [{ value: "", label: "自动" }, ...CAST_PRESETS[name].map(value => ({ value, label: value }))], traits[name]);
      select.addEventListener("change", () => { traits[name] = select.value; onChange(); });
    }
    function renderReference() {
      role.controls.hidden = Boolean(role.image);
      renderBetaSingleReference({ list, dropZone, image: role.image,
        onRemove() {
          role.revision++;
          role.image = null;
          role.pending = false;
          role.error.textContent = "";
          renderReference();
          onChange();
        },
      });
    }
    bindImageDrop({ canReplace: () => Boolean(role.image), dropZone, input, list,
      async onFiles(files) {
        const [file] = files;
        if (!file) return;
        const revision = ++role.revision;
        role.pending = true;
        role.error.textContent = "";
        onChange();
        try {
          const image = await readBetaImage(file);
          const issue = imageSizeIssue(image, config?.imagePolicy || {});
          if (issue) throw new Error(issue);
          if (revision === role.revision) role.image = image;
        } catch (error) {
          if (revision === role.revision) role.error.textContent = error.message;
        } finally {
          if (revision === role.revision) {
            role.pending = false;
            renderReference();
            onChange();
          }
        }
      },
    });
    return role;
  }

  function renderRoles() {
    betaSceneCastPeople.value = String(settings.peopleCount);
    for (const option of betaSceneCastPeople.options) {
      option.disabled = Number(option.value) + Number(settings.addPet) > maxSubjects();
    }
    betaSceneCastPet.checked = settings.addPet;
    betaSceneCastPet.disabled = settings.peopleCount >= maxSubjects();
    const active = activeRoles();
    for (const role of roles) role.section.hidden = !active.includes(role);
  }
  betaSceneCastPeople.addEventListener("change", () => {
    settings.peopleCount = Number(betaSceneCastPeople.value);
    renderRoles();
    onChange();
  });
  betaSceneCastPet.addEventListener("change", () => {
    settings.addPet = betaSceneCastPet.checked;
    renderRoles();
    onChange();
  });
  renderRoles();

  function renderOutput(models) {
    const options = sceneCastOutputOptions(models, { currentRatio: ratioSelect.value,
      currentResolution: resolutionSelect.value, currentQuality: qualitySelect.value });
    fillSelect(ratioSelect, options.ratioOptions, options.ratio);
    ratioSelect.disabled = false;
    fillSelect(resolutionSelect, options.resolutionOptions, options.resolution);
    qualityField.classList.toggle("hidden", !options.qualityModelCount);
    qualityLabel.textContent = options.qualityModelCount < models.length ? "质量档（仅 GPT）" : "质量档";
    fillSelect(qualitySelect, options.qualityOptions, options.quality);
  }

  function reason(models) {
    if (betaSceneCastFields.hidden || !config) return "";
    const active = activeRoles();
    if (!active.length) return "请选择至少一位人物或一只宠物";
    if (active.some(role => role.pending)) return "正在读取角色参考图";
    if (commonPromptInput.value.trim().length > config.maxDescriptionLength) return `补充要求最多 ${config.maxDescriptionLength} 字`;
    if (models.length && !resolutionSelect.value) return "所选模型没有共同分辨率";
    if (models.some(model => model.qualityOptions?.length) && !qualitySelect.value) return "所选模型没有共同质量档";
    if (active.length > maxSubjects()) return `人物和宠物合计最多 ${maxSubjects()} 个角色`;
    const policy = config.imagePolicy || {};
    const referenceBytes = active.reduce((total, role) => total + (role.image?.size || 0), 0);
    if (referenceBytes > policy.maxTotalBytes) return `角色参考图合计不得超过 ${formatBytes(policy.maxTotalBytes)}`;
    for (const image of sourceImages()) {
      const issue = imageSizeIssue(image, policy);
      if (issue) return issue;
      if (image.size + referenceBytes > policy.maxTotalBytes) return `${image.name} 和角色参考图合计不得超过 ${formatBytes(policy.maxTotalBytes)}`;
    }
    return "";
  }

  function payload() {
    const requirements = commonPromptInput.value.trim();
    const personImages = activePeople().map(role => role.image ? descriptor(role.image) : null);
    const last = personImages.findLastIndex(Boolean);
    const referenceImages = {
      ...(last >= 0 ? { people: personImages.slice(0, last + 1) } : {}),
      ...(settings.addPet && pet.image ? { pet: descriptor(pet.image) } : {}),
    };
    return {
      cast: { people: activePeople().map(role => traitsFor(role.traits, role.image)),
        pets: settings.addPet ? [traitsFor(pet.traits, pet.image)] : [], interaction: "auto" },
      ...(requirements ? { requirements } : {}),
      ...(Object.keys(referenceImages).length ? { referenceImages } : {}),
    };
  }

  return {
    configure(value) { config = value; renderRoles(); },
    setVisible(visible) {
      betaSceneCastFields.hidden = !visible;
      if (visible && config?.maxDescriptionLength) commonPromptInput.maxLength = config.maxDescriptionLength;
      else commonPromptInput.removeAttribute("maxlength");
    },
    candidate: model => Boolean(config?.modelKeys?.includes(model.key)),
    defaultModelKey: () => config?.defaultModelKey,
    snapshot: () => normalizeBetaSceneCastState(settings),
    reason,
    renderOutput,
    payload,
    buildItems(cases, models, startedAt) {
      if (!cases.length) throw new Error("请选择图片样本集");
      if (!models.length) throw new Error("请选择出图模型");
      const ratio = ratioSelect.value, resolution = resolutionSelect.value, quality = qualitySelect.value;
      return cases.flatMap((sample, sampleIndex) => models.map((model, modelIndex) => ({
        attempt: 1, caseId: sample.caseId, sampleId: sample.caseId,
        input: { featureMode: "sceneCast", modelKey: model.key, ratio, resolution,
          ...(model.qualityOptions?.length ? { quality } : {}) },
        label: `${sample.label} · ${model.label}`, modelLabel: model.label,
        runId: createBetaRunId({ modelKey: model.key, sequence: sampleIndex * models.length + modelIndex + 1, startedAt }),
      })));
    },
  };
}
