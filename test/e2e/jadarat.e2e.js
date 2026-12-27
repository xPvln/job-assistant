'use strict';
// Jadarat through the real extension in Chromium, on a stand-in for jadarat.sa.
const path = require('path');
const { chromium } = require('playwright');
const bridge = require('../../src/main/bridge');
const drivers = require('../../src/main/drivers');
const jadarat = require('../../src/main/sources/jadarat');
const TOKEN = 'test_token_123456';
let mode = 'out'; const applied = [];
// Behaves like the real site: a narrow window hides the filters behind a button (with a
// second copy of them), every load forgets the filter, and lists take seconds to load.
const page = () => mode === 'rejected' ? '<title>Request Rejected</title>The requested URL was rejected. Please consult with your administrator.'
  : `<!doctype html><meta charset="utf-8"><body>
<div style="display:none" class="wide"><div class="choices"><div class="choices__item--choice" onclick="pick=this.textContent">مهندس زراعي</div></div><button onclick="apply()">تطبيق الاختيارات</button></div>
<a class="btn filter-button" href="#" onclick="setTimeout(()=>document.getElementById('nf').style.display='block',700);return false">F</a>
<div style="display:none" id="nf"><div class="choices"><div class="choices__item--choice" onclick="pick=this.textContent">مهندس زراعي</div></div><button onclick="apply()">تطبيق الاختيارات</button></div>
<div id="m"></div><button aria-label="go to previous page" onclick="go(-1)">p</button><button aria-label="go to next page" onclick="go(1)">n</button>
<script>
let pick='',on=false,pg=0; const M=document.getElementById('m');
const B=${JSON.stringify(mode === 'in' ? '<button>تقديم</button>' : '<button>سجل الدخول للتقديم</button>')};
const card=(t,c,city,a)=>'<div class="card"><div>'+t+'</div><div>'+c+'</div><div>تاريخ النشر: 20/12/2026 '+city+' القطاع الخاص</div><button onclick="details()">التفاصيل</button> '+a+'</div>';
const P=[[card('مهندس زراعي','شركة ب','الرياض',''),card('مهندس زراعي','شركة ج','مكة المكرمة',B)],[card('مهندس زراعي','شركة أ','الرياض',B)]];
function show(){M.innerHTML='';const [p,n]=document.querySelectorAll('[aria-label]');p.disabled=pg===0;n.disabled=!on||pg===1;setTimeout(()=>{M.innerHTML=on?P[pg].join(''):card('محاسب','شركة د','الرياض',B)},3900)}
function apply(){on=pick==='مهندس زراعي';pg=0;show()} function go(d){pg+=d;show()} show();
function details(){M.innerHTML='<div>مهندس زراعي الرياض رقم الإعلان 734521 دوام كامل '+(window.lo?'7,500 الى 8,000':'9,000 الى 9,500')+' الخبرة العملية 2</div><button onclick="ask()">تقديم</button>'}
function ask(){const d=document.createElement('div');d.setAttribute('role','dialog');d.innerHTML='هل أنت متأكد من التقديم؟ <button onclick="done()">تقديم</button>';document.body.append(d)}
function done(){fetch('/applied');M.textContent='تم التقديم بنجاح'}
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
  const prof = { fullName: 'T', titles: ['مهندس زراعي'], cities: ['الرياض'], exclude: [], blocked: [], maxYears: 5, minSalary: 9000 };
  const d = drivers.chrome(bridge, 'CV.pdf'); const logs = []; const seen = new Set();
  const go = () => jadarat.run(d, prof, { limit: 5, isKnown: id => seen.has(id), log: m => logs.push(m), onResult: r => seen.add(r.job.id) });
  const n0 = ctx.pages().length; await bridge.call('openJadarat', {}, 15000); let opened = false;
  for (let i = 0; i < 20 && !opened; i++) { await new Promise(r => setTimeout(r, 500)); opened = (await sw.evaluate(() => chrome.tabs.query({}).then(t => t.map(x => x.url || x.pendingUrl)))).includes(jadarat.EXPLORE); }
  opened = opened && ctx.pages().length === n0 + 1;
  const out = await go(); mode = 'rejected'; const rej = await go(); mode = 'in'; const yes = await go(); const again = await go();
  await d.close(); const loginStillOpen = ctx.pages().some(p => p.url() === jadarat.EXPLORE);
  console.log(JSON.stringify({ opened, out, rej, yes, again: again.results.length, applied: applied.length, loginStillOpen, logs }, null, 1));
  const ok = opened && out.signedIn === false && rej.signedIn === null && yes.signedIn === true && yes.results.map(r => r.status).join() === 'skipped,skipped,applied' && yes.results[1].reason.includes('المدينة') && yes.results[2].job.company === 'شركة أ' && again.results.length === 0 && applied.length === 1 && loginStillOpen;
  console.log(ok ? 'JADARAT E2E PASS' : 'JADARAT E2E FAIL'); await ctx.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
