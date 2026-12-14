// Run after make site. Pass a root URL for HTTP / video seeking checks.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const url = process.argv[2] || pathToFileURL(resolve('docs/index.html')).href;
const http = url.startsWith('http');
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
  await p.goto(url);
  await p.waitForSelector('body.ready', { timeout: 20000 });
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
  await snap(p, 'overview');
  assert.equal(await p.locator('#pause').getAttribute('aria-label'), '暂停示踪');
  await p.locator('#pause').click();
  await p.emulateMedia({ reducedMotion: 'reduce' });
  const canvas = p.locator('#screen');
  const before = await canvas.screenshot();
  await p.mouse.move(980, 390);
  await p.mouse.down();
  await p.mouse.move(1060, 430, { steps: 6 });
  await p.mouse.up();
  assert(!before.equals(await canvas.screenshot()), 'Orbit did not rotate');
  await p.locator('#reset').click();
  await p.locator('#explore').click();
  await p.waitForSelector('#studio[open]');
  for (const mode of [1, 2, 3]) {
    await p.locator('[data-mode="' + mode + '"]').click();
    await p.locator('[data-field="1"]').click();
    await check(p, '#field-label', 'Pa');
    await p.locator('[data-field="0"]').click();
    await check(p, '#field-label', 'm/s');
    if (mode === 1) {
      await p.mouse.move(780, 310);
      await p.waitForSelector('#probe:not([hidden])', { timeout: 3000 });
      await check(p, '#probe', 'Pa');
    }
  }
  await check(p, '#mode-note', '28.78');
  await p.locator('#slice').fill('3');
  await check(p, '#mode-note', '38.65');
  await snap(p, 'wake');
  await p.locator('#about').click();
  await p.keyboard.press('Escape');
  await p.waitForSelector('#info', { state: 'hidden' });
  await p.locator('#rate').click();
  await check(p, '#rate', '0.1×');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#dock #stage');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'explore');
  await p.locator('#watch').click();
  await p.waitForFunction(() => document.querySelector('video').currentTime > 0.1);
  await p.locator('video').evaluate((v) => {
    v.currentTime = 19;
  });
  await p.waitForFunction(() => {
    const v = document.querySelector('video');
    return !v.seeking && v.currentTime >= 19 && v.videoWidth === 1280;
  });
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.querySelector('video').paused);
  await jump(p, 'benchmark');
  await snap(p, 'benchmark');
  for (const [i, cd] of ['0.30792', '0.34232', '0.32062', '0.31789'].entries()) {
    await p.locator('[data-case="' + i + '"]').click();
    await check(p, '#charts', cd);
  }
  assert.equal(await p.locator('td.worse').count(), 2);
  await p.locator('summary').click();
  await check(p, '#runtime', '36.1%');
  await jump(p, 'comparison');
  await p
    .locator('#split img')
    .last()
    .evaluate((n) => n.decode());
  await snap(p, 'comparison');
  await p.locator('[data-view="100"]').click();
  assert(await p.locator('#v4-tag').isHidden());
  await p.locator('#divider').fill('24');
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.locator('#divider').inputValue(), '25');
  await jump(p, 'method');
  for (const i of [0, 1, 2]) await p.locator('[data-method="' + i + '"]').click();
  await jump(p, 'code');
  for (const [i, s] of ['make site', 'make check-v4', 'make f1-v4'].entries()) {
    await p.locator('[data-command="' + i + '"]').click();
    await check(p, '#command', s);
  }
  await p.locator('#lang').click();
  await check(p, '#charts', 'Measured 0.279');
  await check(p, '#nav [aria-current]', 'Reproduce');
  await snap(p, 'code-en');
  await p.locator('.wordmark').first().click();
  assert.equal(await p.locator('#pause').getAttribute('aria-label'), 'Resume tracers');
  const repository = 'https://github.com/CIntellifusion/F1-CFD';
  assert.equal(await p.locator('a[href="' + repository + '"]:not([download])').count(), 2);
  assert.equal(await p.locator('a[href$=".zip"]').count(), 0);
  await p.locator('[data-command="0"]').click();
  await check(p, '#command', 'git clone ' + repository + '.git');
  for (const name of ['benchmark.csv', 'timing.json']) {
    const download = p.waitForEvent('download', { timeout: 6000 });
    await p
      .locator('a[download="' + name + '"]')
      .first()
      .click();
    const file = await download;
    assert(readFileSync(await file.path()).equals(readFileSync('docs/' + name)));
  }
  await p.close();
  const phone = await pageFor(390, 844, true, true);
  await overflow(phone);
  await snap(phone, 'phone');
  assert.equal(await phone.locator('#pause').getAttribute('aria-label'), '继续示踪');
  await phone.locator('#menu').tap();
  await jump(phone, 'benchmark');
  await snap(phone, 'phone-benchmark');
  await phone.locator('.wordmark').first().tap();
  await phone.locator('#expand').tap();
  await phone.locator('[data-mode="1"]').tap();
  await snap(phone, 'phone-studio');
  await phone.locator('#studio .exit').tap();
  for (const width of [320, 360, 430, 768, 800, 1024, 1280, 1920]) {
    await phone.setViewportSize({ width, height: 844 });
    for (let lang = 0; lang < 2; lang++) {
      await phone.locator('#lang').tap();
      await overflow(phone);
    }
  }
  await phone.close();
  if (http) {
    const r = await fetch(new URL('tour.mp4', url), { headers: { Range: 'bytes=1024-1535' } });
    assert.equal(r.status, 206);
    assert.equal((await r.arrayBuffer()).byteLength, 512);
  }
  const fallback = await browser.newPage();
  await fallback.addInitScript(() => {
    const old = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type.startsWith('webgl') ? null : old.call(this, type, ...args);
    };
  });
  await fallback.goto(url);
  await fallback.waitForSelector('body.failed');
  assert(await fallback.locator('#watch').isVisible());
  assert(await fallback.locator('#explore').isHidden());
  await check(fallback, '#charts', '0.30792');
  await fallback.close();
  assert.deepEqual(errors, []);
  console.log(
    'PASS ' +
      (http ? 'HTTP + Range' : 'local file') +
      ', 3D, probes, video, comparisons, bilingual layouts, pause, keyboard, touch, fallback, download bytes',
  );
} finally {
  await browser.close();
}
