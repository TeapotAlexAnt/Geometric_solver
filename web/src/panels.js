import { updateJsonPanel } from "./json-panel.js";
import { api } from "./editor-api.js";
import { renderSketch } from "./sketch-view.js";
import { uiState } from "./editor-state.js";
import { RestrictionMeta } from "./restriction-meta.js";
import { icon } from "./icons.js";
import { updateToolDisplay } from "./tools.js";
import { mathMarkup, numberTex } from "./math.js";

const htmlEntities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, char => htmlEntities[char]);
}

function variableTex(index, step = false) {
  const axis = index % 2 === 0 ? "x" : "y";
  return (step ? "\\delta " : "\\Delta ") + axis + "_{" + (Math.floor(index / 2) + 1) + "}";
}

function renderGradient(row) {
  if (!row.df_row.length) return mathMarkup("0");
  if (row.df_row.some(([, value]) => !Number.isFinite(value))) return "—";
  const terms = row.df_row.map(([index, value]) => mathMarkup(
    "\\frac{\\partial f_{" + row.eqIndex + "}}{\\partial (" + variableTex(index) + ")}="
    + numberTex(value, 3)
  ));
  return '<div class="math-gradient">' + terms.join("") + "</div>";
}

export function renderAll() {
  const state = api.getAllPrimitives();
  if (!state.restrictions.some(r => r.id === uiState.selectedRestrictionId)) uiState.selectedRestrictionId = null;
  updateToolDisplay();
  renderSketch();
  updateHeaderStatus();
  renderRestrictionsBrowser();
  renderPrimitivesBrowser();
  updateJsonPanel();
  if (!document.getElementById("viewMatrix").classList.contains("hidden")) renderMatrixInspector();
  updateSelectionBadge();
}

function updateHeaderStatus() {
  const state = api.getAllPrimitives();
  const { dof, totalVars, totalEqs, dependentEqs } = state.dofInfo;
  const res = state.solver;

  document.getElementById("autoSolveToggle").checked = res.auto_solve;
  document.getElementById("dofValue").textContent = dof;
  document.getElementById("iterValue").textContent = res.current ? res.iterations : "—";
  document.getElementById("residualValue").innerHTML = res.current && Number.isFinite(res.max_residual)
    ? mathMarkup(numberTex(res.max_residual, 2))
    : "—";
  const dimension = res.last_jacobian.length;
  document.getElementById("slaeDimBadge").innerHTML =
    res.current ? `${dimension} × ${dimension} ${mathMarkup(`(m=${totalEqs},\\; n=${totalVars})`)}` : "—";

  const eqBadge = document.getElementById("equilibriumBadge");
  if (!res.current && state.restrictions.length) {
    eqBadge.textContent = "Нужен пересчёт";
    eqBadge.dataset.state = "paused";
  } else if (res.converged || state.restrictions.length === 0) {
    eqBadge.textContent = "Равновесие";
    eqBadge.dataset.state = "ready";
  } else {
    eqBadge.textContent = "Конфликт";
    eqBadge.dataset.state = "error";
  }

  const defBadge = document.getElementById("modelDefBadge");
  if (state.points.length === 0) {
    defBadge.textContent = "Пустой эскиз";
  } else if (res.current && !res.converged) {
    defBadge.textContent = res.invalid_directions.length ? "Проверьте направления отрезков" : "Связи не выполнены";
  } else {
    defBadge.textContent = dof ? "Недоопределён" : "Полностью определён";
    if (dependentEqs) defBadge.textContent += ` · Зависимых уравнений: ${dependentEqs}`;
  }

  document.getElementById("countRestrictions").textContent = state.restrictions.length;
  document.getElementById("countPrimitives").textContent = state.standalonePoints.length + state.segments.length;
}

function describeRestrictionTargets(r) {
  const pLabels = r.p_ids.map(pid => api.findPoint(pid)?.displayName || `P${pid}`);
  const sLabels = r.seg_ids.map(sid => api.findSegment(sid)?.label || `L${sid}`);
  if (r.type === "COINCIDENT" || r.type === "DISTANCE") {
    return sLabels.length ? `${sLabels[0]} (${pLabels.join(" – ")})` : pLabels.join(" ↔ ");
  }
  if (r.type === "PARALLEL" || r.type === "PERPENDICULAR" || r.type === "ANGLE") {
    return sLabels.length >= 2 ? `${sLabels[0]}, ${sLabels[1]}` : pLabels.join(", ");
  }
  if (r.type === "VERTICAL" || r.type === "HORIZONTAL") {
    return sLabels.length ? `${sLabels[0]} (${pLabels.join("–")})` : pLabels.join("–");
  }
  if (r.type === "POINT_ON_LINE") {
    return `${pLabels[0]} на ${sLabels[0] || (pLabels[1] + "–" + pLabels[2])}`;
  }
  if (r.type === "FIX_POINT") {
    return `${pLabels[0]} (${r.value.toFixed(1)}, ${r.value2.toFixed(1)})`;
  }
  return pLabels.join(", ");
}

export function selectRestriction(id, reveal = false) {
  uiState.selectedRestrictionId = id;
  uiState.selectedPointIds = [];
  uiState.selectedSegmentIds = [];
  uiState.segmentStart = null;
  uiState.activeConstraintTool = null;
  uiState.activeTool = "select";
  document.getElementById("rightTabRestrictions").click();
  renderAll();
  const row = document.querySelector(`[data-select-restriction="${id}"]`);
  if (reveal) row?.parentElement.scrollIntoView({ block: "nearest" });
  else row?.focus({ preventScroll: true });
}

const listMarkup = new WeakMap();

// Updating solver diagnostics should not reset the model tree or its scroll offset.
function updateList(list, html) {
  if (listMarkup.get(list) === html && !list.querySelector("input, details:not([open]) .selected")) return;
  listMarkup.set(list, html);
  const panel = list.parentElement;
  const top = panel.scrollTop;
  list.innerHTML = html;
  if (top) panel.scrollTop = top;
}

function renderRestrictionsBrowser() {
  const list = document.getElementById("restrictionsList");
  const { restrictions } = api.getAllPrimitives();
  if (!restrictions.length) {
    updateList(list, '<p class="empty">Ограничений пока нет. Выберите связь на панели инструментов.</p>');
    return;
  }
  const collapsed = new Map([...list.querySelectorAll("details")].map(el => [el.dataset.group, !el.open]));
  const groups = new Map([["Размеры", []], ["Геометрические связи", []], ["Совпадения", []]]);
  for (const r of restrictions) {
    const dimension = r.type === "DISTANCE" || r.type === "ANGLE";
    const group = dimension ? "Размеры" : r.type === "COINCIDENT" ? "Совпадения" : "Геометрические связи";
    groups.get(group).push(r);
  }
  function row(r) {
    const selected = r.id === uiState.selectedRestrictionId;
    const name = RestrictionMeta[r.type].name;
    const violated = r.invalidDirection || (r.residual !== null && r.residual >= 1e-3);
    const displayName = r.type === "DISTANCE" ? "Длина" : r.type === "ANGLE" ? "Угол" : r.type === "POINT_ON_LINE" ? "Точка на прямой" : name.replace(/ (отрезков|отрезка|точки)$/, "");
    const value = r.type === "DISTANCE" ? `${Number(r.value.toFixed(2))} мм` : r.type === "ANGLE" ? `${Number(r.value.toFixed(2))}°` : "";
    const field = (label, attr, value) =>
      `<label>${label}<input type="number" step="any" value="${value}" data-${attr}="${r.id}"></label>`;
    let detail = "";
    if (selected) {
      let inputs = "";
      if (r.type === "DISTANCE" || r.type === "ANGLE") {
        inputs = field(r.type === "ANGLE" ? "Угол, °" : "Длина, мм", "edit-restriction", r.value);
      } else if (r.type === "FIX_POINT") {
        inputs = field("X, мм", "edit-fix-x", r.value) + field("Y, мм", "edit-fix-y", r.value2);
      }
      const residual = Number.isFinite(r.residual) ? mathMarkup(numberTex(r.residual, 2)) : "—";
      const diagnostic = r.invalidDirection ? "Проверьте направление" :
        r.type === "COINCIDENT" ? `Расхождение ${residual} мм` : `Невязка ${residual}`;
      detail = `<div class="restriction-detail">${inputs}<footer><span>${diagnostic}</span>
        <button data-remove-restriction="${r.id}">Снять связь</button></footer></div>`;
    }
    return `<div class="restriction-row${selected ? " selected" : ""}${violated ? " violated" : ""}"><button class="restriction-select" data-select-restriction="${r.id}" aria-expanded="${selected}">
      ${icon(r.type)}<span><strong>${displayName}</strong><small>${escapeHtml(describeRestrictionTargets(r))}</small></span><b>${value}</b></button>${detail}</div>`;
  }
  const html = [...groups].filter(([, items]) => items.length).map(([name, items]) => {
    const closed = collapsed.get(name) ?? name === "Совпадения";
    const open = !closed || items.some(r => r.id === uiState.selectedRestrictionId ||
      (r.type === "COINCIDENT" && r.residual >= 1e-3));
    return `<details data-group="${name}" ${open ? "open" : ""}><summary>${icon("chevron")}${name}<small>${items.length}</small></summary>${items.map(row).join("")}</details>`;
  }).join("");
  updateList(list, html);
}

function renderPrimitivesBrowser() {
  const { standalonePoints, segments } = api.getAllPrimitives();
  const row = (p, value) => `<div class="object-row">${icon(p.type === "point" ? "point" : "segment")}
    <span><strong>${escapeHtml(p.displayName ?? p.label)}</strong><small>${value}</small></span>
    <button data-remove-primitive="${p.id}" aria-label="Удалить ${escapeHtml(p.displayName ?? p.label)}">Удалить</button></div>`;
  const rows = standalonePoints.map(p => row(p, `${p.x.toFixed(1)}, ${p.y.toFixed(1)} мм`));
  for (const s of segments) {
    const a = s.p1_ref, b = s.p2_ref;
    rows.push(row(s, `${escapeHtml(a.displayName)}–${escapeHtml(b.displayName)} · ${Math.hypot(a.x - b.x, a.y - b.y).toFixed(1)} мм`));
  }
  updateList(document.getElementById("primitivesList"), rows.join("") || '<p class="empty">В эскизе пока нет объектов.</p>');
}

function matrixNumber(value) {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return "0";
  return Math.abs(value) < 0.01 ? value.toExponential(2) : value.toFixed(2);
}

function renderMatrixInspector() {
  const state = api.getAllPrimitives();
  const { totalVars, totalEqs, rank } = state.dofInfo;
  const { current, variableLabels, eq_details: details, last_jacobian: A, last_rhs: b } = state.solver;
  document.getElementById("linearizationNote").textContent = current && !state.solver.converged
    ? "Конфликт. Система составлена для сохранённых координат."
    : "Сначала идут столбцы X и Y каждой точки, затем множители уравнений. Первые m строк отвечают ограничениям, следующие n строк идут в порядке координат.";
  document.getElementById("matrixStatsPill").innerHTML =
    `Точек: ${state.points.length} · ${mathMarkup(`n=${totalVars},\\; m=${totalEqs}`)} · Ранг якобиана ${rank}`;

  const eqContainer = document.getElementById("analyticalEquationsTable");
  const matContainer = document.getElementById("jacobianMatrixContainer");
  if (!current) {
    eqContainer.innerHTML = '<div class="text-xs text-slate-400 p-3">После последней правки нужен пересчёт.</div>';
    matContainer.innerHTML = '<div class="text-xs text-slate-400 p-3">Нажмите «Пересчитать» во вкладке «Эскиз».</div>';
    return;
  }
  if (details.length === 0) {
    eqContainer.innerHTML = `<div class="text-xs text-slate-400 p-3">Нет ограничений. Все координаты свободны.</div>`;
  } else {
    let rowsHtml = "";
    for (const item of details) {
      const meta = RestrictionMeta[item.restriction.type];
      rowsHtml += `
        <tr class="border-b border-slate-800/80">
          <td class="py-2 px-3 text-amber-200">${mathMarkup(`f_{${item.eqIndex}}`)}</td>
          <td class="py-2 px-3 text-slate-200 font-medium">${meta.name} (${escapeHtml(describeRestrictionTargets(item.restriction))})</td>
          <td class="py-2 px-3 text-slate-200">${mathMarkup(item.tex)}</td>
          <td class="py-2 px-3 text-teal-200">${renderGradient(item)}</td>
          <td class="py-2 px-3 text-right ${!item.restriction.invalidDirection && Number.isFinite(item.f_val) && Math.abs(item.f_val) < 1e-3 ? 'text-emerald-400' : 'text-rose-400'}">${Number.isFinite(item.f_val) ? mathMarkup(numberTex(item.f_val, 2)) : "—"}</td>
        </tr>`;
    }
    eqContainer.innerHTML = `
      <table class="w-full text-left border-collapse text-xs">
        <thead>
          <tr class="border-b border-slate-700 text-slate-400 bg-slate-950/60">
            <th class="py-2 px-3">Ур.</th>
            <th class="py-2 px-3">Ограничение</th>
            <th class="py-2 px-3">Уравнение ${mathMarkup("f_j=0")}</th>
            <th class="py-2 px-3">Частные производные ${mathMarkup("\\partial f_j / \\partial(\\Delta p_i)")}</th>
            <th class="py-2 px-3 text-right">Невязка</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>`;
  }

  // Отрисовка матрицы СЛАУ A и правой части b
  if (A.length === 0) {
    matContainer.innerHTML = `<div class="text-xs text-slate-400 p-3">Для текущих ограничений решать СЛАУ не требуется.</div>`;
    return;
  }

  const multiplier = j => `\\lambda_{${j + 1}}`;
  const equation = j => `f_{${j + 1}}`;
  const pointLabel = i => {
    const name = escapeHtml(variableLabels[Math.floor(i / 2)]);
    return `<span class="math-point-label" title="${name}">${name}</span>`;
  };
  const equationLabel = j => {
    const { restriction: r, numbers, axis } = details[j];
    const title = escapeHtml(`${RestrictionMeta[r.type].name} (${describeRestrictionTargets(r)})`);
    const points = numbers.map(number => `#${number}`).join(", ");
    const text = axis ? `${axis} ${points}` : points;
    return `<span class="math-point-label" title="${title}">${escapeHtml(text)}</span>`;
  };
  const columnLabels = Array.from({ length: totalVars }, (_, i) => mathMarkup(variableTex(i, true)) + pointLabel(i));
  for (let j = 0; j < totalEqs; j++) {
    columnLabels.push(mathMarkup(multiplier(j)) + `<span class="math-point-label">${mathMarkup(equation(j))}</span>`);
  }

  let thead = `<th class="py-1.5 px-2 bg-slate-950 border border-slate-800 text-slate-400">Уравнение</th>`;
  for (const [i, label] of columnLabels.entries()) {
    const group = i >= totalVars ? "multiplier" : i % 2 ? "axis-y" : "axis-x";
    thead += `<th scope="col" class="py-1.5 px-2 bg-slate-950 border border-slate-800 text-right ${group}">${label}</th>`;
  }
  thead += `<th class="py-1.5 px-2 bg-slate-950 border border-slate-800 text-amber-200 text-right">Правая часть ${mathMarkup("b")}</th>`;

  let tbody = "";
  for (let r = 0; r < A.length; r++) {
    const row = new Map(A[r]);
    const i = r - totalEqs;
    const rowLabel = i < 0
      ? mathMarkup(`${equation(r)}=\\partial F/\\partial ${multiplier(r)}`) + equationLabel(r)
      : mathMarkup(`\\partial F/\\partial (${variableTex(i)})`) + pointLabel(i);
    const group = i < 0 ? "multiplier" : i % 2 ? "axis-y" : "axis-x";
    tbody += `<tr${i === 0 ? ' class="coordinate-start"' : ""}><th scope="row" class="py-1 px-2 border border-slate-800 text-left ${group}">${rowLabel}</th>`;
    for (let c = 0; c < A.length; c++) {
      const val = row.has(c) ? row.get(c) : 0;
      const isNonZero = Number.isFinite(val) && val !== 0;
      const cellClass = isNonZero ? "text-emerald-200 font-medium bg-emerald-950/20" : "text-slate-500";
      const coefficient = matrixNumber(val);
      tbody += `<td class="py-1 px-2 border border-slate-800 text-right ${cellClass}${c === totalVars ? " multiplier-start" : ""}">${coefficient}</td>`;
    }
    const bVal = matrixNumber(b[r]);
    tbody += `<td class="py-1 px-2 border border-slate-800 text-right text-amber-200 font-semibold bg-amber-950/15">${bVal}</td></tr>`;
  }

  matContainer.innerHTML = `
    <table class="w-full border-collapse text-[11px] mono">
      <thead><tr>${thead}</tr></thead>
      <tbody>${tbody}</tbody>
    </table>`;
}

function updateSelectionBadge() {
  const badge = document.getElementById("selectionSummaryBadge");
  const pLabels = uiState.selectedPointIds.map(id => api.findPoint(id)?.displayName || `P${id}`);
  const sLabels = uiState.selectedSegmentIds.map(id => api.findSegment(id)?.label || `L${id}`);
  const all = [...pLabels, ...sLabels];
  const r = api.getAllPrimitives().restrictions.find(r => r.id === uiState.selectedRestrictionId);
  badge.textContent = r ? RestrictionMeta[r.type].name : all.length ? all.join(", ") : "";
}
