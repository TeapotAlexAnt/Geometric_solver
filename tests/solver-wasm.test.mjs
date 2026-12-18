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
