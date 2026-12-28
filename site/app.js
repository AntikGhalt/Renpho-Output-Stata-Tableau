"use strict";
const MEASURES = [
  ["month_max", "Month maximum", 1, "Highest weight of the month."],
  ["month_min", "Month minimum", 2, "Lowest weight of the month."],
  ["month_mean", "Month mean", 3, "Average of each week's lowest morning weight in the month. Bulk and cut periods and the yearly averages use this one."],
  ["month_plain", "All weigh-ins mean", 4, "Average of every weigh-in of the month. It does not fall just because you weigh yourself more often."],
  ["week_min", "Week minimum", 5, "Lowest morning weight of the week (06:01 to 13:59). If the week has no morning weight, the lowest at any hour."],
  ["day_min", "Day minimum", 6, "Lowest morning weight of the day, or the lowest at any hour."],
  ["eight_weeks", "8-week mean", 7, "Average of the weekly minimums in blocks of eight weeks."],
  ["season_mean", "Season mean", 8, "Average of the month means in each quarter."],
];
const PARTS = [
  ["Neck", ["neck"]], ["Shoulders", ["shoulders"]], ["Shoulder width", ["shoulder_width"]], ["Chest", ["chest"]], ["Waist", ["waist"]],
  ["Abdomen", ["abdomen"]], ["Hips", ["hips"]], ["Arms", ["arm", "arm_left", "arm_right"]],
  ["Thighs", ["thigh", "thigh_left", "thigh_right"]], ["Calves", ["calf", "calf_left", "calf_right"]],
  ...["custom", "custom_1", "custom_2", "custom_3", "custom_4", "custom_5"].map(c => [siteName(c), [c]]),
];
const RANGES = [["1 year", 1], ["2 years", 2], ["Since 2021 (Renpho)", "scale"], ["All", null]];
const SHOWN = new Set(["month_max", "month_min", "month_mean"]);
let range = "scale", part = "Waist", data;

function siteName(site) {
  if (site === "shoulder_width") return "Shoulder width";
  const [base, side] = site.split("_"), name = base[0].toUpperCase() + base.slice(1);
  return side ? (/\d/.test(side) ? `${name} ${side}` : `${side[0].toUpperCase() + side.slice(1)} ${base}`) : name;
}

const $ = id => document.getElementById(id);
const ms = d => Date.parse(d.slice(0, 10) + "T00:00:00Z");
const kg = v => v.toFixed(2);
const signed = (v, n = 2) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(n);
const fmt = (t, o) => new Date(t).toLocaleDateString("en-GB", { timeZone: "UTC", ...o });
const month = t => fmt(t, { month: "short", year: "numeric" });
const day = t => fmt(t, { day: "numeric", month: "short", year: "numeric" });

function el(tag, attrs = {}, ...kids) {
  const node = tag.startsWith("svg:")
    ? document.createElementNS("http://www.w3.org/2000/svg", tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...kids);
  return node;
}
const s = (tag, attrs, ...kids) => el("svg:" + tag, attrs, ...kids);

function showTip(x, y, title, rows) {
  const tip = $("tip");
  tip.replaceChildren(el("div", { class: "when" }, title), ...rows.map(([color, value, name]) =>
    el("div", { class: "row" }, el("span", { class: "key", style: `--c:${color}` }), el("b", {}, value), el("span", {}, name))));
  tip.hidden = false;
  const box = tip.getBoundingClientRect();
  const left = x + 14 + box.width > innerWidth ? x - 14 - box.width : x + 14;
  tip.style.left = Math.max(4, left) + "px";
  tip.style.top = Math.max(4, Math.min(y - box.height / 2, innerHeight - box.height - 4)) + "px";
}
const hideTip = () => { $("tip").hidden = true; };

function ticks(lo, hi, n) {
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

function frame(host, height, lo, hi, x0, x1, label) {
  const W = Math.max(280, host.clientWidth), L = 38, R = 48, T = 14, B = 26;
  const svg = s("svg", { viewBox: `0 0 ${W} ${height}`, height, role: "img", "aria-label": label, tabindex: 0 });
  const x = t => L + (t - x0) / (x1 - x0 || 1) * (W - L - R);
  const y = v => T + (hi - v) / (hi - lo || 1) * (height - T - B);
  for (const v of ticks(lo, hi, height > 260 ? 6 : 4)) {
    svg.append(s("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: "var(--grid)" }),
      s("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, String(v).replace("-", "−")));
  }
  host.replaceChildren(svg);
  return { svg, x, y, W, L, R, T, B, height };
}

function timeAxis(f, x0, x1) {
  const years = (x1 - x0) / 31557600000, stepM = years > 7 ? 24 : years > 3 ? 12 : years > 1.5 ? 6 : 3;
  const every = f.W < 520 ? stepM * 2 : stepM, d = new Date(x0);
  let m = d.getUTCFullYear() * 12 + Math.ceil(d.getUTCMonth() / stepM) * stepM;
  m = Math.ceil(m / every) * every;
  for (; ; m += every) {
    const t = Date.UTC(Math.floor(m / 12), m % 12, 1);
    if (t > x1) break;
    if (t < x0) continue;
    f.svg.append(s("text", { x: f.x(t), y: f.height - 6, "text-anchor": "middle" }, every % 12 ? month(t) : String(Math.floor(m / 12))));
  }
}

/* lines: [{name, color, points: [[t, v]]}] ; one crosshair reads every line */
function lineChart(host, lines, opt) {
  lines = lines.filter(l => l.points.length);
  if (!lines.length) { host.replaceChildren(el("p", { class: "sub" }, opt.empty || "Choose at least one measure.")); return; }
  const all = lines.flatMap(l => l.points), vals = all.map(p => p[1]), times = all.map(p => p[0]);
  const x0 = Math.min(...times), x1 = Math.max(...times);
  const pad = Math.max((Math.max(...vals) - Math.min(...vals)) * 0.08, 0.3);
  const f = frame(host, opt.height, Math.min(...vals) - pad, Math.max(...vals) + pad, x0, x1, opt.label);
  if (opt.axis) opt.axis(f); else timeAxis(f, x0, x1);
  const ends = [];
  for (const l of lines) {
    const path = l.points.map((p, i) => `${i ? "L" : "M"}${f.x(p[0]).toFixed(1)},${f.y(p[1]).toFixed(1)}`).join("");
    f.svg.append(s("path", { d: path, fill: "none", stroke: l.color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
    const p = l.points.at(-1), cy = f.y(p[1]);
    if (opt.dots) for (const q of l.points.slice(0, -1)) f.svg.append(s("circle", { cx: f.x(q[0]), cy: f.y(q[1]), r: 4, fill: l.color, stroke: "var(--surface)", "stroke-width": 2 }));
    f.svg.append(s("circle", { cx: f.x(p[0]), cy, r: 4, fill: l.color, stroke: "var(--surface)", "stroke-width": 2 }));
    if (ends.every(e => Math.abs(e - cy) > 13)) {
      ends.push(cy);
      f.svg.append(s("text", { x: f.x(p[0]) + 8, y: cy + 4, class: "strong" }, opt.value(p[1])));
    }
  }
  const stops = [...new Set(times)].sort((a, b) => a - b);
  const hair = s("line", { y1: f.T, y2: f.height - f.B, stroke: "var(--axis)", visibility: "hidden" });
  f.svg.append(hair);
  let at = stops.length - 1;
  const read = (i, cy) => {
    at = i;
    const t = stops[i], px = f.x(t), box = f.svg.getBoundingClientRect(), k = box.width / f.W;
    hair.setAttribute("x1", px); hair.setAttribute("x2", px); hair.setAttribute("visibility", "visible");
    // Each line shows its latest value at that date.
    const rows = lines.map(l => [l, l.points.filter(p => p[0] <= t).at(-1)]).filter(r => r[1])
      .map(([l, p]) => [l.color, opt.value(p[1]), l.name]);
    showTip(box.left + px * k, cy ?? box.top + box.height / 2, opt.when(t), rows);
  };
  const off = () => { hair.setAttribute("visibility", "hidden"); hideTip(); };
  const move = e => {
    const box = f.svg.getBoundingClientRect(), t = x0 + ((e.clientX - box.left) * f.W / box.width - f.L) / (f.W - f.L - f.R) * (x1 - x0);
    let best = 0;
    stops.forEach((v, i) => { if (Math.abs(v - t) < Math.abs(stops[best] - t)) best = i; });
    read(best, e.clientY);
  };
  f.svg.addEventListener("pointermove", move);
  f.svg.addEventListener("pointerdown", move);
  f.svg.addEventListener("pointerleave", off);
  f.svg.addEventListener("focus", () => { if (f.svg.matches(":focus-visible")) read(at); });
  f.svg.addEventListener("blur", off);
  f.svg.addEventListener("keydown", e => {
    const go = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (go) { e.preventDefault(); read(Math.max(0, Math.min(stops.length - 1, at + go))); }
  });
}

function periodChart(host, periods, from) {
  const end = p => { const d = new Date(ms(p.end)); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); };
  periods = periods.filter(p => end(p) > from);
  const v = periods.map(p => p.per_month), x0 = Math.max(from, ms(periods[0].start)), x1 = end(periods.at(-1));
  const f = frame(host, 260, Math.min(0, ...v) - 0.3, Math.max(0, ...v) + 0.3, x0, x1, "Bulk and cut periods");
  timeAxis(f, x0, x1);
  for (const p of periods) {
    const a = f.x(Math.max(x0, ms(p.start))) + 1, w = Math.max(2, f.x(end(p)) - 1 - a), up = p.per_month >= 0;
    const top = f.y(p.per_month), zero = f.y(0), h = Math.abs(top - zero), r = Math.min(4, h, w / 2);
    const color = up ? "var(--s1)" : "var(--s8)", dir = up ? 1 : -1;
    const bar = s("path", { fill: color, d: `M${a},${zero}V${top + dir * r}Q${a},${top} ${a + r},${top}H${a + w - r}Q${a + w},${top} ${a + w},${top + dir * r}V${zero}Z` });
    const text = signed(p.change), name = `${month(ms(p.start))} to ${month(ms(p.end))}`;
    const hit = s("rect", { x: a, y: f.T, width: w, height: f.height - f.T - f.B, fill: "transparent", tabindex: 0, role: "img",
      "aria-label": `${name}: ${text} kg in ${p.months} months, ${signed(p.per_month)} kg per month` });
    const tip = () => {
      const b = hit.getBoundingClientRect();
      bar.setAttribute("opacity", ".8");
      showTip(b.left + b.width / 2, b.top + b.height / 2, name, [[color, text + " kg", `in ${p.months} month${p.months > 1 ? "s" : ""}`], [color, signed(p.per_month) + " kg", "per month"]]);
    };
    const off = () => { bar.removeAttribute("opacity"); hideTip(); };
    for (const e of ["pointerenter", "pointerdown", "focus"]) hit.addEventListener(e, tip);
    for (const e of ["pointerleave", "blur"]) hit.addEventListener(e, off);
    f.svg.append(bar);
    if (w > 36) f.svg.append(s("text", { x: a + w / 2, y: up ? top - 5 : top + 14, "text-anchor": "middle", class: "strong" }, text));
    f.svg.append(hit);
  }
  f.svg.append(s("line", { x1: f.L, x2: f.W - f.R, y1: f.y(0), y2: f.y(0), stroke: "var(--axis)" }));
}

/* Weight closest to a tape session, within a week of it. */
function weightNear(d) {
  const near = data.series.day_min.map(p => [Math.abs(ms(p[0]) - ms(d)), p[1]]).sort((a, b) => a[0] - b[0])[0];
  return near && near[0] <= 7 * 864e5 ? near[1] : null;
}

function diffChart() {
  const a = $("from").value, b = $("to").value, host = $("diff");
  const rows = PARTS.flatMap(p => p[1]).filter(site => data.girths[site]).map(site => {
    const at = new Map(data.girths[site]);
    return { site, name: siteName(site), a: at.get(a), b: at.get(b) };
  });
  const both = rows.filter(r => r.a && r.b).map(r => ({ ...r, d: r.b - r.a }));
  const skipped = rows.filter(r => !(r.a && r.b)).map(r => r.name);
  const wa = weightNear(a), wb = weightNear(b);
  $("diffnote").textContent = "Change in cm."
    + (wa && wb ? ` Weight changed by ${signed(wb - wa)} kg between the same dates.` : "")
    + (both.length && skipped.length ? ` Not measured on both dates: ${skipped.join(", ")}.` : "");
  if (!both.length) { host.replaceChildren(el("p", { class: "sub" }, "No body part was measured on both dates.")); return; }
  const W = Math.max(280, host.clientWidth), L = 96, R = 52, H = 30, height = both.length * H + 8;
  const lo = Math.min(0, ...both.map(r => r.d)), hi = Math.max(0, ...both.map(r => r.d)), room = lo < 0 ? 48 : 0;
  const x = v => L + room + (v - lo) / (hi - lo || 1) * (W - L - R - room), cm = v => signed(v, 1);
  const svg = s("svg", { viewBox: `0 0 ${W} ${height}`, height, role: "group", "aria-label": "Change of each body part in cm" });
  both.forEach((r, i) => {
    const y = 4 + i * H, up = r.d >= 0, w = Math.abs(x(r.d) - x(0)), c = Math.min(4, w), e = x(r.d), k = up ? 1 : -1;
    const color = up ? "var(--s1)" : "var(--s8)";
    const bar = s("path", { fill: color, d: `M${x(0)},${y + 5}H${e - k * c}Q${e},${y + 5} ${e},${y + 5 + c}V${y + 23 - c}Q${e},${y + 23} ${e - k * c},${y + 23}H${x(0)}Z` });
    const hit = s("rect", { x: 0, y, width: W, height: H, fill: "transparent", tabindex: 0, role: "img", "aria-label": `${r.name}: ${r.a.toFixed(1)} to ${r.b.toFixed(1)} cm, ${cm(r.d)}` });
    const tip = () => { const q = hit.getBoundingClientRect(); bar.setAttribute("opacity", ".8");
      showTip(q.left + e * q.width / W, q.top + q.height / 2, r.name, [[color, cm(r.d) + " cm", signed(r.d / r.a * 100, 1) + "%"], ["var(--axis)", r.a.toFixed(1), day(ms(a))], ["var(--axis)", r.b.toFixed(1), day(ms(b))]]); };
    const off = () => { bar.removeAttribute("opacity"); hideTip(); };
    for (const v of ["pointerenter", "pointerdown", "focus"]) hit.addEventListener(v, tip);
    for (const v of ["pointerleave", "blur"]) hit.addEventListener(v, off);
    svg.append(s("text", { x: 0, y: y + 18 }, r.name), bar,
      s("text", { x: e + k * 6, y: y + 18, "text-anchor": up ? "start" : "end", class: "strong" }, cm(r.d)), hit);
  });
  svg.append(s("line", { x1: x(0), x2: x(0), y1: 0, y2: height, stroke: "var(--axis)" }));
  host.replaceChildren(svg);
}

function tapeSetup() {
  const days = [...new Set(Object.values(data.girths || {}).flatMap(p => p.map(q => q[0])))].sort();
  if (!days.length) return;
  $("tape").hidden = $("tapetable").hidden = false;
  for (const id of ["from", "to"]) {
    $(id).replaceChildren(...days.map(d => el("option", { value: d }, day(ms(d)))));
    $(id).onchange = diffChart;
  }
  $("from").value = days.at(-2) || days[0];
  $("to").value = days.at(-1);
  const sites = PARTS.flatMap(p => p[1]).filter(k => data.girths[k]), maps = sites.map(k => new Map(data.girths[k]));
  $("girths").replaceChildren(
    el("thead", {}, el("tr", {}, ...["Date", ...sites.map(siteName)].map(t => el("th", { scope: "col" }, t)))),
    el("tbody", {}, ...[...days].reverse().map(d => el("tr", {}, ...[day(ms(d)), ...maps.map(m => m.has(d) ? m.get(d).toFixed(1) : "–")].map(t => el("td", {}, t))))));
}

function tapeDraw(cut) {
  if ($("tape").hidden) return;
  diffChart();
  const parts = PARTS.filter(p => p[1].some(k => data.girths[k]));
  if (!parts.some(p => p[0] === part)) part = parts[0][0];
  $("parts").replaceChildren(...parts.map(([name]) => {
    const b = el("button", { type: "button", "aria-pressed": name === part }, name);
    b.onclick = () => { part = name; draw(); [...$("parts").children].find(c => c.textContent === name).focus({ focusVisible: false }); };
    return b;
  }));
  const lines = parts.find(p => p[0] === part)[1].filter(k => data.girths[k])
    .map((k, i) => ({ name: siteName(k), color: `var(--s${i + 1})`, points: cut(data.girths[k]) }));
  lineChart($("part"), lines, { height: 260, value: v => v.toFixed(1), when: day, dots: true, label: `${part} in cm`, empty: "No tape measurements in this period. Choose a longer one above." });
  $("partkey").replaceChildren(...(lines.length > 1 ? lines.map(l => el("span", { class: "item" }, el("span", { class: "key", style: `--c:${l.color}` }), l.name)) : []));
}

function tiles() {
  const now = data.this_year, old = data.past_year;
  const delta = (a, b, name) => `${a > b ? "▲" : a < b ? "▼" : "="} ${signed((a - b) / b * 100)}% vs ${name}`;
  const tile = (label, value, text, hero) => el("div", { class: "tile" + (hero ? " hero" : "") },
    el("div", { class: "label" }, label), el("div", { class: "value" }, kg(value), el("small", {}, " kg")), el("div", { class: "delta" }, text));
  $("tiles").replaceChildren(
    tile("Last measurement", data.last.weight_kg, delta(data.last.weight_kg, now.average, "12-month average"), true),
    tile("12-month average", now.average, delta(now.average, old.average, "year before")),
    tile("12-month highest", now.highest, delta(now.highest, old.highest, "year before")),
    tile("12-month lowest", now.lowest, delta(now.lowest, old.lowest, "year before")));
}

function yearChart() {
  const names = ["Last 12 months", "12 months before"], sets = [data.this_year.months, data.past_year.months];
  // Line both years up on the same calendar months.
  const index = d => { const t = new Date(ms(d)); return t.getUTCFullYear() * 12 + t.getUTCMonth(); };
  const last = index(sets[0].at(-1)[0]);
  const lines = sets.map((set, i) => ({ name: names[i], color: `var(--s${i + 1})`, points: set.map(p => [index(p[0]) - last + 12 * i, p[1]]) }));
  $("yearkey").replaceChildren(...lines.map((l, i) => el("span", { class: "item" }, el("span", { class: "key", style: `--c:${l.color}` }),
    `${l.name} (average ${kg([data.this_year, data.past_year][i].average)})`)));
  const label = k => fmt(Date.UTC(Math.floor((last + k) / 12), (last + k) % 12, 1), { month: "short" });
  lineChart($("years"), lines, { height: 260, value: kg, when: label, label: "Month mean, last 12 months against the 12 before",
    axis: f => { for (let k = 0; k >= -12; k -= f.W < 520 ? 3 : 1) if (f.x(k) >= f.L - 1) f.svg.append(s("text", { x: f.x(k), y: f.height - 6, "text-anchor": "middle" }, label(k))); } });
}

function table(from) {
  const maps = ["month_mean", "month_plain", "month_min", "month_max"].map(k => new Map(data.series[k]));
  const fat = new Map(data.body.body_fat_pct), muscle = new Map(data.body.muscle_kg);
  const row = d => el("tr", {}, ...[month(ms(d)), ...maps.map(m => kg(m.get(d))), fat.has(d) ? fat.get(d).toFixed(1) : "–", muscle.has(d) ? muscle.get(d).toFixed(1) : "–"].map(t => el("td", {}, t)));
  $("table").replaceChildren(
    el("thead", {}, el("tr", {}, ...["Month", "Month mean", "All weigh-ins mean", "Minimum", "Maximum", "Body fat %", "Muscle kg"].map(t => el("th", { scope: "col" }, t)))),
    el("tbody", {}, ...data.series.month_mean.map(p => p[0]).filter(d => ms(d) >= from).reverse().map(row)));
}

function draw() {
  hideTip();
  const d = new Date(ms(data.last.date));
  const from = range === "scale" ? Date.UTC(2021, 2, 1) : range ? Date.UTC(d.getUTCFullYear() - range, d.getUTCMonth(), 1) : 0;
  const cut = points => points.map(p => [ms(p[0]), p[1]]).filter(p => p[0] >= from);
  $("range").replaceChildren(...RANGES.map(([name, value]) => {
    const b = el("button", { type: "button", "aria-pressed": range === value }, name);
    b.onclick = () => { range = value; draw(); [...$("range").children].find(c => c.textContent === name).focus({ focusVisible: false }); };
    return b;
  }));
  $("measures").replaceChildren(...MEASURES.map(([id, name, slot, help]) => {
    const b = el("button", { type: "button", title: help, "aria-pressed": SHOWN.has(id) }, el("span", { class: "key", style: `--c:var(--s${slot})` }), name);
    b.onclick = () => { SHOWN.has(id) ? SHOWN.delete(id) : SHOWN.add(id); draw(); [...$("measures").children].find(c => c.textContent === name).focus({ focusVisible: false }); };
    return b;
  }));
  const picked = MEASURES.filter(m => SHOWN.has(m[0]));
  const daily = picked.some(m => ["week_min", "day_min", "eight_weeks"].includes(m[0]));
  lineChart($("weight"), picked.map(([id, name, slot]) => ({ name, color: `var(--s${slot})`, points: cut(data.series[id]) })),
    { height: 340, value: kg, when: daily ? day : month, label: "Weight over time in kg" });
  periodChart($("periods"), data.periods, from);
  const one = v => v.toFixed(1);
  lineChart($("fat"), [{ name: "Body fat %", color: "var(--s1)", points: cut(data.body.body_fat_pct) }], { height: 200, value: one, when: month, label: "Body fat, percent of weight" });
  lineChart($("muscle"), [{ name: "Muscle kg", color: "var(--s1)", points: cut(data.body.muscle_kg) }], { height: 200, value: one, when: month, label: "Muscle mass in kg" });
  tapeDraw(cut);
  yearChart();
  table(from);
}

fetch("data.json").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(json => {
  data = json;
  $("updated").textContent = `Last weigh-in ${day(ms(data.last.date))} at ${data.last.date.slice(11)} · ${data.weighins.toLocaleString("en-GB")} weigh-ins since 2014`;
  $("help").replaceChildren(...MEASURES.flatMap(([, name, , help]) => [el("dt", {}, name), el("dd", {}, help)]));
  tiles(); tapeSetup(); draw();
  let width = innerWidth;
  addEventListener("resize", () => { if (innerWidth !== width) { width = innerWidth; draw(); } });
  addEventListener("scroll", hideTip, { passive: true });
}).catch(() => { $("updated").textContent = "The measurements could not be loaded. Reload the page to try again."; });
