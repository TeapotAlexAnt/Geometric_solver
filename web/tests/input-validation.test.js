import test from "node:test";
import assert from "node:assert/strict";
import { parameterError, parseSketchInput } from "../src/input-validation.js";

test("Dimensions and coordinates reject invalid input without substituting a value", () => {
  for (const value of [-5, 0, 0.99, NaN, Infinity]) assert.ok(parameterError("DISTANCE", value));
  for (const value of [1, 5, 88.5]) assert.equal(parameterError("DISTANCE", value), "");
  for (const value of [0, 90, 180]) assert.equal(parameterError("ANGLE", value), "");
  for (const value of [-1, 181]) assert.ok(parameterError("ANGLE", value));
  assert.equal(parameterError("FIX_POINT", -10), "");
  assert.ok(parameterError("FIX_POINT", NaN));
});

test("An unknown JSON object is distinct from an explicitly empty sketch", () => {
  for (const input of ["{}", "null", "[]", '{"primitives":null}', '{"points":{}}']) {
    assert.throws(() => parseSketchInput(input));
  }
  for (const sketch of [{ primitives: [] }, { points: [], segments: [] }]) {
    assert.deepEqual(parseSketchInput(JSON.stringify(sketch)), sketch);
  }
});

test("The browser accepts either endpoint order and rejects unrelated points", () => {
  const points = [1, 2, 3].map(id => ({ id, x: id, y: 0 }));
  const line = { id: 4, p1_id: 1, p2_id: 2, type: "line" };
  const restriction = { id: 5, type: "DISTANCE", seg_ids: [4], value: 1 };
  for (const shape of [{ points, segments: [line] }, { primitives: [...points, line] }]) {
    const read = fields => parseSketchInput(JSON.stringify({
      ...shape, restrictions: [{ ...restriction, ...fields }]
    }));
    assert.doesNotThrow(() => read({ p_ids: [2, 1] }));
    assert.doesNotThrow(() => read({ type: "POINT_ON_LINE", p_ids: [3, 1, 2] }));
    assert.throws(() => read({ p_ids: [1, 3] }), /отрезка/);
    assert.throws(() => read({ p_ids: [1, 2], value: -20 }), /длина/);
  }
});
