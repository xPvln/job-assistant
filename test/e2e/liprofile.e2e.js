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
  const res = await LP.apply(d, { headline: 'Landscape Engineer | Riyadh', about: 'About me text.', skills: ['Irrigation Systems'], photo, banner: null }, (t) => console.log('  ', t));
  console.log('SAVED', JSON.stringify(saved));
  const blocked = await bridge.call('armFile', { path: '/etc/passwd' }, 10000).then(() => false, e => /blocked file/.test(e.message));
  console.log('ARMFILE /etc/passwd blocked:', blocked);
  const ok = blocked && res.every(r => r.ok) && saved.some(x => x.startsWith('Landscape Engineer')) && saved.includes('About me text.') && saved.includes('skill:Irrigation Systems') && saved.includes('photo:photo-0123456789ab.jpg');
  console.log(ok ? 'LIPROFILE E2E PASS' : 'LIPROFILE E2E FAIL');
  await d.close(); await ctx.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
