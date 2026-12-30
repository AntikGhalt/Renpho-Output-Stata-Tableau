/* Bulk and cut: selectable bars, with the details of the selected one below. */
import { $, el, s, ms, month, kg, signed, monthIndex, monthStart, frame, timeAxis, facts } from "./lib.js";
import { room } from "./full.js";

let selected = null;

export function drawPeriods(all, from, to) {
  const start = monthStart(from), stop = monthStart(to + 1), end = p => monthStart(monthIndex(p.end) + 1);
  const shown = all.filter(p => end(p) > start && ms(p.start) < stop);
  if (!shown.includes(selected)) selected = shown.at(-1);
  const again = () => drawPeriods(all, from, to);
  detail(selected, shown, all, again);
  const v = shown.map(p => p.per_month), x0 = Math.max(start, ms(shown[0].start)), x1 = Math.min(stop, end(shown.at(-1)));
  const f = frame($("periods"), room($("periods"), 250), Math.min(0, ...v) - 0.3, Math.max(0, ...v) + 0.3, x0, x1, "Bulk and cut periods");
  f.svg.setAttribute("role", "group"); f.svg.removeAttribute("tabindex");
  timeAxis(f, x0, x1 - 1);
  for (const p of shown) {
    const a = f.x(Math.max(x0, ms(p.start))) + 1, w = Math.max(2, f.x(Math.min(x1, end(p))) - 1 - a), up = p.per_month >= 0, on = p === selected;
    const top = f.y(p.per_month), zero = f.y(0), h = Math.abs(top - zero), r = Math.min(4, h, w / 2), dir = up ? 1 : -1;
    const g = s("g", { class: "bar", tabindex: 0, role: "button", "aria-pressed": on,
      "aria-label": `${up ? "Bulk" : "Cut"}, ${month(ms(p.start))} to ${month(ms(p.end))}, ${signed(p.change)} kg` },
      s("rect", { class: "frame", x: a - 1, y: f.T, width: w + 2, height: f.height - f.T - f.B, rx: 6, fill: on ? "var(--ink)" : "transparent", "fill-opacity": .07 }),
      s("path", { fill: up ? "var(--s1)" : "var(--s8)", opacity: on ? 1 : .5, d: `M${a},${zero}V${top + dir * r}Q${a},${top} ${a + r},${top}H${a + w - r}Q${a + w},${top} ${a + w},${top + dir * r}V${zero}Z` }));
    if (w > 38 || on) g.append(s("text", { x: Math.max(f.L + 18, Math.min(f.W - f.R - 4, a + w / 2)), y: up ? top - 5 : top + 14, "text-anchor": "middle", class: on ? "strong" : "" }, signed(p.change)));
    const pick = () => { selected = p; again(); $("periods").querySelector("[aria-pressed=true]").focus({ preventScroll: true, focusVisible: false }); };
    g.addEventListener("click", pick);
    g.addEventListener("keydown", e => {
      const next = shown[shown.indexOf(p) + ({ ArrowLeft: -1, ArrowRight: 1 }[e.key] || 0)];
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); }
      else if (next && next !== p) { e.preventDefault(); selected = next; again(); $("periods").querySelector("[aria-pressed=true]").focus(); }
    });
    f.svg.append(g);
  }
  // Keep the selected bar's number above its neighbours.
  f.svg.append(s("line", { x1: f.L, x2: f.W - f.R, y1: f.y(0), y2: f.y(0), stroke: "var(--axis)", "pointer-events": "none" }), f.svg.querySelector("[aria-pressed=true]"));
}

function detail(p, shown, all, again) {
  const at = shown.indexOf(p), up = p.change >= 0;
  const weekly = p.per_month / (365.25 / 12 / 7) / p.from_kg * 100;
  const step = (label, by) => {
    const b = el("button", { type: "button", "aria-label": by < 0 ? "Previous period" : "Next period" }, label);
    b.disabled = !shown[at + by];
    b.onclick = () => { selected = shown[at + by]; again(); const n = $("perioddetail").querySelectorAll("button")[by < 0 ? 0 : 1]; if (!n.disabled) n.focus({ preventScroll: true, focusVisible: false }); };
    return b;
  };
  $("perioddetail").replaceChildren(el("div", { class: "panel" },
    el("div", { class: "head" },
      el("div", {}, el("h3", {}, `${up ? "Bulk" : "Cut"}: ${month(ms(p.start))} – ${month(ms(p.end))}`),
        el("p", { class: "sub" }, `${p.months} month${p.months > 1 ? "s" : ""}, ${p.weighins} weigh-ins${p === all.at(-1) ? ". Still open, so it can change" : ""}`)),
      el("div", { class: "picks" }, step("‹ Previous", -1), step("Next ›", 1))),
    el("div", { class: "facts" }, ...facts([
      ["Total change", `${signed(p.change)} kg`], ["Month mean (adj.)", `${kg(p.from_kg)} → ${kg(p.to_kg)} kg`],
      ["Per month", `${signed(p.per_month)} kg`], ["Per week", `${signed(weekly)}% of weight`]]))));
}
