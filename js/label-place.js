// Puts names in free screen slots so they stay readable.
// Each item keeps its x (near its cube) and moves on y.
// items: { x, y, w, h, homeY, ax, ay, pin }
// blocks: { x, y, w, h } cubes and chrome that names should not cover.

const GAP = 6;

export function spreadLabels(items, blocks, viewW, viewH) {
  for (const it of items) {
    const maxX = Math.max(6, viewW - it.w - 6);
    it.x = Math.min(Math.max(it.x, 6), maxX);
  }
  const order = items.map((_, i) => i).sort((i, j) => {
    const a = items[i], b = items[j];
    if (!!a.pin !== !!b.pin) return a.pin ? -1 : 1;
    return a.ax - b.ax || a.ay - b.ay || i - j;
  });
  const placed = [];
  let above = 0;
  let below = 0;
  for (const i of order) {
    const it = items[i];
    const taken = [];
    const x1 = it.x + it.w;
    for (const p of placed) {
      if (x1 + GAP <= p.x || p.x + p.w + GAP <= it.x) continue;
      taken.push([p.y - GAP, p.y + p.h + GAP]);
    }
    for (const c of blocks) {
      if (x1 <= c.x || c.x + c.w <= it.x) continue;
      taken.push([c.y - 2, c.y + c.h + 2]);
    }
    taken.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const seg of taken) {
      const last = merged[merged.length - 1];
      if (!last || seg[0] > last[1]) merged.push([seg[0], seg[1]]);
      else last[1] = Math.max(last[1], seg[1]);
    }
    const fits = (y) => {
      const y2 = y + it.h;
      if (y < 4 || y2 > viewH - 4) return false;
      for (const [a, b] of merged) if (y < b && y2 > a) return false;
      return true;
    };
    let bestY = null;
    let bestCost = Infinity;
    let bestPen = Infinity;
    const tryY = (y) => {
      if (!fits(y)) return;
      const side = y + it.h <= it.ay ? -1 : 1;
      const pen = side < 0 ? above : below;
      const cost = Math.abs(y - it.homeY) + pen * (it.h + GAP);
      if (cost < bestCost || (cost === bestCost && pen < bestPen)) {
        bestCost = cost;
        bestPen = pen;
        bestY = y;
      }
    };
    tryY(it.homeY);
    for (const [a, b] of merged) {
      tryY(a - it.h);
      tryY(b);
    }
    if (bestY == null) bestY = Math.max(4, Math.min(it.homeY, viewH - it.h - 4));
    it.y = bestY;
    if (it.y + it.h <= it.ay) above += 1;
    else below += 1;
    placed.push(it);
  }
}
