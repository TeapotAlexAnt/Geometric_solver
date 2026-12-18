import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import createSolver from "../.build/wasm/release/geom_solver.mjs";

const module = new WebAssembly.Module(readFileSync(new URL("../.build/wasm/release/geom_solver.wasm", import.meta.url)));
const api = await createSolver({
  instantiateWasm(imports, receive) {
    const instance = new WebAssembly.Instance(module, imports);
    receive(instance, module);
    return instance.exports;
  }
});
const points = [[0, 0], [100, 0], [0, 30], [100, 30]].map(([x, y], i) => ({ id: i + 1, x, y }));
const segments = [{ id: 5, p1_id: 1, p2_id: 2 }, { id: 6, p1_id: 3, p2_id: 4 }];
const dimension = { id: 7, type: "DISTANCE", p_ids: [1, 2], seg_ids: [5], value: 100 };

test("invalid imports are atomic, including malformed segment references", () => {
  assert.equal(api.loadSketch({ points, segments }), "");
  const before = api.serializeSketch();
  for (const data of [{}, ...[
    { value: -1 }, { p_ids: [] }, { p_ids: [3, 4] }, { seg_ids: [5, 6] },
    { type: "ANGLE", value: 181, p_ids: [1, 2, 3, 4], seg_ids: [5, 6] }
  ].map(fields => ({ points, segments, restrictions: [{ ...dimension, ...fields }] }))]) {
    assert.notEqual(api.loadSketch(data), "");
    assert.equal(api.serializeSketch(), before);
  }
  assert.equal(api.loadSketch({ primitives: [], restrictions: [] }), "");
});

test("shared legacy endpoints are migrated before checking reversed segment references", () => {
  const shared = [segments[0], { ...segments[1], p1_id: 2 }];
  const link = { ...dimension, p_ids: [4, 2], seg_ids: [6], value: 30 };
  assert.equal(api.loadSketch({ points, segments: shared, restrictions: [link] }), "");
  const sketch = JSON.parse(api.serializeSketch());
  const line = sketch.primitives.find(item => item.id === 6);
  assert.notEqual(line.p1_id, 2);
  assert.deepEqual(sketch.restrictions[0].p_ids, [4, line.p1_id]);
  assert.equal(api.loadSketch(sketch), "");
});

test("angular constraints keep explicit lengths and expose the rank at the solution", () => {
  const second = { ...dimension, id: 8, p_ids: [3, 4], seg_ids: [6] };
  for (const value of [0, 60, 90, 180]) {
    const angle = { id: 9, type: "ANGLE", value, p_ids: [1, 2, 3, 4], seg_ids: [5, 6] };
    assert.equal(api.loadSketch({ points, segments, restrictions: [dimension, second, angle] }), "");
    const { solver, dofInfo, primitives } = JSON.parse(api.getAllPrimitives());
    assert.equal(solver.converged, true);
    assert.equal(dofInfo.rank, 3);
    const [[x, y], [u, v]] = primitives.filter(p => p.type === "line").map(s => [s.x2 - s.x1, s.y2 - s.y1]);
    assert.ok(Math.abs(Math.hypot(x, y) - 100) < 1e-5 && Math.abs(Math.hypot(u, v) - 100) < 1e-5);
    assert.ok(Math.abs(Math.atan2(Math.abs(x * v - y * u), x * u + y * v) * 180 / Math.PI - value) < 1e-4);
  }
});

test("nearly parallel lines with unequal lengths keep two usable directions", () => {
  const skew = [...points.slice(0, 3), { id: 4, x: 50, y: 30.00001 }];
  const angle = { id: 7, type: "PERPENDICULAR", p_ids: [1, 2, 3, 4], seg_ids: [5, 6] };
  assert.equal(api.loadSketch({ points: skew, segments, restrictions: [angle] }), "");
  const { solver, primitives } = JSON.parse(api.getAllPrimitives());
  assert.equal(solver.converged, true);
  const [[x, y], [u, v]] = primitives.filter(p => p.type === "line").map(s => [s.x2 - s.x1, s.y2 - s.y1]);
  assert.ok(Math.min(Math.hypot(x, y), Math.hypot(u, v)) > 0.05);
  assert.ok(Math.abs(x * u + y * v) < 1e-3);
});

test("incompatible directions leave all pinned points unchanged", () => {
  const pins = points.map(p => ({ id: p.id + 6, type: "FIX_POINT", p_ids: [p.id], value: p.x, value2: p.y }));
  const angle = { id: 11, type: "ANGLE", value: 90, p_ids: [1, 2, 3, 4], seg_ids: [5, 6] };
  assert.equal(api.loadSketch({ points, segments, restrictions: [...pins, angle] }), "");
  const { solver, primitives } = JSON.parse(api.getAllPrimitives());
  assert.equal(solver.converged, false);
  assert.deepEqual(solver.invalid_directions, [11]);
  assert.deepEqual(primitives.filter(p => p.type === "endpoint").map(({ id, x, y }) => ({ id, x, y })), points);
});

test("восемь точек сохраняют 16 координат при совпадении, паузе и снятии связи", () => {
  // given
  const ids = [45, 18, 2, 74, 9, 61, 56, 33];
  const sketch = ids.map((id, i) => ({ id, x: 2 * i, y: 4 * i }));
  const link = { id: 90, type: "COINCIDENT", p_ids: [ids[6], ids[1]] };
  assert.equal(api.loadSketch({ points: sketch, restrictions: [link] }), "");

  // when
  const { solver, dofInfo, primitives } = JSON.parse(api.getAllPrimitives());

  // then
  assert.deepEqual(dofInfo, { totalVars: 16, totalEqs: 2, rank: 2, dof: 14, dependentEqs: 0 });
  assert.equal(solver.converged, true);
  assert.deepEqual(solver.point_groups, ids.map(id => [id]));
  assert.deepEqual(solver.coincident_groups, [[ids[1], ids[6]]]);
  assert.equal(solver.last_jacobian.length, 18);
  assert.deepEqual(solver.final_gradients, [[[2, 1], [12, -1]], [[3, 1], [13, -1]]]);
  assert.deepEqual(solver.last_jacobian.slice(0, 2), solver.final_gradients);
  for (let i = 0; i < 16; i++) {
    const row = new Map(solver.last_jacobian[2 + i]);
    assert.equal(row.get(i), 1);
    for (let j = 0; j < 2; j++) {
      assert.equal(row.get(16 + j), new Map(solver.final_gradients[j]).get(i));
    }
  }
  for (const i of [1, 6]) {
    assert.equal(primitives[i].x, 7);
    assert.equal(primitives[i].y, 14);
  }

  api.setAutoSolve(false);
  try {
    api.movePoint(ids[1], 21, 16);
    const paused = JSON.parse(api.getAllPrimitives());
    assert.equal(paused.solver.current, false);
    assert.deepEqual(paused.dofInfo, dofInfo);
    assert.equal(paused.primitives[6].x, 7);
  } finally {
    api.setAutoSolve(true);
  }
  api.removeRestriction(link.id);
  const free = JSON.parse(api.getAllPrimitives());
  assert.equal(free.dofInfo.dof, 16);
  assert.equal(free.dofInfo.totalEqs, 0);
  assert.deepEqual(free.solver.last_jacobian, Array.from({ length: 16 }, (_, i) => [[i, 1]]));
});

test("перетаскивание общей вершины сдвигает обе опоры с единичными весами", () => {
  // given
  const points = [{ id: 7, x: 0, y: 0 }, { id: 3, x: 0, y: 0 }, { id: 5, x: 10, y: 0 }];
  const restrictions = [
    { id: 8, type: "COINCIDENT", p_ids: [7, 3] },
    { id: 9, type: "HORIZONTAL", p_ids: [3, 5] }
  ];
  assert.equal(api.loadSketch({ points, restrictions }), "");

  // when
  api.movePoint(3, 4, 12);

  // then
  // По X курсору следуют обе точки. По Y минимум достигается в (12 + 12 + 0) / 3.
  const { solver, primitives } = JSON.parse(api.getAllPrimitives());
  assert.equal(solver.converged, true);
  assert.deepEqual(primitives.map(p => [p.x, p.y]), [[4, 8], [4, 8], [10, 8]]);
  assert.deepEqual(solver.last_rhs.slice(3), [0, 4, 0, 4, 0, -8]);
});
