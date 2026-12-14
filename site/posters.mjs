// Regenerate light-weight fallbacks directly from the project renderer.
// First run python3 site/build.py --preview, then this script.
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const executablePath = process.env.CHROME_PATH || (existsSync(mac) ? mac : undefined);
const browser = await chromium.launch({
  executablePath,
  args: process.platform === 'darwin' ? ['--use-angle=metal'] : [],
});
try {
  for (const [name, width, scale] of [
    ['poster', 1440, 1.5],
    ['poster-small', 450, 2],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height: 1000 },
      deviceScaleFactor: scale,
      reducedMotion: 'reduce',
    });
    await page.goto(pathToFileURL(resolve('docs/index.html')).href);
    await page.waitForSelector('body.ready');
    await page.addStyleTag({ content: '.hero,#dock:after,#scene-controls,#mast>*{visibility:hidden}' });
    await page.locator('#screen').screenshot({ path: 'site/media/' + name + '.jpg', quality: 92 });
    await page.close();
  }
} finally {
  await browser.close();
}
