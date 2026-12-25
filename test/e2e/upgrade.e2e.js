'use strict';
// A friend who already set up an older version installs this one: nothing is asked again.
// (The Gmail password is only kept on disk with a real OS keychain, so it isn't checked on Linux.)
// Run: OLD=/path/to/older/source xvfb-run -a node test/e2e/upgrade.e2e.js
const path = require('path'); const fs = require('fs'); const os = require('os');
const { _electron } = require('playwright');
const start = async (dir, ud) => { const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', '--password-store=basic', path.resolve(dir), '--user-data-dir=' + ud] }); const w = await app.firstWindow(); await w.waitForTimeout(2000); return { app, w }; };
const store = (app, src, fn) => app.evaluate(({ app: a }, [s, f]) => { Object.defineProperty(process, 'platform', { value: 'win32' }); return new Function('S', f)(process.mainModule.require(s)); }, [path.resolve(src, 'src/main/store.js'), fn]);
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'up-')); const OLD = process.env.OLD;
  const a = await start(OLD, ud);
  await store(a.app, OLD, `S.update(s => { s.onboarded = true; s.profile.fullName = 'Old Friend'; s.profile.titles = ['مهندس زراعي']; s.profile.cities = ['الرياض']; s.profile.cvFile = 'cv-0123456789ab.pdf'; s.mail = { user: 'a@gmail.com', pass: 'abcdefghijklmnop' }; s.chrome.token = 'pair_token_1234'; s.linkedin.accepted = true; s.jobs.x = { id: 'x', status: 'applied', title: 't', seenAt: '2026-12-01' }; }); S.flush(); require = process.mainModule.require; require('fs').mkdirSync(S.cvDir(), { recursive: true }); require('fs').writeFileSync(S.cvDir() + '/cv-0123456789ab.pdf', '%PDF'); return 1;`.replace('require = process', 'const require = process'));
  await a.app.close();
  const read = `const s = S.get(); return { n: s.profile.fullName, t: s.profile.titles, c: s.profile.cities, m: s.mail, k: s.chrome.token, li: s.linkedin.accepted, j: Object.keys(s.jobs), cv: process.mainModule.require('fs').existsSync(S.cvDir() + '/' + s.profile.cvFile) };`;
  const good = r => r.n === 'Old Friend' && r.t[0] === 'مهندس زراعي' && r.c[0] === 'الرياض' && r.m.user === 'a@gmail.com' && r.k === 'pair_token_1234' && r.li && r.j[0] === 'x' && r.cv;
  const b = await start('.', ud); const r1 = await store(b.app, '.', read); const t1 = await b.w.innerText('body'); await b.app.close();
  // even a damaged data file must not send the user back to setup
  const f = path.join(ud, 'musaed-data.bin'); fs.writeFileSync(f, 'broken');
  const c = await start('.', ud); const r2 = await store(c.app, '.', read); const t2 = await c.w.innerText('body'); await c.app.close();
  const ok = good(r1) && t1.includes('هلا Old') && good(r2) && t2.includes('هلا Old');
  console.log(JSON.stringify({ r1, home1: t1.includes('هلا Old'), r2, home2: t2.includes('هلا Old') }));
  console.log(ok ? 'UPGRADE E2E PASS' : 'UPGRADE E2E FAIL'); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
