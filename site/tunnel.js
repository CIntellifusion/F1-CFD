// Render the archived velocity field, never a procedural substitute.
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeRibbons, loadField, sample, stops, press, magnitude } from '../web/field.js';
import { makeSections } from '../web/sections.js';
import { studio } from '../web/studio.js';

async function createTunnel() {
  const $ = (id) => document.getElementById(id),
    m = window.META;
  const canvas = $('screen'),
    stage = $('stage');
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.93;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(29, 1, 0.04, 150);
  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = 1.56;
  controls.minDistance = 2.7;
  controls.maxDistance = 48;
  const { car, render } = studio(renderer, scene);
  await loadField();
  const paths = makeRibbons(),
    line = paths.uniforms,
    cuts = makeSections();
  scene.add(paths.mesh, cuts.mesh);
  let mode = 0,
    field = 0,
    time = 0,
    expanded = false,
    playing = false,
    dirty = true;
  let rate = 0.05,
    pending = 0,
    last = 0;
  const prefs = [76, 0.36, 0, 1],
    ray = new T.Raycaster(),
    origin = new T.Vector2();

  function frame(now) {
    pending = 0;
    if (playing) time += Math.min(0.08, (now - last) / 1000) * rate;
    last = now;
    line.clock.value = cuts.clock.value = time;
    render(camera, dirty);
    dirty = false;
    if (playing) pending = requestAnimationFrame(frame);
  }
  function invalidate() {
    dirty = true;
    if (!pending) pending = requestAnimationFrame(frame);
  }
  function home() {
    const a = camera.aspect;
    const k = Math.max(1, 1.7 / a);
    const d = prefs[3];
    const config = [
      [-33, 18, 8.7 * k, -0.1, 0.39, 0],
      [0, 89.98, 14.35 * k, 1.14, prefs[1], 0],
      [0, 1, 13.4 * k, 1.14, 1.12, prefs[2]],
      [-39, 15, (11.1 + 0.9 * d) * k, 0.78 + d * 0.46, 0.75, 0],
    ];
    // Shift only the projection for the opening view, keeping the orbit pivot on the car.
    const narrow = stage.clientWidth <= 790;
    const [az, el, r, x, y, z] = expanded
      ? config[mode]
      : [
          -34,
          18,
          narrow
            ? Math.max(8.3, 10.8 / a)
            : Math.max(7.32, (stage.clientWidth < 980 ? 16.9 : 16.1) / a),
          -0.18,
          0.42,
          0,
        ];
    const rad = Math.PI / 180;
    controls.target.set(x, y, z);
    camera.position.setFromSphericalCoords(r, (90 - el) * rad, az * rad).add(controls.target);
    camera.lookAt(controls.target);
    controls.update();
    invalidate();
  }
  function resize() {
    const w = stage.clientWidth,
      h = stage.clientHeight;
    if (!w || !h) return;
    const right = expanded || w <= 790 ? 0 : 0.172;
    const lower = expanded ? -0.033 : 0.002;
    camera.setViewOffset(w, h, -w * right, -h * lower, w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.8));
    renderer.setSize(w, h, false);
    line.height.value = canvas.height;
    home();
  }
  function draw() {
    car.visible = mode === 0 || mode === 3;
    paths.mesh.visible = car.visible;
    line.density.value = mode === 3 ? 0.28 : expanded ? prefs[0] / 100 : 0.77;
    line.intensity.value = mode === 3 ? 0.54 : 1.05;
    cuts.draw(mode, prefs[mode], field, mode === 3 ? 0.94 : 1);
    $('probe').hidden = true;
    invalidate();
  }
  function setExpanded(active) {
    expanded = active;
    controls.enableZoom = controls.enablePan = active;
    canvas.style.touchAction = active ? 'none' : 'pan-y';
    if (!active) mode = 0;
    resize();
    draw();
  }
  function probe(e) {
    if (!mode || e.buttons || !expanded) return;
    const rect = canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left,
      cy = e.clientY - rect.top,
      box = $('probe');
    ray.setFromCamera(origin.set((2 * cx) / rect.width - 1, 1 - (2 * cy) / rect.height), camera);
    const hit = ray.intersectObject(cuts.mesh)[0];
    if (!hit) {
      box.hidden = true;
      return;
    }
    const { x, y, z } = hit.point,
      v = [];
    box.hidden = false;
    box.textContent = sample(x, y, z, v, true)
      ? magnitude(v).toFixed(1) +
        ' m/s   ' +
        Math.round(v[3]) +
        ' Pa\n' +
        [x, y, z].map((n) => n.toFixed(2)).join('  ') +
        ' m'
      : document.documentElement.lang === 'en'
        ? 'Solid'
        : '固体区域';
    box.style.left = Math.max(4, Math.min(rect.width - box.offsetWidth - 8, cx + 14)) + 'px';
    box.style.top = Math.max(4, cy - box.offsetHeight - 8) + 'px';
  }
  canvas.addEventListener('pointermove', probe);
  canvas.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') probe(e);
  });
  canvas.addEventListener('pointerleave', () => {
    $('probe').hidden = true;
  });
  controls.addEventListener('change', () => {
    invalidate();
    $('probe').hidden = true;
  });
  canvas.onkeydown = (e) => {
    if (!e.key.startsWith('Arrow')) return;
    e.preventDefault();
    const v = camera.position.clone().sub(controls.target),
      s = new T.Spherical().setFromVector3(v);
    s.theta += e.key === 'ArrowLeft' ? -0.13 : e.key === 'ArrowRight' ? 0.13 : 0;
    s.phi = T.MathUtils.clamp(
      s.phi + (e.key === 'ArrowUp' ? -0.1 : e.key === 'ArrowDown' ? 0.1 : 0),
      0.01,
      1.55,
    );
    camera.position.setFromSpherical(s).add(controls.target);
    controls.update();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  canvas.addEventListener('webglcontextlost', () => window.sceneError(), { once: true });
  setExpanded(false);
  frame(performance.now());
  return {
    setExpanded,
    home,
    setMode(next, f, value, reset) {
      mode = next;
      field = f;
      prefs[next] = value;
      draw();
      if (reset) home();
    },
    setRate(r) {
      rate = r;
    },
    play(active) {
      if (active === playing) return;
      playing = active;
      if (playing) {
        last = performance.now();
        if (!pending) pending = requestAnimationFrame(frame);
      }
    },
    ramp(pressure) {
      return (
        'linear-gradient(90deg,' +
        (pressure ? press : stops)
          .map(
            ([n, c]) =>
              '#' + c.toString(16).padStart(6, '0') + ' ' + (pressure ? 50 * (1 + n) : 1.25 * n) + '%',
          )
          .join(',') +
        ')'
      );
    },
  };
}
createTunnel().then(window.sceneLoaded).catch(window.sceneError);
