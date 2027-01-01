/* The 3D body: a MakeHuman model (CC0) whose circumferences follow the tape. */
import { makeStance, closeLegs, taperLegs, spanTop, flatten, drape, round, fillThroat, fillNeck, spanMiddle, makeRoom, makeLimbs, smoothSides } from "./stance.js";
export const HEIGHT = 178;                          // of the model. A person of another height is measured on this scale

/* Shortest loop around the points seen from above, as a tape would go. */
function tapeLoop(p) {
  const q = [...p].sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  const half = list => {
    const out = [];
    for (const c of list) {
      while (out.length > 1) {
        const a = out.at(-2), b = out.at(-1);
        if ((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(c);
    }
    return out.slice(0, -1);
  };
  return [...half(q), ...half([...q].reverse())];
}
const length = loop => loop.reduce((t, a, i) => { const b = loop[(i + 1) % loop.length]; return t + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }, 0);

/* Catmull-Clark smoothing: each face becomes four, on a rounder surface. Returns the new faces
   and a function that turns any values on the coarse points into values on the fine ones. */
function refine(faces, count) {
  const F = faces.length / 4, edges = new Map(), sides = [], quads = [], edgeOf = (a, b) => {
    const key = a < b ? a * 65536 + b : b * 65536 + a;
    let e = edges.get(key);
    if (e === undefined) { e = sides.length; edges.set(key, e); sides.push([a, b, -1, -1]); }
    return e;
  };
  for (let f = 0; f < F; f++) {
    const c = [...new Set(faces.subarray(f * 4, f * 4 + 4))], own = c.map((a, i) => edgeOf(a, c[(i + 1) % c.length]));
    for (const e of own) sides[e][sides[e][2] < 0 ? 2 : 3] = f;
    c.forEach((a, i) => quads.push([a, own[i], f, own[(i + c.length - 1) % c.length]]));
  }
  const E = sides.length, total = count + E + F, index = new Uint16Array(quads.length * 6), rows = quads.map(([a, e, f, g]) => [a, count + e, count + E + f, count + g]);
  rows.forEach(([a, b, c, d], i) => index.set([a, b, c, a, c, d], i * 6));
  const corners = Array.from({ length: F }, (_, f) => [...new Set(faces.subarray(f * 4, f * 4 + 4))]);
  const n = new Uint8Array(count), rim = new Uint8Array(count);
  for (const [a, b, , g] of sides) { n[a]++; n[b]++; if (g < 0) rim[a] = rim[b] = 1; }
  function spread(p, size, round) {
    const out = new Float32Array(total * size);
    for (let c = 0; c < size; c++) {
      for (let f = 0; f < F; f++) { let t = 0; const k = corners[f]; for (const a of k) t += p[a * size + c]; out[(count + E + f) * size + c] = t / k.length; }
      const sum = new Float32Array(count);
      for (let e = 0; e < E; e++) {
        const [a, b, f, g] = sides[e], A = p[a * size + c], B = p[b * size + c];
        out[(count + e) * size + c] = g < 0 || !round ? (A + B) / 2 : (A + B + out[(count + E + f) * size + c] + out[(count + E + g) * size + c]) / 4;
        if (g < 0) { sum[a] += B; sum[b] += A; }
        else { if (!rim[a]) sum[a] += A + B; if (!rim[b]) sum[b] += A + B; }
      }
      if (round) for (let f = 0; f < F; f++) for (const a of corners[f]) if (!rim[a]) sum[a] += out[(count + E + f) * size + c];
      for (let i = 0; i < count; i++) { const v = p[i * size + c]; out[i * size + c] = !round || !n[i] ? v : rim[i] ? (6 * v + sum[i]) / 8 : (sum[i] / n[i] + (n[i] - 3) * v) / n[i]; }
    }
    return out;
  }
  /* Rounding pulls the skin in, so the points are first pushed out by as much: the tape lengths stay. */
  const skin = p => { const q = spread(p, 3, true), c = new Float32Array(p.length); for (let i = 0; i < c.length; i++) c[i] = 2 * p[i] - q[i]; return spread(c, 3, true); };
  return { index, skin, plain: (p, size) => spread(p, size, false) };
}

const triangles = quads => { const out = []; for (let i = 0; i < quads.length; i += 4) { const [a, b, c, d] = quads.subarray(i, i + 4); out.push(a, b, c); if (d !== a) out.push(a, c, d); } return out; };

export async function loadBody(sex = "male") {
  const woman = sex === "female", r = await fetch(woman ? "body-female.bin" : "body.bin");
  if (!r.ok) throw new Error(r.status);
  const buffer = await r.arrayBuffer(), size = new DataView(buffer).getUint32(0, true), start = 4 + size;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const view = (T, [at, n]) => new T(buffer, start + at, n);
  const rest = Float32Array.from(view(Int16Array, head.position), v => v * head.unit);
  // Each point of the woman's body has a twin on the man's. Regions and painting are described by the twin's place.
  const guide = head.guide ? Float32Array.from(view(Int16Array, head.guide), v => v * head.unit) : rest;
  const fine = refine(view(Uint16Array, head.faces), head.vertices), index = fine.index, arm = view(Uint8Array, head.arm), open = view(Uint8Array, head.open), count = arm.length, hair = head.hair ?? count, eyes = hair - head.eyes;      // the last points are the eyes, and a woman's hair knot
  const kind = Float32Array.from({ length: count * 2 }, (_, i) => i % 2 ? open[i >> 1] / 255 : i >> 1 >= hair ? 3 : i >> 1 >= head.eyes ? 2 : arm[i >> 1] / 255);
  const joint = [0, 0, 0]; let joints = 0;          // where the left arm starts
  for (let i = 0; i < head.eyes; i++) if (rest[i * 3] > 0 && arm[i] > 64 && arm[i] < 192) { joints++; for (let c = 0; c < 3; c++) joint[c] += rest[i * 3 + c]; }
  for (let c = 0; c < 3; c++) joint[c] /= joints;
  // Middle of the left eye and its front, for painting the face.
  const eye = [0, 0, -99];
  for (let i = head.eyes; i < hair; i++) if (guide[i * 3] > 0) { eye[0] += guide[i * 3] / eyes * 2; eye[1] += guide[i * 3 + 1] / eyes * 2; eye[2] = Math.max(eye[2], guide[i * 3 + 2]); }
  // Where the eyes look: the middle of the eyelids, not of the eyeball, or they squint.
  const gaze = woman ? [.03, -.09] : [.2, -.17];
  for (let i = head.eyes; i < hair; i++) if (rest[i * 3] > 0) for (let c = 0; c < 2; c++) gaze[c] += rest[i * 3 + c] / eyes * 2;
  const morphs = Object.fromEntries(Object.entries(head.morphs).map(([k, m]) => [k, { at: view(Uint16Array, m.at), by: view(Int16Array, m.by) }]));

  /* A neck that grows by fat: full under the chin and in front, softer at the sides, little behind, where the muscle is. */
  const softNeck = { at: [], by: [] }, chin = { at: [], by: [] }, bell = (v, at, down, up) => Math.exp(-(((v - at) / (v < at ? down : up)) ** 2));
  for (let i = 0; i < head.eyes; i++) {
    const [x, y, z] = guide.subarray(i * 3, i * 3 + 3), ax = Math.abs(x);
    if (arm[i] > 40 || y < 138 || y > 170) continue;
    const far = Math.hypot(x, z - 2.5) || 1, turn = Math.atan2(ax, z - 2.5) * 180 / Math.PI;
    const out = 1.15 * bell(y, 151, 7, 3.4) * bell(turn, 0, 1, 62) + 1.5 * bell(y, 150.5, 6, 7) * bell(turn, 80, 48, 45) + .45 * bell(y, 153, 5, 5) * bell(turn, 180, 48, 1);
    const near = 1 - Math.max(0, Math.min(1, (far - 8.5) / 3.5)), push = (m, ...by) => { m.at.push(i); m.by.push(...by.map(v => v / head.unit)); };
    if (out * near > .01) push(softNeck, x / far * out * near, 0, (z - 2.5) / far * out * near);
    const sag = bell(y, 154.2, 3.2, 2) * bell(z, 9.5, 4, 3.2) * bell(ax, 0, 1, 6), cheek = bell(y, 157.5, 3.5, 4) * bell(turn, 52, 18, 26);   // the soft part between chin and throat, and the lower cheeks
    if (sag + cheek > .01) push(chin, x / far * (.5 * sag + 1.2 * cheek), -1.5 * sag - .3 * cheek, .5 * sag + .25 * cheek);
  }
  morphs["chin+"] = chin; morphs["neck_fat+"] = softNeck; morphs["neck_fat-"] = { at: softNeck.at, by: softNeck.by.map(v => -v) };

  const trunk = Float32Array.from({ length: count }, (_, i) => 1 - Math.min(1, arm[i] / 90));

  const add = (p, name, w, sign = 1) => {           // sign -1 takes the same morph away
    if (!w) return;
    const m = morphs[name + (w < 0 ? "-" : "+")], k = sign * Math.abs(w) * head.unit;
    for (let i = 0; i < m.at.length; i++) for (let c = 0; c < 3; c++) p[m.at[i] * 3 + c] += k * m.by[i * 3 + c];
  };
  const solid = triangles(view(Uint16Array, head.faces)), clear = makeRoom(rest, arm, solid);
  let limbs = null, stand = null; const bend = () => limbs ??= makeLimbs(rest, arm, joint, elbow(), solid);
                                 // made when first needed
  const elbow = () => {                             // the arm tape is 52% of the way from the shoulder to the elbow
    const loop = ring(rest, "arm_left"), at = [0, 1, 2].map(c => loop.reduce((t, q) => t + q[c], 0) / loop.length);
    return at.map((v, c) => joint[c] + (v - joint[c]) / .52);
  };
  const stance = (p, how) => {
    stand ??= makeStance(rest, arm, joint, elbow(), guide, woman);
    return stand(p, how);
  };
  // A level line around the body, as places on the edges it cuts.
  const cutAt = (at, inside) => {
    const cut = new Map(), f = view(Uint16Array, head.faces);
    for (let i = 0; i < f.length; i++) {
      const c = f[i], d = f[i % 4 === 3 ? i - 3 : i + 1], a = Math.min(c, d), b = Math.max(c, d);
      if (inside(a) && inside(b) && at(a) * at(b) < 0) cut.set(a * 65536 + b, [a, b, at(a) / (at(a) - at(b))]);
    }
    return [...cut.values()];
  };
  // A man's waist is measured about 2.5 cm over the navel, under the ribs. (A woman's, in the file, is at the narrowest level.)
  if (!woman) head.rings.waist = cutAt(i => rest[i * 3 + 1] - 110, i => arm[i] < 102);
  // Where the thigh is really measured: about 73 cm over the floor. "upright" is a level cut that gets there once
  // the body stands; "apart" is for the model with its legs apart, square to the leg, and a little higher on a woman, whose legs start lower. Her standing level is just under her shorts.
  for (const [name, side] of [["thigh_left", 1], ["thigh_right", -1]]) for (const [pose, height, tilt] of [["upright", woman ? 74.6 : 76.4, 0], ["apart", woman ? 76 : 73, .17]]) {
    head.rings[name + "_" + pose] = cutAt(i => rest[i * 3 + 1] - height - tilt * (rest[i * 3] * side - 13), i => arm[i] < 50 && rest[i * 3] * side > 0);
  }
  /* A tape goes straight around the trunk. The skin it touches at rest sinks in front as a belly or a chest grows, so on these
     sites the body is cut level again: at the height of the back, and for the chest halfway down to the nipples. */
  const straight = Object.fromEntries((woman ? [] : ["chest", "waist", "abdomen"]).map(name => {
    const own = head.rings[name], most = Math.max(...own.map(([a, b]) => Math.max(arm[a], arm[b]))), mid = own.reduce((t, [a]) => t + rest[a * 3 + 2], 0) / own.length, y = own.reduce((t, [a]) => t + rest[a * 3 + 1], 0) / own.length;
    const pairs = new Set(), f = view(Uint16Array, head.faces);
    for (let i = 0; i < f.length; i++) { const c = f[i], d = f[i % 4 === 3 ? i - 3 : i + 1], a = Math.min(c, d), b = Math.max(c, d); if (a !== b && arm[a] <= most && arm[b] <= most && Math.abs(rest[a * 3 + 1] - y) < 13) pairs.add(a * 65536 + b); }
    let tip = -1, best = 1e9;
    if (name === "chest") for (let i = 0; i < head.eyes; i++) if (rest[i * 3 + 2] > mid && arm[i] < 40) { const d = Math.hypot(rest[i * 3] - head.nipple[0], rest[i * 3 + 1] - head.nipple[1]); if (d < best) { best = d; tip = i; } }
    return [name, { back: own.filter(([a]) => rest[a * 3 + 2] < mid - 3), pairs: Int32Array.from([...pairs].flatMap(k => [Math.floor(k / 65536), k % 65536])), tip }];
  }));
  const cutStraight = (p, { back, pairs, tip }) => {
    let y = back.reduce((t, [a, b, k]) => t + p[a * 3 + 1] * (1 - k) + p[b * 3 + 1] * k, 0) / back.length;
    if (tip >= 0) y = (y + p[tip * 3 + 1]) / 2;
    const out = [];
    for (let i = 0; i < pairs.length; i += 2) {
      const a = pairs[i] * 3, b = pairs[i + 1] * 3, u = p[a + 1] - y, v = p[b + 1] - y;
      if (u * v < 0) { const t = u / (u - v); out.push([p[a] + (p[b] - p[a]) * t, y, p[a + 2] + (p[b + 2] - p[a + 2]) * t]); }
    }
    return out;
  };
  const ring = (p, name, pose) => tapeLoop(straight[name] ? cutStraight(p, straight[name]) : (head.rings[name + "_" + pose] || head.rings[name]).map(([a, b, t]) => [0, 1, 2].map(c => p[a * 3 + c] * (1 - t) + p[b * 3 + c] * t)));
  const around = (p, name, pose) => length(ring(p, name, pose));

  /* Where a fold is pinched, as a place in a triangle of the model, on the left (1) or right (-1) of the body: 2 cm beside the
     navel, the back of the arm halfway down, the front of the thigh halfway between groin and kneecap. */
  const marks = {}, pinched = (name, side) => {
    if (name === "arm_fold") {                      // the arm tape is halfway down
      const edges = head.rings[side > 0 ? "arm_left" : "arm_right"], back = ([a, b, t]) => rest[a * 3 + 2] * (1 - t) + rest[b * 3 + 2] * t, [a, b, t] = edges.reduce((m, e) => back(e) < back(m) ? e : m);
      for (let i = 0; i < solid.length; i += 3) { const v = solid.slice(i, i + 3); if (v.includes(a) && v.includes(b)) return { v, w: v.map(q => q === a ? 1 - t : q === b ? t : 0) }; }
    }
    let y = 107.6, x = 2.7;
    if (name === "thigh_fold") {
      y = 72; let low = 99, high = 0;
      for (let i = 0; i < count; i++) if (arm[i] < 20 && Math.abs(guide[i * 3 + 1] - y) < 2) { const q = Math.abs(guide[i * 3]); low = Math.min(low, q); high = Math.max(high, q); }
      x = (low + high) / 2;
    }
    let best = null, front = -99; x *= side;
    for (let i = 0; i < solid.length; i += 3) {
      const v = solid.slice(i, i + 3), [a, b, c] = v.map(q => guide.subarray(q * 3, q * 3 + 3)), area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(area) < 1e-6 || arm[v[0]] > 20) continue;
      const t = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area, u = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area, z = a[2] * (1 - t - u) + b[2] * t + c[2] * u;
      if (t >= -1e-6 && u >= -1e-6 && t + u <= 1 + 1e-6 && z > front) { front = z; best = { v, w: [1 - t - u, t, u] }; }
    }
    return best;
  };
  const mark = (p, name, side) => {                 // its place now, and the direction it faces
    const { v, w } = marks[name + side] ??= pinched(name, side), [a, b, c] = v.map(q => p.subarray(q * 3, q * 3 + 3)), [d, e] = [b, c].map(q => q.map((k, i) => k - a[i]));
    return { at: [0, 1, 2].map(i => a[i] * w[0] + b[i] * w[1] + c[i] * w[2]), face: [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]] };
  };

  /* Reshape the model until each site has the wanted circumference in cm. */
  function fit(goal, { amounts = {}, mix = {}, layer = null, stance: how = null, pose, large = null, brawn = 0, hung = 0, mend = 0, fore = [0, 0] } = {}) {
    const around = (p, name) => length(ring(p, name, pose)), names = Object.keys(goal), p = rest.slice(), w = Object.fromEntries(names.map(n => [n, 0]));
    for (const n in amounts) add(p, n, amounts[n]);   // the form first, the tape after it
    if (how) { stance(p, how); if (!woman) bend().oval(p, .1); } else if (large) taperLegs(p, rest, arm, large);
    const put = (n, k, sign) => {                     // part of a longer tape can go where fat goes, or muscle
      const { fat = 0, muscle = 0 } = mix[n] || {};
      add(p, n, k * (1 - fat - muscle), sign); add(p, n + "_fat", k * fat, sign); add(p, n + "_muscle", k * muscle, sign);
    };
    const BELT = ["waist", "abdomen", "high_hip", "hips"], belt = layer != null && names.includes("waist");
    /* With layers, the trunk under the chest grows as fat does: one field for belly and flanks, one for seat and hips.
       Only what their mix leaves over is set level by level, by a smooth change of width. */
    const wide = names => names.reduce((t, n) => t + around(p, n), 0), want = names => names.reduce((t, n) => t + goal[n], 0);
    const grow = (field, pair, aim) => {
      const gap = aim - wide(pair), before = wide(pair);
      add(p, field, 1);
      const gain = wide(pair) - before;
      add(p, field, 1, -1);
      const k = Math.max(-5, Math.min(9, gap / gain));
      add(p, field, k);
    };
    const level = () => {
      const at = BELT.map(n => { const r = ring(p, n), z = r.map(q => q[2]); return { y: r.reduce((t, q) => t + q[1], 0) / r.length, k: goal[n] / length(r) - 1, z: (Math.max(...z) + Math.min(...z)) / 2 }; }).reverse();
      const knots = [{ ...at[0], y: at[0].y - 16, k: 0 }, ...at, { ...at[3], y: at[3].y + 15, k: 0 }];
      for (let i = 0; i < count; i++) {
        const y = p[i * 3 + 1];
        if (!trunk[i] || y <= knots[0].y - 5 || y >= knots[5].y + 5) continue;
        let k = 0, z = 0;                           // between the tapes, and evened out so that no edge shows
        for (let d = -2; d <= 2; d += 2) {
          const h = Math.max(knots[0].y, Math.min(knots[5].y - .01, y + d)); let j = 0; while (h >= knots[j + 1].y) j++;
          const a = knots[j], b = knots[j + 1], u = (h - a.y) / (b.y - a.y);
          k += (a.k + (b.k - a.k) * u) * trunk[i] / 3; z += (a.z + (b.z - a.z) * u) / 3;
        }
        p[i * 3] *= 1 + k; p[i * 3 + 2] += (p[i * 3 + 2] - z) * k;
      }
    };
    if (belt) {
      const aim = [["gain_belly", BELT.slice(0, 2)], ["gain_seat", BELT.slice(2)]].map(([f, pair]) => [f, pair, wide(pair) + (want(pair) - wide(pair)) * layer]);
      for (let i = 0; i < 4; i++) for (const a of aim) grow(...a);
    }
    for (let round = 0; round < 12; round++) for (const n of names) {
      if (belt && BELT.includes(n)) { if (n === "waist") level(); continue; }
      const gap = goal[n] - around(p, n);
      if (Math.abs(gap) < .02) continue;
      put(n, w[n], -1);
      const none = around(p, n), side = goal[n] >= none ? 1 : -1;
      put(n, side);
      const gain = around(p, n) - none;
      put(n, side, -1);
      w[n] = Math.max(-6, Math.min(9, side * (goal[n] - none) / gain));
      put(n, w[n]);
    }
    if (how) {                                      // closing the legs changes the thigh a little: take that off first
      const open = p.slice(), limbs = names.filter(n => /^(thigh|calf)/.test(n));
      for (let round = 0; ; round++) {
        p.set(open);
        if (belt && round) { for (let i = 0; i < 3; i++) level(); open.set(p); }      // the hips follow the limbs
        closeLegs(p, arm, guide, how.grown);
        if (belt) for (let i = 0; i < 3; i++) level();            // smoothing the front of the shorts changes these tapes a little
        const off = limbs.map(n => [n, goal[n] - around(p, n)]);
        if (round === 5 || off.every(([, d]) => Math.abs(d) < .05)) break;
        for (const [n, d] of off) {
          const before = around(open, n), side = Math.sign(d);
          add(open, n, side); const gain = around(open, n) - before; add(open, n, side, -1);
          add(open, n, Math.max(-1, Math.min(1, side * d / gain)));
        }
      }
    }
    else if (woman && belt) for (let i = 0; i < 3; i++) { if (!i) flatten(p, arm, guide); level(); }      // no groove in the front of her shorts
    else if (hung && belt) for (let i = 0; i < 3; i++) { if (!i) flatten(p, arm, guide, 0, hung); level(); }
    if (hung && belt) for (let i = 0; i < 3; i++) { if (!i) (woman ? drape : round)(p, arm, guide, hung); level(); }
    if (mend && belt) for (let i = 0; i < 3; i++) { if (i < 2) spanMiddle(p, arm, guide, mend); level(); }
    if (mix.neck?.fat && goal.neck) {
      fillThroat(p, arm, guide, mix.neck.soft);
      for (let i = 0; i < (woman ? 3 : 1); i++) fillNeck(p, arm, guide, mix.neck.soft, woman ? 11.5 : 15);
      const now = around(p, "neck"), side = goal.neck < now ? -1 : 1;
      put("neck", side); const gain = Math.abs(around(p, "neck") - now); put("neck", side, -1);
      if (gain) put("neck", side * Math.min(4, Math.abs(goal.neck - now) / gain));
    }
    if (woman) spanTop(p, guide, arm);
    const high = names.filter(n => /^(shoulders|chest|arm)/.test(n)), before = high.map(n => around(p, n));
    if (brawn) { bend().shape(p, brawn); smoothSides(p, guide, arm, brawn, woman ? 119 : 112); if (belt) level(); }
    if (fore.some(Boolean)) bend().forearm(p, fore);
    p.open = clear(p, 1 - brawn); p.bent = [0, 0];
    if (brawn && Math.max(...p.open)) { p.bent = p.open.map(a => .6 * brawn * a); limbs.hang(p, p.bent); const more = clear(p, 1 - brawn); p.open = p.open.map((a, i) => a + more[i]); }                              // how far each arm opened, left and right, in radians
    if (brawn || Math.max(...p.open)) for (let round = 0; round < 3; round++) high.forEach((n, k) => {          // the opened arms change these tapes a little: put that back
      const now = around(p, n), off = before[k] - now, side = off < 0 ? -1 : 1;
      put(n, side); const gain = Math.abs(around(p, n) - now); put(n, side, -1);
      if (gain) put(n, side * Math.min(1, Math.abs(off) / gain));
      if (brawn && belt && k === high.length - 1) level();
    });
    return p;
  }

  /* The same body with the arms held like those of another one, so that the two can be compared. */
  function pose(p, like) {
    const by = k => like[k].map((a, i) => a - p[k][i]), open = by("open"), bent = by("bent"), q = p.slice();
    clear.turn(q, open);
    if (bent.some(Boolean)) bend().hang(q, bent);
    bend().follow(q, like);
    return q;
  }

  function normals(p) {
    const n = new Float32Array(p.length);
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      for (const v of [a, b, c]) { n[v] += x; n[v + 1] += y; n[v + 2] += z; }
    }
    for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
    return n;
  }
  return { woman, rest: fine.plain(guide, 3), forearm: p => bend().girth(p), own: guide === rest ? null : fine.plain(rest, 3), index, kind: fine.plain(kind, 2), skin: fine.skin, eye, gaze, nipple: head.nipple, joint, ring, around, mark, fit, pose, normals };
}

const VERTEX = `
precision highp float;
attribute vec3 p, n, rest, own; attribute vec2 kind;    // kind: arm (2 = eye, 3 = hair knot), openness to light
uniform vec4 view;            // cos, sin, scale to clip x, scale to clip y
uniform vec3 grow;            // outline width in clip units, sideways shift
uniform vec4 joint;           // shoulder joint, and whether to fold the arms into it
varying vec3 N, R, O; varying vec2 K;
void main() {
  float fold = joint.w * smoothstep(.15, .5, kind.x) * step(kind.x, 1.5);
  vec3 o = mix(p, vec3(sign(rest.x) * joint.x, joint.yz), fold);
  vec3 q = vec3(o.x * view.x + o.z * view.y, o.y - ${HEIGHT / 2}., o.z * view.x - o.x * view.y);
  N = vec3(n.x * view.x + n.z * view.y, n.y, n.z * view.x - n.x * view.y);
  R = rest; O = own; K = kind;            // place on the man's body, for the shape and the skin, and on this body, for the clothes
  gl_Position = vec4(q.x * view.z + grow.z, q.y * view.w, -q.z / 200., 1.);
  gl_Position.xy += grow.xy * N.xy / max(length(N.xy), .001);
}`;
const FRAGMENT = `
precision highp float;
uniform vec4 flat_; uniform vec3 skin, cloth, eye, nipple; uniform vec2 gaze; uniform float look; uniform vec4 view, relief, joint; uniform float roll, seat, woman, calm;   // style
varying vec3 N, R, O; varying vec2 K;
float noise(vec3 q) { return fract(sin(dot(floor(q), vec3(12.99, 78.23, 37.72))) * 43758.5); }
float grain(vec3 q) {                               // smooth noise, 0 to 1
  vec3 i = floor(q), f = fract(q); f = f * f * (3. - 2. * f);
  vec4 a = vec4(noise(i), noise(i + vec3(1, 0, 0)), noise(i + vec3(0, 1, 0)), noise(i + vec3(1, 1, 0)));
  vec4 b = vec4(noise(i + vec3(0, 0, 1)), noise(i + vec3(1, 0, 1)), noise(i + vec3(0, 1, 1)), noise(i + 1.));
  vec4 m = mix(a, b, f.z); vec2 k = mix(m.xz, m.yw, f.x); return mix(k.x, k.y, f.y);
}
float cloud(vec3 q) {                               // the same without any grid to see: two turned layers
  mat3 m = mat3(.36, .48, -.8, -.8, .6, 0., .48, .64, .6);
  return grain(m * q) * .6 + grain(m * m * q * 1.9 + 5.) * .4;
}
float line(float d, float w) { d /= w; return exp(-d * d); }
/* Height of muscles and bones under the skin, in cm: abdominals, ribs, collarbones, spine, shoulder blades, arms, thighs. */
float under(vec3 r) {
  float x = abs(r.x), y = r.y, h = 0., body_ = step(K.x, .5), frontal = smoothstep(2., 7., r.z) * body_, rear = smoothstep(0., -4., r.z) * body_;
  h -= .55 * line(x, .75) * line(y - 107.6, .95) * frontal;                             // navel
  h -= roll * body_ * (.2 * line(y - 107.2 - .014 * x * x - .25 * sin(r.x * .45 + 1.), .9) * smoothstep(.8, 2.2, x) * smoothstep(13., 3., x) * smoothstep(0., 5., r.z) + .09 * line(y - 109.6 - .4 * min(r.z + 2., 0.), 1.2) * smoothstep(10., 14., x) * smoothstep(5., 0., r.z));   // creases between rolls of fat
  float edge = 7.2 + .035 * (y - 98.) - .9 * smoothstep(110., 98., y), belly = smoothstep(95., 101., y) * smoothstep(128., 121., y);
  float inside = smoothstep(edge + .8, edge - 1., x);
  h -= relief.x * frontal * belly * (.32 * line(x, 1.1) + .34 * line(x - edge, 1.7) + inside * .2 * (line(y - 109.2 - .06 * x + .5 * sin(r.x * .5), 1.2) + line(y - 115.4 - .1 * x - .4 * sin(r.x * .6 + 1.), 1.2) + line(y - 121. - .12 * x, 1.4)));
  float ribs = (y - 121.) + .42 * x - .25 * (r.z - 8.);                                  // they run down towards the front
  h += relief.x * .10 * sin(ribs * 1.45) * smoothstep(9.5, 12.5, x) * smoothstep(110., 114., y) * smoothstep(126., 121., y) * smoothstep(-2., 3., r.z) * body_;
  h += relief.y * (.09 + .10 * grain(r * .16)) * sin((y + .35 * x * clamp(r.z / 7., -1., 1.)) * 1.6) * smoothstep(4., 11., x) * smoothstep(110., 115., y) * smoothstep(138., 128., y) * body_;
  h += relief.y * .35 * frontal * line(y - 119. + .95 * (x - 3.), 1.6) * smoothstep(1., 3., x) * smoothstep(14., 11., x);   // edge of the ribs
  float bone = max(relief.y, .45 * relief.x);
  h += bone * .5 * line(y - 146. - .13 * x, 1.1) * smoothstep(1.5, 3.5, x) * smoothstep(19., 15., x) * step(0., r.z);
  h -= bone * .5 * line(y - 149.2 - .13 * x, 1.7) * smoothstep(3., 6., x) * smoothstep(15., 11., x) * step(0., r.z);
  h += rear * line(x, .8) * smoothstep(96., 102., y) * smoothstep(150., 144., y) * (relief.y * (.16 + .09 * sin(y * 1.6)) - .4 * relief.x);
  h += rear * bone * .55 * (line(x - 7.5 - .12 * (y - 124.), 1.3) * smoothstep(121., 125., y) * smoothstep(141., 136., y));
  h += relief.y * .5 * smoothstep(1., 7., r.z) * line(y - 99.5 - .55 * (x - 13.), 1.2) * smoothstep(9., 12., x) * body_;             // hip bone
  h -= relief.z * .2 * line(y - 127. + 1.1 * sqrt((r.z - 1.) * (r.z - 1.) + 6.), 2.4) * smoothstep(.45, .8, K.x) * smoothstep(118., 122., y);    // under the shoulder muscle
  float arm_ = smoothstep(.5, .9, K.x), across = x - 22.6 - .42 * (128.5 - y);                      // biceps and triceps
  h -= relief.z * arm_ * .27 * line(r.z + .3 - .06 * (128. - y), 1.6) * smoothstep(114., 119., y) * smoothstep(136., 130., y);
  float shoe = smoothstep(-1.5, -4., r.z) * smoothstep(113., 116., y);                                                          // the triceps, like a horseshoe
  h += relief.z * arm_ * .55 * shoe * line(sqrt(across * across + (y - 121.) * (y - 121.) * step(121., y) * .35) - 2.7, 1.3) * smoothstep(134., 128., y);
  h -= relief.z * arm_ * .13 * line(r.z - 1.5 - .12 * (112. - y), 1.2) * smoothstep(96., 101., y) * smoothstep(114., 109., y);
  float leg = smoothstep(57., 62., y) * smoothstep(90., 80., y) * step(K.x, .5) * smoothstep(1., 7., r.z);
  h -= relief.w * .16 * leg * (line(x - 12.5 - .12 * (70. - y), 1.8) + line(x - 17.5 - .1 * (70. - y), 1.8));
  return h;
}
float near(vec3 at, float size) { vec3 d = (vec3(abs(R.x), R.yz) - at) / size; return exp(-dot(d, d)); }
void main() {
  bool isEye = K.x > 1.5 && K.x < 2.5, knot = K.x > 2.5;
  if (flat_.a > 1.5 && (K.x > .15 || R.y > joint.y - 15.)) discard;   // the line behind an arm starts under the armpit
  if (flat_.a > 0.) { gl_FragColor = vec4(flat_.rgb, 1.); return; }
  vec3 n = normalize(N);
  float calm_ = calm * step(K.x, .5) * smoothstep(135., 142., R.y) * smoothstep(156., 151.5, R.y) * smoothstep(-3., 2., R.z) * smoothstep(17., 10., abs(R.x));
  if (calm_ > 0.) {                               // a soft neck: light falls on it as on one even round form, without the cords and hollows
    float turn_ = clamp(R.x / 15., -1., 1.), up_ = .1 + .25 * line(R.y - 144., 5.); vec3 even = normalize(vec3(sin(turn_), up_, cos(turn_)));
    n = normalize(mix(n, vec3(even.x * view.x + even.z * view.y, even.y, even.z * view.x - even.x * view.y), .85 * calm_));
  }
  float legs = 68.2 - 3. * woman, seam = seat > 0. ? 1.3 : 2., waistband = 97. + 3. * woman, hemTop = 9.;          // where the shorts end
  if (seat > 0.) { float q = abs(O.x) - 9.; legs = 82.2 - 5.4 * woman - max(0., 1.6 - .025 * q * q) * smoothstep(6., -6., O.z); }
  float shorts = smoothstep(legs, legs + .5, O.y) * (1. - smoothstep(waistband, waistband + .5, O.y)) * step(K.x, .5);
  if (woman > 0.) {                               // a sports top: a band under the bust, a round neckline and two wide straps
    float w = abs(O.x), deep = mix(10.5, 15.5, smoothstep(-3., 3., O.z)), high = clamp((O.y - 131.) / 14., 0., 1.);
    float neckline = (length(vec2(w / 8.3, min(0., O.y - 150.) / deep)) - 1.) * 8., armhole = 12.3 + 6. * (1. - high) * (1. - high) - w + 9. * step(O.y, 131.);
    hemTop = min(min(min(O.y - 119., neckline), armhole), 154. - O.y);
    if (joint.w > .5) hemTop = min(min(O.y - 119., neckline), 154. - O.y);           // without the arm, the top closes over the shoulder
    shorts = max(shorts, smoothstep(-.15, .15, hemTop) * step(K.x, .5 + joint.w));
  }
  vec3 c = mix(skin, cloth, shorts);
  if (woman > 0. && look != 1.) {                 // hair as a darker cap and knot, without skin or strands
    float back = eye.z - R.z, line_ = eye.y + 6.4 - .05 * R.x * R.x * smoothstep(9., 3., back) - 2.3 * smoothstep(1.5, 7.5, back) - 2.3 * smoothstep(4.5, 7.5, back) - 5. * smoothstep(10.5, 15., back);
    float ear = smoothstep(7.5, 8., abs(R.x)) * smoothstep(eye.y + 3., eye.y + 1.8, R.y) * smoothstep(5.2, 6.2, back) * smoothstep(13.6, 12.6, back);
    c *= 1. - .38 * (knot ? 1. : smoothstep(-.3, .3, R.y - line_) * (1. - ear) * step(eye.y - 6., R.y));
  }
  if (look > 1.5) {                               // flat drawing with one shadow tone
    gl_FragColor = vec4(c * (dot(n, normalize(vec3(-.5, .35, .8))) > .3 ? 1. : .86), 1.); return;
  }
  float open = K.y, sky = .5 + .5 * n.y, edge = pow(1. - max(n.z, 0.), 3.);
  float key = dot(n, normalize(vec3(-.55, .6, .6))), fill = max(dot(n, normalize(vec3(.9, .1, .35))), 0.);
  float shine = pow(max(dot(n, normalize(vec3(-.3, .35, 1.))), 0.), 24.);
  if (knot) { shorts = 0.; }
  if (look < .5) {                                // mannequin
    vec3 light = vec3(.30, .33, .40) + vec3(.74, .72, .68) * max(key, 0.) + vec3(.12, .15, .2) * fill + .10 * sky;
    gl_FragColor = vec4(c * light * (1. - .38 * edge) * mix(.72, 1.06, open) + .05 * shine, 1.); return;
  }
  // Realistic: skin that lets some light through, short hair, brows, lips and eyes.
  if (!isEye) {                                   // lean the surface where muscles, bones and pores make it uneven
    float here = under(R), s = .25; vec3 g = vec3(under(R + vec3(s, 0., 0.)), under(R + vec3(0., s, 0.)), under(R + vec3(0., 0., s))) - here; g /= s;
    float pore = grain(R * 6.); g += .05 * (vec3(grain(R * 6. + vec3(.3, 0., 0.)), grain(R * 6. + vec3(0., .3, 0.)), grain(R * 6. + vec3(0., 0., .3))) - pore) / .3 * (1. - shorts);
    g *= mix(1., .35, shorts);
    g = vec3(g.x * view.x + g.z * view.y, g.y, g.z * view.x - g.x * view.y); g -= dot(g, n) * n;
    float size = length(g); n = normalize(n - g * min(1., 1.1 / max(size, .001)));
    float between = seat * step(K.x, .5) * smoothstep(0., 4., R.z) * line(R.x, 6.) * smoothstep(75., 82., R.y) * smoothstep(94., 90., R.y);
    if (seat > 0.) {                              // cloth softens the shade under the seat, and spans the cleft instead of following it
      vec3 across = vec3(view.x, 0., -view.y);
      n -= across * dot(n, across) * .65 * seat * shorts * smoothstep(0., -4., R.z) * line(R.x, 2.6) * smoothstep(85., 89., R.y);
      n -= across * dot(n, across) * .85 * between;                             // and between the thighs in front
      n = normalize(vec3(n.x, n.y * (1. - .45 * seat * shorts), n.z));
    }
    key = dot(n, normalize(vec3(-.55, .6, .6)));
    open *= clamp(1. + .35 * here, .7, 1.1);
    float trunk_ = step(K.x, .5);                 // shade under the hanging belly and under the seat
    float a_ = abs(R.x);
    open *= 1. - trunk_ * min(.5, .45 * roll) * line(R.y - 96.4, 2.) * smoothstep(-6., 3., R.z);
    open *= 1. - trunk_ * min(.3, .22 * roll) * (line(R.y - 107.2 - .014 * a_ * a_ - .25 * sin(R.x * .45 + 1.), .55) * smoothstep(.8, 2.2, a_) * smoothstep(13., 3., a_) * smoothstep(0., 5., R.z) + .6 * line(R.y - 109.6 - .4 * min(R.z + 2., 0.), .6) * smoothstep(10., 14., a_) * smoothstep(5., 0., R.z));
    open = mix(open, max(open, .82 + .1 * seat), shorts * smoothstep(0., -5., R.z));   // cloth stretches between the buttocks, so little shade gathers there
    open = mix(open, max(open, .8), between);
    float under_ = 90.9 - 6.6 * sqrt(max(.02, 1. - pow(max(a_ - 6.4, 0.) / 10.6, 2.))) - 1.5 * seat;       // the fold under the seat rises outwards
    open *= 1. - trunk_ * min(.5, .02 + .3 * roll + .06 * seat) * line(R.y - under_, .9 + 1.2 * seat) * smoothstep(.5, 2.5, a_) * smoothstep(14., 8., a_) * smoothstep(0., -4., R.z);
    open *= 1. - seat * trunk_ * (.16 * line(R.x, 1.) + .3 * line(R.x, 1.6) * smoothstep(91., 86., R.y)) * smoothstep(81., 85., R.y) * smoothstep(96., 92., R.y) * smoothstep(0., -4., R.z);   // between its two halves
  }
  open = mix(open, max(open, .8), calm_);
  open = mix(open, max(open, .55), smoothstep(150., 155., R.y));
  float x = abs(R.x);
  vec2 e = vec2(x - eye.x, R.y - eye.y);
  float front = step(eye.z - 3.5, R.z);
  float back = eye.z - R.z;                         // forehead 0, back of the head about 18
  float hairline = eye.y + 5.9 - .05 * x * x * smoothstep(9., 3., back) + woman * (.5 + 2.3 * smoothstep(4.5, 7.5, back) * smoothstep(12., 7.5, back) - 2.3 * smoothstep(1.5, 7.5, back)) + .5 * grain(R * 1.1) + .35 * grain(R * 4.) - 4.6 * smoothstep(4.5, 7.5, back) - 5. * smoothstep(10.5, 15., back);
  float ear = smoothstep(7.5, 8., x) * smoothstep(eye.y + 3., eye.y + 1.8, R.y) * smoothstep(eye.y - 7.5, eye.y - 6., R.y) * smoothstep(5.2, 6.2, back) * smoothstep(13.6, 12.6, back);
  float hair = knot ? 1. : smoothstep(-.8, .8, R.y - hairline) * (1. - ear) * step(eye.y - 6., R.y);
  // A woman's hair is combed back to the knot: strands run from the forehead around it.
  vec3 to = O - vec3(0., 169.5, eye.z - 20.); float strand = atan(to.x, to.y + .01) * 34., combed = knot ? grain(vec3(atan(to.x, to.y + .01) * 3. + length(to.xy) * 2.6, length(to.xy) * .8, 0.)) : .6 * grain(vec3(strand, to.z * .12, 2.)) + .4 * grain(vec3(strand * 2.6, to.z * .2, 5.));
  float brow = front * smoothstep(.42 - .12 * woman, .2 - .08 * woman, abs(e.y - 1.5 - .15 * woman - .1 * e.x + .05 * e.x * e.x)) * smoothstep(2.3, 1.7, abs(e.x - .1));
  float lips = front * smoothstep(.75, .45, abs(R.y - eye.y + 7.05)) * smoothstep(2.5, 1.9, x);
  c = mix(c, c * mix(vec3(.90, .62, .60), vec3(.92, .52, .54), woman), lips * .7);
  float bare = (1. - shorts) * (isEye ? 0. : 1.), foldy = 0.;
  if (bare > 0.) {
    // Skin is never one colour: slow patches, fine mottling, and more blood where it is thin or used.
    float patchy = cloud(R * .13), fine = grain(R * 1.3) * .5 + grain(R * 3.1 + 3.) * .5;
    float blood = .8 * near(vec3(15., 48., 6.), 5.5) + .55 * smoothstep(12., 0., R.y) + .9 * smoothstep(.55, 1., K.x) * smoothstep(100., 86., R.y)
      + .8 * near(vec3(eye.x + 1.6, eye.y - 4., eye.z - 1.), 2.6) + .8 * near(vec3(0., eye.y - 3.4, eye.z + 1.5), 1.6) + .7 * ear;
    c *= mix(vec3(1.05, .965, .93), vec3(.965, 1.02, 1.05), patchy);
    c *= 1. - .10 * (fine - .5);
    c *= mix(vec3(1.), vec3(1.02, .87, .84), clamp(blood, 0., 1.) * .5);
    c *= mix(vec3(1.), vec3(.97, .93, .90), .5 * smoothstep(118., 150., R.y) * smoothstep(-.2, .8, n.y));   // sun on the shoulders
    vec2 o = vec2(x - nipple.x, R.y - nipple.y); float r = length(o * vec2(1., 1.12)) + .25 * (grain(R * 2.5) - .5);
    float breast = step(0., R.z) * step(K.x, .5) * (1. - woman);
    c = mix(c, c * vec3(.80, .60, .55), breast * smoothstep(1.6, .8, r) * .7);
    c = mix(c, c * vec3(.86, .74, .70), breast * smoothstep(.55, .25, r) * .7);
    c = mix(c, c * vec3(.90, .90, .92), front * smoothstep(eye.y - 5., eye.y - 7.5, R.y) * smoothstep(eye.y - 13., eye.y - 10.5, R.y) * .55 * (1. - lips) * (1. - woman));   // beard shadow
    foldy = fine - .5;
  } else if (!isEye) {
    float belt = waistband - 2.7, band = smoothstep(belt, belt + .2, O.y) * step(O.y, 110.) + step(110., O.y) * smoothstep(2.6, 2.4, O.y - 119.), hem = smoothstep(legs + seam + .1, legs + seam - .1, O.y);
    c *= 1. + .05 * (grain(R * vec3(3., 9., 3.)) - .5) + .10 * band - .10 * smoothstep(.25, .0, min(abs(O.y - belt), woman > 0. ? abs(O.y - 121.5) : 9.)) - .12 * smoothstep(.22, .0, abs(O.y - legs - seam)) + .03 * hem;
  }
  c = mix(c, vec3(.16, .12, .10) * mix(.85 + .4 * noise(R * vec3(9., 2.5, 9.)), .7 + 1.1 * combed, woman), max(hair * .88, brow * .75));
  if (isEye) {                                    // both eyes get the same light, or one iris looks darker and turned away
    float r = length(vec2(abs(O.x), O.y) - gaze);
    c = mix(mix(vec3(.03), vec3(.30, .20, .13) * (.75 + .5 * smoothstep(.2, .5, r)), smoothstep(.21, .25, r)), vec3(.80, .78, .77), smoothstep(.56, .62, r));
    key = .55; fill = sky = .3; edge = 0.; open = .85 * mix(.7, 1., smoothstep(gaze.y + .5, gaze.y + .1, O.y));
    shine = .9 * smoothstep(.09, .05, length(O.xy - vec2(sign(O.x) * gaze.x - .13, gaze.y + .15)));
  }
  // Light goes a little way into skin: red reaches furthest round the edge of the shadow.
  vec3 wrap = bare * vec3(.42, .25, .20), lit = clamp((vec3(key) + wrap) / (1. + wrap), 0., 1.); lit = lit * lit * (1.4 - .4 * lit);
  vec3 light = vec3(.38, .36, .37) * mix(.34, 1.1, open) + vec3(.86, .83, .79) * lit * mix(.5, 1., open) + vec3(.15, .17, .21) * fill * open + vec3(.09, .10, .12) * sky * open;
  light += bare * vec3(.07, .015, .012) * (1. - open) + shorts * vec3(.24, .25, .27) * max(n.z, 0.) * open;
  vec3 h1 = normalize(vec3(-.55, .6, .6) + vec3(0., 0., 1.)), h2 = normalize(vec3(.9, .1, .35) + vec3(0., 0., 1.));
  float gloss = (.75 + 1.4 * foldy) * (.035 * pow(max(dot(n, h1), 0.), 12.) + .07 * pow(max(dot(n, h1), 0.), 55.) + .05 * pow(max(dot(n, h2), 0.), 20.));
  float rim = .10 * edge * (.4 + .6 * sky) * open;
  vec3 col = c * light * (1. - .22 * edge) + bare * (1. - hair) * (gloss + rim * vec3(1., .86, .78)) + (isEye ? .5 * shine : 0.);
  gl_FragColor = vec4(col, 1.);
}`;

const rgb = name => {
  const c = getComputedStyle(document.documentElement).getPropertyValue(name).trim(), h = c.length === 4 ? c.replace(/[^#]/g, "$&$&") : c;
  return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
};

export function makeRenderer(canvas, body) {
  const gl = canvas.getContext("webgl", { stencil: true, antialias: true, alpha: true });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const sh = gl.createShader(type); gl.shaderSource(sh, text); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    gl.attachShader(program, sh);
  }
  gl.linkProgram(program); gl.useProgram(program);
  const at = n => gl.getUniformLocation(program, n), U = { view: at("view"), grow: at("grow"), flat: at("flat_"), skin: at("skin"), cloth: at("cloth"), eye: at("eye"), gaze: at("gaze"), nipple: at("nipple"), look: at("look"), relief: at("relief"), roll: at("roll"), seat: at("seat"), woman: at("woman"), calm: at("calm"), joint: at("joint") };
  const buffer = (data, use = gl.STATIC_DRAW, kind = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, data, use); return b; };
  const rest = buffer(body.rest), own = body.own ? buffer(body.own) : rest, kind = buffer(body.kind);
  const triangles = buffer(body.index, gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER);
  const now = { p: buffer(body.rest, gl.DYNAMIC_DRAW), n: buffer(body.rest, gl.DYNAMIC_DRAW) }, old = { p: buffer(body.rest), n: buffer(body.rest) }, tape = buffer(new Float32Array(3), gl.DYNAMIC_DRAW);
  const use = (name, b, size) => { const l = gl.getAttribLocation(program, name); if (l < 0) return; if (!b) { gl.disableVertexAttribArray(l); gl.vertexAttrib3f(l, 0, 0, 0); return; } gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0); };
  const set = (o, coarse) => { const p = body.skin(coarse); gl.bindBuffer(gl.ARRAY_BUFFER, o.p); gl.bufferData(gl.ARRAY_BUFFER, p, gl.DYNAMIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, o.n); gl.bufferData(gl.ARRAY_BUFFER, body.normals(p), gl.DYNAMIC_DRAW); };
  const mesh = o => { use("p", o.p, 3); use("n", o.n, 3); use("rest", rest, 3); use("own", own, 3); use("kind", kind, 2); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triangles); gl.drawElements(gl.TRIANGLES, body.index.length, gl.UNSIGNED_SHORT, 0); };

  return {
    shape: p => set(now, p), other: p => set(old, p),
    /* views: [{ turn, x }] with x the middle in px; rings: [{ loop, on, site }]; style: 0 mannequin, 1 realistic, 2 flat. */
    draw({ W, H, k }, views, rings, outline, style, relief = [0, 0, 0, 0]) {
      const d = Math.min(3, devicePixelRatio || 1);
      if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
      canvas.style.width = W + "px"; canvas.style.height = H + "px";
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.clearStencil(0); gl.stencilMask(255);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      const [skin, cloth] = [["--skin", "--cloth"], ["--tone", "--cloth"], ["--flat", "--flat2"]][style].map(rgb);
      gl.uniform3fv(U.skin, skin); gl.uniform3fv(U.cloth, cloth); gl.uniform3fv(U.eye, body.eye); gl.uniform2fv(U.gaze, body.gaze); gl.uniform3fv(U.nipple, body.nipple); gl.uniform4fv(U.relief, relief.slice(0, 4)); gl.uniform1f(U.roll, relief[4] || 0); gl.uniform1f(U.seat, relief[5] || 0); gl.uniform1f(U.woman, body.woman ? 1 : 0); gl.uniform1f(U.calm, relief[6] || 0);
      for (const { turn, x, bare } of views) {
        const shift = 2 * x / W - 1;
        gl.enable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST);
        gl.uniform4f(U.view, Math.cos(turn), Math.sin(turn), 2 * k / W, 2 * k / H);
        gl.uniform3f(U.grow, 0, 0, shift); gl.uniform4f(U.flat, 0, 0, 0, 0); gl.uniform1f(U.look, style); gl.uniform4f(U.joint, ...body.joint, bare ? 1 : 0);
        mesh(now);
        for (const { loop, on, site } of rings) {
          if (bare && site.startsWith("arm")) continue;
          const h = .4 + .45 * on, out = [], cx = loop.reduce((t, q) => t + q[0], 0) / loop.length, cz = loop.reduce((t, q) => t + q[2], 0) / loop.length;
          for (let i = 0; i <= loop.length; i++) {
            const [px, y, z] = loop[i % loop.length], l = Math.hypot(px - cx, z - cz) || 1, g = 1 + .45 / l;
            out.push(cx + (px - cx) * g, y - h, cz + (z - cz) * g, cx + (px - cx) * g, y + h, cz + (z - cz) * g);
          }
          gl.bindBuffer(gl.ARRAY_BUFFER, tape); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out), gl.DYNAMIC_DRAW);
          for (const n of ["n", "rest", "kind"]) use(n, null);
          use("p", tape, 3);
          const lit = rgb(style === 2 ? "--ink" : "--s1"), plain = rgb("--tape");
          gl.uniform4f(U.flat, ...plain.map((v, c) => v + (lit[c] - v) * on), 1);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, out.length / 3);
        }
        if (outline) {
          gl.disable(gl.DEPTH_TEST); gl.enable(gl.STENCIL_TEST);
          gl.stencilFunc(gl.ALWAYS, 1, 255); gl.stencilOp(gl.REPLACE, gl.REPLACE, gl.REPLACE); gl.colorMask(false, false, false, false);
          mesh(old);
          gl.colorMask(true, true, true, true); gl.stencilFunc(gl.NOTEQUAL, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
          gl.uniform4f(U.flat, ...rgb("--s2"), 1); gl.uniform3f(U.grow, 4 / W, 4 / H, shift);
          mesh(old);
          if (!bare) {                              // and where an arm hides the trunk: the outline of the body without its arms
            gl.uniform4f(U.joint, ...body.joint, 1); gl.uniform3f(U.grow, 0, 0, shift); gl.uniform4f(U.flat, 0, 0, 0, 1);
            gl.stencilFunc(gl.ALWAYS, 3, 255); gl.stencilOp(gl.REPLACE, gl.REPLACE, gl.REPLACE); gl.colorMask(false, false, false, false);
            mesh(old);
            gl.colorMask(true, true, true, true); gl.stencilFunc(gl.EQUAL, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
            gl.uniform4f(U.flat, ...rgb("--s2"), 2); gl.uniform3f(U.grow, 4 / W, 4 / H, shift);
            mesh(old);
          }
        }
      }
    },
  };
}
