// Original open-wheel research car. All lengths in metres, +X downstream, Y upward.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function createCar() {
  const car = new T.Group(),
    batches = new Map();
  car.name = 'open wheel';
  const pi = Math.PI,
    tau = 2 * pi,
    sin = Math.sin,
    cos = Math.cos;
  const vec = (...v) => new T.Vector3(...v);
  const mat = (color, roughness = 0.43, metalness = 0.15, extra = {}) =>
    new T.MeshStandardMaterial({ color, roughness, metalness, side: T.DoubleSide, ...extra });
  const red = mat(0xe40512, 0.31, 0.24);
  const gloss = mat(0x14161a, 0.23, 0.44),
    carbon = mat(0x242730, 0.51, 0.39),
    black = mat(0x090c12, 0.59, 0.16);
  const tyre = mat(0x1a1a1e, 0.73, 0.04),
    contact = mat(0x232327, 0.72, 0.04),
    ring = mat(0x303035, 0.61, 0.045);
  const wheel = mat(0x363943, 0.34, 0.55),
    alloy = mat(0x989da3, 0.29, 0.79);
  const helmet = mat(0xe5e6e8, 0.32, 0.16);
  const glass = mat(0x153049, 0.11, 0.77),
    led = mat(0xff3016, 0.39, 0.1, { emissive: 0xff1100, emissiveIntensity: 2.0 });

  // Bake static transforms and batch by material to bound draw calls.
  function add(g, m, p = [0, 0, 0], r = [0, 0, 0]) {
    g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...r)));
    g.translate(...p);
    if (!batches.has(m)) batches.set(m, []);
    batches.get(m).push(g);
  }
  function box(p, d, m, r) {
    add(new T.BoxGeometry(...d), m, p, r);
  }
  function orb(p, d, m, r) {
    add(new T.SphereGeometry(1, 30, 16).scale(...d), m, p, r);
  }
  function tube(points, r, m, n = 8) {
    const curve = new T.CatmullRomCurve3(points.map((p) => vec(...p)));
    add(new T.TubeGeometry(curve, Math.max(2, points.length * 4), r, n, false), m);
  }
  function strut(p, q, r, m, r2 = r) {
    const a = vec(...p),
      b = vec(...q),
      axis = b.clone().sub(a);
    const g = new T.CylinderGeometry(r2, r, axis.length(), 16);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(vec(0, 1, 0), axis.normalize()));
    add(g, m, a.lerp(b, 0.5).toArray());
  }
  function disk(x, y, z, r, d, m) {
    add(
      new T.CylinderGeometry(r, r, d, r < 0.01 ? 10 : r < 0.08 ? 32 : 64),
      m,
      [x, y, z],
      [pi / 2, 0, 0],
    );
  }
  function hoop(x, y, z, r, t, m) {
    add(new T.TorusGeometry(r, t, t > 0.003 ? 6 : 4, r < 0.1 ? 36 : 72), m, [x, y, z]);
  }
  function plate(points, z, d, m, b = 0.003) {
    const s = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)));
    const g = new T.ExtrudeGeometry(s, {
      depth: d,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelThickness: b,
      bevelSize: b,
    });
    add(g, m, [0, 0, z - d / 2]);
  }
  function grid(N, M, fn, m, rev = false) {
    const pos = [],
      uv = [],
      idx = [];
    for (let j = 0; j <= M; j++)
      for (let i = 0; i <= N; i++) {
        const u = i / N,
          v = j / M;
        pos.push(...fn(u, v));
        uv.push(u, v);
        if (i < N && j < M) {
          const a = j * (N + 1) + i,
            b = a + 1,
            c = a + N + 1,
            d = c + 1;
          if (rev) idx.push(a, b, c, b, d, c);
          else idx.push(a, c, b, b, c, d);
        }
      }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    add(g, m);
  }
  const spow = (x, a) => Math.sign(x) * Math.pow(Math.abs(x), a);
  const mix = (a, b, k) => a + (b - a) * k;
  function profile(table, x) {
    let i = 0;
    while (i < table.length - 2 && x > table[i + 1][0]) i++;
    const a = table[i],
      b = table[i + 1],
      pa = table[Math.max(0, i - 1)],
      pb = table[Math.min(table.length - 1, i + 2)];
    const h = b[0] - a[0],
      t = Math.max(0, Math.min(1, (x - a[0]) / h)),
      s = 1 - t;
    return a.map(
      (v, j) =>
        v * s * s * (1 + 2 * t) +
        b[j] * t * t * (1 + 2 * s) +
        h * t * s * ((s * (b[j] - pa[j])) / (b[0] - pa[0]) - (t * (pb[j] - a[j])) / (pb[0] - a[0])),
    );
  }
  // x, lower edge, upper edge, outer half-width, inner edge for split bodywork
  function hull(table, m, ex = 0.66, sign = 1, tilt = 0) {
    function at(x, a) {
      const [, lo, hi, w, inner] = profile(table, x),
        c = spow(cos(a), ex),
        s = spow(sin(a), ex);
      const z = inner === undefined ? s * w : (w + inner) / 2 + (s * (w - inner)) / 2 + c * tilt;
      return [x, (lo + hi) / 2 + (c * (hi - lo)) / 2, z * sign];
    }
    const start = table[0][0],
      end = table.at(-1)[0];
    grid(84, 48, (u, v) => at(mix(start, end, u), tau * v), m, sign < 0);
    for (const x of [start, end]) {
      const [, lo, hi, w, inner] = profile(table, x);
      grid(
        1,
        48,
        (u, v) => {
          const [, y, z] = at(x, tau * v);
          return [
            x,
            mix((lo + hi) / 2, y, u),
            mix(inner === undefined ? 0 : (sign * (w + inner)) / 2, z, u),
          ];
        },
        m,
        (x === end) === sign > 0,
      );
    }
  }

  hull(
    [
      [-2.738, 0.16, 0.19, 0.057],
      [-2.705, 0.14, 0.23, 0.088],
      [-2.4, 0.17, 0.32, 0.12],
      [-1.75, 0.24, 0.45, 0.16],
      [-1.22, 0.18, 0.53, 0.24],
      [-0.7, 0.1, 0.6, 0.31],
      [-0.3, 0.1, 0.61, 0.34],
      [0.15, 0.1, 0.6, 0.36],
      [0.52, 0.1, 0.66, 0.35],
      [1.1, 0.1, 0.51, 0.26],
      [1.7, 0.13, 0.39, 0.16],
      [2.35, 0.23, 0.39, 0.1],
    ],
    red,
    0.57,
  );
  hull(
    [
      [0.26, 0.54, 0.96, 0.098],
      [0.31, 0.52, 1.012, 0.127],
      [0.55, 0.46, 0.98, 0.17],
      [1.25, 0.32, 0.775, 0.1],
      [1.85, 0.27, 0.575, 0.045],
      [2.08, 0.27, 0.42, 0.025],
    ],
    red,
    0.83,
  );
  plate(
    [
      [0.37, 0.973],
      [0.53, 0.991],
      [1.51, 0.83],
      [1.825, 0.71],
      [1.982, 0.513],
      [1.67, 0.53],
      [0.98, 0.62],
    ],
    0,
    0.014,
    red,
  );
  orb([0.26, 0.903, 0], [0.046, 0.103, 0.124], carbon);
  orb([0.238, 0.902, 0], [0.039, 0.087, 0.106], black);
  strut([0.194, 0.827, 0], [0.194, 0.977, 0], 0.009, carbon);
  box([0.423, 1.015, 0], [0.103, 0.034, 0.232], black);
  for (let s of [-1, 1]) box([0.42, 1.015, s * 0.119], [0.1, 0.036, 0.018], black);
  // Carbon floor, flared leading edge and rear diffuser
  const floor = [
    [-1.03, 0.082, 0.11, 0.28],
    [-0.89, 0.075, 0.141, 0.73],
    [-0.66, 0.075, 0.133, 0.818],
    [0.58, 0.075, 0.115, 0.819],
    [1.31, 0.085, 0.13, 0.795],
    [1.5, 0.111, 0.161, 0.53],
    [1.87, 0.153, 0.202, 0.51],
    [2.4, 0.235, 0.276, 0.524],
  ];
  hull(floor, carbon, 0.095);
  for (let s of [-1, 1]) {
    tube(
      [
        [-0.84, 0.131, s * 0.776],
        [-0.63, 0.143, s * 0.814],
        [0.2, 0.117, s * 0.814],
        [0.94, 0.12, s * 0.81],
        [1.29, 0.138, s * 0.78],
      ],
      0.012,
      gloss,
    );
    for (let k = 0; k < 3; k++) {
      const z = 0.422 + 0.116 * k;
      grid(10, 1, (u, v) => [-1 + 0.53 * u, 0.1 + (1 - u) * 0.141 * v, s * (z + 0.126 * u)], carbon);
    }
    for (let z of [0.175, 0.346, 0.503])
      plate(
        [
          [1.44, 0.128],
          [2.4, 0.251],
          [2.4, 0.136],
          [1.47, 0.077],
        ],
        z * s,
        0.011,
        black,
      );
    plate(
      [
        [0.63, 0.117],
        [1.28, 0.194],
        [1.32, 0.179],
        [1.31, 0.116],
      ],
      s * 0.78,
      0.022,
      gloss,
    );

    hull(
      [
        [-0.585, 0.35, 0.51, 0.53, 0.235],
        [-0.53, 0.278, 0.562, 0.684, 0.208],
        [-0.365, 0.22, 0.59, 0.754, 0.2],
        [0.02, 0.17, 0.57, 0.79, 0.188],
        [0.52, 0.14, 0.47, 0.69, 0.183],
        [1, 0.14, 0.36, 0.55, 0.156],
        [1.45, 0.15, 0.28, 0.36, 0.141],
        [1.82, 0.16, 0.23, 0.24, 0.112],
      ],
      red,
      0.64,
      s,
      0.054,
    );
    orb([-0.548, 0.418, s * 0.479], [0.064, 0.123, 0.239], gloss, [0, 0, -0.06]);
    orb([-0.584, 0.414, s * 0.493], [0.036, 0.094, 0.21], black);
    tube(
      [
        [-0.56, 0.513, s * 0.266],
        [-0.587, 0.55, s * 0.462],
        [-0.56, 0.544, s * 0.654],
        [-0.511, 0.49, s * 0.727],
      ],
      0.02,
      red,
    );
    // Mirrors and swept stalks
    strut([-0.695, 0.557, s * 0.227], [-0.542, 0.659, s * 0.557], 0.012, carbon);
    strut([-0.488, 0.54, s * 0.52], [-0.54, 0.665, s * 0.583], 0.01, carbon);
    orb([-0.541, 0.67, s * 0.571], [0.051, 0.045, 0.12], red);
    orb([-0.507, 0.67, s * 0.571], [0.025, 0.032, 0.096], glass);
    // Wishbones, track rods, pushrods
    for (let x of [-1.73, 1.83]) {
      for (let tier of [0, 1]) {
        for (let dir of [-1, 1]) {
          const y0 =
            x < 0 ? 0.253 + tier * (dir < 0 ? 0.08 : 0.14) : 0.257 + tier * (dir > 0 ? 0.071 : 0.114);
          const root = [x + dir * (x < 0 ? 0.384 : 0.329), y0, s * 0.047];
          strut(root, [x + 0.031 * dir, 0.246 + tier * 0.197, s * 0.737], 0.021, carbon, 0.016);
        }
      }
      strut([x - 0.14, x < 0 ? 0.378 : 0.373, s * 0.049], [x + 0.038, 0.247, s * 0.743], 0.017, gloss);
      strut([x + 0.24, 0.296, s * 0.082], [x + 0.13, 0.332, s * 0.708], 0.013, carbon);
      const z = x < 0 ? 0.68 : 0.598;
      disk(x, 0.36, s * z, 0.165, 0.085, carbon);
      box([x - 0.102, 0.371, s * (z - 0.055)], [0.134, 0.103, 0.083], black, [0, 0, 0.27]);
      const cover = x < 0 ? 0.66 : 0.583;
      grid(
        24,
        1,
        (u, v) => [
          x + 0.387 * cos(0.2 + 1.54 * u),
          0.36 + 0.391 * sin(0.2 + 1.54 * u),
          s * (cover + 0.077 * v),
        ],
        carbon,
      );
      plate(
        [
          [x - 0.026, 0.476],
          [x + 0.002, 0.738],
          [x + 0.047, 0.739],
          [x + 0.079, 0.515],
        ],
        s * (cover - 0.008),
        0.014,
        carbon,
      );
      strut([x + 0.096, 0.387, s * (cover - 0.027)], [x + 0.378, 0.44, s * cover], 0.011, carbon);
    }
  }
  // Cockpit opening, driver, visor and structural halo
  orb([-0.038, 0.587, 0], [0.448, 0.076, 0.275], gloss);
  orb([-0.045, 0.607, 0], [0.41, 0.075, 0.23], black);
  orb([0.062, 0.702, 0], [0.168, 0.175, 0.157], helmet);
  orb([-0.001, 0.742, 0], [0.127, 0.075, 0.16], gloss);
  orb([-0.017, 0.741, 0], [0.12, 0.058, 0.158], glass);
  strut([-0.455, 0.585, 0], [-0.339, 0.817, 0], 0.03, gloss, 0.024);
  tube(
    [
      [0.343, 0.624, -0.246],
      [0.212, 0.776, -0.24],
      [-0.056, 0.824, -0.236],
      [-0.277, 0.82, -0.149],
      [-0.346, 0.814, 0],
      [-0.277, 0.82, 0.149],
      [-0.056, 0.824, 0.236],
      [0.212, 0.776, 0.24],
      [0.343, 0.624, 0.246],
    ],
    0.03,
    gloss,
    12,
  );
  for (let s of [-1, 1]) {
    tube(
      [
        [0.343, 0.625, s * 0.246],
        [0.213, 0.775, s * 0.24],
        [0.137, 0.798, s * 0.241],
      ],
      0.034,
      red,
      10,
    );
    tube(
      [
        [0.26, 0.638, s * 0.258],
        [0.042, 0.643, s * 0.27],
        [-0.261, 0.632, s * 0.207],
        [-0.426, 0.613, s * 0.045],
      ],
      0.015,
      red,
    );
  }
  strut([-0.998, 0.569, 0], [-0.964, 0.755, 0], 0.007, black, 0.003);

  // Multi-element inverted wings. Each section is a closed cambered foil.
  function wing(x0, chord, span, y0, lift, thickness, material, sweep = 0, bow = 0, camber = 0.015) {
    const section = (u, v) => {
      const t = (1 - cos(u * tau)) / 2,
        z = (2 * v - 1) * span,
        r = Math.abs(2 * v - 1);
      const x = x0 + chord * t + sweep * r * r;
      const y =
        y0 +
        lift * t +
        bow * r * r -
        camber * 4 * t * (1 - t) +
        thickness * sin(tau * u) * (0.67 - 0.42 * t);
      return [x, y, z];
    };
    grid(36, 28, section, material);
    for (const sign of [0, 1]) {
      grid(
        18,
        1,
        (u, v) => {
          const [x, y, z] = section(0.5 * u, sign);
          return [x, mix(y, section(1 - 0.5 * u, sign)[1], v), z];
        },
        material,
      );
    }
  }
  wing(-2.8, 0.287, 0.932, 0.099, 0.042, 0.036, carbon, 0.089, 0.014, 0.009);
  wing(-2.607, 0.16, 0.933, 0.15, 0.044, 0.028, red, 0.074, 0.008, 0.009);
  wing(-2.505, 0.128, 0.928, 0.197, 0.036, 0.023, red, 0.051, 0.004, 0.008);
  wing(-2.407, 0.117, 0.91, 0.232, 0.044, 0.019, gloss, 0.026, -0.021, 0.008);
  for (let s of [-1, 1]) {
    plate(
      [
        [-2.714, 0.085],
        [-2.693, 0.182],
        [-2.604, 0.231],
        [-2.464, 0.287],
        [-2.262, 0.264],
        [-2.286, 0.119],
        [-2.335, 0.084],
      ],
      s * 0.934,
      0.014,
      red,
    );
    plate(
      [
        [-2.714, 0.083],
        [-2.325, 0.083],
        [-2.286, 0.117],
        [-2.615, 0.12],
      ],
      s * 0.946,
      0.038,
      gloss,
    );
    plate(
      [
        [-2.638, 0.12],
        [-2.573, 0.226],
        [-2.483, 0.268],
        [-2.553, 0.129],
      ],
      s * 0.136,
      0.018,
      gloss,
    );
    for (let z of [0.495, 0.794]) {
      strut([-2.499, 0.114, z * s], [-2.391, 0.236, z * s], 0.006, alloy);
      strut([-2.435, 0.162, z * s], [-2.34, 0.241, z * s], 0.006, alloy);
    }
  }
  wing(2.265, 0.346, 0.601, 0.716, 0.141, 0.058, gloss, 0.012, 0.035, 0.046);
  wing(2.489, 0.269, 0.598, 0.81, 0.153, 0.034, red, 0.017, 0.003, 0.026);
  wing(2.168, 0.312, 0.504, 0.416, 0.086, 0.034, carbon, 0, 0.012, 0.016);
  wing(2.344, 0.18, 0.507, 0.511, 0.065, 0.026, carbon, 0, 0.009, 0.012);
  for (let s of [-1, 1]) {
    plate(
      [
        [2.227, 0.332],
        [2.357, 0.334],
        [2.562, 0.441],
        [2.54, 0.582],
        [2.736, 0.635],
        [2.785, 0.719],
        [2.783, 0.949],
        [2.745, 0.98],
        [2.473, 0.972],
        [2.269, 0.844],
        [2.236, 0.766],
        [2.318, 0.629],
      ],
      0.59 * s,
      0.022,
      gloss,
    );
    plate(
      [
        [2.264, 0.736],
        [2.281, 0.835],
        [2.491, 0.961],
        [2.749, 0.969],
        [2.774, 0.942],
        [2.77, 0.727],
        [2.741, 0.695],
        [2.51, 0.698],
      ],
      0.605 * s,
      0.014,
      red,
    );
    for (let i = 0; i < 4; i++)
      plate(
        [
          [2.369 + i * 0.049, 0.508],
          [2.406 + i * 0.049, 0.608],
          [2.42 + i * 0.049, 0.613],
          [2.383 + i * 0.049, 0.499],
        ],
        s * 0.605,
        0.006,
        carbon,
        0.001,
      );
    plate(
      [
        [1.991, 0.297],
        [2.219, 0.3],
        [2.365, 0.73],
        [2.263, 0.744],
        [2.204, 0.661],
      ],
      0.113 * s,
      0.026,
      carbon,
    );
    strut([2.108, 0.34, s * 0.216], [2.232, 0.497, s * 0.497], 0.012, gloss);
  }
  strut([1.957, 0.39, 0], [2.405, 0.43, 0], 0.069, alloy, 0.073);
  strut([2.405, 0.43, 0], [2.412, 0.431, 0], 0.065, black);
  box([2.403, 0.249, 0], [0.052, 0.155, 0.103], gloss);
  for (let i = 0; i < 4; i++) box([2.433, 0.204 + 0.028 * i, 0], [0.013, 0.016, 0.074], led);
  for (let s of [-1, 1])
    for (let x of [-1.73, 1.83]) {
      const front = x < 0,
        z = s * (front ? 0.845 : 0.805),
        half = front ? 0.155 : 0.195,
        y = 0.36;
      const profile = [
        [-half, 0.212],
        [-half, 0.296],
        [-half + 0.004, 0.317],
        [-half + 0.009, 0.331],
        [-half + 0.015, 0.342],
        [-half + 0.023, 0.351],
        [-half + 0.033, 0.357],
        [-half + 0.047, 0.36],
        [-half + 0.062, 0.36],
        [half - 0.062, 0.36],
        [half - 0.047, 0.36],
        [half - 0.033, 0.357],
        [half - 0.023, 0.351],
        [half - 0.015, 0.342],
        [half - 0.009, 0.331],
        [half - 0.004, 0.317],
        [half, 0.296],
        [half, 0.212],
      ];
      grid(
        profile.length - 1,
        84,
        (u, v) => {
          const [dz, r] = profile[Math.round(u * (profile.length - 1))];
          return [x + r * sin(v * tau), y + r * cos(v * tau), z + dz];
        },
        tyre,
        true,
      );
      grid(
        1,
        84,
        (u, v) => [x + 0.361 * sin(v * tau), y + 0.361 * cos(v * tau), z + (u * 2 - 1) * (half - 0.045)],
        contact,
        true,
      );
      for (let t of [-1, 1]) {
        hoop(x, y, z + t * (half - 0.035), 0.357, 0.0013, ring);
        hoop(x, y, z + t * (half - 0.026), 0.3525, 0.0014, ring);
        hoop(x, y, z + t * (half - 0.019), 0.3475, 0.0012, ring);
      }
      const rim = s * 0.992;
      for (const [r, d, m] of [
        [0.227, 0.0045, ring],
        [0.24, 0.002, tyre],
        [0.262, 0.0012, ring],
        [0.315, 0.0014, ring],
      ]) {
        hoop(x, y, s, r, d, m);
      }
      disk(x, y, z, 0.221, half * 2 - 0.019, black);
      hoop(x, y, rim, 0.216, 0.007, wheel);
      hoop(x, y, rim, 0.21, 0.0022, alloy);
      disk(x, y, rim, 0.197, 0.008, wheel);
      hoop(x, y, rim + s * 0.003, 0.194, 0.006, gloss);
      disk(x, y, rim + s * 0.005, 0.144, 0.007, carbon);
      hoop(x, y, rim + s * 0.008, 0.15, 0.003, gloss);
      for (let k = 0; k < 18; k++) {
        const a = (tau * k) / 18;
        box([x + 0.173 * cos(a), y + 0.173 * sin(a), s * 0.998], [0.031, 0.014, 0.004], gloss, [
          0,
          0,
          a + 0.47 * s,
        ]);
      }
      for (let k = 0; k < 6; k++) {
        const a = (tau * k) / 6;
        disk(x + 0.085 * cos(a), y + 0.085 * sin(a), s * 1.001, 0.0055, 0.004, alloy);
      }
      disk(x, y, s * 1, 0.074, 0.013, gloss);
      hoop(x, y, s * 1.007, 0.066, 0.004, wheel);
      hoop(x, y, s * 1.008, 0.049, 0.005, alloy);
      add(new T.CylinderGeometry(0.04, 0.04, 0.014, 12), alloy, [x, y, s * 1.009], [pi / 2, 0, 0]);
      disk(x, y, s * 1.017, 0.029, 0.006, black);
    }

  for (const [material, group] of batches) {
    for (const g of group)
      if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    const geometry = mergeGeometries(group);
    const mesh = new T.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    car.add(mesh);
    for (const g of group) g.dispose();
  }
  return car;
}
