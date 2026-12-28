/* Two periods of equal length, lined up on the same calendar months. */
import { $, el, kg, signed, month, fmt, monthIndex, monthStart, lineChart, toggle, facts } from "./lib.js";

const MONTHS = Array.from({ length: 12 }, (_, i) => fmt(Date.UTC(2020, i, 1), { month: "long" }));

export function makeCompare(data) {
  const means = new Map(data.series.month_mean.map(([d, v]) => [monthIndex(d), v]));
  const last = monthIndex(data.last.date), year = Math.floor(last / 12);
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
      points: list(now[key]).map((i, n) => [n, means.get(i)]).filter(p => p[1]) }));
    const both = lines[0].points.filter(p => lines[1].points.some(q => q[0] === p[0])).map(p => p[0]);
    const avg = l => l.points.filter(p => both.includes(p[0])).reduce((t, p) => t + p[1], 0) / both.length;
    const [a, b] = lines.map(avg);
    $("cmpfacts").replaceChildren(...(both.length ? facts([
      [`Average, ${lines[0].name}`, `${kg(a)} kg`], [`Average, ${lines[1].name}`, `${kg(b)} kg`],
      ["Difference", `${signed(a - b)} kg (${signed((a - b) / b * 100, 1)}%)`], ["Months with data in both", `${both.length} of ${now.length}`]])
      : [el("p", { class: "sub" }, "These periods have no month with data in both.")]));
    $("cmpkey").replaceChildren(...lines.map(l => el("span", { class: "item" }, el("span", { class: "key", style: `--c:${l.color}` }), l.name)));
    const label = n => fmt(monthStart(now.start + n + 24000), { month: "short" });
    lineChart($("years"), lines, { height: 260, value: kg, when: label, dots: now.length < 12, exact: true, domain: [0, now.length - 1], label: "Month mean in two periods",
      axis: f => { for (let n = 0; n < now.length; n += f.W < 520 && now.length > 6 ? 2 : 1) f.svg.append(f.tick(n, label(n))); } });
  }
  return { draw };
}
