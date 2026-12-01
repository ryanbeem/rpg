// Solid pieces: anything placed on a solid piece sits on top of it instead of
// sharing its space, and drops back down when the solid piece moves away.
//
// Heights are worked out like gravity: pieces settle from the bottom up, and a
// piece that is being moved or has just been placed settles last, so it lands
// on top of whatever is already there.

const EPS = 0.01;

function overlaps(a, b, hex) {
  const reach = (a.size + b.size) / 2 - EPS;
  // hexes: neighbours' centres are 1 apart in every direction
  if (hex) return Math.hypot(a.x - b.x, a.z - b.z) < reach * 0.98;
  return Math.abs(a.x - b.x) < reach && Math.abs(a.z - b.z) < reach;
}

// heightOf(id) gives a piece's model height. topId, when given, settles last.
export function settle(state, heightOf, topId = null) {
  const pieces = [...state.pieces.values()];
  const hex = state.grid.kind === 'hex';
  pieces.sort((a, b) => (a.id === topId) - (b.id === topId) || (a.y || 0) - (b.y || 0) || (a.id < b.id ? -1 : 1));
  const placed = [];
  const changes = [];
  for (const p of pieces) {
    let y = 0;
    for (const q of placed) {
      if (q.solid && overlaps(p, q, hex)) y = Math.max(y, q.y + heightOf(q.id));
    }
    placed.push({ id: p.id, x: p.x, z: p.z, size: p.size, solid: !!p.solid, y });
    if (Math.abs((p.y || 0) - y) > 1e-4) changes.push([p.id, y]);
  }
  for (const [id, y] of changes) state.update(id, { y });
}

// Keep heights right whenever pieces are added, moved, resized or made solid.
export function autoSettle(state, heightOf) {
  let busy = false;
  let pending = null;
  const run = (topId) => {
    if (busy) return;
    pending = pending ?? topId ?? null;
    queueMicrotask(() => {
      const id = pending;
      pending = null;
      busy = true;
      try { settle(state, heightOf, id); } finally { busy = false; }
    });
  };
  state.addEventListener('add', (e) => run(e.detail.piece.id));
  state.addEventListener('remove', () => run());
  state.addEventListener('reset', () => run());
  state.addEventListener('board', () => run());
  state.addEventListener('update', (e) => {
    const k = Object.keys(e.detail.patch || {});
    if (k.some((x) => ['x', 'z', 'size', 'solid', 'assetId'].includes(x))) {
      run(k.some((x) => x === 'x' || x === 'z') ? e.detail.piece.id : null);
    }
  });
  return () => run();
}
