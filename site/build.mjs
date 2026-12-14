// Build a static site with relative URLs for both file:// and HTTP.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';

const text = (path) => readFileSync(path, 'utf8');
const read = (path) => JSON.parse(text(path));
const write = (name, value) => writeFileSync('docs/' + name, value);
const fieldDir = process.argv[2] || 'data';
const meta = read(fieldDir + '/view.json');
const field = readFileSync(fieldDir + '/view.gz');
assert.equal(meta.model.version, 3);
assert.deepEqual([meta.nx, meta.ny, meta.nz, meta.steps, meta.Uin], [528, 120, 240, 2700, 50]);
assert.equal(gunzipSync(field).length, 8 * meta.nx * meta.viewNY * meta.viewNZ);

const timing = read('data/timing.json');
const times = (arr) => arr.map((t) => t.toFixed(3)).join(' / ');
function median(arr) {
  assert.equal(arr.length, 3);
  return [...arr].sort((a, b) => a - b)[1];
}
const serial = median(timing.serial_s);
const parallel = median(timing.parallel_s);
assert.equal(timing.serial_median_s, serial);
assert.equal(timing.parallel_median_s, parallel);
assert.deepEqual(timing.grid, [264, 60, 120]);
assert.equal(timing.steps, 240);
assert.equal(timing.full_run.steps, meta.steps);
assert.deepEqual(timing.full_run.grid, [meta.nx, meta.ny, meta.nz]);
const ahmed = read('data/ahmed.json');
const mainCase = ahmed.find((r) => r.angle_deg === 25 && r.h_mm === 10);
const cells = ahmed.map(
  (r) =>
    `<tr><td>${r.angle_deg}° / ${r.h_mm} mm</td><td>${r.Cd_exp.toFixed(3)}</td>` +
    `<td>${r.Cd_surface.toFixed(5)}</td><td>${r.U_rmse_m_s.toFixed(2)}</td></tr>`,
);
const vars = {
  fullTime: Math.round(timing.full_run.wall_s),
  bias: (100 * (mainCase.Cd_surface / mainCase.Cd_exp - 1)).toFixed(1),
  speedup: (serial / parallel).toFixed(2),
  saving: (100 * (1 - parallel / serial)).toFixed(1),
  width: ((100 * parallel) / serial).toFixed(3),
  serial: serial.toFixed(2),
  parallel: parallel.toFixed(2),
  seq: times(timing.serial_s),
  par: times(timing.parallel_s),
  rows: cells.join('\n'),
  bib: text('site/cite.bib').trim(),
  wake1: meta.metrics.wake[0].mean_u_m_s.toFixed(2),
  wake3: meta.metrics.wake[1].mean_u_m_s.toFixed(2),
};
const html = text('site/index.html').replace(/{{(\w+)}}/g, (_, key) => {
  assert.ok(Object.hasOwn(vars, key), 'Unknown placeholder: ' + key);
  return vars[key];
});

mkdirSync('docs/fonts', { recursive: true });
for (const name of [
  'mark.svg',
  'style.css',
  'app.js',
  'fonts/OFL.txt',
  'fonts/archivo-latin-standard-normal.woff2',
  'fonts/archivo-latin-standard-italic.woff2',
]) {
  copyFileSync('site/' + name, 'docs/' + name);
}
for (const name of ['poster.jpg', 'poster-small.jpg']) copyFileSync('site/media/' + name, 'docs/' + name);
write('meta.js', 'window.META=' + JSON.stringify(meta) + ';');
write('field.js', 'window.FIELD="' + field.toString('base64') + '";');
write('credits.txt', text('THIRD_PARTY.md') + '\n' + text('site/fonts/OFL.txt'));
await build({
  entryPoints: ['site/tunnel.js'],
  bundle: true,
  format: 'iife',
  minify: true,
  target: 'es2021',
  outfile: 'docs/tunnel.js',
  banner: { js: '/*! ' + text('node_modules/three/LICENSE') + ' */' },
});
write('index.html', html);
console.log('Built V3 project page in docs/ using ' + fieldDir + '/view.gz');
