import { api } from "./editor-api.js";
import { showToast } from "./editor-state.js";

const area = document.getElementById("jsonSerializerArea");
const reset = document.getElementById("btnResetJson");
const panel = document.getElementById("panelJson");
let initialSketch, exportedText, exportedState;
let isExample = false;

function hasDraft() {
  return exportedText !== undefined && area.value !== exportedText;
}

export function updateJsonPanel(force = false) {
  if (panel.classList.contains("hidden")) return;
  const state = api.getAllPrimitives();
  if (!force && (hasDraft() || exportedState === state)) return;
  exportedState = state;
  exportedText = JSON.stringify(JSON.parse(api.serializeSketch()), null, 2);
  if (area.value !== exportedText) area.value = exportedText;
  reset.hidden = true;
}

export function startDocument(example) {
  isExample = example;
  initialSketch = api.serializeSketch();
  exportedState = undefined;
  exportedText = undefined;
  updateJsonPanel(true);
}

// An imported sketch cannot be recovered from the example library.
export async function confirmReplacement(action, { importing = false, empty = false } = {}) {
  const draft = !importing && hasDraft();
  const changed = initialSketch !== api.serializeSketch();
  const imported = !isExample && api.getAllPrimitives().primitives.length > 0;
  if (!draft && !changed && !imported && !empty) return true;
  const dialog = document.getElementById("replaceDialog");
  document.getElementById("replaceTitle").textContent = action === "Очистить" ? "Очистить эскиз?" : "Заменить эскиз?";
  document.getElementById("replaceAction").textContent = action;
  document.getElementById("replaceMessage").textContent = draft
    ? "Текущий эскиз и черновик JSON будут заменены."
    : "Текущий эскиз будет заменён. Отменить это действие нельзя.";
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise(resolve => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "replace"), { once: true });
  });
}

export function bindJsonPanel() {
  area.addEventListener("input", () => {
    reset.hidden = !hasDraft();
    if (reset.hidden) updateJsonPanel();
  });
  reset.addEventListener("click", () => updateJsonPanel(true));
  document.getElementById("btnCopyJson").addEventListener("click", async () => {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(area.value);
      else {
        area.select();
        if (!document.execCommand("copy")) throw new Error();
      }
      showToast("JSON скопирован");
    } catch {
      area.select();
      showToast("Не удалось скопировать JSON. Скопируйте выделенный текст вручную.");
    }
  });
}
