// Run after make site. Pass a root URL for HTTP instead of file://.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const url = process.argv[2] || pathToFileURL(resolve('docs/index.html')).href;
const read = (name) => JSON.parse(readFileSync('data/' + name + '.json', 'utf8'));
const timing = read('timing');
const wake = read('view').metrics.wake;
const cases = read('ahmed');
const bib = readFileSync('site/cite.bib', 'utf8').trim();
const project = 'Lightweight CFD for an F1 Wind Tunnel.';
const repository = 'https://github.com/CIntellifusion/F1-CFD';
const median = (xs) => [...xs].sort((a, b) => a - b)[1];
const serial = median(timing.serial_s);
const parallel = median(timing.parallel_s);
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const executablePath = process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined);
const browser = await chromium.launch({
  executablePath,
  args: process.platform === 'darwin' ? ['--use-angle=metal'] : [],
});
const errors = [];
const output = 'scratch/site';
mkdirSync(output, { recursive: true });
async function pageFor(width, height, reduce = true, touch = false) {
  const p = await browser.newPage({
    viewport: { width, height },
    reducedMotion: reduce ? 'reduce' : 'no-preference',
    hasTouch: touch,
  });
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 240));
  });
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.url(), r.status()]);
  });
  // Keep the OS clipboard untouched and exercise the permission-denied path too.
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(value) {
          if (window.denyCopy) throw new Error('Clipboard blocked');
          window.copiedCitation = value;
        },
      },
    });
  });
  await p.goto(url);
  await p.waitForSelector('body.ready', { timeout: 20000 });
  await p.evaluate(() => document.fonts.ready);
  return p;
}
const snap = async (p, name) => p.screenshot({ path: output + '/' + name + '.jpg', quality: 92 });
const overflow = async (p) =>
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'Horizontal overflow ' + p.viewportSize().width,
  );
const check = async (p, selector, text) =>
  assert((await p.locator(selector).innerText()).includes(text), selector + ' expected ' + text);
async function checkEndSections(p) {
  assert.equal(await p.locator('#speed details, #speed summary').count(), 0);
  assert.equal(await p.locator('#references .kicker, #references p, #cite .kicker').count(), 0);
  assert.deepEqual(await p.locator('#references h2, #references h3, #cite h2, #cite h3').allInnerTexts(), [
    'References',
    'Bib',
  ]);
}
const jump = async (p, id) => {
  await p.locator('#nav a[href="#' + id + '"]').click();
  await p.waitForFunction(
    (id) =>
      document.getElementById(id).getBoundingClientRect().top < 100 ||
      scrollY + innerHeight >= document.documentElement.scrollHeight - 1,
    id,
  );
};
try {
  const p = await pageFor(1440, 940, false);
  await overflow(p);
  assert.equal(await p.title(), project);
  assert.equal((await p.locator('#title').textContent()).trim().replace(/\s+/g, ' '), project);
  await check(p, '#tunnel .kicker', 'V3');
  await check(p, '.gain b', (serial / parallel).toFixed(2) + '×');
  await check(p, '.gain small', serial.toFixed(2) + ' s → ' + parallel.toFixed(2) + ' s');
  assert.equal(await p.locator('a[href="' + repository + '"]').count(), 2);
  assert.equal(await p.locator('a[download]').count(), 0);
  const links = (q) => p.locator(q).evaluateAll((nodes) => nodes.map((a) => a.href));
  for (const href of await links('a[href]')) {
    assert.doesNotMatch(new URL(href).pathname, /\.(csv|json|bin|gz|zip|npz)$/i);
  }
  await snap(p, 'overview');
  assert.equal(await p.locator('#pause').getAttribute('aria-label'), '暂停示踪');
  await p.locator('#pause').click();
  await p.emulateMedia({ reducedMotion: 'reduce' });
  const canvas = p.locator('#screen');
  const before = await canvas.screenshot();
  const { x, y, width, height } = await canvas.boundingBox();
  const start = [x + width * 0.7, y + height * 0.5];
  await p.mouse.move(...start);
  await p.mouse.down();
  await p.mouse.move(start[0] + 80, start[1] + 40, { steps: 6 });
  await p.mouse.up();
  assert(!before.equals(await canvas.screenshot()), 'Orbit did not rotate');
  await p.locator('#reset').click();
  await p.locator('#explore').click();
  await p.waitForSelector('#studio[open]');
  await check(p, '#slice-value', '76%');
  await p.keyboard.press('Space');
  assert.equal(await p.locator('#pause').getAttribute('aria-label'), '暂停示踪');
  await p.keyboard.press('Space');
  await p.locator('#slice').fill('50');
  await check(p, '#slice-value', '50%');
  for (const mode of [1, 2, 3]) {
    await p.locator('[data-mode="' + mode + '"]').click();
    assert.equal(
      await p.locator('[data-mode][aria-pressed="true"]').getAttribute('data-mode'),
      String(mode),
    );
    await p.locator('[data-field="1"]').click();
    await check(p, '#field-label', 'Pa');
    await p.locator('[data-field="0"]').click();
    await check(p, '#field-label', 'm/s');
    if (mode === 1) {
      await p.mouse.move(780, 310);
      await p.waitForSelector('#probe:not([hidden])', { timeout: 3000 });
      await check(p, '#probe', 'Pa');
    }
    if (mode < 3) {
      await p.locator('#slice').fill('0.25');
      await check(p, '#slice-value', '0.25 m');
    }
  }
  for (const sample of wake) {
    await p.locator('#slice').fill(String(sample.distance_from_rear_m));
    await check(p, '#mode-note', sample.mean_u_m_s.toFixed(2) + ' m/s');
    await check(p, '#mode-note', sample.deficit_percent.toFixed(1) + '%');
  }
  await snap(p, 'wake');
  await p.locator('#about').click();
  await p.waitForSelector('#info[open]');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#info', { state: 'hidden' });
  await p.locator('#rate').click();
  await check(p, '#rate', '0.1×');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#dock #stage');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'explore');
  await jump(p, 'speed');
  await check(p, '#speed', (100 * (1 - parallel / serial)).toFixed(1) + '%');
  await check(p, '#speed', String(timing.time_s));
  await check(p, '#speed figcaption', timing.grid.join(' × '));
  assert.deepEqual(await p.locator('.timing .run b').allTextContents(), [
    serial.toFixed(2) + ' s',
    parallel.toFixed(2) + ' s',
  ]);
  await p.waitForSelector('#nav [aria-current][href="#speed"]');
  await snap(p, 'speed');
  await checkEndSections(p);
  await jump(p, 'method');
  await check(p, '#method', 'Werner–Wengle');
  for (const sample of wake) await check(p, '.field-note', sample.mean_u_m_s.toFixed(2));
  const rows = p.locator('#method tbody tr');
  assert.equal(await rows.count(), 4);
  for (const [i, row] of cases.entries()) {
    assert.deepEqual(await rows.nth(i).locator('td').allTextContents(), [
      row.angle_deg + '° / ' + row.h_mm + ' mm',
      row.Cd_exp.toFixed(3),
      row.Cd_surface.toFixed(5),
      row.U_rmse_m_s.toFixed(2),
    ]);
  }
  await snap(p, 'method');
  await jump(p, 'references');
  assert.equal(await p.locator('#references ol').count(), 1);
  const counts = await p.locator('#references ol > li').evaluateAll((items) =>
    items.map((li) => li.querySelectorAll('a[href]').length),
  );
  assert.deepEqual(counts, Array(7).fill(1));
  const references = await links('#references ol > li a');
  assert.equal(new Set(references).size, 7);
  assert(references.every((href) => href.startsWith('https://')));
  assert.deepEqual(references.slice(5), [
    'https://github.com/OpenFOAM/OpenFOAM-13',
    'https://github.com/mrdoob/three.js',
  ]);
  await snap(p, 'references');
  await jump(p, 'cite');
  assert.equal(await p.locator('#bib').textContent(), bib);
  assert(
    bib.startsWith('@misc{') && bib.includes(repository) && bib.replace(/[{}]/g, '').includes(project),
  );
  await snap(p, 'cite');
  await p.locator('#copy').click();
  await check(p, '#copy-result', '引用已复制');
  assert.equal(await p.evaluate(() => window.copiedCitation), bib);
  await p.locator('#lang').click();
  assert.equal(await p.locator('html').getAttribute('lang'), 'en');
  await checkEndSections(p);
  await p.evaluate(() => {
    window.denyCopy = true;
  });
  await p.locator('#copy').click();
  await check(p, '#copy-result', 'Citation selected');
  assert.equal(await p.evaluate(() => getSelection().toString().trim()), bib);
  await jump(p, 'speed');
  await check(p, '#speed', timing.steps + ' steps');
  await snap(p, 'speed-en');
  await jump(p, 'tunnel');
  assert.equal(await p.locator('#pause').getAttribute('aria-label'), 'Resume tracers');
  await check(p, '#explore', 'Explore in 3D');
  await overflow(p);
  await snap(p, 'overview-en');
  await p.close();
  const phone = await pageFor(390, 844, true, true);
  await overflow(phone);
  await snap(phone, 'phone');
  assert.equal(await phone.locator('#pause').getAttribute('aria-label'), '继续示踪');
  await phone.locator('#menu').tap();
  assert.equal(await phone.locator('#menu').getAttribute('aria-expanded'), 'true');
  await jump(phone, 'speed');
  assert.equal(await phone.locator('#menu').getAttribute('aria-expanded'), 'false');
  await snap(phone, 'phone-speed');
  await checkEndSections(phone);
  for (const id of ['references', 'cite']) {
    await phone.locator('#menu').tap();
    await jump(phone, id);
    await overflow(phone);
    await snap(phone, 'phone-' + id);
  }
  assert.equal(await phone.locator('#bib').textContent(), bib);
  await phone.locator('#copy').tap();
  assert.equal(await phone.evaluate(() => window.copiedCitation), bib);
  await phone.locator('.wordmark').first().tap();
  await phone.locator('#expand').tap();
  await phone.locator('[data-mode="1"]').tap();
  await phone.locator('[data-field="1"]').tap();
  await check(phone, '#field-label', 'Pa');
  await overflow(phone);
  await snap(phone, 'phone-studio');
  await phone.locator('#studio .exit').tap();
  for (const width of [320, 360, 390, 430, 545, 700, 768, 800, 981, 1024, 1280, 1920]) {
    await phone.setViewportSize({ width, height: 844 });
    for (const language of ['en', 'zh-CN']) {
      await phone.locator('#lang').tap();
      assert.equal(await phone.locator('html').getAttribute('lang'), language);
      await overflow(phone);
      const title = await phone.locator('#title').boundingBox();
      const wind = await phone.locator('.speed').boundingBox();
      assert(
        title.x + title.width <= wind.x || title.y + title.height <= wind.y || wind.y + wind.height <= title.y,
        'Wind speed overlaps the title at ' + width,
      );
    }
  }
  await phone.close();
  const fallback = await browser.newPage();
  await fallback.addInitScript(() => {
    const old = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type.startsWith('webgl') ? null : old.call(this, type, ...args);
    };
  });
  await fallback.goto(url);
  await fallback.waitForSelector('body.failed');
  await check(fallback, '#status', 'WebGL 2');
  assert(await fallback.locator('#explore').isHidden());
  await check(fallback, '#speed', serial.toFixed(2) + ' s');
  await check(fallback, '#bib', repository);
  await fallback.close();
  assert.deepEqual(errors, []);
  console.log(
    'PASS',
    new URL(url).protocol,
    'V3 wind tunnel, speed, method, references, citation, bilingual layouts, fallback',
  );
} finally {
  await browser.close();
}
