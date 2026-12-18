import { api } from "./editor-api.js";
import { parameterError } from "./input-validation.js";
import { showToast, uiState, resetSelection } from "./editor-state.js";
import { renderAll } from "./panels.js";
import { RestrictionMeta } from "./restriction-meta.js";

export function setActiveTool(toolName) {
  document.getElementById("paramModal").close();
  uiState.pendingModalCallback = null;
  if (toolName !== "select") resetSelection();
  uiState.activeTool = toolName;
  uiState.activeConstraintTool = null;
  uiState.segmentStart = null;

  uiState.selectedRestrictionId = null;
  uiState.hoveredRestrictionId = null;
  renderAll();
}

function openParamModal(type, { title, desc, label1, default1, label2 = null, default2 = 0 }, onConfirm) {
  const modal = document.getElementById("paramModal");
  document.getElementById("paramModalTitle").textContent = title;
  document.getElementById("paramModalDesc").textContent = desc;
  document.getElementById("paramInput1Label").textContent = label1;
  const in1 = document.getElementById("paramInput1");
  in1.value = Number(default1.toFixed(6));
  in1.setCustomValidity("");

  const wrap2 = document.getElementById("paramInput2Wrapper");
  const in2 = document.getElementById("paramInput2");
  in2.disabled = !label2;
  in2.setCustomValidity("");
  if (label2) {
    wrap2.classList.remove("hidden");
    document.getElementById("paramInput2Label").textContent = label2;
    in2.value = Number(default2.toFixed(6));
  } else {
    wrap2.classList.add("hidden");
  }

  uiState.pendingModalCallback = () => {
    for (const input of label2 ? [in1, in2] : [in1]) {
      input.setCustomValidity(parameterError(type, input.valueAsNumber));
      if (!input.reportValidity()) return;
    }
    uiState.pendingModalCallback = null;
    modal.close();
    onConfirm(in1.valueAsNumber, in2.valueAsNumber);
  };

  modal.showModal();
  in1.focus();
  in1.select();
}

export function tryApplyConstraintFromSelection(type) {
  const pts = uiState.selectedPointIds.filter(id => api.findPoint(id));
  const segs = uiState.selectedSegmentIds.filter(id => api.findSegment(id));

  if (type === "COINCIDENT" && pts.length >= 2) {
    api.applyRestriction("COINCIDENT", [pts[0], pts[1]], []);
    uiState.selectedPointIds = [];
    uiState.activeConstraintTool = null;

    showToast("Наложено ограничение: Совпадение двух точек");
    renderAll();
    return true;
  }

  if (type === "DISTANCE") {
    let p1 = null, p2 = null, sId = [];
    if (pts.length >= 2) {
      p1 = api.findPoint(pts[0]);
      p2 = api.findPoint(pts[1]);
    } else if (segs.length >= 1) {
      const seg = api.findSegment(segs[0]);
      if (seg) {
        p1 = seg.p1_ref;
        p2 = seg.p2_ref;
        sId = [seg.id];
      }
    }
    if (p1 && p2) {
      const curDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      openParamModal(type, {
        title: "Ограничение: Расстояние (d)",
        desc: `Задайте расстояние между ${p1.label} и ${p2.label}:`,
        label1: "Расстояние d (мм):",
        default1: curDist
      }, (val) => {
        api.applyRestriction("DISTANCE", [p1.id, p2.id], sId, val);
        uiState.selectedPointIds = [];
        uiState.selectedSegmentIds = [];
        uiState.activeConstraintTool = null;

        showToast(`Наложено расстояние d = ${val} мм`);
        renderAll();
      });
      return true;
    }
  }

  if ((type === "PARALLEL" || type === "PERPENDICULAR") && segs.length >= 2) {
    const s1 = api.findSegment(segs[0]);
    const s2 = api.findSegment(segs[1]);
    if (s1 && s2) {
      api.applyRestriction(type, [s1.p1_id, s1.p2_id, s2.p1_id, s2.p2_id], [s1.id, s2.id]);
      uiState.selectedSegmentIds = [];
      uiState.activeConstraintTool = null;

      showToast(`Наложено ограничение: ${RestrictionMeta[type].name}`);
      renderAll();
      return true;
    }
  }

  if (type === "VERTICAL" || type === "HORIZONTAL") {
    let pIds = null, sIds = [];
    if (segs.length >= 1) {
      const s = api.findSegment(segs[0]);
      if (s) { pIds = [s.p1_id, s.p2_id]; sIds = [s.id]; }
    } else if (pts.length >= 2) {
      pIds = [pts[0], pts[1]];
    }
    if (pIds) {
      api.applyRestriction(type, pIds, sIds);
      uiState.selectedPointIds = [];
      uiState.selectedSegmentIds = [];
      uiState.activeConstraintTool = null;

      showToast(`Наложено ограничение: ${RestrictionMeta[type].name}`);
      renderAll();
      return true;
    }
  }

  if (type === "ANGLE" && segs.length >= 2) {
    const s1 = api.findSegment(segs[0]);
    const s2 = api.findSegment(segs[1]);
    if (s1 && s2 && s1.p1_ref && s1.p2_ref && s2.p1_ref && s2.p2_ref) {
      const ux = s1.p2_ref.x - s1.p1_ref.x, uy = s1.p2_ref.y - s1.p1_ref.y;
      const vx = s2.p2_ref.x - s2.p1_ref.x, vy = s2.p2_ref.y - s2.p1_ref.y;
      const dot = ux * vx + uy * vy;
      const l1 = Math.max(1e-9, Math.hypot(ux, uy)), l2 = Math.max(1e-9, Math.hypot(vx, vy));
      const curAngle = Math.acos(Math.max(-1, Math.min(1, dot / (l1 * l2)))) * 180 / Math.PI;
      openParamModal(type, {
        title: "Угол между отрезками",
        desc: `Задайте угол между отрезками ${s1.label} и ${s2.label}:`,
        label1: "Угол в градусах",
        default1: curAngle
      }, (val) => {
        api.applyRestriction("ANGLE", [s1.p1_id, s1.p2_id, s2.p1_id, s2.p2_id], [s1.id, s2.id], val);
        uiState.selectedSegmentIds = [];
        uiState.activeConstraintTool = null;

        showToast(`Задан угол ${val}°`);
        renderAll();
      });
      return true;
    }
  }

  if (type === "POINT_ON_LINE" && pts.length >= 1 && segs.length >= 1) {
    const pt = api.findPoint(pts[0]);
    const seg = api.findSegment(segs[0]);
    if (pt && seg) {
      api.applyRestriction("POINT_ON_LINE", [pt.id, seg.p1_id, seg.p2_id], [seg.id]);
      uiState.selectedPointIds = [];
      uiState.selectedSegmentIds = [];
      uiState.activeConstraintTool = null;

      showToast(`Наложено ограничение: ${pt.label} принадлежит прямой ${seg.label}`);
      renderAll();
      return true;
    }
  }

  if (type === "FIX_POINT" && pts.length >= 1) {
    const pt = api.findPoint(pts[0]);
    if (pt) {
      openParamModal(type, {
        title: `Фиксация точки ${pt.label}`,
        desc: "Задайте координаты фиксации.",
        label1: "Координата X, мм",
        default1: pt.x,
        label2: "Координата Y, мм",
        default2: pt.y
      }, (xc, yc) => {
        api.applyRestriction("FIX_POINT", [pt.id], [], xc, yc);
        uiState.selectedPointIds = [];
        uiState.activeConstraintTool = null;

        showToast(`Точка ${pt.label} зафиксирована в (${xc}, ${yc})`);
        renderAll();
      });
      return true;
    }
  }

  return false;
}

export function activateConstraintButton(type) {
  uiState.selectedRestrictionId = null;
  uiState.hoveredRestrictionId = null;
  document.getElementById("paramModal").close();
  uiState.pendingModalCallback = null;
  // Если нужные объекты уже выделены — сразу применяем ограничение
  if (tryApplyConstraintFromSelection(type)) return;

  // Иначе включаем интерактивный режим пошагового выбора примитивов на холсте
  uiState.activeConstraintTool = type;
  uiState.segmentStart = null;
  uiState.selectedPointIds = [];
  uiState.selectedSegmentIds = [];

  renderAll();
}

const toolInfo = {
  select: ["Выбор", "Тяните рамку для выбора. Сдвиг вида — средняя или правая кнопка мыши."],
  point: ["Точка", "Укажите положение новой точки."],
  segment: ["Отрезок", "Укажите начало и конец. Щелчок по точке связывает концы."],
  delete: ["Удаление", "Выберите точку или отрезок для удаления."]
};

export function updateToolDisplay() {
  const type = uiState.activeConstraintTool;
  for (const button of document.querySelectorAll(".tool-btn, .constraint-btn")) {
    const active = type ? button.dataset.constraint === type : button.dataset.tool === uiState.activeTool;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active);
  }
  const [name, hint] = toolInfo[uiState.activeTool];
  document.getElementById("modePromptBadge").textContent = type ? RestrictionMeta[type].name : name;
  const hints = {
    COINCIDENT: "Выберите две точки для совмещения.",
    DISTANCE: "Выберите отрезок или две точки.",
    PARALLEL: "Выберите два отрезка.",
    PERPENDICULAR: "Выберите два отрезка.",
    VERTICAL: "Выберите отрезок или две точки.",
    HORIZONTAL: "Выберите отрезок или две точки.",
    ANGLE: "Выберите два отрезка, чтобы задать угол в градусах.",
    POINT_ON_LINE: "Выберите точку и отрезок в любом порядке.",
    FIX_POINT: "Выберите точку для фиксации."
  };
  let prompt = hints[type] || hint;
  if (!type && uiState.activeTool === "select") {
    if (uiState.selectedRestrictionId !== null) {
      const selected = api.getAllPrimitives().restrictions.find(r => r.id === uiState.selectedRestrictionId);
      prompt = selected?.type === "DISTANCE" || selected?.type === "ANGLE"
        ? "Двойной щелчок по размеру — изменить. Delete — снять связь."
        : "Delete — снять связь. Esc — снять выделение.";
    } else if (uiState.selectedPointIds.length || uiState.selectedSegmentIds.length) {
      prompt = "Delete — удалить. Shift + щелчок — изменить выделение.";
    }
  }
  document.getElementById("modeHintText").textContent = prompt;
}
