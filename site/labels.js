/* Which values are written on the weight chart, and where. No drawing here. */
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

/* The main highs and lows. A swing counts from 2 kg, and from 1 kg when the chart shows a small range. */
export function split(points, range) {
  const least = Math.max(1, Math.min(2, range * .2)), all = turns(points);
  return { main: all.filter(p => p.size >= least), small: all.filter(p => p.size < least) };
}

/* A free place among some candidates: inside the chart, away from other labels and from every line. Boxes: [left, top, right, bottom]. */
export function free(boxes, taken, lines, [L, T, R, B], apart = 1) {
  const cuts = ([l, t, r, b], [x1, y1, x2, y2]) => {
    if (Math.max(x1, x2) < l || Math.min(x1, x2) > r) return false;
    const at = x => x1 === x2 ? y1 : y1 + (y2 - y1) * (x - x1) / (x2 - x1), a = x1 === x2 ? y1 : at(Math.max(l, Math.min(x1, x2))), c = x1 === x2 ? y2 : at(Math.min(r, Math.max(x1, x2)));
    return Math.max(a, c) > t && Math.min(a, c) < b;
  };
  return boxes.findIndex(b => b[0] >= L && b[1] >= T && b[2] <= R && b[3] <= B
    && taken.every(o => b[2] + 4 < o[0] || b[0] - 4 > o[2] || b[3] + apart < o[1] || b[1] - apart > o[3]) && !lines.some(s => cuts(b, s)));
}
