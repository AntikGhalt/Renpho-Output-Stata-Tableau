/* Shared helpers and the line chart. */
import { free, split } from "./labels.js";
export const $ = id => document.getElementById(id);
export const ms = d => Date.parse(d.slice(0, 10) + "T00:00:00Z");
export const kg = v => v.toFixed(2);
export const kg1 = v => (Math.round(v * 10 + 1e-6) / 10).toFixed(1);      // on the charts; 82.35 is 82.4
export const signed = (v, n = 2) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(n);
export const fmt = (t, o) => new Date(t).toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
export const month = t => fmt(t, { month: "short", year: "numeric" });
export const day = t => fmt(t, { day: "numeric", month: "short", year: "numeric" });

export function el(tag, attrs = {}, ...kids) {
  const node = tag.startsWith("svg:")
    ? document.createElementNS("http://www.w3.org/2000/svg", tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...kids);
  return node;
}
export const s = (tag, attrs, ...kids) => el("svg:" + tag, attrs, ...kids);

export function showTip(x, y, title, rows, chart) {      // chart: its box, when a finger would hide what is next to it
  const tip = $("tip");
  tip.replaceChildren(el("div", { class: "when" }, title), ...rows.flatMap(([color, value, name, list = []]) =>
    [el("div", { class: "row" }, el("span", { class: "key", style: `--c:${color}` }), el("b", {}, value), el("span", {}, name)),
      ...list.map(([share, by, ends]) => el("div", { class: "row odds" }, el("span", {}, share), el("b", {}, by), el("span", {}, ends)))]));
  tip.hidden = false;
  const box = tip.getBoundingClientRect();
  if (chart && chart.top - box.height - 4 >= 0) {   // over the chart
    tip.style.left = Math.max(4, Math.min(x - box.width / 2, innerWidth - box.width - 4)) + "px";
    tip.style.top = chart.top - box.height - 4 + "px";
    return;
  }
  const left = x + 14 + box.width > innerWidth ? x - 14 - box.width : x + 14;
  tip.style.left = Math.max(4, left) + "px";
  tip.style.top = Math.max(4, Math.min(y - box.height / 2, innerHeight - box.height - 4)) + "px";
}
/* After a touch the values stay on the chart. They move with it when the page scrolls, and go away with a tap elsewhere. */
let pinned = null;                                 // { svg, follow, clear }
export const hideTip = () => { $("tip").hidden = true; pinned?.clear(); pinned = null; };
addEventListener("scroll", () => { if (pinned?.svg.isConnected) pinned.follow(); else hideTip(); }, { passive: true, capture: true });
addEventListener("click", e => { if (pinned && !pinned.svg.contains(e.target)) hideTip(); });

export function ticks(lo, hi, n) {
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

export function frame(host, height, lo, hi, x0, x1, label, tail = 12) {
  const W = Math.max(280, host.clientWidth), T = 14, B = 26, marks = ticks(lo, hi, height > 260 ? 6 : 4), slim = W < 520;
  const L = slim ? 9 + 6.7 * Math.max(...marks.map(v => String(v).length)) : 38, R = slim ? tail : 48;   // on a phone the lines take the whole width
  const svg = s("svg", { viewBox: `0 0 ${W} ${height}`, height, role: "img", "aria-label": label, tabindex: 0 });
  const x = t => L + (x1 > x0 ? (t - x0) / (x1 - x0) : .5) * (W - L - R);
  const y = v => T + (hi - v) / (hi - lo || 1) * (height - T - B);
  for (const v of marks) {
    svg.append(s("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: "var(--grid)" }),
      s("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, String(v).replace("-", "−")));
  }
  host.replaceChildren(svg);
  return { svg, x, y, W, L, R, T, B, height };
}

export function timeAxis(f, x0, x1) {
  const years = (x1 - x0) / 31557600000, stepM = years > 3 ? 12 : years > 1.5 ? 6 : 3;
  const every = f.W < 520 && (years < 3 || years > 8) ? stepM * 2 : stepM, d = new Date(x0);
  let m = d.getUTCFullYear() * 12 + Math.ceil(d.getUTCMonth() / stepM) * stepM;
  m = Math.ceil(m / every) * every;
  for (; ; m += every) {
    const t = Date.UTC(Math.floor(m / 12), m % 12, 1);
    if (t > x1) break;
    if (t < x0) continue;
    f.svg.append(s("line", { x1: f.x(t), x2: f.x(t), y1: f.height - f.B, y2: f.height - f.B + 5, stroke: "var(--axis)" }),
      s("text", { x: f.x(t), y: f.height - 6, "text-anchor": "middle" }, every % 12 || years < 1.5 ? month(t) : String(Math.floor(m / 12))));
  }
}

/* lines: [{name, color, points: [[t, v]]}] ; one crosshair reads every line */
/* An axis that marks each January and writes every year in the middle of its own months. */
export function spanAxis(f, x0, x1) {
  if (x1 - x0 < 2 * 31557600000) { timeAxis(f, x0, x1); return; }
  const y = f.height - f.B, mark = px => f.svg.append(s("line", { x1: px, x2: px, y1: y, y2: f.height - 3, stroke: "var(--axis)" }));
  f.svg.append(s("line", { x1: f.x(x0), x2: f.x(x1), y1: y, y2: y, stroke: "var(--axis)" }));
  mark(f.x(x0)); mark(f.x(x1));
  for (let year = new Date(x0).getUTCFullYear(); Date.UTC(year, 0, 1) < x1; year++) {
    const from = Math.max(x0, Date.UTC(year, 0, 1)), a = f.x(from), b = f.x(Math.min(x1, Date.UTC(year + 1, 0, 1)));
    if (from > x0) { mark(a); f.svg.append(s("line", { x1: a, x2: a, y1: f.T, y2: y, stroke: "var(--grid)" })); }
    if (b - a > 30) f.svg.append(s("text", { x: (a + b) / 2, y: f.height - 6, "text-anchor": "middle" }, String(year)));
  }
}
export function lineChart(host, lines, opt) {
  lines = lines.filter(l => l.points.length);
  if (!lines.length) {                              // an empty chart keeps its place and its axes
    if (!opt.blank) { host.replaceChildren(el("p", { class: "sub" }, opt.empty)); return; }
    const { lo, hi, from, to } = opt.blank, f = frame(host, opt.height, lo, hi, from, to, opt.label);
    timeAxis(f, from, to);
    f.svg.append(s("text", { x: (f.L + f.W - f.R) / 2, y: opt.height / 2, "text-anchor": "middle" }, opt.empty));
    return;
  }
  // A faint line is only background: no band, no end value, and nothing in the box of values.
  const faint = lines.filter(l => l.faint);
  lines = lines.filter(l => !l.faint);
  const all = [...lines, ...faint.map(l => ({ points: l.points.map(p => [p[0], p[1]]) }))].flatMap(l => [...l.points, ...(l.next || [])]), vals = all.flatMap(p => p[2] ? [p[1] - p[2], p[1] + p[2]] : [p[1]]), times = all.map(p => p[0]);
  const [x0, x1] = opt.domain || [Math.min(...times), Math.max(...times, opt.until || -Infinity)];
  const pad = Math.max((Math.max(...vals) - Math.min(...vals)) * Math.max(0.08, opt.main ? 23 / Math.max(60, opt.height - 86) : 0), 0.3);   // room for a value over the highest and under the lowest point
  const lo = Math.min(Math.min(...vals) - pad, opt.hold?.lo ?? Infinity), hi = Math.max(Math.max(...vals) + pad, opt.hold?.hi ?? -Infinity);
  const ahead = lines.some(l => l.next?.length), newest = Math.max(...lines.flatMap(l => l.points.at(-1)[0])), later = lines.some(l => l.next?.length && l.next.at(-1)[0] > newest);
  // Several last values stand beside their points, so that they do not cover the lines; a single one stands over its point.
  const f = frame(host, opt.height, lo, hi, x0, x1, opt.label, opt.main && (later || lines.filter(l => !l.quiet).length > 1) ? 38 : 12);
  f.tick = (t, text) => s("text", { x: f.x(t), y: f.height - 6, "text-anchor": "middle" }, text);
  if (opt.axis) opt.axis(f, x0, x1); else timeAxis(f, x0, x1);
  const ends = [], over = [], taken = [];                      // the places of the values written on the chart
  // An end value stands after its point, or over it where the chart ends.
  const endText = (x, cy, gap, text) => {
    const after = x + gap + text.length * 7 <= f.W, y = after ? cy + 4 : Math.max(12, cy - 9), wide = text.length * 7;
    taken.push(after ? [x + gap, y - 10, x + gap + wide, y + 2] : [f.W - 2 - wide, y - 10, f.W - 2, y + 2]);
    over.push(s("text", after ? { x: x + gap, y, class: "strong" } : { x: f.W - 2, y, "text-anchor": "end", class: "strong" }, text));
  };
  for (const l of [...faint, ...lines]) {
    const draw = (points, dash) => f.svg.append(s("path", { d: points.map((p, i) => `${i ? "L" : "M"}${f.x(p[0]).toFixed(1)},${f.y(p[1]).toFixed(1)}`).join(""),
      fill: "none", stroke: l.color, "stroke-width": l.faint ? 1.5 : 2, "stroke-opacity": l.faint ? .4 : 1, "stroke-linejoin": "round", "stroke-linecap": "round", ...(dash ? { "stroke-dasharray": dash } : {}) }));
    draw(l.points, l.dash ? "6 5" : "");
    if (l.faint) continue;
    if (l.next?.length) {                           // the forecast is dotted, with its last value
      draw(l.next, "1 5");
      const [t, v] = l.next.at(-1), cy = f.y(v);
      if (ends.every(e => Math.abs(e - cy) > 13)) { ends.push(cy); endText(f.x(t), cy, 6, opt.value(v)); }
    }
    // Bands go under every line. A line has one (95%); a forecast has three on top of each other: 50%, 80% and 95%.
    for (const [points, ink, at] of [[l.points, .16, 2], ...[4, 3, 2].map(k => [l.next || [], .13, k])]) if (points.at(-1)?.length > at) {
      const edge = way => points.map(p => `${f.x(p[0]).toFixed(1)},${f.y(p[1] + way * p[at]).toFixed(1)}`);
      f.svg.insertBefore(s("path", { d: `M${edge(1).join("L")}L${edge(-1).reverse().join("L")}Z`, fill: l.color, "fill-opacity": ink }), f.svg.firstChild);
    }
    if (l.quiet) continue;
    const p = l.points.at(-1), cy = f.y(p[1]);
    if (opt.dots) for (const q of l.points.slice(0, -1)) f.svg.append(s("circle", { cx: f.x(q[0]), cy: f.y(q[1]), r: 4, fill: l.color, stroke: "var(--surface)", "stroke-width": 2 }));
    f.svg.append(s("circle", { cx: f.x(p[0]), cy, r: 4, fill: l.color, stroke: "var(--surface)", "stroke-width": 2 }));
    if (!later && ends.every(e => Math.abs(e - cy) > 13)) {
      ends.push(cy); l.ended = true;
      endText(f.x(p[0]), cy, 8, opt.value(p[1]));
    }
  }
  f.svg.append(...over);                            // the values stand over every line and point
  if (opt.main) mainPoints(f, lines.filter(l => !l.quiet), [...faint, ...lines], taken, opt, hi - lo);
  const stops = [...new Set(times)].sort((a, b) => a - b);
  const hair = s("line", { y1: f.T, y2: f.height - f.B, stroke: "var(--axis)", visibility: "hidden" });
  f.svg.append(hair);
  f.tap = e => move(e);
  if (opt.mark) handle(f, opt.mark, x0, x1);
  let at = stops.length - 1;
  const read = (i, cy, touch) => {
    at = i;
    const t = stops[i], px = f.x(t), box = f.svg.getBoundingClientRect(), k = box.width / f.W;
    hair.setAttribute("x1", px); hair.setAttribute("x2", px); hair.setAttribute("visibility", "visible");
    // Each line shows its latest value at that date.
    const rows = lines.map(l => [l, l.next?.length && t >= l.next[0][0] ? t > l.next.at(-1)[0] + 20 * 864e5 ? null : l.next.filter(p => p[0] <= t).at(-1)
      : ahead && t > l.points.at(-1)[0] + 31 * 864e5 ? null : l.points.filter(p => opt.exact ? p[0] === t : p[0] <= t).at(-1)]).filter(r => r[1])
      .map(([l, p]) => [l.color, opt.value(p[1]) + (p[4] ? "" : p[2] ? ` ± ${p[2].toFixed(1)}` : ""), l.name,
        p[4] ? [["50%", p[4]], ["80%", p[3]], ["95%", p[2]]].map(([share, w]) => [share, `±${w.toFixed(1)}`, `(${(p[1] - w).toFixed(1)}–${(p[1] + w).toFixed(1)})`]) : []]);
    showTip(box.left + px * k, cy ?? box.top + box.height / 2, opt.when(t), rows, touch && innerWidth < 640 ? box : null);
  };
  const clear = () => hair.setAttribute("visibility", "hidden"), off = () => { clear(); hideTip(); };
  const move = e => {
    const box = f.svg.getBoundingClientRect(), t = x0 + ((e.clientX - box.left) * f.W / box.width - f.L) / (f.W - f.L - f.R) * (x1 - x0);
    let best = 0;
    stops.forEach((v, i) => { if (Math.abs(v - t) < Math.abs(stops[best] - t)) best = i; });
    const touch = e.pointerType === "touch", dy = e.clientY - box.top;
    if (touch && pinned?.svg !== f.svg) hideTip();
    read(best, e.clientY, touch);
    if (touch) pinned = { svg: f.svg, clear, follow: () => read(best, f.svg.getBoundingClientRect().top + dy, true) };
  };
  // A finger that only scrolls the page shows nothing. One that taps, stays, or moves sideways reads the values.
  let down = null, stay = 0;
  f.svg.addEventListener("pointermove", e => { if (e.pointerType !== "touch" || !down || Math.abs(e.clientX - down.clientX) > 5) { if (down) down = null; clearTimeout(stay); move(e); } });
  f.svg.addEventListener("pointerdown", e => {
    if (e.pointerType !== "touch") { move(e); return; }
    down = e; clearTimeout(stay); stay = setTimeout(() => { if (down) move(down); down = null; }, 150);
  });
  f.svg.addEventListener("pointerup", e => { clearTimeout(stay); if (down) move(e); down = null; });
  f.svg.addEventListener("pointercancel", () => { clearTimeout(stay); down = null; });
  f.svg.addEventListener("pointerleave", e => { if (e.pointerType !== "touch") off(); });
  f.svg.addEventListener("focus", () => { if (f.svg.matches(":focus-visible")) read(at); });
  f.svg.addEventListener("blur", () => { if (!pinned || pinned.svg === f.svg) off(); });   // not when a tap has moved to another chart
  f.svg.addEventListener("keydown", e => {
    const go = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (go) { e.preventDefault(); read(Math.max(0, Math.min(stops.length - 1, at + go))); }
  });
  return { lo, hi };
}

/* Values on the chart. The largest swings choose their place first; one that would touch another value or a line is left out.
   Then the widest empty part of the chart gets a value, again and again, until no part is empty: there a value may stand
   further away with a thin line to its point, and at last also over a line. */
function mainPoints(f, lines, all, taken, opt, range) {
  const at = p => [f.x(p[0]), f.y(p[1])], ways = all.flatMap(l => [l.points, l.next || []].flatMap(q => q.slice(1).map((p, i) => [...at(q[i]), ...at(p)])));
  const tail = f.x(Math.max(...lines.map(l => l.points.at(-1)[0]))), placed = taken.map(b => (b[0] + b[2]) / 2).map(x => Math.abs(x - tail) < 45 ? tail : x);  // across the chart: where a value stands already
  if (opt.mark) {                                   // the text and the grip of the line that can be dragged
    const x = Math.max(f.L, Math.min(f.W - f.R, f.x(opt.mark.at))), wide = 20 + opt.mark.text.length * 7;
    taken.push(x < f.L + 150 ? [x - 11, f.T, x + wide, f.T + 22] : [x - wide, f.T, x + 11, f.T + 22], [x - 2, f.T, x + 2, f.height - f.B]);
  }
  const room = [f.L + 2, 2, f.W - 2, f.height - f.B - 2];
  const put = (p, away, ups, over) => {
    const [x, y] = at([p.t, p.v]), text = opt.value(p.v), half = text.length * 3.5;
    const spots = ups.flatMap(up => away.flatMap(d => [0, -10, 10, -20, 20].map(dx => [x + dx, up ? y - d - 11 : y + d, up, d])));
    const k = free(spots.map(([cx, t]) => [cx - half, t, cx + half, t + 11]), taken, over ? [] : ways, room, lines.length > 1 ? 5 : 1);
    if (k < 0) return false;
    const [cx, t, up, d] = spots[k];
    taken.push([cx - half, t, cx + half, t + 11]); placed.push(x);
    if (d > 14) f.svg.append(s("line", { x1: x, y1: y, x2: cx, y2: up ? t + 12 : t - 1, stroke: p.l.color, "stroke-opacity": .7 }));
    f.svg.append(s("circle", { cx: x, cy: y, r: 3, fill: p.l.color }), s("text", { x: cx, y: t + 10, "text-anchor": "middle", class: "main strong" }, text));
    return true;
  };
  // The value of a model on the day its forecast starts is always there, beside the line that can be dragged.
  if (opt.mark) for (const l of all.filter(l => l.begins && !l.faint)) {
    const p = l.points.at(-1), [x, y] = at(p), text = opt.value(p[1]), w = text.length * 7, line = f.x(opt.mark.at);
    const spots = [-6, 6, -16, 16, -28, 28, -40, 40].flatMap(d => [Math.min(x, line) - 7 - w, Math.max(x, line) + 7].map(l => [l, y + d - 5.5, l + w, y + d + 5.5]));
    const k = [[ways, 3], [[], 3], [[], 0]].map(([w, apart]) => free(spots, taken, w, room, apart)).find(k => k >= 0) ?? 0, b = spots[k];
    taken.push(b); placed.push(x);
    f.svg.append(s("circle", { cx: x, cy: y, r: 4, fill: l.color, stroke: "var(--surface)", "stroke-width": 2 }), s("text", { x: b[0], y: b[3] - 1, class: "main strong begin" }, text));
  }
  const kinds = lines.filter(l => l.points.length > 1).map(l => ({ l, ...split(l.points, range) })), own = k => kinds.flatMap(q => q[k].map(p => ({ ...p, l: q.l, x: f.x(p.t), y: f.y(p.v) })));
  if (opt.every) {                                  // few points, as in the tape sessions: each has its value, the largest swings first
    const list = lines.flatMap(l => l.points.slice(0, l.ended ? -1 : undefined).map(([t, v]) => {
      const turn = [...own("main"), ...own("small")].find(q => q.l === l && q.t === t), others = lines.filter(o => o !== l).flatMap(o => o.points.filter(p => p[0] === t).map(p => p[1]));
      return { t, v, l, size: turn?.size ?? 0, high: others.length ? v >= Math.max(...others) : turn?.high ?? true };   // of two lines, the higher has its value above and the lower below
    })).sort((a, b) => b.size - a.size);
    const same = (p, q) => q.l !== p.l && q.t === p.t && opt.value(q.v) === opt.value(p.v);          // left and right are equal: one value is enough
    const ended = lines.filter(l => l.ended).map(l => ({ l, t: l.points.at(-1)[0], v: l.points.at(-1)[1] }));
    for (const [i, p] of list.entries()) if (![...ended, ...list.slice(0, i)].some(q => same(p, q))) put(p, [6, 11], [p.high]) || put(p, [6, 11, 18, 24, 30], [!p.high, p.high]);
    return;
  }
  // Lines that run close together turn at the same time: only the highest of their highs and the lowest of their lows may have a value.
  const several = lines.length > 1, near = (p, q, dx, dy) => p.high === q.high && Math.abs(p.x - q.x) < dx && Math.abs(p.y - q.y) < dy;
  const every = [...own("main"), ...own("small")];
  const best = list => several ? list.filter(p => !every.some(q => q.l !== p.l && near(p, q, 14, 60) && (p.high ? q.v > p.v : q.v < p.v) && q.size > p.size / 3)) : list;
  const main = best(own("main")), small = best(own("small")), told = [];
  const write = (p, away, ups, over) => {
    if (several && told.some(q => near(p, q, 31, 60))) return false;
    if (!put(p, away, ups, over)) return false;
    told.push(p);
    return true;
  };
  let left = Math.max(8, Math.min(14, Math.round(f.W / 42)));       // more would hide the main ones
  for (const p of main.sort((a, b) => b.size - a.size)) if (left && write(p, [6, 11], [p.high])) left--;
  // The empty parts. A small high or low is better than any other point, and the middle is better than the sides.
  const wide = Math.max(62, Math.min(105, f.W / 9)), xs = lines.flatMap(l => l.points.map(p => f.x(p[0]))), first = Math.min(...xs), last = Math.max(...xs);
  const plain = lines.flatMap(l => l.points.map(([t, v]) => ({ t, v, l, size: -1, high: true, x: f.x(t), y: f.y(v) })));
  const fill = (rest, places, wide, far) => {
    const closed = new Set();
    for (let turn = 0; turn < 40; turn++) {
      const at = places(), marks = [first - wide * .45, ...at.filter(x => x >= first && x <= last), last + wide * .45].sort((a, b) => a - b);
      const gap = marks.slice(1).map((b, i) => [marks[i], b]).filter(([a, b]) => b - a > wide && !closed.has(`${a},${b}`)).sort((a, b) => b[1] - b[0] - a[1] + a[0])[0];
      if (!gap) return;
      const [a, b] = gap, here = rest.map(p => ({ ...p, score: Math.min(p.x - a, b - p.x) / (b - a) * (several ? 1 : 2) + (p.size < 0 ? 0 : several ? .3 + Math.min(3, p.size) * .5 + (p.high ? f.height - p.y : p.y) / f.height * 2 : .35 + Math.min(1, p.size) * .5) }))
        .filter(p => Math.min(p.x - a, b - p.x) > (b - a) * (several ? .2 : .25) && at.every(x => Math.abs(x - p.x) > 8) && (p.size > 0 || b - a > wide * 1.5)).sort((p, q) => q.score - p.score);
      if (!far.some(away => here.some(p => write(p, away, p.size < 0 ? [true, false] : [p.high]))) && !(far.length > 2 && here.some(p => write(p, [6, 11, 18, 28], [p.high, !p.high], true)))) closed.add(`${a},${b}`);
    }
  };
  // With several lines the highs and the lows each cover the whole chart, so that no part shows only one of them.
  if (several) for (const high of [true, false]) fill([...main, ...small].filter(p => p.high === high), () => [...told.filter(p => p.high === high).map(p => p.x), tail], wide * 1.1, [[6, 11], [18]]);
  fill([...main, ...small, ...plain], () => placed, wide, [[6, 11], [18], [28], [40], [54]]);
}

/* A line across the chart that can be dragged: the day from which the forecast starts. */
function handle(f, mark, x0, x1) {
  // A date outside the period shown leaves the line at the edge, where it can still be taken.
  const px = Math.max(f.L, Math.min(f.W - f.R, f.x(mark.at))), y = f.T + 11, right = px < f.L + 150;
  const g = s("g", { class: "handle", tabindex: 0, role: "slider", "aria-label": "Start of the forecast", "aria-valuemin": 0, "aria-valuemax": mark.most, "aria-valuenow": mark.now, "aria-valuetext": mark.text },
    s("rect", { x: px - 16, y: f.T - 6, width: 32, height: f.height - f.T - f.B + 6, fill: "transparent" }),
    s("line", { x1: px, x2: px, y1: f.T, y2: f.height - f.B, stroke: "var(--ink2)", "stroke-width": 1.5 }),
    s("rect", { class: "grip", x: px - 11, y: y - 9, width: 22, height: 18, rx: 9, fill: "var(--surface)", stroke: "var(--ink2)", "stroke-width": 1.5 }),
    s("path", { d: `M${px - 3},${y - 4}l-4,4l4,4M${px + 3},${y - 4}l4,4l-4,4`, fill: "none", stroke: "var(--ink)", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" }),
    s("text", { x: px + (right ? 17 : -17), y: y + 4, "text-anchor": right ? "start" : "end", class: "strong" }, mark.text));
  g.addEventListener("pointermove", e => e.stopPropagation());
  g.addEventListener("pointerdown", e => {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation(); hideTip();
    const box = f.svg.getBoundingClientRect(), gap = px - (e.clientX - box.left) * f.W / box.width;
    let wait = 0, x = 0;
    let moved = false;                              // a tap on the line reads the values there
    const go = v => { x = v.clientX; if (!moved && Math.abs(x - e.clientX) < 3) return; moved = true; wait ||= requestAnimationFrame(() => { wait = 0; mark.move(x0 + ((x - box.left) * f.W / box.width + gap - f.L) / (f.W - f.L - f.R) * (x1 - x0)); }); };
    const end = v => { removeEventListener("pointermove", go); removeEventListener("pointerup", end); removeEventListener("pointercancel", end); cancelAnimationFrame(wait); if (moved) mark.drop(); else if (v.type === "pointerup") f.tap(v); };
    f.svg.parentNode.setPointerCapture(e.pointerId);   // the chart is drawn again during the drag, its place stays
    addEventListener("pointermove", go); addEventListener("pointerup", end); addEventListener("pointercancel", end);
  });
  g.addEventListener("keydown", e => {
    const by = { ArrowLeft: -1, ArrowRight: 1, PageDown: -12, PageUp: 12 }[e.key];
    if (by) { e.preventDefault(); e.stopPropagation(); mark.step(by); }
  });
  f.svg.append(g);
}

export const monthIndex = d => { const t = new Date(ms(d)); return t.getUTCFullYear() * 12 + t.getUTCMonth(); };
export const monthStart = i => Date.UTC(Math.floor(i / 12), i % 12, 1);

export function toggle(name, pressed, act, attrs = {}, ...kids) {
  const b = el("button", { type: "button", "aria-pressed": pressed, ...attrs }, ...kids, name);
  b.dataset.name = name;
  b.onclick = () => {
    const box = b.parentElement;
    act();
    [...box.children].find(c => c.dataset.name === name)?.focus({ preventScroll: true, focusVisible: false });
  };
  return b;
}

export const facts = rows => rows.map(([label, value]) => el("div", {}, el("div", { class: "label" }, label), el("div", { class: "value" }, value)));

export function siteName(site) {
  if (site === "shoulders_old") return "Shoulders, old method";
  if (site === "high_hip") return "High hip";
  const [base, side] = site.split("_"), name = base[0].toUpperCase() + base.slice(1);
  if (side === "fold") return { abdomen: "Abdominal", arm: "Triceps", thigh: "Mid-thigh" }[base] + " skinfold";
  return side ? (/\d/.test(side) ? `${name} ${side}` : `${side[0].toUpperCase() + side.slice(1)} ${base}`) : name;
}
