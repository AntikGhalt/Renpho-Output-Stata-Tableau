/* Which values are written on the weight chart, and where. No drawing here. */
const MONTH = 30.44 * 864e5, CALM = 2.2;             // kg: monthly values that stay within this are a stable stretch, at every zoom

/* Highs and lows in order of importance. The smallest swing is removed again and again until none is left; the size of a
   turning point is the swing that removed it (topological persistence). Business cycles are dated in a similar way. */
export function turns(points) {
  const v = points.map(p => p[1]), end = v.length - 1, out = [];
  let q = [0];
  for (let i = 1; i < end; i++) {
    let j = i + 1;
    while (j < end && v[j] === v[i]) j++;
    if ((v[i] - v[i - 1]) * (v[j] - v[i]) < 0) q.push(i);
  }
  q.push(end);
  const swing = k => Math.abs(v[q[k + 1]] - v[q[k]]);
  while (q.length > 2) {
    let k = 0;
    for (let i = 1; i < q.length - 1; i++) if (swing(i) < swing(k)) k = i;
    const gone = q.length === 3 || k === 0 ? [1] : k === q.length - 2 ? [k] : [k, k + 1];   // the first and the last value always stay
    // Next to the edge of the chart only the swing on the inner side counts: what came before is not shown.
    const size = q.length === 3 ? Math.max(swing(0), swing(1)) : k === 0 ? swing(1) : k === q.length - 2 ? swing(k - 1) : swing(k);
    for (const g of gone) out.push({ t: points[q[g]][0], v: v[q[g]], high: v[q[g]] > v[q[g - 1]], size });
    q = q.filter((_, i) => !gone.includes(i));
  }
  return out;
}

/* The longest stretches in which the monthly values stay within `most` kg and end where they began. */
export function flats(points, most, least) {
  const months = new Map();
  for (const [t, v] of points) { const d = new Date(t), m = d.getUTCFullYear() * 12 + d.getUTCMonth(); if (!months.has(m)) months.set(m, []); months.get(m).push([t, v]); }
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  const rows = [...months.values()].map(a => ({ from: a[0][0], to: a.at(-1)[0], v: mean(a.map(p => p[1])) })), found = [];
  for (let i = 0; i < rows.length; i++) {
    let lo = Infinity, hi = -Infinity, best = null;
    for (let j = i; j < rows.length; j++) {
      if (j > i && rows[j].from - rows[j - 1].to > 4 * MONTH) break;               // no weigh-ins: nothing can be said
      lo = Math.min(lo, rows[j].v); hi = Math.max(hi, rows[j].v);
      if (hi - lo > most) break;
      const part = rows.slice(i, j + 1).map(r => r.v), k = Math.ceil(part.length / 3);
      if (part.length > 2 && rows[j].to - rows[i].from >= least && Math.abs(mean(part.slice(-k)) - mean(part.slice(0, k))) < most * .35) best = { from: rows[i].from, to: rows[j].to, v: mean(part) };
    }
    if (best) found.push(best);
  }
  const kept = [];
  for (const f of found.sort((a, b) => (b.to - b.from) - (a.to - a.from))) if (kept.every(k => f.to <= k.from || f.from >= k.to)) kept.push(f);
  return kept;
}

/* What deserves a label. A swing counts from 2 kg, and from 1 kg when the chart shows a small range. */
export function worth(points, range) {
  if (points.length < 4) return [];
  const span = points.at(-1)[0] - points[0][0], least = Math.max(1, Math.min(2, range * .2));
  const calm = flats(points, CALM, Math.max(5 * MONTH, span * .12)).map(f => ({ ...f, size: least * (1 + (f.to - f.from) / span * 3) }));
  const main = turns(points).filter(p => p.size >= least && !(p.size < least * 1.1 && calm.some(f => p.t > f.from && p.t < f.to)));
  return [...main, ...calm].sort((a, b) => b.size - a.size);
}

/* A free place among some candidates: inside the chart, away from other labels and from every line. Boxes: [left, top, right, bottom]. */
export function free(boxes, taken, lines, [L, T, R, B]) {
  const cuts = ([l, t, r, b], [x1, y1, x2, y2]) => {
    if (Math.max(x1, x2) < l || Math.min(x1, x2) > r) return false;
    const at = x => x1 === x2 ? y1 : y1 + (y2 - y1) * (x - x1) / (x2 - x1), a = x1 === x2 ? y1 : at(Math.max(l, Math.min(x1, x2))), c = x1 === x2 ? y2 : at(Math.min(r, Math.max(x1, x2)));
    return Math.max(a, c) > t && Math.min(a, c) < b;
  };
  return boxes.findIndex(b => b[0] >= L && b[1] >= T && b[2] <= R && b[3] <= B
    && taken.every(o => b[2] + 4 < o[0] || b[0] - 4 > o[2] || b[3] + 1 < o[1] || b[1] - 1 > o[3]) && !lines.some(s => cuts(b, s)));
}
