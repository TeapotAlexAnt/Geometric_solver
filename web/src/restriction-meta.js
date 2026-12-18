export const RestrictionMeta = {
  COINCIDENT: {
    code: 1, axes: "XY", name: "Совпадение точек",
    equations: ([a, b]) => [`X_{${b}}-X_{${a}}=0`, `Y_{${b}}-Y_{${a}}=0`]
  },
  DISTANCE: {
    code: 2, name: "Расстояние между точками",
    equations: ([a, b]) => [`(X_{${b}}-X_{${a}})^2 + (Y_{${b}}-Y_{${a}})^2 - d^2 = 0`]
  },
  PARALLEL: {
    code: 3, name: "Параллельность отрезков",
    equations: ([a, b, c, d]) => [`(X_{${b}}-X_{${a}})(Y_{${d}}-Y_{${c}}) - (X_{${d}}-X_{${c}})(Y_{${b}}-Y_{${a}}) = 0`]
  },
  PERPENDICULAR: {
    code: 4, name: "Перпендикулярность отрезков",
    equations: ([a, b, c, d]) => [`(X_{${b}}-X_{${a}})(X_{${d}}-X_{${c}}) + (Y_{${b}}-Y_{${a}})(Y_{${d}}-Y_{${c}}) = 0`]
  },
  VERTICAL: {
    code: 5, axes: "X", name: "Вертикальность отрезка",
    equations: ([a, b]) => [`X_{${b}}-X_{${a}}=0`]
  },
  HORIZONTAL: {
    code: 6, axes: "Y", name: "Горизонтальность отрезка",
    equations: ([a, b]) => [`Y_{${b}}-Y_{${a}}=0`]
  },
  ANGLE: {
    code: 7, name: "Угол между отрезками",
    equations: ([a, b, c, d]) => {
      const u = `\\mathbf{v}_{${a},${b}}`, v = `\\mathbf{v}_{${c},${d}}`;
      return [String.raw`${u}\cdot${v} - \lVert${u}\rVert\,\lVert${v}\rVert\cos\alpha=0`];
    }
  },
  POINT_ON_LINE: {
    code: 8, name: "Принадлежность точки прямой",
    equations: ([p, a, b]) => [`(X_{${p}}-X_{${a}})(Y_{${b}}-Y_{${p}}) - (X_{${b}}-X_{${p}})(Y_{${p}}-Y_{${a}}) = 0`]
  },
  FIX_POINT: {
    code: 9, axes: "XY", name: "Фиксация точки",
    equations: ([a]) => [`X_{${a}}-x_c=0`, `Y_{${a}}-y_c=0`]
  }
};
