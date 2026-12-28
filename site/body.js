/* The whole body view: dates, comparison, labels around the 3D body. */
import { $, el, s, ms, day, signed, siteName, toggle } from "./lib.js";
import { loadBody, makeRenderer, HEIGHT } from "./mesh.js";

// site: [label side, label height in cm from the top]
const SITES = {
  neck: [-1, 24], shoulders: [1, 30], chest: [1, 60], arm_right: [-1, 47], arm_left: [1, 45], waist: [-1, 68], abdomen: [1, 79],
  hips: [-1, 89], thigh_right: [-1, 108], thigh_left: [1, 108], calf_right: [-1, 140], calf_left: [1, 140],
};
const BEHIND = { arm_left: 47, arm_right: 45 };
const SHAPED = Object.keys(SITES).filter(k => k !== "shoulders");
const VIEWS = [["Front", 0], ["Side", -Math.PI / 2], ["Back", Math.PI]];

export function makeBody(data, openPart) {
  const days = [...new Set(Object.values(data.girths).flatMap(p => p.map(q => q[0])))].sort();
  const maps = Object.fromEntries(Object.entries(data.girths).map(([k, p]) => [k, new Map(p)]));
  if (SHAPED.some(k => !maps[k])) return null;
  const mean = k => data.girths[k].reduce((t, p) => t + p[1], 0) / data.girths[k].length;
  // A site not measured on a day takes its closest measurement for the drawing.
  const near = (k, d) => maps[k].get(d) ?? [...data.girths[k]].sort((a, b) => Math.abs(ms(a[0]) - ms(d)) - Math.abs(ms(b[0]) - ms(d)))[0][1];
  let date = days.at(-1), base = days.at(-2) || "", site = "waist", run = 0;
  let body = null, gpu = null, drawn = null, turn = 0, spin = 0, loading = false;

  const sizes = d => Object.fromEntries(SHAPED.map(k => {
    const m = mean(k), c = m + (near(k, d) - m) * Number($("bodyscale").value);
    return [k, c];
  }));

  $("bodybase").replaceChildren(el("option", { value: "" }, "Nothing"), ...[...days].reverse().map(d => el("option", { value: d }, day(ms(d)))));
  $("bodybase").value = base;
  $("bodybase").onchange = () => { base = $("bodybase").value; draw(); };
  $("bodyscale").onchange = () => draw();

  const canvas = el("canvas", { "aria-hidden": true }), labels = el("div", { class: "labels" });
  $("figure").replaceChildren(canvas, labels);

  function start() {                                // the model is loaded only when this view is opened
    if (loading) return;
    loading = true;
    loadBody().then(b => { gpu = makeRenderer(canvas, b); body = b; if (!gpu) throw new Error("no WebGL"); draw(); })
      .catch(error => { console.error(error); $("bodynote").textContent = "The body could not be drawn in this browser. The numbers are correct."; });
  }

  function draw() {
    controls();
    if (!gpu) { paint(); start(); return; }
    if (base && base !== date) gpu.other(body.fit(sizes(base)));
    const goal = body.fit(sizes(date)), from = drawn, id = ++run, t0 = performance.now();
    const put = p => { drawn = p; gpu.shape(p); paint(); };
    if (!from || matchMedia("(prefers-reduced-motion: reduce)").matches) { put(goal); return; }
    (function step(now) {                           // morph from the shape on screen
      if (id !== run) return;
      const t = Math.min(1, Math.max(0, (now - t0) / 500)), k = 1 - (1 - t) ** 3;
      put(t < 1 ? goal.map((v, i) => from[i] + (v - from[i]) * k) : goal);
      if (t < 1) requestAnimationFrame(step);
    })(t0);
  }

  function face(to) {                               // turn the body to one of the views
    const id = ++spin, from = turn, by = Math.atan2(Math.sin(to - from), Math.cos(to - from)), t0 = performance.now();
    const quick = matchMedia("(prefers-reduced-motion: reduce)").matches;
    (function step(now) {
      if (id !== spin) return;
      const t = quick ? 1 : Math.min(1, Math.max(0, (now - t0) / 500));
      turn = from + by * (1 - (1 - t) ** 3); paint();
      if (t < 1) requestAnimationFrame(step); else views();
    })(t0);
  }
  const at = to => Math.abs(Math.atan2(Math.sin(to - turn), Math.cos(to - turn))) < .02;
  const views = () => $("bodyturn").replaceChildren(...VIEWS.map(([name, to]) => toggle(name, at(to), () => { face(to); views(); })));

  function box() {
    const W = Math.min(660, Math.max(280, $("figure").clientWidth)), k = Math.min(3.4, (W - 150) / 82);
    return { W, k, H: Math.round(HEIGHT * k + 16) };
  }
  const project = ([x, y, z], { W, H, k }) => [W / 2 + (x * Math.cos(turn) + z * Math.sin(turn)) * k, H / 2 - (y - HEIGHT / 2) * k];

  function paint() {
    const size = box(), { W, H, k } = size, both = base && base !== date;
    const list = Object.keys(SITES).filter(n => n !== "shoulders" || maps.shoulders?.has(date) || maps.shoulder_width?.has(date));
    const loops = drawn ? Object.fromEntries(list.map(n => [n, body.ring(drawn, n)])) : {};
    $("figure").style.width = W + "px"; $("figure").style.height = H + "px";
    if (drawn) gpu.draw(W, H, k, turn, list.map(n => ({ loop: loops[n], on: n === site })), both);
    const focus = document.activeElement?.closest?.("#figure .site")?.dataset.site;
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "group", "aria-label": "Body figure with tape measurements" });
    for (const name of list) {
      // Seen from behind, the person's left is on the left.
      const side = SITES[name][0] * (/_/.test(name) && Math.cos(turn) < -.02 ? -1 : 1), ly = Math.cos(turn) < -.02 ? BEHIND[name] ?? SITES[name][1] : SITES[name][1], on = name === site, key = name === "shoulders" && !maps.shoulders?.has(date) ? "shoulder_width" : name;
      const v = maps[key]?.get(date), before = both ? maps[key]?.get(base) : null, y = 8 + ly * k, x = side < 0 ? 4 : W - 4, anchor = side < 0 ? "start" : "end";
      const delta = v != null && before != null ? ` ${signed(v - before, 1)}` : "";
      const g = s("g", { class: "site", tabindex: 0, role: "button", "aria-pressed": on, "data-site": name, "aria-label": `${title(name)} ${v == null ? "not measured" : v.toFixed(1) + " cm" + delta}` },
        s("rect", { x: side < 0 ? 0 : W - 80, y: y - 13, width: 80, height: 29, rx: 5, fill: on ? "var(--ink)" : "transparent", "fill-opacity": .08 }));
      if (loops[name]) {
        const seen = loops[name].map(q => project(q, size)), end = seen.reduce((a, b) => (b[0] - a[0]) * side > 0 ? b : a);
        g.append(s("path", { d: `M${side < 0 ? 78 : W - 78},${y}L${end[0] + side * 2},${end[1]}`, stroke: on ? "var(--s1)" : "var(--axis)", "stroke-width": on ? 1.5 : 1, fill: "none" }));
      }
      g.append(s("text", { x, y: y - 1, "text-anchor": anchor }, title(name)),
        s("text", { x, y: y + 12, "text-anchor": anchor, class: "strong" }, v == null ? "–" : v.toFixed(1), s("tspan", { class: "delta" }, delta)));
      g.addEventListener("click", () => pick(name));
      g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(name); } });
      svg.append(g);
    }
    labels.replaceChildren(svg);
    if (focus) svg.querySelector(`[data-site=${focus}]`)?.focus({ focusVisible: false });
  }
  function pick(name) { site = name; controls(); paint(); }

  // Drag to turn; a tap on a tape line selects it.
  $("figure").addEventListener("pointerdown", e => {
    if (e.button || !drawn || e.target.closest(".site")) return;
    const x0 = e.clientX, y0 = e.clientY, from = turn;
    let moved = false;
    spin++;
    const go = v => { if (Math.abs(v.clientX - x0) > 4) moved = true; if (moved) { turn = from + (v.clientX - x0) / 110; paint(); } };
    const end = v => {
      removeEventListener("pointermove", go); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
      views();
      if (moved || v.type !== "pointerup" || Math.abs(v.clientY - y0) > 6) return;
      const r = $("figure").getBoundingClientRect(), size = box(), hits = [...labels.querySelectorAll(".site")].map(g => g.dataset.site)
        .map(n => [n, Math.min(...body.ring(drawn, n).map(q => { const [x, y] = project(q, size); return Math.hypot(x - v.clientX + r.left, y - v.clientY + r.top); }))]).sort((a, b) => a[1] - b[1]);
      if (hits[0][1] < 24) pick(hits[0][0]);
    };
    addEventListener("pointermove", go); addEventListener("pointerup", end); addEventListener("pointercancel", end);
  });
  views();

  const title = name => name === "shoulders" && !maps.shoulders?.has(date) ? "Shoulder width" : siteName(name);

  function controls() {
    $("bodydates").replaceChildren(...days.map(d => toggle(day(ms(d)), d === date, () => { date = d; draw(); })));
    const both = base && base !== date;
    const key = (style, text) => el("span", { class: "item" }, el("span", { class: "key", style: "width:12px;height:12px;" + style }), text);
    $("bodykey").replaceChildren(...(both ? [key("background:var(--skin);border:1px solid var(--axis)", `Body: ${day(ms(date))}`), key("background:none;border:2px solid var(--s2)", `Outline: ${day(ms(base))}`)] : []));
    const name = site === "shoulders" && !maps.shoulders?.has(date) ? "shoulder_width" : site, v = maps[name]?.get(date), old = both ? maps[name]?.get(base) : null;
    const see = el("button", { type: "button" }, "See over time");
    see.onclick = () => openPart(name);
    $("bodydetail").replaceChildren(el("b", {}, `${siteName(name)}: `), v == null ? `not measured on ${day(ms(date))}. ` : `${v.toFixed(1)} cm on ${day(ms(date))}`,
      v != null && old != null ? `, ${signed(v - old, 1)} cm (${signed((v - old) / old * 100, 1)}%) compared with ${day(ms(base))}. ` : ". ", see);
    const extra = Object.keys(maps).filter(k => k.startsWith("custom") && maps[k].has(date)).map(k => `${siteName(k)}: ${maps[k].get(date).toFixed(1)} cm, not drawn because its place on the body is not recorded.`);
    $("bodynote").textContent = ["Drag the body to turn it.",
      $("bodyscale").value === "2" ? "Shape changes are doubled so you can see them; the numbers are real." : "", ...extra].filter(Boolean).join(" ");
  }
  return { draw };
}
