import * as T from 'three';
const m = window.META,
  { nx, viewNY: ny, viewNZ: nz, h, origin } = m;
const n = nx * ny * nz,
  slab = nx * ny;
let raw;
export async function loadField() {
  const bytes = atob(window.FIELD);
  const src = new Uint8Array(bytes.length);
  for (let i = 0; i < src.length; i++) src[i] = bytes.charCodeAt(i);
  const stream = new Blob([src]).stream().pipeThrough(new DecompressionStream('gzip'));
  raw = new Int16Array(await new Response(stream).arrayBuffer());
  if (raw.length !== 4 * n) throw new Error('流场数据长度有误');
  for (let i = 0; i < raw.length; i += nx) for (let j = i + 1; j < i + nx; j++) raw[j] += raw[j - 1];
  delete window.FIELD;
}
// Trilinear interpolation on the mirrored half domain. Cell centres are
// offset by half a grid spacing. Solid samples have zero velocity.
export function sample(x, y, z, v, pressure = false) {
  const a = (x - origin[0]) / h - 0.5,
    b = Math.max(0, y / h - 0.5),
    c = Math.max(0, Math.abs(z) / h - 0.5);
  const i = a | 0,
    j = b | 0,
    k = c | 0;
  if (a < 0 || i >= nx - 1 || y < 0 || j >= ny - 1 || k >= nz - 1) return false;
  const l = i + nx * j + slab * k,
    f = a - i,
    g = b - j,
    s = c - k;
  if (raw[3 * n + l + (f > 0.5 ? 1 : 0) + (g > 0.5 ? nx : 0) + (s > 0.5 ? slab : 0)] === -32768)
    return false;
  for (let d = 0; d < 3; d++) {
    const t = l + n * d,
      u = t + slab;
    v[d] =
      0.05 *
      ((1 - s) *
        ((1 - g) * ((1 - f) * raw[t] + f * raw[t + 1]) +
          g * ((1 - f) * raw[t + nx] + f * raw[t + nx + 1])) +
        s *
          ((1 - g) * ((1 - f) * raw[u] + f * raw[u + 1]) +
            g * ((1 - f) * raw[u + nx] + f * raw[u + nx + 1])));
  }
  v[2] *= Math.max(-1, Math.min(1, (2 * z) / h));
  if (pressure) {
    let q = 0,
      w = 0;
    for (let dz = 0; dz <= 1; dz++)
      for (let dy = 0; dy <= 1; dy++)
        for (let dx = 0; dx <= 1; dx++) {
          const p = raw[l + 3 * n + dz * slab + dy * nx + dx];
          if (p === -32768) continue;
          const a = (dz ? s : 1 - s) * (dy ? g : 1 - g) * (dx ? f : 1 - f);
          q += a * p;
          w += a;
        }
    v[3] = q / w;
  }
  return true;
}
export const stops = [
  [0, 0x402278],
  [15, 0x554deb],
  [30, 0x146feb],
  [45, 0x05d7ec],
  [50, 0x7cefe9],
  [60, 0xffe586],
  [70, 0xff9737],
  [80, 0xf5431f],
];
export const press = [
  [-1, 0x163bb4],
  [-0.45, 0x2687fd],
  [-0.18, 0x51d7f5],
  [0, 0xd5e5ea],
  [0.18, 0xffce65],
  [0.45, 0xf66b29],
  [1, 0xd31931],
];
export function color(u, ramp = stops) {
  let i = 1;
  while (i < ramp.length - 1 && u > ramp[i][0]) i++;
  let [a, c] = ramp[i - 1],
    [b, d] = ramp[i],
    f = Math.max(0, Math.min(1, (u - a) / (b - a)));
  const mix = (k) => ((1 - f) * ((c >> k) & 255) + f * ((d >> k) & 255)) / 255;
  return [mix(16), mix(8), mix(0)];
}
export const cp = (p) => p / (0.5 * m.rho * m.Uin * m.Uin);
export const magnitude = (v) => Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
// Integrate a frozen vector field by midpoint RK2. Equal arc length steps,
// variable travel times. Stop the curve at stagnation or a solid interface.
function trace(x, y, z, sign, max) {
  let time = 0,
    v = [0, 0, 0],
    w = [0, 0, 0],
    out = [];
  for (let k = 0; k < max; k++) {
    if (!sample(x, y, z, v)) break;
    const speed = magnitude(v);
    if (speed < 0.85) break;
    out.push([x, y, z, time, speed]);
    const step = sign * Math.min(0.034, 0.43 * h + 0.00061 * speed),
      half = (0.5 * step) / speed;
    if (!sample(x + v[0] * half, y + v[1] * half, z + v[2] * half, w)) break;
    const mid = magnitude(w);
    if (mid < 0.85) break;
    const dt = step / mid;
    x += dt * w[0];
    y += dt * w[1];
    z += dt * w[2];
    time += dt;
    if (Math.abs(time) > 0.55) break;
  }
  return out;
}
export function makeRibbons() {
  let seed = 8091;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  let pos = [],
    tangent = [],
    attrs = [],
    tint = [],
    idx = [];
  function path(points, strength, kind) {
    if (points.length < 10) return;
    const phase = rand(),
      density = rand(),
      width = 0.68 + rand() * 0.58;
    for (let i = 0; i < points.length; i++) {
      let a = points[Math.max(i - 1, 0)],
        b = points[Math.min(points.length - 1, i + 1)];
      let [x, y, z, t, speed] = points[i];
      const col = color(speed);
      const f = strength * Math.min(1, i / 8, (points.length - 1 - i) / 9);
      let start = pos.length / 3;
      for (let side of [-1, 1]) {
        pos.push(x, y, z);
        tangent.push(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        attrs.push(t, phase, side * width, density);
        tint.push(...col, f);
      }
      if (i > 0) idx.push(start - 2, start - 1, start, start, start - 1, start + 1);
    }
  }
  // Inject orderly rakes upstream of the nose, plus finer downstream
  // streamlines seeded in the momentum deficit behind each wheel.
  for (let row = 0; row < 7; row++)
    for (let col = -10; col <= 10; col++) {
      let z = col * 0.127 + (rand() - 0.5) * 0.037,
        y = 0.067 + row * 0.124 + (rand() - 0.5) * 0.038;
      path(trace(-5.09, y, z, 1, 650), (0.67 + rand() * 0.33) * (Math.abs(z) > 0.85 ? 0.59 : 1), 0);
    }
  for (let side of [-1, 1])
    for (let i = 0; i < 51; i++) {
      let z = side * (0.13 + rand() * 0.97),
        y = 0.08 + rand() * 0.69;
      const x = (i % 3 === 0 ? -1.29 : 2.87) + rand() * 0.35;
      let p = trace(x, y, z, 1, 460),
        q = trace(x, y, z, -1, 45);
      path(q.slice(1).reverse().concat(p), 0.56 + rand() * 0.38, 1);
    }
  const geo = new T.BufferGeometry();
  for (let [name, array, size] of [
    ['position', pos, 3],
    ['along', tangent, 3],
    ['flow', attrs, 4],
    ['tint', tint, 4],
  ])
    geo.setAttribute(name, new T.Float32BufferAttribute(array, size));
  geo.setIndex(idx);
  const uniforms = {
    clock: { value: 0 },
    height: { value: 1080 },
    density: { value: 0.76 },
    intensity: { value: 1 },
    scale: { value: 1 },
  };
  const mat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    side: T.DoubleSide,
    depthWrite: false,
    forceSinglePass: true,
    blending: T.CustomBlending,
    blendSrc: T.SrcAlphaFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
    vertexShader: `
      attribute vec3 along;
      attribute vec4 flow,tint;
      uniform float height,density,scale;
      varying vec4 vColor;
      varying vec3 vParam;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        vec3 d=mat3(modelViewMatrix)*along;
        vec2 dir=normalize(d.xy-p.xy*d.z/p.z+vec2(.0000001));
        gl_Position=projectionMatrix*p;
        float width=abs(flow.z)*max(1.65,2.67*height/1080.)*scale;
        vec2 off=vec2(-dir.y,dir.x)*sign(flow.z)*width;
        gl_Position.xy+=off*(2./height)*vec2(projectionMatrix[0][0]/projectionMatrix[1][1],1.)*gl_Position.w;
        float nearSide=smoothstep(.42,1.09,abs(position.z))*smoothstep(0.,.8,position.z*(cameraPosition.z-position.z));
        float veil=nearSide*(1.-smoothstep(2.1,3.5,abs(position.x)));
        vColor=vec4(tint.rgb,tint.a*(1.-.85*veil)*(1.-smoothstep(density-.07,density+.02,flow.w)));
        vParam=vec3(sign(flow.z),flow.xy);
      }`,
    fragmentShader: `
      uniform float clock,intensity;
      varying vec4 vColor;
      varying vec3 vParam;
      void main(){
        float r=abs(vParam.x);
        float core=1.-smoothstep(.12,.62,r);
        float halo=(1.-r)*(1.-r);
        float period=.028+.027*vParam.z;
        float lag=fract((clock-vParam.y)/period+vParam.z*17.);
        float pulse=(1.-smoothstep(.03,.34,lag))*smoothstep(0.,.045,lag);
        float light=(.20+1.15*pulse)*core+.20*halo;
        gl_FragColor=vec4(mix(vColor.rgb,vec3(1.),.34*pulse),clamp(vColor.a*light*intensity,0.,1.));
      }`,
  });
  let mesh = new T.Mesh(geo, mat);
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}
