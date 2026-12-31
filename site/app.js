import { $, el, ms, kg, kg1, signed, day, month, hideTip, monthIndex, monthStart, lineChart, spanAxis, siteName, toggle } from "./lib.js";
import { makeSlider } from "./slider.js";
import { drawPeriods } from "./periods.js";
import { makeCompare } from "./compare.js";
import { makeBody } from "./body.js";
import { makeFull, room } from "./full.js";

const MEASURES = [
  ["month_max", "Month maximum", 1, "Highest of all weights recorded in the month. Before 17 March 2021 only the lowest weight of each day is known, so earlier values are a little lower than they would be today."],
  ["month_mean", "Month mean (adj.)", 3, "Average of the weekly minimums of the month. Each week counts once, with its lowest morning weight, so extra or evening weigh-ins do not raise it. The adjustment (adj.) is not complete: a week with many weigh-ins comes out lower, by about 0.3 kg with two mornings and 0.5 kg with five. Derivative periods and yearly averages use this measure."],
  ["month_min", "Month minimum", 2, "Lowest of all weights recorded in the month, at any hour, so it can be low because of water lost in sport."],
  ["day_min", "Day minimum", 6, "Lowest morning weight of the day, or of any hour if there is no morning weight."],
  ["week_min", "Week minimum", 5, "Lowest morning weight of the week, from Monday to Sunday, or of any hour if there is no morning weight."],
  ["eight_weeks", "8-week mean", 9, "Average of the weekly minimums in consecutive blocks of eight weeks, drawn in the middle of the block."],
  ["season_mean", "Season mean", 8, "Average of the adjusted month means in each calendar quarter, drawn in the middle of the quarter."],
  ["month_plain", "Month mean (all)", 4, "Average of all weights recorded in the month, also the extra and evening ones. Unlike the measures based on minimums, it does not fall when weigh-ins become more frequent. Before 17 March 2021 only the lowest weight of each day is known, so it averages those."],
];
const PARTS = [
  ["Neck", ["neck"]], ["Shoulders", ["shoulders"]], ["Chest", ["chest"]], ["Waist", ["waist"]],
  ["Abdomen", ["abdomen"]], ["Hips", ["hips"]], ["Arms", ["arm", "arm_left", "arm_right"]],
  ["Thighs", ["thigh", "thigh_left", "thigh_right"]], ["Calves", ["calf", "calf_left", "calf_right"]],
  ["High hip", ["high_hip"]], [siteName("custom_5"), ["custom_5"]],
];
const BASIC = ["month_max", "month_mean", "month_min"];
const FITS = [
  ["smooth", "Smooth line", "var(--ink)", false, "A curve through the weekly minimums that follows bulks and cuts but not the noise of single weeks. It has no band, because it is only a clearer view of the data."],
  ["model", "Seasonal model", "var(--ink2)", true, "A straight trend plus the same yearly wave every year. It shows the long run and ignores single bulks and cuts. The band is the 95% interval of the line, not of single months, and is probably too narrow. The dotted part forecasts the mean of a month, with bands of 50%, 80% and 95%."],
  ["adaptive", "Adaptive model", "var(--s7)", false, "A flexible line for the underlying weight. It follows changes that last for months and leaves out those of a few weeks. The band is the 95% interval of the line, wider where weigh-ins are few. The dotted part continues the line, so your latest weight can be above or below its start. Its bands show where the model expects the line with a probability of 50%, 80% and 95%."],
];
const TERMS = [
  ["top", "Figures at the top", "The last 12 calendar months, with the running one, against the 12 before them. The averages use the adjusted month mean. The last measurement, the highest and the lowest are single weigh-ins, at any hour."],
  ["bulk", "Bulk and cut", "A period in which weight rises (bulk) or falls (cut), planned or not. The words do not say whether fat or muscle changed. Derivative: the months between a low and the next high, or a high and the next low, of the adjusted month mean. Single months can go the other way, and there is no minimum size, so a small period may be noise. AI reading: periods read by Claude from the weekly minimums, of at least 2 kg. The two can give different dates."],
  ["stable", "Stable", "Only in the AI reading: at least two months in which weight may swing but keeps no lasting direction."],
  ["points", "Values on the chart", "Only some points have a value: the main highs and lows, and others where the chart would be empty. They are always real points of a line."],
  ["fat", "Body fat", "Share of weight that is fat, as estimated by the scale."],
  ["muscle", "Muscle mass", "Weight without fat and bone, as estimated by the scale. It includes water and organs, so it is much more than skeletal muscle."],
  ["sites", "Tape sites", "The lines in \"Whole body\" show where the tape goes. Shoulders: all around, over the upper arms. Chest: at the nipples. Waist: about two centimetres above the navel, under the ribs. Abdomen: at the largest point of the belly below the navel. High hip: see below. Hips: at the widest part of the buttocks. Arm: halfway down the upper arm, neither fully relaxed nor flexed. Thigh: high on the thigh. Calf: at its widest. The places are approximate, and other guides may put the waist elsewhere."],
  ["high_hip", "High hip", "Tape line just under the abdomen and above the widest part of the buttocks, about where the waistband of the shorts is. The Renpho app calls it \"Custom 1\"."],
  ["fold", "Skinfold", "Fold of skin and fat pinched with a caliper, in cm. It is shown only in \"Whole body\"."],
  ["approx", "≈", "Estimated or imputed value, not measured in this way on that date."],
];
const shown = new Set(["month_mean"]);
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
    el("tbody", {}, ...[...days].reverse().map(d => el("tr", {}, ...[day(ms(d)), ...maps.map((m, i) => !m.has(d) ? "–" : sites[i] === "shoulders" && data.girths.shoulders_old?.some(p => p[0] === d) ? `≈${m.get(d).toFixed(0)}` : m.get(d).toFixed(1))].map(t => el("td", {}, t))))));
}

function tapeDraw() {
  if ($("tape").hidden) return;
  if (body) $("view").replaceChildren(...[["part", "One body part"], ["body", "Whole body"]].map(([id, name]) => {
    const b = toggle(name, view === id, () => { view = id; tapeDraw(); });
    if (id === "part") b.replaceChildren("One ", el("span", { class: "more" }, "body "), "part");   // shorter on a phone
    return b;
  }));
  const whole = view === "body";
  $("partview").hidden = whole; $("bodyview").hidden = $("bodytools").hidden = !whole;
  for (const node of document.querySelectorAll(".bodypick")) node.hidden = !whole;
  $("parttitle").replaceChildren(...(whole ? ["Whole body"] : ["One body part", el("span", { class: "more" }, " over time")]));
  $("partsub").textContent = whole ? "Values in cm." : "All tape sessions. Values in cm.";
  $("partnote").textContent = part === "Shoulders" && data.girths.shoulders_old ? "Values before December 2026 are estimates, converted from the old way of measuring." : "";
  if (whole) { body.draw(); return; }
  const parts = PARTS.filter(p => p[1].some(k => data.girths[k]));
  if (!parts.some(p => p[0] === part)) part = parts[0][0];
  $("parts").replaceChildren(...parts.map(([name]) => toggle(name, name === part, () => { part = name; tapeDraw(); })));
  const lines = parts.find(p => p[0] === part)[1].filter(k => data.girths[k])
    .map((k, i) => ({ name: siteName(k), color: `var(--s${i + 1})`, points: data.girths[k].map(p => [ms(p[0]), p[1]]) }));
  $("partkey").replaceChildren(...(lines.length > 1 ? lines.map(l => el("span", { class: "item" }, el("span", { class: "key", style: `--c:${l.color}` }), l.name)) : []));
  lineChart($("part"), lines, { height: room($("part"), 260), value: v => v.toFixed(1), when: day, dots: true, main: true, every: true, label: `${part} in cm` });
}

function tiles() {
  const now = data.this_year, old = data.past_year;
  const delta = (a, b, name) => `${a > b ? "▲" : a < b ? "▼" : "="} ${signed((a - b) / b * 100)}% (${signed(a - b)}\u00a0kg) vs ${name}`;
  const tile = (label, value, text, hero) => el("div", { class: "tile" + (hero ? " hero" : "") },
    el("div", { class: "label" }, label), el("div", { class: "value" }, kg1(value), el("small", {}, " kg")), el("div", { class: "delta" }, text));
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
    el("thead", {}, el("tr", {}, ...["Month", "Month mean (adj.)", "Month mean (all)", "Minimum", "Maximum", "Body fat %", "Muscle kg", "Weigh-ins"].map(t => el("th", { scope: "col" }, t)))),
    el("tbody", {}, ...data.series.month_mean.map(p => p[0]).filter(inside).reverse().map(row)));
}

const DAY = 864e5;
let months = 12;                                    // length of the forecast
let past = null, origin = null;                    // earlier forecasts, and the one shown (null: from today)
/* The forecasts of past dates are loaded soon after the page. Without them the line cannot be dragged, so a failed
   download is tried again: after a moment, when the connection or the app comes back, and with a button. */
let fetching = false, failed = 0;
const forecasts = () => shown.has("model") || shown.has("adaptive");
function loadPast() {
  if (past || fetching) return;
  fetching = true;
  fetch("past.json").then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(json => { past = json.dates; }, error => { console.error(error); if (++failed < 4) setTimeout(loadPast, 1500 * failed); })
    .then(() => { fetching = false; if (forecasts() && (past || failed > 3)) drawPeriod(); });
}
addEventListener("online", () => { if (data) loadPast(); });
document.addEventListener("visibilitychange", () => { if (data && !document.hidden) loadPast(); });
/* A date can be chosen when it is in the period shown. The first day after the period counts: that forecast knows the whole period. */
const within = i => { const [from, to] = slider.get(), t = dateOf(i); return i == null ? monthStart(to + 1) > t : t > monthStart(from) && t <= monthStart(to + 1); };
/* A date outside the period makes the period longer: asking for today must always give the forecast from today. */
function moveOrigin(i) {
  glide = null; easing++;
  origin = !past || i >= past.length ? null : Math.max(0, i);
  show();
  drawPeriod();
}
function show() {
  if (!within(origin)) slider.include(monthIndex(origin == null ? data.last.date : past[origin].date) - (origin == null ? 0 : 1));
}
/* One month back or forward. From a date after the period, back leads to the latest one inside it. */
function stepOrigin(by) {
  if (!past) return moveOrigin(Infinity);
  let i = origin ?? past.length;
  if (by < 0 && !within(origin) && dateOf(origin) >= monthStart(slider.get()[1] + 1)) { const k = past.findLastIndex((p, j) => within(j)); if (k >= 0) return moveOrigin(k); }
  moveOrigin(i + by);
}
/* While the line is dragged, the chart moves between the forecasts of two months without steps. Released, it goes to the nearest month. */
let glide = null, easing = 0, hold = null, held = "";
const today = () => ({ date: data.last.date, later: 1, simple: { rows: data.model.forecast.map(p => p.slice(1)), line: data.model.points }, adaptive: { start: data.adaptive.forecast[0][0], rows: data.adaptive.forecast.map(p => p.slice(1)), line: data.adaptive.points } });
const timed = (r, id) => r.timed?.[id] || r[id].rows.map((row, i) => [id === "simple" ? monthStart(monthIndex(r.date) + i + (r.later || 0)) + 14 * DAY : ms(r[id].start) + i * 365.25 / 24 * DAY, ...row]);
function between(t) {
  const all = [...past, today()], i = Math.max(0, Math.min(all.length - 2, all.findLastIndex(r => ms(r.date) <= t))), [a, b] = [all[i], all[i + 1]];
  const u = Math.max(0, Math.min(1, (t - ms(a.date)) / (ms(b.date) - ms(a.date)))), mix = (p, q) => p.map((v, k) => v + (q[k] - v) * u);
  const out = { date: new Date(t).toISOString(), timed: {} };
  for (const id of ["simple", "adaptive"]) {
    const [p, q] = [timed(a, id), timed(b, id)], A = a[id].line, B = b[id].line, end = ms(A.at(-1)[0]);
    out.timed[id] = p.slice(0, q.length).map((row, k) => mix(row, q[k]));
    let k = 0;
    const line = B.filter(x => ms(x[0]) < end).map(x => {
      const at = ms(x[0]);
      while (k < A.length - 2 && ms(A[k + 1][0]) < at) k++;
      const w = Math.max(0, Math.min(1, (at - ms(A[k][0])) / (ms(A[k + 1][0]) - ms(A[k][0]))));
      return [x[0], ...[1, 2].map(c => { const v = A[k][c] + (A[k + 1][c] - A[k][c]) * w; return v + (x[c] - v) * u; })];
    });
    line.push([new Date(end + (ms(B.at(-1)[0]) - end) * u).toISOString(), ...mix(A.at(-1).slice(1), B.at(-1).slice(1))]);
    out[id] = { line };
  }
  return out;
}
const dateOf = i => ms(i == null ? data.last.date : past[i].date);
function slide(t) {
  easing++;
  const [from, to] = slider.get();
  glide = Math.max(dateOf(0), monthStart(from) + 2 * DAY, Math.min(t, dateOf(null), monthStart(to + 1)));
  let best = within(null) ? null : past.findLastIndex((p, i) => within(i));
  if (best === -1) return;
  past.forEach((p, i) => { if (within(i) && Math.abs(ms(p.date) - glide) < Math.abs(dateOf(best) - glide)) best = i; });
  origin = best;
  drawPeriod();
}
function settle() {
  if (glide == null) return;
  const id = ++easing, from = glide, to = dateOf(origin), t0 = performance.now(), quick = matchMedia("(prefers-reduced-motion: reduce)").matches;
  (function step(now) {
    if (id !== easing) return;
    const k = quick ? 1 : Math.min(1, Math.max(0, (now - t0) / 180));
    glide = k < 1 ? from + (to - from) * (1 - (1 - k) ** 2) : null;
    drawPeriod();
    if (k < 1) requestAnimationFrame(step);
  })(t0);
}
const fitted = id => id === "smooth" ? data.series.smooth : data[id]?.points || [];

/* Open the definitions and light up one of them. A button on the left leads back to the chart. */
function define(id) {
  $("method").open = true;
  for (const node of document.querySelectorAll(".lit")) node.classList.remove("lit");
  const node = $(`m-${id}`);
  if (id !== "all") node.classList.add("lit");
  const smooth = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  node.scrollIntoView({ block: id === "all" ? "start" : "center", behavior: smooth });
  node.focus({ preventScroll: true });
  $("back").hidden = false;
  $("back").onclick = () => {
    $("back").hidden = true;
    $("weightcard").scrollIntoView({ block: "start", behavior: smooth });
    $("measures").querySelector(`[data-define=${id}]`)?.focus({ preventScroll: true, focusVisible: false });
  };
}

/* The measure buttons, in three rows. The month measures share one frame, with a box that switches them together. */
function measures() {
  // On a phone the name stands on two lines, broken where the "|" is.
  const chip = (id, name, full, color, dash) => el("span", { class: "chip" + (shown.has(id) ? " on" : "") },
    toggle("", shown.has(id), () => { shown.has(id) ? shown.delete(id) : shown.add(id); drawPeriod(); }, { "data-id": id, "aria-label": full }, el("span", { class: "key" + (dash ? " dash" : ""), style: `--c:${color}` }), el("span", { class: "words" }, ...name.split("|").flatMap((w, i) => [i ? " " : "", el("span", {}, w)]))),
    info(id, full));
  const broken = name => name.replace(/ (?=\(adj)|(?<!^Month) (?!\()|(?<=^Month) (?=mean \(all)/, "|");
  const info = (id, full) => {
    const b = el("button", { type: "button", class: "info", "data-define": id, "aria-label": `Definition of ${full}`, title: "Definition" }, "i");
    b.onclick = () => define(id);
    return b;
  };
  const slid = $("measures").querySelector(".slide")?.scrollLeft || 0;
  const old = document.activeElement?.closest?.("#measures [data-id]")?.dataset.id;
  const on = BASIC.filter(id => shown.has(id)).length;
  const all = el("input", { type: "checkbox", "data-id": "basic" });
  all.checked = on === 3; all.indeterminate = on > 0 && on < 3;
  all.onchange = () => { for (const id of BASIC) on === 3 ? shown.delete(id) : shown.add(id); drawPeriod(); };
  const row = (label, ...kids) => [el("span", { class: "rowname" }, label), el("div", { class: "chips" }, ...kids)];
  $("measures").replaceChildren(
    ...row("Month", el("div", { class: "joined", role: "group", "aria-label": "Month measures" }, el("label", { class: "all" }, all, "All"),
      ...MEASURES.slice(0, 3).map(m => chip(m[0], m[0] === "month_mean" ? broken(m[1]) : m[1].replace(/^Month (.)/, (_, c) => c.toUpperCase()), m[1], `var(--s${m[2]})`)))),
    ...row("Other", ...MEASURES.slice(3).map(m => chip(m[0], broken(m[1]), m[1], `var(--s${m[2]})`))),
    ...row("Models", ...FITS.filter(f => fitted(f[0]).length).map(([id, name, color, dash]) => chip(id, broken(name), name, color, dash))));
  const [, others] = $("measures").querySelectorAll(".chips"); others.classList.add("slide"); others.scrollLeft = slid;
  if (old) $("measures").querySelector(`[data-id=${old}]`)?.focus({ preventScroll: true, focusVisible: false });
}

/* Everything that follows the period slider. */
function drawPeriod() {
  hideTip();
  const [from, to] = slider.get(), start = monthStart(from), stop = monthStart(to + 1);
  const inside = d => ms(d) >= start && ms(d) < stop;
  const cut = points => points.filter(p => inside(p[0])).map(p => [ms(p[0]), ...p.slice(1)]);
  const last = ms(data.last.date), later = forecasts();
  if (later && failed < 4) loadPast();
  const said = later && data.model?.forecast && data.adaptive?.forecast ? origin == null ? today() : past[origin] : null;   // the month chosen
  const then = glide != null || origin != null ? glide != null ? between(glide) : said : null;       // what is drawn: the same, or between two months
  const began = then ? ms(then.date) : last;
  const open = said && (then ? began <= stop && began > start : stop > last);
  $("ahead").hidden = !later;
  $("aheadrange").disabled = !said;
  const dated = past?.length && dateOf(0) < stop - 2 * DAY;       // some date with a forecast is in the period, or can be reached from it
  const until = new Date(ms(said?.date || data.last.date)); until.setUTCMonth(until.getUTCMonth() + months - (origin != null ? 1 : 0), 28);
  // The chart leaves room for the whole forecast, also after the period.
  const furthest = new Date(Math.min(last, stop)); furthest.setUTCMonth(furthest.getUTCMonth() + months, 28);
  const edge = +furthest;
  const known = id => then && id !== "smooth" ? then[id === "model" ? "simple" : id].line : fitted(id);   // the line as it was on that date
  // The dotted part starts where the line ends. The seasonal line ends in the middle of its last month, so its forecast is joined to it.
  const next = (id, r = then || said) => {
    if (!open || !months) return [];
    const kind = id === "model" ? "simple" : id, end = r[kind].line.at(-1), at = ms(end[0]) + (id === "model" ? 14 * DAY : 0);
    const rows = id !== "model" ? timed(r, kind).slice(0, months * 2 + 1) : [[at, end[1], end[2], end[2] * .654, end[2] * .344], ...timed(r, kind).slice(0, months).filter(p => p[0] > at)];
    const out = rows.findIndex(p => p[0] > edge);
    if (out < 1) return rows;
    const [p, q] = [rows[out - 1], rows[out]], w = (edge - p[0]) / (q[0] - p[0]);        // it stops at the edge of the chart
    return [...rows.slice(0, out), p.map((v, k) => v + (q[k] - v) * w)];
  };
  $("origintext").textContent = origin == null ? "today" : month(ms(said.date));
  $("earlier").disabled = !past?.length || origin === 0;
  $("later").disabled = $("today").disabled = origin == null && stop > last;
  const real = origin != null && data.series.week_min.map(p => [Math.abs(ms(p[0]) - until), p[1]]).sort((a, b) => a[0] - b[0])[0];
  // The adaptive forecast is for the trend, so it is compared with the trend as estimated today, and with the weight.
  const trend = real && shown.has("adaptive") && data.adaptive.points.map(p => [Math.abs(ms(p[0]) - until), p[1]]).sort((a, b) => a[0] - b[0])[0][1];
  $("aheadtext").textContent = !open ? (!past?.length ? "Choose a period that ends today to see it" : dated ? (origin == null ? `The period ends in ${month(monthStart(to))}. Press Today, or drag the line` : "This date is outside the period. Press Today, or drag the line") : `The first forecast is from ${month(dateOf(0))}: choose a later period`) : !months ? "Off" : `${months} month${months > 1 ? "s" : ""}, to ${month(+until)}: ` + FITS.filter(f => shown.has(f[0]) && f[0] !== "smooth")
    .map(([id, name]) => { const [, v, , wide, half] = next(id, said).at(-1), span = h => `${(v - h).toFixed(0)}–${(v + h).toFixed(0)}`; return `${name.split(" ")[0].toLowerCase()} ${v.toFixed(1)} kg (50%: ${span(half)}, 80%: ${span(wide)})`; }).join(", ") + (!real ? "" : real[0] < 21 * DAY ? `. ${trend ? `Later: trend ${trend.toFixed(1)}, measured` : "Measured:"} ${real[1].toFixed(1)} kg` : ". Not yet measured") + (then && open ? ". Faint line: as estimated today" : "");
  if (later && !past && failed > 3) {
    const again = el("button", { type: "button", class: "link" }, "Try again");
    again.onclick = () => { failed = 0; loadPast(); };
    $("aheadtext").append(". The earlier dates did not load. ", again);
  }
  // A month value stands in the middle of its month, so that it lines up with the weekly ones.
  const monthly = points => cut(points).map(([t, ...rest]) => [t + 14 * 864e5, ...rest]);
  const picked = MEASURES.filter(m => shown.has(m[0]));
  if (glide == null) measures();
  const fits = FITS.filter(f => shown.has(f[0]) && fitted(f[0]).length);
  const some = MEASURES.slice(0, 3).flatMap(m => cut(data.series[m[0]]).map(p => p[1]));
  // The scale stays still while the forecasts of past dates change.
  const key = [from, to, months, ...shown].join(); if (key !== held || !then) { hold = null; held = key; }
  hold = lineChart($("weight"), [...(then ? fits.filter(f => f[0] !== "smooth").map(([id, name, color, dash]) => ({ name, color, dash, faint: true, points: (id === "model" ? monthly : cut)(fitted(id)) })) : []),
    ...picked.map(([id, name, slot]) => ({ name, color: `var(--s${slot})`, points: (id.startsWith("month") ? monthly : cut)(data.series[id]) })),
    ...fits.map(([id, name, color, dash]) => ({ name, color, dash, quiet: picked.length > 0, next: id === "smooth" ? [] : next(id), begins: open && id !== "smooth",
      points: (id === "model" ? monthly : cut)(known(id)) }))],
    { height: room($("weight"), 340), until: open && months ? edge : 0, hold, main: true,
      mark: later && dated ? { at: began, now: origin ?? past.length, most: past.length, text: origin != null ? `Forecast from ${month(ms(said.date))}` : "Drag to an earlier date",
        step: by => { stepOrigin(by); $("weight").querySelector(".handle")?.focus({ preventScroll: true }); },
        move: slide, drop: settle } : null, value: kg1, when: picked.some(m => ["week_min", "day_min", "eight_weeks"].includes(m[0])) || shown.has("smooth") || shown.has("adaptive") ? day : month, label: "Weight over time in kg",
      blank: { lo: some.length ? Math.min(...some) - .3 : 60, hi: some.length ? Math.max(...some) + .3 : 90, from: start, to: stop },
      empty: picked.length + fits.length ? "No values in this period" : "No measure selected" });
  if (glide != null) return;                        // nothing else depends on the date being dragged
  drawPeriods(data, from, to);
  if ($("composition").open) {
    const fatNow = cut(data.body.body_fat_pct), span = fatNow.length ? `${month(fatNow[0][0])} – ${month(fatNow.at(-1)[0])}` : "";
    $("fatsub").textContent = [span, "monthly average, % of weight"].filter(Boolean).join(" · ");
    $("musclesub").textContent = [span, "monthly average, kg"].filter(Boolean).join(" · ");
    const one = v => v.toFixed(1), none = "The scale has no values in this period.";
    lineChart($("fat"), [{ name: "Body fat %", color: "var(--s1)", points: fatNow }], { axis: spanAxis, height: 200, value: one, when: month, label: "Body fat, percent of weight", empty: none });
    lineChart($("muscle"), [{ name: "Muscle kg", color: "var(--s1)", points: cut(data.body.muscle_kg) }], { axis: spanAxis, height: 200, value: one, when: month, label: "Muscle mass in kg", empty: none });
  }
  table(inside);
}

function drawAll() { slider.draw(); drawPeriod(); tapeDraw(); compare.draw(); }

// Around the framed phone view (view.js) this page only holds the frame.
(document.documentElement.classList.contains("shell") ? new Promise(() => {}) : fetch("data.json")).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(json => {
  data = json;
  $("updated").textContent = `Last weigh-in ${day(ms(data.last.date))} at ${data.last.date.slice(11)} · ${data.weighins.toLocaleString("en-GB")} weigh-ins since 2014`;
  $("help").replaceChildren(...[...MEASURES.map(m => [m[0], m[1], m[3]]), ...FITS.map(f => [f[0], f[1], f[4]]), ...TERMS]
    .map(([id, name, help]) => el("div", { id: `m-${id}`, tabindex: -1 }, el("dt", {}, name), el("dd", {}, help))));
  const c = data.scale_check;
  $("scalenote").textContent = "These are estimates by the scale, and they follow weight almost exactly. They repeat the weight chart and cannot show whether a change was fat or muscle.";
  $("scaletext").textContent = `In ${c.n.toLocaleString("en-GB")} weigh-ins since March 2021, the correlation of both with weight is ${Math.min(c.fat_corr, c.muscle_corr).toFixed(3)} or higher. ${c.repeated_weights} weights were recorded more than once, and body fat never differed by more than ${c.fat_spread} points at the same weight. `
    + `Two regressions on these weigh-ins are compared: one on weight and its square, and one that adds the date. With the date, the typical distance from the expected value falls from ${c.fat_error[0].toFixed(3)} to ${c.fat_error[1].toFixed(3)} points for body fat and from ${c.muscle_error[0].toFixed(3)} to ${c.muscle_error[1].toFixed(3)} kg for muscle, about what rounding to 0.1 leaves (0.029). Age is a possible reason, but anything else that changes slowly over the years would look the same.`;
  const m = data.model;
  if (m?.points) $("modeltext").textContent = `The trend is ${signed(m.per_year)} kg a year (95% interval ${(m.per_year - m.per_year_ci).toFixed(1)} to ${(m.per_year + m.per_year_ci).toFixed(1)}), and the yearly wave moves weight by ${m.swing} kg from its lowest to its highest month. The model explains ${Math.round(m.r2 * 100)}% of the variation, and the trend alone ${Math.round(m.r2_trend * 100)}%. A single month typically lies about ${m.typical_error} kg from the line.`;
  $("errors").tBodies[0].replaceChildren(...data.errors.map(e => el("tr", {}, ...[e.months, e.adaptive.toFixed(1), e.simple.toFixed(1), e.same.toFixed(1), ...[e.adaptive_held, e.simple_held].map(h => h.join(" · ") || "–")].map(t => el("td", {}, String(t))))));
  if (data.week_held?.length) $("weekheld").textContent = data.week_held.map(([a, b]) => `${a} to ${b}%`).join(", ").replace(/, ([^,]*)$/, " and $1");
  const last2 = data.errors.at(-1);
  if (last2?.simple_held.length) $("longheld").textContent = `At ${last2.months} months, the 95% band of the seasonal model held ${last2.simple_held[2]}% of the results. `;
  $("errordates").textContent = data.errors.length ? `${data.errors.at(-1).dates} to ${data.errors[0].dates}` : "";
  $("alldefs").onclick = () => define("all");
  new IntersectionObserver(seen => { if (seen.at(-1).isIntersecting) $("back").hidden = true; }).observe($("weight"));
  $("aheadrange").value = months;
  $("earlier").onclick = () => stepOrigin(-1);
  $("later").onclick = () => stepOrigin(1);
  $("today").onclick = () => moveOrigin(Infinity);
  $("aheadrange").oninput = () => { months = Number($("aheadrange").value); show(); drawPeriod(); };
  tiles();
  slider = makeSlider(data, drawPeriod);
  compare = makeCompare(data);
  tapeSetup();
  makeFull(drawAll);
  drawPeriod(); tapeDraw(); compare.draw();
  setTimeout(loadPast, 800);
  $("composition").addEventListener("toggle", drawPeriod);
  let width = innerWidth, height = innerHeight;     // the height counts in full screen only: phones change it while scrolling
  addEventListener("resize", () => { if (innerWidth !== width || document.body.classList.contains("isfull") && innerHeight !== height) { width = innerWidth; height = innerHeight; drawAll(); } });
  // The outline of the selected element helps with the keyboard only.
  addEventListener("keydown", e => { if (!e.ctrlKey && !e.metaKey && !e.altKey) document.documentElement.classList.add("keys"); }, true);
  addEventListener("pointerdown", () => document.documentElement.classList.remove("keys"), true);
}).catch(error => { console.error(error); $("updated").textContent = "The measurements could not be loaded. Reload the page to try again."; });
