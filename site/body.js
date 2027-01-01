/* The whole body view: dates, comparison, labels around the 3D body. */
import { $, el, s, ms, day, signed, siteName, toggle } from "./lib.js";
import { loadBody, makeRenderer, HEIGHT } from "./mesh.js";
import { FOLDS, bodyForm } from "./form.js";
import { room, beside, icon, short } from "./full.js";

// site: label height in cm from the top, near its tape line.
const SITES = {
  neck: 24, shoulders: 30, chest: 54, arm_right: 46, arm_left: 46, waist: 66, abdomen: 77,
  high_hip: 83, hips: 90, thigh_right: 105, thigh_left: 105, calf_right: 140, calf_left: 140,
};
const SHAPED = Object.keys(SITES);
// The labels beside the body, from top to bottom, seen from the front. From behind, left and right change places.
const LABELS = {
  "-1": ["neck", "arm_right", "chest", "waist", "abdomen", "high_hip", "hips", "thigh_right", "calf_right"],
  1: ["shoulders", "arm_left", "arm_fold", "abdomen_fold", "thigh_fold", "thigh_left", "calf_left"],
};
const FOLDED = Object.keys(FOLDS);
const isFold = name => name in FOLDS;
// How each girth follows body weight: girth grows as weight to this power (Heymsfield 2008); 0.5 where not studied.
const POWER = { arm: .615, waist: .615, abdomen: .615, high: .535, hips: .455, thigh: .52, calf: .355 };
const power = name => POWER[name.split("_")[0]] ?? .5;
// The muscle slider: arms and thighs grow most, the belly almost not at all. These powers are a drawing choice.
const MUSCLE = { neck: .3, shoulders: .38, chest: .33, arm: .6, thigh: .42, calf: .33, hips: .18, high: .04, waist: .03, abdomen: .02 };
// The fat slider: the belly and the folds grow most, then the hips; neck, shoulders and calves little. Also a drawing choice.
const FAT = { neck: .25, shoulders: .16, chest: .36, arm: .5, thigh: .5, calf: .28, hips: .6, waist: .75, abdomen: .76, high: .71 };
const FATFOLD = { arm_fold: 2.1, abdomen_fold: 1.7, thigh_fold: 2.1 };
const reach = p => (p < 0 ? 9 : 7) ** (p / 100);    // the thickness slider goes from a ninth to seven times
/* Classical proportions as a share of the chest, from McCallum (1965). By choice waist, hips, thighs and calves are wider than his
   .70, .85, .53 and .34, and shoulders are 1.59 times the waist, not the golden 1.618. Abdomen and high hip are between waist and hips. */
const CLASSIC = { neck: .37, shoulders: 1.189, waist: .75, abdomen: .79, high_hip: .83, hips: .88, arm: .36, thigh: .5484, calf: .378 };
/* The shares are of a chest halfway between the person's own and the one that goes with the height, so a taller person with the
   same chest gets larger values. At these heights and chests both are the same: the bodies on which the shares were chosen. */
const FRAME = { male: { height: 178, chest: 108.5 }, female: { height: 172, chest: 107.2 } };
/* The classical rules have no skinfolds. Men: the means, in cm, of professional soccer players (Petri 2024, PMC10975034).
   Women: halfway between the players and the general population of that study, because the players' folds drew too much muscle. */
const LEAN = { male: { arm_fold: .65, abdomen_fold: .87, thigh_fold: .86 }, female: { arm_fold: 1.6, abdomen_fold: 1.7, thigh_fold: 2.3 } };
/* How much the volume of the drawn body follows each girth: +1% in the chest gives +.41%. Measured on the 3D body at the sizes of
   Dec 2026. The body keeps its height, head, hands and feet, so its volume grows less than weight does; `all` corrects that, so that
   the same change in weight at every site gives that weight back. */
const BULK = {
  male: { neck: .017, shoulders: .17, chest: .409, waist: .229, abdomen: .139, high: .024, hips: .161, arm: .052, thigh: .305, calf: .119, all: 1.18 },
  female: { neck: .021, shoulders: .163, chest: .338, waist: .212, abdomen: .207, high: .134, hips: .167, arm: .081, thigh: .367, calf: .124, all: 1.05 },
};
/* Body fat as a share of weight from the three folds in cm (Evans 2005, made on athletes). Above 35% it slows down, towards 60%:
   the study has no such bodies. */
function fatShare(folds, sex) {
  const f = .08997 + .024658 * folds - (sex === "female" ? 0 : .06343);
  return f < .35 ? f : .35 + .25 * (1 - Math.exp(-(f - .35) / .25));
}
const DENSITY = { muscle: 1.06, fat: .9 };           // kg per litre
/* Fat gained, in kg, when the folds change and the tape does not: litre for litre it takes the place of muscle, which is heavier. */
function swapped(kilos, before, after) {
  return kilos * (after - before) / (1 + after * (DENSITY.muscle / DENSITY.fat - 1));
}
const MODELS = [["Stylized", 2], ["Mannequin", 1], ["Realistic", 3]];   // 0 is an older mannequin without folds, not shown
const real = id => id === 1 || id === 3;             // shaped by tape and folds; Realistic also has skin and stands naturally
const POSE = [, "apart", , "upright"];               // how it stands, which sets where the thigh is measured
const STYLE = [0, 0, 2, 1];                          // how each model is drawn
const VIEWS = [["Front", 0], ["Side", -Math.PI / 2], ["Back", Math.PI]];

// The same for women, whose fat goes more to hips, thighs and arms. Also drawing choices.
const WOMAN = {
  MUSCLE: { ...MUSCLE, shoulders: .28, chest: .2, arm: .5, hips: .24 },
  FAT: { ...FAT, chest: .42, arm: .58, thigh: .6, hips: .64, waist: .68, abdomen: .72 },
  // Waist .72 of hips (about .70 is the ratio most studied, Singh 1993), hips as wide as the chest, shoulders, arms and thighs chosen by eye.
  CLASSIC: { neck: .345, shoulders: 1.073, waist: .72, abdomen: .83, high_hip: .92, hips: 1, arm: .28, thigh: .569, calf: .359 },
};

export function makeBody(data, weightNear) {
  const { sex = "male", height_cm = HEIGHT } = data.profile || {}, scaled = HEIGHT / height_cm;      // the model is 178 cm tall, so the tape is taken to that height
  const { MUSCLE: BUILD, FAT: FATTEN, CLASSIC: IDEAL } = sex === "female" ? WOMAN : { MUSCLE, FAT, CLASSIC };
  const days = [...new Set(Object.values(data.girths).flatMap(p => p.map(q => q[0])))].sort();
  const series = { ...data.girths }, imputed = new Set();
  for (const name of FOLDED) {
    series[name] = (data.thickness?.[name.split("_")[0]] || []).map(r => [r[0], r[1]]);
    for (const r of data.thickness?.[name.split("_")[0]] || []) if (r[2] === "imputed") imputed.add(name + r[0]);
  }
  const folds = FOLDED.every(n => series[n].length);
  const maps = Object.fromEntries(Object.entries(series).map(([k, p]) => [k, new Map(p)]));
  if (SHAPED.some(k => !maps[k])) return null;
  // A site not measured on a day takes its closest measurement for the drawing.
  const closest = (k, d) => maps[k].has(d) ? d : series[k].map(p => p[0]).sort((a, b) => Math.abs(ms(a) - ms(d)) - Math.abs(ms(b) - ms(d)))[0];
  const near = (k, d) => {
    const c = closest(k, d), v = maps[k].get(c);
    // High hip was measured twice only: in other sessions it follows abdomen and hips.
    return k === "high_hip" && c !== d ? Math.round(v * (near("abdomen", d) + near("hips", d)) / (near("abdomen", c) + near("hips", c)) * 10) / 10 : v;
  };
  let date = days.at(-1), base = "", site = "waist", run = 0;
  let body = null, gpu = null, drawn = null, turn = 0, spin = 0, loading = false, tries = 0, model = 2, twice = false;
  let edits = null, relief, space = 0;               // values being tried out, muscle lines, height in full screen
  let lines = true;                                 // the tape lines on the body, their links to the labels and the skinfold points
  let linked = true, hot = new Set(), heat = 0, cooling = 0;   // sites that change together, and those lit while they change

  /* The body for a date, or for the values on screen ("now"), with the difference from the compared date doubled if asked. */
  function shape(d) {
    const size = k => own(k) * scaled, own = k => {
      if (d !== "now") return near(k, d);
      const v = edits?.[k] ?? near(k, date);
      return twice && base ? Math.max(near(k, base) + (v - near(k, base)) * 2, v * .3) : v;
    };
    const goal = Object.fromEntries(SHAPED.map(k => [k, size(k)])), form = real(model) && folds ? bodyForm(size, model === 3, sex) : {};
    if (d === "now") relief = form.relief;
    return body.fit(goal, form);
  }

  const options = () => [...days].reverse().map(d => el("option", { value: d }, day(ms(d))));
  $("bodydate").replaceChildren(...options());
  $("bodydate").value = date;
  $("bodydate").onchange = () => { date = $("bodydate").value; bases(); if (edits) { reset(); forget(); } draw(); };
  function bases() {                                // a date is not compared with itself
    if (base === date) { base = ""; twice = false; }
    $("bodybase").replaceChildren(el("option", { value: "" }, "Nothing"), ...options().filter(o => o.value !== date));
    $("bodybase").value = base;
  }
  bases();
  $("bodybase").onchange = () => { base = $("bodybase").value; if (!base) twice = false; draw(); };
  $("bodydouble").onclick = () => { twice = !twice; draw(); };

  /* Estimated change in weight, as a share, when each site is multiplied by grow(site). */
  const bulk = BULK[sex] ?? BULK.male;
  const gain = grow => bulk.all * SHAPED.reduce((sum, k) => sum + bulk[k.split("_")[0]] / (/_(left|right)$/.test(k) ? 4 : 2) * (grow(k) ** 2 - 1), 0);

  const compared = () => base && (base !== date || edits && Object.keys(edits).length);
  const old = (name, d) => name === "shoulders" && maps.shoulders_old?.has(d);        // turned from the old method
  const guess = (name, d) => old(name, d) || imputed.has(name + d);
  const value = name => edits?.[name] ?? maps[name].get(date);
  const cm = (name, v, sure) => isFold(name) ? `${!sure && guess(name, date) ? "≈" : ""}${v.toFixed(2).replace(/0$/, "")}` : `${!sure && guess(name, date) ? "≈" : ""}${v.toFixed(guess(name, date) && !sure ? 0 : 1)}`;

  $("bodyedit").onclick = () => {
    edits = edits ? null : {}; lines = true;        // the button to show them is only here
    reset(); forget();
    draw();
  };
  // Sites that change together, by the same percentage, unless unlinked.
  const LINKS = [["arm_left", "arm_right"], ["thigh_left", "thigh_right"], ["calf_left", "calf_right"], ["waist", "abdomen", "high_hip", "hips"]];
  const partners = name => !linked ? [] : LINKS.find(l => l.includes(name))?.filter(k => k !== name) || [];
  let weight = 0, fat = 0, muscle = 0, fold = 0;    // where the sliders are
  function reset() {
    if (edits) edits = {};
    weight = fat = muscle = fold = 0;
  }
  /* Every change can be taken back: a drag of a number or of a slider is one step. */
  let undone = [], done = [], saved = "";
  const state = () => JSON.stringify({ edits, weight, fat, muscle, fold, linked });
  function forget() { undone = []; done = []; saved = state(); }
  function keep() {
    const now = state();
    if (!edits || now === saved) return;
    done.push(saved); undone = []; saved = now;
    controls();
  }
  function go(from, to) {
    keep();
    if (!edits || !from.length) return;
    to.push(saved); saved = from.pop();
    const old = edits;
    ({ edits, weight, fat, muscle, fold, linked } = JSON.parse(saved));
    light([...SHAPED, ...FOLDED].filter(k => old[k] !== edits[k]));
    draw();
  }
  $("undo").replaceChildren(icon("M6 3L3 6l3 3M3 6h6a4 4 0 0 1 0 8H6"));
  $("redo").replaceChildren(icon("M10 3l3 3-3 3M13 6H7a4 4 0 0 0 0 8h3"));
  $("undo").onclick = () => go(done, undone);
  $("redo").onclick = () => go(undone, done);
  addEventListener("keydown", e => {
    const key = e.key.toLowerCase();
    if (!edits || !(e.ctrlKey || e.metaKey) || e.altKey || key !== "z" && key !== "y" || !$("bodyview").getClientRects().length && !$("figure").getClientRects().length) return;
    e.preventDefault();
    if (key === "y" || e.shiftKey) go(undone, done); else go(done, undone);
  });
  for (const id of ["allrange", "musclerange", "fatrange", "foldrange"]) {
    const range = $(id);
    range.title = "Double-click to reset";
    range.addEventListener("change", keep);
    // Two clicks or taps at the same place put the slider back. The first one moves it, so go back to before that.
    let press = null, first = null;
    range.addEventListener("pointerdown", e => { press = { x: e.clientX, steps: [...done], saved }; });
    range.addEventListener("pointerup", e => {         // a tap on a slider sends no click
      const one = press && Math.abs(e.clientX - press.x) < 8 ? { ...press, at: performance.now() } : null;
      press = null;
      if (!one || !first || one.at - first.at > 450 || Math.abs(one.x - first.x) > 24) { first = one; return; }
      const { steps, saved: before } = first;
      first = null;
      setTimeout(() => {                            // after the slider's own last change
        if (!edits) return;
        range.value = 0; range.oninput();
        done = steps; saved = before;
        keep(); controls();
      }, 30);
    });
  }
  /* Multiply some of the values on screen; the ones changed by hand keep their change. */
  function scale(names, factor) {
    for (const k of names) multiply(k, factor(k));
    light(names);
    draw(true);
  }
  function multiply(k, by) {
    const first = near(k, date), v = (edits[k] ?? first) * by;
    if (Math.abs(v / first - 1) < .0012) delete edits[k]; else edits[k] = v;
  }
  $("allrange").oninput = () => {
    const w = Number($("allrange").value), by = (1 + w / 100) / (1 + weight / 100);
    weight = w;
    scale([...SHAPED, ...(folds ? FOLDED : [])], k => by ** power(k));
  };
  $("musclerange").oninput = () => {
    const m = Number($("musclerange").value), by = (1 + m / 100) / (1 + muscle / 100);
    muscle = m;
    for (const k of ["waist", "abdomen", "high_hip"]) multiply(k, by ** BUILD[k.split("_")[0]]);
    scale(SHAPED.filter(k => BUILD[k.split("_")[0]] > .1), k => by ** BUILD[k.split("_")[0]]);
  };
  $("fatrange").oninput = () => {                   // folds and tapes together
    const f = Number($("fatrange").value), by = (1 + f / 100) / (1 + fat / 100);
    fat = f;
    scale([...SHAPED, ...(folds ? FOLDED : [])], k => by ** (isFold(k) ? FATFOLD[k] : FATTEN[k.split("_")[0]]));
  };
  $("foldrange").oninput = () => {
    const f = Number($("foldrange").value), by = reach(f) / reach(fold);
    fold = f;
    scale(FOLDED, () => by);
  };
  const frame = FRAME[sex] ?? FRAME.male, tall = height_cm / frame.height;
  $("classic").onclick = () => {                    // each site goes to its own classical value, the folds to an athlete's; the chest stays
    reset();
    const chest = Math.sqrt(near("chest", date) * frame.chest * tall);
    for (const k of SHAPED) { const share = IDEAL[k] ?? IDEAL[k.split("_")[0]]; if (share) edits[k] = Math.round(chest * share * 10) / 10; }
    if (folds) for (const [k, cm] of Object.entries(LEAN[sex] ?? LEAN.male)) edits[k] = Math.round(cm * tall * 100) / 100;
    light(Object.keys(edits));
    keep(); draw();
  };
  $("bodylink").onclick = () => { linked = !linked; keep(); draw(true); };
  /* Everything that changes turns blue, and fades back shortly after the last change. */
  function light(names) {
    hot = new Set(names); heat = 1;
    const id = ++cooling;
    setTimeout(() => {
      const t0 = performance.now(), quick = matchMedia("(prefers-reduced-motion: reduce)").matches;
      (function step(now) {
        if (id !== cooling) return;
        heat = quick ? 0 : Math.max(0, 1 - Math.max(0, now - t0) / 600);
        paint();
        if (heat) requestAnimationFrame(step);
      })(t0);
    }, 700);
  }
  /* Try a value for one site; null puts the measured one back. */
  function change(name, v) {
    const first = near(name, date), from = edits[name] ?? first;
    if (v == null) for (const k of partners(name)) delete edits[k];
    if (v == null || Math.abs(v - first) < (isFold(name) ? .025 : .05)) delete edits[name];
    else if (isFold(name)) edits[name] = Math.round(Math.max(.2, Math.min(8, v)) * 20) / 20;
    else edits[name] = Math.round(Math.max(first * .7, Math.min(first * 1.4, v)) * 10) / 10;
    light([name, ...partners(name)]);
    if (v != null) for (const k of partners(name)) multiply(k, (edits[name] ?? first) / from);
    draw(true);
  }
  $("lines").onclick = () => { lines = !lines; draw(true); };
  $("editreset").onclick = () => { reset(); keep(); draw(); };

  const canvas = el("canvas", { "aria-hidden": true }), labels = el("div", { class: "labels" });
  $("figure").replaceChildren(canvas, labels);

  function start() {                                // the model is loaded only when this view is opened
    if (loading) return;
    loading = true;
    loadBody(sex).then(b => { gpu = makeRenderer(canvas, b); body = b; if (!gpu) throw new Error("no WebGL"); draw(); })
      .catch(error => {                             // a weak connection, or the phone had no graphics memory: try again
        console.error(error); gpu = null; loading = false;
        if (++tries < 3) { setTimeout(() => { if (!gpu) start(); }, 1500 * tries); return; }
        const again = el("button", { type: "button", class: "link" }, "Try again");
        again.onclick = () => { tries = 0; start(); };
        $("bodynote").replaceChildren("The body could not be drawn. The numbers are correct. ", again);
      });
  }
  // A phone can take the graphics memory back while the app is in the background. Then the drawing starts again.
  canvas.addEventListener("webglcontextlost", e => e.preventDefault());
  canvas.addEventListener("webglcontextrestored", () => { try { gpu = makeRenderer(canvas, body); drawn = null; draw(); } catch (error) { console.error(error); } });

  function draw(quick) {
    controls();
    const high = room($("figure"), 0); if (Math.abs(high - space) > 40 || !high !== !space) space = high;
    if (!gpu) { paint(); start(); return; }
    const goal = shape("now");
    if (compared()) gpu.other(body.pose(shape(base), goal));      // its arms follow: a wider body needs more room for them
    const from = drawn, id = ++run, t0 = performance.now();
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
    const room = W < 420 ? 6 : 0;                   // on a phone, more space for the lines on the right
    return [{ turn: back ? Math.PI : 0, x: W / 2 - 18 * k - room }, { turn: back ? Math.PI / 2 : -Math.PI / 2, x: W / 2 + 42 * k - room - 2 * (room > 0), bare: true }];
  };
  function box() {
    const two = model === 2, side = space && beside(), fits = (space - 16) / HEIGHT, most = !space ? 3.4 : side ? Math.min(8, fits) : Math.max(3.4, Math.min(6, fits));
    const across = side ? $("tapecard").clientWidth - (short() ? 350 : 460) : $("figure").parentElement.clientWidth;
    const W = Math.min(two ? 150 + 150 * most : 660 * most / 3.4, Math.max(280, across)), k = Math.min(most, (W - 150) / (two ? 118 : 82));
    return { W, k, H: Math.round(HEIGHT * k + 16), views: two ? flat(W, k) : [{ turn, x: W / 2 }] };
  }
  const project = ([x, y, z], { H, k }, view) => [view.x + (x * Math.cos(view.turn) + z * Math.sin(view.turn)) * k, H / 2 - (y - HEIGHT / 2) * k];

  /* Label heights in px: near their site, but never on top of each other. */
  function places(list, back, { H, k }) {
    const at = {};
    for (const side of [-1, 1]) {
      const mine = LABELS[side].map(n => back ? mirror(n) : n).filter(n => list.includes(n)).map(n => [n, 8 + spot(n) * k]);
      const gap = i => isFold(mine[i][0]) ? 42 : 30;   // a thickness label has one line more
      // Labels that would touch share the shift up and down, so that all stay as close to their site as they can.
      const groups = []; let sum = 0;
      mine.forEach((m, i) => {
        let g = { total: m[1] - sum, n: 1 };
        while (groups.length && groups.at(-1).total / groups.at(-1).n > g.total / g.n) { const p = groups.pop(); g = { total: p.total + g.total, n: p.n + g.n }; }
        groups.push(g); m.push(sum); sum += gap(i);
      });
      let next = 0;
      for (const g of groups) for (let j = 0; j < g.n; j++, next++) mine[next][1] = g.total / g.n + mine[next][2];
      let high = 14;
      mine.forEach((m, i) => { m[1] = Math.max(m[1], high); high = m[1] + gap(i); });
      let low = H + 16;
      for (let i = mine.length - 1; i >= 0; i--) { low = mine[i][1] = Math.min(mine[i][1], low - gap(i)); }
      for (const [n, y] of mine) at[n] = y;
    }
    return at;
  }
  // Seen from behind, the person's left is on the left.
  const mirror = n => n.endsWith("_left") ? n.replace("left", "right") : n.replace("right", "left");
  const sideOf = (n, back) => LABELS[1].includes(back ? mirror(n) : n) ? 1 : -1;
  const spot = n => FOLDS[n]?.at ?? SITES[n];

  const pen = document.createElement("canvas").getContext("2d"), widths = new Map();
  function wide(text, weight) {                     // of a label, in px
    const key = weight + text;
    if (!widths.has(key)) { pen.font = `${weight} 12px ${getComputedStyle(document.body).fontFamily}`; widths.set(key, pen.measureText(text).width); }
    return widths.get(key);
  }

  function paint() {
    const size = box(), { W, H, views } = size, both = compared(), back = Math.cos(turn) < -.02;
    const list = real(model) && folds ? [...SHAPED, ...FOLDED] : SHAPED, place = places(list, back, size);
    const loops = drawn ? Object.fromEntries(SHAPED.map(n => [n, body.ring(drawn, n, POSE[model])])) : {};
    $("figure").style.width = W + "px"; $("figure").style.height = H + "px";
    if (drawn) gpu.draw(size, views, (lines ? SHAPED : []).map(n => ({ loop: loops[n], on: n === site ? 1 : hot.has(n) ? heat : 0, site: n })), both, STYLE[model], relief);
    const focus = document.activeElement?.closest?.("#figure .site")?.dataset.site;
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "group", "aria-label": "Body figure with tape measurements" });
    const undos = [];
    for (const name of list) {
      const side = sideOf(name, back), on = name === site, v = value(name), old = both ? maps[name].get(base) : edits?.[name] != null ? near(name, date) : null;   // a trial value shows its change
      const thick = isFold(name), low = thick ? 12 : 0, y = place[name], x = side < 0 ? 4 : W - 4, anchor = side < 0 ? "start" : "end", text = v == null ? "–" : cm(name, v, edits?.[name]);
      const delta = v != null && old != null && !(edits && v === old) ? ` ${signed(v - old, 1)}` : "";
      const glow = on ? 1 : hot.has(name) ? heat : 0, line = { stroke: `color-mix(in srgb, var(--s1) ${Math.round(100 * glow)}%, var(--axis))`, "stroke-width": 1 + .5 * glow };   // blue also for the linked sites, while they change
      const words = thick ? siteName(name).split(" ") : [siteName(name)];
      const beside = 9 + Math.max(wide(text + delta, 600), ...words.map(t => wide(t, 400))), arrows = beside + 12, reach = !edits ? beside : edits[name] == null ? arrows + 6 : 78, start = side < 0 ? reach : W - reach;   // the line starts next to the label, or next to its arrows
      const g = s("g", { class: "site", tabindex: 0, role: "button", "aria-pressed": on, "data-site": name, "aria-label": `${siteName(name)} ${v == null ? "not measured" : text + " cm" + delta}` },
        s("rect", { x: side < 0 ? 0 : W - 80, y: y - 13, width: 80, height: 29 + low, fill: "transparent" }));
      if (!edits?.[name] && v != null && guess(name, date)) g.append(s("title", {}, thick ? "Imputed, not measured" : "Estimated from the old way of measuring"));
      if (thick && drawn && lines) {                         // where the fold is measured, on the limb next to the label
        const { at, face } = body.mark(drawn, name, Math.cos(turn) - .5 * Math.sin(turn) > 0 ? 1 : -1), [px, py] = project(at, size, views[0]);
        const hidden = face[2] * Math.cos(turn) - face[0] * Math.sin(turn) < -.5 * Math.hypot(...face), ink = `color-mix(in srgb, var(--s1) ${Math.round(100 * glow)}%, var(--ink2))`;       // on the other side of the body: an empty point
        g.append(s("path", { d: `M${start},${y + 6}L${px},${py}`, ...line, fill: "none", ...(hidden ? { "stroke-dasharray": "3 3" } : {}) }),
          s("circle", { cx: px, cy: py, r: 3.5, fill: hidden ? "var(--surface)" : ink, stroke: hidden ? ink : "var(--surface)", "stroke-width": 1.5 }));
      }
      if (loops[name] && lines) {
        const seen = loops[name].map(q => project(q, size, views[side > 0 && views[1] && !name.startsWith("arm") ? 1 : 0])), end = seen.reduce((a, b) => (b[0] - a[0]) * side > 0 ? b : a);
        g.append(s("path", { d: `M${start},${y}L${end[0] + side * 2},${end[1]}`, ...line, fill: "none" }));
      }
      g.append(...words.map((t, i) => s("text", { x, y: y - 1 + 12 * i, "text-anchor": anchor }, t)),
        s("text", { x, y: y + 12 + low, "text-anchor": anchor, class: "strong" }, text, s("tspan", { class: "delta" }, delta)));
      g.addEventListener("click", () => pick(name));
      g.addEventListener("keydown", e => {
        const by = edits && { ArrowLeft: -.5, ArrowDown: -.5, ArrowRight: .5, ArrowUp: .5 }[e.key] * (thick ? .2 : 1);
        if (by) { e.preventDefault(); site = name; change(name, (value(name) ?? near(name, date)) + by); keep(); }
        else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(name); }
      });
      if (edits && edits[name] == null) {             // arrows show that the number can be dragged
        const inner = side < 0 ? arrows : W - arrows + 8;
        g.append(s("path", { d: `M${inner - 7},${y - 9}l-4,4l4,4M${inner - 1},${y - 9}l4,4l-4,4`, fill: "none", stroke: "var(--ink2)", "stroke-width": 1.5, "stroke-linecap": "round" }));
      }
      svg.append(g);
      if (edits?.[name] != null) {
        const undo = s("g", { class: "undo", tabindex: 0, role: "button", "aria-label": `Reset ${siteName(name)}`, transform: `translate(${side < 0 ? 94 : W - 94},${y + 2})` },
          s("circle", { r: 14, fill: "transparent" }), s("circle", { r: 10, fill: "var(--surface)", stroke: "var(--axis)" }),
          s("path", { d: "M-4.2,-1.8A4.6,4.6 0 1 1 -4.4,1.6M-4.6,-5v3.4h3.4", fill: "none", stroke: "var(--ink)", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" }));
        const back = () => { site = name; change(name, null); keep(); labels.querySelector(`[data-site=${name}]`).focus({ preventScroll: true, focusVisible: false }); };
        undo.addEventListener("click", back);
        undo.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); back(); } });
        undos.push(undo);
      }
    }
    svg.append(...undos);
    labels.replaceChildren(svg);
    if (focus) svg.querySelector(`[data-site=${focus}]`)?.focus({ preventScroll: true, focusVisible: false });
  }
  function pick(name) { site = name; controls(); paint(); }
  $("tapecard").addEventListener("click", e => { if (site && drawn && !$("bodyview").hidden && !e.composedPath().some(n => n.matches?.("#figure, button, select, input, label, a"))) pick(null); });

  /* The site whose tape line is closest to a point on the screen. */
  function tapeAt(e, reach) {
    if (!lines) return null;
    const r = $("figure").getBoundingClientRect(), size = box(), px = e.clientX - r.left, py = e.clientY - r.top;
    let best = null;
    for (const w of size.views) for (const n of SHAPED) {
      if (w.bare && n.startsWith("arm")) continue;
      const seen = body.ring(drawn, n, POSE[model]).map(q => project(q, size, w)), far = Math.min(...seen.map(q => Math.hypot(q[0] - px, q[1] - py)));
      if (far < reach && (!best || far < best.far)) best = { name: n, far };
    }
    return best;
  }

  // Drag the body to turn it, or tap a tape line to select it. While editing, drag a number or a tape line to change it.
  $("figure").addEventListener("pointerdown", e => {
    if (e.button || !drawn || e.target.closest(".undo")) return;
    const label = e.target.closest(".site")?.dataset.site, line = label ? null : tapeAt(e, edits ? 14 : 24), grab = edits && (label || line?.name);
    if (label && !grab) return;
    const x0 = e.clientX, y0 = e.clientY, from = turn, still = model === 2, first = grab && (value(grab) ?? near(grab, date));
    let moved = false;
    $("figure").setPointerCapture(e.pointerId);       // the labels are redrawn during the drag
    spin++;
    const go = v => {
      const dx = v.clientX - x0;
      if (Math.abs(dx) > 4) moved = true;
      if (!moved) return;
      if (grab) { site = grab; change(grab, first + dx * (isFold(grab) ? .015 : .12)); }
      else if (!still) { turn = from + dx / 110; paint(); }
    };
    const end = v => {
      removeEventListener("pointermove", go); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
      views(); keep();
      if (!moved && v.type === "pointerup" && Math.abs(v.clientY - y0) <= 6 && v.target.closest?.("#figure")) pick(label || line?.name || null);   // a tap beside the parts selects none
    };
    addEventListener("pointermove", go); addEventListener("pointerup", end); addEventListener("pointercancel", end);
  });
  views();

  function controls() {
    $("bodymodel").replaceChildren(...MODELS.map(([name, id]) => toggle(name, model === id, () => { model = id; if (id === 2) { spin++; turn = Math.cos(turn) < -.02 ? Math.PI : 0; } views(); draw(true); })));
    $("bodyedit").setAttribute("aria-pressed", !!edits);
    $("bodydouble").setAttribute("aria-pressed", twice);
    $("bodydouble").disabled = !base;
    $("bodydouble").title = base ? "Draw twice the difference from the compared date" : "Choose a date to compare with first";
    $("figure").classList.toggle("editing", !!edits);
    $("editreset").disabled = !edits || !Object.keys(edits).length && !weight && !fat && !muscle && !fold;
    $("lines").replaceChildren(icon(lines ? "M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0z" : "M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM3 14L13 2"));
    $("lines").title = lines ? "Hide the lines on the body" : "Show the lines on the body"; $("lines").setAttribute("aria-label", $("lines").title);
    $("undo").disabled = !done.length; $("redo").disabled = !undone.length;
    $("allrange").value = weight; $("musclerange").value = muscle; $("fatrange").value = fat; $("foldrange").value = fold;
    $("foldrow").hidden = !real(model) || !folds;     // only the realistic bodies use the thicknesses
    const thicker = Math.round((reach(fold) - 1) * 100);
    $("editpanel").hidden = !edits;
    $("linkrow").hidden = !edits;
    const group = LINKS.find(l => l.includes(site));
    $("linktext").textContent = !linked ? "Each measurement moves alone" : group ? `${group.map((k, i) => i ? siteName(k).toLowerCase() : siteName(k)).join(", ").replace(/, ([^,]*)$/, " and $1")} move together` : site ? `${siteName(site)} moves alone` : "Linked parts move together";
    $("bodylink").replaceChildren(s("svg", { viewBox: "0 0 16 16", width: 15, height: 15, "aria-hidden": true }, s("path", { d: linked ? "M6.5 9.5l3-3M7.5 4.5l1.6-1.6a2.8 2.8 0 0 1 4 4L11.5 8.5M8.5 11.5l-1.6 1.6a2.8 2.8 0 0 1-4-4L4.5 7.5" : "M7.5 4.5l1.6-1.6a2.8 2.8 0 0 1 4 4L11.5 8.5M8.5 11.5l-1.6 1.6a2.8 2.8 0 0 1-4-4L4.5 7.5M3 3l1.5 1.5M13 13l-1.5-1.5", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round" })), linked ? "Unlink" : "Link");
    // In kg: each slider adds to the ones above it, so the parts and the changes made by hand sum to the total.
    const kilos = weightNear(date), kg = v => `${signed(v, 1)}\u00a0kg`, part = k => k.split("_")[0];
    const byAll = k => (1 + weight / 100) ** power(k), byMuscle = k => byAll(k) * (1 + muscle / 100) ** BUILD[part(k)], byFat = k => byMuscle(k) * (1 + fat / 100) ** FATTEN[part(k)];
    const all = gain(byAll), built = gain(byMuscle), fed = gain(byFat), now = gain(k => (edits?.[k] ?? near(k, date)) / near(k, date));
    // Muscle is heavier than the body on average, and fat lighter. What is changed by hand has the density of the body.
    const sum = grow => FOLDED.reduce((s, k) => s + grow(k), 0), before = folds ? fatShare(sum(k => near(k, date)), sex) : .2;
    const density = 1 / (before / DENSITY.fat + (1 - before) / 1.1);
    const muscleKg = kilos * (built - all) * DENSITY.muscle / density, fatKg = kilos * (fed - built) * DENSITY.fat / density;
    let total = kilos * (1 + weight / 100 + now - fed) + muscleKg + fatKg, fatter = 0;
    const lighter = 1 - DENSITY.muscle / DENSITY.fat;  // kg of weight for a kg of fat that replaces muscle
    if (folds) {
      const own = sum(k => edits?.[k] ?? near(k, date)), rest = own / reach(fold), first = sum(k => near(k, date) * (1 + weight / 100) ** power(k) * (1 + fat / 100) ** FATFOLD[k]);
      total += lighter * swapped(total, fatShare(first, sex), fatShare(rest, sex));      // folds changed by hand
      fatter = swapped(total, fatShare(rest, sex), fatShare(own, sex));
      total += lighter * fatter;
    }
    $("alltext").textContent = weight ? `${signed(weight, 1)}% weight${kilos ? ` (${kg(kilos * weight / 100)})` : ""}` : "as measured";
    $("muscletext").textContent = muscle ? `${signed(muscle, 0)}%${kilos ? ` (≈ ${kg(muscleKg)})` : ""}` : "as measured";
    $("fattext").textContent = fat ? `${signed(fat, 0)}%${kilos ? ` (≈ ${kg(fatKg)})` : ""}` : "as measured";
    $("foldtext").replaceChildren(...(!thicker ? ["as measured"] : !kilos ? [`${signed(thicker, 0)}%`] : [`${signed(thicker, 0)}% (≈ ${kg(lighter * fatter)})`, el("br"), `fat ${signed(fatter, 1)}, muscle ${kg(fatter * (lighter - 1))}`]));
    $("totalrow").hidden = !kilos;
    $("totaltext").textContent = kilos ? Math.abs(total - kilos) < .05 ? `${kilos.toFixed(1)}\u00a0kg` : `≈ ${total.toFixed(1)}\u00a0kg (${kg(total - kilos)})` : "";
    if (!real(model) && site && isFold(site)) site = "waist";
    const both = compared();
    const key = (style, text) => el("span", { class: "item" }, el("span", { class: "key", style: "width:12px;height:12px;" + style }), text);
    $("bodykey").replaceChildren(...(both ? [key(`background:var(${["--skin", "--skin", "--flat", "--tone"][model]});border:1px solid var(--axis)`, edits ? "Body: your values" : `Body: ${day(ms(date))}`), key("background:none;border:2px solid var(--s2)", `Outline: ${day(ms(base))}`)] : []));
    const kg0 = both && weightNear(base), kg1 = both && weightNear(date);
    $("bodynote").textContent = [!edits && kg0 && kg1 ? `Weight changed by ${signed(kg1 - kg0)} kg between the two dates.` : "",
      both && twice ? "The drawing doubles the changes; the numbers are real." : ""].filter(Boolean).join(" ");
  }
  return { draw };
}
