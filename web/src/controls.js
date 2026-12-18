import { bindJsonPanel, confirmReplacement, updateJsonPanel } from "./json-panel.js";
import { parameterError, parseSketchInput } from "./input-validation.js";
import { bindDimensionEditor } from "./dimension-editor.js";
import { api } from "./editor-api.js";
import { fitSketch, zoomBy } from "./sketch-view.js";
import { showToast, resetSelection, uiState } from "./editor-state.js";
import { renderAll, selectRestriction } from "./panels.js";
import { nameDocument, loadPresetSlide30, loadPresetRectangle, loadPresetAll9Constraints, loadPresetLinkage } from "./presets.js";
import { activateConstraintButton, setActiveTool } from "./tools.js";

function deleteSelection() {
  const { selectedRestrictionId, selectedSegmentIds, selectedPointIds } = uiState;
  if (selectedRestrictionId !== null) {
    api.removeRestriction(selectedRestrictionId);
  } else {
    const ids = [...selectedSegmentIds, ...selectedPointIds];
    if (!ids.length) return false;
    api.deletePrimitives(ids);
  }
  resetSelection();
  setActiveTool("select");
  return true;
}

export function bindControls() {
  bindDimensionEditor(renderAll);
  bindJsonPanel();
  const compact = matchMedia("(max-width: 720px) and (max-height: 700px)");
  const diagnostics = document.querySelector(".diagnostics");
  const sizeDiagnostics = () => { diagnostics.open = !compact.matches; };
  sizeDiagnostics();
  compact.addEventListener("change", sizeDiagnostics);
  document.querySelectorAll(".tool-btn").forEach(btn => {
    btn.addEventListener("click", () => setActiveTool(btn.dataset.tool));
  });

  document.querySelectorAll(".constraint-btn").forEach(btn => {
    btn.addEventListener("click", () => activateConstraintButton(btn.dataset.constraint));
  });

  const presets = { presetSlide30: loadPresetSlide30, presetRect: loadPresetRectangle,
    presetAll9: loadPresetAll9Constraints, presetLinkage: loadPresetLinkage };
  for (const [id, load] of Object.entries(presets)) {
    document.getElementById(id).addEventListener("click", async () => {
      if (await confirmReplacement("Открыть пример")) load();
    });
  }

  document.getElementById("snapGridToggle").addEventListener("change", (e) => {
    uiState.snapToGrid = e.target.checked;
  });

  document.getElementById("autoSolveToggle").addEventListener("change", (e) => {
    api.setAutoSolve(e.target.checked);
    renderAll();
  });

  document.getElementById("btnSolveNow").addEventListener("click", () => {
    api.solveSketch();
    renderAll();
    showToast(api.getAllPrimitives().solver.converged
      ? "СЛАУ решена"
      : "Не удалось удовлетворить ограничения");
  });

  document.getElementById("btnResetView").addEventListener("click", fitSketch);
  document.getElementById("zoomIn").addEventListener("click", () => zoomBy(1.2));
  document.getElementById("zoomOut").addEventListener("click", () => zoomBy(1 / 1.2));

  document.getElementById("btnClearSketch").addEventListener("click", async () => {
    if (!(await confirmReplacement("Очистить"))) return;
    api.clearSketch();
    resetSelection();
    nameDocument("Новый эскиз");
    setActiveTool("select");
    fitSketch();
    showToast("Рабочее поле очищено");
  });

  document.addEventListener("keydown", e => {
    if (document.getElementById("viewEditor").classList.contains("hidden") || document.querySelector("dialog[open]") ||
        e.defaultPrevented || e.isComposing) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      if (uiState.activeTool !== "select" || uiState.activeConstraintTool ||
          e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey ||
          e.target.isContentEditable || e.target.closest("input, textarea, select, [role=textbox]") ||
          document.getElementById("sketchLibrary").matches(":popover-open") ||
          uiState.draggingPointId !== null || uiState.draggingSegmentId !== null || uiState.isPanning || uiState.marquee) return;
      if (deleteSelection()) e.preventDefault();
      return;
    }
    if (e.key !== "Escape") return;
    if (uiState.marquee) {
      uiState.marquee = null;
      renderAll();
      return;
    }
    resetSelection();
    setActiveTool("select");
  });

  function cancelParameter() {
    resetSelection();
    setActiveTool("select");
  }
  document.getElementById("paramModal").addEventListener("cancel", cancelParameter);
  document.getElementById("paramModalCancel").addEventListener("click", cancelParameter);
  document.getElementById("paramModalCloseBtn").addEventListener("click", cancelParameter);
  document.getElementById("paramForm").addEventListener("input", e => e.target.setCustomValidity(""));
  document.getElementById("paramForm").addEventListener("submit", e => {
    e.preventDefault();
    uiState.pendingModalCallback?.();
  });

  // Делегирование событий в браузере ограничений и примитивов
  document.getElementById("restrictionsList").addEventListener("click", (e) => {
    const select = e.target.closest("[data-select-restriction]");
    if (select) selectRestriction(Number(select.dataset.selectRestriction));
    const btn = e.target.closest("[data-remove-restriction]");
    if (btn) {
      const rid = Number(btn.dataset.removeRestriction);
      api.removeRestriction(rid);
      renderAll();
      showToast("Ограничение снято");
    }
  });

  document.getElementById("restrictionsList").addEventListener("change", (e) => {
    const input = e.target;
    const { editRestriction, editFixX, editFixY } = input.dataset;
    const id = Number(editRestriction ?? editFixX ?? editFixY);
    const r = api.getAllPrimitives().restrictions.find(item => item.id === id);
    if (!r) return;
    const value = input.valueAsNumber;
    const error = parameterError(r.type, value);
    if (error) {
      input.value = editFixY ? r.value2 : r.value;
      showToast(error);
      return;
    }
    api.updateRestriction(id, editFixY ? r.value : value, editFixY ? value : r.value2);
    renderAll();
    showToast(`Параметр обновлён до ${value}`);
  });

  document.getElementById("primitivesList").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-primitive]");
    if (btn) {
      const pid = Number(btn.dataset.removePrimitive);
      api.deletePrimitive(pid);
      renderAll();
      showToast("Примитив удален");
    }
  });

  // Переключение правых вкладок (Ограничения / Примитивы / JSON)
  function switchRightTab(tab) {
    const rBtn = document.getElementById("rightTabRestrictions");
    const pBtn = document.getElementById("rightTabPrimitives");
    const jBtn = document.getElementById("rightTabJson");
    const rPan = document.getElementById("panelRestrictions");
    const pPan = document.getElementById("panelPrimitives");
    const jPan = document.getElementById("panelJson");

    rPan.classList.toggle("hidden", tab !== "restrictions");
    pPan.classList.toggle("hidden", tab !== "primitives");
    jPan.classList.toggle("hidden", tab !== "json");
    if (tab === "json") updateJsonPanel();

    for (const [name, btn] of [["restrictions", rBtn], ["primitives", pBtn], ["json", jBtn]]) {
      if (name === tab) btn.setAttribute("aria-current", "true");
      else btn.removeAttribute("aria-current");
    }
  }

  document.getElementById("rightTabRestrictions").addEventListener("click", () => switchRightTab("restrictions"));
  document.getElementById("rightTabPrimitives").addEventListener("click", () => switchRightTab("primitives"));
  document.getElementById("rightTabJson").addEventListener("click", () => switchRightTab("json"));

  document.getElementById("btnLoadJson").addEventListener("click", async () => {
    try {
      const area = document.getElementById("jsonSerializerArea");
      const data = parseSketchInput(area.value);
      const empty = !(data.primitives ?? data.points).length && api.getAllPrimitives().primitives.length > 0;
      if (!(await confirmReplacement("Загрузить", { importing: true, empty }))) return;
      api.loadSketch(data);
      resetSelection();
      nameDocument("Импортированный эскиз");
      setActiveTool("select");
      fitSketch();
      showToast("Эскиз загружен из JSON");
    } catch (err) {
      showToast(err instanceof SyntaxError ? "Проверьте синтаксис JSON. " + err.message : err.message);
    }
  });

  function switchMainTab(tab) {
    document.getElementById("viewEditor").classList.toggle("hidden", tab !== "editor");
    document.getElementById("viewMatrix").classList.toggle("hidden", tab !== "matrix");

    for (const [name, id] of [["editor", "tabBtnEditor"], ["matrix", "tabBtnMatrix"]]) {
      const btn = document.getElementById(id);
      if (name === tab) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    }

    renderAll();
  }

  document.getElementById("tabBtnEditor").addEventListener("click", () => switchMainTab("editor"));
  document.getElementById("tabBtnMatrix").addEventListener("click", () => switchMainTab("matrix"));
}
