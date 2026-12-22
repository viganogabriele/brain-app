const { sin, cos } = Math;

// Surface coordinates run from the medial fissure outwards on either hemisphere.
export function surface(side: number, u: number, v: number, z: number) {
  const x = side * (0.018 + 0.52 * (Math.sqrt(Math.max(0, 1 - v * v)) + u) * (1 + 0.09 * v));
  const y = 1.04 * v;
  const a = x * 12 + 1.6 * sin(8 * y + z * 2) + 0.55 * cos(19 * y - 4 * x) + z * 3;
  const b = y * 11 + 1.25 * cos(8 * x + z * 3) + 0.5 * sin(16 * x + 6 * y) + z * 4;
  const fold = sin(a) * 0.72 + cos(b) + 0.5 * sin(a + b + z * 4);
  const ridge = 1 - Math.exp(-fold * fold * 4.2);
  const factor = 0.895 + 0.11 * ridge + 0.022 * sin((5 * a) / 3 + b);

  return {
    x: (x * 0.91 + y * 0.415) * factor,
    y: (y * 0.91 - x * 0.415) * factor,
    z: (z * 0.62 - 0.1 * v + 0.042 * cos(5 * x)) * factor,
    ridge,
  };
}

const rows = 144;
const cols = 224;

/** Floats per vertex: position, relief, normal. */
export const stride = 7;

const value = (points: Float32Array, index: number, axis: number) =>
  points[index * stride + axis] ?? 0;

/** Both hemispheres in one 16-bit indexed mesh, followed by the indices of a quarter-density copy. */
export function cortexMesh() {
  const side = (rows + 1) * (cols + 1);
  const points = new Float32Array(side * 2 * stride);
  const smooth = new Float32Array(points.length);
  const full: number[] = [];
  const coarse: number[] = [];

  for (const [hemisphere, sign] of [-1, 1].entries()) {
    const first = hemisphere * side;
    const at = (i: number, j: number) => first + i * (cols + 1) + j;

    for (let i = 0; i <= rows; i++) {
      const a = (i / rows) * Math.PI;

      for (let j = 0; j <= cols; j++) {
        const b = (j / cols) * Math.PI * 2;
        const p = surface(sign, sin(a) * cos(b), cos(a), sin(a) * sin(b));
        points.set([p.x, p.y, p.z, p.ridge], at(i, j) * stride);
      }
    }

    const left = (i: number, j: number) => at(i, j ? j - 1 : cols - 1);
    const right = (i: number, j: number) => at(i, j < cols ? j + 1 : 1);

    // Where folds run tighter than the mesh, average them out rather than let them zigzag.
    const relax = (index: number, before: number, after: number) => {
      for (let k = 0; k < 4; k++)
        smooth[index * stride + k] =
          (value(points, before, k) + 2 * value(points, index, k) + value(points, after, k)) / 4;
    };

    smooth.set(points);

    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= cols; j++) relax(at(i, j), left(i, j), right(i, j));
    points.set(smooth);

    for (let i = 1; i < rows; i++)
      for (let j = 0; j <= cols; j++) relax(at(i, j), at(i - 1, j), at(i + 1, j));
    points.set(smooth);

    // Normals come from neighbouring samples, so light never resolves detail the mesh cannot show.
    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= cols; j++) {
        const up = at(Math.max(0, i - 1), j);
        const down = at(Math.min(rows, i + 1), j);

        const across = (from: number, to: number, axis: number) =>
          value(points, to, axis) - value(points, from, axis);

        const [ax, ay, az] = [across(up, down, 0), across(up, down, 1), across(up, down, 2)];

        const [bx, by, bz] = [
          across(left(i, j), right(i, j), 0),
          across(left(i, j), right(i, j), 1),
          across(left(i, j), right(i, j), 2),
        ];

        const nx = ay * bz - az * by;
        const ny = az * bx - ax * bz;
        const nz = ax * by - ay * bx;
        const length = -sign / (Math.hypot(nx, ny, nz) || 1);
        points.set([nx * length, ny * length, nz * length], at(i, j) * stride + 4);
      }

    for (const [step, target] of [
      [1, full],
      [2, coarse],
    ] as const)
      for (let i = step; i <= rows; i += step)
        for (let j = step; j <= cols; j += step) {
          const [a, b, c, d] = [at(i - step, j - step), at(i - step, j), at(i, j), at(i, j - step)];

          if (sign === 1) target.push(a, b, c, c, d, a);
          else target.push(a, c, b, c, a, d);
        }
  }

  return {
    points,
    indices: new Uint16Array([...full, ...coarse]),
    full: full.length,
    coarse: coarse.length,
  };
}
