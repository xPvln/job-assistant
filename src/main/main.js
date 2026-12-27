'use strict';
const { app, BrowserWindow, ipcMain, Tray, Menu, Notification, dialog, shell, nativeImage, session, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const store = require('./store');
const engine = require('./engine');
const scheduler = require('./scheduler');
const mailer = require('./mailer');
const jadarat = require('./sources/jadarat');
const LI = require('./sources/linkedin');
const ai = require('./ai');
const cv = require('./cv');
const cvText = require('./cvtext');
const interview = require('./interview');
const bridge = require('./bridge');
const xlsx = require('./xlsx');
const updater = require('./updater');

const APP_NAME = 'مساعد التوظيف';
const ICON = path.join(__dirname, '..', '..', 'assets', 'icon.png');
let win = null, tray = null, quitting = false;

if (!app.requestSingleInstanceLock()) { app.exit(0); }
// Every renderer (incl. site windows) runs in the OS sandbox. Skipped only when the
// user/CI explicitly passes --no-sandbox (e.g. root in a container).
if (!app.commandLine.hasSwitch('no-sandbox')) app.enableSandbox();
app.on('second-instance', () => showWindow());
app.setAppUserModelId('org.musaed.app');
// Privacy: stop Chromium's own background calls to Google (component updater,
// spell-check dictionary downloads, domain reliability, field trials, etc.).
for (const sw of ['disable-component-update', 'disable-domain-reliability', 'disable-background-networking', 'disable-breakpad', 'no-pings', 'disable-sync'])
  app.commandLine.appendSwitch(sw);
app.commandLine.appendSwitch('disable-features', 'SpellCheckService,AutofillServerCommunication,MediaRouter,OptimizationHints,Translate,CertificateTransparencyComponentUpdater');

function notify(title, body) {
  try { if (Notification.isSupported()) new Notification({ title, body, icon: ICON }).show(); } catch {}
}

function createWindow() {
  win = new BrowserWindow({
    width: 1080, height: 760, minWidth: 880, minHeight: 620,
    title: APP_NAME, icon: ICON, show: false, backgroundColor: '#0f1519',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      webviewTag: false, spellcheck: false, devTools: !app.isPackaged
    }
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) win.show(); });
  // Dev-only screenshot hook used by the test script (never active in packaged builds).
  if (!app.isPackaged && process.env.MUSAED_SHOT) {
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(process.env.MUSAED_SHOT, img.toPNG());
      quitting = true; app.quit();
    }, Number(process.env.MUSAED_SHOT_DELAY || 1500)));
  }
  // The app UI never navigates or opens windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
}

function showWindow() { if (!win) createWindow(); win.show(); win.focus(); }

function createTray() {
  const img = nativeImage.createFromPath(ICON).resize({ width: 18, height: 18 });
  tray = new Tray(img);
  tray.setToolTip(APP_NAME);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'افتح ' + APP_NAME, click: showWindow },
    { label: 'شغّل جولة تقديم الحين', click: () => engine.runNow({ notify, reason: 'tray' }) },
    { type: 'separator' },
    { label: 'إغلاق البرنامج', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', showWindow);
}

function applyAutoStart() {
  const s = store.get();
  if (process.platform === 'linux') return;
  try { app.setLoginItemSettings({ openAtLogin: !!s.schedule.autoStart, openAsHidden: true, args: ['--hidden'] }); } catch {}
}

// ---------- IPC (every handler validates its input) ----------
const str = (v, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '');
const arr = (v, max = 40) => (Array.isArray(v) ? v.filter(x => typeof x === 'string').map(x => x.trim().slice(0, 80)).filter(Boolean).slice(0, max) : []);
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

const UI_URL = require('url').pathToFileURL(path.join(__dirname, '..', 'renderer', 'index.html')).href;
// Keeps an always-current Excel copy of the tracker in the user's Documents folder.
function autoExcelPath() { return path.join(app.getPath('documents'), 'مساعد التوظيف', 'تقديماتي.xlsx'); }
function writeAutoExcel(force = false) {
  const st = store.get();
  if (!force && !st.excel.auto) return null;
  const f = autoExcelPath();
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = f + '.tmp';
    fs.writeFileSync(tmp, xlsx.jobsWorkbook(st.jobs, st.runs, st.replies));
    fs.renameSync(tmp, f);
    return f;
  } catch { return null; } // e.g. the file is open in Excel (locked on Windows)
}

function extensionDir() { return app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(__dirname, '..', '..', 'extension'); }

function handle(ch, fn) {
  ipcMain.handle(ch, async (e, ...args) => {
    // Only the app's own UI page (top frame, local file) may call the main process.
    const f = e.senderFrame;
    if (!win || win.isDestroyed() || e.sender !== win.webContents || !f || f.parent || String(f.url).split('#')[0] !== UI_URL) throw new Error('blocked');
    return fn(...args);
  });
}
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

const cvsend = require('./cvsend'); const cvEnglish = require('./cvenglish'); const bank = require('./skillbank');
const cleanCv = (c) => {
  c = obj(c);
  const S = (v, m) => str(v, m).trim();
  const list = (a, m = 40, len = 300) => (Array.isArray(a) ? a : []).slice(0, m).map(x => S(x, len)).filter(Boolean);
  return {
    lang: c.lang === 'ar' ? 'ar' : 'en', name: S(c.name, 120), title: S(c.title, 160), phone: S(c.phone, 40), email: S(c.email, 120), city: S(c.city, 80),
    linkedin: S(c.linkedin, 200), summary: S(c.summary, 1500),
    experience: (Array.isArray(c.experience) ? c.experience : []).slice(0, 10).map(e => ({ role: S(e?.role, 120), company: S(e?.company, 120), place: S(e?.place, 80), from: S(e?.from, 30), to: S(e?.to, 30), bullets: list(e?.bullets, 10, 400) })),
    education: (Array.isArray(c.education) ? c.education : []).slice(0, 5).map(e => ({ degree: S(e?.degree, 160), school: S(e?.school, 160), year: S(e?.year, 30) })),
    skills: list(c.skills, 30, 60), certs: list(c.certs, 15, 160), languages: list(c.languages, 6, 60)
  };
};

const storyOf = (p) => { const m = Object.entries(p.gapNotes || {}).filter(([, d]) => d).map(([k, d]) => `${k}: ${d}`); return [p.interview?.a ? interview.toText(p.interview.a, p.interview.extra) : '', m.length ? 'More answers: ' + m.join('; ') : ''].filter(Boolean).join('\n').slice(0, 7000); };
// Older versions replaced the user's CV with one made by the app and read some files
// in the wrong order. Once after the update: mark such a CV, and read the file again.
async function repairCv() {
  const p = store.get().profile; if (p.cvCheck >= 7) return;
  const made = !!(p.cvFile && p.cvData && p.cvName === `${String(p.cvData.name || '').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'CV'} CV.pdf`); let read = null;
  const file = cvsend.original(store.get()); if (file && !made) { const t = await cvText.read(fs.readFileSync(file), path.extname(file).toLowerCase()).catch(() => ''); if (t.trim().length > 80) read = cleanCv(cv.fromText(t)); }
  store.update(s => { const q = s.profile; q.cvMade = q.cvMade || made; if (read) { q.cvRead = read; if (q.interview?.madeCv) q.cvData = null; } q.cvCheck = 7; });
}

function registerIpc() {
  handle('state:get', () => ({ ...store.publicView(), chromeStatus: bridge.status(), appVersion: app.getVersion(), update: updater.get(), running: engine.isRunning(), nextRun: scheduler.nextRun(store.get().schedule)?.toISOString() || null, platform: process.platform }));

  handle('profile:save', (p) => {
    p = obj(p);
    store.update(s => {
      Object.assign(s.profile, {
        fullName: str(p.fullName, 120), email: str(p.email, 120), phone: str(p.phone, 40),
        titles: arr(p.titles), exclude: arr(p.exclude), blocked: arr(p.blocked ?? s.profile.blocked, 30), cities: arr(p.cities, 10),
        maxYears: num(p.maxYears, 0, 40, 5), minSalary: num(p.minSalary, 0, 200000, 0),
        subjectTemplate: str(p.subjectTemplate, 200) || s.profile.subjectTemplate,
        bodyTemplate: str(p.bodyTemplate, 3000) || s.profile.bodyTemplate,
        followupTemplate: str(p.followupTemplate, 3000) || s.profile.followupTemplate,
        followupDays: num(p.followupDays, 0, 60, 14), dailyLimit: num(p.dailyLimit, 1, 60, 25),
        yearsExp: num(p.yearsExp, 0, 50, 0), noticeDays: num(p.noticeDays, 0, 180, 0),
        expectedSalary: str(String(p.expectedSalary ?? ''), 20).replace(/[^\d]/g, ''),
        nationality: str(p.nationality, 60), degree: !!p.degree, sce: !!p.sce, driving: !!p.driving,
        gender: ['m', 'f', ''].includes(p.gender) ? p.gender : '',
        linkedinUrl: /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(str(p.linkedinUrl, 200)) ? str(p.linkedinUrl, 200) : '',
        about: str(p.about, 3000)
      });
    });
    return true;
  });

  handle('cv:pick', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'اختر سيرتك الذاتية', properties: ['openFile'], filters: [{ name: 'PDF / Word', extensions: ['pdf', 'docx', 'doc'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const src = r.filePaths[0];
    const stat = fs.statSync(src);
    if (!stat.isFile()) throw new Error('اختر ملف');
    if (stat.size > 8 * 1024 * 1024) throw new Error('الملف أكبر من 8 ميقا');
    const ext = path.extname(src).toLowerCase();
    if (!['.pdf', '.docx', '.doc'].includes(ext)) throw new Error('نوع الملف غير مدعوم');
    // Check real file type by its first bytes (not just the extension).
    const head = Buffer.alloc(8); const fd = fs.openSync(src, 'r');
    try { fs.readSync(fd, head, 0, 8, 0); } finally { fs.closeSync(fd); }
    const MAGIC = { '.pdf': [0x25, 0x50, 0x44, 0x46], '.docx': [0x50, 0x4b, 0x03, 0x04], '.doc': [0xd0, 0xcf, 0x11, 0xe0] };
    if (!MAGIC[ext].every((b, i) => head[i] === b)) throw new Error('الملف تالف أو نوعه غير صحيح');
    fs.mkdirSync(store.cvDir(), { recursive: true });
    const name = 'cv-' + crypto.randomBytes(6).toString('hex') + ext;
    fs.copyFileSync(src, path.join(store.cvDir(), name));
    store.update(s => {
      for (const f of [s.profile.cvFile, s.profile.cvOrig?.file]) if (typeof f === 'string' && cvsend.FILE.test(f)) try { fs.rmSync(path.join(store.cvDir(), f), { force: true }); } catch {}
      s.profile.cvOrig = null; s.profile.cvMade = false; s.profile.cvData = null; s.profile.gaps = {};
      s.profile.cvFile = name; s.profile.cvName = path.basename(src).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120);
    });
    // Understand what is already written, so the interview starts from it.
    const text = await cvText.read(fs.readFileSync(path.join(store.cvDir(), name)), ext);
    const read = text.trim().length > 80 ? cleanCv(cv.fromText(text)) : null;
    store.update(s => { s.profile.cvRead = read; });
    return path.basename(src).slice(0, 120);
  });

  // ---- interview: one question at a time (rules on this device; AI only adds extras)
  const ivView = () => { const p = store.get().profile; const v = interview.view(p.interview || { a: {} }, p, p.cvRead); return { ...v, readCv: !!(p.cvRead && p.cvRead.experience.length), started: !!p.interview, ai: ai.enabled(store.get().ai.keys), asked: !!p.interview?.askedAi }; };
  const ivApply = (s) => {
    const p = s.profile; const a = p.interview.a; const o = interview.toProfile(a); const old = p.cvData;
    Object.assign(p, o); p.story = storyOf(p);
    if (!interview.view(p.interview, p, p.cvRead).done) return;
    p.interview.done = true;
    if (!old || p.interview.madeCv) { p.cvData = cleanCv(interview.toCv(a, p, p.cvRead)); p.interview.madeCv = true; }
  };
  handle('iv:get', () => ivView());
  handle('iv:answer', (id, value) => {
    id = str(id, 40);
    store.update(s => {
      const p = s.profile; p.interview = p.interview || { a: {}, extra: [] };
      p.interview.a[id] = interview.check(p.interview, p, p.cvRead, id, value);   // throws on a bad answer
      p.interview.edit = null; ivApply(s);
    });
    return ivView();
  });
  handle('iv:edit', (id) => {                       // ask one answered question again
    id = str(id, 40);
    store.update(s => { const iv = s.profile.interview; if (iv && Object.prototype.hasOwnProperty.call(iv.a, id)) { iv.edit = { id, value: iv.a[id] }; delete iv.a[id]; iv.done = false; } });
    return ivView();
  });
  handle('iv:more', async () => {
    const st = store.get(); const p = st.profile;
    if (!p.interview?.done || !ai.enabled(st.ai.keys)) return ivView();
    const qs = await ai.interviewQuestions(st.ai.keys, p).catch(() => []);
    store.update(s => { const iv = s.profile.interview; iv.askedAi = true; iv.extra = [...(iv.extra || []), ...qs].slice(0, 8); if (qs.length) iv.done = false; });
    return ivView();
  });

  handle('mail:save', async (m) => {
    m = obj(m);
    const user = str(m.user, 120).trim(); const pass = str(m.pass, 64).replace(/\s+/g, '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(user)) throw new Error('الإيميل غير صحيح');
    const cur = store.get().mail;
    const candidate = { user, pass: pass || (cur.user === user ? cur.pass : '') };
    if (!candidate.pass) throw new Error('اكتب كلمة مرور التطبيقات');
    await mailer.verify(candidate);
    store.update(s => { s.mail = candidate; });
    return true;
  });

  handle('schedule:save', (sc) => {
    sc = obj(sc);
    store.update(s => {
      s.schedule.days = Array.isArray(sc.days) ? [...new Set(sc.days.slice(0, 7).map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))] : s.schedule.days;
      s.schedule.time = (typeof sc.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(sc.time)) ? sc.time : s.schedule.time;
      s.schedule.autoStart = !!sc.autoStart;
    });
    applyAutoStart();
    return true;
  });

  handle('sources:save', (src) => {
    src = obj(src);
    store.update(s => { for (const k of Object.keys(s.sources)) if (Object.prototype.hasOwnProperty.call(src, k)) s.sources[k] = !!src[k]; });
    return true;
  });

  // First round waits for the next scheduled slot (or the user's own "قدّم الحين"),
  // so finishing setup never starts applying by surprise.
  handle('onboard:done', () => { store.update(s => { s.onboarded = true; s.lastRunDate = new Date().toLocaleDateString('en-CA'); }); applyAutoStart(); return true; });

  handle('run:now', () => { engine.runNow({ notify, reason: 'manual' }); return true; });

  handle('job:reveal', async (id) => { const r = await engine.revealAndApply(str(id, 200)); writeAutoExcel(); return r; });
  handle('job:open', (id) => { const j = store.get().jobs[str(id, 200)]; if (!j) return true; const u = j.extUrl || j.url; if (/^https:\/\/(www\.)?linkedin\.com\//.test(u)) shell.openExternal(u); else engine.openSite(u, j.title); return true; });
  handle('job:mark', (id, status) => {
    if (!['applied', 'skipped'].includes(status)) throw new Error('bad status');
    const j = store.get().jobs[str(id, 200)];
    if (j) engine.record(j, { status, method: status === 'applied' ? 'يدوي' : j.method, appliedAt: status === 'applied' ? new Date().toISOString() : j.appliedAt, reason: status === 'applied' ? 'قدّمت بنفسك' : 'تجاهلتها' });
    writeAutoExcel();
    return true;
  });

  handle('jadarat:login', () => engine.jadaratLogin());


  handle('chrome:token', () => store.get().chrome.token);
  handle('chrome:newToken', () => { const t = bridge.newToken(); store.update(s => { s.chrome.token = t; }); bridge.disconnect(); return t; });
  handle('chrome:folder', async () => { const err = await shell.openPath(extensionDir()); if (err) throw new Error(err); return extensionDir(); });
  handle('update:install', () => {
    if (updater.get().status === 'manual') { shell.openExternal(updater.PAGE); return true; }
    if (engine.isRunning()) throw new Error('انتظر لين تخلص الجولة، وبعدها حدّث');
    return updater.install();
  });
  handle('app:quit', () => { quitting = true; app.quit(); return true; });

  // ---- "Set up my LinkedIn"
  const LP = require('./sources/liprofile');
  const drivers = require('./drivers');
  const SKILL_BANK = {
    landscape: ['Landscape Design', 'Softscape', 'Hardscape', 'Irrigation Systems', 'Landscape Maintenance', 'Site Supervision', 'AutoCAD', 'Plant Health Care', 'Tree Planting', 'Quality Inspection', 'Project Coordination', 'HSE Compliance'],
    agri: ['Agricultural Engineering', 'Crop Production', 'Irrigation Management', 'Soil Science', 'Greenhouse Management', 'Plant Protection', 'Precision Agriculture', 'Farm Management', 'GIS', 'Water Management', 'Quality Control', 'Report Writing'],
    general: ['Project Management', 'Microsoft Excel', 'Team Leadership', 'Communication', 'Problem Solving', 'Time Management', 'Report Writing']
  };
  const cvOf = (p) => (p.cvRead && (p.cvRead.experience || []).length ? p.cvRead : p.cvData || p.cvRead);
  function ruleSuggestions(p, cur) {
    const cvd = cvOf(p) || {};
    const pool = [...(cvd.skills || []), ...(p.facts?.skills || [])].filter(x => x && !cvEnglish.hasArabic(x) && x.length < 50);
    const have = new Set((cur.skills || []).map(x => x.toLowerCase())); const fresh = (l) => [...new Set(l)].filter(x => !have.has(x.toLowerCase()));
    const skills = fresh(pool).slice(0, 12); const tl = p.titles.join(' ').toLowerCase(); const more = Object.keys(p.gaps || {});
    if (/landscape|تنسيق|حدائق/.test(tl)) more.push(...SKILL_BANK.landscape); if (/agri|زراع|irrigation|ري/.test(tl)) more.push(...SKILL_BANK.agri);
    const no = bank.find((p.facts?.cannot || []).join('\n')); const maybe = fresh([...more, ...SKILL_BANK.general]).filter(x => !skills.includes(x) && !bank.find(x).some(k => no.includes(k))).slice(0, 14);   // only offered: the user picks what is true
    const { headline, about } = LP.plan(p, cvd, cur, cvEnglish.word(p.cities[0] || '') || 'Saudi Arabia');
    return { headline, about, skills, maybe };
  }
  handle('liprof:read', () => engine.exclusive(async () => {
    if (!bridge.connected()) throw new Error('افتح كروم وتأكد إن الإضافة متصلة');
    const st = store.get();
    const d = drivers.chrome(bridge, st.profile.cvName);
    try {
      const cur = await LP.read(d);
      let sug = ruleSuggestions(st.profile, cur);
      if (ai.enabled(st.ai.keys)) {
        const r = await ai.profileSuggestions(st.ai.keys, st.profile, JSON.stringify({ cv: cvOf(st.profile), current: { headline: cur.headline, about: cur.about, skills: cur.skills } })).catch(() => null);
        if (r) {
          const have = new Set(cur.skills.map(x => x.toLowerCase()));
          const T = require('./tailor'); const tr = T.truth(JSON.stringify(cvOf(st.profile) || {}) + '\n' + (cur.about || ''), { ...st.profile, story: (st.profile.story || '') + '\n' + st.profile.email }); const nums = (t) => (t.match(/\d+(?:[.,]\d+)*/g) || []).every(n => tr.nums.has(n));
          const real = (t) => t && !T.AR.test(t) && nums(t) && !bank.find(t).some(k => !tr.known.has(k));          // nothing the user never said
          const h1 = str(r.headline, 215).trim(), a1 = str(r.about, 2600).trim();
          sug = { headline: real(h1) ? h1 : sug.headline, about: real(a1) && a1.length > 300 ? a1 : sug.about, skills: [...new Set([...(Array.isArray(r.skills) ? r.skills : []).map(x => str(x, 60)).filter(x => x && !have.has(x.toLowerCase()) && real(x)), ...sug.skills])].slice(0, 12), maybe: sug.maybe, tips: (Array.isArray(r.tips) ? r.tips : []).map(x => str(x, 200)).slice(0, 6) };
        }
      }
      const cvd = cvOf(st.profile); const miss = LP.missing(cur, cvd); const rep = LP.audit(cur, st.profile, cvd, miss);
      return { current: cur, audit: rep.slice(), score: rep.score, missing: miss, suggestions: sug };
    } finally { await d.close(); }
  }));
  handle('liprof:savePhoto', (dataUrl, kind) => {
    kind = kind === 'banner' ? 'banner' : 'photo';
    if (typeof dataUrl !== 'string' || dataUrl.length > 12 * 1024 * 1024) throw new Error('صورة غير صالحة');
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
    if (!m) throw new Error('صورة غير صالحة');
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > 8 * 1024 * 1024 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('صورة غير صالحة');
    const dir = path.join(app.getPath('userData'), 'photos'); fs.mkdirSync(dir, { recursive: true });
    const name = `${kind}-${crypto.randomBytes(6).toString('hex')}.jpg`;
    fs.writeFileSync(path.join(dir, name), buf, { mode: 0o600 });
    const prev = store.get().liPhotos?.[kind];
    store.update(s => { s.liPhotos = { ...(s.liPhotos || {}), [kind]: name }; });
    if (typeof prev === 'string' && /^(photo|banner)-[0-9a-f]{12}\.jpg$/.test(prev)) { try { fs.rmSync(path.join(dir, prev), { force: true }); } catch { } }
    return true;
  });
  handle('liprof:apply', (plan) => engine.exclusive(async () => {
    plan = obj(plan);
    if (!bridge.connected()) throw new Error('افتح كروم وتأكد إن الإضافة متصلة');
    const st = store.get();
    const dir = path.join(app.getPath('userData'), 'photos');
    const P = {
      headline: str(plan.headline, 220).trim() || null,
      about: str(plan.about, 2600).trim() || null,
      skills: (Array.isArray(plan.skills) ? plan.skills : []).map(x => str(x, 80).trim()).filter(Boolean).slice(0, 12),
      ...Object.fromEntries(Object.entries({ experience: ['role', 'company', 'place', 'from', 'to', 'text'], describe: ['id', 'role', 'company', 'text'], education: ['school', 'degree', 'field', 'year'], languages: ['name', 'level'], certifications: ['name', 'issuer'] })
        .map(([k, f]) => [k, (Array.isArray(plan[k]) ? plan[k] : []).slice(0, 10).map(x => Object.fromEntries(f.map(q => [q, str(obj(x)[q], q === 'text' ? 1950 : 120).trim()]))).filter(x => k !== 'describe' || /^\d{1,20}$/.test(x.id))])),
      photo: plan.photo && st.liPhotos?.photo ? path.join(dir, st.liPhotos.photo) : null,
      banner: plan.banner && st.liPhotos?.banner ? path.join(dir, st.liPhotos.banner) : null
    };
    const d = drivers.chrome(bridge, st.profile.cvName);
    try { return await LP.apply(d, P, (t) => { if (win && !win.isDestroyed()) win.webContents.send('progress', { type: 'liprof', text: t }); }); }
    finally { await d.close(); }
  }));

  handle('li:testApply', (url) => engine.testApply(str(url, 300).trim()));
  handle('run:stop', () => { engine.stop(); return true; });

  // ---- LinkedIn / X sign-in windows (the user types their own password there)
  handle('linkedin:login', () => { engine.openSite('https://www.linkedin.com/login', 'سجّل دخولك في LinkedIn ثم سكّر النافذة', LI.PART); return true; });
  handle('x:login', () => { engine.openSite('https://x.com/login', 'سجّل دخولك في X ثم سكّر النافذة'); return true; });
  handle('linkedin:save', (o) => {
    o = obj(o);
    store.update(s => {
      const L = s.linkedin;
      for (const k of ['accepted', 'easyApply', 'external', 'connect', 'inbox', 'autoReply', 'greet']) if (k in o) L[k] = !!o[k];
      if (o.mode === 'safe' || o.mode === 'auto') L.mode = o.mode;
      if ('perRun' in o) L.perRun = num(o.perRun, 1, 30, 15);
      if ('applyDaily' in o) L.applyDaily = num(o.applyDaily, 1, 30, 15);
      if ('connectPerRun' in o) L.connectPerRun = num(o.connectPerRun, 0, 15, 8);
      if ('connectDaily' in o) L.connectDaily = num(o.connectDaily, 0, 15, 8);
      if (o.resume === true) L.pauseUntil = '';
    });
    return true;
  });
  handle('linkedin:openProfile', () => { engine.openSite('https://www.linkedin.com/in/me/', 'بروفايلك في LinkedIn', LI.PART); return true; });

  // ---- optional free AI keys
  handle('ai:save', async (o) => {
    o = obj(o);
    const keys = { ...store.get().ai.keys };
    for (const k of ai.ORDER) if (typeof o[k] === 'string') { const v = o[k].replace(/\s+/g, '').slice(0, 200); if (v && !/^[\x21-\x7e]+$/.test(v)) throw new Error('المفتاح فيه حروف غير صحيحة'); keys[k] = v; }
    store.update(s => { s.ai.keys = keys; });
    return ai.test(keys);
  });

  // ---- replies inbox
  handle('reply:send', async (id, text) => {
    id = str(id, 100); text = str(text, 4000).trim();
    if (!text) throw new Error('اكتب الرد');
    const r = store.get().replies.find(x => x.id === id);
    if (!r) throw new Error('الرسالة غير موجودة');
    return r.channel === 'linkedin' ? engine.sendLinkedInReply(id, text) : engine.sendEmailReply(id, text);
  });
  handle('reply:open', (id) => { const r = store.get().replies.find(x => x.id === str(id, 100)); if (r && /^https:\/\/www\.linkedin\.com\/messaging\/thread\//.test(r.url || '')) shell.openExternal(r.url); return true; });
  handle('reply:done', (id) => { store.update(s => { const x = s.replies.find(y => y.id === str(id, 100)); if (x) x.handled = true; }); return true; });
  handle('reply:draft', async (id) => {
    const st = store.get(); const r = st.replies.find(x => x.id === str(id, 100));
    if (!r) throw new Error('الرسالة غير موجودة');
    if (!ai.enabled(st.ai.keys)) throw new Error('ضيف مفتاح ذكاء مجاني في الإعدادات عشان أكتب لك الرد');
    const d = await ai.draftReply(st.ai.keys, st.profile, r.text, r.subject);
    if (!d) throw new Error('خدمة الذكاء ما ردت الحين، جرّب بعدين');
    store.update(s => { const x = s.replies.find(y => y.id === r.id); if (x) x.draft = d; });
    return d;
  });

  // ---- CV builder + LinkedIn profile coach
  handle('cv:parse', (text) => cv.fromText(str(text, 20000)));
  handle('cv:save', (c) => { store.update(s => { s.profile.cvData = cleanCv(c); }); return true; });
  handle('cv:improve', async (c) => {
    const st = store.get();
    if (!ai.enabled(st.ai.keys)) throw new Error('تحسين السيرة يحتاج مفتاح ذكاء مجاني (الإعدادات ← الذكاء)');
    const r = await ai.improveCv(st.ai.keys, st.profile, cleanCv(c));
    if (!r) throw new Error('خدمة الذكاء ما ردت الحين، جرّب بعدين');
    const was = cleanCv(c), now = cleanCv({ ...r, name: was.name, phone: was.phone, email: was.email, linkedin: was.linkedin, lang: 'en' });
    if (['experience', 'education', 'certs', 'languages'].some(k => now[k].length < was[k].length) || was.experience.some((e, i) => e.from !== now.experience[i].from || e.to !== now.experience[i].to)) throw new Error('الذكاء غيّر معلومات أساسية، فما أخذت تعديله. جرّب مرة ثانية');
    return now;
  });
  handle('cv:build', async (c) => {
    // The CV is always in English. Arabic answers are translated; nothing half-Arabic is ever made.
    let data = cleanCv({ ...cvEnglish.quick(cleanCv(c)), lang: 'en' }); const keys = store.get().ai.keys;
    if (!data.name) throw new Error('اكتب اسمك في السيرة');
    if (cvEnglish.hasArabic(data) && ai.enabled(keys)) {
      const t = await ai.cvToEnglish(keys, data).catch(() => null);
      if (t && typeof t === 'object') {
        const r = cleanCv({ ...t, phone: data.phone, email: data.email, linkedin: data.linkedin, lang: 'en' });
        const whole = ['experience', 'education', 'skills', 'certs', 'languages'].every(k => r[k].length === data[k].length) && r.name && data.experience.every((e, i) => ['from', 'to'].every(k => (String(e[k]).match(/\d{4}/) || [''])[0] === (String(r.experience[i][k]).match(/\d{4}/) || [''])[0]));
        if (whole) data = r;
      }
    }
    if (cvEnglish.hasArabic(data)) throw new Error('السيرة لازم تكون بالإنجليزي كاملة. باقي بالعربي: ' + cvEnglish.where(data).join('، ') + '. اكتبها بالإنجليزي، أو ضيف مفتاح ذكاء مجاني وأترجمها لك');
    const miss = [!data.phone && 'الجوال', !data.email && 'الإيميل', !(data.experience.length || data.education.length) && 'الخبرات أو التعليم'].filter(Boolean);
    if (miss.length) throw new Error('ناقص في السيرة: ' + miss.join('، '));
    fs.mkdirSync(store.cvDir(), { recursive: true });
    const file = 'cv-' + crypto.randomBytes(6).toString('hex') + '.pdf';
    await cv.renderPdf(data, path.join(store.cvDir(), file));
    const nice = `${data.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'CV'} CV.pdf`;
    store.update(s => {
      const p = s.profile; const old = p.cvFile;                       // the user's own file is never thrown away
      if (old && !p.cvMade) p.cvOrig = { file: old, name: p.cvName, read: p.cvRead }; else if (old && old !== file && cvsend.FILE.test(old)) try { fs.rmSync(path.join(store.cvDir(), old), { force: true }); } catch { }
      p.cvFile = file; p.cvName = nice; p.cvData = data; p.cvMade = true; p.nameEn = data.name; p.cvRead = data;
    });
    return { name: nice };
  });
  handle('cv:restore', () => {
    const o = store.get().profile.cvOrig; if (!o || !cvsend.FILE.test(o.file || '') || !fs.existsSync(path.join(store.cvDir(), o.file))) throw new Error('ما لقيت ملفك الأصلي، ارفعه من جديد');
    store.update(s => { const p = s.profile; const made = p.cvFile; p.cvFile = o.file; p.cvName = o.name; p.cvRead = o.read || p.cvRead; p.cvOrig = null; p.cvMade = false; if (made && made !== o.file && cvsend.FILE.test(made)) try { fs.rmSync(path.join(store.cvDir(), made), { force: true }); } catch { } });
    return true;
  });
  handle('cv:mode', (m) => { store.update(s => { s.profile.cvMode = m === 'tailor' ? 'tailor' : 'original'; }); return true; });
  // Shows exactly what one ad would get. Nothing is sent.
  handle('cv:try', async (title, text) => {
    const st = store.get(); if (!cvsend.original(st)) throw new Error('ارفع سيرتك أول'); const job = { id: 'try', title: str(title, 160).trim(), text: str(text, 8000) };
    if (!job.title) throw new Error('اكتب مسمى الوظيفة');
    const r = await cvsend.forJob(job, { ...st, profile: { ...st.profile, cvMode: 'tailor' } });
    if (r.changed) { const err = await shell.openPath(r.path); if (err) throw new Error(err); }
    return { changed: r.changed, changes: r.changes, why: r.why };
  });
  handle('job:cv', async (id) => {
    const j = store.get().jobs[str(id, 200)]; if (!j || !cvsend.FILE.test(j.cvSent || '') || !fs.existsSync(path.join(store.cvDir(), j.cvSent))) throw new Error('ما لقيت الملف');
    const err = await shell.openPath(path.join(store.cvDir(), j.cvSent)); if (err) throw new Error(err); return true;
  });
  // ---- things job ads ask about: answered once, used in forms and in the fitted CV
  handle('gap:answer', (name, has, detail) => {
    const b = bank.byName(str(name, 60)); if (!b) throw new Error('السؤال غير موجود'); detail = str(detail, 400).trim();
    store.update(s => {
      const p = s.profile; p.facts = p.facts || {}; const f = p.facts; if (p.gaps) delete p.gaps[b.en]; const cut = (l) => (l || []).filter(x => x !== b.en); f.skills = cut(f.skills); f.cannot = cut(f.cannot);
      if (has) { f.skills = [...f.skills, b.en].slice(-60); p.gapNotes = { ...(p.gapNotes || {}), [b.en]: detail }; } else { f.cannot = [...f.cannot, b.en].slice(-60); if (p.gapNotes) delete p.gapNotes[b.en]; }
      // kept inside the interview too, so later edits there do not lose it
      if (p.interview && p.interview.a) { const a = p.interview.a; const l = (v) => String(v || '').split(/[\n,،;؛]+/).map(x => x.trim()).filter(x => x && x !== b.en); a.skills = [...l(a.skills), ...(has ? [b.en] : [])].join('، '); a.cannot = [...l(a.cannot), ...(has ? [] : [b.en])].join('، '); }
p.story = storyOf(p);
    });
    return true;
  });
  handle('ask:answer', (k, value) => {
    k = str(k, 160); value = str(value, 300).trim();
    store.update(s => {
      const p = s.profile; const x = (p.asks || []).find(y => y.k === k); if (!x) return; p.asks = p.asks.filter(y => y.k !== k); if (!value) return;
      p.qa = { ...(p.qa || {}), [k]: { q: x.q, a: value } };
      for (const j of Object.values(s.jobs)) if (j.status === 'needs_action' && String(j.reason || '').includes(x.q.slice(0, 60))) { j.status = 'retry'; j.reason = 'جاوبت على السؤال، بأقدّم عليها الجولة الجاية'; }
    });
    return true;
  });
  handle('cv:preview', async () => {
    const f = store.get().profile.cvFile; if (!f) throw new Error('ما فيه سيرة');
    if (!/^cv-[0-9a-f]{12}\.(pdf|docx?)$/.test(f)) throw new Error('ما فيه سيرة');
    const err = await shell.openPath(path.join(store.cvDir(), f)); if (err) throw new Error(err); return true;
  });
  handle('li:suggest', async () => {
    const st = store.get();
    const cvd = st.profile.cvData;
    const text = cvd ? JSON.stringify(cvd) : st.profile.about;
    if (!ai.enabled(st.ai.keys)) {
      const t = st.profile.titles[0] || 'Engineer';
      return { headline: `${t} | ${(cvd?.skills || []).slice(0, 3).join(' | ')} | ${(st.profile.cities[0] || 'Saudi Arabia')}`.replace(/\| \|/g, '|'),
        about: cvd?.summary || st.profile.about || '', skills: (cvd?.skills || []).slice(0, 15),
        tips: ['صورة شخصية واضحة بخلفية سادة ولبس رسمي، والوجه ياخذ 60٪ من الصورة', 'فعّل «Open to Work» للمسؤولين عن التوظيف فقط', 'اكتب المسمى المستهدف بالإنجليزي في العنوان', 'ضيف 5 مهارات أساسية على الأقل وثبّت أهم 3', 'اطلب توصية من مديرك السابق'] };
    }
    const r = await ai.profileSuggestions(st.ai.keys, st.profile, text);
    if (!r) throw new Error('خدمة الذكاء ما ردت الحين، جرّب بعدين');
    const A = (v) => (Array.isArray(v) ? v : []);
    return { headline: str(r.headline, 220), about: str(r.about, 2600), skills: A(r.skills).slice(0, 15).map(x => str(x, 60)).filter(Boolean), tips: A(r.tips).slice(0, 8).map(x => str(x, 200)).filter(Boolean) };
  });

  handle('export:xlsx', async () => {
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), 'تقديماتي.xlsx'), filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (r.canceled || !r.filePath) return false;
    const st = store.get();
    fs.writeFileSync(r.filePath, xlsx.jobsWorkbook(st.jobs, st.runs, st.replies));
    return true;
  });
  handle('excel:open', async () => {
    const f = writeAutoExcel(true);
    if (!f) throw new Error('ما قدرت أحفظ الملف. إذا كان مفتوح في Excel سكّره وجرّب مرة ثانية.');
    const err = await shell.openPath(f);
    if (err) throw new Error(err);
    return true;
  });
  handle('excel:save', (on) => { store.update(s => { s.excel.auto = !!on; }); if (on) writeAutoExcel(true); return true; });

  handle('link:open', (key) => {
    const LINKS = {
      apppass: 'https://myaccount.google.com/apppasswords',
      twostep: 'https://myaccount.google.com/signinoptions/twosv',
      github: 'https://github.com/',
      li_url: 'https://www.linkedin.com/public-profile/settings',
      li_profile: 'https://www.linkedin.com/in/me/',
      gemini: 'https://aistudio.google.com/apikey',
      groq: 'https://console.groq.com/keys',
      openrouter: 'https://openrouter.ai/keys'
    };
    if (LINKS[key]) shell.openExternal(LINKS[key]);
    return true;
  });

  handle('data:wipe', async () => {
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['إلغاء', 'احذف كل شي'], defaultId: 0, cancelId: 0, message: 'متأكد؟ بينحذف ملفك وسيرتك وسجل التقديمات وملف Excel وكل جلسات المواقع من هذا الجهاز.' });
    if (r.response !== 1) return false;
    if (engine.isRunning()) throw new Error('انتظر لين تخلص جولة التقديم ثم احذف');
    // Close any open site windows first so nothing re-writes their session.
    for (const w of BrowserWindow.getAllWindows()) if (w !== win && !w.isDestroyed()) w.destroy();
    store.wipeAll();
    try { fs.rmSync(autoExcelPath(), { force: true }); fs.rmdirSync(path.dirname(autoExcelPath())); } catch { }
    for (const ses of ['persist:sites', 'persist:linkedin', 'persist:x'].map(p => session.fromPartition(p)).concat(session.defaultSession)) {
      try { await ses.clearStorageData(); } catch {}
      try { await ses.clearCache(); } catch {}
      try { await ses.clearAuthCache(); } catch {}
      try { await ses.clearHostResolverCache(); } catch {}
    }
    try { app.setLoginItemSettings({ openAtLogin: false }); } catch {}
    return true;
  });
}

app.whenReady().then(async () => {
  nativeTheme.themeSource = 'dark';
  // No network for the UI itself: any request from a page in the default session
  // (only the app window lives there) is blocked unless it is a local file.
  // Main-process fetches (Workable JSON) have no webContents and pass through.
  const ds = session.defaultSession;
  for (const ses of [ds, ...['persist:sites', 'persist:linkedin', 'persist:x'].map(p => session.fromPartition(p))]) {
    try { ses.setSpellCheckerEnabled(false); ses.setSpellCheckerDictionaryDownloadURL('https://0.0.0.0/'); } catch {}
  }
  ds.webRequest.onBeforeRequest((d, cb) => {
    if (d.webContentsId && !/^(file|devtools):/i.test(d.url)) return cb({ cancel: true });
    cb({});
  });
  ds.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  ds.setPermissionCheckHandler(() => false);
  ds.setDevicePermissionHandler(() => false);
  ds.on('will-download', (e) => e.preventDefault());
  registerIpc();
  await Promise.race([repairCv().catch(() => {}), new Promise(r => setTimeout(r, 8000))]);
  createWindow();
  createTray();
  engine.onProgress((ev) => {
    if (ev.type === 'done') writeAutoExcel();
    if (win && !win.isDestroyed()) win.webContents.send('progress', ev);
  });
  scheduler.start((reason) => engine.runNow({ notify, reason }));
  if (!store.get().chrome.token) store.update(s => { s.chrome.token = bridge.newToken(); });
  // Clean up: keep only real replies (matched to an application we sent).
  store.update(s => { s.replies = (s.replies || []).filter(r => r.channel !== 'email' || r.jobId); });
  updater.start((u) => {
    if (win && !win.isDestroyed()) win.webContents.send('progress', { type: 'update', update: u });
    if (u.status === 'ready' || u.status === 'manual') notify('فيه نسخة جديدة ' + u.version, 'افتح البرنامج واضغط «حدّث الحين».');
  });
  bridge.start({ token: () => store.get().chrome.token, status: (on) => { if (win && !win.isDestroyed()) win.webContents.send('progress', { type: 'chrome', on }); } });
});

app.on('window-all-closed', (e) => { /* stay in tray */ });
app.on('before-quit', () => { quitting = true; store.flush(); });
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (ev) => ev.preventDefault());
  // Default for every webContents: no new windows. Site windows override this
  // with their own https-only handler right after creation (browser.js).
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Anything in the default session (the app UI) never navigates away.
  if (wc.session === session.defaultSession) {
    wc.on('will-navigate', (ev) => ev.preventDefault());
    wc.on('will-redirect', (ev) => ev.preventDefault());
  }
});
