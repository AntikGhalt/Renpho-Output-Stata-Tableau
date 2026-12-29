/* The 3D body: a MakeHuman model (CC0) whose circumferences follow the tape. */
export const HEIGHT = 178;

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

export async function loadBody() {
  const r = await fetch("body.bin");
  if (!r.ok) throw new Error(r.status);
  const buffer = await r.arrayBuffer(), size = new DataView(buffer).getUint32(0, true), start = 4 + size;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const view = (T, [at, n]) => new T(buffer, start + at, n);
  const rest = Float32Array.from(view(Int16Array, head.position), v => v * head.unit);
  const index = view(Uint16Array, head.index), arm = view(Uint8Array, head.arm), open = view(Uint8Array, head.open), count = arm.length;
  const kind = Float32Array.from({ length: count * 2 }, (_, i) => i % 2 ? open[i >> 1] / 255 : i >> 1 >= head.eyes ? 2 : arm[i >> 1] / 255);
  const joint = [0, 0, 0]; let joints = 0;          // where the left arm starts
  for (let i = 0; i < head.eyes; i++) if (rest[i * 3] > 0 && arm[i] > 64 && arm[i] < 192) { joints++; for (let c = 0; c < 3; c++) joint[c] += rest[i * 3 + c]; }
  for (let c = 0; c < 3; c++) joint[c] /= joints;
  // Middle of the left eye and its front, for painting the face.
  const eye = [0, 0, -99];
  for (let i = head.eyes; i < count; i++) if (rest[i * 3] > 0) { eye[0] += rest[i * 3] / (count - head.eyes) * 2; eye[1] += rest[i * 3 + 1] / (count - head.eyes) * 2; eye[2] = Math.max(eye[2], rest[i * 3 + 2]); }
  const morphs = Object.fromEntries(Object.entries(head.morphs).map(([k, m]) => [k, { at: view(Uint16Array, m.at), by: view(Int16Array, m.by) }]));

  const add = (p, name, w, sign = 1) => {           // sign -1 takes the same morph away
    const m = morphs[name + (w < 0 ? "-" : "+")], k = sign * Math.abs(w) * head.unit;
    for (let i = 0; i < m.at.length; i++) for (let c = 0; c < 3; c++) p[m.at[i] * 3 + c] += k * m.by[i * 3 + c];
  };
  const ring = (p, name) => tapeLoop(head.rings[name].map(([a, b, t]) => [0, 1, 2].map(c => p[a * 3 + c] * (1 - t) + p[b * 3 + c] * t)));
  const around = (p, name) => length(ring(p, name));

  /* The muscle and weight of the whole model that come closest to the goal. */
  function buildFor(goal, names) {
    const made = q => { const p = rest.slice(); add(p, "muscle", q[0]); add(p, "weight", q[1]); return p; };
    const miss = q => { const p = made(q); return [...names.map(n => around(p, n) / goal[n] - 1), .03 * q[0], .03 * q[1]]; };
    let q = [0, 0];
    for (let round = 0; round < 4; round++) {
      const r = miss(q), a = miss([q[0] + .1, q[1]]).map((v, i) => (v - r[i]) * 10), b = miss([q[0], q[1] + .1]).map((v, i) => (v - r[i]) * 10);
      const dot = (u, v) => u.reduce((t, x, i) => t + x * v[i], 0), aa = dot(a, a), bb = dot(b, b), ab = dot(a, b), ar = dot(a, r), br = dot(b, r), det = aa * bb - ab * ab;
      q = [q[0] - (bb * ar - ab * br) / det, q[1] - (aa * br - ab * ar) / det].map(v => Math.max(-1.3, Math.min(1.3, v)));
    }
    return made(q);
  }

  /* Reshape the model until each site has the wanted circumference in cm. */
  function fit(goal, natural) {
    const names = Object.keys(goal), p = natural ? buildFor(goal, names) : rest.slice(), w = Object.fromEntries(names.map(n => [n, 0]));
    for (let round = 0; round < 12; round++) for (const n of names) {
      const gap = goal[n] - around(p, n);
      if (Math.abs(gap) < .02) continue;
      add(p, n, w[n], -1);
      const none = around(p, n), side = goal[n] >= none ? 1 : -1;
      add(p, n, side);
      const gain = around(p, n) - none;
      add(p, n, side, -1);
      w[n] = side * (goal[n] - none) / gain;
      add(p, n, w[n]);
    }
    return p;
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
  return { rest, index, kind, eye, joint, ring, around, fit, normals };
}

const VERTEX = `
attribute vec3 p, n, rest; attribute vec2 kind;    // kind: arm (2 = eye), openness to light
uniform vec4 view;            // cos, sin, scale to clip x, scale to clip y
uniform vec3 grow;            // outline width in clip units, sideways shift
uniform vec4 joint;           // shoulder joint, and whether to fold the arms into it
varying vec3 N, R; varying vec2 K;
void main() {
  float fold = joint.w * smoothstep(.15, .5, kind.x) * step(kind.x, 1.5);
  vec3 o = mix(p, vec3(sign(rest.x) * joint.x, joint.yz), fold);
  vec3 q = vec3(o.x * view.x + o.z * view.y, o.y - ${HEIGHT / 2}., o.z * view.x - o.x * view.y);
  N = vec3(n.x * view.x + n.z * view.y, n.y, n.z * view.x - n.x * view.y);
  R = rest; K = kind;
  gl_Position = vec4(q.x * view.z + grow.z, q.y * view.w, -q.z / 200., 1.);
  gl_Position.xy += grow.xy * N.xy / max(length(N.xy), .001);
}`;
const FRAGMENT = `
precision highp float;
uniform vec4 flat_; uniform vec3 skin, cloth, eye; uniform float look;   // style
varying vec3 N, R; varying vec2 K;
float noise(vec3 q) { return fract(sin(dot(floor(q), vec3(12.99, 78.23, 37.72))) * 43758.5); }
void main() {
  bool isEye = K.x > 1.5;
  if (flat_.a > 0.) { gl_FragColor = vec4(flat_.rgb, 1.); return; }
  vec3 n = normalize(N);
  float shorts = smoothstep(68.2, 68.7, R.y) * (1. - smoothstep(97., 97.5, R.y)) * step(K.x, .5);
  vec3 c = mix(skin, cloth, shorts);
  if (look > 1.5) {                               // flat drawing with one shadow tone
    gl_FragColor = vec4(c * (dot(n, normalize(vec3(-.5, .35, .8))) > .3 ? 1. : .86), 1.); return;
  }
  float open = K.y, sky = .5 + .5 * n.y, edge = pow(1. - max(n.z, 0.), 3.);
  float key = dot(n, normalize(vec3(-.55, .6, .6))), fill = max(dot(n, normalize(vec3(.9, .1, .35))), 0.);
  float shine = pow(max(dot(n, normalize(vec3(-.3, .35, 1.))), 0.), 24.);
  if (look < .5) {                                // mannequin
    vec3 light = vec3(.30, .33, .40) + vec3(.74, .72, .68) * max(key, 0.) + vec3(.12, .15, .2) * fill + .10 * sky;
    gl_FragColor = vec4(c * light * (1. - .38 * edge) * mix(.72, 1.06, open) + .05 * shine, 1.); return;
  }
  // Realistic: skin that lets some light through, short hair, brows, lips and eyes.
  float x = abs(R.x);
  vec2 e = vec2(x - eye.x, R.y - eye.y);
  float front = step(eye.z - 3.5, R.z);
  float back = eye.z - R.z;                         // forehead 0, back of the head about 18
  float hairline = eye.y + 5.9 - .05 * x * x * step(back, 6.) + .12 * noise(R * vec3(5., 1., 5.)) - 4.6 * smoothstep(4.5, 7.5, back) - 5. * smoothstep(10.5, 15., back);
  float ear = smoothstep(7.7, 7.9, x) * step(R.y, eye.y + 2.2) * step(6., back) * step(back, 13.);
  float hair = smoothstep(-.4, .5, R.y - hairline) * (1. - ear) * step(eye.y - 6., R.y);
  float brow = front * smoothstep(.42, .2, abs(e.y - 1.5 - .1 * e.x + .05 * e.x * e.x)) * smoothstep(2.3, 1.7, abs(e.x - .1));
  float lips = front * smoothstep(.75, .45, abs(R.y - eye.y + 7.05)) * smoothstep(2.5, 1.9, x);
  c = mix(c, c * vec3(.90, .62, .60), lips * .7);
  c *= 1. - .035 * noise(R * 6.) * (1. - shorts);
  c = mix(c, vec3(.16, .12, .10) * (.85 + .4 * noise(R * vec3(9., 2.5, 9.))), max(hair * .88, brow * .75));
  if (isEye) { float r = length(e); c = r < .28 ? vec3(.03) : r < .62 ? vec3(.30, .22, .15) : vec3(.86, .84, .82); }
  float soft = isEye ? 0. : 1.;
  vec3 wrap = vec3(.38, .20, .14) * soft, lit = clamp((vec3(key) + wrap) / (1. + wrap), 0., 1.);
  vec3 light = vec3(.27, .27, .31) * mix(.35, 1.1, open) + vec3(.92, .87, .80) * lit * mix(.55, 1., open) + vec3(.13, .15, .19) * fill * open + .10 * sky * open;
  gl_FragColor = vec4(c * light * (1. - .30 * edge) + (isEye ? .5 : .07) * shine * (1. - hair) * (1. - shorts), 1.);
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
  const at = n => gl.getUniformLocation(program, n), U = { view: at("view"), grow: at("grow"), flat: at("flat_"), skin: at("skin"), cloth: at("cloth"), eye: at("eye"), look: at("look"), joint: at("joint") };
  const buffer = (data, use = gl.STATIC_DRAW, kind = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, data, use); return b; };
  const rest = buffer(body.rest), kind = buffer(body.kind);
  const triangles = buffer(body.index, gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER);
  const now = { p: buffer(body.rest, gl.DYNAMIC_DRAW), n: buffer(body.rest, gl.DYNAMIC_DRAW) }, old = { p: buffer(body.rest), n: buffer(body.rest) }, tape = buffer(new Float32Array(3), gl.DYNAMIC_DRAW);
  const use = (name, b, size) => { const l = gl.getAttribLocation(program, name); if (l < 0) return; if (!b) { gl.disableVertexAttribArray(l); gl.vertexAttrib3f(l, 0, 0, 0); return; } gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0); };
  const set = (o, p) => { gl.bindBuffer(gl.ARRAY_BUFFER, o.p); gl.bufferData(gl.ARRAY_BUFFER, p, gl.DYNAMIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, o.n); gl.bufferData(gl.ARRAY_BUFFER, body.normals(p), gl.DYNAMIC_DRAW); };
  const mesh = o => { use("p", o.p, 3); use("n", o.n, 3); use("rest", rest, 3); use("kind", kind, 2); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triangles); gl.drawElements(gl.TRIANGLES, body.index.length, gl.UNSIGNED_SHORT, 0); };

  return {
    shape: p => set(now, p), other: p => set(old, p),
    /* views: [{ turn, x }] with x the middle in px; rings: [{ loop, on, site }]; style: 0 mannequin, 1 realistic, 2 flat. */
    draw({ W, H, k }, views, rings, outline, style) {
      const d = Math.min(3, devicePixelRatio || 1);
      if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
      canvas.style.width = W + "px"; canvas.style.height = H + "px";
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.clearStencil(0); gl.stencilMask(255);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      const [skin, cloth] = [["--skin", "--cloth"], ["--tone", "--cloth"], ["--flat", "--flat2"]][style].map(rgb);
      gl.uniform3fv(U.skin, skin); gl.uniform3fv(U.cloth, cloth); gl.uniform3fv(U.eye, body.eye);
      for (const { turn, x, bare } of views) {
        const shift = 2 * x / W - 1;
        gl.enable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST);
        gl.uniform4f(U.view, Math.cos(turn), Math.sin(turn), 2 * k / W, 2 * k / H);
        gl.uniform3f(U.grow, 0, 0, shift); gl.uniform4f(U.flat, 0, 0, 0, 0); gl.uniform1f(U.look, style); gl.uniform4f(U.joint, ...body.joint, bare ? 1 : 0);
        mesh(now);
        for (const { loop, on, site } of rings) {
          if (bare && site.startsWith("arm")) continue;
          const h = on ? .85 : .4, out = [], cx = loop.reduce((t, q) => t + q[0], 0) / loop.length, cz = loop.reduce((t, q) => t + q[2], 0) / loop.length;
          for (let i = 0; i <= loop.length; i++) {
            const [px, y, z] = loop[i % loop.length], l = Math.hypot(px - cx, z - cz) || 1, g = 1 + .45 / l;
            out.push(cx + (px - cx) * g, y - h, cz + (z - cz) * g, cx + (px - cx) * g, y + h, cz + (z - cz) * g);
          }
          gl.bindBuffer(gl.ARRAY_BUFFER, tape); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out), gl.DYNAMIC_DRAW);
          for (const n of ["n", "rest", "kind"]) use(n, null);
          use("p", tape, 3);
          gl.uniform4f(U.flat, ...rgb(on ? (style === 2 ? "--ink" : "--s1") : "--tape"), 1);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, out.length / 3);
        }
        if (outline) {
          gl.disable(gl.DEPTH_TEST); gl.enable(gl.STENCIL_TEST);
          gl.stencilFunc(gl.ALWAYS, 1, 255); gl.stencilOp(gl.REPLACE, gl.REPLACE, gl.REPLACE); gl.colorMask(false, false, false, false);
          mesh(old);
          gl.colorMask(true, true, true, true); gl.stencilFunc(gl.NOTEQUAL, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
          gl.uniform4f(U.flat, ...rgb("--s2"), 1); gl.uniform3f(U.grow, 4 / W, 4 / H, shift);
          mesh(old);
        }
      }
    },
  };
}
