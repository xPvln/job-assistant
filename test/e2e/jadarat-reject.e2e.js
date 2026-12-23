'use strict';
// Jadarat's firewall page: the app explains it, clears only the Jadarat session and opens again.
const path = require('path'); const fs = require('fs'); const os = require('os');
const { _electron } = require('playwright');
(async () => {
  const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'jd-'));
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.resolve('.'), '--user-data-dir=' + ud] });
  const w = await app.firstWindow(); await w.waitForTimeout(1000);
  await app.evaluate(async ({ session, dialog }) => {
    const ses = session.fromPartition('persist:sites'); global.hits = 0; global.asked = [];
    ses.protocol.handle('https', () => { global.hits++; return new Response(global.hits === 1 ? '<title>Request Rejected</title>The requested URL was rejected. Please consult with your administrator.' : '<title>ok</title>jobs', { headers: { 'content-type': 'text/html' } }); });
    const exp = Date.now() / 1000 + 9999;
    await ses.cookies.set({ url: 'https://jadarat.sa/', name: 'old', value: '1', expirationDate: exp });
    await ses.cookies.set({ url: 'https://example.com/', name: 'keep', value: '1', expirationDate: exp });
    dialog.showMessageBox = async (_w, o) => { global.asked.push(o.message); return { response: 0 }; };
  });
  await w.evaluate(() => window.api.jadaratLogin()); await w.waitForTimeout(3500);
  const r = await app.evaluate(async ({ session, BrowserWindow }) => ({ hits: global.hits, asked: global.asked, cookies: (await session.fromPartition('persist:sites').cookies.get({})).map(c => c.name), titles: BrowserWindow.getAllWindows().map(x => x.webContents.getTitle()) }));
  console.log(JSON.stringify(r));
  const ok = r.hits === 2 && r.asked.length === 1 && !r.cookies.includes('old') && r.cookies.includes('keep') && r.titles.includes('ok');
  console.log(ok ? 'JADARAT E2E PASS' : 'JADARAT E2E FAIL'); await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
