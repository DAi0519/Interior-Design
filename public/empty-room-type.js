/**
 * [INPUT]: 依赖共享选项网格、条件字段、空房房型目录及其他类型长度策略
 * [OUTPUT]: 提供房间类型归一化、其他类型条件必填校验，以及按设计功能保留无默认值的房型草稿。恢复成片所用房型及具体类型。
 * [POS]: public 的空房专属输入层，管理客户显式选择及“其他”具体类型，不推断或默认房间功能
 * [PROTOCOL]: 变更时更新此头部，然后检查 CLAUDE.md
 */

import { bindChoiceGrid, bindConditionalField } from "./design-system/form-controls.js";

export function normalizeRoomTypeSelection(value, roomTypes) {
  const normalized = String(value || "").trim();
  return (roomTypes || []).includes(normalized) ? normalized : "";
}

export function normalizeOtherRoomTypeDetail(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

export function roomTypeSelectionValidation({
  detail,
  detailMaxLength,
  roomTypes,
  selection,
}) {
  const roomType = normalizeRoomTypeSelection(selection, roomTypes);
  if (!roomType) return { field: "roomType", message: "请选择房间类型" };
  if (roomType !== "其他") return { field: null, message: null };
  const normalizedDetail = normalizeOtherRoomTypeDetail(detail);
  if (!normalizedDetail) {
    return { field: "roomTypeDetail", message: "请填写具体空间类型" };
  }
  if (normalizedDetail.length > detailMaxLength) {
    return {
      field: "roomTypeDetail",
      message: `具体空间类型不能超过 ${detailMaxLength} 个字符`,
    };
  }
  return { field: null, message: null };
}

export function bindEmptyRoomType({ onChange, root }) {
  let roomTypes = [];
  let selection = "";
  let scope;
  const drafts = new Map();
  let detailMaxLength = 40;
  const doc = root.ownerDocument;
  const detailField = doc.createElement("div");
  const detailLabel = doc.createElement("label");
  const detailInput = doc.createElement("input");
  detailField.className = "room-type-detail hidden";
  detailLabel.className = "room-type-detail-label form-input-label";
  detailLabel.textContent = "具体空间类型";
  detailInput.className = "room-type-detail-input form-input";
  detailInput.type = "text";
  detailInput.placeholder = "例如：衣帽间、影音室";
  detailInput.autocomplete = "off";
  detailLabel.append(detailInput);
  detailField.append(detailLabel);
  root.insertAdjacentElement("afterend", detailField);
  const showDetail = bindConditionalField(detailField, detailInput, { required: true });
  const choices = bindChoiceGrid(root, { optionClass: "room-type-option", keyAttribute: "data-room-type",
    onSelect(roomType) {
      selection = normalizeRoomTypeSelection(roomType, roomTypes);
      render();
      choices.focus(selection);
      onChange(selection);
    },
  });

  function render() {
    choices.render(roomTypes.map(value => ({ value, label: value })), [selection]);
    showDetail(selection === "其他");
    detailInput.maxLength = detailMaxLength;
  }
  detailInput.addEventListener("input", () => onChange(selection));

  return {
    restore({ roomType, roomTypeDetail }) {
      selection = normalizeRoomTypeSelection(roomType, roomTypes);
      detailInput.value = roomTypeDetail || "";
      render();
      onChange(selection);
    },
    focusInvalid() {
      const validation = roomTypeSelectionValidation({
        detail: detailInput.value,
        detailMaxLength,
        roomTypes,
        selection,
      });
      if (validation.field === "roomTypeDetail") detailInput.focus();
      else choices.focus();
    },
    requestFields() {
      return {
        roomType: selection,
        ...(selection === "其他"
          ? { roomTypeDetail: normalizeOtherRoomTypeDetail(detailInput.value) }
          : {}),
      };
    },
    setOptions(nextRoomTypes, nextDetailMaxLength) {
      roomTypes = [...new Set(nextRoomTypes || [])];
      detailMaxLength = Number.isInteger(nextDetailMaxLength)
        ? nextDetailMaxLength
        : detailMaxLength;
      selection = normalizeRoomTypeSelection(selection, roomTypes);
      render();
    },
    setScope(nextScope) {
      if (scope === nextScope) return;
      drafts.set(scope, { selection, detail: detailInput.value });
      scope = nextScope;
      const draft = drafts.get(scope);
      selection = normalizeRoomTypeSelection(draft?.selection, roomTypes);
      detailInput.value = draft?.detail ?? "";
      render();
    },
    validation() {
      return roomTypeSelectionValidation({
        detail: detailInput.value,
        detailMaxLength,
        roomTypes,
        selection,
      });
    },
    value() {
      return selection;
    },
  };
}
