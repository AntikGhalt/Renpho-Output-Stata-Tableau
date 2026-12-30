/* Realistic2: the same body standing the way people do, before the tape is fitted.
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
const SPINE = curve([[60, 0], [86, .3], [106, -.7], [126, -.6], [146, -.3], [156, 0]]);       // forward, cm: hollow of the back, round of the shoulders
const SHORT = .06, CLOSE = .4, BEND = .3;   // fingers: share of the spread taken away, and bend in radians
const WIDTH = curve([[74, .98], [86, .97], [95, .94], [102, .965], [112, .99], [122, 1]]);      // share of the width that stays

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
  // Four fingers: cut the fan at its three widest gaps.
  const fans = fingers.map(fan).sort((a, b) => a - b), gaps = fans.slice(1).map((a, i) => [a - fans[i], (a + fans[i]) / 2]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(g => g[1]).sort((a, b) => a - b);
  const heart = [0, 1, 2, 3].map(k => { const own = fans.filter(a => gaps.filter(g => a > g).length === k); return own.reduce((t, a) => t + a, 0) / own.length; });
  for (const [i, q] of points) {
    const s = dot(q, f), past = s - (long - 9.5);
    if (past <= 0) continue;
    const a = fan(q), k = gaps.filter(g => a > g).length, close = -CLOSE * heart[k] * step(past, 0, 3), w = dot(q, across) - middle, l = s - root;
    const l1 = l * Math.cos(close) - w * Math.sin(close), w1 = l * Math.sin(close) + w * Math.cos(close);
    const from = long - 9.5 - root, more = l1 - from, bend = BEND * step(past, 0, 9), l2 = from + more * Math.cos(bend), drop = more * Math.sin(bend);
    for (let c = 0; c < 3; c++) out[i * 3 + c] = (f[c] * (l2 - l) + across[c] * (w1 - w) + palm[c] * drop) * (c || rest[i * 3] > 0 ? 1 : -1);
  }
  return out;
}

/* arm: 0 to 255, how much each point belongs to an arm. joint and elbow: of the left arm. */
export function makeStance(rest, arm, joint, elbow) {
  const count = arm.length;
  const turn = (p, i, by, c, a, b) => {              // around the point c, in the plane of the axes a and b
    const s = Math.sin(by), k = Math.cos(by), u = p[i + a] - c[a], v = p[i + b] - c[b];
    p[i + a] = c[a] + u * k - v * s; p[i + b] = c[b] + u * s + v * k;
  };
  const axis = [0, 1, 2].map(c => elbow[c] - joint[c]), long = Math.hypot(...axis);
  const hand = relaxed(rest, arm, elbow);
  /* belly and seat: how much of the rounder outline to draw, from 0 for a lean body to 1 and more. */
  return function stand(p, { belly = 1, seat = 1 } = {}) {
    for (let i = 0; i < count; i++) {
      const j = i * 3, x = rest[j], y = rest[j + 1], z = rest[j + 2], a = arm[i] / 255, trunk = 1 - a, side = x < 0 ? -1 : 1, ax = Math.abs(x);
      if (a > 0) {
        if (hand[j] || hand[j + 1] || hand[j + 2]) for (let c = 0; c < 3; c++) p[j + c] += hand[j + c];
        const c = [side * joint[0], joint[1], joint[2]], e = [side * elbow[0], elbow[1], elbow[2]];
        const along = ((ax - joint[0]) * axis[0] + (y - joint[1]) * axis[1] + (z - joint[2]) * axis[2]) / long;
        for (let k = 0; k < 3; k++) p[j + k] -= (k ? 1 : side) * axis[k] / long * SHORT * Math.max(0, along) * a;   // a little shorter
        turn(p, j, -.38 * step(along, long - 5, long + 5) * a, e, 2, 1);        // the elbow less bent
        turn(p, j, -side * .13 * a, c, 0, 1);       // the arm closer to the body
      }
      // The trunk: depth, width and curves. The arms follow their shoulder.
      const front = step(z, -1, 7), back = step(z, 1, -6), middle = Math.exp(-((ax / 15) ** 4));
      p[j] *= 1 + (WIDTH(y) - 1) * trunk;
      p[j + 2] += trunk * SPINE(y) + a * SPINE(joint[1]);
      p[j + 2] += trunk * front * middle * belly * 1.1 * bell(y, 103, 8, 13) + trunk * front * middle * 2.5 * bell(y, 88, 12, 9);
      const far = ((ax - 7.2) / (ax < 7.2 ? 7.4 : 9.5)) ** 2 + ((y - 86.5) / (y < 86.5 ? 11.5 : 13)) ** 2;       // each half of the seat is a ball
      p[j + 2] -= trunk * back * seat * 5.4 * Math.max(0, 1 - far) ** 1.05;
      p[j] += side * trunk * seat * 1.1 * bell(y, 86, 7, 8) * step(ax, 8, 15);        // and the hips curve out beside it
      p[j + 2] += trunk * middle * (front * 1.3 * bell(y, 124, 9, 9) - back * 1.5 * bell(y, 126, 9, 12));   // a deeper rib cage
      p[j + 1] -= 1.1 * (a + trunk * step(ax, 7, 21) * step(y, 124, 140));       // shoulders slope
      p[j + 2] += trunk * (2 * step(z, -5, 5) - 1) * 1.1 * bell(y, 70, 16, 8) * step(ax, 1, 5);     // thighs deeper than wide
      // The legs come together: moved across, not turned, so that the feet stay flat.
      const leg = trunk * Math.max(0, 91 - Math.max(y, 7)), way = leg * leg / (leg + 3) * .155 * step(ax, 0, 3);
      if (way) p[j] = side * Math.max(.12, side * p[j] - way) * (1 - .4 * step(ax, 11, 3) * bell(y, 78, 14, 7));
    }
    return p;
  };
}
