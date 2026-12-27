'use strict';
// Puts the pieces of text on a page back in the order a person reads them.
// (PDF files keep text in any order: design tools often save the last section first.)

const BULLET = /^[\u2022\u25aa\u25cf\u25e6\u25cb\u2023\u2043\u2219\u00b7\uf0b7\uf0a7\u27a2\u2713\u2714*\-\u2013]$/;

// items: { x, x2, y, size, text, ... } with y growing upwards → rows of segments.
function rows(items) {
  const its = items.filter(t => t.text && t.text.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const out = [];
  for (const t of its) {
    const r = out.find(q => Math.abs(q.y - t.y) < 0.35 * Math.max(4, Math.min(q.size, t.size)));
    if (r) { r.items.push(t); r.size = Math.max(r.size, t.size); } else out.push({ y: t.y, size: t.size, items: [t] });
  }
  for (const r of out) {
    r.items.sort((a, b) => a.x - b.x); r.segs = [];
    for (const t of r.items) {
      const s = r.segs[r.segs.length - 1];
      const onlyBullet = s && BULLET.test(s.items.map(i => i.text).join('').trim());
      const lim = onlyBullet ? 60 : Math.max(12, 1.5 * t.size);
      if (s && t.x - s.x2 < lim) { s.items.push(t); s.x2 = Math.max(s.x2, t.x2); } else r.segs.push({ x: t.x, x2: t.x2, y: r.y, size: t.size, items: [t] });
    }
  }
  return out.sort((a, b) => b.y - a.y);
}

const len = (s) => s.items.reduce((n, t) => n + t.text.length, 0);

// Two-column pages: read the left column, then the right one.
function reading(rs, width) {
  const segs = rs.flatMap(r => r.segs); const total = segs.reduce((n, s) => n + len(s), 0) || 1;
  let best = null;
  for (let x = width * 0.2; x <= width * 0.8; x += 4) {
    const R = segs.filter(s => s.x >= x); const L = segs.filter(s => s.x2 <= x);
    if (R.length < 6 || L.length < 6) continue;
    if (R.reduce((n, s) => n + len(s), 0) / total < 0.15) continue;
    const xs = {}; for (const s of R) { const k = Math.round(s.x / 4); xs[k] = (xs[k] || 0) + 1; }
    if (Math.max(...Object.values(xs)) < R.length * 0.3) continue;      // right-aligned dates are not a column
    const top = Math.min(Math.max(...R.map(s => s.y)), Math.max(...L.map(s => s.y)) + 400); const bottom = Math.min(...R.map(s => s.y));
    const cross = segs.filter(s => s.x < x && s.x2 > x && s.y <= top && s.y >= bottom).length;
    if (cross > 0) continue;
    const score = R.length + L.filter(s => s.y <= top && s.y >= bottom).length;
    if (!best || score > best.score) best = { x, top, bottom, score };
  }
  if (!best) return rs;
  // the columns go up and down as far as nothing crosses between them
  const wall = segs.filter(s => s.x < best.x && s.x2 > best.x).map(s => s.y); const up = Math.min(Infinity, ...wall.filter(y => y > best.top)), down = Math.max(-Infinity, ...wall.filter(y => y < best.bottom));
  for (const s of segs) { if (s.y > best.top && s.y < up) best.top = s.y; if (s.y < best.bottom && s.y > down) best.bottom = s.y; }
  const part = (r, f) => { const s = r.segs.filter(f); return s.length ? [{ ...r, segs: s }] : []; };
  const big = (f) => Math.max(...segs.filter(f).map(s => s.size)); const left = (s) => s.x2 <= best.x, right = (s) => s.x >= best.x;
  const cols = big(right) > big(left) * 1.15 ? [right, left] : [left, right];       // the side with the name is the main one
  const mid = rs.filter(r => r.y <= best.top && r.y >= best.bottom);
  return [...rs.filter(r => r.y > best.top), ...mid.flatMap(r => part(r, cols[0])), ...mid.flatMap(r => part(r, cols[1])), ...rs.filter(r => r.y < best.bottom)];
}

module.exports = { rows, reading, BULLET };
