/* A front view of the body. Widths come from the tape circumferences. */
import { $, el, s, ms, day, signed, siteName, toggle } from "./lib.js";

// site: [height from the top in cm, label side, label height, circumference / width]
// Trunk and thighs are ovals, the rest are circles.
const oval = depth => Math.PI * Math.sqrt((1 + depth * depth) / 2);
const SITES = {
  neck: [26, -1, 24, oval(1)], shoulders: [36, 1, 30, null], chest: [47, 1, 45, oval(.72)],
  arm_right: [53, -1, 47, oval(1)], arm_left: [53, 1, 60, oval(1)], waist: [68, -1, 68, oval(.78)],
  abdomen: [78, 1, 79, oval(.78)], hips: [90, -1, 89, oval(.74)],
  thigh_right: [103, -1, 108, oval(1.1)], thigh_left: [103, 1, 108, oval(1.1)],
  calf_right: [138, -1, 140, oval(1)], calf_left: [138, 1, 140, oval(1)],
};
const SHAPED = Object.keys(SITES).filter(k => SITES[k][3]);

/* Closed smooth curve through the points. */
function smooth(p) {
  const n = p.length, q = i => p[(i + n) % n], r = v => v.toFixed(2);
  let d = `M${r(p[0][0])},${r(p[0][1])}`;
  for (let i = 0; i < n; i++) {
    const [a, b, c, e] = [q(i - 1), q(i), q(i + 1), q(i + 2)], t = 1 / 6;
    d += `C${r(b[0] + (c[0] - a[0]) * t)},${r(b[1] + (c[1] - a[1]) * t)} ${r(c[0] - (e[0] - b[0]) * t)},${r(c[1] - (e[1] - b[1]) * t)} ${r(c[0])},${r(c[1])}`;
  }
  return d + "Z";
}

/* Half widths in cm to outlines. Also returns the centre of each site. */
function shape(h) {
  const { neck: n, chest: c, waist: w, abdomen: a, hips: p } = h, mirror = q => q.map(([x, y]) => [-x, y]);
  const right = [[n * .9, 17], [n * .97, 22], [n, 26], [n * 1.06, 29.5], [n + 5, 32.3], [17, 35], [19.5, 39], [Math.max(c, 17) * .99, 45], [c, 49], [c * .55 + w * .45, 59], [w, 68], [a, 78], [a * .4 + p * .6, 84], [p, 90], [p * .9, 95], [4, 98.5]];
  const paths = [smooth([...right, ...mirror(right).reverse()])], mid = { neck: 0, chest: 0, waist: 0, abdomen: 0, hips: 0 };
  paths.push(smooth([[0, .5], [5, 1.8], [7.6, 7.5], [7.4, 14], [5.2, 20.5], [2, 23.6], [-2, 23.6], [-5.2, 20.5], [-7.4, 14], [-7.6, 7.5], [-5, 1.8]]));
  for (const side of ["left", "right"]) {
    const k = side === "left" ? 1 : -1, put = q => paths.push(smooth(k > 0 ? q : mirror(q)));   // seen from the front
    const r = h[`arm_${side}`], t = h[`thigh_${side}`], v = h[`calf_${side}`];
    const m = Math.max(19 + r * .75, c + r * .9 + .6), e = m + 3.2, u = e + 4.6;                // biceps, elbow, wrist
    put([[15, 35], [19.5, 34], [m + r * .75, 38], [m + r, 46], [m + r, 53], [e + r * .3 + 2.4, 66], [e + r * .35 + 3.2, 73], [u + 2.8, 90], [u + 4.2, 96], [u + 3.2, 103], [u + .6, 106], [u - 2, 102], [u - 2.8, 95], [u - 2.4, 90], [e - r * .3 - 2, 75], [e - 3.6, 67], [m - r, 54], [m - r * .9, 46], [16, 42]]);
    const x = t + .5, kn = Math.max(8.6, x * .92), cx = kn + .2;
    put([[.5, 97], [p * .6, 85], [p * .92, 86.5], [p, 91], [(p + x + t) / 2, 97], [x + t, 104], [kn + 6.9, 121], [kn + 5.8, 128], [cx + v * 1.03, 137], [cx + v * .96, 144], [cx + 3.6, 163], [cx + 4, 169], [cx + 7.2, 175], [cx + 4, 177.6], [cx - 3, 177], [cx - 3.6, 169], [cx - 3.1, 163], [cx - v * .9, 144], [cx - v * .97, 137], [kn - 5.4, 128], [kn - 5.6, 121], [x - t, 105]]);
    Object.assign(mid, { [`arm_${side}`]: k * m, [`thigh_${side}`]: k * x, [`calf_${side}`]: k * cx });
  }
  return { paths, mid };
}

export function makeBody(data, openPart) {
  const days = [...new Set(Object.values(data.girths).flatMap(p => p.map(q => q[0])))].sort();
  const maps = Object.fromEntries(Object.entries(data.girths).map(([k, p]) => [k, new Map(p)]));
  if (SHAPED.some(k => !maps[k])) return null;
  const mean = k => data.girths[k].reduce((t, p) => t + p[1], 0) / data.girths[k].length;
  // A site not measured on a day takes its closest measurement for the drawing.
  const near = (k, d) => maps[k].get(d) ?? [...data.girths[k]].sort((a, b) => Math.abs(ms(a[0]) - ms(d)) - Math.abs(ms(b[0]) - ms(d)))[0][1];
  let date = days.at(-1), base = days.at(-2) || "", site = "waist", drawn = null, run = 0;

  const widths = d => Object.fromEntries(SHAPED.map(k => {
    const m = mean(k), c = m + (near(k, d) - m) * Number($("bodyscale").value);
    return [k, c / SITES[k][3] / 2];
  }));

  $("bodybase").replaceChildren(el("option", { value: "" }, "Nothing"), ...[...days].reverse().map(d => el("option", { value: d }, day(ms(d)))));
  $("bodybase").value = base;
  $("bodybase").onchange = () => { base = $("bodybase").value; draw(); };
  $("bodyscale").onchange = () => draw();

  function draw() {
    const goal = widths(date), start = drawn, id = ++run, t0 = performance.now();
    controls();
    if (!start || matchMedia("(prefers-reduced-motion: reduce)").matches) { paint(goal); return; }
    (function step(now) {                           // morph from the shape on screen
      if (id !== run) return;
      const t = Math.min(1, Math.max(0, (now - t0) / 450)), k = 1 - (1 - t) ** 3;
      paint(Object.fromEntries(SHAPED.map(q => [q, start[q] + (goal[q] - start[q]) * k])));
      if (t < 1) requestAnimationFrame(step);
    })(t0);
  }

  function paint(h) {
    drawn = h;
    const W = Math.min(620, Math.max(280, $("figure").clientWidth)), k = Math.min(3, (W - 164) / 80), top = 8, height = 180 * k + top + 4, cx = W / 2;
    const focus = document.activeElement?.closest?.("#figure .site")?.dataset.site;
    const svg = s("svg", { viewBox: `0 0 ${W} ${height}`, width: W, height, role: "group", "aria-label": "Body figure with tape measurements" });
    const { paths, mid } = shape(h), place = `translate(${cx},${top}) scale(${k})`;
    const outlines = (list, attrs) => s("g", { transform: place, ...attrs }, ...list.map(d => s("path", { d })));
    svg.append(outlines(paths, { fill: "var(--s1)" }));
    if (base && base !== date) {                    // the other date: only its outer contour
      const old = shape(widths(base)).paths;
      svg.append(s("mask", { id: "outside", maskUnits: "userSpaceOnUse", x: 0, y: 0, width: W, height }, s("rect", { width: W, height, fill: "#fff" }), outlines(old, { fill: "#000" })),
        s("g", { mask: "url(#outside)" }, outlines(old, { fill: "none", stroke: "var(--s2)", "stroke-width": 4 / k, "stroke-linejoin": "round" })));
    }
    for (const [name, [y, side, ly]] of Object.entries(SITES)) {
      const value = maps[name]?.get(date), old = base && base !== date ? maps[name]?.get(base) : null, on = name === site;
      if (value == null && name === "shoulders" && maps.shoulder_width?.get(date) == null) continue;
      const v = value ?? (name === "shoulders" ? maps.shoulder_width.get(date) : null), before = name === "shoulders" && value == null && old == null && base ? maps.shoulder_width?.get(base) : old;
      const r = (h[name] ?? 20.5) * k, x = cx + (mid[name] ?? 0) * k, py = top + y * k, tx = side < 0 ? 0 : W, py2 = top + ly * k;
      const anchor = side < 0 ? "start" : "end", inner = side < 0 ? 78 : W - 78;
      const delta = v != null && before != null && base !== date ? ` ${signed(v - before, 1)}` : "";
      const g = s("g", { class: "site", tabindex: 0, role: "button", "aria-pressed": on, "data-site": name, "aria-label": `${title(name)} ${v == null ? "not measured" : v.toFixed(1) + " cm" + delta}` },
        s("rect", { x: side < 0 ? 0 : W - 80, y: py2 - 13, width: 80, height: 29, rx: 5, fill: on ? "var(--ink)" : "transparent", "fill-opacity": .08 }),
        s("path", { d: `M${inner},${py2}L${x + side * r},${py}`, stroke: "var(--axis)", fill: "none" }),
        s("path", { d: `M${x - r},${py}Q${x},${py + r * .28} ${x + r},${py}`, stroke: "transparent", "stroke-width": 16, fill: "none" }),
        s("path", { d: `M${x - r},${py}Q${x},${py + r * .28} ${x + r},${py}`, stroke: on ? "var(--ink)" : "var(--surface)", "stroke-width": on ? 3 : 1.5, fill: "none", "stroke-linecap": "round" }),
        s("text", { x: tx + (side < 0 ? 4 : -4), y: py2 - 1, "text-anchor": anchor }, title(name)),
        s("text", { x: tx + (side < 0 ? 4 : -4), y: py2 + 12, "text-anchor": anchor, class: "strong" }, v == null ? "–" : v.toFixed(1), s("tspan", { class: "delta" }, delta)));
      const pick = () => { site = name; controls(); paint(drawn); };
      g.addEventListener("click", pick);
      g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
      svg.append(g);
    }
    $("figure").replaceChildren(svg);
    if (focus) svg.querySelector(`[data-site=${focus}]`)?.focus({ focusVisible: false });
  }

  const title = name => name === "shoulders" && !maps.shoulders?.has(date) ? "Shoulder width" : siteName(name);

  function controls() {
    $("bodydates").replaceChildren(...days.map(d => toggle(day(ms(d)), d === date, () => { date = d; draw(); })));
    const both = base && base !== date;
    $("bodykey").replaceChildren(...(both ? [["var(--s1)", date], ["var(--s2)", base]].map(([c, d]) => el("span", { class: "item" }, el("span", { class: "key", style: `--c:${c};height:12px;width:12px` }), day(ms(d)))) : []));
    const name = site === "shoulders" && !maps.shoulders?.has(date) ? "shoulder_width" : site, v = maps[name]?.get(date), old = both ? maps[name]?.get(base) : null;
    const see = el("button", { type: "button" }, "See over time");
    see.onclick = () => openPart(name);
    $("bodydetail").replaceChildren(el("b", {}, `${siteName(name)}: `), v == null ? `not measured on ${day(ms(date))}. ` : `${v.toFixed(1)} cm on ${day(ms(date))}`,
      v != null && old != null ? `, ${signed(v - old, 1)} cm (${signed((v - old) / old * 100, 1)}%) compared with ${day(ms(base))}. ` : ". ", see);
    const extra = Object.keys(maps).filter(k => k.startsWith("custom") && maps[k].has(date)).map(k => `${siteName(k)}: ${maps[k].get(date).toFixed(1)} cm, not drawn because its place on the body is not recorded.`);
    $("bodynote").textContent = ["Left and right are the person's own, seen from the front.",
      $("bodyscale").value === "2" ? "Shape changes are doubled so you can see them. The numbers are the real ones." : "", ...extra].filter(Boolean).join(" ");
  }
  return { draw };
}
