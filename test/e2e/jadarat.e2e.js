'use strict';
// Jadarat through the real extension in Chromium, on a stand-in for jadarat.sa.
const path = require('path');
const { chromium } = require('playwright');
const bridge = require('../../src/main/bridge');
const drivers = require('../../src/main/drivers');
const jadarat = require('../../src/main/sources/jadarat');
const TOKEN = 'test_token_123456';
let mode = 'out'; const applied = [];
const card = (t, c, a) => `<div class="card"><div>${t}</div><div>${c}</div><div>تاريخ النشر: 20/12/2026 الرياض القطاع الخاص</div><button onclick="details('${t}')">التفاصيل</button> ${a}</div>`;
const page = () => mode === 'rejected' ? '<title>Request Rejected</title>The requested URL was rejected. Please consult with your administrator.'
  : `<!doctype html><meta charset="utf-8"><body><div class="choices"><div class="choices__item--choice">مهندس زراعي</div></div><button onclick="void 0">تطبيق الاختيارات</button><div id="m"></div>
<script>
const btn=${JSON.stringify(mode === 'in' ? '<button>تقديم</button>' : '<button>سجل الدخول للتقديم</button>')};
setTimeout(()=>{document.getElementById('m').innerHTML=${JSON.stringify(card('مهندس زراعي', 'شركة أ', '%%') + card('مهندس زراعي', 'شركة ب', 'تم التقديم') + card('مهندس زراعي', 'شركة ج', '%%').replace('الرياض', 'مكة المكرمة'))}.replace(/%%/g,btn)},1500);
function details(t){document.getElementById('m').innerHTML='<div>'+t+' الرياض دوام كامل 9000 الخبرة العملية 2</div><button onclick="ask()">تقديم</button>'}
function ask(){const d=document.createElement('div');d.setAttribute('role','dialog');d.innerHTML='هل أنت متأكد من التقديم؟ <button onclick="done()">تقديم</button>';document.body.append(d)}
function done(){fetch('/applied');document.getElementById('m').textContent='تم التقديم بنجاح'}
</script>`;
(async () => {
  bridge.start({ token: () => TOKEN });
  const ext = path.resolve('extension');
  const ctx = await chromium.launchPersistentContext('/tmp/jd-profile-' + Date.now(), { headless: false, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  await ctx.route('https://jadarat.sa/**', r => { if (r.request().url().endsWith('/applied')) applied.push(1); return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: page() }); });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  await sw.evaluate((t) => chrome.storage.local.set({ token: t }), TOKEN);
  for (let i = 0; i < 40 && !bridge.connected(); i++) { await sw.evaluate(() => connect()).catch(() => {}); await new Promise(r => setTimeout(r, 500)); }
  if (!bridge.connected()) throw new Error('not connected');
  const prof = { fullName: 'T', titles: ['مهندس زراعي'], cities: ['الرياض'], exclude: [], blocked: [], maxYears: 5, minSalary: 0 };
  const d = drivers.chrome(bridge, 'CV.pdf'); const logs = []; const seen = new Set();
  const go = () => jadarat.run(d, prof, { limit: 5, isKnown: id => seen.has(id), log: m => logs.push(m), onResult: r => seen.add(r.job.id) });
  const n0 = ctx.pages().length; await bridge.call('openJadarat', {}, 15000); let opened = false;
  for (let i = 0; i < 20 && !opened; i++) { await new Promise(r => setTimeout(r, 500)); opened = (await sw.evaluate(() => chrome.tabs.query({}).then(t => t.map(x => x.url || x.pendingUrl)))).includes(jadarat.EXPLORE); }
  opened = opened && ctx.pages().length === n0 + 1;
  const out = await go(); mode = 'rejected'; const rej = await go(); mode = 'in'; const yes = await go(); const again = await go();
  await d.close(); const loginStillOpen = ctx.pages().some(p => p.url() === jadarat.EXPLORE);
  console.log(JSON.stringify({ opened, out, rej, yes, again: again.results.length, applied: applied.length, loginStillOpen, logs }, null, 1));
  const ok = opened && out.signedIn === false && rej.signedIn === null && yes.signedIn === true && yes.results.map(r => r.status).join() === 'applied,skipped,skipped' && yes.results[2].reason.includes('المدينة') && again.results.length === 0 && applied.length === 1 && loginStillOpen;
  console.log(ok ? 'JADARAT E2E PASS' : 'JADARAT E2E FAIL'); await ctx.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
