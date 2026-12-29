import { $, el, s, ms, kg, signed, day, month, showTip, hideTip, monthIndex, monthStart, lineChart, siteName, toggle } from "./lib.js";
import { makeSlider } from "./slider.js";
import { drawPeriods } from "./periods.js";
import { makeCompare } from "./compare.js";
import { makeBody } from "./body.js";

const MEASURES = [
  ["month_max", "Month maximum", 1, "Highest of all weights recorded in the month."],
  ["month_mean", "Month mean", 3, "Average of the weekly minimums that fall in the month. Bulk and cut periods and all yearly averages use this measure."],
  ["month_min", "Month minimum", 2, "Lowest of all weights recorded in the month."],
  ["month_plain", "All weigh-ins mean", 4, "Average of every weight recorded in the month. Unlike the measures based on minimums, it does not fall when weigh-ins become more frequent."],
  ["week_min", "Week minimum", 5, "Lowest morning weight of the week."],
  ["day_min", "Day minimum", 6, "Lowest morning weight of the day."],
  ["eight_weeks", "8-week mean", 7, "Average of the weekly minimums in consecutive blocks of eight weeks."],
  ["season_mean", "Season mean", 8, "Average of the month means in each calendar quarter."],
];
const PARTS = [
  ["Neck", ["neck"]], ["Shoulders", ["shoulders"]], ["Chest", ["chest"]], ["Waist", ["waist"]],
  ["Abdomen", ["abdomen"]], ["Hips", ["hips"]], ["Arms", ["arm", "arm_left", "arm_right"]],
  ["Thighs", ["thigh", "thigh_left", "thigh_right"]], ["Calves", ["calf", "calf_left", "calf_right"]],
  ...["custom", "custom_1", "custom_2", "custom_3", "custom_4", "custom_5"].map(c => [siteName(c), [c]]),
];
const shown = new Set(["month_max", "month_min", "month_mean"]);
let data, slider, compare, body, part = "Waist", view = "part";

/* Weight closest to a tape session, within a week of it. */
function weightNear(d) {
  const near = data.series.day_min.map(p => [Math.abs(ms(p[0]) - ms(d)), p[1]]).sort((a, b) => a[0] - b[0])[0];
  return near && near[0] <= 7 * 864e5 ? near[1] : null;
}

const old = d => data.girths.shoulders_old?.some(p => p[0] === d);      // shoulders converted from an old method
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
    + (both.some(r => r.site === "shoulders") && [a, b].some(old) ? " Shoulders are partly estimated, because the way of measuring changed." : "")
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
  body = makeBody(data, site => { part = PARTS.find(p => p[1].includes(site))[0]; view = "part"; tapeDraw(); });
  const sites = [...PARTS.flatMap(p => p[1]), "shoulders_old"].filter(k => data.girths[k]), maps = sites.map(k => new Map(data.girths[k]));
  $("girths").replaceChildren(
    el("thead", {}, el("tr", {}, ...["Date", ...sites.map(siteName)].map(t => el("th", { scope: "col" }, t)))),
    el("tbody", {}, ...[...days].reverse().map(d => el("tr", {}, ...[day(ms(d)), ...maps.map(m => m.has(d) ? m.get(d).toFixed(1) : "–")].map(t => el("td", {}, t))))));
}

function tapeDraw() {
  if ($("tape").hidden) return;
  diffChart();
  if (body) $("view").replaceChildren(...[["part", "One body part"], ["body", "Whole body"]].map(([id, name]) => toggle(name, view === id, () => { view = id; tapeDraw(); })));
  const whole = view === "body";
  $("partview").hidden = whole; $("bodyview").hidden = !whole;
  $("parttitle").textContent = whole ? "Whole body" : "One body part over time";
  $("partsub").textContent = whole ? "Choose a date to change the shape, and a body part to see its numbers. Values in cm." : "All tape sessions. Values in cm." + (part === "Shoulders" && data.girths.shoulders_old ? " Before December 2026 they are estimates, converted from the old way of measuring." : "");
  if (whole) { body.draw(); return; }
  const parts = PARTS.filter(p => p[1].some(k => data.girths[k]));
  if (!parts.some(p => p[0] === part)) part = parts[0][0];
  $("parts").replaceChildren(...parts.map(([name]) => toggle(name, name === part, () => { part = name; tapeDraw(); })));
  const lines = parts.find(p => p[0] === part)[1].filter(k => data.girths[k])
    .map((k, i) => ({ name: siteName(k), color: `var(--s${i + 1})`, points: data.girths[k].map(p => [ms(p[0]), p[1]]) }));
  lineChart($("part"), lines, { height: 260, value: v => v.toFixed(1), when: day, dots: true, label: `${part} in cm` });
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

function table(inside) {
  const maps = ["month_mean", "month_plain", "month_min", "month_max"].map(k => new Map(data.series[k]));
  const fat = new Map(data.body.body_fat_pct), muscle = new Map(data.body.muscle_kg), n = new Map(data.counts);
  const row = d => el("tr", {}, ...[month(ms(d)), ...maps.map(m => kg(m.get(d))), fat.has(d) ? fat.get(d).toFixed(1) : "–", muscle.has(d) ? muscle.get(d).toFixed(1) : "–", n.get(d)].map(t => el("td", {}, t)));
  $("table").replaceChildren(
    el("thead", {}, el("tr", {}, ...["Month", "Month mean", "All weigh-ins mean", "Minimum", "Maximum", "Body fat %", "Muscle kg", "Weigh-ins"].map(t => el("th", { scope: "col" }, t)))),
    el("tbody", {}, ...data.series.month_mean.map(p => p[0]).filter(inside).reverse().map(row)));
}

/* Everything that follows the period slider. */
function drawPeriod() {
  hideTip();
  const [from, to] = slider.get(), start = monthStart(from), stop = monthStart(to + 1);
  const inside = d => ms(d) >= start && ms(d) < stop;
  const cut = points => points.filter(p => inside(p[0])).map(p => [ms(p[0]), p[1]]);
  const picked = MEASURES.filter(m => shown.has(m[0]));
  $("measures").replaceChildren(...MEASURES.map(([id, name, slot, help]) => toggle(name, shown.has(id),
    () => { shown.has(id) ? shown.delete(id) : shown.add(id); drawPeriod(); }, { title: help }, el("span", { class: "key", style: `--c:var(--s${slot})` }))));
  lineChart($("weight"), picked.map(([id, name, slot]) => ({ name, color: `var(--s${slot})`, points: cut(data.series[id]) })),
    { height: 340, value: kg, when: picked.some(m => ["week_min", "day_min", "eight_weeks"].includes(m[0])) ? day : month, label: "Weight over time in kg",
      empty: picked.length ? "No values in this period. Choose a longer one below." : null });
  drawPeriods(data.periods, from, to);
  if ($("composition").open) {
    const one = v => v.toFixed(1), none = "The scale has no values in this period.";
    lineChart($("fat"), [{ name: "Body fat %", color: "var(--s1)", points: cut(data.body.body_fat_pct) }], { height: 200, value: one, when: month, label: "Body fat, percent of weight", empty: none });
    lineChart($("muscle"), [{ name: "Muscle kg", color: "var(--s1)", points: cut(data.body.muscle_kg) }], { height: 200, value: one, when: month, label: "Muscle mass in kg", empty: none });
  }
  table(inside);
}

function drawAll() { slider.draw(); drawPeriod(); tapeDraw(); compare.draw(); }

fetch("data.json").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(json => {
  data = json;
  $("updated").textContent = `Last weigh-in ${day(ms(data.last.date))} at ${data.last.date.slice(11)} · ${data.weighins.toLocaleString("en-GB")} weigh-ins since 2014`;
  $("help").replaceChildren(...MEASURES.flatMap(([, name, , help]) => [el("dt", {}, name), el("dd", {}, help)]));
  const c = data.scale_check;
  $("scalenote").textContent = `Read these charts with care. In ${c.n.toLocaleString("en-GB")} weigh-ins since March 2021, body fat and muscle follow weight almost exactly (correlation ${Math.min(c.fat_corr, c.muscle_corr).toFixed(3)} or higher). `
    + `${c.repeated_weights} weights were recorded more than once, and body fat never differed by more than ${c.fat_spread} points at the same weight. The charts therefore repeat the weight chart and cannot show whether a change was fat or muscle.`;
  tiles();
  slider = makeSlider(data, drawPeriod);
  compare = makeCompare(data);
  tapeSetup();
  drawPeriod(); tapeDraw(); compare.draw();
  $("composition").addEventListener("toggle", drawPeriod);
  let width = innerWidth;
  addEventListener("resize", () => { if (innerWidth !== width) { width = innerWidth; drawAll(); } });
  addEventListener("scroll", hideTip, { passive: true });
}).catch(error => { console.error(error); $("updated").textContent = "The measurements could not be loaded. Reload the page to try again."; });
