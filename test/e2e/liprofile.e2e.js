'use strict';
// Real Chromium + extension: "Set up my LinkedIn" against local LinkedIn-like pages.
const path = require('path'); const fs = require('fs'); const os = require('os');
const { chromium } = require('playwright');
const bridge = require('../../src/main/bridge');
const drivers = require('../../src/main/drivers');
const LP = require('../../src/main/sources/liprofile');
const B = require('../../src/main/browser');
const TOKEN = 'test_token_liprof_1';
const shell = (inner) => `<!doctype html><html><head><meta charset="utf-8"></head><body><nav>n</nav><main>${inner}</main><script>window.log=[];document.addEventListener('click',e=>log.push(e.isTrusted),true);</script></body></html>`;
const dlg = (field, extra = '') => shell(`<dialog open><div contenteditable="true" aria-label="${field}">old</div>${extra}<button onclick="window.saved=document.querySelector('[contenteditable]').innerText; this.closest('dialog').close(); fetch('/__saved?'+encodeURIComponent(window.saved))">حفظ</button></dialog>`);
const PAGES = {
  '/in/me/': shell('<button aria-label="Profile photo"><img src="data:image/gif;base64,R0lGOD"></button><button aria-label="تحرير صورة الخلفية">bg</button><p>Open to work · Everyone on LinkedIn</p><script>history.replaceState(null,"","/in/test-user/")</script>'),
  '/in/test-user/': shell(`<button aria-label="Profile photo"><img src="data:image/gif;base64,R0lGOD"></button>
   <dialog id=pd><button id=up>Update</button></dialog>
   <dialog id=crop><p>crop</p><button onclick="fetch('/__saved?photo:'+window.fileName);this.closest('dialog').close()">Save photo</button></dialog>
   <script>document.querySelector('[aria-label="Profile photo"]').onclick=()=>document.getElementById('pd').showModal();
   document.getElementById('up').onclick=()=>{const i=document.createElement('input');i.type='file';i.onchange=()=>{window.fileName=i.files[0]&&i.files[0].name;document.getElementById('pd').close();document.getElementById('crop').showModal();};i.click();};</script>`),
  '/in/test-user/edit/intro/': dlg('Headline'),
  '/in/test-user/edit/forms/summary/new/': dlg('About'),
  '/in/test-user/details/skills/': shell('<a href="/in/test-user/details/skills/edit/forms/1/" aria-label="Edit Softscape skill">x</a>'),
  '/in/test-user/skills/edit/forms/new/': shell(`<dialog open><input aria-label="Skill*" role="combobox" oninput="document.getElementById('lb').innerHTML='<li role=option>'+this.value+'</li><li role=option>Other</li>'"><ul role=listbox id=lb></ul><button onclick="fetch('/__saved?skill:'+document.querySelector('input').value);this.closest('dialog').close()">حفظ</button></dialog>`)
};
// the forms as LinkedIn builds them today: no labels on the boxes, month / year lists, a tick for "current"
const months = '<option value="">Month</option>' + Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}">m${i + 1}</option>`).join(''); const years = '<option value="">Year</option>' + Array.from({ length: 30 }, (_, i) => `<option value="${2026 - i}">${2026 - i}</option>`).join('');
const inp = (l) => `<div><p>${l}</p><div><input type="text" oninput="document.getElementById('lb')?.remove();const u=document.createElement('ul');u.id='lb';u.innerHTML='<li role=option>'+this.value+'</li><li role=option>'+this.value+' Group</li>';u.onclick=()=>u.remove();this.after(u)"></div></div>`;
const sv = (k) => `<button onclick="const d=this.closest('dialog');fetch('/__saved?${k}:'+encodeURIComponent(JSON.stringify({i:[...d.querySelectorAll('input[type=text]')].map(x=>x.value),s:[...d.querySelectorAll('select')].map(x=>x.value),c:[...d.querySelectorAll('input[type=checkbox]')].map(x=>x.checked),t:d.querySelector('[contenteditable]')?.innerText})));d.close()">حفظ</button>`;
const D = (h, k) => shell(`<dialog open>${h}${sv(k)}</dialog>`);
const row = (k, id, t) => `<div><div><a href="/in/test-user/details/${k}/edit/forms/${id}/">${t}</a><a aria-label="Edit" href="/in/test-user/details/${k}/edit/forms/${id}/">e</a></div></div>`;
Object.assign(PAGES, {
  '/in/test-user/details/experience/': shell(`<a href="/in/test-user/details/experience/edit/forms/new/">+</a><section>${row('experience', 11, 'Sales Representative Najd Trading Co. Aug 2026 - Present')}${row('experience', 12, 'Old Role Old Firm 2019 ' + 'x '.repeat(100))}</section>`),
  '/in/test-user/details/education/': shell(''), '/in/test-user/details/languages/': shell(row('languages', 5, 'Arabic Native')), '/in/test-user/details/certifications/': shell(''),
  '/in/test-user/details/experience/edit/forms/new/': D(`<label>notify<input type="checkbox"></label>${inp('المسمى الوظيفي*')}${inp('المنظمة*')}${inp('الموقع')}<select><option value="">x</option><option value="LocationType_ON_SITE">On-site</option></select><div><input id=cur type="checkbox" checked aria-label="أعمل هنا حاليًا"></div><select>${months}</select><select>${years}</select><div id=end></div><div><input type=checkbox><span>إنهاء المنصب الحالي</span></div><div contenteditable="true" role="textbox" aria-label="Highlights, maximum 2,000 characters"></div><script>const E=()=>{document.getElementById('end').innerHTML=document.getElementById('cur').checked?'':'<select>${months}</select><select>${years}</select>'};document.getElementById('cur').onchange=E;E()</script>`, 'exp'),
  '/in/test-user/details/experience/edit/forms/11/': D('<div contenteditable="true" role="textbox" aria-label="Highlights, maximum 2,000 characters"></div>', 'desc'),
  '/in/test-user/details/education/edit/forms/new/': D(`${inp('School*')}${inp('Degree')}${inp('Field')}<select>${months}</select><select>${years}</select><select>${months}</select><select>${years}</select>`, 'edu'),
  '/in/test-user/details/languages/edit/forms/new/': D(`${inp('Language*')}<select><option value="">x</option><option value="LanguageProficiency_LIMITED_WORKING">a</option><option value="LanguageProficiency_PROFESSIONAL_WORKING">b</option><option value="LanguageProficiency_NATIVE_OR_BILINGUAL">c</option></select>`, 'lang')
});
(async () => {
  const saved = [];
  bridge.start({ token: () => TOKEN });
  const ext = path.resolve('extension');
  const ctx = await chromium.launchPersistentContext('/tmp/lp-' + Date.now(), { headless: false, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
  await ctx.route('https://www.linkedin.com/**', r => { const u = new URL(r.request().url()); if (u.pathname === '/__saved') { saved.push(decodeURIComponent(u.search.slice(1))); return r.fulfill({ status: 204, body: '' }); } const p = PAGES[u.pathname]; return r.fulfill({ status: p ? 200 : 404, contentType: 'text/html; charset=utf-8', body: p || 'nf' }); });
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  await sw.evaluate((t) => chrome.storage.local.set({ token: t }), TOKEN);
  for (let i = 0; i < 40 && !bridge.connected(); i++) { await sw.evaluate(() => connect()).catch(() => {}); await new Promise(r => setTimeout(r, 500)); }
  // a photo file the driver is allowed to send
  const pdir = '/tmp/lp-' + Date.now() + '-ud/photos'; fs.mkdirSync(pdir, { recursive: true }); const photo = pdir + '/photo-0123456789ab.jpg'; fs.writeFileSync(photo, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  B.isAppImage = (p) => p === photo;
  const d = drivers.chrome(bridge, 'CV.pdf');
  const cur = await LP.read(d);
  console.log('READ', JSON.stringify(cur));
  const cv = { experience: [{ role: 'Sales Representative', company: 'Najd Trading Co.', from: 'Aug 2026', to: 'Present', bullets: ['Promote products.', 'Visit clients.'] }, { role: 'Event Specialist', company: 'Sample League', from: 'Jul 2025', to: 'Sep 2025', bullets: ['Coordinate events.'] }], education: [{ school: 'King Faisal University', degree: "Bachelor's Degree in Business", year: '2025' }], languages: ['Arabic : Native', 'English : Very Good'], certs: [] };
  const miss = LP.missing(cur, cv); console.log('MISSING', JSON.stringify(miss)); const rep = LP.audit(cur, { titles: ['Sales Representative'] }, cv, miss); console.log('SCORE', rep.score);
  const res = await LP.apply(d, { headline: 'Landscape Engineer | Riyadh', about: 'About me text.', skills: ['Irrigation Systems'], photo, banner: null, ...miss }, (t) => console.log('  ', t));
  console.log('SAVED', JSON.stringify(saved));
  const blocked = await bridge.call('armFile', { path: '/etc/passwd' }, 10000).then(() => false, e => /blocked file/.test(e.message));
  console.log('ARMFILE /etc/passwd blocked:', blocked);
  const got = (k) => { const x = saved.find(v => v.startsWith(k + ':')); return x ? JSON.parse(x.slice(k.length + 1)) : null; }; const e = got('exp'), de = got('desc'), ed = got('edu'), la = got('lang');
  const full = e && e.i[0] === 'Event Specialist' && e.i[1] === 'Sample League' && JSON.stringify(e.s.slice(-4)) === '["7","2025","9","2025"]' && e.c[1] === false && e.c[2] === false && /Coordinate events/.test(e.t) && /Promote products[\s\S]*Visit clients/.test(de.t) && ed.i[0] === 'King Faisal University' && ed.s[3] === '2025' && la.i[0] === 'English' && la.s[0] === 'LanguageProficiency_PROFESSIONAL_WORKING' && miss.languages.length === 1;
  const ok = full && blocked && res.every(r => r.ok) && saved.some(x => x.startsWith('Landscape Engineer')) && saved.includes('About me text.') && saved.includes('skill:Irrigation Systems') && saved.includes('photo:photo-0123456789ab.jpg');
  console.log(ok ? 'LIPROFILE E2E PASS' : 'LIPROFILE E2E FAIL');
  await d.close(); await ctx.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
