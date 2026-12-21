'use strict';
// End-to-end: app bridge <-> real Chromium with the Musaed extension loaded.
// Run: xvfb-run -a node test/e2e/extension.e2e.js
const path = require('path');
const { chromium } = require('playwright');
const bridge = require('../../src/main/bridge');
const drivers = require('../../src/main/drivers');
const F = require('../../src/main/formfill');

const TOKEN = 'test_token_123456';
const HTML = `<!doctype html><html><body style="height:2000px">
<h1>Apply</h1>
<label for="n">Full name *</label><input id="n" required>
<label for="e">Email *</label><input id="e" type="email" required>
<label for="y">How many years of experience do you have? *</label><input id="y" required>
<label for="l">What is your level of proficiency in English? *</label><select id="l" required><option>Select an option</option><option>Conversational</option><option>Professional</option></select>
<fieldset><legend>Are you willing to relocate?</legend>
<label><input type="radio" name="rel" value="y" aria-label="Are you willing to relocate?">Yes</label>
<label><input type="radio" name="rel" value="n" aria-label="Are you willing to relocate?">No</label></fieldset>
<div style="margin-top:900px"><button id="go">Submit application</button></div>
<script>
window.log=[];
document.addEventListener('click',e=>log.push(['click',e.target.id||e.target.tagName,e.isTrusted]),true);
document.addEventListener('input',e=>log.push(['input',e.target.id,e.isTrusted]),true);
document.getElementById('go').addEventListener('click',e=>{window.submitted=e.isTrusted;});
</script></body></html>`;

(async () => {
  bridge.start({ token: () => TOKEN });
  const ctx = await chromium.launchPersistentContext('/tmp/musaed-ext-profile-' + Date.now(), {
    headless: false,
    args: [`--disable-extensions-except=${path.resolve('extension')}`, `--load-extension=${path.resolve('extension')}`]
  });
  await ctx.route('https://musaed.test/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: HTML }));
  let sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  await sw.evaluate((t) => chrome.storage.local.set({ token: t }), TOKEN);
  await sw.evaluate(() => new Promise(r => chrome.runtime.onMessage.dispatch ? r() : r()));
  await sw.evaluate(() => { self.dispatchEvent && 0; return true; });
  for (let i = 0; i < 40 && !bridge.connected(); i++) { await sw.evaluate(() => connect()).catch(() => {}); await new Promise(r => setTimeout(r, 500)); }
  console.log('connected:', bridge.connected(), bridge.status());
  if (!bridge.connected()) process.exit(1);

  const d = drivers.chrome(bridge, 'CV.pdf');
  await d.load('https://musaed.test/form.html', 800);
  console.log('url:', await d.url());
  const { fields } = await F.scan(d, '');
  const prof = { fullName: 'Test User', email: 't@example.com', phone: '0550000000', cities: ['الرياض'], yearsExp: 3, titles: [] };
  const { answers, missing } = await F.resolve(fields, prof, {}, {}, null);
  console.log('fields', fields.length, 'answers', answers.length, 'missing', missing);
  await F.fill(d, answers);
  const sel = await d.run('markByText', '^(submit application)$');
  await d.click(sel);
  await new Promise(r => setTimeout(r, 800));
  const page = ctx.pages().find(p => p.url().startsWith('https://musaed.test'));
  const res = await page.evaluate(() => ({ n: document.getElementById('n').value, e: document.getElementById('e').value, y: document.getElementById('y').value, l: document.getElementById('l').value, rel: document.querySelector('input[name=rel]:checked')?.value, submitted: window.submitted, untrusted: window.log.filter(x => x[0] === 'click' && !x[2]).length }));
  console.log('result:', res);
  const ok = res.n === 'Test User' && res.e === 't@example.com' && res.y === '3' && res.l === 'Professional' && res.rel === 'y' && res.submitted === true && res.untrusted === 0;
  console.log(ok ? 'E2E PASS' : 'E2E FAIL');
  await d.close(); await ctx.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
