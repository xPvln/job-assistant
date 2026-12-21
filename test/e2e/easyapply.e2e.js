'use strict';
// Real Chromium + Musaed extension + bridge, against a local copy of a LinkedIn-style
// Easy Apply flow (served by request interception). Run: xvfb-run -a node test/e2e/easyapply.e2e.js
const path = require('path');
const { chromium } = require('playwright');
const bridge = require('../../src/main/bridge');
const drivers = require('../../src/main/drivers');
const LI = require('../../src/main/sources/linkedin');
const TOKEN = 'test_token_easyapply_1';
const PAGE = `<!doctype html><html lang="ar"><body style="height:2200px"><nav>nav</nav><main>
<h1>Landscape Engineer</h1><div data-testid="expandable-text-box">We need a landscape engineer with 2+ years experience in Riyadh.</div>
<button aria-label="التقديم السهل لهذه الوظيفة.">التقديم السريع</button></main>
<dialog id="d"><h2>تقدّم إلى ACME</h2><div id="body"></div><button aria-label="رفض" id="x">×</button><div id="btns"></div></dialog>
<script>
const steps=[
 ()=>'<label for=em>Email address*</label><select id=em required><option></option><option selected>t@example.com</option></select><label for=ph>Mobile phone number*</label><input id=ph type=tel required value="">',
 ()=>'<input type=radio name=cv checked aria-label="CV.pdf"><span>CV.pdf</span>',
 ()=>'<label for=y>How many years of work experience do you have with landscaping?*</label><input id=y required><div><div><div><input type=radio name=rel aria-label="Are you willing to relocate?"></div>Yes</div><div><div><input type=radio name=rel aria-label="Are you willing to relocate?"></div>No</div></div><label for=en>What is your level of proficiency in English?*</label><select id=en required><option>تحديد خيار</option><option>Conversational</option><option>Professional</option></select>',
 ()=>'<p>Review your application</p>'];
let i=0; window.clicks=[]; window.sent=false;
document.addEventListener('click',e=>clicks.push(e.isTrusted),true);
function render(){ const d=document.getElementById('d'); document.getElementById('body').innerHTML=steps[i](); const b=document.getElementById('btns'); b.innerHTML=''; 
  const lab=i<2?'التالي':i===2?'مراجعة':'إرسال الطلب'; const n=document.createElement('button'); n.textContent=lab; n.onclick=()=>{ if(i===2){ const y=document.getElementById('y').value; if(!y){return;} } if(lab==='إرسال الطلب'){ window.sent=true; document.getElementById('body').innerHTML='تم إرسال طلبك'; b.innerHTML=''; return;} i++; render(); }; b.appendChild(n); }
document.querySelector('[aria-label^="التقديم السهل"]').onclick=e=>{ document.getElementById('d').showModal(); i=0; render(); };
document.getElementById('x').onclick=()=>{ document.getElementById('d').close(); const a=document.createElement('dialog'); a.innerHTML='<p>هل تريد حفظ هذه الاستمارة؟</p><button>إهمال</button><button>حفظ</button>'; document.body.appendChild(a); a.showModal(); a.querySelector('button').onclick=()=>a.close(); };
</script></body></html>`;
(async () => {
  bridge.start({ token: () => TOKEN });
  const ext = path.resolve('extension');
  const ctx = await chromium.launchPersistentContext('/tmp/ea-' + Date.now(), { headless: false, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  await ctx.route('https://www.linkedin.com/**', r => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: PAGE }));
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  await sw.evaluate((t) => chrome.storage.local.set({ token: t }), TOKEN);
  for (let i = 0; i < 40 && !bridge.connected(); i++) { await sw.evaluate(() => connect()).catch(() => {}); await new Promise(r => setTimeout(r, 500)); }
  if (!bridge.connected()) { console.log('no bridge'); process.exit(1); }
  const prof = { fullName: 'Test User', email: 't@example.com', phone: '0550000000', cities: ['الرياض'], yearsExp: 3, titles: ['Landscape Engineer'], nationality: 'سعودي' };
  const d = drivers.chrome(bridge, 'CV.pdf');
  const mk = (dry) => ({ profile: prof, aiKeys: {}, cvPath: '', evaluate: () => ({ ok: true }), external: true, easyApply: true, dryRun: dry, trace: [] });
  await d.load('https://www.linkedin.com/jobs/view/123/', 1500); console.log('URL', await d.url()); console.log('INFO', JSON.stringify(await d.run('readJobPage')).slice(0,200)); console.log('PI', JSON.stringify(await d.run('pageInfo'))); { const pg0 = ctx.pages().find(p => p.url().includes('/jobs/view/123')); console.log('BTN', await pg0.evaluate(() => [...document.querySelectorAll('button')].map(b => (b.getAttribute('aria-label')||'') + '|' + b.innerText).join(' ;; '))); }
  const c1 = mk(true);
  const r1 = await LI.apply(d, { id: 't', url: 'https://www.linkedin.com/jobs/view/123/', title: '', text: '' }, c1);
  console.log('DRY:', r1.status, r1.reason, JSON.stringify(c1.trace.map(t => [t.step, t.answered, t.missing])));
  const c2 = mk(false);
  const r2 = await LI.apply(d, { id: 't', url: 'https://www.linkedin.com/jobs/view/124/', title: '', text: '' }, c2);
  const pg = ctx.pages().find(p => p.url().includes('linkedin.com/jobs/view/124'));
  const st = await pg.evaluate(() => ({ sent: window.sent, untrusted: window.clicks.filter(x => !x).length, clicks: window.clicks.length }));
  console.log('REAL:', r2.status, r2.reason || '', JSON.stringify(st));
  const ok = r1.status === 'dry' && r2.status === 'applied' && st.sent && st.untrusted === 0;
  console.log(ok ? 'EASY APPLY E2E PASS' : 'EASY APPLY E2E FAIL');
  await d.close(); await ctx.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
