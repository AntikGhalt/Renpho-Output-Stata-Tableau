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
  const index = view(Uint16Array, head.index), arm = Float32Array.from(view(Uint8Array, head.arm), v => v / 255);
  const morphs = Object.fromEntries(Object.entries(head.morphs).map(([k, m]) => [k, { at: view(Uint16Array, m.at), by: view(Int16Array, m.by) }]));

  const add = (p, name, w, sign = 1) => {           // sign -1 takes the same morph away
    const m = morphs[name + (w < 0 ? "-" : "+")], k = sign * Math.abs(w) * head.unit;
    for (let i = 0; i < m.at.length; i++) for (let c = 0; c < 3; c++) p[m.at[i] * 3 + c] += k * m.by[i * 3 + c];
  };
  const ring = (p, name) => tapeLoop(head.rings[name].map(([a, b, t]) => [0, 1, 2].map(c => p[a * 3 + c] * (1 - t) + p[b * 3 + c] * t)));
  const around = (p, name) => length(ring(p, name));

  /* Reshape the model until each site has the wanted circumference in cm. */
  function fit(goal) {
    const names = Object.keys(goal), p = rest.slice(), w = Object.fromEntries(names.map(n => [n, 0]));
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
  return { rest, index, arm, ring, around, fit, normals };
}

const VERTEX = `
attribute vec3 p, n; attribute float restY, arm;
uniform vec4 view;            // cos, sin, scale to clip x, scale to clip y
uniform vec2 grow;            // outline width in clip units
varying vec3 N; varying float Y, A;
void main() {
  vec3 q = vec3(p.x * view.x + p.z * view.y, p.y - ${HEIGHT / 2}., p.z * view.x - p.x * view.y);
  N = vec3(n.x * view.x + n.z * view.y, n.y, n.z * view.x - n.x * view.y);
  Y = restY; A = arm;
  gl_Position = vec4(q.x * view.z, q.y * view.w, -q.z / 200., 1.);
  gl_Position.xy += grow * N.xy / max(length(N.xy), .001);
}`;
const FRAGMENT = `
precision mediump float;
uniform vec4 flat_; uniform vec3 skin, cloth;
varying vec3 N; varying float Y, A;
void main() {
  if (flat_.a > 0.) { gl_FragColor = vec4(flat_.rgb, 1.); return; }
  vec3 n = normalize(N);
  float shorts = smoothstep(68.2, 68.7, Y) * (1. - smoothstep(97., 97.5, Y)) * step(A, .3);
  vec3 c = mix(skin, cloth, shorts);
  float key = max(dot(n, normalize(vec3(-.55, .6, .6))), 0.);
  float fill = max(dot(n, normalize(vec3(.9, .1, .35))), 0.);
  float sky = .5 + .5 * n.y;
  float edge = pow(1. - max(n.z, 0.), 3.);
  float shine = pow(max(dot(n, normalize(vec3(-.3, .35, 1.))), 0.), 24.);
  vec3 light = vec3(.30, .33, .40) + vec3(.74, .72, .68) * key + vec3(.12, .15, .2) * fill + .10 * sky;
  gl_FragColor = vec4(c * light * (1. - .38 * edge) + .05 * shine, 1.);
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
  const at = n => gl.getUniformLocation(program, n), U = { view: at("view"), grow: at("grow"), flat: at("flat_"), skin: at("skin"), cloth: at("cloth") };
  const buffer = (data, use = gl.STATIC_DRAW, kind = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, data, use); return b; };
  const restY = buffer(Float32Array.from({ length: body.rest.length / 3 }, (_, i) => body.rest[i * 3 + 1])), arm = buffer(body.arm);
  const triangles = buffer(body.index, gl.STATIC_DRAW, gl.ELEMENT_ARRAY_BUFFER);
  const now = { p: buffer(body.rest, gl.DYNAMIC_DRAW), n: buffer(body.rest, gl.DYNAMIC_DRAW) }, old = { p: buffer(body.rest), n: buffer(body.rest) }, tape = buffer(new Float32Array(3), gl.DYNAMIC_DRAW);
  const use = (name, b, size) => { const l = gl.getAttribLocation(program, name); if (l < 0) return; if (!b) { gl.disableVertexAttribArray(l); gl.vertexAttrib3f(l, 0, 0, 1); return; } gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0); };
  const set = (o, p) => { gl.bindBuffer(gl.ARRAY_BUFFER, o.p); gl.bufferData(gl.ARRAY_BUFFER, p, gl.DYNAMIC_DRAW); gl.bindBuffer(gl.ARRAY_BUFFER, o.n); gl.bufferData(gl.ARRAY_BUFFER, body.normals(p), gl.DYNAMIC_DRAW); };
  const mesh = o => { use("p", o.p, 3); use("n", o.n, 3); use("restY", restY, 1); use("arm", arm, 1); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triangles); gl.drawElements(gl.TRIANGLES, body.index.length, gl.UNSIGNED_SHORT, 0); };

  return {
    shape: p => set(now, p), other: p => set(old, p),
    /* rings: [{ loop, on }], outline: show the other shape's contour. */
    draw(W, H, scale, turn, rings, outline) {
      const d = Math.min(3, devicePixelRatio || 1);
      if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); }
      canvas.style.width = W + "px"; canvas.style.height = H + "px";
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.clearStencil(0); gl.stencilMask(255);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST);
      gl.uniform4f(U.view, Math.cos(turn), Math.sin(turn), 2 * scale / W, 2 * scale / H);
      gl.uniform2f(U.grow, 0, 0); gl.uniform4f(U.flat, 0, 0, 0, 0);
      gl.uniform3fv(U.skin, rgb("--skin")); gl.uniform3fv(U.cloth, rgb("--cloth"));
      mesh(now);
      for (const { loop, on } of rings) {
        const h = on ? .85 : .4, out = [], cx = loop.reduce((t, q) => t + q[0], 0) / loop.length, cz = loop.reduce((t, q) => t + q[2], 0) / loop.length;
        for (let i = 0; i <= loop.length; i++) {
          const [x, y, z] = loop[i % loop.length], l = Math.hypot(x - cx, z - cz) || 1, k = 1 + .45 / l;
          out.push(cx + (x - cx) * k, y - h, cz + (z - cz) * k, cx + (x - cx) * k, y + h, cz + (z - cz) * k);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, tape); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(out), gl.DYNAMIC_DRAW);
        for (const n of ["n", "restY", "arm"]) use(n, null);
        use("p", tape, 3);
        gl.uniform4f(U.flat, ...rgb(on ? "--s1" : "--tape"), 1);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, out.length / 3);
      }
      if (outline) {
        gl.disable(gl.DEPTH_TEST); gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(gl.ALWAYS, 1, 255); gl.stencilOp(gl.REPLACE, gl.REPLACE, gl.REPLACE); gl.colorMask(false, false, false, false);
        mesh(old);
        gl.colorMask(true, true, true, true); gl.stencilFunc(gl.NOTEQUAL, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        gl.uniform4f(U.flat, ...rgb("--s2"), 1); gl.uniform2f(U.grow, 4 / W, 4 / H);
        mesh(old);
      }
    },
  };
}
