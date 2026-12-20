// Browser smoke test: serves the repo, maps the three.js CDN to node_modules/three (offline CI),
// and checks for JS errors in: title screen, each entrance start, a corrupted save, a phone viewport.
// Run: npm i && npm run test:e2e   (needs Playwright with Chromium installed).
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const THREE = path.join(ROOT, 'node_modules/three');
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.mp3': 'audio/mpeg', '.json': 'application/json' };

const server = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(ROOT)) { r.writeHead(403); return r.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
});

async function page(browser, url, ctxOpt = {}, init) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, ...ctxOpt });
  if (init) await ctx.addInitScript(init);
  const pg = await ctx.newPage();
  const errs = [], missing = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  pg.on('response', (r) => { if (r.status() === 404) missing.push(r.url()); });
  await pg.route(/cdn\.jsdelivr\.net\/npm\/three@[^/]+\/(.*)$/, (rt) => rt.fulfill({ path: path.join(THREE, rt.request().url().replace(/.*three@[^/]+\//, '')), contentType: 'text/javascript' }));
  await pg.route(/fonts\.(googleapis|gstatic)\.com/, (rt) => rt.fulfill({ body: '', contentType: 'text/css' }));
  await pg.goto(url);
  return { ctx, pg, errs, missing };
}

const results = [];
function check(name, ok, detail = '') { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); }

server.listen(0, async () => {
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    // 1. Title screen
    { const t = await page(browser, base); await t.pg.waitForSelector('#btn-start', { state: 'visible' }); await t.pg.waitForTimeout(3000);
      check('title screen loads without errors', !t.errs.length, t.errs.join(' | '));
      check('no missing files', !t.missing.length, t.missing.join(' ')); await t.ctx.close(); }

    // 2. Each entrance starts a game
    for (const ent of ['front', 'dock', 'tunnel']) {
      const t = await page(browser, base + '?debug');
      await t.pg.waitForFunction(() => window.__game && window.__game.S.phase === 'title', null, { timeout: 120000 });
      await t.pg.click('#btn-start'); await t.pg.waitForSelector(`.ent-card[data-ent="${ent}"]`, { state: 'visible' }); await t.pg.click(`.ent-card[data-ent="${ent}"]`);
      await t.pg.waitForTimeout(5000);
      const phase = await t.pg.evaluate(() => window.__game.S.phase);
      const area = await t.pg.evaluate(() => window.__game.chapterId());
      check(`entrance "${ent}" starts the first area`, !t.errs.length && phase === 'play' && area === 1, `phase=${phase} area=${area} ${t.errs.join(' | ')}`);
      await t.ctx.close();
    }

    // 2b. Finishing an area: the lift screen offers the next area, which starts in its hall (no street chase)
    { const t = await page(browser, base + '?debug');
      await t.pg.waitForFunction(() => window.__game && window.__game.S.phase === 'title', null, { timeout: 120000 });
      await t.pg.click('#btn-start'); await t.pg.click('.ent-card[data-ent="dock"]'); await t.pg.waitForTimeout(2000);
      await t.pg.evaluate(() => window.__game.chapterComplete());
      await t.pg.waitForSelector('#btn-chapter-next', { state: 'visible', timeout: 10000 });
      const label = await t.pg.textContent('#btn-chapter-next');
      await t.pg.click('#btn-chapter-next'); await t.pg.waitForTimeout(4000);
      const st = await t.pg.evaluate(() => ({ phase: window.__game.S.phase, room: window.__game.S.room, area: window.__game.chapterId(), obj: document.getElementById('objectives').children.length }));
      check('area complete -> lift -> next area hall', !t.errs.length && st.phase === 'play' && st.area === 2 && st.room === 0 && st.obj > 0, `${label} ${JSON.stringify(st)} ${t.errs.join(' | ')}`);
      // Facility map: area 3 opens only now; continue resumes area 2
      await t.pg.evaluate(() => { window.__game.S.phase = 'title'; });
      await t.pg.evaluate(() => window.__game.openZones());
      const map = await t.pg.evaluate(() => ({ locked: document.querySelectorAll('.chapter-card.locked').length, open: document.querySelectorAll('.cc-start').length }));
      check('facility map locks later areas', map.open === 2 && map.locked === 6, JSON.stringify(map));
      await t.ctx.close(); }

    // 3. Corrupted saves never block the boot
    { const t = await page(browser, base, {}, () => { localStorage.setItem('facility:settings', '{"schema":"biofacility","version":1,"sum":"x","data":{'); localStorage.setItem('arthropod-run-v1', 'not json'); });
      await t.pg.waitForSelector('#btn-start', { state: 'visible' }); await t.pg.waitForTimeout(2000);
      check('corrupted save boots to the title', !t.errs.length, t.errs.join(' | ')); await t.ctx.close(); }

    // 4. Legacy settings are imported
    { const t = await page(browser, base + '?debug', {}, () => { if (!sessionStorage.done) { localStorage.setItem('arthropod-gallery-settings-v1', JSON.stringify({ quality: 'medium', sens: 1.7 })); sessionStorage.done = 1; } });
      await t.pg.waitForFunction(() => window.__game, null, { timeout: 30000 });
      const s = await t.pg.evaluate(() => JSON.parse(localStorage.getItem('facility:settings')).data);
      check('legacy settings imported', s.quality === 'medium' && s.sens === 1.7, JSON.stringify(s)); await t.ctx.close(); }

    // 5. Phone (landscape, touch)
    { const d = devices['Pixel 7 landscape'] || devices['Pixel 5 landscape'];
      const t = await page(browser, base, d); await t.pg.waitForSelector('#btn-start', { state: 'visible' }); await t.pg.waitForTimeout(2000);
      check('phone viewport loads without errors', !t.errs.length, t.errs.join(' | ')); await t.ctx.close(); }
  } catch (e) { check('harness', false, e.message); }
  await browser.close(); server.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
});
