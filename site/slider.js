/* The period slider: weigh-ins per month, two handles and a movable selection. */
import { $, el, s, ms, month, monthIndex, monthStart, showTip, hideTip } from "./lib.js";

const LEAST = 3;                                   // shortest selection, in months

export function makeSlider(data, onChange) {
  const host = $("slider"), first = monthIndex(data.counts[0][0]), last = monthIndex(data.last.date);
  const counts = new Map(data.counts.map(([d, n]) => [monthIndex(d), n]));
  const scale = monthIndex(data.scale_start), most = Math.max(...counts.values());
  const PICKS = [["1 year", () => last - 11], ["2 years", () => last - 23], ["Since 2019", () => monthIndex("2019-01-01")], ["Since 2021", () => scale], ["All", () => first]];
  let from = monthIndex("2019-01-01"), to = last, parts, waiting = false;

  const H = 94, TOP = 18, BASE = 76, PAD = 12;
  const x = i => PAD + (i - first) / (last + 1 - first) * (parts.W - 2 * PAD);
  const at = e => { const b = parts.svg.getBoundingClientRect(); return first + (e.clientX - b.left - PAD) / (b.width - 2 * PAD) * (last + 1 - first); };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function set(a, b) {
    if (a === from && b === to) return;
    from = a; to = b;
    if (waiting) return;
    waiting = true;                                // one redraw for each frame
    requestAnimationFrame(() => { waiting = false; paint(); onChange(from, to); });
  }
  const setFrom = i => set(clamp(Math.round(i), first, to - LEAST + 1), to);
  const setTo = i => set(from, clamp(Math.round(i), from + LEAST - 1, last));
  const move = i => { const n = to - from, a = clamp(Math.round(i), first, last - n); set(a, a + n); };

  function drag(node, start, mouseOnly) {
    node.addEventListener("pointerdown", e => {
      if (e.button || (mouseOnly && e.pointerType === "touch")) return;   // a finger may be scrolling
      e.preventDefault(); e.stopPropagation(); hideTip();
      const step = start(at(e), e);
      if (node.focus) node.focus({ preventScroll: true, focusVisible: false });
      const go = v => step(at(v)), end = () => { removeEventListener("pointermove", go); removeEventListener("pointerup", end); removeEventListener("pointercancel", end); };
      addEventListener("pointermove", go); addEventListener("pointerup", end); addEventListener("pointercancel", end);
    });
  }

  function handle(name, get, put) {
    const g = s("g", { class: "handle", tabindex: 0, role: "slider", "aria-label": name, "aria-valuemin": first, "aria-valuemax": last },
      s("rect", { x: -20, y: TOP - 4, width: 40, height: BASE - TOP + 8, fill: "transparent" }),
      s("rect", { class: "grip", x: -6, y: TOP + 9, width: 12, height: BASE - TOP - 18, rx: 6, fill: "var(--surface)", stroke: "var(--s1)", "stroke-width": 2 }),
      s("path", { d: `M-1.5,${(TOP + BASE) / 2 - 6}v12M1.5,${(TOP + BASE) / 2 - 6}v12`, stroke: "var(--s1)" }));
    drag(g, p => { const gap = get() - p; return v => put(v + gap); });
    g.addEventListener("keydown", e => {
      const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -12, PageUp: 12, Home: -9999, End: 9999 }[e.key];
      if (by) { e.preventDefault(); put(get() + by); }
    });
    return g;
  }

  function draw() {
    const W = Math.max(280, host.clientWidth), svg = s("svg", { viewBox: `0 0 ${W} ${H}`, height: H });
    parts = { W, svg };
    const start = x(scale), end = x(last + 1);
    // Which device the weights come from.
    svg.append(s("line", { x1: PAD, x2: start - 3, y1: 14, y2: 14, stroke: "var(--axis)", "stroke-width": 3, "stroke-linecap": "round" }),
      s("line", { x1: start + 3, x2: end, y1: 14, y2: 14, stroke: "var(--s3)", "stroke-width": 3, "stroke-linecap": "round" }),
      s("text", { x: PAD, y: 10 }, "Google Fit"), s("text", { x: start + 2, y: 10, class: "strong" }, W < 480 ? "Renpho scale" : "Renpho scale, since March 2021"));
    svg.append(s("rect", { x: PAD, y: TOP, width: W - 2 * PAD, height: BASE - TOP, rx: 6, fill: "var(--page)" }));
    parts.window = s("rect", { y: TOP, height: BASE - TOP, rx: 6, fill: "var(--s1)", "fill-opacity": .13, stroke: "var(--s1)" });
    svg.append(parts.window);
    const w = Math.max(1, x(1) - x(0) - (W > 700 ? 2 : .6));
    parts.bars = [...counts].map(([i, n]) => {
      const h = Math.max(3, n / most * (BASE - TOP - 10));
      const bar = s("rect", { x: x(i) + (x(1) - x(0) - w) / 2, y: BASE - h, width: w, height: h, rx: Math.min(2, w / 2) });
      svg.append(bar);
      return [i, bar];
    });
    svg.append(s("line", { x1: PAD, x2: W - PAD, y1: BASE, y2: BASE, stroke: "var(--axis)" }));
    const every = W < 480 ? 3 : W < 760 ? 2 : 1;
    for (let y = Math.ceil(first / 12); y * 12 <= last; y++) {
      svg.append(s("line", { x1: x(y * 12), x2: x(y * 12), y1: BASE, y2: BASE + 4, stroke: "var(--axis)" }));
      if ((Math.floor(last / 12) - y) % every === 0) svg.append(s("text", { x: x(y * 12), y: BASE + 15, "text-anchor": "middle" }, String(y)));
    }
    // Outside the selection: the nearest handle jumps to the pointer.
    const track = s("rect", { x: 0, y: TOP, width: W, height: BASE - TOP, fill: "transparent" });
    const jump = p => { const put = Math.abs(p - from) < Math.abs(p - to - 1) ? setFrom : v => setTo(v - 1); put(p); return put; };
    drag(track, jump, true);
    track.addEventListener("click", e => { if (e.pointerType === "touch") jump(at(e)); });
    parts.grab = s("rect", { class: "grab", y: TOP, height: BASE - TOP, fill: "transparent" });
    drag(parts.grab, p => { const gap = from - p; return v => move(v + gap); });
    for (const node of [track, parts.grab]) {
      node.addEventListener("pointermove", e => {
        if (e.buttons || e.pointerType === "touch") return;
        const i = clamp(Math.floor(at(e)), first, last), n = counts.get(i) || 0;
        showTip(e.clientX, e.clientY, month(monthStart(i)), [["var(--s1)", String(n), n === 1 ? "weigh-in" : "weigh-ins"]]);
      });
      node.addEventListener("pointerleave", hideTip);
    }
    parts.a = handle("First month", () => from, setFrom);
    parts.b = handle("Last month", () => to, setTo);
    svg.append(track, parts.grab, parts.a, parts.b);
    host.replaceChildren(svg);
    paint();
  }

  function paint() {
    const a = x(from), b = x(to + 1);
    for (const r of [parts.window, parts.grab]) { r.setAttribute("x", a); r.setAttribute("width", b - a); }
    for (const [i, bar] of parts.bars) bar.setAttribute("fill", i >= from && i <= to ? "var(--s1)" : "var(--axis)");
    for (const [g, px, i] of [[parts.a, a, from], [parts.b, b, to]]) {
      g.setAttribute("transform", `translate(${px},0)`);
      g.setAttribute("aria-valuenow", i); g.setAttribute("aria-valuetext", month(monthStart(i)));
    }
    let total = 0;
    for (const [i, c] of counts) if (i >= from && i <= to) total += c;
    $("rangetext").textContent = `${month(monthStart(from))} – ${month(monthStart(to))}`;
    $("rangesub").textContent = `${total.toLocaleString("en-GB")} weigh-ins`;
    $("picks").replaceChildren(...PICKS.map(([name, start]) => {
      const b = el("button", { type: "button", "aria-pressed": to === last && from === start() }, name);
      b.onclick = () => { set(start(), last); requestAnimationFrame(() => [...$("picks").children].find(c => c.textContent === name).focus({ preventScroll: true, focusVisible: false })); };
      return b;
    }));
  }

  /* Make the period longer, when needed, so that it holds this month. */
  function include(i) {
    from = Math.min(from, clamp(i, first, last)); to = Math.max(to, clamp(i, first, last));
    paint();
  }

  draw();
  return { draw, include, get: () => [from, to] };
}
