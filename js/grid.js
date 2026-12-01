// The map's grid: squares or hexes. Everything that needs to know where cells
// are (snapping, fog, measuring, labels, drawing the lines) asks this.
//
// Cells are numbered (c, r): column and row from the top-left, for both kinds,
// so fog and labels work the same way. Hexes are "pointy-top" with every other
// row pushed half a hex to the right; one hex is 1 unit (5 ft) across, the
// same as a square.

export const GRID_TYPES = { square: 'Squares', hex: 'Hexes' };

const SQRT3 = Math.sqrt(3);
const HEX_R = 1 / SQRT3; // centre to corner
const ROW_STEP = 1.5 * HEX_R; // ≈ 0.866

const cache = new WeakMap();

// The grid for a board ({ cols, rows, gridType }). Cached per board settings.
export function gridOf(board) {
  const key = `${board.gridType || 'square'}:${board.cols}:${board.rows}`;
  const hit = cache.get(board);
  if (hit?.key === key) return hit.grid;
  const grid = board.gridType === 'hex' ? hexGrid(board.cols, board.rows) : squareGrid(board.cols, board.rows);
  cache.set(board, { key, grid });
  return grid;
}

function common(g) {
  g.inside = (c, r) => c >= 0 && r >= 0 && c < g.cols && r < g.rows;
  g.allCells = () => {
    const out = [];
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) out.push([c, r]);
    return out;
  };
  // the point kept on the mat
  g.clampPoint = (x, z, margin = 0.01) => ({
    x: Math.max(-g.width / 2 + margin, Math.min(g.width / 2 - margin, x)),
    z: Math.max(-g.height / 2 + margin, Math.min(g.height / 2 - margin, z)),
  });
  g.onMat = (x, z) => Math.abs(x) <= g.width / 2 && Math.abs(z) <= g.height / 2;
  return g;
}

// ---- squares ---------------------------------------------------------------------

function squareGrid(cols, rows) {
  const g = { kind: 'square', cols, rows, width: cols, height: rows };
  g.center = (c, r) => ({ x: c - cols / 2 + 0.5, z: r - rows / 2 + 0.5 });
  g.cellAt = (x, z) => ({ c: Math.floor(x + cols / 2), r: Math.floor(z + rows / 2) });
  g.distance = (a, b) => Math.max(Math.abs(a.c - b.c), Math.abs(a.r - b.r));
  g.cellsWithin = (c, r, k, round = false) => {
    const out = [];
    for (let dc = -k; dc <= k; dc++) {
      for (let dr = -k; dr <= k; dr++) {
        if (round && Math.hypot(dc, dr) > k + 0.5) continue;
        out.push([c + dc, r + dr]);
      }
    }
    return out;
  };
  // squares a piece covers: size × size
  g.pieceCells = (p) => {
    const c0 = Math.round(p.x - p.size / 2 + cols / 2);
    const r0 = Math.round(p.z - p.size / 2 + rows / 2);
    const out = [];
    for (let c = c0; c < c0 + p.size; c++) for (let r = r0; r < r0 + p.size; r++) out.push([c, r]);
    return out;
  };
  const axis = (v, size, extent, snap) => {
    const half = extent / 2;
    let out = v;
    if (snap) out = size % 2 === 1 ? Math.floor(v + half) - half + 0.5 : Math.round(v + half) - half;
    return Math.min(half - size / 2, Math.max(-half + size / 2, out));
  };
  g.snap = (x, z, size = 1, snap = true) => ({ x: axis(x, size, cols, snap), z: axis(z, size, rows, snap) });
  // one step: dc/dr of -1, 0 or 1
  g.step = (p, dc, dr) => g.snap(p.x + dc, p.z + dr, p.size, false);
  g.label = (x, z, size = 1) => {
    const c = Math.floor(x - size / 2 + cols / 2 + 0.001);
    const r = Math.floor(z - size / 2 + rows / 2 + 0.001);
    return [Math.max(0, c), Math.max(0, r)];
  };
  g.lines = () => {
    const pts = [];
    const hx = cols / 2;
    const hz = rows / 2;
    for (let c = 0; c <= cols; c++) pts.push(-hx + c, 0, -hz, -hx + c, 0, hz);
    for (let r = 0; r <= rows; r++) pts.push(-hx, 0, -hz + r, hx, 0, -hz + r);
    return pts;
  };
  g.cellOutline = (scale = 1) => {
    const h = 0.5 * scale;
    return [[-h, -h], [h, -h], [h, h], [-h, h]];
  };
  g.line = (a, b) => bresenham(a.c, a.r, b.c, b.r);
  return common(g);
}

function bresenham(c0, r0, c1, r1) {
  const out = [];
  const dc = Math.abs(c1 - c0);
  const dr = -Math.abs(r1 - r0);
  const sc = c0 < c1 ? 1 : -1;
  const sr = r0 < r1 ? 1 : -1;
  let err = dc + dr;
  let c = c0;
  let r = r0;
  for (;;) {
    out.push([c, r]);
    if (c === c1 && r === r1) break;
    const e2 = 2 * err;
    if (e2 >= dr) { err += dr; c += sc; }
    if (e2 <= dc) { err += dc; r += sr; }
  }
  return out;
}

// ---- hexes -----------------------------------------------------------------------

// offset (c, r) <-> cube (q, r, s) coordinates
const toCube = (c, r) => { const q = c - (r - (r & 1)) / 2; return { q, r, s: -q - r }; };
const fromCube = (q, r) => ({ c: q + (r - (r & 1)) / 2, r });

function cubeRound(q, r, s) {
  let rq = Math.round(q); let rr = Math.round(r); let rs = Math.round(s);
  const dq = Math.abs(rq - q); const dr = Math.abs(rr - r); const ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  else rs = -rq - rr;
  return { q: rq, r: rr, s: rs };
}

// how many rings of hexes around its centre a piece covers
export const hexReach = (size) => (size <= 1 ? 0 : size <= 3 ? 1 : 2);

function hexGrid(cols, rows) {
  const width = cols + 0.5;
  const height = (rows - 1) * ROW_STEP + 2 * HEX_R;
  const g = { kind: 'hex', cols, rows, width, height };
  const x0 = -width / 2 + 0.5;
  const z0 = -height / 2 + HEX_R;
  g.center = (c, r) => ({ x: x0 + c + (r & 1 ? 0.5 : 0), z: z0 + r * ROW_STEP });
  g.cellAt = (x, z) => {
    const px = x - x0;
    const pz = z - z0;
    const q = (SQRT3 / 3 * px - pz / 3) / HEX_R;
    const r = (2 / 3 * pz) / HEX_R;
    const cube = cubeRound(q, r, -q - r);
    return fromCube(cube.q, cube.r);
  };
  g.distance = (a, b) => {
    const p = toCube(a.c, a.r);
    const q = toCube(b.c, b.r);
    return (Math.abs(p.q - q.q) + Math.abs(p.r - q.r) + Math.abs(p.s - q.s)) / 2;
  };
  g.cellsWithin = (c, r, k) => {
    const o = toCube(c, r);
    const out = [];
    for (let dq = -k; dq <= k; dq++) {
      for (let dr = Math.max(-k, -dq - k); dr <= Math.min(k, -dq + k); dr++) {
        const cell = fromCube(o.q + dq, o.r + dr);
        out.push([cell.c, cell.r]);
      }
    }
    return out;
  };
  g.pieceCells = (p) => {
    const { c, r } = g.cellAt(p.x, p.z);
    return g.cellsWithin(c, r, hexReach(p.size));
  };
  // the nearest hex centre that keeps the whole piece on the mat
  const fits = new Map(); // reach -> centres where a piece that big fits
  const fitting = (k) => {
    if (!fits.has(k)) {
      fits.set(k, g.allCells()
        .filter(([c, r]) => g.cellsWithin(c, r, k).every(([cc, rr]) => g.inside(cc, rr)))
        .map(([c, r]) => ({ c, r, ...g.center(c, r) })));
    }
    return fits.get(k);
  };
  g.snap = (x, z, size = 1, snap = true) => {
    const k = hexReach(size);
    if (!snap) return g.clampPoint(x, z, k + 0.5);
    const { c, r } = g.cellAt(x, z);
    if (g.cellsWithin(c, r, k).every(([cc, rr]) => g.inside(cc, rr))) return g.center(c, r);
    let best = null;
    let bestD = Infinity;
    for (const f of fitting(k)) {
      const d = (f.x - x) ** 2 + (f.z - z) ** 2;
      if (d < bestD) { bestD = d; best = f; }
    }
    return best ? { x: best.x, z: best.z } : g.center(Math.floor(cols / 2), Math.floor(rows / 2));
  };
  // one step: left/right along the row, up/down to the next row
  g.step = (p, dc, dr) => {
    // going up or down, zig-zag (right from even rows, left from odd) to keep a straight line
    const lean = dr ? ((g.cellAt(p.x, p.z).r & 1) ? -0.01 : 0.01) : 0;
    return g.snap(p.x + dc + lean, p.z + dr * ROW_STEP, p.size);
  };
  g.label = (x, z) => {
    const { c, r } = g.cellAt(x, z);
    return [Math.max(0, c), Math.max(0, r)];
  };
  const corners = (scale = 1) => [...Array(6)].map((_, i) => {
    const a = (Math.PI / 3) * i + Math.PI / 6;
    return [Math.cos(a) * HEX_R * scale, Math.sin(a) * HEX_R * scale];
  });
  g.cellOutline = corners;
  g.lines = () => {
    // each edge once: draw three edges per hex, plus the missing ones on the border
    const pts = [];
    const seen = new Set();
    const k = (x, z) => `${Math.round(x * 1000)},${Math.round(z * 1000)}`;
    const cs = corners();
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const ctr = g.center(c, r);
        for (let i = 0; i < 6; i++) {
          const [ax, az] = cs[i];
          const [bx, bz] = cs[(i + 1) % 6];
          const A = [ctr.x + ax, ctr.z + az];
          const B = [ctr.x + bx, ctr.z + bz];
          const id = [k(...A), k(...B)].sort().join('|');
          if (seen.has(id)) continue;
          seen.add(id);
          pts.push(A[0], 0, A[1], B[0], 0, B[1]);
        }
      }
    }
    return pts;
  };
  g.line = (a, b) => {
    const n = g.distance(a, b);
    const A = toCube(a.c, a.r);
    const B = toCube(b.c, b.r);
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = n ? i / n : 0;
      const cube = cubeRound(A.q + (B.q - A.q) * t + 1e-6, A.r + (B.r - A.r) * t + 1e-6, A.s + (B.s - A.s) * t - 2e-6);
      const cell = fromCube(cube.q, cube.r);
      out.push([cell.c, cell.r]);
    }
    return out;
  };
  return common(g);
}
