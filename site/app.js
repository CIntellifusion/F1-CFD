'use strict';
const $ = (id) => document.getElementById(id),
  all = (q) => Array.from(document.querySelectorAll(q));
let en = false;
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

// Clipboard APIs can be unavailable on file://. Leave the citation selected then.
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('bib').textContent);
    $('copy-result').textContent = lang('引用已复制', 'Citation copied');
  } catch {
    getSelection().selectAllChildren($('bib'));
    $('copy-result').textContent = lang(
      '引用已选中，按 ⌘C 或 Ctrl+C 复制',
      'Citation selected. Press ⌘C or Ctrl+C.',
    );
  }
};

const media = matchMedia('(prefers-reduced-motion: reduce)');
const studio = $('studio');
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
  scene?.play(!document.hidden && !$('info').open && (studio.open || visible) && !paused);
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
  if (failed) return;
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
  if (waiting && visible) launch();
};
window.sceneError = (error) => {
  console.warn('WebGL viewer unavailable', error);
  failed = true;
  scene?.play(false);
  if (studio.open) studio.close();
  document.body.classList.remove('ready');
  document.body.classList.add('failed');
  $('status').textContent = lang(
    '当前浏览器无法显示三维流场，请启用 WebGL 2。',
    'WebGL 2 is required for the 3D view.',
  );
};
function asset(src, next) {
  const script = document.createElement('script');
  script.src = src;
  script.onerror = window.sceneError;
  if (next) script.onload = next;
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
  $('copy-result').textContent = '';
  syncPlayback();
  navigate();
  if (failed) window.sceneError('No renderer');
}
$('lang').onclick = () => {
  en = !en;
  localize();
};
localize();
asset('field.js', () => asset('tunnel.js'));
