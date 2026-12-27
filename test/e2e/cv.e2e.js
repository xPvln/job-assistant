'use strict';
// Real app window: upload a CV, choose "fit it to each job", try an ad, answer ad questions,
// make a CV in English, and go back to the original file. Nothing is sent.
const path = require('path'); const fs = require('fs'); const os = require('os'); const { _electron } = require('playwright');
(async () => {
  const errs = []; const out = {}; const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-')); const SH = process.env.SHOTS; const shot = async (w, n, full = true) => SH && w.screenshot({ path: `${SH}/${n}.png`, fullPage: full });
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.resolve('.'), '--user-data-dir=' + ud] });
  const src = path.resolve(process.env.CV || 'test/fixtures/classic.pdf');
  await app.evaluate(({ dialog, shell }, f) => { global.opened = []; dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); shell.openPath = async (p) => { global.opened.push(p); return ''; }; }, src);
  const w = await app.firstWindow(); w.on('pageerror', e => errs.push(e.message)); w.on('console', m => { if (m.type() === 'error') errs.push(m.text()); }); await w.waitForTimeout(1500);
  const api = (n, ...a) => w.evaluate(([k, x]) => window.api[k](...x).then(r => ({ r }), e => ({ e: e.message })), [n, a]); const st = async () => (await api('getState')).r;
  const s0 = await st(); await api('saveProfile', { ...s0.profile, fullName: 'سامي الحارثي', phone: '0551234567', email: 's@x.com', titles: ['Customer Service Representative', 'خدمة عملاء'], cities: ['الرياض'], yearsExp: 3 }); await api('finishOnboarding');
  await w.reload(); await w.waitForTimeout(1200); await shot(w, 'home');
  await w.locator('nav button, aside button, .tab').filter({ hasText: 'سيرتي' }).first().click(); await w.waitForTimeout(300);
  await w.locator('button:has-text("ارفع سيرتي")').click(); await w.waitForTimeout(1500); await shot(w, 'cv1');
  let p = (await st()).profile; out.read = p.cvRead.experience.length; out.defaultMode = p.cvMode; const file0 = p.cvFile;
  await w.locator('.pick').nth(1).click(); await w.waitForTimeout(600);
  await w.fill('input[placeholder="Sales Representative"]', 'Customer Service Representative'); await w.fill('textarea[placeholder="الصق نص أي إعلان هنا"]', 'Customer service representative. Handle complaints, process orders, CRM, records and reports. Power BI is a plus. Communication skills.');
  await w.locator('button:has-text("جرّب، بدون إرسال")').click(); await w.waitForSelector('.diff', { timeout: 60000 }); await shot(w, 'cv2');
  const opened = await app.evaluate(() => global.opened); out.opened = opened.length; const T = require('../../src/main/tailor'); const ext = path.extname(src); const a = await T.loadFile(fs.readFileSync(src), ext), b = await T.loadFile(fs.readFileSync(opened[0]), ext);
  out.sameBlocks = a.blocks.length === b.blocks.length; out.english = !T.AR.test(b.blocks.map(x => x.text).join('')); if (process.env.OUT) fs.copyFileSync(opened[0], process.env.OUT);
  // answers to what ads ask for
  out.gap = (await api('gapAnswer', 'Power BI', true, 'لوحات مبيعات')).r; out.no = (await api('gapAnswer', 'SAP', false, '')).r; p = (await st()).profile; out.facts = [p.facts.skills, p.facts.cannot, p.story];
  // CV maker: Arabic is refused, English is made, the original comes back
  const cv = { name: 'سامي', phone: '0551234567', email: 's@x.com', city: 'الرياض', experience: [{ role: 'مندوب مبيعات', company: 'شركة لا أعرفها', from: '2023', to: 'حتى الآن', bullets: ['بعت أجهزة'] }] };
  out.refused = (await api('buildCv', cv)).e; const made = await api('buildCv', { ...p.cvRead, name: 'Sami Khalid Al Harthi' }); out.made = made.r || made.e; p = (await st()).profile; out.keptOrig = p.cvOrig && p.cvOrig.file === file0 && fs.existsSync(path.join(ud, 'cv', file0));
  if (process.env.MADE) fs.copyFileSync(path.join(ud, 'cv', p.cvFile), process.env.MADE);
  await w.reload(); await w.waitForTimeout(1000); await w.locator('nav button, aside button, .tab').filter({ hasText: 'سيرتي' }).first().click(); await w.waitForTimeout(300); await shot(w, 'cv3');
  await w.locator('button:has-text("ارجع لسيرتي الأصلية")').click(); await w.waitForTimeout(700); p = (await st()).profile; out.back = p.cvFile === file0 && !p.cvMade && fs.readFileSync(path.join(ud, 'cv', p.cvFile)).equals(fs.readFileSync(src));
  await w.locator('nav button, aside button, .tab').filter({ hasText: 'خلني أعرفك' }).first().click(); await w.waitForTimeout(500); await shot(w, 'me');
  console.log(JSON.stringify(out, null, 1), errs.slice(0, 5));
  const ok = out.read >= 1 && out.defaultMode === 'original' && out.opened === 1 && out.sameBlocks && out.english && out.facts[0].includes('Power BI') && out.facts[1].includes('SAP') && /لوحات/.test(out.facts[2]) && /بالإنجليزي/.test(out.refused || '') && out.made.name && out.keptOrig && out.back && !errs.length;
  console.log(ok ? 'CV E2E PASS' : 'CV E2E FAIL'); await app.close(); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
