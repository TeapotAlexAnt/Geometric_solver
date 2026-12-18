import createGeomSolver from "@geom-solver";
import { RestrictionMeta } from "./restriction-meta.js";

let backend;
let snapshot;

export async function initEditorApi() {
  backend = await createGeomSolver();
}

function update(method, ...args) {
  const result = backend[method](...args);
  snapshot = undefined;
  return result;
}

function getAllPrimitives() {
  if (snapshot) return snapshot;

  const state = JSON.parse(backend.getAllPrimitives());
  const points = state.primitives.filter(item => item.type === "point" || item.type === "endpoint");
  const standalonePoints = points.filter(point => point.type === "point");
  const pointById = new Map(points.map(point => [point.id, point]));
  // Номера с единицы задаёт порядок пар X,Y в СЛАУ. При паузе он совпадает с порядком репозитория.
  const orderedPoints = state.solver.current
    ? state.solver.point_groups.map(([id]) => pointById.get(id))
    : points;
  orderedPoints.forEach((point, i) => {
    point.number = i + 1;
    point.displayName = `#${point.number} ${point.label}`;
  });
  const segments = state.primitives.filter(item => item.type === "line").map(segment => ({
    ...segment,
    p1_ref: pointById.get(segment.p1_id),
    p2_ref: pointById.get(segment.p2_id)
  }));

  const details = [];
  const { current, final_residuals: residuals, final_gradients: gradients } = state.solver;
  const invalidDirections = new Set(state.solver.invalid_directions);
  const restrictions = state.restrictions.map(item => {
    const coincidence = item.type === "COINCIDENT";
    const collinear = item.type === "ANGLE" && (item.value === 0 || item.value === 180);
    const meta = RestrictionMeta[collinear ? "PARALLEL" : item.type];
    const numbers = item.p_ids.map(id => pointById.get(id).number);
    const equations = meta.equations(numbers);
    const row = details.length;
    const values = residuals.slice(row, row + equations.length);
    let residual = null;
    if (current && coincidence) {
      const [a, b] = item.p_ids.map(id => pointById.get(id));
      residual = Math.hypot(a.x - b.x, a.y - b.y);
    } else if (current && values.length && values.every(Number.isFinite)) {
      residual = Math.max(...values.map(Math.abs));
    }
    const restriction = { ...item, residual, invalidDirection: invalidDirections.has(item.id) };
    for (const [offset, tex] of equations.entries()) {
      const index = details.length;
      details.push({
        tex,
        axis: meta.axes?.[offset],
        numbers,
        restriction,
        eqIndex: index + 1,
        f_val: residuals[index],
        df_row: gradients[index]
      });
    }
    return restriction;
  });

  snapshot = {
    ...state,
    points,
    standalonePoints,
    segments,
    restrictions,
    solver: {
      ...state.solver,
      eq_details: details,
      variableLabels: orderedPoints.map(point => point.displayName)
    }
  };
  return snapshot;
}

function nextLabel(prefix) {
  const used = new Set(getAllPrimitives().primitives.map(item => item.label));
  for (let i = 1; ; i++) {
    const name = prefix + i;
    if (used.has(name)) continue;
    if (prefix === "L" && (used.has(name + ".1") || used.has(name + ".2"))) continue;
    return name;
  }
}

export const api = {
  getAllPrimitives,
  findPoint: id => getAllPrimitives().points.find(point => point.id === id),
  findSegment: id => getAllPrimitives().segments.find(segment => segment.id === id),
  createPoint: (x, y) => update("createPoint", x, y, nextLabel("P")),
  createSegment: (start, end) => update(
    "createSegmentAt", start.x, start.y, end.x, end.y, start.id ?? 0, end.id ?? 0,
    nextLabel("L")
  ),
  deletePrimitive: id => update("deletePrimitive", id),
  deletePrimitives: ids => update("deletePrimitives", ids),
  movePoint: (id, x, y) => update("movePoint", id, x, y),
  moveSegment: (id, dx, dy) => update("moveSegment", id, dx, dy),
  queryPoint: (x, y, radius, excluded = []) => api.findPoint(backend.queryPoint(x, y, radius, excluded)),
  queryBox: (start, end) => backend.queryBox(start.x, start.y, end.x, end.y),
  querySegment: (x, y, radius) => api.findSegment(backend.querySegment(x, y, radius)),
  applyRestriction: (type, points, segments, value = 0, value2 = 0) =>
    update("applyRestriction", RestrictionMeta[type].code, points, segments, value, value2),
  updateRestriction: (id, value, value2) => update("updateRestriction", id, value, value2),
  removeRestriction: id => update("removeRestriction", id),
  solveSketch: () => update("solveSketch"),
  setAutoSolve: enabled => update("setAutoSolve", enabled),
  clearSketch: () => update("clearSketch"),
  serializeSketch: () => backend.serializeSketch(),
  loadSketch(data) {
    const error = update("loadSketch", data);
    if (error) throw new Error(error);
  }
};
