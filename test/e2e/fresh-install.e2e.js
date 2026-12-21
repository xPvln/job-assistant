'use strict';
// A friend's first run: fresh app data → onboarding → pair the Chrome extension →
// "test apply" (dry run) on a LinkedIn-style job → nothing sent. Real Electron + real Chromium.
const path = require('path'); const fs = require('fs'); const os = require('os');
const { _electron, chromium } = require('playwright');
const PAGE = fs.readFileSync(path.join(__dirname, 'easyapply.e2e.js'), 'utf8').match(/const PAGE = `([\s\S]*?)`;/)[1];
(async () => {
  const errs = [];
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'fresh-'));
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.resolve('.'), '--user-data-dir=' + ud] });
  const cv = path.join(ud, 'CV.pdf'); fs.writeFileSync(cv, '%PDF-1.4\n%%EOF\n');
  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, cv);
  const w = await app.firstWindow();
  w.on('pageerror', e => errs.push(e.message)); w.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await w.waitForTimeout(1500);
  const next = async () => { await w.locator('button.btn.primary.lg').click(); await w.waitForTimeout(600); };
  await next();
  await w.fill('input[placeholder="مثل: محمد عبدالله الأحمد"]', 'Friend Test'); await w.fill('input[placeholder="05xxxxxxxx"]', '0550000000'); await next();
  const t = w.locator('input[placeholder="اكتب المسمى واضغط Enter"]'); await t.fill('Landscape Engineer'); await t.press('Enter'); await next();
  await w.locator('input[type=number]').first().fill('3'); await next();
  await w.locator('button:has-text("اختر")').first().click(); await w.waitForTimeout(600); await next();
  await next(); await next();                       // mail (skip), sources
  await w.locator('label.check input').check(); await next(); await next(); await next();
  await w.waitForTimeout(1200);
  const token = await w.evaluate(() => window.api.chromeToken());
  // friend's Chrome with the extension shipped inside the app
  const ext = path.resolve('extension');
  const ctx = await chromium.launchPersistentContext(path.join(ud, 'chrome'), { headless: false, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  await ctx.route('https://www.linkedin.com/**', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE }));
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const id = sw.url().split('/')[2];
  const pop = await ctx.newPage(); await pop.goto(`chrome-extension://${id}/popup.html`);
  await pop.fill('#tok', token); await pop.click('#save');
  let connected = false;
  for (let i = 0; i < 30 && !connected; i++) { await w.waitForTimeout(700); connected = (await w.evaluate(() => window.api.getState())).chromeStatus.connected; }
  const popState = await pop.locator('#st').innerText();
  const r = connected ? await w.evaluate(() => window.api.testApply('https://www.linkedin.com/jobs/view/123/')) : null;
  const pg = ctx.pages().find(p => p.url().includes('/jobs/view/'));
  const sent = pg ? await pg.evaluate(() => window.sent) : null;
  console.log(JSON.stringify({ connected, popState, test: r && { status: r.status, reason: r.reason, steps: (r.trace || []).length }, sent, errs: errs.slice(0, 5) }));
  const ok = connected && r && r.status === 'dry' && !sent && !errs.length;
  console.log(ok ? 'FRESH INSTALL E2E PASS' : 'FRESH INSTALL E2E FAIL');
  await ctx.close(); await app.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
