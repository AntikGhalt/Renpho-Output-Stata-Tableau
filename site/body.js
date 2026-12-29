/* The whole body view: dates, comparison, labels around the 3D body. */
import { $, el, s, ms, day, signed, siteName, toggle } from "./lib.js";
import { loadBody, makeRenderer, HEIGHT } from "./mesh.js";

// site: [label side, label height in cm from the top]
const SITES = {
  neck: [-1, 24], shoulders: [1, 30], chest: [1, 60], arm_right: [-1, 47], arm_left: [1, 45], waist: [-1, 68], abdomen: [1, 79],
  hips: [-1, 89], thigh_right: [-1, 108], thigh_left: [1, 108], calf_right: [-1, 140], calf_left: [1, 140],
};
const BEHIND = { arm_left: 47, arm_right: 45 };
const SHAPED = Object.keys(SITES);
const MODELS = [["Mannequin", 0], ["Realistic", 1], ["2D drawing", 2]];
const VIEWS = [["Front", 0], ["Side", -Math.PI / 2], ["Back", Math.PI]];

export function makeBody(data, openPart, weightNear) {
  const days = [...new Set(Object.values(data.girths).flatMap(p => p.map(q => q[0])))].sort();
  const maps = Object.fromEntries(Object.entries(data.girths).map(([k, p]) => [k, new Map(p)]));
  if (SHAPED.some(k => !maps[k])) return null;
  const mean = k => data.girths[k].reduce((t, p) => t + p[1], 0) / data.girths[k].length;
  // A site not measured on a day takes its closest measurement for the drawing.
  const near = (k, d) => maps[k].get(d) ?? [...data.girths[k]].sort((a, b) => Math.abs(ms(a[0]) - ms(d)) - Math.abs(ms(b[0]) - ms(d)))[0][1];
  let date = days.at(-1), base = "", site = "waist", run = 0;
  let body = null, gpu = null, drawn = null, turn = 0, spin = 0, loading = false, model = 0;
  let edits = null, before = base;                  // values being tried out, and the comparison to go back to

  const sizes = d => Object.fromEntries(SHAPED.map(k => {
    const m = mean(k), c = m + ((d === "now" ? edits?.[k] ?? near(k, date) : near(k, d)) - m) * Number($("bodyscale").value);
    return [k, c];
  }));

  $("bodybase").replaceChildren(el("option", { value: "" }, "Nothing"), ...[...days].reverse().map(d => el("option", { value: d }, day(ms(d)))));
  $("bodybase").value = base;
  $("bodybase").onchange = () => { base = $("bodybase").value; draw(); };
  $("bodyscale").onchange = () => draw();

  const compared = () => base && (base !== date || edits && Object.keys(edits).length);
  const guess = (name, d) => name === "shoulders" && maps.shoulders_old?.has(d);      // turned from the old method
  const value = name => edits?.[name] ?? maps[name].get(date);
  const cm = (name, v, sure) => `${!sure && guess(name, date) ? "≈" : ""}${v.toFixed(guess(name, date) && !sure ? 0 : 1)}`;

  $("bodyedit").onclick = () => {
    if (edits) { edits = null; base = before; } else { edits = {}; before = base; base = date; }
    $("bodybase").value = base;
    draw();
  };
  /* Try a value for one site; null puts the measured one back. */
  function change(name, v) {
    const first = near(name, date);
    if (v == null || Math.abs(v - first) < .05) delete edits[name];
    else edits[name] = Math.round(Math.max(first * .7, Math.min(first * 1.4, v)) * 10) / 10;
    draw(true);
  }
  $("editreset").onclick = () => { edits = {}; draw(); };

  const canvas = el("canvas", { "aria-hidden": true }), labels = el("div", { class: "labels" });
  $("figure").replaceChildren(canvas, labels);

  function start() {                                // the model is loaded only when this view is opened
    if (loading) return;
    loading = true;
    loadBody().then(b => { gpu = makeRenderer(canvas, b); body = b; if (!gpu) throw new Error("no WebGL"); draw(); })
      .catch(error => { console.error(error); $("bodynote").textContent = "The body could not be drawn in this browser. The numbers are correct."; });
  }

  function draw(quick) {
    controls();
    if (!gpu) { paint(); start(); return; }
    if (compared()) gpu.other(body.fit(sizes(base), model === 1));
    const goal = body.fit(sizes("now"), model === 1), from = drawn, id = ++run, t0 = performance.now();
    const put = p => { drawn = p; gpu.shape(p); paint(); };
    if (quick || !from || matchMedia("(prefers-reduced-motion: reduce)").matches) { put(goal); return; }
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
  const views = () => $("bodyturn").replaceChildren(...VIEWS.filter(([name]) => model !== 2 || name !== "Side").map(([name, to]) => toggle(name, at(to), () => { if (model === 2) { spin++; turn = to; paint(); } else face(to); views(); })));

  // The drawing shows the front or the back, and next to it the side that its right-hand labels belong to.
  const flat = (W, k) => {
    const back = Math.cos(turn) < -.02;
    return [{ turn: back ? Math.PI : 0, x: W / 2 - 18 * k }, { turn: back ? Math.PI / 2 : -Math.PI / 2, x: W / 2 + 42 * k, bare: true }];
  };
  function box() {
    const W = Math.min(660, Math.max(280, $("figure").parentElement.clientWidth)), two = model === 2, k = Math.min(3.4, (W - 150) / (two ? 118 : 82));
    return { W, k, H: Math.round(HEIGHT * k + 16), views: two ? flat(W, k) : [{ turn, x: W / 2 }] };
  }
  const project = ([x, y, z], { H, k }, view) => [view.x + (x * Math.cos(view.turn) + z * Math.sin(view.turn)) * k, H / 2 - (y - HEIGHT / 2) * k];

  /* Label heights in px: near their site, but never on top of each other. */
  function places(list, back, { H, k }) {
    const at = {};
    for (const side of [-1, 1]) {
      const mine = list.filter(n => sideOf(n, back) === side).map(n => [n, 8 + (back ? BEHIND[n] ?? SITES[n][1] : SITES[n][1]) * k]).sort((a, b) => a[1] - b[1]);
      for (let i = 1; i < mine.length; i++) mine[i][1] = Math.max(mine[i][1], mine[i - 1][1] + 30);
      let low = H - 14;
      for (let i = mine.length - 1; i >= 0; i--) { mine[i][1] = Math.min(mine[i][1], low); low = mine[i][1] - 30; }
      for (const [n, y] of mine) at[n] = y;
    }
    return at;
  }
  // Seen from behind, the person's left is on the left.
  const sideOf = (n, back) => SITES[n][0] * (back && /_/.test(n) ? -1 : 1);

  function paint() {
    const size = box(), { W, H, views } = size, both = compared(), back = Math.cos(turn) < -.02;
    const list = SHAPED, place = places(list, back, size);
    const loops = drawn ? Object.fromEntries(list.map(n => [n, body.ring(drawn, n)])) : {};
    $("figure").style.width = W + "px"; $("figure").style.height = H + "px";
    if (drawn) gpu.draw(size, views, list.map(n => ({ loop: loops[n], on: n === site, site: n })), both, model);
    const focus = document.activeElement?.closest?.("#figure .site")?.dataset.site;
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "group", "aria-label": "Body figure with tape measurements" });
    const undos = [];
    for (const name of list) {
      const side = sideOf(name, back), on = name === site, v = value(name), old = both ? maps[name].get(base) : null;
      const y = place[name], x = side < 0 ? 4 : W - 4, anchor = side < 0 ? "start" : "end", text = v == null ? "–" : cm(name, v, edits?.[name]);
      const delta = v != null && old != null && !(edits && v === old) ? ` ${signed(v - old, 1)}` : "";
      const g = s("g", { class: "site", tabindex: 0, role: "button", "aria-pressed": on, "data-site": name, "aria-label": `${siteName(name)} ${v == null ? "not measured" : text + " cm" + delta}` },
        s("rect", { x: side < 0 ? 0 : W - 80, y: y - 13, width: 80, height: 29, rx: 5, fill: on ? "var(--ink)" : "transparent", "fill-opacity": .08 }));
      if (loops[name]) {
        const seen = loops[name].map(q => project(q, size, views[side > 0 && views[1] && !name.startsWith("arm") ? 1 : 0])), end = seen.reduce((a, b) => (b[0] - a[0]) * side > 0 ? b : a);
        g.append(s("path", { d: `M${side < 0 ? 78 : W - 78},${y}L${end[0] + side * 2},${end[1]}`, stroke: on ? "var(--s1)" : "var(--axis)", "stroke-width": on ? 1.5 : 1, fill: "none" }));
      }
      g.append(s("text", { x, y: y - 1, "text-anchor": anchor }, siteName(name)),
        s("text", { x, y: y + 12, "text-anchor": anchor, class: "strong" }, text, s("tspan", { class: "delta" }, delta)));
      g.addEventListener("click", () => pick(name));
      g.addEventListener("keydown", e => {
        const by = edits && { ArrowLeft: -.5, ArrowDown: -.5, ArrowRight: .5, ArrowUp: .5 }[e.key];
        if (by) { e.preventDefault(); site = name; change(name, (value(name) ?? near(name, date)) + by); }
        else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(name); }
      });
      if (edits && edits[name] == null) {             // arrows show that the number can be dragged
        const inner = side < 0 ? 78 : W - 78;
        g.append(s("path", { d: `M${inner - 7},${y - 9}l-4,4l4,4M${inner - 1},${y - 9}l4,4l-4,4`, fill: "none", stroke: "var(--ink2)", "stroke-width": 1.5, "stroke-linecap": "round" }));
      }
      svg.append(g);
      if (edits?.[name] != null) {
        const undo = s("g", { class: "undo", tabindex: 0, role: "button", "aria-label": `Reset ${siteName(name)}`, transform: `translate(${side < 0 ? 94 : W - 94},${y + 2})` },
          s("circle", { r: 14, fill: "transparent" }), s("circle", { r: 10, fill: "var(--surface)", stroke: "var(--axis)" }),
          s("path", { d: "M-4.2,-1.8A4.6,4.6 0 1 1 -4.4,1.6M-4.6,-5v3.4h3.4", fill: "none", stroke: "var(--ink)", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" }));
        const back = () => { site = name; change(name, null); labels.querySelector(`[data-site=${name}]`).focus({ focusVisible: false }); };
        undo.addEventListener("click", back);
        undo.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); back(); } });
        undos.push(undo);
      }
    }
    svg.append(...undos);
    labels.replaceChildren(svg);
    if (focus) svg.querySelector(`[data-site=${focus}]`)?.focus({ focusVisible: false });
  }
  function pick(name) { site = name; controls(); paint(); }

  /* The site whose tape line is closest to a point on the screen, and the side of it that was touched. */
  function tapeAt(e, reach) {
    const r = $("figure").getBoundingClientRect(), size = box(), px = e.clientX - r.left, py = e.clientY - r.top;
    let best = null;
    for (const w of size.views) for (const n of SHAPED) {
      if (w.bare && n.startsWith("arm")) continue;
      const seen = body.ring(drawn, n).map(q => project(q, size, w)), xs = seen.map(q => q[0]), far = Math.min(...seen.map(q => Math.hypot(q[0] - px, q[1] - py)));
      if (far < reach && (!best || far < best.far)) best = { name: n, far, out: px < (Math.min(...xs) + Math.max(...xs)) / 2 ? -1 : 1 };
    }
    return best;
  }

  // Drag the body to turn it, or tap a tape line to select it. While editing, drag a number or a tape line to change it.
  $("figure").addEventListener("pointerdown", e => {
    if (e.button || !drawn || e.target.closest(".undo")) return;
    const label = e.target.closest(".site")?.dataset.site, line = label ? null : tapeAt(e, edits ? 14 : 24), grab = edits && (label || line?.name);
    if (label && !grab) return;
    const x0 = e.clientX, y0 = e.clientY, from = turn, still = model === 2, first = grab && (value(grab) ?? near(grab, date)), out = label ? 1 : line?.out;
    let moved = false;
    $("figure").setPointerCapture(e.pointerId);       // the labels are redrawn during the drag
    spin++;
    const go = v => {
      const dx = v.clientX - x0;
      if (Math.abs(dx) > 4) moved = true;
      if (!moved) return;
      if (grab) { site = grab; change(grab, first + dx * out * .12); }
      else if (!still) { turn = from + dx / 110; paint(); }
    };
    const end = v => {
      removeEventListener("pointermove", go); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
      views();
      if (!moved && v.type === "pointerup" && Math.abs(v.clientY - y0) <= 6 && (label || line)) pick(label || line.name);
    };
    addEventListener("pointermove", go); addEventListener("pointerup", end); addEventListener("pointercancel", end);
  });
  views();

  function controls() {
    $("bodymodel").replaceChildren(...MODELS.map(([name, id]) => toggle(name, model === id, () => { model = id; if (id === 2) { spin++; turn = Math.cos(turn) < -.02 ? Math.PI : 0; } views(); draw(true); })));
    $("bodydates").replaceChildren(...days.map(d => toggle(day(ms(d)), d === date, () => { date = d; if (edits) { edits = {}; base = d; $("bodybase").value = d; } draw(); })));
    const dates = $("bodydates"), chosen = dates.querySelector("[aria-pressed=true]");
    dates.scrollLeft = chosen.offsetLeft - dates.offsetLeft - dates.clientWidth / 2 + chosen.offsetWidth / 2;
    $("bodyedit").textContent = edits ? "Stop editing" : "Edit measurements";
    $("bodyedit").setAttribute("aria-pressed", !!edits);
    $("figure").classList.toggle("editing", !!edits);
    $("editreset").disabled = !edits || !Object.keys(edits).length;
    $("editpanel").hidden = !edits; $("bodydetail").hidden = !!edits;
    const both = compared(), v = value(site), old = both ? maps[site].get(base) : null;
    const key = (style, text) => el("span", { class: "item" }, el("span", { class: "key", style: "width:12px;height:12px;" + style }), text);
    $("bodykey").replaceChildren(...(both ? [key(`background:var(${["--skin", "--tone", "--flat"][model]});border:1px solid var(--axis)`, edits ? "Body: your values" : `Body: ${day(ms(date))}`), key("background:none;border:2px solid var(--s2)", `Outline: ${day(ms(base))}`)] : []));
    const see = el("button", { type: "button" }, "See over time");
    see.onclick = () => openPart(site);
    $("bodydetail").replaceChildren(el("span", {}, el("b", {}, `${siteName(site)}: `), v == null ? `not measured on ${day(ms(date))}` : `${cm(site, v)} cm on ${day(ms(date))}`,
      v != null && old != null ? `, ${signed(v - old, 1)} cm (${signed((v - old) / old * 100, 1)}%) compared with ${day(ms(base))}.` : "."), see);
    const kg0 = both && weightNear(base), kg1 = both && weightNear(date);
    const extra = Object.keys(maps).filter(k => k.startsWith("custom") && maps[k].has(date)).map(k => `${siteName(k)}: ${maps[k].get(date).toFixed(1)} cm, not drawn because its place on the body is not recorded.`);
    $("bodynote").textContent = edits ? "" : [model === 2 ? "" : "Drag the body to turn it.",
      kg0 && kg1 ? `Weight changed by ${signed(kg1 - kg0)} kg between the two dates.` : "",
      $("bodyscale").value === "2" ? "Shape changes are doubled so you can see them; the numbers are real." : "",
      guess("shoulders", date) ? `Shoulders were ${maps.shoulders_old.get(date).toFixed(1)} cm with the old method; ≈ marks the estimate in the new one.` : "", ...extra].filter(Boolean).join(" ");
  }
  return { draw };
}
