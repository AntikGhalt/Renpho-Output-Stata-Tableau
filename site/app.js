import { $, el, s, ms, kg, signed, day, month, hideTip, monthIndex, monthStart, lineChart, siteName, toggle } from "./lib.js";
import { makeSlider } from "./slider.js";
import { drawPeriods } from "./periods.js";
import { makeCompare } from "./compare.js";
import { makeBody } from "./body.js";

const MEASURES = [
  ["month_max", "Month maximum", 1, "Highest of all weights recorded in the month."],
  ["month_mean", "Month mean adj.", 3, "Average of the weekly minimums that fall in the month. It is adjusted (adj.) for the hour and the number of weigh-ins: each week counts once, with its lowest morning weight, so extra or evening weigh-ins do not raise it. Bulk and cut periods and all yearly averages use this measure."],
  ["month_min", "Month minimum", 2, "Lowest of all weights recorded in the month."],
  ["month_plain", "All weigh-ins mean", 4, "Average of every weight recorded in the month. Unlike the measures based on minimums, it does not fall when weigh-ins become more frequent."],
  ["week_min", "Week minimum", 5, "Lowest morning weight of the week."],
  ["day_min", "Day minimum", 6, "Lowest morning weight of the day."],
  ["eight_weeks", "8-week mean", 7, "Average of the weekly minimums in consecutive blocks of eight weeks."],
  ["season_mean", "Season mean", 8, "Average of the adjusted month means in each calendar quarter."],
];
const PARTS = [
  ["Neck", ["neck"]], ["Shoulders", ["shoulders"]], ["Chest", ["chest"]], ["Waist", ["waist"]],
  ["Abdomen", ["abdomen"]], ["Hips", ["hips"]], ["Arms", ["arm", "arm_left", "arm_right"]],
  ["Thighs", ["thigh", "thigh_left", "thigh_right"]], ["Calves", ["calf", "calf_left", "calf_right"]],
  ["High hip", ["high_hip"]], ...["custom_4", "custom_5"].map(c => [siteName(c), [c]]),
];
const BASIC = ["month_max", "month_mean", "month_min"];
const FITS = [["smooth", "Smooth line", "var(--ink)"], ["model", "Simple model", "var(--ink2)", true]];
const shown = new Set(["month_max", "month_min", "month_mean"]);
let data, slider, compare, body, part = "Waist", view = "part";

/* Weight closest to a tape session, within a week of it. */
function weightNear(d) {
  const near = data.series.day_min.map(p => [Math.abs(ms(p[0]) - ms(d)), p[1]]).sort((a, b) => a[0] - b[0])[0];
  return near && near[0] <= 7 * 864e5 ? near[1] : null;
}

function tapeSetup() {
  const days = [...new Set(Object.values(data.girths || {}).flatMap(p => p.map(q => q[0])))].sort();
  if (!days.length) return;
  $("tape").hidden = $("tapetable").hidden = false;
  body = makeBody(data, weightNear);
  const sites = [...PARTS.flatMap(p => p[1]), "shoulders_old"].filter(k => data.girths[k]), maps = sites.map(k => new Map(data.girths[k]));
  $("girths").replaceChildren(
    el("thead", {}, el("tr", {}, ...["Date", ...sites.map(siteName)].map(t => el("th", { scope: "col" }, t)))),
    el("tbody", {}, ...[...days].reverse().map(d => el("tr", {}, ...[day(ms(d)), ...maps.map(m => m.has(d) ? m.get(d).toFixed(1) : "–")].map(t => el("td", {}, t))))));
}

function tapeDraw() {
  if ($("tape").hidden) return;
  if (body) $("view").replaceChildren(...[["part", "One body part"], ["body", "Whole body"]].map(([id, name]) => toggle(name, view === id, () => { view = id; tapeDraw(); })));
  const whole = view === "body";
  $("partview").hidden = whole; $("bodyview").hidden = $("bodytools").hidden = !whole;
  for (const node of document.querySelectorAll(".bodypick")) node.hidden = !whole;
  $("parttitle").textContent = whole ? "Whole body" : "One body part over time";
  $("partsub").textContent = whole ? "Values in cm." : "All tape sessions. Values in cm.";
  $("partnote").textContent = part === "Shoulders" && data.girths.shoulders_old ? "Values before December 2026 are estimates, converted from the old way of measuring." : "";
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
  const delta = (a, b, name) => `${a > b ? "▲" : a < b ? "▼" : "="} ${signed((a - b) / b * 100)}% (${signed(a - b)}\u00a0kg) vs ${name}`;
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
    el("thead", {}, el("tr", {}, ...["Month", "Month mean adj.", "All weigh-ins mean", "Minimum", "Maximum", "Body fat %", "Muscle kg", "Weigh-ins"].map(t => el("th", { scope: "col" }, t)))),
    el("tbody", {}, ...data.series.month_mean.map(p => p[0]).filter(inside).reverse().map(row)));
}

const fitted = id => id === "model" ? data.model?.points || [] : data.series.smooth;

/* The measure buttons. The three basic ones share a box that switches them together. */
function measures() {
  const button = (id, name, color, help, dash) => toggle(name, shown.has(id),
    () => { shown.has(id) ? shown.delete(id) : shown.add(id); drawPeriod(); }, { title: help, "data-id": id }, el("span", { class: "key" + (dash ? " dash" : ""), style: `--c:${color}` }));
  const make = m => button(m[0], m[1], `var(--s${m[2]})`, m[3]);
  const focus = document.activeElement?.closest?.("#measures [data-id]")?.dataset.id;
  const on = BASIC.filter(id => shown.has(id)).length;
  const all = el("input", { type: "checkbox", "data-id": "basic", "aria-label": "Show the three month measures", title: "Show or hide these three" });
  all.checked = on === 3; all.indeterminate = on > 0 && on < 3;
  all.onchange = () => { for (const id of BASIC) on === 3 ? shown.delete(id) : shown.add(id); drawPeriod(); };
  $("measures").replaceChildren(
    el("div", { class: "group" }, el("label", { class: "all" }, all), ...MEASURES.slice(0, 3).map(make)), ...MEASURES.slice(3).map(make),
    ...FITS.filter(f => fitted(f[0]).length).map(([id, name, color, dash]) => button(id, name, color, id === "model" ? "Straight trend plus one yearly wave, with 95% error bars." : "Smoothing spline through the weekly minimums.", dash)));
  if (focus) $("measures").querySelector(`[data-id=${focus}]`)?.focus({ focusVisible: false });
}

/* Everything that follows the period slider. */
function drawPeriod() {
  hideTip();
  const [from, to] = slider.get(), start = monthStart(from), stop = monthStart(to + 1);
  const inside = d => ms(d) >= start && ms(d) < stop;
  const cut = points => points.filter(p => inside(p[0])).map(p => [ms(p[0]), ...p.slice(1)]);
  const picked = MEASURES.filter(m => shown.has(m[0]));
  measures();
  const fits = FITS.filter(f => shown.has(f[0]) && fitted(f[0]).length);
  const some = MEASURES.slice(0, 3).flatMap(m => cut(data.series[m[0]]).map(p => p[1]));
  lineChart($("weight"), [...picked.map(([id, name, slot]) => ({ name, color: `var(--s${slot})`, points: cut(data.series[id]) })),
    ...fits.map(([id, name, color, dash]) => ({ name, color, dash, quiet: picked.length > 0, points: cut(fitted(id)) }))],
    { height: 340, value: kg, when: picked.some(m => ["week_min", "day_min", "eight_weeks"].includes(m[0])) || shown.has("smooth") ? day : month, label: "Weight over time in kg",
      blank: { lo: some.length ? Math.min(...some) - .3 : 60, hi: some.length ? Math.max(...some) + .3 : 90, from: start, to: stop },
      empty: picked.length + fits.length ? "No values in this period" : "No measure selected" });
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
  $("help").replaceChildren(...MEASURES.flatMap(([id, name, , help]) => [el("dt", { id: `m-${id}` }, name), el("dd", {}, help)]));
  const c = data.scale_check;
  $("scalenote").textContent = `Read these charts with care. In ${c.n.toLocaleString("en-GB")} weigh-ins since March 2021, body fat and muscle follow weight almost exactly (correlation ${Math.min(c.fat_corr, c.muscle_corr).toFixed(3)} or higher). `
    + `${c.repeated_weights} weights were recorded more than once, and body fat never differed by more than ${c.fat_spread} points at the same weight. The charts therefore repeat the weight chart and cannot show whether a change was fat or muscle.`;
  const m = data.model;
  if (m?.points) $("modeltext").textContent = `The trend is ${signed(m.per_year)} kg a year (95% interval ${(m.per_year - m.per_year_ci).toFixed(1)} to ${(m.per_year + m.per_year_ci).toFixed(1)}), and the yearly wave moves weight by ${m.swing} kg from its lowest to its highest month. The model explains ${Math.round(m.r2 * 100)}% of the variation, and a single month typically lies about ${m.typical_error} kg from it.`;
  for (const a of document.querySelectorAll("[data-open]")) a.addEventListener("click", () => { $(a.dataset.open).open = true; });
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
