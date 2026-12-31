/* Two periods of equal length, lined up on the same calendar months. */
import { $, el, ms, kg1, signed, month, fmt, monthIndex, monthStart, lineChart, toggle, facts } from "./lib.js";
import { room } from "./full.js";

const MONTHS = Array.from({ length: 12 }, (_, i) => fmt(Date.UTC(2020, i, 1), { month: "long" }));

export function makeCompare(data) {
  const means = new Map(data.series.month_mean.map(([d, v]) => [monthIndex(d), v]));
  const last = monthIndex(data.last.date), year = Math.floor(last / 12);
  const weeks = data.series.week_min.map(([d, v]) => [ms(d), v]);
  const run = last - 11;                                  // first of the last 12 months
  const PRESETS = [
    ["Last 12 months vs before", { a: Math.floor(run / 12), b: Math.floor(run / 12) - 1, start: run % 12, length: 12 }],
    ["This year vs last year", { a: year, b: year - 1, start: 0, length: 12 }],
    ["Latest summer vs the one before", { a: last >= year * 12 + 7 ? year : year - 1, b: last >= year * 12 + 7 ? year - 1 : year - 2, start: 5, length: 3 }],
  ];
  // In December the last 12 months are the calendar year: show one button only.
  if (run % 12 === 0) PRESETS.splice(0, 1);
  let now = { ...PRESETS[0][1] };
  const same = p => Object.keys(p).every(k => p[k] === now[k]);
  const list = (y) => Array.from({ length: now.length }, (_, i) => y * 12 + now.start + i);
  const covered = y => list(y).filter(i => means.has(i)).length;
  const name = y => { const i = list(y); return Math.floor(i[0] / 12) === Math.floor(i.at(-1) / 12) && now.length === 12 ? String(y) : `${month(monthStart(i[0]))} – ${month(monthStart(i.at(-1)))}`; };

  const fields = { cmpa: "a", cmpb: "b", cmpstart: "start", cmplength: "length" };
  for (const [id, key] of Object.entries(fields)) $(id).onchange = () => { now[key] = Number($(id).value); draw(); };
  $("cmpstart").replaceChildren(...MONTHS.map((m, i) => el("option", { value: i }, m)));

  function draw() {
    const years = [];
    for (let y = year; y >= Math.floor(Math.min(...means.keys()) / 12); y--) if (covered(y)) years.push(y);
    for (const key of ["a", "b"]) if (!years.includes(now[key])) now[key] = years[key === "a" ? 0 : Math.min(1, years.length - 1)];
    for (const id of ["cmpa", "cmpb"]) $(id).replaceChildren(...years.map(y => el("option", { value: y }, name(y))));
    for (const [id, key] of Object.entries(fields)) $(id).value = now[key];
    $("comparepicks").replaceChildren(...PRESETS.map(([label, p]) => toggle(label, same(p), () => { now = { ...p }; draw(); })));

    const lines = ["a", "b"].map((key, k) => ({ name: name(now[key]), color: `var(--s${k + 1})`,
      months: list(now[key]), start: monthStart(list(now[key])[0]) }));
    const both = lines[0].months.map((_, n) => n).filter(n => lines.every(l => means.has(l.months[n])));
    const weekly = now.length < 12, week = 7 * 864e5;
    for (const l of lines) {
      if (!weekly) { l.points = l.months.map((i, n) => [n, means.get(i)]).filter(p => p[1]); continue; }
      const low = new Map();                         // week of the period: lowest morning weight
      for (const [t, v] of weeks) {
        const n = Math.floor((t - l.start) / week);
        if (t >= l.start && t < monthStart(l.months.at(-1) + 1)) low.set(n, Math.min(v, low.get(n) ?? v));
      }
      l.points = [...low].sort((p, q) => p[0] - q[0]);
    }
    const month0 = (l, n) => monthIndex(new Date(l.start + n * week).toISOString()) - l.months[0];
    const avg = l => { const v = l.points.filter(p => both.includes(weekly ? month0(l, p[0]) : p[0])).map(p => p[1]); return v.reduce((t, x) => t + x, 0) / v.length; };
    const [a, b] = lines.map(avg);
    $("cmpmeasure").textContent = weekly ? "Weekly minimum" : "Month mean (adj.)";
    $("cmpfacts").replaceChildren(...(both.length ? facts([
      [`Average, ${lines[0].name}`, `${kg1(a)} kg`], [`Average, ${lines[1].name}`, `${kg1(b)} kg`],
      ["Difference", `${signed(a - b, 1)} kg (${signed((a - b) / b * 100, 1)}%)`], ["Months with data in both", `${both.length} of ${now.length}`]])
      : [el("p", { class: "sub" }, "These periods have no month with data in both.")]));
    $("cmpkey").replaceChildren(...lines.map(l => el("span", { class: "item" }, el("span", { class: "key", style: `--c:${l.color}` }), l.name)));
    const label = n => fmt(monthStart(now.start + n + 24000), { month: "short" });
    const unit = n => weekly ? (monthStart(now.start + n + 24000) - monthStart(now.start + 24000)) / week : n;   // where month n starts
    lineChart($("years"), lines, { height: room($("years"), 260), value: kg1, main: true, dots: weekly, exact: true, label: "Weight in two periods",
      when: n => weekly ? `Week from ${fmt(monthStart(now.start + 24000) + n * week, { day: "numeric", month: "short" })}` : label(n),
      domain: [0, weekly ? Math.floor(unit(now.length)) : now.length - 1],
      axis: f => { for (let n = 0; n < now.length; n += f.W < 520 && now.length > 6 ? 2 : 1) f.svg.append(f.tick(unit(n), label(n))); } });
  }
  return { draw };
}
