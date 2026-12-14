'use strict';
const $ = (id) => document.getElementById(id),
  all = (q) => Array.from(document.querySelectorAll(q));
const { scores, time, wake } = window.RESULTS;
// A local JSON link may open in the current tab instead of downloading.
if (location.protocol === 'file:') {
  const json = new Blob([JSON.stringify(time, null, 2) + '\n'], { type: 'application/json' });
  document.querySelector('a[download="timing.json"]').href = URL.createObjectURL(json);
}
let en = false,
  selected = 0,
  method = 2,
  command = 0;
const lang = (zh, english) => (en ? english : zh);
const icon = (b, name) => b.querySelector('use').setAttribute('href', '#i-' + name);
function label(b, text) {
  b.title = text;
  b.setAttribute('aria-label', text);
}
function setGroup(attr, index) {
  all('[data-' + attr + ']').forEach((b) =>
    b.setAttribute('aria-pressed', Number(b.dataset[attr]) === index),
  );
}
function buttons(attr, fn) {
  all('[data-' + attr + ']').forEach((b) => (b.onclick = () => fn(Number(b.dataset[attr]))));
}

// All plotted values and fractions use full precision. Only format at display time.
function benchmark(index) {
  selected = index;
  setGroup('case', selected);
  const runs = scores[index],
    [, a, b] = runs;
  const ref = b.Cd_exp;
  function graph(key, unit, title, limit, reference) {
    const drag = key === 'Cd_surface',
      val = (n) => n.toFixed(drag ? 5 : 2);
    const err = (d) => Math.abs(d[key] - reference);
    const change = 100 * (1 - err(b) / err(a));
    const pct = (x) => (100 * x) / limit + '%';
    const note = drag
      ? lang('实测 ', 'Measured ') +
        ref.toFixed(3) +
        '　/　' +
        lang('V4 偏差 ', 'V4 bias ') +
        (b.Cd_bias_pct > 0 ? '+' : '') +
        b.Cd_bias_pct.toFixed(2) +
        '%'
      : lang('三个截面 · 2,520 个测点', 'Three planes · 2,520 probes');
    const metric = drag
      ? lang('阻力绝对误差', 'Absolute drag error')
      : lang('速度误差', 'Velocity RMSE');
    return (
      '<article><h3>' +
      title +
      '</h3><div class="value"><b>' +
      val(b[key]) +
      '</b> ' +
      unit +
      '<small><strong>↓ ' +
      change.toFixed(2) +
      '%</strong> ' +
      (en ? metric + ' vs V3' : '较 V3 的' + metric + '降幅') +
      '</small></div>' +
      '<div class="bars">' +
      runs
        .map(
          (d, i) =>
            '<div><span>V' +
            (i + 2) +
            '</span><div class="track"><i style="width:' +
            pct(d[key]) +
            '"></i>' +
            (drag ? '<u style="left:' + pct(ref) + '"></u>' : '') +
            '</div><b>' +
            val(d[key]) +
            '</b></div>',
        )
        .join('') +
      '</div><p class="chart-foot">' +
      (drag ? '<i></i>' : '') +
      note +
      '</p></article>'
    );
  }
  $('charts').innerHTML =
    graph(
      'Cd_surface',
      '',
      lang('表面阻力系数', 'Surface drag coefficient') + ' C<sub>D</sub>',
      0.66,
      ref,
    ) + graph('U_rmse_m_s', 'm/s', lang('尾流轴向速度 RMSE', 'Wake velocity RMSE'), 20, 0);
  $('station-data').innerHTML = [80, 200, 500]
    .map((mm) => {
      const k = 'RMSE_' + mm,
        delta = b[k] - a[k];
      return (
        '<tr><td>' +
        mm +
        ' mm</td>' +
        runs.map((r) => '<td>' + r[k].toFixed(2) + '</td>').join('') +
        '<td class="' +
        (delta > 0 ? 'worse' : 'better') +
        '">' +
        (delta > 0 ? '+' : '−') +
        Math.abs(delta).toFixed(2) +
        '</td></tr>'
      );
    })
    .join('');
  const max = [80, 200, 500].sort(
    (m, n) => a['RMSE_' + n] - b['RMSE_' + n] - (a['RMSE_' + m] - b['RMSE_' + m]),
  )[0];
  const gain = (a['RMSE_' + max] - b['RMSE_' + max]).toFixed(2);
  $('insight').textContent = lang(
    '当前工况下，车后 ' + max + ' mm 的改善最大。相较 V3，该截面的速度 RMSE 降低了 ' + gain + ' m/s。',
    'The largest gain is ' +
      max +
      ' mm downstream, where RMSE falls by ' +
      gain +
      ' m/s from V3 to V4.',
  );
  const times = time.elapsed_s;
  const wall =
    times.V3.toFixed(2) +
    ' → ' +
    times.V4.toFixed(2) +
    ' s (+' +
    (100 * times.relative_change).toFixed(1) +
    '%)';
  $('timing').textContent =
    lang('25°、15 mm 短算例的平均用时从 V3 到 V4 增加了 ', 'Runtime rose by ') +
    (100 * times.relative_change).toFixed(1) +
    '%' +
    lang('。', ' on the short 25°, 15 mm case.');
  const trials = time.runs.map((t) => t.elapsed_s.toFixed(2)).join(' / ');
  $('runtime').textContent = lang(
    '25°、15 mm 短算例在同一台机器上按 V3、V4、V4、V3 的顺序运行。四次用时为 ' +
      trials +
      ' s，平均用时 ' +
      wall +
      '。每版只有两个样本。',
    'Short 25°, 15 mm case on the same machine. V3, V4, V4 and V3 took ' +
      trials +
      ' s, respectively. Mean ' +
      wall +
      ', with just two trials per version.',
  );
}
buttons('case', benchmark);
function compare(p) {
  $('split').style.setProperty('--pos', p + '%');
  $('divider').value = p;
  $('v3-tag').hidden = p < 16;
  $('v4-tag').hidden = p > 84;
  $('divider').setAttribute('aria-valuetext', 'V3 ' + p + '%, V4 ' + (100 - p) + '%');
  setGroup('view', p === 0 || p === 100 ? p : 50);
}
$('divider').oninput = (e) => compare(Number(e.target.value));
buttons('view', compare);
function statistics() {
  $('wake-numbers').innerHTML = wake[0]
    .map((w, i) => {
      const d = w.distance_from_rear_m;
      return (
        '<div><small>' +
        lang('车后 ' + d + ' m', d + ' m downstream') +
        '　/　V3 → V4</small><strong>' +
        w.mean_u_m_s.toFixed(2) +
        ' <span>→</span> ' +
        wake[1][i].mean_u_m_s.toFixed(2) +
        ' <em>m/s</em></strong></div>'
      );
    })
    .join('');
}

// Grid schematic. The V4 lengths illustrate quantized openings on one plane.
function diagram(index) {
  method = index;
  setGroup('method', method);
  const edge = (x) => 56 + 0.00131 * (x - 135) ** 2;
  const top = (x) => 36 + 40 * Math.ceil((edge(x) - 36) / 40);
  let path = '',
    faces = '',
    arrows = '';
  for (let x = 30; x < 510; x += 40) {
    const y = top(x + 20);
    path += 'L' + x + ' ' + y + 'h40';
    const open = Math.floor((edge(x) - 36) / 40) * 40 + 36;
    const height = Math.round((edge(x) - open) / 5) * 5;
    if (height > 0)
      faces += '<path d="M' + x + ' ' + open + 'v' + height + '" stroke="#ff5246" stroke-width="4"/>';
    if (x % 80 === 30) {
      const h = method === 1 ? y - 12 : Math.max(20, edge(x + 14) - 21);
      arrows +=
        '<path d="M' +
        x +
        ' ' +
        h +
        'h39l-7-5m7 5-7 5" fill="none" stroke="#8ce0e6" stroke-width="2"/>';
    }
  }
  const curve = Array.from(
    { length: 481 },
    (_, i) => (i ? 'L' : 'M') + (i + 30) + ' ' + edge(i + 30),
  ).join('');
  $('diagram').querySelector('svg').innerHTML =
    '<defs><pattern id="mesh" patternUnits="userSpaceOnUse" width="40" height="40" x="30" y="36"><path d="M0 40V0H40" fill="none" stroke="#687786"/></pattern></defs>' +
    '<path fill="#273749" d="' +
    (method === 2 ? curve : 'M30 276' + path) +
    'V276H30Z"/><path fill="url(#mesh)" d="M30 0h480v276H30z"/>' +
    '<path d="' +
    curve +
    '" stroke="#f8fbff" stroke-width="2" ' +
    (method === 2 ? '' : 'stroke-dasharray="6 5"') +
    ' fill="none"/>' +
    (method === 2
      ? faces
      : '<path d="M30 ' + top(50) + path + '" fill="none" stroke="#ff5246" stroke-width="3"/>') +
    arrows +
    '<text x="55" y="238" fill="#fff" font-size="23" font-weight="600" font-family="monospace">' +
    ['A = 0 / 1', 'τw  ·  Werner–Wengle', 'F = A · u'][index] +
    '</text>';
  $('diagram').querySelector('figcaption').textContent = lang(
    '示意图　/　白线表示曲面，红线表示' + (index === 2 ? '部分开放的网格面。' : '阶梯边界。'),
    'Schematic  /  White is the surface. Red marks ' +
      (index === 2 ? 'partial openings.' : 'the staircase wall.'),
  );
}
buttons('method', diagram);
const commands = [
  'git clone https://github.com/CIntellifusion/F1-CFD.git\ncd F1-CFD\nnpm ci\nmake site\npython3 site/serve.py',
  'make check-data\npython3 -m pip install -r requirements.txt\nmake smoke\nmake check-v4',
  'npm ci\npython3 -m pip install -r requirements.txt\nmake f1-v4\nmake ahmed-v4',
];
function commandsView(i) {
  command = i;
  setGroup('command', i);
  $('command').textContent = commands[i];
  $('cmd-note').textContent = [
    lang('构建完成后，访问 http://127.0.0.1:8000', 'Open http://127.0.0.1:8000 once built.'),
    lang(
      'check-data 离线运行。完整验证需要 C++17，并从 ERCOFTAC 获取实验数据。',
      'check-data runs offline. Full validation uses C++17 and downloads reference data from ERCOFTAC.',
    ),
    lang(
      '需 C++17 和实验数据。请在副本中重跑，避免覆盖已归档的结果。',
      'Requires C++17 and experimental inputs. Work on a copy to preserve the archived runs.',
    ),
  ][i];
}
buttons('command', commandsView);
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(commands[command]);
    $('cmd-note').textContent = lang('已复制命令', 'Commands copied');
  } catch {
    const sel = getSelection();
    sel.selectAllChildren($('command'));
    $('cmd-note').textContent = lang(
      '已选中命令，请按 ⌘C 或 Ctrl+C',
      'Commands selected. Press ⌘C or Ctrl+C.',
    );
  }
};

const media = matchMedia('(prefers-reduced-motion: reduce)');
const movie = $('movie'),
  video = movie.querySelector('video'),
  studio = $('studio');
let scene = null,
  failed = false,
  waiting = false,
  visible = true,
  paused = media.matches;
let mode = 0,
  field = 0,
  rate = 1;
const values = [76, 0.36, 0, 1],
  bounds = [
    [5, 100, 1],
    [0.04, 1.4, 0.01],
    [-1.5, 1.5, 0.01],
    [0.1, 5, 0.01],
  ];
const rates = [0.02, 0.05, 0.1, 0.25, 1];
function syncPlayback() {
  scene?.play(
    !document.hidden && !movie.open && !$('info').open && (studio.open || visible) && !paused,
  );
  icon($('pause'), paused ? 'play' : 'pause');
  label($('pause'), paused ? lang('继续示踪', 'Resume tracers') : lang('暂停示踪', 'Pause tracers'));
}
new IntersectionObserver(([e]) => {
  visible = e.isIntersecting;
  syncPlayback();
}).observe($('tunnel'));
media.addEventListener('change', () => {
  if (media.matches) paused = true;
  syncPlayback();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) video.pause();
  syncPlayback();
});
$('pause').onclick = () => {
  paused = !paused;
  syncPlayback();
};
$('reset').onclick = () => scene?.home();
$('rate').onclick = () => {
  rate = (rate + 1) % rates.length;
  scene.setRate(rates[rate]);
  $('rate').textContent = rates[rate] + '×';
};
$('about').onclick = () => {
  $('info').showModal();
  syncPlayback();
};
$('watch').onclick = () => {
  movie.showModal();
  syncPlayback();
  video.play().catch(() => {});
};
movie.onclose = () => {
  video.pause();
  syncPlayback();
};
$('info').onclose = syncPlayback;
for (const d of all('dialog')) {
  d.querySelector('.exit').onclick = () => d.close();
  d.onclick = (e) => {
    if (e.target === d && d !== studio) d.close();
  };
}
function section(n, reset = false) {
  mode = n;
  setGroup('mode', n);
  setGroup('field', field);
  const p = values[n],
    slider = $('slice'),
    m = window.META;
  [slider.min, slider.max, slider.step] = bounds[n];
  slider.value = p;
  $('fields').hidden = !n;
  $('slice-name').textContent = lang(
    ['流线密度', '离地高度', '横向位置', '距车尾'],
    ['Density', 'Height', 'Offset', 'From rear'],
  )[n];
  $('slice-value').textContent = n ? p.toFixed(2) + ' m' : p + '%';
  const pressure = n && field;
  $('field-label').textContent = pressure
    ? lang('相对静压 / Pa', 'Gauge pressure / Pa')
    : lang('流速 / m/s', 'Flow speed / m/s');
  $('field-scale').querySelector('i').style.background = scene.ramp(pressure);
  const scale = pressure
    ? [-1, -0.5, 0, 0.5, 1].map((k) => Math.round(k * 0.5 * m.rho * m.Uin * m.Uin))
    : [0, 20, 40, 60, '80+'];
  $('field-scale').querySelector('.ticks').innerHTML = scale
    .map((x) => '<span>' + x + '</span>')
    .join('');
  $('mode-title').textContent = lang(
    ['三维绕流', '水平剖面', '纵向剖面', '车后 ' + p.toFixed(2) + ' m'],
    ['Streamlines', 'Horizontal slice', 'Longitudinal slice', p.toFixed(2) + ' m downstream'],
  )[n];
  let note = lang('指向截面读取局部流速和相对静压。', 'Point at the slice for speed and pressure.');
  if (!n)
    note = lang(
      '拖动旋转，滚轮缩放。粒子沿 0.432 s 的末帧速度场运动。',
      'Drag to rotate, scroll to zoom. Tracers follow the field at 0.432 s.',
    );
  if (n === 3) {
    const u = (2.8 + p - m.origin[0]) / m.h - 0.5,
      i = Math.floor(u);
    const avg = m.profile[i] + (u - i) * (m.profile[i + 1] - m.profile[i]);
    note =
      lang('框内平均轴向速度 ', 'Mean axial speed ') +
      avg.toFixed(2) +
      ' m/s  ·  ' +
      lang('速度亏损 ', 'deficit ') +
      (100 * (1 - avg / m.Uin)).toFixed(1) +
      '%';
  }
  $('mode-note').textContent = note;
  scene.setMode(n, field, p, reset);
}
buttons('mode', (i) => section(i, true));
buttons('field', (i) => {
  field = i;
  section(mode);
});
$('slice').oninput = (e) => {
  values[mode] = Number(e.target.value);
  section(mode);
};
function launch() {
  if (failed) {
    $('watch').click();
    return;
  }
  if (!scene) {
    waiting = true;
    $('status').textContent = lang('正在加载三维流场…', 'Loading the flow field…');
    return;
  }
  if (studio.open) return;
  studio.showModal();
  $('mount').append($('stage'));
  scene.setExpanded(true);
  section(0, true);
  syncPlayback();
  $('screen').focus({ preventScroll: true });
}
$('explore').onclick = $('expand').onclick = launch;
studio.onclose = () => {
  $('dock').append($('stage'));
  scene?.setExpanded(false);
  syncPlayback();
  $('explore').focus({ preventScroll: true });
};
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenu();
  if (!studio.open || $('info').open || e.target.matches('input,button')) return;
  if (e.code === 'KeyR') scene.home();
  if (e.code === 'Space') {
    e.preventDefault();
    $('pause').click();
  }
});
window.sceneLoaded = (s) => {
  scene = s;
  document.body.classList.add('ready');
  $('status').textContent = '';
  syncPlayback();
  if (waiting && visible && !movie.open) launch();
};
window.sceneError = (error) => {
  console.warn('WebGL viewer unavailable', error);
  failed = true;
  scene?.play(false);
  if (studio.open) studio.close();
  document.body.classList.remove('ready');
  document.body.classList.add('failed');
  $('status').textContent = lang(
    '三维视图不可用，可观看视频或查阅剖面。',
    '3D unavailable. Video and slices are still available.',
  );
};
function asset(src, next) {
  const script = document.createElement('script');
  script.src = src;
  script.onerror = window.sceneError;
  script.onload = next;
  document.head.append(script);
}
function closeMenu() {
  $('mast').classList.remove('open');
  $('menu').setAttribute('aria-expanded', 'false');
}
$('menu').onclick = () => {
  const open = $('mast').classList.toggle('open');
  $('menu').setAttribute('aria-expanded', open);
};
document.addEventListener('click', (e) => {
  if (!e.target.closest('#menu')) closeMenu();
});
const links = all('#nav a');
let navPending = false;
function navigate() {
  let section = links[0];
  for (const l of links)
    if ($(l.hash.slice(1)).getBoundingClientRect().top <= innerHeight * 0.34) section = l;
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 64) section = links.at(-1);
  for (const link of links)
    if (link === section) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  navPending = false;
}
addEventListener(
  'scroll',
  () => {
    if (!navPending) {
      navPending = true;
      requestAnimationFrame(navigate);
    }
  },
  { passive: true },
);
function localize() {
  document.documentElement.lang = en ? 'en' : 'zh-CN';
  document.title =
    'F1 Wind Tunnel — ' +
    lang('交互式赛车风洞与 Ahmed Body 基准测试', 'Interactive CFD & Ahmed Body Benchmark');
  for (const el of all('[data-en]')) {
    if (!el.dataset.zh) el.dataset.zh = el.textContent;
    el.textContent = lang(el.dataset.zh, el.dataset.en);
  }
  $('lang').querySelector('span').textContent = lang('EN', '中文');
  label($('lang'), lang('English', '切换为中文'));
  label(document.querySelector('.repository'), lang('在 GitHub 查看源码', 'View on GitHub'));
  label($('menu'), lang('导航菜单', 'Menu'));
  label($('reset'), lang('复位视角', 'Reset view'));
  label($('expand'), lang('展开风洞', 'Open wind tunnel'));
  benchmark(selected);
  statistics();
  diagram(method);
  commandsView(command);
  syncPlayback();
  navigate();
  if (failed) window.sceneError('No renderer');
}
$('lang').onclick = () => {
  en = !en;
  localize();
};
localize();
compare(50);
const fieldPayload = document.createElement('script');
fieldPayload.type = 'application/octet-stream';
fieldPayload.id = 'data';
document.body.append(fieldPayload);
asset('field.js', () => asset('tunnel.js', () => {}));
