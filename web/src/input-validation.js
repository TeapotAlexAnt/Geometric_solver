export function parameterError(type, value) {
  if (!Number.isFinite(value)) return "Введите число.";
  if (type === "DISTANCE" && value < 1) return "Минимальная длина — 1 мм.";
  if (type === "ANGLE" && (value < 0 || value > 180)) return "Введите угол от 0° до 180°.";
  return "";
}

// Check the two supported document shapes before the editor replaces a sketch.
// ID resolution and migration of legacy endpoints remain with the WASM importer.
export function parseSketchInput(text) {
  const data = JSON.parse(text);
  const items = data?.primitives === undefined ? data?.points : data.primitives;
  if (!Array.isArray(items)) throw new Error("В эскизе нужен массив primitives или points.");
  const lines = data.primitives ? items.filter(p => p?.type === "line") : data.segments ?? [];
  if (!Array.isArray(lines) || !Array.isArray(data.restrictions ?? [])) {
    throw new Error("Поля segments и restrictions должны быть массивами.");
  }
  const byId = new Map(lines.map(line => [line?.id, line]));
  for (const r of data.restrictions ?? []) {
    if (r?.type === "DISTANCE" || r?.type === "ANGLE") {
      const error = parameterError(r.type, r.value);
      if (error) throw new Error(`Связь №${r.id}. ${error}`);
    }
    if (!Array.isArray(r?.seg_ids) || !Array.isArray(r.p_ids)) continue;
    r.seg_ids.forEach((id, i) => {
      const line = byId.get(id);
      if (!line) return;
      const start = r.type === "POINT_ON_LINE" ? 1 : 2 * i;
      const a = r.p_ids[start], b = r.p_ids[start + 1];
      if (!(a === line.p1_id && b === line.p2_id || a === line.p2_id && b === line.p1_id)) {
        throw new Error(`Связь №${r.id}. Точки не совпадают с концами отрезка №${id}.`);
      }
    });
  }
  return data;
}
