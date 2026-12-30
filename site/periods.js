/* Bulk and cut: selectable bars, with the details of the selected one below. Two versions: calculated, and read by Claude in chat. */
import { $, el, s, ms, day, month, kg, signed, monthIndex, monthStart, frame, timeAxis, facts, toggle } from "./lib.js";
import { room } from "./full.js";

const VIEWS = [["derivative", "Derivative"], ["ai", "AI reading"]];
const KINDS = { bulk: ["Bulk", "var(--s1)"], cut: ["Cut", "var(--s8)"], stable: ["Stable", "var(--ink2)"] };
const selected = {};                               // one for each view
let view = "derivative", cache = null;

/* Both versions in the same form: from and to are times, and to is where the next period starts. */
function periods(data) {
  if (cache?.data === data) return cache;
  const read = data.reading?.periods || [];
  return cache = { data,
    derivative: data.periods.map(p => ({ ...p, type: p.per_month >= 0 ? "bulk" : "cut", from: ms(p.start), to: monthStart(monthIndex(p.end) + 1), long: many(p.months, "month") })),
    ai: read.map((p, i) => ({ ...p, from: ms(p.start), to: ms(p.end) + (i === read.length - 1 ? 864e5 : 0), long: p.days < 90 ? many(Math.round(p.days / 7), "week") : many(Math.round(p.days / 30.44), "month") })) };
}
const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export function drawPeriods(data, from, to) {
  const again = () => drawPeriods(data, from, to);
  const lists = periods(data), all = lists[view], start = monthStart(from), stop = monthStart(to + 1);
  if (lists.ai.length) $("bulkview").replaceChildren(...VIEWS.map(([id, name]) => toggle(name, view === id, () => { view = id; again(); })));
  const shown = all.filter(p => p.to > start && p.from < stop);
  if (!shown.includes(selected[view])) selected[view] = shown.at(-1);
  // Both versions have the same time axis, so a period stays in place when the version changes.
  const x0 = Math.max(start, lists.derivative[0].from), x1 = Math.min(stop, lists.derivative.at(-1).to);
  const chosen = selected[view], v = shown.map(p => p.per_month);
  const open = view === "ai" ? unread(data.reading, all, x0, x1) : [];
  detail(chosen, shown, all, again);
  $("readnote").hidden = view !== "ai";
  if (view === "ai") $("readnote").textContent = `Read by Claude on ${day(ms(data.reading.read_on))}, up to the weigh-in of ${day(ms(data.reading.through))}. ` +
    (data.reading.waiting ? `${many(data.reading.waiting, "later weigh-in")} not read yet.` : "Later weigh-ins stay without a period until the next reading.");
  const f = frame($("periods"), room($("periods"), 250), Math.min(0, ...v) - 0.3, Math.max(0, ...v) + 0.3, x0, x1, "Bulk and cut periods");
  f.svg.setAttribute("role", "group"); f.svg.removeAttribute("tabindex");
  timeAxis(f, x0, x1 - 1);
  for (const [a, b, text] of open) {               // no period here, and no value
    const left = f.x(a) + 1, w = Math.max(2, f.x(b) - 1 - left);
    f.svg.append(s("rect", { class: "unread", x: left, y: f.T, width: w, height: f.height - f.T - f.B, rx: Math.min(6, w / 2) }));
    if (w > 6.4 * text.length) f.svg.append(s("text", { x: left + w / 2, y: f.T + 18, "text-anchor": "middle" }, text));
  }
  for (const p of shown) {
    const a = f.x(Math.max(x0, p.from)) + 1, w = Math.max(2, f.x(Math.min(x1, p.to)) - 1 - a), up = p.per_month >= 0, on = p === chosen, flat = p.type === "stable";
    const [name, color] = KINDS[p.type];
    const top = f.y(p.per_month), zero = f.y(0), h = Math.abs(top - zero), r = Math.min(4, h, w / 2), dir = up ? 1 : -1;
    const g = s("g", { class: "bar", tabindex: 0, role: "button", "aria-pressed": on,
      "aria-label": `${name}, ${month(p.from)} to ${month(ms(p.end))}, ${signed(p.change)} kg` },
      s("rect", { class: "frame", x: a - 1, y: f.T, width: w + 2, height: f.height - f.T - f.B, rx: 6, fill: on ? "var(--ink)" : "transparent", "fill-opacity": .07 }),
      flat ? s("rect", { fill: color, opacity: on ? 1 : .5, x: a, y: zero - 4, width: w, height: 8, rx: Math.min(4, w / 2) })
        : s("path", { fill: color, opacity: on ? 1 : .5, d: `M${a},${zero}V${top + dir * r}Q${a},${top} ${a + r},${top}H${a + w - r}Q${a + w},${top} ${a + w},${top + dir * r}V${zero}Z` }));
    if (w > (flat ? 44 : 38) || on) g.append(s("text", { x: Math.max(f.L + 18, Math.min(f.W - f.R - 4, a + w / 2)), y: flat ? zero - 9 : up ? top - 5 : top + 14, "text-anchor": "middle", class: on ? "strong" : "" }, flat ? name : signed(p.change)));
    const pick = () => { selected[view] = p; again(); $("periods").querySelector("[aria-pressed=true]").focus({ preventScroll: true, focusVisible: false }); };
    g.addEventListener("click", pick);
    g.addEventListener("keydown", e => {
      const next = shown[shown.indexOf(p) + ({ ArrowLeft: -1, ArrowRight: 1 }[e.key] || 0)];
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); }
      else if (next && next !== p) { e.preventDefault(); selected[view] = next; again(); $("periods").querySelector("[aria-pressed=true]").focus(); }
    });
    f.svg.append(g);
  }
  // Keep the selected bar's number above its neighbours.
  f.svg.append(s("line", { x1: f.L, x2: f.W - f.R, y1: f.y(0), y2: f.y(0), stroke: "var(--axis)", "pointer-events": "none" }));
  if (chosen) f.svg.append(f.svg.querySelector("[aria-pressed=true]"));
}

/* The parts of the time axis that no reading covers: too early, or after the last one. */
function unread(reading, all, x0, x1) {
  const out = [], first = all[0].from, last = all.at(-1).to;
  if (first > x0) out.push([x0, Math.min(first, x1), "Too few weigh-ins"]);
  if (reading.waiting && last < x1) out.push([Math.max(last, x0), x1, "Not read yet"]);
  return out;
}

function detail(p, shown, all, again) {
  if (!p) { $("perioddetail").replaceChildren(el("div", { class: "panel" }, el("p", { class: "sub" }, "No period has been read in these months."))); return; }
  const at = shown.indexOf(p), ai = view === "ai", weekly = p.per_month / (365.25 / 12 / 7) / p.from_kg * 100;
  const step = (label, by) => {
    const b = el("button", { type: "button", "aria-label": by < 0 ? "Previous period" : "Next period" }, label);
    b.disabled = !shown[at + by];
    b.onclick = () => { selected[view] = shown[at + by]; again(); const n = $("perioddetail").querySelectorAll("button")[by < 0 ? 0 : 1]; if (!n.disabled) n.focus({ preventScroll: true, focusVisible: false }); };
    return b;
  };
  const rows = p.type === "stable"
    ? [["Average weight", `${kg(p.mean)} kg`], ["Lowest and highest week", `${kg(p.low)} – ${kg(p.high)} kg`], ["Total change", `${signed(p.change)} kg`]]
    : [["Total change", `${signed(p.change)} kg`], [ai ? "Weekly minimums" : "Month mean (adj.)", `${kg(p.from_kg)} → ${kg(p.to_kg)} kg`],
      ["Per month", `${signed(p.per_month)} kg`], ["Per week", `${signed(weekly)}% of weight`]];
  if (ai) rows.push(["Certainty", p.certainty[0].toUpperCase() + p.certainty.slice(1)]);
  $("perioddetail").replaceChildren(el("div", { class: "panel" },
    el("div", { class: "head" },
      el("div", {}, el("h3", {}, `${KINDS[p.type][0]}: ${month(p.from)} – ${month(ms(p.end))}`),
        el("p", { class: "sub" }, `${ai ? "About " : ""}${p.long}, ${many(p.weighins, "weigh-in")}${p === all.at(-1) ? ". Still open, so it can change" : ""}`)),
      el("div", { class: "picks" }, step("‹ Previous", -1), step("Next ›", 1))),
    ...(ai ? [el("p", { class: "why" }, p.note)] : []),
    el("div", { class: "facts" }, ...facts(rows))));
}
