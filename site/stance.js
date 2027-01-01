/* The Realistic model: the body of the Mannequin standing the way people do, before the tape is fitted.
   The tape gives the length around a level, not how it divides between width and depth. Here the seat and the
   belly get more depth and less width, the back its curves, the shoulders their slope, and the limbs hang.
   Left and right stay equal. All of it is a drawing choice, checked by eye. */
const step = (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bell = (y, at, down, up) => Math.exp(-(((y - at) / (y < at ? down : up)) ** 2));

/* A smooth line through [height, value] points. */
function curve(points) {
  const n = points.length, slope = points.map((q, i) => {
    if (!i || i === n - 1) return 0;
    const a = (q[1] - points[i - 1][1]) / (q[0] - points[i - 1][0]), b = (points[i + 1][1] - q[1]) / (points[i + 1][0] - q[0]);
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  });
  return y => {
    if (y <= points[0][0]) return points[0][1];
    if (y >= points[n - 1][0]) return points[n - 1][1];
    let i = 0; while (y > points[i + 1][0]) i++;
    const [x0, v0] = points[i], [x1, v1] = points[i + 1], h = x1 - x0, t = (y - x0) / h, u = 1 - t;
    return v0 * (1 + 2 * t) * u * u + slope[i] * h * t * u * u + v1 * t * t * (3 - 2 * t) - slope[i + 1] * h * t * t * u;
  };
}
const SPINE = curve([[60, 0], [86, .3], [106, -.6], [126, -.2], [146, -.2], [156, 0]]);       // forward, cm: hollow of the back, round of the shoulders
const SHORT = .06, CLOSE = 1.5, BEND = .36, THUMB = .38;   // fingers: share of the spread taken away, bend, and turn of the thumb, in radians
/* WIDTH: share of the width that stays. The others in cm. LOW: how much the fork goes down. SEAT and OUT: how much the seat gains
   behind and beside. ABOVE: how much flatter it is over the seat. FRONT: how much fuller low on the belly. LONG: one long curve from under the chest, while the back stays.
   SLOPE: how much the shoulders drop.
   The woman's body has rounder hips and a lower fork from the start. */
const MAN = { LOW: 4.8, SEAT: 3.5, OUT: .8, ABOVE: 1.2, FRONT: 2.5, LONG: 2, SLOPE: .3, WIDTH: curve([[74, .98], [86, .97], [95, 1], [102, .935], [107, .955], [113, .985], [122, 1]]) };
const WOMAN = { LOW: .8, SEAT: 1.3, OUT: .3, ABOVE: .2, FRONT: .8, LONG: 0, SLOPE: 1.5, WIDTH: curve([[88, 1], [100, .97], [114, .93], [124, .975], [130, 1]]) };

/* The model's fingers are stretched and spread. This closes them and bends them a little, as a change of each point. */
function relaxed(rest, arm, elbow) {
  const out = new Float32Array(rest.length), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = v => { const l = Math.hypot(...v); return v.map(c => c / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const points = [];                                // of both hands, from the elbow; the right one is mirrored
  for (let i = 0; i < arm.length; i++) if (arm[i] > 250 && rest[i * 3 + 1] < elbow[1]) points.push([i, [Math.abs(rest[i * 3]) - elbow[0], rest[i * 3 + 1] - elbow[1], rest[i * 3 + 2] - elbow[2]]]);
  const tip = points.reduce((a, b) => Math.hypot(...b[1]) > Math.hypot(...a[1]) ? b : a)[1], long = Math.hypot(...tip), f = unit(tip);
  const fingers = points.map(q => q[1]).filter(v => dot(v, f) > long - 7);
  // The direction across the fingers: where these points spread most, square to their length.
  const u = unit(cross(f, [0, 0, 1])), v = cross(f, u), mean = [u, v].map(e => fingers.reduce((t, q) => t + dot(q, e), 0) / fingers.length);
  let uu = 0, uv = 0, vv = 0;
  for (const q of fingers) { const a = dot(q, u) - mean[0], b = dot(q, v) - mean[1]; uu += a * a; uv += a * b; vv += b * b; }
  const turn = Math.atan2(2 * uv, uu - vv) / 2, across = u.map((c, k) => c * Math.cos(turn) + v[k] * Math.sin(turn)), palm = cross(f, across), middle = mean[0] * Math.cos(turn) + mean[1] * Math.sin(turn);
  const root = long - 19, fan = q => Math.atan2(dot(q, across) - middle, dot(q, f) - root);
  // Four fingers: cut the fan at its three widest gaps, and draw the axis of each.
  const fans = fingers.map(fan).sort((a, b) => a - b), gaps = fans.slice(1).map((a, i) => [a - fans[i], (a + fans[i]) / 2]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(g => g[1]).sort((a, b) => a - b);
  const axes = [0, 1, 2, 3].map(k => {
    const own = fingers.filter(q => gaps.filter(g => fan(q) > g).length === k), n = own.length, s0 = own.reduce((t, q) => t + dot(q, f), 0) / n, w0 = own.reduce((t, q) => t + dot(q, across), 0) / n;
    let sw = 0, ss = 0; for (const q of own) { const d = dot(q, f) - s0; sw += d * (dot(q, across) - w0); ss += d * d; }
    const slope = sw / ss, tip = Math.max(...own.map(q => dot(q, f)));
    return { slope, at: s => w0 + slope * (s - s0), knuckle: tip - 7.6 * (tip - long + 17) / 17 };
  });
  const straight = (axes[1].slope + axes[2].slope) / 2;
  for (const [i, q] of points) {
    const s = dot(q, f), w = dot(q, across);
    // The thumb turns about its root towards the fingers.
    const u = s - long + 16, o = w - middle - 4.2, thumb = step(.84 * u + .54 * o, .5, 4) * step(o - .35 * u, -.9, .6);
    if (thumb) {
      const by = -THUMB * thumb, l = u * Math.cos(by) - o * Math.sin(by), v = u * Math.sin(by) + o * Math.cos(by);
      for (let c = 0; c < 3; c++) out[i * 3 + c] = (f[c] * (l - u) + across[c] * (v - o)) * (c || rest[i * 3] > 0 ? 1 : -1);
      if (thumb > .5) continue;
    }
    if (s < long - 11) continue;
    const { slope, at, knuckle } = axes.reduce((a, b) => Math.abs(w - b.at(s)) < Math.abs(w - a.at(s)) ? b : a);
    if (Math.abs(w - at(s)) > 1.6) continue;         // the thumb
    const by = (Math.atan(straight) - Math.atan(slope)) * CLOSE * step(s, knuckle - .8, knuckle + .8), l = s - knuckle, v = w - at(knuckle);
    const l1 = l * Math.cos(by) - v * Math.sin(by), v1 = l * Math.sin(by) + v * Math.cos(by);
    const bend = BEND * step(l1, 0, 9), l2 = l1 * Math.cos(bend), drop = l1 > 0 ? l1 * Math.sin(bend) : 0;
    for (let c = 0; c < 3; c++) out[i * 3 + c] += (f[c] * (l2 - l) + across[c] * (v1 - v) + palm[c] * drop) * (c || rest[i * 3] > 0 ? 1 : -1);
  }
  return out;
}

/* A large thigh is full down to the knee, and not only at its top. thigh: how much larger it is than about 62 cm, as a
   logarithm; full: the same against the hips. Gives the change of width and depth at each height. */
const taper = (y, thigh, full) => Math.max(.4 * thigh, .5 * full) * bell(y, 61, 10, 8) - .5 * thigh * bell(y, 83, 7, 4);

/* The same for the model with its legs apart, where the tape is about 2 cm lower on the leg. */
export function taperLegs(p, rest, arm, { thigh, full }) {
  if (thigh || full) for (let i = 0; i < arm.length; i++) {
    const j = i * 3, y = rest[j + 1], side = rest[j] < 0 ? -1 : 1, more = (1 - arm[i] / 255) * taper(y + 2, thigh, full);
    if (more) { p[j] += (rest[j] - side * (11.5 + Math.max(0, 78 - y) * .1)) * more; p[j + 2] += (rest[j + 2] - 1) * more; }
  }
}

/* arm: 0 to 255, how much each point belongs to an arm. joint and elbow: of the left arm. */
export function makeStance(rest, arm, joint, elbow, guide = rest, woman = false) {
  const { WIDTH, LOW, SEAT, OUT, ABOVE, FRONT, LONG, SLOPE } = woman ? WOMAN : MAN;
  const count = arm.length;
  const turn = (p, i, by, c, a, b) => {              // around the point c, in the plane of the axes a and b
    const s = Math.sin(by), k = Math.cos(by), u = p[i + a] - c[a], v = p[i + b] - c[b];
    p[i + a] = c[a] + u * k - v * s; p[i + b] = c[b] + u * s + v * k;
  };
  const axis = [0, 1, 2].map(c => elbow[c] - joint[c]), long = Math.hypot(...axis);
  const hand = relaxed(rest, arm, elbow);
  /* belly and seat: how much of the rounder outline to draw, from 0 for a lean body to 1 and more.
     thigh and full: see taper. */
  return function stand(p, { belly = 1, seat = 1, thigh = 0, full = 0 } = {}) {
    for (let i = 0; i < count; i++) {
      const j = i * 3, place = arm[i] > 127 ? rest : guide, x = place[j], y = place[j + 1], z = place[j + 2], a = arm[i] / 255, trunk = 1 - a, side = x < 0 ? -1 : 1, ax = Math.abs(x);
      if (a > 0) {
        if (hand[j] || hand[j + 1] || hand[j + 2]) for (let c = 0; c < 3; c++) p[j + c] += hand[j + c];
        const c = [side * joint[0], joint[1], joint[2]], e = [side * elbow[0], elbow[1], elbow[2]];
        const along = ((ax - joint[0]) * axis[0] + (y - joint[1]) * axis[1] + (z - joint[2]) * axis[2]) / long;
        for (let k = 0; k < 3; k++) p[j + k] -= (k ? 1 : side) * axis[k] / long * SHORT * Math.max(0, along) * a;   // a little shorter
        turn(p, j, -.38 * step(along, long - 5, long + 5) * a, e, 2, 1);        // the elbow less bent
        turn(p, j, -side * .13 * a, c, 0, 1);       // the arm closer to the body
      }
      if (woman) p[j] -= side * 1.2 * (a + trunk * step(ax, 12, 20) * step(y, 118, 136));      // narrower shoulders, the arms go with them
      // The trunk: depth, width and curves. The arms follow their shoulder.
      const front = step(z, -1, 7), back = step(z, 1, -6), middle = Math.exp(-((ax / 15) ** 4));
      p[j] *= 1 + (WIDTH(y) - 1) * trunk;
      p[j + 2] += trunk * SPINE(y) + a * SPINE(joint[1]);
      p[j + 2] += trunk * front * middle * belly * 1.1 * bell(y, 103, 8, 13) + trunk * front * middle * FRONT * Math.min(1, 1.7 * belly - .7) * bell(y, 88, 12, 9) + trunk * (front - .2 * back) * middle * LONG * Math.min(1, belly) * bell(y, 110, 11, 12);
      const far = ((ax - 7.2) / (ax < 7.2 ? 15 : 10)) ** 2 + ((y - 88.8) / (y < 88.8 ? 7.3 : 10.5)) ** 2;       // each half of the seat is a ball
      p[j + 2] -= trunk * step(z, 2, -3) * seat * SEAT * Math.max(0, 1 - far) ** 1.4;
      p[j] += side * trunk * seat * OUT * bell(y, 86, 5, 6) * step(ax, 8, 15);        // and the hips curve out beside it
      p[j + 2] += trunk * back * ABOVE * bell(y, 100, 5, 7);                      // flatter above it
      p[j + 2] += trunk * middle * (front * 1.3 * bell(y, 124, 9, 9) - back * 1.3 * bell(y, 116, 8, 13));   // a deeper rib cage
      p[j + 1] -= SLOPE * (a + trunk * step(ax, 7, 21) * step(y, 124, 140));       // shoulders slope
      p[j + 2] += trunk * (2 * step(z, -5, 5) - 1) * 1.1 * bell(y, 70, 16, 8) * step(ax, 1, 5);     // thighs deeper than wide
      const slim = .035 * trunk * bell(y, 73, 10, 8);                           // the thigh tapers from under the seat
      p[j] -= side * (ax - 9 - Math.max(0, 88 - y) * .2) * slim; p[j + 2] -= z * slim;
      if (thigh || full) {
        const more = trunk * taper(rest[j + 1], thigh, full);
        p[j] += side * (ax - 9 - Math.max(0, 88 - y) * .2) * more; p[j + 2] += (z - 2) * more;
      }
      // The legs come together: moved across, not turned, so that the feet stay flat.
      const leg = trunk * Math.max(0, 91 - Math.max(y, 7)), way = leg * leg / (leg + 3) * .115 * step(ax, 0, 3);
      if (way) p[j] = side * Math.max(.12, side * p[j] - way) * (1 - .4 * step(ax, 11, 3) * bell(y, 78, 14, 7));
      // The fork, and the level where the thigh is measured, are lower than in the model. The seat ends above that level.
      p[j + 1] -= trunk * LOW * bell(y, 84, 13, 6);
    }
    return p;
  };
}

/* After the tape: relaxed thighs touch under the fork, then part in a narrow V down to the knees. Each leg moves as
   a whole at each height, so its girth stays. */
const APART = curve([[46, 3.4], [56, 2.8], [66, 1], [73, -.35], [90, -.35]]);    // half the space between the legs, cm
export function closeLegs(p, arm, model, grown = 0) {
  const FROM = 44, SIZE = 42, n = arm.length, near = new Float32Array(SIZE).fill(99), move = new Float32Array(SIZE);
  for (let i = 0; i < n; i++) { const b = Math.floor(p[i * 3 + 1]) - FROM; if (arm[i] < 20) for (let k = Math.max(0, b - 1); k <= Math.min(SIZE - 1, b + 1); k++) near[k] = Math.min(near[k], Math.abs(p[i * 3])); }
  for (let k = 0; k < SIZE; k++) move[k] = Math.max(-1.5, Math.min(2.5, near[k] - APART(k + FROM + .5)));
  const soft = Array.from(move, (_, k) => { let t = 0, w = 0; for (let d = -5; d <= 5; d++) { const q = move[Math.max(0, Math.min(SIZE - 1, k + d))], g = Math.exp(-d * d / 9); t += q * g; w += g; } return t / w; });
  for (let i = 0; i < n; i++) {
    const j = i * 3, y = p[j + 1], ax = Math.abs(p[j]);
    if (arm[i] > 20 || y > 86) continue;
    const h = Math.max(0, Math.min(SIZE - 1.001, y - .5 - FROM)), b = Math.floor(h), by = (soft[b] + (soft[b + 1] - soft[b]) * (h - b)) * step(y, 86, 80) * step(y, 8, 44);
    const rest = 1.3 * step(ax - by, 3.2, .8) * step(y, 84, 82) * step(y, 72, 77);     // the last of the opening under the fork, filled from the inside
    p[j] -= Math.sign(p[j]) * Math.min(by + rest, ax) * step(ax, 0, .3);
  }
  flatten(p, arm, model, grown);
}

/* The front of the shorts is one smooth surface: beside its middle line it takes the depth found a little further out. */
export function flatten(p, arm, model, grown = 0, much = 1) {
  const beside = [], n = arm.length;
  for (let i = 0; i < n; i++) {                     // very large thighs push the middle past itself: each side stays on its own
    const j = i * 3, x = model[j], ax = Math.abs(x);
    if (arm[i] < 20 && model[j + 2] > 3 && ax > .1 && ax < 6) p[j] = Math.sign(x) * Math.max(Math.sign(x) * p[j], .5 * much * ax * step(p[j + 1], 82, 88) * step(p[j + 1], 108, 102));
  }
  for (let i = 0; i < n; i++) { const [x, y, z] = p.subarray(i * 3, i * 3 + 3), ax = Math.abs(x); if (arm[i] < 20 && model[i * 3 + 2] > 3 && y > 80 && y < 108 && ax > 2.6 && ax < 4.8) beside.push([y, z]); }
  if (!beside.length) return;
  const depth = y => { let t = 0, w = 0, ty = 0, yy = 0, yz = 0; for (const [a, z] of beside) { const d = a - y, g = Math.exp(-d * d / 4); w += g; t += g * z; ty += g * d; yy += g * d * d; yz += g * d * z; } const m = ty / w, v = yy / w - m * m; return w > 1e-3 ? t / w - m * (yz / w - m * t / w) / Math.max(v, .5) : NaN; };   // a straight line through the points near this height; none where there are no points
  const top = 98 - 6 * step(grown, .04, .14);       // a belly that has grown hangs over the shorts: it keeps its own curve
  for (let i = 0; i < n; i++) {
    const j = i * 3, y = p[j + 1], z = p[j + 2], share = arm[i] < 20 && model[j + 2] > 3 ? step(Math.abs(p[j]), 4.8, 2.4) * step(y, 84, 89) * step(y, top + 6, top) * (1 - step(grown, .17, .27) * step(model[j + 1], 96, 99)) : 0;      // skin that hangs this low is still belly
    if (!share) continue;
    const by = depth(y) - z;
    if (by === by) p[j + 2] += much * share * Math.max(-6, Math.min(6, by));
  }
}

/* A large soft belly is round, and the shorts are stretched from it to the thighs: seen from the side, no hollow between them.
   The front is drawn as a map of depths, and at each distance from the middle its outline is replaced by the tightest one without hollows. */
export function drape(p, arm, model, much) {
  for (let i = 0; i < arm.length; i++) {            // rounder: more depth in front, the tape then takes it from the width
    const j = i * 3; if (arm[i] < 20 && model[j + 2] > 0) p[j + 2] += 5 * much * step(model[j + 2], 0, 6) * bell(p[j], 0, 15, 15) * bell(p[j + 1], 101, 11, 13);
  }
  tighten(p, arm, model, 80, 121, 20, (ax, y, z) => much * step(ax, 20, 11) * step(y, 80, 86) * step(y, 121, 114) * (.95 - .3 * step(y, 98, 106)) * step(z, 3, 6));
}

/* A man's large belly hangs over the shorts, so only its skin is made round: no hollow at the navel. */
export function round(p, arm, model, much) {
  tighten(p, arm, model, 88, 124, 20, (ax, y, z, own) => .85 * much * step(ax, 20, 11) * step(own, 97, 102) * step(y, 90, 95) * step(y, 124, 116) * step(z, 3, 6));
}

/* The same under the chin: fat fills the corner between chin and throat. */
export function fillThroat(p, arm, model, much) {
  tighten(p, arm, model, 141, 158, 9, (ax, y, z) => .55 * much * step(ax, 8, 2) * step(y, 141, 147) * step(y, 156.5, 153) * step(z, 4, 7));
}

/* Growing hips and thighs pull the two halves of the belly apart: no groove in the middle under the navel, the skin is stretched
   across it. At each height the points near the middle go out to a line pulled from side to side. */
export function spanMiddle(p, arm, model, much) {
  const LOW = 84, ROWS = 25, N = 19, STEP = .5, own = [];
  for (let i = 0; i < arm.length; i++) { const j = i * 3; if (arm[i] < 20 && model[j + 2] > 3 && Math.abs(p[j]) < 11 && p[j + 1] > LOW - 3 && p[j + 1] < LOW + ROWS + 2) own.push(j); }
  const map = Array.from({ length: ROWS }, (_, row) => {      // how far forward the skin is, every half cm from the middle, and how much is missing
    const sum = new Float64Array(N), all = new Float64Array(N);
    for (const j of own) {
      const v = p[j + 1] - LOW - row, x = Math.abs(p[j]);
      if (v > 2.5 || v < -2.5) continue;
      for (let k = Math.max(0, Math.ceil((x - 1.5) / STEP)); k <= Math.min(N - 1, (x + 1.5) / STEP); k++) { const g = Math.exp(-(((x - k * STEP) / .6) ** 2) - v * v); sum[k] += g * p[j + 2]; all[k] += g; }
    }
    const z = Array.from(sum, (t, k) => all[k] > 1e-4 ? t / all[k] : -99);
    let out = z.slice(), high = -99;
    for (let k = N - 1; k >= 0; k--) { high = Math.max(high, z[k]); out[k] = z[k] > -99 ? high - z[k] : 0; }      // the middle is never behind what is beside it
    return out;
  });
  for (const j of own) {
    const y = p[j + 1], x = Math.abs(p[j]), share = much * step(x, 9, 6) * step(y, 85, 89) * step(y, 108, 103);
    if (!share) continue;
    const u = Math.min(N - 1.001, x / STEP), v = Math.max(0, Math.min(ROWS - 1.001, y - LOW)), k = Math.floor(u), h = Math.floor(v), s = u - k, t = v - h;
    p[j + 2] += share * ((map[h][k] * (1 - s) + map[h][k + 1] * s) * (1 - t) + (map[h + 1][k] * (1 - s) + map[h + 1][k + 1] * s) * t);
  }
}

/* Fat fills the hollows beside the throat: at each height the front of the neck goes towards a line pulled around it. */
export function fillNeck(p, arm, model, much, WIDE = 15) {
  tighten(p, arm, model, 133, 150, 9, (ax, y, z) => .8 * much * step(ax, 8, 3) * step(y, 135, 139) * step(y, 149, 145) * step(z, 3, 6));      // the dent where the throat meets the chest
  const LOW = 141, ROWS = 17, STEP = 6, MID = 2.5, turn = (x, z) => Math.atan2(Math.abs(x), z - MID) * 180 / Math.PI, own = [];
  for (let i = 0; i < arm.length; i++) { const j = i * 3; if (arm[i] < 40 && p[j + 1] > LOW - 4 && p[j + 1] < LOW + ROWS + 3 && Math.hypot(p[j], p[j + 2] - MID) < WIDE) own.push([j, turn(p[j], p[j + 2]), Math.hypot(p[j], p[j + 2] - MID)]); }
  const N = 21, map = Array.from({ length: ROWS }, (_, row) => {      // how far the skin is, every 6 degrees from the front to 120
    const sum = new Float64Array(N), all = new Float64Array(N);
    for (const [j, a, r] of own) {
      const v = (p[j + 1] - LOW - row) / 1.2;
      if (v > 2.5 || v < -2.5) continue;
      for (let k = Math.max(0, Math.ceil((a - 13) / STEP)); k <= Math.min(N - 1, (a + 13) / STEP); k++) { const u = (a - k * STEP) / 5, g = Math.exp(-u * u - v * v); sum[k] += g * r; all[k] += g; }
    }
    const far = Array.from(sum, (t, k) => all[k] > 1e-4 ? t / all[k] : 0);      // 0: no skin near this place
    return far.map((r, k) => {                      // the line between two points around this one, if it runs outside
      if (!r) return 0;
      let best = r;
      for (let a = k - 8; a < k; a++) for (let b = k + 1; b <= Math.min(N - 1, k + 8); b++) {
        const A = far[Math.abs(a)], B = far[b], s = (k - a) * STEP * Math.PI / 180, t = (b - k) * STEP * Math.PI / 180;
        if (A && B && s + t < 3) best = Math.max(best, A * B * Math.sin(s + t) / (A * Math.sin(s) + B * Math.sin(t)));
      }
      return best - r;
    });
  });
  const even = map.map((_, y) => map[y].map((_, k) => { let t = 0, w = 0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const g = Math.exp(-(a * a + b * b) / 3); t += g * map[Math.max(0, Math.min(ROWS - 1, y + a))][Math.min(N - 1, Math.abs(k + b))]; w += g; } return t / w; }));
  for (const [j, a, r] of own) {
    const y = p[j + 1], share = much * step(y, 141, 146) * step(y, 156, 152.5) * step(a, 118, 90) * step(r, WIDE - .5, WIDE - 5);
    if (!share) continue;
    const u = Math.min(N - 1.001, a / STEP), v = Math.max(0, Math.min(ROWS - 1.001, y - LOW)), k = Math.floor(u), h = Math.floor(v), s = u - k, t = v - h;
    const by = 1 + share * ((even[h][k] * (1 - s) + even[h][k + 1] * s) * (1 - t) + (even[h + 1][k] * (1 - s) + even[h + 1][k + 1] * s) * t) / r;
    p[j] *= by; p[j + 2] = MID + (p[j + 2] - MID) * by;
  }
}

function tighten(p, arm, model, LOW, HIGH, WIDE, part) {
  const ROWS = HIGH - LOW + 1, n = arm.length, own = [], map = [];
  for (let i = 0; i < n; i++) { const j = i * 3; if (arm[i] < 20 && model[j + 2] > 3 && p[j + 1] > LOW - 5 && p[j + 1] < HIGH + 5 && Math.abs(p[j]) < WIDE + 4) own.push(i); }
  for (let x = 0; x <= WIDE; x++) {
    const line = Array.from({ length: ROWS }, (_, k) => {
      let t = 0, w = 1e-9;
      for (const i of own) { const a = Math.abs(p[i * 3]) - x, b = p[i * 3 + 1] - LOW - k; if (Math.abs(a) > 5 || Math.abs(b) > 5) continue; const g = Math.exp(-(a * a + b * b) / 4); t += g * p[i * 3 + 2]; w += g; }
      return w > 1e-6 ? t / w : null;
    });
    const hull = [];
    line.forEach((z, k) => {
      if (z == null) return;
      while (hull.length > 1) { const [a, u] = hull.at(-2), [b, v] = hull.at(-1); if ((v - u) * (k - b) > (z - v) * (b - a)) break; hull.pop(); }
      hull.push([k, z]);
    });
    if (!hull.length) { map.push(map.at(-1) || line.map(() => NaN)); continue; }      // a narrow body has no skin this far from the middle
    const tight = line.map((_, k) => { let i = 0; while (i < hull.length - 2 && hull[i + 1][0] < k) i++; const [a, u] = hull[i], [b, v] = hull[i + 1] || hull[i]; return b > a ? u + (v - u) * Math.max(0, Math.min(1, (k - a) / (b - a))) : u; });
    map.push(tight.map((_, k) => { let t = 0, w = 0; for (let d = -6; d <= 6; d++) { const g = Math.exp(-d * d / 12); t += g * tight[Math.max(0, Math.min(ROWS - 1, k + d))]; w += g; } return t / w; }));
  }
  for (const i of own) {
    const j = i * 3, ax = Math.abs(p[j]), y = p[j + 1], share = part(ax, y, model[j + 2], model[j + 1]);
    if (!share) continue;
    const a = Math.min(WIDE - .001, ax), b = Math.max(0, Math.min(ROWS - 1.001, y - LOW)), u = Math.floor(a), v = Math.floor(b), s = a - u, t = b - v;
    const to = (map[u][v] * (1 - s) + map[u + 1][v] * s) * (1 - t) + (map[u][v + 1] * (1 - s) + map[u + 1][v + 1] * s) * t;
    if (to === to) p[j + 2] += share * (to - p[j + 2]);
  }
}

/* A sports top spans the space between the breasts instead of following it. The tape does the same, so the chest keeps its girth. */
export function spanTop(p, guide, arm) {
  const peaks = [], n = arm.length;
  for (let i = 0; i < n; i++) { const x = Math.abs(guide[i * 3]), y = guide[i * 3 + 1]; if (arm[i] < 60 && guide[i * 3 + 2] > 2 && x > 5 && x < 14 && y > 114 && y < 142) peaks.push([p[i * 3 + 1], p[i * 3 + 2]]); }
  const depth = y => { let t = 0, w = 0; for (const [a, z] of peaks) { const g = Math.exp(-(((a - y) / 1.8) ** 2) + 1.2 * (z - 15)); t += g * z; w += g; } return w ? t / w : 0; };
  for (let i = 0; i < n; i++) {
    const j = i * 3, ax = Math.abs(p[j]), y = guide[j + 1], share = arm[i] < 60 && guide[j + 2] > 2 ? .8 * step(ax, 10, 5) * step(y, 117, 122) * step(y, 137, 132) : 0;
    if (share) p[j + 2] += share * Math.max(0, depth(p[j + 1]) - .5 - p[j + 2]);
  }
}

/* Arms make room for the body. Seen from the side, body and arm are drawn on a grid of 1 cm; in each cell the outside of the
   body is compared with the inside of the arm. Where they come too near, the arm opens at the shoulder, just as much as needed:
   an arm that has room does not move. High on the upper arm, skin on skin is natural and may press in a little. */
const FLOOR = 30, ROWS = 125, REAR = -35, COLS = 70, MOST = .7;
const room = below => -99 + 96 * step(below, 8, 14) + 3.4 * step(below, 14, 38);       // cm between arm and body, by distance under the shoulder
function draw(p, faces, side, outside) {
  const grid = new Float32Array(ROWS * COLS).fill(outside ? -99 : 99), best = outside ? Math.max : Math.min;
  for (let f = 0; f < faces.length; f += 3) {
    const [a, b, c] = [faces[f] * 3, faces[f + 1] * 3, faces[f + 2] * 3];
    const ay = p[a + 1] - FLOOR, az = p[a + 2] - REAR, by = p[b + 1] - FLOOR, bz = p[b + 2] - REAR, cy = p[c + 1] - FLOOR, cz = p[c + 2] - REAR;
    const area = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    if (Math.abs(area) < 1e-6) continue;
    for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= Math.min(ROWS - 1, Math.max(ay, by, cy)); y++) for (let z = Math.max(0, Math.ceil(Math.min(az, bz, cz))); z <= Math.min(COLS - 1, Math.max(az, bz, cz)); z++) {
      const v = ((y - ay) * (cz - az) - (z - az) * (cy - ay)) / area, w = ((by - ay) * (z - az) - (bz - az) * (y - ay)) / area;
      if (v < 0 || w < 0 || v + w > 1) continue;
      const k = y * COLS + z; grid[k] = best(grid[k], side * (p[a] * (1 - v - w) + p[b] * v + p[c] * w));
    }
  }
  return grid;
}
export function makeRoom(rest, arm, index) {
  const turnArm = (p, all, c, turn) => {
    for (const i of all) {
      const j = i * 3, t = turn * arm[i] / 255, s = Math.sin(t), k = Math.cos(t), x = p[j] - c[0], y = p[j + 1] - c[1];
      p[j] = c[0] + x * k - y * s; p[j + 1] = c[1] + x * s + y * k;
    }
  }, middle = (p, shoulder) => [0, 1].map(k => shoulder.reduce((t, i) => t + p[i * 3 + k], 0) / shoulder.length);
  const parts = [1, -1].map(side => {
    const own = [], body = [], shoulder = [], all = [];
    for (let i = 0; i < index.length; i += 3) {
      const t = [index[i], index[i + 1], index[i + 2]];
      if (!t.every(v => rest[v * 3] * side > -.5)) continue;
      if (t.every(v => arm[v] > 230)) own.push(...t); else if (t.every(v => arm[v] < 25)) body.push(...t);
    }
    for (let i = 0; i < arm.length; i++) if (rest[i * 3] * side > 0 && arm[i]) { all.push(i); if (arm[i] > 64 && arm[i] < 192) shoulder.push(i); }
    return { side, own, body, shoulder, all };
  });
  const clear = (p, press = 1) => parts.map(({ side, own, body, shoulder, all }) => {
    const c = middle(p, shoulder), trunk = draw(p, body, side, true);
    let open = 0;
    for (let round = 0; round < 6; round++) {
      const inner = draw(p, own, side, false);
      let by = 0;
      for (let y = 0; y < ROWS; y++) {
        const below = c[1] - y - FLOOR, gap = room(below) + (1 - press) * 1.6 * step(below, 36, 20);
        if (below > 8) for (let z = 0; z < COLS; z++) { const k = y * COLS + z; if (trunk[k] > -99 && inner[k] < 99) by = Math.max(by, (trunk[k] + gap - inner[k]) / below); }
      }
      by = Math.min(by, MOST - open);
      if (by < .001) break;
      open += by;
      turnArm(p, all, c, side * by);
    }
    return open;
  });
  clear.turn = (p, by) => parts.forEach(({ side, shoulder, all }, k) => { if (by[k]) turnArm(p, all, middle(p, shoulder), side * by[k]); });      // by: left and right, in radians
  return clear;
}

/* Very muscular arms. The forms of the model leave a knot over the elbow, with a narrow waist between two round muscles. Here
   the arm is evened out along its length: fuller towards the elbow, the forearm a little less, no knots. Works around the
   arm's own middle line, so it does not matter how the arm hangs. */
const FULLER = .12, SLIMMER = .05;
export function makeLimbs(rest, arm, joint, elbow, faces) {
  const count = arm.length, near = Array.from({ length: count }, () => new Set());
  for (let f = 0; f < faces.length; f += 3) for (let k = 0; k < 3; k++) { const a = faces[f + k], b = faces[f + (k + 1) % 3]; if (arm[a] > 200 && arm[b] > 200) { near[a].add(b); near[b].add(a); } }
  const beside = near.map(q => Int32Array.from(q, v => v * 3));
  const minus = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const upper = minus(elbow, joint), long = Math.hypot(...upper), place = i => [Math.abs(rest[i * 3]), rest[i * 3 + 1], rest[i * 3 + 2]];
  const hand = [0, 0, 0]; let hands = 0;
  for (let i = 0; i < count; i++) if (arm[i] > 250 && Math.hypot(...minus(place(i), elbow)) > 28) { hands++; place(i).forEach((v, c) => { hand[c] += v; }); }
  const lower = minus(hand.map(v => v / hands), elbow), far = Math.hypot(...lower);
  const along = i => { const q = place(i), a = dot(minus(q, joint), upper) / long, b = dot(minus(q, elbow), lower) / far, t = step(b - (long - a), -4, 4); return (a - long) * (1 - t) + b * t; };           // cm along the arm, 0 at the elbow
  const pick = least => [1, -1].map(side => { const list = []; for (let i = 0; i < count; i++) if (arm[i] > least && rest[i * 3] * side > 0) list.push([i, along(i)]); return list; });
  const own = pick(200), whole = pick(0);
  const line = (p, list, s) => { const t = [0, 0, 0]; let w = 0; for (const [i, a] of list) { if (Math.abs(a - s) > 4) continue; const g = Math.exp(-(((a - s) / 1.5) ** 2)); w += g; for (let c = 0; c < 3; c++) t[c] += g * p[i * 3 + c]; } return t.map(v => v / w); };      // the middle of the arm at this place
  const shape = (p, much) => {
    for (const list of own) {
      const fade = s => much * step(s, -20, -12) * step(s, 26, 16);
      let move = new Float32Array(count * 3), next = new Float32Array(count * 3);
      for (const [i] of list) for (let c = i * 3; c < i * 3 + 3; c++) next[c] = move[c] = p[c] - rest[c];
      const soft = list.map(([i, s]) => [i * 3, beside[i], .5 * fade(s)]).filter(([, b, k]) => k && b.length);
      for (let round = 0; round < 10; round++) {
        for (const [j, b, k] of soft) for (let c = 0; c < 3; c++) { let t = 0; for (const q of b) t += move[q + c]; next[j + c] = move[j + c] + k * (t / b.length - move[j + c]); }
        [move, next] = [next, move];
      }
      for (const [j] of soft) for (let c = j; c < j + 3; c++) p[c] = rest[c] + move[c];
      const middle = Array.from({ length: 55 }, (_, k) => line(p, list, k - 27));
      for (const [i, s] of list) {
        const by = much * (FULLER * bell(s, -5, 7, 5) - SLIMMER * bell(s, 8, 5, 7));
        if (Math.abs(by) < 1e-4) continue;
        const h = Math.max(0, Math.min(53.999, s + 27)), k = Math.floor(h);
        for (let c = 0; c < 3; c++) p[i * 3 + c] += by * (p[i * 3 + c] - middle[k][c] - (middle[k + 1][c] - middle[k][c]) * (h - k));
      }
    }
  };
  /* Lay the arms of p along the middle of the arms of another body. They keep their own thickness, and the shoulders their place. */
  const follow = (p, like) => own.forEach((list, k) => {
    const TOP = -18, END = 24, off = Array.from({ length: END - TOP + 1 }, (_, n) => { const a = line(p, list, n + TOP), b = line(like, list, n + TOP); return b.map((v, c) => v - a[c]); });
    for (const [i, s] of whole[k]) {
      const h = Math.max(0, Math.min(END - TOP - .001, s - TOP)), n = Math.floor(h), much = arm[i] / 255 * step(s, 2 - long, 14 - long);
      for (let c = 0; c < 3; c++) p[i * 3 + c] += much * (off[n][c] + (off[n + 1][c] - off[n][c]) * (h - n));
    }
  });
  /* The arm opens at the shoulder, but the forearm still hangs: it turns back at the elbow. by: left and right, in radians. */
  const hang = (p, by) => own.forEach((list, k) => {
    const mid = list.filter(([, s]) => Math.abs(s) < 2), x = mid.reduce((t, [i]) => t + p[i * 3], 0) / mid.length, y = mid.reduce((t, [i]) => t + p[i * 3 + 1], 0) / mid.length;
    for (const [i, s] of list) {
      const turn = (k ? 1 : -1) * by[k] * step(s, -7, 7), a = Math.sin(turn), b = Math.cos(turn), u = p[i * 3] - x, v = p[i * 3 + 1] - y;
      if (turn) { p[i * 3] = x + u * b - v * a; p[i * 3 + 1] = y + u * a + v * b; }
    }
  });
  /* The forearm grows or shrinks around its middle, most under the elbow and not at the wrist. by: share of its girth, left and right. */
  const forearm = (p, by) => own.forEach((list, k) => {
    if (!by[k]) return;
    const middle = Array.from({ length: 36 }, (_, n) => line(p, list, n - 8));
    for (const [i, s] of list) {
      const much = by[k] * bell(s, 7, 8, 9) * step(s, 24, 18), h = Math.max(0, Math.min(34.999, s + 8)), n = Math.floor(h);
      if (Math.abs(much) > 1e-4) for (let c = 0; c < 3; c++) p[i * 3 + c] += much * (p[i * 3 + c] - middle[n][c] - (middle[n + 1][c] - middle[n][c]) * (h - n));
    }
  });
  /* Seen from the side the arm is thicker, and from the front thinner: an oval. The tape is fitted after it, so its length stays.
     by: share of the depth, fading at the shoulder and at the wrist. */
  const oval = (p, by) => own.forEach(list => {
    const ys = list.map(([i]) => p[i * 3 + 1]), low = Math.min(...ys), rows = Math.ceil(Math.max(...ys) - low) + 1;
    const mid = [0, 2].map(c => {                   // the middle of the arm at each height, halfway between its two edges
      const a = new Float32Array(rows).fill(99), b = new Float32Array(rows).fill(-99);
      for (const [i] of list) { const v = p[i * 3 + c], y = Math.round(p[i * 3 + 1] - low); for (let k = Math.max(0, y - 1); k <= Math.min(rows - 1, y + 1); k++) { a[k] = Math.min(a[k], v); b[k] = Math.max(b[k], v); } }
      return Array.from(a, (_, k) => { let t = 0, w = 0; for (let d = -5; d <= 5; d++) { const n = k + d; if (n < 0 || n >= rows || a[n] > b[n]) continue; const g = Math.exp(-d * d / 6); t += g * (a[n] + b[n]) / 2; w += g; } return t / (w || 1); });
    });
    for (const [i, s] of list) {
      const much = by * step(s, 2 - long, 12 - long) * step(s, 24, 15), h = Math.min(rows - 1.001, p[i * 3 + 1] - low), n = Math.floor(h);
      if (much) [0, 2].forEach((c, k) => { p[i * 3 + c] += (k ? 1 : -1) * much * (p[i * 3 + c] - mid[k][n] - (mid[k][n + 1] - mid[k][n]) * (h - n)); });
    }
  });
  const girth = p => own.map(list => { const q = list.filter(([, s]) => Math.abs(s - 7) < 2), m = line(p, list, 7); return 2 * Math.PI * q.reduce((t, [i]) => t + Math.hypot(p[i * 3] - m[0], (p[i * 3 + 1] - m[1]) * .35, p[i * 3 + 2] - m[2]), 0) / q.length; });      // about, to compare bodies
  return { shape, follow, hang, forearm, oval, girth };
}

/* The side of a muscular chest runs down in one line from the armpit to the waist: no point sticks out beside the elbow. */
export function smoothSides(p, rest, arm, much, low) {
  const FROM = 100, SIZE = 42, wide = new Float32Array(SIZE), own = i => arm[i] < 40 && p[i * 3 + 1] > FROM - 3 && p[i * 3 + 1] < FROM + SIZE + 3;
  for (let i = 0; i < arm.length; i++) if (own(i)) { const h = p[i * 3 + 1] - FROM; for (let k = Math.max(0, Math.ceil(h - 1.5)); k <= Math.min(SIZE - 1, h + 1.5); k++) wide[k] = Math.max(wide[k], Math.abs(p[i * 3])); }
  const share = Array.from(wide, (w, k) => { let t = 0, g = 0; for (let j = 0; j < SIZE; j++) { const e = Math.exp(-(((j - k) / 6) ** 2)); t += e * wide[j]; g += e; } return Math.min(1.02, t / g / w) - 1; });
  for (let i = 0; i < arm.length; i++) {
    const j = i * 3, h = p[j + 1] - FROM;
    if (h <= 0 || h >= SIZE - 1) continue;
    const k = Math.floor(h), by = (share[k] + (share[k + 1] - share[k]) * (h - k)) * much * (1 - arm[i] / 255) * step(p[j + 1], low, low + 5) * step(p[j + 1], 136, 130) * step(Math.abs(rest[j]), 6, 14);
    p[j] *= 1 + by;
  }
}
